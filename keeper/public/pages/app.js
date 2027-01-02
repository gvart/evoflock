// This app: how it looks here, its keys, the password. What is only for the person stands here too: the features, the phone, the account.
import { get, post, signOut } from '../lib/api.js'
import { caretaker } from '../lib/caretaker.js'
import { house, nameOf } from '../lib/house.js'
import { agentTalks, features, FEATURES, has, saveAgentTalks, saveTicketCards, setOf, ticketsInChats } from '../lib/features.js'
import { setTheme, theme } from '../lib/look.js'
import { did, isPhone, keys, pick, toggle } from '../lib/ui.js'
import { html } from '../lib/view.js'
import { timeIn, useZone, zoneMine, zoneName, zones, zonesDiffer, zoneThere } from '../lib/zone.js'
import { beginDesktop, desktopFirst, desktopKey, desktopVersions, endDesktop, themeToo } from './app-desktop.js'
import { frame, leads } from './app-frame.js'
import { field, sentence } from './connections-forms.js'

const quiet = (p) => p.catch((err) => { if (err.status === 401 || err.name === 'AbortError') throw err; return null })
const fresh = () => ({ one: '', two: '', wrong: null, busy: false })
async function change(cx) {
  const s = cx.state
  if (s.busy) return
  const wrong = s.one.length < 8 ? { one: 'At least 8 characters.' } : s.one.length > 200 ? { one: 'At most 200 characters.' } : s.one !== s.two ? { two: 'This is not the same as above.' } : null
  cx.set({ wrong, busy: !wrong })
  if (wrong) return cx.el.querySelector('[aria-invalid]')?.focus()
  const r = await did(() => post('/setup', { step: 'password', data: { password: s.one } }), 'The password is changed. Every other browser has to sign in again.')
  if (r) { if (house.setup) house.setup.passwordChanged = true; cx.set({ ...fresh(), open: false }) } else cx.set({ busy: false })
}
const password = (cx) => { const s = cx.state; return html`<section><h2 class="h2">Password</h2>${s.open
  ? html`<form class="app" novalidate onsubmit=${(e) => { e.preventDefault(); void change(cx) }}><input type="text" class="vh" autocomplete="username" value="owner" tabindex="-1" aria-hidden="true" readonly>${field({ id: 'pw1', label: 'New password', type: 'password', value: s.one, wrong: sentence(s.wrong?.one), max: 200, oninput: (v) => cx.set({ one: v, wrong: null }) })}${field({ id: 'pw2', label: 'The same again', type: 'password', value: s.two, wrong: sentence(s.wrong?.two), max: 200, oninput: (v) => cx.set({ two: v, wrong: null }) })}<div class="tg"><button type="submit" class="btn pri" ?disabled=${s.busy}>Change it</button><button type="button" class="btn" onclick=${() => cx.set({ ...fresh(), open: false })}>Keep the old one</button></div></form>`
  : html`<div class="asr"><span><b>The password of this app</b><span class="sm">${house.setup?.passwordChanged === false ? 'It is still the one from the setup.' : 'Whoever knows it can see and change everything here.'}</span></span><button type="button" class="tx" onclick=${() => { cx.set({ ...fresh(), open: true }); cx.el.querySelector('#pw1')?.focus() }}>Change it</button></div>`}</section>` }

const clockTo = async (cx, zone) => { if (await did(() => useZone(zone), `Your home goes by the time in ${zoneName(zone)} now.`)) cx.set({ zoning: false }) }
/** The clock of the home. A home from before this can't change it, and says nothing of it. */
const time = (cx) => { const there = zoneThere(); return there ? html`<section><h2 class="h2">Time</h2><div class="asr"><span><b id="tzl">Time zone of your home</b><span class="sm">${zoneName(there)}, where it is ${timeIn(there)}${zonesDiffer() ? `. For you it is ${timeIn(zoneMine())}` : ''}. Jobs, days and nightly copies go by it.</span></span>${cx.state.zoning
  ? html`<select class="fd apz" aria-labelledby="tzl" onchange=${(_e, s) => void clockTo(cx, s.value)}>${zones().map((z) => html`<option value=${z} selected=${z === there}>${z.replaceAll('_', ' ')}${z === zoneMine() ? ' (this device)' : ''}</option>`)}</select>`
  : html`<button type="button" class="btn xs" onclick=${() => { cx.set({ zoning: true }); requestAnimationFrame(() => cx.el.querySelector('.apz')?.focus()) }}>Change</button>`}</div></section>` : '' }

export default {
  css: true,
  async load(cx) { if (cx.state.open === undefined) Object.assign(cx.state, fresh(), { open: false }); const [tg, site] = await Promise.all([quiet(get('/telegram', cx.signal)), quiet(get('/evoflock', cx.signal)), beginDesktop(cx)]); return { tg, site } },
  leave: endDesktop,
  view(cx) {
    const n = features().length, phone = isPhone(), { tg, site } = cx.data
    return frame(cx, { title: 'This app', line: 'How it looks, and what is only for you.', body: html`<div class="asg aps">
${desktopFirst(cx)}<section><h2 class="h2">Look</h2><div class="asr"><span><b>Light or dark</b><span class="sm">Only on this device.</span></span>${pick({ label: 'Light or dark', value: theme() === 'system' ? cx.state.desk?.prefs.theme ?? 'system' : theme(), options: [{ value: 'dark', label: 'Dark' }, { value: 'light', label: 'Light' }, { value: 'system', label: 'Like the computer' }], onchange: (t) => { setTheme(t); themeToo(cx, t) } })}</div>
${leads(cx, 'features', 'Features', `${n === FEATURES.length ? 'All' : n} of ${FEATURES.length} switched on${setOf() ? `: ${setOf().name.toLowerCase()}` : ''}. On every device.`, 'Change')}</section>
<section><h2 class="h2">You</h2>${leads(cx, 'phone', 'Your phone', tg?.person ? 'Connected through Telegram.' : 'Reach them from Telegram.')}${leads(cx, 'account', 'Evoflock account', site?.state === 'in' ? 'Signed in. You can share agents.' : 'For sharing agents with others.')}</section>
${time(cx)}${password(cx)}${cx.state.desk || !zoneThere() ? '' : html`<section><h2 class="h2">This browser</h2><div class="asr"><span><b>You are signed in here</b><span class="sm">For 30 days, also when your home restarts.</span></span><button type="button" class="btn xs" onclick=${async () => { if (await did(signOut)) location.reload() }}>Sign out</button></div></section>`}
${phone && !cx.state.desk ? '' : html`<section class="apk"><h2 class="h2">Keys</h2>${desktopKey(cx)}${phone ? '' : keys.map(([k, what]) => html`<div class="asr"><span>${what}</span><kbd>${k}</kbd></div>`)}</section>`}
${desktopVersions(cx)}<section><h2 class="h2">Agents</h2>${leads(cx, 'temporary', 'Temporary agents', 'When one that was here for some work is erased.', 'Change')}${has('talk') ? html`<div class="asr"><span><b>Show talks between agents</b><span class="sm">When one reminds another, they get a talk of their own. Hidden, a link or a search still opens it. Once you write there, it is always shown.</span></span>${toggle({ on: agentTalks(), label: 'Show talks between agents', onchange: (on) => void did(() => saveAgentTalks(on), on ? 'Shown under Talks.' : 'Hidden.') })}</div>` : ''}${has('talk') ? html`<div class="asr"><span><b>Tickets in chats</b><span class="sm">A message that names a ticket, such as TIDE-14, shows it as a card, # finds one while you write, and a project’s chat says above how the project stands. Off, boards and tickets stay as they are.</span></span>${toggle({ on: ticketsInChats(), label: 'Tickets in chats', onchange: (on) => void did(() => saveTicketCards(on), on ? 'Chats show tickets.' : 'Chats show them as plain text now.') })}</div>` : ''}${house.home ? leads(cx, 'evo', 'Who looks after your home', caretaker() ? `${nameOf(caretaker())} does. You come to it first.` : 'One agent you come to first.', caretaker() ? 'Open' : 'Choose') : ''}</section><section><h2 class="h2">More</h2>${leads(cx, 'guide', 'How it works', 'Try each part, in a minute.')}</section></div>` })
  },
}
