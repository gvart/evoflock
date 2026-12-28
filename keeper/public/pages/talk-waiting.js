// The list of all that waits, over all chats: it opens over Talk, and on a phone it is half of the page that lists the chats.
// Each line leads to its chat with that one open. Under it is what is about the list itself: what was put off, what could not
// be asked, and when the phone tells of it.
import { get, patch } from '../lib/api.js'
import { house } from '../lib/house.js'
import { bringBack } from '../lib/need-card.js'
import { face, PARTS, titleOf } from '../lib/need-list.js'
import { allWaiting, linkTo, nameOfRoom, stops } from '../lib/waiting.js'
import { ago } from '../lib/time.js'
import { did, icon } from '../lib/ui.js'
import { html } from '../lib/view.js'
import { href } from '../routes.js'
import { unseenLine } from './home-needs.js'
import { appMark } from './talk-parts.js'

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
/** `pressed(href)`: told before a line is followed. */
export function waitingList(S, draw, pressed = () => {}) {
  const l = allWaiting(), later = house.needs?.later ?? [], dark = house.needs ? unseenLine(house.needs) : ''
  if (S.phone === undefined) { S.phone = null; void askPhone().then((t) => { S.phone = t; draw() }, () => {}) }
  return html`<div class="wal">${notes(true)}${PARTS.map(([id, name]) => { const has = l.filter((x) => x.e.part === id); return has.length ? html`<section key=${id} aria-label=${name}><h2 class=${id === 'stops' ? 'w' : ''}>${name}</h2><ul>${has.map(({ e, room }) => html`<li key=${e.key}><a class="wrw" href=${linkTo(e)} onclick=${() => pressed(linkTo(e))}>${e.items[0].id === null ? appMark(30) : face(e.items[0])}<span><b class="el">${titleOf(e)}</b><span class="el">${[nameOfRoom(room), e.at ? ago(e.at) : ''].filter(Boolean).join(', ')}</span></span>${icon('next', 16)}</a></li>`)}</ul></section>` : '' })}
${l.length ? '' : html`<p class="wnn">${!house.needs ? 'The list isn’t here yet. It comes as soon as Evoflock answers.' : dark ? 'Nobody asked for you.' : 'Nothing waits for you.'}</p>`}
${dark ? html`<p class="sm">${dark}</p>` : ''}${later.length ? html`<p class="sm">${later.length === 1 ? 'One thing waits' : `${later.length} things wait`} for later. <button type="button" class="tx" onclick=${() => void bringBack(later)}>Bring ${later.length === 1 ? 'it' : 'them'} back</button></p>` : ''}${notes(false)}${S.phone ? html`<div class="wfo">${tellMe(S.phone, (t) => { S.phone = t; draw() })}</div>` : ''}</div>`
}
/** The button with the number of all, over the list. Without any it is there while something else stands in the list. */
export function waitingButton(open, press) {
  const l = allWaiting(), n = house.needs, more = n && (n.later?.length || n.machine?.length || unseenLine(n))
  return l.length || more || open ? html`<button type="button" class="pon wbt" aria-expanded=${String(open)} aria-haspopup="true" onclick=${press}>${l.length ? html`<span class=${`pnn ${stops(l.map((x) => x.e)) ? 'w' : 'g'}`}>${l.length}</span> waiting` : 'Waiting'}</button>` : ''
}
