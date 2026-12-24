import { openTimes, type Day } from './project-hours.ts'

/** When a word from the owner reaches a creature: at any hour but those for sleep, on call at every hour, never on pause.
 *  In moments, not in hours of a clock, so that a page can show them on the owner's own. */
export type Reach = {
  /** a word wakes it now, or is read in the wake it is in */ now: boolean
  /** why not: its hours for sleep, a pause, its program does not run, or it lives on its own and reads when it likes */ why: 'sleep' | 'pause' | 'stopped' | 'alone' | null
  /** when `now` changes, as far as that is known */ until: number | null
  /** the coming 24 hours as its day is planned, whatever pause it is on. All of them: one stretch from now on */ times: { from: number; to: number }[]
  onCall: boolean
}
const DAY = 24 * 3_600_000, STOPPED_AFTER = 20 * 60_000
const awake = (p: Day['parts'][number]) => p.profile !== 'asleep'

export function reachOf(c: { /** null: its hours can't be read */ day: Day | null; onCall: boolean; alone: boolean; /** its program last said that it runs */ aliveAt: number | null }, now: number): Reach | null {
  if (!c.day) return null
  if (c.alone) return { now: false, why: 'alone', until: null, times: [], onCall: false }
  const plan: Day = c.onCall ? { ...c.day, parts: [], pause: null } : { ...c.day, pause: null }, pause = c.day.pause
  const from = (t: number) => openTimes(plan, t, awake, DAY), times = from(now), first = times[0], open = first?.from === now
  const is = (why: Reach['why'], until: number | null): Reach => ({ now: why === null, why, until, times, onCall: c.onCall })
  if (c.aliveAt !== null && now - c.aliveAt > STOPPED_AFTER) return is('stopped', null)
  // the pause may end in its hours for sleep
  if (pause) return is('pause', pause.until === null ? null : from(Math.max(now, pause.until))[0]?.from ?? null)
  if (!open) return is('sleep', first?.from ?? null)
  return is(null, first.to < now + DAY ? first.to : null)
}
