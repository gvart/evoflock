// Features: a switch for each of the seven. One that is off is only hidden; nothing of it is deleted, and what runs goes on.
import { features, FEATURES, saveFeatures, setOf, SETS } from '../lib/features.js'
import { did, icon, toggle } from '../lib/ui.js'
import { html } from '../lib/view.js'
import { frame } from './app-frame.js'

export default {
  css: true,
  view(cx) {
    const on = features(), set = setOf(on)
    const flip = (id, to) => did(() => saveFeatures(to ? [...on, id] : on.filter((x) => x !== id)))
    return frame(cx, { title: 'Features', line: 'Switch off what you don’t use. It is only hidden: nothing is deleted, and what runs goes on.', body: html`<div class="ftb">
<div class="fth"><b role="status">${on.length} of ${FEATURES.length} switched on</b><div class="tg" role="group" aria-label="Start again from"><span class="sm">Start again from</span>${SETS.map((s) => html`<button type="button" class="ch" key=${s.id} aria-pressed=${String(s === set)} onclick=${() => did(() => saveFeatures(s.has))}>${s.name}</button>`)}</div></div>
<ul class="ftl">${FEATURES.map((f) => { const is = on.includes(f.id)
    return html`<li key=${f.id} class=${is ? '' : 'off'}><span class="fti">${icon(f.icon, 22)}</span><span class="ftt"><b>${f.name}${f.id === 'breed' ? html`<span class="ftg">Only in Evoflock</span>` : ''}</b><span class="sm">${f.line}</span></span><span class="sm ftw">${f.where}</span>${toggle({ on: is, label: f.name, onchange: (to) => flip(f.id, to) })}</li>` })}</ul>
<p class="sm">Always on: Agents, what needs you, Work, Versions, Search and Settings.</p></div>` })
  },
}
