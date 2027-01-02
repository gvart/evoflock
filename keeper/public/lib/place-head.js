// The head of a place, over its pages: who it is, and what there is to see of it. It stands in the window itself (app.js), so
// nothing of it moves from Talk to Work to Whiteboards.
import { creature } from './creature.js'
import { byId } from './house.js'
import { placeOf, viewsOf } from './places.js'
import { icon, isPhone } from './ui.js'
import { html } from './view.js'
import { href } from '../routes.js'

/** Those who are in it, up to three. */
export const crowd = (p, w) => (p.kind === 'app' ? html`<img src="icon.svg" alt="" width=${w} height=${w}>` : p.who.length < 2 ? creature(byId(p.who[0]) ?? { id: p.who[0] ?? 1 }, w) : html`<span class="plf">${p.who.slice(0, 3).map((id) => creature(byId(id) ?? { id }, Math.round(w * 0.82)))}</span>`)
/** What is seen of the place `room`; `on`: which view is open. */
export const placeViews = (room, on, name) => { const l = viewsOf(room); return l.length < 2 ? '' : html`<nav class="plv" aria-label=${`What you see of ${name}`}>${l.map((v) => html`<a key=${v.id} href=${v.to} aria-current=${v.id === on ? 'page' : null}>${v.name}${v.n ? html` <span>${v.n}</span>` : ''}</a>`)}</nav>` }
/** `tools`: buttons of the page that is open. On a phone the name needs the room: who is in it stands behind the button for that, and
 *  a long name takes two lines. */
export function placeHead(room, on, tools = '') {
  const phone = isPhone(), way = (to, words) => (phone ? html`<a class="rnd plb" href=${to} aria-label=${words}>${icon('back', 22)}</a>` : '')
  if (room === 'all') return html`<div class="own big plc"><div class="ownw"><b class="ownn">Everything</b>${phone ? '' : html`<span class="pls el">What waits for you, and all that goes on</span>`}<span class="gap"></span>${tools}</div>${placeViews('all', on, 'everything')}</div>`
  const p = placeOf(room)
  if (!p) return ''
  const its = p.kind === 'agent', about = its ? html`<a class="btn qt pla" href=${href('home', { c: p.creature.id })}>About ${phone ? html`<span class="vh">${p.name}</span>` : p.name}</a>` : ''
  return html`<div class=${`own big plc${on === 'talk' ? ' tk' : ''}`}><div class="ownw">${way(its ? href('agents') : p.kind === 'app' ? href('work') : p.kind === 'room' ? href('talks') : href('projects'), its ? 'All agents' : p.kind === 'app' ? 'Everything' : p.kind === 'room' ? 'All talks' : 'All projects')}<b class="ownn" data-cx=${its ? 'creature' : null} data-id=${its ? p.creature.id : null}>${phone && p.who.length > 1 ? '' : crowd(p, phone ? 30 : 40)}<span class=${phone ? `pl2${p.name.length > 14 ? ' lng' : ''}` : 'el'}>${p.name}</span></b>${phone ? '' : html`<span class="pls el">${p.says}</span>`}<span class="gap"></span>${tools}${about}</div>${placeViews(room, on, p.name)}</div>`
}
