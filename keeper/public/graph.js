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
  const r = Math.min(width, height) * 0.4
  const xs = new Float64Array(n), ys = new Float64Array(n)
  const index = new Map()
  sorted.forEach((node, i) => {
    const a = (2 * Math.PI * i) / n
    xs[i] = cx + r * Math.cos(a); ys[i] = cy + r * Math.sin(a)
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

const make = (tag, attrs) => {
  const e = document.createElementNS(SVG, tag)
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v))
  return e
}
const safe = (s) => String(s).replace(/[^a-z0-9-]/gi, '')

/** Draw the graph into an <svg viewBox="0 0 600 400">. onPick(node) runs when a node is clicked. */
export function draw(svg, nodes, links, { selected = null, onPick } = {}) {
  while (svg.firstChild) svg.removeChild(svg.firstChild)
  const pos = layout(nodes, links, { width: 600, height: 400 })
  const edges = make('g', { class: 'links' })
  for (const l of links) {
    const a = pos.get(l.from), b = pos.get(l.to)
    if (!a || !b) continue
    const line = make('line', { x1: a.x.toFixed(1), y1: a.y.toFixed(1), x2: b.x.toFixed(1), y2: b.y.toFixed(1), class: `l-${safe(l.kind)}${l.archived ? ' archived' : ''}` })
    if (l.kind === 'contradicts') line.setAttribute('stroke-dasharray', '4 3')
    edges.append(line)
  }
  const dots = make('g', { class: 'nodes' })
  for (const node of nodes) {
    const p = pos.get(node.id)
    const strength = typeof node.strength === 'number' ? node.strength : 0.5
    const c = make('circle', {
      cx: p.x.toFixed(1), cy: p.y.toFixed(1), r: (3 + 6 * strength).toFixed(1),
      class: `k-${safe(node.kind)}${node.archived ? ' archived' : ''}${node.id === selected ? ' sel' : ''}`,
      'data-node': node.id,
    })
    const title = make('title', {})
    title.textContent = `[${node.kind}] ${node.text}`
    c.append(title)
    if (onPick) c.addEventListener('click', () => onPick(node))
    dots.append(c)
  }
  svg.append(edges, dots)
}
