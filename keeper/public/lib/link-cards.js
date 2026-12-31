// Links in a chat that belong to something connected become its card (docs/extensions.md). The home says which link is which
// card and what it shows; a link of nothing connected, or one whose service is silent, stays the plain link it is.
import { html } from './view.js'
import { get } from './api.js'
import { card } from './blocks.js'

const MAX = 3, KEEP = 300, AGAIN = 60_000
/** link -> { card, at } once the home answered, { wait } while it is asked */
const known = new Map()
/** The https links of a text, each once, in their order, without what ends a sentence after them. */
export function linksIn(text) {
  const l = []
  for (const m of String(text ?? '').matchAll(/https:\/\/[^\s<>"'`\\^{}|]+/g)) {
    let link = m[0].replace(/[.,;:!?]+$/, '')
    // a bracket that closes more than the link opened belongs to the sentence
    while (/[)\]]$/.test(link) && (link.match(/[)\]]/g) ?? []).length > (link.match(/[([]/g) ?? []).length) link = link.slice(0, -1).replace(/[.,;:!?]+$/, '')
    if (link.length <= 2000 && !l.includes(link)) l.push(link)
  }
  return l
}
/** What is known of a link now; asks the home when nothing is, and calls `again` once it answered. `ask`: for a test. */
export function cardOfLink(link, again, ask = (l) => get(`/extension-card?link=${encodeURIComponent(l)}`)) {
  const k = known.get(link), now = Date.now()
  if (k && (k.wait || now - k.at < AGAIN)) return k.card ?? null
  known.set(link, { wait: true, card: k?.card ?? null })
  if (known.size > KEEP) known.delete(known.keys().next().value)
  // a failure is no card, and is asked again later: a plain link is never wrong
  Promise.resolve().then(() => ask(link)).then((r) => r?.card ?? null, () => k?.card ?? null).then((c) => { const changed = JSON.stringify(c) !== JSON.stringify(k?.card ?? null); known.set(link, { card: c, at: Date.now() }); if (changed) again?.() })
  return k?.card ?? null
}
/** Where the page gets a picture of a card: from the home, which asks only a host the extension names. */
export const pictureOf = (extension, at) => (typeof at === 'string' && /^https:\/\//.test(at) ? `/api/extension-picture?extension=${encodeURIComponent(extension)}&at=${encodeURIComponent(at)}` : '')
/** The cards under what somebody wrote: up to three. `sign(icon, size)` draws a connection's sign; `press(button, item)`
 *  does what a button says, where the page can. */
export function linkCards(text, again, { sign = null, press = null, can = null, ask } = {}) {
  const cards = linksIn(text).slice(0, MAX).map((link) => cardOfLink(link, again, ask)).filter(Boolean)
  return cards.length ? html`<div class="k-lcs">${cards.map((c) => html`<div key=${`${c.extension}-${c.item.link}`}>${card({ show: c.show, buttons: c.buttons }, c.item, { sign: sign?.(c.connection.icon, 22) ?? '', name: c.name, from: c.connection.name === c.name ? '' : c.connection.name, old: c.old, src: (at) => pictureOf(c.extension, at), ...(press ? { press } : {}), ...(can ? { can } : {}) })}</div>`)}</div>` : ''
}
/** For a test: nothing is known any more. */
export const forgetCards = () => known.clear()
