// Shared helpers: DOM, the API, and one clock (the Pi's time zone) for every time on the page.

export const $ = (id) => document.getElementById(id)
export function el(tag, cls, text) {
  const e = document.createElement(tag)
  if (cls) e.className = cls
  if (text !== undefined && text !== null) e.textContent = String(text)
  return e
}
export const MIN = 60_000
export const HOUR = 3_600_000
export const DAY = 86_400_000

// ---- the API. With many creatures, per-creature paths go to /api/c/<id>/...; the rest stay global.
let scope = null
export const setScope = (id) => { scope = id }
export const getScope = () => scope
/** A creature id from an address: 2 here, or "h1:2" on another host. */
export const cidOf = (s) => (/^\d+$/.test(s ?? '') ? Number(s) : /^[\w-]+:\d+$/.test(s ?? '') ? s : null)
const SCOPED = /^\/api\/(now|today|week|wakes|events|stream|mood|brain|self|origins|saidvsdid|live|shot|messages|settings|accounts|backups|versions|evolution|command|claude|creature|projects|canvas)(?=[/?]|$)/
export const scoped = (p, id = scope) => (id !== null && SCOPED.test(p) ? `/api/c/${id}${p.slice(4)}` : p)
/** A place's address: with many creatures it names the creature. */
export const hrefFor = (path) => (scope !== null && !/^#\/(all|society|lives|review|nursery|setup)(\/|$)/.test(path) ? `#/c/${scope}${path.slice(1)}` : path)
let onAuthLost = () => {}
export const setAuthLost = (fn) => { onAuthLost = fn }
export async function api(path, opts) {
  const res = await fetch(scoped(path), opts)
  if (res.status === 401) { onAuthLost(); throw new Error('login required') }
  return res
}
export async function getJson(path) {
  const res = await api(path)
  if (!res.ok) throw new Error(`${path}: ${res.status}`)
  return res.json()
}
export async function postJson(path, body) {
  const res = await api(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
  let data = {}
  try { data = await res.json() } catch { /* empty body */ }
  return { ok: res.ok && data.ok !== false, ...data }
}

// ---- time, always in the Pi's zone so the dial, the schedule and every label agree
let zone
export const setZone = (z) => { if (z) zone = z }
export const getZone = () => zone
const parts = (ms, o) => Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: zone, hourCycle: 'h23', ...o }).formatToParts(new Date(ms)).map((p) => [p.type, p.value]))
export function clock(ms) {
  if (!Number.isFinite(ms)) return '—'
  const p = parts(ms, { hour: '2-digit', minute: '2-digit' })
  return `${p.hour}:${p.minute}`
}
/** Minutes since local midnight, with seconds as a fraction. */
export function minOfDay(ms) {
  const p = parts(ms, { hour: '2-digit', minute: '2-digit', second: '2-digit' })
  return Number(p.hour) * 60 + Number(p.minute) + Number(p.second) / 60
}
export const midnight = (ms) => ms - Math.round(minOfDay(ms) * MIN) - (ms % 1000)
export function dayKey(ms) {
  const p = parts(ms, { year: 'numeric', month: '2-digit', day: '2-digit' })
  return `${p.year}-${p.month}-${p.day}`
}
export const dayShort = (ms) => new Intl.DateTimeFormat('en-GB', { timeZone: zone, weekday: 'short' }).format(new Date(ms))
export const dayLong = (ms) => new Intl.DateTimeFormat('en-GB', { timeZone: zone, weekday: 'long' }).format(new Date(ms))
export const dateLong = (ms) => new Intl.DateTimeFormat('en-GB', { timeZone: zone, weekday: 'long', day: 'numeric', month: 'long' }).format(new Date(ms))
export const dateShort = (ms) => new Intl.DateTimeFormat('en-GB', { timeZone: zone, day: 'numeric', month: 'short' }).format(new Date(ms))
/** "Today, 03:00", "Yesterday, 03:00" or "Saturday 19 Dec, 03:00", seen from `now`. */
export function when(ms, now) {
  const d = Math.round((midnight(now) - midnight(ms)) / DAY)
  if (d === 0) return `Today, ${clock(ms)}`
  if (d === 1) return `Yesterday, ${clock(ms)}`
  return `${new Intl.DateTimeFormat('en-GB', { timeZone: zone, weekday: 'long', day: 'numeric', month: 'short' }).format(new Date(ms))}, ${clock(ms)}`
}
/** "43 min", "1 h 29 min", "2 days" */
export function dur(ms) {
  const m = Math.max(0, Math.round(ms / MIN))
  if (m < 60) return `${m} min`
  if (m < 48 * 60) { const h = Math.floor(m / 60), r = m % 60; return r ? `${h} h ${r} min` : `${h} h` }
  return `${Math.round(m / 1440)} days`
}
/** Plain words for a stretch of days, for the restore warning. */
export function spanWords(ms) {
  const h = ms / HOUR
  if (h < 1) return 'a few minutes'
  if (h < 20) return `${Math.round(h)} hour${Math.round(h) === 1 ? '' : 's'}`
  const d = Math.round(ms / (DAY / 2)) / 2
  const words = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven']
  const whole = Math.floor(d)
  if (d <= 1) return 'a day'
  if (whole < words.length) return `${words[whole]}${d % 1 ? ' and a half' : ''} days`
  return `${Math.round(d)} days`
}
export const pct = (v) => `${Math.round(v * 100)}%`
export const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v))
export const home = (p) => String(p).replace(/^\/home\/creature\/home(?=\/|$)/, '~').replace(/^\/home\/creature(?=\/|$)/, '~')
export const base = (p) => String(p).split('/').filter(Boolean).pop() ?? String(p)
/** A hash of a payload, so a poll re-renders only what changed. */
export const sig = (v) => JSON.stringify(v ?? null)

// ---- mood: one quadrant, one tint, the same everywhere
export function moodQuad(m) {
  if (!m || typeof m.valence !== 'number' || typeof m.arousal !== 'number') return null
  return m.valence >= 0 ? (m.arousal >= 0 ? 'pleasant-lively' : 'pleasant-calm') : (m.arousal >= 0 ? 'unpleasant-lively' : 'unpleasant-calm')
}
export const QUAD_WORDS = { 'pleasant-lively': 'pleasant and lively', 'pleasant-calm': 'pleasant and calm', 'unpleasant-calm': 'unpleasant and calm', 'unpleasant-lively': 'unpleasant and lively' }

/** Sets the creature's look: tint name (a --mood-* suffix), and its classes. */
export function setCreature(node, { tint = 'unknown', awake = false, asleep = false, dim = false, faded = false } = {}) {
  if (!node) return
  node.style.setProperty('--tint', `var(--mood-${tint})`)
  node.classList.toggle('is-awake', awake)
  node.classList.toggle('is-asleep', asleep)
  node.classList.toggle('is-dim', dim)
  node.classList.toggle('is-faded', faded)
}

export const ICON = {
  file: '<svg viewBox="0 0 18 18" aria-hidden="true"><path d="M4 3.5h10M4 7.5h10M4 11.5h7"/></svg>',
  web: '<svg viewBox="0 0 18 18" aria-hidden="true"><circle cx="8" cy="8" r="5"/><path d="M12 12l3.5 3.5"/></svg>',
  face: '<svg viewBox="0 0 18 18" aria-hidden="true"><circle cx="6.5" cy="8" r=".8"/><circle cx="11.5" cy="8" r=".8"/><path d="M6.5 11.5q2.5 2 5 0"/></svg>',
  ok: '<svg viewBox="0 0 18 18" aria-hidden="true"><circle cx="9" cy="9" r="7.5"/><path d="M5.5 9.2l2.3 2.3 4.7-4.8"/></svg>',
  ring: '<svg viewBox="0 0 18 18" aria-hidden="true"><circle cx="9" cy="9" r="7.5"/></svg>',
  warn: '<svg viewBox="0 0 18 18" aria-hidden="true"><path d="M9 2l7.5 13h-15z"/><path d="M9 7v3.5M9 12.6v.4"/></svg>',
  oct: '<svg viewBox="0 0 18 18" aria-hidden="true"><path d="M6 1.5h6L16.5 6v6L12 16.5H6L1.5 12V6z"/></svg>',
}
