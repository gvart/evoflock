// Whom something is done with: those who are chosen stand in the night, large, and a round button beside them finds others by name.
// The same on every page that asks for somebody, with three who live here or with forty. Its css: `@import url("who-pick.css");`
import { night } from '../lib/parts.js'
import { icon } from '../lib/ui.js'
import { html } from '../lib/view.js'

// `at` is an object of the page that outlives a drawing, such as cx.state: what is open and typed is kept there, as at.whom.
const PLUS = 'M10 4v12M4 10h12'

/** The list with its search. items: [{value, name, pic(width), sub?}]. A press calls onpick; where `one` is asked for it closes. */
function list({ at, items, on, onpick, redraw, one, label }) {
  const st = at.whom, find = st.find.trim().toLowerCase(), some = items.filter((x) => x.name.toLowerCase().includes(find))
  const close = (e) => { at.whom = null; redraw(); queueMicrotask(() => e.closest?.('.wh')?.querySelector('.wha')?.focus()) }
  return html`<div class="whl" key="list" role="group" aria-label=${label} onkeydown=${(e, b) => { if (e.key !== 'Escape') return; e.stopPropagation(); e.preventDefault(); close(b) }}>
<input class="fd" type="search" aria-label="Find one" placeholder="Find one" autocomplete="off" value=${st.find} oninput=${(_e, i) => { st.find = i.value; redraw() }}>
<div class="whr">${some.map((x) => html`<button type="button" key=${String(x.value)} aria-pressed=${String(on(x.value))} onclick=${(_e, b) => { onpick(x.value); if (one) close(b); else redraw() }}>${x.pic(34)}<span class="el">${x.name}</span>${x.sub ? html`<span class="sm" aria-hidden="true">${x.sub}</span>` : ''}${on(x.value) ? icon('check', 18, 2.4) : ''}</button>`)}${some.length ? '' : html`<p class="sm">Nobody here is called that.</p>`}</div></div>`
}
/** The round button that opens the list, and the list. For a page that shows the chosen ones in its own way. */
export function finder(o) {
  const is = !!o.at.whom
  return html`<div class="wh"><button type="button" class="tx wha" aria-expanded=${String(is)} onclick=${() => { o.at.whom = is ? null : { find: '' }; o.redraw() }}>${icon(PLUS, 18)}${o.word ?? 'Add somebody'}</button>${is ? list(o) : ''}</div>`
}
const SIZES = [[1, 132], [2, 112], [4, 88], [8, 64], [16, 50], [Infinity, 40]]
/** The chosen ones in the night. `one`: exactly one is chosen, and pressing the button takes another in its place. `low`: less high, in a window. */
export function whos(o) {
  const { at, items, on, onpick, redraw, label, one = false, low = false } = o, is = !!at.whom, here = items.filter((x) => on(x.value)), w = Math.round(SIZES.find(([n]) => here.length <= n)[1] * (low ? 0.72 : 1)), named = here.length <= 8
  const flip = () => { at.whom = is ? null : { find: '' }; redraw() }, others = items.length > (one ? 1 : 0)
  return html`<div class=${`wh${is ? ' open' : ''}`}><section class=${`nsc whs${low ? ' low' : ''}`} aria-label=${label}>${night}<div class="whf">
${here.map((x) => (one ? html`<div class="who1" key=${String(x.value)}>${x.pic(w)}<b>${x.name}</b></div>` : html`<button type="button" class="who1" key=${String(x.value)} aria-label=${`Take ${x.name} out`} title=${`Take ${x.name} out`} onclick=${() => { onpick(x.value); redraw() }}>${x.pic(w)}${named ? html`<b class="el">${x.name}</b>` : ''}</button>`))}
${others ? html`<button type="button" class="who1 wha" aria-expanded=${String(is)} aria-label=${one ? 'Somebody else' : here.length ? 'Add somebody' : 'Choose somebody'} onclick=${flip}><span class="whp" style=${`--w:${Math.max(48, Math.round(w * 0.7))}px`}>${icon(one ? 'M4 7h11l-3-3M16 13H5l3 3' : PLUS, 24, 2)}</span>${named ? html`<b>${one ? 'Somebody else' : 'Add'}</b>` : ''}</button>` : ''}</div></section>${is ? list(o) : ''}</div>`
}
