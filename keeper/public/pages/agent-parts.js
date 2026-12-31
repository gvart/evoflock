// What the cards of Agents and an agent's Now share: its day in 24 parts, what it is at, and how it does in tests.
import { house } from '../lib/house.js'
import { html } from '../lib/view.js'

const mins = (t) => { const [h, m] = t.split(':').map(Number); return h * 60 + m }
const two = (n) => String(n).padStart(2, '0')
/** Its kinds in words: what it does then, and what comes after. */
const DOES = { sleep: ['Sleeps', 'sleep'], rest: ['Rests', 'rest'], work: ['Works', 'work'], anything: ['Does as it likes', 'free time'] }
export const KIND = { sleep: 'Sleep', rest: 'Rest', work: 'Work', anything: 'Anything' }

/** Minutes since midnight on the clock of the agent. */
export function minuteIn(zone, ms = Date.now()) {
  try { const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: zone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(ms).map((x) => [x.type, x.value])); return Number(p.hour) * 60 + Number(p.minute) } catch { return new Date(ms).getHours() * 60 + new Date(ms).getMinutes() }
}
/** The parts of a day that say what they are for, in minutes, those of one kind joined. [] when it was never planned. */
function planned(parts) {
  const l = (parts ?? []).filter((p) => p.kind).map((p) => ({ kind: p.kind, from: mins(p.start), to: mins(p.end) })).sort((a, b) => a.from - b.from), out = []
  for (const p of l) { const last = out.at(-1); if (last && last.kind === p.kind && last.to === p.from) last.to = p.to; else out.push({ ...p }) }
  // the night goes on over midnight
  if (out.length > 1 && out[0].kind === out.at(-1).kind && (out.at(-1).to || 1440) % 1440 === out[0].from) { out.at(-1).to = out[0].to; out.shift() }
  return out
}
const lasts = (p) => (p.to - p.from + 1440) % 1440 || 1440
const holds = (p, m) => (m - p.from + 1440) % 1440 < lasts(p)
/** What the plan says of now: { kind, says, until, left, of, then }, minutes in `left` and `of`; null without a plan for this hour. */
export function planNow(parts, now) {
  const l = planned(parts), i = l.findIndex((p) => holds(p, now))
  if (i < 0) return null
  const p = l[i], of = lasts(p), left = of - (now - p.from + 1440) % 1440, end = `${two(Math.floor((p.to % 1440) / 60))}:${two(p.to % 60)}`, next = l.find((x) => x !== p && x.from === p.to % 1440)
  const says = DOES[p.kind]?.[0] ?? 'Is up'
  return { kind: p.kind, says: of === 1440 ? `${says} all day` : `${says} until ${end}`, until: end, left, of, then: next ? `then ${DOES[next.kind]?.[1] ?? next.kind}` : '' }
}
/** The plan of this hour under the drawing; one that is up in its night is not said to sleep. */
export const planSays = (p, awake) => (awake && ['sleep', 'rest'].includes(p.kind) ? `Plan: ${DOES[p.kind][1]} until ${p.until}` : p.says)
/** The day of an agent as 24 parts, one for each hour, coloured by what the hour is for, and a line at now. `parts`: the plan as
 *  GET /api/society/works has it (`day.parts`) or `settings.schedule`; `now`: minutes since midnight there. '' without a plan. */
export function hours({ parts, now }) {
  const l = planned(parts)
  if (!l.length) return ''
  const kind = (h) => l.find((p) => holds(p, h * 60 + 30))?.kind, at = planNow(parts, now)
  return html`<span class="hrs" role="img" aria-label=${`Its day in hours. ${at ? `Now: ${at.says.toLowerCase()}${at.then ? `, ${at.then}` : ''}.` : ''}`}>${Array.from({ length: 24 }, (_, h) => html`<i class=${kind(h) ?? ''}></i>`)}<u style=${`left:${((now / 1440) * 100).toFixed(2)}%`}></u></span>`
}
/** Which kinds are in a plan, for the words under it. */
export const kindsIn = (parts) => Object.keys(KIND).filter((k) => planned(parts).some((p) => p.kind === k))
export const clockOf = (m) => `${two(Math.floor(m / 60))}:${two(m % 60)}`

/** The job that one is at now, if there is one. */
export const jobOf = (id, jobs = house.jobs) => (jobs ?? []).find((j) => j.state === 'working' && String((j.run?.who ?? j.who)?.id) === String(id)) ?? null

const shown = (n) => `${n > 0 ? '+' : ''}${n}`
/** The one result of the lab that says most, as { name, value, than, tone } and { of, on, at }: what it adds to its model alone, else its newest
 *  test and how that was before; null before the first. Points alone say nothing, so they are never shown. */
export function gradeOf(lab) {
  const b = (lab?.benched ?? []).filter((x) => x.method === 2 && x.adds !== undefined).sort((a, z) => z.at - a.at)[0]
  if (b) return { of: b.name, on: b.on?.id ?? b.model, at: b.at, name: 'Against its model alone', value: b.word === 'about the same' ? 'The same' : `${shown(b.adds)} points`, than: `give or take ${Math.max(b.high - b.adds, b.adds - b.low)}, ${b.name}`, tone: b.word === 'better' ? 'ok' : b.word === 'worse' ? 'need' : '' }
  const t = [...(lab?.tested ?? [])].sort((a, z) => z.now.at - a.now.at)[0]
  return t ? { of: t.name, at: t.now.at, name: t.name, value: `${t.now.right} of ${t.now.of}`, than: t.before ? `${t.before.right} of ${t.before.of} before` : 'its first time', tone: t.change?.word === 'better' ? 'ok' : t.change?.word === 'worse' ? 'need' : '' } : null
}
