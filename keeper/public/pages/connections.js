// What they can reach: every connection and who may use it. #/connections/new connects another, #/connections/<id> is one,
// #/connections/kind makes a kind of one's own. A secret goes out once and never comes back: of a saved one only its end is known.
import { del, get, patch, post, put } from '../lib/api.js'
import { creature } from '../lib/creature.js'
import { byId, house } from '../lib/house.js'
import { menuFor, openCx } from '../lib/menu.js'
import { empty } from '../lib/parts.js'
import { DAY, date, dayKey } from '../lib/time.js'
import { ask, dialog, did, icon, isPhone, pick, say } from '../lib/ui.js'
import { html } from '../lib/view.js'
import { forgetTiles, goesToo, noteSignIns } from '../lib/extension-tiles.js'
import { firstCard } from '../lib/extension-strip.js'
import { pictureOf } from '../lib/link-cards.js'
import { chat, roomWith, startChat, typed } from '../lib/chat.js'
import { frame } from './app-frame.js'
import { field, sentence } from './connections-forms.js'
import { sign } from './connections-brands.js'
import { back, chooseKind, forget, newForm } from './connections-new.js'
import { madePart, moneyPart, usesOf } from './connections-uses.js'
import { forgetKind, kindForm } from './connections-kind.js'
import { logins } from './connections-logins.js'
import { extensionTabs } from './extensions-tabs.js'
import { signPart, stopSign } from './connections-sign.js'
import { connectGithub, githubPart, githubRules, isGithub, loadProjects, unwatch } from './connections-github.js'
import { againPart, alwaysSo, connectPress, forgetTyped, guideFold, pressKind, stopPress } from './connections-press.js'
import { LOCKED, NOT_YET, guideText, mayForm, nameHere, names, valueField, whoForm, wrongOf } from './connections-parts.js'

const WIDE = 4 // so many have a column each; with more, or on a phone, one is chosen
const GROUPS = [['accounts', 'Accounts'], ['make', 'To make things'], ['tools', 'Tools'], ['own', 'Your own']]
const tried = (at) => { const d = dayKey(at), now = Date.now(); return d === dayKey(now) ? 'today' : d === dayKey(now - DAY) ? 'yesterday' : `on ${date(at)}` }

// ---- who may use one. A tick is shown at once, and taken back when it did not work
const has = (cx, x, c) => cx.state.marks?.[`${x.id} ${c.id}`] ?? x.who.some((w) => w.id === c.id)
async function give(cx, x, c, on) {
  const k = `${x.id} ${c.id}`, mark = (v) => { const { [k]: _, ...rest } = cx.state.marks ?? {}; cx.set({ marks: v === undefined ? rest : { ...rest, [k]: v } }) }
  mark(on)
  const r = await did(() => put(`/connections/${x.id}/creatures/${c.id}`, { give: on }), (v) => (on ? (v.note ? `${nameHere(c)} has ${x.name} now. ${sentence(v.note)}` : `${nameHere(c)} can use ${x.name} from its next wake.`) : `${nameHere(c)} can’t use ${x.name} any more.`))
  if (r) await cx.reload()
  mark(undefined)
}
/** What one that has it may do with it. */
const word = (cx, x, c) => (!has(cx, x, c) ? '' : c.old ? 'after its update' : x.signs === 'github' ? 'has it' : x.may === 'look' ? 'only looks' : x.may === 'ask' || c.asks ? 'asks you first' : 'acts alone')

// ---- all of them
function list(cx) {
  const { connections, creatures, kinds } = cx.data, s = cx.state, about = (x) => kinds.find((k) => k.id === x.kind)
  const group = (x) => about(x)?.group ?? 'own', groups = GROUPS.map(([id, name]) => ({ id, name, n: connections.filter((x) => group(x) === id).length })).filter((g) => g.n), q = (s.q ?? '').trim().toLowerCase()
  const rows = connections.filter((x) => (!s.group || group(x) === s.group) && `${x.name} ${x.kindName} ${about(x)?.about ?? ''}`.toLowerCase().includes(q))
  // accounts of one service stand together, under its name
  const services = [...new Set(rows.map((x) => x.kind))].map((kind) => ({ kind, all: rows.filter((x) => x.kind === kind), head: about({ kind })?.group === 'accounts' && about({ kind }).usable }))
  const one = isPhone() || creatures.length > WIDE, me = creatures.find((c) => String(c.id) === String(s.who ?? cx.creature?.id ?? house.chosen)) ?? creatures[0], cols = one ? (me ? [me] : []) : creatures
  const cell = (x, c) => html`<label class="cnt1" key=${`c-${c.id}`}><input type="checkbox" ?checked=${has(cx, x, c)} aria-label=${`${nameHere(c)} may use ${x.name}`} onchange=${(e, el) => give(cx, x, c, el.checked)}><span class="sm">${word(cx, x, c) || 'no'}</span></label>`
  const chips = [{ id: null, name: 'All', n: connections.length }, ...groups]
  const choose = one && creatures.length > 1 ? html`<div class="tg cnwho" key="who"><span class="asn">Who may use it</span>${creatures.length <= WIDE ? html`<div role="group" aria-label="Agent" class="tg">${creatures.map((c) => html`<button type="button" class="ch" aria-pressed=${String(c === me)} onclick=${() => cx.set({ who: c.id })}>${byId(c.id) ? creature(byId(c.id), 22, { awake: true }) : ''}${nameHere(c)}</button>`)}</div>` : pick({ label: 'Agent', value: me?.id, options: creatures.map((c) => ({ value: c.id, label: nameHere(c) })), onchange: (v) => cx.set({ who: v }) })}</div>` : ''
  return frame(cx, { tabs: extensionTabs(cx, 'services'), title: 'What they can reach', line: 'Accounts, services and keys. Set one up once, then tick who gets it.', right: connections.length ? html`<a class="btn pri" href=${cx.href('connections', { sub: 'new' })}>Add an extension</a>` : '', body: !connections.length
    ? html`${empty('Nothing is connected yet', 'An agent thinks, writes and makes files by itself. To post, build or play somewhere else it needs an extension.', html`<a class="btn pri" href=${cx.href('connections', { sub: 'new' })}>Add an extension</a>`)}${logins(cx)}`
    : html`<div class="tg cns" key="show">${groups.length > 1 ? html`<div role="group" aria-label="Show" class="cnch">${chips.map((g) => html`<button type="button" class="ch" aria-pressed=${String((s.group ?? null) === g.id)} onclick=${() => cx.set({ group: g.id })}>${g.name} <span>${g.n}</span></button>`)}</div>` : ''}<label class="vh" for="cq">Search extensions</label><input id="cq" class="fd" type="search" placeholder="Search extensions" value=${s.q ?? ''} oninput=${(e, el) => cx.set({ q: el.value })}></div>${choose}
<section key="rows" class="cnls" style=${`--n:${cols.length || 1}`}>${one ? '' : html`<div class="cnrow cnhd" key="head"><span class="lab">Extension</span><span class="lab">What it gives</span>${cols.map((c) => html`<span class="cnn2">${byId(c.id) ? creature(byId(c.id), 26, { awake: true }) : ''}<span class="el">${nameHere(c)}</span></span>`)}<span></span></div>`}
${services.map((v) => html`${v.head ? html`<div class="cnsv" key=${`s-${v.kind}`}><h2 class="lab">${v.all[0].kindName}</h2>${v.all.length > 1 ? html`<span class="sm">${v.all.length} accounts</span>` : ''}<a class="tx" href=${cx.href('connections', { sub: ['new', v.kind] })} aria-label=${`Another account of ${v.all[0].kindName}`}>Another account</a></div>` : ''}${v.all.map((x) => html`<div class="cnrow" key=${x.id} data-cx="connection" data-id=${x.id}><a class="cnname" href=${cx.href('connections', { sub: x.id })}>${sign(x.icon, 42)}<span><b class="el">${x.name}</b>${x.name === x.kindName ? html`<span class="sm el mo">${about(x)?.about ?? ''}</span>` : html`<span class="sm el">${x.kindName}</span>`}${x.silent === 'ended' ? html`<span class="sm cnneed">Its sign-in has ended. Sign in again</span>` : x.silent === 'refused' ? html`<span class="sm cnbad">It says no to what is asked</span>` : x.test && !x.test.ok ? html`<span class="sm cnbad">Didn’t work when it was tried</span>` : ''}</span></a><span class="el dk cnab">${about(x)?.about ?? ''}</span>${x.usable ? cols.map((c) => cell(x, c)) : html`<span class="sm cnall">Only kept here, not used yet</span>`}<a class="dk cngo" href=${cx.href('connections', { sub: x.id })} aria-label=${`Open ${x.name}`}>${icon('next', 20)}</a></div>`)}`)}
${rows.length ? '' : html`<p class="asn" role="status">No extension like that yet.</p>`}</section>${logins(cx)}` })
}

// ---- one of them
const fresh = () => ({ values: {}, wrong: {}, fail: '', guide: null, edit: false, busy: '' })
async function saveValues(cx, x) {
  const d = cx.state.d
  cx.set({ d: { ...d, busy: 'values', wrong: {}, fail: '' } })
  try {
    await patch(`/connections/${x.id}`, { values: d.values })
    say('Saved.'); cx.state.d = { ...fresh(), guide: d.guide, edit: d.edit }; await cx.reload(); void test(cx, x)
  } catch (err) {
    const w = err.body?.wrong
    cx.set({ d: { ...d, busy: '', ...(w ? { wrong: Object.fromEntries(x.fields.filter((f) => w[f.id]).map((f) => [f.id, wrongOf(f, w[f.id])])) } : { fail: sentence(err.message) }) } })
    cx.el.querySelector('[aria-invalid]')?.focus()
  }
}
async function test(cx, x) {
  if (!x.usable) return
  cx.set({ d: { ...cx.state.d, busy: 'test' } })
  const r = await did(() => post(`/connections/${x.id}/test`))
  if (r) say(`${x.name}: ${r.test.say}`, { bad: !r.test.ok })
  cx.state.d.busy = ''
  await cx.reload()
}
async function rename(cx, x) {
  let name = x.name, fail = ''
  const ok = await dialog({ label: 'What do you call it?', view: (close, redraw) => html`<h2 class="dlh">What do you call it?</h2><form novalidate onsubmit=${async (e) => { e.preventDefault(); try { if (!name.trim()) throw new Error('Give it a name.'); await patch(`/connections/${x.id}`, { name: name.trim() }); close(true) } catch (err) { fail = sentence(err.message); redraw() } }}>${field({ id: 'crn', label: 'Name', value: name, max: 60, wrong: fail, hint: 'The agents see this name.', oninput: (v) => { name = v; fail = ''; redraw() } })}<div class="dlb"><button type="button" class="btn" onclick=${() => close()}>Keep it as it is</button><button type="submit" class="btn pri">Save</button></div></form>` })
  if (ok) void cx.reload()
}
const atGoogle = (x) => ['youtubeapp', 'gcal', 'youtube'].includes(x.kind)
/** What removing ends elsewhere: Google ends all that one account allowed Evoflock, and nobody here knows which accounts are the same. */
const endsToo = (cx, x) => {
  if (!atGoogle(x)) return 'The account itself stays as it is.'
  const more = x.kind === 'youtube' ? [] : cx.data.connections.filter((y) => y.id !== x.id && (y.kind === 'youtubeapp' || y.kind === 'gcal'))
  return `Evoflock’s access at Google ends too, and your account stays as it is.${more.length ? ` If ${names(more.map((y) => y.name))} ${more.length === 1 ? 'uses' : 'use'} the same Google account, you sign in there again.` : ''}`
}
/** Where Evoflock is taken off at the service itself, which removing here does not do. */
const leaveAt = (x) => (/^https:\/\//.test(x.adds?.leave ?? '') ? html` To take Evoflock off at ${x.adds.name} as well, <a class="tx" href=${x.adds.leave} target="_blank" rel="noopener noreferrer">open its page for that</a>.` : '')
async function remove(cx, x) {
  const who = x.who.map(nameHere)
  if (await ask({ title: `Remove ${x.name}?`, text: html`Its key is deleted here${who.length ? `, and ${names(who)} can’t use it any more` : ''}. ${goesToo(x)}${endsToo(cx, x)}${leaveAt(x)}`, yes: 'Remove it', no: 'Keep it', red: true }) && await did(() => del(`/connections/${x.id}`), (r) => `${x.name} is removed.${r?.note ? ` ${r.note}` : ''}`)) { if (cx.sub[0]) cx.go('connections'); else void cx.reload() }
}
const items = (cx, x) => [!cx.sub[0] && { icon: 'open', text: 'Open it', do: () => cx.go('connections', { sub: x.id }) }, x.usable && { icon: 'play', text: 'Try it', key: 't', do: () => { cx.state.d ??= fresh(); void test(cx, x) } }, { icon: 'pen', text: 'Rename it', do: () => rename(cx, x) }, '-', { icon: 'trash', text: 'Remove it', bad: true, do: () => remove(cx, x) }].filter(Boolean)
function asks(cx, x) {
  const l = cx.data.creatures.filter((c) => has(cx, x, c))
  if (x.may !== 'alone' || !l.length) return ''
  // shown at once, also while an older answer still comes in, and taken back when it did not work
  const asking = (c) => cx.state.asking?.[c.id] ?? c.asks, mark = (c, v) => { const { [c.id]: _, ...rest } = cx.state.asking ?? {}; cx.set({ asking: v === undefined ? rest : { ...rest, [c.id]: v } }) }
  const set = async (c, v) => { mark(c, v); if (await did(() => put(`/connections/creatures/${c.id}`, { asks: v }), v ? `${nameHere(c)} asks you first now.` : `${nameHere(c)} doesn’t ask any more.`)) await cx.reload(); mark(c, undefined) }
  return html`<section><h2 class="lab">Ask me first</h2><p class="asn">Before it sends, pays or changes anything. This is for all its extensions.</p><div class="cnw">${l.map((c) => html`<label key=${`a-${c.id}`}>${byId(c.id) ? creature(byId(c.id), 36, { awake: true }) : ''}<span class="el">${nameHere(c)}</span><span class="sm">${asking(c) ? 'asks you first' : 'acts alone'}</span><input type="checkbox" aria-label=${`${nameHere(c)} asks me first`} ?checked=${asking(c)} onchange=${(e, el) => set(c, el.checked)}></label>`)}</div></section>`
}
const whoList = (cx, x) => whoForm(cx.data.creatures, (c) => has(cx, x, c), (c, on) => give(cx, x, c, on), (c) => word(cx, x, c))
/** Nobody had a tick when its page was opened, as after connecting it: then this is asked first, and stays there until one leaves. */
const asksWho = (cx, x) => (cx.state.first?.id === x.id ? cx.state.first : (cx.state.first = { id: x.id, on: x.usable && !x.who.length && cx.data.creatures.length > 0 })).on
const whoFirst = (cx, x) => (asksWho(cx, x) ? html`<section class="bx cnfw" key="first"><div><h2 class="h2">Which agents may use it?</h2><p class="sm">${cx.data.creatures.some((c) => has(cx, x, c)) ? 'You can change that here at any time.' : 'None can yet. Tick each one that may.'}</p></div>${whoList(cx, x)}</section>` : '')
const whoSide = (cx, x) => (asksWho(cx, x) ? '' : html`<section><h2 class="lab">Who may use it</h2>${whoList(cx, x)}</section>`)
/** An account at GitHub has no values to type: its projects stand there. */
function github(cx, x) {
  return html`<div class="cnc two" key="github"><div class="cnx">${githubPart(cx, x, () => test(cx, x))}${guideFold(x.guide)}</div><aside class="cna">${whoSide(cx, x)}${githubRules()}${madePart(cx, x)}</aside></div>`
}
/** One where somebody signed in: no values to type either, only what may be done with it. */
function pressed(cx, x, may) {
  const kind = cx.data.kinds.find((k) => k.id === x.kind)
  const trust = async (v) => { if (await did(() => patch(`/connections/${x.id}`, { values: { trust: v } }), v ? 'Tools that only read need no yes any more.' : 'Every tool waits for what you allow here.')) await cx.reload(); else cx.draw() }
  return html`<div class="cnc two" key="pressed"><div class="cnx"><section class="bx cnv"><h2 class="h2">What may they do with it?</h2>${may()}${x.fields.some((f) => f.id === 'trust') ? html`<label class="cny"><input type="checkbox" ?checked=${x.values.trust === true} onchange=${(e, el) => trust(el.checked)}><span>Believe it when it says that a tool only reads</span></label>` : ''}${x.values.owner && x.values.owner !== x.name ? html`<p class="sm">Signed in as ${x.values.owner}.</p>` : ''}${kind ? againPart(cx, x, kind, () => test(cx, x)) : ''}</section>${guideFold(x.guide)}</div><aside class="cna">${whoSide(cx, x)}${asks(cx, x)}${kind ? alwaysSo(kind.press.always) : ''}${moneyPart(cx, x)}${madePart(cx, x)}</aside></div>`
}
/** What is chosen once for a connection, such as an organization or a team, asked of its service beside the page. */
async function loadChoices(cx, id) {
  try { const r = await get(`/extension-choices?connection=${encodeURIComponent(id)}`); if (cx.sub[0] === id) cx.set({ which: { id, choices: r.choices } }) } catch (err) { if (err.status !== 401 && cx.sub[0] === id) cx.set({ which: { id, choices: [] } }) }
}
/** The person's own things at the service, asked beside the page. A sentence to try goes into the chat box of an agent that may use the connection: nothing is sent by the press. */
async function loadFirst(cx, id) {
  try { const r = await get(`/extension-first?connection=${encodeURIComponent(id)}`); if (cx.sub[0] === id) cx.set({ own: { id, first: r.first } }) } catch (err) { if (err.status !== 401 && cx.sub[0] === id) cx.set({ own: { id, first: null } }) }
}
function ownThings(cx, x) {
  const o = cx.state.own, c = cx.data.creatures.find((y) => has(cx, x, y) && byId(y.id)?.alive)
  if (!x.adds?.first || o?.id !== x.id || !o.first) return ''
  const say = c && (async (words) => { if (!chat.loaded) await startChat(); const r = roomWith(c.id); if (r) typed(r.id, words); await cx.talkTo({ creature: c.id }) })
  return firstCard(o.first, { sign: sign(x.icon, 22), picture: pictureOf, say })
}
function whichOne(cx, x) {
  const w = cx.state.which
  if (!x.adds?.chooses || w?.id !== x.id || !w.choices.length) return ''
  const set = async (c, value) => { if (await did(() => post('/extension-choices', { connection: x.id, name: c.key, value }), `${c.name} is chosen.`)) forgetTiles(); await loadChoices(cx, x.id) }
  const one = (c) => (c.options.length === 1 && c.chosen !== null ? html`<span class="sm">${c.options[0].show}, the only one</span>`
    : c.options.length ? html`<select id=${`wh-${c.key}`} class="fd" onchange=${(_e, s) => set(c, s.value)}>${c.chosen === null ? html`<option value="" selected disabled>Choose one</option>` : ''}${c.options.map((o) => html`<option value=${o.value} ?selected=${o.value === c.chosen}>${o.show}</option>`)}</select>`
    : html`<span class="sm">${c.old ? `${x.name} does not answer right now.` : 'Nothing to choose from yet.'}</span>`)
  const open = w.choices.some((c) => c.chosen === null)
  return html`<section class="bx cnv" key="which"><h2 class="h2">Which one?</h2><p class="sm">${open ? `Until you choose, ${x.adds.name} shows nothing on Home.` : `What ${x.adds.name} shows here is of this one.`}</p>${w.choices.map((c) => html`<div class="cnwh" key=${c.key}><label class="lab" for=${`wh-${c.key}`}>${c.name}</label>${one(c)}</div>`)}</section>`
}
function detail(cx) {
  const x = cx.data.connections.find((y) => y.id === cx.sub[0])
  if (!x) return html`<div class="none"><h1>This extension is gone</h1><p>It may have been removed.</p><a class="btn pri" href=${cx.href('connections')}>See all extensions</a></div>`
  const d = cx.state.d ??= fresh(), set = (o) => cx.set({ d: { ...cx.state.d, ...o } }), t = x.test, secret = (f) => f.type === 'secret' || f.type === 'key'
  const may = () => mayForm(d.may ?? x.may, async (may) => { set({ may }); await did(() => patch(`/connections/${x.id}`, { may }), 'Saved.'); await cx.reload(); set({ may: undefined }) }, x.always, x.kind)
  const saveGuide = async () => { if (await did(() => patch(`/connections/${x.id}`, { guide: d.guide }), 'The guide is saved.')) { set({ guide: null, edit: false }); void cx.reload() } }
  const state = !x.usable ? '' : d.busy === 'test' ? html`<span class="mds" role="status">It is being tried</span>` : html`<span class=${`mds ${t ? (t.ok ? 'ok' : 'bad') : ''}`}>${t ? icon(t.ok ? 'check' : 'warn', 18, 2.2) : ''}${t ? `${t.ok ? 'Works' : 'Didn’t work'}, tried ${tried(t.at)}` : 'Not tried yet'}</span>`
  return html`<div class="cnp" key="one" data-cx="connection" data-id=${x.id}><div class="cnh">${back(cx.href('connections'), 'All extensions')}${sign(x.icon, 58)}<div><h1>${x.name}</h1><p class="sm">${x.kindName}</p></div>${state}${x.usable ? html`<button type="button" class="btn" ?disabled=${!!d.busy} onclick=${() => test(cx, x)}>Try it</button>` : ''}<button type="button" class="btn cnb" aria-label=${`More for ${x.name}`} aria-haspopup="menu" onclick=${(e, b) => { const r = b.getBoundingClientRect(); openCx(b, r.left, r.bottom + 6) }}>•••</button></div>
${x.silent === 'ended' ? html`<p class="cnn cnout" role="status">${icon('warn', 18)}<span><b>The sign-in has ended.</b> Until you sign in again, agents can’t use ${x.name}, and its tiles and cards show what stood there before.</span>${x.signs ? html`<button type="button" class="btn" onclick=${() => { cx.set({ again: true }); requestAnimationFrame(() => document.querySelector('.ghg')?.scrollIntoView({ block: 'center' })) }}>Sign in again</button>` : ''}</p>` : x.silent === 'refused' ? html`<p class="cnn" role="status">${icon('warn', 18)}<span><b>${x.name} says no to what is asked.</b> Its tiles and cards show what stood there before. “Try it” says more.</span></p>` : ''}
${x.usable ? (t && !t.ok ? html`<p class="cnn">${icon('warn', 18)}<span>${t.say}</span></p>` : '') : html`<p class="cnn">${icon('warn', 18)}<span>${NOT_YET}</span></p>`}
${whoFirst(cx, x)}
${whichOne(cx, x)}
${ownThings(cx, x)}
${x.signs === 'github' ? github(cx, x) : x.signs === 'service' ? pressed(cx, x, may) : html`${signPart(cx, x, () => test(cx, x))}
<div class="cnc"><form class="bx cnv" novalidate onsubmit=${(e) => { e.preventDefault(); void saveValues(cx, x) }}><h2 class="h2">Values</h2>${x.fields.filter((f) => !f.made).map((f) => valueField(f, { value: d.values[f.id] ?? (secret(f) ? '' : x.values[f.id] ?? (f.type === 'yesno' ? false : '')), saved: secret(f) && x.values[f.id] ? x.values[f.id] : null, wrong: d.wrong[f.id] ?? '', set: (v) => set({ values: { ...cx.state.d.values, [f.id]: v }, wrong: { ...d.wrong, [f.id]: '' } }) }))}${d.fail ? html`<p class="aiw" role="alert">${d.fail}</p>` : ''}<button type="submit" class="btn pri" ?disabled=${!Object.keys(d.values).length || !!d.busy}>${Object.keys(d.values).length ? 'Save the changes' : 'Nothing changed'}</button><p class="sm">${LOCKED}</p></form>
<section class="bx cnu"><div class="tg cngd"><h2 class="h2">Guide</h2><div class="sg" role="group" aria-label="Guide"><button type="button" class="ch" aria-pressed=${String(!d.edit)} onclick=${() => set({ edit: false })}>Read</button><button type="button" class="ch" aria-pressed=${String(d.edit)} onclick=${() => set({ edit: true, guide: d.guide ?? x.guide })}>Edit</button></div></div>
${d.edit ? html`<label class="vh" for="gd">Guide text</label><textarea id="gd" class="fd mn" maxlength="6000" spellcheck="false" value=${d.guide} oninput=${(e, el) => set({ guide: el.value })}></textarea><button type="button" class="btn pri" ?disabled=${d.guide === x.guide} onclick=${saveGuide}>Save the guide</button>` : html`<div class="cngt">${guideText(d.guide ?? x.guide)}</div>`}<p class="sm">The agent reads this first. It never holds a password or key.</p></section>
<aside class="cna">${x.usable ? html`${whoSide(cx, x)}<section><h2 class="lab">What may they do with it?</h2>${may()}</section>${asks(cx, x)}` : html`<p class="asn">When agents can use ${x.kindName} one day, you tick here who may.</p>`}</aside>${x.usable ? html`<div class="cnex">${moneyPart(cx, x)}${madePart(cx, x)}</div>` : ''}</div>`}</div>`
}

const isNew = (cx) => cx.sub[0] === 'new' || cx.sub[0] === 'kind'
export default {
  css: true, every: 30_000,
  async load(cx) {
    menuFor('connection', (el) => { const x = cx.data?.connections?.find((y) => y.id === el.dataset.id); return x ? { title: x.name, items: items(cx, x) } : null })
    const one = cx.sub[0] && !isNew(cx) ? cx.sub[0] : null
    const [l, k, uses, logins] = await Promise.all([get('/connections', cx.signal), get('/connection-kinds', cx.signal), one ? usesOf(one, cx.signal) : undefined, get('/shared-accounts', cx.signal).catch((err) => { if (err.status === 401) throw err; return null })])
    if (one && cx.state.hub?.id !== one && l.connections.find((x) => x.id === one)?.signs === 'github') void loadProjects(cx, one)
    if (one && cx.state.own?.id !== one && l.connections.find((x) => x.id === one)?.adds?.first) void loadFirst(cx, one)
    if (one && cx.state.which?.id !== one && l.connections.find((x) => x.id === one)?.adds?.chooses) void loadChoices(cx, one)
    return { ...l, kinds: k.kinds, uses, logins }
  },
  view(cx) {
    if (cx.sub[0] === 'new') { const p = pressKind(cx.data.kinds, cx.sub); return isGithub(cx.sub) ? connectGithub(cx, back) : p ? connectPress(cx, p, back) : cx.sub[1] ? newForm(cx) : chooseKind(cx) }
    if (cx.sub[0] === 'kind') return kindForm(cx)
    noteSignIns(cx.data.connections.map((x) => ({ id: x.id, name: x.name, ended: x.silent === 'ended' })), true)
    return cx.sub[0] ? detail(cx) : list(cx)
  },
  turn(cx) { stopSign(); stopPress(); unwatch(); Object.assign(cx.state, { sign: undefined, again: false, hub: undefined, which: undefined, own: undefined, pq: '', first: undefined }); if (cx.sub[0] !== 'new' || !cx.sub[1]) { forget(); forgetTyped() } if (cx.sub[0] !== 'kind') forgetKind(); if (!isNew(cx)) cx.state.d = undefined; cx.el.scrollTop = 0; void cx.reload() },
  leave() { stopSign(); stopPress(); unwatch(); forget(); forgetTyped(); forgetKind() },
}
