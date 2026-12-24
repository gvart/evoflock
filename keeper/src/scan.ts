import type { BrainDb } from './brain-read.ts'

/** What a creature's memories are about, and how much of each there was on every day of its life. Nothing is kept for it:
 *  each day is worked out from the memories that are there, so one that was deleted for good is gone from every day too.
 *  A day is seen with the topics of now. */
const DAY = 86_400_000
const LATELY = 7 // days
const MAX_DAYS = 400
const MAX_ROWS = 49_000 // brain-read.ts gives up at 50 000
// --- a copy of what engine/src/config.ts starts with: how fast a memory fades, and when it is put away ---
const HALF_LIFE = 10 * DAY
const PUT_AWAY = 0.1
// --- end of copy ---

type Sizes = { memories: number; /** in use within a week */ used: number; /** put away within a week if nothing brings them up */ fading: number }
export type Topic = Sizes & { id: number; name: string; /** 0 to 6, always the same */ place: number; beliefs: number }
export type ScanDay = { at: number; believes: number; remembers: number; fading: number; topics: ({ id: number } & Sizes)[] }
/** `topics` is null when its engine is from before them. `days`: the oldest first, the last one is now. */
export type Scan = { topics: Topic[] | null; unsorted: number; believes: number; remembers: number; fading: number; days: ScanDay[]; truncated?: true }

export const hasTopics = (db: BrainDb): boolean => db.prepare("SELECT 1 AS y FROM pragma_table_info('nodes') WHERE name = 'topic'").get() !== undefined

type Node = { id: number; belief: number; topic: number | null; made: number; base: number; strength: number; archived: number; archivedAt: number | null }

export function scanOf(db: BrainDb, now: number): Scan {
  const sorted = hasTopics(db)
  const names = sorted ? db.prepare('SELECT id, substr(name, 1, 24) AS name, place FROM topics ORDER BY place LIMIT 7').all() as { id: number; name: string; place: number }[] : []
  const nodes = db.prepare(`SELECT id, kind = 'belief' AS belief, ${sorted ? 'topic' : 'NULL AS topic'}, created_at AS made, ${USED_AT} AS base, strength, archived, archived_at AS archivedAt
    FROM nodes WHERE created_at <= ? ORDER BY archived, id DESC LIMIT ?`).all(now, MAX_ROWS + 1) as Node[]
  const moves = db.prepare("SELECT CAST(subject_id AS INTEGER) AS id, at, action FROM changes WHERE subject = 'node' AND action IN ('archived', 'merged', 'restored') ORDER BY changes.id DESC LIMIT ?").all(MAX_ROWS) as { id: number; at: number; action: string }[]
  const uses = db.prepare('SELECT node_id AS id, CAST((? - at) / ? AS INTEGER) AS ago FROM wake_uses WHERE at <= ? GROUP BY 1, 2 ORDER BY 2 LIMIT ?').all(now, DAY, now, MAX_ROWS) as { id: number; ago: number }[]
  const by = <T extends { id: number }>(rows: T[]) => { const m = new Map<number, T[]>(); for (const r of rows) { const l = m.get(r.id); if (l) l.push(r); else m.set(r.id, [r]) } return m }
  const movesOf = by(moves.reverse()), usesOf = by(uses)
  const cut = nodes.length > MAX_ROWS
  if (cut) nodes.pop()

  const first = nodes.reduce((t, n) => Math.min(t, n.made), now)
  const count = Math.min(MAX_DAYS, Math.floor((now - first) / DAY) + 1)
  // day k is k days before now
  const days = Array.from({ length: count }, () => ({ believes: 0, remembers: 0, fading: 0, unsorted: 0, of: new Map<number, Sizes & { beliefs: number }>(names.map((t) => [t.id, { memories: 0, used: 0, fading: 0, beliefs: 0 }])) }))
  for (const n of nodes) {
    const used = new Set<number>()
    for (const ago of [Math.floor((now - n.made) / DAY), ...(usesOf.get(n.id) ?? []).map((u) => u.ago)]) for (let k = Math.max(0, ago - LATELY + 1); k <= ago; k++) used.add(k)
    for (const s of spansOf(n, movesOf.get(n.id) ?? [])) {
      for (let k = Math.max(0, Math.floor((now - s.to) / DAY)); k < count; k++) {
        const t = now - k * DAY
        if (t < s.from) break
        if (t >= s.to) continue
        const d = days[k]!, fading = s.goes !== null && s.goes - LATELY * DAY <= t
        d[n.belief ? 'believes' : 'remembers']++
        if (fading) d.fading++
        const o = n.topic === null ? undefined : d.of.get(n.topic)
        if (!o) { d.unsorted++; continue }
        o.memories++
        if (n.belief) o.beliefs++
        if (fading) o.fading++
        if (used.has(k)) o.used++
      }
    }
  }
  const today = days[0]!
  return {
    topics: sorted ? names.map((t) => ({ ...t, ...today.of.get(t.id)! })) : null,
    unsorted: today.unsorted, believes: today.believes, remembers: today.remembers, fading: today.fading,
    days: days.map((d, k) => ({ at: now - k * DAY, believes: d.believes, remembers: d.remembers, fading: d.fading, topics: [...d.of].map(([id, { memories, used, fading }]) => ({ id, memories, used, fading })) })).reverse(),
    ...(cut ? { truncated: true as const } : {}),
  }
}

/** When a memory that is on its mind is put away if nothing brings it up. `base`: when it was last used, or last faded. */
export const goesAt = (n: { base: number; strength: number }): number => (n.strength > 0 ? n.base + HALF_LIFE * Math.log2(n.strength / PUT_AWAY) : n.base)
/** The column `base` of that, in SQL. */
export const USED_AT = 'max(coalesce(last_used_at, created_at), coalesce(decayed_at, 0))'

/** When a memory was on its mind, and when it goes (or went) for want of use; null when it was folded into another. */
function spansOf(n: Node, moves: { at: number; action: string }[]): { from: number; to: number; goes: number | null }[] {
  const out: { from: number; to: number; goes: number | null }[] = []
  let from: number | null = n.made
  for (const m of moves) {
    if (m.action === 'restored') from ??= m.at
    else if (from !== null) { out.push({ from, to: m.at, goes: m.action === 'merged' ? null : m.at }); from = null }
  }
  if (from === null) return out
  if (n.archived) out.push({ from, to: n.archivedAt ?? from, goes: n.archivedAt })
  else out.push({ from, to: Infinity, goes: goesAt(n) })
  return out
}
