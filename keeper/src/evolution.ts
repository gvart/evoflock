import { createHash } from 'node:crypto'
import { existsSync, lstatSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { ahead, night, PULLS, pulls, start, TYPICAL, usual, type Body, type Change, type Counts, type Day, type Pull, type State } from './evolve.ts'
import { habitKey } from './origins.ts'
import { Invalid } from './settings.ts'
import { Refused } from './minds.ts'

/** Growing the body of a creature: what it did in each night is counted from the keeper's log, the rules in evolve.ts say
 *  what comes of it, and evolution.json keeps it, beside the versions of its brain. Its brain is neither read nor written. */

const FILE = 'evolution.json', RULES = 'evolution-rules.json'
const MIN = 60_000, HOUR = 60 * MIN, DAY = 24 * HOUR
/** A night is counted at this hour of its own time, when the long sleep is over. */
const NIGHT_ENDS = 5
/** What it did late in a night may reach the log a little later. */
const LATE_MS = 30 * MIN
const MOST_NIGHTS = 60 // in one go: a long life that was never counted takes several
const KEPT_NIGHTS = 400, KEPT_CHANGES = 400, KEPT_KNOWN = 5000
/** In its first nights everything is new to it, so nothing new counts as daring yet. */
const NEW_HERE = 3
const NO_CHANGE = 14
/** One wild day must not count for months. */
const MOST = 10

type Night = { at: number; night: number } & Day
/** back: it went back to an older version, and to the body it had then. */
type Grown = { at: number; night: number; what: Change['what'] | 'back' | 'mixed'; to?: Change['to']; why?: Change['why']; body: Body }
type Look = Pick<State, 'body' | 'stage' | 'ready'>
/** The newest change. taken null: it waits for your word. */
type Last = Change & { at: number; night: number; was: Look; then: Look; taken: boolean | null }
export type Growth = {
  /** counted up to here */ until: number; counted: number; st: State
  /** the days it lives, the pace and the ordinary day it was last held against */ life: number | null; pace: number; typical: Counts
  last?: Last; /** no change up to this night: you said "not this one" */ still?: number
  /** it keeps the body it has, until you say otherwise */ stays?: true
  /** it once went back to an older version */ gold?: true
  /** marks of places and tools it knows, so that a new one can be told. Only a hash: no address is kept */ known: string[]
  nights: Night[]; changes: Grown[]
}

// ---- who decides, and how fast: one answer for everyone here
/** `never`: no body changes while it is so. Its nights are still counted, and a change that waited waits on, unasked. */
export type Who = 'itself' | 'ask' | 'never'
export type Pace = 'slow' | 'normal' | 'fast'
export type Rules = { who: Who; pace: Pace }
const PACES: Record<Pace, number> = { slow: 2, normal: 1, fast: 0.5 }
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const isWho = (v: unknown): v is Who => v === 'itself' || v === 'ask' || v === 'never'
const isPace = (v: unknown): v is Pace => typeof v === 'string' && Object.hasOwn(PACES, v)
/** Whole or not at all, also when the power goes. */
function put(dir: string, file: string, v: unknown): void {
  const tmp = join(dir, `${file}.tmp`)
  writeFileSync(tmp, JSON.stringify(v) + '\n', { mode: 0o640, flush: true })
  renameSync(tmp, join(dir, file))
}
export function readRules(keeperData: string): Rules {
  let v: unknown
  try { v = JSON.parse(readFileSync(join(keeperData, RULES), 'utf8')) } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return { who: 'itself', pace: 'normal' }
  }
  // what cannot be read is no yes to changing anyone
  return { who: isObj(v) && isWho(v.who) ? v.who : 'ask', pace: isObj(v) && isPace(v.pace) ? v.pace : 'normal' }
}
/** { do: 'evolution-rules', who?, pace? } */
export function setRules(keeperData: string, c: Record<string, unknown>): void {
  const extra = Object.keys(c).filter((k) => !['do', 'who', 'pace'].includes(k))
  if (extra.length) throw new Invalid(`unexpected fields: ${extra.join(', ')}`)
  if (c.who !== undefined && !isWho(c.who)) throw new Invalid('who must be itself, ask or never')
  if (c.pace !== undefined && !isPace(c.pace)) throw new Invalid('pace must be slow, normal or fast')
  const now = readRules(keeperData)
  put(keeperData, RULES, { who: c.who ?? now.who, pace: c.pace ?? now.pace })
}

// ---- what is kept of one creature
/** Null when nothing was counted yet. Throws when it is there and cannot be read: then it is not begun anew. */
export function readGrowth(dir: string): Growth | null {
  if (!lstatSync(join(dir, FILE), { throwIfNoEntry: false })) return null
  try {
    const v: unknown = JSON.parse(readFileSync(join(dir, FILE), 'utf8'))
    if (!isObj(v) || !isObj(v.st) || !Array.isArray(v.nights) || !Array.isArray(v.changes) || !Array.isArray(v.known) || typeof v.until !== 'number') throw new Error('not a body')
    return v as Growth
  } catch (err) {
    console.error('evolution.json could not be read:', (err as Error).message)
    throw new Invalid('what its body grew into cannot be read')
  }
}

const lookOf = ({ body, stage, ready }: State): Look => ({ body, stage, ready })
const changed = (g: Growth, c: Grown) => { g.changes = [...g.changes, c].slice(-KEPT_CHANGES) }
function take(g: Growth): void {
  const l = g.last!
  g.st = { ...g.st, ...l.then, last: g.st.night, held: 0, ...(l.what === 'shape' ? { against: 0 } : {}) }
  g.last = { ...l, taken: true }
  delete g.still
  changed(g, { at: l.at, night: l.night, what: l.what, to: l.to, why: l.why, body: l.then.body })
}
function keep(g: Growth): void {
  const l = g.last!
  g.st = { ...g.st, ...l.was }
  g.last = { ...l, taken: false }
  g.still = g.st.night + NO_CHANGE
  g.changes = g.changes.filter((c) => c.at !== l.at || c.what === 'back')
}

/** `body-take`: yes to a change that waits, or to one that was refused. `body-keep`: "Not this one", also after it came.
 *  `at` names the change, so that a page left open does not answer about another one. */
export type BodyCommand = { do: 'body-take' | 'body-keep'; at: number } | /** "Keep this body for good", and no longer */ { do: 'body-stay'; on: boolean }
export function parseBody(o: Record<string, unknown>): BodyCommand | null {
  if (o.do === 'body-stay') {
    const extra = Object.keys(o).filter((k) => k !== 'do' && k !== 'on')
    if (extra.length) throw new Invalid(`unexpected fields: ${extra.join(', ')}`)
    if (typeof o.on !== 'boolean') throw new Invalid('on must be true or false')
    return { do: o.do, on: o.on }
  }
  if (o.do !== 'body-take' && o.do !== 'body-keep') return null
  const extra = Object.keys(o).filter((k) => k !== 'do' && k !== 'at')
  if (extra.length) throw new Invalid(`unexpected fields: ${extra.join(', ')}`)
  if (!Number.isSafeInteger(o.at)) throw new Invalid('at must be the time of the change')
  return { do: o.do, at: o.at as number }
}
/** Whether its body is another one now. */
export function answer(dir: string, c: BodyCommand): boolean {
  const g = readGrowth(dir)
  if (c.do === 'body-stay') {
    if (!g) throw new Refused(409, 'it has no body of its own yet; wait for its first night')
    // a change that waits is answered with this
    if (c.on) { if (g.last?.taken === null) keep(g); g.stays = true } else delete g.stays
    put(dir, FILE, g)
    return false
  }
  if (!g?.last || g.last.at !== c.at) throw new Refused(404, 'no such change')
  const yes = c.do === 'body-take', was = g.last.taken
  if (was === yes) return false
  if (yes) take(g); else keep(g)
  put(dir, FILE, g)
  return yes || was === true
}

// ---- with the versions of its brain. A version is saved and gone back to, whatever is wrong with the body
export function bodyNow(dir: string): State | null {
  try { return readGrowth(dir)?.st ?? null } catch { return null }
}
/** It went back to a version: it has the body it had then. `undone`: that was only to undo going back. */
export function bodyBack(dir: string, st: State | undefined, at: number, undone: boolean): void {
  try {
    const g = readGrowth(dir)
    if (!g) return
    if (!undone) g.gold = true
    // one from before there were bodies: it keeps the one it has
    if (st) {
      g.st = st
      delete g.last
      delete g.still
      changed(g, { at, night: st.night, what: 'back', body: st.body })
    }
    put(dir, FILE, g)
  } catch (err) { console.error('its body did not go back with it:', (err as Error).message) }
}

/** Its look came out of a mix. It grows on from there. */
export function bodyMixed(dir: string, body: Body, at: number, life: number | null): void {
  const g = readGrowth(dir)
  if (!g) return bornLike(dir, body, at, life)
  g.st = { ...g.st, body, stage: stageOf(body), last: g.st.night, held: 0, against: 0 }
  delete g.last
  delete g.still
  changed(g, { at, night: g.st.night, what: 'mixed', body })
  put(dir, FILE, g)
}

const stageOf = (b: Body) => Object.values(b).filter((x) => x !== null).length
/** One that is born from another's genes has its look from the first day, and grows on from there. */
export function bornLike(dir: string, body: Body, bornAt: number, life: number | null): void {
  const st: State = { ...start(), body, stage: stageOf(body) }
  put(dir, FILE, { until: bornAt, counted: 0, st, life, pace: 1, typical: TYPICAL, known: [], nights: [], changes: [] } satisfies Growth)
}

// ---- counting a night
const clocks = new Map<string, Intl.DateTimeFormat>()
function clockAt(t: number, zone: string): { hour: number; minute: number } {
  let f = clocks.get(zone)
  if (!f) clocks.set(zone, f = new Intl.DateTimeFormat('en-GB', { timeZone: zone, hour: 'numeric', minute: 'numeric', hourCycle: 'h23' }))
  const of = (type: string) => Number(f.formatToParts(t).find((p) => p.type === type)!.value)
  return { hour: of('hour') % 24, minute: of('minute') }
}
const QUARTER = 15 * MIN
/** The end of the night that begins here: the next 5 o'clock, but at least half a day away. */
export function nightEnd(from: number, zone: string): number {
  let t = Math.ceil((from + DAY / 2) / QUARTER) * QUARTER
  // where the clocks skip that hour there is one a day later
  for (let i = 0; i < 200; i++, t += QUARTER) { const c = clockAt(t, zone); if (c.hour === NIGHT_ENDS && c.minute === 0) return t }
  return from + DAY
}
const dark = (t: number, zone: string) => { const { hour } = clockAt(t, zone); return hour >= 22 || hour < 6 }

const mark = (what: string) => createHash('sha256').update(what).digest('base64url').slice(0, 10)
const HOME = '/home/creature/'
const PICTURE = /^(home|canvas|face)\/.+\.(png|jpe?g|gif|webp|svg)$/i
const FILE_TOOLS = new Set(['Write', 'Edit', 'MultiEdit', 'NotebookEdit'])
const BOARD_TOOLS = new Set(['board_start', 'board_reply'])
const num = (v: unknown, lo: number, hi: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : null)

type Row = { at: number; wake: number | null; type: string; payload: string }
type Call = { name: string | null; file: string | null; notebook: string | null; url: string | null; command: string | null }
/** What it did from `from` to `to`; null when it was not awake at all: a pause, or a computer that was off, is no night.
 *  `known` gets what it met for the first time. */
export function countNight(db: DatabaseSync, from: number, to: number, zone: string, known: Set<string>, firstNights: boolean): Day | null {
  const rows = (types: string[], a: number, b: number) => db.prepare(`SELECT at, wake_id AS wake, type, payload FROM events WHERE type IN (${types.map(() => '?').join()}) AND source = 'creature' AND at >= ? AND at < ? ORDER BY at, seq`).all(...types, a, b) as Row[]
  const read = (r: Row) => { const v: unknown = JSON.parse(r.payload); return isObj(v) ? v : {} }

  // its wakes, those that began before this night too
  const ENDS = ['wake-end', 'recovered', 'wake-abandoned']
  const ends = rows(ENDS, from, to)
  let awake = false, night = 0
  for (const w of rows(['wake-start'], from - DAY, to)) {
    if (read(w).reason === 'sleep') continue
    const over = w.at < from ? rows(ENDS, w.at, from).some((e) => e.wake === w.wake) : false
    if (over) continue
    const a = Math.max(w.at, from), b = ends.find((e) => e.wake === w.wake && e.at >= w.at)?.at ?? to
    // one that began a day ago without an end was cut off: only what it did is known
    if (w.at < from && b === to) continue
    awake = true
    for (let t = a; t < b;) { const next = Math.min(b, (Math.floor(t / QUARTER) + 1) * QUARTER); if (dark(t, zone)) night += next - t; t = next }
  }
  if (!awake) return null

  const n = Object.fromEntries(PULLS.map((k) => [k, 0])) as Counts
  const isNew = (what: string) => { const m = mark(what); if (known.has(m)) return false; known.add(m); return !firstNights }
  const files = new Set<string>(), done = new Set<string>()
  for (const r of rows(['memory-added', 'said', 'step-updated', 'goal-updated', 'sleep-end'], from, to)) {
    const p = read(r)
    if (r.type === 'memory-added') { if (p.kind === 'question') n.explorer++ }
    else if (r.type === 'said') n.friend++
    else if (r.type === 'step-updated') { if (p.status === 'done') done.add(`step ${p.id}`) }
    else if (r.type === 'goal-updated') { if (isObj(p.change) && p.change.status === 'done') done.add(`goal ${p.id}`) }
    else if (isObj(p.applied)) for (const k of ['beliefs', 'revisions', 'links', 'contradictions']) n.dreamer += num(p.applied[k], 0, 100) ?? 0
  }
  // what it wrote can be long: only the parts that count are read
  for (const c of db.prepare(`SELECT json_extract(payload, '$.name') AS name, json_extract(payload, '$.input.file_path') AS file, json_extract(payload, '$.input.notebook_path') AS notebook,
      json_extract(payload, '$.input.url') AS url, json_extract(payload, '$.input.command') AS command
    FROM events WHERE type = 'model-tool_call' AND source = 'creature' AND at >= ? AND at < ? ORDER BY at, seq`).iterate(from, to) as Iterable<Call>) {
    if (typeof c.name !== 'string') continue
    const name = c.name.replace(/^mcp__.+?__/, ''), file = c.file ?? c.notebook
    if (FILE_TOOLS.has(name) && typeof file === 'string') files.add(file.startsWith(HOME) ? file.slice(HOME.length) : file)
    if (BOARD_TOOLS.has(name)) n.friend++
    const command = typeof c.command === 'string' ? c.command.slice(0, 10_000) : ''
    for (const [, host] of `${typeof c.url === 'string' ? c.url : ''} ${command}`.matchAll(/https?:\/\/(?:[^\s/@'"]*@)?([a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z][a-z0-9-]+)/gi)) if (isNew(`place ${host!.toLowerCase().replace(/^www\./, '')}`)) n.explorer++
    // a tool or a program it never used before, whatever came of it
    const key = habitKey({ name, input: { command } })?.split(' ')[0]
    if (key && isNew(`tool ${key}`)) n.daring++
  }
  // pictures come from programs too, so they are taken from the look at its files
  for (const r of db.prepare("SELECT payload FROM events WHERE type = 'host-file' AND source = 'host' AND at >= ? AND at < ?").iterate(from, to) as Iterable<{ payload: string }>) {
    const p: unknown = JSON.parse(r.payload)
    if (isObj(p) && p.root === 'home' && Array.isArray(p.changes)) for (const c of p.changes) if (isObj(c) && typeof c.path === 'string' && (c.change === 'added' || c.change === 'changed') && PICTURE.test(c.path)) files.add(c.path)
  }
  n.maker = files.size
  n.finisher = done.size
  n.nightowl = Math.round((night / HOUR) * 10) / 10

  const feel = (r: Row) => { const p = read(r); return { v: num(p.valence, -1, 1) ?? 0, a: num(p.arousal, 0, 1) ?? 0.3 } }
  const moods = rows(['mood-changed'], from, to).map(feel)
  const avg = (k: 'v' | 'a') => moods.reduce((s, m) => s + m[k], 0) / moods.length
  if (moods.length === 0) n.calm = TYPICAL.calm // it said nothing of how it feels: neither calm nor not
  else {
    const before = rows(['mood-changed'], from - DAY, from).at(-1)
    const all = [...(before ? [feel(before)] : []), ...moods].map((m) => m.v)
    // a swing of a half is an ordinary day, one of a whole is not calm at all
    n.calm = Math.round(2 * TYPICAL.calm * Math.max(0, 1 - (Math.max(...all) - Math.min(...all))) * 10) / 10
  }
  for (const k of PULLS) n[k] = Math.min(n[k], MOST * TYPICAL[k])
  return { counts: n, mood: moods.length ? { v: avg('v'), a: avg('a') } : { v: 0, a: 0.3 } }
}

/** The ordinary day here: the middle of all, once five creatures have lived for five nights. Before that, the fixed one. */
export function ordinary(house: Growth[]): Counts {
  const days = house.filter((g) => g.counted >= 5).map((g) => usual(g.st))
  if (days.length < 5) return TYPICAL
  const middle = (k: Pull) => { const v = days.map((d) => d[k]).sort((a, b) => a - b), h = v.length >> 1; return v.length % 2 ? v[h]! : (v[h - 1]! + v[h]!) / 2 }
  // never near nothing: where nobody does a thing, doing it once would be all that counts
  return Object.fromEntries(PULLS.map((k) => [k, Math.max(TYPICAL[k] / 4, middle(k))])) as Counts
}

export type Grower = { dir: string; /** the keeper's log of this creature */ events: string; bornAt: number; life: number | null; zone: string; rules: Rules; typical: Counts; /** it is kept as it is: its nights pass and count for nothing */ kept?: boolean }
/** Whether a night is over that was not counted yet. */
export const nightOver = (g: Growth | null, bornAt: number, zone: string, now: number): boolean => now >= nightEnd(g?.until ?? bornAt, zone) + LATE_MS

/** Counts the nights that are over and lets the body grow. Whether it is another one now. */
export function grow(e: Grower, now: number): boolean {
  const pace = PACES[e.rules.pace]
  const g: Growth = readGrowth(e.dir) ?? { until: e.bornAt, counted: 0, st: start(), life: e.life, pace, typical: e.typical, known: [], nights: [], changes: [] }
  if (!nightOver(g, e.bornAt, e.zone, now) || !existsSync(e.events)) return false
  if (e.kept) {
    while (nightOver(g, e.bornAt, e.zone, now)) g.until = nightEnd(g.until, e.zone)
    put(e.dir, FILE, g)
    return false
  }
  Object.assign(g, { life: e.life, pace, typical: e.typical })
  const known = new Set(g.known)
  let other = false
  const db = new DatabaseSync(e.events, { readOnly: true, timeout: 5000 })
  try {
    // it was asked, and now it happens by itself
    if (!g.stays && g.last?.taken === null && e.rules.who === 'itself') { take(g); other = true }
    for (let i = 0; i < MOST_NIGHTS && nightOver(g, e.bornAt, e.zone, now); i++) {
      const to = nightEnd(g.until, e.zone)
      const day = countNight(db, g.until, to, e.zone, known, g.counted < NEW_HERE)
      g.until = to
      if (!day) continue
      g.counted++
      const o = { life: e.life, typical: e.typical, pace }
      const still = e.rules.who === 'never' || g.stays === true || g.last?.taken === null || (g.still !== undefined && g.st.night < g.still)
      const was = lookOf(g.st), r = night(g.st, day, { ...o, still })
      g.nights = [...g.nights, { at: to, night: r.st.night, ...day }].slice(-KEPT_NIGHTS)
      if (!r.change) { g.st = r.st; continue }
      const quiet = night(g.st, day, { ...o, still: true }).st
      g.last = { ...r.change, at: to, night: r.st.night, was: { ...was, ready: quiet.ready }, then: lookOf(r.st), taken: null }
      delete g.still
      g.st = quiet
      if (e.rules.who === 'itself') { take(g); other = true }
    }
  } finally { db.close() }
  g.known = [...known].slice(-KEPT_KNOWN)
  put(e.dir, FILE, g)
  return other
}

/** What a page is told of a body. Null before its first night. */
export function bodyView(dir: string, now: number, bornAt: number | null, who: Who = 'itself') {
  const g = readGrowth(dir)
  if (!g) return null
  const { st } = g, never = who === 'never'
  // nothing is asked while no body may change
  const last = never && g.last?.taken === null ? undefined : g.last
  const o = { life: g.life, typical: g.typical, pace: g.pace }
  const kept = g.still !== undefined ? Math.max(0, g.still - st.night) : 0
  return {
    body: st.body, stage: st.stage, night: st.night, until: g.until, lead: st.lead, pulls: pulls(st, g.typical), typical: g.typical, mood: st.mood,
    marks: [...(g.gold ? ['gold'] : []), ...(bornAt !== null && now - bornAt >= 100 * DAY ? ['crown'] : [])],
    /** the newest change: taken null waits for your word, false was not wanted */
    last: last ? { at: last.at, what: last.what, to: last.to, why: last.why, before: last.was.body, body: last.then.body, taken: last.taken } : null,
    /** nights that it keeps its body, since you said so */ kept,
    /** it keeps this body for good, or until you let it change again */ stays: g.stays === true,
    next: never || g.stays || last?.taken === null || kept ? null : ahead(st, o),
  }
}
/** The same, with all its nights and changes. */
export function bodyHistory(dir: string, now: number, bornAt: number | null, who?: Who) {
  const v = bodyView(dir, now, bornAt, who), g = v && readGrowth(dir)
  return v && g ? { ...v, changes: g.changes, nights: g.nights } : null
}
