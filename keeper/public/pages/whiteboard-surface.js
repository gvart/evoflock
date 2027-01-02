// One whiteboard, open: an endless surface to move over and zoom, with what the agents and the person put on it. What
// somebody else changes shows by itself. Everything on it can be reached by keyboard: Tab to a thing, arrows move it,
// Enter opens its words, Delete takes it away.
import { del, get, of, patch, post, put } from '../lib/api.js'
import { colourOf, creature } from '../lib/creature.js'
import { byId, nameOf } from '../lib/house.js'
import { inline } from '../lib/rich.js'
import { namesIn } from '../lib/suggest.js'
import { ago, when } from '../lib/time.js'
import { ask, icon, isPhone, say } from '../lib/ui.js'
import { html, still as calm } from '../lib/view.js'
import { closes, load as frameIn } from './canvas-live.js'
import { FENCE, LEVELS, archive, askChanges, boardSub, placeSub, canGo, dots, earlier, leaving, moreOf, names, openDoc, people, share, tableOf, versionsOf, who, writeIn } from './whiteboard-parts.js'

export const COLOURS = ['yellow', 'pink', 'green', 'blue', 'orange', 'violet', 'grey']
const MIN_Z = 0.1, MAX_Z = 3
const pic = (d, size = 21) => html`<svg class="ic" width=${size} height=${size} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d=${d}/></svg>`
const TOOLS = [
  { id: 'move', name: 'Move and choose', key: 'v', d: 'M5 3l14 9-6 1.500 4 6-2.500 1.500-4-6L5 19z' },
  { id: 'note', name: 'Note', key: 'n', d: 'M5 4h14v10l-5 6H5zM14 20v-6h5' },
  { id: 'text', name: 'Text', key: 't', d: 'M5 6V4h14v2M12 4v16M9 20h6' },
  { id: 'shape', name: 'Shape', key: 's', d: 'M3.500 3.500h10v10h-10zM10 15.500a5.500 5.500 0 1 0 0-.01' },
  { id: 'line', name: 'Arrow from one thing to another', key: 'a', d: 'M5 19L19 5M10 5h9v9' },
  { id: 'section', name: 'Section', key: 'f', d: 'M4 8h16v12H4zM4 4h7' },
  { id: 'doc', name: 'Document', key: 'd', d: 'M6 3h9l4 4v14H6zM14 3v5h5M9 13h7M9 17h7' },
  { id: 'table', name: 'Table', key: 'b', d: 'M4 5h16v14H4zM4 10h16M4 15h16M10 5v14' },
  { id: 'picture', name: 'Picture', key: 'p', d: 'M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4M15 9.500a1 1 0 1 0 .01 0' },
  { id: 'comment', name: 'Comment', key: 'c', d: 'M12 3a8 8 0 0 1 8 8 8 8 0 0 1-8 8H4v-8a8 8 0 0 1 8-8z' },
]
const NAMES = { note: 'Note', text: 'Text', shape: 'Shape', line: 'Arrow', picture: 'Picture', doc: 'Document', section: 'Section', table: 'Table', page: 'Its own page', app: 'App' }

/** What is only on this screen: where the person looks, what is chosen, what is being dragged. */
const fresh = () => ({ id: null, x: 0, y: 0, z: 1, fitted: false, tool: 'move', sel: null, /* several at once; they count while `sel` is one of them */ many: [], /* chosen by touch: each press is one more or one less */ several: false, at: null, edit: null, drag: null, talk: null, settled: false, draft: null, changes: false, from: null, was: null, ptr: new Map(), sent: 0, cursor: undefined, placing: null, past: [], ahead: [], asking: '', askAbout: null, more: false, w: 0, h: 0, run: new Map() })
let S = fresh()
const board = (cx) => cx.data?.whiteboard
const items = (cx) => S.was?.items ?? board(cx)?.items ?? []
/** An archived one is only looked at, like an earlier state. */
const still = (cx) => S.was !== null || board(cx)?.closed === true
const itemOf = (cx, id) => items(cx).find((i) => i.id === id)
const face = (by, w = 24) => (by.creature === null ? html`<span class="wbyou" style=${`width:${w}px;height:${w}px`} aria-hidden="true">${icon('people', Math.round(w * 0.7))}</span>` : creature(byId(by.creature) ?? { id: by.creature }, w))
const tint = (by) => (by.creature === null ? 'var(--acc)' : colourOf(byId(by.creature) ?? { id: by.creature }))

const toOne = (cx, id) => cx.href('whiteboards', { sub: [...placeSub(cx) === null ? [] : ['in', placeSub(cx)], id] })
const toAll = (cx) => cx.href('whiteboards', placeSub(cx) === null ? {} : { sub: ['in', placeSub(cx)] })
export async function load(cx) {
  const id = Number(boardSub(cx)[0])
  if (leaving.has(id) && cx.data?.whiteboard?.id === id) return cx.data
  if (S.id !== id) { S = fresh(); S.id = id }
  const r = await get(`/whiteboards/${id}${S.cursor === undefined ? '' : `?cursor=${S.cursor}`}`, cx.signal)
  if (late.get(id)?.size) setTimeout(() => void sendLate(cx, id))
  if (r.same) return cx.data
  S.cursor = r.whiteboard.cursor
  for (const [item, l] of late.get(id) ?? []) { const i = r.whiteboard.items.find((x) => x.id === item); if (i) { l.meanwhile = Object.keys(l.was).some((k) => !alike(valueOf(i, k), l.was[k])); if (!l.meanwhile) lay(i, l.now) } }
  // what is being dragged or typed stays as the person has it
  if (S.drag?.moved && cx.data?.whiteboard) for (const i of r.whiteboard.items) { const mine = S.drag.ids?.includes(i.id) && itemOf(cx, i.id); if (mine) Object.assign(i, { x: mine.x, y: mine.y, w: mine.w, h: mine.h }) }
  // so does what they write in when somebody takes it away: the words are not gone with it
  if (S.edit !== null && !r.whiteboard.items.some((i) => i.id === S.edit)) { const i = cx.data?.whiteboard?.id === id && itemOf(cx, S.edit); if (i) { r.whiteboard.items.push(i); S.ghost = true } }
  return r
}
// ---- what was moved or written while the home could not be reached: it stays as the person left it, and goes out once the home answers
/** By whiteboard and by thing: how it was for the home, and how it is to be. Only in this window. */
const late = new Map()
const PLACE = ['x', 'y', 'w', 'h'], valueOf = (i, k) => (PLACE.includes(k) ? i[k] : i.data[k])
const alike = (a, b) => JSON.stringify(a || null) === JSON.stringify(b || null)
const lay = (i, now) => { for (const [k, v] of Object.entries(now)) if (PLACE.includes(k)) i[k] = v; else i.data[k] = v }
/** What of a change is words or a choice, not a place: only there can somebody be written over. */
const inIt = (o) => { const l = Object.entries(o ?? {}).filter(([k]) => !PLACE.includes(k)); return l.length ? Object.fromEntries(l) : undefined }
/** Writes one change. When somebody else wrote there meanwhile, theirs stays and words of the person lie beside it: then the number of that note. */
async function write(board, { id, was, now }, i) {
  if (!inIt(now)) { await patch(`/whiteboards/${board}/items/${id}`, now); return null }
  try { await (now.text || now.title ? writeIn(board, id, now, inIt(was)) : patch(`/whiteboards/${board}/items/${id}`, { ...now, saw: inIt(was) })); return null } catch (err) {
    if (!err.body?.meanwhile || !now.text || !i) throw err
    const r = await post(`/whiteboards/${board}/items`, { kind: 'note', text: now.text, x: i.x + i.w + 30, y: i.y })
    say(`${err.message} Your words lie beside it.`)
    return r.item.id
  }
}
/** The home gave no answer at all, or what stands before it says that it is away. */
const noAnswer = (err) => !err.status || [502, 503, 504].includes(err.status)
function keepLate(board, { id, was = {}, now }) {
  const all = late.get(board) ?? new Map(), had = all.get(id)
  all.set(id, { was: { ...was, ...had?.was }, now: { ...had?.now, ...now }, meanwhile: false }); late.set(board, all)
}
/** It reached the home after all, or something newer did. */
function notLate(board, id, now) {
  const all = late.get(board), l = all?.get(id); if (!l) return
  for (const [k, v] of Object.entries(now)) if (!sending || alike(l.now[k], v)) { delete l.now[k]; delete l.was[k] }
  if (!Object.keys(l.now).length) all.delete(id)
}
let sending = false
async function sendLate(cx, board) {
  const all = late.get(board); if (sending || !all?.size || S.id !== board) return
  sending = true
  let lost = 0, beside = 0
  try {
    for (const [id, l] of [...all]) {
      const now = { ...l.now }, i = itemOf(cx, id), words = now.text
      try {
        // somebody else changed it meanwhile: theirs stays, and words of the person are put beside it
        if (l.meanwhile && i && words) { await post(`/whiteboards/${board}/items`, { kind: 'note', text: words, x: i.x + i.w + 30, y: i.y }); beside++ } else if (l.meanwhile) lost++
        else if (await write(board, { id, was: l.was, now }, i) !== null) beside++
      } catch (err) { if (noAnswer(err) || err.status === 401) return; lost++ }
      notLate(board, id, now)
    }
    say(lost ? 'Evoflock is back. Something you changed had been changed or taken away meanwhile, so it stays as it is now.' : beside ? 'Evoflock is back. Somebody changed a note you wrote in, so your words lie beside it.' : 'Evoflock is back, and what you changed is saved.', { bad: lost > 0 })
  } finally { sending = false }
  if (S.id === board) await again(cx)
}
const again = async (cx) => { S.cursor = undefined; await cx.reload() }
/** Does something on the server, says so when it fails, and shows how it is then. */
let doing = null
async function go(cx, fn) {
  let over; const mine = doing = new Promise((done) => { over = done })
  // whoever asked for it notes it for Undo right after this
  try { return await went(cx, fn) } finally { setTimeout(() => { if (doing === mine) doing = null; over() }) }
}
async function went(cx, fn) {
  try { const r = await fn(); await again(cx); return r ?? true } catch (err) { if (err.status !== 401) say(err.message || 'That did not work.', { bad: true }); await again(cx); return null }
}

// ---- where things are
const surf = (cx) => cx.el.querySelector('.wbs')
const toWorld = (cx, e) => { const r = surf(cx).getBoundingClientRect(); return { x: (e.clientX - r.left - S.x) / S.z, y: (e.clientY - r.top - S.y) / S.z } }
const bounds = (list) => {
  const l = list.filter((i) => i.kind !== 'line')
  if (!l.length) return { x: 0, y: 0, w: 1200, h: 700 }
  const x = Math.min(...l.map((i) => i.x)), y = Math.min(...l.map((i) => i.y))
  return { x, y, w: Math.max(...l.map((i) => i.x + i.w)) - x, h: Math.max(...l.map((i) => i.y + i.h)) - y }
}
function fit(cx, list = items(cx)) {
  const el = surf(cx); if (!el) return
  const b = bounds(list), pad = isPhone() ? 24 : 90, W = el.clientWidth, H = el.clientHeight
  S.z = Math.max(MIN_Z, Math.min(1, (W - pad * 2) / b.w, (H - pad * 2 - 40) / b.h))
  S.x = (W - b.w * S.z) / 2 - b.x * S.z; S.y = (H - b.h * S.z) / 2 - b.y * S.z + 10
}
const READABLE = 0.4 // smaller than this, the words on a note can't be read
/** How it opens. In a small window all of it at once is too small to read: what waits for the person comes first, or else the
 *  beginning. */
function first(cx) {
  fit(cx)
  const el = surf(cx)
  if (!el || !isPhone() || S.z >= READABLE) return
  if (nextWaiting(cx, true)) return
  const b = bounds(items(cx))
  S.z = READABLE; S.x = 16 - b.x * S.z; S.y = 130 - b.y * S.z
}
function zoom(cx, to, at) {
  const el = surf(cx), z = Math.max(MIN_Z, Math.min(MAX_Z, to)), px = at?.x ?? el.clientWidth / 2, py = at?.y ?? el.clientHeight / 2
  S.x = px - (px - S.x) * (z / S.z); S.y = py - (py - S.y) * (z / S.z); S.z = z
  // under the fingers or the wheel more of it comes at once
  if (at) { shift(cx); restSoon(cx) } else cx.draw()
}
/** Where an arrow leaves the edge of a thing, towards a point. */
const edge = (i, tx, ty) => {
  const cx_ = i.x + i.w / 2, cy = i.y + i.h / 2, dx = tx - cx_, dy = ty - cy
  if (!dx && !dy) return { x: cx_, y: cy }
  const k = 1 / Math.max(Math.abs(dx) / (i.w / 2 + 6), Math.abs(dy) / (i.h / 2 + 6))
  return { x: cx_ + dx * k, y: cy + dy * k }
}
const path = (a, b) => {
  const p = edge(a, b.x + b.w / 2, b.y + b.h / 2), q = edge(b, a.x + a.w / 2, a.y + a.h / 2)
  return { d: `M${p.x.toFixed(1)} ${p.y.toFixed(1)}L${q.x.toFixed(1)} ${q.y.toFixed(1)}`, mx: (p.x + q.x) / 2, my: (p.y + q.y) / 2 }
}
const inside = (s, i) => i.kind !== 'section' && i.kind !== 'line' && i.x >= s.x && i.y >= s.y && i.x + i.w <= s.x + s.w && i.y + i.h <= s.y + s.h

// ---- what is chosen: one, or several with Shift
const chosen = (cx) => (S.sel === null ? [] : S.many.length > 1 && S.many.includes(S.sel) ? S.many.map((id) => itemOf(cx, id)).filter(Boolean) : [itemOf(cx, S.sel)].filter(Boolean))
const choose = (ids) => { S.many = ids.length > 1 ? ids : []; S.sel = ids[0] ?? null }
/** What moves with them: sections first, since the home takes what lies in one along, and then each of them where it belongs. */
const withInside = (cx, list) => {
  const l = list.filter((i) => i.kind !== 'line').sort((a, b) => (b.kind === 'section') - (a.kind === 'section'))
  return [...new Set([...l, ...l.filter((i) => i.kind === 'section').flatMap((s) => items(cx).filter((o) => inside(s, o)))])]
}

// ---- what the person does
const SIZE = { note: [180, 180], text: [360, 60], shape: [250, 90], doc: [560, 590], section: [860, 660], table: [640, 360], picture: [320, 240] }
async function putAt(cx, kind, p, more = {}) {
  const [w, h] = SIZE[kind], first = { note: { text: 'New note' }, text: { text: 'Text' }, shape: { text: '' }, section: { title: 'New section' }, doc: { title: 'New document', text: '' }, table: { title: '', cols: ['', ''], rows: [['', ''], ['', '']] } }[kind]
  // one press puts one thing; what is typed before the home has answered is kept for it, and is no tool's key
  S.tool = 'move'; const typed = S.placing = { text: '', end: false }
  const r = await go(cx, () => post(`/whiteboards/${S.id}/items`, { kind, x: Math.round(p.x - w / 2), y: Math.round(p.y - h / 2), ...first, ...more }))
  if (r?.item) { did(cx, { put: r.item.id }); S.sel = r.item.id; if (['note', 'text', 'shape', 'section'].includes(kind)) S.edit = r.item.id; if (kind === 'doc') void openDoc(cx, S.id, r.item, () => again(cx), true); if (kind === 'table') void tableOf(cx, S.id, r.item, () => again(cx)) }
  cx.draw()
  if (S.edit) focusEdit(cx, typed); else if (S.placing === typed) S.placing = null
}
const focusEdit = (cx, typed = null) => { const i = itemOf(cx, S.edit); S.began = i && { id: i.id, text: i.data[i.kind === 'section' ? 'title' : 'text'] ?? '' }; focusSoon(cx, typed) }
/** At once where the words are drawn already: a key pressed before the focus is there is lost, and Delete would take the note away. */
const focusSoon = (cx, typed) => { if (cx.el.querySelector('.wbed')) focusWords(cx, typed); else requestAnimationFrame(() => focusWords(cx, typed)) }
const focusWords = (cx, typed) => {
  const t = cx.el.querySelector('.wbed')
  if (S.placing === typed) S.placing = null
  if (!t) return
  t.focus()
  if (typed?.text) { t.value = typed.text; t.setSelectionRange(t.value.length, t.value.length) } else t.select()
  if (typed?.end) void endEdit(cx, true)
}
// ---- undo: what the person did here since they opened it, the newest last. What agents did is theirs; "As it was" has it
const KEPT = 100
function did(cx, step) { S.past.push(step); if (S.past.length > KEPT) S.past.shift(); S.ahead = []; cx.draw() }
let turning = false
/** Takes the last thing back, or does it again. What somebody else wrote since is never written over. */
async function turn(cx, ahead = false) {
  // what was done just now and is on its way to the home is the first to be taken back
  while (doing && S.edit === null) await doing
  if (turning || still(cx) || S.edit !== null || S.placing) return
  const step = (ahead ? S.ahead : S.past).pop(); if (!step) return
  turning = true
  const at = `/whiteboards/${S.id}/items/`, all = step.all ?? [step], sets = all.filter((x) => x.id !== undefined), from = (x) => (ahead ? x.was : x.now), to = (x) => (ahead ? x.now : x.was)
  try {
    if (sets.length) {
      await again(cx)
      for (const x of sets) {
        const i = itemOf(cx, x.id)
        if (!i) throw new Error('It is no longer on this whiteboard.')
        if (Object.keys(from(x)).some((k) => ((k in i ? i[k] : i.data[k]) || null) !== (from(x)[k] || null))) throw new Error('Somebody changed it since, so it stays as it is.')
      }
      for (const x of sets) await patch(`${at}${x.id}`, inIt(to(x)) ? { ...to(x), saw: inIt(from(x)) } : to(x))
      choose(sets.map((x) => x.id))
    } else {
      // arrows come after what they join, and go before it
      const here = []
      for (const x of ahead ? all : all.toReversed()) { const away = (x.put !== undefined) !== ahead, id = x.put ?? x.gone; await (away ? del(`${at}${id}`) : post(`${at}${id}/back`)); if (!away) here.push(id) }
      choose(here)
    }
    ;(ahead ? S.past : S.ahead).push(step)
  } catch (err) {
    // what could not be taken back for want of an answer can be once there is one
    if (err.status === 0) (ahead ? S.ahead : S.past).push(step)
    if (err.status !== 401) say(err.message || 'That did not work.', { bad: true })
  } finally { turning = false }
  await again(cx); cx.draw()
}
async function sendPicture(cx, file, p) {
  try {
    const r = await fetch(`/api/chat/files?name=${encodeURIComponent(file.name)}`, { method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body: file })
    const v = await r.json(); if (!r.ok) throw new Error(v.error || 'The picture could not be sent.')
    await putAt(cx, 'picture', p, { file: v.file.id })
  } catch (err) { say(err.message, { bad: true }) }
}
function pickPicture(cx, p) {
  const f = document.createElement('input'); f.type = 'file'; f.accept = 'image/*'
  f.addEventListener('change', () => { if (f.files[0]) void sendPicture(cx, f.files[0], p) })
  f.click(); S.tool = 'move'; cx.draw()
}
const remove = (cx, list) => {
  const ids = list.map((i) => i.id), step = { all: [] }
  S.sel = null; clearTimeout(S.keyT)
  // an arrow goes with the thing it was on
  return go(cx, async () => { for (const id of ids) try { await del(`/whiteboards/${S.id}/items/${id}`); step.all.push({ gone: id }) } catch (err) { if (err.status !== 404) throw err } }).then(() => {
    if (!step.all.length) return
    did(cx, step)
    say(`${list.length > 1 ? `${step.all.length} things` : NAMES[list[0].kind] ?? 'It'} taken away.`, { undo: async () => { if (S.past.at(-1) === step) return turn(cx); for (const x of step.all.toReversed()) await post(`/whiteboards/${board(cx).id}/items/${x.gone}/back`); S.past = S.past.filter((x) => x !== step); await again(cx) } })
  })
}
/** `was`: how it was before, for Undo. */
async function saveAll(cx, steps) {
  const board = S.id, kept = []; let away = false
  const ok = await go(cx, async () => {
    for (const x of steps) try { const beside = await write(board, x, itemOf(cx, x.id)); kept.push(beside === null ? x : { put: beside }); notLate(board, x.id, x.now) } catch (err) { if (!noAnswer(err)) throw err; away = true; keepLate(board, x); kept.push(x) }
    if (away) say('Evoflock can’t be reached. What you change stays here, and is saved once it answers.', { bad: true })
  })
  if (ok && steps.every((x) => x.was)) did(cx, kept.length > 1 ? { all: kept } : kept[0])
  return ok
}
const save = (cx, id, body, was) => saveAll(cx, [{ id, was, now: body }])
// ---- copies and what is brought: here, and on another whiteboard
const COPY = { note: ['text', 'color'], text: ['text', 'size'], shape: ['text', 'shape', 'color'], section: ['title'], doc: ['title', 'text'], table: ['title', 'cols', 'rows'], picture: ['file', 'name', 'caption'] }
/** What can be made again from them: with what lies in a chosen section, and the arrows between them. */
function copied(cx, list) {
  const l = withInside(cx, list).filter((i) => COPY[i.kind]), ids = new Set(l.map((i) => i.id)), only = (d, k) => Object.fromEntries(k.filter((x) => d[x] !== undefined).map((x) => [x, d[x]]))
  return { things: l.map((i) => ({ id: i.id, kind: i.kind, x: i.x, y: i.y, w: i.w, h: i.h, data: only(i.data, COPY[i.kind]) })),
    lines: items(cx).filter((i) => i.kind === 'line' && ids.has(i.data.from) && ids.has(i.data.to)).map((i) => only(i.data, ['from', 'to', 'label', 'dashed'])) }
}
async function putCopies(cx, c, dx, dy) {
  if (!c.things.length) return say('That can’t be copied.', { bad: true })
  const at = `/whiteboards/${S.id}/items`, now = new Map(), all = []
  await go(cx, async () => {
    for (const { id, kind, x, y, w, h, data } of c.things) { const { item } = await post(at, { kind, x: Math.round(x + dx), y: Math.round(y + dy), w, h, ...data }); now.set(id, item.id); all.push({ put: item.id }) }
    for (const l of c.lines) all.push({ put: (await post(at, { kind: 'line', ...l, from: now.get(l.from), to: now.get(l.to) })).item.id })
  })
  if (!all.length) return
  choose([...now.values()]); did(cx, { all }); surf(cx)?.focus()
}
/** Beside them where that is free, or else a little lower. */
function again_(cx, list) {
  const c = copied(cx, list), b = bounds(c.things), dx = Math.round(b.w + 40), x = b.x + dx, free = !items(cx).some((i) => i.kind !== 'line' && i.kind !== 'section' && i.x < x + b.w && i.x + i.w > x && i.y < b.y + b.h && i.y + i.h > b.y)
  return putCopies(cx, c, free ? dx : 30, free ? 0 : 30)
}
const THINGS = 'application/x-evoflock-things', NOTE = 400
const elsewhere = (e) => e.target.closest?.('input, textarea, select, dialog, [role=dialog], [contenteditable]') || document.querySelector('dialog[open]')
/** Ctrl C and Ctrl X: the things for a whiteboard, and their words for everywhere else. */
function onCopy(cx, e) {
  const list = chosen(cx)
  if (!list.length || S.was || S.edit !== null || elsewhere(e) || String(getSelection())) return
  const c = copied(cx, list); if (!c.things.length) return
  e.preventDefault()
  e.clipboardData.setData(THINGS, JSON.stringify(c))
  e.clipboardData.setData('text/plain', c.things.map(({ data: d }) => [d.title, d.text, d.rows && [d.cols, ...d.rows].map((x) => x.join('\t')).join('\n'), d.caption].filter(Boolean).join('\n')).filter(Boolean).join('\n\n'))
  if (e.type === 'cut' && !still(cx)) void remove(cx, list)
}
/** Ctrl V puts things, a picture or words where the pointer is. */
function onPaste(cx, e) {
  if (still(cx) || board(cx)?.watched || S.edit !== null || S.placing || elsewhere(e)) return
  const el = surf(cx), p = S.at ?? { x: (el.clientWidth / 2 - S.x) / S.z, y: (el.clientHeight / 2 - S.y) / S.z }, t = e.clipboardData, things = t.getData(THINGS), file = [...t.files].find((f) => f.type.startsWith('image/')), text = t.getData('text/plain').trim()
  if (!things && !file && !text) return
  e.preventDefault()
  if (things) { try { const c = JSON.parse(things), b = bounds(c.things); return void putCopies(cx, c, p.x - b.x - b.w / 2, p.y - b.y - b.h / 2) } catch { return } }
  if (file) return void sendPicture(cx, file, p)
  // a few words are a note, a page of them is a document
  if (text.length <= NOTE) return void put1(cx, { kind: 'note', text }, p)
  const [line] = text.split('\n'), title = line.replace(/^#+\s*/, '').trim().slice(0, 80)
  return void put1(cx, { kind: 'doc', title: title || 'Pasted', text: text.length > line.length ? text.slice(line.length).trim() || text : text }, p)
}
const drops = (cx, e) => !still(cx) && !board(cx)?.watched && [...e.dataTransfer.types].includes('Files')
/** Pictures pulled onto it from elsewhere lie side by side where they were let go. */
async function dropped(cx, e) {
  if (!drops(cx, e)) return
  e.preventDefault()
  const p = toWorld(cx, e), all = [...e.dataTransfer.files], pics = all.filter((f) => f.type.startsWith('image/'))
  if (pics.length < all.length) say(pics.length ? 'Only the pictures were put here.' : 'Only pictures can be put here. Send a file in the chat, and an agent can read it.', { bad: true })
  for (const [n, f] of pics.entries()) await sendPicture(cx, f, { x: p.x + n * (SIZE.picture[0] + 30), y: p.y })
}
async function put1(cx, d, p) {
  const [w, h] = SIZE[d.kind], r = await go(cx, () => post(`/whiteboards/${S.id}/items`, { ...d, x: Math.round(p.x - w / 2), y: Math.round(p.y - h / 2) }))
  if (r?.item) { choose([r.item.id]); did(cx, { put: r.item.id }); surf(cx)?.focus() }
}
async function endEdit(cx, keep) {
  const id = S.edit, i = itemOf(cx, id), el = cx.el.querySelector('.wbed')
  const began = S.began?.id === id ? S.began.text : null
  const as = () => { if (S.ghost) { S.ghost = false; void again(cx) } cx.draw() }
  S.edit = null
  if (!i || !el || !keep) return as()
  const text = el.value.trim(), key = i.kind === 'section' ? 'title' : 'text'
  if (text === (i.data[key] ?? '') || (!text && i.kind !== 'shape')) return as()
  // how it was when they began: others may have written there while they did
  const was = { [key]: began ?? i.data[key] ?? '' }
  if (text === was[key]) return as()
  i.data[key] = text; cx.draw()
  S.ghost = false
  await save(cx, id, { [key]: text }, was)
}
/** What of a thing can run: the version of an app, or the newest kept copy of a page. */
const runKey = (i) => (i.kind === 'app' ? i.data.version : i.data.page?.id ?? null)
let runs = 0
/** Runs an app, or the page a creature made for itself, in place: in a frame it cannot leave, only after a press and only in
 *  a browser that is known to close it in. */
async function run(cx, i) {
  const key = runKey(i), id = S.id; if (key === null) return
  await closes.ask()
  if (!closes.in) { say('This browser can’t close an app in, so it isn’t run here. Chrome and Edge 152 or newer can.', { bad: true }); return }
  let r = null
  try { r = i.kind === 'app' ? await post(`/whiteboards/${id}/items/${i.id}/live`) : await of(i.data.creature).post(`/canvas/live?version=${key}`) } catch { /* said below */ }
  if (S.id !== id) return
  if (!r?.url) { say('It can’t be run right now.', { bad: true }); return }
  S.run.set(i.id, { url: r.url, key, n: ++runs }); cx.draw()
}
const stop = (cx, id) => { const r = S.run.get(id); if (r?.t) keep(S.id, id, r); S.run.delete(id); cx.draw() }

// ---- what is made in an app is kept on the whiteboard: the app says it with messages, since it reaches nothing else
const MAX_KEPT = 200_000
let hearing = null
/** Keeps what an app last said should be kept. */
async function keep(board, id, r) {
  clearTimeout(r.t); r.t = null
  let text
  try { text = JSON.stringify(r.state) } catch { return }
  if (text === undefined) return
  if (text.length > MAX_KEPT) { if (!r.large) { r.large = true; say('This app wants to keep more than a whiteboard holds for it, so what you do in it now is not kept.', { bad: true }) } return }
  r.saving = (r.saving ?? 0) + 1
  try { r.rev = Math.max(r.rev ?? 0, (await put(`/whiteboards/${board}/items/${id}/state`, { state: r.state, saw: r.rev })).rev); r.tries = 0 } catch (err) {
    // nothing may follow that would bring it: it is tried again for a while
    if (noAnswer(err) && (r.tries = (r.tries ?? 0) + 1) < 30 && (S.run.get(id) ?? r) === r) r.t ??= setTimeout(() => keep(board, id, r), 5000)
  }
  r.saving--
}
/** Gives a running app what was kept for it. */
async function give(board, id, r, to) {
  try { const k = await get(`/whiteboards/${board}/items/${id}/state`); r.rev = Math.max(r.rev ?? 0, k.rev); to.postMessage({ evoflock: 'state', state: k.state }, '*') } catch { /* it asks again when it runs again */ }
}
function bridge(cx, e) {
  const d = e.data
  if (!d || typeof d !== 'object' || typeof d.evoflock !== 'string' || !cx.el.isConnected) return
  const box = [...cx.el.querySelectorAll('.wbrun')].find((b) => b.firstChild?.contentWindow === e.source)
  const id = Number(box?.dataset.run), r = S.run.get(id), i = itemOf(cx, id)
  if (!r || i?.kind !== 'app' || S.was) return
  if (d.evoflock === 'load') { r.asked = true; void give(S.id, id, r, e.source) }
  else if (d.evoflock === 'save') { const board = S.id; r.state = d.state; clearTimeout(r.t); r.t = setTimeout(() => keep(board, id, r), 600) }
}
function open(cx, i) {
  if (S.was) return
  if (i.kind === 'doc') {
    // what was said on it is one press away from its words
    const n = (talks(cx).get(`i${i.id}`) ?? []).filter((t) => !t.done).reduce((x, t) => x + t.words.length, 0)
    return void openDoc(cx, S.id, i, () => again(cx), false, still(cx), still(cx) && !n ? null : { n, open: () => talkOn(cx, i.id) })
  }
  if (still(cx) && i.kind !== 'app' && i.kind !== 'page') return
  if (i.kind === 'app') return void (S.run.has(i.id) ? stop(cx, i.id) : run(cx, i))
  if (i.kind === 'table') return void tableOf(cx, S.id, i, () => again(cx))
  if (i.kind === 'page') { location.hash = cx.href('canvas', { c: i.data.creature }); return }
  if (i.kind === 'picture' || i.kind === 'line') return
  S.edit = i.id; S.sel = i.id; cx.draw(); focusEdit(cx)
}

/** How long a finger rests before it chooses several, and the wait for it. */
const HOLD = 450; let held = 0
/** What is chosen, without the arrows, which go along by themselves. */
const things = (cx) => chosen(cx).filter((o) => o.kind !== 'line').map((o) => o.id)
/** Pressed twice: opens what lies there, and where nothing does, also in a part with a title, a new note is put. The press is held by the
 *  surface, so it is the surface that hears of it, wherever it was. */
function twice(cx, e) {
  if (e.target.closest('[data-item], [data-ui]')) return
  const at = document.elementFromPoint(e.clientX, e.clientY), hit = at?.closest('[data-item]'), i = hit ? itemOf(cx, Number(hit.dataset.item)) : null
  if (at?.closest('[data-ui], .wbed')) return
  if (i && (i.kind !== 'section' || at.closest('.wbst'))) return open(cx, i)
  if (!still(cx) && !board(cx)?.watched && S.tool === 'move' && !S.placing) void putAt(cx, 'note', toWorld(cx, e))
}
function down(cx, e) {
  if (e.target.closest('[data-ui]') || e.target.closest('.wbed')) return
  const el = surf(cx)
  clearTimeout(held); S.ptr.set(e.pointerId, { x: e.clientX, y: e.clientY })
  // two fingers: both move the surface and change its size
  if (S.ptr.size === 2) { const [a, b] = [...S.ptr.values()]; S.drag = { kind: 'pinch', d: Math.hypot(a.x - b.x, a.y - b.y), z: S.z }; return }
  if (S.edit !== null) void endEdit(cx, true)
  const hit = e.target.closest('[data-item]'), id = hit ? Number(hit.dataset.item) : null, i = id === null ? null : itemOf(cx, id), p = toWorld(cx, e)
  S.talk = null; S.changes = false; S.more = false
  if (still(cx)) { S.drag = { kind: 'pan', sx: e.clientX, sy: e.clientY, x: S.x, y: S.y }; el.setPointerCapture(e.pointerId); return }
  if (S.tool === 'comment') { S.tool = 'move'; if (i) return talkOn(cx, i.id); S.draft = { x: Math.round(p.x), y: Math.round(p.y) }; cx.draw(); return focusTalk(cx) }
  if (S.tool === 'line') {
    if (!i || i.kind === 'line') { S.from = null; S.tool = 'move'; return cx.draw() }
    if (S.from === null || S.from === i.id) { S.from = i.id; return cx.draw() }
    const from = S.from; S.from = null; S.tool = 'move'
    return void go(cx, () => post(`/whiteboards/${S.id}/items`, { kind: 'line', from, to: i.id })).then((v) => v?.item && did(cx, { put: v.item.id }))
  }
  if (S.tool === 'picture') return pickPicture(cx, p)
  if (S.tool !== 'move') return void putAt(cx, S.tool, p)
  el.setPointerCapture(e.pointerId)
  // with Shift: one more or one less, and a frame around several
  if (e.shiftKey && !(i?.kind === 'line')) {
    if (!i) { S.drag = { kind: 'frame', a: p, b: p, had: chosen(cx).map((o) => o.id) }; return cx.draw() }
    const had = things(cx)
    choose(had.includes(id) ? had.filter((x) => x !== id) : [...had, id]); S.drag = { kind: 'none' }
    return cx.draw()
  }
  // a finger has no Shift: it rests on a thing to choose several, and from then on a press is one more or one less; on the ground it pulls a frame
  if (e.pointerType !== 'touch') S.several = false
  else if (i?.kind !== 'line') {
    const x = e.clientX, y = e.clientY, had = things(cx)
    held = setTimeout(() => {
      const now = S.ptr.get(e.pointerId)
      if (S.ptr.size !== 1 || !now || Math.hypot(now.x - x, now.y - y) > 8 || S.edit !== null || !surf(cx)) return
      navigator.vibrate?.(12)
      if (i) { S.several = true; S.drag = { kind: 'none' }; choose([...new Set([...had, id])]); say('Press others to choose them too.') } else S.drag = { kind: 'frame', a: p, b: p, had: [] }
      cx.draw()
    }, HOLD)
    if (!i) S.several = false
    else if (S.several && !things(cx).includes(id)) { S.drag = { kind: 'press', id, sx: x, sy: y }; return }
  }
  if (e.target.closest('[data-size]') && i) { S.drag = { kind: 'size', id, sx: e.clientX, sy: e.clientY, w: i.w, h: i.h }; return }
  if (i && i.kind !== 'line') {
    // a section takes what lies in it along, and one of several the others
    if (!S.many.includes(id)) S.many = []
    S.sel = id; const all = withInside(cx, chosen(cx))
    S.drag = { kind: 'item', id, top: chosen(cx).map((o) => o.id), ids: all.map((o) => o.id), sx: e.clientX, sy: e.clientY, at: all.map((o) => ({ o, x: o.x, y: o.y })), moved: false }
  } else { S.sel = i ? id : null; S.drag = { kind: 'pan', sx: e.clientX, sy: e.clientY, x: S.x, y: S.y } }
  cx.draw()
}
function move(cx, e) {
  if (S.ptr.has(e.pointerId)) S.ptr.set(e.pointerId, { x: e.clientX, y: e.clientY })
  const d = S.drag; S.at = surf(cx) && toWorld(cx, e)
  if (!d) { const t = Date.now(); if (t - S.sent > 1500 && !still(cx) && surf(cx)) { S.sent = t; const p = toWorld(cx, e); void post(`/whiteboards/${S.id}/pointer`, { x: Math.round(p.x), y: Math.round(p.y) }).catch(() => {}) } return }
  if (d.kind === 'pinch') { const [a, b] = [...S.ptr.values()]; if (a && b) { const r = surf(cx).getBoundingClientRect(); zoom(cx, d.z * Math.hypot(a.x - b.x, a.y - b.y) / d.d, { x: (a.x + b.x) / 2 - r.left, y: (a.y + b.y) / 2 - r.top }) } return }
  const dx = e.clientX - d.sx, dy = e.clientY - d.sy
  if (d.kind === 'pan') { S.x = d.x + dx; S.y = d.y + dy }
  else if (d.kind === 'frame') {
    d.b = S.at
    const x = Math.min(d.a.x, d.b.x), y = Math.min(d.a.y, d.b.y), x2 = Math.max(d.a.x, d.b.x), y2 = Math.max(d.a.y, d.b.y)
    // a section is chosen when all of it is in the frame: else one could choose nothing in it without it
    choose([...new Set([...d.had, ...items(cx).filter((i) => i.kind !== 'line' && (i.kind === 'section' ? i.x >= x && i.y >= y && i.x + i.w <= x2 && i.y + i.h <= y2 : i.x < x2 && i.x + i.w > x && i.y < y2 && i.y + i.h > y)).map((i) => i.id)])])
  }
  else if (d.kind === 'item') { if (Math.abs(dx) + Math.abs(dy) > 3) d.moved = true; if (d.moved) for (const a of d.at) { a.o.x = Math.round(a.x + dx / S.z); a.o.y = Math.round(a.y + dy / S.z) } }
  else if (d.kind === 'size') { const i = itemOf(cx, d.id); if (i) { i.w = Math.max(60, Math.round(d.w + dx / S.z)); if (i.kind !== 'table') i.h = Math.max(40, Math.round(d.h + dy / S.z)); d.moved = true } }
  // the first time it is drawn: it says that it is being moved
  if (!d.raf) d.raf = requestAnimationFrame(() => { d.raf = 0; if (d.kind === 'pan' && d.seen && S.drag === d) shift(cx); else { d.seen = true; cx.draw() } })
}
function up(cx, e) {
  clearTimeout(held)
  S.ptr.delete(e.pointerId)
  const d = S.drag; S.drag = null
  if (!d) return
  if (d.kind === 'item' && d.moved) { const steps = d.at.filter((a) => d.top.includes(a.o.id) && itemOf(cx, a.o.id)).map((a) => { const { id, x, y } = itemOf(cx, a.o.id); return { id, was: { x: a.x, y: a.y }, now: { x, y } } }); if (steps.length) void saveAll(cx, steps) }
  else if (d.kind === 'item' && S.several) { choose(things(cx).filter((x) => x !== d.id)); S.several = S.sel !== null }
  else if (d.kind === 'item') S.many = []
  if (d.kind === 'press' && e.type === 'pointerup' && Math.hypot(e.clientX - d.sx, e.clientY - d.sy) < 9) choose([...things(cx), d.id])
  if (d.kind === 'frame' && e.pointerType === 'touch') S.several = S.many.length > 1
  if (d.kind === 'size' && d.moved) { const i = itemOf(cx, d.id); if (i) void save(cx, d.id, i.kind === 'table' ? { w: i.w } : { w: i.w, h: i.h }, i.kind === 'table' ? { w: d.w } : { w: d.w, h: d.h }) }
  cx.draw()
}
function wheel(cx, e) {
  if (e.target.closest('[data-ui]')) return
  e.preventDefault()
  const r = surf(cx).getBoundingClientRect()
  if (e.ctrlKey || e.metaKey || Math.abs(e.deltaY) >= 50 || e.deltaMode) zoom(cx, S.z * Math.exp(-Math.sign(e.deltaY) * Math.min(0.25, Math.abs(e.deltaY) / 400 + 0.08)), { x: e.clientX - r.left, y: e.clientY - r.top })
  else { S.x -= e.deltaX; S.y -= e.deltaY; shift(cx); restSoon(cx) }
}
function key(cx, e, free = false) {
  if ((!free && e.target.closest('input, textarea, [data-ui]')) || S.was) return
  if (still(cx) && !['+', '=', '-', '0'].includes(e.key)) return
  if (S.placing) {
    if (e.ctrlKey || e.metaKey) { if (e.key === 'Enter') S.placing.end = true; return }
    if (S.placing.end) return
    if (e.key === 'Escape') S.placing.end = true
    else if (e.key === 'Backspace') S.placing.text = S.placing.text.slice(0, -1)
    else if (e.key === 'Enter') S.placing.text += '\n'
    else if (e.key.length === 1) S.placing.text += e.key
    else return
    return e.preventDefault()
  }
  const list = chosen(cx), i = list.length === 1 ? list[0] : null, step = e.shiftKey ? 50 : 10, by = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key]
  const own = list.filter((o) => o.kind !== 'line'), cmd = (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey
  if (own.length && by) {
    e.preventDefault()
    const ids = own.map((o) => o.id).join()
    if (S.keyWas?.ids !== ids) S.keyWas = { ids, at: own.map((o) => ({ id: o.id, was: { x: o.x, y: o.y } })).sort((a, b) => (itemOf(cx, b.id).kind === 'section') - (itemOf(cx, a.id).kind === 'section')) }
    for (const o of withInside(cx, own)) { o.x += by[0]; o.y += by[1] }
    cx.draw(); clearTimeout(S.keyT)
    S.keyT = setTimeout(() => { const { at } = S.keyWas; S.keyWas = null; const steps = at.filter((a) => itemOf(cx, a.id)).map((a) => { const { x, y } = itemOf(cx, a.id); return { ...a, now: { x, y } } }); if (steps.length) void saveAll(cx, steps) }, 500)
    return
  }
  if (list.length && (e.key === 'Delete' || e.key === 'Backspace')) { e.preventDefault(); return void remove(cx, list) }
  if (cmd && e.key === 'd' && own.length) { e.preventDefault(); return void again_(cx, own) }
  if (cmd && e.key === 'a') { e.preventDefault(); choose(items(cx).filter((o) => o.kind !== 'line').map((o) => o.id)); return cx.draw() }
  if (i && e.key === 'Enter') { e.preventDefault(); return open(cx, i) }
  if (e.key === 'Escape') { S.sel = null; S.tool = 'move'; S.from = null; S.talk = null; S.draft = null; return cx.draw() }
  const t = !e.ctrlKey && !e.metaKey && !e.altKey && TOOLS.find((x) => x.key === e.key)
  if (t) { S.tool = t.id; S.from = null; cx.draw() }
  if (e.key === '+' || e.key === '=') zoom(cx, S.z * 1.2)
  if (e.key === '-') zoom(cx, S.z / 1.2)
  if (e.key === '0') { fit(cx); cx.draw() }
}

// ---- comments
/** Escape closes the open comment wherever the keyboard is: on its mark, in the box, or nowhere after it was sent. */
let keys = null
function onEscape(cx, e) {
  const k = e.key.toLowerCase()
  // the keys of the tools work as soon as a whiteboard is open, before anything on it was pressed: then its name has the keyboard
  if ((e.target === document.body || e.target === cx.el.querySelector('h1')) && !e.defaultPrevented && !document.querySelector('dialog[open]') && surf(cx)) key(cx, e, true)
  if ((e.ctrlKey || e.metaKey) && !e.altKey && (k === 'z' || k === 'y')) {
    // in a box you write in, and over a dialog, it is the browser's own
    if (e.target.closest?.('input, textarea, select, dialog, [role=dialog], [contenteditable]') || document.querySelector('dialog[open]')) return
    e.preventDefault(); return void turn(cx, k === 'y' || e.shiftKey)
  }
  if (e.key !== 'Escape' || e.defaultPrevented || (S.talk === null && !S.draft)) return
  const at = document.activeElement, lost = !at || at === document.body || at.closest('.wbth')
  S.talk = null; S.draft = null; cx.draw()
  if (lost) surf(cx)?.focus()
}
const focusTalk = (cx) => requestAnimationFrame(() => [...cx.el.querySelectorAll('.wbth input')].at(-1)?.focus())
/** All that was said on one thing is one talk, however many threads it is kept in; at a place each thread is its own. */
const talkOf = (t) => (t.item === null ? `t${t.id}` : `i${t.item}`)
const talkOn = (cx, item) => { S.talk = `i${item}`; S.settled = false; S.draft = null; cx.draw(); focusTalk(cx) }
function talks(cx) {
  const out = new Map()
  for (const t of board(cx).threads) { const k = talkOf(t); if (!out.has(k)) out.set(k, []); out.get(k).push(t) }
  return out
}
const sendComment = async (cx, input, body) => {
  const text = input.value.trim(); if (!text) return
  const r = await go(cx, () => post(`/whiteboards/${S.id}/comments`, { ...body, text }))
  if (!r?.thread) return
  input.value = ''; S.draft = null; S.talk = talkOf(r.thread)
  // its box goes: the focus stays on the whiteboard instead of going to what stands first in it
  surf(cx)?.focus({ preventScroll: true })
  if (r.told?.length) say(`${r.told.map((id) => nameOf(byId(id)) || `Agent ${id}`).join(', ')} ${r.told.length === 1 ? 'wakes' : 'wake'} for it and can answer here.`)
  cx.draw()
}
/** Where a talk hangs: at the top right corner of its thing, in the middle of an arrow, or at its place. */
function talkAt(cx, t) {
  if (t.item === null) return { x: t.x, y: t.y }
  const i = itemOf(cx, t.item); if (!i) return null
  if (i.kind !== 'line') return { x: i.x + i.w, y: i.y, of: i }
  const a = itemOf(cx, i.data.from), b = itemOf(cx, i.data.to); if (!a || !b) return null
  const p = path(a, b); return { x: p.mx, y: p.my }
}
/** On the screen. The mark of a thing of which only a part is seen stays with that part. */
function markAt(at) {
  let x = at.x * S.z + S.x, y = at.y * S.z + S.y
  const i = at.of
  if (i && S.w && x > S.w - 70 && i.x * S.z + S.x < S.w - 90) x = S.w - 70
  if (i && S.h && y < 112 && (i.y + i.h) * S.z + S.y > 132) y = 112
  return { x, y }
}
/** The box beside its mark, inside the surface however near the edge that is. */
function boxAt(at) {
  const m = markAt(at), w = Math.min(330, (S.w || 1e4) - 24), y = Math.max(8, Math.min(m.y, (S.h || 1e4) - 330))
  return `left:${Math.max(12, Math.min(m.x + 12, (S.w || 1e4) - w - 12))}px;top:${y}px;max-height:min(60%, calc(100% - ${Math.round(y) + 12}px))`
}
const shutTalk = (cx) => { S.talk = null; S.draft = null; cx.draw() }
const shutter = (cx) => html`<button type="button" class="wbx" aria-label="Close the comments" onclick=${() => shutTalk(cx)}>${pic('M6 6l12 12M18 6L6 18', 16)}</button>`
const ALL_ANSWER = 'Everyone on it answers'
const field = (cx, body, placeholder) => { const id = `wbrp${body.thread ?? ''}`, names = namesIn(id, board(cx).members, () => cx.draw(), ALL_ANSWER); return html`<form class="wbsay" key=${id} onsubmit=${(e, el) => { e.preventDefault(); void sendComment(cx, el.querySelector('input'), body) }}><label class="vh" for=${id}>Your comment</label>${names.list}<input id=${id} type="text" maxlength="2000" autocomplete="off" placeholder=${placeholder} oninput=${names.input} onkeydown=${(e, t) => { if (names.key(e, t)) return; if (e.key === 'Escape') { e.stopPropagation(); shutTalk(cx); surf(cx)?.focus() } }}><button type="submit" class="wbtool go" aria-label="Send">${pic('M5 12h14M13 6l6 6-6 6', 20)}</button></form>` }
/** `list`: the threads of one talk; none when nothing was said on this thing yet. */
function talkBox(cx, list, item, at) {
  const i = item === null ? null : itemOf(cx, item), fixed = still(cx), done = i ? list.filter((t) => t.done) : [], open = i ? list.filter((t) => !t.done) : list, last = open.at(-1)
  const settle = (t) => go(cx, () => post(`/whiteboards/${S.id}/threads/${t.id}`, { done: !t.done })).then((ok) => { if (ok && !i) S.talk = null; cx.draw() })
  const one = (t) => html`<div class="wbtk" key=${t.id}>${t.asks ? html`<p class="wbon"><b class="wbwt">Waits for you</b></p>` : ''}
${t.words.map((w) => html`<div class="wbln" key=${w.id}>${face(w.by)}<p><b>${who(w.by)}</b> <small>${ago(w.at)}</small><br>${w.text}</p></div>`)}
${fixed ? '' : html`${t === last || t.asks ? field(cx, { thread: t.id }, 'Answer, or @ an agent') : ''}<button type="button" class="tx" onclick=${() => settle(t)}>${t.done ? 'Open it again' : 'Settled'}</button>`}</div>`
  return html`<div data-ui class="wbpop wbth" role="group" aria-label="Comments" style=${boxAt(at)}>
<p class="wbon">${i ? `On ${NAMES[i.kind].toLowerCase()}` : 'On the whiteboard'}${shutter(cx)}</p>
${done.length ? html`<button type="button" class="tx" aria-expanded=${String(S.settled)} onclick=${() => { S.settled = !S.settled; cx.draw() }}>${S.settled ? 'Hide what is settled' : `Show ${done.length} settled`}</button>` : ''}
${(S.settled ? [...done, ...open] : open).map(one)}
${i && !last && !fixed ? field(cx, { item: i.id }, 'Write a comment, or @ an agent') : ''}</div>`
}

// ---- drawn
const textOf = (cx, i, k = 'text') => (S.edit === i.id ? html`<textarea class="wbed" aria-label=${`The words of this ${NAMES[i.kind].toLowerCase()}`} maxlength=${k === 'title' ? 80 : 2000} onkeydown=${(e) => { if (e.key === 'Escape') { e.stopPropagation(); void endEdit(cx, true); surf(cx)?.focus() } if (e.key === 'Enter' && (e.ctrlKey || e.metaKey || k === 'title' || i.kind === 'shape')) { e.preventDefault(); void endEdit(cx, true) } }} onblur=${() => { if (S.edit === i.id) void endEdit(cx, true) }}>${i.data[k]}</textarea>` : i.data[k])
const lines = (text, n) => text.split('\n').filter((l) => l.trim() && !FENCE.test(l)).slice(0, n)
function thing(cx, i) {
  const d = i.data, many = S.many.length > 1 && S.many.includes(S.sel), sel = S.sel === i.id || (many && S.many.includes(i.id)), box = `left:${i.x}px;top:${i.y}px;width:${i.w}px;height:${i.h}px`
  const label = `${NAMES[i.kind]}${d.title || d.text || d.caption ? `: ${String(d.title || d.text || d.caption).slice(0, 80)}` : ''}, by ${who(i.by)}`
  const cls = (c) => `${c}${sel ? ' sel' : ''}${S.from === i.id ? ' from' : ''}`
  const grip = sel && !many && !still(cx) ? html`<i class="wbgrip" data-size aria-hidden="true"></i>` : ''
  const focus = () => { if (S.sel !== i.id && !S.drag && !(S.several && S.sel !== null) && !still(cx)) { S.sel = i.id; S.many = []; cx.draw() } }
  const dbl = () => open(cx, i)
  switch (i.kind) {
    case 'section': {
      const ready = d.ready
      return html`<section class=${cls(`wbsec${ready ? ' rdy' : ''}`)} key=${i.id} data-item=${i.id} tabindex="0" aria-label=${label} style=${box} onfocus=${focus}>
<h2 class="wbst" ondblclick=${dbl}>${textOf(cx, i, 'title')}${d.good ? html`<span class="wbgood">${pic('M5 12.500l4.500 4.500L19 7.500', 18)}You said it looks good</span>` : ''}</h2>
${grip}</section>`
    }
    case 'note': return html`<div class=${cls(`wbnote c-${d.color}`)} key=${i.id} data-item=${i.id} tabindex="0" role="group" aria-label=${label} style=${box} onfocus=${focus} ondblclick=${dbl}><p>${textOf(cx, i)}</p><small>${face(i.by, 20)}${who(i.by)}</small>${grip}</div>`
    case 'text': return html`<div class=${cls(`wbtext s-${d.size}`)} key=${i.id} data-item=${i.id} tabindex="0" role="group" aria-label=${label} style=${box} onfocus=${focus} ondblclick=${dbl}>${textOf(cx, i)}${grip}</div>`
    case 'shape': return html`<div class=${cls(`wbshape h-${d.shape} c-${d.color}`)} key=${i.id} data-item=${i.id} tabindex="0" role="group" aria-label=${label} style=${box} onfocus=${focus} ondblclick=${dbl}><i aria-hidden="true"></i><span>${textOf(cx, i)}</span>${grip}</div>`
    case 'picture': return html`<figure class=${cls('wbpic')} key=${i.id} data-item=${i.id} tabindex="0" aria-label=${label} style=${box} onfocus=${focus}><img src=${`/api/chat/files/${d.file}`} alt=${d.caption || d.name} draggable="false" loading="lazy">${d.caption ? html`<figcaption>${d.caption}</figcaption>` : ''}${grip}</figure>`
    case 'doc': return html`<article class=${cls('wbdoc')} key=${i.id} data-item=${i.id} tabindex="0" aria-label=${label} style=${box} onfocus=${focus} ondblclick=${dbl}><p class="wbdk">Document, draft ${d.draft}</p><h3>${d.title}</h3>${lines(d.text, 9).map((l) => html`<p>${inline(l.replace(/^#+\s*/, ''), false)}</p>`)}${d.text ? '' : html`<p class="wbnone">Nothing written yet.</p>`}${grip}</article>`
    case 'table': return html`<div class=${cls('wbtab')} key=${i.id} data-item=${i.id} tabindex="0" role="group" aria-label=${label} style=${`left:${i.x}px;top:${i.y}px;width:${i.w}px`} onfocus=${focus} ondblclick=${dbl}>${d.title ? html`<h3>${d.title}</h3>` : ''}<table>${d.fit ? html`<colgroup>${d.fit.map((f) => html`<col style=${`width:${f * 100}%`}>`)}</colgroup>` : ''}<thead><tr>${d.cols.map((c) => html`<th scope="col">${c}</th>`)}</tr></thead><tbody>${d.rows.map((r) => html`<tr>${r.map((c) => html`<td>${c}</td>`)}</tr>`)}</tbody></table>${grip}</div>`
    case 'app': { const r = S.was ? null : S.run.get(i.id); return html`<article class=${cls('wbapp')} key=${i.id} data-item=${i.id} tabindex="0" aria-label=${label} style=${box} onfocus=${focus} ondblclick=${dbl}><p class="wbdk">App, version ${d.version}${r ? html`, <b>running</b>` : ''}</p><h3>${d.title}</h3>${r ? html`<div data-own class="wbrun" key=${`r${r.n}`} data-run=${i.id}></div>` : html`<div class="wbidle">${pic('M8 6l-5 6 5 6M16 6l5 6-5 6M13.500 4l-3 16', 44)}<p>An app ${i.by.creature === null ? 'you put here' : `${who(i.by)} made`}. It runs closed in: it can’t reach the network or this app.</p></div>`}${grip}</article>` }
    case 'page': { const c = byId(d.creature), r = S.was ? null : S.run.get(i.id); return html`<figure class=${cls('wbpic wbpage')} key=${i.id} data-item=${i.id} tabindex="0" aria-label=${label} style=${box} onfocus=${focus} ondblclick=${dbl}>${r ? html`<div data-own class="wbrun" key=${`r${r.n}`} data-run=${i.id}></div>` : d.page ? html`<img src=${`/api/c/${d.creature}/canvas/picture?version=${d.page.id}`} alt=${`The page ${nameOf(c)} made for itself`} draggable="false" loading="lazy">` : html`<p class="wbnone">Its page is empty now.</p>`}<figcaption>The page ${nameOf(c) || 'it'} made for itself</figcaption>${grip}</figure>` }
    default: return ''
  }
}
/** What is pressed on a thing keeps its size however small the surface is shown: it lies over it, not in it. */
function over(cx, i) {
  const x = i.x * S.z + S.x, w = i.w * S.z, at = `left:${x + 10}px;top:${Math.min((i.y + i.h) * S.z + S.y - 10, S.h - 84)}px`
  // on something this small it would lie over its neighbours; pressed twice it opens too
  if (i.kind !== 'section' && w < 200) return ''
  if (i.kind === 'doc') return html`<button type="button" data-ui key=${`o${i.id}`} class="wbopen" style=${at} onclick=${() => open(cx, i)}>Open the document</button>`
  if (i.kind === 'app' || i.kind === 'page') {
    const r = S.run.get(i.id), can = runKey(i) !== null
    // in its head, at the right: what runs below stays free
    return html`<div data-ui key=${`o${i.id}`} class="wbops" style=${`left:${x + w - 12 * S.z}px;top:${i.y * S.z + S.y + 10 * S.z}px`}>${r ? html`<button type="button" class="wbopen" onclick=${() => stop(cx, i.id)}>Stop</button>` : can ? html`<button type="button" class="wbopen" onclick=${() => run(cx, i)}>Run it</button>` : ''}${i.kind === 'page' ? html`<a class="wbopen" href=${cx.href('canvas', { c: i.data.creature })}>Its earlier states</a>` : i.data.version > 1 ? html`<button type="button" class="wbopen" onclick=${() => versionsOf(cx, S.id, i, () => again(cx))}>Versions</button>` : ''}</div>`
  }
  const ready = i.data.ready, by = { creature: ready.by, name: nameOf(byId(ready.by)) || null }
  return html`<div class=${`wbrdy${w < 540 ? ' un' : ''}`} data-ui key=${`o${i.id}`} role="group" aria-label=${`${who(by)} says “${i.data.title}” is ready for you`} style=${`left:${x + w < 0 || x > S.w ? `${x + 10}px` : `clamp(8px,${x + 10}px,max(8px,100% - 528px))`};top:${(i.y + i.h) * S.z + S.y + (w < 540 ? 10 : -10)}px`}>${face(by, 28)}<p><b>${who(by)}</b> says this is ready for you${ready.note ? html`: ${ready.note}` : '.'}</p><button type="button" class="btn pri" onclick=${() => go(cx, () => post(`/whiteboards/${S.id}/items/${i.id}/answer`, { ok: true })).then((ok) => ok && say(`${who(by)} was told that it looks good.`))}>Looks good</button><button type="button" class="btn" onclick=${() => askChanges(cx, S.id, i, who(by), () => again(cx))}>Ask for changes</button></div>`
}
function arrows(cx) {
  const all = items(cx), out = [], labels = []
  for (const l of all.filter((i) => i.kind === 'line')) {
    const a = all.find((i) => i.id === l.data.from), b = all.find((i) => i.id === l.data.to); if (!a || !b) continue
    const p = path(a, b), sel = S.sel === l.id
    out.push(html`<g key=${l.id}><path d=${p.d} class=${`wbline${l.data.dashed ? ' dash' : ''}${sel ? ' sel' : ''}`} marker-end="url(#wbah)"/><path d=${p.d} class="wbhit" data-item=${l.id}/></g>`)
    if (l.data.label) labels.push(html`<span class="wbll" key=${`l${l.id}`} style=${`left:${p.mx}px;top:${p.my}px`}>${l.data.label}</span>`)
  }
  return html`<svg class="wbsvg" aria-hidden="true"><defs><marker id="wbah" viewBox="0 0 12 12" refX="10" refY="6" markerUnits="userSpaceOnUse" markerWidth="20" markerHeight="20" orient="auto-start-reverse"><path d="M1 1l10 5-10 5z"/></marker></defs>${out}</svg>${labels}`
}
function ctxBar(cx, i) {
  const at = i.kind === 'line' ? (() => { const a = itemOf(cx, i.data.from), b = itemOf(cx, i.data.to); const p = a && b ? path(a, b) : { mx: 0, my: 0 }; return { x: p.mx, y: p.my - 20 } })() : { x: i.x + i.w / 2, y: i.y }
  const set = (body) => { const was = Object.fromEntries(Object.keys(body).map((k) => [k, i.data[k] ?? false])); Object.assign(i.data, body); cx.draw(); void save(cx, i.id, body, was) }
  return html`<div data-ui class="wbbar wbctx" role="toolbar" aria-label=${`For this ${NAMES[i.kind].toLowerCase()}`} style=${`left:${Math.max(150, Math.min(S.w - 150, at.x * S.z + S.x))}px;top:${Math.max(isPhone() ? 222 : 70, at.y * S.z + S.y - 12)}px`}>
${i.kind === 'note' || i.kind === 'shape' ? html`${COLOURS.map((c) => html`<button type="button" class=${`wbsw c-${c}`} aria-label=${c} aria-pressed=${String(i.data.color === c)} onclick=${() => set({ color: c })}></button>`)}<span class="wbsep"></span>` : ''}
${i.kind === 'shape' ? html`${[['box', 'M4 6h16v12H4z'], ['pill', 'M8 6h8a6 6 0 0 1 0 12H8A6 6 0 0 1 8 6z'], ['diamond', 'M12 3l9 9-9 9-9-9z'], ['oval', 'M12 5c5 0 9 3 9 7s-4 7-9 7-9-3-9-7 4-7 9-7z']].map(([s, d]) => html`<button type="button" class="wbtool" aria-label=${s} aria-pressed=${String(i.data.shape === s)} onclick=${() => set({ shape: s })}>${pic(d, 20)}</button>`)}<span class="wbsep"></span>` : ''}
${i.kind === 'text' ? html`${[['small', 'S'], ['normal', 'M'], ['large', 'L'], ['title', 'XL']].map(([s, n]) => html`<button type="button" class="wbtool" aria-label=${`Size ${s}`} aria-pressed=${String(i.data.size === s)} onclick=${() => set({ size: s })}><b>${n}</b></button>`)}<span class="wbsep"></span>` : ''}
${i.kind === 'line' ? html`<button type="button" class="wbtb" aria-pressed=${String(!!i.data.dashed)} onclick=${() => set({ dashed: !i.data.dashed })}>Dashed</button>` : html`<button type="button" class="wbtb" onclick=${() => open(cx, i)}>${i.kind === 'page' || i.kind === 'doc' || i.kind === 'table' ? 'Open' : i.kind === 'picture' ? '' : 'Edit'}</button>`}
${i.kind === 'line' ? '' : html`<button type="button" class="wbtool" aria-label="Comment on it" data-tip="Comment on it" onclick=${() => talkOn(cx, i.id)}>${pic(TOOLS[9].d, 20)}</button>
<span class="wbsep"></span><button type="button" class="wbtb acc" onclick=${() => { S.askAbout = i.id; cx.draw(); cx.el.querySelector('#wbask')?.focus() }}>${pic('M4 5h16v11h-9l-5 4v-4H4z', 18)}Ask an agent<span class="dk"> about this</span></button>`}
${COPY[i.kind] ? html`<button type="button" class="wbtool" aria-label="Make a copy" data-tip="Make a copy (Ctrl D)" onclick=${() => void again_(cx, [i])}>${pic(TWO, 20)}</button>` : ''}<button type="button" class="wbtool" aria-label="Take it away" data-tip="Take it away" onclick=${() => remove(cx, [i])}>${pic('M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13', 20)}</button></div>`
}
const TWO = 'M9 9h11v11H9zM5 15H4V4h11v1'
/** The same for several: what can be done to all of them at once. */
function manyBar(cx, list) {
  const b = bounds(list), paint = list.filter((i) => i.kind === 'note' || i.kind === 'shape')
  const tint_ = (color) => { const steps = paint.filter((i) => i.data.color !== color).map((i) => ({ id: i.id, was: { color: i.data.color }, now: { color } })); if (!steps.length) return; for (const i of paint) i.data.color = color; cx.draw(); void saveAll(cx, steps) }
  return html`<div data-ui class="wbbar wbctx" role="toolbar" aria-label=${`For these ${list.length} things`} style=${`left:${Math.max(150, Math.min(S.w - 150, (b.x + b.w / 2) * S.z + S.x))}px;top:${Math.max(isPhone() ? 222 : 70, b.y * S.z + S.y - 12)}px`}>
<span class="wbtb">${list.length} things</span><span class="wbsep"></span>${paint.length === list.length ? html`${COLOURS.map((c) => html`<button type="button" class=${`wbsw c-${c}`} aria-label=${c} aria-pressed=${String(paint.every((i) => i.data.color === c))} onclick=${() => tint_(c)}></button>`)}<span class="wbsep"></span>` : ''}
<button type="button" class="wbtool" aria-label="Make a copy" data-tip="Make a copy (Ctrl D)" onclick=${() => void again_(cx, list)}>${pic(TWO, 20)}</button>
<button type="button" class="wbtool" aria-label="Take them away" data-tip="Take them away" onclick=${() => remove(cx, list)}>${pic('M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13', 20)}</button></div>`
}
const changeWords = { made: 'made this whiteboard', put: 'put', changed: 'changed', moved: 'moved', removed: 'took away', commented: 'commented', asked: 'asked', ready: 'says it is ready', good: 'said it looks good', returned: 'put back', back: 'asked for changes', 'put back': 'put it back', brought: 'brought', level: 'let', 'took off': 'took off', left: 'left this whiteboard', archived: 'archived this whiteboard', 'brought back': 'brought it back from the archive' }
async function sendAsk(cx, el) {
  const input = el.querySelector('input'), text = input.value.trim(); if (!text) return
  const b = board(cx)
  if (!b.members.length) return void people(cx, b, () => again(cx))
  const r = await go(cx, () => post(`/whiteboards/${S.id}/ask`, { text, ...(S.askAbout === null ? {} : { item: S.askAbout }) }))
  if (r?.told) { input.value = ''; S.askAbout = null; say(`${r.told.map((id) => nameOf(byId(id))).join(', ')} ${r.told.length === 1 ? 'was' : 'were'} asked, and ${r.told.length === 1 ? 'wakes' : 'wake'} for it.`); cx.draw() }
}

export function view(cx) {
  const b = board(cx); if (!b) return ''
  const all = items(cx), sel = S.sel === null ? null : itemOf(cx, S.sel), now = S.was === null, group = chosen(cx), frame = S.drag?.kind === 'frame' ? S.drag : null
  const said = now ? talks(cx) : new Map()
  const marks = [...said].map(([k, l]) => ({ k, l: l.filter((t) => !t.done || k === `t${t.id}` && S.talk === k), at: talkAt(cx, l[0]) })).filter((m) => m.at && m.l.length)
  // an open talk: on a thing, where nothing may be said yet, or at a place
  const talkItem = now && S.talk?.[0] === 'i' ? Number(S.talk.slice(1)) : null, talkList = S.talk === null ? [] : said.get(S.talk) ?? []
  const openAt = !now || S.talk === null ? null : talkItem !== null ? talkAt(cx, { item: talkItem }) : talkList.length ? talkAt(cx, talkList[0]) : null
  const grid = 28 * S.z * (S.z < 0.5 ? 4 : 1), here = b.here.filter((h) => h.creature !== null)
  const waits = b.closed ? 0 : b.waiting, fixed = still(cx), asks = namesIn('wbask', b.members, () => cx.draw(), ALL_ANSWER)
  return html`<div class=${`wb${now ? '' : ' was'}${S.drag ? ' drg' : ''}`}>
<div tabindex="-1" class=${`wbs t-${S.tool}${S.drag?.kind === 'pan' ? ' pan' : ''}`} style=${`background-size:${grid}px ${grid}px;background-position:${S.x}px ${S.y}px`} onpointerdown=${(e) => down(cx, e)} onpointermove=${(e) => move(cx, e)} onpointerup=${(e) => up(cx, e)} onpointercancel=${(e) => up(cx, e)} onkeydown=${(e) => key(cx, e)} ondragover=${(e) => { if (drops(cx, e)) e.preventDefault() }} ondrop=${(e) => dropped(cx, e)} ondblclick=${(e) => twice(cx, e)}>
<div class="wbw" style=${`transform:translate(${S.x}px,${S.y}px) scale(${S.z})`}>
${all.filter((i) => i.kind === 'section').map((i) => calm(thing(cx, i)))}${arrows(cx)}${all.filter((i) => i.kind !== 'section' && i.kind !== 'line').map((i) => calm(thing(cx, i)))}
</div>
${!all.length && now && !b.closed ? html`<div class="wbempty" data-ui><h2>Nothing lies here yet</h2><p>${b.members.length ? `Ask ${names(b.members)} below, press twice where you want a note, or take a tool on the left.` : 'Press twice where you want a note, or take a tool on the left. Put agents on this whiteboard to work with you.'}</p></div>` : ''}
${now ? here.filter((h) => h.x !== null).map((h) => html`<div class="wbcur" key=${`c${h.creature}`} style=${`left:${h.x * S.z + S.x}px;top:${h.y * S.z + S.y}px;--k:${tint(h)}`}><svg width="26" height="30" viewBox="0 0 30 34" aria-hidden="true"><path d="M3 2l22 16-11 2-5 11z"/></svg><b>${who(h)}</b></div>`) : ''}
${now && S.z >= 0.2 ? all.filter((i) => (i.kind === 'section' && i.data.ready && !b.closed) || i.kind === 'doc' || i.kind === 'page' || i.kind === 'app').map((i) => over(cx, i)) : ''}
${marks.map(({ k, l, at }) => { const n = l.reduce((x, t) => x + t.words.length, 0), asks = l.some((t) => t.asks), by = l[0].words[0].by, p = markAt(at); return html`<button type="button" data-ui key=${`m${k}`} class=${`wbmk${asks ? ' asks' : ''}`} aria-label=${`${n} comment${n === 1 ? '' : 's'}, the first by ${who(by)}${asks ? ', waits for you' : ''}`} aria-expanded=${String(S.talk === k)} style=${`left:${p.x - 8}px;top:${p.y + 8}px`} onclick=${() => { S.talk = S.talk === k ? null : k; S.settled = false; S.draft = null; cx.draw() }}>${face(by, 28)}${n}</button>` })}
${openAt ? talkBox(cx, talkList, talkItem, openAt) : ''}
${S.draft && now ? html`<div data-ui class="wbpop wbth" role="group" aria-label="A new comment" style=${boxAt(S.draft)}><p class="wbon">A comment at this place${shutter(cx)}</p>${field(cx, { x: S.draft.x, y: S.draft.y }, 'Write a comment, or @ an agent')}</div>` : ''}
${sel && !fixed && S.edit === null && !S.drag && S.talk === null && !S.draft ? group.length > 1 ? manyBar(cx, group) : ctxBar(cx, sel) : ''}
${frame ? html`<div class="wbfr" style=${`left:${Math.min(frame.a.x, frame.b.x) * S.z + S.x}px;top:${Math.min(frame.a.y, frame.b.y) * S.z + S.y}px;width:${Math.abs(frame.a.x - frame.b.x) * S.z}px;height:${Math.abs(frame.a.y - frame.b.y) * S.z}px`}></div>` : ''}
</div>

<div data-ui class="wbbar wbtl"><a class="wbtool" href=${toAll(cx)} aria-label="All whiteboards" data-tip="All whiteboards">${pic('M15 6l-6 6 6 6', 20)}</a><h1>${b.title}</h1>${now && !fixed && (S.past.length || S.ahead.length) ? html`<button type="button" class="wbtool" aria-label="Undo" data-tip="Undo (Ctrl Z)" ?disabled=${!S.past.length} onclick=${() => turn(cx)}>${pic('M9 14L4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3', 19)}</button><button type="button" class="wbtool" aria-label="Do it again" data-tip="Do it again (Ctrl Y)" ?disabled=${!S.ahead.length} onclick=${() => turn(cx, true)}>${pic('M15 14l5-5-5-5M20 9H10a6 6 0 0 0 0 12h3', 19)}</button>` : ''}${b.own !== null ? html`<span class="wbchip">Only ${nameOf(byId(b.own)) || 'it'} and you</span>` : ''}</div>
<div data-ui class="wbbar wbtr">${placeSub(cx) === null || innerWidth < 1180 ? '' : html`<a class="wbtb" href=${cx.href('whiteboards', { sub: b.id })}>Whole width</a><span class="wbsep"></span>`}${b.own === null && !b.closed ? html`<button type="button" class="wbfaces" aria-label=${`On this whiteboard: ${names(b.members) || 'nobody yet'}. Change who.`} data-tip="Who is on it" onclick=${() => people(cx, b, () => again(cx))}>${b.members.slice(0, 5).map((m) => html`<span class=${here.some((h) => h.creature === m.creature) ? 'on' : ''} style=${`--k:${tint(m)}`}>${face(m, 28)}</span>`)}${b.members.length > 5 ? html`<small>+${b.members.length - 5}</small>` : ''}${b.members.length ? '' : html`<small>Put agents on it</small>`}</button><span class="wbsep"></span>` : ''}
<button type="button" class="wbtb" onclick=${() => earlier(cx, S, () => { fit(cx); cx.draw() }, () => again(cx))}>${pic('M12 3a9 9 0 1 0 .01 0M12 7v5l3 2', 18)}<span class="dk">As it was</span></button>
${b.closed ? '' : html`<button type="button" class="wbshare" onclick=${() => share(cx, b, sel && sel.kind !== 'line' ? sel : null)}>Share</button>`}${canGo(b) ? dots(b, S.more, () => { S.more = !S.more; cx.draw() }, 'wbtool') : ''}</div>
${S.more ? moreOf(b, () => { S.more = false; cx.draw() }, () => again(cx), () => cx.go(toAll(cx)), (v) => cx.go(toOne(cx, v.id))) : ''}
${b.closed && now ? html`<div data-ui class="wbbar wbwas arc" role="status"><span>Archived. You can look at it; nobody changes it.</span><button type="button" class="btn pri" onclick=${() => archive(b, false, () => again(cx))}>Bring it back</button></div>` : ''}

${b.watched ? html`<p data-ui class="wbhint" role="status">It lives on its own, and nobody writes to it. You can look at its whiteboard.</p>` : ''}
${now && (b.watched || b.closed) ? '' : now ? html`<div data-ui class="wbbar wbtools" role="toolbar" aria-label="Tools" aria-orientation="vertical">${TOOLS.map((t) => html`<button type="button" class="wbtool" aria-label=${t.name} data-tip=${`${t.name} (${t.key.toUpperCase()})${t.id === 'move' ? ', several with Shift' : ''}`} aria-pressed=${String(S.tool === t.id)} onclick=${() => { S.tool = t.id; S.from = null; cx.draw() }}>${pic(t.d)}</button>`)}</div>` : html`<div data-ui class="wbbar wbwas" role="status"><span>This is how it was ${when(S.was.at)}.</span>${b.closed ? '' : html`<button type="button" class="btn pri" onclick=${async () => { if (await ask({ title: 'Put this back?', text: 'The whiteboard becomes as it was then. How it is now is kept under “As it was”, so you can return to it.', yes: 'Put it back' })) { const id = S.was.id; S.was = null; await go(cx, () => post(`/whiteboards/${S.id}/states/${id}/back`)); fit(cx); cx.draw() } }}>Put this back</button>`}<button type="button" class="btn" onclick=${() => { S.was = null; fit(cx); cx.draw() }}>Back to now</button></div>`}
${S.tool === 'line' && now ? html`<p data-ui class="wbhint" role="status">${S.from === null ? 'Press the thing the arrow starts from.' : 'Now press the thing it goes to.'}</p>` : ''}
${S.tool === 'comment' && now ? html`<p data-ui class="wbhint" role="status">Press a thing, or a place, to comment there.</p>` : ''}

${now ? html`<div data-ui class="wbbl">${S.changes ? html`<ul class="wbpop wbch" aria-label="What changed since you looked">${here.map((h) => html`<li key=${`h${h.creature}`}><span class="wbhn">${face(h, 22)}<i class="wblive"></i></span><span><b>${who(h)}</b> ${h.doing} <small class="wbok">· now</small></span></li>`)}${b.changes.slice(0, 12).map((c) => html`<li key=${c.n}>${face(c.by, 22)}<span><b>${who(c.by)}</b> ${changeWords[c.what] ?? c.what}${c.label && c.what !== 'made' ? ` ${c.what === 'commented' || c.what === 'asked' ? `“${c.label}”` : c.label}` : ''} <small>· ${ago(c.at)}</small></span>${c.what === 'brought' && c.by.creature !== null && b.members.some((m) => m.creature === c.about) ? html`<button type="button" class="wbchip" onclick=${async () => { try { await patch(`/whiteboards/${b.id}`, { remove: [c.about] }); say('Taken off this whiteboard.'); await again(cx) } catch (err) { say(err.message || 'That did not work.', { bad: true }) } }}>Take off</button>` : ''}${c.what === 'level' && c.by.creature !== null && c.was !== undefined && b.changes.find((x) => x.what === 'level' && x.about === c.about) === c && b.members.some((m) => m.creature === c.about && m.level !== c.was) ? html`<button type="button" class="wbchip" onclick=${async () => { try { await patch(`/whiteboards/${b.id}`, { levels: { [c.about]: c.was } }); say(`Back to ${LEVELS[c.was][0].toLowerCase()}.`); await again(cx) } catch (err) { say(err.message || 'That did not work.', { bad: true }) } }}>Back to ${LEVELS[c.was][0].toLowerCase()}</button>` : ''}</li>`)}${b.changes.length ? '' : html`<li><span>Nothing changed since you looked.</span></li>`}</ul>` : ''}
<div class="wbbar"><button type="button" class="wbtb" aria-expanded=${String(S.changes)} onclick=${() => { S.changes = !S.changes; cx.draw(); if (!S.changes) void post(`/whiteboards/${S.id}/seen`).then(() => again(cx)) }}>${here.length ? html`<i class="wblive"></i>` : ''}${b.fresh ? html`<span>${b.fresh} change${b.fresh === 1 ? '' : 's'}<span class="dk"> since you looked</span></span>` : here.length ? `${here.map(who).join(', ')} ${here.length === 1 ? 'is' : 'are'} here` : 'Nothing new'}</button>${waits ? html`<span class="wbsep"></span><button type="button" class="wbtb warn" onclick=${() => nextWaiting(cx)}>${waits} wait${waits === 1 ? 's' : ''} for you</button>` : ''}</div></div>

${b.watched || b.closed ? '' : html`<form data-ui class="wbbar wbask" onsubmit=${(e, el) => { e.preventDefault(); void sendAsk(cx, el) }}>${S.askAbout !== null && itemOf(cx, S.askAbout) ? html`<button type="button" class="wbchip" aria-label="Not about this thing" onclick=${() => { S.askAbout = null; cx.draw() }}>About this ${NAMES[itemOf(cx, S.askAbout).kind].toLowerCase()} ×</button>` : ''}<label class="vh" for="wbask">Ask the agents on this whiteboard</label>${asks.list}<input id="wbask" oninput=${asks.input} onkeydown=${(e, t) => { asks.key(e, t) }} type="text" maxlength="4000" autocomplete="off" placeholder=${b.members.length ? `Ask ${b.members.length === 1 ? who(b.members[0]) : 'the agents here'} for something` : 'Put agents on it to ask them'}><button type="submit" class="wbtool go" aria-label="Ask">${pic('M5 12h14M13 6l6 6-6 6', 20)}</button></form>`}` : ''}

<div data-ui class="wbbar wbzoom"><button type="button" class="wbtool" aria-label="Smaller" onclick=${() => zoom(cx, S.z / 1.25)}>${pic('M6 12h12', 20)}</button><button type="button" class="wbtb" aria-label=${`${Math.round(S.z * 100)} percent. Show at full size`} onclick=${() => zoom(cx, 1)}>${Math.round(S.z * 100)}%</button><button type="button" class="wbtool" aria-label="Larger" onclick=${() => zoom(cx, S.z * 1.25)}>${pic('M6 12h12M12 6v12', 20)}</button><span class="wbsep"></span><button type="button" class="wbtb" onclick=${() => { fit(cx); cx.draw() }}>See all</button></div>
</div>`
}
const namedIn = (cx) => boardSub(cx).slice(1).join('/')
/** An address that names one thing (t/12) or what was said about one (c/3): that is in the middle, chosen or open. */
function toNamed(cx) {
  S.named = namedIn(cx)
  const [, what, its] = boardSub(cx), el = surf(cx), said = what === 'c' ? board(cx).threads.find((x) => x.id === Number(its)) : null, t = what === 't' ? itemOf(cx, Number(its)) : null
  if (said) {
    const s = talkAt(cx, said)
    if (!s) return
    S.sel = null; S.draft = null; S.talk = talkOf(said); S.settled = said.done; S.z = Math.min(1, Math.max(MIN_Z, (el.clientWidth - 160) / 460, (el.clientHeight - 220) / 200)); S.x = el.clientWidth / 2 - s.x * S.z; S.y = el.clientHeight / 2 - s.y * S.z
  }
  if (t && t.kind !== 'line') { S.sel = t.id; S.talk = null; S.z = Math.max(MIN_Z, Math.min(1, (el.clientWidth - 200) / t.w, (el.clientHeight - 260) / t.h)); S.x = el.clientWidth / 2 - (t.x + t.w / 2) * S.z; S.y = el.clientHeight / 2 - (t.y + t.h / 2) * S.z }
}
/** Goes to what waits for the person, one after the other. */
function nextWaiting(cx, opening = false) {
  const b = board(cx), el = surf(cx)
  const spots = [...b.items.filter((i) => i.kind === 'section' && i.data.ready).map((i) => ({ x: i.x + i.w / 2, y: i.y + i.h / 2, w: i.w, h: i.h })), ...b.threads.filter((t) => t.asks && !t.done).map((t) => ({ ...talkAt(cx, t), w: 300, h: 200, t: talkOf(t) })).filter((s) => s.x !== undefined)]
  if (!spots.length) return false
  const s = spots[(S.wait = ((S.wait ?? -1) + 1) % spots.length)]
  S.z = Math.max(MIN_Z, Math.min(1, (el.clientWidth - 160) / s.w, (el.clientHeight - 220) / s.h))
  S.x = el.clientWidth / 2 - s.x * S.z; S.y = el.clientHeight / 2 - s.y * S.z
  if (!opening) { S.talk = s.t ?? null; cx.draw() }
  return true
}

const TOOLBAR = 62 // the column of tools at the left stays free
const SIZES = [22, 19, 16, 14]
/** Long words on a note or a shape get smaller until they fit: what is cut off nobody knows of. Measured again only when something of it
 *  changed, and all of one size together: measuring between two changes makes the browser lay out everything anew each time. */
function fitWords(all) {
  let left = []
  for (const n of all) {
    const t = n.querySelector('p, span'), of = `${n.style.width} ${n.style.height} ${t.textContent}`
    if (n.dataset.fit === of || t.querySelector('.wbed')) continue
    n.dataset.fit = of; t.style.fontSize = ''; left.push([n, t])
  }
  const full = ([n, t]) => (n.classList.contains('wbnote') ? t.scrollHeight > t.clientHeight + 1 : t.offsetHeight > n.clientHeight - 12)
  for (const s of SIZES.slice(1)) { if (!left.length) return; left = left.filter(full); for (const [, t] of left) t.style.fontSize = `${s}px` }
}
const restSoon = (cx) => { clearTimeout(S.rest); S.rest = setTimeout(() => cx.draw(), 140) }
/** While the whiteboard is moved or made larger under the fingers only its place changes: what lies on it is not drawn anew until
 *  they let go, which with hundreds of things would be felt. */
function shift(cx) {
  const el = surf(cx), w = el?.querySelector('.wbw'), a = S.drawnAt
  if (!w || !a) return cx.draw()
  const grid = 28 * S.z * (S.z < 0.5 ? 4 : 1)
  w.style.transform = `translate(${S.x}px,${S.y}px) scale(${S.z})`
  el.style.backgroundSize = `${grid}px ${grid}px`; el.style.backgroundPosition = `${S.x}px ${S.y}px`
  S.shifted = true
  for (const k of el.children) {
    const x = Number.parseFloat(k.style.left), y = Number.parseFloat(k.style.top)
    if (k !== w && !Number.isNaN(x) && !Number.isNaN(y)) k.style.translate = `${(x - a.x) / a.z * S.z + S.x - x}px ${(y - a.y) / a.z * S.z + S.y - y}px`
  }
}

export function drawn(cx) {
  const el = surf(cx); if (!el) return
  if (!el.dataset.wheel) { el.dataset.wheel = '1'; el.addEventListener('wheel', (e) => wheel(cx, e), { passive: false })
    // the browser scrolls to what Tab chose outside: the whiteboard is moved there instead, so that bars and pointers stay right
    el.addEventListener('scroll', () => { const { scrollLeft: x, scrollTop: y } = el; if (!x && !y) return; el.scrollLeft = el.scrollTop = 0; S.x -= x; S.y -= y; cx.draw() })
  }
  S.w = el.clientWidth; S.h = el.clientHeight
  if (S.shifted) { shift(cx); for (const k of el.children) k.style.translate = ''; S.shifted = false }
  S.drawnAt = { x: S.x, y: S.y, z: S.z }
  fitWords(el.querySelectorAll('.wbnote, .wbshape'))
  // what can be done with a thing at the edge stays inside
  const bar = el.querySelector('.wbctx')
  if (bar && !isPhone()) { const half = bar.offsetWidth / 2 + 8, x = Number.parseFloat(bar.style.left); bar.style.left = `${Math.max(half + TOOLBAR, Math.min(S.w - half, x))}px` }
  // what runs: gone with its thing; started again when its maker changed it; put into its frame once
  for (const [id, r] of S.run) {
    const i = board(cx)?.items.find((x) => x.id === id)
    if (!i || runKey(i) === null) { S.run.delete(id); continue }
    if (runKey(i) !== r.key && !r.again) { r.again = true; void run(cx, i) }
    // another hand, its maker's too, changed what is kept in it: the running app is given it
    else if (i.kind === 'app' && r.asked && !r.t && !r.saving && i.data.kept > (r.rev ?? 0)) {
      r.rev = i.data.kept
      const to = cx.el.querySelector(`.wbrun[data-run="${id}"]`)?.firstChild?.contentWindow
      if (to) void give(S.id, id, r, to)
    }
  }
  if (!hearing) { hearing = (e) => bridge(cx, e); addEventListener('message', hearing) }
  if (!keys) { const c = (e) => onCopy(cx, e); keys = { keydown: (e) => onEscape(cx, e), copy: c, cut: c, paste: (e) => onPaste(cx, e) }; for (const k in keys) document.addEventListener(k, keys[k]) }
  for (const box of cx.el.querySelectorAll('.wbrun')) {
    const id = Number(box.dataset.run), r = S.run.get(id)
    if (r && !box.firstChild) frameIn(box, r.url, `${itemOf(cx, id)?.data.title ?? 'Its page'}, running`, () => S.run.get(id) === r)
  }
  if (S.fitted && board(cx) && S.named !== namedIn(cx)) { toNamed(cx); cx.draw() }
  if (!S.fitted && board(cx)) {
    S.fitted = true; first(cx); toNamed(cx)
    if (!board(cx).closed) void post(`/whiteboards/${S.id}/pointer`, {}).catch(() => {}); cx.draw()
  }
}
export function leave() {
  clearTimeout(S.keyT)
  for (const [id, r] of S.run) if (r.t) void keep(S.id, id, r)
  if (hearing) { removeEventListener('message', hearing); hearing = null }
  if (keys) { for (const k in keys) document.removeEventListener(k, keys[k]); keys = null }
  S = fresh()
}
