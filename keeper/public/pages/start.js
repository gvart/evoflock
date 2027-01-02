// The welcome: a film of 12 seconds, then two questions, then the one that looks after the home wakes, and you are in its talk.
// #/start/2 is the second question. #/start/account signs in to evoflock.com on the way, without leaving the welcome.
// Nobody lives here yet and nothing is set, so this page also finishes the setting up of the house.
import { zoneMine, zonesDiffer } from '../lib/zone.js'
import { del, get, post, put } from '../lib/api.js'
import { chat, loadChat, roomWith } from '../lib/chat.js'
import { creature } from '../lib/creature.js'
import { askHome, byId, choose, house, refresh, stateOf } from '../lib/house.js'
import { pill } from '../lib/strands.js'
import { icon, isPhone, still } from '../lib/ui.js'
import { html } from '../lib/view.js'
import { siteOf } from './account.js'
import { hours } from './birth-parts.js'
import { sign } from './connections-brands.js'
import { canEarly, cannot, connectAI, MAKERS, signedFor } from './connections-forms.js'
import { END, film } from './start-film.js'

/** How the first one looks before it lives, as the house will have it (home.ts). */
const LOOK = { colour: '#F7D35E', body: { shape: 'friend2', sign: 'friend' } }
const WAYS = ['Short answers', 'Explain why', 'Show me a draft first', 'Suggest better ways', 'Only facts with a source']
/** How it can think: [id, name, line, icon, colour]. */
const MINDS = [['plan', 'A plan I already pay for', 'ChatGPT or Claude', 'star', '#F7D35E'], ['key', 'A key', 'From any maker of models, or one on your own computer', 'M12 4a4 4 0 1 0 .1 0M9.500 10.500L4 16v1h3v-2h2M12.500 7.500v.1', '#8B98E0'], ['free', 'I have none of these', 'A small, free one. Good for a first look, slow with big work', 'screen', '#A9C85A']]
const PLANS = [['chatgpt', 'ChatGPT', 'With your Go, Plus, Pro or Business plan'], ['claude', 'Claude', 'With your Claude plan']]
const TINT = { chatgpt: '#7FD0C2', claude: '#D97757', openai: '#7FD0C2', gemini: '#8E75B2', openrouter: '#8FC7E8', ollama: '#B7D36A', server: '#8BA0B5' }

/** `open`: the kind that was chosen, while its makers are to be seen; `who`: the maker; `other`: one more is connected. */
const blank = () => ({ at: 0, way: 'plan', open: '', who: '', me: '', likes: [], own: '', pass: '', name: 'Evo', model: null, minutes: 240, other: false, busy: false, wrong: '', born: null, signs: false })
// kept while the app is open; the film is shown once
const KEPT = 'startAnswers'
/** What was answered is still there after the page is loaded again, in this tab only. A password is never kept. */
const kept = () => { try { const o = JSON.parse(sessionStorage.getItem(KEPT) ?? 'null'); return o && typeof o === 'object' && Array.isArray(o.likes) ? o : {} } catch { return {} } }
const keep = () => { try { if (s.born !== null) sessionStorage.removeItem(KEPT); else { const { pass: _p, busy: _b, wrong: _w, born: _n, at: _a, other: _o, open: _k, ...o } = s; sessionStorage.setItem(KEPT, JSON.stringify({ ...o, seen })) } } catch { /* private window */ } }
let s = { ...blank(), ...kept(), seen: undefined }, seen = kept().seen === true, fresh = false, ai = null, asked = '', reel = null, now = null

const LAST = 2
const name = () => s.name.trim() || 'Evo'
/** What all of them are told of their person, in every wake. What was left empty is left as it is. */
const likes = () => { const l = [...WAYS.filter((w) => s.likes.includes(w)).map((w, i) => (i ? w.toLowerCase() : w)), s.own.trim()].filter(Boolean); return l.length ? `How they like things done: ${l.join(', ')}.`.replace(/([.!?])\.$/, '$1') : '' }
const aboutMe = () => ({ ...(s.me.trim() ? { name: s.me.trim() } : {}), ...(likes() ? { about: likes() } : {}) })
/** Somebody is here already. A place where nobody was born yet is in the list too. */
const lived = () => house.creatures.some((c) => c.alive || (c.birth && c.birth.state !== 'failed'))
// a Claude plan is there once it was chosen: whoever wakes signs in for itself afterwards
const usable = (d) => d.models.filter((m) => (m.id === 'claude' ? s.model === 'claude' || d.signed : !cannot(m)))
const mind = (d) => { const l = usable(d); return l.find((m) => m.id === s.model) ?? (s.other ? null : l.find((m) => m.test) ?? l[0] ?? null) }
const costs = (m) => (m.money ? [m.money.day === null ? '' : `$${m.money.day} a day`, m.money.week === null ? '' : `$${m.money.week} a week`].filter(Boolean).join(', ') : '')
/** One is being connected: there is none yet, or one more is wanted. */
const connecting = (cx) => s.other || !usable(cx.data).length

/** What the house has to know first, then the birth. What was kept once is not asked of it again. */
async function wake(cx) {
  const m = mind(cx.data), me = aboutMe()
  if (!m) return cx.go('start', { sub: 1 })
  s.busy = true; s.wrong = ''; cx.draw()
  try {
    if (s.pass) { await post('/setup', { step: 'password', data: { password: s.pass } }); s.pass = '' }
    await post('/setup', { step: 'safety', data: { backups: true, alerts: true, saidVsDid: house.setup?.bareHost !== false } })
    if (Object.keys(me).length) await put('/chat/me', me)
    // a rented server counts in UTC: days and jobs go by the clock of whoever sets it up. When that fails it is offered again on Home
    if (zonesDiffer()) await post('/setup', { step: 'zone', data: { zone: zoneMine() } }).catch(() => {})
    await post('/setup', { step: 'done', data: {} })
    house.setup = await get('/setup')
    // a house from before this knows nobody who looks after the home: somebody lives there, like before
    await askHome()
    const r = await post('/creatures', { ...(house.home ? { home: true } : {}), lifespanDays: null, mode: 'with', runtime: 'container', boards: 'commons', name: name(), ...(m.id === 'claude' ? {} : { model: m.id, limit: m.money ? { kind: 'money', day: null, week: null } : { kind: 'time', minutesPerDay: s.minutes } }) })
    s.born = r.creatureId; s.signs = m.id === 'claude' && !r.signedIn && !m.shared
  } catch (err) { s.busy = false; s.wrong = err.message; return cx.draw() }
  s.busy = false; fresh = true
  await refresh()
  cx.draw()
}

// ---- the picture on the left: the one that is about to wake, what it says, and the strand from it to what is chosen
const evo = (awake, w) => creature({ id: 2, lifeId: 1, alive: true }, w, { colour: LOOK.colour, awake, body: LOOK.body })
const side = (says, awake = true, who = evo(awake, isPhone() ? 76 : 230)) => html`<aside class="svo"><i class="svh" aria-hidden="true"></i><p class="sf">“${says}”</p><span class="svw">${who}</span></aside>`
const SAYS = [() => `Hi, I’m ${name()}. Tell me once how you like things done. I remember it, and I find the right agents for your work.`, () => 'And who are you? The better I know you, the less you have to say twice.']
/** Drawn where things stand now: from beside it to each pill, with beads to the one that is on. */
function strands(cx) {
  const box = cx.el.querySelector('.sst2'), svg = box?.querySelector('.svl')
  if (!svg) return
  const at = box.getBoundingClientRect(), w = box.querySelector('.svw').getBoundingClientRect(), l = isPhone() ? [] : [...box.querySelectorAll('.sql .spl')], x = w.right - at.left - 14, y = w.top - at.top + w.height * 0.24
  const ways = l.map((p) => { const r = p.getBoundingClientRect(), x1 = r.left - at.left, y1 = r.top - at.top + r.height / 2; return { on: p.classList.contains('on'), d: `M${x.toFixed(0)},${y.toFixed(0)}C${(x + (x1 - x) * 0.62).toFixed(0)},${y.toFixed(0)} ${(x1 - (x1 - x) * 0.66).toFixed(0)},${y1.toFixed(0)} ${x1.toFixed(0)},${y1.toFixed(0)}` } }).sort((a, b) => Number(a.on) - Number(b.on))
  const inside = ways.map((v) => (v.on ? `<path class="fry" d="${v.d}"/><path class="frb" d="${v.d}"/>` : `<path class="fro" d="${v.d}"/>`)).join('')
  if (svg.dataset.d !== inside) { svg.dataset.d = inside; svg.innerHTML = inside }
}

// ---- the two questions: [title, line, what is asked]
const chip = (words, on, onclick) => html`<button type="button" class="ch sch" aria-pressed=${String(on)} onclick=${onclick}>${words}</button>`
const pills = (label, list) => html`<div class="sql" role="radiogroup" aria-label=${label}>${list}</div>`
const pic = (d) => icon(d, 22, 1.6)
function think(cx, set) {
  const d = cx.data, l = usable(d), m = mind(d), title = `What should ${name()} think with?`
  if (!connecting(cx)) return [title, l.length > 1 ? 'You can change this later. It keeps its memories.' : 'This one works. You can change it later.', html`${pills('What it thinks with', l.map((x) => pill({ key: x.id, small: l.length > 4, tone: TINT[MAKERS.find((k) => k.provider === x.provider)?.id ?? x.id] ?? TINT.server, pic: sign(x.id === 'claude' ? 'claude' : MAKERS.find((k) => k.provider === x.provider)?.id ?? 'spark', 30), title: x.name, line: x.id === 'claude' ? `Through your Claude plan. ${d.signed ? 'You are signed in.' : `You sign ${name()} in right after it wakes.`}` : x.money ? `You pay for what it uses, at most ${costs(x)}.` : x.provider === 'chatgpt' ? 'Through your ChatGPT plan. When that is used up, it sleeps.' : 'It costs nothing for each use, and may think slowly.', on: m?.id === x.id, pick: { name: 'mind', onpick: () => set({ model: x.id }) } })))}
${m && !m.money && m.id !== 'claude' ? hours({ minutes: s.minutes, set: (minutes) => set({ minutes }) }) : ''}<button type="button" class="tx" onclick=${() => { ai.reset(); set({ other: true, open: '' }) }}>${icon('plus', 18)} Connect another one</button>`]
  if (ai.step !== 'maker') return [ai.title, ai.line, html`<div class="sai">${ai.view()}</div>`]
  if (s.open === 'plan') return ['Which plan?', `${name()} uses what it includes. No extra bill from us.`, pills('Your plan', PLANS.map(([id, t, line]) => pill({ key: id, tone: TINT[id], pic: sign(id, 30), title: t, line, on: s.who === id, pick: { name: 'plan', onpick: () => set({ who: id }) } })))]
  if (s.open === 'key') return ['Who made your key?', 'Or where your own model runs.', pills('Maker', MAKERS.filter((k) => !k.signs).map((k) => pill({ key: k.id, small: true, tone: TINT[k.id], pic: sign(k.id, 24), title: k.name, line: k.plan ? 'With a key' : k.sub, on: s.who === k.id, pick: { name: 'maker', onpick: () => set({ who: k.id }) } })))]
  return [title, 'Without a model it can’t think or answer. You can change this later.', pills('How it can think', MINDS.map(([id, t, line, i, tone]) => pill({ key: id, tone, pic: pic(i), title: t, line, on: s.way === id, pick: { name: 'way', onpick: () => set({ way: id }) } })))]
}
const you = (cx, set) => ['Who are you two?', 'Every agent here will know your name.', html`<div class="s2"><div class="sfd"><label for="me">What should they call you?</label><input id="me" class="fd" maxlength="80" autocomplete="off" value=${s.me} oninput=${(_e, el) => set({ me: el.value })}></div><div class="sfd"><label for="nm">And what do you call it?</label><input id="nm" class="fd" maxlength="40" autocomplete="off" value=${s.name} placeholder="Evo" oninput=${(_e, el) => set({ name: el.value })}></div></div>
<fieldset class="sfs"><legend>How do you like things done? <span>You can leave this out</span></legend><div class="tg">${WAYS.map((w) => chip(w, s.likes.includes(w), () => set({ likes: s.likes.includes(w) ? s.likes.filter((x) => x !== w) : [...s.likes, w] })))}</div><label class="vh" for="own">Or in your words</label><input id="own" class="fd" maxlength="400" autocomplete="off" placeholder="Or in your words" value=${s.own} oninput=${(_e, el) => set({ own: el.value })}></fieldset>
${house.setup?.passwordChanged === false ? html`<div class="sfd"><label for="pass">A password of your own for this house, if you want one</label><input id="pass" class="fd" type="password" maxlength="200" autocomplete="new-password" aria-describedby="passh" value=${s.pass} oninput=${(_e, el) => set({ pass: el.value })}><p id="passh" class="sm">At least 8 characters. ${window.wrenApp ? 'You need it to look in from a phone or another browser.' : 'Empty: the one you came in with stays.'}</p></div>` : ''}`]

// ---- the first picture
/** Whoever came for an agent of evoflock.com reads that it was not forgotten. */
const met = () => { const l = (house.meant ?? '').match(/@[a-z0-9-]+\/[a-z0-9-]+/gi) ?? []; return l.length ? html`<p class="sm">${l.join(' and ')} from evoflock.com ${l.length > 1 ? 'wait' : 'waits'} at the door. You see ${l.length > 1 ? 'them' : 'it'} once your first agent is awake.</p>` : '' }
const intro = (cx) => { const lives = lived()
  return html`<div class="flm" onpointerdown=${() => reel?.skip()}><canvas class="flc" data-own role="img" aria-label="A star falls, and somebody wakes. It gets a job. Two more come, and each does a part of it. Two of them are mixed, and their child does the same job faster. Then there are many, on a small world."></canvas>
<header class="shd"><b>Evoflock</b>${seen ? '' : html`<button type="button" class="tx" onclick=${skip}>Skip</button>`}</header><div class=${`flt ${seen ? 'on' : ''}`}><h1>Agents you keep.</h1><p class="lead">They learn how you like things done, train for your work, and stay. Run one of them, or a whole team, on your own laptop.</p>
<div class="tg" ?inert=${!seen}>${lives ? html`<a class="btn pri" href="#/">Go home</a>` : html`<a class="btn pri" href=${cx.href('start', { sub: 1 })}>Begin</a>`}${lives ? '' : html`<a class="btn" href=${cx.href('start', { sub: 'account' })}>I have an account</a>`}<a class="btn" href=${cx.href('guide')}>See how it works</a></div>${lives ? '' : html`${met()}<p class="sm">Two short steps. You can change almost everything later.${isPhone() ? ' They live on a computer that stays on. The phone is your window to it.' : ''}</p><p class="sm">Moving from another computer? <a href=${cx.href('arrive')}>Start from a backup</a>.</p>`}</div></div>` }

// ---- the account on evoflock.com. The person says yes to a code there, in a browser of their own; this page asks until they did
const WAIT = 2000
let acc = null // while that page is open: {d: what GET /evoflock says, fresh: making one, busy, wrong, timer}
/** Asks for a code, unless one is waiting or somebody is signed in already. */
async function signIn(o = {}) {
  const a = acc
  if (!a || a.busy) return
  Object.assign(a, { busy: true, wrong: '' }, o); now?.draw()
  try {
    const d = o.again || o.fresh !== undefined ? null : await get('/evoflock')
    if (a === acc) a.d = d && d.state !== 'out' ? d : await post('/evoflock/login', { fresh: a.fresh })
  } catch (err) { a.wrong = err.message }
  a.busy = false
  if (a === acc) now?.draw()
}
async function look(a) {
  if (a.busy || a.d?.state !== 'waiting') return
  const d = await get('/evoflock').catch(() => null) // asked again in a moment
  if (!d || a !== acc || a.busy) return
  if (d.state !== a.d.state) fresh = true
  a.d = d; now?.draw()
}
/** Begins with the page of the account and ends with it. A code nobody said yes to is called off. */
function atAccount(cx) {
  const on = cx?.sub[0] === 'account' && s.born === null && !lived()
  if (on === !!acc) return
  if (on) { const a = acc = { d: null, fresh: false, busy: false, wrong: '' }; a.timer = setInterval(() => void look(a), WAIT); void signIn(); return }
  const a = acc
  acc = null; clearInterval(a.timer)
  if (a.d?.state === 'waiting') del('/evoflock/login').catch(() => {})
}
function account(cx) {
  const { d, fresh: makes, busy, wrong } = acc ?? {}, site = siteOf(d?.link), waits = d?.state === 'waiting', inside = d?.state === 'in', on = cx.href('start', { sub: 1 })
  seen = true
  const title = inside ? `Hello, @${d.username}` : makes ? 'Make an account' : 'Welcome back'
  const line = inside ? 'You are signed in. Next you set up this computer, in two short steps.' : wrong || (waits ? `${makes ? 'Make your account' : 'Sign in'} on ${site} in your browser. It shows you a code. If it is this one, say yes there.` : d && !busy ? d.trouble ?? 'That code is not good any more.' : 'One moment…')
  return html`<div class="flm" onpointerdown=${() => reel?.skip()}><canvas class="flc" data-own role="img" aria-label="Many of them, on a small world."></canvas>
<header class="shd"><b>Evoflock</b></header><div class="flt on"><h1>${title}</h1><p class="lead" role="status">${line}</p>${waits ? html`<p class="fcd" role="status">${d.code}</p>` : ''}
<div class="tg">${inside ? html`<a class="btn pri" href=${on}>Go on</a>` : html`${waits ? html`<a class="btn pri" href=${d.link} target="_blank" rel="noopener">Open ${site}</a>` : busy || !acc ? '' : html`<button type="button" class="btn pri" onclick=${() => void signIn({ again: true })}>${wrong ? 'Try again' : 'Get a new code'}</button>`}<a class="btn qt bk" href=${cx.href('start')}>Back</a>`}</div>
${inside ? html`<p class="sm">Agents that live on another computer don’t come with your account. <a href=${cx.href('arrive')}>Bring them with a backup</a>.</p>` : html`<p class="sm">${waits ? 'This page goes on by itself. ' : ''}${makes ? html`You have one already? <button type="button" class="tx" ?disabled=${busy} onclick=${() => void signIn({ fresh: false })}>Sign in</button>` : html`No account yet? <button type="button" class="tx" ?disabled=${busy} onclick=${() => void signIn({ fresh: true })}>Make one</button>`}, or <a href=${on}>go on without</a>.</p>`}</div></div>`
}
/** It is on its way. Once it is there you are in its talk; what stands in the way of that, or was opened before, is said here. */
function born(cx) {
  const c = byId(s.born), is = c ? stateOf(c).is : 'waking', failed = is === 'failed', there = here(), signs = s.signs && there, again = () => { s.born = null; fresh = true; cx.draw() }
  const [title, line] = failed ? [`${name()} could not wake`, c.birth?.error ?? 'Its log has the details.'] : signs ? [`${name()} is here`, 'It can’t think until you sign it in with Claude.'] : there ? [`${name()} is here`, 'Tell it what you want to get done.'] : [`${name()} is waking up`, s.signs ? 'This takes about a minute. Then you sign it in with Claude.' : 'This takes about a minute. Then you are in its talk.']
  return html`<div class="sst2">${side(failed ? 'Something went wrong.' : there ? 'What do you want to get done?' : 'One moment, I am nearly there.', there, c?.alive ? creature(c, isPhone() ? 76 : 230) : undefined)}<div class="sqs"><div class="sq"><div><h1>${title}</h1><p class="slin" role="status">${line}</p></div>${failed || there ? '' : html`<div class="swk" aria-hidden="true"><i></i></div>`}
<div class="tg">${failed ? html`<button type="button" class="btn pri" onclick=${again}>Try again</button>` : html`${signs ? html`<a class="btn pri" href=${cx.href('models', { sub: ['new', 'claude', s.born] })} onclick=${() => choose(s.born)}>Sign it in with Claude</a>` : there ? html`<button type="button" class="btn pri" onclick=${() => void toTalk(cx)}>Talk with ${name()}</button>` : ''}${house.meant ? html`<a class="btn" href=${house.meant} onclick=${() => choose(s.born)}>See what you opened</a>` : ''}`}</div></div></div></div>`
}
const here = () => { const c = byId(s.born), is = c ? stateOf(c).is : 'waking'; return !!c?.alive && is !== 'failed' && is !== 'waking' }
let going = false
async function toTalk(cx) {
  if (going) return
  going = true
  try { choose(s.born); if (!roomWith(s.born)) await loadChat(); const r = roomWith(s.born); if (r) chat.write = r.id; cx.go('talk', r ? { sub: r.id } : {}) } finally { going = false }
}

/** What is not answered yet. */
const missing = () => (s.at === 1 && (s.open === 'plan' || s.open === 'key') && !s.who ? 'Choose one first.' : s.at === 2 && s.pass && s.pass.length < 8 ? 'The password needs at least 8 characters.' : '')

export default {
  css: true,
  async load(cx) { const { models } = await get('/models', cx.signal); return { models, signed: await signedFor(models, cx.signal) } },
  enter(cx) {
    now = cx
    ai ??= connectAI({ redraw: () => now?.draw(), later: name, early: canEarly, done: async (m) => { s.model = m.id; await now?.reload(); Object.assign(s, { other: false, open: '' }); ai.reset(); fresh = true; now?.draw() } })
    addEventListener('keydown', skip); addEventListener('resize', again)
    atAccount(cx)
    cx.draw()
  },
  turn(cx) { fresh = true; s.wrong = ''; atAccount(cx) },
  leave() { atAccount(null); removeEventListener('keydown', skip); removeEventListener('resize', again); reel?.stop(); reel = now = null; ai?.leave(); if (s.born !== null) s = blank() },
  drawn(cx) {
    keep(); strands(cx)
    const cv = cx.el.querySelector('.flc')
    if (!cv) { reel?.stop(); reel = null } else if (!reel || reel.cv !== cv) play(cv, seen ? END : 0)
    // nothing stands in the way: the talk opens by itself
    if (s.born !== null && !s.signs && !house.meant && here()) void toTalk(cx)
    const part = s.at === 1 && s.born === null ? `${ai?.step}${ai?.maker}${s.open}` : ''
    if (part !== asked) { if (asked && part) fresh = true; asked = part }
    if (!fresh) return
    fresh = false; cx.el.scrollTop = 0
    const h = cx.el.querySelector('h1'); h.tabIndex = -1; h.focus({ preventScroll: true })
  },
  view(cx) {
    if (!ai) return ''
    if (s.born !== null) return born(cx)
    s.at = lived() ? 0 : Math.max(0, Math.min(LAST, Number(cx.sub[0]) || 0))
    if (!s.at) return cx.sub[0] === 'account' && !lived() ? account(cx) : intro(cx)
    const set = (o) => { Object.assign(s, o, { wrong: '' }); cx.draw() }, [title, line, what] = (s.at === 1 ? think : you)(cx, set)
    // while one is connected, that part has its own buttons
    const own = s.at === 1 && connecting(cx) && ai.step !== 'maker'
    const go = () => {
      if (s.busy) return
      s.wrong = missing()
      if (s.wrong) return cx.draw()
      if (s.at === 2) return void wake(cx)
      if (!connecting(cx)) return cx.go('start', { sub: 2 })
      if (s.open) return ai.pick(s.who, s.open === 'plan' ? 'plan' : 'key')
      if (s.way === 'free') return ai.pick('free')
      set({ open: s.way, who: s.way === 'plan' ? 'chatgpt' : '' })
    }
    const back = () => { if (s.at === 2) return cx.go('start', { sub: 1 }); if (s.open) return set({ open: '' }); if (s.other) return set({ other: false }); cx.go('start') }
    return html`<div class="sst2"><svg class="svl" data-own aria-hidden="true" fill="none" stroke-linecap="round"></svg>${side(SAYS[s.at - 1]())}
<div class="sqs"><p class="sm sno">Step ${s.at} of ${LAST}</p><div class="sq" key=${s.at}><div><h1>${title}</h1><p class="slin">${line}</p></div>${what}</div>
${own ? '' : html`<div class="snv">${s.at === 1 ? html`<a class="tx" key="acc" href=${cx.href('start', { sub: 'account' })}>Sign in to evoflock.com</a>` : ''}<span class="gap"></span>${s.wrong ? html`<p class="btx" role="alert">${icon('warn', 18)}<span>${s.wrong}</span></p>` : ''}<button type="button" key="back" class="btn qt bk" onclick=${back}>Back</button><button type="button" class="btn pri" ?disabled=${s.busy} onclick=${go}>${s.at < LAST ? 'Next' : s.busy ? 'One moment…' : 'Start'}</button></div>`}</div></div>`
  },
}

// ---- the film: any key or press goes to its end
const skip = () => reel?.skip()
function play(cv, from) {
  reel?.stop()
  reel = Object.assign(film(cv, { from, still: still(), light: document.documentElement.dataset.theme === 'light', onend: () => { if (!seen) { seen = true; now?.draw() } } }), { cv })
}
const again = () => { if (now) strands(now); if (reel?.cv.isConnected) play(reel.cv, reel.now) }
