// What the pages about many agents share: faces with the badge of a helper, and small words.
import { get, of } from '../lib/api.js'
import { creature } from '../lib/creature.js'
import { rowsWait } from '../lib/skeleton.js'
import { icon } from '../lib/ui.js'
import { html } from '../lib/view.js'

export const SHIELD = 'M10 2.500l6 2.200v4.600c0 4-2.600 6.700-6 8.200-3.400-1.500-6-4.200-6-8.200V4.700zM7.300 10l2 2 3.500-3.800'
export const quiet = (p) => p.catch((err) => { if (err.status === 401 || err.name === 'AbortError') throw err; return null })
/** What they work on and whether they are kept as they are, by their number. Those on another computer are asked one by one. */
export async function worksOf(list, signal) {
  const here = await quiet(get('/society/works', signal)), out = new Map((here?.creatures ?? []).map((x) => [x.creatureId, x]))
  await Promise.all(list.filter((c) => c.host).map(async (c) => { const now = await quiet(of(c.id).get('/now', signal)); if (now) out.set(c.id, now) }))
  return out
}
const NUMBERS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten']
/** "three", "14" */
export const count = (n) => NUMBERS[n] ?? String(n)
export const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1)
/** "Alba, Moss and Pip" */
export const listed = (l) => (l.length > 1 ? `${l.slice(0, -1).join(', ')} and ${l.at(-1)}` : l[0] ?? '')

export const waiting = () => html`<div role="status"><span class="vh">Loading</span>${rowsWait(5)}</div>`

/** A face with the badge of somebody who is a helper. */
export const holderFace = (c, w) => html`<span class="hof" style=${`width:${w}px;--b:${Math.max(18, Math.round(w * 0.42))}px`}>${creature(c, w)}<span aria-hidden="true">${icon(SHIELD, Math.max(12, Math.round(w * 0.24)), 2)}</span></span>`
export const youFace = (w) => html`<span aria-hidden="true" class="youf" style=${`width:${w}px;height:${w}px`}>You</span>`
