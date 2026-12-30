// What a person does at a service before the form, and the sign-in on its own page after it, such as Google's for YouTube.
import { get, post } from '../lib/api.js'
import { icon } from '../lib/ui.js'
import { html } from '../lib/view.js'
import { field, sentence } from './connections-forms.js'

const out = (href, words, cls = 'btn') => html`<a class=${cls} href=${href} target="_blank" rel="noopener noreferrer">${words}${icon('open', 16)}</a>`
/** What comes before the form, with the way there. */
export const firstPart = (kind) => (!kind.first ? '' : html`<section class="cnfs" key="first"><h3 class="h2">${kind.first.title}</h3><p>${kind.first.text}</p><p>${out(kind.first.link.url, kind.first.link.name)}</p>${kind.first.more ? html`<p class="sm">${kind.first.more}</p>` : ''}</section>`)

// where a server of one's own makes its keys: the way there needs the address that was typed
const OWN = { homeassistant: ['Make a key in Home Assistant', 'It is in your profile there, under Security: a long-lived access token.', '/profile/security'], mastodon: ['Make a key at your Mastodon server', 'It is in the settings there, under Development: a new application, then its access token.', '/settings/applications/new'] }
const siteOf = (v) => { try { const u = new URL(String(v ?? '').trim()); return /^https?:$/.test(u.protocol) && u.hostname.length > 3 ? u.origin : null } catch { return null } }
/** The same as one step of the short form. */
export function firstStep(kind, address) {
  const own = OWN[kind.id], at = own && siteOf(address)
  if (own) return html`<b>${own[0]}.</b> ${own[1]}${at ? html`<span class="cnsl">${out(at + own[2], 'Open the page with the keys')}</span>` : ''}`
  return kind.first ? html`<b>${kind.first.title}.</b> ${kind.first.text}${kind.first.more ? ` ${kind.first.more}` : ''}<span class="cnsl">${out(kind.first.link.url, kind.first.link.name)}</span>` : ''
}
const AT = [[/@(gmail|googlemail)\.com$/i, 'Google', 'https://myaccount.google.com/apppasswords'], [/@(icloud|me|mac)\.com$/i, 'Apple', 'https://account.apple.com/account/manage'], [/@fastmail\.(com|fm)$/i, 'Fastmail', 'https://app.fastmail.com/settings/security/tokens'], [/@(yahoo\.[a-z.]+|ymail\.com)$/i, 'Yahoo', 'https://login.yahoo.com/account/security']]
/** Where a mail service makes app passwords, as soon as its address says which one it is. */
export function appPassword(address) {
  const at = AT.find(([re]) => re.test(String(address ?? '').trim()))
  return html`<b>Make an app password at your mail service.</b> Not the password of your account.${at ? html`<span class="cnsl">${out(at[2], `Open it at ${at[1]}`)}</span>` : ''}`
}

const GOOGLE = /^https:\/\/accounts\.google\.com\//
let timer = null
export const stopSign = () => { clearTimeout(timer); timer = null }
/** The sign-in of one that is saved. `after()`: told once it went through. */
export function signPart(cx, x, after) {
  if (x.signs !== 'google') return ''
  const s = cx.state.sign ?? {}, inside = !!x.values.grant, set = (o) => cx.set({ sign: { ...cx.state.sign, ...o } })
  const here = () => cx.sub[0] === x.id
  const done = async () => { stopSign(); cx.state.sign = undefined; await cx.reload(); after() }
  const wait = () => {
    stopSign()
    timer = setTimeout(async () => {
      const l = await get('/connections').catch(() => null)
      if (!here() || !cx.state.sign?.url) return
      if (l?.connections.find((y) => y.id === x.id)?.values.grant) return void done()
      wait()
    }, 2000)
  }
  const begin = async () => {
    set({ busy: true, wrong: '' })
    try {
      const r = await post(`/connections/${x.id}/sign`)
      if (!GOOGLE.test(r.url)) throw new Error('that is not a page of Google')
      set({ busy: false, url: r.url, direct: r.direct, stuck: !r.direct, code: '' })
      // while one is signed in already, nothing here can tell when the new one went through
      if (r.direct && !inside) wait()
    } catch (err) { if (err.status !== 401) set({ busy: false, wrong: sentence(err.message) }) }
  }
  const finish = async () => {
    if (!s.code?.trim()) return set({ wrong: 'Paste the address first.' })
    stopSign(); set({ busy: true, wrong: '' })
    try { await post('/connections/signed', { address: s.code.trim() }); await done() } catch (err) { if (err.status !== 401) set({ busy: false, url: '', wrong: sentence(err.message) }) }
  }
  const wrong = s.wrong ? html`<p class="aiw" role="alert">${s.wrong}</p>` : ''
  if (!s.url) return html`<section class="bx cnsi" key="sign">${inside ? html`<div><p class="mds ok">${icon('check', 18, 2.2)}Signed in at Google</p>${x.test?.ok ? html`<p class="sm">${x.test.say}</p>` : ''}</div>` : html`<div><h2 class="h2">Sign in with Google</h2><p>Choose the channel there, and allow all three things it asks. Evoflock may then upload videos, see your own, and see how long people watch them. It never sees who watched, or your password.</p></div>`}${wrong}<button type="button" class=${inside ? 'btn' : 'btn pri'} ?disabled=${s.busy} onclick=${begin}>${inside ? 'Sign in again, or with another channel' : 'Sign in with Google'}</button></section>`
  return html`<section class="bx cnsi" key="sign"><h2 class="h2">Sign in with Google</h2><ol class="ais"><li><span aria-hidden="true">1</span><div><p>Sign in there, and tick all three boxes. Google may say that it has not checked this app: it is your own.</p>${out(s.url, 'Open Google’s page', 'btn pri')}</div></li>
<li><span aria-hidden="true">2</span><div>${s.direct ? html`<p role="status">Then come back here. ${inside ? 'What you chose there counts at once.' : 'This page goes on by itself.'}</p>` : ''}${s.stuck ? html`<form novalidate onsubmit=${(e) => { e.preventDefault(); void finish() }}>${field({ id: 'gs-code', label: 'Paste the address of the page you end on', value: s.code, mode: 'url', holder: 'http://127.0.0.1:…', oninput: (v) => set({ code: v, wrong: '' }), hint: s.direct ? 'Copy all of it from the top of the browser.' : 'That page will say that it can’t be reached. That is expected: only its address matters. Copy all of it from the top of the browser.' })}<button type="submit" class="btn pri" ?disabled=${s.busy}>Finish</button></form>` : html`<button type="button" class="tx" onclick=${() => set({ stuck: true })}>The page could not be reached</button>`}${wrong}</div></li></ol></section>`
}
