// A screen an extension adds to the menu (keeper/src/screen-rules.ts): its parts are the app's own lists and boards, and they
// read only what the home holds itself: the agents, the work, what waits for the person, the projects. Nothing of the
// extension runs here. A screen that fails to draw twice is taken out of the menu on this device, and says so here.
import { get, post } from '../lib/api.js'
import { partOf } from '../lib/extension-strip.js'
import { colours } from '../lib/panel.js'
import { byId, house, living, nameOf, stateOf } from '../lib/house.js'
import { allowRights, failed, fails, FAILS, keepLook, mended, onOwnLook, rightsOf, screens, setPlain, showOriginal } from '../lib/own-look.js'
import { chip, head, whose } from '../lib/parts.js'
import { shared } from '../lib/places.js'
import { did, isPhone } from '../lib/ui.js'
import { html } from '../lib/view.js'
import { closes, load } from './canvas-live.js'

const NAMES = { front: 'Home', work: 'Everything', agents: 'Agents', guide: 'How it works' }
const GROUPS = { needs: 'Asks you', working: 'Runs', done: 'Done', repeating: 'Repeats' }
const STEPS = { planning: 'Makes the plan', planned: 'The plan waits', paused: 'On pause', done: 'Done', ended: 'Ended' }
/** What a part reads, as lines the app's blocks draw: { title, by, at, number, state }. */
const ITEMS = {
  agents: () => living().filter((c) => !c.onTask).map((c) => { const w = stateOf(c).word; return { id: `a${c.id}`, who: c.id, title: nameOf(c), by: w, state: w.charAt(0).toUpperCase() + w.slice(1) } }),
  projects: () => shared().filter((x) => x.project).map((x) => ({ id: `p${x.project.id}`, project: x.project.id, team: (x.project.team ?? []).map((w) => w.id), title: x.project.name, by: (STEPS[x.project.state] ?? 'Under way').toLowerCase(), state: STEPS[x.project.state] ?? 'Under way' })),
  waits: () => (house.needs?.creatures ?? []).flatMap((r) => r.reasons.map((x, i) => ({ id: `w${r.id}-${i}`, who: Number(String(r.id).split(':').pop()), title: x.text, by: nameOf(byId(r.id)) || r.name, at: x.at, state: x.kind === 'asks' ? 'Asks you' : 'Needs a look' }))),
  work: (d) => (d.jobs ?? []).map((j) => ({ id: `j${j.id}`, who: j.who?.id, number: j.id, title: j.text, by: j.who?.name, at: j.createdAt, state: GROUPS[j.group] ?? 'Other' })),
}
/** Whether a screen needs the list of jobs, which the page asks the home for. */
export const wantsJobs = (l) => l.some((s) => !s.off && s.parts.some((p) => p.own === 'work'))
/** A screen inside a page of the app: the parts as cards, or what it says when it can't be drawn. `state`: the page's own, where the
 *  failure of this opening is remembered; `of`: whose things it shows. */
export function inPage(cx, s, data, of) {
  const again = () => { mended(s.ext, s.id); cx.state[`xs${s.id}`] = false; cx.reload() }
  const off = (why) => html`<section class="xsn" role="status">${whose({ name: s.name, from: `by ${s.by}`, right: chip('Switched off', 'need') })}<p>This screen did not draw twice, so the app took it out on this device.${why ? ` What went wrong: ${why}.` : ''}</p><div class="k-acts"><button type="button" class="btn xs pri" onclick=${again}>Try it again</button><span></span><a class="k-out" href=${cx.href('changes')}>The extension<span aria-hidden="true"> →</span></a></div></section>`
  if (s.off) return off('')
  try { return s.parts.map((p) => card(s, p, data ?? {}, of)) } catch (err) {
    if (!cx.state[`xs${s.id}`]) { cx.state[`xs${s.id}`] = true; failed(s.ext, s.id) }
    return fails(s.ext, s.id) >= FAILS ? off(err.message) : html`<section class="xsn" role="status"><p>${s.name} could not be drawn just now: ${err.message}. After a second failure the app takes it out.</p></section>`
  }
}
export const markOf = (cx, s) => html`<a class="xsm" href=${cx.href('changes')}>${chip(`Screen by ${s.by}`)}</a>`
/** A page the extension wrote itself: in the frame it cannot leave, with no internet, told nothing of this home and heard by nobody.
 *  `cx.state.fr` holds its address for this opening. */
function ownPage(cx, s) {
  const key = `${s.ext}:${s.id}`
  if (cx.state.fr?.key !== key) {
    const run = cx.state.fr = { key, url: '', none: '' }
    void (async () => {
      await closes.ask()
      if (!closes.in) run.none = 'This browser can’t close a web page in. The Evoflock app can, and so can Chrome and Edge 152 or newer.'
      else try { run.url = `${(await post(`/looks/${s.ext}/live?page=${encodeURIComponent(s.frame)}`, {})).url}?${colours()}` } catch { run.none = 'The page can’t be shown right now.' }
      if (cx.state.fr === run) cx.draw()
    })()
  }
  const run = cx.state.fr, asks = rightsOf(s.ext), SEES = { agents: 'your agents', work: 'your work' }, what = asks.rights.map((r) => SEES[r]).join(' and ')
  if (run.none) return html`<section class="xsn" role="status">${whose({ name: s.name, from: `by ${s.by}` })}<p>${run.none}</p></section>`
  // what the person allowed goes in from here: the app hands it over, the page asks the home for nothing
  const told = asks.allowed ? { evoflock: 'home', ...(asks.rights.includes('agents') ? { agents: ITEMS.agents().map(({ title, state }) => ({ name: title, state })) } : {}), ...(asks.rights.includes('work') ? { work: ITEMS.work(cx.data ?? {}).map(({ title, by, state, at }) => ({ text: title, by: by ?? null, state, at })) } : {}) } : null
  if (run.url) queueMicrotask(() => {
    const box = document.querySelector(`.xsf[data-run="${CSS.escape(key)}"]`)
    if (!box) return
    if (!box.firstChild) load(box, run.url, `${s.name}, a page by ${s.by}`, () => box.isConnected, { key: `x:${key}`, off: { label: 'Switch the extension off', act: () => void did(() => keepLook(null), `${s.by} is switched off.`) } })
    const f = box.querySelector('iframe'), give = () => { if (box.told) f.contentWindow?.postMessage(box.told, '*') }
    box.told = told
    if (f && !f.gives) { f.gives = true; f.addEventListener('load', give) }
    give()
  })
  const ask = !asks.rights.length ? '' : asks.allowed ? html`<p class="xsl">It sees ${what}, which the app hands it. <button type="button" class="chbb" onclick=${() => void did(() => allowRights(s.ext, false), 'It sees nothing of this home any more.')}>Stop that</button></p>`
    : html`<div class="xsq" role="group" aria-label=${`${s.by} asks`}><p><b>${s.by} asks to see ${what}.</b> The app would hand them to this page, which has no internet and can’t pass them on. It changes nothing in your home.</p><div class="k-acts"><button type="button" class="btn xs pri" onclick=${() => void did(() => allowRights(s.ext, true), `It sees ${what} now.`)}>Let it see them</button><span></span></div></div>`
  return html`<section class="xsw" key=${key} aria-label=${s.name}><div class="xsf" key=${key} data-run=${key}></div>${ask}<p class="xsl">${s.by} wrote this page itself. It runs closed in, without the internet${asks.allowed ? '' : ', and it sees nothing of this home'}.</p></section>`
}
const NONE = { agents: 'Nobody lives here yet.', projects: 'No project yet. They stand here once an agent makes a plan of a big request.', waits: 'Nothing waits for you.', work: 'No work yet. A job you give an agent stands here.' }
const find = (id) => screens().find((x) => x.id === id && (x.place ?? 'menu') === 'menu') ?? null
/** The screens of the extension that is seen now for one place: 'agent' or 'project'. */
export const screensAt = (place) => screens().filter((x) => x.place === place)
/** Only what is of these agents and this project. `of`: { agents: [ids], project: id or undefined }; without it, everything. */
const within = (own, items, of) => !of ? items : items.filter((x) => (own === 'projects' ? (of.project !== undefined ? x.project === of.project : x.team.some((id) => of.agents.includes(id))) : of.agents.includes(x.who)))

/** One part as a card: its name, what it reads, and the list or board. Throws when it can't be drawn. */
function card(s, p, data, of) {
  const items = within(p.own, ITEMS[p.own](data), of), drawn = partOf({ extension: s.ext }, { name: p.name, show: p.show, by: 'state', items, more: false, empty: p.empty ?? NONE[p.own] })
  if (!drawn) throw new Error(`the part ${p.name} can't be drawn`)
  return items.length ? html`<section class="k-up xsp" key=${p.name} aria-label=${p.name}><div class="k-in">${drawn}</div></section>`
    : html`<section class="xsn" key=${p.name} aria-label=${p.name}>${whose({ name: p.name, from: 'a part of this screen' })}<p>${p.empty ?? NONE[p.own]}</p></section>`
}

export default {
  css: 'xs',
  every: 15_000,
  title: (cx) => find(cx.sub[0])?.name ?? 'A screen of an extension',
  async load(cx) {
    cx.state.off ??= onOwnLook(() => cx.draw())
    const s = find(cx.sub[0])
    const r = s?.frame ? rightsOf(s.ext) : null
    return { jobs: s?.parts.some((p) => p.own === 'work') || (r?.allowed && r.rights.includes('work')) ? (await get('/jobs', cx.signal)).jobs : null }
  },
  leave(cx) { cx.state.off?.(); cx.state.off = null },
  view(cx) {
    const s = find(cx.sub[0])
    if (!s) return html`${head({ title: 'This screen is not here' })}<div class="mainx xspg"><section class="xsn"><p>The extension that added it is switched off, or the app is open without extensions.</p><div class="k-acts"><a class="btn xs" href=${cx.href('changes')}>Look at your extensions</a></div></section></div>`
    // in place of one of the app's pages: the original is one press away, in this window
    const stands = s.replaces && !location.hash.startsWith('#/xs/') ? s.replaces : null
    const mark = html`${stands ? html`<button type="button" class="btn xs" onclick=${() => showOriginal(stands, true)}>Show the original</button>` : ''}<a class="xsm" href=${cx.href('changes')}>${chip(stands ? (isPhone() ? `By ${s.by}` : `In place of ${NAMES[stands]}, by ${s.by}`) : `Screen by ${s.by}`)}</a>`
    const again = () => { mended(s.ext, s.id); cx.state.tried = false; cx.reload() }
    const broken = (why) => html`${head({ title: s.name, right: mark })}<div class="mainx xspg"><section class="xsn" role="status">${whose({ name: s.name, from: `by ${s.by}`, right: chip('Switched off', 'need') })}<h2>This screen did not draw ${FAILS === 2 ? 'twice' : `${FAILS} times`}</h2><p>The app took it out of the menu on this device. Nothing else of the extension changed.${why ? ` ${why}` : ''}</p><div class="k-acts"><button type="button" class="btn xs pri" onclick=${again}>Try it again</button><button type="button" class="btn xs" onclick=${() => setPlain(true)}>Open without extensions</button><span></span><a class="k-out" href=${cx.href('changes')}>The extension<span aria-hidden="true"> →</span></a></div></section></div>`
    if (s.off) return broken('')
    if (s.frame) return html`${head({ title: s.name, right: mark })}<div class="mainx xspg">${ownPage(cx, s)}</div>`
    let parts
    try { parts = s.parts.map((p) => card(s, p, cx.data ?? {})) } catch (err) {
      // counted once for each time the screen is opened, not for each drawing
      if (!cx.state.tried) { cx.state.tried = true; failed(s.ext, s.id) }
      return fails(s.ext, s.id) >= FAILS ? broken(`What went wrong: ${err.message}.`) : html`${head({ title: s.name, right: mark })}<div class="mainx xspg"><section class="xsn" role="status"><p>This screen could not be drawn just now: ${err.message}. Open it once more; after a second failure the app takes it out of the menu.</p></section></div>`
    }
    return html`${head({ title: s.name, right: mark })}<div class="mainx xspg">${parts}</div>`
  },
}
