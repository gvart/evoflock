// What is offered while you write, over the box of Talk and of the small chat: the commands after "/", after "@" who is in
// the room or, where nobody of that name is, the things that connected extensions find (a pull request, a page: the link is
// written, and becomes its card), and after "#" the tickets of projects. Up and down choose, Enter or Tab takes it, Escape closes it; a mouse presses it.
import { get } from './api.js'
import { commandsLike, draftOf, roomOf } from './chat.js'
import { creature } from './creature.js'
import { ticketsInChats } from './features.js'
import { byId, house, nameOf } from './house.js'
import { hashIn, standsAs, ticketsLike } from './tickets.js'
import { html } from './view.js'

/** Puts words in place of what is marked, so that the browser's own Undo knows of it. */
export function put(t, text, from, to) {
  t.focus({ preventScroll: true })
  if (!document.execCommand('insertText', false, text)) { t.setRangeText(text, t.selectionStart, t.selectionEnd, 'end'); t.dispatchEvent(new Event('input', { bubbles: true })) }
  t.setSelectionRange(from, to)
}

const low = (s) => s.toLocaleLowerCase()
/** {from, to, whole, list: [{key, text, face, says}]}: what would stand in place of the words between `from` and `to`. `whole`:
 *  what stands there is one of them already, so that Enter sends. */
function offered(room) {
  const d = draftOf(room), to = Math.min(d.caret ?? d.text.length, d.text.length), none = { list: [] }
  if (d.shut === d.text) return none
  const c = d.edit ? [] : commandsLike(d.text)
  if (c.length) return c.length === 1 && `/${c[0].word}` === d.text ? none : { from: 0, to: d.text.length, whole: c.some((x) => `/${x.word}` === d.text), list: c.map((x) => ({ key: x.word, text: `/${x.word} `, name: `/${x.word}`, says: x.say })) }
  if (!d.edit && ticketsInChats()) {
    const has = d.text.slice(0, to), q = hashIn(has), l = q === null ? [] : ticketsLike(has, room, house.projects ?? [])
    if (l.length) return { from: to - q.length - 1, to, whole: false, label: 'Tickets to name', cls: ' tkl', list: l.map(({ project: p, step: s }) => ({ key: s.key, text: `${s.key} `, name: s.key, says: html`${s.title}<small>${String(p.room) === String(room) ? '' : `${p.name}, `}${standsAs(p, s).words}</small>` })) }
  }
  const r = roomOf(room), who = r?.kind === 'room' ? namesAt(d.text, to, r.members, 'Everyone here answers') : none
  return who.list.length || d.edit ? who : thingsAt(d.text, to)
}
// What connected extensions find for the letters after "@". The home is asked a moment after the last letter, and not at
// all for a while once it said that no extension offers such things.
const things = new Map()
let asking = null, redraw = null, quietUntil = 0
function thingsLike(q) {
  const k = low(q), had = things.get(k)
  if (had) return had
  if (Date.now() < quietUntil || asking?.k === k) return []
  if (asking) clearTimeout(asking.timer)
  asking = { k, timer: setTimeout(async () => {
    asking = null
    try { const r = await get(`/extension-mentions?q=${encodeURIComponent(q)}`); if (r.none) quietUntil = Date.now() + 5 * 60_000; if (things.size > 60) things.clear(); things.set(k, r.mentions ?? []) } catch { /* then nothing is offered */ return }
    if (things.get(k).length) redraw?.()
  }, 250) }
  return []
}
function thingsAt(text, to) {
  const m = /(?:^|[\s([,])@([^@\s]{2,40})$/u.exec(text.slice(0, to))
  if (!m) return { list: [] }
  return { from: to - m[1].length - 1, to, whole: false, label: 'Things to name', cls: ' tkl', list: thingsLike(m[1]).map((x) => ({ key: x.link, text: `${x.link} `, name: x.kind, says: html`${x.title}<small>${x.name}</small>` })) }
}
/** Who of `members` is meant by the "@..." that ends at `to`; `all`: what "@all" does there, when it does something. */
function namesAt(text, to, members, all = '') {
  const none = { list: [] }, m = /(?:^|[\s([,])@([^@\n]{0,40})$/u.exec(text.slice(0, to))
  if (!m) return none
  const q = low(m[1]), from = to - m[1].length - 1
  const l = [...members.map((x) => ({ id: x.creature, name: x.name || nameOf(byId(x.creature)) || `Agent ${x.creature}` })).map((x) => ({ key: x.id, name: x.name, text: `@${x.name} `, face: byId(x.id) ?? { id: x.id }, says: '' })), ...(all ? [{ key: 'all', name: 'all', text: '@all ', says: all }] : [])]
  const list = l.filter((x) => low(x.name).split(/\s+/).some((_w, i, all) => all.slice(i).join(' ').startsWith(q)))
  const whole = list.some((x) => low(x.name) === q)
  return whole && list.length === 1 ? none : { from, to, whole, list }
}
function take(d, o, x, t) {
  const rest = t.value.slice(o.to)
  d.pick = null
  t.setSelectionRange(o.from, o.to)
  // a blank that stands there already is not put twice
  const text = /^\s/.test(rest) ? x.text.trimEnd() : x.text
  put(t, text, o.from + text.length, o.from + text.length)
}
const atOf = (d, o) => Math.min(d.pick ?? 0, o.list.length - 1)
/** `box(button)`: where the words are written. */
function listed(d, o, box) {
  if (!o.list.length) return ''
  const at = atOf(d, o), names = !o.label && !o.list[0].text.startsWith('/')
  return html`<div class=${`lds${names ? ' nms' : o.cls ?? ''}`} key="lds" role="group" aria-label=${o.label ?? (names ? 'Who is here' : 'What you can ask for')}>${o.list.map((x, i) => html`<button type="button" key=${x.key} class=${i === at ? 'at' : ''} aria-current=${i === at ? 'true' : null} onpointerdown=${(e) => e.preventDefault()} onclick=${(_e, b) => { const t = box(b); if (t) take(d, o, x, t) }}>${names ? html`<i aria-hidden="true">${x.face ? creature(x.face, 24) : '@'}</i>` : ''}<b>${x.name}</b><span>${x.says}</span></button>`)}</div>`
}
function pressed(d, o, e, t, draw) {
  const n = o.list.length, near = () => t.closest('.tcm, .ldc, form')?.querySelector('.lds .at')?.scrollIntoView({ block: 'nearest' })
  if (!n || e.isComposing || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return false
  const at = atOf(d, o)
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { d.pick = (at + (e.key === 'ArrowDown' ? 1 : n - 1)) % n; draw(); requestAnimationFrame(() => requestAnimationFrame(near)) }
  else if (e.key === 'Tab' || (e.key === 'Enter' && (!o.whole || (d.pick ?? null) !== null))) take(d, o, o.list[at], t)
  else if (e.key === 'Escape') { d.shut = d.text; d.pick = null; draw() }
  else return false
  e.preventDefault(); e.stopPropagation()
  return true
}
/** The list for a room's box; '' while there is nothing to offer. */
export const suggestions = (room) => listed(draftOf(room), offered(room), (b) => b.closest('.tcm, .ldc')?.querySelector('textarea'))
/** A key pressed in the box; true when it was for the list. */
export function suggestKey(room, e, t, draw) { if (draw) redraw = draw; const d = draftOf(room); d.caret = t.selectionStart; return pressed(d, offered(room), e, t, draw) }
const boxes = new Map()
/** The same for any other box, such as a comment: {list, input, key} to put over it and on it. `id` is the box's own. */
export function namesIn(id, members, draw, all = '') {
  if (!boxes.has(id)) boxes.set(id, { text: '', caret: 0, pick: null, shut: null })
  const d = boxes.get(id), now = () => (d.shut === d.text ? { list: [] } : namesAt(d.text, d.caret, members, all))
  const see = (t) => { const had = now().list.length; Object.assign(d, { text: t.value, caret: t.selectionStart, pick: null }); if (had || now().list.length) draw() }
  return { list: listed(d, now(), () => document.getElementById(id)), input: (_e, t) => see(t), key: (e, t) => pressed(d, now(), e, t, draw), gone: () => boxes.delete(id) }
}
/** Where one writes, after a letter or a move: the list goes by what stands before it. */
export function suggestAt(room, t, draw = null) {
  const d = draftOf(room), was = d.caret
  if (draw) redraw = draw
  d.caret = t.selectionStart
  if (draw && was !== d.caret && /[@#]/.test(d.text)) { d.pick = null; draw() }
}
