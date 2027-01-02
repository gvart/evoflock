// How it is with the last thing you wrote: a line above the place where you write, in the small chat and on the page Talk.
import { chat, draftOf } from './chat.js'
import { canWake, wakeNow } from './chat-parts.js'
import { byId, hearsAt, house, nameOf } from './house.js'
import { myClock, myTime } from './time.js'
import { html } from './view.js'
import { href } from '../routes.js'

const same = (a, b) => String(a) === String(b), MIN = 60_000
/** What it is doing, by the tool it used last; '' when that says nothing to a person. */
const DOES = [[/^(Bash|bash|BashOutput)$/, 'runs a command'], [/^(Read|Grep|Glob|LS|read|grep|find|ls)$/, 'reads files'], [/^(Write|Edit|MultiEdit|NotebookEdit|write|edit)$/, 'writes a file'], [/^(WebSearch|WebFetch)$/, 'looks something up'], [/^(Agent|Task)$/, 'has temporary helpers at work'], [/browser|playwright/, 'uses its browser']]
const does = (c) => { const d = c.doing, w = d && DOES.find(([re]) => re.test(d.tool))?.[1]; return w ? `${w}${Date.now() - d.at > 2 * MIN ? ` since ${myClock(d.at)}` : ''}` : 'is at work' }
const at = (t, before, else_) => (t > Date.now() + 30_000 ? `${before} ${myTime(t)}` : else_)
/** Why its person's words can't wake it, after its name; '' when nothing holds them. */
export function heldBy(c) {
  const h = c?.holds
  if (!h || c.awake) return ''
  if (h.why === 'busy') return `gets no answer from its model. ${at(h.until, 'It tries again', 'It tries again any moment')}`
  if (h.why === 'signin') return 'is not signed in to its model, so it can’t answer'
  if (h.why === 'model') return 'has no model that works, so it can’t answer'
  return `${{ usage: 'has used up its plan', minutes: 'was awake as long as it may be today', money: 'has used up its money for today' }[h.why]}. ${at(h.until, 'It reads this', 'It reads this as soon as it can')}`
}
/** How it is with a message it has not read yet, after its name. */
export function waitsFor(c, m) {
  if (m.sending === 'lost') return 'did not get this. Please write it again'
  if (c.host && house.hosts.find((h) => h.id === c.host)?.status === 'unreachable') return 'can’t be reached: its computer gives no answer'
  if (m.sending === 'waits' && Date.now() - m.at > 5000) return 'has a very busy computer. Your message is kept, and gets there by itself'
  if (c.awake) return c.longSleep ? 'is in its long sleep and reads it right after' : `${does(c)} and gets it at its next step`
  if (c.reach?.why === 'task' && !c.paused) return 'comes only for a task, and reads it then'
  const later = hearsAt(c)
  if (c.paused) return `is on pause and reads it ${later || 'when you let it go on'}`
  if (c.reach?.why === 'stopped') return 'can’t read it: its program does not run'
  if (c.reach?.why === 'alone') return `lives on its own and reads it ${later || 'when it likes'}`
  if (heldBy(c)) return heldBy(c)
  if (c.reach && !c.reach.now) return `is asleep and reads it ${later || 'when it wakes'}`
  return Date.now() - m.at < 1.5 * MIN ? 'wakes up for it' : 'is still waking up'
}
const yours = (m) => m.kind === 'said' && m.creature === null && !m.gone
/** The last thing you said in a room, as long as nobody has answered it; what is aside or older does not count. */
export function lastOfYours(room) {
  const l = chat.words.get(room.id) ?? [], i = l.findLastIndex(yours)
  return i < 0 || (room.kind === 'one' && l.slice(i + 1).some((m) => m.kind === 'said' && m.creature !== null)) ? null : l[i]
}
const listed = (ids) => { const l = ids.map((id) => nameOf(byId(id))); return l.length > 1 ? `${l.slice(0, -1).join(', ')} and ${l.at(-1)}` : l[0] }
/** In a room: whom agents asked about what you wrote last, and what stands still until then. */
function asking(room) {
  const l = chat.words.get(room.id) ?? []
  return (room.asked ?? []).flatMap((was) => {
    const c = byId(was.by), m = l.find((x) => x.id === was.word)
    // the words are asked for more often than the rooms: an answer that stands there already counts
    const came = l.filter((x) => x.id > was.word && x.kind === 'said' && x.to?.some((id) => same(id, was.by)) && was.open.some((id) => same(id, x.creature)))
    const open = was.open.filter((id) => !came.some((x) => same(x.creature, id))), a = { ...was, open, answered: open.length ? null : Math.max(was.answered ?? 0, ...came.map((x) => x.at)) }
    if (!c?.alive) return []
    // who was asked and has not begun to read: why not
    const slow = a.late ? [] : a.open.map(byId).filter((x) => x?.alive && m && !m.readBy.some((r) => same(r, x.id))).map((x) => ({ c: x, t: waitsFor(x, m) }))
    if (a.hands) return slow
    if (a.open.length) return [{ c, t: a.late ? `waited in vain for ${listed(a.open)} and answers without ${a.open.length > 1 ? 'them' : 'it'}` : `asked ${listed(a.who)} at ${myClock(a.at)} and waits for ${a.open.length === a.who.length ? (a.who.length > 1 ? 'their answers' : 'the answer') : listed(a.open)}` }, ...slow]
    return l.some((x) => x.kind === 'said' && same(x.creature, a.by) && x.at > a.answered) ? [] : [{ c, t: `has ${a.who.length > 1 ? 'the answers' : 'the answer'} of ${listed(a.who)} and ${c.awake ? 'is at work' : c.paused ? 'is on pause' : heldBy(c) || `wakes up for ${a.who.length > 1 ? 'them' : 'it'}`}` }]
  })
}
function lines(room) {
  const m = lastOfYours(room), l = chat.words.get(room.id)
  if (!l) return []
  const who = (room.kind === 'one' ? [{ creature: room.creature }] : room.members.filter((x) => x.hears !== false && (!m?.only || same(x.creature, m.only.creature)) && (!m?.to || m.to.some((id) => same(id, x.creature))))).map((x) => byId(x.creature)).filter((c) => c?.alive)
  // what holds one back is said before you write, too
  const held = (c) => (heldBy(c) ? [{ c, t: heldBy(c) }] : [])
  if (!m) return who.length > 3 ? [] : who.flatMap(held)
  const read = (c) => m.readBy.some((r) => same(r, c.id)), spoke = (c) => m.faces.some((f) => f.who.some((w) => same(w, c.id))) || l.some((x) => x.id > m.id && x.kind === 'said' && same(x.creature, c.id))
  const open = who.filter((c) => !spoke(c)), unread = open.filter((c) => !read(c))
  if (room.kind === 'one') return open.map((c) => (read(c) ? { c, t: c.awake ? 'has read it and is still awake' : 'has read it and rests again' } : { c, t: waitsFor(c, m), wake: canWake(c) && !heldBy(c) && !m.sending, lost: m.sending === 'lost' }))
  if (who.length > 3) return [...(unread.length ? [{ all: `${who.length - unread.length} of ${who.length} have read it` }] : []), ...asking(room)]
  return [...unread.map((c) => ({ c, t: waitsFor(c, m) })), ...asking(room)]
}
const calm = (c, lost) => (lost ? 'need' : c?.awake ? 'on' : ['signin', 'model'].includes(c?.holds?.why) || c?.reach?.why === 'stopped' ? 'need' : '')
/** The line itself; '' when there is nothing to say. `wake`: with a button to wake it, where there is none elsewhere. */
export function chatState(room, { wake = false } = {}) {
  const l = room.closed ? [] : lines(room)
  const out = draftOf(room.id).out
  return html`${out ? html`<div class="cgo" key="cgo" role="status"><p>${out.text || out.files.map((f) => f.name).join(', ')}</p><small><i></i>Goes out</small></div>` : ''}<div class="cst" key="cst" role="status">${l.map((x) => html`<p key=${x.c ? `${x.c.id} ${x.t}` : 'all'}><i class=${calm(x.c, x.lost)}></i><span>${x.all ?? `${nameOf(x.c)} ${x.t}`}.${wake && x.wake ? html` <button type="button" class="tx" onclick=${() => wakeNow(x.c)}>Wake it now</button>` : ''}${['signin', 'model'].includes(x.c?.holds?.why) && !x.c.awake ? html` <a class="tx" href=${href('models')}>Models</a>` : ''}</span></p>`)}</div>`
}
