// Whiteboards: all of them, and one open (#/whiteboards/12, and #/whiteboards/12/t/45 for one thing on it). Agents and the
// person work on them together; each agent also has one of its own.
import { get, patch, post } from '../lib/api.js'
import { creature } from '../lib/creature.js'
import { byId, living, nameOf } from '../lib/house.js'
import { band, empty } from '../lib/parts.js'
import { when } from '../lib/time.js'
import { dialog, icon, say } from '../lib/ui.js'
import { html } from '../lib/view.js'
import * as one from './whiteboard-surface.js'

const fail = (err) => { if (err.status !== 401) say(err.message || 'That did not work.', { bad: true }) }

async function make(cx) {
  const agents = cx.data.agents
  let title = '', about = '', busy = false
  const team = new Set()
  const id = await dialog({ label: 'A new whiteboard', view: (close, draw) => html`<h2 class="dlh">A new whiteboard</h2><p class="dlt">A surface for you and your agents: notes, diagrams, documents, tables and pictures. They work on it while you watch, or while you are away.</p>
<label class="lab wbdl" for="wbnt">What it is called</label><input id="wbnt" class="fd wbdf" maxlength="80" placeholder="The Lighthouse Keeper" value=${title} oninput=${(_e, t) => { title = t.value; draw() }}>
<label class="lab wbdl" for="wbna">What it is for <span class="sm">(the agents read this)</span></label><input id="wbna" class="fd wbdf" maxlength="500" placeholder="A scenario for a 12-minute film" value=${about} oninput=${(_e, t) => { about = t.value }}>
<p class="lab wbdl" id="wbnw">Who works on it with you</p><ul class="wbwho" aria-labelledby="wbnw">${agents.map((a) => html`<li key=${a.id}><label>${creature(byId(a.id) ?? { id: a.id }, 32)}<span>${a.name ?? `Agent ${a.id}`}</span><input type="checkbox" ?checked=${team.has(a.id)} onchange=${(_e, c) => { if (c.checked) team.add(a.id); else team.delete(a.id) }}></label></li>`)}${agents.length ? '' : html`<li class="sm">Nobody lives here yet. You can put agents on it later.</li>`}</ul>
<div class="dlb"><button type="button" class="btn" data-safe onclick=${() => close(null)}>Not now</button><button type="button" class="btn pri" ?disabled=${busy || !title.trim()} onclick=${async () => { busy = true; draw(); try { close((await post('/whiteboards', { title, about, team: [...team] })).whiteboard.id) } catch (err) { fail(err); busy = false; draw() } }}>Make it</button></div>` })
  if (id) cx.go('whiteboards', { sub: id })
}
async function ownOf(cx, c) {
  try { cx.go('whiteboards', { sub: (await get(`/whiteboards/own/${c.id}`)).whiteboard.id }) } catch (err) { fail(err) }
}
const faces = (b) => html`<span class="wbfc">${b.members.slice(0, 6).map((m) => creature(byId(m.creature) ?? { id: m.creature }, 26))}${b.members.length > 6 ? html`<small>+${b.members.length - 6}</small>` : ''}</span>`
/** What lies on it, very small: every thing a patch of its colour. */
function small(b) {
  const l = b.look ?? []
  if (!l.length) return html`<span class="wbcp none" aria-hidden="true">${icon('pen', 30)}</span>`
  const x = Math.min(...l.map((i) => i.x)), y = Math.min(...l.map((i) => i.y)), w = Math.max(...l.map((i) => i.x + i.w)) - x, h = Math.max(...l.map((i) => i.y + i.h)) - y, pad = Math.max(w, h) * 0.06
  return html`<span class="wbcp" aria-hidden="true"><svg viewBox=${`${x - pad} ${y - pad} ${w + 2 * pad} ${h + 2 * pad}`} preserveAspectRatio="xMidYMid meet">${l.map((i) => html`<rect class=${`wbm-${i.kind}${i.color ? ` wbm-${i.color}` : ''}`} x=${i.x} y=${i.y} width=${i.w} height=${i.h} rx=${Math.min(i.w, i.h) * 0.06}></rect>`)}</svg></span>`
}
const card = (cx, b) => html`<li key=${b.id}><a class=${`wbcd${b.closed ? ' cl' : ''}`} href=${cx.href('whiteboards', { sub: b.id })}>${small(b)}<b>${b.title}</b>${b.about ? html`<span class="wbca">${b.about}</span>` : ''}
<span class="wbcm">${b.own !== null ? html`<span class="wbchip">Only ${nameOf(byId(b.own)) || 'it'} and you</span>` : b.members.length ? faces(b) : html`<span class="sm">Only you so far</span>`}<span class="sm">${b.things} thing${b.things === 1 ? '' : 's'} · ${when(b.changedAt)}</span></span>
<span class="wbcs">${b.closed ? html`<span class="wbchip">Closed</span>` : ''}${b.here.length ? html`<span class="wbchip live"><i class="wblive"></i>${b.here.map((h) => h.name).join(', ')} ${b.here.length === 1 ? 'is' : 'are'} working</span>` : ''}${b.waiting ? html`<span class="wbchip warn">${b.waiting} wait${b.waiting === 1 ? 's' : ''} for you</span>` : ''}${b.fresh ? html`<span class="wbchip acc">${b.fresh} new</span>` : ''}</span></a>
${b.own === null ? html`<button type="button" class="wbmo" aria-label=${`More: ${b.title}`} aria-expanded=${String(cx.state.more === b.id)} onclick=${() => cx.set({ more: cx.state.more === b.id ? null : b.id })}>${icon('more', 22, 3)}</button>${cx.state.more === b.id ? html`<button type="button" class="btn wbcl" onclick=${async () => { try { await patch(`/whiteboards/${b.id}`, { closed: !b.closed }); cx.state.more = null; say(b.closed ? 'Open again.' : 'Closed. It is kept, and can be opened again.'); void cx.reload() } catch (err) { fail(err) } }}>${b.closed ? 'Open again' : 'Close it'}</button>` : ''}` : ''}</li>`

function list(cx) {
  const all = cx.data.whiteboards ?? [], shared = all.filter((b) => b.own === null), own = all.filter((b) => b.own !== null), closed = cx.state.closed === true
  const without = living().filter((c) => cx.data.agents.some((a) => a.id === c.id) && !own.some((b) => b.own === c.id))
  return html`${band({ title: 'Whiteboards', line: 'Where you and your agents work things out together: plans, diagrams, documents, pictures.', right: html`<button type="button" class="btn pri" onclick=${() => make(cx)}>New whiteboard</button>` })}
<div class="mainx wbl">
${shared.length ? html`<ul class="wbgr" aria-label="Whiteboards">${shared.map((b) => card(cx, b))}</ul>` : empty(closed ? 'No whiteboard here' : 'No whiteboard yet', 'Make one, put agents on it, and ask them for a plan, a diagram or a draft. You see them work, comment on what they make, and say when it is good.', html`<button type="button" class="btn pri" onclick=${() => make(cx)}>New whiteboard</button>`)}
<label class="wbsh"><input type="checkbox" ?checked=${closed} onchange=${(_e, c) => { cx.state.closed = c.checked; void cx.reload() }}>Show closed ones too</label>
${own.length || without.length ? html`<h2 class="h2">Each agent’s own</h2><p class="sm wbol">A whiteboard only that agent and you see: where it keeps what it works out for itself.</p><ul class="wbgr" aria-label="Each agent’s own whiteboard">${own.map((b) => card(cx, b))}${without.map((c) => html`<li key=${`o${c.id}`}><button type="button" class="wbcd wbnew" onclick=${() => ownOf(cx, c)}>${creature(c, 40)}<b>${nameOf(c)}’s own</b><span class="sm">Nothing on it yet. Open it.</span></button></li>`)}</ul>` : ''}
</div>`
}

export default {
  css: true,
  every: 2500, fresh: (cx) => !!cx.sub[0], // the list may begin with what is known, a board that is drawn on may not
  async load(cx) {
    // an agent's own, by the agent's number: its address is found and taken. One that lives on its own has none, only the page it made
    if (cx.sub[0] === 'own') {
      try { location.replace(cx.href('whiteboards', { sub: (await get(`/whiteboards/own/${Number(cx.sub[1])}`, cx.signal)).whiteboard.id })) }
      catch (err) { if (err.status !== 404) throw err; location.replace(cx.href('canvas', { c: Number(cx.sub[1]) })) }
      return {}
    }
    return cx.sub[0] ? one.load(cx) : get(`/whiteboards${cx.state.closed ? '?closed=1' : ''}`, cx.signal) },
  view(cx) { return cx.sub[0] ? (cx.data.whiteboard && cx.sub[0] !== 'own' ? one.view(cx) : '') : (cx.data.whiteboards ? list(cx) : '') },
  drawn(cx) { if (cx.sub[0] && cx.sub[0] !== 'own') one.drawn(cx) },
  leave() { one.leave() },
}
