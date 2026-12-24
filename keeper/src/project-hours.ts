import type { PartView } from './settings.ts'

/** The hours in which a step of a project can wake a creature: not those for sleep or its free time, and not on pause. */
export type Day = { parts: Pick<PartView, 'start' | 'end' | 'profile' | 'kind'>[]; zone: string; /** on pause, and until when: null when nobody said */ pause: { until: number | null } | null }

const QUARTER = 15 * 60_000, AHEAD = 7 * 24 * 3_600_000
const minute = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5))
const isWork = (p: Day['parts'][number]) => p.kind !== 'sleep' && p.kind !== 'rest' && p.profile !== 'asleep'

/** For a week from `now`, or as long as `ahead` says, in order. Not known: any time. `works`: which parts of its day count. */
export function openTimes(day: Day | null, now: number, works: (p: Day['parts'][number]) => boolean = isWork, ahead = AHEAD): { from: number; to: number }[] {
  const to = now + ahead
  if (day?.pause && day.pause.until === null) return []
  const from = Math.max(now, day?.pause?.until ?? now)
  if (from >= to) return []
  if (!day || day.parts.every(works)) return [{ from, to }]
  const open = day.parts.filter(works).map((p) => ({ a: minute(p.start), b: minute(p.end) }))
  if (!open.length) return []
  const clock = new Intl.DateTimeFormat('en-GB', { hour: 'numeric', minute: 'numeric', hourCycle: 'h23', timeZone: day.zone })
  const isOpen = (t: number) => {
    const p = clock.formatToParts(t), get = (k: string) => Number(p.find((x) => x.type === k)!.value), m = get('hour') * 60 + get('minute')
    return open.some(({ a, b }) => (a < b ? m >= a && m < b : m >= a || m < b))
  }
  const out: { from: number; to: number }[] = []
  // parts begin and end on a quarter of an hour, in every zone there is
  for (let t = from; t < to;) {
    const next = Math.min(to, (Math.floor(t / QUARTER) + 1) * QUARTER), last = out.at(-1)
    if (isOpen(t)) { if (last?.to === t) last.to = next; else out.push({ from: t, to: next }) }
    t = next
  }
  return out
}
