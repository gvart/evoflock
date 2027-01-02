// All projects (#/projects), and as a page of their own the rooms of several that are for none (#/talks, talks.js): what the
// menu shows the newest of. On a phone the projects are a tab.
import { chat, roomOf } from '../lib/chat.js'
import { has } from '../lib/features.js'
import { agentTalks, saveAgentTalks } from '../lib/features.js'
import { byId, living, nameOf } from '../lib/house.js'
import { creature } from '../lib/creature.js'
import { empty } from '../lib/parts.js'
import { crowd } from '../lib/place-head.js'
import { OVER, placeOf, shared, talks, toShared } from '../lib/places.js'
import { when } from '../lib/time.js'
import { did } from '../lib/ui.js'
import { html } from '../lib/view.js'
import { allWaiting, entriesIn, mark } from '../lib/waiting.js'
import { farSays, rests, stepNow } from '../lib/work-card.js'
import { lastSaid, openRoom } from './talk-parts.js'

const says = (p) => (p.state === 'done' ? `Done ${when(p.endedAt)}` : p.state === 'ended' ? `Ended ${when(p.endedAt)}` : p.state === 'planning' ? (p.endless ? 'It looks what to try first' : 'The plan is being made') : p.state === 'planned' ? `${p.endless ? 'The list' : 'The plan'} waits for your yes` : p.state === 'paused' ? (p.endless ? rests(p) : 'On pause') : `${farSays(p)}${p.endless ? '' : ' done'}${stepNow(p) ? `, now: ${stepNow(p).title}` : ''}`)
/** One that an agent does alone has no room of its own: it is talked about in the chat of that agent. */
function single(cx, p) {
  const who = byId(p.team[0]?.id), w = allWaiting().map((x) => x.e).filter((e) => e.items.some((i) => String(i.wait?.project?.id) === String(p.id)))
  return html`<li key=${`p${p.id}`}><a href=${cx.href('projects', { sub: p.id })}><span class="pjf">${who ? creature(who, 32) : ''}</span><span><b class="el">${p.name}</b><span class="sm el">${who ? `${nameOf(who)} alone, ` : ''}${low(says(p))}</span></span>${w.length ? mark(w) : ''}</a></li>`
}
const low = (t) => t.charAt(0).toLowerCase() + t.slice(1)
function row(cx, x) {
  if (x.project?.alone) return single(cx, x.project)
  const p = placeOf(x.room), w = has('talk') ? entriesIn(x.room) : [], r = roomOf(x.room), name = p?.name ?? x.project?.name ?? 'A room'
  return html`<li key=${x.key}><a href=${x.to ?? toShared(x)}><span class="pjf">${p ? crowd(p, 32) : ''}</span><span><b class="el">${name}</b><span class="sm el">${x.project ? says(x.project) : (r && lastSaid(r) && `${r.among ? 'Between agents, ' : ''}${lastSaid(r)}`) || p?.says || ''}</span></span>${!x.project && r?.last?.kind === 'said' ? html`<span class="sm">${when(r.last.at)}</span>` : ''}${w.length ? mark(w) : has('talk') && r?.unread ? html`<span class="pnn">${r.unread}<span class="vh"> new</span></span>` : ''}</a></li>`
}
export function listOf(cx, all) {
  const going = shared(), alone = all.filter((p) => p.alone && !OVER.includes(p.state)).map((p) => ({ key: `p${p.id}`, project: p })), over = all.filter((p) => OVER.includes(p.state)).map((p) => ({ key: `p${p.id}`, room: p.room, project: p, to: cx.href('projects', { sub: p.id }) }))
  const fresh = has('team') ? html`<a class="btn pri" href=${cx.href('work', { sub: ['new', 'team'] })}>New project</a>` : ''
  const part = (name, l_) => (l_.length ? html`<section><h2>${name}</h2><ul class="pjr">${l_.map((x) => row(cx, x))}</ul></section>` : '')
  return html`<div class="mainx pjl"><header class="pjh"><h1>Projects</h1>${fresh}</header>${going.length || alone.length || over.length ? html`${part('Going on', going)}${part('By one agent', alone)}${part('Over', over)}` : empty('No project yet', 'Something too large for one: several agents share the work. You see the plan before anything starts, and everything about it stands in one place.', fresh)}</div>`
}
/** The rooms of several that are for no project. How many talks between agents are left out is said, with the way to see them. */
export function talksOf(cx) {
  const at = (x) => roomOf(x.room)?.last?.at ?? 0, l = talks().sort((a, b) => at(b) - at(a)), room = living().length > 1 ? html`<button type="button" class="btn pri" onclick=${() => void openRoom(cx)}>Open a room</button>` : '', n = agentTalks() ? 0 : chat.rooms.filter((r) => r.among && !r.closed).length
  return html`<div class="mainx pjl"><header class="pjh"><h1>Talks</h1>${l.length ? room : ''}</header>${l.length ? html`<ul class="pjr">${l.map((x) => row(cx, x))}</ul>` : empty('No room yet', 'A talk with several agents at once. A talk with one of them opens by its name, under Agents.', room)}${n ? html`<p class="sm">${n === 1 ? 'One talk between agents is' : `${n} talks between agents are`} hidden. <button type="button" class="tx" onclick=${() => void did(() => saveAgentTalks(true), 'Talks between agents are shown.')}>Show ${n === 1 ? 'it' : 'them'}</button></p>` : ''}</div>`
}
