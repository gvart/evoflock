// Who looks after whom: the roles and what each may do (#/roles), making or changing one (#/roles/new, #/roles/<id>), and what
// they asked and did (#/roles/log).
import { del, get, patch, post } from '../lib/api.js'
import { creature } from '../lib/creature.js'
import { byId, house, living, nameOf, refresh } from '../lib/house.js'
import { empty } from '../lib/parts.js'
import { clock, dayKey, date, weekday } from '../lib/time.js'
import { ask, dialog, did, icon, isPhone, pick } from '../lib/ui.js'
import { html } from '../lib/view.js'
import { asked, waitingFor } from './roles-asks.js'
import { cap, count, holderFace, listed, numbers, team, waiting, youFace } from './team-parts.js'
import { GIVES, more, NEVER, PARTS, sentence, TOOLS } from './roles-words.js'

const FOOT = 'You are above every role. A creature without one doesn’t know that these tools exist.'
const modeOf = (cx) => (cx.sub[0] === 'log' ? 'log' : cx.sub[0] ? 'edit' : 'roles')
const same = (a, b) => String(a) === String(b)
const face = (o) => byId(o.id) ?? { id: o.id, name: o.name, alive: false }
const nums = (cx, tab) => numbers(cx, tab, cx.data.roles?.filter((r) => r.holder !== 'gone').length)
/** Whom a role looks after, as they are now. */
const looksAfter = (d, r) => living().filter((c) => !same(c.id, r.who.id) && !c.host && (r.over.all || r.over.creatures.some((x) => same(x.id, c.id)) || d.groups.some((g) => r.over.groups.includes(g.id) && g.members.some((m) => same(m.id, c.id)))))

// ---- who looks after whom
async function groupBox(cx, g) {
  const on = new Set((g?.members ?? []).map((m) => String(m.id))), here = living().filter((c) => !c.host)
  let name = g?.name ?? ''
  const v = await dialog({ label: g ? `The group ${g.name}` : 'New group', view: (close, again) => html`<h2 class="dlh">${g ? 'Change this group' : 'New group'}</h2><p class="dlt">A helper can look after a whole group. Who joins it later is looked after too.</p><label for="gn" class="vh">Name of the group</label><input id="gn" class="fd" autocomplete="off" maxlength="60" placeholder="Its name" value=${name} style="width:100%" oninput=${(_e, f) => { name = f.value; again() }}>
<div class="rwo" role="group" aria-label="Who is in it">${here.map((c) => html`<label><input type="checkbox" ?checked=${on.has(String(c.id))} onchange=${(_e, b) => { if (b.checked) on.add(String(c.id)); else on.delete(String(c.id)); again() }}>${creature(c, 26)}${nameOf(c)}</label>`)}</div>
<div class="dlb">${g ? html`<button type="button" class="tx" style="color:var(--danger);margin-right:auto" onclick=${() => close({ gone: true })}>Remove the group</button>` : ''}<button type="button" class="btn" onclick=${() => close()}>Not now</button><button type="button" class="btn pri" ?disabled=${!name.trim() || !on.size} onclick=${() => close({ name: name.trim(), members: here.filter((c) => on.has(String(c.id))).map((c) => c.id) })}>Save</button></div>` })
  if (!v) return
  const ok = await did(() => (v.gone ? del(`/groups/${g.id}`) : g ? patch(`/groups/${g.id}`, v) : post('/groups', v)), v.gone ? 'The group is gone. Its creatures live on.' : 'Saved.')
  if (ok) await cx.reload()
}
function stage(cx, d, cur) {
  const w = isPhone() ? 56 : 64, near = new Set(cur ? looksAfter(d, cur).map((c) => String(c.id)) : []), holds = (c) => d.roles.find((r) => same(r.who.id, c.id) && r.holder === 'here')
  // whoever has a role stands above; it is in a box only when somebody looks after it too
  const lookedAfter = new Set(d.roles.flatMap((r) => looksAfter(d, r).map((c) => String(c.id)))), below = living().filter((c) => !c.host && (!holds(c) || lookedAfter.has(String(c.id))))
  const inGroup = new Set(d.groups.flatMap((g) => g.members.map((m) => String(m.id)))), boxes = d.groups.map((g) => ({ g, l: below.filter((c) => g.members.some((m) => same(m.id, c.id))) })), rest = below.filter((c) => !inGroup.has(String(c.id)))
  if (rest.length) boxes.push({ g: null, l: rest })
  const one = (c) => html`<span key=${c.id} data-cx="creature" data-id=${c.id} class=${near.has(String(c.id)) ? 'on' : ''}>${holds(c) ? holderFace(c, w - 8) : creature(c, w - 8)}<span class="el">${nameOf(c)}</span>${near.has(String(c.id)) ? html`<span class="vh">, looked after</span>` : ''}</span>`
  return html`<div class=${`rst${d.stopped ? ' off' : ''}`}><div class="grd" aria-hidden="true"></div><span class="rco"></span><span class="rco"></span><span class="rco"></span><span class="rco"></span><svg data-own aria-hidden="true"></svg><b class="ryo">You</b>
${d.roles.length ? html`<div class="rho" role="group" aria-label="Who has a role">${d.roles.map((r) => html`<button type="button" class="fmr" key=${r.id} data-role=${r.id} aria-pressed=${String(r === cur)} onclick=${() => { cx.set({ role: r.id }); if (isPhone()) cx.el.querySelector('.rte')?.scrollIntoView({ block: 'start', behavior: 'smooth' }) }}>${holderFace(face(r.who), isPhone() ? 64 : 84)}<b>${r.name}</b><span class="sm">${r.holder === 'gone' ? 'Its life is over' : r.holder === 'coming' ? 'Is being born' : r.name === nameOf(face(r.who)) ? '' : nameOf(face(r.who))}</span></button>`)}</div>` : ''}
${boxes.length ? html`<div class="rgs">${boxes.map(({ g, l }) => html`<div class="rgr" key=${g?.id ?? 'rest'}>${g ? html`<button type="button" class="t" aria-label=${`Change the group ${g.name}`} onclick=${() => groupBox(cx, g)}>${g.name}</button>` : html`<span class="t">${d.groups.length ? 'In no group' : d.roles.length ? 'Looked after' : 'Everybody here'}</span>`}<div class="rgm">${l.length ? l.map(one) : html`<span class="sm">Nobody else</span>`}</div></div>`)}</div>` : ''}</div>`
}
/** The lines: from you to each role, and from the chosen one to each box where it looks after somebody. */
function lines(cx) {
  const st = cx.el.querySelector('.rst'), svg = st?.querySelector(':scope > svg')
  if (!svg) return
  const o = st.getBoundingClientRect(), at = (e, low) => { const r = e.getBoundingClientRect(); return [r.left + r.width / 2 - o.left, (low ? r.bottom : r.top) - o.top] }, NS = 'http://www.w3.org/2000/svg'
  const from = at(st.querySelector('.ryo'), true), out = []
  const line = (a, b, on) => { const p = document.createElementNS(NS, 'path'), m = (a[1] + b[1]) / 2; p.setAttribute('d', `M${a.join(' ')}C${a[0]} ${m} ${b[0]} ${m} ${b.join(' ')}`); if (on) p.setAttribute('class', 'on'); out.push(p) }
  for (const b of st.querySelectorAll('.fmr')) line(from, at(b, false), b.getAttribute('aria-pressed') === 'true')
  const cur = st.querySelector('.fmr[aria-pressed=true]')
  if (cur) for (const g of st.querySelectorAll('.rgr')) if (g.querySelector('.on')) line(at(cur, true), at(g, false), true)
  svg.replaceChildren(...out)
}
function about(cx, d, r) {
  if (!r) return html`<div class="rte"><h2>Nobody has a role yet</h2><p class="q">A helper sees how the others are, wakes one that is needed and frees one that is stuck, while you are away. You say what it may do alone and what it has to ask.</p>${living().length ? html`<a class="btn pri" style="margin-top:18px" href=${cx.href('roles', { sub: 'new' })}>${icon('plus')}Make a helper</a>` : ''}</div>`
  const l = looksAfter(d, r), by = (m) => Object.keys(TOOLS).filter((t) => r.tools[t] === m), names = l.map(nameOf)
  const part = (title, pic, colour, list, none) => html`<div><h3 class="k" style=${`color:${colour}`}>${icon(pic, 17, 2.2)}${title}</h3>${list.length ? list.map((t) => html`<p class="x">${TOOLS[t]}</p>`) : html`<p class="x sm">${none}</p>`}</div>`
  return html`<div class="rte"><p class="sm">${nameOf(face(r.who)) === r.name ? 'Helper' : `${nameOf(face(r.who))} does it`}</p><h2>${r.name}</h2>${r.job ? html`<p class="q sf">“${r.job}”</p>` : ''}
${r.holder === 'gone' ? html`<p class="rwn" style="margin-top:12px">${icon('warn', 20)}<span>Its life is over. Give this role to somebody else.</span></p>` : ''}<h3 class="lab" style="margin-top:14px">Looks after</h3><p style="margin-top:3px">${r.over.all ? 'Everyone here, also those who come later' : names.length ? listed(names) : 'Nobody who lives here now'}</p>${names.length ? html`<p class="sm">It knows of them because of this role.</p>` : ''}
${part('May do alone', 'check', 'var(--ok)', by('alone'), 'Nothing')}${part('Asks you first', 'ask', 'var(--warn)', by('asks'), 'Nothing')}${by('no').length ? part('Can’t do', 'close', 'var(--t3)', by('no'), '') : ''}<p class="sm" style="margin-top:14px">${r.today ? `${cap(count(r.today))} ${r.today === 1 ? 'thing' : 'things'} done today.` : 'It did nothing today.'}${r.waits ? ` ${cap(count(r.waits))} ${r.waits === 1 ? 'waits' : 'wait'} for you.` : ''}</p>
<div class="tg" style="margin-top:16px"><a class="btn" style="flex:1" href=${cx.href('roles', { sub: r.id })}>Change it</a><a class="btn" style="flex:1" href=${cx.href('roles', { sub: 'log' })}>What it did</a></div></div>`
}
function roles(cx) {
  const d = cx.data, cur = d.roles.find((r) => r.id === cx.state.role) ?? d.roles[0], n = d.roles.filter((r) => r.holder !== 'gone').length
  const stop = () => did(() => post('/roles/stop', { stop: !d.stopped }), d.stopped ? 'They go on.' : 'All helpers are stopped.').then((ok) => ok && cx.reload())
  return team(cx, { tab: 'roles', line: n ? `${cap(count(n))} ${n === 1 ? 'looks' : 'look'} after the others.` : 'Let one look after the others.', nums: nums(cx, 'roles'), foot: FOOT, side: about(cx, d, cur), body: html`${stage(cx, d, cur)}<div class="tg"><a class="btn pri" href=${cx.href('roles', { sub: 'new' })}>${icon('plus')}New role</a><button type="button" class="btn" onclick=${() => groupBox(cx, null)}>New group</button>${d.roles.length ? html`<button type="button" class="btn" style=${d.stopped ? '' : 'border-color:var(--danger);color:var(--danger)'} onclick=${stop}>${d.stopped ? 'Let them go on' : html`${icon('pause')}Stop all helpers`}</button>` : ''}${d.stopped ? html`<span role="status" style="color:var(--warn);font-weight:600">All helpers are stopped. The creatures live on.</span>` : ''}</div>` })
}

// ---- one is made or changed
const DOLLARS = [[0, 'nothing'], [2, 'at most $2'], [5, 'at most $5']], PERCENT = [0, 10, 20, 50]
function formOf(cx, r) {
  const d = cx.data, key = r?.id ?? 'new'
  if (cx.state.form?.key === key) return cx.state.form
  const f = r ? { name: r.name, job: r.job, who: String(r.who.id), all: r.over.all, on: new Set(r.over.creatures.map((x) => String(x.id))), groups: new Set(r.over.groups), tools: { ...r.tools }, most: { ...r.most } }
    : { ...(d.roles.some((x) => x.name === d.housekeeper.name) ? { name: '', job: '' } : { name: d.housekeeper.name, job: d.housekeeper.job }), who: 'new', all: !d.roles.some((x) => x.over.all), on: new Set(), groups: new Set(), tools: { ...d.housekeeper.tools }, most: { ...d.housekeeper.most } }
  return (cx.state.form = { key, ...f })
}
async function save(cx, r, f) {
  const who = f.who === 'new' ? 'new' : cx.data.creatures.find((c) => same(c.id, f.who))?.id, here = living()
  const body = { name: f.name.trim(), job: f.job.trim(), over: { all: f.all, creatures: f.all ? [] : here.filter((c) => f.on.has(String(c.id)) && !same(c.id, f.who)).map((c) => c.id), groups: f.all ? [] : [...f.groups] }, tools: f.tools, most: f.most }
  cx.set({ busy: true })
  const ok = await did(() => (r ? patch(`/roles/${r.id}`, { ...body, ...(same(r.who.id, f.who) ? {} : { who }) }) : post('/roles', { ...body, who })), who === 'new' ? 'Saved. Its helper is being born, which takes a few minutes.' : 'Saved. It starts at its next wake.')
  cx.state.busy = false
  if (!ok) return cx.draw()
  cx.state.form = null; cx.state.role = r?.id ?? ok.id
  void refresh()
  cx.go('roles')
}
async function remove(cx, r) {
  if (!await ask({ title: `Take the role ${r.name} away?`, text: `${nameOf(face(r.who))} lives on, and forgets that these tools exist. What it did stays in the log.`, yes: 'Take it away', no: 'Keep it', red: true })) return
  if (await did(() => del(`/roles/${r.id}`), 'The role is gone.')) { cx.state.form = null; cx.go('roles') }
}
function edit(cx) {
  const d = cx.data, isNew = cx.sub[0] === 'new', r = d.roles.find((x) => x.id === cx.sub[0])
  if (!isNew && !r) return team(cx, { tab: 'roles', line: '', nums: nums(cx, 'roles'), body: empty('This role is gone', 'It may have been taken away.', html`<a class="btn pri" href=${cx.href('roles')}>See the roles</a>`) })
  const f = formOf(cx, r), set = (o) => { Object.assign(f, o); cx.draw() }, busy = new Set(d.roles.filter((x) => x !== r && x.holder !== 'gone').map((x) => String(x.who.id)))
  const can = living().filter((c) => !c.host && c.mode !== 'alone' && !busy.has(String(c.id))), here = living().filter((c) => !c.host && !same(c.id, f.who)), n = (m) => Object.values(f.tools).filter((x) => x === m).length
  const to = f.all ? here : here.filter((c) => f.on.has(String(c.id)) || d.groups.some((g) => f.groups.has(g.id) && g.members.some((m) => same(m.id, c.id)))), who = byId(f.who), some = f.all || f.groups.size || to.length
  const pre = [['watch', 'Only watch'], ['help', 'Help out'], ['all', 'Run the house']].filter(([k]) => d.presets[k]), is = (p) => Object.keys(TOOLS).every((t) => f.tools[t] === p[t])
  const box = (on, change, inside) => html`<label><input type="checkbox" ?checked=${on} onchange=${(_e, b) => change(b.checked)}>${inside}</label>`, flip = (s, k) => (v) => { if (v) s.add(k); else s.delete(k); cx.draw() }
  const tool = (t) => html`<div class="rw"><span>${TOOLS[t]}${d.cannot?.includes(t) ? html`<span class="sm">, not possible on this machine</span>` : ''}</span><div class="tri" role="group" aria-label=${TOOLS[t]}>${[['no', 'No', ''], ['asks', 'Asks', 'q'], ['alone', 'Alone', 'y']].filter(([m]) => t !== 'how' || m !== 'asks').map(([m, w, k]) => html`<button type="button" class=${k} aria-pressed=${String(f.tools[t] === m)} onclick=${() => set({ tools: { ...f.tools, [t]: m } })}>${w}</button>`)}</div></div>`
  const dollars = DOLLARS.some(([v]) => v === f.most.dollars) ? DOLLARS : [...DOLLARS, [f.most.dollars, `at most $${f.most.dollars}`]].sort((a, b) => a[0] - b[0]), percent = [...new Set([...PERCENT, f.most.percent])].sort((a, b) => a - b)
  return team(cx, { tab: 'roles', line: 'Give someone more rights than the others. You decide which.', nums: nums(cx, 'roles'), foot: FOOT, body: html`<form style="display:contents" onsubmit=${(e) => { e.preventDefault(); void save(cx, r, f) }}>
<div class="ref"><div><label class="l" for="rn">Name of the role</label><input id="rn" class="fd" autocomplete="off" maxlength="60" value=${f.name} oninput=${(_e, i) => set({ name: i.value })} style="font-weight:600"></div><div><label class="l" for="rb">Who does it</label>${pick({ id: 'rb', label: 'Who does it', value: f.who, options: [...(isNew ? [{ value: 'new', label: 'A helper made for it' }] : []), ...can.map((c) => ({ value: String(c.id), label: nameOf(c) })), ...(r && !can.some((c) => same(c.id, f.who)) ? [{ value: f.who, label: `${nameOf(face(r.who))}, not here` }] : [])], onchange: (v) => set({ who: v }) })}</div>
<div class="w"><label class="l" for="rj">What it is there for</label><textarea id="rj" class="fd" maxlength="1000" value=${f.job} oninput=${(_e, i) => set({ job: i.value })}>${f.job}</textarea></div>
<fieldset><legend>Looks after</legend><div class="rwo">${box(f.all, (v) => set({ all: v }), 'Everyone, also those who come later')}${f.all ? '' : html`${d.groups.map((g) => box(f.groups.has(g.id), flip(f.groups, g.id), html`${icon('people', 22)}${g.name}`))}${here.map((c) => box(f.on.has(String(c.id)), flip(f.on, String(c.id)), html`${creature(c, 26)}${nameOf(c)}`))}`}</div></fieldset></div>
${who && to.length ? html`<p class="rwn">${icon('eye', 20)}<span>${`${nameOf(who)} will learn that ${to.length > 6 ? `all ${to.length} others` : listed(to.map(nameOf))} ${to.length > 1 ? 'exist' : 'exists'}.`}</span></p>` : ''}
<div class="tg" style="justify-content:space-between"><div class="sg" role="group" aria-label="Start from">${pre.map(([k, w]) => html`<button type="button" class="ch" aria-pressed=${String(is(d.presets[k]))} onclick=${() => set({ tools: { ...d.presets[k] } })}>${w}</button>`)}</div><p class="sm" role="status"><b style="color:var(--ok)">${n('alone')} alone</b>, <b style="color:var(--warn)">${n('asks')} after asking</b>, ${n('no')} not at all</p></div>
<div class="rto">${PARTS.map((col) => html`<div>${col.map(([name, l]) => html`<h3 class="lab">${name}</h3>${l.map(tool)}`)}</div>`)}</div>
${GIVES.every((t) => f.tools[t] === 'no') ? '' : html`<div class="rmo"><div><span>What it gives may cost a day</span>${pick({ label: 'What it gives may cost a day', value: f.most.dollars, options: dollars.map(([value, label]) => ({ value, label })), onchange: (v) => set({ most: { ...f.most, dollars: Number(v) } }) })}</div><div><span>More for each one</span>${pick({ label: 'More for each one', value: f.most.percent, options: percent.map((v) => ({ value: v, label: v ? `at most ${v}% more` : 'nothing' })), onchange: (v) => set({ most: { ...f.most, percent: Number(v) } }) })}</div></div>`}
<div class="tg"><button type="submit" class="btn pri" ?disabled=${cx.state.busy || !f.name.trim() || !some}>Save this role</button><a class="btn" href=${cx.href('roles')} onclick=${() => { cx.state.form = null }}>Not now</a>${r ? html`<button type="button" class="tx" style="color:var(--danger)" onclick=${() => remove(cx, r)}>Take this role away</button>` : ''}${some ? '' : html`<span class="sm" role="status">Choose whom it looks after.</span>`}</div><p class="sm">${NEVER}</p></form>` })
}

// ---- what they asked and did
const dayName = (ms) => { const k = dayKey(ms), n = Date.now(); return k === dayKey(n) ? 'Today' : k === dayKey(n - 86_400_000) ? 'Yesterday' : `${weekday(ms)}, ${date(ms)}` }
function log(cx) {
  const d = cx.data, l = d.log, today = l.filter((a) => a.state !== 'waiting' && dayKey(a.at) === dayKey(Date.now())).length, asks = waitingFor(house.needs), yes = house.needs?.yes ?? asks.length
  const cur = l.find((a) => a.id === cx.state.act) ?? (isPhone() ? null : l[0]), one = (a) => (a.by ? face(a.by) : null), by = (a) => (a.role ? a.role.name : 'You'), pic = (a, w) => (one(a) ? holderFace(one(a), w) : youFace(w))
  const main = d.roles?.find((r) => r.holder === 'here' && r.over.all) ?? d.roles?.find((r) => r.holder === 'here')
  const undo = () => did(() => post(`/roles/log/${cur.id}/undo`), 'Taken back.').then((ok) => ok && Promise.all([refresh(), cx.reload()]))
  const older = async () => { const r = await did(() => get(`/roles/log?before=${l.at(-1).id}`)); if (r) { cx.state.older = [...(cx.state.older ?? []), ...r.log]; cx.state.end = !r.log.length; void cx.reload() } }
  const detail = cur ? html`<div class="rle"><div style="margin-bottom:12px">${pic(cur, 54)}</div><p class="sm">${by(cur)}, ${clock(cur.at)}</p><h2>${sentence(cur)}</h2>${more(cur, clock).map((t) => html`<p class="y">${t}</p>`)}${cur.canUndo ? html`<button type="button" class="btn" style="margin-top:18px" onclick=${undo}>${icon('undo')}Undo it</button>` : ''}</div>` : ''
  return team(cx, { tab: 'log', nums: nums(cx, 'log'), foot: FOOT, side: isPhone() ? '' : detail, line: `${cap(count(today))} ${today === 1 ? 'thing' : 'things'} today. ${yes ? `${cap(count(yes))} more ${yes === 1 ? 'needs' : 'need'} your yes.` : 'Nothing waits for your yes.'}`, body: html`${asks.length ? html`<section><h2 class="h2" style="margin-bottom:10px">They ask you</h2><div class="ras">${asks.map((a) => asked(cx, a))}</div></section>` : ''}
${l.length ? html`<div class="rlg">${l.map((a, i) => html`${i && dayName(a.at) === dayName(l[i - 1].at) ? '' : html`<h2 class="h2" style="margin:6px 12px">${dayName(a.at)}</h2>`}<button type="button" class="rw" key=${a.id} aria-pressed=${String(a === cur)} onclick=${() => cx.set({ act: a === cur && isPhone() ? null : a.id })}><span class="sm">${clock(a.at)}</span><span>${pic(a, 28)}</span><span class="el">${sentence(a)}</span></button>${isPhone() && a === cur ? html`<div class="bx" style="margin:4px 12px 14px">${detail}</div>` : ''}`)}</div>${l.length >= 100 && !cx.state.end ? html`<button type="button" class="tx" style="align-self:flex-start" onclick=${older}>Show earlier ones</button>` : ''}` : empty('Nothing yet', main ? 'What your helpers do and ask is written here.' : 'Give somebody a role, and what it does is written here.', main ? '' : html`<a class="btn pri" href=${cx.href('roles', { sub: 'new' })}>Make a helper</a>`)}
${main ? html`<button type="button" class="btn" style="align-self:flex-start;max-width:100%;gap:14px;white-space:normal;text-align:left" onclick=${() => cx.talkTo({ creature: main.who.id })}>${holderFace(face(main.who), 28)}Tell ${main.name} what to do</button>` : ''}` })
}

export default {
  css: true, every: 10_000,
  async load(cx) {
    const mode = modeOf(cx), [r, l] = await Promise.all([get('/roles', cx.signal), mode === 'log' ? get('/roles/log', cx.signal) : null])
    const known = new Set(l?.log.map((a) => a.id))
    return { mode, ...r, log: l ? [...l.log, ...(cx.state.older ?? []).filter((a) => !known.has(a.id))] : null }
  },
  view(cx) {
    const mode = modeOf(cx)
    if (mode === 'log' && !cx.data.log) return team(cx, { tab: 'log', line: '', body: waiting() })
    return mode === 'log' ? log(cx) : mode === 'edit' ? edit(cx) : roles(cx)
  },
  drawn: lines,
}
