// The drafts in the lab: every agent that was written and not woken, to measure and to train before anybody wakes.
import { get } from '../lib/api.js'
import { drafted } from '../lib/creature.js'
import { takeDrafts } from '../lib/house.js'
import { empty } from '../lib/parts.js'
import { purpose } from '../lib/purpose.js'
import { did } from '../lib/ui.js'
import { html } from '../lib/view.js'
import { bring, inShort, madeBy, measure, train } from './draft-parts.js'
import { chipOf, EMPTY } from './drafts.js'
import { around, head, labPage } from './lab-parts.js'

function row(cx, d) {
  const work = (f) => async () => { if (cx.state.busy) return; cx.set({ busy: d.id }); await did(() => f()); cx.set({ busy: null }) }, off = !!cx.state.busy
  return html`<li key=${d.id}><a class="dr-n" href=${cx.href('draft', { sub: d.id })}><span class="dr-f">${drafted(d.name, 44)}</span><span class="dr-w"><span class="agb"><b class="el">${d.name}</b>${purpose(d)}</span><span class="el">${inShort(d.about, d.name) || madeBy(d)}</span></span></a>${chipOf(d)}<button type="button" class="btn" ?disabled=${off} aria-label=${`Measure ${d.name}`} onclick=${work(async () => { const g = await bring(d.id); await measure(cx, g.id, d.name) })}>Measure</button><button type="button" class="btn" ?disabled=${off} aria-label=${`Train ${d.name}`} onclick=${work(() => train(cx, d.id))}>Train</button></li>`
}
export default {
  css: true, around: around('untried'), every: 20_000,
  async load(cx) { const r = await get('/drafts', cx.signal).catch((err) => { if (err.status === 404) return null; throw err }); takeDrafts(r); return { r } },
  view(cx) {
    const r = cx.data?.r, l = r?.drafts ?? []
    return labPage(cx, 'untried', [head({ over: 'Drafts', title: 'Make them good before they wake', line: 'Nobody has woken these yet. Measure one to see what it adds, or train it further.' }),
      !cx.data ? '' : r === null ? empty('This house can’t list drafts yet', 'It is older than this app. Update it, then they stand here.', html`<a class="btn" href=${cx.href('computers')}>Look at its version</a>`)
        : l.length ? html`<ul class="un-l" aria-label="Drafts">${l.map((d) => row(cx, d))}</ul>` : empty('No drafts', EMPTY)])
  },
}
