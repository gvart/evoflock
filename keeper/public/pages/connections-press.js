// Connecting with one press: the service's own page opens, and this one goes on by itself. GitHub (connections-github.js) and every other
// service where that is possible.  #/connections/new/<kind>
import { get, post } from '../lib/api.js'
import { icon } from '../lib/ui.js'
import { html } from '../lib/view.js'
import { field, sentence } from './connections-forms.js'
import { sign } from './connections-brands.js'
import { guideText } from './connections-parts.js'

const FRESH = 45 * 60_000, TICK = 2000
// one sign-in at a time. `for`: the connection that is signed in anew, or the kind of a new one
let one = null, timer = null
export function stopPress() { clearTimeout(timer); timer = null; one = null }

/** The address is asked for before the press, so that the button is a plain link and no browser takes it for an advertisement. */
async function begin(cx, how) {
  const me = one = { for: how.key, how, url: '', state: '', direct: true, open: false, stuck: false, address: '', wrong: '', busy: false, at: Date.now() }
  try {
    const r = await post(how.path, how.body)
    if (one !== me) return
    if (r.made) return end(me, r.made)
    if (!/^https?:\/\//.test(r.url)) throw new Error('that is not an address')
    // the app itself waits where the browser ends, and brings it here
    const direct = r.direct || (how.caught && !!window.wrenApp)
    Object.assign(me, { url: r.url, state: r.state, direct, stuck: !direct })
  } catch (err) { if (one !== me || err.status === 401) return; me.wrong = sentence(err.message) }
  cx.draw()
}
function wait(cx, me) {
  clearTimeout(timer)
  timer = setTimeout(async () => {
    const r = await get(`${me.how.look}/${me.state}`).catch((err) => (err.status === 409 ? { over: sentence(err.message) } : null))
    if (one !== me) return
    if (r?.made) return end(me, r.made)
    if (r?.wrong || r?.over) { await begin(cx, me.how); if (one && !one.wrong) one.wrong = r.wrong ?? r.over; return cx.draw() }
    wait(cx, me)
  }, TICK)
}
function end(me, id) { stopPress(); me.how.made(id) }
async function finish(cx, me) {
  if (!me.address.trim()) { me.wrong = 'Paste the address first.'; return cx.draw() }
  Object.assign(me, { busy: true, wrong: '' }); cx.draw()
  try { const { id } = await post('/connections/signed', { address: me.address.trim() }); if (one === me) end(me, id) } catch (err) { if (err.status !== 401 && one === me) { Object.assign(me, { busy: false, wrong: sentence(err.message) }); cx.draw() } }
}
/** The button and what follows it. `how`: { key, path, body, look, place: what the service is called, back: the end of the last page's address, made(id): told once it went through }. */
export function press(cx, how, words, cls = 'btn pri') {
  if (one?.for !== how.key || (!one.open && one.url && Date.now() - one.at > FRESH)) void begin(cx, how)
  const me = one, set = (o) => { Object.assign(me, o); cx.draw() }
  const link = me.url ? html`<a class=${cls} href=${me.url} target="_blank" rel="noopener" onclick=${() => { set({ open: true, wrong: '' }); wait(cx, me) }}>${me.open ? `Open ${how.place} again` : words}${icon('open', 16)}</a>`
    : me.wrong ? html`<button type="button" class=${cls} onclick=${() => { void begin(cx, how); cx.draw() }}>Try again</button>` : html`<button type="button" class=${cls} disabled>${words}</button>`
  return html`<div class="ghp" key="press"><div class="tg">${link}${me.open && me.direct ? html`<span class="asn" role="status">Go on at ${how.place}. This page goes on by itself.</span>` : ''}</div>
${me.wrong ? html`<p class="aiw" role="alert">${me.wrong}</p>` : ''}
${me.open ? me.stuck ? html`<form novalidate onsubmit=${(e) => { e.preventDefault(); void finish(cx, me) }}>${field({ id: 'gh-back', label: 'Paste the address of the page you end on', value: me.address, mode: 'url', holder: `http://…${how.back}?…`, oninput: (v) => set({ address: v, wrong: '' }), hint: 'That page may say that it can’t be reached. Only its address matters. Copy all of it from the top of the browser.' })}<button type="submit" class="btn pri" ?disabled=${me.busy}>Finish</button></form>` : html`<button type="button" class="tx" onclick=${() => set({ stuck: true })}>The last page could not be reached</button>` : ''}</div>`
}
export const alwaysSo = (l) => html`<section class="bx ghs" key="always"><h2 class="lab">Always so</h2>${l.map((t) => html`<p>${icon('check', 18, 2.2)}<span>${t}</span></p>`)}</section>`
export const guideFold = (text) => html`<details class="ghd"><summary>What the agents are told about it</summary><div class="cngt">${guideText(text)}</div></details>`

// ---- the services
const PLACES = { google: 'Google', buffer: 'Buffer' }, hostOf = (a) => { try { return new URL(a).host } catch { return 'its page' } }
const howOf = (kind, more) => ({ look: '/connections/in', back: '/auth/in', caught: kind.by === 'google', place: PLACES[kind.by] ?? (kind.id === 'notionapp' ? 'Notion' : 'its page'), ...more })
/** The kind that an address means. An agent asks for "youtube": where a press is enough, that comes first, and the key is one step further. */
export function pressKind(kinds, sub) {
  if (sub[0] !== 'new' || sub[2] === 'key') return null
  return kinds.find((k) => k.press && (k.id === sub[1] || (k.press.own?.kind === sub[1] && kinds.find((o) => o.id === sub[1])?.old))) ?? null
}
/** The address that was typed for a tool server, and what is wrong with it. */
let typed = { address: '', trust: false, wrong: '', busy: false }
export const forgetTyped = () => { typed = { address: '', trust: false, wrong: '', busy: false } }
const opened = (cx) => (id) => { forgetTyped(); cx.go('connections', { sub: id }); post(`/connections/${id}/test`).then(() => cx.sub[0] === id && cx.reload(), () => { /* its page says how it stands */ }) }

/** A tool server is known only by its address, so its page is looked for after the press. */
function serverForm(cx, kind) {
  const t = typed, set = (o) => { Object.assign(t, o); cx.draw() }, me = one?.for === 'server' ? one : null
  const go = async () => {
    if (!/^https?:\/\/[^\s]+$/.test(t.address.trim())) { set({ wrong: 'Type its address. It begins with https://.' }); return cx.el.querySelector('#sv-at')?.focus() }
    set({ busy: true, wrong: '' })
    const address = t.address.trim(), how = howOf(kind, { key: 'server', path: '/connections/in', body: { kind: kind.id, address, trust: t.trust }, place: hostOf(address), made: opened(cx) })
    await begin(cx, how)
    if (typed !== t) return
    const now = one?.for === 'server' ? one : null
    if (now?.wrong && !now.url) { stopPress(); set({ wrong: now.wrong }) }
    // where a browser holds the new page back, the link stands there instead
    else if (now?.url) { now.open = true; window.open(now.url, '_blank', 'noopener'); wait(cx, now) }
    set({ busy: false })
  }
  if (me?.url) return html`<p><b style="overflow-wrap: anywhere">${t.address.trim()}</b></p>${press(cx, me.how, `Open ${me.how.place}`)}<button type="button" class="tx" onclick=${() => { stopPress(); cx.draw() }}>Type another address</button>`
  return html`<form class="ghp" key="server" novalidate onsubmit=${(e) => { e.preventDefault(); void go() }}>${field({ id: 'sv-at', label: 'Address', value: t.address, mode: 'url', holder: 'https://mcp.linear.app/mcp', wrong: t.wrong, hint: 'As its maker gives it. It often ends with /mcp.', oninput: (v) => set({ address: v, wrong: '' }) })}<label class="cny"><input type="checkbox" ?checked=${t.trust} onchange=${(e, el) => set({ trust: el.checked })}><span>Believe it when it says that a tool only reads. Then those need no yes from you.</span></label><div class="tg"><button type="submit" class="btn pri" ?disabled=${t.busy}>${kind.press.button}</button>${t.busy ? html`<span class="asn" role="status">Looking for its sign-in</span>` : ''}</div></form>`
}
/** Connecting one. Its own page comes after it, where one ticks who may use it. */
export function connectPress(cx, kind, back) {
  const p = kind.press, n = cx.data.connections.filter((x) => x.kind === kind.id).length
  return html`<div class="cnp" key=${`press-${kind.id}`}><div class="cnh">${back(cx.href('connections', { sub: 'new' }), 'Choose another kind')}${sign(kind.icon, 52)}<div><h1>${kind.name}</h1><p class="sm">${kind.about}</p></div></div>
<div class="cnc two"><section class="bx cnv"><h2 class="h2">${p.title}</h2><p>${p.text}</p>${kind.id === 'mcpapp' ? serverForm(cx, kind) : press(cx, howOf(kind, { key: `new ${kind.id}`, path: '/connections/in', body: { kind: kind.id }, made: opened(cx) }), p.button)}${n && kind.by !== 'mcp' ? html`<p class="sm">You have ${n === 1 ? 'one' : n} here already. To add another account, choose it on the page that opens.</p>` : ''}${p.note ? html`<p class="sm">${p.note}</p>` : ''}${kind.by === 'google' ? html`<p class="sm">${kind.id === 'youtubeapp' ? html`By connecting you agree to the <a href="https://www.youtube.com/t/terms" target="_blank" rel="noopener">YouTube Terms of Service</a>. ` : ''}<a href="https://evoflock.com/privacy#google" target="_blank" rel="noopener">What happens with your data</a></p>` : ''}${p.own ? html`<p class="sm">${p.own.ask} <a class="tx" href=${cx.href('connections', { sub: ['new', p.own.kind, 'key'] })}>${p.own.link}</a></p>` : ''}</section>
<aside class="cna">${alwaysSo(p.always)}</aside></div></div>`
}
/** Signing in again, on the page of the connection. */
export function againPart(cx, x, kind, after) {
  const place = kind.by === 'mcp' && kind.id !== 'notionapp' ? hostOf(x.values.address) : howOf(kind).place
  return html`<div class="ghg">${cx.state.again ? press(cx, howOf(kind, { key: x.id, path: `/connections/${x.id}/in`, body: {}, place, made: () => { cx.set({ again: false }); after() } }), `Sign in at ${place}`, 'btn') : html`<button type="button" class="tx" onclick=${() => cx.set({ again: true })}>Sign in again</button>`}</div>`
}
