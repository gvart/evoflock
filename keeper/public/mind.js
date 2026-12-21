// Mind: its memories as a map (a list on a phone) with time travel, what it believes, its mood, and whether it is its own.
import { draw } from './graph.js'
import { $, el, getJson, clock, dateShort, when, midnight, DAY, sig } from './util.js'
import { S } from './app.js'

let tab = 'memories'
let brain = null, self = null, origins = null
let picked = null
let query = '', at = null
let timer = null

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
  svg.setAttribute('viewBox', '0 0 600 400')
  if (matchMedia('(min-width: 800px)').matches) {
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
    const li = el('li')
    li.dataset.node = String(b.id)
    const tx = el('p', 'bl-text', b.text)
    const last = b.revisions?.at(-1)
    if (last && last.at > t - DAY) tx.append(el('span', 'bl-shift', `Changed ${last.at >= midnight(t) ? 'today' : 'last night'}${last.why ? `: “${last.why}”` : ''}`))
    const bar = el('div', 'bar bl-bar'); const f = el('i', 'bar-fill'); f.style.setProperty('--w', `${Math.round((b.strength ?? 0.5) * 100)}%`); bar.append(f)
    bar.setAttribute('role', 'img'); bar.setAttribute('aria-label', `held ${strengthWords(b.strength ?? 0.5) === 'strong' ? 'firmly' : strengthWords(b.strength ?? 0.5) === 'growing' ? 'fairly firmly' : 'loosely'}`)
    const why = el('button', 'link-btn', 'why ›')
    why.type = 'button'
    why.setAttribute('aria-expanded', 'false')
    why.addEventListener('click', () => {
      const open = li.querySelector('.bl-why')
      if (open) { open.remove(); why.setAttribute('aria-expanded', 'false'); return }
      const box = el('div', 'bl-why')
      if (b.revisions?.length) for (const r of b.revisions) { const p = el('p'); p.append(`${dateShort(r.at)} ${clock(r.at)}: from `, el('q', '', r.before), ' to ', el('q', '', r.after), r.why ? `, because ${r.why}` : ''); box.append(p) }
      else box.append(el('p', '', 'It has held this since it formed it, unchanged.'))
      if (b.revisionsTruncated) box.append(el('p', '', 'Only its latest changes are shown.'))
      li.append(box)
      why.setAttribute('aria-expanded', 'true')
    })
    li.append(tx, bar, why)
    return li
  }))
  if (!self?.beliefs?.length) $('beliefs').replaceChildren(el('li', 't2', 'No beliefs yet. They form in its long sleep.'))
  moodChart(self?.mood ?? [], t)
}

function moodChart(moods, t) {
  const svg = $('mood-chart')
  const from = t - 7 * DAY
  const pts = moods.filter((m) => m.at >= from && typeof m.valence === 'number')
  const NS = 'http://www.w3.org/2000/svg'
  const mk = (tag, a) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(a)) e.setAttribute(k, String(v)); return e }
  svg.replaceChildren()
  svg.append(mk('line', { class: 'grid', x1: 0, x2: 600, y1: 60, y2: 60 }))
  if (pts.length > 1) {
    const x = (at) => ((at - from) / (7 * DAY)) * 600
    const y = (v) => 60 - v * 50
    svg.append(mk('polyline', { class: 'pl', points: pts.map((m) => `${x(m.at).toFixed(1)},${y(m.valence).toFixed(1)}`).join(' ') }))
    svg.append(mk('polyline', { class: 'li', points: pts.filter((m) => typeof m.arousal === 'number').map((m) => `${x(m.at).toFixed(1)},${y(m.arousal).toFixed(1)}`).join(' ') }))
  }
  for (const [i, lbl] of [[0, dateShort(from)], [300, dateShort(from + 3.5 * DAY)], [560, 'today']]) { const tx = mk('text', { x: i, y: 134 }); tx.textContent = lbl; svg.append(tx) }
  const shifts = []
  for (let i = moods.length - 1; i > 0 && shifts.length < 4; i--) if (moods[i].label !== moods[i - 1].label) shifts.push(moods[i])
  $('mood-shifts').replaceChildren(...shifts.map((m) => {
    const li = el('li'); const p = el('span'); p.append('became ', el('em', '', m.label), m.note ? ` — ${m.note}` : '')
    li.append(el('time', '', midnight(m.at) === midnight(t) ? clock(m.at) : dateShort(m.at)), p); return li
  }))
  if (!shifts.length) $('mood-shifts').replaceChildren(el('li', 't2', 'No shifts yet.'))
}

// ---- is it its own?
async function loadOrigins() {
  let d
  try { d = await getJson('/api/origins') } catch { off(true); return }
  off(d.brain !== 'ok')
  origins = d.brain === 'ok' ? d : null
  const pj = origins?.projects ?? [], op = origins?.opinions ?? [], hb = origins?.habits ?? []
  const own = pj.filter((p) => p.origin === 'own').length
  const stat = (big, small, text) => { const d = el('div'); const b = el('b', '', big); if (small) b.append(el('small', '', ` ${small}`)); d.append(b, el('p', 't2', text)); return d }
  $('own-stats').replaceChildren(
    stat(String(own), `of ${pj.length}`, `projects were its own idea${pj.length - own ? `; ${pj.length - own} came from you` : ''}`),
    stat(String(op.length), '', `opinion${op.length === 1 ? '' : 's'}, each traceable to something it lived through`),
    stat(String(hb.length), '', `habit${hb.length === 1 ? '' : 's'}${hb[0] ? `, like ${hb[0].key} (${hb[0].days} separate days)` : ''}`),
  )
  $('opinions').replaceChildren(...op.slice(0, 20).map((o) => {
    const li = el('li'); li.append(el('p', 'op-text', o.text), el('p', 'op-from', `formed ${dateShort(o.createdAt)}${o.revisions?.length ? ` · changed ${o.revisions.length} time${o.revisions.length === 1 ? '' : 's'}` : ''}`), originBox(o.id)); return li
  }))
  if (!op.length) $('opinions').replaceChildren(el('li', 't2', 'No opinions yet.'))
  $('own-projects').replaceChildren(...pj.slice(0, 20).map((p) => {
    const li = el('li')
    const tag = el('span', `own-tag${p.origin === 'own' ? ' is-own' : ''}`, p.origin === 'own' ? 'its own idea' : 'after your message')
    li.append(tag, el('span', 'op-text', p.text))
    if (p.message) li.append(el('p', 'op-from', `You wrote, ${dateShort(p.message.at)}: “${p.message.text}”`))
    else if (p.episode) li.append(el('p', 'op-from', `It grew from: “${p.episode.text}”`))
    return li
  }))
  if (!pj.length) $('own-projects').replaceChildren(el('li', 't2', 'No projects yet.'))
  $('habits').replaceChildren(...hb.slice(0, 20).map((h) => { const li = el('li'); li.append(el('p', '', h.key), el('p', 'op-from', `on ${h.days} separate days, ${h.count} times, since ${dateShort(h.firstAt)}`)); return li }))
  if (!hb.length) $('habits').replaceChildren(el('li', 't2', 'No habits yet. Something done on three separate days counts.'))
  if (origins?.habitsCapped) $('habits').append(el('li', 'small t2', 'Counted from its newest activity only.'))
}
