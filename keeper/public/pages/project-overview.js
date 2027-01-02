// The Overview of a project, #/projects/3: its numbers, each held against something, and panels in three columns. The home
// brings a layout; its person arranges it here (Arrange), and an agent of the team can too, which the page says with a way back.
import { amount } from '../lib/amount.js'
import { patch, post } from '../lib/api.js'
import { byId } from '../lib/house.js'
import { pc, usd } from '../lib/jar.js'
import { bars, chip, live, num, segs, whose } from '../lib/parts.js'
import { rich } from '../lib/rich.js'
import { ago, long, when } from '../lib/time.js'
import { icon, isPhone, pick, say } from '../lib/ui.js'
import { html } from '../lib/view.js'
import { change, face, nameIn, short } from './jobs-parts.js'
import { pauses, useOf } from './project-card.js'
import { boardTo, coins, dueSays, inColumn, soonMark } from './project-board.js'
import { sign } from './connections-brands.js'
import { partOf, stripsNow } from '../lib/extension-strip.js'
import { says } from '../lib/extension-tiles.js'
import { at, happened, here, leads, look, purse, something, strip, wants, who } from './projects.js'

const OVER = ['done', 'ended'], YOU = 'you', MAX_NUMBERS = 6, MAX_PANELS = 8
const ROLE = { builder: 'Does the work', checker: 'Looks it over', operator: 'Sends it out', product: 'Product' }

// ---- the numbers
const NUMBERS = { done: 'Done in 7 days', pace: 'Time for a ticket', sentBack: 'Sent back in 7 days', plan: 'Of your subscription’s week', waiting: 'Wait for you', open: 'Open tickets', came: 'Came in, 7 days', spent: 'Spent' }
const n_ = (n, one, many) => `${n} ${n === 1 ? one : many}`
/** Younger than two weeks, there is no whole week before to hold its numbers against: then they say since when it runs. */
/** Under the board's numbers: the tickets whose day cannot move and is three days away or less, the nearest first. Nothing where there is none. */
/** The person's own money in the project: paid, promised and what is left of what it may cost them. Only where something costs them. */
const yourMoney = (cx, p, own = false) => {
  const m = p.money; if (!m || (!own && p.overview.panels.some((c) => c.some((x) => x.kind === 'money')))) return ''
  const f = cx.state.budget, all = Math.max(m.budget ?? 0, m.paid + m.promised) || 1, over = m.left !== null && m.left < 0, past = over ? Math.min(m.promised, -m.left) : 0 // what is over is the red end of the bar
  const keep = async (e) => { e.preventDefault(); const n = amount(f.n, { whole: true }); if (!n) say('Type an amount, such as 5000.', { bad: true }); else if (await change(cx, (b) => patch(at(p), b), { body: { budget: n, ...(f.coin.trim() ? { coin: f.coin.trim() } : {}) }, words: 'Kept.' })) cx.set({ budget: null }) }
  const says = [`${coins(p, m.paid)} paid`, `${coins(p, m.promised)} promised`, m.budget === null ? '' : over ? `${coins(p, -m.left)} over ${coins(p, m.budget)}` : `${coins(p, m.left)} left of ${coins(p, m.budget)}`].filter(Boolean).join(', ')
  return html`<div class=${own ? 'pom pomw' : 'pom'}>${own ? '' : html`<h3>Your money</h3>`}<div class="pomb" role="img" aria-label=${says}><i class="pd" style=${`flex:${m.paid}`}></i><i class="pr" style=${`flex:${m.promised - past}`}></i>${past ? html`<i class="ov" style=${`flex:${past}`}></i>` : ''}<i style=${`flex:${Math.max(0, all - m.paid - m.promised)}`}></i></div><p class=${over ? 'bad' : ''}>${says}${over ? html` ${chip('Over', 'bad')}` : ''}</p>
${f ? html`<form class="pomf" onsubmit=${keep}><label for="pomn">What it may cost you</label><input id="pomn" inputmode="decimal" maxlength="12" value=${f.n} placeholder="5000" oninput=${(e) => { f.n = e.target.value }} required><label for="pomc">In</label><input id="pomc" maxlength="4" value=${f.coin} placeholder="$" oninput=${(e) => { f.coin = e.target.value }}><div class="tg"><button class="btn xs pri">Keep it</button><button type="button" class="btn xs qt" onclick=${() => cx.set({ budget: null })}>Never mind</button></div></form>`
    : html`<button type="button" class="tx" onclick=${() => cx.set({ budget: { n: m.budget === null ? '' : String(m.budget), coin: m.coin } })}>${m.budget === null ? 'Say what it may cost you' : 'Change what it may cost you'}</button>`}</div>`
}
const closeDays = (cx, p) => { const l = here(p).map((s) => [s, dueSays(s)]).filter(([s, d]) => d && s.due.left <= 3).sort((a, b) => a[0].due.left - b[0].due.left).slice(0, 3); return l.length ? html`<ul class="pody" aria-label="Days that cannot move">${l.map(([s, d]) => html`<li><a href=${boardTo(cx, p, s.id)}>${chip(d[0], d[1])}<span>${s.title}</span></a></li>`)}</ul>` : '' }
const youngOf = (p) => { const d = Math.floor((Date.now() - (p.startedAt ?? p.createdAt ?? 0)) / 86_400_000); return d >= 14 ? '' : d < 1 ? 'it began today' : `it began ${n_(d, 'day', 'days')} ago` }
/** A number with what it is held against: [value, comparison, tone]. More done is good, more sent back is not. */
function against(x, young = '') {
  const v = x.value, t = x.than, than = (good) => (t === null || v === null ? ['', ''] : young ? [young, ''] : v === t ? ['as in the 7 days before', ''] : [`${Math.abs(v - t)} ${v > t ? 'more' : 'fewer'} than the 7 days before`, good === null ? '' : (v > t) === good ? 'ok' : 'need'])
  if (x.id === 'pace') return v === null ? ['None yet', young ? young : t === null ? 'no ticket was finished in 14 days' : `${long(t)} in the 7 days before`, ''] : [v < 60_000 ? 'Under a minute' : long(v), young ? young : t === null ? 'none in the 7 days before' : v === t ? 'as in the 7 days before' : `${long(Math.abs(v - t))} ${v < t ? 'faster' : 'slower'} than before`, t === null || v === t ? '' : v < t ? 'ok' : 'need']
  if (x.id === 'plan') return [pc(v), t === null ? 'no limit is set' : `of ${pc(t)} it may use`, t !== null && v >= t * 0.8 ? 'need' : '']
  if (x.id === 'spent') return [usd(v), t === null ? 'no limit is set' : `of ${usd(t)} it may use`, t !== null && v >= t * 0.8 ? 'need' : '']
  if (x.id === 'waiting') return [String(v), `${n_(t, 'ticket is', 'tickets are')} open`, v ? 'need' : '']
  if (x.id === 'open') return [String(v), `of ${t} in all`, '']
  return [String(v), ...than(x.id === 'done' ? true : x.id === 'sentBack' ? false : null)]
}
const extOf = (id) => { const m = /^extension:([^:]+):(.+)$/.exec(id); return m ? { extension: m[1], part: m[2] } : null }
/** What a number is called. */
const numName = (p, id) => { const e = extOf(id); return e ? `${e.part}, ${extName(p, e.extension)}` : NUMBERS[id] }
/** A number of an extension: how many there are in one part of its panel, and how they divide. */
function extNumber(cx, p, id) {
  const e = extOf(id), h = stripsOf(cx, p), s = h.strips.find((y) => y.extension === e.extension), t = s?.parts?.find((y) => y.name === e.part), name = numName(p, id)
  if (!h.at) return num(name, '…', `asking ${extName(p, e.extension)}`)
  if (!s) return num(name, 'Gone', `${extName(p, e.extension)} is not connected any more`)
  if (s.needs?.length || !t) return num(name, 'Not yet', s.needs?.length ? 'choose its project in the card of extensions below' : `${s.name} shows no such part any more`)
  if (t.show === 'list' || t.show === 'board' || t.show === 'count') {
    const by = new Map(); if (t.by) for (const x of t.items) { const k = String(x[t.by] ?? '').trim().slice(0, 40) || 'other'; by.set(k, (by.get(k) ?? 0) + 1) }
    const line = [...by].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([k, c]) => `${c} ${t.names?.[k] ?? k}`).join(', ')
    return num(name, `${t.items.length}${t.more ? '+' : ''}`, t.old && !t.items.length ? `${s.name} did not answer` : line || `in ${s.name}${t.old ? ', as it was' : ''}`)
  }
  const a = says({ extension: s.extension, widget: t, items: t.items, more: t.more })
  return a ? num(name, a.answer, a.line || `in ${s.name}`) : num(name, 'Not yet', `${s.name} has nothing to show`)
}
const numberOf = (cx, p, id) => { if (extOf(id)) return extNumber(cx, p, id); const x = p.numbers.find((y) => y.id === id); if (!x) return ''; const [v, than, tone] = against(x, youngOf(p)); return num(NUMBERS[id], v, than, tone) }

// ---- the panels
const PANELS = { waits: 'Waits for you', board: 'The board', lately: 'What happened', team: 'The team', runs: 'At work now', limits: 'What it may use', files: 'What is there', money: 'Your money', tickets: 'Tickets', bars: 'Day by day', note: 'A note' }
const colOf = (p, id) => p.columns.find((c) => c.id === id)
const memberOf = (p, id) => p.team.find((x) => String(x.id) === String(id))
/** What a panel is called, with what it is of. */
export const panelName = (p, x) => (x.kind === 'tickets' ? (x.column ? colOf(p, x.column)?.name ?? 'A column that is gone' : x.who === null ? 'Your tickets' : `Tickets of ${nameIn(memberOf(p, x.who) ?? { id: x.who, name: null })}`) : x.kind === 'bars' ? (x.number === 'came' ? 'Came in, day by day' : 'Done, day by day') : x.kind === 'note' ? 'Note' : x.kind === 'extension' ? `${x.part}, ${extName(p, x.extension)}` : PANELS[x.kind])
const rows = (cx, p, l, none) => (l.length ? html`<ul class="k-rows">${l.map((s) => html`<li key=${s.id}><span class="k-mono">${s.key}</span><a href=${boardTo(cx, p, s.id)}>${s.title}</a>${soonMark(s)}<small>${s.who ? nameIn(s.who) : 'You'}</small></li>`)}</ul>` : html`<p class="sm">${none}</p>`)
const card = (title, body, { right = '', to = null, says = '' } = {}) => html`<section class="k-card pov" aria-label=${title}><div class="k-who"><h2>${title}</h2><span></span>${right}</div>${body}${to ? html`<div class="k-acts"><span></span><a class="k-out" href=${to.href}>${to.name} ${icon('next', 14)}</a></div>` : ''}</section>`
const LATELY = 6, ROWS = 6, WAITS = 3
// ---- what a connected extension brings: one part of its panel as a panel here
const stripsOf = (cx, p) => stripsNow(p.id, p.page?.repo ?? null, () => cx?.draw())
const extName = (p, id) => stripsNow(p.id, p.page?.repo ?? null).strips.find((s) => s.extension === id)?.name ?? id.charAt(0).toUpperCase() + id.slice(1)
/** The parts that can stand alone: those the strip draws, of extensions that need no choice any more. */
const partsOf = (cx, p) => stripsOf(cx, p).strips.filter((s, i, l) => !s.needs?.length && l.findIndex((y) => y.extension === s.extension) === i).flatMap((s) => (s.parts ?? []).filter((t, j, l) => l.findIndex((y) => y.name === t.name) === j && partOf(s, t)).map((t) => ({ kind: 'extension', extension: s.extension, part: t.name })))
function fromExtension(cx, p, x) {
  const h = stripsOf(cx, p), s = h.strips.find((y) => y.extension === x.extension), t = s?.parts?.find((y) => y.name === x.part), name = s?.name ?? extName(p, x.extension)
  const head = whose({ sign: sign(s?.connection.icon ?? x.extension, 22), name, from: s && s.connection.name !== s.name ? s.connection.name : '', right: t?.old && t.items.length ? html`<span class="k-chip">As it was</span>` : '' })
  if (!h.at) return html`<section class="k-card pov pxe" aria-label=${`${x.part}, ${name}`} aria-busy="true">${head}<h3 class="k-ph">${x.part}</h3><p class="k-tm">Asking ${name}…</p></section>`
  const drawn = s && t && !s.needs?.length ? partOf(s, t) : null
  if (!drawn) return html`<section class="pov pxe gone" aria-label=${`${x.part}, ${name}`}>${head}<h3 class="k-ph">${x.part}</h3><p class="sm">${!s ? `${name} is not connected any more, so this stands empty.` : s.needs?.length ? `${name} does not know yet which of its projects belongs here. Choose it in the card of extensions under this page.` : `${name} shows no “${x.part}” in projects any more.`}</p>${s?.needs?.length ? '' : html`<div class="k-acts"><a class="btn sm" href=${s ? `#/connections/${s.connection.id}` : '#/connections'}>${s ? `Look at ${name}` : `Connect ${name} again`}</a></div>`}</section>`
  return html`<section class="k-card pov pxe" aria-label=${`${x.part}, ${name}`}>${head}${drawn}</section>`
}
/** More wait for a check than those who check can take: how many, who checks, what whoever is in charge did, and a way to change it. */
function queueLine(cx, p) {
  const q = p.queue
  if (!q) return ''
  const names = q.checkers.map((m) => nameIn(m)), can = p.team.filter((m) => m.alive !== false && !q.checkers.some((c) => c.id === m.id))
  const did = q.did.length ? `${q.did.map((d) => `${d.by ?? 'You'} asked ${d.made} to check too`).join(', ')}.` : q.needs ? (p.lead ? `${nameIn(p.lead)} has not seen to it for a day.` : 'Nobody is in charge to see to it.') : p.lead ? `${nameIn(p.lead)} was told.` : ''
  return html`<div class=${`poq${q.needs ? ' nd' : ''}`} role="status"><p><b>${n_(q.waits, 'ticket waits', 'tickets wait')} for a check</b>${q.needs ? html` ${chip('Needs you', 'need')}` : ''}</p><p class="sm">${names.length === 1 ? `${names[0]} checks alone` : `${names.join(', ')} check`}, since ${when(q.since)}. ${did}</p>${can.length ? pick({ value: '', label: 'Who else checks', options: [{ value: '', label: 'Who else checks' }, ...can.map((m) => ({ value: m.id, label: nameIn(m) }))], onchange: (v) => v && change(cx, (b) => patch(at(p), b), { body: { roles: { [v]: 'checker' } }, words: `${nameIn(can.find((m) => String(m.id) === String(v)))} checks too from now on, and takes a share of what waits.` }) }) : ''}</div>`
}
function panel(cx, p, x, w) {
  const open = !OVER.includes(p.state), all = here(p)
  if (x.kind === 'waits' && w.length) {
    // cards are for a few: what the team asks comes first, and past three the rest are lines that lead to their tickets
    const rest_ = together(cx, w) ? w.filter((y) => !(y.kind === 'result' && y.checked && y.step)) : w, l = [...rest_.filter((y) => y.kind !== 'yours'), ...rest_.filter((y) => y.kind === 'yours')], few = cx.state.allWaits ? l : l.slice(0, WAITS), rest = l.slice(few.length)
    return html`<div class="pow" role="group" aria-label="Waits for you">${few.map((y) => wants(cx, p, y))}${rest.length ? html`<section class="k-card pov" aria-label=${`${rest.length} more wait for you`}><div class="k-who"><h2>${rest.length} more wait for you</h2><span></span></div><ul class="k-rows">${rest.slice(0, ROWS).map((y) => { const s = y.step && p.steps.find((t) => t.id === y.step.id); return html`<li key=${`${y.kind}${y.id}`}>${s ? html`<span class="k-mono">${s.key}</span><a href=${boardTo(cx, p, s.id)}>${s.title}</a>` : html`<span>${y.question ?? y.text ?? 'Something of the project'}</span>`}<small>${y.kind === 'yours' ? 'Your turn' : `${nameIn(byId(y.creature) ?? { id: y.creature, name: null })} ${y.kind === 'stuck' ? 'is stuck' : y.kind === 'result' ? 'shows you' : 'asks'}`}</small></li>` })}</ul><div class="k-acts"><button type="button" class="btn sm" onclick=${() => cx.set({ allWaits: true })}>Show all ${l.length}</button></div></section>` : ''}</div>`
  }
  if (x.kind === 'waits') return w.length ? '' : card(PANELS.waits, html`<p class="pos">Nothing waits for you</p><p class="sm">${open ? 'What the team asks, and every result that needs your yes, stands here.' : 'The project is over.'}</p>`)
  if (x.kind === 'board') {
    const l = p.columns.map((c) => [c, inColumn(p, c).length]), n = all.length
    return card(PANELS.board, n ? html`<div class="pob" role="img" aria-label=${l.map(([c, k]) => `${c.name} ${k}`).join(', ')}>${l.filter(([, k]) => k).map(([c, k]) => html`<i class=${c.kind} style=${`flex:${k}`}></i>`)}</div><ul class="pol">${l.map(([c, k]) => html`<li><i class=${c.kind} aria-hidden="true"></i><span>${c.name}</span><b>${k}</b></li>`)}</ul>${closeDays(cx, p)}${yourMoney(cx, p)}` : html`<p class="sm">No tickets yet. Write the first one on the board.</p>`, { to: { href: boardTo(cx, p), name: 'Open the board' } })
  }
  if (x.kind === 'lately') { const l = (cx.data.log ?? []).slice(0, LATELY); return card(PANELS.lately, l.length ? html`<ol class="poh">${l.map((e) => { const s = p.steps.find((y) => y.n === e.step); return html`<li><small>${when(e.at)}</small><span>${happened(p, e)}${s ? html`: <a href=${boardTo(cx, p, s.id)}>${short(s.title, 60)}</a>` : ''}</span></li>` })}</ol>` : html`<p class="sm">Nothing happened yet. What the team does is told here.</p>`) }
  if (x.kind === 'team') return card(PANELS.team, p.team.length ? html`${queueLine(cx, p)}<ul class="pot">${p.team.map((m) => { const s = all.find((y) => y.who?.id === m.id && y.state === 'working') ?? all.find((y) => y.who?.id === m.id && ['asks', 'stuck', 'shown'].includes(y.state)) ?? all.find((y) => y.who?.id === m.id && y.state === 'ready'), role = p.lead?.id === m.id ? 'Leads' : ROLE[p.roles.find((r) => r.who.id === m.id)?.role] ?? ''
    return html`<li key=${m.id}>${face(m, 30, { awake: true })}<span><b>${nameIn(m)}</b>${role ? html` <small>${role}</small>` : ''}<span class="sm">${s ? html`${s.state === 'working' ? 'At ' : s.state === 'ready' ? 'Next: ' : s.state === 'asks' ? 'Asks you about ' : s.state === 'shown' ? 'Shows you ' : 'Stuck with '}<a href=${boardTo(cx, p, s.id)}>${short(s.title, 50)}</a>` : 'Has nothing right now'}</span></span></li>` })}</ul>` : html`<p class="sm">Nobody is in the team. You do its tickets yourself.</p>`)
  if (x.kind === 'runs') { const l = all.filter((s) => s.state === 'working'); return card(PANELS.runs, l.length ? html`<ul class="por">${l.map((s) => html`<li key=${s.id}>${who(s.who, 26)}<span><a href=${boardTo(cx, p, s.id)}>${s.title}</a><span class="sm">${s.progress?.of ? `${s.progress.done} of ${s.progress.of} done, ` : ''}${s.worked > 60_000 ? `${long(s.worked)} of work so far` : `since ${when(s.since)}`}</span></span></li>`)}</ul>` : html`<p class="sm">${p.state === 'paused' ? 'The project is on pause.' : open ? 'Nobody is at a ticket right now.' : 'The project is over.'}</p>`, { right: l.length && p.state === 'running' ? live(n_(l.length, 'ticket', 'tickets')) : '' }) }
  if (x.kind === 'tickets') { const c = x.column ? colOf(p, x.column) : null, l = c ? inColumn(p, c) : x.column ? [] : all.filter((s) => s.state !== 'done' && (x.who === null ? !s.who : String(s.who?.id) === String(x.who))); return card(panelName(p, x), rows(cx, p, l.slice(0, ROWS), x.column && !c ? 'This column is not on the board any more.' : 'None now.'), { right: l.length > ROWS ? html`<small class="sm">${ROWS} of ${l.length}</small>` : '', to: { href: boardTo(cx, p), name: 'Open the board' } }) }
  if (x.kind === 'bars') { const l = p.days[x.number] ?? [], sum = l.reduce((a, b) => a + b, 0), y = p.numbers.find((k) => k.id === x.number), was = y?.than; return card(panelName(p, x), sum ? html`${bars(l.map((v) => ({ value: v, state: v ? 'ok' : 'calm' })), { height: 56, label: `${x.number === 'came' ? 'Came in' : 'Done'} on each of the last 7 days: ${l.join(', ')}` })}<p class="sm">${n_(sum, 'ticket', 'tickets')} in 7 days${was === null || was === undefined ? '' : `, ${was} in the 7 days before`}. The last bar is today.</p>` : html`<p class="sm">${x.number === 'came' ? 'Nothing came in from outside in 7 days.' : 'No ticket was finished in 7 days.'} A bar for each day stands here once there is one.</p>`) }
  if (x.kind === 'note') return html`<section class="k-card pov pon" aria-label="Note"><div class="rch">${rich(x.text)}</div></section>`
  if (x.kind === 'extension') return fromExtension(cx, p, x)
  if (x.kind === 'money') return card(PANELS.money, p.money ? yourMoney(cx, p, true) : html`<p class="sm">What this project costs you of your own money stands here once a ticket says what it costs you.</p>`)
  if (x.kind === 'limits') { const u = useOf(p); return card(open ? PANELS.limits : 'What it used', html`<p class="sm">${u ? u.words : 'Nothing used yet'}</p>${open ? html`<div class="jmp">${purse(cx, p)}</div>` : ''}`) }
  if (x.kind === 'files') { const l = all.filter(something).slice(-5).reverse(); return card(PANELS.files, l.length ? html`<ul class="k-rows">${l.map((s) => html`<li key=${s.id}><span class="k-mono">${s.key}</span><a href=${boardTo(cx, p, s.id)}>${s.title}</a><small>${s.state === 'done' ? when(s.handedAt ?? s.since) : 'not finished'}</small></li>`)}</ul>` : html`<p class="sm">Nothing is made yet. Results and files of the tickets stand here.</p>`, l.length ? { right: html`<button type="button" class="btn xs" onclick=${() => look(cx, p)}>See all</button>` } : {}) }
  return ''
}

// ---- arranging
/** The keyboard's place after the page is drawn anew: on what `find` gives, so that it is not left on whatever stands there now. */
const put = (cx, find) => requestAnimationFrame(() => find(cx.el)?.focus())
const toBar = (cx) => put(cx, (el) => el.querySelector('.poa')), toArrange = (cx) => put(cx, (el) => el.querySelector('.poz .poar'))
/** A layout to arrange, with what it was when the arranging began: the home refuses to keep it over somebody else's change. */
const copyOf = (o) => { const c = () => ({ numbers: [...o.numbers], panels: o.panels.map((l) => l.map((x) => ({ ...x }))) }); return { ...c(), was: c() } }
const same = (a, b) => JSON.stringify([a.numbers, a.panels]) === JSON.stringify([b.numbers, b.panels])
const ONCE = ['waits', 'board', 'lately', 'team', 'runs', 'limits', 'files', 'money']
/** What can still be added: every panel once, and those of a column, of one of the team, of a number, and a note. */
function toAdd(cx, p, a) {
  const has = a.panels.flat(), k = (x) => JSON.stringify([x.kind, x.column ?? null, x.who ?? null, x.number ?? null, x.extension ?? null, x.part ?? null])
  const l = [...ONCE.map((kind) => ({ kind })), ...p.columns.map((c) => ({ kind: 'tickets', column: c.id })), ...p.team.map((m) => ({ kind: 'tickets', who: m.id })), { kind: 'tickets', who: null }, { kind: 'bars', number: 'done' }, { kind: 'bars', number: 'came' }, ...partsOf(cx, p)]
  return [...l.filter((x) => !has.some((y) => k(y) === k(x))), { kind: 'note', text: '' }]
}
function arranging(cx, p) {
  const a = cx.state.arr, draw = () => cx.draw(), free = [...Object.keys(NUMBERS), ...partsOf(cx, p).map((x) => `extension:${x.extension}:${x.part}`)].filter((id) => !a.numbers.includes(id))
  const swap = (l, i, j) => { if (j < 0 || j >= l.length) return; [l[i], l[j]] = [l[j], l[i]]; draw() }
  // by hand too, on a desk: a number among the numbers, a panel onto another (it comes before that one) or into a column (at its end)
  const st = cx.state, can = !isPhone(), clear = () => { st.dg = null; cx.el.querySelectorAll('.poa ~ * .ov').forEach((x) => x.classList.remove('ov')) }
  const grab = (what) => (can ? (e) => { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', what.name); st.dg = what } : null)
  const over = (kind) => (can ? (e, el) => { if (st.dg?.kind !== kind) return; e.preventDefault(); e.stopPropagation(); e.dataTransfer.dropEffect = 'move'; el.classList.add('ov') } : null)
  const out = can ? (e, el) => { if (!el.contains(e.relatedTarget)) el.classList.remove('ov') } : null
  const dropN = (j) => (can ? (e) => { const g = st.dg; if (g?.kind !== 'n') return; e.preventDefault(); clear(); if (g.i !== j) { const [x] = a.numbers.splice(g.i, 1); a.numbers.splice(j, 0, x) } draw() } : null)
  const dropP = (c, j) => (can ? (e) => { const g = st.dg; if (g?.kind !== 'p') return; e.preventDefault(); e.stopPropagation(); clear(); const from = a.panels[g.c], t = a.panels[c]; if (from !== t && t.length >= MAX_PANELS) return draw(); const [x] = from.splice(g.i, 1); t.splice(j === null ? t.length : from === t && g.i < j ? j - 1 : j, 0, x); draw() } : null)
  const to = (c, i, d) => { const t = a.panels[c + d]; if (!t || t.length >= MAX_PANELS) return; t.push(a.panels[c].splice(i, 1)[0]); draw() }
  // somebody else, on another device or one of the team, arranged it while this one was at it
  const moved = !!a.was && !same(a.was, p.overview)
  const keep = async () => { const body = { overview: { numbers: a.numbers, panels: a.panels.map((c) => c.filter((x) => x.kind !== 'note' || x.text.trim()).map((x) => (x.kind === 'note' ? { ...x, text: x.text.trim() } : x))) }, ...(a.was && !moved ? { overviewWas: a.was } : {}) }; if (await change(cx, (b) => patch(at(p), b), { body, words: 'The Overview is arranged.' })) { cx.set({ arr: null }); toArrange(cx) } }
  const back = async () => { if (await change(cx, (b) => patch(at(p), b), { body: { overview: null }, words: p.overview.all ? 'It is the layout of all your projects again.' : 'It is Evoflock’s layout again.' })) cx.set({ arr: null }) }
  // one layout for every project that has none of its own: this one's, without its notes and the tickets of one of its team
  const forAll = async (overview) => { if (await change(cx, (b) => patch(at(p), b), { body: { overview }, words: overview === 'all' ? 'Every project without a layout of its own shows this one now, without its notes and the tickets of one agent.' : 'Projects without a layout of their own show Evoflock’s again.' })) cx.set({ arr: null }) }
  // the keyboard stays with what was moved: on the same arrow, on the next one of that thing where this one is at its end, on the bar where it was taken away
  const stay = (name) => put(cx, (el) => { const l = [...el.querySelectorAll('.pot_ button')], x = l.find((y) => y.getAttribute('aria-label') === name); return !x ? el.querySelector('.poa') : !x.disabled ? x : [...x.parentElement.querySelectorAll('button')].find((y) => !y.disabled) })
  const b = (name, pic, go, off = false) => html`<button type="button" class="rnd" aria-label=${name} data-tip=${name} ?disabled=${off} onclick=${() => { go(); stay(name) }}>${typeof pic === 'string' ? icon(pic, 16) : pic}</button>`
  const left = html`<span class="flp">${icon('next', 16)}</span>`, up = html`<span class="trn">${icon('next', 16)}</span>`, down = html`<span class="trd">${icon('next', 16)}</span>`
  return html`<div class="poa k-card" role="group" tabindex="-1" aria-label="Arrange the Overview"><div><b>Arrange this page</b><p class="sm">Take numbers and panels away, add others, and put them where you want them${isPhone() ? '' : ', by the arrows or by dragging'}. Nothing changes before you keep it.</p></div><span class="gap"></span>${p.overview.own ? html`<button type="button" class="btn" onclick=${back}>${p.overview.all ? 'Back to the layout of all projects' : 'Back to Evoflock’s layout'}</button>` : ''}${p.overview.own || p.overview.all ? html`<button type="button" class="btn" ?disabled=${!same(a, p.overview)} data-tip=${same(a, p.overview) ? null : 'Keep your changes first'} onclick=${() => forAll(p.overview.own ? 'all' : 'all-off')}>${p.overview.own ? 'Use for all my projects' : 'Evoflock’s layout for all again'}</button>` : ''}<button type="button" class="btn qt" onclick=${() => { cx.set({ arr: null }); toArrange(cx) }}>Never mind</button><button type="button" class="btn pri" ?disabled=${same(a, p.overview)} onclick=${keep}>${moved ? 'Keep mine anyway' : 'Keep it'}</button>${moved ? html`<p class="poam" role="status">${chip('Changed meanwhile', 'need')}<span>This page was arranged somewhere else while you were at it. Keeping yours puts it in place of that.</span><button type="button" class="tx" onclick=${() => cx.set({ arr: null })}>Look at that one</button></p>` : ''}</div>
<div class="pon_ ed">${a.numbers.map((id, i) => html`<div key=${id} class="poe" draggable=${can ? 'true' : null} ondragstart=${grab({ kind: 'n', i, name: numName(p, id) })} ondragend=${can ? clear : null} ondragover=${over('n')} ondragleave=${out} ondrop=${dropN(i)}>${numberOf(cx, p, id)}<span class="pot_">${b(`${numName(p, id)}: to the left`, left, () => swap(a.numbers, i, i - 1), i === 0)}${b(`${numName(p, id)}: to the right`, 'next', () => swap(a.numbers, i, i + 1), i === a.numbers.length - 1)}${b(`${numName(p, id)}: take away`, 'close', () => { a.numbers.splice(i, 1); draw() })}</span></div>`)}${free.length && a.numbers.length < MAX_NUMBERS ? html`<div class="poe add">${pick({ value: '', label: 'Add a number', options: [{ value: '', label: 'Add a number' }, ...free.map((id) => ({ value: id, label: numName(p, id) }))], onchange: (v) => { if (v) { a.numbers.push(v); draw() } } })}</div>` : ''}</div>
<div class="poc ed">${a.panels.map((col, c) => { const l = toAdd(cx, p, a)
    return html`<div key=${c} class="pod" role="group" aria-label=${`Column ${c + 1} of 3`} ondragover=${over('p')} ondragleave=${out} ondrop=${dropP(c, null)}>${col.map((x, i) => html`<div class="pox" ondragover=${over('p')} ondragleave=${out} ondrop=${dropP(c, i)}><div class="pot_" draggable=${can ? 'true' : null} ondragstart=${grab({ kind: 'p', c, i, name: panelName(p, x) })} ondragend=${can ? clear : null}><b class="el">${panelName(p, x)}</b><span class="gap"></span>${b(`${panelName(p, x)}: one column to the left`, left, () => to(c, i, -1), c === 0)}${b(`${panelName(p, x)}: up`, up, () => swap(col, i, i - 1), i === 0)}${b(`${panelName(p, x)}: down`, down, () => swap(col, i, i + 1), i === col.length - 1)}${b(`${panelName(p, x)}: one column to the right`, 'next', () => to(c, i, 1), c === 2)}${b(`${panelName(p, x)}: take away`, 'close', () => { col.splice(i, 1); draw() })}</div>${x.kind === 'note' ? html`<label class="vh" for=${`pon${c}${i}`}>The words of the note</label><textarea id=${`pon${c}${i}`} class="fd" rows="3" maxlength="600" placeholder="What everybody should see here" value=${x.text} oninput=${(_e, t) => { x.text = t.value }}></textarea>` : ''}</div>`)}
${col.length < MAX_PANELS ? pick({ value: '', label: `Add a panel to column ${c + 1}`, options: [{ value: '', label: 'Add a panel' }, ...l.map((x, i) => ({ value: String(i), label: panelName(p, x) }))], onchange: (v) => { if (v !== '') { col.push({ ...l[Number(v)] }); draw() } } }) : ''}</div>` })}</div>`
}

// ---- an agent changed it
const seenKey = (p) => `overview-seen-${p.id}`
const seenAt = (p) => { try { return Number(localStorage.getItem(seenKey(p))) || 0 } catch { return 0 } }
function changedBy(cx, p) {
  const by = p.overview.by
  if (!by || by.at <= seenAt(p)) return ''
  const n = nameIn(by.who), keep = () => { try { localStorage.setItem(seenKey(p), String(by.at)) } catch { /* it stands until the page is left */ } cx.state.kept = by.at; cx.draw() }
  if (cx.state.kept === by.at) return ''
  return html`<section class="k-card poy" aria-label=${`${n} arranged this page`}>${whose({ sign: face(by.who, 22, { awake: true }), name: n, from: `arranged this page ${ago(by.at)}`, right: html`<span class="k-chip">New</span>` })}<div class="k-acts"><button type="button" class="btn pri xs" onclick=${keep}>Keep it</button>${p.overview.undo ? html`<button type="button" class="btn xs" onclick=${() => change(cx, (b) => patch(at(p), b), { body: { overview: 'undo' }, words: 'The page is as it was before.' })}>Undo</button>` : ''}${byId(by.who.id)?.alive ? html`<button type="button" class="btn xs" onclick=${() => cx.talkTo({ creature: by.who.id, about: `The Overview of ${short(p.name, 40)}` })}>Ask ${n} why</button>` : ''}${p.overview.asks ? '' : html`<button type="button" class="btn xs qt" onclick=${() => change(cx, (b) => patch(at(p), b), { body: { overviewAsks: true }, words: 'The team asks you before it arranges this page.' })}>Ask me first</button>`}</div></section>`
}
/** What one of the team would like this page to show, when its person wants to be asked first: what would differ, and the yes or no. */
/** What a team lost, in words. Also above the project's chat. */
export function lostWords(p) {
  const l = p.lost
  if (!l) return ''
  const same = l.lead && l.checker && l.lead === l.checker
  return [l.lead ? `${l.lead} was in charge and is gone: ${p.lead ? `${nameIn(p.lead)} is in charge now` : 'its tickets are yours now'}` : '', l.checker ? `${same ? 'It' : l.checker} was the one who checked${same ? '' : ' and is gone'}: work goes on without a check` : ''].filter(Boolean).join('. ')
}
/** Said once, with a way to name somebody else. It stops nothing. */
function lostNote(cx, p) {
  const l = p.lost
  if (!l || OVER.includes(p.state)) return ''
  const put = (body, words) => change(cx, (b) => patch(at(p), b), { body, words })
  const can = p.team.filter((m) => m.alive !== false)
  return html`<section class="k-card poy" aria-label="Who the team lost"><p><b>${lostWords(p)}.</b></p><div class="k-acts">${l.lead ? leads(cx, p) : ''}${l.checker && can.length ? pick({ value: '', label: 'Who checks', options: [{ value: '', label: 'Nobody checks' }, ...can.map((m) => ({ value: m.id, label: nameIn(m) }))], onchange: (v) => v && put({ roles: { [v]: 'checker' } }, `${nameIn(can.find((m) => String(m.id) === String(v)))} checks from now on.`) }) : ''}<button type="button" class="btn xs" onclick=${() => put({ lost: null }, 'It stays as it is.')}>Leave it so</button></div></section>`
}
/** Back after some hours: one card says what happened since its person last looked, in place of a line for each thing. */
function sinceCard(cx, p) {
  const v = p.since
  if (!v || OVER.includes(p.state)) return ''
  const all = here(p), by = (ids) => ids.map((id) => all.find((s) => s.id === id)).filter(Boolean)
  const done = by(v.done), un = by(v.unchecked), stuck = by(v.stuck), back = by(v.sentBack), l = p.lost, want = stuck.filter((s) => s.up).length + (l ? 1 : 0)
  const put = (body, words) => change(cx, (b) => patch(at(p), b), { body, words })
  const key = (s) => html`<a href=${boardTo(cx, p, s.id)} aria-label=${`${s.key}, ${s.title}`}>${s.key}</a>`, keys = (list) => html`${list.slice(0, 8).map((s, i) => html`${i ? ', ' : ''}${key(s)}`)}${list.length > 8 ? `, and ${list.length - 8} more` : ''}`
  const row = (pic, tone, head, under, right = '') => html`<li><i class=${tone} aria-hidden="true">${icon(pic, 14)}</i><span><b>${head}</b><small>${under}</small></span>${right}</li>`
  const can = p.team.filter((m) => m.alive !== false), gone = l ? [l.lead, l.checker].filter((x, i, a) => x && a.indexOf(x) === i).join(' and ') : ''
  const title = [done.length ? `${n_(done.length, 'ticket', 'tickets')} done` : '', want ? `${n_(want, 'thing wants', 'things want')} you` : ''].filter(Boolean).join(', ') || (back.length ? `${n_(back.length, 'ticket', 'tickets')} sent back` : 'Nothing was finished')
  const total = all.length, now = v.doneThen + done.length
  return html`<section class="k-card pov pos" aria-label="Since you last looked">${whose({ sign: html`<span class="pos-i" aria-hidden="true">${icon('day', 16)}</span>`, name: 'Since you last looked', from: when(v.from), head: 2 })}
<p class="pos-t">${title}</p><p class="sm">${v.doneThen} of ${total} were done then, ${now} are now</p>
${total <= 40 ? segs(all.map((s) => (s.state === 'done' ? 'ok' : s.state === 'stuck' ? 'nd' : s.state === 'working' ? 'go' : '')), `${now} of ${total} tickets done${stuck.length ? `, ${stuck.length} stuck` : ''}`) : ''}
<ul>${done.length ? row('check', 'ok', `${n_(done.length, 'ticket', 'tickets')} done`, keys(done)) : ''}
${un.length ? row('eye', 'nd', `${un.length === done.length ? (un.length === 1 ? 'Nobody else checked it' : 'Nobody else checked them') : `${un.length} of them nobody else checked`}`, html`${keys(un)}: built by the only one in the team who checks`) : ''}
${stuck.map((s) => row('pause', 'nd', `${s.who ? nameIn(s.who) : 'Somebody'} is stuck since ${when(s.since)}`, html`${key(s)} ${short(s.title, 50)}${s.said ? html`: <span class="cpy">“${short(s.said, 90)}”</span>` : ''}`))}
${back.length ? row('undo', '', `${n_(back.length, 'ticket was', 'tickets were')} sent back`, html`${keys(back)}, to be done again`) : ''}
${l ? row('smile', 'nd', `${gone} ${l.lead && l.checker && l.lead !== l.checker ? 'are' : 'is'} gone`, lostWords(p), html`<span class="pos-p">${l.lead ? leads(cx, p) : ''}${l.checker && can.length ? pick({ value: '', label: 'Who checks', options: [{ value: '', label: 'Nobody checks' }, ...can.map((m) => ({ value: m.id, label: nameIn(m) }))], onchange: (x) => x && put({ roles: { [x]: 'checker' } }, `${nameIn(can.find((m) => String(m.id) === String(x)))} checks from now on.`) }) : ''}</span>`) : ''}</ul>
<div class="k-acts"><button type="button" class="btn pri xs" onclick=${() => change(cx, (b) => post(at(p, '/looked'), b), { words: 'Seen. What happens from now on is told here next time.' })}>Seen</button><span></span><a class="k-out" href=${boardTo(cx, p)}>The board ${icon('next', 14)}</a></div></section>`
}
/** Results that somebody other than their builder checked, and nothing of which goes outside: from two on they get one yes. */
const CHECKED_SHOWN = 4
const checkedOf = (w) => w.filter((y) => y.kind === 'result' && y.checked && y.step)
const together = (cx, w) => !cx.state.allWaits && checkedOf(w).length > 1
function checkedCard(cx, p, w) {
  if (OVER.includes(p.state)) return ''
  const res = w.filter((y) => y.kind === 'result'), l = checkedOf(w), apart = res.length - l.length
  const put = (body, words) => change(cx, (b) => patch(at(p), b), { body, words })
  const ask = html`<button type="button" class="btn xs" onclick=${() => put({ checkedOk: false }, 'You are asked about each result again.')}>Ask me again</button>`
  // switched on, it says so where the results used to wait, as long as the team has somebody who checks
  if (p.checkedOk && l.length < 2) return p.roles.some((r) => r.role === 'checker') ? html`<section class="k-card pov pos pock" aria-label="Checked by the team">${whose({ sign: html`<span class="pos-i" aria-hidden="true">${icon('check', 16)}</span>`, name: 'Checked by the team', from: 'this project', right: chip('On', 'on'), head: 2 })}<p class="k-says"><span>A ticket that somebody else checked is done without your yes. What nobody else checked, and what goes outside, still waits for you.</span>${ask}</p></section>` : ''
  if (!together(cx, w)) return ''
  const all = here(p), rows = cx.state.allChecked ? l : l.slice(0, CHECKED_SHOWN)
  const yes = () => change(cx, (b) => post(at(p, '/yes-all'), b), { body: { steps: l.map((y) => y.step.id) }, words: `Yes to ${n_(l.length, 'result', 'results')}. They are done.` })
  return html`<section class="k-card pov pos pock" aria-label="Checked by the team">${whose({ sign: html`<span class="pos-i" aria-hidden="true">${icon('check', 16)}</span>`, name: 'Checked by the team', from: `${res.length} wait`, right: chip('Needs you', 'need'), head: 2 })}
<p class="pos-t">${l.length} were checked by somebody else</p><p class="sm">of ${n_(res.length, 'result', 'results')} that ${res.length === 1 ? 'waits' : 'wait'} for your yes</p>
${res.length <= 40 ? segs(res.map((y) => (y.checked ? 'ok' : 'nd')), `${l.length} of ${res.length} results were checked by somebody else`) : ''}
<ul>${rows.map((y) => { const t = all.find((x) => x.id === y.step.id); return html`<li key=${y.id}><span class="pock-r"><a class="k-mono" href=${boardTo(cx, p, y.step.id)} aria-label=${`${t?.key ?? ''}, ${y.step.title}`}>${t?.key ?? `#${y.step.n}`}</a><span>${y.step.title}</span></span><small>${y.checked} checked</small></li>` })}</ul>
${l.length > rows.length ? html`<button type="button" class="tx" onclick=${() => cx.set({ allChecked: true })}>${l.length - rows.length} more</button>` : ''}
${apart ? html`<p class="sm">${n_(apart, 'other waits', 'others wait')} apart, each with its own yes: nobody else checked ${apart === 1 ? 'it' : 'them'}, or ${apart === 1 ? 'it goes' : 'they go'} outside.</p>` : ''}
${p.checkedOk ? '' : html`<p class="k-says"><span>Let a ticket be done once somebody else checked it? You would still be asked about what nobody checked and what goes outside.</span><button type="button" class="btn xs" onclick=${() => put({ checkedOk: true }, 'From now on what somebody else checked is done without your yes.')}>Let it be done</button></p>`}
<div class="k-acts"><button type="button" class="btn pri xs" onclick=${yes}>Yes to these ${l.length}</button><button type="button" class="btn xs" onclick=${() => cx.set({ allWaits: true })}>One by one</button>${p.checkedOk ? ask : ''}</div></section>`
}
function wanted(cx, p) {
  const w = p.overview.wants
  if (!w) return ''
  const n = nameIn(w.who), names = (l, of) => l.map((x) => of[x.kind ?? x] ?? '').filter(Boolean), now = names(p.overview.numbers, NUMBERS), then = names(w.numbers, NUMBERS), pn = names(p.overview.panels.flat(), PANELS), pt = names(w.panels.flat(), PANELS)
  const more = (a, b) => b.filter((x) => !a.includes(x)), list = (l) => l.map((x) => `“${x}”`).join(', ')
  const says = [more(now, then).length || more(pn, pt).length ? `It adds ${list([...more(now, then), ...more(pn, pt)])}` : '', more(then, now).length || more(pt, pn).length ? `${more(now, then).length || more(pn, pt).length ? 'takes away' : 'It takes away'} ${list([...more(then, now), ...more(pt, pn)])}` : ''].filter(Boolean).join(', and ') || 'The same numbers and panels, in another order or with other choices'
  const put = (overview, words) => change(cx, (b) => patch(at(p), b), { body: { overview }, words })
  return html`<section class="k-card poy" aria-label=${`${n} suggests another Overview`}>${whose({ sign: face(w.who, 22, { awake: true }), name: n, from: `would arrange this page differently, ${ago(w.at)}`, right: chip('Asks you', 'need') })}<p class="sm">${says}.</p><div class="k-acts"><button type="button" class="btn pri xs" onclick=${() => put('take', `The page is as ${n} suggested. “Undo” brings it back.`)}>Take it</button><button type="button" class="btn xs" onclick=${() => put('no', 'The page stays as it is.')}>No, keep mine</button>${byId(w.who.id)?.alive ? html`<button type="button" class="btn xs" onclick=${() => cx.talkTo({ creature: w.who.id, about: `The Overview of ${short(p.name, 40)}` })}>Ask ${n} why</button>` : ''}<button type="button" class="btn xs qt" onclick=${() => change(cx, (b) => patch(at(p), b), { body: { overviewAsks: false }, words: 'The team arranges this page without asking. You see each change, and can undo it.' })}>Don’t ask me</button></div></section>`
}

/** The Overview of one project. `w`: what of it waits for its person. */
export function overview(cx, p, w) {
  const o = p.overview, open = !OVER.includes(p.state), lead = p.lead ? `${nameIn(p.lead)} is in charge` : 'You are in charge'
  const line = p.state === 'done' ? `Done since ${when(p.endedAt)}` : p.state === 'ended' ? `You ended it ${when(p.endedAt)}` : p.state === 'paused' ? `${p.why === 'money' ? 'On pause, what it may use is used up' : 'On pause'}. ${lead}` : lead
  const head = html`<div class="poz"><h1 class="vh">${p.name}</h1><p class="sm">${line}, ${p.done} of ${n_(p.of, 'ticket', 'tickets')} done</p><span class="gap"></span>${cx.state.arr ? '' : html`${open ? pauses(cx, p, 'btn') : ''}<a class="btn" href=${cx.href('projects', { sub: [p.id, 'plan'] })}>Plan and settings</a><button type="button" class="btn poar" onclick=${() => { cx.set({ arr: copyOf(o) }); toBar(cx) }}>${icon('sliders', 16)}Arrange</button>`}</div>`
  if (cx.state.arr) return html`${head}${arranging(cx, p)}`
  const none = !o.numbers.length && !o.panels.flat().length
  return html`${head}${p.since ? sinceCard(cx, p) : lostNote(cx, p)}${checkedCard(cx, p, w)}${wanted(cx, p)}${changedBy(cx, p)}${o.numbers.length ? html`<div class="pon_ k-card">${o.numbers.map((id) => numberOf(cx, p, id))}</div>` : ''}
${none ? html`<div class="none"><h2>Nothing is on this page</h2><p>Put numbers and panels on it, or take the layout Evoflock brings.</p><button type="button" class="btn pri" onclick=${() => { cx.set({ arr: copyOf(o) }); toBar(cx) }}>Arrange</button></div>` : html`<div class="poc">${o.panels.map((col, c) => html`<div key=${c} class="pod">${col.map((x) => panel(cx, p, x, w))}</div>`)}</div>`}${open ? strip(cx, p) : ''}`
}
