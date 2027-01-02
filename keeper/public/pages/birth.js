// Waking one more, in a few questions: who, its job, its life, its mind, its place, a first word. Then it wakes. #/birth/3 is the
// third question. Who is asked when evoflock.com has official agents; one of them knows its job already. On the left is what it
// will read first, from your answers.
import { amount } from '../lib/amount.js'
import { get, of, post, put } from '../lib/api.js'
import { environments, inOrder, titleOf, whatOf } from '../lib/environments.js'
import { creature } from '../lib/creature.js'
import { byId, choose, house, nameOf, refresh, stateOf } from '../lib/house.js'
import { sky } from '../lib/parts.js'
import { icon, isPhone, pick } from '../lib/ui.js'
import { html } from '../lib/view.js'
import { answers, box, firstWords, hours, JOBS, tape } from './birth-parts.js'
import { signedFor } from './connections-forms.js'
import { read } from './genome-card.js'
import { CALLERS, letIt, LIMITS } from './on-task.js'
import { drawn, fromFile, keyOf, mayBoxes, nameOfIt, officials, story, take, whoCards, withMine } from './official-parts.js'

const Q = {
  who: ['Who should wake up?', 'Take one that knows its job already, or begin with someone new.'],
  job: ['What should it do?', 'This is its first job. It is still someone with a will of its own.'],
  life: ['How should it live?', 'You can change this later, in both directions.'],
  mind: ['What will it think with?', 'You can change this later. It keeps its memories.'],
  place: ['Where does it live, and with whom?', 'Each one has a place of its own that no other can open.'],
  first: ['Anything to tell it first?', 'It reads this when it opens its eyes.'],
}
const SIGN = 'It can’t think until you sign it in with Claude.'
// agent: one of the official ones, or null for somebody new; chosen: that was answered; taken: its file, once it is here
const blank = () => ({ at: 'job', agent: null, chosen: false, taken: null, prog: false, net: false, job: 'none', own: '', comes: false, limit: 15, callers: 'agents', days: 30, model: null, minutes: 240, share: false, day: '', place: null, bare: false, open: false, q: '', mode: 'with', board: 'commons', asks: true, give: [], first: '', name: '', note: false, busy: false, wrong: '', born: null, signs: false, unset: [] })
// kept while the app is open, so that connecting another model on the way loses nothing
let s = blank(), fresh = false, offer = { agents: [], away: false }

const quiet = (p) => p.catch((err) => { if (err.status === 401 || err.name === 'AbortError') throw err; return null })
export const cannot = (m) => (m.broken ? 'Its settings can’t be read.' : m.money?.varies ? 'It has no fixed price.' : m.money?.low ? 'Its limit is too low.' : m.test && !m.test.answered ? 'It didn’t answer when it was tested.' : m.test && !m.test.tools ? 'It can’t use tools.' : '')
const usd = (v) => `$${Number.isInteger(v) ? v : v.toFixed(2)}`
const amounts = (m) => [m.money.day === null ? '' : `${usd(m.money.day)} a day`, m.money.week === null ? '' : `${usd(m.money.week)} a week`].filter(Boolean).join(' and ')
const about = (m, signed) => cannot(m) || (m.id === 'claude' ? `Through your Claude plan. ${signed ? 'You are signed in.' : 'You sign it in right after it wakes.'}` : m.money ? `You pay for what it uses, at most ${amounts(m)}${m.usedBy.length ? ', together with the others' : ''}.` : m.provider === 'chatgpt' ? 'Through your ChatGPT plan. When that is used up, it sleeps.' : 'It costs nothing, and may think slowly.')

/** The environments it can run in: {id, host, name, line, count, why, off, def}. Names and limits are those of the settings. */
let envs = null
function places() {
  // the file of one that knows its job lies in this house, and what it may use can be kept from it only here
  const known = s.agent !== null
  // a house from before there were environments shows its computers as they are
  const all = envs ?? [{ id: 'here', here: true, called: 'This computer', status: 'online', lives: null, default: true }, ...house.hosts.map((h) => ({ id: h.id, here: false, called: h.name, status: h.status, machine: h.machine, lives: null }))]
  return inOrder(all).map((e) => {
    const why = !e.here && s.comes ? 'One that comes for a task can only be here.' : !e.here && known ? 'Only someone new can wake there.' : !e.here && e.status !== 'online' ? 'It can’t be reached right now.' : e.full ? `Full: you set that at most ${e.most} live there.` : ''
    return { id: e.id, host: e.here ? null : e.id, name: titleOf(e), line: whatOf(e) || (e.here ? 'Evoflock runs here' : 'A computer you paired'), count: e.lives == null ? '' : e.most ? `${e.lives} of ${e.most} agents` : `${e.lives} ${e.lives === 1 ? 'agent' : 'agents'}`, why, off: !!why, def: !!e.default }
  })
}
/** Without walls: only on the house's own computer, only one, and only someone new. */
function mayBare(p) {
  const one = house.creatures.find((c) => c.id === 1), free = house.setup?.bareHost !== false && (!one || (one.runtime === 'bare' && !one.alive && !one.birth))
  return free && !s.comes && !p.host && !p.off && s.agent === null
}
// the one you chose, else the one that new ones start in, else the first that is free
const placeNow = () => { const all = places(), l = all.filter((p) => !p.off), p = l.find((x) => x.id === s.place) ?? l.find((x) => x.def) ?? l[0] ?? all[0]; return { ...p, runtime: s.bare && mayBare(p) ? 'bare' : 'container' } }
/** Who is chosen in the first question before anything was pressed: the first official one. */
const who = () => (s.chosen || s.at !== 'who' ? s.agent : offer.agents[0] ?? null)
const steps = () => [...(offer.agents.length || offer.away || s.agent ? ['who'] : []), ...(who() ? [] : ['job']), 'life', 'mind', 'place', 'first']
const task = () => (s.agent ? '' : s.own.trim() || JOBS.find((j) => j.id === s.job).task)
const ended = (d) => d.lives.filter((l) => !l.alive && l.lastWords).at(-1) ?? null
/** What one thinks with when nobody chose it; null: nothing can be used. */
export const usual = (models) => { const ok = models.filter((m) => !cannot(m)); return ok.length === 1 ? ok[0] : ok.find((m) => m.id !== 'claude' && m.test) ?? ok[0] ?? null }
const model = (d) => d.models.find((m) => m.id === s.model && !cannot(m)) ?? usual(d.models)
/** It is to answer mail, in a home that can hand it a mailbox. */
const needsMail = () => !s.agent && s.job === 'mail' && !s.own.trim() && !placeNow().host
const mailboxes = (d) => d.connections.filter((c) => c.kind === 'mail' && c.usable)
/** The questions from the beginning, for one that lives here or comes for a task. */
export const startAs = (comes) => { s = blank(); s.comes = comes }

/** What is not answered yet, or cannot be sent. */
function missing(d) {
  const m = model(d)
  if (s.at === 'mind' && !m) return 'Connect something for it to think with first.'
  if (s.at === 'mind' && m.money && s.share && !(amount(s.day, { whole: true }) > 0)) return 'Say how many dollars a day it may use.'
  return ''
}
async function wake(cx) {
  if (s.agent && !await bring(cx, s.agent)) return
  const d = cx.data, m = model(d), p = placeNow(), t = task(), end = ended(d)
  const body = { lifespanDays: s.comes ? null : s.days, mode: s.comes ? 'with' : s.mode, runtime: p.runtime, boards: s.board, ...(p.host ? { host: p.host } : {}), ...(s.agent ? fromFile(s.agent, s.taken, s) : {}), ...(t ? { task: t } : {}), ...(s.first.trim() ? { firstMessage: s.first.trim() } : {}), ...(s.name.trim() ? { name: s.name.trim() } : {}), ...(s.note && end ? { lastNoteFrom: end.lifeId } : {}) }
  // Claude is what it gets anyway
  if (m.id !== 'claude') Object.assign(body, { model: m.id, limit: m.money ? { kind: 'money', day: s.share ? amount(s.day, { whole: true }) : null, week: null } : { kind: 'time', minutesPerDay: s.minutes } })
  s.busy = true; s.wrong = ''; cx.draw()
  let r
  try {
    // nobody wakes before the welcome is finished; whoever came as far as this is not sent back to it
    if (house.setup?.setupDone === false) { await post('/setup', { step: 'done', data: {} }); house.setup = await get('/setup') }
    r = await post('/creatures', body)
  } catch (err) { s.busy = false; s.wrong = err.message; return cx.draw() }
  const id = r.creatureId ?? 1, unset = [r.boardsError, r.modelError].filter(Boolean)
  if (s.comes) await letIt(id, s.limit, s.callers === 'agents').catch((err) => unset.push(err.message))
  if (!s.asks) await put(`/connections/creatures/${id}`, { asks: false }).catch((err) => unset.push(err.message))
  for (const c of s.give) await put(`/connections/${c}/creatures/${id}`, { give: true }).catch((err) => unset.push(err.message))
  Object.assign(s, { busy: false, born: id, signs: m.id === 'claude' && !p.host && !r.signedIn && !d.signed, unset })
  fresh = true
  await refresh()
  cx.draw()
}

/** Its file comes into the house when it is chosen, so what it worked with is known before it wakes. */
async function bring(cx, a) {
  const was = s.agent?.name, named = (n) => (!s.name.trim() || s.name === was || s.name === s.taken?.card.name ? n : s.name)
  if (!a) { Object.assign(s, { name: named(''), agent: null, chosen: true, taken: null }); return true }
  if (s.taken?.key === keyOf(a)) return true
  s.busy = true; s.wrong = ''; cx.draw()
  try { const t = await take(a); Object.assign(s, { name: named(t.card.name), agent: a, chosen: true, taken: t, prog: t.prog, net: t.net }) } catch (err) { s.wrong = err.message }
  s.busy = false
  if (s.wrong) cx.draw()
  return !s.wrong && !cx.signal.aborted
}
const readIt = (cx, a) => html`<button type="button" class="tx" ?disabled=${s.busy} onclick=${async () => { if (await bring(cx, a)) { cx.draw(); await read(cx, s.taken.card, true) } }}>Read everything it brings along</button>`
/** On the left while one of them is chosen: who it is, and all that it brings along. */
const told = (cx, a, phone) => { const more = phone ? '' : story(a, () => cx.draw())
  return html`${nameOfIt(a, phone ? 26 : 34)}<p class="lead" aria-live="polite">${a.tagline}</p>${more ? html`<p class="bma">${more}</p>` : ''}${phone ? '' : readIt(cx, a)}` }

/** One row of an environment: whether it can be reached, its name, what it is, and how many live there or why it can't be taken. */
const envRow = (p, mark) => html`<span class=${`bed ${p.off ? 'no' : ''}`} aria-hidden="true"></span><span class="ben"><b>${p.name}</b><small>${p.line}</small></span>${mark && p.def ? html`<span class="bet">New ones start here</span>` : ''}<span class="bec">${p.why || p.count}</span>`
/** Where it runs: the chosen environment, and behind it the list of all. From eight on, the list can be searched. */
function runsIn(cx, now, set) {
  const all = places()
  if (all.length === 1) return html`<div class="bfs"><span class="blg">Runs in</span><div class="bef one">${envRow(now, false)}</div><p class="sm bem">Your only environment so far. <a href=${cx.href('computers')}>Add another computer</a></p></div>`
  const q = s.q.trim().toLowerCase(), hit = all.filter((p) => !q || `${p.name} ${p.line}`.toLowerCase().includes(q))
  const shut = (e) => { if (e.key !== 'Escape' || !s.open) return; e.stopPropagation(); set({ open: false, q: '' }); cx.el.querySelector('.bef')?.focus() }
  return html`<div class="bfs bew" onkeydown=${shut}><span class="blg" id="envl">Runs in</span>
    <button type="button" class="bef" aria-haspopup="listbox" aria-expanded=${String(s.open)} aria-label=${`Runs in: ${now.name}`} onclick=${() => set({ open: !s.open, q: '' })}>${envRow(now, false)}${icon('M5 7.5l5 5 5-5', 20, 2)}</button>
    ${now.host && !s.open ? html`<p class="sm bem">Your models work there too. Their keys stay here. Jobs and projects are only for agents who live where your home runs.</p>` : ''}
    ${s.open ? html`<div class="bel">${all.length > 7 ? html`<input class="fd bes" type="search" autocomplete="off" aria-label="Find an environment" placeholder="Find by name, kind or machine" value=${s.q} oninput=${(_e, el) => set({ q: el.value })} onkeydown=${(e) => { if (e.key !== 'Enter') return; e.preventDefault(); const first = hit.find((p) => !p.off); if (first) set({ place: first.id, open: false, q: '' }) }}>` : ''}
      <div class="beo" role="listbox" aria-labelledby="envl">${hit.map((p) => html`<button type="button" key=${p.id} role="option" class=${`beb ${p.off ? 'off' : ''}`} aria-selected=${String(p.id === now.id)} aria-disabled=${p.off ? 'true' : null} onclick=${() => { if (!p.off) set({ place: p.id, open: false, q: '' }) }}>${envRow(p, true)}</button>`)}${hit.length ? '' : html`<p class="sm bem">No environment has that in its name.</p>`}</div>
      <div class="bex"><span class="sm" role="status">${q ? `${hit.length} of ${all.length} environments` : `${all.length} environments`}</span><a class="tx" href=${cx.href('computers')}>Add an environment</a></div></div>` : ''}</div>`
}

function question(cx, d, set) {
  if (s.at === 'who') {
    const a = who()
    return html`${whoCards({ agents: offer.agents, value: a ? keyOf(a) : 'none', onpick: (agent) => set({ agent, chosen: true }), fresh: true })}${a && isPhone() ? readIt(cx, a) : ''}${offer.away ? html`<div class="off0" role="status"><b>The official agents can’t be shown right now</b>evoflock.com doesn’t answer. Whoever you brought in earlier is in your lab.<div class="tg"><button type="button" class="btn" onclick=${() => void cx.reload()}>Try again</button><a class="btn" href=${cx.href('lab')}>Open the lab</a></div></div>` : html`<a class="tx" href=${cx.href('shared')}>See what others share on evoflock.com</a>`}`
  }
  if (s.at === 'job') return html`${answers({ name: 'job', label: Q.job[0], value: s.own.trim() ? null : s.job, list: JOBS, onpick: (job) => set({ job, own: '', ...(job === 'mail' && !s.give.length && mailboxes(d).length === 1 ? { give: [mailboxes(d)[0].id] } : {}) }) })}<div class="bfd"><label for="own">Or in your words</label><input id="own" class="fd" maxlength="2000" value=${s.own} placeholder="Remind me of birthdays, and find a present" oninput=${(_e, el) => set({ own: el.value })}></div>`
  if (s.at === 'life') return html`${answers({ name: 'lives', label: Q.life[0], value: s.comes ? 'task' : 'here', list: [{ id: 'here', name: 'It lives here', line: 'It has days and nights, remembers what it did and grows with it. Good for long work and for talking.' }, { id: 'task', name: 'It comes for a task', line: 'It starts when called, hands in the result and is gone again. It starts the same each time and costs nothing in between. Good for checks and small jobs that repeat.' }], onpick: (v) => set({ comes: v === 'task' }) })}
    ${s.comes ? html`<div class="bch"><div class="brw"><span>Who may call it<small>An agent can call it to check what it did.</small></span>${pick({ value: s.callers, options: CALLERS, label: 'Who may call it', onchange: (callers) => set({ callers }) })}</div><div class="brw"><span>It stops at the latest after<small>Then you get what it has so far.</small></span>${pick({ value: s.limit, options: LIMITS, label: 'It stops at the latest after', onchange: (v) => set({ limit: Number(v) }) })}</div></div>` : html`<fieldset class="bfs"><legend>How long it lives. It will be told, and this can’t be changed later.</legend>${tape({ days: s.days, set: (days) => set({ days }) })}</fieldset>`}`
  if (s.at === 'mind') {
    const m = model(d)
    return html`${d.models.length ? answers({ name: 'mind', label: Q.mind[0], value: m?.id, list: d.models.map((x) => ({ id: x.id, name: x.name, line: about(x, d.signed), off: !!cannot(x) })), onpick: (id) => set({ model: id }) }) : ''}<a class="tx" href=${cx.href('models', { sub: 'new' })}>${icon('plus', 18)}&nbsp;Connect another one</a>
      ${m?.money ? html`<fieldset class="bfs"><legend>How much of it may it use?</legend>${answers({ name: 'share', label: 'How much of it may it use?', value: s.share ? 'own' : 'all', list: [{ id: 'all', name: 'All of it', line: `${amounts(m)}, shared with everyone who has it.` }, { id: 'own', name: 'At most a part of it' }], onpick: (v) => set({ share: v === 'own' }) })}${s.share ? html`<div class="bfd"><label for="shr">Dollars a day</label><input id="shr" class="fd" inputmode="decimal" value=${s.day} oninput=${(_e, el) => set({ day: el.value })}></div>` : ''}</fieldset>` : m && m.id !== 'claude' ? hours({ minutes: s.minutes, set: (minutes) => set({ minutes }) }) : ''}`
  }
  if (s.at === 'place') {
    const boards = d.boards, now = placeNow()
    return html`${runsIn(cx, now, set)}
      <div class="b2"><fieldset class="bfs"><legend>How it lives there</legend>${mayBare(now) ? answers({ name: 'walls', label: 'How it lives there', value: now.runtime === 'bare' ? 'bare' : 'room', list: [{ id: 'room', name: 'In a room of its own', line: 'Walled off from the others there.' }, { id: 'bare', name: 'Without walls', line: 'It may use that whole computer. Only one there can.' }], onpick: (v) => set({ bare: v === 'bare' }) }) : html`<p class="bwl"><b>In a room of its own</b><small>Walled off from the others there.</small></p>`}</fieldset>${s.comes ? '' : html`<fieldset class="bfs"><legend>You</legend>${answers({ name: 'mode', label: 'You', value: s.mode, list: [{ id: 'with', name: 'You can talk to it', line: 'Your messages wake it early.' }, { id: 'alone', name: 'You only watch', line: 'You can change this later.' }], onpick: (mode) => set({ mode }) })}</fieldset>`}</div>
      ${s.agent ? html`<fieldset class="bfs ofa"><legend>What ${s.agent.name} may use</legend>${mayBoxes({ needs: s.taken?.needs, prog: s.prog, net: s.net, set })}${s.taken?.card.files ? html`<p class="sm">It also brings ${s.taken.card.files === 1 ? 'a file' : `${s.taken.card.files} files`}. <a class="tx" href=${cx.href('brings', { sub: s.taken.card.id })}>Read them and wake it with them</a>. This way it comes without.</p>` : ''}</fieldset>` : ''}
      <div class="bch">${boards.length ? html`<div class="brw"><span>Where it meets others<small>On a board nobody knows who is who. Without one, it lives apart.</small></span>${pick({ value: s.board, options: [...boards.map((b) => ({ value: b.id === 1 ? 'commons' : b.id, label: `The board ${b.name}` })), { value: 'none', label: 'No board' }], label: 'Its board', onchange: (v) => set({ board: v === 'commons' || v === 'none' ? v : Number(v) }) })}</div>` : ''}
        ${box(s.asks, 'Ask me before it sends, pays or deletes', 'It writes a draft and waits for your yes.', (asks) => set({ asks }))}
        ${placeNow().host ? '' : d.connections.map((c) => box(s.give.includes(c.id), `Give it ${c.name}`, 'One of your extensions.', (on) => set({ give: on ? [...s.give, c.id] : s.give.filter((x) => x !== c.id) })))}
        ${needsMail() && !mailboxes(d).length ? html`<p class="sm">It can’t read your mail yet. You connect your mailbox right after it wakes.</p>` : ''}</div>`
  }
  const end = ended(d)
  return html`<div class="bfd"><label for="fst">First message, if you like</label><textarea id="fst" class="fd" maxlength="4000" placeholder="Hello. Take your time." oninput=${(_e, el) => set({ first: el.value })}>${s.first}</textarea></div><div class="bfd"><label for="nam">Its name, or leave it empty and it picks its own</label><input id="nam" class="fd" maxlength="40" autocomplete="off" value=${s.name} oninput=${(_e, el) => set({ name: el.value })}></div>${end ? html`<div class="bch">${box(s.note, `Give it ${end.name ?? 'the last one'}’s last note`, `“${end.lastWords.length > 120 ? `${end.lastWords.slice(0, 119)}…` : end.lastWords}”`, (note) => set({ note }))}</div>` : ''}`
}

const past = (id) => steps().indexOf(s.at) >= steps().indexOf(id)
const words = () => [firstWords.new, s.name.trim() ? `${firstWords.named(s.name.trim())}.` : `${firstWords.noName}.`, past('life') ? firstWords.life(s.comes ? null : s.days) : '', past('place') ? firstWords[s.comes ? 'with' : s.mode] : '', task() ? firstWords.task(task()) : '', s.first.trim() ? `“${s.first.trim()}”` : ''].filter(Boolean).join(' ')

export default {
  css: true,
  async load(cx) {
    const [models, boards, connections, lives, where, found] = await Promise.all([get('/models', cx.signal), quiet(get('/boards', cx.signal)), quiet(get('/connections', cx.signal)), quiet(get('/lives', cx.signal)), quiet(environments(cx.signal)), officials()])
    const signed = await signedFor(models.models, cx.signal)
    offer = { ...found, agents: withMine(found.agents, s.agent) }
    envs = where?.environments ?? null
    return { signed, models: models.models, boards: (boards?.boards ?? []).filter((b) => !b.closed && !b.circle).sort((a, b) => a.id - b.id), connections: connections?.connections ?? [], lives: lives?.lives ?? [] }
  },
  turn() { fresh = true },
  leave() { if (s.born !== null) s = blank() },
  drawn(cx) { if (!fresh) return; fresh = false; cx.el.scrollTop = 0; const h = cx.el.querySelector('h1'); h.tabIndex = -1; h.focus({ preventScroll: true }) },
  view(cx) {
    const d = cx.data, phone = isPhone(), set = (o) => { Object.assign(s, o, { wrong: '' }); cx.draw() }
    // the first question decides how many there are
    s.at = Number(cx.sub[0]) > 1 ? '' : 'who'
    s.at = steps()[Math.max(1, Math.min(steps().length, Number(cx.sub[0]) || 1)) - 1]
    const all = steps(), at = all.indexOf(s.at) + 1, a = who()
    const c = s.born === null ? null : byId(s.born), here = c ? stateOf(c) : null, failed = here?.is === 'failed', there = !!c && c.alive && !['waking', 'failed'].includes(here.is) && c.state !== 'waking', signs = s.signs && !!c?.alive && !['waking', 'failed'].includes(here.is), name = c?.name ?? 'It'
    const done = s.born !== null, [title, line] = !done ? (s.at === 'place' && s.agent ? ['Where does it live, and what may it use?', Q.place[1]] : Q[s.at]) : failed ? ['It could not be born', c.birth.error ?? 'Its log has the details.'] : there ? [`${name === 'It' ? 'It is' : `${name} is`} here`, signs ? SIGN : s.comes ? 'It gets ready now. Then it comes whenever you give it a task.' : 'You will read its first words on its page.'] : ['It is waking up', signs ? SIGN : 'This takes about a minute. You can go on with something else.']
    const mail = done && !failed && needsMail() && !mailboxes(d).length
    const go = async (e) => { e.preventDefault(); if (s.busy) return; const no = missing(d); if (no) { s.wrong = no; return cx.draw() } if (s.at === 'who' && !await bring(cx, a)) return; if (at < all.length) return cx.go('birth', { sub: at + 1 }); await wake(cx) }
    const stop = (e) => { e.preventDefault(); s = blank(); location.hash = '#/' }
    return html`<div class="bth"><aside class="btl tall">${sky(phone ? 236 : 1400, '')}<div class="btw">${s.at === 'who' && a && !done ? told(cx, a, phone) : html`<p>The first thing it will know</p><p class="sf" aria-live="polite">${words()}</p>`}</div><div class="bte">${there || (c?.alive && !failed) ? creature(c, phone ? 92 : 190) : a && !failed ? drawn(a, phone ? 92 : 210, s.at === 'who' && !done) : html`<span class=${`egg ${done && !failed ? 'on' : ''}`} aria-hidden="true"></span>`}</div></aside>
      <form class="btr" novalidate onsubmit=${go}>${done ? '' : html`<div class="btt"><span>Step ${at} of ${all.length}</span><a class="btn qt" href="#/" onclick=${stop}>Cancel</a></div><div class="btb" aria-hidden="true">${all.map((_, i) => html`<i class=${i < at ? 'on' : ''}></i>`)}</div>`}
        <div class="bth1"><h1>${title}</h1><p class="lead" role=${done ? 'status' : null}>${line}</p></div>${done ? '' : question(cx, d, set)}
        ${mail ? html`<p>It can’t read your mail yet: it has no mailbox.</p>` : ''}
        ${done && s.unset.length ? html`<p class="btx" role="alert">${icon('warn', 18)}<span>One thing could not be set: ${s.unset[0]} You can do it on its settings page.</span></p>` : ''}${s.wrong ? html`<p class="btx" role="alert">${icon('warn', 18)}<span>${s.wrong}</span></p>` : ''}
        <div class="btn2">${done ? html`${failed ? html`<button type="button" class="btn pri" onclick=${() => { void of(c.id).post('/command', { do: 'birth-drop' }).then(refresh, () => {}); s.born = null; fresh = true; cx.draw() }}>Try again</button>` : html`${signs ? html`<a class="btn pri" href=${cx.href('models', { sub: ['new', 'claude', s.born] })} onclick=${() => choose(s.born)}>Sign it in with Claude</a>` : ''}${mail ? html`<a class=${signs ? 'btn' : 'btn pri'} href=${cx.href('connections', { sub: ['new', 'mail', s.born] })}>Connect your mailbox</a>` : ''}<a class=${signs || mail ? 'btn' : 'btn pri'} href=${cx.href('home', { c: s.born })} onclick=${() => choose(s.born)}>${there ? `Go to ${name === 'It' ? 'its page' : nameOf(c)}` : 'Go to its page'}</a>`}${failed ? '' : html`<button type="button" class="btn" onclick=${() => { s = blank(); fresh = true; if (at === 1) cx.draw(); else cx.go('birth') }}>Wake another</button>`}` : html`${at > 1 ? html`<a key="back" class="btn qt bk" href=${cx.href('birth', { sub: at - 1 })}>Back</a>` : ''}<button type="submit" class=${`btn pri${s.busy ? '' : ' go'}`} ?disabled=${s.busy}>${s.busy ? 'It is on its way…' : at < all.length ? 'Next' : 'Wake it'}</button>`}</div></form></div>`
  },
}
