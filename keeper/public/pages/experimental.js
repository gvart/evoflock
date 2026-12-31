// Settings, Experimental: what is still being tried, a card each with its own switch. All of it is off until the person switches
// it on; the house keeps the choice for every device, and an agent is offered only what is on.
import { EXPERIMENTS, saveTrying, trying } from '../lib/features.js'
import { did, icon, toggle } from '../lib/ui.js'
import { html } from '../lib/view.js'
import { frame } from './app-frame.js'

const FLASK = 'M8 3h4M9 3v5l-4 8h10l-4-8V3'
/** A small drawing of a chat with an agent's own controls in it. */
const PICS = {
  panels: () => html`<span class="xpp" aria-hidden="true"><i class="me"></i><i></i><span><b class="on"></b><b class="on"></b><b></b><b class="on"></b><b></b></span><i class="s"></i></span>`,
}
const MEANS = [['check', 'Off until you switch it on, for every device of this home'], ['check', 'Switching off only hides it. What an agent made stays as a file.'], ['warn', 'It can change or go away with an update'], ['eye', 'Agents are told only about what is on']]
const OWN = ['Yes and no to what agents ask', 'Anything that spends money', 'Access, sign-in, backup']
const SIGN = { check: 'M4 10.500l4 4l8-9', warn: 'M10 3l8 14H2zM10 8v4M10 14.500v.500', eye: 'M2 10s3-5.500 8-5.500S18 10 18 10s-3 5.500-8 5.500S2 10 2 10zM10 8a2 2 0 1 0 .1 0', lock: 'M5 9h10v8H5zM7 9V6.500a3 3 0 0 1 6 0V9' }

export default {
  css: true,
  view(cx) {
    const on = trying()
    const flip = (id, to) => did(() => saveTrying(to ? [...on, id] : on.filter((x) => x !== id)), to ? 'Switched on. Your agents are told.' : 'Switched off.')
    return frame(cx, { title: 'Experimental', line: `${on.length} of ${EXPERIMENTS.length} switched on. Things we are still trying: they work, but may change.`, body: html`<div class="xpg">
<ul class="xpl">${EXPERIMENTS.map((x) => { const is = on.includes(x.id)
    return html`<li class="k-up" key=${x.id}><div class="k-in">
<div class="k-who"><span class="xpm" aria-hidden="true">${icon(FLASK, 14)}</span><b>Evoflock</b><span>still being tried</span><span class="xps"><b>${is ? 'On' : 'Off'}</b>${toggle({ on: is, label: x.name, onchange: (to) => flip(x.id, to) })}</span></div>
<h2 class="xph">${x.name}</h2>
<div class="xpd">${PICS[x.id]?.() ?? ''}<dl>${x.facts.map(([a, b]) => html`<div key=${a}><dt>${a}</dt><dd>${b}</dd></div>`)}</dl></div>
<div class="xpa"><button type="button" class=${is ? 'btn xs' : 'btn xs pri'} onclick=${() => flip(x.id, !is)}>${is ? 'Switch off' : 'Switch it on'}</button></div>
</div></li>` })}
<li class="xpn"><h2 class="xph">More will stand here</h2><p>What we are still trying comes here first, switched off. What proves itself moves to Features; what does not is taken out, and this page says so before it goes.</p></li></ul>
<div class="xpo"><section class="k-card"><h2 class="k-lb">What “experimental” means</h2><ul>${MEANS.map(([i, t]) => html`<li key=${t} class=${i}>${icon(SIGN[i], 17)}<span>${t}</span></li>`)}</ul></section>
<section class="k-card"><h2 class="k-lb">Still only the app’s own</h2><ul>${OWN.map((t) => html`<li key=${t} class="lock">${icon(SIGN.lock, 17)}<span>${t}</span></li>`)}</ul><p class="sm">Nothing experimental can answer, cover or hide these.</p></section></div></div>` })
  },
}
