// A ticket of a project as a small card in a conversation, under the words that name it, and the list of tickets that "#"
// opens over the box one writes in. What is found and offered is decided in lib/tickets.js.
import { draftOf } from './chat.js'
import { creature } from './creature.js'
import { byId, house } from './house.js'
import { chip, live, whose } from './parts.js'
import { icon } from './ui.js'
import { html } from './view.js'
import { standsAs, ticketsIn, ticketsLike, withTicket } from './tickets.js'
import { href } from '../routes.js'

const face = (s, w) => (s.who ? creature(byId(s.who.id) ?? { id: s.who.id }, w) : html`<span class="tkc-y" aria-hidden="true">${icon('smile', Math.round(w * 0.7))}</span>`)
const boarded = (p) => !p.alone && !p.endless
const to = (p, s) => (boarded(p) ? href('projects', { sub: [p.id, 'board', s.id] }) : href('projects', { sub: [p.id, s.id] }))
/** The cards of the tickets a text names: whose it is, what it is, where it stands. The whole card opens the ticket. */
export function ticketCards(text) {
  const l = ticketsIn(text, house.projects ?? [])
  if (!l.length) return ''
  return html`<div class="k-lcs">${l.map(({ project: p, step: s }) => { const st = standsAs(p, s), n = s.comments?.length ?? 0, g = s.progress
    return html`<a key=${s.key} class="k-up tkc" href=${to(p, s)} aria-label=${`${s.key}, ${s.title}, ${st.words}`}><span class="k-in">${whose({ sign: face(s, 22), name: s.who?.name ?? (s.who ? `Agent ${s.who.id}` : 'You'), from: `${s.key}, ${p.name}`, right: st.need ? chip(st.words, 'need') : st.live ? live('Works') : '' })}<b class="tkc-t">${s.title}</b><span class="tkc-f">${st.need || !st.column ? '' : html`<span>${st.column}</span>`}${s.state === 'working' && g?.of ? html`<span>${g.done} of ${g.of} done</span>` : ''}${s.priority === 'high' ? html`<span>wanted soon</span>` : ''}${n ? html`<span>${n} ${n === 1 ? 'comment' : 'comments'}</span>` : ''}</span></span></a>` })}</div>`
}
/** The tickets to choose from while "#" is typed at the end; '' when it is not. `again`: draws and gives the focus back. */
export function ticketList(room, again) {
  const d = draftOf(room), l = d.edit ? [] : ticketsLike(d.text, room, house.projects ?? [])
  if (!l.length) return ''
  return html`<div class="lds tkl" key="tkl" role="group" aria-label="Tickets to name">${l.map(({ project: p, step: s }) => html`<button type="button" onclick=${() => { d.text = withTicket(d.text, s.key); again() }}><b>${s.key}</b><span>${s.title}<small>${p.name}, ${standsAs(p, s).words}</small></span></button>`)}</div>`
}
