// The day dial: a 24-hour ring, midnight at the top, clockwise. Built as an SVG string from numbers only, so no
// creature text ever reaches innerHTML. Colours come from token classes, so both themes work.

export const DAY_MIN = 1440

export function pt(min, r, c = 160) {
  const a = (min / DAY_MIN) * 2 * Math.PI - Math.PI / 2
  return [c + r * Math.cos(a), c + r * Math.sin(a)]
}

export function arc(a, b, r, c = 160) {
  const [x1, y1] = pt(a, r, c), [x2, y2] = pt(b, r, c)
  const large = b - a > 720 ? 1 : 0
  return `M${x1.toFixed(1)} ${y1.toFixed(1)}A${r} ${r} 0 ${large} 1 ${x2.toFixed(1)} ${y2.toFixed(1)}`
}

const MIN_ARC = 6 // a very short wake still shows
const n = (v) => (Number.isFinite(v) ? v : 0)
const span = (s) => ({ a: n(s.a), b: Math.max(n(s.b), n(s.a) + MIN_ARC) })
const hhmm = (m) => `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(Math.round(m) % 60).padStart(2, '0')}`
const STARS = [[96, 104, 1.6], [226, 90, 1.3], [238, 214, 1.5], [104, 236, 1.2], [190, 70, 1.1], [70, 168, 1.4], [252, 150, 1.2]]

/**
 * opts: wakes [{a, b, live}] and sleeps [{a, b, live}] in minutes since local midnight; parts [{start, end, share 0..100}];
 * now and next in minutes (next may be null); nextLabel: show the next wake's time beside its dot.
 */
export function daySvg({ wakes = [], sleeps = [], parts = [], now = null, next = null, nextLabel = true, label = '' }) {
  const out = []
  out.push(`<svg class="dial-svg" viewBox="0 0 320 320" role="img" aria-label="">`)
  out.push('<g class="d-stars">' + STARS.map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}"/>`).join('') + '</g>')
  out.push('<circle class="d-track" cx="160" cy="160" r="136"/>')
  const ticks = []
  for (let h = 0; h < 24; h += 3) {
    const [x1, y1] = pt(h * 60, 146), [x2, y2] = pt(h * 60, 156)
    ticks.push(`<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}"/>`)
  }
  out.push('<g class="d-ticks">' + ticks.join('') + '</g>')
  const allowed = parts.filter((p) => p.share > 0).map((p) => {
    const end = p.end > p.start ? p.end : p.end + DAY_MIN
    const segs = end > DAY_MIN ? [[p.start, DAY_MIN], [0, end - DAY_MIN]] : [[p.start, end]]
    return segs.filter(([a, b]) => b - a > 1).map(([a, b]) => `<path d="${arc(a, b - 0.01, 112)}" stroke-width="${(2 + p.share / 10).toFixed(1)}"/>`).join('')
  })
  out.push('<g class="d-allowed">' + allowed.join('') + '</g>')
  out.push('<g class="d-sleeps">' + sleeps.map((s) => { const { a, b } = span(s); return `<path class="${s.live ? 'is-live' : ''}" d="${arc(a, b, 136)}"/>` }).join('') + '</g>')
  const live = wakes.find((w) => w.live)
  if (live) { const { a, b } = span(live); out.push(`<path class="d-glow" d="${arc(a, b, 136)}"/>`) }
  out.push('<g class="d-wakes">' + wakes.map((w) => { const { a, b } = span(w); return `<path d="${arc(a, b, 136)}"/>` }).join('') + '</g>')
  if (next !== null && Number.isFinite(next)) {
    const [x, y] = pt(next, 136)
    out.push(`<circle class="d-next" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="7"/>`)
    if (nextLabel) {
      const [tx, ty] = pt(next, 104)
      out.push(`<text class="d-next-t" x="${tx.toFixed(1)}" y="${(ty + 5).toFixed(1)}">${hhmm(next)}</text>`)
    }
  }
  if (now !== null && Number.isFinite(now)) {
    const [x, y] = pt(now, 136)
    out.push(`<circle class="d-halo" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="15"/><circle class="d-now" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="7.5"/>`)
  }
  // hour labels step aside for the next wake's time
  const near = (h) => nextLabel && next !== null && Number.isFinite(next) && Math.min(Math.abs(next - h), DAY_MIN - Math.abs(next - h)) < 75
  const hours = [[0, 160, 53, '00'], [360, 272, 165, '06'], [720, 160, 277, '12']].filter(([h]) => !near(h))
  out.push('<g class="d-hours">' + hours.map(([, x, y, t]) => `<text x="${x}" y="${y}">${t}</text>`).join('') + '</g>')
  out.push('</svg>')
  return out.join('')
}

/** A small dial for the week: track, long sleeps and wakes only. */
export function weekSvg({ wakes = [], sleeps = [] }) {
  return `<svg class="wk-svg" viewBox="0 0 320 320" aria-hidden="true"><circle class="wk-track" cx="160" cy="160" r="130"/>`
    + sleeps.map((s) => { const { a, b } = span(s); return `<path class="wk-sleep" d="${arc(a, b, 130)}"/>` }).join('')
    + wakes.map((w) => { const { a, b } = span({ a: w.a, b: Math.max(w.b, w.a + 14) }); return `<path class="wk-wake" d="${arc(a, b, 130)}"/>` }).join('')
    + '</svg>'
}

export { hhmm }
