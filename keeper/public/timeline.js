// The Story's time window: a range (hours, day, week, month, its whole life), zoom in and out, and step back and
// forward. Pure functions over numbers, so the page and the tests agree on every boundary.
import { midnight, MIN, HOUR, DAY } from './util.js'

export const RANGES = ['hours', 'day', 'week', 'month', 'life']
const MIN_SPAN = HOUR
const SPANS = { hours: 6 * HOUR, day: DAY, week: 7 * DAY, month: 30 * DAY }

/** The window [from, to) for a range, ending around `t`. A day starts at local midnight. */
export function windowFor(range, t, bornAt) {
  if (range === 'life') { const from = Math.min(bornAt ?? t - 7 * DAY, t - HOUR); return { from, to: t, range } }
  if (range === 'hours') { const to = Math.ceil(t / HOUR) * HOUR; return { from: to - SPANS.hours, to, range } }
  const to = midnight(midnight(t) + DAY + DAY / 2) // the next local midnight
  const days = range === 'day' ? 1 : range === 'week' ? 7 : 30
  return { from: midnight(to - days * DAY + DAY / 2), to, range }
}

/** The range a span of time is closest to, so the picker shows where the zoom has got to. */
export function rangeOf(span, lifeSpan) {
  if (lifeSpan && span >= lifeSpan * 0.98) return 'life'
  if (span < 0.75 * DAY) return 'hours'
  if (span < 4 * DAY) return 'day'
  if (span < 20 * DAY) return 'week'
  return 'month'
}

/** Zoom by a factor around the window's middle, kept between an hour and its whole life, never past now. */
export function zoom(win, factor, t, bornAt) {
  const lifeFrom = Math.min(bornAt ?? win.from, win.from)
  const max = Math.max(t - lifeFrom, MIN_SPAN)
  const span = Math.min(Math.max((win.to - win.from) * factor, MIN_SPAN), max)
  const mid = (win.from + win.to) / 2
  let to = Math.min(mid + span / 2, Math.max(t, win.to))
  let from = to - span
  if (from < lifeFrom) { from = lifeFrom; to = from + span }
  return { from: Math.round(from), to: Math.round(to), range: rangeOf(span, t - lifeFrom) }
}

/** Step a whole window back (-1) or forward (+1). A day steps by local days, so a clock change keeps midnight. */
export function pan(win, dir, t) {
  const span = win.to - win.from
  if (win.range === 'day' || win.range === 'week' || win.range === 'month') {
    const days = Math.round(span / DAY)
    const from = midnight(win.from + dir * days * DAY + DAY / 2)
    const to = midnight(win.to + dir * days * DAY + DAY / 2)
    return { ...win, from, to }
  }
  const to = Math.min(win.to + dir * span, Math.ceil(t / HOUR) * HOUR)
  return { ...win, from: to - span, to }
}

export const canGoForward = (win, t) => win.to < t - MIN

/** How long one bar of the chart lasts for a window. */
export function stepFor(span) {
  if (span <= 8 * HOUR) return 15 * MIN
  if (span <= 2 * DAY) return HOUR
  if (span <= 100 * DAY) return DAY
  return 7 * DAY
}

/** Bucket starts for a window: days and weeks start at local midnight. */
export function bucketStarts(win) {
  const step = stepFor(win.to - win.from)
  const out = []
  if (step < DAY) { for (let a = win.from; a < win.to; a += step) out.push(a) } else {
    const days = step / DAY
    for (let a = midnight(win.from); a < win.to; a = midnight(a + days * DAY + DAY / 2)) out.push(a)
  }
  return { step, starts: out }
}

/** Minutes awake and asleep, and the number of wakes, in each bucket. */
export function buckets(win, wakes, t) {
  const { step, starts } = bucketStarts(win)
  return starts.map((a, i) => {
    const b = starts[i + 1] ?? win.to
    let awake = 0, asleep = 0, n = 0
    for (const w of wakes) {
      const s = w.startedAt, e = w.endedAt ?? t
      const o = Math.max(0, Math.min(e, b) - Math.max(s, a))
      if (w.kind === 'sleep') asleep += o; else { awake += o; if (s >= a && s < b) n++ }
    }
    return { from: a, to: b, step, awake, asleep, wakes: n }
  })
}

/** Where to put the time labels under the strip: about six of them, on round hours or local midnights. */
export function ticks(win, most = 8) {
  const span = win.to - win.from
  const steps = [HOUR, 2 * HOUR, 3 * HOUR, 6 * HOUR, 12 * HOUR, DAY, 2 * DAY, 7 * DAY, 14 * DAY, 28 * DAY, 56 * DAY]
  const step = steps.find((s) => span / s <= most) ?? 112 * DAY
  const out = []
  if (step < DAY) {
    for (let a = Math.ceil(win.from / HOUR) * HOUR; a <= win.to; a += HOUR) {
      const local = Math.round((a - midnight(a)) / HOUR)
      if (local % (step / HOUR) === 0) out.push({ at: a, day: false })
    }
  } else {
    let a = midnight(win.from + DAY - 1)
    if (a < win.from) a = midnight(a + DAY + DAY / 2)
    let i = 0
    for (; a <= win.to; a = midnight(a + DAY + DAY / 2), i++) if (i % (step / DAY) === 0) out.push({ at: a, day: true })
  }
  return out
}

/** Where a moment falls in the window, 0..100. */
export const at = (win, ms) => Math.min(100, Math.max(0, ((ms - win.from) / (win.to - win.from)) * 100))
