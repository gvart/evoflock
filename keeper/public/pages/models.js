// What they think with: every connected model with what it cost, its limit and who uses it. #/models/new connects another one.
import { del, get, of, patch, post, put } from '../lib/api.js'
import { creature } from '../lib/creature.js'
import { byId, living, nameOf, refresh } from '../lib/house.js'
import { menuFor, openCx } from '../lib/menu.js'
import { bar } from '../lib/parts.js'
import { date, dayKey, DAY, long } from '../lib/time.js'
import { ask, dialog, did, icon, pick, say } from '../lib/ui.js'
import { html } from '../lib/view.js'
import { frame } from './app-frame.js'
import { sign } from './connections-brands.js'
import { canEarly, cannot, connectAI, field, keyKind, limitsOf, makerOf, PLAN, priceForm, rate, runTest, sentence, testing, usd, USAGE } from './connections-forms.js'

const quiet = (p) => p.catch((err) => { if (err.status === 401 || err.name === 'AbortError') throw err; return null })
const isClaude = (m) => m.id === 'claude'
const isPlan = (m) => m.provider === 'chatgpt'
const local = () => living() // also those on a paired computer: the model stays here, and their calls come to it
const COUNT = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine']
const names = (l) => (l.length < 2 ? l.join('') : `${l.slice(0, -1).join(', ')} and ${l.at(-1)}`)
const tested = (at) => { const d = dayKey(at), now = Date.now(); return d === dayKey(now) ? 'today' : d === dayKey(now - DAY) ? 'yesterday' : `on ${date(at)}` }
const keyRefused = (m) => /key/i.test(m.test?.error ?? '') && !m.test.answered

/** How it stands: a word, its colour, and more about it. */
function standing(m) {
  if (testing(m.id)) return { word: 'It is being asked. This can take up to four minutes.', is: '' }
  const no = cannot(m)
  if (isPlan(m) && keyRefused(m)) return { word: 'It needs a new sign-in', is: 'bad', more: sentence(m.test.error) }
  if (keyRefused(m)) return { word: 'The key was refused', is: 'bad', more: `${sentence(m.test.error)} Give it a new key to go on.` }
  if (no) return { word: m.test && !m.test.answered ? 'It didn’t answer' : 'No agent can use it', is: 'bad', more: no }
  if (m.money?.confirm) return { word: 'Its price changed', is: 'warn', more: 'The higher price counts until you look at it.' }
  if (m.money?.usedUp) return { word: m.money.usedUp === 'day' ? 'Used up for today. More at midnight.' : 'Used up for this week. More on Monday.', is: 'warn' }
  if (!m.test) return { word: 'Not tested yet', is: '' }
  return { word: `Ready, tested ${tested(m.test.at)}`, is: 'ok', more: m.warning ? sentence(m.warning) : '' }
}
const mark = ({ word, is }) => html`<p class=${`mds ${is}`} role=${is ? null : 'status'}>${is === 'ok' ? icon('check', 18, 2.4) : is ? icon('warn', 18) : ''}${word}</p>`

// ---- what can be done with one
const save = (cx, m, set, words) => did(() => patch(`/models/${m.id}`, set), words).then((r) => { if (r) void cx.reload(); return r })
const buttons = (close, yes, off, no = 'Keep it as it is') => html`<div class="dlb"><button type="button" class="btn" onclick=${() => close()}>${no}</button><button type="submit" class="btn pri" ?disabled=${off}>${yes}</button></div>`
/** A box with a form: `inside(s, set)` draws it, `send(s, set)` gives true when it is done. */
function formBox(title, start, inside, yes, send, line = '') {
  const s = { ...start, busy: false, fail: '' }
  return dialog({ label: title, view: (close, redraw) => {
    const set = (o) => { Object.assign(s, o); redraw() }
    return html`<h2 class="dlh">${title}</h2>${line ? html`<p class="dlt">${line}</p>` : ''}<form novalidate onsubmit=${async (e) => { e.preventDefault(); if (s.busy) return; set({ busy: true, fail: '' }); try { if (await send(s, set)) return close(true) } catch (err) { set({ fail: sentence(err.message) }) } set({ busy: false }) }}>${inside(s, set)}${s.fail ? html`<p class="aiw" role="alert">${s.fail}</p>` : ''}${buttons(close, yes, s.busy)}</form>` } })
}
const twoFields = (s, set, id) => html`<div class="aip2">${field({ id: `${id}-d`, label: 'A day, in $', value: s.day, big: true, mode: 'decimal', wrong: s.wrong?.day, oninput: (v) => set({ day: v, wrong: null }) })}${field({ id: `${id}-w`, label: 'A week, in $', value: s.week, big: true, mode: 'decimal', wrong: s.wrong?.week, oninput: (v) => set({ week: v, wrong: null }) })}</div>`
async function changeLimit(cx, m) {
  const $ = m.money, who = names(m.usedBy.map(userName))
  const less = (s) => { const l = limitsOf(s.day, s.week), over = !l.wrong && $.left && (l.day <= $.spentDay ? ['Today', $.spentDay, 'midnight'] : l.week <= $.spentWeek ? ['This week', $.spentWeek, 'Monday'] : null); return over ? html`<p class="mds warn" role="status">${icon('warn', 18)}<span>${over[0]} it has already used ${usd(over[1])}${who ? `, so ${who} can’t think with it until ${over[2]}` : ''}.</span></p>` : '' }
  const ok = await formBox(`How much may ${m.name} cost?`, { day: rate($.day), week: rate($.week) }, (s, set) => html`${twoFields(s, set, 'lim')}${less(s)}`, 'Set the limit', async (s, set) => {
    const l = limitsOf(s.day, s.week, $.largest)
    if (l.wrong) { set({ wrong: l.wrong }); return false }
    await patch(`/models/${m.id}`, { money: l }); return true
  }, 'You never pay more than this.')
  if (ok) { say('The limit is set.'); void cx.reload() }
}
async function changePrice(cx, m) {
  let price, deep, now = m
  const start = (x, redraw) => { now = x; price = priceForm(x.money.price, redraw); deep = x.money.deepPrice ? priceForm(x.money.deepPrice, redraw) : null }
  const ok = await formBox('What does it cost?', {}, (s, set) => { if (!price) start(m, () => set({})); return html`${m.money.page ? html`<p class="dlt">Compare it with <a href=${m.money.page} target="_blank" rel="noopener noreferrer">the page of its maker</a>.</p>` : ''}<div class="aid">${deep ? html`<h3 class="lab">${m.modelId}</h3>` : ''}${price.view('pr')}${deep ? html`<h3 class="lab">For deep thinking: ${m.deepId}</h3>${deep.view('dp')}` : ''}</div>` }, 'This price is right', async (_s, set) => {
    const p = price.read(), d = deep?.read()
    if (!p || d === null) return false
    try { await patch(`/models/${m.id}`, { money: { price: p, ...(d ? { deepPrice: d } : {}), priceMark: now.priceMark } }); return true } catch (err) {
      // it changed meanwhile: what is sent next has to have been seen
      const next = err.status === 409 ? (await get('/models')).models.find((x) => x.id === m.id) : null
      if (next?.money) start(next, () => set({}))
      throw err
    }
  })
  if (ok) { say('The price is saved.'); void cx.reload() }
}
/** From a limit in hours to one in money. */
async function countMoney(cx, m) {
  const paid = m.provider !== 'local', page = paid ? await did(() => post('/models/prices', { provider: m.provider, modelId: m.modelId, id: m.id })) : { price: null }
  if (!page) return
  if (page.varies) return say('It has no fixed price, so what it costs can’t be counted.', { bad: true })
  let price
  const ok = await formBox(`What may ${m.name} cost?`, { day: '2.00', week: '10.00' }, (s, set) => { price ??= priceForm(page.price, () => set({})); return html`<div class="aid">${price.view('cm')}</div>${twoFields(s, set, 'cl')}` }, 'Count its money', async (s, set) => {
    const p = price.read()
    if (!p) return false
    const window = m.contextWindow ?? Math.min(page.contextWindow ?? 64_000, 64_000), { largest } = await post('/models/largest', { provider: m.provider, contextWindow: window, price: p }), l = limitsOf(s.day, s.week, largest)
    if (l.wrong) { set({ wrong: l.wrong }); return false }
    await patch(`/models/${m.id}`, { money: { price: p, ...l, priceFor: [m.modelId, m.deepId ?? null] } }); return true
  }, m.usedBy.length ? `${names(m.usedBy.map(userName))} has a limit in hours now. From then on it is this money.` : '')
  if (ok) { say('Its money is counted now.'); void cx.reload() }
}
async function newKey(cx, m) {
  const mk = makerOf(m), outside = m.provider === 'local'
  const ok = await formBox(outside ? `Where is ${m.name}?` : `A new key for ${m.name}`, { key: '', address: m.baseUrl ?? '' }, (s, set) => html`${outside ? field({ id: 'nk-a', label: 'Its address', value: s.address, mode: 'url', oninput: (v) => set({ address: v }) }) : ''}${field({ id: 'nk-k', label: outside ? 'Its key, if it has one' : `Paste the key from ${mk.maker}`, type: 'password', value: s.key, oninput: (v) => set({ key: v }), hint: m.keyEnd ? `The one that is saved ends in ${m.keyEnd}.${outside ? ' Leave this empty to keep it.' : ''}` : '' })}`, 'Save and test it', async (s) => {
    const key = s.key.trim(), address = s.address.trim(), kind = keyKind(key)
    if (!outside && !key) throw new Error('Paste the key first.')
    if (!outside && kind && kind !== mk.id) throw new Error(kind === 'plan' ? 'This is the token of a Claude plan, not a key.' : `This key is not from ${mk.maker}.`)
    await patch(`/models/${m.id}`, { ...(outside && address !== m.baseUrl ? { baseUrl: address } : {}), ...(key ? { key } : {}) }); return true
  })
  if (ok) { await cx.reload(); void tryIt(cx, m) }
}
async function rename(cx, m) {
  const ok = await formBox('What do you call it?', { name: m.name }, (s, set) => field({ id: 'rn', label: 'Name', value: s.name, max: 80, oninput: (v) => set({ name: v }), hint: 'Only you see this name.' }), 'Save', async (s) => { if (!s.name.trim()) throw new Error('Give it a name.'); await patch(`/models/${m.id}`, { name: s.name.trim() }); return true })
  if (ok) void cx.reload()
}
/** Only a model on a server of one's own: other makers set this themselves, and some refuse a call that names it. */
async function calm(cx, m) {
  const on = !m.calm
  if (on && !await ask({ title: `Ask ${m.name} with as little chance as it takes?`, text: 'Every call then says temperature 0 and the same seed, whatever else it says. That makes the same answer to the same question likely, not certain, and answers can get plainer. Only a test shows how alike they are.', yes: 'Less chance', no: 'Not now' })) return
  if (await did(() => patch(`/models/${m.id}`, { calm: on }), on ? `${m.name} is asked with as little chance as it takes.` : `${m.name} answers freely again.`)) void cx.reload()
}
async function tryIt(cx, m) {
  if (m.money && !await ask({ title: `Test ${m.name}?`, text: 'This is one short call that you pay for.', yes: 'Test it' })) return
  const wait = runTest(m).then((r) => say(cannot({ ...m, ...r }) || `${m.name} answered, and can use tools.`, { bad: !!cannot({ ...m, ...r }) }), (err) => say(err.message, { bad: true }))
  cx.draw(); await wait; void cx.reload()
}
async function remove(cx, m) {
  if (m.usedBy.length) return say(`${names(m.usedBy.map(userName))} still ${m.usedBy.length === 1 ? 'thinks' : 'think'} with it. Give ${m.usedBy.length === 1 ? 'it' : 'them'} another one first.`, { bad: true })
  if (await ask({ title: `Remove ${m.name}?`, text: `${m.keyEnd ? 'Its key is deleted here. ' : ''}${m.free ? 'The download is deleted too.' : 'You can connect it again at any time.'}`, yes: 'Remove it', no: 'Keep it', red: true }) && await did(() => (m.free ? del('/models/free') : del(`/models/${m.id}`)), `${m.name} is removed.`)) void cx.reload()
}
const hours = (now) => [...new Set([30, 60, 120, 240, 480, 720, 1440, now])].sort((a, b) => a - b).map((v) => ({ value: v, label: v === 1440 ? 'All day' : long(v * 60_000) }))
/** Gives a model to a creature (`to`: this one, so it isn't asked), with its share of the money or its hours. `now`: the limit it has. True when it was given. */
export async function give(m, to = null, now = null) {
  const all = local()
  const ok = await formBox(to === null ? `Who thinks with ${m.name}?` : `${nameOf(byId(to))} thinks with ${m.name}`, { id: to ?? all.find((c) => !m.usedBy?.some((u) => String(u.id) === String(c.id)))?.id ?? all[0]?.id, own: now?.kind === 'money' && now.day !== null, day: rate(now?.day), week: rate(now?.week), minutes: now?.minutesPerDay ?? 240 }, (s, set) => html`${to === null ? html`<div class="aif"><span class="lab">Agent</span>${pick({ label: 'Agent', value: s.id, options: all.map((c) => ({ value: c.id, label: nameOf(c) })), onchange: (v) => set({ id: v }) })}</div>` : ''}
${isClaude(m) ? '' : m.money ? html`<div class="aif"><span class="lab">How much it may spend</span>${pick({ label: 'How much it may spend', value: s.own ? 'own' : 'all', options: [{ value: 'all', label: `Up to all of it, ${usd(m.money.day)} a day` }, { value: 'own', label: 'A part of its own' }], onchange: (v) => set({ own: v === 'own' }) })}</div>${s.own ? twoFields(s, set, 'sh') : ''}`
    : html`<div class="aif"><span class="lab">Awake each day, at most</span>${pick({ label: 'Awake each day, at most', value: s.minutes, options: hours(s.minutes), onchange: (v) => set({ minutes: Number(v) }) })}</div>`}`, to === null ? 'Give it' : 'Use it', async (s, set) => {
    let limit = { kind: 'usage' }
    if (m.money) { const l = s.own ? limitsOf(s.day, s.week, m.money.largest) : { day: null, week: null }; if (l.wrong) { set({ wrong: l.wrong }); return false } limit = { kind: 'money', day: l.day, week: l.week } } else if (!isClaude(m)) limit = { kind: 'time', minutesPerDay: s.minutes }
    await put(`/c/${s.id}/creature/model`, { model: m.id, limit })
    say(`${nameOf(byId(s.id))} thinks with ${m.name} from its next wake.`)
    return true
  }, 'It keeps its memories, whatever it thinks with.')
  if (ok) void refresh()
  return !!ok
}
const itemsOf = (cx, m) => (m.broken ? [{ icon: 'trash', text: 'Remove it', bad: true, do: () => remove(cx, m) }] : [
  local().length && !cannot(m) && { icon: 'people', text: 'Give it to someone', key: 'g', do: async () => { if (await give(m)) void cx.reload() } }, { icon: 'play', text: 'Test it', key: 't', do: () => tryIt(cx, m) }, '-',
  m.money && { icon: 'sliders', text: 'Change the limit', key: 'l', do: () => changeLimit(cx, m) }, m.money && { icon: 'pen', text: 'Look at its price', do: () => changePrice(cx, m) }, !m.money && !isPlan(m) && (m.provider !== 'local' || m.keyEnd) && { icon: 'sliders', text: 'Count its money', do: () => countMoney(cx, m) },
  m.provider === 'local' && { icon: 'sliders', text: m.calm ? 'Let it answer freely again' : 'Less chance in its answers', do: () => calm(cx, m) },
  { icon: 'pen', text: 'Rename it', do: () => rename(cx, m) }, !m.free && !isPlan(m) && { icon: 'lock', text: m.provider === 'local' ? 'Its address and key' : 'New key', do: () => newKey(cx, m) }, '-', { icon: 'trash', text: 'Remove it', bad: true, do: () => remove(cx, m) },
].filter(Boolean))

// ---- the cards
const userName = (u) => u.name ?? nameOf(byId(u.id)) ?? `Agent ${u.id}`
const people = (m) => { const l = m.usedBy, own = l.map((u) => byId(u.id)).filter(Boolean); return l.length ? html`<span class="mdp"><span>${own.slice(0, 3).map((c) => creature(c, 24, { awake: true }))}</span><span class="el">${l.length > 3 ? `${userName(l[0])} and ${l.length - 1} more` : names(l.map(userName))}</span></span>` : html`<span class="sm">Nobody uses it</span>` }
const amountOf = (word, spent, of_, left) => html`<div class=${left <= 0 ? 'out' : null}><p><span>${word}</span><span><b>${usd(spent)}</b> <span class="sm">of ${usd(of_)}</span></span></p>${bar(spent / of_, `${word}: ${usd(spent)} of ${usd(of_)}`)}<p class="sm">${usd(Math.max(0, left))} left</p></div>`
/** Who thinks with Claude: those signed in, and those who have nothing else and are not signed in yet, who come first as they can't wake. */
function claudeUsers(models) {
  const has = new Set(models.flatMap((m) => m.usedBy.map((u) => String(u.id))))
  return [...living().filter((c) => !c.host && !has.has(String(c.id))).map((c) => ({ id: c.id, name: nameOf(c) })), ...(models.find(isClaude)?.usedBy ?? [])]
}
function claudeCard(cx, m) {
  // signed in to before anybody was awake to have it, in a house from before one sign-in counted for all
  const early = !m.shared && ['connected', 'failed'].includes(cx.data.early?.state) ? cx.data.early : null, kept = early?.state === 'connected'
  const on = cx.data.claude, users = claudeUsers(cx.data.models), ready = users.filter((u) => on[u.id]?.state === 'connected').length
  const state = (u) => ({ connected: 'Signed in', failed: 'Claude refused it' })[on[u.id]?.state] ?? (on[u.id] ? 'Not signed in' : 'Not known')
  // those with another sign-in than all the others can leave it on their own
  const alone = (u) => !m.shared || m.own?.includes(u.id), one = users.find((u) => !alone(u))
  const leave = async () => { if (await ask({ title: 'Sign out of Claude?', text: 'All agents that think with Claude sleep until you sign in again or give them another model.', yes: 'Sign out', red: true }) && await did(() => (one ? of(one.id).post('/claude/disconnect') : post('/claude/disconnect')), 'You are signed out.')) void cx.reload() }
  return html`<article class="bx mdc" key="claude"><div class="mdh">${sign('claude')}<div><h2 class="h2">Claude</h2><p class="sm">${m.shared ? 'One sign-in for all your agents' : 'Sign in once, for all your agents'}</p></div></div>
${users.length ? mark(ready === users.length ? { word: 'Ready', is: 'ok' } : { word: ready ? `${users.length - ready} of ${users.length} can’t think with it yet` : 'Not signed in yet', is: 'warn' }) : mark(kept || m.shared ? { word: 'Signed in', is: 'ok' } : { word: early ? 'Claude refused it' : 'Not connected yet', is: early ? 'warn' : '' })}
<div class="mdl">${m.shared ? html`<div key="all"><span class="el">All agents, also new ones</span><button type="button" class="tx" aria-label="Sign out of Claude" onclick=${leave}>Sign out</button></div>` : ''}${early ? html`<div key="early"><span class="el"><span>Your next agent</span> <span class="sm">${kept ? 'Signed in' : 'Claude refused it'}${early.kind === 'api-key' ? ', with a key' : ''}</span></span><button type="button" class="tx" onclick=${async () => { if (await ask({ title: 'Sign out?', text: 'The next agent you wake then has to sign in for itself.', yes: 'Sign out', red: true }) && await did(() => post('/claude/disconnect'), 'It is signed out.')) void cx.reload() }}>Sign out</button></div>` : ''}${users.slice(0, 6).map((u) => html`<div key=${u.id}>${byId(u.id) ? creature(byId(u.id), 24, { awake: true }) : ''}<span class="el"><span>${userName(u)}</span> <span class="sm">${state(u)}${on[u.id]?.kind === 'api-key' ? ', with a key' : ''}</span></span>${on[u.id]?.state === 'connected' ? alone(u) && html`<button type="button" class="tx" aria-label=${`Sign out ${userName(u)}`} onclick=${async () => { if (await ask({ title: `Sign ${userName(u)} out?`, text: 'It can’t wake up until you sign it in again or give it another model.', yes: 'Sign it out', red: true }) && await did(() => of(u.id).post('/claude/disconnect'), 'It is signed out.')) void cx.reload() }}>Sign out</button>` : html`<a class="tx" href=${cx.href('models', { sub: ['new', 'claude', u.id] })} aria-label=${`Sign in ${userName(u)}`}>Sign in</a>`}</div>`)}</div>
<div class="mdf">${users.length > 6 ? html`<span class="sm">And ${users.length - 6} more</span>` : html`<span class="sm">${m.usedBy.length ? 'How much of the plan each may use is in its day.' : kept ? 'The next agent you wake gets this sign-in.' : m.shared ? 'The agents you wake get this sign-in.' : 'Nobody uses it'}</span>`}</div></article>`
}
/** The sign-in with ChatGPT, one for the house: shown while there is one, or while a model needs it. */
function chatCard(cx) {
  const p = cx.data.chat, uses = cx.data.models.filter(isPlan)
  if (!p || (['out', 'waiting'].includes(p.state) && !uses.length)) return ''
  const inside = p.state === 'in', again = html`<a class=${inside ? 'tx' : 'btn'} href=${cx.href('models', { sub: ['new', 'chatgpt'] })}>${inside ? 'Add another model' : 'Sign in again'}</a>`
  const leave = async () => { if (await ask({ title: 'Sign out of ChatGPT?', text: `${uses.length ? `${names(uses.map((m) => m.name))} can’t be used until you sign in again. ` : ''}To end it at OpenAI too, open the settings of ChatGPT, then Security and login.`, yes: 'Sign out', red: true }) && await did(() => del(PLAN), 'You are signed out.')) void cx.reload() }
  return html`<article class="bx mdc" key="chatgpt"><div class="mdh">${sign('chatgpt')}<div><h2 class="h2">ChatGPT</h2><p class="sm el">${p.email ?? 'One sign-in for all of them'}</p></div></div>
${mark(inside ? { word: 'Using your ChatGPT plan', is: 'ok' } : { word: p.state === 'ended' ? 'Your sign-in has ended' : 'Not signed in', is: 'warn' })}
<p class="mdw">What your agents use counts towards your plan, like everything else you do there. <a class="tx" href=${USAGE} target="_blank" rel="noopener noreferrer">Manage usage</a></p>
<div class="mdf">${again}${inside || p.state === 'ended' ? html`<button type="button" class="tx" onclick=${leave}>Sign out</button>` : ''}</div></article>`
}
const SPEED = { fast: 'answers fast', middling: 'takes a moment to answer', slow: 'answers slowly' }
/** What is known of it: whether it understands pictures, and how fast it answered when it was tested. */
const knows = (m) => { const t = [m.pictures === true ? 'understands pictures' : m.pictures === false ? 'reads only text' : '', SPEED[m.speed] ?? ''].filter(Boolean).join(', '); return t ? `${t[0].toUpperCase()}${t.slice(1)}.` : '' }
function card(cx, m) {
  const st = standing(m), $ = m.money, mk = makerOf(m), at = m.provider === 'local' ? (m.free ? 'free, on the computer Evoflock runs on' : `on ${String(m.baseUrl ?? '').replace(/^https?:\/\//, '').replace(/\/v1$/, '')}`) : isPlan(m) ? 'with your ChatGPT plan' : `${mk.name}, paid by use`
  const own = !$ && !m.broken ? (isPlan(m) ? 'Uses your ChatGPT plan. Its limit is time.' : m.provider === 'local' && !m.keyEnd ? 'Costs nothing for each use. Its limit is time.' : 'What it costs is not counted. Its limit is time.') + (m.calm ? ' Asked with as little chance as it takes.' : '') : ''
  const act = isPlan(m) && keyRefused(m) ? html`<a class="btn" href=${cx.href('models', { sub: ['new', 'chatgpt'] })}>Sign in again</a>` : keyRefused(m) ? html`<button type="button" class="btn" onclick=${() => newKey(cx, m)}>New key</button>` : $?.confirm ? html`<button type="button" class="btn" onclick=${() => changePrice(cx, m)}>Look at it</button>` : $ ? html`<button type="button" class="tx" onclick=${() => changeLimit(cx, m)}>Change the limit</button>` : !m.usedBy.length && !cannot(m) && local().length ? html`<button type="button" class="tx" onclick=${async () => { if (await give(m)) void cx.reload() }}>Give it to someone</button>` : ''
  return html`<article class="bx mdc" key=${m.id} data-cx="model" data-id=${m.id}><div class="mdh">${sign(mk.id)}<div><h2 class="h2 el">${m.name}</h2><p class="sm el">${m.modelId === m.name ? '' : `${m.modelId}, `}${at}</p></div><button type="button" class="btn mdm" aria-label=${`More for ${m.name}`} aria-haspopup="menu" onclick=${(e, b) => { const r = b.getBoundingClientRect(); openCx(b, r.left, r.bottom + 6) }}>•••</button></div>
${mark(st)}${st.more ? html`<p class="mdw">${st.more}</p>` : ''}${knows(m) && !m.broken ? html`<p class="mdw">${knows(m)}</p>` : ''}${$ && !m.broken ? ($.left ? html`<div class="mdu">${amountOf('Today', $.spentDay, $.day, $.left.day)}${amountOf('Week', $.spentWeek, $.week, $.left.week)}</div>${$.unsure ? html`<p class="sm">${usd($.unsure)} of this is for answers that broke off. The real cost may be lower.</p>` : ''}` : html`<p class="mdw">What it cost is not known right now. Its limit is ${usd($.day)} a day and ${usd($.week)} a week.</p>`) : own ? html`<p class="mdw">${own}</p>` : ''}
<div class="mdf">${people(m)}${act}</div></article>`
}
function summary(cx) {
  const { models, claude } = cx.data, plan = models.find(isClaude), ok = models.filter((m) => (isClaude(m) ? Object.values(claude).some((c) => c?.state === 'connected') : m.test && !cannot(m))).length, bad = models.filter((m) => !isClaude(m) && cannot(m)).length
  const all = models.length - (plan && !plan.usedBy.length && !ok ? 1 : 0)
  if (!ok) return bad ? 'None of them is ready. See what is wrong with each.' : 'Connect one, so that they can wake up.'
  return `${COUNT[ok] ?? ok} of ${(COUNT[all] ?? String(all)).toLowerCase()} ${ok === 1 ? 'is' : 'are'} ready.${bad ? ` ${COUNT[bad] ?? bad} ${bad === 1 ? 'needs' : 'need'} you.` : ''}`
}
function coming(cx) {
  const f = cx.data.free
  if (!f || f.phase === 'none' || f.phase === 'ready') return ''
  return html`<article class="bx mdc" key="free"><div class="mdh">${sign('spark')}<div><h2 class="h2 el">${f.name}</h2><p class="sm">Small and free, on the computer Evoflock runs on</p></div></div>${mark(f.phase === 'failed' ? f.goes ? { word: 'Waits for the internet', is: '' } : { word: 'It did not get here', is: 'bad' } : { word: 'It is on its way', is: '' })}${f.phase === 'failed' ? html`<p class="mdw">${sentence(f.error)}</p>` : bar(f.have / f.bytes, 'How much is here')}<div class="mdf"><span></span><a class="tx" href=${cx.href('models', { sub: ['new', 'free'] })}>See how far it is</a></div></article>`
}
const list = (cx) => frame(cx, {
  title: 'What they think with', line: summary(cx), right: html`<a class="btn pri" href=${cx.href('models', { sub: 'new' })}>Connect a model</a>`,
  body: html`<div class="mdg">${cx.data.models.map((m) => (isClaude(m) ? claudeCard(cx, m) : card(cx, m)))}${chatCard(cx)}${coming(cx)}<a class="mdn" key="new" href=${cx.href('models', { sub: 'new' })}><span aria-hidden="true">${['claude', 'chatgpt', 'gemini', 'openrouter', 'ollama'].map((x) => sign(x, 34))}</span><b>Connect a model</b><span class="sm">A plan, a key, or one of your own</span></a></div>
<section class="bx mdx"><h2 class="h2">It stops a little before the limit</h2><p>Before each answer we set aside the most it could cost. If that doesn’t fit into what is left, the agent sleeps until the money is back, at midnight or on Monday. So you never pay more than the limit, and often a few cents less.</p></section>`,
})

// ---- connecting one: #/models/new, #/models/new/<maker>, and for a Claude plan the creature that signs in
let ai = null, asked = ''
const signer = (cx) => byId(cx.sub[2]) ?? byId(cx.state.signer) ?? cx.creature
function begin(cx) {
  ai?.leave()
  ai = connectAI({ redraw: () => cx.draw(), who: () => signer(cx), ...(!signer(cx) && !canEarly() ? { later: () => 'Your agent' } : {}), ending: ({ model, rename: named, busy }) => html`<div class="tg aig">${model.id !== 'claude' && local().length ? html`<button type="button" class="btn pri" ?disabled=${busy} onclick=${async () => { if (await named() && await give({ usedBy: [], ...model, name: ai.model.name })) cx.go('models') }}>Give it to an agent</button>` : ''}<button type="button" class="btn" ?disabled=${busy} onclick=${async () => { if (await named()) cx.go('birth') }}>Wake a new one with it</button><button type="button" class=${`btn${model.id === 'claude' || !local().length ? ' pri' : ''}`} ?disabled=${busy} onclick=${async () => { if (await named()) cx.go('models') }}>To the list</button></div>` })
  if (cx.sub[1]) ai.pick(cx.sub[1])
}
function adding(cx) {
  const all = living(), who = signer(cx)
  return html`<div class="mah"><b>Connect a model</b><a class="btn" href=${cx.href('models')}>${ai.step === 'done' || ai.step === 'test' ? 'Close' : 'Cancel'}</a></div>
<div class="mab"><ol class="mas" aria-label="Steps">${ai.steps.map((x, i) => html`<li key=${x.id} class=${x.past ? 'past' : null} aria-current=${x.on ? 'step' : null}><span>${x.past ? '✓' : i + 1}</span>${x.name}</li>`)}</ol>
<div class="maq"><div><p class="mo sm">Step ${ai.steps.findIndex((x) => x.on) + 1} of ${ai.steps.length}</p><h1>${ai.title}</h1><p class="lead">${ai.line}</p></div>
${ai.step === 'connect' && ai.maker === 'claude' && all.length > 1 && all.some((c) => c.host) ? html`<div class="aif"><span class="lab">Who signs in with a plan</span>${pick({ label: 'Who signs in', value: who?.id, options: all.map((c) => ({ value: c.id, label: nameOf(c) })), onchange: (v) => (cx.sub[2] ? cx.go('models', { sub: ['new', 'claude', v] }) : cx.set({ signer: v })) })}</div>` : ''}
<div key="ai">${ai.view()}</div></div></div>`
}

export default {
  css: true, every: 20_000,
  async load(cx) {
    menuFor('model', (el) => { const m = cx.data?.models?.find((x) => x.id === el.dataset.id); return m ? { title: m.name, items: itemsOf(cx, m) } : null })
    if (cx.sub[0] === 'new') { if (!ai) begin(cx); return cx.data ?? {} }
    ai?.leave(); ai = null
    const { models, free = null } = await get('/models', cx.signal)
    const ids = claudeUsers(models).slice(0, 12).map((u) => u.id)
    const claude = Object.fromEntries(await Promise.all(ids.map(async (id) => [id, await quiet(of(id).get('/claude', cx.signal))])))
    const early = canEarly() ? await quiet(get('/claude', cx.signal)) : null
    return { models, free, claude, early, chat: await quiet(get(PLAN, cx.signal)) }
  },
  view(cx) {
    if (cx.sub[0] === 'new') return ai ? adding(cx) : ''
    return cx.data?.models ? list(cx) : ''
  },
  // each question begins at its top, and is read out
  drawn(cx) {
    const now = ai && cx.sub[0] === 'new' ? `${ai.step} ${ai.maker}` : ''
    if (now && asked && now !== asked) { const h = cx.el.querySelector('h1'); cx.el.scrollTop = 0; h.tabIndex = -1; h.focus({ preventScroll: true }) }
    asked = now
  },
  turn(cx) { if (cx.sub[0] === 'new') begin(cx); else { ai?.leave(); ai = null; cx.data = cx.data?.models ? cx.data : null } cx.el.scrollTop = 0; void cx.reload() },
  leave() { ai?.leave(); ai = null },
}
