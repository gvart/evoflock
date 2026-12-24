/** When a job is due that is done again and again, on the wall clock of a place. */
export const DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const
export type Day = (typeof DAYS)[number]
export type Repeat = { /** in the order of the week, at least one */ days: Day[]; /** HH:MM */ time: string; zone: string }
export const EVENING = '20:00'

const HOUR = 3_600_000
const clocks = new Map<string, Intl.DateTimeFormat>()
export function isZone(z: unknown): z is string {
  try { return typeof z === 'string' && z !== '' && z.length <= 64 && !!new Intl.DateTimeFormat('en', { timeZone: z }) } catch { return false }
}
/** What the clock on the wall shows there, as if it were UTC. */
function wall(t: number, zone: string): number {
  let f = clocks.get(zone)
  if (!f) clocks.set(zone, f = new Intl.DateTimeFormat('en-GB', { timeZone: zone, year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric', hourCycle: 'h23' }))
  const p = Object.fromEntries(f.formatToParts(t).map((x) => [x.type, Number(x.value)])) as Record<string, number>
  return Date.UTC(p.year!, p.month! - 1, p.day!, p.hour!, p.minute!, p.second!)
}
/** The moment at which the wall clock there shows this. One the clocks skip comes an hour later, one they show twice counts once. */
function moment(shown: number, zone: string): number {
  const before = shown - (wall(shown - 24 * HOUR, zone) - (shown - 24 * HOUR)), after = shown - (wall(shown + 24 * HOUR, zone) - (shown + 24 * HOUR))
  return wall(before, zone) === shown || wall(after, zone) !== shown ? before : after
}
const onDay = (t: number, plus: number, time: string, zone: string): { at: number; day: Day } => {
  const d = new Date(wall(t, zone)), [h, m] = time.split(':').map(Number)
  const shown = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + plus, h, m)
  return { at: moment(shown, zone), day: DAYS[(new Date(shown).getUTCDay() + 6) % 7]! }
}
/** The first time after `t`. */
export function nextTime(r: Repeat, t: number): number {
  for (let i = 0; i <= 8; i++) { const x = onDay(t, i, r.time, r.zone); if (x.at > t && r.days.includes(x.day)) return x.at }
  throw new Error('a repeat without days')
}
/** This evening, or now when that has begun. */
export const tonight = (t: number, zone: string): number => Math.max(t, onDay(t, 0, EVENING, zone).at)
