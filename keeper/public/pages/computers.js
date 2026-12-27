// The environments they run in: this computer and those that were paired with it, what you set for each, and how another one joins.
import { del, get, patch, post } from '../lib/api.js'
import { FIRST_SAID, INSTALL, KIND as WHAT, environments, inOrder, isOlder, titleOf, upgrade, versionOf, wanted, wayUp } from '../lib/environments.js'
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

// ---- versions: each says which it runs; a newer one comes only after a press and a question
const want = (cx) => wanted(cx.state.app, cx.data.newest)
const olderOf = (cx) => (cx.data.envs ?? []).filter((e) => isOlder(e, want(cx)))
/** Asks, then starts the upgrade of those that bring themselves there. */
async function raise(cx, list) {
  const to = want(cx), one = list.length === 1 ? list[0] : null, n = list.reduce((a, e) => a + e.lives, 0)
  const pause = n ? `${one ? 'Its' : 'Their'} ${n === 1 ? 'agent pauses' : `${n} agents pause`} for a few minutes and then ${n === 1 ? 'goes' : 'go'} on as ${n === 1 ? 'it was' : 'they were'}. Nothing of theirs is changed.` : 'Nobody lives there now.'
  if (!await ask({ title: one ? `Upgrade ${titleOf(one)} to ${to}?` : `Upgrade ${list.length} environments to ${to}?`, text: `${one ? `It runs ${one.version ?? 'an older version'} now. ` : ''}${pause} ${one ? 'That computer fetches' : 'Each computer fetches'} ${to} from GitHub itself. If that fails it stays as it is, and this page says why.`, yes: 'Upgrade' })) return
  cx.set({ raising: true })
  let ok = 0
  for (const e of list) if (await did(() => upgrade(e, to))) ok++
  cx.set({ raising: false })
  if (ok) say(one ? `${titleOf(one)} is being upgraded. That takes a few minutes.` : `${ok} are being upgraded. That takes a few minutes.`)
  await cx.reload()
}
/** The button, or the words, for how one gets the newer version. `open`: shows the command for it. */
function upgradeOf(cx, e, open, small = false) {
  const to = want(cx), way = wayUp(e, to, cx.state.app), title = titleOf(e)
  if (way === 'running') return html`<span class="cpr" role="status"><span>Upgrading to ${e.upgrade.to}…</span><i></i></span>`
  if (way === 'self') return html`<button type="button" class=${`btn ${small ? 'cpu' : 'pri'}`} ?disabled=${cx.state.raising} aria-label=${`Upgrade ${title} to ${to}`} onclick=${() => raise(cx, [e])}>Upgrade to ${to}</button>`
  if (way === 'app') return html`<button type="button" class=${`btn ${small ? 'cpu' : 'pri'}`} aria-label=${`Upgrade ${title} to ${to}`} onclick=${() => void did(() => window.wrenApp.updateHouse())}>Upgrade to ${to}</button>`
  if (way === 'command') return html`<button type="button" class=${`btn ${small ? 'cpu' : ''}`} aria-label=${`How to upgrade ${title}`} aria-expanded=${String(cx.state.how === e.id)} onclick=${() => open(e.id)}>How to upgrade</button>`
  if (way === 'with-app') return small ? html`<span class="sm">With the app</span>` : ''
  if (way === 'away') return small ? html`<span class="sm">When it is back</span>` : ''
  return small ? html`<span class="sm">${e.version && to ? 'Newest' : ''}</span>` : ''
}
/** Under a card: the button, why the last try failed, and the command for one that can't do it itself. */
function upgradePart(cx, e) {
  const to = want(cx), way = wayUp(e, to, cx.state.app), failed = e.upgrade?.state === 'failed' ? e.upgrade : null
  const how = way === 'command' && cx.state.how === e.id
  if (!way && !failed) return ''
  return html`<div class="cpy" key="up">${upgradeOf(cx, e, (id) => cx.set({ how: cx.state.how === id ? null : id }))}${way === 'with-app' ? html`<p class="sm">It comes with the app, so it is upgraded when the app is.</p>` : ''}${way === 'away' ? html`<p class="sm">It can be upgraded when it is reached again.</p>` : ''}
${failed && way !== 'running' ? html`<p class="sm cpz" role="status">${icon('warn', 16)}<span>The upgrade to ${failed.to} did not work. ${failed.error ?? ''}</span></p>` : ''}
${how ? html`<div><p class="sm">${e.version ? `${titleOf(e)} can’t fetch a new version by itself.` : `${titleOf(e)} is from before an upgrade could be started here.`} Run this once in a terminal on that computer. Whoever lives there stays.</p><div class="cpk"><code class="mn">${INSTALL}</code><button type="button" class="tx" aria-label="Copy the command" onclick=${() => copy(INSTALL)}>Copy</button></div></div>` : ''}</div>`
}
/** Above them all: that some run an older version, and that nothing happens by itself. */
function olderNote(cx) {
  const old = olderOf(cx), to = want(cx), self = old.filter((e) => wayUp(e, to, cx.state.app) === 'self')
  if (!old.length) return ''
  const what = old.length === 1 ? `${titleOf(old[0])} runs ${old[0].version ?? `a version older than ${FIRST_SAID}`}.` : `${old.length} of ${cx.data.envs.length} environments run an older version.`
  return html`<div class="cpn" role="status" key="older"><small class="cpf">Older version</small><p><b>${what}</b><span class="sm">Evoflock ${to} is ${cx.state.app ? 'what this app has' : 'the newest'}. Nothing is upgraded until you say so.</span></p>${self.length > 1 ? html`<button type="button" class="btn" ?disabled=${cx.state.raising} onclick=${() => raise(cx, self)}>Upgrade all that can</button>` : ''}</div>`
}

function card(cx, h) {
  const who = mine(h?.id ?? null), [is, pic, word] = STATE[h?.status ?? 'online'] ?? STATE.unknown, m = h ? h.machine : cx.data.here
  const e = cx.data.envs?.find((x) => x.id === (h?.id ?? 'here')), title = e ? titleOf(e) : h ? h.name : 'This computer'
  return html`<article class="cpc" key=${h?.id ?? 'here'}>${sky(130, html`<div class="cpw">${who.slice(0, 4).map((c) => creature(c, who.length > 2 ? 46 : 60))}</div>`)}
<div class="cpb"><div class="cph"><h2 class="h2">${title}</h2><span class=${`cps ${is}`}>${icon(pic, 16, 2.2)}${word}</span></div><p class="sm">${[KIND[e?.kind], m?.model ?? (h ? h.url : 'Evoflock runs here, with this app')].filter(Boolean).join(', ')}</p>${e?.default && cx.data.hosts.length ? html`<p class="cpd">${icon('check', 14, 2.2)}New ones start here</p>` : ''}
<dl><div><dt>Lives here</dt><dd>${names(who.map(nameOf)) || 'Nobody'}${e?.full ? html`<small class="cpf">Full</small>` : ''}</dd></div>${e ? settings(cx, e, title) : ''}${e ? html`<div><dt>Version</dt><dd>${versionOf(e)}${isOlder(e, want(cx)) ? html`<small class="cpf">${want(cx)} is there</small>` : e.version && want(cx) ? html`<small class="cpf ok">Newest</small>` : ''}</dd></div>` : ''}${h ? html`<div><dt>Last seen</dt><dd>${h.lastSeen ? ago(h.lastSeen) : 'never'}</dd></div>` : ''}${h?.linked ? html`<div><dt>Connection</dt><dd>It calls this house itself</dd></div>` : h && m?.model ? html`<div><dt>Address</dt><dd>${h.url}</dd></div>` : ''}${h?.status === 'unreachable' ? '' : about(m).map(([k, v]) => html`<div key=${k}><dt>${k}</dt><dd>${v}</dd></div>`)}</dl>
${e ? upgradePart(cx, e) : ''}${h ? html`<button type="button" class="tx" aria-label=${`Take ${title} out of the house`} onclick=${() => leave(cx, { ...h, name: title }, who)}>Take it out of the house</button>` : html`<span class="sm cpe">The app you are looking at runs here.</span>`}</div></article>`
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
const FILTER = { all: ['All', () => true], old: ['Older version', (e, cx) => isOlder(e, want(cx))], full: ['Full', (e) => e.full], away: ['Not reachable', (e) => e.status === 'unreachable'], empty: ['Empty', (e) => e.lives === 0] }
function list(cx) {
  const all = cx.data.envs, st = cx.state, q = (st.q ?? '').trim().toLowerCase(), f = FILTER[st.f] ? st.f : 'all', n = st.n ?? STEP, at = st.at ?? 'here'
  const hit = inOrder(all.filter((e) => FILTER[f][1](e, cx) && (!q || `${titleOf(e)} ${e.called} ${WHAT[e.kind] ?? ''} ${e.machine?.model ?? ''} ${e.version ?? ''}`.toLowerCase().includes(q))))
  const open = (id, how) => { cx.set({ at: id, ...(how ? { how: id } : {}) }); requestAnimationFrame(() => cx.el.querySelector('.cpc')?.scrollIntoView({ block: 'nearest', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })) }
  const state = (e) => { const [is, pic, word] = STATE[e.status] ?? STATE.unknown; return html`<span class=${`cps ${is}`}>${icon(pic, 16, 2.2)}${word}</span>${e.full ? html`<small class="cpf">Full</small>` : ''}` }
  return html`<section class="cpl" key="list"><div class="cpq"><input class="fd" type="search" autocomplete="off" aria-label="Find an environment" placeholder="Find by name, kind or version" value=${st.q ?? ''} oninput=${(_e, el) => cx.set({ q: el.value, n: STEP })}>${Object.entries(FILTER).filter(([id]) => id !== 'old' || want(cx)).map(([id, [word, is]]) => html`<button type="button" class=${`btn cpx ${f === id ? 'on' : ''}`} aria-pressed=${String(f === id)} onclick=${() => cx.set({ f: id, n: STEP })}>${word} ${all.filter((e) => is(e, cx)).length}</button>`)}</div>
<div class="cpo"><table class="cpt"><thead><tr><th scope="col">Name</th><th scope="col">Kind</th><th scope="col">Agents</th><th scope="col">Version</th><th scope="col">State</th><th scope="col">Upgrade</th></tr></thead>
<tbody>${hit.slice(0, n).map((e) => html`<tr key=${e.id} class=${e.id === at ? 'on' : ''}><th scope="row"><button type="button" class="tx" aria-expanded=${String(e.id === at)} onclick=${() => open(e.id)}>${titleOf(e)}</button>${e.default ? html`<span class="cpd">New ones start here</span>` : ''}</th><td>${WHAT[e.kind] ?? ''}</td><td>${e.lives}${e.most ? html`<span class="t2"> of ${e.most}</span>` : ''}</td><td><span class="cpv">${versionOf(e)}${isOlder(e, want(cx)) ? html`<small class="cpf">Older</small>` : ''}</span></td><td><span class="cpv">${state(e)}</span></td><td>${upgradeOf(cx, e, (id) => open(id, true), true)}</td></tr>`)}</tbody></table></div>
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
    let newest = null
    // what you set for each; a house from before there were environments has none, and shows the computers as they are
    cx.state.app ??= await Promise.resolve(window.wrenApp?.read?.()).then((a) => (a?.version ? { version: a.version, here: !!a.here } : null), () => null)
    const envs = environments(cx.signal).then((r) => { newest = r.newest ?? null; return r.environments }, (err) => { if (err.status === 401 || err.name === 'AbortError') throw err; return null })
    try { const { hosts, here } = await get('/hosts', cx.signal); const e = await envs; return { hosts, here, envs: e, newest } } catch (err) { if (err.status === 404) return { hosts: [], alone: true, envs: await envs, newest }; throw err }
  },
  view(cx) {
    const { hosts, alone } = cx.data, off = hosts.filter((h) => h.status === 'unreachable').length, n = hosts.length + 1
    const many = (cx.data.envs?.length ?? 0) > MANY, open = many ? hosts.find((h) => h.id === cx.state.at) ?? null : null
    const line = n === 1 ? 'One environment, this computer.' : `${NUM[n] ?? n} environments, ${off ? `${off === 1 ? 'one' : off} can’t be reached` : hosts.some((h) => h.status !== 'online') ? 'one not heard from yet' : n === 2 ? 'both on' : 'all on'}.`
    return frame(cx, { title: 'Environments', line, body: html`${(house.needs?.machine ?? []).map((m) => html`<p class="cpw2" role="status">${icon('warn', 18)}<span>${m.text}</span></p>`)}${cx.data.envs ? olderNote(cx) : ''}${many ? list(cx) : ''}<div class="cpg">${many ? card(cx, open) : html`${card(cx, null)}${hosts.map((h) => card(cx, h))}`}${alone ? html`<section class="cpa" key="add"><h2 class="h2">Add an environment</h2><p class="asn">This house keeps to one computer. Others can join a house that was set up with Evoflock’s own installation.</p></section>` : add(cx)}</div><section>${leads(cx, 'backup', 'Backup', cx.state.saved?.at ? `Everyone in one encrypted file. Last saved ${at(cx.state.saved.at)}.` : 'Everyone in one encrypted file, to keep or to move.')}</section>` })
  },
}
