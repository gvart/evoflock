import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { closeSync, constants, createReadStream, createWriteStream, fstatSync, lstatSync, mkdirSync, openSync, readdirSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, sep } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { pipeline } from 'node:stream/promises'
import { No, type Chat, type FileRef, type Life, type People } from './chat.ts'
import type { NewMail } from './connection-mail.ts'
import type { ConnectionAnswer, ConnectionCommand } from './connections.ts'
import type { Result } from './helper.ts'
import type { Came, JobView } from './jobs.ts'
import { HIDDEN, isObj, line, only, text } from './projects.ts'

/** What starts a job by itself (KEEPER_DATA/starts.db): a call from another program, a new e-mail, a new issue on GitHub, a new
 *  or changed file in a folder. The owner says once what should be done and by whom; each time it happens, that is given as a job.
 *
 *  What comes from outside is never taken for the owner's words (Jobs.give), and each start has a most for a day, as jobs
 *  cost money and others decide how often something happens. What is over that is not lost: it waits, but for a call, which
 *  is told so. What happens while a start is off is left out. */

export type Kind = 'call' | 'mail' | 'issues' | 'files'
export type StartView = {
  id: number; kind: Kind; name: string; text: string; who: number | 'fit'; /** whoever it was for lives no more */ gone: boolean; on: boolean; most: number; createdAt: number
  /** call: the program may read what came of its jobs */ results?: boolean
  /** mail, issues */ connection?: string; /** also what strangers wrote: people who do not belong to the project, or who are not in `from` */ anyone?: boolean
  /** issues */ repo?: string
  /** mail: whose mails count, as addresses or what stands after the @ */ from?: string[]; /** words that must be in the subject */ subject?: string
  /** files: below the folder that is watched; '' is that itself */ folder?: string
  /** jobs in the last 24 hours */ today: number; /** why nothing comes of it now */ trouble: string | null; last: { at: number; title: string; job: number }[]
}
export type StartsOptions = {
  db: string; now(): number; chat(): Chat; people: People
  jobs: { check(text: string, who: unknown, namesOk: unknown): Life | null; begin(v: { text: string; who: number | 'fit'; files: FileRef[] }, came: Came): Promise<JobView>; get(id: number): JobView }
  /** the helper, which has the connections */ send(c: ConnectionCommand): Promise<Result>
  /** the folder whose files can start something; without it none can */ watch?: string
  log(payload: Record<string, unknown>): void
  /** for tests: how often folders are looked at, and how often a service is asked */ every?: number; askEvery?: number
}
type Row = { id: number; kind: Kind; name: string; text: string; who: number; life: number; is_on: number; most: number; opts: string; mark: string; key: string | null; trouble: string | null; created_at: number }
type Opts = { results?: boolean; connection?: string; repo?: string; anyone?: boolean; from?: string[]; subject?: string; folder?: string }
type Marks = Record<string, string>
/** Something that happened. `key`: the same one is not taken twice. */
type Event = { key: string | null; title: string; text: string; link: string | null; files: FileRef[] }

const DAY = 86_400_000, EVERY = 15_000, ASK_EVERY = 60_000
const MAX_STARTS = 50, MAX_WORDS = 4000, KEEP_EVENTS = 1000, LAST = 5
export const MAX_CAME = 20_000
const MAX_FROM = 50, FROM = /^([^\s@<>,;"]{1,64}@)?[^\s@<>,;"]+\.[^\s@<>,;"]+$/
/** How long a mail that was read is kept for the next try, and how often one is tried that cannot be read. */
const HOLD = 3_600_000, TRIES = 3
const MAX_AT_ONCE = 20, MAX_NAMES = 2000, MAX_TITLE = 200
/** 0 in `who` stands for whoever fits best. */
const ANY = 0
const SCHEMA = `
CREATE TABLE IF NOT EXISTS starts (id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL, name TEXT NOT NULL, text TEXT NOT NULL, who INTEGER NOT NULL, life INTEGER NOT NULL, is_on INTEGER NOT NULL, most INTEGER NOT NULL, opts TEXT NOT NULL,
  /* up to where it was looked: the number of an issue, that of a mail, or each file as it was */ mark TEXT NOT NULL, /* of a program: only a hash */ key TEXT, trouble TEXT, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS events (id INTEGER PRIMARY KEY, start INTEGER NOT NULL REFERENCES starts(id) ON DELETE CASCADE, key TEXT, at INTEGER NOT NULL, title TEXT NOT NULL, job INTEGER NOT NULL, UNIQUE (start, key));
CREATE INDEX IF NOT EXISTS events_at ON events(start, at);
`
const hash = (s: string) => createHash('sha256').update(s).digest('hex')
const oneLine = (s: string, max: number) => { const l = s.replace(HIDDEN, ' ').replace(/\s+/g, ' ').trim(); return l.length > max ? `${l.slice(0, max - 1)}…` : l }
const clean = (s: string) => s.replace(/\r\n?/g, '\n').replace(HIDDEN, ' ').trim()
const bool = (v: unknown, what: string): boolean => { if (typeof v !== 'boolean') throw new No(`${what} must be true or false`); return v }
const OF_KIND: Record<Kind, string[]> = { call: ['results'], mail: ['connection', 'from', 'subject', 'anyone'], issues: ['connection', 'repo', 'anyone'], files: ['folder'] }
const isKind = (v: unknown): v is Kind => typeof v === 'string' && Object.hasOwn(OF_KIND, v)
const mb = (n: number) => `${Math.round(n / 1024 / 1024)} MB`

export class Starts {
  private readonly o: StartsOptions
  private readonly db: DatabaseSync
  /** one thing at a time: what is counted must not change in between */
  private last: Promise<unknown> = Promise.resolve()
  private timer: NodeJS.Timeout | null = null
  private closed = false
  private asked = 0
  /** each file as it was at the look before: one that is still being written is left alone */
  private readonly before = new Map<number, Marks>()
  /** mails that were read but could not be given yet: they are not fetched again each minute */
  private readonly held = new Map<number, { id: string; at: number; event: Event }>()
  /** how often a mail could not be read */
  private readonly failed = new Map<number, { id: string; n: number }>()

  constructor(o: StartsOptions) {
    this.o = o
    mkdirSync(dirname(o.db), { recursive: true })
    this.db = new DatabaseSync(o.db)
    this.db.exec(`PRAGMA busy_timeout = 5000; PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; ${SCHEMA}`)
  }
  start(): void {
    const next = () => { if (!this.closed) { this.timer = setTimeout(() => void this.look().finally(next), this.o.every ?? EVERY); this.timer.unref() } }
    next()
  }
  /** may be called more than once, like the closing of the web service */
  async close(): Promise<void> {
    this.closed = true
    if (this.timer) clearTimeout(this.timer)
    await this.last
    if (this.db.isOpen) this.db.close()
  }

  private one<T>(sql: string, ...a: (string | number | null)[]): T | undefined { return this.db.prepare(sql).get(...a) as T | undefined }
  private all<T>(sql: string, ...a: (string | number | null)[]): T[] { return this.db.prepare(sql).all(...a) as T[] }
  private run(sql: string, ...a: (string | number | null)[]) { return this.db.prepare(sql).run(...a) }
  private turn<T>(fn: () => Promise<T>): Promise<T> {
    const r = this.last.then(fn)
    this.last = r.catch(() => {})
    return r
  }
  private row(id: unknown): Row {
    const r = typeof id === 'number' ? this.one<Row>('SELECT * FROM starts WHERE id = ?', id) : undefined
    if (!r) throw new No('there is no such start', 404)
    return r
  }

  // ---- for the page
  private gone(r: Row): boolean { return r.who !== ANY && this.o.people.life(r.who)?.id !== r.life }
  private today(r: Row): number { return this.one<{ n: number }>('SELECT count(*) AS n FROM events WHERE start = ? AND at > ?', r.id, this.o.now() - DAY)!.n }
  private view(r: Row): StartView {
    const { folder, ...opts } = JSON.parse(r.opts) as Opts
    return { id: r.id, kind: r.kind, name: r.name, text: r.text, who: r.who === ANY ? 'fit' : r.who, gone: this.gone(r), on: r.is_on === 1, most: r.most, createdAt: r.created_at, ...opts, ...(folder === undefined ? {} : { folder }), today: this.today(r), trouble: r.is_on ? r.trouble : null,
      last: this.all<{ at: number; title: string; job: number }>('SELECT at, title, job FROM events WHERE start = ? ORDER BY id DESC LIMIT ?', r.id, LAST).map((e) => ({ ...e })) }
  }
  list(): StartView[] { return this.all<Row>('SELECT * FROM starts ORDER BY id DESC').map((r) => this.view(r)) }
  /** The folders that can be chosen; null when no folder is watched on this computer. */
  folders(): string[] | null {
    if (!this.o.watch) return null
    try { return ['', ...readdirSync(this.o.watch, { withFileTypes: true }).filter((d) => d.isDirectory() && !d.name.startsWith('.')).map((d) => d.name).sort().slice(0, 200)] } catch { return null }
  }

  /** What was said of one, checked; `had`: what stays when nothing is said of it. */
  private async read(v: Record<string, unknown>, kind: Kind, had?: Row): Promise<{ name: string; text: string; who: number; life: number; most: number; opts: Opts }> {
    only(v, ['name', 'text', 'who', 'on', 'most', 'namesOk', ...OF_KIND[kind], ...(had ? [] : ['kind'])])
    const words = v.text === undefined && had ? had.text : text(v.text, 'what should be done', MAX_WORDS)
    if (!words) throw new No('say what should be done')
    const name = v.name === undefined && had ? had.name : line(v.name, 'the name', 60), most = v.most ?? had?.most ?? 10
    if (typeof most !== 'number' || !Number.isInteger(most) || most < 1 || most > 500) throw new No('the most for a day must be a whole number from 1 to 500')
    const who = v.who ?? (had ? (had.who === ANY ? 'fit' : had.who) : 'fit')
    // one that lives no more must not be in the way of switching it off
    const l = had && v.who === undefined && v.text === undefined ? { creature: had.who, life: had.life } : this.o.jobs.check(words, who, v.namesOk) ?? { creature: ANY, life: 0 }
    return { name, text: words, who: l.creature, life: l.life, most, opts: this.opts(v, kind, had ? JSON.parse(had.opts) as Opts : {}) }
  }
  private opts(v: Record<string, unknown>, kind: Kind, had: Opts): Opts {
    if (kind === 'call') return { results: bool(v.results ?? had.results ?? false, 'results') }
    if (kind === 'issues') {
      const connection = v.connection ?? had.connection, repo = typeof v.repo === 'string' ? v.repo.trim().replace(/^https?:\/\/[^/]+\//, '').replace(/(\.git|\/issues)?\/*$/, '') : had.repo
      if (typeof connection !== 'string') throw new No('say through which connection')
      if (typeof repo !== 'string' || !/^[\w.-]+\/[\w.-]+$/.test(repo)) throw new No('the project must be like owner/project')
      return { connection, repo, anyone: bool(v.anyone ?? had.anyone ?? false, 'anyone') }
    }
    if (kind === 'mail') {
      const connection = v.connection ?? had.connection, anyone = bool(v.anyone ?? had.anyone ?? false, 'anyone'), given = v.from ?? had.from ?? []
      if (typeof connection !== 'string') throw new No('say through which connection')
      if (!Array.isArray(given) || given.length > MAX_FROM || !given.every((x) => typeof x === 'string')) throw new No(`from must be a list of up to ${MAX_FROM} addresses`)
      const from = [...new Set((given as string[]).map((x) => x.trim().toLowerCase().replace(/^@/, '')))], bad = from.find((x) => !FROM.test(x))
      if (bad !== undefined) throw new No(`${JSON.stringify(oneLine(bad, 80))} is not an address like ann@example.org, or example.org for everybody there`)
      if (!anyone && !from.length) throw new No('say whose mails count')
      return { connection, from, subject: v.subject === undefined ? had.subject ?? '' : oneLine(text(v.subject, 'the words in the subject', 200), 200), anyone }
    }
    const folder = v.folder ?? had.folder ?? ''
    if (!this.o.watch) throw new No('no folder is watched on this computer', 409)
    if (typeof folder !== 'string') throw new No('folder must be the name of a folder')
    this.at(folder)
    return { folder }
  }
  /** How things are now: only what comes after that starts something. */
  private async markNow(kind: Kind, o: Opts, id?: number): Promise<string> {
    if (kind === 'issues') return String(Math.max(0, ...(await this.issues(o)).map((n) => n.n)))
    if (kind === 'mail') return (await this.connect({ do: 'connection-mails', id: o.connection!, mark: null })).mails!.mark
    if (kind === 'files') { if (id !== undefined) this.before.delete(id); return JSON.stringify(this.filesIn(this.at(o.folder!))) }
    return ''
  }
  async add(v: unknown): Promise<{ start: StartView; key?: string }> {
    if (!isObj(v) || !isKind(v.kind)) throw new No('kind must be call, mail, issues or files')
    const kind = v.kind, x = await this.read(v, kind), mark = await this.markNow(kind, x.opts), key = kind === 'call' ? this.newKey() : undefined
    if (this.one<{ n: number }>('SELECT count(*) AS n FROM starts')!.n >= MAX_STARTS) throw new No(`there can be ${MAX_STARTS} of them`, 409)
    const id = Number(this.run('INSERT INTO starts (kind, name, text, who, life, is_on, most, opts, mark, key, created_at) VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?)', kind, x.name, x.text, x.who, x.life, x.most, JSON.stringify(x.opts), mark, key ? hash(key) : null, this.o.now()).lastInsertRowid)
    this.o.log({ do: 'start-added', ok: true, start: id, kind })
    return { start: this.view(this.row(id)), ...(key ? { key } : {}) }
  }
  change(id: number, v: unknown): Promise<StartView> {
    if (!isObj(v)) throw new No('say what to change')
    return this.turn(async () => {
      const r = this.row(id), x = await this.read(v, r.kind, r), on = v.on === undefined ? r.is_on === 1 : bool(v.on, 'on')
      const opts = JSON.stringify(x.opts), where = (o: Opts) => JSON.stringify([o.connection, o.repo, o.folder])
      const anew = on && (!r.is_on || where(x.opts) !== where(JSON.parse(r.opts) as Opts)), mark = anew ? await this.markNow(r.kind, x.opts, r.id) : r.mark
      this.run('UPDATE starts SET name = ?, text = ?, who = ?, life = ?, most = ?, opts = ?, is_on = ?, mark = ?, trouble = NULL WHERE id = ?', x.name, x.text, x.who, x.life, x.most, opts, on ? 1 : 0, mark, r.id)
      this.held.delete(r.id); this.failed.delete(r.id)
      this.o.log({ do: 'start-changed', ok: true, start: r.id, ...(v.on === undefined ? {} : { on }) })
      return this.view(this.row(id))
    })
  }
  /** Its jobs stay. */
  remove(id: number): Promise<{ id: number }> {
    return this.turn(async () => { this.row(id); this.run('DELETE FROM starts WHERE id = ?', id); for (const m of [this.before, this.held, this.failed]) m.delete(id); this.o.log({ do: 'start-removed', ok: true, start: id }); return { id } })
  }
  private newKey(): string { return `evoflock_${randomBytes(32).toString('base64url')}` }
  /** The old key opens nothing from now on. */
  rekey(id: number): { start: StartView; key: string } {
    if (this.row(id).kind !== 'call') throw new No('only a program has a key')
    const key = this.newKey()
    this.run('UPDATE starts SET key = ? WHERE id = ?', hash(key), id)
    this.o.log({ do: 'start-key', ok: true, start: id })
    return { start: this.view(this.row(id)), key }
  }

  // ---- something happened
  /** Gives the job, or the one this had begun before. Inside a turn. */
  private async happened(r: Row, e: Event): Promise<{ job: number; again: boolean }> {
    const had = e.key === null ? undefined : this.one<{ job: number }>('SELECT job FROM events WHERE start = ? AND key = ?', r.id, e.key)
    if (had) return { job: had.job, again: true }
    if (this.gone(r)) throw new No('whoever did this is not there any more; choose somebody else', 409)
    this.room(r)
    const title = oneLine(e.title, MAX_TITLE)
    const job = await this.o.jobs.begin({ text: r.text, who: r.who === ANY ? 'fit' : r.who, files: e.files }, { start: r.id, name: r.name, title, text: clean(e.text), link: e.link })
    this.run('INSERT INTO events (start, key, at, title, job) VALUES (?, ?, ?, ?, ?)', r.id, e.key, this.o.now(), title, job.id)
    this.run('DELETE FROM events WHERE start = ? AND id <= (SELECT id FROM events WHERE start = ? ORDER BY id DESC LIMIT 1 OFFSET ?)', r.id, r.id, KEEP_EVENTS)
    return { job: job.id, again: false }
  }
  private room(r: Row): void { if (this.today(r) >= r.most) throw new No(`it began ${r.most} ${r.most === 1 ? 'job' : 'jobs'} in the last 24 hours, which is the most you allowed`, 429) }

  // ---- a program
  /** The start whose key this is. Whether there is one of this number is not told. */
  private keyed(id: number, key: string | undefined): Row {
    const r = this.one<Row>('SELECT * FROM starts WHERE id = ?', id), given = Buffer.from(hash(key ?? '')), kept = Buffer.from(r?.key ?? hash(randomBytes(16).toString('hex')))
    if (!key || !timingSafeEqual(given, kept) || !r) throw new No('this needs the key of this address', 401)
    return r
  }
  /** Throws when the key does not open this. Asked before anything of the body is read. */
  mayCall(id: number, key: string | undefined): void { this.keyed(id, key) }
  call(id: number, key: string | undefined, e: { title: string; text: string; once: string | null }): Promise<{ job: number; again: boolean }> {
    return this.turn(async () => {
      const r = this.keyed(id, key)
      if (!r.is_on) throw new No('this is switched off', 409)
      if (e.text.length > MAX_CAME) throw new No(`the text may have ${MAX_CAME} characters`, 413)
      return this.happened(r, { key: e.once, title: e.title || `A call from ${r.name}`, text: e.text, link: null, files: [] })
    })
  }
  /** What came of a job that this program began. */
  resultOf(id: number, key: string | undefined, job: number) {
    const r = this.keyed(id, key)
    if (!(JSON.parse(r.opts) as Opts).results) throw new No('this key may not read results', 403)
    if (!this.one('SELECT 1 AS y FROM events WHERE start = ? AND job = ?', r.id, job)) throw new No('no such job', 404)
    const j = this.o.jobs.get(job), o = ['ready', 'good'].includes(j.state) ? j.run?.result : null
    return { job: j.id, state: j.state, done: !!o, result: o ? { title: o.title, about: o.about, text: o.text, items: o.items, files: o.files.map(({ name, size }) => ({ name, size })) } : null }
  }

  // ---- looked at again and again
  /** One look at everything that has to be looked at. */
  async look(): Promise<void> {
    const ask = this.o.now() - this.asked >= (this.o.askEvery ?? ASK_EVERY)
    if (ask) this.asked = this.o.now()
    for (const { id } of this.all<{ id: number }>("SELECT id FROM starts WHERE is_on = 1 AND kind != 'call' ORDER BY id")) await this.turn(async () => {
      const r = this.one<Row>('SELECT * FROM starts WHERE id = ? AND is_on = 1', id)
      if (this.closed || !r || (r.kind !== 'files' && !ask)) return
      let trouble: string | null = null
      try { await (r.kind === 'issues' ? this.lookIssues(r) : r.kind === 'mail' ? this.lookMail(r) : this.lookFiles(r)) } catch (err) {
        if (!(err instanceof No)) console.error('starts:', err)
        trouble = err instanceof No ? err.message : 'it failed; the log has the details'
      }
      if (trouble !== r.trouble) this.run('UPDATE starts SET trouble = ? WHERE id = ?', trouble, id)
    }).catch((err) => console.error('starts:', err))
  }
  private async connect(c: ConnectionCommand): Promise<ConnectionAnswer> {
    const r = await this.o.send(c).catch(() => null)
    if (!r?.ok || !r.connect) throw new No(r?.error ?? 'the connections cannot be reached right now', r?.status ?? 502)
    return r.connect
  }
  private async issues(o: Opts) { return (await this.connect({ do: 'connection-news', id: o.connection!, repo: o.repo })).news! }
  private async lookIssues(r: Row): Promise<void> {
    const o = JSON.parse(r.opts) as Opts, from = Number(r.mark)
    for (const n of (await this.issues(o)).filter((x) => x.n > from)) {
      if (n.open && (o.anyone || n.belongs)) await this.happened(r, { key: `${o.repo}#${n.n}`, title: `Issue ${n.n} in ${o.repo}: ${n.title}`, text: `Written by ${n.by}\n\n${n.text}`, link: n.link, files: [] })
      this.run('UPDATE starts SET mark = ? WHERE id = ?', String(n.n), r.id)
    }
  }

  private async lookMail(r: Row): Promise<void> {
    // before the mailbox is asked: what waits there is found later just as well
    if (this.gone(r)) throw new No('whoever did this is not there any more; choose somebody else', 409)
    this.room(r)
    const o = JSON.parse(r.opts) as Opts, keep = (mark: string) => { if (mark !== r.mark) this.run('UPDATE starts SET mark = ? WHERE id = ?', mark, r.id) }
    const { mark, mails } = (await this.connect({ do: 'connection-mails', id: o.connection!, mark: r.mark })).mails!, validity = mark.split(':')[0]
    for (const m of mails) {
      if (this.closed) return
      if ((o.anyone || o.from!.some((f) => (f.includes('@') ? m.at === f : m.at.endsWith(`@${f}`)))) && m.subject.toLowerCase().includes(o.subject!.toLowerCase())) {
        this.room(r)
        const had = this.held.get(r.id), event = had?.id === m.id && this.o.now() - had.at < HOLD ? had.event : await this.letter(r.id, o.connection!, m)
        if (event) { this.held.set(r.id, { id: m.id, at: had?.event === event ? had.at : this.o.now(), event }); await this.happened(r, event) }
        this.held.delete(r.id); this.failed.delete(r.id)
      }
      keep(`${validity}:${m.uid}`)
    }
    keep(mark)
  }
  /** A mail with what it says and copies of its files; null when it is not there any more. */
  private async letter(start: number, connection: string, m: NewMail): Promise<Event | null> {
    const title = `E-mail from ${m.from || 'nobody'}: ${m.subject || 'without a subject'}`, head = `From: ${m.from}\nSubject: ${m.subject}\nIts id in the mailbox: ${m.id}`
    let said
    try { said = (await this.connect({ do: 'connection-mail', id: connection, mail: m.id })).mail! } catch (err) {
      if (!(err instanceof No)) throw err
      if (err.status === 404) return null
      // one that cannot be read must not be in the way of all that come after it
      const n = (this.failed.get(start)?.id === m.id ? this.failed.get(start)!.n : 0) + 1
      this.failed.set(start, { id: m.id, n })
      if (n < TRIES) throw err
      return { key: `${connection} ${m.id}`, title, text: `${head}\n\n[What it says could not be read.]`, link: null, files: [] }
    }
    const chat = this.o.chat(), files: FileRef[] = [], not: string[] = []
    for (const f of said.files) try {
      const body = Buffer.from((await this.connect({ do: 'connection-mail', id: connection, mail: m.id, file: f.number })).file!, 'base64'), id = chat.newFileId()
      writeFileSync(chat.fileAt(id), body, { mode: 0o640 })
      files.push(chat.keep(id, null, f.name, body.length))
    } catch (err) { if (!(err instanceof No)) throw err; not.push(`${oneLine(f.name, 200)} (${oneLine(err.message, 200)})`) }
    if (said.more) not.push(`${said.more} more`)
    const end = not.length ? `\n\n[Files that could not be passed on: ${not.join(', ')}]` : '', most = MAX_CAME - head.length - end.length - 20
    return { key: `${connection} ${m.id}`, title, text: `${head}\n\n${said.text.length > most ? `${said.text.slice(0, most)}\n[cut here]` : said.text}${end}`, link: null, files }
  }

  /** The folder itself, without a way out of the one that is watched. */
  private at(folder: string): string {
    try {
      const root = realpathSync(this.o.watch!), at = realpathSync(join(root, folder))
      if ((at === root || at.startsWith(root + sep)) && statSync(at).isDirectory()) return at
    } catch { /* said below */ }
    throw new No(folder ? `there is no folder ${JSON.stringify(folder)} to look in` : 'the folder to look in cannot be read', 409)
  }
  /** Each file right in it, by name, as it is now. Links and hidden files are left out. */
  private filesIn(at: string): Marks {
    const out: [string, string][] = []
    let names: string[]
    try { names = readdirSync(at).filter((n) => !n.startsWith('.')) } catch { throw new No('the folder to look in cannot be read', 409) }
    if (names.length > MAX_NAMES) throw new No(`there are more than ${MAX_NAMES} files in this folder`, 409)
    for (const n of names) try { const s = lstatSync(join(at, n)); if (s.isFile() && s.size > 0) out.push([n, `${s.mtimeMs} ${s.size}`]) } catch { /* it just went */ }
    return Object.fromEntries(out)
  }
  private async lookFiles(r: Row): Promise<void> {
    const at = this.at((JSON.parse(r.opts) as Opts).folder!), now = this.filesIn(at), had = JSON.parse(r.mark) as Marks, before = this.before.get(r.id)
    this.before.set(r.id, now)
    const has = (m: Marks, n: string) => (Object.hasOwn(m, n) ? m[n] : undefined)
    // what is gone is forgotten: when it comes again, it is new
    const mark: Marks = Object.fromEntries(Object.entries(had).filter(([n]) => has(now, n) !== undefined)), keep = () => this.run('UPDATE starts SET mark = ? WHERE id = ?', JSON.stringify(mark), r.id)
    const fresh = Object.keys(now).filter((n) => now[n] !== has(had, n) && before && now[n] === has(before, n)).sort().slice(0, MAX_AT_ONCE)
    if (Object.keys(mark).length !== Object.keys(had).length) keep()
    if (!fresh.length) return
    if (this.gone(r)) throw new No('whoever did this is not there any more; choose somebody else', 409)
    // before anything is copied
    this.room(r)
    const files: FileRef[] = [], lines: string[] = []
    for (const n of fresh) {
      const f = await this.bring(join(at, n), n)
      if (typeof f !== 'string') files.push(f)
      lines.push(`${has(had, n) === undefined ? 'New' : 'Changed'}: ${oneLine(n, 200)}${typeof f === 'string' ? ` (${f})` : ''}`)
    }
    const folder = (JSON.parse(r.opts) as Opts).folder
    await this.happened(r, { key: null, title: fresh.length === 1 ? lines[0]! : `${fresh.length} new or changed files${folder ? ` in ${folder}` : ''}`, text: lines.join('\n'), link: null, files })
    for (const n of fresh) mark[n] = now[n]!
    keep()
  }
  /** A copy for whoever does the job, or why there is none. */
  private async bring(path: string, name: string): Promise<FileRef | string> {
    const chat = this.o.chat(), id = chat.newFileId()
    let fd: number
    // what was a file a moment ago may be a link by now
    try { fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK) } catch { return 'it could not be read' }
    try {
      const s = fstatSync(fd), most = chat.roomFor(null)
      if (!s.isFile()) return 'it could not be read'
      if (s.size > most) return `too large to pass on: more than ${mb(most)}`
      let size = 0
      // no more than was there when it was looked at
      await pipeline(createReadStream(path, { fd, autoClose: false, start: 0, end: s.size - 1 }), async function* (from) { for await (const b of from) { size += (b as Buffer).length; yield b } }, createWriteStream(chat.fileAt(id), { mode: 0o640 }))
      return chat.keep(id, null, name, size)
    } catch (err) { rmSync(chat.fileAt(id), { force: true }); if (!(err instanceof No)) console.error('starts: a file', (err as Error).message); return 'it could not be passed on' } finally { closeSync(fd) }
  }
}
