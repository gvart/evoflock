// Who may reach what (#/access): what the policies come to for one agent, with a check before it happens; the policies
// (#/access/policies) and the rules of one (#/access/policies/<id>, #/access/policies/new).
import { del, get, patch, post } from '../lib/api.js'
import { creature } from '../lib/creature.js'
import { byId, nameOf } from '../lib/house.js'
import { empty, views } from '../lib/parts.js'
import { ask, dialog, did, icon, pick } from '../lib/ui.js'
import { html } from '../lib/view.js'
import { frame } from './app-frame.js'
import { actChoices, actName, DECIDED, EFFECTS, NEVER, reason, SERVICES, thingName } from './access-words.js'
import { listed } from './team-parts.js'

const face = (o) => byId(o.id) ?? { id: o.id, name: o.name, alive: false }
const same = (a, b) => String(a) === String(b)
const tabs = (cx, on) => views([{ name: 'Agents', to: cx.href('access'), on: on === 'agents' }, { name: 'Policies', to: cx.href('access', { sub: 'policies' }), on: on === 'policies' }], 'Access')
/** Every thing of this house that a rule can name, with what it is called. */
const thingsOf = (d) => new Map([...d.things.boards, ...d.things.rooms, ...d.things.connections].map((t) => [t.thing, t.name || 'No name']).concat(d.agents.map((a) => [`agent:${a.creature.id}`, nameOf(face(a.creature))]), d.groups.map((g) => [`group:${g.id}`, `The group ${g.name}`])))
const effect = (e, yes) => html`<b class=${`ace ${EFFECTS[e].k}`}>${icon(EFFECTS[e].pic, 16, 2.2)}${yes ? 'Yes, you said so today' : EFFECTS[e].long}</b>`
const chosenOf = (cx, d) => cx.state.who ?? (d.agents[0] ? `a${d.agents[0].creature.id}` : null)

// ---- what one agent may reach
const WHERE = { board: 'A board it is not on yet', room: 'Talk as a whole', agent: 'The whole house' }
/** The lines of one part: what is the same for the same reason stands in one line. */
function lines(part, groups) {
  const out = []
  for (const r of part.rows) {
    const by = new Map()
    for (const a of r.acts) { const k = `${a.effect} ${a.yes ? 1 : 0} ${a.by?.policy ?? ''} ${a.by?.n ?? ''} ${a.by?.group ?? ''}`; by.set(k, [...(by.get(k) ?? []), a]) }
    for (const l of by.values()) out.push({ key: `${r.thing} ${l[0].act}`, where: r.name || (r.thing.endsWith(':new') || r.thing.endsWith(':any') || r.thing.endsWith(':*') ? WHERE[part.kind] : 'No name'), what: l.length === r.acts.length && l.length > 2 ? 'Anything' : l.map((a) => actName(a.act)), a: l[0], why: reason(l[0], groups) })
  }
  // those that nothing is allowed with, in one line
  const shut = out.filter((l) => l.a.effect === 'none' && l.what === 'Anything'), open = out.filter((l) => !shut.includes(l))
  return shut.length > 1 ? [...open, { ...shut[0], where: listed(shut.map((l) => l.where)) }] : out
}
/** A long list shows its first three; the rest opens. */
const what = (l) => (typeof l === 'string' ? l : l.length <= 4 ? l.join(', ') : html`${l.slice(0, 3).join(', ')}<details><summary>, and ${l.length - 3} more</summary>, ${l.slice(3).join(', ')}</details>`)
const PARTS = { board: ['Boards', 'It is on no board.'], room: ['Rooms in Talk', 'It is in no room.'], connection: ['Connections', 'It was given no connection. Give one on the page Connections.'], agent: ['Other agents', 'Nobody else lives here.'] }
function reach(cx, d, one) {
  const c = face(one.creature), own = one.policies.filter((p) => !p.group)
  const give = async () => {
    const has = new Set(own.map((p) => p.id)), can = d.policies.filter((p) => !has.has(p.id))
    let id = can[0]?.id
    const v = await dialog({ label: `Give ${nameOf(c)} a policy`, view: (close, again) => html`<h2 class="dlh">Give ${nameOf(c)} a policy</h2><p class="dlt">${d.policies.find((p) => p.id === id)?.about || 'It counts from now on, together with what it has.'}</p>${pick({ label: 'Policy', value: id, options: can.map((p) => ({ value: p.id, label: p.name })), onchange: (x) => { id = x; again() }, style: 'width:100%' })}<div class="dlb"><button type="button" class="btn" onclick=${() => close()}>Not now</button><button type="button" class="btn pri" ?disabled=${!id} onclick=${() => close(id)}>Give it</button></div>` })
    if (v && await did(() => post('/access/give', { policy: v, to: { creature: c.id }, give: true }), `${nameOf(c)} has it now.`)) await cx.reload()
  }
  const take = async (p) => { if (await did(() => post('/access/give', { policy: p.id, to: { creature: c.id }, give: false }), `${nameOf(c)} has ${p.name} no more.`)) await cx.reload() }
  return html`<section class="acd" aria-label=${`What ${nameOf(c)} may reach`}><div class="ach">${creature(c, 56)}<div><h2 class="h2">What ${nameOf(c)} may reach</h2><p class="sm">${one.policies.length ? `From ${one.policies.length === 1 ? 'one policy' : `${one.policies.length} policies`}.` : 'It has no policy, so nothing is allowed.'}</p></div><button type="button" class="btn pri" onclick=${give}>${icon('plus')}Give a policy</button></div>
<div class="acp">${one.policies.map((p) => html`<span class="ack" key=${`${p.id} ${p.group ?? ''}`}><a href=${cx.href('access', { sub: ['policies', p.id] })}>${p.name}</a>${p.group ? html`<span class="sm">from ${d.groups.find((g) => g.id === p.group)?.name ?? 'a group'}</span>` : html`<button type="button" aria-label=${`Take ${p.name} away from ${nameOf(c)}`} onclick=${() => take(p)}>${icon('close', 14, 2.2)}</button>`}</span>`)}</div>
${one.parts.map((part) => { const l = lines(part, d.groups), [title, none] = PARTS[part.kind]; return html`<div key=${part.kind}><h3 class="h2 act">${title}</h3>${part.rows.length || part.kind !== 'connection' ? html`<div class="acw"><table class="actb"><thead><tr><th scope="col">Where</th><th scope="col">What</th><th scope="col">May it</th><th scope="col">Says so</th></tr></thead><tbody>${l.map((x) => html`<tr key=${x.key}><th scope="row">${x.where}</th><td>${what(x.what)}</td><td>${effect(x.a.effect, x.a.yes)}</td><td class=${x.a.by ? '' : 'sm'}>${x.why}</td></tr>`)}</tbody></table></div>` : html`<p class="sm">${none}</p>`}</div>` })}</section>`
}
function group(cx, d, g) {
  const has = d.policies.filter((p) => p.given.groups.includes(g.id)), can = d.policies.filter((p) => !has.includes(p))
  const set = async (p, on) => { if (await did(() => post('/access/give', { policy: p, to: { group: g.id }, give: on }), on ? 'Given.' : 'Taken away.')) await cx.reload() }
  return html`<section class="acd" aria-label=${`The group ${g.name}`}><div class="ach"><span class="acn" aria-hidden="true">${g.members.length}</span><div><h2 class="h2">${g.id === 'everyone' ? 'Everyone' : `The group ${g.name}`}</h2><p class="sm">${g.id === 'everyone' ? 'All who live here, also those who are born later.' : g.members.length ? listed(g.members.map((m) => nameOf(face(m)))) : 'Nobody is in it.'}</p></div></div>
<h3 class="h2 act">Its policies</h3>${has.length ? has.map((p) => html`<div class="asr" key=${p.id}><span><b><a href=${cx.href('access', { sub: ['policies', p.id] })}>${p.name}</a></b><span class="sm">${p.about}</span></span><button type="button" class="tx" onclick=${() => set(p.id, false)}>Take away</button></div>`) : html`<p class="sm">None. ${g.id === 'everyone' ? 'Without Member nobody can use boards, rooms or connections unless another policy says so.' : ''}</p>`}
${can.length ? html`<div class="tg" style="margin-top:14px">${pick({ label: 'Give this group a policy', value: '', options: can.map((p) => ({ value: p.id, label: p.name })), onchange: (v) => set(v, true) })}</div>` : ''}
<p class="sm" style="margin-top:14px">${g.id === 'everyone' ? '' : 'Who is in a group is set on the page Roles.'}</p></section>`
}
function check(cx, d, things) {
  const f = cx.state.check ?? { creature: d.agents[0]?.creature.id, act: 'board:post', thing: '' }, set = (v) => cx.set({ check: { ...f, ...v, result: null } })
  const kind = f.act.split(':')[0], of = { board: [{ value: 'board:new', label: 'A board it is not on yet' }, ...d.things.boards.map((t) => ({ value: t.thing, label: t.name }))], chat: [{ value: 'room:any', label: 'Talk as a whole' }, ...d.things.rooms.map((t) => ({ value: t.thing, label: t.name || 'No name' }))], connection: d.things.connections.map((t) => ({ value: t.thing, label: t.name })), agent: d.agents.filter((a) => !same(a.creature.id, f.creature)).map((a) => ({ value: `agent:${a.creature.id}`, label: nameOf(face(a.creature)) })) }[kind]
  const thing = of.some((o) => o.value === f.thing) ? f.thing : of[0]?.value, r = f.result
  const go = async () => { const v = await did(() => post('/access/check', { creature: Number(f.creature), act: f.act, thing })); if (v) cx.set({ check: { ...f, thing, result: v.decision } }) }
  return html`<aside class="acc"><form class="bx" onsubmit=${(e) => { e.preventDefault(); void go() }}><h2 class="h2">Check before it happens</h2>
<span class="lab">Who</span>${pick({ label: 'Who', value: f.creature, options: d.agents.map((a) => ({ value: a.creature.id, label: nameOf(face(a.creature)) })), onchange: (v) => set({ creature: Number(v) }), style: 'width:100%' })}
<span class="lab">Wants to</span>${pick({ label: 'Wants to', value: f.act, options: actChoices(d.actions).filter((o) => !o.value.includes('*')), onchange: (v) => set({ act: v }), style: 'width:100%' })}
<span class="lab">With</span>${of.length ? pick({ label: 'With', value: thing, options: of, onchange: (v) => set({ thing: v }), style: 'width:100%' }) : html`<p class="sm">There is none here yet.</p>`}
<button type="submit" class="btn" ?disabled=${!of.length || f.creature === undefined}>Check</button>
<div role="status">${r ? html`<div class=${`acr ${EFFECTS[r.effect].k}`}><b>${r.yes ? 'Yes: you said so today' : { allow: 'Yes, it may', ask: 'It asks you first', deny: 'Never', none: 'No' }[r.effect]}</b><span>${r.by ? `Rule ${r.by.n} of ${reason(r, d.groups)} says so.` : 'No rule speaks of it, so it is not allowed.'}</span>${r.by ? html`<a class="tx" href=${cx.href('access', { sub: ['policies', r.by.policy] })}>Open ${r.by.name}</a>` : ''}</div>` : ''}</div></form>
<div class="bx acq"><h2 class="h2">How it is decided</h2><ol>${DECIDED.map((t) => html`<li>${t}</li>`)}</ol><p class="sm">${NEVER}</p></div></aside>`
}
function agents(cx) {
  const d = cx.data, at = chosenOf(cx, d), things = thingsOf(d), g = d.groups.find((x) => `g${x.id}` === at)
  if (!d.agents.length) return empty('Nobody lives here yet', 'Wake someone first. Then you say here what it may reach.', html`<a class="btn pri" href=${cx.href('birth')}>Wake a creature</a>`)
  const choose = (who) => { cx.state.who = who; void cx.reload() }
  return html`<div class="acs"><nav class="acl" aria-label="Agents and groups"><h2 class="lab">Agents</h2>${d.agents.map((a) => html`<button type="button" key=${a.creature.id} aria-pressed=${String(`a${a.creature.id}` === at)} onclick=${() => choose(`a${a.creature.id}`)}>${creature(face(a.creature), 34)}<span><b>${nameOf(face(a.creature))}</b><span class="sm">${a.policies.length ? [...new Set(a.policies.map((p) => p.name))].join(', ') : 'No policy'}</span></span></button>`)}
<h2 class="lab">Groups</h2>${d.groups.map((x) => html`<button type="button" key=${x.id} aria-pressed=${String(`g${x.id}` === at)} onclick=${() => choose(`g${x.id}`)}><span class="acn" aria-hidden="true">${x.members.length}</span><span><b>${x.name}</b><span class="sm">${d.policies.filter((p) => p.given.groups.includes(x.id)).map((p) => p.name).join(', ') || 'No policy'}</span></span></button>`)}</nav>
${g ? group(cx, d, g) : d.one ? reach(cx, d, d.one) : ''}${check(cx, d, things)}</div>`
}

// ---- the policies, and the rules of one
function list(cx) {
  const d = cx.data, to = (p) => [...p.given.groups.map((g) => d.groups.find((x) => x.id === g)?.name ?? 'a group'), ...p.given.creatures.map((c) => nameOf(face(c)))]
  const row = (p) => html`<a class="asr acy" key=${p.id} href=${cx.href('access', { sub: ['policies', p.id] })}><span><b>${p.name}</b><span class="sm">${p.about || `${p.rules.length} ${p.rules.length === 1 ? 'rule' : 'rules'}`}</span></span><span class="sm">${to(p).length ? `For ${listed(to(p))}` : 'Given to nobody'}</span>${icon('next', 18)}</a>`
  const mine = d.policies.filter((p) => !p.builtin)
  return html`<div class="asg"><section><h2 class="h2">Your own</h2>${mine.length ? mine.map(row) : html`<p class="asn">None yet. A policy is a list of rules: what an agent may do, and with what.</p>`}<a class="btn pri" style="margin-top:16px" href=${cx.href('access', { sub: ['policies', 'new'] })}>${icon('plus')}New policy</a></section>
<section><h2 class="h2">Ready-made</h2>${d.policies.filter((p) => p.builtin).map(row)}<p class="sm" style="margin-top:12px">These stay as they are. To change one, make a copy.</p></section></div>`
}
const blank = () => ({ name: '', about: '', rules: [{ effect: 'allow', do: [], on: [] }] })
function editor(cx) {
  const d = cx.data, id = cx.sub[1], p = d.policies.find((x) => x.id === id), things = thingsOf(d)
  if (id !== 'new' && !p) return empty('There is no such policy', 'It may have been removed.', html`<a class="btn" href=${cx.href('access', { sub: 'policies' })}>All policies</a>`)
  if (!cx.state.form || cx.state.form.of !== id) cx.state.form = { of: id, ...(p ? { name: p.name, about: p.about, rules: structuredClone(p.rules), most: p.most } : cx.state.copy ?? blank()) }
  const f = cx.state.form, fixed = !!p?.builtin, set = (v) => cx.set({ form: { ...f, ...v } }), rule = (i, v) => set({ rules: f.rules.map((r, j) => (j === i ? { ...r, ...v } : r)) })
  const ok = f.name.trim() && f.rules.length && f.rules.every((r) => r.do.length && r.on.length)
  const thingChoices = [{ value: '*', label: thingName('*', things) }, ...['board:*', 'room:*', 'connection:*', 'agent:*'].map((t) => ({ value: t, label: thingName(t, things) })), ...[...things].map(([value, label]) => ({ value, label }))]
  const chips = (i, key, l, name, choices, label) => html`<div class="acg"><span class="lab">${label}</span><div class="acp">${l.map((x) => html`<span class="ack" key=${x}>${name(x)}${fixed ? '' : html`<button type="button" aria-label=${`Remove ${name(x)}`} onclick=${() => rule(i, { [key]: l.filter((y) => y !== x) })}>${icon('close', 14, 2.2)}</button>`}</span>`)}${fixed ? '' : pick({ label: `Add to rule ${i + 1}: ${label}`, value: '', options: choices.filter((o) => !l.includes(o.value)), onchange: (v) => rule(i, { [key]: [...l, v] }) })}</div></div>`
  const save = async () => {
    const body = { name: f.name.trim(), about: f.about.trim(), rules: f.rules, ...(f.most ? { most: f.most } : {}) }, r = await did(() => (p ? patch(`/access/policies/${p.id}`, body) : post('/access/policies', body)), 'Saved.')
    if (r) { cx.state.form = null; cx.state.copy = null; if (p) await cx.reload(); else cx.go('access', { sub: ['policies', r.id] }) }
  }
  const copy = () => { cx.state.copy = { name: `Copy of ${p.name}`, about: p.about, rules: structuredClone(p.rules), most: p.most }; cx.state.form = null; cx.go('access', { sub: ['policies', 'new'] }) }
  const remove = async () => { if (await ask({ title: `Remove ${p.name}?`, text: 'Whoever has it loses what it allowed, at once.', yes: 'Remove it', red: true }) && await did(() => del(`/access/policies/${p.id}`), 'Removed.')) { cx.state.form = null; cx.go('access', { sub: 'policies' }) } }
  const give = async (to, on) => { if (await did(() => post('/access/give', { policy: p.id, to, give: on }), on ? 'Given.' : 'Taken away.')) await cx.reload() }
  const holders = p ? [...p.given.groups.map((g) => ({ to: { group: g }, name: d.groups.find((x) => x.id === g)?.name ?? 'A group', pic: html`<span class="acn" aria-hidden="true">${d.groups.find((x) => x.id === g)?.members.length ?? 0}</span>` })), ...p.given.creatures.map((c) => ({ to: { creature: c.id }, name: nameOf(face(c)), pic: creature(face(c), 30) }))] : []
  const free = p ? [...d.groups.filter((g) => !p.given.groups.includes(g.id)).map((g) => ({ value: `g${g.id}`, label: g.id === 'everyone' ? 'Everyone' : `The group ${g.name}` })), ...d.agents.filter((a) => !p.given.creatures.some((c) => same(c.id, a.creature.id))).map((a) => ({ value: `a${a.creature.id}`, label: nameOf(face(a.creature)) }))] : []
  return html`<div class="acs two"><form class="acd" onsubmit=${(e) => { e.preventDefault(); if (ok && !fixed) void save() }}>
<div class="ref"><div><label class="lab" for="apn">Name</label><input id="apn" class="fd" autocomplete="off" maxlength="60" ?disabled=${fixed} value=${f.name} oninput=${(_e, i) => set({ name: i.value })}></div><div><label class="lab" for="apa">What it is for</label><input id="apa" class="fd" autocomplete="off" maxlength="300" ?disabled=${fixed} value=${f.about} oninput=${(_e, i) => set({ about: i.value })}></div></div>
${f.rules.map((r, i) => html`<fieldset class="bx acu" key=${i}><legend class="vh">Rule ${i + 1}</legend><div class="tg"><b class="lab" aria-hidden="true">Rule ${i + 1}</b><div class="tri" role="group" aria-label=${`What rule ${i + 1} says`}>${['allow', 'ask', 'deny'].map((e) => html`<button type="button" class=${EFFECTS[e].k} ?disabled=${fixed} aria-pressed=${String(r.effect === e)} onclick=${() => rule(i, { effect: e })}>${EFFECTS[e].word}</button>`)}</div>${fixed || f.rules.length < 2 ? '' : html`<button type="button" class="tx" style="margin-left:auto;color:var(--t2)" onclick=${() => set({ rules: f.rules.filter((_x, j) => j !== i) })}>Remove</button>`}</div>
<div class="acv">${chips(i, 'do', r.do, actName, actChoices(d.actions), 'May it do this')}${chips(i, 'on', r.on, (t) => thingName(t, things), thingChoices, 'With this')}</div>
<p class="sm">${{ allow: 'It happens without a question.', ask: 'It waits in “Needs you” until you say yes or no. What only reads or looks cannot wait, and goes on.', deny: 'A never wins, also over a yes from another policy.' }[r.effect]}</p></fieldset>`)}
${fixed ? html`<div class="tg"><button type="button" class="btn pri" onclick=${copy}>${icon('copy')}Make a copy to change</button><span class="sm">This one comes with the app and stays as it is.</span></div>` : html`<button type="button" class="btn acb" ?disabled=${f.rules.length >= 50} onclick=${() => set({ rules: [...f.rules, { effect: 'allow', do: [], on: [] }] })}>${icon('plus')}Add a rule</button>
<div class="tg"><button type="submit" class="btn pri" ?disabled=${!ok}>Save</button><a class="btn" href=${cx.href('access', { sub: 'policies' })} onclick=${() => { cx.state.form = null; cx.state.copy = null }}>Not now</a>${p ? html`<button type="button" class="btn" onclick=${copy}>Make a copy</button><button type="button" class="tx" style="color:var(--danger)" onclick=${remove}>Remove this policy</button>` : ''}${ok ? '' : html`<span class="sm" role="status">A policy needs a name, and each rule something to do and something to do it with.</span>`}</div>`}</form>
<aside class="acc">${p ? html`<div class="bx"><h2 class="h2">Who has it</h2>${holders.length ? holders.map((h) => html`<div class="asr" key=${h.name}><span class="ach2">${h.pic}<b>${h.name}</b></span><button type="button" class="tx" onclick=${() => give(h.to, false)}>Take away</button></div>`) : html`<p class="sm">Nobody yet.</p>`}${free.length ? pick({ label: 'Give it to an agent or a group', value: '', options: free, onchange: (v) => give(v[0] === 'g' ? { group: v.slice(1) } : { creature: Number(v.slice(1)) }, true), style: 'width:100%;margin-top:12px' }) : ''}</div>` : ''}
<div class="bx"><h2 class="h2">As text</h2><pre class="mn act2" tabindex="0" aria-label="The rules as text">${JSON.stringify({ name: f.name, rules: f.rules }, null, 2)}</pre><p class="sm">The same rules, as other programs read them.</p></div></aside></div>`
}

export default {
  css: true,
  async load(cx) {
    const d = await get('/access', cx.signal)
    if (cx.sub[0] === 'policies') return d
    const at = chosenOf(cx, d), id = at?.[0] === 'a' && d.agents.some((a) => `a${a.creature.id}` === at) ? at.slice(1) : at?.[0] === 'g' && d.groups.some((g) => `g${g.id}` === at) ? null : d.agents[0]?.creature.id
    if (id !== null && id !== undefined && at?.[0] !== 'g') cx.state.who = `a${id}`
    return { ...d, one: id === null || id === undefined ? null : await get(`/access/agents/${id}`, cx.signal) }
  },
  view(cx) {
    const policies = cx.sub[0] === 'policies', one = policies && cx.sub[1], p = one && cx.data.policies.find((x) => x.id === one)
    return frame(cx, { title: one ? (one === 'new' ? 'New policy' : p?.name ?? 'Policy') : 'Access', line: one ? 'A policy: rules that say what an agent may do, and with what.' : 'Who may reach what. Nothing is allowed until a policy says so.', right: tabs(cx, policies ? 'policies' : 'agents'), body: one ? editor(cx) : policies ? list(cx) : agents(cx) })
  },
}
