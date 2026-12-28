// Talk: every room of yours, large. What was said is a list with one thing in front; beside it the braid of voices, what
// belongs to it, and who is in the room. The rooms and words are those of the small chat (lib/chat.js).
//
// #/talk, #/talk/<room>, #/talk/<room>/<message>, #/talk/<room>/<what waits for you, by its id in house.needs>
import { get } from '../lib/api.js'
import { answerTo, changed, chat, bringFiles, draftOf, loadChat, loadCommands, loadWords, onChat, openRooms, pickFiles, roomName, roomOf, roomWith, send, sendDraft, watch, words } from '../lib/chat.js'
import { opened, showBeside, shutText, view as textView } from '../lib/artifact.js'
import { chatState } from '../lib/chat-state.js'
import { aloud, answering, choices, commandList, didCard, others, quote } from '../lib/chat-parts.js'
import { colourOf, creature } from '../lib/creature.js'
import { face, faces as FACES, faceSays } from '../lib/faces.js'
import { field, FILM, PIC, strands, tools, tray } from '../lib/compose.js'
import { copyText } from '../lib/copy.js'
import { byId, house, isCard, nameOf, needsOf, stateOf } from '../lib/house.js'
import { needCard } from '../lib/need-card.js'
import { media } from '../lib/media.js'
import { bare, rich } from '../lib/rich.js'
import { menuFor } from '../lib/menu.js'
import { hereNow } from '../lib/parts.js'
import { stays } from '../lib/stay.js'
import { date, dayKey, DAY, weekday, when } from '../lib/time.js'
import { did, icon, isPhone, say } from '../lib/ui.js'
import { draw, html } from '../lib/view.js'
import { href } from '../routes.js'
import { answer as answer_, byTime, itemsOf } from './home-needs.js'
import { braid } from './talk-braid.js'
import { catchUp, holds, lens, missed, SPARK } from './talk-lens.js'
import { all, closedRoom, faces, findDialog, homeRoom, night, passOn, pills, roomDialog, rooms, which, who } from './talk-parts.js'
import { dropVoice, voiceRow } from '../lib/voice.js'
import { staysSoon } from '../lib/temporary.js'

const kept = { get: () => { try { return localStorage.getItem('room') } catch { return null } }, set: (id) => { try { localStorage.setItem('room', String(id)) } catch { /* private window */ } } }

/** Goes into the room that the address names, or the one that was open last. */
function seat(cx) {
  const S = cx.state, [name, word] = cx.sub, l = rooms(), want = name === undefined ? null : roomOf(name)
  S.gone = name !== undefined && (!want || want.closed)
  const r = S.gone ? null : want ?? (S.room && l.find((x) => x.id === S.room)) ?? l.find((x) => String(x.id) === kept.get()) ?? homeRoom() ?? l.find((x) => x.unread) ?? l[0] ?? null
  if (r?.id !== S.room) {
    dropVoice(S)
    Object.assign(S, { room: r?.id ?? null, at: null, cat: null, menu: '', asideOf: null, side: '', seen: false, poll: null, missed: r?.unread ?? 0, readTo: r?.readTo ?? 0, fresh: null, lost: '', go: null, card: null, seek: null, stay: stays() })
    if (r) kept.set(r.id)
    watch(r?.id ?? null)
    // the first words may not come: say so, and let them be asked for again
    if (r && !chat.words.has(r.id)) void first(cx, r.id)
  }
  if (r && word) { if (/^\d+$/.test(word)) void jump(cx, Number(word)); else S.seek = word }
}
const first = (cx, id) => loadWords(id).then(() => { cx.state.lost = '' }, (err) => { if (cx.state.room === id && err.status !== 401) { cx.state.lost = err.message; cx.draw() } })

/** What is in the list: things said, and in between who came and went. What was said aside is beside its message. */
function moments(S) {
  const l = chat.words.get(S.room)?.filter((m) => !isCard(m))
  if (!l) return null
  const has = new Set(l.map((m) => m.id)), asides = new Map(), out = []
  for (const m of l) {
    if (m.aside && m.answers && has.has(m.answers.id)) { asides.set(m.answers.id, [...(asides.get(m.answers.id) ?? []), m]); continue }
    if (m.kind === 'said') out.push({ id: m.id, m })
    else if (m.kind === 'did') out.push({ id: m.id, done: m })
    else if (out.at(-1)?.was) out.at(-1).was.push(m)
    else out.push({ id: m.id, was: [m] })
  }
  // where the new ones begin, by how many were not read when the room was opened
  if (S.missed && S.fresh === null) { const n = l.filter((m) => m.kind === 'said' && m.creature !== null).slice(-S.missed); S.fresh = n.length === S.missed ? n[0].id : roomOf(S.room)?.kind === 'room' ? S.readTo + 1 : n[0]?.id ?? Infinity }
  // a line where another day begins; none over a list that is all of today
  const all_ = [], today = dayKey(Date.now())
  let day = today
  for (const x of out) { const at = (x.m ?? x.done ?? x.was[0]).at, k = dayKey(at); if (k !== day) all_.push({ id: `d${k}`, day: k === today ? 'Today' : k === dayKey(Date.now() - DAY) ? 'Yesterday' : Date.now() - at < 6 * DAY ? weekday(at) : date(at) }); day = k; all_.push(x) }
  return { list: all_, asides, said: out.filter((x) => x.m) }
}
const isNew = (S, m) => S.fresh !== null && m.id >= S.fresh && m.creature !== null
const front = (S, M) => M.said.find((x) => x.id === S.at) ?? M.said.at(-1) ?? null

function go(cx, id) {
  const S = cx.state, M = moments(S)
  if (!M) return
  Object.assign(S, { go: id, card: null, seek: null, at: id === M.said.at(-1)?.id ? null : id, menu: '', asideOf: null, side: '' })
  const near = cx.el.contains(document.activeElement) && document.activeElement.closest('.tks,.tl')
  cx.draw()
  if (near) cx.el.querySelector('.fc8')?.focus({ preventScroll: true })
  if (M.said.findIndex((x) => x.id === id) < 6) void older(cx)
}
function step(cx, d) {
  const S = cx.state, M = moments(S), i = M ? M.said.indexOf(front(S, M)) : -1, to = M?.said[i + d]
  if (to) go(cx, to.id)
}
async function older(cx) {
  const S = cx.state, room = S.room
  if (S.older || !chat.more.get(room)) return
  S.older = true
  await loadWords(room, { older: true }).catch(() => {})
  S.older = false
}
/** Brings a message to the front, however long ago it was said. */
async function jump(cx, id) {
  const S = cx.state, room = S.room
  if (!id) return
  if (!chat.words.has(room)) await loadWords(room).catch(() => {})
  const has = () => (chat.words.get(room) ?? []).find((m) => m.id === id)
  for (let n = 0; !has() && chat.more.get(room) && n < 60; n++) { try { await loadWords(room, { older: true }) } catch { break } }
  if (S.room !== room) return
  const m = has()
  if (!m) return say('That can’t be found any more.')
  // a question that still waits stands as a card, under the last words
  if (isCard(m) && roomOf(room)?.kind === 'one') { S.seek = `k${id}`; return cx.draw() }
  if (m.aside && m.answers) { await jump(cx, m.answers.id); S.asideOf = m.answers.id; return cx.draw() }
  go(cx, id)
}

// ---- what can be done with it
const ownFace = (m, f) => m.faces.find((x) => x.face === f)?.who.includes(0) ?? false
const feel = (cx, m, f) => { cx.state.menu = ''; cx.draw(); return did(() => words.face(m.room, m.id, f, !ownFace(m, f))) }
const keep = (m) => did(() => words.pin(m.room, m.id, !m.pinned), m.pinned ? 'Not kept any more.' : 'Kept. You find it under Find.')
const take = (m) => did(() => words.takeBack(m.room, m.id), 'Taken back.', { undo: () => words.bringBack(m.room, m.id) })
const box = (cx) => setTimeout(() => cx.el.querySelector('#tw')?.focus({ preventScroll: true }), 0)
const answer = (cx, m) => { answerTo(m); cx.state.menu = ''; cx.draw(); box(cx) }
const better = (cx, m) => { Object.assign(draftOf(m.room), { edit: m.id, text: m.text, answers: null, only: null, about: '', files: [] }); cx.state.menu = ''; cx.draw(); box(cx) }
/** Whoever came by "Write to …" can write at once. */
const write = (cx) => { if (chat.write === null) return; chat.write = null; setTimeout(() => box(cx), 80) }
const besides = (cx, m) => { go(cx, m.id); cx.state.asideOf = m.id; cx.draw(); setTimeout(() => cx.el.querySelector('#tas')?.focus(), 0) }
const more = (cx, m) => [
  { icon: 'talk', text: 'Say something aside', key: 'd', do: () => besides(cx, m) }, { icon: 'next', text: 'Pass it on', key: 'p', do: () => { cx.state.menu = ''; cx.draw(); void passOn(m) } },
  ...(m.creature === null ? [{ icon: 'pen', text: 'Say it better', key: 'b', do: () => better(cx, m) }, { icon: 'undo', text: 'Take it back', key: 't', bad: true, do: () => { cx.state.menu = ''; cx.draw(); void take(m) } }] : []),
]
const open = (cx, k) => { cx.state.menu = cx.state.menu === k ? '' : k; cx.draw(); if (cx.state.menu) cx.el.querySelector('.flo button')?.focus({ preventScroll: true }) }

// ---- how it is drawn
const named = (m) => (m.creature === null ? 'You' : nameOf(byId(m.creature)) || m.name || 'Someone')
const toWhom = (m) => (m.creature === null ? 'you' : named(m))
const plain = (m) => (m.gone ? 'taken back' : bare(m.text) || m.files.map((f) => f.name).join(', '))
const event = (m) => (m.kind === 'came' ? `${m.name} came in` : m.kind === 'went' ? `${m.name} left` : m.kind === 'named' ? `The room is called ${m.text} now` : m.kind === 'closed' ? 'The room was closed' : m.text)
function events(l) {
  const same = (k) => l.filter((m) => m.kind === k), rest = l.filter((m) => !['came', 'went'].includes(m.kind)), out = []
  if (same('came').length) out.push(`${all([...new Set(same('came').map((m) => m.name))])} came in`)
  if (same('went').length) out.push(`${all([...new Set(same('went').map((m) => m.name))])} left`)
  return `${[...out, ...rest.map(event)].join('. ')}, ${when(l.at(-1).at)}`
}
/** What was between you and one alone, in a room of more. */
const alone = (m) => (m.only ? html` <b class="tol">only to ${m.creature === null ? m.only.name ?? 'one of them' : 'you'}</b>` : '')
const star = () => html`<span role="img" aria-label="Kept" class="tkp">${icon('star', 16, 2)}</span>`
/** The faces on one that is not in front: small, to look at. */
const felt = (m) => (m.faces.length ? html` <span class="tft" role="img" aria-label=${`Felt: ${m.faces.map((f) => f.face).join(', ')}`}>${m.faces.slice(0, 4).map((f) => face(f.face, 20))}</span>` : '')
const spoken = (cx, m) => html`${quote(m, (id) => void jump(cx, id))}${m.gone ? html`<p class="tbg"><i>taken back</i></p>` : html`${aloud(m) ? media(m.files) : ''}${m.text ? html`<div class=${`tbg${m.creature === null ? '' : ' sf'}`}>${rich(m.text)}</div>` : ''}${choices(m)}${aloud(m) ? '' : media(others(m))}`}`
function inFront(cx, S, M, x, up) {
  const m = x.m, to = m.answers && M.said.find((y) => y.id === m.answers.id)?.m
  return html`<div class="fc8" key="front" aria-current="true" tabindex="-1" data-cx="said" data-id=${m.id}><div class="tbu"><p class="sm"><b>${named(m)}</b> ${m.answers ? html`to ${to ? toWhom(to) : m.answers.name ?? 'you'} ` : ''}${when(m.at)}${m.about ? ` about “${m.about}”` : ''}${m.passed ? ', passed on' : ''}${m.editedAt ? ', said better' : ''}${m.aside ? ', aside' : ''}${alone(m)}${isNew(S, m) ? html` <b class="new">new</b>` : ''}${m.pinned ? star() : ''}</p>${spoken(cx, m)}</div>
${m.faces.length ? html`<ul class="tfa" aria-label="What they felt">${m.faces.map((f) => { const names = f.who.map((w) => (w === 0 ? 'you' : nameOf(byId(w)) || 'someone')); return html`<li key=${f.face}><button type="button" aria-pressed=${String(f.who.includes(0))} aria-label=${`${f.face}, ${all(names)}`} data-tip=${all(names)} onclick=${() => feel(cx, m, f.face)}>${face(f.face, 30)}<span>${f.who.length}</span></button></li>` })}</ul>` : ''}
${m.gone || roomOf(S.room)?.closed ? '' : html`<div class="tac"><button type="button" class="acb" onclick=${() => answer(cx, m)}>${icon('undo', 18)}Answer</button><button type="button" class="acb" aria-expanded=${String(S.menu === 'feel')} onclick=${() => open(cx, 'feel')}>${icon('smile', 18)}Feel</button><button type="button" class=${`acb${m.pinned ? ' on' : ''}`} aria-pressed=${String(m.pinned)} onclick=${() => keep(m)}>${icon('star', 18)}${m.pinned ? 'Kept' : 'Keep'}</button><button type="button" class="acb" aria-label="More" aria-expanded=${String(S.menu === 'more')} onclick=${() => open(cx, 'more')}>${icon('more', 18, 2.4)}</button>
${S.menu === 'feel' ? html`<div class=${`flo tff${up ? ' up' : ''}`} key="feel" role="group" aria-label="How it feels">${FACES.map((f) => html`<button type="button" aria-label=${`${f}, ${faceSays(f)}`} aria-pressed=${String(ownFace(m, f))} data-tip=${f} onclick=${() => feel(cx, m, f)}>${face(f, 34)}</button>`)}</div>` : ''}
${S.menu === 'more' ? html`<div class=${`flo tmm${up ? ' up' : ''}`} key="more" role="group" aria-label="More">${more(cx, m).map((i) => html`<button type="button" class=${`mi${i.bad ? ' bad' : ''}`} onclick=${i.do}>${icon(i.icon, 18)}${i.text}</button>`)}</div>` : ''}</div>`}</div>`
}
function moment(cx, S, M, x, on, up) {
  const phone = isPhone()
  if (x.done) return html`<li class="tdi" key=${x.id}>${didCard(x.done)}</li>`
  if (x.day) return html`<li class="tdy" key=${x.id}><span>${x.day}</span></li>`
  if (x.was) return html`<li class="tev" key=${x.id}>${events(x.was)}</li>`
  const m = x.m, side = M.asides.get(m.id) ?? [], has = m.gone ? '' : holds(m, side.length), to = m.answers && M.said.find((y) => y.id === m.answers.id)?.m
  const bead = phone ? html`<span class="bn8" aria-hidden="true">${on ? who(m.creature, 40) : html`<i></i>`}</span>` : ''
  const words_ = on ? inFront(cx, S, M, x, up) : html`<div class="fr8 tbu" key="far" data-cx="said" data-id=${m.id} onclick=${(e) => { if (!e.target.closest('a, button, video, input, pre, .rtb') && getSelection().isCollapsed) go(cx, m.id) }}><button type="button" class="sm frh" onclick=${() => go(cx, m.id)}>${named(m)}${to ? ` to ${toWhom(to)}` : ''}, ${when(m.at)}${has ? ` · ${has}` : ''}${alone(m)}${isNew(S, m) ? html` <b class="new">new</b>` : ''}${m.pinned ? star() : ''}${felt(m)}</button>${spoken(cx, m)}</div>`
  return html`<li key=${x.id} data-id=${x.id} class=${`${on ? 'on' : 'far'}${m.creature === null ? ' mine' : ''}`} style=${`--k:${m.creature === null ? 'var(--acc)' : colourOf(byId(m.creature) ?? { id: m.creature })}`}>${bead}${words_}${on && phone && !S.cat ? html`<div class="lin">${lens(S, m, roomOf(S.room), side)}</div>` : ''}</li>`
}
/** What the agent of this conversation waits for stands under the last words, until it is answered; then one line is left of it. */
const cardId = (it) => it.wait?.id ?? it.key
const asked = (cx, r) => (r?.kind === 'one' ? byTime(needsOf(r.creature).flatMap((x) => itemsOf(x).map((it) => ({ ...it, seenAt: x.seenAt ?? null })))).map((it) => (it.kind === 'wrote' ? html`<li class="tnc" key=${it.key}><p class="ncl">${it.name} waits for an answer.${it.reason.id ? html` <button type="button" class="tx" onclick=${() => void answer_(cx, it, { aside: true }, `You put aside what ${it.name} wrote.`)}>Put aside</button>` : ''}</p></li>` : html`<li class=${`tnc${cx.state.card === cardId(it) ? ' at' : ''}`} key=${it.key} data-id=${cardId(it)}>${needCard(cx, it)}</li>`)) : [])
let me = null // how the person wants to be called
/** A talk with nothing in it yet. The one that looks after the home begins: it is who a new home is first seen with. */
function hello(S) {
  const r = roomOf(S.room), c = r?.kind === 'one' ? byId(r.creature) : null
  if (c?.home && me === null) { me = ''; get('/chat/me').then((x) => { me = x.name ?? ''; changed() }, () => {}) }
  return c?.home ? html`<div class="thi">${who(c.id, 54)}<div><b>${nameOf(c)}</b><p>What do you want to get done${me ? `, ${me}` : ''}?</p><p class="sm">Small things I do myself. For more I find who can, and show you the team first.</p></div></div>` : html`<p class="tbg">Nobody has said anything yet.</p>`
}
function list(cx, S, M) {
  if (S.lost && !M) return html`<div class="tno" role="alert"><p>${S.lost}</p><button type="button" class="btn" onclick=${() => { S.lost = ''; cx.draw(); void first(cx, S.room) }}>Try again</button></div>`
  if (!M) return html`<div class="tno"><span class="vh" role="status">Loading</span><div class="sk" style="height:26px;width:60%"></div><div class="sk" style="height:26px;width:80%"></div><div class="sk" style="height:60px"></div></div>`
  if (!M.said.length) return html`<div class="tno">${M.list.map((x) => (x.done ? didCard(x.done) : x.day ? '' : html`<p class="sm">${events(x.was)}</p>`))}${hello(S)}<ol class="tnl">${asked(cx, roomOf(S.room))}</ol></div>`
  const f = M.said.indexOf(front(S, M)), n = M.said.length
  return html`<ol class="tl">${M.list.map((x) => { const i = M.said.indexOf(x); return moment(cx, S, M, x, i === f, i >= n - 2 && n > 3) })}${asked(cx, roomOf(S.room))}</ol>`
}

/** A command that was done just now, for those who hear the page. */
const lately = (S) => { const m = chat.words.get(S.room)?.at(-1); return m?.kind === 'did' && Date.now() - m.at < 8000 ? `${m.did.whole ? '' : `${m.text}: `}${m.did.project ? 'it is a project now' : m.did.say ?? (m.did.ok ? 'done' : 'it did not work for all')}` : '' }
const about = (r) => (r.kind === 'one' ? `Only you and ${roomName(r)}` : r.members.length > 6 ? `${r.members.length} of them and you` : `${all([...r.members.map((m) => m.name), 'you'])}`)
async function find(cx) { const m = await findDialog(); if (m && !closedRoom(m)) { if (String(cx.sub[0]) === String(m.room) && String(cx.sub[1]) === String(m.id)) void jump(cx, m.id); else cx.go('talk', { sub: [m.room, m.id] }) } }
const change = async (cx, r) => { const a = await roomDialog(r); if (a === 'closed') { cx.state.room = null; cx.go('talk') } }

/** Whom you write to, beside the words. */
const whom = (r) => html`<span class="cmf" aria-hidden="true">${(r.kind === 'one' ? [{ creature: r.creature }] : r.members).slice(0, isPhone() ? 1 : 3).map((m) => { const c = byId(m.creature); return c ? creature(c, isPhone() ? 32 : 38) : '' })}</span>`
function composer(cx, S, r) {
  const d = draftOf(r.id), phone = isPhone(), re = d.answers && chat.words.get(r.id)?.find((m) => m.id === d.answers), again = () => { cx.draw(); box(cx) }, onlyTo = d.only === null ? '' : r.members?.find((m) => String(m.creature) === String(d.only))?.name ?? 'one of them'
  const tag = (text, drop) => html`<button type="button" class="tgx" aria-label=${`${text}, take it away`} onclick=${() => { drop(); again() }}><span class="el">${text}</span>${icon('close', 14, 2.2)}</button>`
  const to = d.edit ? 'Say it better' : d.only !== null ? `Only ${onlyTo} gets this` : phone ? 'Say something' : `Say something to ${r.kind === 'one' ? roomName(r) : r.members.length > 4 ? 'all of them' : all(r.members.map((m) => m.name))}`
  const after = () => { Object.assign(S, { fresh: Infinity, at: null, cat: null, card: null, seek: null, go: 'end' }); cx.draw() }
  const go_ = async () => { S.at = null; S.seen = false; S.stay.end = true; if (await sendDraft(r.id)) after(); box(cx) }
  const key = (e) => { if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && !d.text) { e.preventDefault(); step(cx, e.key === 'ArrowUp' ? -1 : 1) } else if (e.key === 'Escape' && (d.edit || d.answers || d.about || d.only !== null)) { e.preventDefault(); e.stopPropagation(); if (d.edit) d.text = ''; Object.assign(d, { edit: null, answers: null, about: '', only: null }); cx.draw() } }
  const bring = (pic, text, kind) => html`<button type="button" class="mi" onclick=${() => { S.menu = ''; cx.draw(); pickFiles(r.id, kind) }}>${icon(pic)}${text}</button>`
  const plus = html`<button type="button" class="rnd" key="plus" aria-label="Add something" data-tip="Add something" aria-expanded=${String(S.menu === 'plus')} ?disabled=${!!d.edit} onclick=${() => open(cx, 'plus')}>${icon('plus', 21)}</button>`
  return html`<div class="tcm" key=${`c${r.id}`}>${r.kind === 'one' ? staysSoon(r.creature, () => cx.draw()) : ''}${chatState(r, { wake: true })}<form class="cmp" onsubmit=${(e) => { e.preventDefault(); void go_() }}>${commandList(r.id, again)}
${S.menu === 'plus' ? html`<div class="flo up tmm" key="plus" role="group" aria-label="Add something">${bring(PIC, 'Pictures', 'picture')}${bring(FILM, 'Videos', 'film')}${bring('play', 'Sounds', 'sound')}${bring('file', 'Any files', '')}<hr>${r.kind === 'room' ? html`<button type="button" class="mi" onclick=${() => { S.menu = ''; S.poll = { q: '', at: ['', ''], busy: false }; cx.draw(); setTimeout(() => cx.el.querySelector('#tq')?.focus(), 0) }}>${icon('ask')}Ask everyone</button>${r.members.length > 1 ? html`<button type="button" class="mi" onclick=${() => { S.menu = ''; open(cx, 'only') }}>${icon('eye')}Say it to only one</button>` : ''}` : ''}<button type="button" class="mi" onclick=${() => { S.menu = ''; d.text = '/'; again() }}>${icon('house')}Ask the house for something</button></div>` : ''}
${S.menu === 'only' ? html`<div class="flo up tmm" key="only" role="group" aria-label="Who alone gets it">${r.members.map((m) => html`<button type="button" class="mi" key=${m.creature} ?disabled=${m.takesOnly === false} onclick=${() => { S.menu = ''; d.only = m.creature; again() }}>${who(m.creature, 28)}<span>${m.name}${m.takesOnly === false ? html`<span class="sm">Not until it is updated</span>` : ''}</span></button>`)}</div>` : ''}
${d.answers ? answering(re, (id) => void jump(cx, id), () => { d.answers = null; again() }) : ''}
${d.edit || d.about || d.only !== null ? html`<div class="tgs">${d.edit ? tag('Saying it better', () => { d.edit = null; d.text = '' }) : ''}${d.about ? tag(`About “${d.about}”`, () => { d.about = '' }) : ''}${d.only !== null ? tag(`Only to ${onlyTo}`, () => { d.only = null }) : ''}</div>` : ''}
${tray(r.id, cx.draw)}
${S.voice ? html`${voiceRow(S, (ok) => { if (ok) after(); box(cx) })}${strands(S, r)}` : html`<div class="cml" key="line">${whom(r)}<div class="cmw">${field({ S, id: 'tw', room: r.id, label: to, holds: to, draw: cx.draw, key, send: () => void go_() })}</div>${strands(S, r)}${tools({ S, room: r.id, draw: cx.draw, before: plus, few: true })}</div>`}</form>${S.poll ? poll(cx, S, r) : ''}</div>`
}
/** A question with places to stand on. */
function poll(cx, S, r) {
  const p = S.poll, at = p.at.map((x) => x.trim()).filter(Boolean), bad = !p.q.trim() || at.length < 2 || new Set(at).size < at.length
  const ask = async (e) => { e.preventDefault(); if (bad || p.busy) return; p.busy = true; cx.draw(); const ok = await send(r.id, { text: p.q.trim(), ask: at }); p.busy = false; if (ok) Object.assign(S, { poll: null, at: null, go: 'end' }); cx.draw(); if (ok) box(cx) }
  return html`<form class="flo up tpo" key="poll" onsubmit=${ask}><b>Ask everyone</b><label class="vh" for="tq">Your question</label><input id="tq" class="fd" maxlength="1000" autocomplete="off" placeholder="Your question" value=${p.q} oninput=${(e, i) => { p.q = i.value; cx.draw() }}>${p.at.map((v, i) => html`<label class="vh" for=${`tq${i}`}>${`Place ${i + 1} to stand`}</label><input id=${`tq${i}`} class="fd" maxlength="100" autocomplete="off" placeholder=${i ? 'Another one' : 'One place to stand'} value=${v} oninput=${(e, el) => { p.at[i] = el.value; cx.draw() }}>`)}<div class="dlb">${p.at.length < 6 ? html`<button type="button" class="tx" onclick=${() => { p.at.push(''); cx.draw() }}>One more place</button>` : ''}<button type="button" class="btn qt" onclick=${() => { S.poll = null; cx.draw(); box(cx) }}>Cancel</button><button type="submit" class="btn pri" ?disabled=${bad || p.busy}>Ask</button></div></form>`
}

/** Those in the room, awake or not, and what the awake ones think. */
function here(cx, S, r) {
  const l = (r.kind === 'one' ? [r.creature] : r.members.map((m) => m.creature)).map(byId).filter((c) => c?.alive), w = l.length < 3 ? 74 : l.length < 5 ? 52 : 40
  const first_ = l.find((c) => S.voices?.get(String(c.id)))
  return html`<div class=${`twh${l.length > 4 ? ' many' : ''}`}>${l.map((c) => {
    const to = r.kind === 'room' ? roomWith(c.id) : null, state = hereNow(c, stateOf(c)), v = c === first_ ? S.voices.get(String(c.id)) : ''
    return html`<a class="cr8" key=${c.id} data-cx="creature" data-id=${c.id} href=${to ? href('talk', { sub: to.id }) : href('home', { c: c.id })} data-tip=${to ? `Talk to ${nameOf(c)} alone` : `Go to ${nameOf(c)}`}>${v ? html`<span class="thb sf"><span class="vh">thinks: </span><span class="thk">${v}</span></span>` : ''}${creature(c, w)}<b>${nameOf(c)}</b><span class="thw">${state}</span></a>`
  })}</div>`
}
/** What those who are awake in this room think, asked for while the page is open. */
async function listen(cx) {
  const S = cx.state, r = roomOf(S.room)
  if (document.hidden || !r) return
  const ids = (r.kind === 'one' ? [r.creature] : r.members.map((m) => m.creature)).filter((id) => byId(id)?.awake).slice(0, 4), out = new Map()
  await Promise.all(ids.map(async (id) => {
    const n = await get(`/c/${id}/now`, cx.signal).catch(() => null), v = n?.voice
    if (v && n.wake && !n.wake.endedAt && v.wakeId === n.wake.id && Date.now() - v.at < 15 * 60_000) out.set(String(id), v.text.length > 80 ? `… ${v.text.slice(-76).replace(/^\S*\s/, '')}` : v.text)
  }))
  if (S.room !== r.id) return
  const same = [...out].join() === [...(S.voices ?? [])].join()
  S.voices = out
  if (!same) cx.draw()
}

/** Brings the card that was asked for to where it can be read. One that is answered meanwhile is a message again. */
function toCard(cx, view, bring) {
  const S = cx.state, id = S.seek
  if (!id || !house.needs) return
  const li = [...cx.el.querySelectorAll('.tnc[data-id]')].find((e) => e.dataset.id === id)
  S.seek = null
  if (!li) { const m = /^k(\d+)$/.exec(id); if (m) void jump(cx, Number(m[1])); return }
  S.card = id; li.classList.add('at')
  const top = bring(li)
  if (top !== null) view.scrollTop = top
  // no longer at the end: a new word doesn't take it away
  if (S.stay.scrolled(view)) cx.draw()
}
/** Keeps what is read where it is, brings what was chosen to where it can be read, and draws the braid beside the list. */
function place(cx) {
  const S = cx.state, phone = isPhone(), M = moments(S), li = cx.el.querySelector('.tl > .on'), view = phone ? cx.el : cx.el.querySelector('.tks')
  if (!M || !view) return
  const head = phone ? cx.el.querySelector('.tph')?.offsetHeight ?? 0 : 0, foot = phone ? (cx.el.querySelector('.tcm')?.offsetHeight ?? 0) + 80 : 0
  // where the list has to stand for one of it to be read; null where it can be seen whole already
  const bring = (e) => {
    const r = e.getBoundingClientRect(), v = view.getBoundingClientRect(), top = v.top + head + 44, tall = v.bottom - foot - top
    return r.top < top || r.bottom > top + tall ? Math.max(0, view.scrollTop + r.top - top - Math.max(0, (tall - r.height) * 0.36)) : null
  }
  if (!li) return toCard(cx, view, bring)
  const x = front(S, M), newest = x === M.said.at(-1), rows = [...cx.el.querySelectorAll('.tl > li[data-id]:not(.tnc)')], cards = [...cx.el.querySelectorAll('.tl > .tnc[data-id]')], go_ = S.go
  S.go = null
  if (go_ !== null) S.stay.end = newest
  const moved = S.stay.drawn(view, [...rows, ...cards], { room: `${S.room} ${phone}`, last: M.said.at(-1).id, from: head, hold: go_ ?? S.card })
  // one that was chosen and can be seen whole stays there
  if (go_ !== null && !newest) { const top = bring(li); if (top !== null) S.stay.glide(view, top) }
  toCard(cx, view, bring)
  if (phone) return
  const inner = cx.el.querySelector('.tkn'), layer = cx.el.querySelector('.tkb'), wide = layer.offsetWidth, r = roomOf(S.room), off = inner.getBoundingClientRect().top
  const spoke = [...new Set([...(r.kind === 'one' ? [r.creature] : r.members.map((m) => m.creature)), ...M.said.map((s) => s.m.creature)].filter((id) => id !== null).map(String))]
  // the waves of the braid stay beside the words they were beside
  if (Math.abs(moved) > 40) S.wave = (S.wave ?? 0) - moved
  const beads = rows.map((e) => { const s = M.said.find((q) => q.id === Number(e.dataset.id)), focus = e.classList.contains('on'); return { id: s.id, voice: String(s.m.creature ?? 0), y: e.getBoundingClientRect().top - off + (focus ? 38 : 27), size: focus ? 20 : 12, to: s.m.answers?.id ?? null, focus } })
  draw(layer, braid({ rows: beads, wide, height: inner.offsetHeight, shift: S.wave ?? 0, voices: [...spoke.map((id) => ({ id, colour: colourOf(byId(id) ?? { id }) })), { id: '0', colour: 'var(--acc)' }] }))
}
/** The list moves under the hand; older words come before its top is reached. */
function scrolled(cx, view) {
  const S = cx.state
  if (!S.stay || !chat.words.has(S.room)) return
  if (view.scrollTop < 900) void older(cx)
  if (S.stay.scrolled(view)) cx.draw()
}

const typing = (e) => /^(INPUT|TEXTAREA)$/.test(e.target.tagName)
function keys(cx) {
  return (e) => {
    const S = cx.state
    if (e.key === 'Escape' && opened() && !S.menu && !S.poll && !document.querySelector('#top .dlv')) return shutText()
    if (e.key === 'Escape' && (S.menu || S.poll || S.cat) && !document.querySelector('#top .dlv')) { const k = S.menu; Object.assign(S, k ? { menu: '' } : S.poll ? { poll: null } : { cat: null }); cx.draw() }
  }
}
const drops = (cx) => {
  const S = cx.state, has = (e) => [...(e.dataTransfer?.types ?? [])].includes('Files')
  return { over: (e) => { if (!has(e)) return; e.preventDefault(); if (!S.drag) cx.set({ drag: true }) }, leave: (e, el) => { if (S.drag && !el.contains(e.relatedTarget)) cx.set({ drag: false }) }, drop: (e) => { if (!has(e)) return; e.preventDefault(); S.drag = false; void bringFiles(S.room, e.dataTransfer.files); cx.draw() } }
}

export default {
  css: true, finds: true,
  async load(cx) {
    if (!chat.loaded) { await loadChat(); if (!chat.loaded) throw new Error('Evoflock can’t be reached.') }
    void loadCommands(); cx.state.draw = cx.draw; cx.state.el = cx.el
    seat(cx)
    return {}
  },
  enter(cx) {
    const S = cx.state
    S.off = onChat(() => { if (S.draw && !S.room && !S.gone && rooms().length) seat(cx); cx.draw() })
    S.keys = keys(cx); document.addEventListener('keydown', S.keys)
    S.listen = setInterval(() => void listen(cx), 5000); setTimeout(() => void listen(cx), 400)
    // on a phone the whole page scrolls
    S.roll = () => { if (isPhone()) scrolled(cx, cx.el) }; cx.el.addEventListener('scroll', S.roll, { passive: true })
    // a long text opens in the place of the second column; a phone has none
    S.beside = () => showBeside(isPhone() ? null : cx.draw); S.beside(); addEventListener('resize', S.beside)
    write(cx)
    menuFor('said', (e) => { const m = chat.words.get(S.room)?.find((x) => x.id === Number(e.dataset.id)); return m && !m.gone && { title: `${named(m)}, ${when(m.at)}`, items: [{ icon: 'undo', text: 'Answer', key: 'a', do: () => { go(cx, m.id); answer(cx, m) } }, { icon: 'star', text: m.pinned ? 'Don’t keep it' : 'Keep it', key: 'k', do: () => keep(m) }, { icon: 'copy', text: 'Copy the words', key: 'c', do: () => void copyText(m.text) }, '-', ...more(cx, m)] } })
    menuFor('room', (e) => { const r = roomOf(e.dataset.id); return r?.kind === 'room' && { title: roomName(r), items: [{ icon: 'people', text: 'Who is in it, its name', key: 'w', do: () => void change(cx, r) }] } })
  },
  leave(cx) { const S = cx.state; showBeside(null); removeEventListener('resize', S.beside); S.off?.(); dropVoice(S); clearInterval(S.listen); document.removeEventListener('keydown', S.keys); cx.el.removeEventListener('scroll', S.roll); watch(null) },
  turn(cx) { seat(cx); write(cx); setTimeout(() => cx.el.querySelector('.pon[aria-current]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' }), 0) },
  drawn(cx) { place(cx) },
  view(cx) {
    const S = cx.state, r = S.room ? roomOf(S.room) : null, phone = isPhone()
    if (S.gone || !r) return html`<div class=${phone ? 'tkph' : 'tk8'}>${night()}<div class="ttp">${which('talk')}${pills(cx, S.room)}</div><div class="none">${S.gone ? html`<h1>This room is not open</h1><p>It may have been closed. What was said there is kept.</p><a class="btn pri" href=${href('talk')}>Your other rooms</a>` : html`<h1>Nobody to talk to yet</h1><p>When somebody lives here, you talk to them on this page.</p><a class="btn pri" href=${href('birth')}>Wake the first one</a>`}</div></div>`
    const M = moments(S), x = M && front(S, M), i = x ? M.said.indexOf(x) : -1, n = M?.said.length ?? 0, D = drops(cx), last = M?.said.at(-1)?.m
    const canCatch = S.missed > 0 && S.fresh !== null && S.fresh !== Infinity && !S.cat, cat = () => void catchUp(S, r.id, S.fresh - 1), back = () => { go(cx, M.said.at(-1).id) }
    const settle = r.kind === 'room' ? html`<button type="button" class="rnd" aria-label="Who is in this room, and its name" data-tip="Who is in it, its name" onclick=${() => void change(cx, r)}>${icon('people', 21)}</button>` : ''
    const over = S.drag ? html`<div class="tdr" key="drag"><span class="dpo" aria-hidden="true"><i></i><i></i><i></i>${icon('plus', 54, 1.8)}</span><b>Let go, and ${r.kind === 'one' ? `${roomName(r)} gets them` : 'everyone here gets them'}</b><span>Pictures, videos, sounds or any files</span></div>` : ''
    const news = html`<p class="vh" aria-live="polite">${last && last.creature !== null && isNew(S, last) ? `${named(last)}: ${plain(last)}` : ''}</p><p class="vh" role="status">${lately(S)}</p>`
    const jumpTo = (id) => { if (phone) S.cat = null; void jump(cx, id) }
    if (phone) return html`<div class="tkph" ondragover=${D.over} ondragleave=${D.leave} ondrop=${D.drop}><header class="tph">${night()}<div class="tpt"><div><h1 class="el">${roomName(r)}</h1><p class="sm el">${about(r)}</p></div>${settle}${canCatch ? html`<button type="button" class="rnd" aria-label="Catch me up" onclick=${cat}>${icon(SPARK, 21)}</button>` : ''}<button type="button" class="rnd" aria-label="Find" onclick=${() => void find(cx)}>${icon('find', 21)}</button></div>${which('talk')}${pills(cx, S.room)}</header>${news}${S.cat ? html`<div class="tcp">${missed(S, jumpTo)}</div>` : ''}${list(cx, S, M)}${composer(cx, S, r)}${over}</div>`
    const long = opened()
    return html`<div class=${`tk8${long ? ' av' : ''}`} ondragover=${D.over} ondragleave=${D.leave} ondrop=${D.drop}>${night()}<div class="ttp">${which('talk')}${pills(cx, S.room)}${canCatch ? html`<button type="button" class="pon acc" onclick=${cat}>${icon(SPARK, 18)}Catch me up</button>` : ''}<button type="button" class="pon" onclick=${() => void find(cx)}>${icon('find', 18)}Find</button></div>${news}
<div class="tkmn"><div class="tti"><h1 class="el">${roomName(r)}</h1><span class="sm el">${about(r)}</span>${settle}<span class="tud">${n && (!S.stay.end || i < n - 1) ? html`<button type="button" class="tx" onclick=${back}>To now</button>` : ''}<button type="button" class="rnd" aria-label="One back" ?disabled=${i <= 0} onclick=${() => step(cx, -1)}>${icon('M5 12l5-5 5 5')}</button><button type="button" class="rnd" aria-label="One on" ?disabled=${i >= n - 1} onclick=${() => step(cx, 1)}>${icon('M5 8l5 5 5-5')}</button></span></div>
<section class="tks" key=${`l${r.id}`} aria-label="What was said" tabindex="0" onscroll=${(e, el) => scrolled(cx, el)} onkeydown=${(e) => { if (typing(e) || e.target.closest('.flo')) return; const d = { ArrowUp: -1, ArrowDown: 1 }[e.key]; if (d) { e.preventDefault(); step(cx, d) } else if (e.key === 'End' && n) { e.preventDefault(); back() } else if (e.key === 'Home' && n) { e.preventDefault(); go(cx, M.said[0].id) } }}><div class="tkn"><div class="tkb" data-own aria-hidden="true"></div>${list(cx, S, M)}</div></section>${composer(cx, S, r)}</div>
${long ? html`<div class="tsa" key="text">${textView(long, shutText)}</div>` : html`<div class="tsd" key="lens"><section class="ln8" aria-label="What belongs to it">${S.cat ? missed(S, jumpTo) : x ? lens(S, x.m, r, M.asides.get(x.id) ?? []) : ''}</section>${here(cx, S, r)}</div>`}${over}</div>`
  },
}
