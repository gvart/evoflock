// A 24-hour line for the day schedule: midnight at the left edge, midnight again at the right. One
// segment per window, its fill as tall as the window's share; a handle at each boundary. A window that
// runs past midnight is drawn as two pieces of one segment. Built once per window count: a drag or a key
// press only moves custom properties, so focus and pointer capture survive. Text goes in as textContent.
const DAY = 1440

const pad = (n) => String(n).padStart(2, '0')
export const toMinutes = (hhmm) => { const [h, m] = String(hhmm).split(':').map(Number); return h * 60 + m }
export const toHHMM = (min) => { const m = ((Math.round(min) % DAY) + DAY) % DAY; return `${pad(Math.floor(m / 60))}:${pad(m % 60)}` }
export const len = (a, b) => ((b - a + DAY) % DAY) || DAY
export const span = (min) => { const h = Math.floor(min / 60), m = min % 60; return h && m ? `${h} h ${m} min` : h ? `${h} h` : `${m} min` }

const div = (cls, attrs = {}) => {
  const e = document.createElement('div')
  e.className = cls
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v))
  return e
}
const at = (e, name, min) => e.style.setProperty(name, `${((min / DAY) * 100).toFixed(4)}%`) // CSSOM, which the CSP allows

/** windows: { start, end, share, maxWakeMinutes? }[] covering the day. Absent maxWakeMinutes is the engine's 60 min default;
 *  one equal to its window's length is the whole window, kept as Infinity so it grows and shrinks with the window. onChange(windows) after an edit, onSelect(index) on a pick. */
export function dayline(root, windows, { onChange = () => {}, onSelect = () => {}, step = 15 } = {}) {
  let bounds = [], shares = [], maxes = [], rests = [], sel = 0, nowMin = null
  let built = -1
  let parts = { track: null, segs: [], handles: [], now: null }

  const list = () => {
    const n = bounds.length
    const ws = bounds.map((b, i) => {
      const w = { start: toHHMM(b), end: toHHMM(bounds[(i + 1) % n]), share: shares[i] }
      if (typeof maxes[i] === 'number') w.maxWakeMinutes = Math.min(maxes[i], lengthOf(i)) // only when the API gave it or the owner set it; Infinity, the whole window, goes out as its length
      if (typeof rests[i] === 'number') w.maxRestMinutes = rests[i] // max rest between wakes, only once given or set
      return w
    })
    const first = bounds.indexOf(Math.min(...bounds)) // the order the engine keeps: sorted by start
    return ws.slice(first).concat(ws.slice(0, first))
  }
  const lengthOf = (i) => len(bounds[i], bounds[(i + 1) % bounds.length])
  const clampMaxes = () => { for (let i = 0; i < bounds.length; i++) if (Number.isFinite(maxes[i]) && maxes[i] >= lengthOf(i)) maxes[i] = Infinity } // a run as long as its window follows the window
  const changed = () => { clampMaxes(); update(); onChange(list()) }

  function build() {
    while (root.firstChild) root.removeChild(root.firstChild)
    const n = bounds.length
    parts.track = div('day-track')
    parts.segs = []
    for (let i = 0; i < n; i++) {
      const pieces = [div('seg', { 'data-win': i }), div('seg seg-wrap', { 'data-win': i, 'aria-hidden': 'true' })]
      for (const p of pieces) {
        p.append(div('seg-fill'))
        p.addEventListener('click', () => select(i))
        parts.track.append(p)
      }
      parts.segs.push(pieces)
    }
    parts.now = div('now-mark', { 'aria-hidden': 'true' })
    const nowLabel = div('now-label'); nowLabel.textContent = 'now'; parts.now.append(nowLabel)
    parts.track.append(parts.now)
    parts.handles = []
    for (let i = 0; i < n; i++) {
      const h = div('handle', { role: 'slider', tabindex: 0, 'aria-valuemin': 0, 'aria-valuemax': DAY - step })
      h.append(div('handle-grip'), div('handle-label', { 'aria-hidden': 'true' }))
      wire(h, i)
      parts.track.append(h); parts.handles.push(h)
    }
    const ticks = div('day-ticks', { 'aria-hidden': 'true' })
    for (let hr = 0; hr <= 24; hr += 3) {
      const t = div('tick' + (hr % 6 ? '' : ' major'))
      t.textContent = pad(hr)
      at(t, '--x', hr * 60)
      ticks.append(t)
    }
    root.append(parts.track, ticks)
    built = n
  }

  function update() {
    if (built !== bounds.length) build()
    const n = bounds.length
    for (let i = 0; i < n; i++) {
      const a = bounds[i], b = a + lengthOf(i)
      const [main, wrap] = parts.segs[i]
      at(main, '--a', a); at(main, '--b', Math.min(b, DAY))
      wrap.hidden = b <= DAY
      if (b > DAY) { at(wrap, '--a', 0); at(wrap, '--b', b - DAY) }
      for (const p of [main, wrap]) {
        p.style.setProperty('--s', String(shares[i]))
        p.classList.toggle('zero', shares[i] === 0)
        p.classList.toggle('sel', i === sel)
      }
      main.setAttribute('aria-label', `${toHHMM(a)} to ${toHHMM(b)}, ${Math.round(shares[i] * 100)}%`)
      const h = parts.handles[i]
      at(h, '--x', a)
      h.querySelector('.handle-label').textContent = toHHMM(a)
      h.setAttribute('aria-valuenow', a)
      if (n > 1) { h.setAttribute('aria-valuemin', (bounds[(i - 1 + n) % n] + step) % DAY); h.setAttribute('aria-valuemax', (bounds[(i + 1) % n] - step + DAY) % DAY) }
      h.setAttribute('aria-valuetext', toHHMM(a))
      h.setAttribute('aria-label', n === 1 ? `Day starts at ${toHHMM(a)}` : `Boundary at ${toHHMM(a)}`)
    }
    parts.now.hidden = nowMin === null
    if (nowMin !== null) at(parts.now, '--x', nowMin)
  }

  /** Moves boundary i toward target by the shortest way round, stopping a step short of its neighbours. */
  function move(i, target) {
    const n = bounds.length
    const t = Math.round(target / step) * step
    if (n === 1) { bounds[0] = ((t % DAY) + DAY) % DAY; return changed() }
    const prev = bounds[(i - 1 + n) % n], next = bounds[(i + 1) % n]
    const room = len(prev, next)
    const cur = (bounds[i] - prev + DAY) % DAY
    const delta = ((t - bounds[i]) % DAY + DAY + DAY / 2) % DAY - DAY / 2
    const off = Math.max(step, Math.min(room - step, cur + delta))
    const v = (prev + off) % DAY
    if (v !== bounds[i]) { bounds[i] = v; changed() }
  }

  const minuteAt = (e) => {
    const r = parts.track.getBoundingClientRect()
    return Math.max(0, Math.min(DAY, ((e.clientX - r.left) / r.width) * DAY))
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
  /** The index list() gives window i: list() starts at the earliest start. */
  const listIndex = (i) => { const first = bounds.indexOf(Math.min(...bounds)); return (i - first + bounds.length) % bounds.length }

  const api = {
    set(ws) {
      bounds = ws.map((w) => toMinutes(w.start)); shares = ws.map((w) => w.share)
      maxes = ws.map((w) => (typeof w.maxWakeMinutes === 'number' ? (w.maxWakeMinutes >= len(toMinutes(w.start), toMinutes(w.end)) ? Infinity : w.maxWakeMinutes) : undefined))
      rests = ws.map((w) => (typeof w.maxRestMinutes === 'number' ? w.maxRestMinutes : undefined))
      sel = Math.min(sel, bounds.length - 1)
      built = -1; clampMaxes(); update()
    },
    windows: list,
    selected: () => sel,
    selectedListIndex: () => listIndex(sel),
    selectByList(j) { const first = bounds.indexOf(Math.min(...bounds)); select((first + j) % bounds.length) },
    selectedWindow: () => ({ start: bounds[sel], end: bounds[(sel + 1) % bounds.length], length: lengthOf(sel), share: shares[sel], maxWakeMinutes: maxes[sel], maxRestMinutes: rests[sel] }),
    selectedShare: () => shares[sel],
    select,
    mark(min) { nowMin = min; if (bounds.length) update() },
    share(v) { shares[sel] = v; changed() },
    rest(v) { rests[sel] = Math.min(1440, Math.max(0, Math.round(v))); changed() },
    max(v) { const m = Math.max(0, Math.round(v)); maxes[sel] = m >= lengthOf(sel) ? Infinity : m; changed() },
    /** Sets the selected window's start (which: 'start') or end ('end') boundary. */
    time(which, min) { const n = bounds.length; move(which === 'start' ? sel : (sel + 1) % n, min) },
    split() {
      const n = bounds.length
      const a = bounds[sel], L = lengthOf(sel)
      if (n >= 8 || L < 2 * step) return
      bounds.splice(sel + 1, 0, (a + Math.round(L / 2 / step) * step) % DAY)
      shares.splice(sel + 1, 0, shares[sel])
      maxes.splice(sel + 1, 0, maxes[sel])
      rests.splice(sel + 1, 0, rests[sel])
      changed(); onSelect(sel)
    },
    merge() {
      const n = bounds.length
      if (n <= 1) return
      const j = (sel + 1) % n
      const keep = shares[sel], keepMax = maxes[sel], keepRest = rests[sel]
      bounds.splice(j, 1); shares.splice(j, 1); maxes.splice(j, 1); rests.splice(j, 1)
      if (j === 0) sel = n - 2
      shares[sel] = keep; maxes[sel] = keepMax; rests[sel] = keepRest
      changed(); onSelect(sel)
    },
  }
  api.set(windows)
  return api
}
