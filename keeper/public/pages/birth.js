// Waking one more, in five questions: its job, its life, its mind, its place, a first word. Then it wakes. #/birth/3 is the
// third question. On the left is what it will read first, from your answers.
import { get, post, put } from '../lib/api.js'
import { creature } from '../lib/creature.js'
import { byId, choose, house, nameOf, refresh, stateOf } from '../lib/house.js'
import { sky } from '../lib/parts.js'
import { icon, isPhone, pick } from '../lib/ui.js'
import { html } from '../lib/view.js'
import { answers, box, firstWords, hours, tape } from './birth-parts.js'

const JOBS = [
  { id: 'mail', name: 'Answer my mail', line: 'It writes answers. You say yes before one is sent.', task: 'Answer my mail: write the answers, and ask me before one is sent' },
  { id: 'watch', name: 'Watch orders and numbers', line: 'It tells you when something looks wrong.', task: 'Watch my orders and numbers, and tell me when something looks wrong' },
  { id: 'write', name: 'Write posts and texts', line: 'Drafts in your voice, for you to read first.', task: 'Write posts and texts in my voice, as drafts for me to read first' },
  { id: 'none', name: 'Nothing special', line: 'It finds out by itself what it likes.', task: '' },
]
const Q = [['What should it do?', 'This is its first job. It is still someone with a will of its own.'], ['How long will it live?', 'It will be told, and this can’t be changed later.'], ['What will it think with?', 'You can change this later. It keeps its memories.'], ['Where does it live, and with whom?', 'Each one has a place of its own that no other can open.'], ['Anything to tell it first?', 'It reads this when it opens its eyes.']]
const blank = () => ({ at: 1, job: 'none', own: '', days: 30, model: null, minutes: 240, share: false, day: '', place: null, mode: 'with', board: 'commons', asks: true, give: [], first: '', name: '', note: false, busy: false, wrong: '', born: null, unset: [] })
// kept while the app is open, so that connecting another model on the way loses nothing
let s = blank(), fresh = false

const quiet = (p) => p.catch((err) => { if (err.status === 401 || err.name === 'AbortError') throw err; return null })
const cannot = (m) => (m.broken ? 'Its settings can’t be read.' : m.money?.varies ? 'It has no fixed price.' : m.money?.low ? 'Its limit is too low.' : m.test && !m.test.answered ? 'It didn’t answer when it was tested.' : m.test && !m.test.tools ? 'It can’t use tools.' : '')
const usd = (v) => `$${Number.isInteger(v) ? v : v.toFixed(2)}`
const amounts = (m) => [m.money.day === null ? '' : `${usd(m.money.day)} a day`, m.money.week === null ? '' : `${usd(m.money.week)} a week`].filter(Boolean).join(' and ')
const about = (m) => cannot(m) || (m.id === 'claude' ? 'Through your Claude plan. It has to be signed in for itself, in its settings.' : m.money ? `You pay for what it uses, at most ${amounts(m)}${m.usedBy.length ? ', together with the others' : ''}.` : m.provider === 'chatgpt' ? 'Through your ChatGPT plan. When that is used up, it sleeps.' : 'It costs nothing, and may think slowly.')

/** Where it can live: {id, host, runtime, name, line, off}. The names and limits are those of the environments in the settings. */
let envs = null
function places() {
  const one = house.creatures.find((c) => c.id === 1), free = house.setup?.bareHost !== false && (!one || (one.runtime === 'bare' && !one.alive && !one.birth)), other = s.model && s.model !== 'claude'
  const env = (id) => envs?.find((e) => e.id === id), full = (e) => (e?.full ? `Full: you set that at most ${e.most} live there.` : '')
  const here = env('here'), name = here?.name ?? 'This computer'
  return [{ id: 'here', runtime: 'container', name, line: full(here) || 'In a room of its own, walled off from the others.', off: !!here?.full }, ...(free ? [{ id: 'bare', runtime: 'bare', name: `${name}, without walls`, line: full(here) || 'It may use the whole computer. Only one can live like that.', off: !!here?.full }] : []),
    ...house.hosts.map((h) => { const e = env(h.id), away = h.status !== 'online'; return { id: h.id, host: h.id, runtime: 'container', name: e?.name ?? h.name, line: away ? 'It can’t be reached right now.' : full(e) || (other ? 'There it can only think with Claude.' : 'A computer you paired.'), off: away || other || !!e?.full } })]
}
// the one you chose, else the one that new ones start in, else the first that is free
const placeNow = () => { const all = places(), l = all.filter((p) => !p.off); return l.find((p) => p.id === s.place) ?? l.find((p) => p.id === envs?.find((e) => e.default)?.id) ?? l[0] ?? all[0] }
const task = () => s.own.trim() || JOBS.find((j) => j.id === s.job).task
const ended = (d) => d.lives.filter((l) => !l.alive && l.lastWords).at(-1) ?? null
const model = (d) => { const ok = d.models.filter((m) => !cannot(m)); return ok.find((m) => m.id === s.model) ?? (ok.length === 1 ? ok[0] : ok.find((m) => m.id !== 'claude' && m.test) ?? ok[0] ?? null) }

/** What is not answered yet, or cannot be sent. */
function missing(d) {
  const m = model(d)
  if (s.at === 3 && !m) return 'Connect something for it to think with first.'
  if (s.at === 3 && m.money && s.share && !(Number(s.day.replace(',', '.')) > 0)) return 'Say how many dollars a day it may use.'
  return ''
}
async function wake(cx) {
  const d = cx.data, m = model(d), p = placeNow(), t = task(), end = ended(d)
  const body = { lifespanDays: s.days, mode: s.mode, runtime: p.runtime, boards: s.board, ...(p.host ? { host: p.host } : {}), ...(t ? { task: t } : {}), ...(s.first.trim() ? { firstMessage: s.first.trim() } : {}), ...(s.name.trim() ? { name: s.name.trim() } : {}), ...(s.note && end ? { lastNoteFrom: end.lifeId } : {}) }
  // Claude is what it gets anyway
  if (m.id !== 'claude') Object.assign(body, { model: m.id, limit: m.money ? { kind: 'money', day: s.share ? Number(s.day.replace(',', '.')) : null, week: null } : { kind: 'time', minutesPerDay: s.minutes } })
  s.busy = true; s.wrong = ''; cx.draw()
  let r
  try { r = await post('/creatures', body) } catch (err) { s.busy = false; s.wrong = err.message; return cx.draw() }
  const id = r.creatureId ?? 1, unset = r.boardsError ? [r.boardsError] : []
  if (!s.asks) await put(`/connections/creatures/${id}`, { asks: false }).catch((err) => unset.push(err.message))
  for (const c of s.give) await put(`/connections/${c}/creatures/${id}`, { give: true }).catch((err) => unset.push(err.message))
  Object.assign(s, { busy: false, born: id, unset })
  fresh = true
  await refresh()
  cx.draw()
}

function question(cx, d, set) {
  if (s.at === 1) return html`${answers({ name: 'job', label: Q[0][0], value: s.own.trim() ? null : s.job, list: JOBS, onpick: (job) => set({ job, own: '' }) })}<div class="bfd"><label for="own">Or in your words</label><input id="own" class="fd" maxlength="2000" value=${s.own} placeholder="Remind me of birthdays, and find a present" oninput=${(_e, el) => set({ own: el.value })}></div>`
  if (s.at === 2) return tape({ days: s.days, set: (days) => set({ days }) })
  if (s.at === 3) {
    const m = model(d)
    return html`${d.models.length ? answers({ name: 'mind', label: Q[2][0], value: m?.id, list: d.models.map((x) => ({ id: x.id, name: x.name, line: about(x), off: !!cannot(x) })), onpick: (id) => set({ model: id }) }) : ''}<a class="tx" href=${cx.href('models', { sub: 'new' })}>${icon('plus', 18)}&nbsp;Connect another one</a>
      ${m?.money ? html`<fieldset class="bfs"><legend>How much of it may it use?</legend>${answers({ name: 'share', label: 'How much of it may it use?', value: s.share ? 'own' : 'all', list: [{ id: 'all', name: 'All of it', line: `${amounts(m)}, shared with everyone who has it.` }, { id: 'own', name: 'At most a part of it' }], onpick: (v) => set({ share: v === 'own' }) })}${s.share ? html`<div class="bfd"><label for="shr">Dollars a day</label><input id="shr" class="fd" inputmode="decimal" value=${s.day} oninput=${(_e, el) => set({ day: el.value })}></div>` : ''}</fieldset>` : m && m.id !== 'claude' ? hours({ minutes: s.minutes, set: (minutes) => set({ minutes }) }) : ''}`
  }
  if (s.at === 4) {
    const l = places(), boards = d.boards
    return html`<div class="b2"><fieldset class="bfs"><legend>Environment</legend>${answers({ name: 'place', label: 'Environment', value: placeNow().id, list: l, onpick: (place) => set({ place }) })}</fieldset><fieldset class="bfs"><legend>You</legend>${answers({ name: 'mode', label: 'You', value: s.mode, list: [{ id: 'with', name: 'You can talk to it', line: 'Your messages wake it early.' }, { id: 'alone', name: 'You only watch', line: 'You can change this later.' }], onpick: (mode) => set({ mode }) })}</fieldset></div>
      <div class="bch">${boards.length ? html`<div class="brw"><span>Where it meets others<small>On a board nobody knows who is who. Without one, it lives apart.</small></span>${pick({ value: s.board, options: [...boards.map((b) => ({ value: b.id === 1 ? 'commons' : b.id, label: `The board ${b.name}` })), { value: 'none', label: 'No board' }], label: 'Its board', onchange: (v) => set({ board: v === 'commons' || v === 'none' ? v : Number(v) }) })}</div>` : ''}
        ${box(s.asks, 'Ask me before it sends, pays or deletes', 'It writes a draft and waits for your yes.', (asks) => set({ asks }))}
        ${placeNow().host ? '' : d.connections.map((c) => box(s.give.includes(c.id), `Give it ${c.name}`, 'One of your connections.', (on) => set({ give: on ? [...s.give, c.id] : s.give.filter((x) => x !== c.id) })))}</div>`
  }
  const end = ended(d)
  return html`<div class="bfd"><label for="fst">First message, if you like</label><textarea id="fst" class="fd" maxlength="4000" placeholder="Hello. Take your time." oninput=${(_e, el) => set({ first: el.value })}>${s.first}</textarea></div><div class="bfd"><label for="nam">Its name, or leave it empty and it picks its own</label><input id="nam" class="fd" maxlength="40" autocomplete="off" value=${s.name} oninput=${(_e, el) => set({ name: el.value })}></div>${end ? html`<div class="bch">${box(s.note, `Give it ${end.name ?? 'the last one'}’s last note`, `“${end.lastWords.length > 120 ? `${end.lastWords.slice(0, 119)}…` : end.lastWords}”`, (note) => set({ note }))}</div>` : ''}`
}

const words = () => [firstWords.new, s.name.trim() ? `${firstWords.named(s.name.trim())}.` : `${firstWords.noName}.`, s.at > 1 ? firstWords.life(s.days) : '', s.at > 3 ? firstWords[s.mode] : '', task() ? firstWords.task(task()) : '', s.first.trim() ? `“${s.first.trim()}”` : ''].filter(Boolean).join(' ')

export default {
  css: true,
  async load(cx) {
    const [models, boards, connections, lives, where] = await Promise.all([get('/models', cx.signal), quiet(get('/boards', cx.signal)), quiet(get('/connections', cx.signal)), quiet(get('/lives', cx.signal)), quiet(get('/environments', cx.signal))])
    envs = where?.environments ?? null
    return { models: models.models, boards: (boards?.boards ?? []).filter((b) => !b.closed && !b.circle).sort((a, b) => a.id - b.id), connections: connections?.connections ?? [], lives: lives?.lives ?? [] }
  },
  turn() { fresh = true },
  leave() { if (s.born !== null) s = blank() },
  drawn(cx) { if (!fresh) return; fresh = false; cx.el.scrollTop = 0; const h = cx.el.querySelector('h1'); h.tabIndex = -1; h.focus({ preventScroll: true }) },
  view(cx) {
    const d = cx.data, phone = isPhone(), at = Math.max(1, Math.min(5, Number(cx.sub[0]) || 1)), set = (o) => { Object.assign(s, o, { wrong: '' }); cx.draw() }
    s.at = at
    const c = s.born === null ? null : byId(s.born), here = c ? stateOf(c) : null, failed = here?.is === 'failed', there = !!c && c.alive && !['waking', 'failed'].includes(here.is) && c.state !== 'waking', name = c?.name ?? 'It'
    const done = s.born !== null, [title, line] = !done ? Q[at - 1] : failed ? ['It could not be born', c.birth.error ?? 'Its log has the details.'] : there ? [`${name === 'It' ? 'It is' : `${name} is`} here`, 'You will read its first words on its page.'] : ['It is waking up', 'This takes about a minute. You can go on with something else.']
    const go = async (e) => { e.preventDefault(); if (s.busy) return; const no = missing(d); if (no) { s.wrong = no; return cx.draw() } if (at < 5) return cx.go('birth', { sub: at + 1 }); await wake(cx) }
    const stop = (e) => { e.preventDefault(); s = blank(); location.hash = '#/' }
    return html`<div class="bth"><aside class="btl tall">${sky(phone ? 236 : 1400, '')}<div class="btw"><p>The first thing it will know</p><p class="sf" aria-live="polite">${words()}</p></div><div class="bte">${there || (c?.alive && !failed) ? creature(c, phone ? 92 : 190) : html`<span class=${`egg ${done && !failed ? 'on' : ''}`} aria-hidden="true"></span>`}</div></aside>
      <form class="btr" novalidate onsubmit=${go}>${done ? '' : html`<div class="btt"><span>Step ${at} of 5</span><a class="btn" href="#/" onclick=${stop}>Cancel</a></div><div class="btb" aria-hidden="true">${Q.map((_, i) => html`<i class=${i < at ? 'on' : ''}></i>`)}</div>`}
        <div class="bth1"><h1>${title}</h1><p class="sf" role=${done ? 'status' : null}>${line}</p></div>${done ? '' : question(cx, d, set)}
        ${done && s.unset.length ? html`<p class="btx" role="alert">${icon('warn', 18)}<span>One thing could not be set: ${s.unset[0]} You can do it on its settings page.</span></p>` : ''}${s.wrong ? html`<p class="btx" role="alert">${icon('warn', 18)}<span>${s.wrong}</span></p>` : ''}
        <div class="btn2">${done ? html`${failed ? html`<button type="button" class="btn pri" onclick=${() => { s.born = null; fresh = true; cx.draw() }}>Try again</button>` : html`<a class="btn pri" href=${cx.href('home', { c: s.born })} onclick=${() => choose(s.born)}>${there ? `Go to ${name === 'It' ? 'its page' : nameOf(c)}` : 'Go to its page'}</a>`}${failed ? '' : html`<button type="button" class="btn" onclick=${() => { s = blank(); fresh = true; if (at === 1) cx.draw(); else cx.go('birth') }}>Wake another</button>`}` : html`${at > 1 ? html`<a class="btn" href=${cx.href('birth', { sub: at - 1 })}>Back</a>` : ''}<button type="submit" class="btn pri" ?disabled=${s.busy}>${at < 5 ? 'Next' : s.busy ? 'It is on its way…' : 'Wake it'}</button>`}</div></form></div>`
  },
}
