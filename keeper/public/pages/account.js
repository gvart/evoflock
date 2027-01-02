// An account on evoflock.com, for sharing agents. Nothing else in the app needs one. Signing in happens on that site, in the
// person's own browser: this page shows a code, and goes on by itself when they said yes to it there.
//   #/account            the account
//   #/account/then/<address of a page here>   goes there after signing in
import { del, get, post } from '../lib/api.js'
import { living, nameOf } from '../lib/house.js'
import { ago } from '../lib/time.js'
import { ask, did, icon, isPhone } from '../lib/ui.js'
import { html } from '../lib/view.js'
import { frame } from './app-frame.js'

const row = (key, title, line, right = '') => html`<div class="asr" key=${key}><span><b>${title}</b>${line ? html`<span class="sm">${line}</span>` : ''}</span>${right}</div>`
export const siteOf = (link) => { try { return new URL(link).host } catch { return 'evoflock.com' } }
const out = (href, words, label) => html`<a class="tx" href=${href} target="_blank" rel="noopener" aria-label=${label ?? null}>${words}${icon('open', 16)}</a>`

async function begin(cx, fresh) {
  if (cx.state.busy) return
  cx.set({ busy: true })
  const r = await did(() => post('/evoflock/login', { fresh }))
  if (r) { cx.state.asked = true; await cx.reload(); cx.el.querySelector('.acg a')?.focus() }
  cx.set({ busy: false })
}
async function change(cx, fn, words) {
  cx.set({ busy: true })
  if (await did(fn, words)) { cx.state.mine = undefined; await cx.reload() }
  cx.set({ busy: false })
}
const leave = async (cx) => { if (await ask({ title: 'Sign out of evoflock.com?', text: 'What you shared stays there. Your agents here stay as they are.', yes: 'Sign out' })) await change(cx, () => del('/evoflock'), 'You are signed out.') }

const offer = (cx) => html`<section key="offer"><h2 class="h2">Take one home, give one away</h2><p>With an account you put an agent on evoflock.com in a few presses, and you can rate and like the agents of others there.</p>
<div class="tg acb"><button type="button" class="btn pri" ?disabled=${cx.state.busy} onclick=${() => begin(cx, false)}>Sign in</button><button type="button" class="btn" ?disabled=${cx.state.busy} onclick=${() => begin(cx, true)}>Make an account</button></div>
<p class="sm acn">Everything else here works without one, and so does bringing in an agent from there. Only what you share leaves this house, and memories never do.</p></section>`
const waiting = (cx) => { const { code, link } = cx.data
  return html`<section key="waiting"><h2 class="h2">Say yes in your browser</h2><p>Open ${siteOf(link)}, sign in there, and compare the code. It has to be this one:</p><p class="acc" role="status">${code}</p>
<div class="tg acb acg"><a class="btn pri" href=${link} target="_blank" rel="noopener">Open ${siteOf(link)}</a><button type="button" class="btn" ?disabled=${cx.state.busy} onclick=${() => change(cx, () => del('/evoflock/login'))}>Not now</button></div>
<p class="sm acn">This page goes on by itself. The code works once, for ten minutes.${isPhone() ? '' : ` On another device, open ${siteOf(link)}/link and type it.`}</p></section>` }
/** The one here that has its name can be shared again, as it is today. */
const newOf = (cx, a) => { const c = living().find((x) => nameOf(x) === a.name && !String(x.id).includes(':')); return c ? html`<a class="tx" href=${cx.href('genome', { c: c.id, sub: 'give' })} aria-label=${`Share ${a.name} as it is now`}>Share it as it is now</a>` : '' }
const inside = (cx) => { const { username, page, since } = cx.data, l = cx.state.mine
  return html`<section key="who"><h2 class="h2">Your account</h2>${row('me', `@${username}`, `Signed in ${ago(since)}`, html`<button type="button" class="tx" ?disabled=${cx.state.busy} onclick=${() => leave(cx)}>Sign out</button>`)}${row('page', 'Your page there', 'What everybody sees of you', out(page, 'Open', 'Open your page on the site'))}</section>
<section key="mine"><h2 class="h2">What you shared</h2>${!l ? '' : l.error ? html`<p class="asn" role="alert">${l.error} <button type="button" class="tx" onclick=${() => { cx.state.mine = undefined; void cx.reload() }}>Try again</button></p>` : l.agents.length ? l.agents.map((a) => row(a.slug, a.name, [`Version ${a.latest}`, a.downloads ? `taken ${a.downloads === 1 ? 'once' : `${a.downloads} times`}` : 'nobody took it yet', a.stars && `${a.stars.stars.toFixed(1)} of 5 stars from ${a.stars.from}`].filter(Boolean).join(', '), html`<span class="tg">${newOf(cx, a)}${out(a.page, 'Open', `Open ${a.name} on the site`)}</span>`)) : html`<p class="asn">Nothing yet.</p>`}<p class="asn acn">To share one, open its genome, then “Give it away”.${cx.creature?.alive ? html` <a href=${cx.href('genome', { sub: 'give' })}>Do it now</a>` : ''}</p></section>` }

export default {
  css: true, every: 3000,
  async load(cx) {
    const d = await get('/evoflock', cx.signal)
    if (d.state !== 'in') cx.state.mine = undefined
    // the site is asked once, not every few seconds
    else if (!cx.state.mine || cx.again) cx.state.mine = await get('/evoflock/mine', cx.signal).catch((err) => { if (err.name === 'AbortError' || err.status === 401) throw err; return { error: err.message } })
    if (d.state === 'in' && cx.state.asked && cx.sub[0] === 'then' && /^#\/[ac]/.test(cx.sub[1] ?? '')) { cx.state.asked = false; location.replace(cx.sub[1]) }
    return d
  },
  view(cx) {
    const d = cx.data
    return frame(cx, { title: 'Evoflock account', line: d.state === 'in' ? 'You can share agents from here.' : 'For sharing agents. You don’t need one to use the app.', body: html`${d.trouble ? html`<p class="ntc warn" role="status">${icon('warn', 18)}<span>${d.trouble}</span></p>` : ''}<div class="asg">${d.state === 'in' ? inside(cx) : d.state === 'waiting' ? waiting(cx) : offer(cx)}</div>` })
  },
}
