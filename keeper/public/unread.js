// New posts and messages since the owner last looked: a dot with a count on Society and Talk, and one on each
// creature in the switcher that has written something unread. Talk opens the creature watched, so its dot counts
// that one's messages only; another's are on its own dot. Read marks are kept keeper-side.
import { getJson, getScope } from './util.js'
import { society } from './society.js'
import { S } from './app.js'

/** Whether this keeper keeps read marks: many creatures, or /api/now carrying `unread`. */
export const hasMarks = () => !!society() || !!S.now?.unread

let last = { society: 0, talk: { total: 0, byCreature: {} } }
/** Unread messages from one creature. */
export const unreadOf = (id) => Number(last.talk?.byCreature?.[String(id)] ?? 0)

function dot(sel, n, what) {
  for (const d of document.querySelectorAll(sel)) {
    d.hidden = !n
    d.textContent = n > 99 ? '99+' : String(n)
    d.setAttribute('aria-label', `${n} unread ${what}${n === 1 ? '' : 's'}`)
  }
}
export function drawUnread() {
  dot('[data-unread="society"]', Number(last.society ?? 0), 'post')
  dot('[data-unread="talk"]', society() ? unreadOf(getScope()) : Number(last.talk?.total ?? 0), 'message')
  for (const a of document.querySelectorAll('#sw-list [data-creature], #sw-top [data-creature]')) {
    const n = unreadOf(a.dataset.creature)
    let d = a.querySelector('.sw-dot')
    if (n && !d) { d = document.createElement('span'); d.className = 'sw-dot'; a.append(d) }
    if (d) { d.hidden = !n; d.textContent = n > 99 ? '99+' : String(n) }
    // the link's own label is what is read out, so the count goes into its description
    if (n) a.title = `${n} unread message${n === 1 ? '' : 's'}`; else a.removeAttribute('title')
  }
}
/** Reads GET /api/unread, only kept by a keeper with many creatures. */
export async function refreshUnread() {
  if (!society()) { if (S.now?.unread) { last = S.now.unread; drawUnread() } return } // one creature: /api/now carries the counts, when kept
  try { last = await getJson('/api/unread') } catch { return }
  drawUnread()
}
