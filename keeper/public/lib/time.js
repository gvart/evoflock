// One clock for the whole app: the time zone of the creature that is looked at, as the server gives it.
export const MIN = 60_000, HOUR = 3_600_000, DAY = 86_400_000
let zone
export const setZone = (z) => { if (z) zone = z }
// A form of a date takes long to make and little to use, and a long conversation asks for the same minutes at every letter that is
// typed: each form is made once, and what came of a minute is kept.
const forms = new Map(), minutes = new Map(), said = new Map(), MOST = 20_000
const form = (z, o) => { const k = `${z ?? ''} ${JSON.stringify(o)}`; let f = forms.get(k); if (!f) forms.set(k, f = new Intl.DateTimeFormat('en-GB', { ...(z ? { timeZone: z } : {}), ...o })); return f }
const as = (o, ms) => {
  const k = `${Math.floor(ms / MIN)} ${o.day ?? ''}${o.month ?? ''}${o.weekday ?? ''} ${zone ?? ''}`
  let s = said.get(k)
  if (s === undefined) { if (said.size >= MOST) said.clear(); said.set(k, s = form(zone, o).format(new Date(ms))) }
  return s
}
const FULL = { hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }
function parts(ms) {
  const k = `${zone ?? ''} ${Math.floor(ms / MIN)}`
  let p = minutes.get(k)
  if (!p) {
    if (minutes.size >= MOST) minutes.clear()
    minutes.set(k, p = Object.fromEntries(form(zone, FULL).formatToParts(new Date(ms)).map((x) => [x.type, x.value])))
  }
  return p
}
/** "16:41" */
export const clock = (ms) => { if (!Number.isFinite(ms)) return '–'; const p = parts(ms); return `${p.hour}:${p.minute}` }
/** Minutes since midnight. */
export const minuteOf = (ms) => { const p = parts(ms); return Number(p.hour) * 60 + Number(p.minute) + Math.floor((((ms % MIN) + MIN) % MIN) / 1000) / 60 }
export const midnight = (ms) => ms - Math.round(minuteOf(ms) * MIN) - (ms % 1000)
export const dayKey = (ms) => { const p = parts(ms); return `${p.year}-${p.month}-${p.day}` }
/** "24 Dec" */
export const date = (ms) => as({ day: 'numeric', month: 'short' }, ms)
/** "Thursday" */
export const weekday = (ms) => as({ weekday: 'long' }, ms)
/** "16:41", "yesterday, 16:41", "Mon, 16:41", "3 Dec" */
export function when(ms, now = Date.now()) {
  const d = Math.round((midnight(now) - midnight(ms)) / DAY)
  return d === 0 ? clock(ms) : d === 1 ? `yesterday, ${clock(ms)}` : d > 1 && d < 7 ? `${as({ weekday: 'short' }, ms)}, ${clock(ms)}` : date(ms)
}
/** "43 min", "1 h 29 min", "2 days" */
export function long(ms) {
  const m = Math.max(0, Math.round(ms / MIN))
  if (m < 60) return `${m} min`
  if (m < 48 * 60) return m % 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m / 60} h`
  return `${Math.round(m / 1440)} days`
}
/** "just now", "12 min ago" */
export const ago = (ms, now = Date.now()) => (now - ms < 90_000 ? 'just now' : `${long(now - ms)} ago`)
/** Seven in the morning, in so many days. */
export const morning = (days) => midnight(midnight(Date.now()) + days * DAY + 12 * 60 * MIN) + 7 * 60 * MIN

// The owner's own clock, where it matters when they can do something: the clock of this browser.
const hereAs = (o, ms, z) => form(z, o).format(new Date(ms))
const HM = { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }, YMD = { year: 'numeric', month: '2-digit', day: '2-digit' }
export const myClock = (ms) => hereAs(HM, ms)
/** Whether the rest of the app shows another time than the clock here. */
export const elsewhere = (ms = Date.now()) => !!zone && hereAs({ ...YMD, ...HM }, ms) !== hereAs({ ...YMD, ...HM }, ms, zone)
/** "at 07:00", "tomorrow at 07:00", "on 3 Jan at 07:00", and "your time" when the app shows another */
export function myTime(ms, now = Date.now()) {
  const day = (t) => hereAs(YMD, t), t = new Date(now), next = new Date(t.getFullYear(), t.getMonth(), t.getDate() + 1).getTime()
  return `${day(ms) === day(now) ? '' : day(ms) === day(next) ? 'tomorrow ' : `on ${hereAs({ day: 'numeric', month: 'short' }, ms)} `}at ${myClock(ms)}${elsewhere(ms) ? ' your time' : ''}`
}
