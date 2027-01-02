// The environments they run in: this computer and those that were paired with it, what you set for each, and how another one joins.
import { del, get, patch, post } from '../lib/api.js'
import { FIRST_SAID, INSTALL, KIND as WHAT, environments, inOrder, isHalf, isOlder, titleOf, upgrade, versionOf, wanted, wayUp } from '../lib/environments.js'
import { creature } from '../lib/creature.js'
import { house, living, nameOf, refresh } from '../lib/house.js'
import { bar, chip, num } from '../lib/parts.js'
import { MIN, ago, clock, date, dayKey } from '../lib/time.js'
import { ask, dialog, did, icon, pick, say, toggle } from '../lib/ui.js'
import { html } from '../lib/view.js'
import { frame, leads } from './app-frame.js'
import { AT, at, nightly } from './backup-parts.js'
import { NIGHTLY } from './nightly.js'

const names = (l) => (l.length < 2 ? l.join('') : l.length > 4 ? `${l.slice(0, 3).join(', ')} and ${l.length - 3} more` : `${l.slice(0, -1).join(', ')} and ${l.at(-1)}`)
const NUM = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine']
const STATE = { online: ['ok', 'check', 'On'], unreachable: ['warn', 'warn', 'Can’t be reached'], unknown: ['', 'more', 'Not heard from yet'] }
const mine = (id) => living().filter((c) => (c.host ?? null) === id)

// what a computer says of itself; whatever it can't say has no line
const GB = 1e9, size = (b) => (b >= 1e12 ? [b / 1e12, 'TB'] : [b / GB, 'GB']), short = (n) => (n < 10 ? n.toFixed(1).replace(/\.0$/, '') : String(Math.round(n)))
function room({ free, total }) { const [t, unit] = size(total), f = unit === 'TB' && free < 1e12 ? [free / GB, 'GB'] : [free / (unit === 'TB' ? 1e12 : GB), unit]; return f[1] === unit ? `${short(f[0])} of ${short(t)} ${unit}` : `${short(f[0])} ${f[1]} of ${short(t)} ${unit}` }
const FEELS = { fine: 'fine', warm: 'a bit warm', hot: 'too hot, it goes slower' }
const about = (m) => [m?.room && ['Room left', room(m.room)], typeof m?.warmth === 'number' && ['Warmth', `${m.warmth} °C${FEELS[m.feels] ? `, ${FEELS[m.feels]}` : ''}`], m?.onSince && ['On since', dayKey(m.onSince) === dayKey(Date.now()) ? `today, ${clock(m.onSince)}` : date(m.onSince)]].filter(Boolean)

const MOST = [1, 2, 3, 5, 10, 20, 50]
async function change(cx, id, body, done) {
  const r = await did(() => patch(`/environments/${id}`, body), done)
  if (r) await cx.reload()
}
// ---- versions: each says which it runs; a newer one comes only after a press and a question
const want = (cx) => wanted(cx.state.app, cx.data.newest)
const olderOf = (cx) => (cx.data.envs ?? []).filter((e) => isOlder(e, want(cx)))
/** Asks, then starts the upgrade of those that bring themselves there. */
async function raise(cx, list) {
  const to = want(cx), one = list.length === 1 ? list[0] : null, half = one && isHalf(one) && one.version === to, n = list.reduce((a, e) => a + e.lives, 0)
  const pause = n ? `${one ? 'Its' : 'Their'} ${n === 1 ? 'agent pauses' : `${n} agents pause`} for a few minutes and then ${n === 1 ? 'goes' : 'go'} on as ${n === 1 ? 'it was' : 'they were'}. Nothing of theirs is changed.` : 'Nobody lives there now.'
  if (!await ask({ title: half ? `Finish the upgrade of ${titleOf(one)}?` : one ? `Upgrade ${titleOf(one)} to ${to}?` : `Upgrade ${list.length} environments to ${to}?`, text: `${half ? 'It was cut off near its end. ' : one ? `It runs ${one.version ?? 'an older version'} now. ` : ''}${pause} ${one ? 'That computer fetches' : 'Each computer fetches'} ${to} from GitHub itself. If that fails it stays as it is, and this page says why.`, yes: 'Upgrade' })) return
  // said at once, so that the press is seen: the answer can take a while on a small computer
  cx.set({ raising: true, asked: Object.fromEntries(list.map((e) => [e.id, to])) })
  let ok = 0
  for (const e of list) if (await did(() => upgrade(e, to))) ok++
  if (ok) say(one ? `${titleOf(one)} is being upgraded. That takes a few minutes.` : `${ok} are being upgraded. That takes a few minutes.`)
  await cx.reload()
  cx.set({ raising: false, asked: {} })
}
/** Where a running upgrade stands, as far as it is seen from here, and for how long. */
function running(e) {
  const min = Math.max(0, Math.floor((Date.now() - e.upgrade.at) / 60_000)), time = min < 1 ? 'just started' : `${min} min`
  const what = e.status === 'online' || e.here ? 'Fetching and installing' : 'Starting anew'
  return min >= 25 ? `${time}, longer than usual. It gives up after 45 minutes and says why.` : `${what}, ${time}`
}
/** The button, or the words, for how one gets the newer version. `open`: shows the command for it. */
function upgradeOf(cx, e, open, small = false) {
  const to = want(cx), way = wayUp(e, to, cx.state.app), title = titleOf(e), half = isHalf(e) && e.version === to
  if (way === 'running') return html`<span class="cpr" role="status"><span>Upgrading to ${e.upgrade.to}…</span><i></i><small>${running(e)}</small></span>`
  if (cx.state.asked?.[e.id]) return html`<span class="cpr" role="status"><span>Upgrading to ${cx.state.asked[e.id]}…</span><i></i><small>Asking ${title}</small></span>`
  if (way === 'self') return html`<button type="button" class=${`btn ${small ? 'cpu' : 'pri xs'}`} ?disabled=${cx.state.raising} aria-label=${half ? `Finish the upgrade of ${title}` : `Upgrade ${title} to ${to}`} onclick=${() => raise(cx, [e])}>${half ? small ? 'Finish' : 'Finish the upgrade' : small ? 'Upgrade' : `Upgrade to ${to}`}</button>`
  if (way === 'app') return html`<button type="button" class=${`btn ${small ? 'cpu' : 'pri xs'}`} aria-label=${`Upgrade ${title} to ${to}`} onclick=${() => void did(() => window.wrenApp.updateHouse())}>${small ? 'Upgrade' : `Upgrade to ${to}`}</button>`
  if (way === 'command') return html`<button type="button" class=${`btn ${small ? 'cpu' : 'xs'}`} aria-label=${`How to upgrade ${title}`} aria-expanded=${String(cx.state.how === e.id)} onclick=${() => open(e.id)}>How to upgrade</button>`
  if (way === 'with-app') return small ? html`<span class="sm">With the app</span>` : ''
  if (way === 'away') return small ? html`<span class="sm">When it is back</span>` : ''
  return small ? html`<span class="sm">${e.version && to ? 'Newest' : ''}</span>` : ''
}
/** Above them all: that some run an older version, and that nothing happens by itself. */
function olderNote(cx) {
  const old = olderOf(cx), to = want(cx), self = old.filter((e) => wayUp(e, to, cx.state.app) === 'self')
  if (!old.length) return ''
  const what = old.length === 1 ? isHalf(old[0]) && old[0].version === to ? `The upgrade of ${titleOf(old[0])} was cut off.` : `${titleOf(old[0])} runs ${old[0].version ?? `a version older than ${FIRST_SAID}`}.` : `${old.length} of ${cx.data.envs.length} environments run an older version.`
  return html`<div class="cpn" role="status" key="older"><small class="cpf">Older version</small><p><b>${what}</b><span class="sm">Evoflock ${to} is ${cx.state.app ? 'what this app has' : 'the newest'}. Nothing is upgraded until you say so.</span></p>${self.length > 1 ? html`<button type="button" class="btn" ?disabled=${cx.state.raising} onclick=${() => raise(cx, self)}>Upgrade all that can</button>` : ''}</div>`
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
/** What is wrong with this computer. A command in it stands apart, to be copied. */
function told(text) {
  const [, words, line] = /^(.*): (sudo .+)$/s.exec(text) ?? [null, text, '']
  return html`<span class="cpsy">${words}${line ? html`:<span class="cpk"><code class="cpy">${line}</code><button type="button" class="btn" aria-label="Copy the command" onclick=${() => copy(line)}>Copy</button></span>` : ''}</span>`
}
// ---- one row for each: its name, who lives there, its version; "Manage" opens what you set for it, what it says of itself, and removing it
const STEP = 50, FIND_FROM = 5
const FILTER = { all: ['All', () => true], old: ['Older version', (e, cx) => isOlder(e, want(cx))], full: ['Full', (e) => e.full], away: ['Not reachable', (e) => e.status === 'unreachable'], empty: ['Empty', (e) => e.lives === 0] }
/** The environments as the page shows them. A house from before there were environments has only its computers. */
const plainHost = (h) => ({ id: h.id, here: false, called: h.name, name: null, status: h.status, lastSeen: h.lastSeen, url: h.url, machine: h.machine ?? null, lives: mine(h.id).length, plain: true })
const envsOf = (cx) => (cx.data.envs ? [...cx.data.envs, ...cx.data.hosts.filter((h) => !cx.data.envs.some((e) => e.id === h.id)).map(plainHost)]
  : [{ id: 'here', here: true, called: 'This computer', name: null, status: 'online', machine: cx.data.here ?? null, lives: mine(null).length, plain: true }, ...cx.data.hosts.map(plainHost)])
const whoIn = (e) => mine(e.here ? null : e.id)
const toggleOpen = (cx, id) => cx.set({ at: cx.state.at === id ? null : id, how: null })

/** What you set for one: your name for it, how many it takes, and whether new agents start in it. */
function settings(cx, e, title) {
  const most = e.most ?? 0, list = [...new Set([...MOST, ...(most ? [most] : [])])].sort((a, b) => a - b)
  return html`<div class="evs"><h3 class="k-lb">Settings</h3>
<div class="evf"><label for=${`cpn-${e.id}`}>Your name for it</label><input id=${`cpn-${e.id}`} class="fd" maxlength="60" autocomplete="off" placeholder=${e.called} value=${e.name ?? ''} onchange=${(_e, el) => change(cx, e.id, { name: el.value }, el.value.trim() ? 'Renamed.' : 'It has its own name again.')}></div>
<div class="evf"><span id=${`cpm-${e.id}`}>Agents it takes at most</span>${pick({ value: most, label: `${title} takes at most`, options: [{ value: 0, label: 'No limit' }, ...list.map((n) => ({ value: n, label: String(n) }))], onchange: (v) => change(cx, e.id, { most: Number(v) || null }, Number(v) ? `${title} takes at most ${v} now.` : `${title} has no limit now.`) })}</div>
<div class="evo"><div><b>New agents start here</b><p class="sm">${e.default ? 'To change it, switch it on for another environment.' : 'Unless you choose another one when you wake an agent.'}</p></div>${toggle({ on: e.default, label: `Start new agents in ${title}`, disabled: e.default, onchange: () => change(cx, e.id, { default: true }, `New agents start in ${title} now.`) })}</div></div>`
}
/** What it says of itself. */
function facts(cx, e, h) {
  const who = whoIn(e), m = e.here ? cx.data.here ?? e.machine : e.machine
  const rows = [['Lives here', names(who.map(nameOf)) || 'Nobody'], ['Version', versionOf(e)], ...(e.status === 'unreachable' ? [] : about(m)),
    ...(h ? [h.linked ? ['Connection', 'It calls this house itself'] : h.url ? ['Address', h.url] : null, ['Last seen', h.lastSeen ? ago(h.lastSeen) : 'never']].filter(Boolean) : [])]
  return html`<div class="evs"><h3 class="k-lb">About this computer</h3><dl class="evk">${rows.map(([k, v]) => html`<div key=${k}><dt>${k}</dt><dd>${v}</dd></div>`)}</dl></div>`
}
/** Why the last upgrade failed, and the command for one that can't fetch a version itself. */
function upgradeNotes(cx, e) {
  const way = wayUp(e, want(cx), cx.state.app), failed = e.upgrade?.state === 'failed' && way !== 'running' ? e.upgrade : null, how = way === 'command'
  if (!failed && !how && way !== 'with-app' && way !== 'away') return ''
  return html`<div class="evu" key="up">${way === 'with-app' ? html`<p class="sm">It comes with the app, so it is upgraded when the app is.</p>` : ''}${way === 'away' ? html`<p class="sm">It can be upgraded when it is reached again.</p>` : ''}
${failed ? html`<p class="sm cpz" role="status">${icon('warn', 16)}<span>The upgrade to ${failed.to} did not work. ${failed.error ?? ''}</span></p>` : ''}
${how ? html`<div><p class="sm">${e.version ? `${titleOf(e)} can’t fetch a new version by itself.` : `${titleOf(e)} is from before an upgrade could be started here.`} Run this once in a terminal on that computer. Whoever lives there stays.</p><div class="cpk"><code class="mn">${INSTALL}</code><button type="button" class="tx" aria-label="Copy the command" onclick=${() => copy(INSTALL)}>Copy</button></div></div>` : ''}</div>`
}
/** The last line of an opened one: removing it, or why the house's own can't be. */
function parting(cx, e, title) {
  const who = whoIn(e), n = who.length
  if (e.here && cx.data.erases) return html`<div class="evx"><div><b>The house itself runs here</b><p class="sm">Your agents, what they know and these pages are kept on this computer. Move the house to another computer with a backup, or erase it from this one for good.</p></div><a class="btn end" href=${cx.href('backup')}>Move the house</a><button type="button" class="btn red" onclick=${() => erase(cx, e, title, who)}>Erase this house</button></div>`
  if (e.here) return html`<div class="evx"><div><b>The house itself runs here, so it can’t be removed</b><p class="sm">Your agents, what they know and these pages are kept on this computer. To let the house live on another one, move it with a backup.</p></div><a class="btn end" href=${cx.href('backup')}>Move the house</a></div>`
  return html`<div class="evx"><div><b>Remove ${title} from the house</b><p class="sm">${n ? `${n === 1 ? 'Its agent stays' : `Its ${n} agents stay`} on that computer, and you no longer see ${n === 1 ? 'it' : 'them'} here.` : 'Nobody lives there.'} You can add it again at any time.</p></div><button type="button" class="btn red" aria-label=${`Remove ${title} from the house`} onclick=${() => leave(cx, e, title, who)}>Remove</button></div>`
}
/** What a card and a line of it both say. */
function seen(cx, e) {
  const m = e.here ? cx.data.here ?? e.machine : e.machine, to = want(cx), [is, , word] = STATE[e.status] ?? STATE.unknown
  return { m, to, is, word, h: e.here ? null : cx.data.hosts.find((x) => x.id === e.id) ?? null, title: titleOf(e), who: whoIn(e), open: cx.state.at === e.id, old: isOlder(e, to),
    what: [WHAT[e.kind], m?.model ?? (e.here ? null : e.url ? new URL(e.url).hostname : null)].filter(Boolean).join(', ') }
}
const chips = (cx, e) => html`${e.here && !e.plain ? chip('The house runs here') : ''}${e.default && cx.data.hosts.length ? chip('New agents start here', 'on') : ''}${e.full ? chip('Full', 'need') : ''}${e.upgrade?.state === 'failed' ? chip('The upgrade did not work', 'need') : ''}`
const panel = (cx, e, o) => html`<div class="evp"><div class="evg">${e.plain ? '' : settings(cx, e, o.title)}${facts(cx, e, o.h)}</div>${e.plain ? '' : upgradeNotes(cx, e)}${parting(cx, e, o.title)}</div>`
const manage = (cx, e, o, cls) => html`<button type="button" class=${`btn ${cls}`} aria-expanded=${String(o.open)} aria-label=${`${o.open ? 'Close' : 'Manage'} ${o.title}`} onclick=${() => toggleOpen(cx, e.id)}>${o.open ? 'Close' : 'Manage'}<span class="evi">${icon('up', 16, 2)}</span></button>`
/** How it stands against the version it could have. */
const against = (e, o) => (o.old && o.to === e.version ? ['not all of it', 'need'] : o.old ? [`${o.to} is there`, 'need'] : o.to && e.version ? ['the newest', 'ok'] : [e.status === 'online' ? '' : e.lastSeen ? `last seen ${ago(e.lastSeen)}` : '', ''])
/** One of a few: a card that shows its version, its disk and who lives there. One that is away stays, quietly, as it was last seen. */
function card(cx, e) {
  const o = seen(cx, e), { m, who, title, open } = o, away = e.status === 'unreachable', used = m?.room?.total ? 1 - m.room.free / m.room.total : null, lost = e.lastSeen ?? o.h?.lastSeen
  const [f, unit] = m?.room ? size(m.room.free) : [], left = !m?.room ? '' : unit === 'GB' && f < 1 ? 'under 1 GB free' : `${short(f)} ${unit} free`
  return html`<article class=${`k-up evk1${away ? ' old' : ''}${open ? ' open' : ''}`} key=${e.id}><div class="k-in">
<div class="k-who">${icon('screen', 18)}<h2>${title}</h2><span>${o.what}</span>${chip(o.word, away ? 'need' : o.is, e.status === 'online' ? 'dot' : null)}</div>
${e.plain ? '' : num('Version', versionOf(e), ...against(e, o))}
${away ? html`<p class="k-tx">${lost ? `Last seen ${ago(lost)}. ` : ''}${who.length ? `${who.length === 1 ? `${nameOf(who[0])} stays` : 'Its agents stay'} there and can’t be seen from here until it is back.` : ''}</p>` : used === null ? '' : html`<div class="evdk"><span>Disk</span><span class=${used > 0.9 ? 'full' : null}>${bar(used, `Disk ${Math.round(used * 100)}% full`)}</span><span>${left}</span></div>`}
<div class="evw">${who.length ? html`<span class="evc">${who.slice(0, 4).map((c) => creature(c, 24))}</span><span>${who.length === 1 ? `${nameOf(who[0])} lives here` : `${who.length} agents live here`}${e.most ? `, of ${e.most} at most` : ''}</span>` : html`<span>Nobody lives here</span>`}</div>
<div class="evt">${chips(cx, e)}</div>
<div class="eva">${e.plain ? '' : upgradeOf(cx, e, (id) => cx.set({ at: id, how: id }))}${manage(cx, e, o, 'xs')}</div></div>
${open ? panel(cx, e, o) : ''}</article>`
}
/** One of many: a line. */
function row(cx, e) {
  const o = seen(cx, e), { is, word, title, who, open } = o
  return html`<article class=${`evr${open ? ' open' : ''}`} key=${e.id}><div class="evh">
<span class=${`evd ${is}`} role="img" aria-label=${word}></span>
<div class="evn"><div class="evt"><h2>${title}</h2>${chips(cx, e)}${e.status === 'online' ? '' : chip(word, e.status === 'unreachable' ? 'need' : '')}</div>${o.what ? html`<p class="sm">${o.what}</p>` : ''}</div>
<div class="evw">${who.length ? html`<span class="evc">${who.slice(0, 4).map((c) => creature(c, 24))}</span><span>${who.length === 1 ? nameOf(who[0]) : `${who.length} agents`}${e.most ? html`<span class="t2"> of ${e.most}</span>` : ''}</span>` : html`<span class="t2">Nobody lives here</span>`}</div>
<div class="evv">${e.plain ? '' : html`<span class="sm">Version</span><b>${versionOf(e)}</b>${o.old ? chip(o.to === e.version ? 'Not all of it' : `${o.to} is there`, 'need') : ''}`}</div>
<div class="eva">${e.plain ? '' : upgradeOf(cx, e, (id) => cx.set({ at: id, how: id }), true)}${manage(cx, e, o, 'evm')}</div></div>
${open ? panel(cx, e, o) : ''}</article>`
}
/** The backup beside them: how the last nights went, or what stands here once it is set up. */
function backupCard(cx) {
  const n = cx.state.saved?.nightly, out = html`<span></span><a class="k-out" href=${cx.href('backup')} aria-label="Open: Backup">Backup<span aria-hidden="true"> →</span></a>`
  if (n?.place) return html`<section class="k-up" key="backup"><div class="k-in">${nightly(n)}<div class="k-acts">${n.running ? '' : html`<button type="button" class="btn xs" onclick=${() => did(() => post(`${NIGHTLY}/now`), 'It is being saved.').then((r) => { if (r) { cx.state.saved = { ...cx.state.saved, nightly: r }; cx.draw() } })}>${n.failed ? 'Try now' : 'Save now'}</button>`}${out}</div></div></section>`
  return html`<section class="k-up old" key="backup"><div class="k-in"><div class="k-who">${icon('up', 18)}<h2>Backup</h2><span></span></div><p class="k-tx">${backedUp(cx.state.saved)}</p><div class="k-acts"><a class="btn xs" href=${cx.href('backup')} aria-label="Open: Backup">Set it up</a></div></div></section>`
}
/** The end of the house on its computer: what goes and what stays, and the computer's name typed before the button works. */
async function erase(cx, e, title, who) {
  const all = who, others = cx.data.hosts.length
  let typed = '', busy = false, why = ''
  const gone = all.length ? `${names(all.map(nameOf))} ${all.length === 1 ? 'is' : 'are'} gone for good, with all ${all.length === 1 ? 'it knows' : 'they know'}.` : 'Nobody lives here now.'
  const yes = await dialog({ label: `Erase this house from ${title}?`, safe: false, view: (close, draw) => html`<h2 class="dlh">Erase this house from ${title}?</h2>
<p class="evq">${all.length ? html`<span class="evc">${all.slice(0, 4).map((c) => creature(c, 30))}</span>` : ''}<span><b>${gone}</b> This can’t be undone.</span></p>
<div class="eve"><small>Also erased</small><ul><li>Work, talk, whiteboards and every setting of this house</li><li>Evoflock itself on that computer: its services, accounts and files</li></ul></div>
<div class="eve"><small>Stays</small><ul><li>Everything else on that computer</li>${others ? html`<li>${others === 1 ? 'The other computer keeps its agents, but belongs' : `The ${others} other computers keep their agents, but belong`} to no house until ${others === 1 ? 'it joins' : 'they join'} one</li>` : ''}<li>A backup file you saved before</li></ul></div>
<div class="evf"><label for="ev-name">Type the name of the computer to go on</label><input id="ev-name" class="fd" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder=${title} value=${typed} oninput=${(_e, el) => { typed = el.value; why = ''; draw() }}></div>
${why ? html`<p class="sm cpz" role="alert">${icon('warn', 16)}<span>${why}</span></p>` : ''}
<div class="dlb"><a class="tx evb" href=${cx.href('backup')} onclick=${() => close(false)}>Save a backup first</a><button type="button" class="btn" data-safe onclick=${() => close(false)}>Keep it</button><button type="button" class="btn red" ?disabled=${busy || typed.trim() !== title} onclick=${async () => {
    busy = true; draw()
    try { await post('/house/erase', { name: typed.trim() }); close(true) } catch (err) { busy = false; why = err.message; draw() }
  }}>Erase everything</button></div>
<p class="sm">Afterwards ${window.wrenApp?.houseErased ? 'the app opens its first page, where you can start a new house or open another one' : 'this page stops working'}.</p>` })
  if (!yes) return
  if (window.wrenApp?.houseErased) void window.wrenApp.houseErased().catch(() => {})
  await dialog({ label: 'This house is erased', safe: null, view: () => html`<h2 class="dlh">Evoflock is being erased from ${title}</h2><p class="dlt">That takes a minute. This page stops working now, and you can close it.</p>` })
}
async function leave(cx, e, title, who) {
  const one = who.length === 1
  if (!await ask({ title: `Remove ${title} from the house?`, text: `${who.length ? `${names(who.map(nameOf))} ${one ? 'lives' : 'live'} there. ${one ? 'It stays' : 'They stay'} on that computer and ${one ? 'keeps' : 'keep'} all ${one ? 'it knows' : 'they know'}, but you no longer see or reach ${one ? 'it' : 'them'} from here.` : 'Nobody lives there now.'} Nothing is deleted on that computer. Add it again later and ${who.length ? `${one ? 'it is' : 'they are'} back. Models and extensions of this home you then give ${one ? 'it' : 'them'} again` : 'it is back'}.`, yes: 'Remove it', no: 'Keep it', red: true })) return
  if (await did(() => del(`/hosts/${e.id}`), `${title} is out of the house.`)) { cx.set({ at: null }); void refresh(); void cx.reload() }
}
/** From five on: a field to find one, and what to show. */
function finder(cx, all) {
  const st = cx.state, f = FILTER[st.f] ? st.f : 'all'
  return html`<div class="cpq" key="find"><input class="fd" type="search" autocomplete="off" aria-label="Find an environment" placeholder="Find by name, kind or version" value=${st.q ?? ''} oninput=${(_e, el) => cx.set({ q: el.value, n: STEP })}>${Object.entries(FILTER).filter(([id]) => id !== 'old' || want(cx)).map(([id, [word, is]]) => html`<button type="button" class=${`btn cpx ${f === id ? 'on' : ''}`} aria-pressed=${String(f === id)} onclick=${() => cx.set({ f: id, n: STEP })}>${word} ${all.filter((e) => is(e, cx)).length}</button>`)}</div>`
}
function rows(cx) {
  const all = envsOf(cx), st = cx.state, many = all.length >= FIND_FROM, q = many ? (st.q ?? '').trim().toLowerCase() : '', f = many && FILTER[st.f] ? st.f : 'all', n = st.n ?? STEP
  const hit = inOrder(all.filter((e) => FILTER[f][1](e, cx) && (!q || `${titleOf(e)} ${e.called} ${WHAT[e.kind] ?? ''} ${e.machine?.model ?? ''} ${e.version ?? ''}`.toLowerCase().includes(q))))
  if (!many) return html`<div class="evcs">${hit.map((e) => card(cx, e))}${backupCard(cx)}</div>`
  return html`${finder(cx, all)}<div class="evl">${hit.slice(0, n).map((e) => row(cx, e))}</div>
<div class="cpm"><span class="sm" role="status">${hit.length ? `Showing ${Math.min(n, hit.length)} of ${hit.length}${hit.length < all.length ? `, out of ${all.length}` : ''}.` : 'No environment fits that.'}</span>${hit.length > n ? html`<button type="button" class="btn" onclick=${() => cx.set({ n: n + STEP })}>Show more</button>` : ''}</div><div class="evcs">${backupCard(cx)}</div>`
}
function add(cx) {
  const p = cx.state.pair, left = p ? Math.ceil((p.expiresAt - Date.now()) / MIN) : 0, came = p ? cx.data.hosts.filter((h) => !p.had.includes(h.id)) : [], come = came[0]
  const nameOf = (h) => { const e = cx.data.envs?.find((x) => x.id === h.id); return e ? titleOf(e) : h.name }
  if (come && !p.many) return html`<section class="cpa" key="add"><div role="status"><h2 class="h2">${nameOf(come)} is here</h2></div><p>You can wake an agent on it now.</p><div class="tg"><a class="btn pri" href=${cx.href('birth')}>Wake one there</a><button type="button" class="btn" onclick=${() => cx.set({ pair: null, adding: true })}>Add another</button><button type="button" class="btn" onclick=${() => cx.set({ pair: null, adding: false })}>Done</button></div></section>`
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
<li><b>${p.many ? '3. They show up here, each under its own name' : '3. It shows up here'}</b>${p.many ? html`<p class="sm" role="status">${came.length ? `Here so far: ${names(came.map(nameOf))}.` : 'None of them is here yet.'}</p><button type="button" class="btn" onclick=${() => cx.set({ pair: null, adding: false })}>Done</button>` : html`<p class="sm">Then you can wake an agent on it.</p>`}</li></ol></section>`
}

const backedUp = (s) => `${s?.last ? `Everyone was last saved ${at(s.last.at)}, in one file. ` : ''}Every night a copy of everyone can go to another place by itself, encrypted.`

export default {
  css: true, every: 5000,
  async load(cx) {
    // when everyone was saved last: asked once, as the page asks for the rest every few seconds, and again while it is being saved
    if (cx.again || !cx.state.saved || cx.state.saved.nightly?.running) cx.state.saved = await Promise.all([get(AT, cx.signal), get(NIGHTLY, cx.signal)]).then(([r, n]) => ({ last: r.last, nightly: n }), (err) => { if (err.status === 401 || err.name === 'AbortError') throw err; return {} })
    let newest = null
    // what you set for each; a house from before there were environments has none, and shows the computers as they are
    cx.state.app ??= await Promise.resolve(window.wrenApp?.read?.()).then((a) => (a?.version ? { version: a.version, here: !!a.here } : null), () => null)
    let erases = false
    const envs = environments(cx.signal).then((r) => { newest = r.newest ?? null; erases = r.erases === true; return r.environments }, (err) => { if (err.status === 401 || err.name === 'AbortError') throw err; return null })
    try { const { hosts, here } = await get('/hosts', cx.signal); const e = await envs; return { hosts, here, envs: e, newest, erases } } catch (err) { if (err.status === 404) return { hosts: [], alone: true, envs: await envs, newest, erases }; throw err }
  },
  view(cx) {
    const { hosts, alone } = cx.data, off = hosts.filter((h) => h.status === 'unreachable').length, n = hosts.length + 1
    const line = n === 1 ? `Your agents run on this computer.${alone ? '' : ' You can add more.'}` : `The computers your agents run on. ${NUM[n] ?? n}, ${off ? `${off === 1 ? 'one' : off} can’t be reached` : hosts.some((h) => h.status !== 'online') ? 'one not heard from yet' : n === 2 ? 'both on' : 'all on'}.`
    const adding = cx.state.adding || !!cx.state.pair
    const right = alone ? '' : html`<button type="button" class="btn pri end" aria-expanded=${String(adding)} onclick=${() => cx.set(adding ? { adding: false, pair: null } : { adding: true })}>${icon('plus', 16, 2.2)}Add an environment</button>`
    return frame(cx, { title: 'Environments', line, right, body: html`${[...(house.needs?.machine ?? []), ...(house.needs?.asked ?? [])].map((m) => html`<p class="cpw2" role="status">${icon('warn', 18)}${told(m.text)}</p>`)}${cx.data.envs ? olderNote(cx) : ''}${adding ? add(cx) : ''}${rows(cx)}${alone ? html`<p class="sm" key="alone">This house keeps to one computer. Others can join a house that was set up with Evoflock’s own installation.</p>` : ''}<section>${leads(cx, 'packages', 'Shared packages', 'From npm and PyPI, fetched once and used by all agents here.')}</section>` })
  },
}
