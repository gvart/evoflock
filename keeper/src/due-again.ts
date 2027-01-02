import { shownTime, typedTime } from './ical.ts'

/** Posts that were to go out while nobody said yes. They do not all go out at once when the yes comes: each gets a new day before
 *  the person is asked again, one after the other at the pace of the project, and what was planned after them makes room. */
const HOUR = 3_600_000, DAY = 24 * HOUR
/** One thing is often posted at several places within some hours: those stay together. */
const TOGETHER = 12 * HOUR
/** A yes takes a moment to be given, and a long film one to go up. */
const SOON = HOUR
export type Planned = { id: string; /** when it was to go out as it was asked for */ due: number; /** and when it is now */ at: number; /** the person said yes to that day already */ fixed: boolean }

/** The new time of each that has to move. `gap`: of the project, when it has a pace; else as far apart as they were planned. */
export function dueAgain(all: Planned[], now: number, gap: number | null): Map<string, number> {
  const sets: Planned[][] = [], out = new Map<string, number>()
  for (const p of [...all].sort((a, b) => a.due - b.due || (a.id < b.id ? -1 : 1))) { const s = sets.at(-1); if (s && p.due - s[0]!.due < TOGETHER) s.push(p); else sets.push([p]) }
  const apart = sets.slice(1).map((s, i) => s[0]!.due - sets[i]![0]!.due).sort((a, b) => a - b), between = gap ?? Math.min(apart[(apart.length - 1) >> 1] ?? 0, 7 * DAY)
  let before: number | null = null
  for (const s of sets) {
    const due = s[0]!.due, open = s.filter((p) => !p.fixed), set = s.find((p) => p.fixed), moved = s[0]!.at - due
    // what the person said yes to keeps its day, and the rest of the same thing goes with it
    let at = (set ? set.at - set.due : moved) + due
    // at the same time of day; a few hours early is better than a day late
    const from = Math.max(now + SOON, before === null ? 0 : before + between - 4 * HOUR)
    if (open.length && (set ? open.some((p) => at + p.due - due <= now) : s.some((p) => p.at <= now) || (before !== null && at < from))) at = due + Math.max(0, Math.ceil((from - due) / DAY)) * DAY
    for (const p of open) { const t = at + p.due - due; if (t !== p.at) out.set(p.id, t) }
    if (at !== due) before = at
  }
  return out
}

/** When a call is to go out, by what it says itself; null when it says nothing. */
export function dueOf(path: string, body: Buffer | undefined, zone: string): number | null {
  if (!path.startsWith('/tools/') || !body) return null
  try { const v = (JSON.parse(body.toString('utf8')) as { publish_at?: unknown }).publish_at, t = typeof v === 'string' ? typedTime(v, zone) : null; return t && !t.day ? t.at : null } catch { return null }
}
export const withDue = (body: Buffer, at: number): Buffer => Buffer.from(JSON.stringify({ ...JSON.parse(body.toString('utf8')) as object, publish_at: new Date(at).toISOString() }))
export const dayAndTime = (t: number, zone: string): string => shownTime(t, zone).slice(0, 16).replace('T', ', ')
