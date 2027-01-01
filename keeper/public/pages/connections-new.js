// Connecting something: which kind, the form, done.  #/connections/new  and  #/connections/new/<kind>
import { del, post, put } from '../lib/api.js'
import { did, icon } from '../lib/ui.js'
import { html } from '../lib/view.js'
import { sentence } from './connections-forms.js'
import { sign } from './connections-brands.js'
import { appPassword, firstPart, firstStep } from './connections-sign.js'
import { LOCKED, NOT_YET, mayForm, nameHere, names, startOf, valueField, whoForm, wrongOf } from './connections-parts.js'

const signs = (k) => k.signs === 'github' || k.signs === 'service'
const PARTS = [['press', 'Just sign in', 'Press Connect, sign in there, done.', signs], ['key', 'With a key or password', 'You copy it from the service.', (k) => !signs(k) && !k.own], ['own', 'Your own kinds', '', (k) => k.own]]
/** What those with a press are for, so that a long list is quickly read. */
const FOR = [['posts', 'Videos and posts'], ['plans', 'Plans and notes'], ['code', 'Code and websites'], [undefined, 'Anything else']]
export const back = (href, words) => html`<a href=${href} aria-label=${words} class="btn cnb">${icon('back', 20, 2)}</a>`

export function chooseKind(cx) {
  const q = (cx.state.kq ?? '').trim().toLowerCase()
  const tiles = (l) => html`<div class="cng">${l.map((k) => html`<a class="cnk" key=${k.id} href=${cx.href('connections', { sub: ['new', k.id] })}>${sign(k.icon, 44)}<span><b class="el">${k.name}</b><span class="sm el">${k.about}</span>${k.usable ? '' : html`<span class="sm">Only kept, not used yet</span>`}</span></a>`)}</div>`
  const all = cx.data.kinds.filter((k) => !k.app && !k.old && `${k.name} ${k.about}`.toLowerCase().includes(q))
  return html`<div class="cnp"><div class="cnh">${back(cx.href('connections'), 'All extensions')}<h1>What do you want to connect?</h1><label class="vh" for="ck">Search</label><input id="ck" class="fd" type="search" placeholder="Search" value=${cx.state.kq ?? ''} oninput=${(e, el) => cx.set({ kq: el.value })}></div>
${PARTS.map(([g, name, line, is]) => { const l = all.filter(is); return l.length ? html`<section key=${g} class="cnpt"><h2 class="h2">${name}</h2>${line ? html`<span class="sm">${line}</span>` : ''}${g === 'press' ? FOR.map(([p, words]) => { const some = l.filter((k) => k.part === p).sort((a, b) => (b.signs === 'github') - (a.signs === 'github')); return some.length ? html`<h3 class="lab" key=${words}>${words}</h3>${tiles(some)}` : '' }) : tiles(l)}</section>` : '' })}
${all.length ? '' : html`<p class="asn" role="status">No service like that here. You can make a kind of your own for it.</p>`}
<a class="cnk cno" key="else" href=${cx.href('connections', { sub: 'kind' })}>${sign('spark', 44)}<span><b>Something else</b><span class="sm">Make your own kind: an icon, a form and a guide.</span></span></a></div>`
}

/** The form that is open. A secret is only in here, and goes when the page does. */
let form = null
export const forget = () => { form = null }
function begin(cx, kind) {
  let name = kind.name
  for (let i = 2; cx.data.connections.some((x) => x.name.toLowerCase() === name.toLowerCase()); i++) name = `${kind.name} ${i}`
  form = { kind: kind.id, name, values: startOf(kind), guide: kind.guide, may: kind.always ? 'ask' : 'look', who: new Set(cx.data.creatures.filter((c) => String(c.id) === String(cx.sub[2])).map((c) => c.id)), wrong: {}, fail: '', tried: false, busy: false, done: null }
  form.named = form.name
}
/** So that several accounts of one service can be told apart: a mailbox is called by its address, a second account by its user name, until somebody writes another name. */
function nameFrom(cx, kind, f) {
  if (f.name !== f.named || kind.group !== 'accounts') return
  const by = kind.fields.find((x) => x.type === 'email') ?? (cx.data.connections.some((x) => x.kind === kind.id) ? kind.fields.find((x) => x.id === 'user') : null), v = String(f.values[by?.id] ?? '').trim().slice(0, 60)
  if (v && !cx.data.connections.some((x) => x.name.toLowerCase() === v.toLowerCase())) f.name = f.named = v
}
async function save(cx, kind, anyway) {
  const f = form
  if (f.busy) return
  const show = (o) => { if (form === f) { Object.assign(f, o); cx.draw() } }
  const stop = (o) => { show({ busy: false, ...o }); cx.el.querySelector('.cnp [aria-invalid]')?.focus() }
  if (!f.name.trim()) return stop({ wrong: { '': 'Give it a name.' } })
  if (cx.data.connections.some((x) => x.name.toLowerCase() === f.name.trim().toLowerCase())) return stop({ wrong: { '': 'You have an extension of this name already.' } })
  const set = { kind: kind.id, name: f.name.trim(), values: f.values, guide: f.guide, may: f.may }
  let found = null
  show({ busy: true, wrong: {}, fail: '', tried: false })
  try {
    if (kind.usable && !anyway && !kind.signs) { const { test } = await post('/connections/test', set); if (!test.ok) return stop({ again: true, tried: !test.field, ...(test.field ? { wrong: { [test.field]: `${test.say} Nothing was saved.` } } : { fail: test.say }) }); found = test }
    const { id } = await post('/connections', set), who = cx.data.creatures.filter((c) => f.who.has(c.id)), given = [], bad = []
    f.values = {}
    let note = ''
    for (const c of who) try { note = (await put(`/connections/${id}/creatures/${c.id}`, { give: true })).note ?? note; given.push(nameHere(c)) } catch (err) { bad.push(`${nameHere(c)}: ${err.message}`) }
    if (kind.signs && !bad.length) { forget(); return cx.go('connections', { sub: id }) }
    // so that the list knows that it answered
    if (kind.usable && !anyway && !kind.signs) post(`/connections/${id}/test`).catch(() => {})
    show({ busy: false, done: { id, name: set.name, given, bad, note, found } })
    cx.el.querySelector('.cnok b, h1')?.focus()
  } catch (err) {
    if (err.status === 401) return
    const wrong = err.body?.wrong
    stop(wrong ? { wrong: Object.fromEntries(kind.fields.filter((x) => wrong[x.id]).map((x) => [x.id, wrongOf(x, wrong[x.id])])) } : { fail: sentence(err.message) })
  }
}
/** Those that came with the app and can be tried: a short form that checks while it saves. All the rest of it can wait. */
const simple = (kind) => kind.usable && !kind.own && !kind.signs
function checked(cx, kind, d) {
  const again = async () => { if (!await did(() => del(`/connections/${d.id}`), 'It is taken away again. Put in the other one.')) return; forget(); void cx.reload() }
  return html`<div class="cnp cnkn" key="checked">${head(cx, kind)}<section class="bx cnkf"><p class="cnok" role="status">${icon('check', 20, 2.2)}<span><b tabindex="-1">${d.name} is connected</b><span class="sm">${d.found ? d.found.say : 'It was not tried, so whether it works shows when it is used.'}${d.given.length ? ` ${names(d.given)} can use it from the next wake.` : ''}</span></span></p>${d.found?.warn ? html`<p class="cnn">${icon('warn', 18)}<span>${d.found.warn}</span></p>` : ''}${d.bad.map((b) => html`<p class="aiw" role="alert">${sentence(b)}</p>`)}
<div class="tg">${d.given.length ? html`<a class="btn pri" href=${cx.href('home', { c: cx.sub[2] })}>Go to ${names(d.given)}</a>` : ''}<a class=${d.given.length ? 'btn' : 'btn pri'} href=${cx.href('connections', { sub: d.id })}>Choose who may use it</a><button type="button" class="btn" onclick=${again}>${d.found?.warn ? 'Use another key' : 'Undo'}</button></div></section></div>`
}
const head = (cx, kind) => html`<div class="cnh">${back(cx.href('connections', { sub: 'new' }), 'Choose another kind')}${sign(kind.icon, 52)}<div><h1>${kind.name}</h1><p class="sm">${kind.about}</p></div></div>`
function keyForm(cx, kind) {
  const f = form, set = (o) => { Object.assign(f, o); cx.draw() }, shown = kind.fields.filter((x) => !x.made)
  const line = (x) => valueField(x, { plain: true, value: f.values[x.id], wrong: f.wrong[x.id] ?? '', set: (v) => { f.values[x.id] = v; nameFrom(cx, kind, f); set({ wrong: { ...f.wrong, [x.id]: '' } }) } })
  // a value that is seldom needed waits below, and comes up when something is wrong with it
  const up = shown.filter((x) => f.wrong[x.id] || x.needed && !startOf(kind)[x.id]), rest = shown.filter((x) => !up.includes(x)), step = kind.id === 'mail' ? appPassword(f.values.email) : firstStep(kind, f.values.address)
  return html`<form class="cnp cnkn" key=${`key-${kind.id}`} novalidate onsubmit=${(e) => { e.preventDefault(); void save(cx, kind, false) }}>${head(cx, kind)}
<section class="bx cnkf">${step ? html`<ol class="cnst"><li>${step}</li><li>Put it in here.</li></ol>` : ''}${up.map(line)}
${f.fail ? html`<p class="aiw" role="alert">${f.fail}</p>` : ''}<button type="submit" class="btn pri" ?disabled=${f.busy}>${f.busy ? 'Checking' : f.again ? 'Check again' : 'Check and save'}</button>${f.tried ? html`<button type="button" class="btn" ?disabled=${f.busy} onclick=${() => save(cx, kind, true)}>Keep it anyway</button>` : ''}
<details class="cnmr" ?open=${!!f.wrong['']}><summary>More settings</summary>${valueField({ id: '', name: 'Name', type: 'text', needed: true, hint: 'What you call it. The agents see this name.' }, { plain: true, value: f.name, wrong: f.wrong[''] ?? '', set: (v) => set({ name: v, wrong: { ...f.wrong, '': '' } }) })}${rest.map(line)}<h2 class="lab">What may they do with it?</h2>${mayForm(f.may, (may) => set({ may }), kind.always)}
<div class="cnu"><h2 class="lab"><label for="cg">Guide</label></h2><p class="sm">What it is and how to use it, in your words. The agent reads this first.</p><textarea id="cg" class="fd mn" maxlength="6000" spellcheck="false" value=${f.guide} oninput=${(e, el) => set({ guide: el.value })}></textarea></div></details></section>
<p class="sm cnlk">Locked on your own computer. No agent ever sees it.${kind.group === 'accounts' ? ' Better not your own private account: what agents do there shows your name.' : ''}</p></form>`
}
export function newForm(cx) {
  const kind = cx.data.kinds.find((k) => k.id === cx.sub[1])
  if (!kind) return html`<div class="none"><h1>There is no such kind</h1><p>It may have been removed.</p><a class="btn pri" href=${cx.href('connections', { sub: 'new' })}>Choose another</a></div>`
  if (form?.kind !== kind.id) begin(cx, kind)
  const f = form, set = (o) => { Object.assign(f, o); cx.draw() }
  if (f.done) {
    const d = f.done
    if (simple(kind)) return checked(cx, kind, d)
    return html`<section class="cnd" key="done">${sign(kind.icon, 84)}<h1 tabindex="-1">${d.name} is ${kind.usable ? 'connected' : 'kept'}</h1><p class="lead">${kind.usable ? (d.given.length ? `${names(d.given)} ${d.note ? (d.given.length === 1 ? 'has it now.' : 'have it now.') : 'can use it from the next wake.'}` : 'Nobody has it yet. Tick someone when you like.') : NOT_YET}</p>${d.note ? html`<p class="asn">${sentence(d.note)}</p>` : ''}${d.bad.map((b) => html`<p class="aiw" role="alert">${sentence(b)}</p>`)}<div class="tg"><a class="btn pri" href=${cx.href('connections')}>See all extensions</a><a class="btn" href=${cx.href('connections', { sub: d.id })}>Look at this one</a></div></section>`
  }
  if (simple(kind)) return keyForm(cx, kind)
  const own = kind.own ? html`<a class="tx" href=${cx.href('connections', { sub: ['kind', kind.id] })}>Change this kind</a>` : ''
  return html`<form class="cnp" key="form" novalidate onsubmit=${(e) => { e.preventDefault(); void save(cx, kind, false) }}><div class="cnh">${back(cx.href('connections', { sub: 'new' }), 'Choose another kind')}${sign(kind.icon, 52)}<div><h1>${kind.name}</h1><p class="sm">${kind.about}</p></div>${own}</div>
${kind.usable ? '' : html`<p class="cnn">${icon('warn', 18)}<span>${NOT_YET}</span></p>`}
<div class="cnc"><section class="bx cnv">${firstPart(kind)}<h2 class="h2">${kind.first ? 'Then fill this in' : 'Values'}</h2>${valueField({ id: '', name: 'Name', type: 'text', needed: true, hint: 'What you call it. The agents see this name.' }, { value: f.name, wrong: f.wrong[''] ?? '', set: (v) => set({ name: v, wrong: { ...f.wrong, '': '' } }) })}${kind.fields.filter((x) => !x.made).map((x) => valueField(x, { value: f.values[x.id], wrong: f.wrong[x.id] ?? '', set: (v) => { f.values[x.id] = v; nameFrom(cx, kind, f); set({ wrong: { ...f.wrong, [x.id]: '' } }) } }))}</section>
<section class="bx cnu"><h2 class="h2"><label for="cg">Guide</label></h2><p class="sm">What it is and how to use it, in your words. The agent reads this first.</p><textarea id="cg" class="fd mn" maxlength="6000" spellcheck="false" value=${f.guide} oninput=${(e, el) => set({ guide: el.value })}></textarea></section>
<section class="cna">${kind.usable ? html`<h2 class="lab">What may they do with it?</h2>${mayForm(f.may, (may) => set({ may }), kind.always)}${f.may === 'alone' ? html`<p class="asn">Whoever has to ask you first with everything still does. You can change that for each once it is connected.</p>` : ''}<h2 class="lab">Who may use it</h2>${whoForm(cx.data.creatures, (c) => f.who.has(c.id), (c, on) => { if (on) f.who.add(c.id); else f.who.delete(c.id); cx.draw() })}` : ''}
${kind.group === 'accounts' ? html`<p class="cnn">${icon('warn', 18)}<span>Better not your own private account. What it does there shows your name.</span></p>` : ''}
${f.fail ? html`<p class="aiw" role="alert">${f.fail}</p>` : ''}
<button type="submit" class="btn pri" ?disabled=${f.busy}>${f.busy ? (kind.usable && !kind.signs ? 'It is being tried' : 'It is being locked') : kind.signs ? 'Lock it, then sign in' : kind.usable ? 'Test it, then lock it' : 'Lock it away'}</button>${f.tried ? html`<button type="button" class="btn" ?disabled=${f.busy} onclick=${() => save(cx, kind, true)}>Keep it anyway</button>` : ''}
<p class="sm">${LOCKED}</p></section></div></form>`
}
