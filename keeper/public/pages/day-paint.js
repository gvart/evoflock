// Painting what the hours of a day are for: for one creature, or for everybody at once. Used by its day, by its settings and by
// the team. A page that shows it begins its own css with  @import "./day-paint.css";
//
//   dayPaint(cx, [{ c, settings, zone, lock }], { solo: true })
//
// c: the creature. settings and zone: `settings` and `timeZone` of its /settings. lock: `lock` of its /now, for one on call.
// It saves by itself, offers Undo, and calls cx.reload() after that. What is painted and not saved yet is kept in cx.state.
import { of, post } from '../lib/api.js'
import { creature } from '../lib/creature.js'
import { nameOf, refresh } from '../lib/house.js'
import { menuFor } from '../lib/menu.js'
import { KINDS } from '../lib/parts.js'
import { icon, isPhone, say } from '../lib/ui.js'
import { html } from '../lib/view.js'

const QUARTERS = 96
const MEANS = { sleep: 'It sorts its memories. A message waits until morning, unless you wake it.', rest: 'It talks with others, draws, or does something of its own.', work: 'It goes on with its jobs and projects.', anything: 'It chooses for itself, work or something of its own.' }
export const LOOK = {
  sleep: { pic: 'M12.500 3a7 7 0 1 0 4.500 11A6 6 0 0 1 12.500 3z', bg: 'var(--slot-sleep)', ink: 'var(--slot-ink)', key: 's' },
  rest: { pic: 'M4 7h9v5a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4zM13 8h2a2 2 0 0 1 0 4h-2M7 2.500v2M10 2.500v2', bg: 'var(--slot-rest)', ink: 'var(--slot-ink)', key: 'r' },
  work: { pic: 'M11 4l5 5M12.500 5.500L4 14l2 2 8.500-8.500M9 3.500l4-1 4.500 4.500-1 1.500', bg: 'var(--slot-work)', ink: 'var(--slot-ink)', key: 'w' },
  anything: { pic: 'M10 3v14M3 10h14M5 5l10 10M15 5L5 15', bg: 'var(--slot-any)', ink: 'var(--slot-any-ink)', key: 'a' },
}
const hm = (q) => `${String(Math.floor(q / 4) % 24).padStart(2, '0')}:${String((q % 4) * 15).padStart(2, '0')}`
const quarter = (t) => { const [h, m] = t.split(':').map(Number); return h * 4 + Math.floor(m / 15) }

/** A schedule as 96 quarters of an hour: [{kind, profile}]. */
export function slotsOf(schedule) {
  const out = Array(QUARTERS).fill(null)
  for (const { start, end, kind = null, profile } of schedule) {
    const a = quarter(start), n = (quarter(end) - a + QUARTERS) % QUARTERS || QUARTERS
    for (let i = 0; i < n; i++) out[(a + i) % QUARTERS] = { kind, profile }
  }
  return out.map((s) => s ?? { kind: null })
}
/** The other way round. What was not painted keeps its profile and says so. */
export function partsOf(slots) {
  const out = []
  slots.forEach((s, q) => {
    const last = out.at(-1)
    if (last && last.kind === s.kind && last.profile === s.profile) return
    out.push({ start: hm(q), kind: s.kind, profile: s.profile })
  })
  return out.map((p, i) => ({ start: p.start, end: out[(i + 1) % out.length].start, kind: p.kind, ...(p.profile ? { profile: p.profile } : {}) }))
}
/** What is seen of a quarter: an hour that nobody spoke about is free, or sleep when it never wakes in it. */
export const kindOf = (s) => s.kind ?? (s.profile === 'asleep' ? 'sleep' : 'anything')
/** The kinds of one hour in the order they come, each once in a row. */
const hourOf = (slots, h) => slots.slice(h * 4, h * 4 + 4).map(kindOf).filter((k, i, l) => k !== l[i - 1])
const most = (slots, h) => { const l = slots.slice(h * 4, h * 4 + 4).map(kindOf); return l.reduce((a, b) => (l.filter((x) => x === b).length > l.filter((x) => x === a).length ? b : a)) }
const paper = (slots, h) => { const l = slots.slice(h * 4, h * 4 + 4).map((s) => LOOK[kindOf(s)].bg); return l.every((x) => x === l[0]) ? l[0] : `linear-gradient(90deg,${l.map((x, i) => `${x} ${i * 25}% ${(i + 1) * 25}%`).join(',')})` }
/** A day as a thin line of its 24 hours, for lists. */
export const dayStrip = (slots) => html`<span class="dst" aria-hidden="true">${Array.from({ length: 24 }, (_, h) => html`<i style=${`background:${paper(slots, h)}`}></i>`)}</span>`
/** "7 h sleep, 8 h work" */
export function dayWords(slots) {
  const n = (k) => slots.filter((s) => kindOf(s) === k).length / 4
  return Object.keys(KINDS).filter(n).map((k) => `${n(k)} h ${KINDS[k].name.toLowerCase()}`).join(', ')
}

const hourIn = (zone) => Number(new Intl.DateTimeFormat('en-GB', { timeZone: zone, hour: '2-digit', hourCycle: 'h23' }).format(new Date()))
const held = (cx) => (cx.state.paint ??= { brush: 'work', row: 0, hour: null, edits: new Map(), calls: new Map(), locks: new Map(), stroke: null, last: null, words: '', undo: null, waiting: 0, queue: Promise.resolve() })
const slotsNow = (p, it) => p.edits.get(it.c.id) ?? slotsOf(it.settings.schedule)
const callNow = (p, it) => p.calls.get(it.c.id) ?? it.settings.onCall === true
const lockNow = (p, it) => (p.locks.has(it.c.id) ? p.locks.get(it.c.id) : it.lock?.how ?? null)
const clean = (p) => { for (const m of [p.edits, p.calls, p.locks]) m.clear() }
let live = null // the painter that is on the page: the right-click menu asks it

/** One after the other, so that a quick second stroke never overtakes the first. `run` gives back how to undo it, or null. */
function send(cx, p, words, run) {
  p.words = words; p.undo = null; p.waiting++
  cx.draw()
  p.queue = p.queue.then(async () => {
    try { p.undo = await run() } catch (err) { p.words = ''; clean(p); if (err.status !== 401) say(err.message, { bad: true }) }
    if (--p.waiting) return
    await Promise.all([refresh(), cx.reload()])
    // painted again meanwhile: that is still to be saved, and stays on the page
    if (!p.waiting && !p.stroke) { clean(p) }
    cx.draw()
  })
}
/** Sends steps for one or many. Gives what undoes them. */
async function many(p, items, steps) {
  const r = await post('/many', { steps }), bad = r.results.filter((x) => !x.ok)
  for (const b of bad) { p.edits.delete(b.creature); p.calls.delete(b.creature) }
  if (bad.length) say(bad.map((b) => `${nameOf(items.find((i) => i.c.id === b.creature)?.c) || 'One'}: ${b.error}`).join(' '), { bad: true })
  if (bad.length === steps.length) p.words = ''
  return r.undo?.length ? () => many(p, items, r.undo).then(() => null) : null
}
/** `whole`: exactly this day. Else only the quarters that were painted here go onto the day as it is now: another window may have changed the others. */
function saveDays(cx, p, items, ids, words, whole = false) {
  const days = ids.map((id) => { const to = p.edits.get(id), seen = slotsOf(items.find((i) => i.c.id === id).settings.schedule); return { id, to, mine: to.map((s, q) => s.kind !== seen[q].kind || s.profile !== seen[q].profile) } })
  send(cx, p, words, async () => many(p, items, await Promise.all(days.map(async ({ id, to, mine }) => {
    const now = whole ? to : slotsOf((await of(id).get('/settings')).settings.schedule)
    return { creature: id, do: 'day', schedule: partsOf(to.map((s, q) => (mine[q] ? s : now[q]))), onCall: null }
  }))))
}
const changed = (it) => `${nameOf(it.c)}’s day is changed.`

/** Paints whole hours of one row; true when something is different now. */
function paint(p, it, hours, kind) {
  const was = slotsNow(p, it), next = was.map((s, q) => (hours.includes(Math.floor(q / 4)) && s.kind !== kind ? { kind } : s))
  if (next.every((s, q) => s === was[q])) return false
  p.edits.set(it.c.id, next)
  return true
}
const cellAt = (t) => { const c = t?.closest?.('[data-c]'); return c ? c.dataset.c.split('-').map(Number) : null }
function hit(cx, p, items, at) {
  if (!at) return
  const [row, h] = at, from = p.last?.[0] === row ? p.last[1] : h, hours = []
  for (let i = Math.min(from, h); i <= Math.max(from, h); i++) hours.push(i)
  p.last = at; p.row = row; p.hour = h
  if (paint(p, items[row], hours, p.brush)) { p.stroke.add(items[row].c.id); cx.draw() }
}
function lift(cx, p, items) {
  if (!p.stroke) return
  const ids = [...p.stroke]
  p.stroke = null
  if (ids.length) saveDays(cx, p, items, ids, ids.length === 1 ? changed(items.find((i) => i.c.id === ids[0])) : `${ids.length} days are changed.`)
}
function press(cx, p, items, row, h) { p.stroke = new Set(); p.last = null; hit(cx, p, items, [row, h]); lift(cx, p, items) }

const STEPS = { ArrowLeft: [0, -1], ArrowRight: [0, 1], ArrowUp: [-1, 0], ArrowDown: [1, 0], Home: [0, -23], End: [0, 23] }
function keys(e, box, cx, p, items) {
  const at = cellAt(e.target), d = STEPS[e.key]
  if (!at || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return
  if (d) {
    e.preventDefault()
    let row = at[0] + d[0]
    while (items[row] && callNow(p, items[row])) row += d[0] || 1 // one on call has no hours to paint
    p.row = items[row] ? row : at[0]; p.hour = Math.max(0, Math.min(23, at[1] + d[1]))
    cx.draw(); box.querySelector(`[data-c="${p.row}-${p.hour}"]`)?.focus()
  } else if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); if (!e.repeat) press(cx, p, items, ...at) }
}

const setCall = (cx, p, items, it, on) => { p.calls.set(it.c.id, on); send(cx, p, on ? `${nameOf(it.c)} is on call. Its hours are kept.` : `${nameOf(it.c)} lives by its hours again.`, () => many(p, items, [{ creature: it.c.id, do: 'day', schedule: null, onCall: on }])) }
function setLock(cx, p, it, how) {
  const was = it.lock?.how ?? null, put = (h) => of(it.c.id).post('/command', { do: 'lock-set', how: h })
  p.locks.set(it.c.id, how)
  send(cx, p, how ? `${nameOf(it.c)} never changes now. After every job it is as before.` : `${nameOf(it.c)} may change again.`, async () => { await put(how); return () => put(was).then(() => null) })
}

menuFor('slot', (el) => {
  const at = cellAt(el)
  if (!live || !at) return null
  const { cx, p, items } = live, it = items[at[0]], h = at[1], kind = most(slotsNow(p, it), h), all = items.filter((x) => !callNow(p, x))
  const go = (list, hours, k, words) => { const ids = list.filter((x) => paint(p, x, hours, k)).map((x) => x.c.id); if (ids.length) saveDays(cx, p, items, ids, words) }
  return { title: `${nameOf(it.c)}, ${hm(h * 4)}`, items: [
    ...Object.entries(KINDS).map(([k, v]) => ({ icon: LOOK[k].pic, text: v.name, key: LOOK[k].key, do: () => go([it], [h], k, changed(it)) })), '-',
    { icon: 'day', text: 'The whole day like this', key: 'd', do: () => go([it], Array.from({ length: 24 }, (_, i) => i), kind, changed(it)) },
    ...(all.length > 1 ? [{ icon: 'people', text: 'This hour for everyone', key: 'e', do: () => go(all, [h], kind, `Everyone: ${hm(h * 4)} is ${KINDS[kind].name.toLowerCase()} now.`) },
      { icon: 'copy', text: `Everyone lives like ${nameOf(it.c)}`, key: 'l', do: () => {
        const day = slotsNow(p, it).map((s) => ({ kind: kindOf(s) })), ids = all.filter((x) => x !== it).map((x) => x.c.id)
        for (const id of ids) p.edits.set(id, day)
        saveDays(cx, p, items, ids, `Everyone lives like ${nameOf(it.c)} now.`, true)
      } }] : []),
  ] }
})

function cells(p, it, row) {
  const slots = slotsNow(p, it), name = nameOf(it.c)
  return html`<div class="dcs">${Array.from({ length: 24 }, (_, h) => { const kind = most(slots, h); return html`<button type="button" class="dcl" data-c=${`${row}-${h}`} data-cx="slot" tabindex=${p.row === row && p.hour === h ? 0 : -1} aria-label=${`${name}, ${hm(h * 4)}, ${hourOf(slots, h).map((k) => KINDS[k].name).join(', then ')}`} style=${`background:${paper(slots, h)};color:${LOOK[kind].ink}`}>${icon(LOOK[kind].pic, 18)}<i aria-hidden="true">${h}</i></button>` })}</div>`
}
const waits = (cx, p, it) => html`<div class="ocr">${icon('talk', 22)}<b>Sleeps until somebody writes to it</b><label><input type="checkbox" ?checked=${lockNow(p, it) !== null} ?disabled=${p.waiting > 0} onchange=${(_e, b) => setLock(cx, p, it, b.checked ? 'all' : null)}>Never changes</label></div>`
function little(p, it) {
  const slots = slotsNow(p, it), h = slots.filter((s) => kindOf(s) === 'sleep').length / 4, name = nameOf(it.c)
  if (callNow(p, it) || h >= 4 || !slots.some((s) => s.kind)) return ''
  return html`<p class="dlw" key=${`w${it.c.id}`}>${icon('warn', 20)}<span>${h ? `${name} has only ${h} h of sleep. It needs about 4 to sort its memories.` : `${name} has no hours for sleep. Its long sleep then comes in the night, from ${hm(it.settings.nightStartHour * 4)} on.`}</span></p>`
}

export function dayPaint(cx, items, { solo = false } = {}) {
  const p = held(cx)
  live = { cx, p, items }
  const zones = new Set(items.map((i) => i.zone)), now = zones.size === 1 ? hourIn(items[0].zone) : null
  p.hour ??= now ?? 12
  if (!items[p.row] || callNow(p, items[p.row])) p.row = Math.max(0, items.findIndex((i) => !callNow(p, i)))
  const none = items.every((i) => callNow(p, i))
  const call = (it, label) => (it.c.mode === 'alone' ? html`<span class="oct sm">Lives alone</span>` : html`<label class="oct"><input type="checkbox" aria-label=${solo ? null : `On call, ${nameOf(it.c)}`} ?checked=${callNow(p, it)} ?disabled=${p.waiting > 0} onchange=${(_e, b) => setCall(cx, p, items, it, b.checked)}>${label}</label>`)
  return html`<div class=${`dpt${solo ? ' solo' : ''}`}>${solo && items[0].c.mode !== 'alone' ? call(items[0], 'On call: it sleeps until somebody writes to it') : ''}
${solo && none ? '' : html`<div role="group" aria-label="What to set" class="dbs">${Object.entries(KINDS).map(([k, v]) => html`<button type="button" class="dbr" aria-pressed=${String(p.brush === k)} onclick=${() => { p.brush = k; cx.draw() }}><span aria-hidden="true" class="dbi" style=${`background:${LOOK[k].bg};color:${LOOK[k].ink}`}>${icon(LOOK[k].pic, 20)}</span>${v.name}</button>`)}</div>`}
<div class="dgr" role="group" aria-label="The day, one slot for each hour. Move with the arrow keys, set with space."
 onpointerdown=${(e, box) => { const at = cellAt(e.target); if (e.button || !at) return; p.stroke = new Set(); p.last = null; try { box.setPointerCapture(e.pointerId) } catch { /* a finger that is up already */ } hit(cx, p, items, at) }}
 onpointermove=${(e) => { if (p.stroke) hit(cx, p, items, cellAt(document.elementFromPoint(e.clientX, e.clientY))) }}
 onpointerup=${() => lift(cx, p, items)} onpointercancel=${() => lift(cx, p, items)}
 onclick=${(e) => { const at = cellAt(e.target); if (at && e.detail === 0) press(cx, p, items, ...at) }}
 onkeydown=${(e, box) => keys(e, box, cx, p, items)}>
<div class="dhr" aria-hidden="true"><div class="dcs">${Array.from({ length: 24 }, (_, h) => html`<span class=${h === now ? 'now' : ''}>${h}</span>`)}</div>${solo ? '' : html`<span class="sm">On call</span>`}</div>
${items.map((it, i) => html`<div class="dro" key=${it.c.id}>${solo ? '' : html`<a class="dwh" data-cx="creature" data-id=${it.c.id} href=${cx.href('home', { c: it.c.id })}>${creature(it.c, isPhone() ? 40 : 46, { awake: it.c.awake })}<span class="el">${nameOf(it.c)}</span></a>`}${callNow(p, it) ? waits(cx, p, it) : cells(p, it, i)}${solo ? '' : call(it, html`<span class="dcw" aria-hidden="true">On call</span>`)}</div>`)}</div>
<p role="status" class="dsy"><span>${p.words}</span>${p.words && p.undo ? html`<button type="button" class="tx" onclick=${() => { const u = p.undo; send(cx, p, 'Taken back.', async () => { await u(); clean(p); return null }) }}>Undo</button>` : ''}</p>
${none ? '' : html`<ul class="dlg2" aria-label="What the hours mean">${Object.entries(MEANS).map(([k, t]) => html`<li><i aria-hidden="true" style=${`background:${LOOK[k].bg}`}></i><span><b>${KINDS[k].name}</b> ${t}</span></li>`)}</ul><p class="sm">Outside of sleep, a message or a job from you wakes it early.</p>`}
${items.map((it) => little(p, it))}</div>`
}
