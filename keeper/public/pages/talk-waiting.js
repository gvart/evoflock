// What waits over all chats, for the page Work, where everything is: what is no work itself, and what is about the list: what
// was put off, what could not be asked, and when the phone tells of it.
import { get, patch } from '../lib/api.js'
import { house } from '../lib/house.js'
import { bringBack } from '../lib/need-card.js'
import { allWaiting, linkTo, nameOfRoom, stops } from '../lib/waiting.js'
import { did, icon } from '../lib/ui.js'
import { html } from '../lib/view.js'
import { href } from '../routes.js'
import { unseenLine } from './home-needs.js'

// ---- when the phone tells of it
const HOURS = ['08:00', '18:00']
export const askPhone = (signal) => get('/telegram', signal).catch((err) => { if (err.status === 401 || err.name === 'AbortError') throw err; return null })
/** `t`: what askPhone() gave; `set(t)`: keeps the new one and draws. */
export function tellMe(t, set) {
  if (!t) return ''
  if (!t.person) return html`<a class="btn ndw" href=${href('phone')}>${icon('bell', 18)}On your phone</a>`
  const on = !!t.at
  return html`<button type="button" class="btn ndw" aria-pressed=${String(on)} onclick=${async (_e, b) => {
    b.disabled = true
    const r = await did(() => patch('/telegram', { at: on ? null : { times: HOURS, zone: Intl.DateTimeFormat().resolvedOptions().timeZone } }), on ? 'Your phone tells you of each thing at once.' : 'Your phone tells you only at 8:00 and 18:00, of all that is new.')
    b.disabled = false
    if (r) set(r)
  }}>${icon(on ? 'check' : 'bell', 18)}${on ? `Your phone tells you at ${t.at.times.map((x) => x.replace(/^0/, '')).join(' and ')}` : 'Tell me at 8:00 and 18:00'}</button>`
}

/** What is wrong with the recording itself, and belongs to no agent. */
const notes = (danger) => (house.needs?.machine ?? []).filter((m) => (m.level === 'danger') === danger).map((m) => html`<p class=${`ntc ${danger ? 'danger' : 'warn'}`}>${icon('warn', 18)}<span>${m.text}</span></p>`)
/** What is asked for in the chats and is not among these rows of work: with them, both would say the same. */
export function others(rows) {
  const there = new Set(rows.map((r) => `${r.to[0]}/${[r.to[1].sub].flat()[0]}`))
  return allWaiting().filter((x) => { const w = x.e.items[0].wait; return !(w?.from === 'job' && there.has(`jobs/${w.job?.id}`)) && !(w?.from === 'project' && there.has(`projects/${w.project?.id}`)) && !(w?.start && there.has(`starts/${w.start.id}`)) })
}
export { linkTo, nameOfRoom, stops }
/** What there is to say about what waits: what is wrong with the list itself, what was put off, and when the phone tells of it. `S`: where the page keeps things. */
export function aboutWaits(S, draw) {
  const later = house.needs?.later ?? [], dark = house.needs ? unseenLine(house.needs) : ''
  if (S.phone === undefined) { S.phone = null; void askPhone().then((t) => { S.phone = t; draw() }, () => {}) }
  const l = [...notes(true), ...notes(false)], put = later.length ? html`<p class="sm">${later.length === 1 ? 'One thing waits' : `${later.length} things wait`} for later. <button type="button" class="tx" onclick=${() => void bringBack(later)}>Bring ${later.length === 1 ? 'it' : 'them'} back</button></p>` : ''
  // the phone is worth a word only where something waits
  const phone = S.phone && (allWaiting().length || S.phone.person) ? tellMe(S.phone, (t) => { S.phone = t; draw() }) : ''
  return l.length || dark || put || phone ? html`<div class="wko">${l}${dark ? html`<p class="sm">${dark}</p>` : ''}${put}${phone}</div>` : ''
}
