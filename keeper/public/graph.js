// A memory graph in plain SVG with a small force layout. No library. The page's CSP forbids inline
// styles, so everything is set as attributes and classes, and every piece of text goes in as textContent.
const SVG = 'http://www.w3.org/2000/svg'

/** Deterministic, bounded force layout: a fixed number of iterations, cooling linearly to 0. */
export function layout(nodes, links, { width, height, iterations = 200 }) {
  const n = nodes.length
  const pos = new Map()
  if (!n) return pos
  const cx = width / 2, cy = height / 2
  const k = Math.sqrt((width * height) / n)
  const sorted = [...nodes].sort((a, b) => a.id - b.id)
  const r = Math.min(width, height) * 0.35
  const xs = new Float64Array(n), ys = new Float64Array(n)
  const index = new Map()
  // Seeded scatter in a disc, not a ring: the same memories always start, and so settle, in the same places.
  const rand = seeded(sorted.reduce((h, node) => (h * 31 + node.id) >>> 0, 2166136261))
  sorted.forEach((node, i) => {
    const a = rand() * 2 * Math.PI, d = Math.sqrt(rand()) * r
    xs[i] = cx + d * Math.cos(a); ys[i] = cy + d * Math.sin(a)
    index.set(node.id, i)
  })
  const edges = []
  for (const l of links) {
    const a = index.get(l.from), b = index.get(l.to)
    if (a !== undefined && b !== undefined && a !== b) edges.push([a, b, typeof l.weight === 'number' ? l.weight : 0.5])
  }
  const dx = new Float64Array(n), dy = new Float64Array(n)
  const t0 = Math.min(width, height) / 10
  for (let it = 0; it < iterations; it++) {
    dx.fill(0); dy.fill(0)
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        let ex = xs[i] - xs[j], ey = ys[i] - ys[j]
        let d = Math.hypot(ex, ey)
        if (d < 0.01) { ex = 0.01 * ((i % 3) - 1 || 1); ey = 0.01; d = Math.hypot(ex, ey) }
        const f = (k * k) / d
        const fx = (ex / d) * f, fy = (ey / d) * f
        dx[i] += fx; dy[i] += fy; dx[j] -= fx; dy[j] -= fy
      }
    }
    for (const [a, b, w] of edges) {
      const ex = xs[a] - xs[b], ey = ys[a] - ys[b]
      const d = Math.hypot(ex, ey) || 0.01
      const f = ((d * d) / k) * w
      const fx = (ex / d) * f, fy = (ey / d) * f
      dx[a] -= fx; dy[a] -= fy; dx[b] += fx; dy[b] += fy
    }
    const temp = t0 * (1 - it / iterations)
    for (let i = 0; i < n; i++) {
      const gx = cx - xs[i], gy = cy - ys[i], g = Math.hypot(gx, gy) * 16 / Math.min(width, height) // a pull to the centre, so unlinked clusters do not pin to the walls
      dx[i] += gx * g; dy[i] += gy * g
      const d = Math.hypot(dx[i], dy[i])
      if (d > 0) { const m = Math.min(d, temp); xs[i] += (dx[i] / d) * m; ys[i] += (dy[i] / d) * m }
      xs[i] = Math.min(width - 16, Math.max(16, xs[i])); ys[i] = Math.min(height - 16, Math.max(16, ys[i]))
    }
  }
  sorted.forEach((node, i) => pos.set(node.id, { x: xs[i], y: ys[i] }))
  return pos
}

/** A small seeded random source (mulberry32), so a layout is stable from one draw to the next. */
function seeded(seed) {
  let t = seed >>> 0
  return () => { t = (t + 0x6d2b79f5) >>> 0; let x = Math.imul(t ^ (t >>> 15), 1 | t); x ^= x + Math.imul(x ^ (x >>> 7), 61 | x); return ((x ^ (x >>> 14)) >>> 0) / 4294967296 }
}
/** Pushes apart nodes that overlap, after the layout is stretched to the canvas. */
function separate(pos, nodes, radius, width, height) {
  const ps = nodes.map((n) => ({ p: pos.get(n.id), r: radius(n) })).filter((x) => x.p)
  for (let it = 0; it < 40; it++) {
    let moved = false
    for (let i = 0; i < ps.length; i++) for (let j = i + 1; j < ps.length; j++) {
      const a = ps[i], b = ps[j]
      const need = a.r + b.r + 22
      let dx = b.p.x - a.p.x, dy = b.p.y - a.p.y
      let d = Math.hypot(dx, dy)
      if (d >= need) continue
      if (d < 0.01) { dx = 1; dy = 0; d = 1 }
      const push = (need - d) / 2
      a.p.x -= (dx / d) * push; a.p.y -= (dy / d) * push; b.p.x += (dx / d) * push; b.p.y += (dy / d) * push
      moved = true
    }
    for (const x of ps) { x.p.x = Math.min(width - 20, Math.max(20, x.p.x)); x.p.y = Math.min(height - 20, Math.max(20, x.p.y)) }
    if (!moved) break
  }
}
const make = (tag, attrs) => {
  const e = document.createElementNS(SVG, tag)
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v))
  return e
}
const safe = (s) => String(s).replace(/[^a-z0-9-]/gi, '')

/** A soft curve between two points: a quadratic bend, always to the same side. It stops short of the
 *  target's edge, so an arrowhead sits on the rim and not inside the dot. */
function curve(a, b, endGap = 0) {
  const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2
  const dx = b.x - a.x, dy = b.y - a.y
  const cx = mx - dy * 0.12, cy = my + dx * 0.12
  const ex = b.x - cx, ey = b.y - cy, el = Math.hypot(ex, ey) || 1
  const bx = b.x - (ex / el) * endGap, by = b.y - (ey / el) * endGap
  return `M${a.x.toFixed(1)} ${a.y.toFixed(1)}Q${cx.toFixed(1)} ${cy.toFixed(1)} ${bx.toFixed(1)} ${by.toFixed(1)}`
}
const radius = (node) => 4 + 7 * (typeof node.strength === 'number' ? node.strength : 0.5)
const KINDS = ['supports', 'contradicts', 'part-of', 'associated']

/** Stretches a layout to fill the canvas, so a small brain is not a ring in a corner. */
function fit(pos, width, height, padX, padY = padX) {
  const ps = [...pos.values()]
  if (ps.length < 2) return pos
  const xs = ps.map((p) => p.x), ys = ps.map((p) => p.y)
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys)
  const k = Math.min((width - 2 * padX) / ((x1 - x0) || 1), (height - 2 * padY) / ((y1 - y0) || 1), 4)
  const ox = (width - (x1 - x0) * k) / 2, oy = (height - (y1 - y0) * k) / 2
  const out = new Map()
  for (const [id, p] of pos) out.set(id, { x: ox + (p.x - x0) * k, y: oy + (p.y - y0) * k })
  return out
}
let cache = { key: '', pos: null }
/** Splits text into at most two lines of about n characters, ending in an ellipsis if cut. */
function wrap(t, n) {
  const words = t.replace(/\s+/g, ' ').trim().split(' ')
  const lines = ['']
  for (const w of words) {
    const cur = lines[lines.length - 1]
    if (!cur || (cur + ' ' + w).length <= n) lines[lines.length - 1] = cur ? `${cur} ${w}` : w
    else if (lines.length < 2) lines.push(w)
    else { lines[1] = `${lines[1].slice(0, n - 1).trimEnd()}\u2026`; return lines }
  }
  return lines.map((l) => (l.length > n ? `${l.slice(0, n - 1)}\u2026` : l))
}

/** Draw the graph into an <svg viewBox="0 0 600 400">. onPick(node) runs when a node is clicked.
 *  The selected node and its neighbours are named and their links lit; the rest step back.
 *  Nodes made in the latest wake pulse once. The whole drawing drifts as one group, never per node. */
export function draw(svg, nodes, links, { selected = null, onPick } = {}) {
  while (svg.firstChild) svg.removeChild(svg.firstChild)
  const key = nodes.map((n) => n.id).join(',') + '|' + links.map((l) => `${l.from}-${l.to}`).join(',')
  if (cache.key !== key) {
    const p = fit(layout(nodes, links, { width: 600, height: 400 }), 600, 400, 96, 36)
    separate(p, nodes, radius, 600, 400)
    cache = { key, pos: p }
  }
  const pos = cache.pos
  // one arrowhead per link kind, coloured by the same class as its line
  const defs = make('defs', {})
  for (const k of KINDS) {
    const m = make('marker', { id: `arrow-${k}`, viewBox: '0 0 8 8', refX: 7, refY: 4, markerWidth: 7, markerHeight: 7, orient: 'auto-start-reverse' })
    m.append(make('path', { d: 'M0 0.5 8 4 0 7.5z', class: `arrow l-${k}` }))
    defs.append(m)
  }
  svg.append(defs)
  const near = new Set(selected === null ? [] : [selected])
  for (const l of links) { if (l.from === selected) near.add(l.to); if (l.to === selected) near.add(l.from) }
  const lastWake = Math.max(-1, ...nodes.map((n) => (typeof n.sourceWake === 'number' ? n.sourceWake : -1)))
  const drift = make('g', { class: `drift${selected !== null ? ' focus' : ''}` })
  const halos = make('g', { class: 'halos', 'aria-hidden': 'true' })
  const edges = make('g', { class: 'links' })
  for (const l of links) {
    const a = pos.get(l.from), b = pos.get(l.to)
    if (!a || !b) continue
    const hot = selected !== null && (l.from === selected || l.to === selected)
    const target = nodes.find((x) => x.id === l.to)
    const kind = KINDS.includes(l.kind) ? l.kind : 'associated'
    const path = make('path', { d: curve(a, b, kind === 'associated' ? 0 : (target ? radius(target) : 6) + 3), class: `link l-${kind}${l.archived ? ' archived' : ''}${hot ? ' hot' : ''}` })
    if (kind !== 'associated') path.setAttribute('marker-end', `url(#arrow-${kind})`)
    if (kind === 'contradicts') path.setAttribute('stroke-dasharray', '6 4')
    if (kind === 'associated') path.setAttribute('stroke-dasharray', '2 4')
    edges.append(path)
  }
  const dots = make('g', { class: 'nodes' })
  const labels = make('g', { class: 'labels', 'aria-hidden': 'true' })
  const wanted = []
  for (const node of nodes) {
    const p = pos.get(node.id)
    const strength = typeof node.strength === 'number' ? node.strength : 0.5
    const r = radius(node)
    const fresh = lastWake >= 0 && node.sourceWake === lastWake
    const dim = selected !== null && !near.has(node.id)
    if (!node.archived) {
      const hr = (r * (1.8 + 1.6 * strength)).toFixed(1)
      halos.append(make('ellipse', { cx: p.x.toFixed(1), cy: p.y.toFixed(1), rx: hr, ry: hr, class: `halo k-${safe(node.kind)}${fresh ? ' fresh' : ''}${dim ? ' dim' : ''}` }))
    }
    const c = make('circle', {
      cx: p.x.toFixed(1), cy: p.y.toFixed(1), r: r.toFixed(1),
      class: `node k-${safe(node.kind)}${node.archived ? ' archived' : ''}${node.id === selected ? ' sel' : ''}${fresh ? ' fresh' : ''}${dim ? ' dim' : ''}`,
      'data-node': node.id,
    })
    const title = make('title', {})
    title.textContent = `[${node.kind}] ${node.text}`
    c.append(title)
    if (onPick) c.addEventListener('click', () => onPick(node))
    dots.append(c)
    wanted.push({ node, p, r, dim })
  }
  // Every memory is named: the selected one first, then its neighbours, then the strongest. Each
  // label goes where it clears other labels, every dot and every link line, and the canvas edge.
  // The selected memory may take two lines; the rest one line of about 24 characters, in full on hover.
  wanted.sort((a, b) => (b.node.id === selected) - (a.node.id === selected) || near.has(b.node.id) - near.has(a.node.id) || (b.node.strength ?? 0) - (a.node.strength ?? 0))
  const boxes = []
  const scale = Number(svg.dataset.labelScale) || 1
  const CH = 6.2 * scale, LH = 13 * scale
  // obstacles: points along each link, and each dot
  const pts = []
  for (const l of links) {
    const a = pos.get(l.from), b = pos.get(l.to)
    if (!a || !b) continue
    const steps = Math.max(2, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 8))
    for (let i = 1; i < steps; i++) pts.push({ x: a.x + ((b.x - a.x) * i) / steps, y: a.y + ((b.y - a.y) * i) / steps, r: 1 })
  }
  for (const { p, r } of wanted) pts.push({ x: p.x, y: p.y, r: r + 2 })
  const clear = (bx, by, w, h) => !boxes.some((b) => bx < b.x + b.w && bx + w > b.x && by < b.y + b.h && by + h > b.y) &&
    !pts.some((q) => q.x + q.r > bx && q.x - q.r < bx + w && q.y + q.r > by && q.y - q.r < by + h)
  for (const { node, p, r, dim } of wanted) {
    const isSel = node.id === selected
    const one = wrap(String(node.text), 24)
    const lines = isSel ? wrap(String(node.text), 26) : [one.length > 1 && !one[0].endsWith('\u2026') ? `${one[0]}\u2026` : one[0]]
    const w = Math.max(...lines.map((l) => l.length)) * CH, h = lines.length * LH
    const g = r + 5
    const spots = [
      { x: p.x + g, y: p.y - h / 2 + LH * 0.75, a: 'start', bx: p.x + g },
      { x: p.x - g, y: p.y - h / 2 + LH * 0.75, a: 'end', bx: p.x - g - w },
      { x: p.x, y: p.y + g + LH * 0.75, a: 'middle', bx: p.x - w / 2 },
      { x: p.x, y: p.y - g - h + LH * 0.75, a: 'middle', bx: p.x - w / 2 },
      { x: p.x + g, y: p.y + g + LH * 0.5, a: 'start', bx: p.x + g },
      { x: p.x - g, y: p.y + g + LH * 0.5, a: 'end', bx: p.x - g - w },
      { x: p.x + g, y: p.y - g - h + LH * 0.75, a: 'start', bx: p.x + g },
      { x: p.x - g, y: p.y - g - h + LH * 0.75, a: 'end', bx: p.x - g - w },
    ]
    const inside = (sp) => { const by = sp.y - LH * 0.75; return sp.bx >= 4 && sp.bx + w <= 596 && by >= 2 && by + h <= 398 }
    // first a spot clear of everything; failing that, one clear of other labels only
    const spot = spots.find((sp) => inside(sp) && clear(sp.bx, sp.y - LH * 0.75, w, h)) ??
      spots.find((sp) => inside(sp) && !boxes.some((b) => sp.bx < b.x + b.w && sp.bx + w > b.x && sp.y - LH * 0.75 < b.y + b.h && sp.y - LH * 0.75 + h > b.y))
    if (!spot) continue
    boxes.push({ x: spot.bx, y: spot.y - LH * 0.75, w, h })
    const t = make('text', { x: spot.x.toFixed(1), y: spot.y.toFixed(1), 'text-anchor': spot.a, class: `label${isSel ? ' sel' : ''}${dim ? ' dim' : ''}` })
    lines.forEach((l, i) => { const ts = make('tspan', { x: spot.x.toFixed(1), dy: i ? LH.toFixed(1) : '0' }); ts.textContent = l; t.append(ts) })
    labels.append(t)
  }
  drift.append(halos, edges, dots, labels)
  svg.append(drift)
}
