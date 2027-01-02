// What waits for the person, in the chats: each request stands in one of them, and there it is answered, in the box where one
// writes. The page Talk, the small chat and the menu use this:
//
//   placeFor(it)                 the id of its room: of its project, of its agent, else of the agent that looks after the home
//   entriesIn(room), allWaiting()  what waits there, and everywhere as {e, room}, as lib/need-list.js puts it together
//   mark(l)                      the number on a chat, amber when work stands still
//   linkTo(e)                    the address that opens its chat with it open
//   boxOf(cx, S, room)           the slim line over the words, or the one that is open: {html, hint, send}
//
// `S` belongs to the place that shows it: S.wait is {open, key, at, was}, and wantWait(S, id) opens one.
import { chat, draftOf, roomName, roomOf, roomWith } from './chat.js'
import { byId, house, living, refresh } from './house.js'
import { entriesOf, entryCard, face, titleOf } from './need-list.js'
import { inWords } from './need-card.js'
import { bare } from './rich.js'
import { icon, isPhone, say } from './ui.js'
import { html } from './view.js'
import { href } from '../routes.js'
import { answer, rowsOf, settle } from '../pages/home-needs.js'

/** The chat of the app itself. It is there only while something waits that belongs to nobody, in a home that nobody looks after. */
export const APP = 'evoflock'
/** The id by which an address names one. */
export const idOf = (it) => it.wait?.id ?? it.key
export function placeFor(it) {
  const w = it.wait, room = w && !w.id.includes(':') ? w.project?.room ?? w.room : null, r = room ? roomOf(room) : null
  if (r && !r.closed) return r.id
  const own = it.id !== null && byId(it.id)?.alive ? roomWith(it.id) : null, home = own ? null : living().find((c) => c.home)
  return own?.id ?? (home && roomWith(home.id)?.id) ?? APP
}
// asked for by the menu, the pills and the page at each drawing, so it is put together once for each list and each set of rooms
let made = { of: null, rooms: null, all: [] }
export function allWaiting() {
  if (!house.needs || !chat.loaded) return []
  if (made.of !== house.needs || made.rooms !== chat.rooms || made.who !== house.creatures) {
    const things = rowsOf(house.needs).flatMap((r) => r.items.map((i) => ({ ...i, seenAt: r.seenAt })))
    made = { of: house.needs, rooms: chat.rooms, who: house.creatures, all: entriesOf(things).map((e) => ({ e, room: placeFor(e.items[0]) })) }
  }
  return made.all
}
export const entriesIn = (room) => allWaiting().filter((x) => String(x.room) === String(room)).map((x) => x.e)
/** An agent whose program stopped. Many at once have one cause and one press that helps, so together they are one thing that waits. */
export const halted = (e) => e.items[0].kind === 'failed' && e.items[0].reason?.what === 'stopped', MANY = 3
export const countOf = (l) => { const n = l.filter(halted).length; return n < MANY ? l.length : l.length - n + 1 }
export const stops = (l) => l.some((e) => e.part === 'stops')
export const nameOfRoom = (room) => (room === APP ? 'Evoflock' : roomOf(room) ? roomName(roomOf(room)) : 'Talk')
export const mark = (l) => (l.length ? html`<span class=${`pnn ${stops(l) ? 'w' : 'g'}`}>${l.length}<span class="vh"> waiting</span></span>` : '')
export const linkTo = (e) => href('talk', { sub: [placeFor(e.items[0]), idOf(e.items[0])] })
/** Where an address of the page "Needs you" leads: to one, or to the list of all. */
export function fromBefore(at) {
  const l = allWaiting(), its = /^c(.+)$/.exec(at ?? ''), kinds = { questions: ['calm', 'stops'], yes: ['stops'], look: ['look'], wrong: ['know', 'stops'] }[{ failed: 'wrong', odd: 'wrong', spends: 'wrong', wrote: 'questions' }[at] ?? at]
  const one = l.find((x) => x.e.items.some((i) => idOf(i) === at)) ?? (its ? l.find((x) => x.e.items.some((i) => String(i.id) === its[1])) : kinds ? l.find((x) => kinds.includes(x.e.part)) : l.length === 1 ? l[0] : null)
  return one ? linkTo(one.e) : href('work')
}

// ---- in the box
const start = () => ({ open: false, key: null, id: null, at: 0, was: false, ours: null, room: null, sends: false })
const stateOf = (S) => (S.wait ??= start())
/** The box no longer answers the question that was open in it. */
function letGo(W) {
  if (W.ours === null) return
  const d = draftOf(W.room)
  if (d.answers === W.ours) d.answers = null
  W.ours = null
}
/** Another room: nothing is open there yet. */
export const leaveWait = (S) => { letGo(stateOf(S)); S.wait = start() }
export const wantWait = (S, id) => Object.assign(stateOf(S), { open: true, id })
/** The one that is open or stands in the line: the one that was chosen, else the one that took the place of what was answered. */
function current(W, l) {
  const at = l.findIndex((e) => (W.id !== null ? e.items.some((i) => idOf(i) === W.id) : e.key === W.key)), i = at < 0 ? Math.min(W.at, l.length - 1) : at
  // one that was named is found once the list has it
  if (at >= 0 || W.id === null) Object.assign(W, { key: l[i]?.key ?? null, at: Math.max(0, i), id: null })
  return l[i] ?? null
}
/** Whether this one is open now. */
export const isOpen = (S, room, it) => !!S.wait?.open && current(S.wait, entriesIn(room))?.items.some((i) => i.key === it.key)

const beads = (l) => html`<span class="wbd" aria-hidden="true">${l.slice(0, 5).map((e) => html`<i class=${e.part === 'stops' ? 'w' : ''} key=${e.key}></i>`)}</span>`
export function boxOf(cx, S, room, short = isPhone()) {
  const W = stateOf(S), l = entriesIn(room), e = current(W, l), d = room === APP ? null : draftOf(room), open = W.open && !!e
  const one = open && e.items.length === 1 && inWords(e.items[0]) ? e.items[0] : null, asked = one?.wait?.from === 'talk' ? Number(one.wait.id.slice(1)) : null
  // a question in Talk is answered by a message that answers it, with files or spoken like any other
  // While one is on its way the draft is left alone: the next one already stands here.
  if (d && !d.edit && !W.sends) {
    if (asked !== null && (d.answers ?? W.ours) === W.ours) { d.answers = W.ours = asked; W.room = room } else if (asked === null) letGo(W)
  }
  const see = () => setTimeout(() => { const el = document.querySelector('.wdk [aria-expanded=true]') ?? document.querySelector('.wln'); if (el && (document.activeElement === document.body || !document.activeElement?.isConnected)) el.focus({ preventScroll: true }) }, 0)
  const step = (n) => { const i = (l.indexOf(e) + n + l.length) % l.length; Object.assign(W, { key: l[i].key, at: i, id: null }); cx.draw() }
  // what was said about it stands in the conversation; about what is no question it is said once
  const done = (told) => { W.was = true; if (e.items[0].wait) W.told = told; else say(told); cx.draw(); see() }
  const back = () => { Object.assign(W, { open: true, key: e.key, id: null }); cx.draw() }
  const set = (o) => { Object.assign(W, o); cx.draw(); see() }
  const send = async (plain) => {
    if (!one) return plain()
    const text = d.text.trim(), it = one
    if (asked !== null || it.kind === 'wrote') { W.sends = true; const ok = d.answers === asked || it.kind === 'wrote' ? await settle(cx, it, plain, { back }) : await plain(); W.sends = false; if (ok) W.was = true; return !!ok }
    // the answer to a question of a job or a project has no files: with one it is a message
    if (!text || d.files.length || d.edit) return plain()
    const ok = await answer(cx, it, { text }, '', { done, back })
    if (ok) { d.text = ''; cx.draw() }
    return ok
  }
  const hint = one ? (short || room === APP ? 'Or say it your way' : `Or answer ${one.name} in your own words`) : null
  const steps = l.length > 1 ? html`<span class="wsp"><span>${l.indexOf(e) + 1} of ${l.length}</span><button type="button" class="rnd" aria-label="The one before" onclick=${() => step(-1)}>${icon('back', 18)}</button><button type="button" class="rnd" aria-label="The next one" onclick=${() => step(1)}>${icon('next', 18)}</button></span>` : ''
  let what = ''
  if (open) what = html`<section class="wdk" key="wdk" aria-label="What waits here">${entryCard(cx, e, { boxed: room !== APP, steps, fold: () => set({ open: false }), done, back })}</section>`
  else if (e) what = html`<button type="button" class="wln" key="wln" aria-expanded="false" onclick=${() => set({ open: true })}>${beads(l)}<b>${l.length} ${l.length === 1 ? 'waits' : 'wait'} here</b><span class="el">${titleOf(e)}</span><span class="wgo">${e.items[0].kind === 'failed' || ['look', 'know'].includes(e.part) ? 'Look' : 'Answer'}${icon('M5 12.500l5-5 5 5', 16)}</span></button>`
  else if (W.was) {
    const next = allWaiting().find((x) => String(x.room) !== String(room))
    what = next ? html`<a class="wln ok" key="wnx" href=${linkTo(next.e)}>${icon('check', 18)}<span class="el">Nothing waits here. <b>Next: ${nameOfRoom(next.room)}</b><span class="wnm">, ${titleOf(next.e)}</span></span><span class="wgo">Go there${icon('next', 16)}</span></a>` : html`<p class="wln ok" key="wnx">${icon('check', 18)}<span class="el">Nothing waits for you</span></p>`
  }
  return { hint, send, ours: W.ours !== null && d?.answers === W.ours, html: html`${what}<p class="vh" role="status">${W.told ?? ''}</p>` }
}
/** A word was sent there: what was said about the last answer goes. */
export const said = (S) => { if (S.wait) S.wait.was = false; void refresh() }

// ---- in the conversation: one line where it was asked
export const lineOf = (it, { on, open }) => html`<button type="button" class=${`wsk${on ? ' on' : ''}`} aria-pressed=${String(on)} onclick=${open}><i class=${it.stops ? 'w' : ''} aria-hidden="true"></i><span class="el"><b>${it.name}</b>${it.wait?.permit ? ` wants to ${it.wait.permit.title}` : `${it.wait?.from === 'talk' ? ' asks' : ''}: ${bare(it.text)}`}</span></button>`
/** The things of a room that have a line of their own; what one wrote is a message itself. */
export const linesIn = (room) => entriesIn(room).flatMap((e) => e.items.map((i) => ({ ...i, stops: e.part === 'stops' }))).filter((i) => i.kind !== 'wrote')
export { face }
