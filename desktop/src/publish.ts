import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { hostname } from 'node:os'
import { dirname } from 'node:path'

/** Publishing agents on evoflock.com and changing what is public there, with a key that only this app has.
 *
 *  The house has a key of its own, and can only leave a file there: an agent that got into the house could take that key, and must
 *  not be able to publish anything with it. This one can publish, take off and change, but not leave a file. It never goes to the
 *  house nor to the page; the page only says what to do. What is published is what the person read: this app fetches it from
 *  the site itself, shows that, and publishes that very file. Nothing here publishes on its own. */
export const SITE = 'https://evoflock.com'

/** Keeps a text so that other programs of this computer can't read it; null: this computer has nothing for that. */
export type Safe = { close(text: string): Buffer; open(b: Buffer): string }
export type PublishOptions = { file: string; safe(): Safe | null; fetcher: (url: string, init?: RequestInit) => Promise<Response>; clock?: () => number; /** for tests */ base?: string; every?: number }
export type PublishView = { state: 'out' | 'waiting' | 'in'; username: string | null; since: number | null; code: string | null; link: string | null; until: number | null; /** why the last one came to nothing */ trouble: string | null }

type Kept = { token: string; username: string; since: number }
type Waiting = { secret: string; code: string; link: string; until: number; every: number; timer: ReturnType<typeof setTimeout> | null }
type Obj = Record<string, unknown>
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v)
const text = (v: unknown, max: number): string => (typeof v === 'string' ? v.slice(0, max) : '')
const NAME = /^[a-z0-9](?:-?[a-z0-9]){0,40}$/, UPLOAD = /^[\w-]{1,60}$/, SUM = /^[0-9a-f]{64}$/
const MAX_ANSWER = 4 * 1024 * 1024, TIMEOUT = 30_000
const FORM = ['name', 'tagline', 'category', 'tags', 'licence', 'parents', 'notes', 'about', 'job', 'answer', 'model', 'took', 'steps', 'made'], PAGE = ['tagline', 'category', 'text', 'example']
const OLD = 'evoflock.com can’t take this from the app yet. Publish on the site itself for now.'

const sorted = (v: unknown): unknown => (Array.isArray(v) ? v.map(sorted) : isObj(v) ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sorted(v[k])])) : v)
/** The same for two files that say the same: all of it but the licence, which is chosen after
 *  reading, and with it when the file was made and the signature over it. */
function markOf(genome: unknown): string {
  if (!isObj(genome)) return ''
  const { licence: _, made: _m, signed: _s, prev: _p, ...rest } = genome
  return createHash('sha256').update(JSON.stringify(sorted(rest))).digest('hex')
}
/** No answer came. Whether the site did what it was asked is not known then. */
class Silent extends Error { readonly quick: boolean; constructor(host: string, quick: boolean, why = 'can’t be reached from this computer') { super(`${host} ${why}. Try again later.`); this.quick = quick } }
const only = (v: unknown, keys: string[]): Obj => Object.fromEntries(Object.entries(isObj(v) ? v : {}).filter(([k]) => keys.includes(k)))

export class Publish {
  private readonly o: PublishOptions
  private readonly base: string
  private readonly clock: () => number
  private kept: Kept | null = null
  private waiting: Waiting | null = null
  private trouble: string | null = null
  /** what was shown to the person, by the number of the upload */
  private readonly shown = new Map<string, { sha256: string; mark: string }>()
  /** published without an answer, by the number of the upload that was read: the name it has there, and the versions of before */
  private readonly unsure = new Map<string, { name: string; was: Map<string, number> }>()

  constructor(o: PublishOptions) {
    this.o = o; this.base = o.base ?? SITE; this.clock = o.clock ?? Date.now
    if (!existsSync(o.file)) return
    try {
      const v: unknown = JSON.parse(o.safe()!.open(readFileSync(o.file)))
      if (isObj(v) && typeof v.token === 'string' && typeof v.username === 'string' && typeof v.since === 'number') this.kept = { token: v.token, username: v.username, since: v.since }
    } catch { this.trouble = 'The key for publishing could not be read. Say yes once more.' }
  }
  private get host(): string { return new URL(this.base).host }

  private async ask(path: string, init: RequestInit, key: string | null): Promise<{ status: number; v: unknown }> {
    let r: Response, body: string
    const since = Date.now()
    try {
      r = await this.o.fetcher(`${this.base}${path}`, { ...init, redirect: 'error', credentials: 'omit', signal: AbortSignal.timeout(TIMEOUT), headers: { ...init.headers, ...(init.body ? { 'content-type': 'application/json' } : {}), ...(key ? { authorization: `Bearer ${key}` } : {}) } })
      const b = await r.arrayBuffer()
      if (b.byteLength > MAX_ANSWER) throw new Error('too much')
      body = Buffer.from(b).toString('utf8')
    } catch { throw new Silent(this.host, Date.now() - since < 5000) }
    let v: unknown = null
    try { v = JSON.parse(body) } catch { /* said by whoever asked */ }
    return { status: r.status, v }
  }
  private async json(path: string, init: RequestInit = {}, key: string | null = null): Promise<Obj> {
    const { status, v } = await this.ask(path, init, key)
    if (status !== 200 || !isObj(v)) throw new Error((isObj(v) && text(v.error, 300)) || `${this.host} could not do it now. Try again later.`)
    return v
  }
  /** The same with the key. When the site knows it no more, so does this app. */
  private async own(path: string, method = 'GET', body?: unknown): Promise<Obj> {
    const k = this.kept
    if (!k) throw new Error('This computer may not publish yet.')
    const { status, v } = await this.ask(path, { method, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }, k.token)
    if (status === 401) {
      if (this.kept === k) { this.drop(); this.trouble = `This computer may not publish any more: its yes was taken back on ${this.host}.` }
      throw new Error(`This computer may not publish any more: its yes was taken back on ${this.host}.`)
    }
    // no words of the site: something before it gave up, and the site may have done it all the same
    if (status >= 500 && !isObj(v)) throw new Silent(this.host, true, 'could not do it now')
    if (status !== 200 || !isObj(v)) throw new Error((isObj(v) && text(v.error, 300)) || `${this.host} could not do it now. Try again later.`)
    return v
  }

  /** For what may be done twice and is then the same: a change, or taking off. It is asked once more when the line broke. */
  private async surely(path: string, body: unknown): Promise<Obj> {
    const put = () => this.own(path, 'PUT', body)
    try {
      return await put().catch(async (err: unknown) => { if (!(err instanceof Silent) || !err.quick) throw err; await this.rest(); return put() })
    } catch (err) { throw err instanceof Silent ? new Error(`${this.host} didn’t answer, so this app can’t tell whether it was done. Try again in a moment: twice does no harm.`) : err }
  }
  private readonly rest = () => new Promise<void>((r) => { setTimeout(r, this.o.every ?? 1000) })

  // ---- the one yes for this computer
  view(): PublishView {
    const w = this.waiting, k = this.kept
    return { state: k ? 'in' : w ? 'waiting' : 'out', username: k?.username ?? null, since: k?.since ?? null, code: w?.code ?? null, link: w?.link ?? null, until: w?.until ?? null, trouble: this.trouble }
  }
  async start(): Promise<PublishView> {
    if (this.kept) return this.view()
    this.cancel()
    // a site from before this would give a key for something else: it has no such address at all
    if ((await this.ask('/api/uploads/x', {}, null)).status !== 401) throw new Error(OLD)
    const called = text(hostname().replace(/\.(local|lan|home|fritz\.box)$/i, ''), 40)
    const v = await this.json('/api/apps/start', { method: 'POST', body: JSON.stringify({ name: called ? `The Evoflock app on ${called}` : 'The Evoflock app', may: 'publish' }) })
    const code = text(v.code, 20), secret = text(v.secret, 200), seconds = Number(v.seconds)
    if (!/^[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(code) || !secret || !(seconds > 0)) throw new Error(`${this.host} sent an answer that cannot be read.`)
    this.cancel(); this.trouble = null
    const w: Waiting = { secret, code, link: `${this.base}/link?code=${code}`, until: this.clock() + Math.min(seconds, 3600) * 1000, every: this.o.every ?? Math.min(60, Math.max(3, Number(v.every) || 5)) * 1000, timer: null }
    this.waiting = w
    this.later(w)
    return this.view()
  }
  private later(w: Waiting): void { w.timer = setTimeout(() => void this.look(w), w.every); w.timer.unref?.() }
  private async look(w: Waiting): Promise<void> {
    if (this.waiting !== w) return
    const end = (why: string) => { if (this.waiting === w) { this.waiting = null; this.trouble = why } }
    let v: Obj
    try { v = await this.json('/api/apps/token', { method: 'POST', body: JSON.stringify({ secret: w.secret }) }) } catch {
      if (this.clock() > w.until) end('Nobody said yes in time. Try once more.'); else this.later(w)
      return
    }
    if (v.state === 'yes' && typeof v.token === 'string' && typeof v.username === 'string' && NAME.test(v.username)) {
      const { token, username } = v as { token: string; username: string }
      // taken back, or it is a key for something else: it is not left lying there
      if (this.waiting !== w || v.may !== 'publish') { void this.ask('/api/apps/token', { method: 'DELETE' }, token).catch(() => {}); end(OLD); return }
      this.waiting = null; this.trouble = null
      this.keep({ token, username, since: this.clock() })
    } else if (v.state === 'waiting' && this.clock() <= w.until) this.later(w)
    else end(v.state === 'no' ? `It was refused on ${this.host}.` : 'Nobody said yes in time. Try once more.')
  }
  cancel(): PublishView { const w = this.waiting; this.waiting = null; if (w?.timer) clearTimeout(w.timer); return this.view() }
  private keep(k: Kept): void {
    this.kept = k
    // with nothing on this computer to lock it with, it is good only until the app is closed
    try {
      const safe = this.o.safe()
      if (!safe) return
      mkdirSync(dirname(this.o.file), { recursive: true })
      writeFileSync(`${this.o.file}.new`, safe.close(JSON.stringify(k)), { mode: 0o600 }); renameSync(`${this.o.file}.new`, this.o.file)
    } catch (err) { console.error('the key for publishing was not kept:', (err as Error).message) }
  }
  private drop(): void { this.kept = null; this.shown.clear(); this.unsure.clear(); rmSync(this.o.file, { force: true }) }
  /** Takes the yes back, here and on the site. */
  async end(): Promise<PublishView> {
    this.cancel()
    const k = this.kept
    this.drop(); this.trouble = null
    if (k) await this.ask('/api/apps/token', { method: 'DELETE' }, k.token).catch(() => { this.trouble = `${this.host} could not be told. Take this computer off there too, in your settings.` })
    return this.view()
  }

  // ---- a file that waits there
  private async upload(id: unknown): Promise<{ id: string; v: Obj; sha256: string; mark: string }> {
    if (typeof id !== 'string' || !UPLOAD.test(id)) throw new Error('no such file')
    const v = await this.own(`/api/uploads/${id}`), sha256 = String(v.sha256), mark = markOf(v.genome)
    if (!SUM.test(sha256) || !mark) throw new Error(`${this.host} sent an answer that cannot be read.`)
    return { id, v, sha256, mark }
  }
  /** All that would be public, as the site has it. */
  async read(id: unknown): Promise<Obj> {
    const { id: at, v, sha256, mark } = await this.upload(id)
    this.shown.set(at, { sha256, mark })
    return v
  }
  /** Makes it public. `read`: the one the person read; `id`: the one to publish, the same or one that differs only in its licence. */
  async publish(arg: unknown): Promise<Obj> {
    const a = isObj(arg) ? arg : {}, was = this.shown.get(String(a.read))
    if (!was) throw new Error('Read all of it first.')
    const read = String(a.read), before = this.unsure.get(read), there = before && await this.done(before)
    if (there) { this.shown.delete(read); this.unsure.delete(read); return there }
    const now = await this.upload(a.id)
    if (a.id === a.read ? now.sha256 !== was.sha256 : now.mark !== was.mark) throw new Error('The file changed after you read it. Nothing was published. Read it once more.')
    const form = only(a.form, FORM), to = isObj(now.v.agent) ? text(now.v.agent.name, 200) : '', asked = { name: text(form.name, 200) || to, was: await this.latest() }
    let r: Obj
    try { r = await this.own(`/api/uploads/${now.id}/publish`, 'POST', { read: true, sha256: now.sha256, form }) } catch (err) {
      if (!(err instanceof Silent)) throw err
      // it can be public although its answer never came: the site is asked what is there, now and at the next press
      this.unsure.set(read, asked)
      await this.rest()
      let found: Obj | null
      try { found = await this.done(asked) } catch { throw new Error(`${this.host} didn’t answer, so this app can’t tell whether ${asked.name} is public now. Press again in a moment: it looks there first and publishes nothing twice.`) }
      if (!found) throw new Error(`${this.host} didn’t answer, and ${asked.name} is not public. Try again in a moment.`)
      r = found
    }
    this.shown.delete(read); this.unsure.delete(read)
    return r
  }
  private async mine(): Promise<Obj[]> { const v = await this.own('/api/me'); return Array.isArray(v.agents) ? v.agents.filter(isObj) : [] }
  /** The newest version of each of theirs. */
  private async latest(): Promise<Map<string, number>> { return new Map((await this.mine()).map((a) => [text(a.slug, 60), Number(a.latest)])) }
  /** What was published without an answer, when it is there: an agent of that name with a version that was not there before. */
  private async done(u: { name: string; was: Map<string, number> }): Promise<Obj | null> { return (await this.mine()).find((a) => a.name === u.name && Number(a.latest) > (u.was.get(text(a.slug, 60)) ?? 0)) ?? null }
  async remove(id: unknown): Promise<Obj> { if (typeof id !== 'string' || !UPLOAD.test(id)) throw new Error('no such file'); this.shown.delete(id); return this.own(`/api/uploads/${id}`, 'DELETE') }

  // ---- what is public
  private at(slug: unknown): string { if (typeof slug !== 'string' || !NAME.test(slug)) throw new Error('no such agent'); return `/api/mine/${slug}` }
  change(arg: unknown): Promise<Obj> { const a = isObj(arg) ? arg : {}; return this.surely(this.at(a.slug), only(a.page, PAGE)) }
  off(arg: unknown): Promise<Obj> { const a = isObj(arg) ? arg : {}; if (typeof a.off !== 'boolean') throw new Error('off or on'); return this.surely(`${this.at(a.slug)}/off`, { off: a.off }) }

  /** What the page may ask for: {do, …}. */
  async do(arg: unknown): Promise<unknown> {
    const a = isObj(arg) ? arg : {}
    switch (a.do) {
      case 'state': return this.view()
      case 'start': return this.start()
      case 'cancel': return this.cancel()
      case 'end': return this.end()
      case 'read': return this.read(a.id)
      case 'publish': return this.publish(a)
      case 'drop': return this.remove(a.id)
      case 'change': return this.change(a)
      case 'off': return this.off(a)
      default: throw new Error('no such call')
    }
  }
}
