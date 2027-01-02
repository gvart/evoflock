// The top of an agent's Now: it stands in its night with its name, and under it are its pages. On a wide window this takes the
// place of the line with its name that the app draws over its other pages; on a phone that line stays (app.js).
import { creature } from '../lib/creature.js'
import { hiddenBy } from '../lib/features.js'
import { house, nameOf, stateOf, takesJobs } from '../lib/house.js'
import { screens } from '../lib/own-look.js'
import { hereNow, night, utabs } from '../lib/parts.js'
import { roomWith } from '../lib/chat.js'
import { viewsOf } from '../lib/places.js'
import { CATEGORIES, purpose } from '../lib/purpose.js'
import { icon, isPhone } from '../lib/ui.js'
import { html } from '../lib/view.js'

/** The pages of one agent, under its name. */
export const OWN = [['home', 'Now'], ['story', 'Story'], ['mind', 'Mind'], ['versions', 'Versions'], ['own', 'Settings']]
export const ownTabs = () => OWN.filter(([to]) => !hiddenBy(to))
/** The pages extensions add to every agent, after its own: [{ id, name, by }]. */
export const addedTabs = () => screens().filter((x) => x.place === 'agent' && !x.off)
/** Whether its Now has its own top. One that comes for a task, and one that is gone, have the page they had. */
export const hasHero = (me) => !!me && (me.alive || !!me.birth) && !me.onTask

const IS = { awake: 'is awake', paused: 'is on pause', away: 'can’t be reached', waking: 'is being born', failed: 'could not be born' }
const upper = (t) => t[0].toUpperCase() + t.slice(1)
export function hero(cx, me) {
  const s = stateOf(me), name = nameOf(me), n = house.now, phone = isPhone(), short = name.length > (phone ? 12 : 16) ? 'it' : name, room = me.alive ? viewsOf(roomWith(me.id)?.id)[0] : null
  const life = n?.creature ? `day ${n.creature.day}${n.creature.lifespanDays ? ` of ${n.creature.lifespanDays}` : ''}` : ''
  const what = me.home ? html`<span>looks after your home</span>` : me.temp ? '' : me.category === 'other' ? html`<a href=${cx.href('own')}>Say what it is for</a>` : me.category ? html`<a href=${cx.href('own')} aria-label=${`${name} is for: ${CATEGORIES.find((x) => x.value === me.category)?.label}. Change it`}>${purpose(me)}</a>` : ''
  return html`<header class="nxh nsc" data-cx="creature" data-id=${me.id}>${night}<div class="nxf">${creature(me, phone ? 76 : 104, { awake: s.is === 'awake' })}<div class="nxn"><h1>${name}<span class="vh"> ${IS[s.is] ?? (me.longSleep ? 'is in its long sleep' : 'is resting')}</span></h1><p><span class=${`nxs ${s.is}`}><i class=${s.is === 'awake' ? 'k-run' : ''} aria-hidden="true"></i>${upper(hereNow(me, s))}</span>${n?.mood && me.alive ? `, feels ${n.mood.label}` : ''}${life ? html`, <a href=${cx.href('life')}>${life}</a>` : ''}${what ? html`, ${what}` : ''}</p></div>
${me.alive ? html`<div class="nxb">${room && !phone ? html`<a class="btn qt" href=${room.to}>${icon('back', 18)}Back to its ${room.name.toLowerCase()}</a>` : ''}<button type="button" class=${`btn${takesJobs(me) ? '' : ' pri'}`} aria-label=${`Write to ${name}`} onclick=${() => cx.talkTo({ creature: me.id })}>Write to ${short}</button>${takesJobs(me) ? html`<a class="btn pri" aria-label=${`Give ${name} a job`} href=${cx.href('jobs', { sub: ['new', me.id] })}>Give ${short} a job</a>` : ''}</div>` : ''}</div></header>
${phone ? '' : html`<div class="nxt">${utabs([...ownTabs().map(([to, t]) => ({ to: cx.href(to), name: t, on: to === 'home' })), ...addedTabs().map((x) => ({ to: cx.href('its', { sub: x.id }), name: x.name, mark: html`<span class="vh">, a screen by ${x.by}</span>` }))], `Pages of ${name}`)}</div>`}`
}
