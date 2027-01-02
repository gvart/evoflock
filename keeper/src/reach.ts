import { openTimes, type Day } from './project-hours.ts'

/** When a word from the owner reaches a creature: at every hour, never on pause. One whose engine is from before
 *  (`night` is false) is not reached in its hours for sleep, unless it is on call.
 *  In moments, not in hours of a clock, so that a page can show them on the owner's own. */
export type Reach = {
  /** a word wakes it now, or is read in the wake it is in */ now: boolean
  /** why not: its hours for sleep, a pause, its program does not run, it lives on its own and reads when it likes, or it comes only for tasks */ why: 'sleep' | 'pause' | 'stopped' | 'alone' | 'task' | null
  /** when `now` changes, as far as that is known */ until: number | null
  /** the coming 24 hours as its day is planned, whatever pause it is on. All of them: one stretch from now on */ times: { from: number; to: number }[]
  onCall: boolean
}
/** What holds back the owner's words, as the engine writes it (engine/src/answer.ts). */
export type Holds = { why: 'usage' | 'busy' | 'signin' | 'model' | 'minutes' | 'money'; until: number | null }
const HOLDS = new Set(['usage', 'busy', 'signin', 'model', 'minutes', 'money'])
/** The creature can write its own brain, so anything may stand there. */
export function holdsOf(text: string): Holds | null {
  try {
    const h = JSON.parse(text || 'null') as { why?: unknown; until?: unknown } | null
    return h && HOLDS.has(String(h.why)) ? { why: String(h.why) as Holds['why'], until: Number.isFinite(h.until) ? h.until as number : null } : null
  } catch { return null }
}
const DAY = 24 * 3_600_000, STOPPED_AFTER = 20 * 60_000
/** Its program says once a minute that it runs: whether it has been silent for too long, whatever it was at then. */
export const silent = (aliveAt: number | null, now: number): boolean => aliveAt !== null && now - aliveAt > STOPPED_AFTER
const awake = (p: Day['parts'][number]) => p.profile !== 'asleep'

export function reachOf(c: { /** null: its hours can't be read */ day: Day | null; onCall: boolean; /** its engine wakes for its owner's words in its hours for sleep too */ night?: boolean; alone: boolean; /** its program last said that it runs */ aliveAt: number | null }, now: number): Reach | null {
  if (!c.day) return null
  if (c.alone) return { now: false, why: 'alone', until: null, times: [], onCall: false }
  const plan: Day = c.onCall || c.night ? { ...c.day, parts: [], pause: null } : { ...c.day, pause: null }, pause = c.day.pause
  const from = (t: number) => openTimes(plan, t, awake, DAY), times = from(now), first = times[0], open = first?.from === now
  const is = (why: Reach['why'], until: number | null): Reach => ({ now: why === null, why, until, times, onCall: c.onCall })
  if (silent(c.aliveAt, now)) return is('stopped', null)
  // the pause may end in its hours for sleep
  if (pause) return is('pause', pause.until === null ? null : from(Math.max(now, pause.until))[0]?.from ?? null)
  if (!open) return is('sleep', first?.from ?? null)
  return is(null, first.to < now + DAY ? first.to : null)
}
