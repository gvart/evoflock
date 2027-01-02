// Links in a chat that belong to something connected become its card (docs/extensions.md). The home says which link is which
// card and what it shows; a link of nothing connected, or one whose service is silent, stays the plain link it is.
import { html } from './view.js'
import { get, post } from './api.js'
import { card, put } from './blocks.js'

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
/** What a button with a tool is given, as the card on the screen fills it: the home compares it with what the service says now. */
export const seenInput = (v, item) => (typeof v === 'string' ? put(v, item) : Array.isArray(v) ? v.map((x) => seenInput(x, item)) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, seenInput(x, item)])) : v)
/** After a press the card is asked for again, and stands as it was until the home answered. */
const stale = (link) => { const k = known.get(link); if (k) known.set(link, { card: k.card ?? null, at: 0 }) }
const pill = (cls, words, fn) => html`<button type="button" class=${cls} onclick=${fn}>${words}</button>`
/** link -> how a press stands: { ask: n } the person is asked, { busy: n } it is being done, { said, bad } what came of it */
const pressed = new Map()
/** The cards under what somebody wrote: up to three. `sign(icon, size)` draws a connection's sign. `job(words)`: what the page
 *  does with a button that gives work; without it such buttons are not shown. A button that changes something at the service asks
 *  first, under the card, and says there what came of it. `send`: for a test. */
export function linkCards(text, again, { sign = null, job = null, ask, send = (b) => post('/extension-press', b) } = {}) {
  const cards = linksIn(text).slice(0, MAX).map((link) => cardOfLink(link, again, ask)).filter(Boolean)
  const one = (c) => {
    const link = c.item.link, st = pressed.get(link) ?? {}, set = (v) => { pressed.set(link, v); if (pressed.size > KEEP) pressed.delete(pressed.keys().next().value); again?.() }
    const n = st.ask ?? st.busy, b = Number.isInteger(n) ? c.buttons[n] : null
    const go = async () => {
      // a second press on "Yes" before the page drew again sends nothing
      if (pressed.get(link)?.busy !== undefined) return
      set({ busy: n })
      try { const r = await send({ link, button: n, seen: seenInput(b.input ?? {}, c.item) }); stale(link); set({ said: r?.says || `${b.name}: done`, made: r?.link ?? null }); focus((box) => box?.querySelector('.k-yes')) }
      // the home says when nobody knows whether it was done: then the line does not claim "not done"
      catch (err) { stale(link); const said = String(err?.message ?? 'It could not be done.'); const unsure = /may have been done/i.test(said); set({ said: unsure ? said.replace(/^./, (c) => c.toUpperCase()) : said, bad: true, unsure }); focus((box) => box?.querySelector('.k-yes')) }
    }
    // by keyboard the place is never lost: into the question (on "No", since a yes changes something in the person's name), back to the button after a no, onto the line that says what came of it
    const focus = (find) => { if (typeof document === 'undefined') return; requestAnimationFrame(() => { const box = [...document.querySelectorAll('[data-card]')].find((e) => e.dataset.card === link); find(box)?.focus() }) }
    const no = () => { const name = b?.name; set({}); focus((box) => [...(box?.querySelectorAll('.k-acts button') ?? [])].find((e) => e.textContent.trim() === name)) }
    const press = (x) => { if (typeof x.job === 'string') { const words = put(x.job, c.item); if (words) job(words) } else { set({ ask: c.buttons.indexOf(x) }); focus((box) => box?.querySelector('.k-yes .btn:last-of-type')) } }
    const under = b && st.ask !== undefined ? html`<p class="k-yes" role="group" aria-label=${b.name} onkeydown=${(e) => { if (e.key === 'Escape') { e.stopPropagation(); no() } }}><span>${c.stranger && b.tool ? html`${b.name} at ${c.name}, in your name? It uses the tool <code class="k-mono">${b.tool}</code>.` : `${b.name} at ${c.name}, in your name?`}</span>${pill('btn xs pri', `Yes, ${b.name.toLowerCase()}`, go)}${pill('btn xs', 'No', no)}</p>`
      : b && st.busy !== undefined ? html`<p class="k-yes" role="status"><span class="k-live"><i aria-hidden="true"></i>${b.name}</span></p>`
      : st.said ? html`<p class=${`k-yes ${st.bad ? 'bad' : 'ok'}`} role="status" tabindex="-1"><span>${st.unsure ? html`<b>Not known whether it was done.</b> ` : st.bad ? 'Not done: ' : ''}${st.said}</span>${st.made ? html`<a class="k-out" href=${st.made} target="_blank" rel="noopener noreferrer">Open it<span aria-hidden="true"> →</span></a>` : ''}</p>` : ''
    return html`<div key=${`${c.extension}-${link}`} data-card=${link}>${card({ show: c.show, buttons: c.buttons }, c.item, { sign: sign?.(c.connection.icon, 22) ?? '', name: c.name, from: c.connection.name === c.name ? '' : c.connection.name, old: c.old, words: c.words, src: (at) => pictureOf(c.extension, at), press, can: (x) => (typeof x.job === 'string' ? !!job : typeof x.tool === 'string' && !c.old && st.busy === undefined) })}${under}</div>`
  }
  return cards.length ? html`<div class="k-lcs">${cards.map(one)}</div>` : ''
}
/** For a test: nothing is known any more. */
export const forgetCards = () => { known.clear(); pressed.clear() }
