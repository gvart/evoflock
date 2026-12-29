// GitHub: one press, GitHub's own pages, and back. Then what may happen in each project.  #/connections/new/github
import { get, patch, post } from '../lib/api.js'
import { did, icon, pick } from '../lib/ui.js'
import { html } from '../lib/view.js'
import { field, sentence } from './connections-forms.js'
import { sign } from './connections-brands.js'
import { guideText } from './connections-parts.js'

/** The kinds that stand for it in an address: an agent asks for "github". With a key it is another kind, one step further. */
export const isGithub = (sub) => sub[0] === 'new' && (sub[1] === 'githubapp' || (sub[1] === 'github' && sub[2] !== 'key'))
const FRESH = 45 * 60_000, TICK = 2000
// one sign-in at a time. `for`: the connection that is signed in anew, or 'new'
let one = null, timer = null
export function stopGithub() { clearTimeout(timer); timer = null; one = null }

/** The address is asked for before the press, so that the button is a plain link and no browser takes it for an advertisement. */
async function begin(cx, id, made) {
  const me = one = { for: id ?? 'new', url: '', state: '', direct: true, open: false, stuck: false, address: '', wrong: '', busy: false, at: Date.now(), made }
  try {
    const r = await post(id ? `/connections/${id}/github` : '/connections/github')
    if (one !== me) return
    if (!/^https?:\/\//.test(r.url)) throw new Error('that is not an address')
    Object.assign(me, { url: r.url, state: r.state, direct: r.direct, stuck: !r.direct })
  } catch (err) { if (one !== me || err.status === 401) return; me.wrong = sentence(err.message) }
  cx.draw()
}
function wait(cx, me) {
  clearTimeout(timer)
  timer = setTimeout(async () => {
    const r = await get(`/connections/github/${me.state}`).catch((err) => (err.status === 409 ? { over: sentence(err.message) } : null))
    if (one !== me) return
    if (r?.made) return end(me, r.made)
    if (r?.wrong || r?.over) { await begin(cx, me.for === 'new' ? null : me.for, me.made); if (one && !one.wrong) one.wrong = r.wrong ?? r.over; return cx.draw() }
    wait(cx, me)
  }, TICK)
}
function end(me, id) { const { made } = me; stopGithub(); made(id) }
async function finish(cx, me) {
  if (!me.address.trim()) { me.wrong = 'Paste the address first.'; return cx.draw() }
  Object.assign(me, { busy: true, wrong: '' }); cx.draw()
  try { const { id } = await post('/connections/signed', { address: me.address.trim() }); if (one === me) end(me, id) } catch (err) { if (err.status !== 401 && one === me) { Object.assign(me, { busy: false, wrong: sentence(err.message) }); cx.draw() } }
}
/** The button and what follows it. `made(id)`: told once it went through. */
function press(cx, id, words, made, cls = 'btn pri') {
  if (one?.for !== (id ?? 'new') || (!one.open && one.url && Date.now() - one.at > FRESH)) void begin(cx, id, made)
  const me = one, set = (o) => { Object.assign(me, o); cx.draw() }
  const link = me.url ? html`<a class=${cls} href=${me.url} target="_blank" rel="noopener" onclick=${() => { set({ open: true, wrong: '' }); if (me.direct) wait(cx, me) }}>${me.open ? 'Open GitHub again' : words}${icon('open', 16)}</a>` : html`<button type="button" class=${cls} disabled>${words}</button>`
  return html`<div class="ghp" key="press"><div class="tg">${link}${me.open && me.direct ? html`<span class="asn" role="status">Go on at GitHub. This page goes on by itself.</span>` : ''}</div>
${me.wrong ? html`<p class="aiw" role="alert">${me.wrong}</p>` : ''}
${me.open ? me.stuck ? html`<form novalidate onsubmit=${(e) => { e.preventDefault(); void finish(cx, me) }}>${field({ id: 'gh-back', label: 'Paste the address of the page you end on', value: me.address, mode: 'url', holder: 'http://…/auth/github?…', oninput: (v) => set({ address: v, wrong: '' }), hint: 'That page may say that it can’t be reached. Only its address matters. Copy all of it from the top of the browser.' })}<button type="submit" class="btn pri" ?disabled=${me.busy}>Finish</button></form>` : html`<button type="button" class="tx" onclick=${() => set({ stuck: true })}>The last page could not be reached</button>` : ''}</div>`
}

const always = () => html`<section class="bx ghs" key="always"><h2 class="lab">Always so</h2>${['Agents work on branches of their own. They can’t change main.', 'Only you merge.', 'No agent ever sees the key.'].map((t) => html`<p>${icon('check', 18, 2.2)}<span>${t}</span></p>`)}</section>`

/** Connecting an account. The page of the connection comes after it, where its projects are. */
export function connectGithub(cx, back) {
  const n = cx.data.connections.filter((x) => x.signs === 'github').length
  return html`<div class="cnp" key="github"><div class="cnh">${back(cx.href('connections', { sub: 'new' }), 'Choose another kind')}${sign('github', 52)}<div><h1>GitHub</h1><p class="sm">Work on your projects</p></div></div>
<div class="cnc two"><section class="bx cnv"><h2 class="h2">${n ? 'Connect another GitHub account' : 'Connect your GitHub account'}</h2><p>GitHub opens. Sign in there, choose which projects your agents may see, and you are back here. There is no key to copy.</p>${press(cx, null, 'Connect GitHub', (id) => { cx.go('connections', { sub: id }); post(`/connections/${id}/test`).then(() => cx.sub[0] === id && cx.reload(), () => { /* its page says how it stands */ }) })}${n ? html`<p class="sm">GitHub asks which account you mean. If it doesn’t show the other one, choose “Use a different account” there.</p>` : ''}<p class="sm">Do you have an access key, or a GitHub server of your own? <a class="tx" href=${cx.href('connections', { sub: ['new', 'github', 'key'] })}>Use a key instead</a></p></section>
<aside class="cna">${always()}</aside></div></div>`
}

// ---- its projects, on the page of the connection
const GLOBE = 'M3 10a7 7 0 1 0 14 0a7 7 0 1 0-14 0M3 10h14M10 3c-4 4-4 10 0 14c4-4 4-10 0-14'
const MAY = [['alone', 'By itself'], ['ask', 'Asks you first'], ['look', 'Only reads']]
/** Asks GitHub. Not with every look of the page at the house, because each one is a call there. */
export async function loadProjects(cx, id) {
  const keep = (hub) => { if (cx.sub[0] === id) cx.set({ hub }) }
  try { keep({ id, projects: (await get(`/connections/${id}/projects`)).projects }) } catch (err) { if (err.status !== 401) keep({ id, projects: cx.state.hub?.id === id ? cx.state.hub.projects : null, wrong: sentence(err.message) }) }
}
async function setMay(cx, x, p, may) {
  const put = (v) => { const h = cx.state.hub; cx.set({ hub: { ...h, projects: h.projects.map((y) => (y.id === p.id ? { ...y, may: v } : y)) } }) }, short = p.name.split('/').at(-1)
  put(may)
  if (!await did(() => patch(`/connections/${x.id}`, { projects: { [p.id]: may } }), may === 'alone' ? `Agents open pull requests in ${short} by themselves. You merge.` : may === 'ask' ? `Agents ask you before each pull request in ${short}.` : `Agents only read ${short}.`)) put(p.may)
}
let watching = null
/** Back from choosing projects at GitHub: they are looked at again. */
const watch = (cx, id) => { unwatch(); const f = () => { if (document.hidden) return; unwatch(); void loadProjects(cx, id) }; document.addEventListener('visibilitychange', f); window.addEventListener('focus', f); watching = f }
export function unwatch() { if (watching) { document.removeEventListener('visibilitychange', watching); window.removeEventListener('focus', watching); watching = null } }

export function githubPart(cx, x, after) {
  const h = cx.state.hub?.id === x.id ? cx.state.hub : null, l = h?.projects, q = (cx.state.pq ?? '').trim().toLowerCase(), shown = (l ?? []).filter((p) => p.name.toLowerCase().includes(q))
  const owners = new Set((l ?? []).map((p) => p.name.split('/')[0])), again = cx.state.again
  const choose = (cls) => html`<a class=${cls} href=${x.values.choose} target="_blank" rel="noopener" onclick=${() => watch(cx, x.id)}>Choose projects at GitHub${icon('open', 16)}</a>`
  const mayOf = (p) => (p.write === false ? html`<span class="sm ghw">Only reads, set at GitHub</span>` : pick({ value: p.may, options: MAY.map(([value, label]) => ({ value, label })), label: p.name, onchange: (k) => setMay(cx, x, p, k) }))
  return html`<section class="bx cnv ghl" key="projects"><div class="tg"><div><h2 class="h2">Projects${l?.length ? html` <span class="sm">${l.length}</span>` : ''}</h2></div>${(l?.length ?? 0) > 12 ? html`<label class="vh" for="pq">Search projects</label><input id="pq" class="fd" type="search" placeholder="Search projects" value=${cx.state.pq ?? ''} oninput=${(e, el) => cx.set({ pq: el.value })}>` : ''}</div>
${h?.wrong ? html`<p class="aiw" role="alert">${h.wrong}</p>` : ''}
${!h ? html`<p class="asn" role="status">Asking GitHub for your projects</p>` : l && !l.length ? html`<div class="ghn"><p>GitHub shows Evoflock none of your projects yet. Choose there which ones your agents may see.</p>${choose('btn pri')}</div>` : ''}
${l?.length ? html`<p class="sm">May an agent open a pull request by itself? Merging is always yours.</p>` : ''}
${shown.length ? html`<ul class="ghr">${shown.map((p) => html`<li key=${`p-${p.id}`}><div class="ghnm"><a class="el" href=${p.link} target="_blank" rel="noopener" title=${p.name}>${owners.size > 1 ? p.name : p.name.split('/').at(-1)}</a><span class=${`ghv${p.private ? ' in' : ''}`}>${icon(p.private ? 'lock' : GLOBE, 13)}<span>${p.private ? 'Private' : 'Public'}</span></span></div>${mayOf(p)}</li>`)}</ul>` : l?.length ? html`<p class="asn" role="status">No project like that.</p>` : ''}
<div class="ghg">${l?.length ? choose('tx') : ''}${again ? press(cx, x.id, `Sign in as ${x.values.owner}`, () => { cx.set({ again: false }); void loadProjects(cx, x.id); after() }, 'btn') : html`<button type="button" class="tx" onclick=${() => cx.set({ again: true })}>Sign in again</button>`}</div></section>`
}
/** What stands beside them: the rules that nobody can switch off, and the guide. */
export const githubRules = () => always()
export const githubGuide = (text) => html`<details class="ghd"><summary>What the agents are told about it</summary><div class="cngt">${guideText(text)}</div></details>`
