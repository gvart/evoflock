// Whiteboards: all of them, and one open (#/whiteboards/12, and #/whiteboards/12/t/45 for one thing on it). Those of one place are
// #/whiteboards/in/<its room>, and one of them beside the talk of that place is #/whiteboards/in/<its room>/12. Agents and the
// person work on them together; each agent also has one of its own.
import { get, post } from '../lib/api.js'
import { creature } from '../lib/creature.js'
import { dock, undock } from '../edge.js'
import { roomOf, send } from '../lib/chat.js'
import { has } from '../lib/features.js'
import { byId, living, nameOf, takeBoards } from '../lib/house.js'
import { empty, seg } from '../lib/parts.js'
import { boardsIn, placeOf } from '../lib/places.js'
import { when } from '../lib/time.js'
import { dialog, icon, isPhone, say } from '../lib/ui.js'
import { html } from '../lib/view.js'
import { boardSub, canGo, dots, moreOf, names, placeSub } from './whiteboard-parts.js'
import * as one from './whiteboard-surface.js'

const fail = (err) => { if (err.status !== 401) say(err.message || 'That did not work.', { bad: true }) }

async function make(cx) {
  const agents = cx.data.agents, room = placeSub(cx), r = room === null ? null : roomOf(room), of_ = room === null ? null : placeOf(room)
  let title = '', about = '', busy = false
  const team = new Set((of_?.who ?? []).filter((i) => agents.some((a) => a.id === i)))
  const id = await dialog({ label: 'A new whiteboard', view: (close, draw) => html`<h2 class="dlh">A new whiteboard</h2><p class="dlt">A surface for you and your agents: notes, diagrams, documents, tables and pictures. They work on it while you watch, or while you are away.</p>
<label class="lab wbdl" for="wbnt">What it is called</label><input id="wbnt" class="fd wbdf" maxlength="80" placeholder="The Lighthouse Keeper" value=${title} oninput=${(_e, t) => { title = t.value; draw() }}>
<label class="lab wbdl" for="wbna">What it is for <span class="sm">(the agents read this)</span></label><input id="wbna" class="fd wbdf" maxlength="500" placeholder="A scenario for a 12-minute film" value=${about} oninput=${(_e, t) => { about = t.value }}>
<p class="lab wbdl" id="wbnw">Who works on it with you</p><ul class="wbwho" aria-labelledby="wbnw">${agents.map((a) => html`<li key=${a.id}><label>${creature(byId(a.id) ?? { id: a.id }, 32)}<span>${a.name ?? `Agent ${a.id}`}</span><input type="checkbox" ?checked=${team.has(a.id)} onchange=${(_e, c) => { if (c.checked) team.add(a.id); else team.delete(a.id) }}></label></li>`)}${agents.length ? '' : html`<li class="sm">Nobody lives here yet. You can put agents on it later.</li>`}</ul>
<div class="dlb"><button type="button" class="btn" data-safe onclick=${() => close(null)}>Not now</button><button type="button" class="btn pri" ?disabled=${busy || !title.trim()} onclick=${async () => { busy = true; draw(); try { close((await post('/whiteboards', { title, about, team: [...team], ...(r?.kind === 'room' && !r.closed ? { room: r.id } : {}) })).whiteboard.id) } catch (err) { fail(err); busy = false; draw() } }}>Make it</button></div>` })
  if (id) cx.go('whiteboards', { sub: room === null ? id : ['in', room, id] })
}
async function ownOf(cx, c) {
  try { const id = (await get(`/whiteboards/own/${c.id}`)).whiteboard.id, room = placeSub(cx); cx.go('whiteboards', { sub: room === null ? id : ['in', room, id] }) } catch (err) { fail(err) }
}
const faces = (b) => html`<span class="wbfc">${b.members.slice(0, 6).map((m) => creature(byId(m.creature) ?? { id: m.creature }, 26))}${b.members.length > 6 ? html`<small>+${b.members.length - 6}</small>` : ''}</span>`
/** What lies on it, very small: every thing a patch of its colour. */
function small(b) {
  const l = b.look ?? []
  if (!l.length) return html`<span class="wbcp none" aria-hidden="true">${icon('pen', 30)}</span>`
  const x = Math.min(...l.map((i) => i.x)), y = Math.min(...l.map((i) => i.y)), w = Math.max(...l.map((i) => i.x + i.w)) - x, h = Math.max(...l.map((i) => i.y + i.h)) - y, pad = Math.max(w, h) * 0.06
  return html`<span class="wbcp" aria-hidden="true"><svg viewBox=${`${x - pad} ${y - pad} ${w + 2 * pad} ${h + 2 * pad}`} preserveAspectRatio="xMidYMid meet">${l.map((i) => html`<rect class=${`wbm-${i.kind}${i.color ? ` wbm-${i.color}` : ''}`} x=${i.x} y=${i.y} width=${i.w} height=${i.h} rx=${Math.min(i.w, i.h) * 0.06}></rect>`)}</svg></span>`
}
const card = (cx, b) => html`<li key=${b.id}><a class=${`wbcd${b.closed ? ' cl' : ''}`} href=${cx.href('whiteboards', { sub: placeSub(cx) === null ? b.id : ['in', placeSub(cx), b.id] })}>${small(b)}<b>${b.title}</b>${b.about ? html`<span class="wbca">${b.about}</span>` : ''}
<span class="wbcm">${b.own !== null ? html`<span class="wbchip">Only ${nameOf(byId(b.own)) || 'it'} and you</span>` : b.members.length ? faces(b) : html`<span class="sm">Only you so far</span>`}<span class="sm">${b.things} thing${b.things === 1 ? '' : 's'} · ${when(b.changedAt)}</span></span>
<span class="wbcs">${b.here.length ? html`<span class="wbchip live"><i class="wblive"></i>${names(b.here)} ${b.here.length === 1 ? 'is' : 'are'} working</span>` : ''}${b.waiting && !b.closed ? html`<span class="wbchip warn">${b.waiting} wait${b.waiting === 1 ? 's' : ''} for you</span>` : ''}${b.fresh ? html`<span class="wbchip acc">${b.fresh} new</span>` : ''}</span></a>
${canGo(b) ? html`${dots(b, cx.state.more === b.id, () => cx.set({ more: cx.state.more === b.id ? null : b.id }))}${cx.state.more === b.id ? moreOf(b, () => cx.set({ more: null }), () => cx.reload(), () => cx.reload()) : ''}` : ''}</li>`

/** Asks everyone of the place for a whiteboard, in their talk. */
async function askFor(cx, room, f) {
  const i = f.querySelector('input'), text = i.value.trim()
  if (!text || cx.state.busy) return
  cx.set({ busy: true })
  const ok = await send(room, { text, about: 'a new whiteboard' })
  cx.set({ busy: false })
  if (ok) { i.value = ''; cx.go('talk', { sub: room }) }
}
function list(cx) {
  const room = placeSub(cx), p = room === null ? null : placeOf(room)
  if (room !== null && !p) return html`<div class="none"><h1>There is no such place</h1><p>It may have been closed. What was drawn there is kept.</p><a class="btn pri" href=${cx.href('whiteboards')}>All whiteboards</a></div>`
  const l = cx.data.whiteboards ?? [], every = room === null ? l : boardsIn(l, room), put = every.filter((b) => b.closed), closed = cx.state.closed === true && put.length > 0
  const all = every.filter((b) => !b.closed), shared = closed ? put : all.filter((b) => b.own === null), own = all.filter((b) => b.own !== null), one_ = p?.creature ?? null
  const without = (one_ ? [one_] : room === null ? living() : []).filter((c) => cx.data.agents.some((a) => a.id === c.id) && !own.some((b) => b.own === c.id))
  const fresh = html`<button type="button" class="btn pri" onclick=${() => make(cx)}>New whiteboard</button>`, ownOnes = own.length || without.length
  const mine = html`${own.map((b) => card(cx, b))}${without.map((c) => html`<li key=${`o${c.id}`}><button type="button" class="wbcd wbnew" onclick=${() => ownOf(cx, c)}>${creature(c, 40)}<b>${nameOf(c)}’s own</b><span class="sm">Nothing on it yet. Open it.</span></button></li>`)}`
  return html`<div class="mainx wbl"><h1 class="vh">Whiteboards</h1>
<div class="wblh">${put.length ? seg([[false, `Open · ${all.length}`], [true, `Archived · ${put.length}`]].map(([v, name]) => ({ name, on: closed === v, onclick: () => cx.set({ closed: v, more: null }) })), 'Which whiteboards') : html`<p class="sm">${p ? (one_ ? `Where ${p.name} works things out, alone or with you.` : `Where you and ${p.name} work things out together.`) : 'Where you and your agents work things out together: plans, diagrams, documents, pictures.'}</p>`}${shared.length || (one_ && ownOnes) ? fresh : ''}</div>
${shared.length || (one_ && !closed && ownOnes) ? html`<ul class="wbgr" aria-label=${closed ? 'Archived whiteboards' : 'Whiteboards'}>${shared.map((b) => card(cx, b))}${one_ && !closed ? mine : ''}</ul>` : empty('No whiteboard yet', 'Make one, put agents on it, and ask them for a plan, a diagram or a draft. You see them work, comment on what they make, and say when it is good.', fresh)}
${!one_ && !closed && ownOnes ? html`<h2 class="h2">Each agent’s own</h2><p class="sm wbol">A whiteboard only that agent and you see: where it keeps what it works out for itself.</p><ul class="wbgr" aria-label="Each agent’s own whiteboard">${mine}</ul>` : ''}
${p && has('talk') && roomOf(room) && !roomOf(room).closed ? html`<form class="wbfo" onsubmit=${(e, f) => { e.preventDefault(); void askFor(cx, roomOf(room).id, f) }}><label class="vh" for="wbfq">Ask for a whiteboard</label><input id="wbfq" type="text" maxlength="4000" autocomplete="off" placeholder="Ask for a plan, a diagram or a draft"><button type="submit" class="rnd snb" aria-label="Ask" ?disabled=${!!cx.state.busy}>${icon('up', 21)}</button></form>` : ''}</div>`
}
/** An open one of a place stands beside the talk of that place, where there is room for both. */
const beside = (cx) => { const room = placeSub(cx); return room !== null && boardSub(cx)[0] && innerWidth >= 1180 && has('talk') && roomOf(room) && !roomOf(room).closed ? room : null }

export default {
  css: true,
  every: 2500, fresh: (cx) => !!boardSub(cx)[0], // the list may begin with what is known, a board that is drawn on may not
  async load(cx) {
    // an agent's own, by the agent's number: its address is found and taken. One that lives on its own has none, only the page it made
    if (cx.sub[0] === 'own') {
      try { location.replace(cx.href('whiteboards', { sub: (await get(`/whiteboards/own/${Number(cx.sub[1])}`, cx.signal)).whiteboard.id })) }
      catch (err) { if (err.status !== 404) throw err; location.replace(cx.href('canvas', { c: Number(cx.sub[1]) })) }
      return {}
    }
    if (boardSub(cx)[0]) return one.load(cx)
    const d = await get('/whiteboards?closed=1', cx.signal)
    takeBoards(d)
    return d
  },
  view(cx) {
    const open = boardSub(cx)[0]
    if (!open) return cx.data.whiteboards ? list(cx) : ''
    if (!cx.data.whiteboard || open === 'own') return ''
    return beside(cx) === null ? one.view(cx) : html`<div class="wbbs" key="beside"><aside class="ldg dock" data-own aria-label="The talk of this place"></aside>${one.view(cx)}</div>`
  },
  drawn(cx) {
    const room = beside(cx), el = room === null ? null : cx.el.querySelector('.dock')
    if (el) dock(el, room); else undock()
    if (boardSub(cx)[0] && cx.sub[0] !== 'own') one.drawn(cx)
  },
  leave() { undock(); one.leave() },
}
