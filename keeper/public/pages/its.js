// A screen an extension adds to every agent (keeper/src/screen-rules.ts, place "agent"): one more page under its name, made of
// the app's own lists and boards and filled with this agent's own things. Nothing of the extension runs here.
import { get } from '../lib/api.js'
import { nameOf } from '../lib/house.js'
import { onOwnLook } from '../lib/own-look.js'
import { head } from '../lib/parts.js'
import { html } from '../lib/view.js'
import { inPage, markOf, screensAt, wantsJobs } from './xs.js'

const find = (cx) => screensAt('agent').find((x) => x.id === cx.sub[0]) ?? null
export default {
  css: true,
  every: 15_000,
  title: (cx) => find(cx)?.name ?? 'A screen of an extension',
  async load(cx) {
    cx.state.off ??= onOwnLook(() => cx.draw())
    const s = find(cx)
    return { jobs: s && wantsJobs([s]) ? (await get('/jobs', cx.signal)).jobs : null }
  },
  leave(cx) { cx.state.off?.(); cx.state.off = null },
  view(cx) {
    const s = find(cx), me = cx.creature
    if (!s) return html`${head({ title: 'This screen is not here' })}<div class="mainx itspg"><section class="xsn"><p>The extension that added it is switched off, or the app is open without extensions.</p><div class="k-acts"><a class="btn xs" href=${cx.href('changes')}>Look at your extensions</a></div></section></div>`
    return html`${head({ title: s.name, line: `Of ${nameOf(me)}`, right: markOf(cx, s) })}<div class="mainx itspg">${inPage(cx, s, cx.data, { agents: [Number(me.id)] })}</div>`
  },
}
