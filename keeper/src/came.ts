import type { BrainDb } from './brain-read.ts'
import type { Event } from './log.ts'
import { words } from './origins.ts'

/** What came of a thread on a board, for the owner's page alone: something a creature holds to be true or likes, that is new
 *  or was said anew after it had read the thread in the same wake, or in the sleep that made it of that wake. Nobody writes
 *  down why a memory changed, so it also has to share a word with what others wrote there. */
export type Came = { memory: number; what: 'new' | 'changed'; text: string; was: string | null; at: number; /** the threads read before, and when */ reads: { thread: number; at: number }[] }
/** By wake: which threads it had before it, and since when. */
export type Reads = Map<number, Map<number, number>>

const MAX_WAKES = 400
const MAX_CAME = 500
const TEXT = 500

/** Adds what these events say to what is known. `board_reply` counts too: it may answer a thread it had read before. */
export function addReads(to: Reads, events: Event[]): void {
  for (const e of events) {
    const p = (typeof e.payload === 'object' && e.payload !== null ? e.payload : {}) as { name?: unknown; input?: unknown }
    if (e.wakeId === null || typeof p.name !== 'string' || !/^(?:mcp__.+?__)?board_(?:read|reply)$/.test(p.name)) continue
    const thread = Number((p.input as { thread?: unknown } | null | undefined)?.thread)
    if (!Number.isInteger(thread) || thread < 1) continue
    const of = to.get(e.wakeId) ?? new Map<number, number>()
    if (!of.has(thread)) of.set(thread, e.at)
    to.set(e.wakeId, of)
  }
}

type Row = { id: number; text: string; was: string | null; at: number; wake: number }
/** What changed on its mind in those wakes, the newest first. */
export function cameIn(db: BrainDb, reads: Reads): Came[] {
  const wakes = [...reads.keys()].sort((a, b) => b - a).slice(0, MAX_WAKES)
  if (!wakes.length) return []
  const marks = wakes.map(() => '?').join(','), held = "n.kind IN ('belief', 'preference') AND n.archived = 0"
  // as it was when it came: later it may have been said anew
  const first = 'coalesce((SELECT v.before FROM revisions v WHERE v.node_id = n.id ORDER BY v.id LIMIT 1), n.text)'
  // a wake leaves an episode, and a sleep makes other memories of those
  const slept = `FROM derived_from d JOIN nodes e ON e.id = d.from_node AND e.kind = 'episode' JOIN nodes n ON n.id = d.node_id`
  const rows = db.prepare(`
    SELECT n.id, ${first} AS text, NULL AS was, n.created_at AS at, n.source_wake AS wake FROM nodes n WHERE ${held} AND n.source_wake IN (${marks})
    UNION SELECT n.id, ${first}, NULL, n.created_at, e.source_wake ${slept} WHERE ${held} AND d.source_wake = n.source_wake AND e.source_wake IN (${marks})
    UNION SELECT n.id, r.after, r.before, r.at, r.source_wake FROM revisions r JOIN nodes n ON n.id = r.node_id WHERE ${held} AND r.source_wake IN (${marks})
    UNION SELECT n.id, r.after, r.before, r.at, e.source_wake ${slept} JOIN revisions r ON r.node_id = n.id AND r.source_wake = d.source_wake WHERE ${held} AND e.source_wake IN (${marks})
    ORDER BY at DESC, id DESC LIMIT ?`).all(...wakes, ...wakes, ...wakes, ...wakes, MAX_CAME) as Row[]
  return rows.flatMap((r) => {
    const before = [...reads.get(r.wake)!].filter(([, at]) => at <= r.at).map(([thread, at]) => ({ thread, at }))
    return before.length ? [{ memory: r.id, what: r.was === null ? 'new' as const : 'changed' as const, text: r.text.slice(0, TEXT), was: r.was?.slice(0, TEXT) ?? null, at: r.at, reads: before }] : []
  })
}

/** Those of one creature that can have come of one thread: `others` is what others wrote in it. */
export function cameOf(came: Came[], thread: number, others: () => { at: number; text: string }[]): Came[] {
  const mine = came.filter((c) => c.reads.some((r) => r.thread === thread))
  if (!mine.length) return []
  const said = others().map((p) => ({ at: p.at, words: words(p.text) })), seen = new Set<number>()
  return mine.filter((c) => {
    // of a memory that changed more than once, how it is now
    if (seen.has(c.memory)) return false
    const its = words(c.text), hit = said.some((p) => p.at <= c.at && [...p.words].some((w) => its.has(w)))
    if (hit) seen.add(c.memory)
    return hit
  })
}
