import { randomInt, randomUUID, timingSafeEqual } from 'node:crypto'
import { mkdirSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { callIt, type JobView } from './jobs.ts'
import { DAYS, isZone, nextTime } from './job-times.ts'
import type { Needs, Reason, Shown } from './needs.ts'
import type { ProjectView } from './projects.ts'
import { readSealed, writePlain, writeSealed, type Place } from './seal.ts'
import { API, Bot, BotError, cut, KEY, MAX_SAY, type BotMessage, type BotUpdate, type BotUser, type Button, type Say } from './telegram-bot.ts'
import type { WordView } from './chat.ts'

/** The house in the owner's Telegram, through a bot of their own: what needs them, a yes or no, an answer, a new job.
 *
 *  It does nothing that a page could not do: all of it goes through the same addresses (`call`), which hold it to the same
 *  rules. Only one person is listened to, in a chat alone with the bot, after they sent it a code from the page. Whatever
 *  anybody else writes is dropped without a word. What a yes would allow is shown whole first; where that is not possible
 *  there is no button for it. */

/** Asks the house as a page does. */
export type HouseCall = (method: 'GET' | 'POST', path: string, body?: Record<string, unknown>) => Promise<{ status: number; body: any }>
type Id = number | string
export type Person = { id: number; name: string; username: string | null; since: number }
/** What a message was about, for the reply to it. */
type About = { creature?: Id; /** where words to it go; closed with its life */ room?: number; need?: string; how?: Shown['answer']; /** the no is said; the reason is still to come */ why?: true; job?: { id: number; run: number } }
/** key: what it told; '' for what is not told again. message: null when it was only counted. */
type Told = { key: string; message: number | null; open: boolean; about: About; /** its words, for as long as it waits: what came of it is written under them */ text?: string; /** when a trouble was told */ at?: number; /** the last of its words that was passed on */ word?: number }
/** Something typed that waits for a press. */
type Draft = { id: string; text: string; at: number; about?: About }
type State = { v: 1; offset: number; person: Person | null; jobs: boolean; /** null: at once */ at?: Times | null; /** when it last told, with times set */ last?: number; told: Told[]; drafts: Draft[] }
/** The hours of the day at which it tells all that is new, HH:MM. */
type Times = { times: string[]; zone: string }
type Kept = { key: string; bot: { id: number; name: string; username: string } }
export type TelegramView = {
  bot: { name: string; username: string } | null; person: Omit<Person, 'id'> | null
  /** what connects a person, until then */ code: { code: string; link: string; until: number } | null
  /** also tells of jobs that are done */ jobs: boolean; /** tells only at these hours; null: at once */ at: Times | null; trouble: string | null
}
/** One thing to tell. Made only when it is sent: some of it has to be asked for. */
type Item = { key: string; news?: true; about: About; make(): Promise<{ say: Say; word?: number }> }
export type TelegramOptions = {
  /** KEEPER_DATA */ dir: string; call: HouseCall; log(payload: Record<string, unknown>): void
  /** for tests: another address in the place of Telegram's, and how often to look for something new */ api?: string; every?: number
}
/** A reason that can be shown. */
export class Refusal extends Error { readonly status: number; constructor(message: string, status = 400) { super(message); this.status = status } }

const EVERY = 20_000, CODE_MS = 10 * 60_000, DRAFT_MS = 86_400_000
const MAX_TOLD = 500, MAX_DRAFTS = 30, AT_ONCE = 8, AGAIN_MS = 3_600_000, MAX_TRIES = 5
const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
const HELP = 'I tell you here what needs you, and when a job is done.\n\n• Press a button to answer.\n• Reply to a message to answer it in your own words, or to write to whoever it is from.\n• Write anything else to give it to somebody as a job.\n\n/needs shows what needs you now, /jobs the jobs that are open.'
const NO_YES = 'There is more to it than fits here. To say yes, look at it in Evoflock.'

/** Telegram gets plain text, so the marks of formatted words go. A link keeps its address. */
export const plain = (text: string): string => text.replace(/^\s*```.*$\n?/gm, '').replace(/\*\*([^\s*](?:[^]*?[^\s])?)\*\*/g, '$1').replace(/`([^`\n]+)`/g, '$1').replace(/^#{1,6}\s+/gm, '').replace(/^(\s*)[-*+]\s+/gm, '$1• ').replace(/\[([^\]\n]+)\]\((https?:[^)\s]+)\)/g, '$1 ($2)')
const button = (text: string, data: string): Button => ({ text: cut(text, 60), callback_data: data })
const rows = (l: Button[], n = 2): Button[][] => l.reduce<Button[][]>((a, b, i) => { if (i % n) a.at(-1)!.push(b); else a.push([b]); return a }, [])
const sentence = (s: unknown): string => { const t = String(s ?? '').trim(); return t ? t[0]!.toUpperCase() + t.slice(1) + (/[.!?…]$/.test(t) ? '' : '.') : '' }
const good = (r: { status: number; body: any }) => r.status === 200 && r.body?.ok !== false
/** A button's word has to fit in 64 bytes. */
const fits = (data: string) => Buffer.byteLength(data) <= 64
/** Whether it may still wait, as nobody could look: by the kind of its id (web-needs.ts), or by whose it is. */
const KIND_OF = { calls: /^n:c/, asks: /^n:[rc]/, training: /^n:t/, projects: /^n:[pqm]/, jobs: /^n:j/, whiteboards: /^n:[sv]/, talk: /^n:k/, temporary: /^n:[ne]/, files: /^n:f/, starts: /^n:o/ }
const hidden = (u: Needs['unseen'][number], t: Told): boolean => (u.what ? KIND_OF[u.what].test(t.key) : u.id !== undefined ? String(u.id) === String(t.about.creature) : u.host !== undefined && String(t.about.creature).startsWith(`${u.host}:`))
const usd = (n: number) => `$${n.toFixed(2)}`
const mayUse = (p: ProjectView): string => {
  const l = [p.most === null ? '' : usd(p.most), p.mostWeek === null ? '' : `${Math.round(p.mostWeek * 1000) / 10}% of your plan’s week`, p.mostHours === null ? '' : `${p.mostHours} hours awake with a model that has no price`].filter(Boolean)
  return l.length ? `It may use up to ${l.join(', or ')}.` : 'It may use as much as it takes.'
}

export class Telegram {
  private readonly o: TelegramOptions
  private readonly dir: string
  private readonly place: Place
  private kept: Kept | null = null
  private bot: Bot | null = null
  private state: State = { v: 1, offset: 0, person: null, jobs: true, told: [], drafts: [] }
  private code: { code: string; until: number } | null = null
  private readonly tries = new Map<number, number>()
  /** what is wrong with hearing, and with telling */
  private deaf: string | null = null
  private mute: string | null = null
  private muteUntil = 0
  /** ends the asking of now */
  private stop: AbortController | null = null
  /** one thing at a time: what it told is changed from both sides */
  private last: Promise<unknown> = Promise.resolve()

  constructor(o: TelegramOptions) {
    this.o = o
    this.dir = join(o.dir, 'telegram')
    this.place = { file: join(this.dir, 'bot.json'), key: join(o.dir, 'keys', 'telegram.key'), what: 'Telegram bot' }
    try { this.kept = (readSealed(this.place) as Kept | undefined) ?? null } catch (err) { this.deaf = (err as Error).message; console.error('telegram:', this.deaf) }
    if (this.kept) {
      try { this.state = { ...this.state, ...JSON.parse(readFileSync(join(this.dir, 'state.json'), 'utf8')) as State } } catch (err) { if ((err as NodeJS.ErrnoException).code !== 'ENOENT') console.error('telegram: what was told cannot be read, so nobody is connected') }
      this.bot = new Bot(this.kept.key, o.api ?? API)
    }
  }

  // ---- for the page
  view(): TelegramView {
    const b = this.kept?.bot, p = this.state.person, c = this.codeNow()
    return { bot: b ? { name: b.name, username: b.username } : null, person: p && { name: p.name, username: p.username, since: p.since }, jobs: this.state.jobs, at: this.state.at ?? null, trouble: this.deaf ?? this.mute,
      code: b && c ? { code: `${c.code.slice(0, 4)}-${c.code.slice(4)}`, link: `https://t.me/${b.username}?start=${c.code}`, until: c.until } : null }
  }
  private codeNow() { if (this.code && this.code.until <= Date.now()) this.code = null; return this.code }

  /** Keeps the key of a bot, after Telegram said whose it is. */
  async connect(key: unknown): Promise<void> {
    const k = typeof key === 'string' ? key.trim() : ''
    if (!KEY.test(k)) throw new Refusal('that is not the key of a bot; it looks like 123456789:AAE and more letters')
    const bot = new Bot(k, this.o.api ?? API)
    let me: BotUser
    try { me = await bot.me(); if (!me.username) throw new Refusal('Telegram did not say what this bot is called', 502); await bot.begin() } catch (err) { if (err instanceof BotError) throw new Refusal(err.message, err.status === 0 ? 502 : 400); throw err }
    await this.turn(async () => {
      this.halt()
      const same = this.kept?.bot.id === me.id
      for (const d of [this.dir, join(this.o.dir, 'keys')]) mkdirSync(d, { recursive: true, mode: 0o700 })
      const kept = { key: k, bot: { id: me.id, name: me.first_name ?? me.username!, username: me.username! } }
      writeSealed(this.place, kept)
      this.kept = kept; this.bot = bot; this.deaf = this.mute = null; this.muteUntil = 0
      if (!same) this.state = { ...this.state, offset: 0, person: null, told: [], drafts: [] }
      this.save()
    })
    this.o.log({ do: 'telegram-bot', ok: true, bot: me.username })
    this.start()
  }
  /** A new code: whoever sends it to the bot within ten minutes is the one it listens to from then on. */
  newCode(): void {
    if (!this.kept) throw new Refusal('connect a bot first', 409)
    this.code = { code: Array.from({ length: 8 }, () => LETTERS[randomInt(LETTERS.length)]).join(''), until: Date.now() + CODE_MS }
    this.tries.clear()
    this.start()
  }
  set(v: Record<string, unknown>): void {
    const what = Object.keys(v).join()
    if (what === 'at') {
      const at = v.at as Partial<Times> | null
      if (at !== null && (typeof at !== 'object' || !Array.isArray(at.times) || !at.times.length || at.times.length > 6 || !at.times.every((t) => typeof t === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(t)) || !isZone(at.zone))) throw new Refusal('at is null, or {times, zone} with up to six times like 08:00')
      this.state.at = at && { times: [...new Set(at.times)].sort() as string[], zone: at.zone! }
      this.state.last = Date.now()
    } else {
      if (what !== 'jobs' || typeof v.jobs !== 'boolean') throw new Refusal('jobs must be true or false')
      this.state.jobs = v.jobs
    }
    this.save()
  }
  async test(): Promise<void> {
    const p = this.state.person
    if (!p || !this.bot) throw new Refusal('nobody is connected yet', 409)
    try { await this.bot.say(p.id, { text: 'This is a test. It works.' }); this.mute = null; this.muteUntil = 0 } catch (err) { if (err instanceof BotError) throw new Refusal(err.message, 502); throw err }
  }
  /** Listens to nobody any more; `all`: forgets the bot too. */
  async forget(all: boolean): Promise<void> {
    this.halt()
    await this.turn(async () => {
      this.halt()
      this.code = null
      const p = this.state.person
      if (p) try { await this.bot?.say(p.id, { text: 'Evoflock is not connected to you here any more.' }) } catch { /* it is so all the same */ }
      this.state = { ...this.state, person: null, told: [], drafts: [] }
      this.mute = null
      if (all) { this.kept = null; this.bot = null; this.deaf = null; rmSync(this.dir, { recursive: true, force: true }); rmSync(this.place.key, { force: true }) } else this.save()
    })
    this.o.log({ do: all ? 'telegram-remove' : 'telegram-forget', ok: true })
  }

  // ---- hearing and telling, for as long as there is somebody to
  start(): void {
    if (this.stop || !this.bot || (!this.state.person && !this.codeNow())) return
    const stop = this.stop = new AbortController()
    void this.hear(this.bot, stop.signal)
    void this.tell(stop.signal)
  }
  private halt(): void { this.stop?.abort(); this.stop = null }
  async close(): Promise<void> { this.halt(); await this.last }

  private turn<T>(fn: () => Promise<T>): Promise<T> {
    const r = this.last.then(fn)
    this.last = r.catch(() => {})
    return r
  }
  private save(): void {
    const s = this.state
    for (let i = 0; s.told.length > MAX_TOLD && i < s.told.length;) if (s.told[i]!.open) i++; else s.told.splice(i, 1)
    s.drafts = s.drafts.filter((d) => Date.now() - d.at < DRAFT_MS).slice(-MAX_DRAFTS)
    writePlain(join(this.dir, 'state.json'), s)
  }
  private static rest = (ms: number, signal: AbortSignal) => new Promise<void>((done) => {
    const end = () => { clearTimeout(t); signal.removeEventListener('abort', end); done() }, t = setTimeout(end, ms)
    t.unref()
    signal.addEventListener('abort', end)
    if (signal.aborted) end()
  })

  private async hear(bot: Bot, signal: AbortSignal): Promise<void> {
    for (let fails = 0; !signal.aborted;) {
      // a code that nobody used: there is nobody to listen to
      if (!this.state.person && !this.codeNow()) { if (this.stop?.signal === signal) this.halt(); return }
      try {
        const list = await bot.updates(this.state.offset, this.state.person ? 50 : 20, signal)
        fails = 0; this.deaf = null
        for (const u of list) await this.turn(async () => {
          if (signal.aborted) return
          // before it is done: what is cut short is not done twice
          this.state.offset = u.update_id + 1
          this.save()
          await this.take(bot, u)
        })
      } catch (err) {
        if (signal.aborted) return
        if (!(err instanceof BotError)) console.error('telegram: hearing', err)
        const e = err instanceof BotError ? err : new BotError('it failed; the log has the details', 0)
        // one failure to reach it is no trouble yet: a line may be cut while it waits
        if (e.status !== 429 && (e.status !== 0 || fails > 0)) this.deaf = e.message
        await Telegram.rest(e.waitMs || (e.status === 401 || e.status === 404 ? 10 * 60_000 : Math.min(60_000, 2000 * 2 ** fails++)), signal)
      }
    }
  }
  private async tell(signal: AbortSignal): Promise<void> {
    while (!signal.aborted) {
      if (Date.now() >= this.muteUntil) try { await this.turn(() => this.pass(signal)); this.mute = null } catch (err) { this.failed(err) }
      await Telegram.rest(this.o.every ?? EVERY, signal)
    }
  }
  private failed(err: unknown): void {
    if (!(err instanceof BotError)) { console.error('telegram: telling', err); return }
    if (err.status === 429) { this.muteUntil = Date.now() + err.waitMs; return }
    this.mute = err.message
    if (err.status) this.muteUntil = Date.now() + (err.status < 500 ? 5 * 60_000 : 30_000)
  }

  // ---- telling
  private async needs(): Promise<Needs> {
    const r = await this.o.call('GET', '/needs')
    if (r.status !== 200) throw new Error('what needs you cannot be read')
    return r.body as Needs
  }
  /** The jobs that are done and wait for a word. */
  private async doneJobs(): Promise<JobView[]> {
    const r = await this.o.call('GET', '/jobs')
    return r.status === 200 ? (r.body.jobs as JobView[]).filter((j) => j.run?.state === 'ready') : []
  }
  /** `open`: the keys of all that still waits, also of what is not to be told. */
  private async itemsNow(): Promise<{ /** `news`: it only tells something */ items: Item[]; open: Set<string>; unseen: Needs['unseen']; later: Set<string> }> {
    const [n, done] = await Promise.all([this.needs(), this.doneJobs()])
    // what one wrote is passed on with all before it, so what asks something is not told apart from what it wrote after that
    const told = new Set(n.news.map((x) => String(x.id)))
    const wrote: Item[] = n.news.map((x) => ({ ...this.ofReason(x.reason, x.id, x.name), ...(n.creatures.some((r) => String(r.id) === String(x.id) && r.reasons.some((y) => y.kind === 'wrote')) ? {} : { news: true as const }) }))
    // what waits for you goes before what only tells something, as no more than some are told at once
    const items: Item[] = [
      ...n.creatures.flatMap((r) => r.reasons.filter((x) => x.kind !== 'wrote' || !told.has(String(r.id))).flatMap((x) => (x.kind === 'asks' ? (x.waits ?? []).map((w) => this.ofWait(w, r.id, r.name)) : [this.ofReason(x, r.id, r.name)]))),
      ...n.others.map((w) => this.ofWait(w, w.creature?.id, w.creature?.name ?? w.project?.name ?? w.whiteboard?.title ?? (w.start ? 'Your home' : 'Someone who is gone'))),
      // a result that was seen on a page is no news
      ...done.filter((j) => this.state.jobs && j.run!.fresh).map((j) => this.ofJob(j)),
      ...wrote,
    ]
    return { items, open: new Set([...items, ...done.map((j) => this.ofJob(j))].map((i) => i.key)), unseen: n.unseen, later: new Set((n.later ?? []).map((l) => `n:${l.id}`)) }
  }
  /** One look: tells what is new, and takes the buttons from what was seen to elsewhere. */
  private async pass(signal: AbortSignal): Promise<void> {
    const p = this.state.person
    if (!p) return
    const { items, open, unseen, later } = await this.itemsNow()
    if (signal.aborted) return
    for (const t of this.state.told.filter((x) => x.open && !open.has(x.key) && !unseen.some((u) => hidden(u, x)))) {
      const { text, message } = t, off = later.has(t.key), wrote = t.key.startsWith('n:w')
      t.open = false
      delete t.text
      // what was put off is told again when its time has come
      if (off) t.key = ''
      if (message === null) continue
      // what asked for an answer says that it has one; what one wrote was only read
      if (text && !wrote) await this.bot!.edit(p.id, message, { text: `${text}\n\n${off ? 'You put it off. I ask again then.' : t.key.startsWith('r:') ? 'This is over.' : 'This was seen to in Evoflock.'}` }).catch(() => {})
      else await this.bot!.bare(p.id, message).catch(() => {})
    }
    // a trouble that comes back is told again, but one that comes and goes not each time
    for (const t of this.state.told) if (!t.open && t.key.startsWith('r:') && Date.now() - (t.at ?? 0) >= AGAIN_MS) t.key = ''
    const fresh = items.filter((i) => !this.state.told.some((t) => t.key === i.key))
    const { at, last = 0 } = this.state, due = !at || at.times.some((time) => nextTime({ days: [...DAYS], time, zone: at.zone }, last) <= Date.now())
    // an hour at which there was nothing to tell is over too
    if (!fresh.length) { if (due) this.state.last = Date.now(); return this.save() }
    if (!due) return this.save()
    const me = await this.o.call('GET', '/chat/me')
    // told when the quiet hours are over
    if (me.status === 200 && me.body.quiet) return this.save()
    let some = 0
    for (const i of fresh.slice(0, AT_ONCE)) { if (signal.aborted) return; if (await this.send(i, some > 0)) some++ }
    const more = fresh.slice(AT_ONCE)
    if (more.length && some) {
      await this.bot!.say(p.id, { text: `And ${more.length} more. /needs shows what needs you.`, quiet: true })
      this.count(more)
    }
    this.state.last = Date.now()
    this.save()
  }
  /** They are not told one by one. */
  private count(items: Item[]): void { for (const i of items) this.state.told.push({ key: i.key, message: null, open: true, about: i.about }) }
  /** False when it could not be made now: it is tried again with the next look. */
  private async send(i: Item, quiet = false): Promise<boolean> {
    let made: Awaited<ReturnType<Item['make']>>
    try { made = await i.make() } catch (err) { console.error('telegram: telling of', i.key, err); return false }
    let message: number | null = null
    try { message = await this.bot!.say(this.state.person!.id, { ...made.say, quiet }) } catch (err) {
      // Telegram will not take this one, ever: the others still have to be told
      if (!(err instanceof BotError) || err.status !== 400) throw err
      console.error('telegram: telling of', i.key, err.message)
    }
    const room = i.about.creature === undefined ? undefined : await this.roomOf(i.about.creature).catch(() => undefined)
    const had = this.state.told.find((t) => t.key === i.key), word = made.word ?? had?.word
    if (had) { if (had.message !== null) this.state.told.push({ ...had, key: '', open: false, text: undefined }); this.state.told.splice(this.state.told.indexOf(had), 1) }
    this.state.told.push({ key: i.key, message, open: true, text: made.say.text, ...(i.key.startsWith('r:') ? { at: Date.now() } : {}), about: { ...i.about, ...(room === undefined ? {} : { room }) }, ...(word === undefined ? {} : { word }) })
    this.save()
    return message !== null
  }

  // ---- one thing in words
  private ofReason(r: Reason, id: Id, name: string | null): Item {
    const who = name ?? `Number ${id}`, about: About = { creature: id }
    if (r.kind === 'wrote') return { key: `n:${r.id}`, about, make: async () => {
      const { text, word } = await this.wordsOf(id, r)
      return { say: { text: cut(`${who} wrote:\n\n${text}`, MAX_SAY), buttons: r.id && fits(`a:${r.id}`) ? [[button('Put aside', `a:${r.id}`)]] : [] }, ...(word ? { word } : {}) }
    } }
    const [head, b] = r.kind === 'failed' ? [`${who} has a problem`, r.what === 'stopped' ? button('Try again', `u:${id}`) : null] : r.kind === 'spends' ? [`${who} spends a lot`, button('Pause it', `p:${id}`)] : [`${who}: something looks odd`, null]
    return { key: `r:${id}:${r.kind}:${r.what}`, about, make: async () => ({ say: { text: cut(`${head}\n\n${r.text}${b ? '' : '\n\nLook at it in Evoflock.'}`, MAX_SAY), buttons: b ? [[b]] : [] } }) }
  }
  /** All it wrote since the owner's last word that was not passed on yet. */
  private async wordsOf(id: Id, r: Reason): Promise<{ text: string; word?: number }> {
    try {
      const room = await this.roomOf(id), got = await this.o.call('GET', `/chat/rooms/${room}/messages?limit=30`), all = got.body.messages as WordView[]
      const from = Math.max(0, ...this.state.told.filter((t) => t.key !== `n:${r.id}` && String(t.about.creature) === String(id)).map((t) => t.word ?? 0)), mine = all.findLastIndex((w) => w.creature === null)
      const fresh = all.slice(mine + 1).filter((w) => w.kind === 'said' && !w.gone && w.id > from)
      const text = fresh.map((w) => [plain(w.text), ...(w.files.length ? [`(with ${w.files.map((f) => f.name).join(', ')}, which you find in Evoflock)`] : [])].filter(Boolean).join('\n')).join('\n\n')
      if (text) return { text, word: fresh.at(-1)!.id }
    } catch (err) { console.error('telegram: what was written', err) }
    return { text: plain(r.text) }
  }
  private async roomOf(id: Id): Promise<number> {
    const r = await this.o.call('GET', '/chat'), room = (r.body.rooms as { id: number; kind: string; creature: Id | null; closed: boolean }[] | undefined)?.find((x) => x.kind === 'one' && !x.closed && String(x.creature) === String(id))
    if (!room) throw new Refusal('nobody lives there to write to', 409)
    return room.id
  }
  private ofWait(w: Shown, id: Id | undefined, name: string | null): Item {
    const who = name ?? (id === undefined ? 'Evoflock' : `Number ${id}`), about: About = { ...(id === undefined ? {} : { creature: id }), need: w.id, how: w.answer }
    return { key: `n:${w.id}`, about, make: async () => {
      const head = `${who}${w.project && w.project.name !== who ? `, project “${w.project.name}”` : w.job ? `, job “${w.job.name}”` : w.whiteboard && w.whiteboard.title !== who ? `, whiteboard “${w.whiteboard.title}”` : ''}\n\n${w.answer === 'words' ? plain(w.text) : w.text}${w.why ? `\n\nWhy: ${w.why}` : ''}${w.stops ? `\n\nWaits for it: ${w.stops}` : ''}${w.with?.length ? `\n\nFiles, which you find in Evoflock: ${w.with.map((f) => f.name).join(', ')}` : ''}`
      if (w.answer === 'look') return { say: { text: cut(`${head}\n\nSee to it in Evoflock.`, MAX_SAY) } }
      // several at once: each stands here, and one answer takes them all
      if (w.all) return { say: { text: `${cut([head, ...w.all.map((q, i) => `${i + 1}. ${plain(q.question)}${q.suggest ? `\n   It would take: ${q.suggest}` : ''}${q.choices?.length ? `\n   ${q.choices.join(', ')}` : ''}`)].join('\n\n'), MAX_SAY - 100)}\n\n${w.all.some((q) => q.file || q.connect) ? 'Some of it needs Evoflock. What you can say in words, say in a reply to this message.' : 'Reply to this message, and answer all of them in it.'}` } }
      // pictures or films to choose from can't be chosen unseen
      if (w.files?.some((f) => f)) return { say: { text: `${cut(head, MAX_SAY - 100)}\n\nWhat to choose from can’t be shown here. Look at it in Evoflock.` } }
      if (w.answer === 'words') return { say: { text: `${cut(head, MAX_SAY - 100)}\n\n${w.options.length ? 'Press one, or reply to this message in your own words.' : 'Reply to this message with your answer.'}`, buttons: rows(w.options.flatMap((x, i) => (fits(`o${i}:${w.id}`) ? [button(x, `o${i}:${w.id}`)] : [])), 1) } }
      if (w.answer === 'done') return { say: { text: `${cut(head, MAX_SAY - 100)}\n\nReply to this message if there is something to say about it.`, buttons: [[button('It’s done', `d:${w.id}`)]] } }
      const { text, all } = await this.wholeOf(w), said = [head, text].filter(Boolean).join('\n\n'), whole = all && said.length <= MAX_SAY - 100
      const may = whole && !w.onlyNo, [yes, no] = w.from === 'training' ? ['Keep them', 'Throw it away'] : w.from === 'whiteboard' ? ['Looks good', 'Ask for changes'] : [w.call?.choices?.[0]?.label ?? 'Yes', w.call?.no ?? 'No']
      return { say: { text: `${cut(said, MAX_SAY - 100)}${w.onlyNo ? '\n\nIt is kept as it is, so nothing can be added.' : may ? '' : `\n\n${NO_YES}`}`, buttons: [[...(may ? [button(yes, `y:${w.id}`)] : []), button(no, `n:${w.id}`)]] } }
    } }
  }
  /** What a yes would allow. `all` is false when some of it can only be seen on a page. */
  private async wholeOf(w: Shown): Promise<{ text: string; all: boolean }> {
    const see = async () => { const r = await this.o.call('GET', w.see.replace(/^\/api/, '')); if (r.status !== 200) throw new Error(`${w.see} cannot be read`); return r.body }
    if (w.call) {
      const c = w.call, binary = !c.text && c.size > 0
      // a mail or an event reads as what it is; a file that goes with it can only be looked at in Evoflock
      if (c.shown) return { text: [`Through: ${c.connection.name} (${c.to})`, `Does: ${c.shown.tool}`, ...c.shown.lines.map((l) => (l.rich ? `${l.name}:\n${plain(l.value)}\n` : l.value.includes('\n') ? `${l.name}:\n${l.value.replace(/^/gm, '  ')}\n` : `${l.name}: ${l.value}`))].join('\n').trim(), all: !c.more && (c.choices?.length ?? 1) === 1 && !c.shown.lines.some((l) => l.name === 'File') }
      return { text: [`Through: ${c.connection.name}`, `To: ${c.method} ${c.to}${c.path}`, ...Object.entries(c.headers ?? {}).map(([k, v]) => `${k}: ${v}`), ...(c.text ? ['', c.text] : binary ? [`It sends ${c.size} bytes that are not text.`] : [])].join('\n'), all: !c.more && !binary }
    }
    // only a picture shows it
    if (w.from === 'body' || w.from === 'whiteboard') return { text: '', all: false }
    if (w.from === 'project') {
      const p = (await see()).project as ProjectView, step = p.steps.find((s) => s.id === w.project!.step?.id)
      if (w.what === 'result') return { text: `${step?.result ? plain(step.result) : 'It gave no words with it.'}${step?.files?.length ? `\n\nFiles, which you find in Evoflock: ${step.files.map((f) => f.name).join(', ')}` : ''}`, all: !step?.files?.length }
      return { text: [...(p.gives ? [`You get: ${p.gives}`, ''] : []), ...p.steps.filter((s) => s.state !== 'dropped').map((s, i) => `${i + 1}. ${s.title} (${s.who?.name ?? 'you'}${s.minutes ? `, about ${s.minutes} min` : ''})`), '', mayUse(p)].join('\n'), all: true }
    }
    if (w.permit) return { text: [w.permit.once ? 'If you say yes:' : 'If you say yes, for a day:', ...[...w.permit.can, ...(w.permit.parts ?? []).map((x) => x.text)].map((x) => `• ${x}`), ...(w.permit.not ? ['', w.permit.not] : [])].join('\n'), all: true }
    if (w.from === 'training') {
      const run = (await see()).run as { lessons: { text: string; off?: boolean }[] }
      return { text: ['What it learned:', ...run.lessons.filter((l) => !l.off).map((l) => `• ${l.text}`)].join('\n'), all: true }
    }
    return { text: '', all: true }
  }
  private ofJob(j: JobView): Item {
    const r = j.run!, x = r.result
    return { key: `d:${r.id}-${r.since}`, about: { creature: r.who.id, job: { id: j.id, run: r.id } }, make: async () => {
      const text = [`${r.who.name ?? 'Somebody'} has done “${callIt(j, 200)}”`, x?.title, x?.about, x?.text ? plain(x.text) : '', x?.items.map((i) => `• ${[i.title, i.about, i.note].filter(Boolean).join(', ')}`).join('\n'), x?.files.length ? `Files, which you find in Evoflock: ${x.files.map((f) => f.name).join(', ')}` : ''].filter(Boolean).join('\n\n')
      return { say: { text: `${cut(text, MAX_SAY - 100)}\n\nIf something should be different, reply to this message.`, buttons: [[button('Good', `g:${j.id}:${r.id}`)]] } }
    } }
  }

  // ---- hearing
  private async take(bot: Bot, u: BotUpdate): Promise<void> {
    const m = u.message, q = u.callback_query, from = m?.from ?? q?.from, p = this.state.person
    if (!from || from.is_bot || (m && (m.chat.type !== 'private' || m.chat.id !== from.id))) return
    try {
      if (m && await this.pair(bot, m, from)) return
      if (!p || from.id !== p.id) return
      // they write, so they can be written to again
      this.muteUntil = 0
      if (q) { await bot.heard(q.id).catch(() => {}); await this.pressed(q.data ?? '', q.message) } else if (m) await this.written(m)
    } catch (err) {
      if (err instanceof BotError) { this.failed(err); return }
      if (!(err instanceof Refusal)) console.error('telegram: what was asked', err)
      await bot.say(from.id, { text: err instanceof Refusal ? `That didn’t work: ${sentence(err.message)}` : 'That didn’t work. The log of Evoflock has the details.' }).catch((e) => this.failed(e))
    }
  }
  /** Whether it was the code, or a try at it. */
  private async pair(bot: Bot, m: BotMessage, from: BotUser): Promise<boolean> {
    const c = this.codeNow(), said = (m.text ?? '').replace(/^\/start\b/, '').replace(/[\s-]/g, '').toUpperCase()
    if (!c || !/^[A-Z2-9]{8}$/.test(said)) return false
    const n = this.tries.get(from.id) ?? 0
    if (n >= MAX_TRIES || !timingSafeEqual(Buffer.from(said), Buffer.from(c.code))) { this.tries.set(from.id, n + 1); return this.state.person?.id !== from.id }
    this.code = null
    const old = this.state.person
    this.state = { ...this.state, person: { id: from.id, name: [from.first_name, from.last_name].filter(Boolean).join(' ') || 'Somebody', username: from.username ?? null, since: Date.now() }, told: [], drafts: [] }
    this.mute = null; this.muteUntil = 0
    // what waits already is not told one by one
    let items: Item[] = []
    try { items = (await this.itemsNow()).items } catch (err) { console.error('telegram: what waits already', err) }
    this.count(items)
    items = items.filter((i) => !i.news)
    this.save()
    this.o.log({ do: 'telegram-person', ok: true, name: this.state.person!.name })
    if (old && old.id !== from.id) await bot.say(old.id, { text: 'Evoflock is not connected to you here any more.' }).catch(() => {})
    await bot.say(from.id, { text: `Evoflock is connected to you. ${HELP}${items.length ? `\n\n${items.length === 1 ? 'One thing waits' : `${items.length} things wait`} for you already.` : ''}` })
    return true
  }

  private async written(m: BotMessage): Promise<void> {
    const chat = m.chat.id, bot = this.bot!, text = m.text?.trim()
    if (!text) { await bot.say(chat, { text: 'I can only pass on words for now.' }); return }
    const cmd = /^\/([a-z]+)(?:@\w+)?$/i.exec(text)?.[1]?.toLowerCase()
    if (cmd === 'needs') return this.showNeeds()
    if (cmd === 'jobs') return this.showJobs()
    if (cmd) { await bot.say(chat, { text: HELP }); return }
    const to = m.reply_to_message && this.state.told.find((t) => t.message === m.reply_to_message!.message_id)?.about
    if (to) return this.replied(to, text, false)
    return this.offer(text)
  }
  /** Words to something that was told. */
  private async replied(to: About, text: string, namesOk: boolean): Promise<void> {
    const chat = this.state.person!.id, bot = this.bot!, more = namesOk ? { namesOk: true } : {}
    let r: { status: number; body: any }, said: string
    if (to.why) { r = await this.answer(to.need!, { yes: false, why: text }); said = 'You said no, and why.' }
    else if (to.job) {
      const now = await this.o.call('GET', `/jobs/${to.job.id}`)
      if (now.status === 200 && now.body.job.run?.id !== to.job.run) throw new Refusal('this job was done again since; look at it in Evoflock', 409)
      r = await this.o.call('POST', `/jobs/${to.job.id}/again`, { text, ...more }); said = 'It does it again, with what you said.'
    } else if (to.need && to.how === 'yes') { await bot.say(chat, { text: 'Please press one of the buttons under that message.' }); return }
    else if (to.need && to.how !== 'look') { r = await this.answer(to.need, { ...(to.how === 'done' ? { done: true } : {}), text, ...more }); said = 'Your answer is on its way.' }
    else if (to.room !== undefined) { r = await this.o.call('POST', `/chat/rooms/${to.room}/messages`, { text, ...more }); said = 'Sent.' }
    else throw new Refusal('nobody lives there to write to')
    if (good(r)) {
      // it was answered here, so nothing is written under it later
      const t = this.state.told.find((x) => x.about === to)
      if (t && (to.need || to.job)) { t.open = false; delete t.text; if (t.message !== null) await bot.bare(chat, t.message).catch(() => {}); this.save() }
      await bot.say(chat, { text: said })
      return
    }
    if (r.body?.needs !== 'names') throw new Refusal(r.body?.error ?? 'it failed')
    const d = this.draft(text, to)
    await bot.say(chat, { text: sentence(r.body.error), buttons: [[button('Yes, anyway', `s:${d.id}`), button('Never mind', `x:${d.id}`)]] })
  }
  private draft(text: string, about?: About): Draft {
    const d: Draft = { id: randomUUID().slice(0, 8), text, at: Date.now(), ...(about ? { about } : {}) }
    this.state.drafts.push(d)
    this.save()
    return d
  }
  private async answer(need: string, body: Record<string, unknown>) {
    const r = await this.o.call('POST', `/needs/${need}`, body)
    this.o.log({ do: 'telegram-answer', ok: good(r), need })
    return r
  }

  // ---- a new job, or words to one of them
  private async living(): Promise<{ id: Id; name: string }[]> {
    const r = await this.o.call('GET', '/creatures')
    return ((r.body.creatures ?? []) as { id: Id; name: string | null; alive: boolean; copy?: boolean; mode?: string }[]).filter((c) => c.alive && !c.copy && c.mode !== 'alone').map((c) => ({ id: c.id, name: c.name ?? `Number ${c.id}` }))
  }
  private async offer(text: string): Promise<void> {
    const chat = this.state.person!.id, r = await this.o.call('POST', '/jobs/fit', { text }), fit = r.body?.fit as { id: number; name: string | null; why: { text: string } } | undefined
    if (!good(r) && r.status !== 409) throw new Refusal(r.body?.error ?? 'it failed')
    const d = this.draft(text), name = fit?.name ?? `Number ${fit?.id}`
    await this.bot!.say(chat, { text: fit && good(r) ? `Shall ${name} do this as a job?\n\n${sentence(fit.why.text)}` : 'Nobody here can take a job now. You can still write it to somebody.', buttons: [
      ...(fit && good(r) ? [[button(`Yes, ${name}`, `j:${d.id}:${fit.id}`)], [button('Somebody else', `e:${d.id}`)]] : []), [button('It’s no job, just a message', `m:${d.id}`)], [button('Never mind', `x:${d.id}`)]] })
  }

  private async showNeeds(): Promise<void> {
    const chat = this.state.person!.id, { items: all, unseen } = await this.itemsNow(), items = all.filter((i) => !i.news)
    if (!items.length) { await this.bot!.say(chat, { text: !unseen.length ? 'Nothing needs you now.' : 'Nobody asked for you, but not everyone can be asked just now.' }); return }
    for (const i of items.slice(0, 10)) if (!await this.send(i)) await this.bot!.say(chat, { text: 'One thing can’t be shown now. Look at it in Evoflock.' })
    if (items.length > 10) await this.bot!.say(chat, { text: `And ${items.length - 10} more. You find them in Evoflock.` })
  }
  private async showJobs(): Promise<void> {
    const r = await this.o.call('GET', '/jobs')
    if (!good(r)) throw new Refusal(r.body?.error ?? 'the jobs cannot be read')
    const SAYS: Record<string, string> = { given: 'has it', working: 'works on it', asks: 'asks you something', cannot: 'can’t do it', gone: 'is not there any more', ready: 'is done, and waits for your word' }
    const open = (r.body.jobs as JobView[]).filter((j) => j.run && SAYS[j.run.state])
    const line = (j: JobView) => `• ${callIt(j, 100)}\n   ${j.run!.who.name ?? 'Somebody'} ${SAYS[j.run!.state]}${j.run!.progress?.text ? `: ${cut(j.run!.progress.text, 100)}` : ''}`
    await this.bot!.say(this.state.person!.id, { text: open.length ? cut([...open.slice(0, 15).map(line), ...(open.length > 15 ? [`And ${open.length - 15} more.`] : [])].join('\n\n'), MAX_SAY) : 'No job is open. Write what should be done to give one.' })
  }

  // ---- buttons
  private async pressed(data: string, m: BotMessage | undefined): Promise<void> {
    const chat = this.state.person!.id, bot = this.bot!, [, op = '', rest = ''] = /^([a-zA-Z]\d?):(.{1,62})$/.exec(data) ?? []
    /** What came of it, under the words of the message; its buttons go. */
    const over = async (what: string) => {
      const t = m && this.state.told.find((x) => x.message === m.message_id)
      if (t) { t.open = false; delete t.text; this.save() }
      if (m?.text) await bot.edit(chat, m.message_id, { text: `${cut(m.text, MAX_SAY + 190 - what.length)}\n\n${what}` })
      else await bot.say(chat, { text: what })
    }
    const settle = async (r: { status: number; body: any }, what: string) => {
      if (good(r)) return over(`✓ ${what}`)
      const why = sentence(r.body?.error ?? 'it failed')
      // it was seen to already, or is not there any more
      if (r.status === 409 || r.status === 404) return over(why)
      throw new Refusal(why)
    }
    if (op === 'y') { const r = await this.answer(rest, { yes: true }), say = r.body?.ask?.say; return settle(r, `You said yes.${typeof say === 'string' && say ? ` ${sentence(cut(say, 300))}` : ''}`) }
    if (op === 'n') {
      const w = await this.waiting(rest)
      if (!w?.needsWhy) return settle(await this.answer(rest, { yes: false }), 'You said no.')
      const message = await bot.say(chat, { text: 'What should change? Reply to this message, so that it can do better.', force: true })
      this.state.told.push({ key: '', message, open: false, about: { need: rest, why: true } })
      return this.save()
    }
    if (op[0] === 'o') {
      const x = (await this.waiting(rest))?.options[Number(op[1])]
      return x === undefined ? over('This was answered already, or waits no more.') : settle(await this.answer(rest, { text: x }), `You said: ${x}`)
    }
    if (op === 'd') return settle(await this.answer(rest, { done: true }), 'Marked as done.')
    if (op === 'a') return settle(await this.answer(rest, { aside: true }), 'You put it aside.')
    if (op === 'u' || op === 'p') {
      const r = await this.o.call('POST', '/many', { steps: [{ creature: /^\d+$/.test(rest) ? Number(rest) : rest, do: op === 'u' ? 'wake-now' : 'pause' }] }), one = r.body?.results?.[0]
      if (!one?.ok) throw new Refusal(one?.error ?? r.body?.error ?? 'it failed')
      return over(op === 'u' ? '✓ It is told to wake.' : '✓ It is paused.')
    }
    if (op === 'g') {
      const [job, run] = rest.split(':').map(Number), now = await this.o.call('GET', `/jobs/${job}`)
      if (now.status !== 200 || now.body.job.run?.id !== run) return over('This is not its newest result any more. Look at it in Evoflock.')
      return settle(await this.o.call('POST', `/jobs/${job}/good`, {}), 'You said it is good.')
    }
    // what was typed
    const [, id, who] = /^([0-9a-f]{8})(?::(.+))?$/.exec(rest) ?? [], d = this.state.drafts.find((x) => x.id === id)
    if (!d) return over('This is too long ago. Please write it again.')
    const drop = () => { this.state.drafts = this.state.drafts.filter((x) => x !== d); this.save() }
    if (op === 'x') { drop(); return over('Never mind.') }
    if (op === 's' && d.about) { drop(); await this.replied(d.about, d.text, true); return m && bot.bare(chat, m.message_id).catch(() => {}) }
    if ((op === 'e' || op === 'm') && m) {
      const job = op === 'e', all = (await this.living()).filter((c) => !job || typeof c.id === 'number')
      if (!all.length) return over('Nobody lives here now.')
      const list = all.slice(0, 40).map((c) => button(c.name, `${job ? 'j' : 't'}:${d.id}:${c.id}`))
      return bot.edit(chat, m.message_id, { text: `${job ? 'Who should do it?' : 'Who should get the message?'}${all.length > 40 ? ' These are the first 40.' : ''}`, buttons: [...rows(list), [button('Never mind', `x:${d.id}`)]] })
    }
    // the capital: also with a name that whoever gets it doesn't know
    if (/^[jt]$/i.test(op) && who) {
      const job = op.toLowerCase() === 'j', sure = op !== op.toLowerCase() ? { namesOk: true } : {}, name = (await this.living()).find((c) => String(c.id) === who)?.name ?? 'It'
      const r = job ? await this.o.call('POST', '/jobs', { text: d.text, who: Number(who), ...sure }) : await this.o.call('POST', `/chat/rooms/${await this.roomOf(who)}/messages`, { text: d.text, ...sure })
      if (r.body?.needs === 'names' && m) return bot.edit(chat, m.message_id, { text: sentence(r.body.error), buttons: [[button('Yes, anyway', `${op.toUpperCase()}:${d.id}:${who}`), button('Never mind', `x:${d.id}`)]] })
      if (!good(r)) throw new Refusal(r.body?.error ?? 'it failed')
      drop()
      this.o.log({ do: job ? 'telegram-job' : 'telegram-message', ok: true, ...(/^\d+$/.test(who) ? { creature: Number(who) } : {}) })
      return over(job ? `✓ ${name} has the job.${this.state.jobs ? ' You hear from me when it is done.' : ''}` : `✓ Sent to ${name}.`)
    }
  }
  private async waiting(need: string): Promise<Shown | undefined> {
    const n = await this.needs()
    return [...n.creatures.flatMap((r) => r.reasons.flatMap((x) => x.waits ?? [])), ...n.others].find((w) => w.id === need)
  }
}
