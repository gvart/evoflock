// The places of the app: a project, a room of several, and each agent. Each is one room of Talk, and what is worked on and
// drawn there belongs to it. `Everything` is all of them together.
//
//   placeOf(room)               {room, kind, project, creature, name, says, who}, or null when that is no place (any more)
//   placeAt(name, sub, room)    which place an address is of: the id of its room, 'all' for Everything, or null
//   inPlace(d, room)            of jobs, projects and automatic jobs those that belong there
//   boardsIn(list, room)        its whiteboards
//   shared()                    the projects that are not over, the newest first
//   talks()                     the rooms of several that are for no project, the newest first
//   viewsOf(room)               what there is to see of it: [{id, name, to, n}], the first is what a press in the menu opens
import { partsOf } from '../pages/work-rows.js'
import { href } from '../routes.js'
import { chat, openRooms, roomName, roomOf, roomWith } from './chat.js'
import { has } from './features.js'
import { byId, house, living, nameOf, stateOf } from './house.js'
import { hereNow } from './parts.js'
import { isPhone } from './ui.js'
import { APP } from './waiting.js'

export const OVER = ['done', 'ended']
const same = (a, b) => String(a) === String(b)
/** The project that a room of several is for: the one that goes on, or the last that was. */
export function projectIn(room) { const l = (house.projects ?? []).filter((p) => !p.alone && same(p.room, room)); return l.find((p) => !OVER.includes(p.state)) ?? l[0] ?? null }
const and = (l) => (l.length < 2 ? l.join('') : `${l.slice(0, -1).join(', ')} and ${l.at(-1)}`)

/** A room keeps only the beginning of a long name of its project; where there is room for it, it is said whole. */
const cut = (r, p) => !!r.name?.endsWith('…') && p.name.startsWith(r.name.slice(0, -1))
export function placeOf(room) {
  // the chat of the app itself has nothing but what waits
  if (room === APP) return { room, kind: 'app', project: null, creature: null, name: 'Evoflock', says: 'What belongs to no agent', who: [] }
  const r = roomOf(room), p = r?.kind === 'one' ? null : projectIn(room)
  if (!r && !p) return null
  if (r?.kind === 'one') {
    const c = byId(r.creature)
    if (!c) return null
    const also = (house.projects ?? []).filter((x) => !x.alone && !OVER.includes(x.state) && x.team.some((w) => same(w.id, c.id))).map((x) => x.name)
    const how = hereNow(c, stateOf(c))
    return { room: r.id, kind: 'agent', project: null, creature: c, name: nameOf(c), says: `${how[0].toUpperCase()}${how.slice(1)}${also.length ? `, also in ${and(also.length > 2 ? [...also.slice(0, 2), `${also.length - 2} more`] : also)}` : ''}`, who: [c.id] }
  }
  const l = r ? r.members.map((m) => ({ id: m.creature, name: m.name })) : p.team
  return { room: r?.id ?? p.room, kind: p ? 'project' : 'room', project: p, creature: null, name: p && (!r || cut(r, p)) ? p.name : roomName(r), says: r?.among ? 'A talk between agents' : l.length > 6 ? `${l.length} of them and you` : and([...l.map((m) => m.name ?? `Agent ${m.id}`), 'you']), who: l.map((m) => m.id) }
}
/** `room`: the room that is open in Talk. One job and one that begins by itself are on their own, and so is a whiteboard in its whole width. */
export function placeAt(name, sub = [], room = null) {
  if (name === 'talk') return room
  if (name === 'work' || name === 'whiteboards') return sub[0] === 'in' ? sub[1] ?? 'all' : name === 'work' || !sub[0] ? 'all' : null
  // on a phone the list of talks is a view of Everything; else the menu leads to it
  if (name === 'boards' || name === 'sent' || (name === 'talks' && isPhone())) return 'all'
  // what one agent does alone is a page further in, with a title of its own
  return name === 'projects' && sub[0] ? (house.projects ?? []).find((p) => same(p.id, sub[0]) && !p.alone)?.room ?? null : null
}

export function inPlace(d, room) {
  const r = roomOf(room), projects = (d.projects?.projects ?? []).filter((p) => same(p.room, room)), ids = new Set(projects.map((p) => p.id))
  const mine = r?.kind === 'one' ? (w) => same(w, r.creature) : () => false
  return { ...d, projects: d.projects && { projects, waiting: d.projects.waiting.filter((w) => ids.has(w.project)) }, jobs: d.jobs.filter((j) => mine((j.run?.who ?? j.who)?.id)), starts: d.starts && d.starts.filter((s) => mine(s.who)) }
}
/** Of a room of several: those it is on as a room, and those where everybody is of it. Of an agent: its own, and those it is on for itself. */
export function boardsIn(list, room) {
  const r = roomOf(room)
  if (r?.kind === 'one') return list.filter((b) => (b.own !== null ? same(b.own, r.creature) : b.room === null && b.members.some((m) => same(m.creature, r.creature))))
  const who = placeOf(room)?.who ?? []
  return list.filter((b) => b.own === null && (same(b.room, room) || (b.room === null && b.members.length > 1 && b.members.every((m) => who.some((w) => same(w, m.creature))))))
}

/** The projects that are not over, the newest first. */
export const shared = () => (house.projects ?? []).filter((p) => !p.alone && !OVER.includes(p.state)).map((p) => ({ key: `p${p.id}`, room: p.room, project: p }))
/** The rooms of several that are for no project: none of them counts as one. */
export function talks() {
  if (!has('talk') || !house.projects) return []
  const used = new Set((house.projects ?? []).filter((p) => !p.alone).map((p) => String(p.room)))
  return openRooms().filter((r) => r.kind === 'room' && !used.has(String(r.id))).sort((a, b) => b.id - a.id).map((r) => ({ key: `r${r.id}`, room: r.id, project: null }))
}

/** What goes on and waits, as the page Work counts it. */
let counted = { of: [], by: new Map() }
/** Asked for the head, the menu and the flask at every drawing, so it is counted again only when something of it is new. */
function busy(room) {
  const of = [house.jobs, house.projects, house.projectWaits, chat.rooms, Math.floor(Date.now() / 60_000)]
  if (of.some((x, i) => x !== counted.of[i])) counted = { of, by: new Map() }
  const k = String(room)
  if (!counted.by.has(k)) counted.by.set(k, count(room))
  return counted.by.get(k)
}
// a project is one thing, however many of its steps wait: as many stand on the page, and the mark of what waits has its own number
const count = (room) => { const all = { jobs: house.jobs, projects: { projects: house.projects ?? [], waiting: house.projectWaits }, starts: null }, p = partsOf(room === 'all' ? all : inPlace(all, room)); return new Set([...p.you, ...p.way].map((r) => (/^p\d/.test(r.group) ? r.group : r.key.replace(/^whole/, 'p')))).size }
export function viewsOf(room) {
  const all = room === 'all', p = all ? null : placeOf(room), boards = (house.boards ?? []), out = []
  if (!all && (!p || p.kind === 'app')) return out
  // a project of a team opens on its Overview, with its board beside it; one without an end keeps its page of work
  const pr = !all && p.project && !p.project.alone && !p.project.endless ? p.project : null
  if (pr) out.push({ id: 'overview', name: !pr.startedAt ? 'Plan' : OVER.includes(pr.state) ? 'Result' : 'Overview', to: href('projects', { sub: pr.id }), n: 0 }, { id: 'board', name: 'Board', to: href('projects', { sub: [pr.id, 'board'] }), n: OVER.includes(pr.state) ? 0 : Math.max(0, pr.of - pr.done) })
  if (!all && has('talk') && roomOf(room)) out.push({ id: 'talk', name: 'Talk', to: href('talk', { sub: room }), n: 0 })
  if (all) out.push({ id: 'work', name: 'Work', to: href('work'), n: busy('all') })
  else if (p.kind === 'agent') out.push({ id: 'work', name: 'Work', to: href('work', { sub: ['in', room] }), n: busy(room) })
  else if (p.project && !pr) out.push({ id: 'work', name: 'Work', to: href('projects', { sub: p.project.id }), n: OVER.includes(p.project.state) ? 0 : Math.max(0, p.project.of - p.project.done) })
  if (all && isPhone() && has('talk') && living().length > 1) out.push({ id: 'talks', name: 'Talks', to: href('talks'), n: talks().length })
  if (has('white')) out.push({ id: 'whiteboards', name: 'Whiteboards', to: href('whiteboards', all ? {} : { sub: ['in', room] }), n: (all ? boards : boardsIn(boards, room)).length })
  if (all && has('talk')) out.push({ id: 'sent', name: 'Files', to: href('sent'), n: 0 })
  // where the agents write to each other
  if (all && has('talk') && living().length > 1) out.push({ id: 'boards', name: 'Without you', to: href('boards'), n: 0 })
  return out
}
/** What a press on an agent opens: its place, or its own page while it has none. */
export function toAgent(id) { const r = chat.loaded && byId(id)?.alive ? roomWith(id) : null; return (r && has('talk') && viewsOf(r.id)[0]?.to) || href('home', { c: id }) }
export const toShared = (s) => viewsOf(s.room)[0]?.to ?? href('projects')
