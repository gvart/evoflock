// Where they live: this computer and those that were paired with it, and how another one joins.
import { del, get, post } from '../lib/api.js'
import { creature } from '../lib/creature.js'
import { house, living, nameOf, refresh } from '../lib/house.js'
import { sky } from '../lib/parts.js'
import { MIN, ago } from '../lib/time.js'
import { ask, did, icon, say } from '../lib/ui.js'
import { html } from '../lib/view.js'
import { frame } from './app-frame.js'

const names = (l) => (l.length < 2 ? l.join('') : l.length > 4 ? `${l.slice(0, 3).join(', ')} and ${l.length - 3} more` : `${l.slice(0, -1).join(', ')} and ${l.at(-1)}`)
const NUM = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine']
const STATE = { online: ['ok', 'check', 'On'], unreachable: ['warn', 'warn', 'Can’t be reached'], unknown: ['', 'more', 'Not heard from yet'] }
const mine = (id) => living().filter((c) => (c.host ?? null) === id)

function card(cx, h) {
  const who = mine(h?.id ?? null), [is, pic, word] = STATE[h?.status ?? 'online'] ?? STATE.unknown
  return html`<article class="cpc" key=${h?.id ?? 'here'}>${sky(130, html`<div class="cpw">${who.slice(0, 4).map((c) => creature(c, who.length > 2 ? 46 : 60))}</div>`)}
<div class="cpb"><div class="cph"><h2 class="h2">${h ? h.name : 'This computer'}</h2><span class=${`cps ${is}`}>${icon(pic, 16, 2.2)}${word}</span></div><p class="sm">${h ? h.url : 'The observatory, with this app'}</p>
<dl><div><dt>Lives here</dt><dd>${names(who.map(nameOf)) || 'Nobody'}</dd></div>${h ? html`<div><dt>Last seen</dt><dd>${h.lastSeen ? ago(h.lastSeen) : 'never'}</dd></div>` : ''}</dl>
${h ? html`<button type="button" class="tx" aria-label=${`Take ${h.name} out of the house`} onclick=${() => leave(cx, h, who)}>Take it out of the house</button>` : html`<span class="sm cpe">The app you are looking at runs here.</span>`}</div></article>`
}
async function leave(cx, h, who) {
  const one = who.length === 1
  if (!await ask({ title: `Take ${h.name} out of the house?`, text: `${who.length ? `${names(who.map(nameOf))} ${one ? 'lives' : 'live'} on there, but you don’t see ${one ? 'it' : 'them'} here any more.` : 'Nobody lives there now.'} You can add this computer again at any time.`, yes: 'Take it out', no: 'Keep it', red: true })) return
  if (await did(() => del(`/hosts/${h.id}`), `${h.name} is out of the house.`)) { void refresh(); void cx.reload() }
}

// ---- adding one: a code that works once, for a short time
async function code(cx) {
  cx.set({ busy: true })
  const r = await did(() => post('/hosts/pair'))
  cx.set({ busy: false, ...(r ? { pair: { code: r.code, command: r.command, expiresAt: r.expiresAt, had: cx.data.hosts.map((h) => h.id) } } : {}) })
}
async function copy(text) {
  try { await navigator.clipboard.writeText(text); say('Copied.') } catch { say('Copying isn’t allowed here. Mark the text and copy it yourself.', { bad: true }) }
}
function add(cx) {
  const p = cx.state.pair, left = p ? Math.ceil((p.expiresAt - Date.now()) / MIN) : 0, come = p && cx.data.hosts.find((h) => !p.had.includes(h.id))
  if (come) return html`<section class="cpa" key="add"><div role="status"><h2 class="h2">${come.name} is here</h2></div><p>You can wake a creature on it now.</p><div class="tg"><a class="btn pri" href=${cx.href('birth')}>Wake one there</a><button type="button" class="btn" onclick=${() => cx.set({ pair: null })}>Add another</button></div></section>`
  if (!p) return html`<section class="cpa" key="add"><h2 class="h2">Add a computer</h2><p class="asn">Another computer with Linux, also a small one. Creatures can live on it, and you see them here with the others.</p><button type="button" class="btn pri" ?disabled=${cx.state.busy} onclick=${() => code(cx)}>Get a code for it</button></section>`
  // the code is a part of the command, so it is typed nowhere else
  return html`<section class="cpa" key="add"><h2 class="h2">Add a computer</h2><ol>
<li><b>1. Get Wren onto the new one</b><p class="sm">Download it there as you did here, and open a terminal in its folder.</p></li>
<li><b>2. Run this there</b><div class="cpk"><code class="mn">${p.command}</code><button type="button" class="tx" onclick=${() => copy(p.command)}>Copy</button></div><p class="sm" role="status">${left > 0 ? `Works once, for ${left} more ${left === 1 ? 'minute' : 'minutes'}.` : 'This code is too old now.'}</p><button type="button" class="tx" ?disabled=${cx.state.busy} onclick=${() => code(cx)}>New code</button></li>
<li><b>3. It shows up here</b><p class="sm">Then you can wake a creature on it.</p></li></ol></section>`
}

export default {
  css: true, every: 5000,
  async load(cx) {
    try { return { hosts: (await get('/hosts', cx.signal)).hosts } } catch (err) { if (err.status === 404) return { hosts: [], alone: true }; throw err }
  },
  view(cx) {
    const { hosts, alone } = cx.data, off = hosts.filter((h) => h.status === 'unreachable').length, n = hosts.length + 1
    const line = n === 1 ? 'One computer, this one.' : `${NUM[n] ?? n} computers, ${off ? `${off === 1 ? 'one' : off} can’t be reached` : hosts.some((h) => h.status !== 'online') ? 'one not heard from yet' : n === 2 ? 'both on' : 'all on'}.`
    return frame(cx, { title: 'Where they live', line, body: html`<div class="cpg">${card(cx, null)}${hosts.map((h) => card(cx, h))}${alone ? html`<section class="cpa" key="add"><h2 class="h2">Add a computer</h2><p class="asn">This house keeps to one computer. Others can join a house that was set up with Wren’s own installation.</p></section>` : add(cx)}</div>` })
  },
}
