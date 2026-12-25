// The helpers, inside Access (#/access/helpers): who looks after whom and what each may do in five parts, making one or setting
// each thing apart (#/access/helpers/new, #/access/helpers/<id>/all), and what they asked and did (#/access/log).
import { del, get, patch, post } from '../lib/api.js'
import { creature } from '../lib/creature.js'
import { byId, house, living, nameOf, refresh } from '../lib/house.js'
import { empty } from '../lib/parts.js'
import { clock, dayKey, date, weekday } from '../lib/time.js'
import { ask, did, icon, isPhone, pick } from '../lib/ui.js'
import { html } from '../lib/view.js'
import { asked, waitingFor } from './roles-asks.js'
import { cap, count, holderFace, listed, youFace } from './team-parts.js'
import { FIVE, GIVES, more, NEVER, PARTS, sentence, TOOLS } from './roles-words.js'

const same = (a, b) => String(a) === String(b)
const face = (o) => byId(o.id) ?? { id: o.id, name: o.name, alive: false }
const to = (cx, ...sub) => cx.href('access', { sub: ['helpers', ...sub] })
/** Whom a helper looks after, as they are now. Null: only those it made itself, which the page is not told one by one. */
const looksAfter = (d, r) => (r.over.made && !r.over.all ? null : living().filter((c) => !same(c.id, r.who.id) && !c.host && (r.over.all || r.over.creatures.some((x) => same(x.id, c.id)) || d.groups.some((g) => r.over.groups.includes(g.id) && g.members.some((m) => same(m.id, c.id))))))
const groupsOf = (d, r) => d.groups.filter((g) => r.over.groups.includes(g.id))
/** "everyone", "Writers", "Moss and Pip" */
function overWords(d, r) {
  if (r.over.all) return 'everyone'
  const names = [...groupsOf(d, r).map((g) => g.name), ...r.over.creatures.map((x) => nameOf(face(x))), ...(r.over.made ? ['those it made'] : [])]
  return names.length > 3 ? `${names.slice(0, 2).join(', ')} and ${names.length - 2} more` : listed(names) || 'nobody who lives here now'
}

// ---- what it may do, in five parts
const MODES = [['alone', 'Yes', 'yes', 'check'], ['asks', 'Asks', 'ask', 'ask'], ['no', 'No', 'no', 'close']]
/** How many tools of a part are at each mode. Seeing how they are can't wait for a yes, so it counts with the rest of its part. */
function counts(tools, list) {
  const n = { alone: 0, asks: 0, no: 0 }, rest = list.filter((t) => t !== 'how')
  for (const t of rest) n[tools[t]]++
  if (list.includes('how')) { const m = tools.how; n[m === 'alone' && n.asks === rest.length ? 'asks' : m]++ }
  return n
}
/** A part set as a whole. */
const partAs = (list, m) => Object.fromEntries(list.map((t) => [t, t === 'how' && m === 'asks' ? 'alone' : m]))
/** What it may give when nothing was said: a part that gives something needs an amount. */
const mostFor = (tools, most) => (GIVES.some((t) => tools[t] !== 'no') && !most.percent && !most.dollars ? { percent: 20, dollars: 2 } : most)
const five = (tools, set) => html`<div class="hpt">${FIVE.map(([key, name, line, list]) => {
  const n = counts(tools, list), mixed = Object.values(n).filter(Boolean).length > 1
  return html`<div class="hpl" key=${key}><div><b>${name}</b><p class="sm">${mixed ? `Set apart: ${[n.alone && `${n.alone} yes`, n.asks && `${n.asks} ask`, n.no && `${n.no} no`].filter(Boolean).join(', ')}` : line}</p></div><div class="hpm" role="group" aria-label=${name}>${MODES.map(([m, word, cls, pic]) => html`<button type="button" class=${`${cls}${n[m] ? (mixed ? ' some' : ' on') : ''}`} aria-pressed=${String(n[m] === list.length)} onclick=${() => set(partAs(list, m))}>${icon(pic, 16, 2.4)}${word}</button>`)}</div></div>`
})}</div>`

// ---- all of them, and the one that is chosen
async function change(cx, r, set) {
  const back = { over: { all: r.over.all, made: r.over.made === true, creatures: r.over.creatures.map((x) => x.id), groups: r.over.groups }, tools: r.tools, most: r.most }
  const again = Object.fromEntries(Object.keys(set).map((k) => [k, back[k]]))
  if (await did(() => patch(`/roles/${r.id}`, set), 'Saved.', { undo: async () => { await patch(`/roles/${r.id}`, again); await cx.reload() } })) await cx.reload()
}
function state(d, r) {
  if (r.holder === 'gone') return ['Its life is over', true]
  if (r.holder === 'coming') return ['Is being born', false]
  if (r.waits) return [`${r.waits} ${r.waits === 1 ? 'waits' : 'wait'} for you`, true]
  return d.stopped ? ['Stopped', true] : [r.today ? `${r.today} today` : 'Nothing today', false]
}
function card(cx, d, r, cur) {
  const l = looksAfter(d, r) ?? [], [word, warn] = state(d, r), who = nameOf(face(r.who)), shown = isPhone() ? 5 : 6
  return html`<a class="hpc" key=${r.id} href=${to(cx, r.id)} aria-current=${r === cur ? 'true' : null}>${holderFace(face(r.who), 58)}<span class="hpw"><b class="el">${r.name}</b><span class="sm">${who === r.name ? 'Looks' : `${who} looks`} after ${overWords(d, r)}</span>${l.length ? html`<span class="hpf" aria-hidden="true">${l.slice(0, shown).map((c) => creature(c, 28))}${l.length > shown ? html`<span class="sm">+${l.length - shown}</span>` : ''}</span>` : ''}</span><span class=${`hps${warn ? ' w' : ''}`}>${word}</span></a>`
}
function chosen(cx, d, r) {
  const who = nameOf(face(r.who)), one = groupsOf(d, r), own = r.over.creatures.length || one.length + (r.over.made ? 1 : 0) > 1, is = (k) => (k === 'all' ? r.over.all : !r.over.all && !own && (k === 'made' ? r.over.made === true : r.over.groups[0] === k))
  const over = (o) => change(cx, r, { over: { all: false, creatures: [], groups: [], ...o } }), chip = (k, name, o) => html`<button type="button" key=${k} aria-pressed=${String(is(k))} onclick=${() => is(k) || over(o)}>${name}</button>`
  return html`<section class="hpd" aria-label=${r.name}><div><h2>${r.name}</h2>${who === r.name ? '' : html`<p class="sm">${who} does it</p>`}${r.job ? html`<p class="sf">“${r.job}”</p>` : ''}</div>
${r.holder === 'gone' ? html`<p class="rwn">${icon('warn', 20)}<span>Its life is over. <a href=${to(cx, r.id, 'all')}>Choose who does this now</a></span></p>` : ''}
<div><h3 class="lab">Looks after</h3><div class="hpo" role="group" aria-label="Looks after">${chip('all', 'Everyone', { all: true })}${d.groups.map((g) => chip(g.id, g.name, { groups: [g.id] }))}${chip('made', 'Only those it made', { made: true })}${own && !r.over.all ? html`<a href=${to(cx, r.id, 'all')} aria-current="true">${cap(overWords(d, r))}</a>` : ''}</div></div>
<div><h3 class="lab">May do with them</h3>${five(r.tools, (set) => change(cx, r, { tools: set, most: mostFor({ ...r.tools, ...set }, r.most) }))}</div>
${r.tools.end === 'alone' ? html`<p class="rwn" role="note">${icon('warn', 20)}<span>${who} can end a life without asking you.</span></p>` : ''}
<div class="tg"><a class="btn" href=${to(cx, r.id, 'all')}>Set each thing apart</a><a class="btn" href=${cx.href('access', { sub: 'log' })}>What it did</a>${r.holder === 'here' ? html`<button type="button" class="btn" onclick=${() => cx.talkTo({ creature: r.who.id })}>Write to it</button>` : ''}</div></section>`
}
/** Those whom the grid lets do something for others, without being a helper. */
function byGrid(cx, d) {
  const l = (cx.data.grid?.rows ?? []).filter((x) => x.creature && x.cells.agents.level !== 'no' && !d.roles.some((r) => same(r.who.id, x.creature.id)))
  return l.length ? html`<p class="sm">${l.length > 4 ? `${l.length} more agents have` : `${listed(l.map((x) => nameOf(face(x.creature))))} ${l.length === 1 ? 'has' : 'have'}`} a say over others too. That is set in <a href=${cx.href('access')}>Who may do what</a>.</p>` : ''
}
const NOTE = 'You are above every helper. None can see a password, change its own rights or make another one a helper.'
export function helpers(cx) {
  const d = cx.data.roles, id = cx.sub[1], cur = d.roles.find((r) => r.id === id), phone = isPhone()
  if (id && !cur) return empty('This helper is gone', 'It may have been removed.', html`<a class="btn pri" href=${to(cx)}>See the helpers</a>`)
  if (!d.roles.length) return html`<section class="hpn"><h2 class="h2">Nobody is a helper yet</h2><p>A helper sees how the others are, wakes one that is needed and frees one that is stuck, while you are away. You say what it may do alone and what it has to ask.</p>${living().length ? html`<a class="btn pri" href=${to(cx, 'new')}>${icon('plus')}Make a helper</a>` : ''}${byGrid(cx, d)}</section>`
  const one = d.roles.length === 1, open = cur ?? (phone && !one ? null : d.roles[0])
  const list = html`<div class="hpa">${d.roles.map((r) => card(cx, d, r, open))}<p class="sm">${NOTE}</p>${byGrid(cx, d)}</div>`
  // on a phone the chosen one takes the place of the list
  if (phone && cur && !one) return html`<a class="tx" href=${to(cx)}>${icon('back', 16, 2)}All helpers</a>${chosen(cx, d, cur)}`
  return html`<div class="hp2">${list}${open ? chosen(cx, d, open) : ''}</div>`
}
/** The buttons over the helpers. */
export function helperButtons(cx) {
  const d = cx.data.roles
  if (!d?.roles.length) return ''
  const stop = () => did(() => post('/roles/stop', { stop: !d.stopped }), d.stopped ? 'They go on.' : 'All helpers are stopped.').then((ok) => ok && cx.reload())
  return html`${d.stopped ? html`<span role="status" class="hpx">All helpers are stopped. The agents live on.</span>` : ''}<button type="button" class="btn" onclick=${stop}>${d.stopped ? 'Let them go on' : html`${icon('pause')}Stop all helpers`}</button><a class="btn pri" href=${to(cx, 'new')}>${icon('plus')}New helper</a>`
}

// ---- one is made or changed
const DOLLARS = [[0, 'nothing'], [2, 'at most $2'], [5, 'at most $5']], PERCENT = [0, 10, 20, 50]
function formOf(cx, r) {
  const d = cx.data.roles, key = r?.id ?? 'new'
  if (cx.state.form?.key === key) return cx.state.form
  const f = r ? { name: r.name, job: r.job, who: String(r.who.id), all: r.over.all, made: r.over.made === true, on: new Set(r.over.creatures.map((x) => String(x.id))), groups: new Set(r.over.groups), tools: { ...r.tools }, most: { ...r.most }, each: true }
    : { ...(d.roles.some((x) => x.name === d.housekeeper.name) ? { name: '', job: '' } : { name: d.housekeeper.name, job: d.housekeeper.job }), who: byId(cx.sub[2])?.alive ? String(cx.sub[2]) : 'new', all: !d.roles.some((x) => x.over.all), made: false, on: new Set(), groups: new Set(), tools: { ...d.housekeeper.tools }, most: { ...d.housekeeper.most }, each: false }
  return (cx.state.form = { key, ...f })
}
async function save(cx, r, f) {
  const who = f.who === 'new' ? 'new' : cx.data.roles.creatures.find((c) => same(c.id, f.who))?.id, here = living()
  const body = { name: f.name.trim(), job: f.job.trim(), over: { all: f.all, made: !f.all && f.made, creatures: f.all ? [] : here.filter((c) => f.on.has(String(c.id)) && !same(c.id, f.who)).map((c) => c.id), groups: f.all ? [] : [...f.groups] }, tools: f.tools, most: f.most }
  cx.set({ busy: true })
  const ok = await did(() => (r ? patch(`/roles/${r.id}`, { ...body, ...(same(r.who.id, f.who) ? {} : { who }) }) : post('/roles', { ...body, who })), who === 'new' ? 'Saved. Your helper is being born, which takes a few minutes.' : 'Saved. It starts at its next wake.')
  cx.state.busy = false
  if (!ok) return cx.draw()
  cx.state.form = null
  await cx.reload()
  void refresh()
  cx.go('access', { sub: ['helpers', r?.id ?? ok.id] })
}
async function remove(cx, r) {
  if (!await ask({ title: `Remove the helper ${r.name}?`, text: `${nameOf(face(r.who))} lives on, and forgets that these tools exist. What it did stays under What they did.`, yes: 'Remove it', no: 'Keep it', red: true })) return
  if (await did(() => del(`/roles/${r.id}`), 'It is no helper any more.')) { cx.state.form = null; await cx.reload(); cx.go('access', { sub: 'helpers' }) }
}
export function editHelper(cx) {
  const d = cx.data.roles, isNew = cx.sub[1] === 'new', r = d.roles.find((x) => x.id === cx.sub[1])
  if (!isNew && !r) return helpers(cx)
  const f = formOf(cx, r), set = (o) => { Object.assign(f, o); cx.draw() }, busy = new Set(d.roles.filter((x) => x !== r && x.holder !== 'gone').map((x) => String(x.who.id)))
  const can = living().filter((c) => !c.host && c.mode !== 'alone' && !busy.has(String(c.id))), here = living().filter((c) => !c.host && !same(c.id, f.who)), n = (m) => Object.values(f.tools).filter((x) => x === m).length
  if (isNew && f.who !== 'new' && !can.some((c) => same(c.id, f.who))) f.who = 'new'
  const after = f.all ? here : here.filter((c) => f.on.has(String(c.id)) || d.groups.some((g) => f.groups.has(g.id) && g.members.some((m) => same(m.id, c.id)))), who = byId(f.who), some = f.all || f.made || f.groups.size || after.length
  const pre = [['watch', 'Only watch'], ['help', 'Help out'], ['all', 'Run the house']].filter(([k]) => d.presets[k]), is = (p) => Object.keys(TOOLS).every((t) => f.tools[t] === p[t])
  const box = (on, change, inside) => html`<label><input type="checkbox" ?checked=${on} onchange=${(_e, b) => change(b.checked)}>${inside}</label>`, flip = (s, k) => (v) => { if (v) s.add(k); else s.delete(k); cx.draw() }
  const tool = (t) => html`<div class="rw"><span>${TOOLS[t]}${d.cannot?.includes(t) ? html`<span class="sm">, not possible on this machine</span>` : ''}</span><div class="tri" role="group" aria-label=${TOOLS[t]}>${[['alone', 'Yes', 'y'], ['asks', 'Asks', 'q'], ['no', 'No', '']].filter(([m]) => t !== 'how' || m !== 'asks').map(([m, w, k]) => html`<button type="button" class=${k} aria-pressed=${String(f.tools[t] === m)} onclick=${() => set({ tools: { ...f.tools, [t]: m } })}>${w}</button>`)}</div></div>`
  const dollars = DOLLARS.some(([v]) => v === f.most.dollars) ? DOLLARS : [...DOLLARS, [f.most.dollars, `at most $${f.most.dollars}`]].sort((a, b) => a[0] - b[0]), percent = [...new Set([...PERCENT, f.most.percent])].sort((a, b) => a - b)
  return html`<form class="hpe" onsubmit=${(e) => { e.preventDefault(); void save(cx, r, f) }}><h2 class="h2">${isNew ? 'New helper' : r.name}</h2>
<div class="ref"><div><label class="l" for="rn">Name of the helper</label><input id="rn" class="fd" autocomplete="off" maxlength="60" value=${f.name} oninput=${(_e, i) => set({ name: i.value })} style="font-weight:600"></div><div><label class="l" for="rb">Who does it</label>${pick({ id: 'rb', label: 'Who does it', value: f.who, options: [...(isNew ? [{ value: 'new', label: 'Someone new, made for it' }] : []), ...can.map((c) => ({ value: String(c.id), label: nameOf(c) })), ...(r && !can.some((c) => same(c.id, f.who)) ? [{ value: f.who, label: `${nameOf(face(r.who))}, not here` }] : [])], onchange: (v) => set({ who: v }) })}</div>
<div class="w"><label class="l" for="rj">What it is there for</label><textarea id="rj" class="fd" maxlength="1000" value=${f.job} oninput=${(_e, i) => set({ job: i.value })}>${f.job}</textarea></div>
<fieldset><legend>Looks after</legend><div class="rwo">${box(f.all, (v) => set({ all: v }), 'Everyone, also those who come later')}${f.all ? '' : html`${box(f.made, (v) => set({ made: v }), 'Those it made itself')}${d.groups.map((g) => box(f.groups.has(g.id), flip(f.groups, g.id), html`${icon('people', 22)}${g.name}`))}${here.map((c) => box(f.on.has(String(c.id)), flip(f.on, String(c.id)), html`${creature(c, 26)}${nameOf(c)}`))}`}</div></fieldset></div>
${who && after.length ? html`<p class="rwn">${icon('eye', 20)}<span>${`${nameOf(who)} will learn that ${after.length > 6 ? `all ${after.length} others` : listed(after.map(nameOf))} ${after.length > 1 ? 'exist' : 'exists'}.`}</span></p>` : ''}
<div><h3 class="lab">May do with them</h3><div class="sg hpr" role="group" aria-label="Start from">${pre.map(([k, w]) => html`<button type="button" class="ch" aria-pressed=${String(is(d.presets[k]))} onclick=${() => set({ tools: { ...d.presets[k] } })}>${w}</button>`)}</div>${five(f.tools, (x) => set({ tools: { ...f.tools, ...x }, most: mostFor({ ...f.tools, ...x }, f.most) }))}</div>
<button type="button" class="btn hpq" aria-expanded=${String(f.each)} onclick=${() => set({ each: !f.each })}>${f.each ? 'Hide the single things' : 'Set each thing apart'}</button>
${f.each ? html`<p class="sm" role="status"><b style="color:var(--ok)">${n('alone')} yes</b>, <b style="color:var(--warn)">${n('asks')} after asking</b>, ${n('no')} not at all</p><div class="rto">${PARTS.map((col) => html`<div>${col.map(([name, l]) => html`<h3 class="lab">${name}</h3>${l.map(tool)}`)}</div>`)}</div>` : ''}
${GIVES.every((t) => f.tools[t] === 'no') ? '' : html`<div class="rmo"><div><span>What it gives may cost a day</span>${pick({ label: 'What it gives may cost a day', value: f.most.dollars, options: dollars.map(([value, label]) => ({ value, label })), onchange: (v) => set({ most: { ...f.most, dollars: Number(v) } }) })}</div><div><span>More for each one</span>${pick({ label: 'More for each one', value: f.most.percent, options: percent.map((v) => ({ value: v, label: v ? `at most ${v}% more` : 'nothing' })), onchange: (v) => set({ most: { ...f.most, percent: Number(v) } }) })}</div></div>`}
<div class="tg"><button type="submit" class="btn pri" ?disabled=${cx.state.busy || !f.name.trim() || !some}>Save this helper</button><a class="btn" href=${r ? to(cx, r.id) : to(cx)} onclick=${() => { cx.state.form = null }}>Not now</a>${r ? html`<button type="button" class="tx" style="color:var(--danger)" onclick=${() => remove(cx, r)}>Remove this helper</button>` : ''}${some ? '' : html`<span class="sm" role="status">Choose whom it looks after.</span>`}</div><p class="sm">${NEVER}</p></form>`
}

// ---- what they asked and did
const dayName = (ms) => { const k = dayKey(ms), n = Date.now(); return k === dayKey(n) ? 'Today' : k === dayKey(n - 86_400_000) ? 'Yesterday' : `${weekday(ms)}, ${date(ms)}` }
export function helperLog(cx) {
  const l = cx.data.log, today = l.filter((a) => a.state !== 'waiting' && dayKey(a.at) === dayKey(Date.now())).length, asks = waitingFor(house.needs).filter((w) => w.from === 'role'), yes = asks.length
  const cur = l.find((a) => a.id === cx.state.act) ?? (isPhone() ? null : l[0]), one = (a) => (a.by ? face(a.by) : null), by = (a) => (a.role ? a.role.name : 'You'), pic = (a, w) => (one(a) ? holderFace(one(a), w) : youFace(w))
  const undo = () => did(() => post(`/roles/log/${cur.id}/undo`), 'Taken back.').then((ok) => ok && Promise.all([refresh(), cx.reload()]))
  const older = async () => { const r = await did(() => get(`/roles/log?before=${l.at(-1).id}`)); if (r) { cx.state.older = [...(cx.state.older ?? []), ...r.log]; cx.state.end = !r.log.length; void cx.reload() } }
  const detail = cur ? html`<div class="rle"><div style="margin-bottom:12px">${pic(cur, 54)}</div><p class="sm">${by(cur)}, ${clock(cur.at)}</p><h2>${sentence(cur)}</h2>${more(cur, clock).map((t) => html`<p class="y">${t}</p>`)}${cur.canUndo ? html`<button type="button" class="btn" style="margin-top:18px" onclick=${undo}>${icon('undo')}Undo it</button>` : ''}</div>` : ''
  const any = cx.data.roles?.roles.length
  return html`<p class="sm">${`${today ? `${cap(count(today))} ${today === 1 ? 'thing' : 'things'} done today.` : 'Nothing done today.'} ${yes ? `${cap(count(yes))} ${yes === 1 ? 'needs' : 'need'} your yes.` : 'Nothing waits for your yes.'}`}</p>
${asks.length ? html`<section><h2 class="h2" style="margin-bottom:10px">They ask you</h2><div class="ras">${asks.map((a) => asked(cx, a))}</div></section>` : ''}
${l.length ? html`<div class="hpg"><div><div class="rlg">${l.map((a, i) => html`${i && dayName(a.at) === dayName(l[i - 1].at) ? '' : html`<h2 class="h2" style="margin:6px 12px">${dayName(a.at)}</h2>`}<button type="button" class="rw" key=${a.id} aria-pressed=${String(a === cur)} onclick=${() => cx.set({ act: a === cur && isPhone() ? null : a.id })}><span class="sm">${clock(a.at)}</span><span>${pic(a, 28)}</span><span class="el">${sentence(a)}</span></button>${isPhone() && a === cur ? html`<div class="bx" style="margin:4px 12px 14px">${detail}</div>` : ''}`)}</div>${l.length >= 100 && !cx.state.end ? html`<button type="button" class="tx" onclick=${older}>Show earlier ones</button>` : ''}</div>${isPhone() ? '' : html`<section class="hpd" aria-live="polite">${detail}</section>`}</div>` : empty('Nothing yet', any ? 'What your helpers do and ask is written here.' : 'Make somebody a helper, and what it does is written here.', any ? '' : html`<a class="btn pri" href=${to(cx, 'new')}>Make a helper</a>`)}`
}
