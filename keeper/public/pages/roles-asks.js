// What waits for a yes or a no, from everywhere it can come from, answered in place.
import { post } from '../lib/api.js'
import { creature } from '../lib/creature.js'
import { byId, nameOf, refresh } from '../lib/house.js'
import { dialog, did } from '../lib/ui.js'
import { html } from '../lib/view.js'
import { youFace } from './team-parts.js'

/** The newest first; the same ones that `yes` of /needs counts. */
export const waitingFor = (needs) => [...(needs?.creatures ?? []).flatMap((r) => r.reasons.flatMap((x) => (x.waits ?? []).map((w) => ({ ...w, who: { id: r.id, name: r.name } })))), ...(needs?.others ?? []).map((w) => ({ ...w, who: w.creature }))].filter((w) => w.answer === 'yes').sort((a, b) => b.at - a.at)

async function answer(cx, w, yes) {
  let why
  if (!yes && w.needsWhy) {
    let t = ''
    why = await dialog({ label: 'Why not?', view: (close, again) => html`<h2 class="dlh">What should be different?</h2><p class="dlt">It starts again from your words.</p><label class="vh" for="yn">What should be different</label><textarea id="yn" class="fd" maxlength="500" style="width:100%;height:110px;padding:10px 13px" oninput=${(_e, f) => { t = f.value; again() }}></textarea><div class="dlb"><button type="button" class="btn" onclick=${() => close()}>Not now</button><button type="button" class="btn pri" ?disabled=${!t.trim()} onclick=${() => close(t.trim())}>Say no</button></div>` })
    if (!why) return
  }
  cx.set({ answering: w.id })
  await did(() => post(`/needs/${w.id}`, { yes, ...(why ? { why } : {}) }), yes ? 'You said yes.' : 'You said no.')
  await Promise.all([refresh(), cx.reload()])
  cx.set({ answering: null })
}
export function asked(cx, w) {
  const c = w.who && (byId(w.who.id) ?? { ...w.who, alive: false }), busy = cx.state.answering === w.id, from = w.project?.name ?? w.job?.name
  return html`<div class="bx" key=${w.id}><div class="h">${c ? creature(c, 30) : youFace(30)}<span class="sm">${[c ? nameOf(c) : '', from].filter(Boolean).join(', ')}</span></div><p class="t">${w.text}</p><p class="y">${w.why ?? ''}</p><div class="b">${w.onlyNo ? '' : html`<button type="button" class="btn pri" ?disabled=${busy} aria-label=${`Yes: ${w.text}`} onclick=${() => answer(cx, w, true)}>Yes</button>`}<button type="button" class="btn" ?disabled=${busy} aria-label=${`No: ${w.text}`} onclick=${() => answer(cx, w, false)}>No</button></div></div>`
}
