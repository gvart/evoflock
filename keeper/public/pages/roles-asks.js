// What waits for a yes or a no, from everywhere it can come from, answered in place.
import { creature } from '../lib/creature.js'
import { byId, nameOf } from '../lib/house.js'
import { dialog } from '../lib/ui.js'
import { html } from '../lib/view.js'
import { answer as send, noOf, waitItem, yesesOf } from './home-needs.js'
import { youFace } from './team-parts.js'

/** The newest first. */
export const waitingFor = (needs) => [...(needs?.creatures ?? []).flatMap((r) => r.reasons.flatMap((x) => (x.waits ?? []).map((w) => ({ ...w, who: { id: r.id, name: r.name } })))), ...(needs?.others ?? []).map((w) => ({ ...w, who: w.creature }))].filter((w) => w.answer === 'yes').sort((a, b) => b.at - a.at)

async function answer(cx, w, yes, body = { yes }) {
  let why
  if (!yes && w.needsWhy) {
    let t = ''
    why = await dialog({ label: 'Why not?', view: (close, again) => html`<h2 class="dlh">What should be different?</h2><p class="dlt">It starts again from your words.</p><label class="vh" for="yn">What should be different</label><textarea id="yn" class="fd" maxlength="500" style="width:100%;height:110px;padding:10px 13px" oninput=${(_e, f) => { t = f.value; again() }}></textarea><div class="dlb"><button type="button" class="btn" onclick=${() => close()}>Not now</button><button type="button" class="btn pri" ?disabled=${!t.trim()} onclick=${() => close(t.trim())}>Say no</button></div>` })
    if (!why) return
  }
  cx.set({ answering: w.id })
  await send(cx, waitItem(w, w.who ?? {}), { ...body, ...(why ? { why } : {}) }, yes ? 'You said yes.' : 'You said no.')
  await cx.reload()
  cx.set({ answering: null })
}
export function asked(cx, w) {
  const c = w.who && (byId(w.who.id) ?? { ...w.who, alive: false }), busy = cx.state.answering === w.id, from = w.project?.name ?? w.job?.name
  return html`<div class="bx" key=${w.id}><div class="h">${c ? creature(c, 30) : youFace(30)}<span class="sm">${[c ? nameOf(c) : '', from].filter(Boolean).join(', ')}</span></div><p class="t">${w.text}</p><p class="y">${w.why ?? ''}</p><div class="b">${w.onlyNo ? '' : yesesOf(w).map(([label, body], i) => html`<button type="button" class=${i ? 'btn' : 'btn pri'} ?disabled=${busy} aria-label=${`${label}: ${w.text}`} onclick=${() => answer(cx, w, true, body)}>${label}</button>`)}<button type="button" class="btn" ?disabled=${busy} aria-label=${`${noOf(w)}: ${w.text}`} onclick=${() => answer(cx, w, false)}>${noOf(w)}</button></div></div>`
}
