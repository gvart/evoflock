import { join } from 'node:path'
import { openBrain, type BrainDb } from './brain-read.ts'
import { listVersions, readIndex, type Memory } from './version-list.ts'

/** What a page is told of the versions: the list, what is in one, and what is different between two. Only reading: what
 *  changes them are commands to the helper (versions.ts). */

type Row = { id: number; made: number; kind: string; text: string; strength: number; archived: number }
type Item = { id: number; made: number; text: string }
type Kind = { /** how many it has there and here, faded ones not counted */ from: number; to: number
  came: Item[]; /** faded: it still has it, but does not think of it any more */ went: (Item & { faded?: true })[]
  changed: (Item & { before: string })[]; /** the same words, held more or less firmly */ moved: (Item & { before: number; after: number })[]; /** a list was cut */ more?: true }
type Reply = { status: number; body: Record<string, unknown> }

const NOW = 'now'
const MAX_TEXT = 1000, MAX_LIST = 100
const MOVED = 0.1

function reading<T>(path: string, fn: (db: BrainDb) => T): T | null {
  const db = openBrain(path)
  // locked, gone, or it does not answer
  try { return fn(db) } catch { return null } finally { db.close() }
}

const memories = (db: BrainDb, hidden: Memory[]): Row[] => (db.prepare('SELECT id, created_at AS made, kind, substr(text, 1, ?) AS text, strength, archived FROM nodes ORDER BY id').all(MAX_TEXT) as Row[])
  .filter((n) => !hidden.some((m) => m.id === n.id && m.made === n.made))
const nameIn = (db: BrainDb) => (db.prepare("SELECT value FROM state WHERE key = 'name'").get()?.value as string | undefined) ?? null
const selfIn = (db: BrainDb) => (db.prepare('SELECT substr(text, 1, 4000) AS text FROM identity ORDER BY version DESC LIMIT 1').get()?.text as string | undefined) ?? null
/** Its nature and how it speaks; null for one that has none written down. */
const stateIn = (db: BrainDb, key: 'nature' | 'voice'): unknown => { try { return JSON.parse(db.prepare('SELECT value FROM state WHERE key = ?').get(key)?.value as string) ?? null } catch { return null } }
const goalsIn = (db: BrainDb) => db.prepare('SELECT id, created_at AS made, substr(text, 1, ?) AS text, status FROM goals ORDER BY id').all(MAX_TEXT) as (Item & { status: string })[]

function inside(db: BrainDb, hidden: Memory[]) {
  const kinds: Record<string, number> = {}
  let faded = 0
  for (const n of memories(db, hidden)) if (n.archived) faded++; else kinds[n.kind] = (kinds[n.kind] ?? 0) + 1
  return { creature: nameIn(db), self: selfIn(db), memories: Object.values(kinds).reduce((a, b) => a + b, 0), faded, kinds, goals: goalsIn(db).filter((g) => g.status === 'active').length, wakes: Number(db.prepare("SELECT count(*) AS n FROM wakes WHERE kind = 'wake'").get()!.n) }
}

const key = (n: { id: number; made: number }) => `${n.id} ${n.made}`
const item = ({ id, made, text }: Item): Item => ({ id, made, text })

/** What is different, by kind of memory. A memory is the same one when both its number and the time it was made are. */
export function differences(a: Row[], b: Row[]): Record<string, Kind> {
  const out: Record<string, Kind> = {}
  const of = (kind: string) => (out[kind] ??= { from: 0, to: 0, came: [], went: [], changed: [], moved: [] })
  const old = new Map(a.map((n) => [key(n), n])), now = new Map(b.map((n) => [key(n), n]))
  for (const n of a) if (!n.archived) {
    const k = of(n.kind), m = now.get(key(n))
    k.from++
    if (!m || m.archived) k.went.push({ ...item(n), ...(m ? { faded: true as const } : {}) })
  }
  for (const n of b) if (!n.archived) {
    const k = of(n.kind), m = old.get(key(n))
    k.to++
    if (!m || m.archived) k.came.push(item(n))
    else if (m.text !== n.text) k.changed.push({ ...item(n), before: m.text })
    else if (Math.abs(m.strength - n.strength) >= MOVED) k.moved.push({ ...item(n), before: m.strength, after: n.strength })
  }
  for (const k of Object.values(out)) for (const l of [k.came, k.went, k.changed, k.moved]) if (l.length > MAX_LIST) { l.splice(0, l.length - MAX_LIST); k.more = true }
  return out
}

/** GET /api/versions, /api/versions/compare?from=&to= (either can be "now") and /api/versions/<id>. */
export function versionsView(dir: string, brainPath: string, path: string, q: URLSearchParams): Reply {
  let list: ReturnType<typeof listVersions>, hidden: ReturnType<typeof readIndex>['forgotten']
  try { list = listVersions(dir); hidden = readIndex(dir).forgotten } catch (err) { return { status: 503, body: { error: (err as Error).message } } }
  if (path === '/api/versions') return { status: 200, body: list }
  const file = (id: string | null) => (id === NOW ? brainPath : list.versions.some((v) => v.id === id) ? join(dir, id!) : null)
  const none: Reply = { status: 404, body: { error: 'no such version' } }
  const unread: Reply = { status: 200, body: { brain: 'unavailable' } }
  if (path === '/api/versions/compare') {
    const [from, to] = [q.get('from'), q.get('to') ?? NOW]
    const [a, b] = [file(from), file(to)]
    if (!a || !b) return none
    const read = (p: string) => reading(p, (db) => ({ rows: memories(db, hidden), self: selfIn(db), goals: goalsIn(db), nature: stateIn(db, 'nature'), voice: stateIn(db, 'voice') }))
    const x = read(a), y = x && read(b)
    if (!x || !y) return unread
    const before = new Map(x.goals.map((g) => [key(g), g])), after = new Set(y.goals.map(key))
    return { status: 200, body: { brain: 'ok', from, to, kinds: differences(x.rows, y.rows), nature: { before: x.nature, after: y.nature }, voice: { before: x.voice, after: y.voice }, ...(x.self !== y.self ? { self: { before: x.self, after: y.self } } : {}),
      goals: { came: y.goals.filter((g) => !before.has(key(g))).slice(-MAX_LIST), went: x.goals.filter((g) => !after.has(key(g))).slice(-MAX_LIST), changed: y.goals.filter((g) => { const w = before.get(key(g)); return w && w.status !== g.status }).map((g) => ({ ...g, before: before.get(key(g))!.status })).slice(-MAX_LIST) } } }
  }
  const id = path.slice('/api/versions/'.length), p = file(id)
  if (!p) return none
  const r = reading(p, (db) => inside(db, hidden))
  return r ? { status: 200, body: { brain: 'ok', ...(list.versions.find((v) => v.id === id) ?? { id }), inside: r } } : unread
}
