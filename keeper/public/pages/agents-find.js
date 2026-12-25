// Finding one of them by name, by what it did last or needs, and by what it is good at.
import { get } from '../lib/api.js'
import { nameOf } from '../lib/house.js'

/** Who is good at what is looked for, as the server says it: the best first, each with what speaks for it. */
export const foundFor = (cx, id) => { const k = cx.state.skills; return k && k.q === (cx.state.find ?? '').trim() ? k.found.find((f) => String(f.id) === String(id)) : null }
let asking = null
export function lookFor(cx, v) {
  const q = v.trim()
  clearTimeout(asking)
  if (q.length < 2 || cx.state.skills?.q === q) return
  // a moment after the last letter
  asking = setTimeout(async () => {
    let r
    // 400: only words like "who is the best" so far
    try { r = await get(`/skills?q=${encodeURIComponent(q.slice(0, 200))}`, cx.signal) } catch (err) { if (err.status === 401 || err.name === 'AbortError') return; r = { found: [], unread: [], failed: err.status !== 400 } }
    if ((cx.state.find ?? '').trim() === q) cx.set({ skills: { q, ...r } })
  }, 350)
}
/** Its place among those that were found, and why; null when it was not. By name first, then by skill, then by what it did last or needs. */
export function foundBy(cx, c, q, n) {
  const at = cx.state.skills?.found.findIndex((f) => String(f.id) === String(c.id)) ?? -1, good = foundFor(cx, c.id), why = good?.why[0]?.text
  if (nameOf(c).toLowerCase().includes(q)) return { at: -1, why }
  if (good) return { at, why }
  return (c.lastTitle ?? '').toLowerCase().includes(q) || n?.items.some((i) => i.text.toLowerCase().includes(q)) ? { at: 1e6 } : null
}
export const stopLooking = () => clearTimeout(asking)
