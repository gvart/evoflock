// A ticket of a project as a small card in a conversation, under the words that name it, and the list of tickets that "#"
// opens over the box one writes in. What is found and offered is decided in lib/tickets.js.
import { draftOf } from './chat.js'
import { ticketsInChats } from './features.js'
import { creature } from './creature.js'
import { byId, house } from './house.js'
import { projectIn } from './places.js'
import { chip, live, segs, whose } from './parts.js'
import { icon } from './ui.js'
import { html } from './view.js'
import { standsAs, ticketsIn, ticketsLike, withTicket } from './tickets.js'
import { href } from '../routes.js'

const face = (s, w) => (s.who ? creature(byId(s.who.id) ?? { id: s.who.id }, w) : html`<span class="tkc-y" aria-hidden="true">${icon('smile', Math.round(w * 0.7))}</span>`)
const boarded = (p) => !p.alone && !p.endless
const to = (p, s) => (boarded(p) ? href('projects', { sub: [p.id, 'board', s.id] }) : href('projects', { sub: [p.id, s.id] }))
/** The cards of the tickets a text names: whose it is, what it is, where it stands. The whole card opens the ticket. */
export function ticketCards(text) {
  const l = ticketsInChats() ? ticketsIn(text, house.projects ?? []) : []
  if (!l.length) return ''
  return html`<div class="k-lcs">${l.map(({ project: p, step: s }) => { const st = standsAs(p, s), n = s.comments?.length ?? 0, g = s.progress
    return html`<a key=${s.key} class="k-up tkc" href=${to(p, s)} aria-label=${`${s.key}, ${s.title}, ${st.words}`}><span class="k-in">${whose({ sign: face(s, 22), name: s.who?.name ?? (s.who ? `Agent ${s.who.id}` : 'You'), from: `${s.key}, ${p.name}`, right: st.need ? chip(st.words, 'need') : st.live ? live('Works') : '' })}<b class="tkc-t">${s.title}</b><span class="tkc-f">${st.need || !st.column ? '' : html`<span>${st.column}</span>`}${s.state === 'working' && g?.of ? html`<span>${g.done} of ${g.of} done</span>` : ''}${s.priority === 'high' ? html`<span>wanted soon</span>` : ''}${n ? html`<span>${n} ${n === 1 ? 'comment' : 'comments'}</span>` : ''}</span></span></a>` })}</div>`
}
/** The tickets to choose from while "#" is typed at the end; '' when it is not. `again`: draws and gives the focus back. */
export function ticketList(room, again) {
  const d = draftOf(room), l = d.edit || !ticketsInChats() ? [] : ticketsLike(d.text, room, house.projects ?? [])
  if (!l.length) return ''
  return html`<div class="lds tkl" key="tkl" role="group" aria-label="Tickets to name">${l.map(({ project: p, step: s }) => html`<button type="button" onclick=${() => { d.text = withTicket(d.text, s.key); again() }}><b>${s.key}</b><span>${s.title}<small>${p.name}, ${standsAs(p, s).words}</small></span></button>`)}</div>`
}

const OVER = ['done', 'ended'], SEGS = 24
/** Above the conversation of a project: how its tickets stand, drawn, what of it waits for you, and the way to its board.
 *  Nothing for a room without a project, a project that is over, and one that has no board. */
export function projectStrip(room) {
  const p = ticketsInChats() ? projectIn(room) : null
  if (!p || !boarded(p) || OVER.includes(p.state) || !p.startedAt) return ''
  const l = p.steps.filter((s) => s.state !== 'dropped'), st = l.map((s) => standsAs(p, s)), need = st.filter((x) => x.need).length, done = l.filter((s) => s.state === 'done').length, at = l.filter((s) => s.state === 'working')
  if (!l.length) return ''
  const words = `${done} of ${l.length} tickets done${need ? `, ${need} ${need === 1 ? 'waits' : 'wait'} for you` : ''}`
  const now = at.length === 1 ? `${at[0].who?.name ?? 'Somebody'} is at ${at[0].key}` : at.length ? `${at.length} are worked on` : p.state === 'paused' ? 'on pause' : ''
  return html`<div class="tkp" key="tkp" role="group" aria-label=${`How ${p.name} stands`}>${l.length <= SEGS ? segs(l.map((s, i) => (s.state === 'done' ? 'ok' : st[i].need ? 'nd' : st[i].live ? 'go' : '')), words) : ''}<span class="tkp-w" aria-hidden=${l.length <= SEGS ? 'true' : null}>${words}</span>${now ? html`<span class="tkp-n">${now}</span>` : ''}<span class="tkp-g"></span><a class="k-out" href=${href('projects', { sub: [p.id, 'board'] })}>Board ${icon('next', 14)}</a></div>`
}
