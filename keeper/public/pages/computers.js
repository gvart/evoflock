// The environments they run in: this computer and those that were paired with it, what you set for each, and how another one joins.
import { del, get, patch, post } from '../lib/api.js'
import { KIND as WHAT, environments, inOrder, titleOf } from '../lib/environments.js'
import { creature } from '../lib/creature.js'
import { house, living, nameOf, refresh } from '../lib/house.js'
import { sky } from '../lib/parts.js'
import { MIN, ago, clock, date, dayKey } from '../lib/time.js'
import { ask, did, icon, pick, say } from '../lib/ui.js'
import { html } from '../lib/view.js'
import { frame, leads } from './app-frame.js'
import { AT, at } from './backup-parts.js'

const names = (l) => (l.length < 2 ? l.join('') : l.length > 4 ? `${l.slice(0, 3).join(', ')} and ${l.length - 3} more` : `${l.slice(0, -1).join(', ')} and ${l.at(-1)}`)
const NUM = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine']
const STATE = { online: ['ok', 'check', 'On'], unreachable: ['warn', 'warn', 'Can’t be reached'], unknown: ['', 'more', 'Not heard from yet'] }
const mine = (id) => living().filter((c) => (c.host ?? null) === id)

// what a computer says of itself; whatever it can't say has no line
const GB = 1e9, size = (b) => (b >= 1e12 ? [b / 1e12, 'TB'] : [b / GB, 'GB']), short = (n) => (n < 10 ? n.toFixed(1).replace(/\.0$/, '') : String(Math.round(n)))
function room({ free, total }) { const [t, unit] = size(total), f = unit === 'TB' && free < 1e12 ? [free / GB, 'GB'] : [free / (unit === 'TB' ? 1e12 : GB), unit]; return f[1] === unit ? `${short(f[0])} of ${short(t)} ${unit}` : `${short(f[0])} ${f[1]} of ${short(t)} ${unit}` }
const FEELS = { fine: 'fine', warm: 'a bit warm', hot: 'too hot, it goes slower' }
const about = (m) => [m?.room && ['Room left', room(m.room)], typeof m?.warmth === 'number' && ['Warmth', `${m.warmth} °C${FEELS[m.feels] ? `, ${FEELS[m.feels]}` : ''}`], m?.onSince && ['On since', dayKey(m.onSince) === dayKey(Date.now()) ? `today, ${clock(m.onSince)}` : date(m.onSince)]].filter(Boolean)

// what kind of place it is; a paired computer from before it could say has no such line
const KIND = { docker: 'In Docker', 'linux-vm': 'In a small Linux of its own', system: 'On Linux itself' }
const MOST = [1, 2, 3, 5, 10, 20, 50]
async function change(cx, id, body, done) {
  const r = await did(() => patch(`/environments/${id}`, body), done)
  if (r) await cx.reload()
}
/** What you set for one: its name, how many it takes, and whether new ones start in it. */
function settings(cx, e, title) {
  const most = e.most ?? 0, list = [...new Set([...MOST, ...(most ? [most] : [])])].sort((a, b) => a - b)
  return html`<div><dt><label for=${`cpn-${e.id}`}>Your name for it</label></dt><dd><input id=${`cpn-${e.id}`} class="fd cpi" maxlength="60" autocomplete="off" placeholder=${e.called} value=${e.name ?? ''} onchange=${(_e, el) => change(cx, e.id, { name: el.value }, el.value.trim() ? 'Renamed.' : 'It has its own name again.')}></dd></div>
<div><dt>Takes at most</dt><dd>${pick({ value: most, label: `${title} takes at most`, options: [{ value: 0, label: 'As many as you like' }, ...list.map((n) => ({ value: n, label: String(n) }))], onchange: (v) => change(cx, e.id, { most: Number(v) || null }, Number(v) ? `${title} takes at most ${v} now.` : `${title} has no limit now.`) })}</dd></div>
<div><dt>New ones</dt><dd>${e.default ? 'Start here' : html`<button type="button" class="tx" aria-label=${`Start new ones in ${title}`} onclick=${() => change(cx, e.id, { default: true }, `New ones start in ${title} now.`)}>Start them here</button>`}</dd></div>`
}

function card(cx, h) {
  const who = mine(h?.id ?? null), [is, pic, word] = STATE[h?.status ?? 'online'] ?? STATE.unknown, m = h ? h.machine : cx.data.here
  const e = cx.data.envs?.find((x) => x.id === (h?.id ?? 'here')), title = e ? titleOf(e) : h ? h.name : 'This computer'
  return html`<article class="cpc" key=${h?.id ?? 'here'}>${sky(130, html`<div class="cpw">${who.slice(0, 4).map((c) => creature(c, who.length > 2 ? 46 : 60))}</div>`)}
<div class="cpb"><div class="cph"><h2 class="h2">${title}</h2><span class=${`cps ${is}`}>${icon(pic, 16, 2.2)}${word}</span></div><p class="sm">${[KIND[e?.kind], m?.model ?? (h ? h.url : 'Evoflock runs here, with this app')].filter(Boolean).join(', ')}</p>${e?.default && cx.data.hosts.length ? html`<p class="cpd">${icon('check', 14, 2.2)}New ones start here</p>` : ''}
<dl><div><dt>Lives here</dt><dd>${names(who.map(nameOf)) || 'Nobody'}${e?.full ? html`<small class="cpf">Full</small>` : ''}</dd></div>${e ? settings(cx, e, title) : ''}${h ? html`<div><dt>Last seen</dt><dd>${h.lastSeen ? ago(h.lastSeen) : 'never'}</dd></div>` : ''}${h?.linked ? html`<div><dt>Connection</dt><dd>It calls this house itself</dd></div>` : h && m?.model ? html`<div><dt>Address</dt><dd>${h.url}</dd></div>` : ''}${h?.status === 'unreachable' ? '' : about(m).map(([k, v]) => html`<div key=${k}><dt>${k}</dt><dd>${v}</dd></div>`)}</dl>
${h ? html`<button type="button" class="tx" aria-label=${`Take ${title} out of the house`} onclick=${() => leave(cx, { ...h, name: title }, who)}>Take it out of the house</button>` : html`<span class="sm cpe">The app you are looking at runs here.</span>`}</div></article>`
}
async function leave(cx, h, who) {
  const one = who.length === 1
  if (!await ask({ title: `Take ${h.name} out of the house?`, text: `${who.length ? `${names(who.map(nameOf))} ${one ? 'lives' : 'live'} on there, but you don’t see ${one ? 'it' : 'them'} here any more.` : 'Nobody lives there now.'} You can add this computer again at any time.`, yes: 'Take it out', no: 'Keep it', red: true })) return
  if (await did(() => del(`/hosts/${h.id}`), `${h.name} is out of the house.`)) { void refresh(); void cx.reload() }
}

// ---- adding one: a command (deploy/get.sh), and a code: one that works once, for a short time, or one for several computers
async function code(cx, many = false) {
  cx.set({ busy: true })
  const r = await did(() => post('/hosts/pair', { many }))
  cx.set({ busy: false, ...(r ? { pair: { code: r.code, command: r.command, expiresAt: r.expiresAt, many: r.many === true, had: cx.state.pair?.many && many ? cx.state.pair.had : cx.data.hosts.map((h) => h.id) } } : {}) })
}
async function copy(text) {
  try { await navigator.clipboard.writeText(text); say('Copied.') } catch { say('Copying isn’t allowed here. Mark the text and copy it yourself.', { bad: true }) }
}
// ---- many of them: a list to search, and the one that was opened under it
const MANY = 4, STEP = 50
const FILTER = { all: ['All', () => true], full: ['Full', (e) => e.full], away: ['Not reachable', (e) => e.status === 'unreachable'], empty: ['Empty', (e) => e.lives === 0] }
function list(cx) {
  const all = cx.data.envs, st = cx.state, q = (st.q ?? '').trim().toLowerCase(), f = FILTER[st.f] ? st.f : 'all', n = st.n ?? STEP, at = st.at ?? 'here'
  const hit = inOrder(all.filter((e) => FILTER[f][1](e) && (!q || `${titleOf(e)} ${e.called} ${WHAT[e.kind] ?? ''} ${e.machine?.model ?? ''}`.toLowerCase().includes(q))))
  const open = (id) => { cx.set({ at: id }); requestAnimationFrame(() => cx.el.querySelector('.cpc')?.scrollIntoView({ block: 'nearest', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })) }
  const state = (e) => { const [is, pic, word] = STATE[e.status] ?? STATE.unknown; return html`<span class=${`cps ${is}`}>${icon(pic, 16, 2.2)}${word}</span>${e.full ? html`<small class="cpf">Full</small>` : ''}` }
  return html`<section class="cpl" key="list"><div class="cpq"><input class="fd" type="search" autocomplete="off" aria-label="Find an environment" placeholder="Find by name, kind or machine" value=${st.q ?? ''} oninput=${(_e, el) => cx.set({ q: el.value, n: STEP })}>${Object.entries(FILTER).map(([id, [word, is]]) => html`<button type="button" class=${`btn cpx ${f === id ? 'on' : ''}`} aria-pressed=${String(f === id)} onclick=${() => cx.set({ f: id, n: STEP })}>${word} ${all.filter(is).length}</button>`)}</div>
<div class="cpo"><table class="cpt"><thead><tr><th scope="col">Name</th><th scope="col">Kind</th><th scope="col">Machine</th><th scope="col">Agents</th><th scope="col">Takes at most</th><th scope="col">State</th></tr></thead>
<tbody>${hit.slice(0, n).map((e) => html`<tr key=${e.id} class=${e.id === at ? 'on' : ''}><th scope="row"><button type="button" class="tx" aria-expanded=${String(e.id === at)} onclick=${() => open(e.id)}>${titleOf(e)}</button>${e.default ? html`<span class="cpd">New ones start here</span>` : ''}</th><td>${WHAT[e.kind] ?? ''}</td><td class="t2">${e.machine?.model ?? (e.url ? new URL(e.url).hostname : '')}</td><td>${e.lives}</td><td>${e.most ?? 'As many as you like'}</td><td><span class="cpv">${state(e)}</span></td></tr>`)}</tbody></table></div>
<div class="cpm"><span class="sm" role="status">${hit.length ? `Showing ${Math.min(n, hit.length)} of ${hit.length}${hit.length < all.length ? `, out of ${all.length}` : ''}. Press a name for its settings.` : 'No environment fits that.'}</span>${hit.length > n ? html`<button type="button" class="btn" onclick=${() => cx.set({ n: n + STEP })}>Show more</button>` : ''}</div></section>`
}

function add(cx) {
  const p = cx.state.pair, left = p ? Math.ceil((p.expiresAt - Date.now()) / MIN) : 0, came = p ? cx.data.hosts.filter((h) => !p.had.includes(h.id)) : [], come = came[0]
  const nameOf = (h) => { const e = cx.data.envs?.find((x) => x.id === h.id); return e ? titleOf(e) : h.name }
  if (come && !p.many) return html`<section class="cpa" key="add"><div role="status"><h2 class="h2">${nameOf(come)} is here</h2></div><p>You can wake an agent on it now.</p><div class="tg"><a class="btn pri" href=${cx.href('birth')}>Wake one there</a><button type="button" class="btn" onclick=${() => cx.set({ pair: null })}>Add another</button></div></section>`
  if (!p) return html`<section class="cpa" key="add"><h2 class="h2">Add an environment</h2><p class="asn">Another computer with Linux, also a small one. Agents can live on it, and you see them here with the others. It calls this house by itself and stays connected, so it can stand behind a home router.</p>
<div class="tg"><button type="button" class="btn pri" ?disabled=${cx.state.busy} onclick=${() => code(cx)}>Run one command there</button>${window.wrenApp?.addComputer
    // the desktop app goes there itself, or makes room on its own computer, and shows a window of its own for that
    ? html`<button type="button" class="btn" onclick=${() => void did(() => window.wrenApp.addComputer())}>Let the app set it up</button>` : ''}</div>
<button type="button" class="tx" ?disabled=${cx.state.busy} onclick=${() => code(cx, true)}>Add several computers at once</button>${window.wrenApp?.addComputer ? html`<p class="sm">The app signs in to the other computer with SSH, or makes room on this one.</p>` : ''}</section>`
  // the installation takes longer than a short code is good for, so it asks for the code at its end
  const good = left > 0 ? (p.many ? `Works for ${left} more ${left === 1 ? 'minute' : 'minutes'}, on as many computers as you like.` : `Works once, for ${left} more ${left === 1 ? 'minute' : 'minutes'}. Get a new one if it takes longer.`) : 'This code is too old now.'
  return html`<section class="cpa" key="add"><h2 class="h2">${p.many ? 'Add several computers' : 'Add an environment'}</h2><ol>
<li><b>${p.many ? '1. Run this in a terminal on each of them' : '1. Run this in a terminal there'}</b><div class="cpk"><code class="mn">${p.command}</code><button type="button" class="tx" aria-label="Copy the command" onclick=${() => copy(p.command)}>Copy</button></div><p class="sm">It takes 5 to 20 minutes, on Linux: Debian, Ubuntu and systems made from them.</p></li>
<li><b>2. Type this code when it asks</b><div class="cpk"><code class="mn">${p.code}</code><button type="button" class="tx" aria-label="Copy the code" onclick=${() => copy(p.code)}>Copy</button></div><p class="sm" role="status">${good}</p><button type="button" class="tx" ?disabled=${cx.state.busy} onclick=${() => code(cx, p.many)}>New code</button></li>
<li><b>${p.many ? '3. They show up here, each under its own name' : '3. It shows up here'}</b>${p.many ? html`<p class="sm" role="status">${came.length ? `Here so far: ${names(came.map(nameOf))}.` : 'None of them is here yet.'}</p><button type="button" class="btn" onclick=${() => cx.set({ pair: null })}>Done</button>` : html`<p class="sm">Then you can wake an agent on it.</p>`}</li></ol></section>`
}

export default {
  css: true, every: 5000,
  async load(cx) {
    // when everyone was saved last: asked once, as the page asks for the rest every few seconds
    cx.state.saved ??= await get(AT, cx.signal).then((r) => r.last ?? {}, (err) => { if (err.status === 401 || err.name === 'AbortError') throw err; return {} })
    // what you set for each; a house from before there were environments has none, and shows the computers as they are
    const envs = environments(cx.signal).then((r) => r.environments, (err) => { if (err.status === 401 || err.name === 'AbortError') throw err; return null })
    try { const { hosts, here } = await get('/hosts', cx.signal); return { hosts, here, envs: await envs } } catch (err) { if (err.status === 404) return { hosts: [], alone: true, envs: await envs }; throw err }
  },
  view(cx) {
    const { hosts, alone } = cx.data, off = hosts.filter((h) => h.status === 'unreachable').length, n = hosts.length + 1
    const many = (cx.data.envs?.length ?? 0) > MANY, open = many ? hosts.find((h) => h.id === cx.state.at) ?? null : null
    const line = n === 1 ? 'One environment, this computer.' : `${NUM[n] ?? n} environments, ${off ? `${off === 1 ? 'one' : off} can’t be reached` : hosts.some((h) => h.status !== 'online') ? 'one not heard from yet' : n === 2 ? 'both on' : 'all on'}.`
    return frame(cx, { title: 'Environments', line, body: html`${(house.needs?.machine ?? []).map((m) => html`<p class="cpw2" role="status">${icon('warn', 18)}<span>${m.text}</span></p>`)}${many ? list(cx) : ''}<div class="cpg">${many ? card(cx, open) : html`${card(cx, null)}${hosts.map((h) => card(cx, h))}`}${alone ? html`<section class="cpa" key="add"><h2 class="h2">Add an environment</h2><p class="asn">This house keeps to one computer. Others can join a house that was set up with Evoflock’s own installation.</p></section>` : add(cx)}</div><section>${leads(cx, 'backup', 'Backup', cx.state.saved?.at ? `Everyone in one encrypted file. Last saved ${at(cx.state.saved.at)}.` : 'Everyone in one encrypted file, to keep or to move.')}</section>` })
  },
}
