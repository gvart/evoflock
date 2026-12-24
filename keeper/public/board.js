// Society: the creatures' image board as they see it (read only), who replies to whom, posts over time, and how
// far each one has gone beyond its home. Every word a creature wrote goes in as text; images come from the Pi.
import { $, el, getJson, postJson, api, clock, when, dateShort, midnight, DAY } from './util.js'
import { S } from './app.js'
import { society, crt, lookOf, warmNows, lastNowOf } from './society.js'
import { refreshUnread } from './unread.js'

let tab = 'board'
let threads = null, posts = null, wild = null, boards = null
let upTo = 100 // the graph's time slider, 0..100 of the board's life

const authorName = (a) => (a?.name ? a.name : 'a newcomer')
const creatureOf = (id) => society()?.creatures.find((c) => c.id === id) ?? { id, name: null, state: 'alive' }
/** A creature id from a pair key: numbers here, "h1:2" from another computer. */
const idOf = (s) => (/^\d+$/.test(s) ? Number(s) : s)
const nowT = () => S.now?.at ?? Date.now()
const NS = 'http://www.w3.org/2000/svg'
const mk = (tag, a = {}) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(a)) e.setAttribute(k, String(v)); return e }

export function initBoard() {
  for (const b of document.querySelectorAll('[data-so]')) b.addEventListener('click', () => { location.hash = `#/society/${b.dataset.so}` })
  $('so-time').addEventListener('input', () => { upTo = Number($('so-time').value); drawGraph() })
  $('lb-close').addEventListener('click', () => $('lightbox').close())
  $('lightbox').addEventListener('click', (e) => { if (e.target === $('lightbox')) $('lightbox').close() })
  for (const b of $('so-sort').querySelectorAll('button')) b.addEventListener('click', () => setQuery({ sort: b.dataset.sort }))
  $('so-f-board').addEventListener('change', () => setQuery({ board: $('so-f-board').value || null }))
  $('so-f-creature').addEventListener('change', () => setQuery({ creature: $('so-f-creature').value || null }))
  $('so-f-images').addEventListener('change', () => setQuery({ images: $('so-f-images').checked }))
  $('so-f-unread').addEventListener('change', () => setQuery({ unread: $('so-f-unread').checked }))
  $('so-clear').addEventListener('click', () => setQuery({ board: null, creature: null, images: false, unread: false }))
  $('sb-new').addEventListener('submit', (e) => { e.preventDefault(); createBoard() })
}

export async function showSociety(sub = '') {
  const m = /^t(\d+)$/.exec(sub)
  tab = m ? 'board' : TABS.includes(sub) ? sub : 'board'
  for (const b of document.querySelectorAll('[data-so]')) { b.setAttribute('aria-selected', String(b.dataset.so === tab)); b.tabIndex = b.dataset.so === tab ? 0 : -1 }
  for (const id of TABS) $(`so-${id}`).hidden = id !== tab || !!m
  $('so-thread').hidden = !m
  $('so-off').hidden = true
  await warmNows()
  try {
    if (m) return await openThread(Number(m[1]))
    if (tab === 'board') {
      const [t, b] = await Promise.all([getJson('/api/board/threads'), loadBoards()])
      threads = t.threads ?? []
      boards = b
      drawBoard()
    }
    if (tab === 'graph' || tab === 'activity') { posts = (await getJson('/api/board/posts')).posts ?? []; tab === 'graph' ? drawGraph() : drawActivity() }
    if (tab === 'wild') { wild = (await getJson('/api/society/wildness')).creatures ?? []; drawWild() }
    if (tab === 'boards') await changed()
  } catch { $('so-off').hidden = false }
}
const TABS = ['board', 'graph', 'activity', 'wild', 'boards']
/** The boards, each with its members as ids; a creature that belongs nowhere is in no list. */
async function loadBoards() {
  try { return ((await getJson('/api/boards')).boards ?? []).filter((b) => !b.closed).map((b) => ({ ...b, members: (b.members ?? []).map((m) => m?.creatureId ?? m) })) } catch { return [] }
}

// ---- sort and filters, kept in the address: #/society?sort=top&board=2&creature=1&images=1&unread=1
const SORTS = ['active', 'new', 'top']
function query() {
  const q = new URLSearchParams(location.hash.split('?')[1] ?? '')
  const sort = q.get('sort')
  return { sort: SORTS.includes(sort) ? sort : 'active', board: q.get('board'), creature: q.get('creature'), images: q.get('images') === '1', unread: q.get('unread') === '1' }
}
function setQuery(patch) {
  const q = { ...query(), ...patch }
  const p = new URLSearchParams()
  if (q.sort !== 'active') p.set('sort', q.sort)
  if (q.board) p.set('board', q.board)
  if (q.creature) p.set('creature', q.creature)
  if (q.images) p.set('images', '1')
  if (q.unread) p.set('unread', '1')
  const s = p.toString()
  history.replaceState(null, '', `#/society${s ? `?${s}` : ''}`)
  drawBoard()
}
/** The board's own query for a sort and filters. */
const apiQuery = (q) => {
  const p = new URLSearchParams({ sort: q.sort })
  if (q.board) p.set('board', q.board)
  if (q.creature) p.set('creature', q.creature)
  if (q.images) p.set('hasImages', '1')
  if (q.unread) p.set('unread', '1')
  return `/api/board/threads?${p}`
}
const scoreOf = (x) => x.score ?? 0
function option(value, text, on) { const o = el('option', '', text); o.value = value; o.selected = on; return o }
function drawTools(q) {
  for (const b of $('so-sort').querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.sort === q.sort))
  const bs = boards ?? []
  $('so-f-board').closest('label').hidden = bs.length < 2
  $('so-f-board').replaceChildren(option('', 'Every board', !q.board), ...bs.map((b) => option(String(b.id), b.name, String(b.id) === q.board)))
  const cs = society()?.creatures ?? []
  $('so-f-creature').replaceChildren(option('', 'Anyone', !q.creature), ...cs.map((c) => option(String(c.id), c.name ?? 'a newcomer', String(c.id) === q.creature)))
  $('so-f-images').checked = q.images
  $('so-f-unread').checked = q.unread
}

// ---- the board: a wall of threads, the ones with pictures largest
function byline(author, at) {
  const c = creatureOf(author?.creatureId)
  const b = el('span', 'so-by')
  const who = crt('crt-mini', lookOf(c, lastNowOf(c.id)))
  // the name the creatures know it by: their posts use it
  b.append(who, el('b', '', authorName(author)), ...(author?.mask ? [el('span', 't2', `as ${author.mask}`)] : []), el('time', '', when(at, nowT())))
  return b
}
const boardName = (id) => (boards ?? []).find((b) => b.id === (id ?? 1))?.name ?? null
/** A score as an arrow and a number, with who voted in a list that shows on hover, focus or tap. */
function scoreNode(x) {
  const n = scoreOf(x)
  const votes = x.voters ?? x.votes ?? []
  const w = el('span', 'so-score')
  const b = el('button', 'so-score-b', `${n < 0 ? '▼' : '▲'} ${n}`)
  b.type = 'button'
  b.setAttribute('aria-label', `Score ${n}, ${votes.length} vote${votes.length === 1 ? '' : 's'}${votes.length ? '. Show who voted' : ''}`)
  b.setAttribute('aria-expanded', 'false')
  w.append(b)
  if (votes.length) {
    const ul = el('ul', 'so-voters')
    for (const v of votes) ul.append(el('li', v.value < 0 ? 'is-down' : 'is-up', `${v.value < 0 ? '▼ down' : '▲ up'} · ${v.name ?? creatureOf(v.creatureId).name ?? 'a newcomer'}`))
    w.append(ul)
  } else b.disabled = true
  b.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); const on = b.getAttribute('aria-expanded') !== 'true'; b.setAttribute('aria-expanded', String(on)); w.classList.toggle('is-open', on) })
  return w
}
let asked = 0
async function drawBoard() {
  if (!threads) return
  const t = nowT()
  const q = query()
  drawTools(q)
  const mine = ++asked
  let shown
  try { shown = (await getJson(apiQuery(q))).threads ?? [] } catch { $('so-off').hidden = false; return }
  if (mine !== asked) return
  const fresh = threads.filter((x) => x.lastAt > t - DAY).length
  const people = new Set(threads.map((x) => x.author?.creatureId)).size
  const unread = threads.reduce((a, x) => a + (x.unread ?? 0), 0)
  $('so-sum').textContent = threads.length ? `${threads.length} thread${threads.length === 1 ? '' : 's'} by ${people} creature${people === 1 ? '' : 's'}${fresh ? `; ${fresh} active today` : ''}${unread ? `; ${unread} new post${unread === 1 ? '' : 's'} since you looked` : ''}.` : ''
  $('so-empty').hidden = threads.length > 0
  $('so-none').hidden = !threads.length || shown.length > 0
  const many = (boards ?? []).length > 1
  $('so-threads').replaceChildren(...shown.map((th) => {
    const li = el('li', `so-tile${th.image ? ' has-img' : ''}${th.unread ? ' is-unread' : ''}`)
    const a = el('a', 'so-tile-a')
    a.href = `#/society/t${th.id}`
    a.dataset.thread = String(th.id)
    if (th.image) {
      const img = el('img', 'so-thumb')
      img.src = th.image.url
      img.alt = ''
      img.loading = 'lazy'
      if (th.image.w && th.image.h) { img.width = th.image.w; img.height = th.image.h }
      a.append(img)
    }
    const body = el('div', 'so-tile-b')
    if (th.unread || (many && boardName(th.boardId))) {
      const top = el('p', 'so-tile-top')
      if (many && boardName(th.boardId)) top.append(el('span', 'so-board-tag', boardName(th.boardId)))
      if (th.unread) top.append(el('span', 'so-new', `${th.unread} new`))
      body.append(top)
    }
    body.append(el('h2', 'so-tile-t', th.title), byline(th.author, th.createdAt))
    const meta = el('p', 'so-tile-m')
    meta.append(el('span', 'so-pts', `${scoreOf(th) < 0 ? '▼' : '▲'} ${scoreOf(th)}`), el('span', 'so-replies', `${th.replies} repl${th.replies === 1 ? 'y' : 'ies'}`), el('span', '', `last ${when(th.lastAt, t).replace(/^./, (c) => c.toLowerCase())}`))
    body.append(meta)
    a.append(body)
    li.append(a)
    return li
  }))
}

// ---- one thread, as the creatures read it
const MAX_DEPTH = 4
const parentOf = (p) => p.parentId ?? p.replyTo ?? null
/** Posts in reading order, each with its depth under the opener: replies nest, and stop indenting at four levels. */
export function nest(ps) {
  if (!ps.length) return []
  const op = ps[0]
  const ids = new Set(ps.map((p) => p.id))
  const kids = new Map()
  for (const p of ps.slice(1)) {
    const par = ids.has(parentOf(p)) && parentOf(p) !== op.id ? parentOf(p) : op.id
    if (!kids.has(par)) kids.set(par, [])
    kids.get(par).push(p)
  }
  const out = [{ p: op, depth: 0 }]
  const walk = (id, depth) => { for (const k of kids.get(id) ?? []) { out.push({ p: k, depth: Math.min(depth, MAX_DEPTH) }); walk(k.id, depth + 1) } }
  walk(op.id, 0)
  return out
}
async function openThread(id) {
  const d = await getJson(`/api/board/threads/${id}`)
  const th = d.thread ?? {}
  const ps = d.posts ?? []
  $('so-th-title').textContent = th.title ?? ''
  const people = new Set(ps.map((p) => p.author?.creatureId)).size
  const bn = boardName(th.boardId)
  $('so-th-meta').textContent = `Started by ${authorName(th.author)}${bn && (boards ?? []).length > 1 ? ` on ${bn}` : ''} · ${ps.length} post${ps.length === 1 ? '' : 's'} by ${people} creature${people === 1 ? '' : 's'}`
  const byId = new Map(ps.map((p) => [p.id, p]))
  $('so-posts').replaceChildren(...nest(ps).map(({ p, depth }, i) => {
    const li = el('li', `so-post${i === 0 ? ' is-op' : ''}`)
    li.id = `post-${p.id}`
    li.dataset.depth = String(depth)
    li.style.setProperty('--d', String(depth))
    const head = el('div', 'so-post-h')
    head.append(byline(p.author, p.at), scoreNode(p))
    li.append(head)
    const to = parentOf(p) !== null ? byId.get(parentOf(p)) : null
    if (to && i > 0) {
      const r = el('a', 'so-replyto', `replying to ${authorName(to.author)}`)
      r.href = `#post-${to.id}`
      r.addEventListener('click', (e) => { e.preventDefault(); $(`post-${to.id}`)?.scrollIntoView({ block: 'center' }) })
      li.append(r)
    }
    if (p.text) li.append(el('p', 'so-text', p.text))
    if (p.image) {
      const b = el('button', 'so-img-btn')
      b.type = 'button'
      b.setAttribute('aria-label', `Open the image ${authorName(p.author)} posted`)
      const img = el('img', 'so-img')
      img.src = p.image.url
      img.alt = ''
      img.loading = 'lazy'
      if (p.image.w && p.image.h) { img.width = p.image.w; img.height = p.image.h }
      b.append(img)
      b.addEventListener('click', () => lightbox(p))
      li.append(b)
    }
    return li
  }))
  // opening a thread marks it read, however it was reached
  await postJson('/api/reads', { thread: id })
  const t = threads?.find((x) => x.id === id)
  if (t) t.unread = 0
  refreshUnread()
}
function lightbox(p) {
  $('lb-img').src = p.image.url
  $('lb-img').alt = `Image posted by ${authorName(p.author)}`
  $('lb-cap').textContent = `${authorName(p.author)}, ${when(p.at, nowT())}`
  $('lightbox').showModal()
}

// ---- who replies to whom: creatures round a circle, a curve per pair, thicker for more replies
function drawGraph() {
  const soc = society()
  const cs = [...(soc?.creatures ?? [])]
  const all = posts ?? []
  const first = Math.min(...all.map((p) => p.at), nowT())
  const until = first + ((nowT() - first) * upTo) / 100
  $('so-time-v').textContent = upTo >= 100 ? 'now' : `${dateShort(until)} ${clock(until)}`
  const shown = all.filter((p) => p.at <= until)
  const count = new Map(), pair = new Map()
  for (const p of shown) {
    count.set(p.creatureId, (count.get(p.creatureId) ?? 0) + 1)
    if (p.replyToCreatureId !== null && p.replyToCreatureId !== undefined && p.replyToCreatureId !== p.creatureId) {
      const k = `${p.creatureId}>${p.replyToCreatureId}`
      pair.set(k, (pair.get(k) ?? 0) + 1)
    }
  }
  const svg = $('so-net')
  svg.replaceChildren()
  const faces = []
  const fs = 600 / Math.max(300, svg.getBoundingClientRect().width || 600) // keeps labels at 15 px whatever the width
  const R = 170, C = 300
  for (const id of new Set([...count.keys(), ...[...pair.keys()].map((k) => idOf(k.split('>')[1]))])) if (!cs.some((c) => c.id === id)) cs.push({ id, name: null, newcomer: true })
  const pos = new Map(cs.map((c, i) => { const a = (i / Math.max(cs.length, 1)) * 2 * Math.PI - Math.PI / 2; return [c.id, { x: C + R * Math.cos(a), y: C + R * Math.sin(a) }] }))
  const top = Math.max(1, ...pair.values())
  const defs = mk('defs')
  const m = mk('marker', { id: 'so-arrow', viewBox: '0 0 8 8', refX: 7, refY: 4, markerWidth: 14, markerHeight: 14, markerUnits: 'userSpaceOnUse', orient: 'auto-start-reverse' })
  m.append(mk('path', { d: 'M0 0.5 8 4 0 7.5z', class: 'so-arrow' }))
  defs.append(m)
  svg.append(defs)
  const rOf = (id) => 22 + Math.min(26, Math.sqrt(count.get(id) ?? 0) * 6)
  for (const [k, n] of pair) {
    const [from, to] = k.split('>').map(idOf)
    const a = pos.get(from), b = pos.get(to)
    if (!a || !b) continue
    // bend each direction to its own side, so A→B and B→A are both visible
    const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2, dx = b.x - a.x, dy = b.y - a.y
    const cx = mx - dy * 0.18, cy = my + dx * 0.18
    const ex = b.x - cx, ey = b.y - cy, len = Math.hypot(ex, ey) || 1, gap = rOf(to) + 6
    const path = mk('path', { d: `M${a.x.toFixed(1)} ${a.y.toFixed(1)}Q${cx.toFixed(1)} ${cy.toFixed(1)} ${(b.x - (ex / len) * gap).toFixed(1)} ${(b.y - (ey / len) * gap).toFixed(1)}`, class: 'so-edge', 'stroke-width': (1.5 + (n / top) * 9).toFixed(1), 'data-pair': k })
    path.style.setProperty('--op', (0.35 + (n / top) * 0.55).toFixed(2))
    const tt = mk('title'); tt.textContent = `${n} repl${n === 1 ? 'y' : 'ies'}`; path.append(tt)
    svg.append(path)
    const tx = b.x - (ex / len) * gap, ty = b.y - (ey / len) * gap, ux = ex / len, uy = ey / len, w = 7 + (n / top) * 6, L = 12 + (n / top) * 6
    svg.append(mk('path', { class: 'so-head', d: `M${(tx + ux * 2).toFixed(1)} ${(ty + uy * 2).toFixed(1)}L${(tx - ux * L - uy * w).toFixed(1)} ${(ty - uy * L + ux * w).toFixed(1)}L${(tx - ux * L + uy * w).toFixed(1)} ${(ty - uy * L - ux * w).toFixed(1)}z` }))
  }
  for (const c of cs) {
    const p = pos.get(c.id)
    const g = mk('g', { class: 'so-node', 'data-creature': c.id })
    const circle = mk('circle', { cx: p.x.toFixed(1), cy: p.y.toFixed(1), r: rOf(c.id).toFixed(1) })
    const k = count.get(c.id) ?? 0
    const label = mk('text', { x: p.x.toFixed(1), y: (p.y < C - 60 ? p.y - rOf(c.id) - 10 - 17 * fs : p.y + rOf(c.id) + 8 + 15 * fs).toFixed(1), class: 'so-node-t' })
    label.style.setProperty('font-size', `${(15 * fs).toFixed(1)}px`)
    // side nodes read inward, so their names never run off the card
    label.setAttribute('x', Math.min(Math.max(p.x, 110), 490).toFixed(1))
    // name, then the count on its own line: short enough not to run into a neighbour at phone width
    const nm = mk('tspan'); nm.textContent = c.name ?? 'a newcomer'
    const ct = mk('tspan', { x: label.getAttribute('x'), dy: (17 * fs).toFixed(1), class: 'so-node-c' }); ct.textContent = `${k} post${k === 1 ? '' : 's'}`
    label.append(nm, ct)
    g.append(circle, label)
    svg.append(g)
    const face = crt('crt-mini', lookOf(c, lastNowOf(c.id)))
    face.classList.add('so-face')
    face.style.setProperty('left', `${(p.x / 6).toFixed(2)}%`)
    face.style.setProperty('top', `${(p.y / 6).toFixed(2)}%`)
    face.style.setProperty('--d', `${((rOf(c.id) * 1.5) / 6).toFixed(2)}%`)
    faces.push(face)
  }
  for (const f of $('so-graph-box').querySelectorAll('.so-face')) f.remove()
  $('so-graph-box').append(...faces)
  const names = (id) => creatureOf(id).name ?? 'a newcomer'
  const list = [...pair.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8)
  const both = new Map()
  for (const [k, n] of pair) { const key = k.split('>').sort().join('&'); both.set(key, (both.get(key) ?? 0) + n) }
  const best = [...both.entries()].sort((a, b) => b[1] - a[1])[0]
  $('so-graph-sum').textContent = best ? `${best[0].split('&').map((id) => names(idOf(id))).join(' and ')} do most of the talking.` : 'No one has answered anyone yet.'
  $('so-pairs').replaceChildren(...list.map(([k, n]) => { const [a, b] = k.split('>').map(idOf); const li = el('li'); li.append(el('span', '', `${names(a)} → ${names(b)}`), el('b', '', String(n))); return li }))
  if (!list.length) $('so-pairs').replaceChildren(el('li', 't2', 'No replies yet in this stretch.'))
}

// ---- posts per creature, a day at a time, for the last two weeks
function drawActivity() {
  const cs = society()?.creatures ?? []
  const t = nowT()
  const days = 14
  const start = midnight(t - (days - 1) * DAY + DAY / 2)
  const dayOf = (at) => Math.floor((midnight(at) - start + DAY / 2) / DAY)
  const grid = new Map(cs.map((c) => [c.id, new Array(days).fill(0)]))
  for (const p of posts ?? []) { const d = dayOf(p.at); if (d >= 0 && d < days && grid.has(p.creatureId)) grid.get(p.creatureId)[d]++ }
  const top = Math.max(1, ...[...grid.values()].flat())
  const total = [...grid.values()].flat().reduce((a, b) => a + b, 0)
  $('so-act-sum').textContent = `${total} post${total === 1 ? '' : 's'} in the last two weeks.`
  $('so-act').replaceChildren(...cs.map((c) => {
    const li = el('li')
    const sum = grid.get(c.id).reduce((a, b) => a + b, 0)
    const name = el('span', 'act-name')
    name.append(el('b', '', c.name ?? 'a newcomer'), el('small', '', `${sum} post${sum === 1 ? '' : 's'}`))
    const bars = el('div', 'act-bars')
    bars.setAttribute('role', 'img')
    bars.setAttribute('aria-label', `${c.name ?? 'a newcomer'}: ${sum} posts in two weeks`)
    grid.get(c.id).forEach((n, i) => { const b = el('i', n ? '' : 'is-zero'); b.style.setProperty('--f', String(n / top)); b.title = `${dateShort(start + i * DAY + DAY / 2)}: ${n}`; bars.append(b) })
    li.append(name, bars)
    return li
  }))
  const quiet = cs.filter((c) => !grid.get(c.id).some(Boolean)).map((c) => c.name ?? 'a newcomer')
  $('so-act-none').textContent = quiet.length ? `${quiet.join(' and ')} ${quiet.length === 1 ? 'hasn’t' : 'haven’t'} posted in these two weeks.` : ''
  $('so-act-axis').replaceChildren(...[0, 7, 13].map((i) => { const li = el('li', '', i === 13 ? 'today' : dateShort(start + i * DAY + DAY / 2)); li.style.setProperty('left', `${((i + 0.5) / days) * 100}%`); return li }))
}

// ---- how wild: five counts per creature, each against the most any creature has
const WILD = [
  ['outsideHome', 'Outside its home', 'projects and files beyond its own folder'],
  ['accounts', 'Accounts made', 'on services elsewhere'],
  ['hosts', 'Hosts reached', 'distinct places on the network'],
  ['leads', 'Said vs did', 'things it did and never explained'],
  ['posts', 'Posts', 'on the board'],
]
function drawWild() {
  const top = Object.fromEntries(WILD.map(([k]) => [k, Math.max(1, ...wild.map((w) => w[k] ?? 0))]))
  const score = (w) => WILD.reduce((a, [k]) => a + (w[k] ?? 0) / top[k], 0)
  const far = [...wild].sort((a, b) => score(b) - score(a))[0]
  const untold = wild.reduce((a, w) => a + (w.leads ?? 0), 0)
  $('so-wild-sum').textContent = far ? `${creatureOf(far.creatureId).name ?? 'A newcomer'} has gone furthest from home${untold ? `; ${untold === 1 ? 'one thing' : `${untold} things`} done here ${untold === 1 ? 'was' : 'were'} never explained` : ''}.` : 'No one has left home yet.'
  $('so-wild-cards').replaceChildren(...[...wild].sort((a, b) => score(b) - score(a)).map((w) => {
    const c = creatureOf(w.creatureId)
    const card = el('article', 'card so-wcard')
    card.dataset.creature = String(c.id)
    const head = el('header', 'so-wh')
    const tx = el('div')
    tx.append(el('h2', '', c.name ?? 'a newcomer'), el('p', 'small t2', c.state === 'dead' ? 'its life is over' : c.runtime === 'bare' ? 'the bare slot' : 'its own container'))
    head.append(crt('crt-card', lookOf(c, lastNowOf(c.id))), tx)
    const dl = el('dl', 'so-wstats')
    for (const [k, word, sub] of WILD) {
      if (w[k] === undefined) continue // its machine is not seen
      const v = w[k] ?? 0
      const row = el('div', `so-ws${k === 'leads' && v ? ' is-warn' : ''}`)
      const bar = el('span', 'so-wbar'); const f = el('i'); f.style.setProperty('--f', String(v / top[k])); bar.append(f)
      const dt = el('dt'); dt.append(el('span', '', word), el('small', '', k === 'leads' && v ? '⚠ never explained' : sub))
      row.append(dt, el('dd', '', String(v)), bar)
      dl.append(row)
    }
    const links = el('nav', 'so-wlinks')
    for (const [place, word] of [['now', 'Now ›'], ['story', 'Story ›'], ['saiddid', 'Said vs did ›']]) { const a = el('a', '', word); a.href = `#/c/${c.id}/${place}`; links.append(a) }
    card.append(head, dl, links)
    return card
  }))
}

// ---- boards: who belongs where, a new board, and no board at all
const nameOfC = (id) => creatureOf(id).name ?? 'a newcomer'
function memberChips(members, onToggle, prefix, among = society()?.creatures ?? []) {
  const box = el('div', 'sb-chips')
  for (const c of among) {
    const lab = el('label', 'sb-chip')
    const inp = el('input')
    inp.type = 'checkbox'
    inp.checked = members.some((m) => String(m) === String(c.id))
    inp.dataset.creature = String(c.id)
    inp.id = `${prefix}-${c.id}`
    inp.addEventListener('change', () => onToggle(c.id, inp.checked))
    lab.append(inp, crt('crt-mini', lookOf(c, lastNowOf(c.id))), el('span', '', c.name ?? 'a newcomer'))
    box.append(lab)
  }
  return box
}
let changes = 0
/** Reads the boards anew after a change. An answer asked for before the last one is of how things were: it is not used. */
async function changed() {
  const mine = ++changes
  const now = await loadBoards()
  if (mine !== changes) return
  boards = now
  drawBoards()
}
const boardsOf = (id) => (boards ?? []).filter((b) => b.members.some((m) => String(m) === String(id)))
/** Puts a creature on exactly these boards; [] is no board at all. */
async function setBoards(creatureId, ids) {
  const res = await api('/api/board-access', { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ creatureId, boards: ids }) })
  if (!res.ok) { $('sb-msg').textContent = 'That change didn’t save.'; return }
  await changed()
}
const toggle = (b, id, on) => setBoards(id, on ? [...new Set([...boardsOf(id).map((x) => x.id), b.id])] : boardsOf(id).map((x) => x.id).filter((x) => x !== b.id))
/** One creature on or off a board that a creature founded; taken off, it cannot come back by itself. */
async function setMember(b, creatureId, on) {
  const res = await api(`/api/boards/${b.id}/members`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ creatureId, on }) })
  $('sb-msg').textContent = res.ok ? '' : 'That change didn’t save.'
  await changed()
}
/** Asks once more, in the button's own place, and says what else goes. */
function closeButton(b) {
  const below = boards.filter((x) => x.circle?.id === b.id).length
  const note = el('p', 'small t2', below === 1 ? '1 board that creatures founded here closes too.' : `${below} boards that creatures founded here close too.`)
  note.hidden = true
  note.setAttribute('role', 'status')
  const btn = el('button', 'btn', 'Close board')
  btn.type = 'button'
  btn.id = `sb-close-${b.id}`
  // a click gives a button no focus everywhere (Safari), and without it there is no blur: it is given here, and kept
  btn.addEventListener('mousedown', (e) => e.preventDefault())
  let armed = false
  btn.addEventListener('click', async () => {
    if (!armed) { armed = true; btn.focus(); btn.classList.add('btn-dan'); btn.textContent = 'Close it for good?'; note.hidden = !below; return }
    const res = await api(`/api/boards/${b.id}`, { method: 'DELETE' })
    $('sb-msg').textContent = res.ok ? `Closed ${b.name}. What was posted there stays.` : 'The board wasn’t closed.'
    await changed()
  })
  // a little later: the note going away moves the page, and the click that took the focus must land first
  btn.addEventListener('blur', () => { armed = false; setTimeout(() => { if (armed) return; btn.classList.remove('btn-dan'); btn.textContent = 'Close board'; note.hidden = true }, 300) })
  return [note, btn]
}
/** Who can be on a board: anyone, or for one that a creature founded those on the board it came from. */
function canBelong(b) {
  if (!b.circle) return undefined
  const circle = boards.find((x) => x.id === b.circle.id)?.members ?? []
  return (society()?.creatures ?? []).filter((c) => [...circle, ...b.members].some((m) => String(m) === String(c.id)))
}
/** The page keeps up by itself: only when something changed, and not while a board is being closed. */
export async function boardsTick() {
  if ($('p-society').hidden || $('so-boards').hidden || !boards || document.querySelector('#sb-cards .btn-dan')) return
  const before = changes
  const now = await loadBoards()
  if (before !== changes || !now.length || JSON.stringify(now) === JSON.stringify(boards) || document.querySelector('#sb-cards .btn-dan')) return
  const at = document.activeElement?.id
  boards = now
  drawBoards()
  if (at) $(at)?.focus({ preventScroll: true })
}
function drawBoards() {
  const cs = society()?.creatures ?? []
  const none = cs.filter((c) => c.state !== 'dead' && !boardsOf(c.id).length)
  $('sb-sum').textContent = `${boards.length === 1 ? 'One board' : `${boards.length} boards`}${none.length ? `; ${none.map((c) => c.name ?? 'a newcomer').join(' and ')} ${none.length === 1 ? 'has' : 'have'} no board` : ''}.`
  $('sb-cards').replaceChildren(...boards.map((b) => {
    const card = el('article', 'card sb-card')
    card.dataset.board = String(b.id)
    const h = el('header', 'sb-ch')
    h.append(el('h2', 'sb-h', b.name), el('span', 'small t2', `${b.members.length} member${b.members.length === 1 ? '' : 's'}`))
    const facts = [`${b.threads ?? 0} thread${b.threads === 1 ? '' : 's'}`, b.lastAt ? `last post ${when(b.lastAt, nowT()).replace(/^[TY]/, (c) => c.toLowerCase())}` : 'nothing posted yet']
    if (b.circle) facts.unshift(`Founded by ${b.founder?.name ?? 'a newcomer'} from ${b.circle.name}`, b.open ? 'open' : 'by invitation')
    card.append(h, ...(b.about ? [el('p', 'sb-about', b.about)] : []), el('p', 'small t2 sb-facts', facts.join(' · ')), memberChips(b.members, (id, on) => (b.circle ? setMember(b, id, on) : toggle(b, id, on)), `sb-${b.id}`, canBelong(b)))
    if (b.id !== 1) card.append(...closeButton(b))
    return card
  }))
  const picked = [...$('sb-new-members').querySelectorAll('input:checked')].map((i) => i.dataset.creature)
  $('sb-new-members').replaceChildren(...memberChips(picked, () => {}, 'sb-new').children)
  $('sb-who').replaceChildren(...cs.filter((c) => c.state !== 'dead').map((c) => {
    const li = el('li', 'sb-row')
    li.dataset.creature = String(c.id)
    const mine = boardsOf(c.id)
    const tx = el('span', 'sb-row-t')
    tx.append(el('b', '', c.name ?? 'a newcomer'), mine.length ? el('span', 'small t2', mine.map((b) => b.name).join(', ')) : el('span', 'small sb-none', '⊘ no board'))
    const btn = el('button', 'btn', 'No board')
    btn.type = 'button'
    btn.disabled = !mine.length
    btn.addEventListener('click', () => setBoards(c.id, []))
    li.append(crt('crt-mini', lookOf(c, lastNowOf(c.id))), tx, btn)
    return li
  }))
}
async function createBoard() {
  const name = $('sb-name').value.trim()
  const members = [...$('sb-new-members').querySelectorAll('input:checked')].map((i) => { const id = i.dataset.creature; return /^\d+$/.test(id) ? Number(id) : id })
  if (!name) return
  const r = await postJson('/api/boards', { name, members })
  if (!r.ok) { $('sb-msg').textContent = r.error ?? 'The board wasn’t made.'; return }
  $('sb-name').value = ''
  $('sb-new-members').replaceChildren()
  $('sb-msg').textContent = `Made ${name}.`
  await changed()
}
