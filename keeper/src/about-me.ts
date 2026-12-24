import { clean } from './genes.ts'
import { isZone } from './job-times.ts'

/** What whoever owns this house wants all who live here to know: what to call them, something about them, and when they want
 *  to be written to. It lies in the chat's database, and every creature that may talk hears it from the chat. */
export type AboutMe = { name: string | null; about: string | null; /** null: at any time */ hours: Hours | null }
/** HH:MM; an end before the start is on the next day */
export type Hours = { start: string; end: string; zone: string }

export const NOBODY: AboutMe = { name: null, about: null, hours: null }
export const MAX_CALLED = 80, MAX_ME = 1000
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/

/** What is sent changes, the rest stays; null or nothing takes it away. Throws a reason that can be shown. */
export function changeMe(was: AboutMe, v: Record<string, unknown>): AboutMe {
  const extra = Object.keys(v).filter((k) => !['name', 'about', 'hours'].includes(k))
  if (extra.length) throw new Error(`unexpected fields: ${extra.join(', ')}`)
  const words = (k: 'name' | 'about', most: number) => {
    const x = v[k]
    if (x === undefined) return was[k]
    if (x === null) return null
    if (typeof x !== 'string' || x.length > most) throw new Error(`${k} must be up to ${most} characters`)
    return clean(x).replace(/\s+/g, ' ').trim() || null
  }
  return { name: words('name', MAX_CALLED), about: words('about', MAX_ME), hours: v.hours === undefined ? was.hours : hoursIn(v.hours) }
}
function hoursIn(v: unknown): Hours | null {
  if (v === null) return null
  const { start, end, zone } = (typeof v === 'object' ? v : {}) as Record<string, unknown>
  if (typeof start !== 'string' || typeof end !== 'string' || !TIME.test(start) || !TIME.test(end) || start === end) throw new Error('hours must have a start and another end, as HH:MM')
  if (!isZone(zone)) throw new Error('hours must have a time zone, such as Europe/Berlin')
  return { start, end, zone }
}
/** Whether it is now a time at which they do not want to be written to. */
export function isQuiet(me: AboutMe, now: number): boolean {
  if (!me.hours) return false
  const { start, end, zone } = me.hours
  const t = new Intl.DateTimeFormat('en-GB', { timeZone: zone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(now)
  return start < end ? t < start || t >= end : t < start && t >= end
}
