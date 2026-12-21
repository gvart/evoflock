// A 24-hour dial for the day schedule: midnight at the top, clockwise. One arc per window, a handle at
// each boundary. Drawn once per window count; a drag or a key press only moves attributes, so focus and
// pointer capture survive. Every piece of text goes in as textContent.
const SVG = 'http://www.w3.org/2000/svg'
const DAY = 1440
const C = 150, R = 112 // viewBox 0 0 300 300

const pad = (n) => String(n).padStart(2, '0')
export const toMinutes = (hhmm) => { const [h, m] = String(hhmm).split(':').map(Number); return h * 60 + m }
export const toHHMM = (min) => { const m = ((Math.round(min) % DAY) + DAY) % DAY; return `${pad(Math.floor(m / 60))}:${pad(m % 60)}` }

const make = (tag, attrs = {}) => {
  const e = document.createElementNS(SVG, tag)
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v))
  return e
}
const point = (min, r = R) => {
  const a = (min / DAY) * 2 * Math.PI - Math.PI / 2
  return [C + r * Math.cos(a), C + r * Math.sin(a)]
}
const f = (n) => n.toFixed(2)
const len = (a, b) => ((b - a + DAY) % DAY) || DAY
function arcPath(a, b) {
  const L = len(a, b)
  const [x0, y0] = point(a)
  if (L === DAY) { const [xm, ym] = point(a + DAY / 2); return `M${f(x0)} ${f(y0)}A${R} ${R} 0 1 1 ${f(xm)} ${f(ym)}A${R} ${R} 0 1 1 ${f(x0)} ${f(y0)}` }
  const [x1, y1] = point(b)
  return `M${f(x0)} ${f(y0)}A${R} ${R} 0 ${L > DAY / 2 ? 1 : 0} 1 ${f(x1)} ${f(y1)}`
}

/** windows: { start, end, share, maxWakeMinutes? }[] covering the day. onChange(windows) after an edit, onSelect(index) on a pick. */
export function ring(svg, windows, { onChange = () => {}, onSelect = () => {}, step = 15 } = {}) {
  // maxes: run time per wake; undefined is unset, Infinity is the whole window, so it follows a moved boundary
  let bounds = [], shares = [], maxes = [], sel = 0, nowMin = null
  let built = -1
  let parts = { hits: [], arcs: [], handles: [], now: null, label: null, sub: null }

  const list = () => {
    const n = bounds.length
    const ws = bounds.map((b, i) => {
      const w = { start: toHHMM(b), end: toHHMM(bounds[(i + 1) % n]), share: shares[i] }
      if (maxes[i] !== undefined) w.maxWakeMinutes = Math.min(maxes[i], len(b, bounds[(i + 1) % n])) // never longer than the window
      return w
    })
    const first = bounds.indexOf(Math.min(...bounds)) // the order the engine keeps: sorted by start
    return ws.slice(first).concat(ws.slice(0, first))
  }
  const changed = () => { update(); onChange(list()) }

  function build() {
    while (svg.firstChild) svg.removeChild(svg.firstChild)
    const n = bounds.length
    svg.append(make('circle', { class: 'track', cx: C, cy: C, r: R }))
    const ticks = make('g', { class: 'ticks', 'aria-hidden': 'true' })
    for (let h = 0; h < 24; h++) {
      const major = h % 3 === 0
      const [x0, y0] = point(h * 60, R - 22), [x1, y1] = point(h * 60, R - (major ? 30 : 25))
      ticks.append(make('line', { x1: f(x0), y1: f(y0), x2: f(x1), y2: f(y1), class: major ? 'major' : '' }))
      if (major) {
        const [tx, ty] = point(h * 60, R - 42)
        const t = make('text', { x: f(tx), y: f(ty), 'text-anchor': 'middle', 'dominant-baseline': 'central' })
        t.textContent = pad(h)
        ticks.append(t)
      }
    }
    svg.append(ticks)
    const hitG = make('g', { class: 'hits' }), arcG = make('g', { class: 'arcs' })
    parts.hits = []; parts.arcs = []
    for (let i = 0; i < n; i++) {
      const hit = make('path', { class: 'hit', 'data-win': i })
      const arc = make('path', { class: 'arc', 'data-win': i })
      for (const p of [hit, arc]) p.addEventListener('click', () => select(i))
      hitG.append(hit); arcG.append(arc)
      parts.hits.push(hit); parts.arcs.push(arc)
    }
    svg.append(hitG, arcG)
    parts.now = make('g', { class: 'now', 'aria-hidden': 'true' })
    parts.now.append(make('line', {}), make('circle', { r: 3.5 }))
    svg.append(parts.now)
    const center = make('g', { class: 'center', 'aria-hidden': 'true' })
    parts.label = make('text', { x: C, y: C - 6, 'text-anchor': 'middle', class: 'c-time' })
    parts.sub = make('text', { x: C, y: C + 16, 'text-anchor': 'middle', class: 'c-share' })
    center.append(parts.label, parts.sub)
    svg.append(center)
    const handleG = make('g', { class: 'handles' })
    parts.handles = []
    for (let i = 0; i < n; i++) {
      const h = make('circle', { class: 'handle', r: 11, role: 'slider', tabindex: 0, 'aria-valuemin': 0, 'aria-valuemax': DAY - step })
      wire(h, i)
      handleG.append(h); parts.handles.push(h)
    }
    svg.append(handleG)
    built = n
  }

  function update() {
    if (built !== bounds.length) build()
    const n = bounds.length
    for (let i = 0; i < n; i++) {
      const a = bounds[i], b = bounds[(i + 1) % n]
      const d = arcPath(a, b)
      parts.hits[i].setAttribute('d', d)
      const arc = parts.arcs[i]
      arc.setAttribute('d', d)
      arc.setAttribute('stroke-opacity', shares[i] === 0 ? '0.9' : (0.22 + 0.78 * shares[i]).toFixed(2))
      arc.classList.toggle('zero', shares[i] === 0)
      arc.classList.toggle('sel', i === sel)
      const h = parts.handles[i]
      const [x, y] = point(a)
      h.setAttribute('cx', f(x)); h.setAttribute('cy', f(y))
      h.setAttribute('aria-valuenow', a)
      if (n > 1) { h.setAttribute('aria-valuemin', (bounds[(i - 1 + n) % n] + step) % DAY); h.setAttribute('aria-valuemax', (b - step + DAY) % DAY) }
      h.setAttribute('aria-valuetext', toHHMM(a))
      h.setAttribute('aria-label', n === 1 ? `Day starts at ${toHHMM(a)}` : `Boundary at ${toHHMM(a)}`)
    }
    const s = Math.min(sel, n - 1)
    parts.label.textContent = `${toHHMM(bounds[s])}–${toHHMM(bounds[(s + 1) % n])}`
    parts.sub.textContent = `${Math.round(shares[s] * 100)}%`
    parts.now.hidden = nowMin === null
    if (nowMin !== null) {
      const [x0, y0] = point(nowMin, R + 16), [x1, y1] = point(nowMin, R - 18)
      const [line, dot] = parts.now.children
      for (const [k, v] of Object.entries({ x1: f(x0), y1: f(y0), x2: f(x1), y2: f(y1) })) line.setAttribute(k, v)
      dot.setAttribute('cx', f(x0)); dot.setAttribute('cy', f(y0))
    }
  }

  /** Moves boundary i toward target by the shortest way round, stopping a step short of its neighbours. */
  function move(i, target) {
    const n = bounds.length
    const t = Math.round(target / step) * step
    if (n === 1) { bounds[0] = ((t % DAY) + DAY) % DAY; return changed() }
    const prev = bounds[(i - 1 + n) % n], next = bounds[(i + 1) % n]
    const span = len(prev, next)
    const cur = (bounds[i] - prev + DAY) % DAY
    const delta = ((t - bounds[i]) % DAY + DAY + DAY / 2) % DAY - DAY / 2
    const off = Math.max(step, Math.min(span - step, cur + delta))
    const v = (prev + off) % DAY
    if (v !== bounds[i]) { bounds[i] = v; changed() }
  }

  function minuteAt(e) {
    const p = svg.createSVGPoint()
    p.x = e.clientX; p.y = e.clientY
    const q = p.matrixTransform(svg.getScreenCTM().inverse())
    const a = Math.atan2(q.y - C, q.x - C) + Math.PI / 2
    return ((a / (2 * Math.PI)) * DAY + DAY) % DAY
  }

  function wire(h, i) {
    let drag = null
    h.addEventListener('pointerdown', (e) => {
      e.preventDefault()
      drag = e.pointerId
      h.setPointerCapture(e.pointerId)
      h.classList.add('drag')
      h.focus()
    })
    h.addEventListener('pointermove', (e) => { if (drag === e.pointerId) move(i, minuteAt(e)) })
    const end = (e) => { if (drag === e.pointerId) { drag = null; h.classList.remove('drag') } }
    h.addEventListener('pointerup', end)
    h.addEventListener('pointercancel', end)
    h.addEventListener('keydown', (e) => {
      const n = bounds.length
      const d = { ArrowRight: step, ArrowUp: step, ArrowLeft: -step, ArrowDown: -step, PageUp: 60, PageDown: -60 }[e.key]
      if (d) { e.preventDefault(); return move(i, bounds[i] + d) }
      if (n < 2 || (e.key !== 'Home' && e.key !== 'End')) return
      e.preventDefault()
      const prev = bounds[(i - 1 + n) % n], next = bounds[(i + 1) % n]
      const v = (prev + (e.key === 'Home' ? step : len(prev, next) - step)) % DAY
      if (v !== bounds[i]) { bounds[i] = v; changed() }
    })
  }

  function select(i) { sel = i; update(); onSelect(i) }

  const api = {
    set(ws) {
      bounds = ws.map((w) => toMinutes(w.start)); shares = ws.map((w) => w.share)
      maxes = ws.map((w, i) => (w.maxWakeMinutes !== undefined && w.maxWakeMinutes >= len(bounds[i], toMinutes(w.end)) ? Infinity : w.maxWakeMinutes))
      sel = Math.min(sel, bounds.length - 1)
      built = -1; update()
    },
    windows: list,
    selected: () => sel,
    selectedShare: () => shares[sel],
    selectedMax: () => maxes[sel],
    selectedLength: () => len(bounds[sel], bounds[(sel + 1) % bounds.length]),
    select,
    mark(min) { nowMin = min; if (bounds.length) update() },
    share(v) { shares[sel] = v; changed() },
    max(v) { maxes[sel] = v; changed() },
    split() {
      const n = bounds.length
      const a = bounds[sel], L = len(a, bounds[(sel + 1) % n])
      if (n >= 8 || L < 2 * step) return
      bounds.splice(sel + 1, 0, (a + Math.round(L / 2 / step) * step) % DAY)
      shares.splice(sel + 1, 0, shares[sel]); maxes.splice(sel + 1, 0, maxes[sel])
      changed(); onSelect(sel)
    },
    merge() {
      const n = bounds.length
      if (n <= 1) return
      const j = (sel + 1) % n
      const keep = shares[sel], keepMax = maxes[sel]
      bounds.splice(j, 1); shares.splice(j, 1); maxes.splice(j, 1)
      if (j === 0) sel = n - 2
      shares[sel] = keep; maxes[sel] = keepMax
      changed(); onSelect(sel)
    },
  }
  api.set(windows)
  return api
}
