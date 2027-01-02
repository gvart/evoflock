import { createHash } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { answerOf, checkState, fill, fillPath, linked, merged, news, shape, type Item, type Vars } from './extension-read.ts'
import { LIMITS as FORMAT, readExtension, seconds, type Extension, type Problem, type Read } from './extension.ts'

/** The extensions that come with the app, one folder each. One that does not hold is left out and named, so that a slip in one
 *  file never takes the others along. */
export function builtIn(dir: string): { extensions: Extension[]; bad: { id: string; problems: Problem[] }[] } {
  const extensions: Extension[] = [], bad: { id: string; problems: Problem[] }[] = []
  for (const id of readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort()) {
    let file: string
    try { file = readFileSync(join(dir, id, 'evoflock-extension.json'), 'utf8') } catch { bad.push({ id, problems: [{ at: '', says: 'it has no evoflock-extension.json' }] }); continue }
    const got = readExtension(file, 'app')
    if ('extension' in got && got.extension.id === id) extensions.push(got.extension); else bad.push({ id, problems: 'problems' in got ? got.problems : [{ at: 'id', says: `the folder is called ${id}` }] })
  }
  return { extensions, bad }
}

/** The card a link belongs to, among the extensions that are connected: the first whose pattern fits, with what the link gives. */
export function cardOf(extensions: Extension[], link: string): { extension: Extension; card: number; vars: Vars } | null {
  for (const extension of extensions) for (const [card, c] of (extension.cards ?? []).entries()) { const vars = linked(c, link); if (vars) return { extension, card, vars } }
  return null
}
/** Everything a card shows, from its reads in their order: a later one may want what an earlier one picked, and never wipes
 *  it. A read that fails leaves the card with what the others gave; when the first one gives nothing at all, there is no
 *  card, and the link stays a plain link. `lists` puts the items of another read into one field. */
export async function cardItem(reads: Reads, connection: string, extension: Extension, card: number, vars: Vars, o: { fresh?: boolean; within?: number; link?: boolean } = {}): Promise<{ item: Item; old: boolean; at: number } | null> {
  const c = extension.cards?.[card]
  if (!c) return null
  let item: Item = { ...vars }, old = false, at = 0, any = false
  for (const [i, name] of (Array.isArray(c.read) ? c.read : [c.read]).entries()) {
    let got: Got
    try { got = await reads.get(connection, extension, name, item, o) } catch { if (i === 0) return null; continue }
    if (got.items[0]) { item = merged(item, got.items[0]); any = true } else if (i === 0) return null
    old ||= !!got.old; at = Math.max(at, got.at)
  }
  for (const [field, name] of Object.entries(c.lists ?? {})) { try { const got = await reads.get(connection, extension, name, item, o); if (got.items.length) item[field] = got.items; old ||= !!got.old } catch { /* the card stands without it */ } }
  // a service says in its own fields how a check went, GitHub in `status` and `conclusion`: the card counts `state`
  for (const b of c.show) {
    const field = /^\{([^{}]*)\}$/.exec(String((b as { checks?: unknown }).checks ?? ''))?.[1], l = field === undefined ? undefined : item[field]
    if (Array.isArray(l)) item[field!] = l.map((x) => (x && typeof x === 'object' && !('state' in x) && ('status' in x || 'conclusion' in x) ? { ...x, state: checkState(x as Item) } : x))
  }
  // a card needs something to say: a word or a number that the service gave, beyond what the link itself told
  if (!Object.entries(item).some(([k, v]) => !Object.hasOwn(vars, k) && ((typeof v === 'string' && v.trim() !== '') || typeof v === 'number'))) return null
  return any ? { item, old, at } : null
}

/** What a read gave: its items, when they were asked, and how sure that is. `old`: the service did not answer this time, so
 *  this is what it said before. `failed`: so many askings in a row went wrong. */
export type Got = { items: Item[]; more: boolean; at: number; old?: true; failed?: number; says?: string; /** why it is old, so that a screen can say what to do */ why?: Why }
/** Why a service gave nothing this time. `ended`: its sign-in has ended, and only the person can mend that. `refused`: it
 *  says no to this key or this question. `busy`: it asks to wait, or was asked too often. `slow`: it took too long.
 *  `down`: it could not be reached, or answered with an error of its own. */
export type Why = 'ended' | 'refused' | 'busy' | 'slow' | 'down'
export function whyOf(e: unknown): Why {
  const status = Number((e as { status?: unknown })?.status), says = e instanceof Error ? e.message : String(e ?? '')
  if (/sign-in .*has ended|has to sign in again|nobody has signed in|sign in again/i.test(says)) return 'ended'
  if (status === 429 || /\b429\b|too often|too many|rate limit/i.test(says)) return 'busy'
  if (status === 401 || status === 403 || /\b(401|403)\b|not allowed|may not|refus|forbidden|unauthori[sz]ed/i.test(says)) return 'refused'
  if (status === 504 || status === 408 || /too long|timed? ?out|in time|aborted/i.test(says)) return 'slow'
  return 'down'
}
/** What is asked of a service for an extension. `tool` with its input, or `get` with its path: the one who asks adds the sign-in. */
export type Asking = { tool: string; input: unknown } | { get: string }
export type Asks = {
  /** asks the service of one connection: it throws when that went wrong */ ask: (connection: string, asking: Asking) => Promise<unknown>
  /** the tools a connection's server has, when that is known: the first way of a read whose tool is among them is used */ tools?: (connection: string) => string[] | undefined
  now?: () => number
  /** what is remembered, as it was saved the last time */ was?: Kept
  /** called after something worth keeping changed */ save?: (kept: Kept) => void
}
/** What the home keeps of a service: answers of reads that may be kept, and what was there at the last look. All of it is
 *  borrowed, so all of it goes when the connection goes. */
export type Kept = { answers: Record<string, Record<string, Got>>; seen: Record<string, Record<string, Record<string, string>>> }
export const LIMITS = { /** askings of one connection in a day */ day: 2000, /** answers remembered per connection */ answers: 300, /** after so many failures in a row it is told in the home's health */ failures: 3,
  /** of a day's askings, so many at most are for links somebody wrote: tiles and panels keep the rest, however many links a chat holds */ links: 1200,
  /** askings of one connection that are under way together: the others wait their turn */ atOnce: 4,
  /** answers held in this run, over all connections: the ones asked longest ago go first */ held: 3000 }
const DAY = 86_400_000

/** Reading from services for extensions. Nothing is asked more often than a read says, and never more often than once a minute;
 *  two who want the same at once share one asking; what was answered before is given when the service is silent. */
export class Reads {
  private readonly held = new Map<string, Got>()
  private readonly open = new Map<string, Promise<Got>>()
  private readonly count = new Map<string, { day: number; n: number; links: number }>()
  /** per connection: how many askings are under way, and who waits for a turn */
  private readonly turns = new Map<string, { n: number; wait: (() => void)[] }>()
  private async turn<T>(connection: string, f: () => Promise<T>): Promise<T> {
    const t = this.turns.get(connection) ?? { n: 0, wait: [] }; this.turns.set(connection, t)
    if (t.n >= LIMITS.atOnce) await new Promise<void>((go) => t.wait.push(go)); else t.n++
    try { return await f() } finally { const next = t.wait.shift(); if (next) next(); else if (--t.n === 0) this.turns.delete(connection) }
  }
  private readonly kept: Kept
  private readonly with: Asks
  constructor(w: Asks) { this.with = w; this.kept = w.was ?? { answers: {}, seen: {} } }
  private now() { return this.with.now?.() ?? Date.now() }
  /** The way of a read that this connection's server can answer. */
  way(connection: string, extension: Extension, name: string): Read {
    const r = extension.reads?.[name]
    if (!r) throw new Error(`${extension.id} has no read called ${name}`)
    const ways = Array.isArray(r) ? r : [r], has = this.with.tools?.(connection)
    return (has && ways.find((w) => !w.tool || has.includes(w.tool))) || ways[0]!
  }
  /** A read's items. `fresh`: ask now, though not more often than once a minute. Without it, what was answered within the
   *  read's own time is given as it is. */
  async get(connection: string, extension: Extension, name: string, vars: Vars = {}, o: { fresh?: boolean; /** for a screen: wait no longer than this. What stood there before is given as old, and the asking goes on for the next look */ within?: number; /** asked because of a link somebody wrote: such askings have their own share of the day */ link?: boolean } = {}): Promise<Got> {
    const read = this.way(connection, extension, name)
    if (read.own) throw new Error('what the home recorded itself is not asked of a service')
    const asking: Asking = read.tool ? { tool: read.tool, input: fill(read.input ?? {}, vars) } : { get: fillPath(read.get!, vars) }
    const key = `${extension.id}/${name}/${createHash('sha256').update(JSON.stringify(asking)).digest('hex').slice(0, 16)}`, id = `${connection} ${key}`
    const had = this.held.get(id) ?? this.kept.answers[connection]?.[key], age = had ? this.now() - had.at : Infinity
    const least = FORMAT.least * 1000, own = (seconds(read.every ?? read.look) ?? FORMAT.least) * 1000
    // after a failure the next asking waits longer each time, up to an hour
    const wait = had?.failed ? Math.min(least * 2 ** (had.failed - 1), 3_600_000) : o.fresh ? least : Math.max(own, least)
    if (had && age < wait) return had
    let p = this.open.get(id)
    if (!p) { p = this.ask(connection, key, id, read, asking, had, o.link === true).finally(() => this.open.delete(id)); this.open.set(id, p) }
    if (o.within === undefined) return p
    // a screen does not wait for a slow service: it gets what stood there, marked, and the answer is there at its next look
    let timer: NodeJS.Timeout | undefined
    const late = new Promise<Got>((yes) => { timer = setTimeout(() => yes({ items: had?.items ?? [], more: had?.more ?? false, at: had?.at ?? this.now(), old: true, why: 'slow', says: 'it takes long to answer' }), o.within) })
    p.catch(() => {})
    return Promise.race([p, late]).finally(() => clearTimeout(timer))
  }
  private async ask(connection: string, key: string, id: string, read: Read, asking: Asking, had: Got | undefined, link = false): Promise<Got> {
    const day = Math.floor(this.now() / DAY), c = this.count.get(connection), n = c?.day === day ? c.n : 0, links = c?.day === day ? c.links : 0
    let got: Got
    if (n >= LIMITS.day || (link && links >= LIMITS.links)) got = { items: had?.items ?? [], more: had?.more ?? false, at: this.now(), old: true, failed: had?.failed, says: 'it was asked too often today', why: 'busy' }
    else {
      this.count.set(connection, { day, n: n + 1, links: links + (link ? 1 : 0) })
      try { got = { ...shape(read, answerOf(await this.turn(connection, () => this.with.ask(connection, asking)))), at: this.now() } }
      // a later answer that fails never wipes what stood there: it is given again, and said to be old
      catch (e) { got = { items: had?.items ?? [], more: had?.more ?? false, at: this.now(), old: true, failed: (had?.failed ?? 0) + 1, says: e instanceof Error ? e.message.slice(0, 200) : 'it did not answer', why: whyOf(e) } }
    }
    this.held.delete(id); this.held.set(id, got)
    for (const k of this.held.keys()) { if (this.held.size <= LIMITS.held) break; this.held.delete(k) }
    if (read.keep !== false && !got.old) {
      const mine = (this.kept.answers[connection] ??= {})
      delete mine[key]; mine[key] = got
      for (const k of Object.keys(mine).slice(0, Math.max(0, Object.keys(mine).length - LIMITS.answers))) delete mine[k]
      this.with.save?.(this.kept)
    }
    return got
  }
  /** What is new or changed in a read since the last look of the same one who looks: a start, or an agent for its news.
   *  The first look only notes what is there. */
  since(connection: string, who: string, items: Item[], of?: string[]): { fresh: Item[]; changed: Item[] } {
    const mine = (this.kept.seen[connection] ??= {}), { fresh, changed, mark } = news(mine[who] ?? null, items, of)
    if (JSON.stringify(mine[who]) !== JSON.stringify(mark)) { mine[who] = mark; this.with.save?.(this.kept) }
    return { fresh, changed }
  }
  /** The reads that failed so often that the home's health should say so. */
  failing(): { connection: string; read: string; failed: number; says: string }[] {
    return [...this.held].filter(([, g]) => (g.failed ?? 0) >= LIMITS.failures).map(([id, g]) => { const [connection, key] = id.split(' '); return { connection: connection!, read: key!.split('/').slice(0, 2).join('/'), failed: g.failed!, says: g.says ?? '' } })
  }
  /** What a connection needs from its person, as far as its reads told: its sign-in ended, or the service says no.
   *  Nothing when its newest answers came, or when it is only slow, busy or away, which mend themselves. */
  wants(connection: string): 'ended' | 'refused' | undefined {
    const whys = [...this.held].filter(([id, g]) => id.startsWith(`${connection} `) && g.old).map(([, g]) => g.why)
    return whys.includes('ended') ? 'ended' : whys.includes('refused') ? 'refused' : undefined
  }
  /** The person signed in again or changed the connection: what failed before is asked at once at the next look, not after
   *  the wait that the failures built up. What stood there stays until the new answer comes. */
  mended(connection: string): void {
    for (const [id, g] of this.held) if (id.startsWith(`${connection} `) && g.old) this.held.set(id, { ...g, at: 0, failed: undefined })
  }
  /** A connection was removed: everything borrowed from its service is gone, now. */
  erase(connection: string): void {
    for (const id of [...this.held.keys()]) if (id.startsWith(`${connection} `)) this.held.delete(id)
    this.count.delete(connection)
    const had = connection in this.kept.answers || connection in this.kept.seen
    delete this.kept.answers[connection]; delete this.kept.seen[connection]
    if (had) this.with.save?.(this.kept)
  }
}
