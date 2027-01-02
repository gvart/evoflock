import { statements } from './statements.ts'
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { closeSync, constants, createReadStream, createWriteStream, fstatSync, lstatSync, mkdirSync, openSync, readdirSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, sep } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { pipeline } from 'node:stream/promises'
import { No, type Chat, type FileRef, type Life, type People } from './chat.ts'
import type { NewMail } from './connection-mail.ts'
import type { ConnectionAnswer, ConnectionCommand } from './connections.ts'
import { PROJECT, type NewsAsk, type NewsItem } from './github-news.ts'
import type { Result } from './helper.ts'
import type { Came, JobView } from './jobs.ts'
import { HIDDEN, isObj, line, only, text } from './projects.ts'
import { online, visit, type Visit } from './site-visit.ts'

/** What starts a job by itself (KEEPER_DATA/starts.db): a call from another program, a new e-mail, something on
 *  GitHub (an issue, a pull request, a label, a build that failed), a website that stops answering, a new or changed file in a folder. The owner says once what should be done and by whom; each time it happens, that is given as a job.
 *
 *  What comes from outside is never taken for the owner's words (Jobs.give), and each start has a most for a day, as jobs
 *  cost money and others decide how often something happens. What is over that is not lost: it waits, but for a call, which
 *  is told so. What happens while a start is off is left out. */

export type Kind = 'call' | 'mail' | 'issues' | 'pulls' | 'labels' | 'builds' | 'site' | 'files' | /** a start that an extension from a repository names, and that its person switched on */ 'extension'
export type StartView = {
  id: number; kind: Kind; name: string; text: string; who: number | 'fit'; /** whoever it was for lives no more */ gone: boolean; on: boolean; most: number; createdAt: number
  /** call: the program may read what came of its jobs */ results?: boolean
  /** mail and what is on GitHub */ connection?: string; /** also what strangers wrote: people who do not belong to the project, or who are not in `from` */ anyone?: boolean
  /** what is on GitHub */ repo?: string; /** labels */ label?: string; /** builds: '' is the main one, '*' every one */ branch?: string
  /** site */ url?: string; /** for how many minutes it must be gone */ after?: number; /** it is gone now, and that was told */ down?: { since: number; why: string } | null
  /** mail: whose mails count, as addresses or what stands after the @ */ from?: string[]; /** words that must be in the subject */ subject?: string
  /** files: below the folder that is watched; '' is that itself */ folder?: string
  /** extension: whose start it is and which; `what` is the start as it was when it was switched on; `off`: it was switched off here, because an update changed it or took it away */ extension?: string; part?: string; what?: string; off?: 'changed' | 'gone'
  /** what comes in becomes a step of this team project, for whoever is in charge of it, and no job */ project?: number
  /** jobs in the last 24 hours */ today: number; /** why nothing comes of it now */ trouble: string | null; /** since when, */ since: number | null; /** and whether it is for the person to see to: a short trouble passes by itself */ stuck: boolean; /** call: how often it was refused since then */ refused?: number; last: { at: number; title: string; job: number }[]
}
export type StartsOptions = {
  db: string; now(): number; chat(): Chat; people: People
  jobs: { check(text: string, who: unknown, namesOk: unknown): Life | null; begin(v: { text: string; who: number | 'fit'; files: FileRef[] }, came: Came): Promise<JobView>; begunBy(start: number, key: string): number | null; get(id: number): JobView }
  /** the helper, which has the connections */ send(c: ConnectionCommand): Promise<Result>
  /** the projects of teams, which can take what comes in as a step: its number there */ tickets?: { /** one that is open and the same: then it is counted there */ again?(project: number, v: { title: string; from: string }): number | null; add(project: number, v: { title: string; text: string; link: string | null; from: string }): number; has(project: number): boolean
    /** those that were handed over with a project at GitHub and hear nothing yet of what happens there; `hears` keeps that they do from now on */ handed?(): { project: number; name: string; repo: string; lead: number; team: number[] }[]; hears?(project: number): void }
  /** the folder whose files can start something; without it none can */ watch?: string
  log(payload: Record<string, unknown>): void
  /** for tests: how often folders are looked at, and how often a service is asked */ every?: number; askEvery?: number; /** for tests: this computer counts as one at home, and whether there is an internet */ self?: boolean; online?(): Promise<boolean>
}
type Row = { id: number; kind: Kind; name: string; text: string; who: number; life: number; is_on: number; most: number; opts: string; mark: string; key: string | null; trouble: string | null; trouble_at: number | null; refused: number; created_at: number }
type Opts = { extension?: string; part?: string; /** what comes in goes to this project of a team as a step, in place of a job for one agent */ project?: number; results?: boolean; connection?: string; repo?: string; anyone?: boolean; from?: string[]; subject?: string; folder?: string; label?: string; branch?: string; url?: string; after?: number }
/** Of a website: whether it stands at home, how often in a row it did not answer and did again, and since when it is gone. `told`: that began its job. */
type SiteMark = { inside: boolean; at: number; fails: number; back: number; since: number; why: string; told: boolean }
/** Of builds: those that had failed already, and up to when they had. */
type BuildMark = { since: number; seen: string[] }
type Marks = Record<string, string>
/** Of a start of an extension: the start as it was when it was switched on, and each thing by its id with how it was. */
type PartMark = { what: string; seen: Record<string, string>; off?: 'changed' | 'gone' }
/** Something that happened. `key`: the same one is not taken twice. */
type Event = { key: string | null; /** what it was, where it may happen again just so: only for a job whose beginning was cut off */ mark?: string; title: string; text: string; link: string | null; files: FileRef[] }

/** `alone`: this home was not on the internet when it was asked */
type Visited = Visit & { url: string; alone?: true }

const DAY = 86_400_000, EVERY = 15_000, ASK_EVERY = 60_000
const MAX_STARTS = 50, MAX_WORDS = 4000, KEEP_EVENTS = 1000, LAST = 5
export const MAX_CAME = 20_000
const MAX_FROM = 50, FROM = /^([^\s@<>,;"]{1,64}@)?[^\s@<>,;"]+\.[^\s@<>,;"]+$/
/** How long a mail that was read is kept for the next try, and how often one is tried that cannot be read. */
const HOLD = 3_600_000, TRIES = 3
const MAX_AT_ONCE = 20, MAX_NAMES = 2000, MAX_TITLE = 200
/** A trouble that lasts so long does not pass by itself: a service that is away for a moment is no matter for anybody. */
const LASTS = 30 * 60_000
const NOBODY = 'whoever did this is not there any more; choose somebody else'
/** How the words begin that say that it is enough for a day. */
const FULL = 'it began '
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
const OF_KIND: Record<Kind, string[]> = { call: ['results'], mail: ['connection', 'from', 'subject', 'anyone'], issues: ['connection', 'repo', 'anyone'], pulls: ['connection', 'repo', 'anyone'], labels: ['connection', 'repo', 'label'], builds: ['connection', 'repo', 'branch'], site: ['url', 'after'], files: ['folder'], extension: ['extension', 'part'] }
const isKind = (v: unknown): v is Kind => typeof v === 'string' && Object.hasOwn(OF_KIND, v)
/** What is asked of GitHub. A label is only put on by the project's own people, and a build of a stranger's copy never counts. */
const HUB: Kind[] = ['issues', 'pulls', 'labels', 'builds'], onHub = (k: Kind) => HUB.includes(k)
/** A job that is not over yet. */
const AT_IT = ['given', 'working', 'asks', 'later']
/** A computer that slept, or was off, has not seen how it was meanwhile. */
const SLEPT = 5 * 60_000, MAX_AFTER = 1440, KEEP_SEEN = 300
/** What a site is called: never what stands after a ?, which may be a key. */
const siteName = (url: string) => { const u = new URL(url); return `${u.host}${u.pathname === '/' ? '' : u.pathname}` }
const mb = (n: number) => `${Math.round(n / 1024 / 1024)} MB`

export class Starts {
  private readonly o: StartsOptions
  private readonly db: DatabaseSync
  private prepared!: ReturnType<typeof statements>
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
    this.prepared = statements(this.db)
    this.db.exec(`PRAGMA busy_timeout = 5000; PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; ${SCHEMA}`)
    const has = new Set(this.all<{ name: string }>("SELECT name FROM pragma_table_info('starts')").map((c) => c.name))
    if (!has.has('trouble_at')) this.db.exec('ALTER TABLE starts ADD COLUMN trouble_at INTEGER')
    if (!has.has('refused')) this.db.exec('ALTER TABLE starts ADD COLUMN refused INTEGER NOT NULL DEFAULT 0')
    // also what an older version wrote, which knows nothing of the time
    this.run('UPDATE starts SET trouble_at = ? WHERE trouble IS NOT NULL AND trouble_at IS NULL', o.now())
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

  private one<T>(sql: string, ...a: (string | number | null)[]): T | undefined { return this.prepared(sql).get(...a) as T | undefined }
  private all<T>(sql: string, ...a: (string | number | null)[]): T[] { return this.prepared(sql).all(...a) as T[] }
  private run(sql: string, ...a: (string | number | null)[]) { return this.prepared(sql).run(...a) }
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
  /** What a clock that was ahead wrote does not count until then. */
  private today(r: Row): number { const t = this.o.now(); return this.one<{ n: number }>('SELECT count(*) AS n FROM events WHERE start = ? AND at > ? AND at < ?', r.id, t - DAY, t + DAY)!.n }
  private view(r: Row): StartView {
    const trouble = r.is_on && !(r.trouble && this.passed(r)) ? r.trouble : null, { folder, ...opts } = JSON.parse(r.opts) as Opts, site = r.kind === 'site' ? JSON.parse(r.mark) as SiteMark : null, part = r.kind === 'extension' ? JSON.parse(r.mark) as PartMark : null
    return { id: r.id, kind: r.kind, name: r.name, text: r.text, who: r.who === ANY ? 'fit' : r.who, gone: this.gone(r), on: r.is_on === 1, most: r.most, createdAt: r.created_at, ...opts, ...(folder === undefined ? {} : { folder }), ...(part ? { what: part.what, ...(part.off && !r.is_on ? { off: part.off } : {}) } : {}), ...(site ? { down: r.is_on && site.told ? { since: site.since, why: site.why } : null } : {}), today: this.today(r), trouble, since: trouble === null ? null : r.trouble_at, stuck: trouble !== null && (this.gone(r) || this.o.now() - (r.trouble_at ?? 0) >= LASTS), ...(r.kind === 'call' && trouble !== null && r.refused ? { refused: r.refused } : {}),
      last: this.all<{ at: number; title: string; job: number }>('SELECT at, title, job FROM events WHERE start = ? ORDER BY id DESC LIMIT ?', r.id, LAST).map((e) => ({ ...e })) }
  }
  /** Calls are refused and not looked at again, so what kept one out is over as soon as the next would get in. */
  private passed(r: Row): boolean { return r.kind === 'call' && r.trouble!.startsWith(FULL) && this.today(r) < r.most }
  /** Keeps what is wrong, and since when: as long as anything is, it is the same trouble. */
  private wrong(r: Row, trouble: string | null, refused = 0): void {
    if (trouble === r.trouble && !refused) return
    this.run('UPDATE starts SET trouble = ?, trouble_at = ?, refused = ? WHERE id = ?', trouble, trouble === null ? null : r.trouble === null ? this.o.now() : r.trouble_at ?? this.o.now(), trouble === null ? 0 : r.refused + refused, r.id)
  }
  list(): StartView[] { return this.all<Row>('SELECT * FROM starts ORDER BY id DESC').map((r) => this.view(r)) }
  /** The folders that can be chosen; null when no folder is watched on this computer. */
  folders(): string[] | null {
    if (!this.o.watch) return null
    try { return ['', ...readdirSync(this.o.watch, { withFileTypes: true }).filter((d) => d.isDirectory() && !d.name.startsWith('.')).map((d) => d.name).sort().slice(0, 200)] } catch { return null }
  }

  /** What was said of one, checked; `had`: what stays when nothing is said of it. */
  private async read(v: Record<string, unknown>, kind: Kind, had?: Row): Promise<{ name: string; text: string; who: number; life: number; most: number; opts: Opts }> {
    only(v, ['name', 'text', 'who', 'on', 'most', 'namesOk', 'project', ...OF_KIND[kind], ...(had ? [] : ['kind'])])
    const words = v.text === undefined && had ? had.text : text(v.text, 'what should be done', MAX_WORDS)
    if (!words) throw new No('say what should be done')
    const name = v.name === undefined && had ? had.name : line(v.name, 'the name', 60), most = v.most ?? had?.most ?? 10
    if (typeof most !== 'number' || !Number.isInteger(most) || most < 1 || most > 500) throw new No('the most for a day must be a whole number from 1 to 500')
    const who = v.who ?? (had ? (had.who === ANY ? 'fit' : had.who) : 'fit')
    // one that lives no more must not be in the way of switching it off
    const l = had && v.who === undefined && v.text === undefined ? { creature: had.who, life: had.life } : this.o.jobs.check(words, who, v.namesOk) ?? { creature: ANY, life: 0 }
    const was = had ? JSON.parse(had.opts) as Opts : {}, project = v.project === null ? undefined : v.project ?? was.project
    if (project !== undefined && (typeof project !== 'number' || !this.o.tickets?.has(project))) throw new No('there is no such project of a team that is open')
    return { name, text: words, who: l.creature, life: l.life, most, opts: { ...this.opts(v, kind, was), ...(project === undefined ? {} : { project }) } }
  }
  private opts(v: Record<string, unknown>, kind: Kind, had: Opts): Opts {
    if (kind === 'call') return { results: bool(v.results ?? had.results ?? false, 'results') }
    if (kind === 'extension') {
      const extension = v.extension ?? had.extension, part = v.part ?? had.part
      if (typeof extension !== 'string' || typeof part !== 'string' || extension.length > 100 || part.length > 100) throw new No('say which start of which extension')
      if (this.all<Row>("SELECT * FROM starts WHERE kind = 'extension'").some((r) => { const o = JSON.parse(r.opts) as Opts; return o.extension === extension && o.part === part && (had.extension !== extension || had.part !== part) })) throw new No('this start is here already', 409)
      return { extension, part }
    }
    if (onHub(kind)) {
      const connection = v.connection ?? had.connection, repo = typeof v.repo === 'string' ? v.repo.trim().replace(/^https?:\/\/[^/]+\//, '').replace(/(\.git|\/(issues|pulls|actions|labels))?\/*$/, '') : had.repo
      if (typeof connection !== 'string') throw new No('say through which connection')
      if (typeof repo !== 'string' || !PROJECT.test(repo)) throw new No('the project must be like owner/project')
      if (kind === 'labels') { const label = line(v.label ?? had.label, 'the label', 100); return { connection, repo, label } }
      if (kind === 'builds') {
        const branch = typeof (v.branch ?? had.branch ?? '') === 'string' ? String(v.branch ?? had.branch ?? '').trim() : null
        if (branch === null || branch.length > 200 || (branch !== '*' && /[\s~^:?*[\\\u0000-\u001f\u007f]/.test(branch))) throw new No('that is not the name of a branch')
        return { connection, repo, branch }
      }
      return { connection, repo, anyone: bool(v.anyone ?? had.anyone ?? false, 'anyone') }
    }
    if (kind === 'site') {
      const given = v.url ?? had.url, u = typeof given === 'string' && given.length <= 500 && /^https?:\/\//i.test(given.trim()) ? URL.parse(given.trim()) : null, after = v.after ?? had.after ?? 5
      if (!u?.hostname) throw new No('the address must begin with https:// or http://')
      if (u.username || u.password) throw new No('leave out the name and the password: they would not be locked')
      if (typeof after !== 'number' || !Number.isInteger(after) || after < 1 || after > MAX_AFTER) throw new No(`after must be 1 to ${MAX_AFTER} minutes`)
      u.hash = ''
      return { url: u.href, after }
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
    if (kind === 'builds') { const { news } = await this.news(o, 'builds'); return JSON.stringify({ since: Math.max(0, ...news.map((n) => n.at)), seen: news.map((n) => `${n.n}.${n.attempt}`) } satisfies BuildMark) }
    if (kind === 'labels') await this.news(o, 'label')
    if (onHub(kind)) return String((await this.news(o, kind as NewsAsk['what'])).upTo)
    if (kind === 'site') {
      const r = await visit(o.url!, { self: this.o.self ?? false })
      if (!r.ok) throw new No(`${siteName(o.url!)} does not answer now: ${r.why}. It can be watched as soon as it does`, 409)
      return JSON.stringify({ inside: r.inside, at: this.o.now(), fails: 0, back: 0, since: 0, why: '', told: false } satisfies SiteMark)
    }
    if (kind === 'mail') return (await this.connect({ do: 'connection-mails', id: o.connection!, mark: null })).mails!.mark
    if (kind === 'extension') { const l = await this.partNow(o); return JSON.stringify({ what: l.what, seen: Object.fromEntries(l.items.map((i) => [i.id, i.key])) } satisfies PartMark) }
    if (kind === 'files') { if (id !== undefined) this.before.delete(id); return JSON.stringify(this.filesIn(this.at(o.folder!))) }
    return ''
  }
  async add(v: unknown): Promise<{ start: StartView; key?: string }> {
    if (!isObj(v) || !isKind(v.kind)) throw new No('kind must be call, mail, issues, pulls, labels, builds, site, files or extension')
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
      const opts = JSON.stringify(x.opts), where = (o: Opts) => JSON.stringify([o.connection, o.repo, o.folder, o.label, o.branch, o.url, o.extension, o.part])
      const anew = on && (!r.is_on || where(x.opts) !== where(JSON.parse(r.opts) as Opts)), mark = anew ? await this.markNow(r.kind, x.opts, r.id) : r.mark
      this.run('UPDATE starts SET name = ?, text = ?, who = ?, life = ?, most = ?, opts = ?, is_on = ?, mark = ?, trouble = NULL, trouble_at = NULL, refused = 0 WHERE id = ?', x.name, x.text, x.who, x.life, x.most, opts, on ? 1 : 0, mark, r.id)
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
    const title = oneLine(e.title, MAX_TITLE), mark = e.key ?? e.mark
    // the job began, and this home fell over before that was noted here
    const begun = mark === undefined ? null : this.o.jobs.begunBy(r.id, mark)
    if (begun !== null && !this.one('SELECT 1 AS y FROM events WHERE start = ? AND job = ?', r.id, begun)) {
      this.run('INSERT INTO events (start, key, at, title, job) VALUES (?, ?, ?, ?, ?)', r.id, e.key, this.o.now(), title, begun)
      return { job: begun, again: true }
    }
    if (this.gone(r)) throw new No(NOBODY, 409)
    const { project } = JSON.parse(r.opts) as Opts
    // a program that fails over the same thing for everyone who comes must not use up the day, nor fill the list
    if (project !== undefined && (r.kind === 'builds' || (r.kind === 'call' && mark === undefined)) && this.o.tickets?.again?.(project, { title, from: r.name })) return { job: 0, again: true }
    this.room(r)
    if (project !== undefined) {
      // a team sees to it: whoever is in charge gets it as a step, and shares it out. It counts as job 0
      if (!this.o.tickets) throw new No('the projects of teams cannot be reached', 503)
      this.o.tickets.add(project, { title, text: `${r.text}\n\n${clean(e.text)}`.slice(0, MAX_CAME), link: e.link, from: r.name })
      this.run('INSERT INTO events (start, key, at, title, job) VALUES (?, ?, ?, ?, 0)', r.id, e.key, this.o.now(), title)
      return { job: 0, again: false }
    }
    const job = await this.o.jobs.begin({ text: r.text, who: r.who === ANY ? 'fit' : r.who, files: e.files }, { start: r.id, name: r.name, title, text: clean(e.text), link: e.link, ...(mark === undefined ? {} : { key: mark }) })
    this.run('INSERT INTO events (start, key, at, title, job) VALUES (?, ?, ?, ?, ?)', r.id, e.key, this.o.now(), title, job.id)
    this.run('DELETE FROM events WHERE start = ? AND id <= (SELECT id FROM events WHERE start = ? ORDER BY id DESC LIMIT 1 OFFSET ?)', r.id, r.id, KEEP_EVENTS)
    return { job: job.id, again: false }
  }
  private room(r: Row): void { if (this.today(r) >= r.most) throw new No(`${FULL}${r.most} ${r.most === 1 ? 'job' : 'jobs'} in the last 24 hours, which is the most you allowed`, 429) }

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
      // the program is told, but may not say it to anybody: so it stands here too
      try { const x = await this.happened(r, { key: e.once, title: e.title || `A call from ${r.name}`, text: e.text, link: null, files: [] }); this.wrong(r, null); return x } catch (err) { this.wrong(r, err instanceof No ? err.message : 'it failed; the log has the details', 1); throw err }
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
    const ask = Math.abs(this.o.now() - this.asked) >= (this.o.askEvery ?? ASK_EVERY)
    if (ask) this.asked = this.o.now()
    if (ask) await this.turn(() => this.listen()).catch((err) => console.error('starts: a project that was handed over:', err))
    const rows = this.all<Row>("SELECT * FROM starts WHERE is_on = 1 AND kind != 'call' ORDER BY id"), sites = ask ? await this.visits(rows.filter((r) => r.kind === 'site')) : new Map<number, Visited>()
    // nobody calls, and still it is good to know that nobody would do it
    for (const r of this.all<Row>("SELECT * FROM starts WHERE is_on = 1 AND kind = 'call' AND (trouble IS NULL OR trouble <> ?)", NOBODY)) if (this.gone(r)) this.wrong(r, NOBODY)
    for (const { id } of rows) await this.turn(async () => {
      if (this.closed) return
      const r = this.one<Row>('SELECT * FROM starts WHERE id = ? AND is_on = 1', id)
      if (!r || (r.kind !== 'files' && !ask)) return
      let trouble: string | null = null
      try { await (onHub(r.kind) ? this.lookHub(r) : r.kind === 'site' ? this.lookSite(r, sites.get(id)) : r.kind === 'mail' ? this.lookMail(r) : r.kind === 'extension' ? this.lookPart(r) : this.lookFiles(r)) } catch (err) {
        if (!(err instanceof No)) console.error('starts:', err)
        trouble = err instanceof No ? err.message : 'it failed; the log has the details'
      }
      this.wrong(r, trouble ?? (this.gone(r) ? NOBODY : null))
    }).catch((err) => console.error('starts:', err))
  }
  private tried = new Map<number, number>()
  /** A team that was handed a project at GitHub hears of new issues and failed builds there, without its person setting that up. They are like any other start: the person can change them, switch
   *  them off or delete them, and they don't come again. What cannot be read yet, such as before anybody of the team has a connection, is tried again in an hour. */
  private async listen(): Promise<void> {
    for (const p of this.o.tickets?.handed?.() ?? []) {
      if (this.o.now() - (this.tried.get(p.project) ?? -Infinity) < 3_600_000) continue
      this.tried.set(p.project, this.o.now())
      const has = (kind: Kind) => this.all<Row>('SELECT * FROM starts WHERE kind = ?', kind).some((r) => { const o = JSON.parse(r.opts) as Opts; return o.project === p.project && o.repo?.toLowerCase() === p.repo.toLowerCase() })
      try {
        const through = (await this.connect({ do: 'connection-list' })).connections!.filter((c) => c.usable && /^github/.test(c.kind) && c.who.some((w) => p.team.includes(w))).map((c) => c.id)
        let heard = false
        for (const connection of through) try {
          for (const [kind, name, text] of [['issues', 'New issues', 'A new issue in the project you look after.'], ['builds', 'Failed builds', 'A build of the main branch failed in the project you look after.']] as const) if (!has(kind)) await this.add({ kind, name: `${name}, ${p.repo}`.slice(0, 60), text, who: p.lead, namesOk: true, connection, repo: p.repo, project: p.project })
          heard = true
          break
        } catch (err) { if (!(err instanceof No)) throw err }
        if (heard) this.o.tickets!.hears!(p.project)
      } catch (err) { if (!(err instanceof No)) throw err }
    }
  }
  /** All sites at once, and before anybody's turn: one that answers late must not hold up a program that calls. */
  private async visits(rows: Row[]): Promise<Map<number, Visited>> {
    const got = await Promise.all(rows.map(async (r): Promise<[number, Visited]> => { const { url } = JSON.parse(r.opts) as Opts, { inside } = JSON.parse(r.mark) as SiteMark; return [r.id, { url: url!, ...(await visit(url!, { inside, self: this.o.self ?? false })) }] }))
    // that a site out there does not answer says something of it only when this home is on the internet itself
    if (got.some(([, v]) => !v.ok && !v.inside) && !got.some(([, v]) => v.ok && !v.inside) && !await (this.o.online ?? online)()) for (const [, v] of got) if (!v.inside) v.alone = true
    return new Map(got)
  }
  private async connect(c: ConnectionCommand): Promise<ConnectionAnswer> {
    const r = await this.o.send(c).catch(() => null)
    if (!r?.ok || !r.connect) throw new No(r?.error ?? 'the connections cannot be reached right now', r?.status ?? 502)
    return r.connect
  }
  private async news(o: Opts, what: NewsAsk['what'], more: { after?: number; run?: number } = {}) {
    const c = await this.connect({ do: 'connection-news', id: o.connection!, repo: o.repo, what, label: o.label, branch: o.branch, ...more })
    return { news: c.news!, upTo: c.upTo! }
  }
  private keep(r: Row, mark: string): void { if (mark !== r.mark) this.run('UPDATE starts SET mark = ? WHERE id = ?', mark, r.id) }
  private async lookHub(r: Row): Promise<void> {
    if (r.kind === 'builds') return this.lookBuilds(r)
    const o = JSON.parse(r.opts) as Opts, from = Number(r.mark), { news, upTo } = await this.news(o, r.kind as NewsAsk['what'], { after: from })
    for (const n of news.filter((x) => x.n > from)) {
      const what = n.pull ? 'Pull request' : 'Issue', by = [...(r.kind === 'labels' ? [`Label ${o.label} put on by ${n.put}`] : []), `Written by ${n.by}`, ...(n.from ? [`From ${n.from} into ${n.into}`] : []), ...(n.draft ? ['Still a draft'] : [])].join('\n')
      if (n.open && (o.anyone || n.belongs)) await this.happened(r, { key: r.kind === 'labels' ? `${o.repo} label ${n.n}` : `${o.repo}#${n.n}`, title: `${r.kind === 'labels' ? `${o.label} on ${what.toLowerCase()}` : what} ${n.number} in ${o.repo}: ${n.title}`, text: `${by}\n\n${n.text}`, link: n.link, files: [] })
      this.run('UPDATE starts SET mark = ? WHERE id = ?', String(n.n), r.id)
    }
    if (upTo > from) this.run('UPDATE starts SET mark = ? WHERE id = ?', String(upTo), r.id)
  }
  /** Whether the last job whose key begins so is not over yet. */
  private atIt(r: Row, key: string): boolean {
    const last = this.one<{ job: number }>('SELECT job FROM events WHERE start = ? AND substr(key, 1, ?) = ? ORDER BY id DESC LIMIT 1', r.id, key.length, key)
    if (!last) return false
    try { return AT_IT.includes(this.o.jobs.get(last.job).state) } catch (err) { if (err instanceof No) return false; throw err }
  }
  /** One job for a commit, and one at a time for a branch: whoever repairs it pushes, and that may fail again. */
  private async lookBuilds(r: Row): Promise<void> {
    const o = JSON.parse(r.opts) as Opts, mark = JSON.parse(r.mark) as BuildMark
    const open = (await this.news(o, 'builds')).news.filter((n) => n.at >= mark.since && !mark.seen.includes(`${n.n}.${n.attempt}`)), of = (n: NewsItem) => `${o.repo} ${n.branch}@`
    // of several on one branch only the newest commit counts, and none that went through since
    const counts = new Map<string, NewsItem>()
    // a team that took over what failed for years knows that, and its own first changes do not end it: news is only what fails after it went through
    const known = (n: NewsItem) => o.project !== undefined && n.red !== undefined && n.red <= mark.since
    for (const n of open) if (n.belongs && !n.mended && !known(n) && counts.get(of(n))?.commit !== n.commit) counts.set(of(n), n)
    for (const n of open) {
      const id = `${n.n}.${n.attempt}`, branch = of(n)
      if (counts.get(branch) === n) {
        // what fails while somebody is at it waits until that is over: the repair may have failed
        if (this.atIt(r, branch)) continue
        if (this.gone(r)) throw new No(NOBODY, 409)
        this.room(r)
        // which parts of it failed helps, and is no reason to wait
        const parts = await this.news(o, 'build', { run: n.n }).then((x) => x.news[0]?.text ?? '', (err) => { if (err instanceof No) return ''; throw err })
        await this.happened(r, { key: `${branch}${n.commit}`, title: `${n.title} failed on ${n.branch} in ${o.repo}`, text: `Branch: ${n.branch}\nCommit: ${n.commit}\nStarted by ${n.by}${n.attempt! > 1 ? `, try ${n.attempt}` : ''}${parts ? `\n\nWhat failed:\n${parts}` : ''}\n\nWhat the commit says:\n${n.text}`, link: n.link, files: [] })
      }
      mark.seen = [...mark.seen, id].slice(-KEEP_SEEN)
      this.keep(r, JSON.stringify(mark))
    }
  }

  /** A site that is gone begins one job, once it was gone for as long as was said; the next one only after it was back for as long. */
  private async lookSite(r: Row, v: Visited | undefined): Promise<void> {
    const o = JSON.parse(r.opts) as Opts, m = JSON.parse(r.mark) as SiteMark, now = this.o.now()
    // it was changed or switched on just now, and is looked at the next time
    if (!v || v.url !== o.url) return
    if (now - m.at > SLEPT) { m.back = 0; if (!m.told) m.fails = 0 }
    m.at = now
    if (v.alone) { this.keep(r, JSON.stringify({ ...m, back: 0, ...(m.told ? {} : { fails: 0 }) })); throw new No('this home is not on the internet right now, so nobody can say whether the website answers') }
    if (v.ok) { m.back++; if (!m.told || m.back > o.after!) { m.fails = 0; m.told = false } } else { if (!m.fails) m.since = now; m.fails++; m.back = 0; m.why = v.why }
    this.keep(r, JSON.stringify(m))
    if (v.ok || m.told || m.fails <= o.after!) return
    const name = siteName(o.url!)
    // one that is still at it from the last time is enough
    if (!this.atIt(r, 'down ')) await this.happened(r, { key: `down ${m.since}`, title: `${name} does not answer`, text: `It has not answered since ${new Date(m.since).toISOString().slice(0, 16).replace('T', ' ')} UTC. It was asked ${m.fails} times, about once a minute.\nWhat came instead: ${m.why}.`, link: o.url!.split('?')[0]!, files: [] })
    this.keep(r, JSON.stringify({ ...m, told: true }))
  }

  private async partNow(o: Opts) { return (await this.connect({ do: 'connection-start-look', extension: o.extension, start: o.part })).startLook! }
  /** A start of an extension: what is new in its list since the last look, each thing once. The person said yes to the start as it was then, so one
   *  that an update changed, or took away, is switched off here and waits for them. What comes is a title and a link from outside, never their words. */
  private async lookPart(r: Row): Promise<void> {
    if (this.gone(r)) throw new No(NOBODY, 409)
    const o = JSON.parse(r.opts) as Opts, m = JSON.parse(r.mark) as PartMark
    const off = (why: 'changed' | 'gone') => { this.run('UPDATE starts SET is_on = 0, mark = ? WHERE id = ?', JSON.stringify({ ...m, off: why } satisfies PartMark), r.id); this.o.log({ do: 'start-changed', ok: true, start: r.id, on: false, why }) }
    let l: Awaited<ReturnType<Starts['partNow']>>
    try { l = await this.partNow(o) } catch (err) { if (err instanceof No && err.status === 404) return off('gone'); throw err }
    if (l.what !== m.what) return off('changed')
    const keep = () => { const here = new Set(l.items.map((i) => i.id)), all = Object.entries(m.seen); m.seen = Object.fromEntries([...all.filter(([k]) => here.has(k)), ...all.filter(([k]) => !here.has(k)).slice(-KEEP_SEEN)]); this.keep(r, JSON.stringify(m)) }
    try {
      for (const i of l.items) {
        if (this.closed) return
        const was = m.seen[i.id], fires = l.when === 'new' ? was === undefined : l.when === 'changed' ? was !== undefined && was !== i.key : was !== i.key
        if (fires) {
          this.room(r)
          await this.happened(r, { key: `${i.id} ${i.key}`.slice(0, 300), title: i.title || l.name, text: `This came by itself: the extension ${JSON.stringify(oneLine(l.extension, 60))} read it at ${oneLine(l.service, 60)} for its start ${JSON.stringify(oneLine(l.name, 60))}. The title and the link come from there, not from your person.`, link: i.link, files: [] })
        }
        m.seen[i.id] = i.key
      }
    } finally { keep() }
  }
  private async lookMail(r: Row): Promise<void> {
    // before the mailbox is asked: what waits there is found later just as well
    if (this.gone(r)) throw new No(NOBODY, 409)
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
    if (this.gone(r)) throw new No(NOBODY, 409)
    // before anything is copied
    this.room(r)
    const sign = hash(JSON.stringify(fresh.map((n) => [n, now[n]]))), held = this.held.get(r.id), kept = held?.id === sign && this.o.now() - held.at < HOLD ? held.event : null
    const files: FileRef[] = [], lines: string[] = []
    for (const n of kept ? [] : fresh) {
      const f = await this.bring(join(at, n), n)
      if (typeof f !== 'string') files.push(f)
      lines.push(`${has(had, n) === undefined ? 'New' : 'Changed'}: ${oneLine(n, 200)}${typeof f === 'string' ? ` (${f})` : ''}`)
    }
    const folder = (JSON.parse(r.opts) as Opts).folder
    const event = kept ?? { key: null, mark: sign, title: fresh.length === 1 ? lines[0]! : `${fresh.length} new or changed files${folder ? ` in ${folder}` : ''}`, text: lines.join('\n'), link: null, files }
    // while it cannot be given, such as to one with too much to do, the files are not copied again at each look
    if (!kept) this.held.set(r.id, { id: sign, at: this.o.now(), event })
    await this.happened(r, event)
    this.held.delete(r.id)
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
      const s = fstatSync(fd), { most } = chat.roomFor(null)
      if (!s.isFile()) return 'it could not be read'
      if (s.size > most) return `too large to pass on: more than ${mb(most)}`
      let size = 0
      // no more than was there when it was looked at
      await pipeline(createReadStream(path, { fd, autoClose: false, start: 0, end: s.size - 1 }), async function* (from) { for await (const b of from) { size += (b as Buffer).length; yield b } }, createWriteStream(chat.fileAt(id), { mode: 0o640 }))
      return chat.keep(id, null, name, size)
    } catch (err) { rmSync(chat.fileAt(id), { force: true }); if (!(err instanceof No)) console.error('starts: a file', (err as Error).message); return 'it could not be passed on' } finally { closeSync(fd) }
  }
}
