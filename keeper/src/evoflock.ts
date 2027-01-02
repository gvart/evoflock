import { createHash, createPublicKey, verify } from 'node:crypto'
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { hostname } from 'node:os'
import { join } from 'node:path'
import { COLOURS } from './colours.ts'
import { bodyFrom, type Body } from './evolve.ts'
import type { BroughtFile } from './brought.ts'
import { canonical, MAX_GENOME, parseGenome, TICKET, type Genome } from './genes.ts'
import { houseConfirms, houseProof, ownKey, signGenome } from './genome-sign.ts'
import { readSealed, writeSealed, type Place } from './seal.ts'

/** evoflock.com, where people share agents: signing in with an account there, bringing an agent from there, and sharing one.
 *
 *  This house can be at any address, so the site can't send anybody back to it. It gets a code, the person says yes to that code
 *  on the site in a browser of their own, and the house, which asks meanwhile, gets a key. With it the house can see who that is and what
 *  they shared, and leave a file there for them to read and publish. No password comes through here. Nothing here needs an account but sharing. */

export const SITE = 'https://evoflock.com'
/** The public keys evoflock.com signs its receipts with (src/receipts.ts there; the private half is a secret of the site). A file
 *  from there is taken only with a receipt that one of them signed. A new key is added here before the site begins to use it. */
export const SITE_KEYS = ['to303GmXdFKhPIXDxUFH1TBo2TtHfxOrvJYc5DzwWy4']
export type Stars = { stars: number; from: number }
/** What this house got with somebody else's agent, for the site. `model`: the id the provider gives it, in small letters. */
export type Confirm = { maker: string; agent: string; version: number; bench: string; model: string; seed: string; times: number; adds: number; low: number; high: number }
/** What the site says to it: whether it fits what the maker measured, and how many others did or did not. */
export type Confirmed = { fits: boolean; confirmed: number; differed: number }
export type Shared = { name: string; slug: string; latest: number; page: string; downloads: number; stars: Stars | null
  /** the rest is there once the site knows it. state: who sees it (off: its maker took it off for now) */ state?: State; why?: string; tagline?: string; category?: string; licence?: string; likes?: number; /** taken in the last 7 days */ week?: number; /** in each of the last 30 days; null: not counted so long yet */ month?: number[] | null; updated?: number }
const STATES = ['public', 'hidden', 'closed', 'waits', 'off'] as const
export type State = typeof STATES[number]
/** One of them with all the site says about it. */
export type SharedWhole = Shared & { text: string; example: Story['example']; tags: string[]; trend: { week: number; before: number | null; place: { at: number; of: number } | null } | null
  grades: { bench: string; model: string; level: number; tries: number; confirmed: number; differed: number }[]
  /** as the file of the newest version says */ benchmarks: { id: string; name: string; adds: number | null; low: number | null; high: number | null; model: string }[]
  versions: { number: number; notes: string; made: number }[] }
export type AccountView = { state: 'out' | 'waiting' | 'in'; username: string | null; page: string | null; since: number | null
  /** what the person says yes to, and where */ code: string | null; link: string | null; until: number | null
  /** why the last sign-in came to nothing, or ended */ trouble: string | null }
/** An agent as the list of the site shows it. `official`: the site says that Evoflock itself made and trained it. */
export type Listed = { maker: string; agent: string; account?: string; official: boolean; name: string; tagline: string; licence: string; stars: Stars | null; downloads: number; tags: string[]; latest: number; look: Body | null; colour: string | null; /** lines of it to look at twice */ odd: number }
export type Found = { agents: Listed[]; total: number; more: boolean; page: number; /** the tags that are used most */ tags: string[] }
export const SORTS = ['new', 'downloads', 'likes', 'rating'] as const
/** What its maker adds for its page: a note, and one example of its work. Never in the .genome file. */
export type Story = { about: string; example: { job: string; answer: string; model: string; /** when its maker last changed it there; only the site says that */ changed?: number } | null }
/** The most letters of each, as on the site. */
export const MOST = { about: 600, job: 300, answer: 2000, model: 60, notes: 500 }
/** An agent on the site, as it says itself. */
export type Offer = { maker: string; agent: string; account?: string; official: boolean; name: string; tagline: string; licence: string; stars: Stars | null; downloads: number; story: Story; tags: string[]; page: string; latest: number; version: number; made: number; notes: string
  /** how it is drawn there; null: the site doesn't say */ look: Body | null; colour: string | null }
/** Which agent, and which version of it; null: the newest. */
export type Ref = { maker: string; agent: string; version: number | null }
/** Where a file came from. */
export type Origin = { maker: string; agent: string; version: number; /** the account it came from, by a mark of the site. A name can be given up and be somebody else's one day; this never is */ account?: string }
const ACCOUNT = /^[0-9a-f]{24}$/
/** Whether two are of the same agent. Two accounts are two makers, whatever they are called. One that came before the site said whose it is goes by its name. */
export const sameAgent = (a: Omit<Origin, 'version'>, b: Omit<Origin, 'version'>): boolean => a.maker === b.maker && a.agent === b.agent && (!a.account || !b.account || a.account === b.account)
/** A reason that can be shown. */
export class NotDone extends Error { readonly status: number; constructor(message: string, status = 400) { super(message); this.status = status } }

type Kept = { token: string; username: string; since: number; /** the key of this house, once the site has it for this account */ house?: string }
type Waiting = { secret: string; code: string; link: string; until: number; every: number; stop: AbortController }
export type EvoflockOptions = { /** KEEPER_DATA */ dir: string; clock: () => number; log(payload: Record<string, unknown>): void
  /** for tests: another site, how often it is asked, in ms, and the keys its receipts are signed with (none: it gives no receipts) */ base?: string; every?: number; keys?: string[] }

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const MAX_ANSWER = 512 * 1024, TIMEOUT = 30_000, MAX_BENCH = 2 * 1024 * 1024, /** what the site said to the benchmarks of others' agents that were sent */ SENT = 'evoflock-confirms.json'
/** A benchmark that the site signed, as it lists it. */
export type OfficialPack = { id: string; name: string; about: string; category: string; asks: number; briefs: number; sum: string; sha256: string }
const NAME = /^[a-z0-9](?:-?[a-z0-9]){0,40}$/
const line = (v: unknown, max: number): string => (typeof v === 'string' ? v.replace(/[\p{Cc}\p{Cf}\s]+/gu, ' ').trim().slice(0, max) : '')
const lines = (v: unknown, max: number): string => (typeof v === 'string' ? v.replace(/\r\n?/g, '\n').replace(/[^\P{Cc}\n]|\p{Cf}/gu, ' ').replace(/[^\S\n]+/g, ' ').replace(/ ?\n ?/g, '\n').replace(/\n{3,}/g, '\n\n').trim().slice(0, max) : '')
const starsOf = (v: unknown): Stars | null => (isObj(v) && typeof v.stars === 'number' && count(v.from) ? { stars: Math.min(5, Math.max(1, v.stars)), from: count(v.from) } : null)
const tagsOf = (v: unknown, most: number): string[] => (Array.isArray(v) ? v : []).map((t) => line(t, 24)).filter(Boolean).slice(0, most)
const colourOf = (v: unknown): string | null => COLOURS.find((c) => c === v) ?? null
function storyOf(v: unknown): Story {
  const s = isObj(v) ? v : {}, e = isObj(s.example) ? s.example : {}, job = line(e.job, MOST.job), answer = lines(e.answer, MOST.answer)
  return { about: lines(s.about, MOST.about), example: job && answer ? { job, answer, model: line(e.model, MOST.model), ...(typeof e.changed === 'number' && e.changed > 0 && Number.isSafeInteger(e.changed) ? { changed: e.changed } : {}) } : null }
}
/** What goes along with a file, from the page: a text that is too long is said, and not cut. */
export function parseSaid(v: unknown): { story: Story; notes: string } {
  const o = isObj(v) ? v : {}, s = isObj(o.story) ? o.story : {}, e = isObj(s.example) ? s.example : {}
  for (const [what, x, max] of [['The note', s.about, MOST.about], ['The job', e.job, MOST.job], ['The answer', e.answer, MOST.answer], ['The name of the model', e.model, MOST.model], ['What is new', o.notes, MOST.notes]] as const) {
    if (x !== undefined && x !== null && typeof x !== 'string') throw new NotDone(`${what} must be text.`)
    if (lines(x, 1e6).length > max) throw new NotDone(`${what} can have up to ${max} letters.`)
  }
  if (!lines(e.job, 1) !== !lines(e.answer, 1)) throw new NotDone('An example needs the job and what it answered.')
  return { story: storyOf({ ...s, example: { ...e, changed: undefined } }), notes: lines(o.notes, MOST.notes) }
}
const accountIn = (v: Record<string, unknown>): { account?: string } => (typeof v.account === 'string' && ACCOUNT.test(v.account) ? { account: v.account } : {})
const count = (v: unknown): number => (typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= 1e6 ? v : 0)

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)

/** An agent from what somebody has of it: its page's address, the app's own link, or @maker/agent. */
export function refFrom(typed: unknown, base = SITE): Ref {
  const no = new NotDone(`That is not the link of an agent. It looks like ${new URL(base).host}/@maker/agent.`)
  const s = typeof typed === 'string' && typed.length <= 500 ? typed.trim() : ''
  const host = new URL(base).host.replaceAll('.', '\\.')
  const path = /^evoflock:\/\/agents\/(.*)$/i.exec(s)?.[1] ?? new RegExp(`^(?:https?://)?(?:www\\.)?${host}/(.*)$`, 'i').exec(s)?.[1] ?? s
  const m = /^@([a-z0-9-]+)\/([a-z0-9-]+)(?:\/v\/(\d{1,6}))?(?:\/file)?\/?(?:[?#].*)?$/i.exec(path)
  const maker = m?.[1]!.toLowerCase(), agent = m?.[2]!.toLowerCase(), version = m?.[3] === undefined ? null : Number(m[3])
  if (!maker || !agent || !NAME.test(maker) || !NAME.test(agent) || version === 0) throw no
  return { maker, agent, version }
}
/** Checked field by field, as it comes from outside. */
export function parseOrigin(v: unknown): Origin {
  if (!isObj(v) || Object.keys(v).some((k) => !['maker', 'agent', 'version', 'account'].includes(k)) || typeof v.maker !== 'string' || typeof v.agent !== 'string' || !NAME.test(v.maker) || !NAME.test(v.agent) || !count(v.version) || (v.account !== undefined && !(typeof v.account === 'string' && ACCOUNT.test(v.account)))) throw new Error('from must name an agent on the site')
  return { maker: v.maker, agent: v.agent, version: v.version as number, ...accountIn(v) }
}

/** What this house is called on the site. In a container the name of the computer is only a number, and says nothing. */
const calledHere = (): string => { const h = line(hostname().replace(/\.(local|lan|home|fritz\.box)$/i, ''), 40); return !h || /^[0-9a-f]{12}$|^localhost$/i.test(h) ? 'Evoflock' : `Evoflock on ${h}` }

export class Evoflock {
  private readonly o: EvoflockOptions
  private readonly base: string
  private readonly keys: string[]
  private readonly place: Place
  private kept: Kept | null = null
  private waiting: Waiting | null = null
  private trouble: string | null = null

  constructor(o: EvoflockOptions) {
    this.o = o
    this.base = o.base ?? SITE
    this.keys = o.keys ?? (o.base === undefined ? SITE_KEYS : [])
    this.place = { file: join(o.dir, 'evoflock', 'account.json'), key: join(o.dir, 'keys', 'evoflock.key'), what: 'Evoflock account' }
    try { this.kept = (readSealed(this.place) as Kept | undefined) ?? null } catch (err) { this.trouble = 'The sign-in could not be read. Sign in again.'; console.error('evoflock:', (err as Error).message) }
  }

  private get host(): string { return new URL(this.base).host }
  private async read(r: Response, max: number): Promise<Buffer> {
    const chunks: Uint8Array[] = []
    let n = 0
    for await (const c of r.body ?? []) { n += (c as Uint8Array).length; if (n > max) throw new NotDone(`${this.host} sent too much.`, 502); chunks.push(c as Uint8Array) }
    return Buffer.concat(chunks)
  }
  private async ask(path: string, init: RequestInit = {}, max = MAX_ANSWER): Promise<{ status: number; body: Buffer }> {
    try {
      const signal = AbortSignal.any([AbortSignal.timeout(TIMEOUT), ...(init.signal ? [init.signal] : [])])
      const r = await fetch(`${this.base}${path}`, { ...init, redirect: 'error', signal })
      const body = await this.read(r, max)
      // for a file it is said on a page, which nobody here reads
      if (r.status === 429 && !/json/.test(r.headers.get('content-type') ?? '')) throw new NotDone(`${this.host} was asked very often in one minute. Wait a minute and try again.`, 409)
      return { status: r.status, body }
    } catch (err) {
      if (err instanceof NotDone) throw err
      throw new NotDone(`${this.host} can’t be reached from the computer this runs on.`, 502)
    }
  }
  /** The same for what may be asked twice: of many files one can get lost, and the others need not be sent again for it. */
  private async surely(path: string, init: RequestInit, max?: number): Promise<{ status: number; body: Buffer }> {
    const since = Date.now(), one = () => this.ask(path, init, max)
    const r = await one().catch((err: unknown) => { if (err instanceof NotDone && err.status === 502 && Date.now() - since < 5000) return null; throw err })
    if (r && r.status < 500) return r
    await new Promise((f) => { setTimeout(f, this.o.every ?? 1000) })
    return one()
  }
  /** Asks for JSON. A refusal comes with the site's own words, which are for people. */
  private async json(path: string, init?: RequestInit): Promise<Record<string, unknown>> {
    const r = await this.ask(path, init)
    let v: unknown = null
    try { v = JSON.parse(r.body.toString('utf8')) } catch { /* said below */ }
    if (r.status !== 200) throw new NotDone((isObj(v) && line(v.error, 300)) || (r.status === 404 ? `There is no such agent on ${this.host}.` : `${this.host} could not do it now. Try again later.`), r.status === 404 ? 404 : r.status < 500 ? 409 : 502)
    if (!isObj(v)) throw new NotDone(`${this.host} sent an answer that cannot be read.`, 502)
    return v
  }
  private readonly post = (path: string, body: unknown, signal?: AbortSignal) => this.json(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), ...(signal ? { signal } : {}) })
  /** The same with the key of who is signed in. When the site knows it no more, so does this house. */
  private async own(path: string, init: RequestInit = {}, twice = false): Promise<Record<string, unknown>> {
    const k = this.kept
    if (!k) throw new NotDone('Sign in first.', 409)
    const r = await this[twice ? 'surely' : 'ask'](path, { ...init, headers: { ...init.headers, authorization: `Bearer ${k.token}` } })
    if (r.status === 401) {
      if (this.kept === k) { this.drop(); this.trouble = `This app was disconnected on ${this.host}. Sign in again.` }
      throw new NotDone(`This app was disconnected on ${this.host}. Sign in again.`, 409)
    }
    let v: unknown = null
    try { v = JSON.parse(r.body.toString('utf8')) } catch { /* said below */ }
    if (r.status !== 200 || !isObj(v)) throw new NotDone((isObj(v) && line(v.error, 300)) || `${this.host} could not do it now. Try again later.`, r.status >= 400 && r.status < 500 ? 409 : 502)
    return v
  }

  // ---- the account
  view(): AccountView {
    const w = this.waiting, k = this.kept
    return { state: w ? 'waiting' : k ? 'in' : 'out', username: k?.username ?? null, page: k ? `${this.base}/@${k.username}` : null, since: k?.since ?? null, code: w?.code ?? null, link: w?.link ?? null, until: w?.until ?? null, trouble: this.trouble }
  }
  /** Begins a sign-in. `fresh`: with making an account. */
  async begin(fresh: boolean): Promise<void> {
    this.cancel()
    const v = await this.post('/api/apps/start', { name: calledHere() })
    const code = line(v.code, 20), secret = line(v.secret, 100), seconds = count(v.seconds)
    if (!/^[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(code) || !secret || !seconds) throw new NotDone(`${this.host} sent an answer that cannot be read.`, 502)
    this.cancel() // another one may have begun meanwhile
    this.trouble = null
    // the address is made here: whatever an answer says, nobody is sent to another site
    this.waiting = { code, secret, link: `${this.base}/link?code=${code}${fresh ? '&new=1' : ''}`, until: this.o.clock() + Math.min(seconds, 3600) * 1000, every: this.o.every ?? Math.min(60, Math.max(5, count(v.every))) * 1000, stop: new AbortController() }
    void this.wait(this.waiting)
  }
  private async wait(w: Waiting): Promise<void> {
    const over = (trouble: string | null) => { if (this.waiting === w) { this.waiting = null; this.trouble = trouble } }
    while (this.waiting === w) {
      await new Promise((r) => { setTimeout(r, w.every).unref() })
      if (this.waiting !== w) return
      if (this.o.clock() > w.until) return over('Nobody said yes to the code in time. Start again.')
      let v: Record<string, unknown>
      // the site may be away for a moment: it is asked again until the code ends
      try { v = await this.post('/api/apps/token', { secret: w.secret }, w.stop.signal) } catch { continue }
      if (v.state === 'waiting') continue
      const token = line(v.token, 200), username = line(v.username, 40)
      if (v.state !== 'yes') return over(v.state === 'no' ? `You said no on ${this.host}, so nothing was connected.` : 'The code is too old. Start again.')
      if (this.waiting !== w) return void this.end(token) // called off while the answer was on its way
      if (!token || !NAME.test(username)) return over(`${this.host} sent an answer that cannot be read.`)
      try {
        const old = this.kept?.token, kept = { token, username, since: this.o.clock() }
        for (const d of ['evoflock', 'keys']) mkdirSync(join(this.o.dir, d), { recursive: true, mode: 0o700 })
        writeSealed(this.place, kept)
        this.kept = kept
        if (old) void this.end(old)
        this.o.log({ do: 'evoflock-login', ok: true, username })
        // sharing asks again when the site could not be told now
        void this.introduce().catch(() => {})
        return over(null)
      } catch (err) { console.error('evoflock:', (err as Error).message); void this.end(token); return over('The sign-in could not be saved. The log has the details.') }
    }
  }
  /** Tells the site that a key is not used any more. When it can't be reached, the person can still end it there. */
  private async end(token: string): Promise<void> { try { await this.ask('/api/apps/token', { method: 'DELETE', headers: { authorization: `Bearer ${token}` } }) } catch { /* see above */ } }
  private drop(): void { rmSync(this.place.file, { force: true }); this.kept = null }
  cancel(): void { this.waiting?.stop.abort(); this.waiting = null }
  async out(): Promise<void> {
    this.cancel()
    this.trouble = null
    const k = this.kept
    this.drop()
    if (k) { this.o.log({ do: 'evoflock-logout', ok: true }); await this.end(k.token) }
  }
  close(): void { this.cancel() }

  /** Tells the site the key this house signs its files with, so that what it shares counts as this person's. Once per sign-in. */
  private async introduce(): Promise<void> {
    const k = this.kept
    if (!k) return
    const proof = houseProof(this.o.dir, k.username)
    if (k.house === proof.key) return
    const r = await this.ask('/api/house', { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${k.token}` }, body: JSON.stringify(proof) })
    // a site that does not know houses yet takes files as before
    if (r.status === 404 || r.status === 401) return
    if (r.status !== 200) { let v: unknown = null; try { v = JSON.parse(r.body.toString('utf8')) } catch { /* said below */ } throw new NotDone((isObj(v) && line(v.error, 300)) || `${this.host} could not do it now. Try again later.`, r.status < 500 ? 409 : 502) }
    if (this.kept !== k) return
    this.kept = { ...k, house: proof.key }
    try { writeSealed(this.place, this.kept) } catch (err) { console.error('evoflock:', (err as Error).message) }
  }

  /** Asks the site to choose the tasks of a benchmark that is about to be taken, and to count the try. With its ticket the
   *  result counts for more there: nobody can take a benchmark many times, unseen, and keep the best. Null when nobody is
   *  signed in, or the site can't be reached or gives none: the benchmark is then taken with tasks this house chose, as ever. */
  async ticket(bench: string): Promise<{ ticket: string; seed: string } | null> {
    const k = this.kept
    if (!k || !/^[a-z0-9-]{1,40}$/.test(bench)) return null
    try {
      const r = await this.ask('/api/tickets', { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${k.token}` }, body: JSON.stringify({ bench }) })
      const v: unknown = r.status === 200 ? JSON.parse(r.body.toString('utf8')) : null
      return isObj(v) && typeof v.ticket === 'string' && TICKET.test(v.ticket) && typeof v.seed === 'string' && /^[0-9a-f]{8}$/.test(v.seed) ? { ticket: v.ticket, seed: v.seed } : null
    } catch { return null }
  }

  /** Sends what this house got when it took the benchmark of somebody else's agent again, on the same tasks and the same model.
   *  The site counts it with the others who did: as one who got about the same, or as one who got something else. */
  async confirm(c: Confirm): Promise<Confirmed> {
    const k = this.kept
    if (!k) throw new NotDone('Sign in to evoflock.com first.', 401)
    await this.introduce()
    const words = `evoflock-confirm\n${canonical({ by: k.username, maker: c.maker, agent: c.agent, version: c.version, bench: c.bench, model: c.model, seed: c.seed, times: c.times, adds: c.adds, low: c.low, high: c.high })}`
    const r = await this.ask('/api/confirms', { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${k.token}` }, body: JSON.stringify({ ...c, ...houseConfirms(this.o.dir, words) }) })
    let v: unknown = null
    try { v = JSON.parse(r.body.toString('utf8')) } catch { /* said below */ }
    if (r.status !== 200 || !isObj(v) || typeof v.fits !== 'boolean') throw new NotDone((isObj(v) && line(v.error, 300)) || `${this.host} could not take it now. Try again later.`, r.status >= 400 && r.status < 500 ? (r.status === 404 ? 409 : r.status) : 502)
    return { fits: v.fits, confirmed: count(v.confirmed), differed: count(v.differed) }
  }
  /** What the site said to each run that was sent, by the id of the run: kept, so that the page still knows tomorrow. */
  sent(): Record<string, Confirmed & { at: number }> {
    try { const v: unknown = JSON.parse(readFileSync(join(this.o.dir, SENT), 'utf8')); return isObj(v) ? v as Record<string, Confirmed & { at: number }> : {} } catch { return {} }
  }
  keepSent(run: string, c: Confirmed): void {
    const all = Object.entries({ ...this.sent(), [run]: { ...c, at: this.o.clock() } }).sort((a, b) => b[1].at - a[1].at).slice(0, 200)
    try { writeFileSync(join(this.o.dir, SENT), JSON.stringify(Object.fromEntries(all)), { mode: 0o600 }) } catch (err) { console.error('evoflock:', (err as Error).message) }
  }

  // ---- agents
  private sharedOf(a: Record<string, unknown>): Shared | null {
    const slug = line(a.slug, 60), state = STATES.find((x) => x === a.state)
    if (!NAME.test(slug)) return null
    return { name: line(a.name, 80) || slug, slug, latest: count(a.latest) || 1, downloads: count(a.downloads), stars: starsOf(a.rating), page: `${this.base}/@${this.kept!.username}/${slug}`,
      ...(state ? { state, ...(line(a.why, 500) ? { why: line(a.why, 500) } : {}), tagline: line(a.tagline, 200), category: line(a.category, 40), licence: line(a.licence, 40), likes: count(a.likes), week: count(a.week), month: Array.isArray(a.month) ? a.month.slice(-30).map(count) : null, updated: num(a.updated) ?? 0 } : {}) }
  }
  /** What this person shared there. */
  async mine(): Promise<Shared[]> {
    const v = await this.own('/api/me')
    return (Array.isArray(v.agents) ? v.agents : []).filter(isObj).flatMap((a) => this.sharedOf(a) ?? []).slice(0, 200)
  }
  /** One of them, with its versions and the words of its page. */
  async one(slug: unknown): Promise<SharedWhole> {
    if (typeof slug !== 'string' || !NAME.test(slug)) throw new NotDone('There is no such agent of yours.', 404)
    const v = await this.own(`/api/mine/${slug}`), s = this.sharedOf(v)
    if (!s) throw new NotDone(`${this.host} sent an answer that cannot be read.`, 502)
    const t = isObj(v.trend) ? v.trend : null, at = t && isObj(t.place) ? t.place : null, l = (x: unknown) => (Array.isArray(x) ? x : []).filter(isObj)
    return { ...s, text: typeof v.text === 'string' ? v.text.slice(0, 60_000) : '', example: storyOf({ example: v.example }).example, tags: tagsOf(v.tags, 6),
      trend: t ? { week: count(t.week), before: num(t.before), place: at && count(at.at) ? { at: count(at.at), of: count(at.of) } : null } : null,
      grades: l(v.grades).slice(0, 100).map((g) => ({ bench: line(g.bench, 40), model: line(g.model, 80), level: count(g.level), tries: count(g.tries), confirmed: count(g.confirmed), differed: count(g.differed) })),
      benchmarks: l(v.benchmarks).slice(0, 40).map((b) => ({ id: line(b.id, 40), name: line(b.name, 80) || line(b.id, 40), adds: num(b.adds), low: num(b.low), high: num(b.high), model: line(isObj(b.on) ? b.on.id : '', 80) })),
      versions: l(v.versions).slice(0, 500).flatMap((x) => (count(x.number) ? [{ number: count(x.number), notes: lines(x.notes, MOST.notes), made: num(x.made) ?? 0 }] : [])) }
  }
  private async look(ref: Ref): Promise<{ offer: Offer; sha256: string }> {
    const v = await this.json(`/api/agents/@${ref.maker}/${ref.agent}`)
    const latest = count(v.latest), version = ref.version ?? latest
    const one = (Array.isArray(v.versions) ? v.versions : []).filter(isObj).find((x) => x.number === version)
    if (!one || !/^[0-9a-f]{64}$/.test(String(one.sha256))) throw new NotDone('There is no such version of this agent.', 404)
    // the site's receipt says whose this version is and what its file must be: an answer that only looks like the site's has none
    if (this.keys.length && !this.receipted({ maker: ref.maker, agent: ref.agent, version, sha256: String(one.sha256), made: one.made, house: one.house === true }, one.receipt)) throw new NotDone(`${this.host} did not show that this version is its own, so it was not taken. Try again later.`, 502)
    return { sha256: String(one.sha256), offer: { maker: ref.maker, agent: ref.agent, ...accountIn(v), official: v.official === true, name: line(v.name, 80) || ref.agent, tagline: line(v.tagline, 200), licence: line(v.licence, 40), stars: starsOf(v.rating), downloads: count(v.downloads), story: storyOf(v.story), tags: tagsOf(v.tags, 6), page: `${this.base}/@${ref.maker}/${ref.agent}`, latest, version, made: typeof one.made === 'number' ? one.made : 0, notes: line(one.notes, 500), look: bodyFrom(v.look), colour: colourOf(v.colour) } }
  }
  /** Whether the site signed these words about a version: the same words, in the same order, as it signs them. */
  private receipted(r: { maker: string; agent: string; version: number; sha256: string; made: unknown; house: boolean }, sig: unknown): boolean {
    if (typeof sig !== 'string' || !/^[\w-]{86}$/.test(sig) || typeof r.made !== 'number') return false
    const words = Buffer.from(`evoflock-receipt\n${canonical(r)}`)
    return this.keys.some((x) => { try { return verify(null, words, createPublicKey({ key: { kty: 'OKP', crv: 'Ed25519', x }, format: 'jwk' }), Buffer.from(sig, 'base64url')) } catch { return false } })
  }
  /** The official benchmarks of the site: packs that it signed. One without a valid signature is not in the list. */
  async benchmarks(): Promise<OfficialPack[]> {
    const v = await this.json('/api/benchmarks')
    return (Array.isArray(v.packs) ? v.packs : []).filter(isObj).flatMap((p): OfficialPack[] => {
      const id = String(p.id), sha256 = String(p.sha256), category = String(p.category)
      if (!/^[a-z][a-z0-9-]{0,39}$/.test(id) || !/^[0-9a-f]{64}$/.test(sha256) || p.sum !== sha256.slice(0, 16) || typeof p.sig !== 'string' || !/^[\w-]{86}$/.test(p.sig)) return []
      const words = Buffer.from(`evoflock-bench\n${canonical({ category, id, sha256 })}`), sig = Buffer.from(p.sig, 'base64url')
      if (!this.keys.some((x) => { try { return verify(null, words, createPublicKey({ key: { kty: 'OKP', crv: 'Ed25519', x }, format: 'jwk' }), sig) } catch { return false } })) return []
      return [{ id, name: line(p.name, 80) || id, about: line(p.about, 400), category, asks: count(p.asks), briefs: count(p.briefs), sum: sha256.slice(0, 16), sha256 }]
    }).slice(0, 100)
  }
  /** The file of one official benchmark. It is taken only when it is, letter for letter, what the site signed. */
  async benchmark(id: string): Promise<string> {
    const p = (await this.benchmarks()).find((x) => x.id === id)
    if (!p) throw new NotDone(`${this.host} has no official benchmark with this name.`, 404)
    const r = await this.ask(`/benchmarks/${p.id}.bench`, {}, MAX_BENCH)
    if (r.status !== 200 || createHash('sha256').update(r.body).digest('hex') !== p.sha256) throw new NotDone(`${this.host} did not send the benchmark that it signed, so it was not taken. Try again later.`, 502)
    return r.body.toString('utf8')
  }
  /** The agents there, as somebody looks for them. */
  async find(o: { q: string | null; tag: string | null; sort: string | null; page: string | null; /** '1': only official ones */ official: string | null }): Promise<Found> {
    const page = Math.min(400, Math.max(1, Math.trunc(Number(o.page)) || 1)), q = new URLSearchParams({ page: String(page), sort: SORTS.find((s) => s === o.sort) ?? 'new' })
    if (o.q?.trim()) q.set('q', o.q.trim().slice(0, 100))
    if (o.tag) q.set('tag', o.tag.slice(0, 24))
    if (o.official === '1') q.set('official', '1')
    const v = await this.json(`/api/agents?${q}`)
    const agents = (Array.isArray(v.agents) ? v.agents : []).filter(isObj).flatMap((a): Listed[] => {
      const maker = line(a.maker, 60), agent = line(a.agent, 80)
      return NAME.test(maker) && NAME.test(agent) ? [{ maker, agent, ...accountIn(a), official: a.official === true, name: line(a.name, 80) || agent, tagline: line(a.tagline, 200), licence: line(a.licence, 40), stars: starsOf(a.rating), downloads: count(a.downloads), tags: tagsOf(a.tags, 6), latest: count(a.latest) || 1, look: bodyFrom(a.look), colour: colourOf(a.colour), odd: count(a.odd) }] : []
    }).slice(0, 100)
    return { agents, total: count(v.total), more: v.more === true, page, tags: tagsOf(v.tags, 12) }
  }
  /** Of agents that were brought from there: those with a newer version, and which. The site hears only the names it is asked for.
   *  `learned`: whose those are that came before the site said it. One that came from an account gets a version only from that account. */
  async newer(taken: Origin[]): Promise<{ agents: { maker: string; agent: string; account?: string; latest: number }[]; learned: { maker: string; agent: string; account: string }[] }> {
    const had = Map.groupBy(taken, (t) => `@${t.maker}/${t.agent}`), agents: { maker: string; agent: string; account?: string; latest: number }[] = [], learned: { maker: string; agent: string; account: string }[] = []
    if (!had.size) return { agents, learned }
    const v = await this.json(`/api/latest?${new URLSearchParams({ of: [...had.keys()].slice(0, 50).join(',') })}`)
    for (const a of (Array.isArray(v.agents) ? v.agents : []).filter(isObj)) {
      const l = had.get(line(a.at, 120)), latest = count(a.latest), { account } = accountIn(a)
      if (!l) continue
      const { maker, agent } = l[0]!, known = l.some((t) => t.account), its = known ? l.filter((t) => t.account === account) : l
      if (!its.length || (known && !account)) continue
      if (account && !known) learned.push({ maker, agent, account })
      if (latest > Math.max(...its.map((t) => t.version))) agents.push({ maker, agent, ...(account ? { account } : {}), latest })
    }
    return { agents, learned }
  }
  async offer(typed: unknown): Promise<Offer> { return (await this.look(refFrom(typed, this.base))).offer }
  /** The file of a version, whole as the site says it is. */
  /** The file, and what its agent brings: each only when it is, by its checksum, what the signed list says. */
  async fetch(typed: unknown): Promise<{ from: Origin; genome: unknown; pieces: { sha256: string; data: Buffer }[] }> {
    const ref = refFrom(typed, this.base), { offer: { maker, agent, version, account }, sha256 } = await this.look(ref)
    const r = await this.surely(`/@${maker}/${agent}/v/${version}/file`, {}, MAX_GENOME + 64 * 1024)
    if (r.status !== 200) throw new NotDone(`${this.host} did not give the file. Try again later.`, 502)
    if (createHash('sha256').update(r.body).digest('hex') !== sha256) throw new NotDone('The file did not arrive as it should be, so it was not taken. Try again.', 502)
    let genome: unknown, files: BroughtFile[]
    try { genome = JSON.parse(r.body.toString('utf8')) } catch { throw new NotDone('That file is no .genome file.', 502) }
    // a form that came after this app is the commonest reason, and the person can do something about it
    if (isObj(genome) && typeof genome.v === 'number' && genome.v > 1) throw new NotDone('This agent needs a newer version of Evoflock. Update the app and the home your agents live in, then bring it in.', 409)
    try { files = parseGenome(genome).files ?? [] } catch (err) { throw new NotDone(`Its file can’t be read here: ${line((err as Error).message, 200)}.`, 502) }
    const pieces: { sha256: string; data: Buffer }[] = [], left = files.map((f, n) => ({ ...f, n })).filter((f, i) => files.findIndex((x) => x.sha256 === f.sha256) === i)
    await Promise.all(Array.from({ length: 4 }, async () => {
      for (let f = left.shift(); f; f = left.shift()) {
        const p = await this.surely(`/@${maker}/${agent}/v/${version}/files/${f.n}?take=1`, {}, f.size + 1024)
        // one that the site stopped stays out, and the list says that it is not here
        if (p.status === 404 || p.status === 410) continue
        if (p.status !== 200 || p.body.length !== f.size || createHash('sha256').update(p.body).digest('hex') !== f.sha256) { left.length = 0; throw new NotDone(`${f.path}, which it brings, did not arrive as it should be, so nothing was taken. Try again.`, 502) }
        pieces.push({ sha256: f.sha256, data: p.body })
      }
    }))
    return { from: { maker, agent, version, ...(account ? { account } : {}) }, genome, pieces }
  }
  /** Leaves a .genome file at the site, and gives the page where its owner reads and publishes it. `said` fills in the form there. */
  /** `piece`: gives the contents of a file that it brings. The site says which it has not got yet, and only those are sent. */
  async share(genome: unknown, agent: string | null, said?: { story: Story; notes: string }, piece?: (sha256: string) => Promise<Buffer>): Promise<string> {
    const genes = isObj(genome) && isObj(genome.genes) ? genome.genes : null
    if (!genes) throw new NotDone('That is not a .genome file.')
    // the site takes them out too, but they need not go there at all
    if (genes.memories !== undefined || genes.dreams !== undefined) throw new NotDone('Memories and dreams are never shared there. Leave them out.')
    if (agent !== null && !NAME.test(agent)) throw new NotDone('There is no such agent of yours.', 404)
    if (!this.kept) throw new NotDone('Sign in first.', 409)
    await this.introduce()
    // the next version of an agent there names the file of the one before it, so that nothing can be put in between. Only
    // what this house signed can say so: it is signed again with that line in it
    const signed = isObj(genome) && isObj(genome.signed) ? genome.signed.key : null
    if (agent !== null && signed && signed === ownKey(this.o.dir)) {
      const { sha256 } = await this.look({ maker: this.kept.username, agent, version: null })
      genome = signGenome(this.o.dir, { ...(genome as object), prev: sha256 } as unknown as Genome)
    }
    const v = await this.own(`/api/uploads${agent === null ? '' : `?agent=${agent}`}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(said ? { genome, story: said.story, notes: said.notes } : genome) })
    const id = typeof v.review === 'string' && v.review.startsWith(`${this.base}/new/`) ? v.review.slice(`${this.base}/new/`.length) : ''
    if (!/^[\w-]{1,60}$/.test(id)) throw new NotDone(`${this.host} sent an answer that cannot be read.`, 502)
    const files = isObj(genome) && Array.isArray(genome.files) ? genome.files as BroughtFile[] : []
    if (files.length) {
      if (!Array.isArray(v.missing)) throw new NotDone(`${this.host} does not take files with an agent yet. Leave them out, or try again later.`, 409)
      const want = v.missing.filter((x) => files.some((f) => f.sha256 === x)) as string[]
      await Promise.all(Array.from({ length: 4 }, async () => {
        for (let sha = want.shift(); sha; sha = want.shift()) try {
          const data = await piece!(sha)
          await this.own(`/api/uploads/${id}/pieces/${sha}`, { method: 'PUT', headers: { 'content-type': 'application/octet-stream' }, body: new Uint8Array(data) }, true)
        } catch (err) { want.length = 0; throw new NotDone(`${files.find((f) => f.sha256 === sha)!.path} could not be sent. ${(err as Error).message}`, err instanceof NotDone ? err.status : 502) }
      }))
    }
    this.o.log({ do: 'evoflock-share', ok: true, ...(agent === null ? {} : { agent }) })
    return `${this.base}/new/${id}`
  }
}
