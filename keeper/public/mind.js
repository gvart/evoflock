// Mind: its memories as a map (a list on a phone) with time travel, what it believes, its mood, and whether it is its own.
import { draw } from './graph.js'
import { $, el, getJson, clock, dateShort, when, midnight, DAY, HOUR, sig } from './util.js'
import { S } from './app.js'

let tab = 'memories'
let brain = null, self = null, origins = null
let picked = null
let query = '', at = null
let timer = null
let view = { x: 0, y: 0, w: 600, h: 400 } // the part of the map in sight

function setView(v) {
  const w = Math.min(Math.max(v.w, 120), 600), h = w * (400 / 600)
  view = { w, h, x: Math.min(Math.max(v.x, -w / 2), 600 - w / 2), y: Math.min(Math.max(v.y, -h / 2), 400 - h / 2) }
  $('graph').setAttribute('viewBox', `${view.x.toFixed(1)} ${view.y.toFixed(1)} ${view.w.toFixed(1)} ${view.h.toFixed(1)}`)
  $('g-in').disabled = view.w <= 120
  $('g-out').disabled = view.w >= 600
}
function zoomMap(f, cx = view.x + view.w / 2, cy = view.y + view.h / 2) {
  const w = view.w * f, h = view.h * f
  setView({ x: cx - ((cx - view.x) / view.w) * w, y: cy - ((cy - view.y) / view.h) * h, w, h })
}

const strengthWords = (s) => (s < 0.35 ? 'faint' : s < 0.7 ? 'growing' : 'strong')
const LINK_WORDS = { supports: 'supports', contradicts: 'contradicts', 'part-of': 'part of', associated: 'linked' }

export function initMind() {
  for (const b of document.querySelectorAll('[data-mt]')) b.addEventListener('click', () => setTab(b.dataset.mt))
  const tabs = [...document.querySelectorAll('[data-mt]')]
  for (const b of tabs) b.addEventListener('keydown', (e) => {
    const i = tabs.indexOf(b)
    const j = e.key === 'ArrowRight' ? (i + 1) % tabs.length : e.key === 'ArrowLeft' ? (i + tabs.length - 1) % tabs.length : e.key === 'Home' ? 0 : e.key === 'End' ? tabs.length - 1 : -1
    if (j >= 0) { e.preventDefault(); tabs[j].focus(); setTab(tabs[j].dataset.mt) }
  })
  $('g-in').addEventListener('click', () => zoomMap(0.7))
  $('g-out').addEventListener('click', () => zoomMap(1 / 0.7))
  $('g-fit').addEventListener('click', () => setView({ x: 0, y: 0, w: 600, h: 400 }))
  const svg = $('graph')
  const toMap = (e) => { const r = svg.getBoundingClientRect(); return [view.x + ((e.clientX - r.left) / r.width) * view.w, view.y + ((e.clientY - r.top) / r.height) * view.h] }
  svg.addEventListener('wheel', (e) => { e.preventDefault(); const [cx, cy] = toMap(e); zoomMap(e.deltaY > 0 ? 1.15 : 1 / 1.15, cx, cy) }, { passive: false })
  let drag = null
  svg.addEventListener('pointerdown', (e) => { if (e.target.closest('circle')) return; drag = { x: e.clientX, y: e.clientY, v: view }; svg.setPointerCapture(e.pointerId); svg.classList.add('is-drag') })
  svg.addEventListener('pointermove', (e) => {
    if (!drag) return
    const r = svg.getBoundingClientRect()
    setView({ ...drag.v, x: drag.v.x - ((e.clientX - drag.x) / r.width) * drag.v.w, y: drag.v.y - ((e.clientY - drag.y) / r.height) * drag.v.h })
  })
  const stop = () => { drag = null; svg.classList.remove('is-drag') }
  svg.addEventListener('pointerup', stop)
  svg.addEventListener('pointercancel', stop)
  $('mem-search').addEventListener('input', () => { query = $('mem-search').value.trim(); clearTimeout(timer); timer = setTimeout(loadBrain, 250) })
  $('mem-time').addEventListener('input', () => {
    const r = brain?.range
    const v = Number($('mem-time').value)
    const now = S.now?.at ?? Date.now()
    at = v >= 100 || !r?.first ? null : Math.round(r.first + ((now - r.first) * v) / 100)
    $('mem-time-label').textContent = at === null ? 'today' : dateShort(at)
    clearTimeout(timer); timer = setTimeout(loadBrain, 200)
  })
}

function setTab(t) {
  tab = t
  for (const b of document.querySelectorAll('[data-mt]')) { b.setAttribute('aria-selected', String(b.dataset.mt === t)); b.tabIndex = b.dataset.mt === t ? 0 : -1 }
  for (const id of ['memories', 'beliefs', 'origins']) $(`mp-${id}`).hidden = id !== t
  if (t === 'memories') loadBrain()
  if (t === 'beliefs') loadSelf()
  if (t === 'origins') loadOrigins()
}

export function showMind(sub) { setTab(['memories', 'beliefs', 'origins'].includes(sub) ? sub : tab) }

function off(down) { $('mind-off').hidden = !down }

// ---- memories
async function loadBrain() {
  const p = new URLSearchParams()
  if (query) p.set('q', query)
  if (at !== null) p.set('at', String(at))
  let d
  try { d = await getJson(`/api/brain?${p}`) } catch { off(true); return }
  off(d.brain !== 'ok')
  if (d.brain !== 'ok') { brain = null; drawMemories(); return }
  if (sig(d) === sig(brain)) return
  brain = d
  drawMemories()
}

function drawMemories() {
  const nodes = brain?.nodes ?? []
  const links = brain?.links ?? []
  const t = S.now?.at ?? Date.now()
  const live = nodes.filter((n) => !n.archived)
  const beliefs = live.filter((n) => n.kind === 'belief').length
  $('mind-sum').textContent = brain
    ? `${live.length} ${live.length === 1 ? 'memory' : 'memories'}${beliefs ? `, ${beliefs} of them ${beliefs === 1 ? 'a belief' : 'beliefs'}` : ''}${query ? ` matching “${query}”` : ''}${at !== null ? ` as it was on ${dateShort(at)}` : ''}.${brain.truncated?.nodes ? ' Only the strongest are shown.' : ''}`
    : ''
  $('mem-first').textContent = brain?.range?.first ? `${dateShort(brain.range.first)}` : ''
  $('mem-last').textContent = 'today'
  if (picked !== null && !nodes.some((n) => n.id === picked)) picked = null
  if (picked === null && nodes.length) picked = [...nodes].sort((a, b) => b.createdAt - a.createdAt)[0].id
  const svg = $('graph')
  setView(view)
  {
    draw(svg, nodes, links, { selected: picked, onPick: (n) => { picked = n.id; drawMemories() } })
    for (const c of svg.querySelectorAll('circle[data-node]')) {
      c.setAttribute('tabindex', '0')
      c.setAttribute('role', 'button')
      const n = nodes.find((x) => String(x.id) === c.dataset.node)
      c.setAttribute('aria-label', `${n?.kind ?? 'memory'}: ${n?.text ?? ''}`)
      c.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); picked = Number(c.dataset.node); drawMemories() } })
    }
  }
  pickPanel(nodes.find((n) => n.id === picked), nodes, links, t)
  // the phone list, newest first
  const today = midnight(t)
  $('mem-list').replaceChildren(...[...nodes].sort((a, b) => b.createdAt - a.createdAt).slice(0, 80).map((n) => {
    const li = el('li', n.createdAt >= today ? 'is-new' : '')
    const b = el('button')
    b.type = 'button'
    b.dataset.node = String(n.id)
    const k = el('span', `mem-k${n.kind === 'belief' ? ' is-belief' : ''}`)
    k.append(el('span', '', `${n.kind === 'belief' ? 'belief' : n.kind === 'episode' ? 'memory' : n.kind}${n.createdAt >= today ? ' · new today' : ''}${n.archived ? ' · let go' : ''}`), el('time', '', n.createdAt >= today ? clock(n.createdAt) : dateShort(n.createdAt)))
    const bar = el('div', 'bar mem-bar'); const f = el('i', 'bar-fill'); f.style.setProperty('--w', `${Math.round((n.strength ?? 0.5) * 100)}%`); bar.append(f)
    b.append(k, el('p', 'mem-text', n.text), bar)
    const ls = links.filter((l) => l.from === n.id || l.to === n.id)
    if (ls.length) {
      const o = ls[0], other = nodes.find((x) => x.id === (o.from === n.id ? o.to : o.from))
      b.append(el('p', 'mem-links', `${LINK_WORDS[o.kind] ?? 'linked'} “${other?.text ?? '…'}”${ls.length > 1 ? ` · ${ls.length - 1} more link${ls.length > 2 ? 's' : ''}` : ''}`))
    }
    b.addEventListener('click', () => { picked = n.id; li.append(originBox(n.id)); b.disabled = true })
    li.append(b)
    return li
  }))
}

function pickPanel(n, nodes, links, t) {
  const box = $('mem-pick')
  if (!n) { box.replaceChildren(el('p', 't2', brain ? 'No memories here yet.' : '')); return }
  const kids = [el('h2', '', 'Selected memory'), el('p', 'mp-text', n.text)]
  const s = typeof n.strength === 'number' ? n.strength : 0.5
  const head = el('div', 'mp-strength'); head.append(el('span', '', 'How strong'), el('span', 't2', strengthWords(s)))
  const bar = el('div', 'bar'); const f = el('i', 'bar-fill'); f.style.setProperty('--w', `${Math.round(s * 100)}%`); bar.append(f)
  kids.push(head, bar, el('p', 'mp-meta', `${n.kind === 'belief' ? 'A belief' : 'A memory'}, formed ${when(n.createdAt, t).replace(/^./, (c) => c.toLowerCase())}${n.archived ? ' · since let go' : ''}`))
  const ls = links.filter((l) => l.from === n.id || l.to === n.id)
  if (ls.length) {
    kids.push(el('h3', '', 'Connected to'))
    const ul = el('ul', 'mp-links')
    for (const l of ls.slice(0, 8)) {
      const other = nodes.find((x) => x.id === (l.from === n.id ? l.to : l.from))
      if (!other) continue
      const li = el('li')
      const b = el('button', '', other.text)
      b.type = 'button'
      b.addEventListener('click', () => { picked = other.id; drawMemories() })
      li.append(b, el('span', '', l.from === n.id ? (LINK_WORDS[l.kind] ?? 'linked') : l.kind === 'supports' ? 'supported by' : (LINK_WORDS[l.kind] ?? 'linked')))
      ul.append(li)
    }
    kids.push(ul)
  }
  kids.push(originBox(n.id))
  box.replaceChildren(...kids)
}

/** "Where did this come from?": the memories and wakes it grew out of. */
function originBox(id) {
  const box = el('div', 'mp-origin')
  const b = el('button', 'link-btn', 'Where did this come from?')
  b.type = 'button'
  b.addEventListener('click', async () => {
    b.disabled = true
    let d
    try { d = await getJson(`/api/brain/nodes/${id}/origin`) } catch { box.append(el('p', 'small is-err', 'Its origin can’t be read right now.')); b.disabled = false; return }
    const ol = el('ol')
    const walk = (o, depth) => {
      for (const s of o.sources ?? []) {
        const li = el('li')
        li.append(document.createTextNode(s.node?.text ?? ''), el('span', '', `${s.node?.kind === 'belief' ? 'a belief' : 'a memory'}${s.wake ? ` · from the ${s.wake.kind === 'sleep' ? 'long sleep' : 'wake'} at ${clock(s.wake.startedAt)} ${dateShort(s.wake.startedAt)}` : ''}`))
        ol.append(li)
        if (depth < 3) walk(s, depth + 1)
      }
    }
    walk(d, 0)
    for (const e of d.wakeEpisodes ?? []) { const li = el('li'); li.append(document.createTextNode(e.text), el('span', '', 'from the same wake')); ol.append(li) }
    if (d.wake) { const li = el('li'); li.append(document.createTextNode(`The ${d.wake.kind === 'sleep' ? 'long sleep' : 'wake'} at ${clock(d.wake.startedAt)}, ${dateShort(d.wake.startedAt)}`), el('span', '', d.wake.note ?? d.wake.reason ?? '')); ol.append(li) }
    for (const r of d.revisions ?? []) { const li = el('li'); li.append(document.createTextNode(`Rewritten: “${r.after}”`), el('span', '', r.why ? `because ${r.why}` : '')); ol.append(li) }
    if (!ol.childElementCount) ol.append(el('li', '', 'It formed this on its own, from nothing earlier that it kept.'))
    b.remove()
    box.append(ol)
  })
  box.append(b)
  return box
}

// ---- beliefs and mood
const NS = 'http://www.w3.org/2000/svg'
const mk = (tag, a) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(a)) e.setAttribute(k, String(v)); return e }
const firmWords = (s) => (s < 0.35 ? 'held loosely' : s < 0.7 ? 'held fairly firmly' : 'held firmly')

/** A ring that fills with how firmly a belief is held. */
function ring(s) {
  const svg = mk('svg', { viewBox: '0 0 44 44', class: 'bl-ring', role: 'img', 'aria-label': firmWords(s) })
  const c = 2 * Math.PI * 18
  svg.append(mk('circle', { cx: 22, cy: 22, r: 18, class: 'bl-ring-track' }), mk('circle', { cx: 22, cy: 22, r: 18, class: 'bl-ring-fill', 'stroke-dasharray': `${(c * s).toFixed(1)} ${c.toFixed(1)}`, transform: 'rotate(-90 22 22)' }))
  const tx = mk('text', { x: 22, y: 26.5, class: 'bl-ring-n' }); tx.textContent = String(Math.round(s * 100)); svg.append(tx)
  return svg
}

/** Its life with a belief: formed, each change, now; dots placed by time. */
function history(b, t) {
  const from = b.createdAt ?? b.revisions?.[0]?.at ?? t
  const span = Math.max(t - from, 1)
  const box = el('div', 'bl-hist')
  const line = el('div', 'bl-hist-line')
  const dot = (at, cls, label) => { const d = el('span', `bl-dot ${cls}`); d.style.setProperty('left', `${Math.min(100, Math.max(0, ((at - from) / span) * 100))}%`); d.title = label; return d }
  line.append(dot(from, 'is-born', `formed ${dateShort(from)}`), ...(b.revisions ?? []).map((r) => dot(r.at, 'is-change', `changed ${dateShort(r.at)} ${clock(r.at)}`)), dot(t, 'is-now', 'now'))
  const ends = el('div', 'bl-hist-ends small t2'); ends.append(el('span', '', `formed ${dateShort(from)}`), el('span', '', b.revisions?.length ? `changed ${b.revisions.length === 1 ? 'once' : `${b.revisions.length} times`}` : 'never changed'))
  box.append(line, ends)
  return box
}

async function loadSelf() {
  let d
  try { d = await getJson('/api/self') } catch { off(true); return }
  off(d.brain !== 'ok')
  self = d.brain === 'ok' ? d : null
  const t = S.now?.at ?? Date.now()
  const id = self?.identity?.[0]
  $('identity').textContent = id ? `“${id.text}”` : 'It hasn’t said who it is yet.'
  $('identity-meta').textContent = id ? `Rewritten ${self.identity.length - 1 === 1 ? 'once' : `${self.identity.length - 1} times`} · last on ${dateShort(id.createdAt)}` : ''
  $('beliefs').replaceChildren(...(self?.beliefs ?? []).slice(0, 30).map((b) => {
    const s = typeof b.strength === 'number' ? b.strength : 0.5
    const li = el('li', `bl-card${s >= 0.7 ? ' is-firm' : s < 0.35 ? ' is-loose' : ''}`)
    li.dataset.node = String(b.id)
    const top = el('div', 'bl-top')
    top.append(el('p', 'bl-text', b.text), ring(s))
    li.append(top)
    const last = b.revisions?.at(-1)
    if (last && last.at > t - DAY) li.append(el('p', 'bl-shift', `Changed ${last.at >= midnight(t) ? 'today' : 'last night'}${last.why ? `: “${last.why}”` : ''}`))
    li.append(history(b, t))
    const why = el('button', 'link-btn', 'How it got here')
    why.type = 'button'
    why.setAttribute('aria-expanded', 'false')
    why.addEventListener('click', () => {
      const open = li.querySelector('.bl-why')
      if (open) { open.remove(); why.setAttribute('aria-expanded', 'false'); return }
      const box = el('ol', 'bl-why')
      if (b.revisions?.length) for (const r of b.revisions) { const p = el('li'); p.append(el('time', '', `${dateShort(r.at)} ${clock(r.at)}`), el('q', 'is-before', r.before), el('q', '', r.after), r.why ? el('span', 'small t2', `because ${r.why}`) : ''); box.append(p) }
      else box.append(el('li', 't2', 'It has held this since it formed it, unchanged.'))
      if (b.revisionsTruncated) box.append(el('li', 'small t2', 'Only its latest changes are shown.'))
      li.append(box)
      why.setAttribute('aria-expanded', 'true')
    })
    li.append(why)
    return li
  }))
  if (!self?.beliefs?.length) $('beliefs').replaceChildren(el('li', 't2', 'No beliefs yet. They form in its long sleep.'))
  moodChart(self?.mood ?? [], t)
}

/** Mood over the stretch it has data for (at least six hours), not a fixed week with a squiggle at the edge. */
function moodChart(moods, t) {
  const svg = $('mood-chart')
  const pts = moods.filter((m) => typeof m.valence === 'number')
  const first = pts[0]?.at ?? t
  const from = Math.min(first - (t - first) * 0.04, t - 6 * HOUR)
  const span = t - from
  const W = 600, H = 180
  const x = (at) => ((at - from) / span) * W
  const y = (v) => H / 2 - v * (H / 2 - 12)
  svg.replaceChildren()
  svg.append(mk('rect', { class: 'mz-good', x: 0, y: 0, width: W, height: H / 2 }), mk('line', { class: 'grid', x1: 0, x2: W, y1: H / 2, y2: H / 2 }))
  if (pts.length) {
    const line = (key) => pts.filter((m) => typeof m[key] === 'number').map((m) => `${x(m.at).toFixed(1)},${y(m[key]).toFixed(1)}`)
    const pl = line('valence')
    // a step line: a mood holds until the next one
    const step = (arr) => arr.map((p, i) => (i ? `${p.split(',')[0]},${arr[i - 1].split(',')[1]} ${p}` : p)).join(' ') + ` ${W},${arr.at(-1).split(',')[1]}`
    svg.append(mk('polygon', { class: 'pl-area', points: `${pl[0].split(',')[0]},${H / 2} ${step(pl)} ${W},${H / 2}` }))
    svg.append(mk('polyline', { class: 'li', points: step(line('arousal').length ? line('arousal') : pl) }))
    svg.append(mk('polyline', { class: 'pl', points: step(pl) }))
    for (const p of pl) { const [cx, cy] = p.split(','); svg.append(mk('circle', { class: 'pl-dot', cx, cy, r: 3.5 })) }
  }
  const days = span > 2 * DAY
  const marks = [0, 0.25, 0.5, 0.75, 1].map((f) => from + f * span)
  $('mood-axis').replaceChildren(...marks.map((m, i) => { const li = el('li', '', i === 4 ? 'now' : days ? dateShort(m) : clock(m)); li.style.setProperty('left', `${i * 25}%`); return li }))
  $('mw-span').textContent = pts.length ? `${pts.length} reading${pts.length === 1 ? '' : 's'} since ${days ? dateShort(first) : clock(first)}. Above the line it felt pleasant, below unpleasant.` : 'No mood recorded yet.'
  svg.setAttribute('aria-label', `Its mood over ${days ? `${Math.round(span / DAY)} days` : `${Math.round(span / HOUR)} hours`}`)
  const shifts = []
  for (let i = moods.length - 1; i > 0 && shifts.length < 5; i--) if (moods[i].label !== moods[i - 1].label) shifts.push(moods[i])
  $('mood-shifts').replaceChildren(...shifts.map((m) => {
    const li = el('li'); const p = el('span'); p.append('became ', el('em', '', m.label), m.note ? ` · ${m.note}` : '')
    li.append(el('time', '', midnight(m.at) === midnight(t) ? clock(m.at) : dateShort(m.at)), p); return li
  }))
  if (!shifts.length) $('mood-shifts').replaceChildren(el('li', 't2', 'No shifts yet.'))
}

// ---- is it its own? One timeline of what grew in it, oldest first.
async function loadOrigins() {
  let d
  try { d = await getJson('/api/origins') } catch { off(true); return }
  off(d.brain !== 'ok')
  origins = d.brain === 'ok' ? d : null
  const pj = origins?.projects ?? [], op = origins?.opinions ?? [], hb = origins?.habits ?? []
  const own = pj.filter((p) => p.origin === 'own').length
  const stat = (big, small, text, cls) => { const d = el('div', `og-stat ${cls}`); const b = el('b', '', big); if (small) b.append(el('small', '', ` ${small}`)); d.append(b, el('p', 't2', text)); return d }
  $('own-stats').replaceChildren(
    stat(String(own), `of ${pj.length}`, `projects were its own idea${pj.length - own ? `; ${pj.length - own} came from you` : ''}`, 'is-own'),
    stat(String(op.length), '', `opinion${op.length === 1 ? '' : 's'}, each traceable to something it lived through`, 'is-op'),
    stat(String(hb.length), '', `habit${hb.length === 1 ? '' : 's'}${hb[0] ? `, like ${hb[0].key} (${hb[0].days} separate days)` : ''}`, 'is-hb'),
  )
  const items = [
    ...pj.map((p) => ({ at: p.createdAt ?? 0, kind: p.origin === 'own' ? 'own' : 'you', p })),
    ...op.map((o) => ({ at: o.createdAt ?? 0, kind: 'op', o })),
    ...hb.map((h) => ({ at: h.firstAt ?? 0, kind: 'hb', h })),
  ].sort((a, b) => a.at - b.at)
  let lastDay = null
  const rows = []
  for (const it of items) {
    const day = dateShort(it.at)
    if (day !== lastDay) { rows.push(el('li', 'og-day', day)); lastDay = day }
    const li = el('li', `og-item is-${it.kind}`)
    li.append(el('time', '', clock(it.at)))
    const body = el('div', 'og-body')
    if (it.p) {
      body.append(el('span', 'og-tag', it.kind === 'own' ? 'Its own idea · a project' : 'After your message · a project'), el('p', 'og-text', it.p.text))
      if (it.p.message) body.append(el('p', 'og-from', `You wrote: “${it.p.message.text}”`))
      else if (it.p.episode) body.append(el('p', 'og-from', `It grew from: “${it.p.episode.text}”`))
    } else if (it.o) {
      body.append(el('span', 'og-tag', `An opinion${it.o.revisions?.length ? ` · changed ${it.o.revisions.length === 1 ? 'once' : `${it.o.revisions.length} times`}` : ''}`), el('p', 'og-text', it.o.text), originBox(it.o.id))
    } else {
      body.append(el('span', 'og-tag', 'A habit'), el('p', 'og-text', it.h.key), el('p', 'og-from', `on ${it.h.days} separate days, ${it.h.count} times`))
    }
    li.append(body)
    rows.push(li)
  }
  $('og-line').replaceChildren(...rows)
  if (!items.length) $('og-line').replaceChildren(el('li', 't2', 'Nothing yet. Projects, opinions and habits it forms will appear here, oldest first.'))
  if (origins?.habitsCapped) $('og-line').append(el('li', 'small t2', 'Habits are counted from its newest activity only.'))
}
