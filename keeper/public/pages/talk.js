// Talk: every room of yours, large. What was said is a list with one thing in front; beside it the braid of voices, what
// belongs to it, and who is in the room. The rooms and words are those of the small chat (lib/chat.js).
//
// What an agent waits for has one line where it was asked, and is answered in the box where you write (lib/waiting.js).
//
// #/talk, #/talk/<room>, #/talk/<room>/<message>, #/talk/<room>/<what waits for you, by its id in house.needs> and
// #/talk/evoflock (what belongs to no agent). On a phone #/talk lists the chats. Over it stands the head of its place
// (lib/place-head.js), with what `tools` gives.
import { get } from '../lib/api.js'
import { answerTo, changed, chat, bringFiles, draftOf, loadChat, loadCommands, loadWords, onChat, pickFiles, roomName, roomOf, roomWith, send, sendDraft, watch, words } from '../lib/chat.js'
import { opened, showBeside, shutText, view as textView } from '../lib/artifact.js'
import { chatState } from '../lib/chat-state.js'
import { aloud, answering, choices, commandList, didCard, freshFrom, goesOn, newLine, others, quote } from '../lib/chat-parts.js'
import { reportCard } from '../lib/work-card.js'
import { colourOf, creature } from '../lib/creature.js'
import { face, faces as FACES, faceSays } from '../lib/faces.js'
import { field, FILM, PIC, strands, tools, tray } from '../lib/compose.js'
import { copyText } from '../lib/copy.js'
import { byId, house, isCard, nameOf, stateOf } from '../lib/house.js'
import { media, openFile } from '../lib/media.js'
import { hasPanel, panel } from '../lib/panel.js'
import { liveView } from '../lib/live-view.js'
import { bare, rich } from '../lib/rich.js'
import { menuFor } from '../lib/menu.js'
import { hereNow } from '../lib/parts.js'
import { placeOf } from '../lib/places.js'
import { stays } from '../lib/stay.js'
import { clock, date, dayKey, DAY, weekday, when } from '../lib/time.js'
import { did, icon, isPhone, say } from '../lib/ui.js'
import { draw, html } from '../lib/view.js'
import { href } from '../routes.js'
import { braid } from './talk-braid.js'
import { catchUp, holds, lens, missed } from './talk-lens.js'
import { askCard, isWork, jobCard, jobsIn, loadJobs, workCards } from './talk-cards.js'
import { all, appMark, closedRoom, faces, findDialog, homeRoom, inOrder, night, openRoom, passOn, roomDialog, rooms, who } from './talk-parts.js'
import { dropVoice, voiceRow } from '../lib/voice.js'
import { staysSoon } from '../lib/temporary.js'
import { answer as answerWait } from './home-needs.js'
import { APP, boxOf, entriesIn, idOf, isOpen, leaveWait, lineOf, linesIn, mark, said as saidThere, stops, wantWait } from '../lib/waiting.js'

import { linkCards } from '../lib/link-cards.js'
import { sign } from './connections-brands.js'
const kept = { get: () => { try { return localStorage.getItem('room') } catch { return null } }, set: (id) => { try { localStorage.setItem('room', String(id)) } catch { /* private window */ } } }

/** Goes into the room that the address names, or the one that was open last. */
function seat(cx) {
  const S = cx.state, [name, word] = cx.sub, l = rooms(), want = name === undefined ? null : roomOf(name)
  S.app = name === APP; S.list = isPhone() && name === undefined && l.length > 0 ? 'chats' : ''
  S.gone = name !== undefined && !S.app && (!want || want.closed)
  const r = S.gone || S.app || S.list ? null : want ?? (S.room && l.find((x) => x.id === S.room)) ?? l.find((x) => String(x.id) === kept.get()) ?? homeRoom() ?? l.find((x) => x.unread) ?? l[0] ?? null
  if (r?.id !== S.room) {
    dropVoice(S)
    Object.assign(S, { room: r?.id ?? null, at: null, cat: null, menu: '', asideOf: null, side: '', seen: false, poll: null, missed: r?.unread ?? 0, readTo: r?.readTo ?? 0, fresh: null, lost: '', go: null, card: null, seek: null, stay: stays() })
    leaveWait(S)
    if (r) kept.set(r.id)
    watch(r?.id ?? null)
    // the first words may not come: say so, and let them be asked for again
    if (r && !chat.words.has(r.id)) void first(cx, r.id)
  }
  // with the page of the app itself there is no room that would change
  if (S.app !== S.wasApp) { S.wasApp = S.app; leaveWait(S) }
  if ((r || S.app) && word) { if (/^\d+$/.test(word)) void jump(cx, Number(word)); else openWait(cx, word) }
}
/** Opens one that waits, in the box, and brings the line where it was asked to where it can be read. */
const openWait = (cx, id) => { wantWait(cx.state, id); cx.state.seek = id }
const first = (cx, id) => loadWords(id).then(() => { cx.state.lost = '' }, (err) => { if (cx.state.room === id && err.status !== 401) { cx.state.lost = err.message; cx.draw() } })

const atOf = (x) => (x.job ? x : x.m ?? x.done ?? x.it ?? x.was[0]).at ?? Date.now()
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
  // what waits stands where it was asked; an answer leaves its own words, or a line that says what you did
  const jobs = jobsIn(S.room), waits = linesIn(S.room).toSorted((a, b) => (a.at ?? Infinity) - (b.at ?? Infinity))
  // what a job waits for stands on its card
  for (const x of jobs) x.it = waits.find((it) => String(it.wait?.job?.id) === String(x.job.id))
  for (const x of jobs) { const i = out.findIndex((y) => atOf(y) > x.at); out.splice(i < 0 ? out.length : i, 0, x) }
  const own = waits.filter((it) => !jobs.some((x) => x.it === it)), few = new Set(own.filter((it) => it.wait).slice(-MOST_ASKED))
  // controls an agent built for its question (lib/panel.js) run for the newest such question only, in a talk with one agent
  const asked = (it) => (it.wait?.from === 'talk' ? chat.words.get(S.room).find((m) => `k${m.id}` === it.wait.id && hasPanel(m)) : null)
  const withPanel = roomOf(S.room)?.kind === 'room' ? null : own.findLast((it) => few.has(it) && asked(it))
  for (const it of own) {
    const i = it.at === null || it.at === undefined ? -1 : out.findIndex((x) => atOf(x) > it.at)
    out.splice(i < 0 ? out.length : i, 0, { id: `w${idOf(it)}`, it, whole: few.has(it), ...(it === withPanel ? { panel: asked(it) } : {}) })
  }
  // where the new ones begin, by how many were not read when the room was opened
  if (S.missed && S.fresh === null) S.fresh = freshFrom(chat.words.get(S.room), S.missed, roomOf(S.room)?.last, roomOf(S.room)?.kind === 'room' ? S.readTo + 1 : null)
  // a line where another day begins; none over a list that is all of today
  const all_ = [], today = dayKey(Date.now())
  let day = today, told = S.fresh === null
  for (const x of out) { const at = atOf(x), k = dayKey(at); if (k !== day) all_.push({ id: `d${k}`, day: k === today ? 'Today' : k === dayKey(Date.now() - DAY) ? 'Yesterday' : Date.now() - at < 6 * DAY ? weekday(at) : date(at) }); day = k; if (!told && (x.m ? isNew(S, x.m) : x.it && !x.job && asksNew(S, x.it))) { told = true; all_.push({ id: 'new', news: true }) } all_.push(x) }
  return { list: all_, asides, said: out.filter((x) => x.m) }
}
/** So many questions stand there whole; of more, the older ones are a line each. */
const MOST_ASKED = 3
const isNew = (S, m) => S.fresh !== null && m.id >= S.fresh && m.creature !== null
/** A question that waits has its line in the list, and can be the first that is new. */
const asksNew = (S, it) => { const m = /^k(\d+)$/.exec(idOf(it)); return !!m && Number(m[1]) >= S.fresh }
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
  // a question that still waits is answered in the box
  if (isCard(m)) { openWait(cx, `k${id}`); return cx.draw() }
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
/** A button of a card that gives work: its words go into the box of that chat, for the person to read, change and send. Nothing starts by the press alone. */
const giveJob = (cx, m, text) => { const d = draftOf(m.room); d.text = d.text?.trim() ? `${d.text.trimEnd()}\n${text}` : text; cx.draw(); box(cx) }
const spoken = (cx, m) => html`${quote(m, (id) => void jump(cx, id))}${m.gone ? html`<p class="tbg"><i>taken back</i></p>` : html`${aloud(m) ? media(m.files) : ''}${m.did?.report ? reportCard(m) : m.text ? html`<div class=${`tbg${m.creature === null ? '' : ' sf'}`}>${rich(m.text)}</div>${linkCards(m.text, () => cx.draw(), { sign, job: (words) => giveJob(cx, m, words) })}` : ''}${choices(m)}${aloud(m) || isWork(m) ? '' : media(others(m))}`}`
/** A question with controls the agent built for it (lib/panel.js), in place of its card: the page runs closed in, and what the
 *  person chose there is sent as their answer from the app's own row. */
const panelOf = (cx, it, m, open_) => panel(m, {
  sign: who(m.creature, 22), name: it.name, ask: html`<div class="tbg sf">${rich(it.text)}</div>`, draw: () => cx.draw(), words: open_, beside: (f) => void openFile(f, m.files),
  send: (text) => answerWait(cx, it, { text }, `${it.name} has your answer: ${text.length > 80 ? `${text.slice(0, 79)}…` : text}`),
})
/** What an agent sent stands under its words as cards; without words the cards are all there is. */
const worksOf = (cx, m) => (isWork(m) ? workCards(m, { keep: () => keep(m), change: () => answer(cx, m) }) : '')
const wordless = (m) => isWork(m) && !m.text && !m.answers
/** What can be done with the one in front; `small`: only the signs, in a room on a wide window. */
function acts(cx, S, m, up, small) {
  const b = (text, pic, go_, o = {}) => html`<button type="button" class=${`acb${o.on ? ' on' : ''}`} aria-label=${text} data-tip=${small ? text : null} aria-pressed=${o.pressed ?? null} aria-expanded=${o.open ?? null} onclick=${go_}>${icon(pic, 18, o.thick)}${small || o.bare ? '' : text}</button>`
  return html`<div class="tac">${b('Answer', 'undo', () => answer(cx, m))}${b('Feel', 'smile', () => open(cx, 'feel'), { open: String(S.menu === 'feel') })}${b(m.pinned ? 'Kept' : 'Keep', 'star', () => keep(m), { pressed: String(m.pinned), on: m.pinned })}${b('More', 'more', () => open(cx, 'more'), { open: String(S.menu === 'more'), bare: true, thick: 2.4 })}
${S.menu === 'feel' ? html`<div class=${`flo tff${up ? ' up' : ''}`} key="feel" role="group" aria-label="How it feels">${FACES.map((f) => html`<button type="button" aria-label=${`${f}, ${faceSays(f)}`} aria-pressed=${String(ownFace(m, f))} data-tip=${f} onclick=${() => feel(cx, m, f)}>${face(f, 34)}</button>`)}</div>` : ''}
${S.menu === 'more' ? html`<div class=${`flo tmm${up ? ' up' : ''}`} key="more" role="group" aria-label="More">${more(cx, m).map((i) => html`<button type="button" class=${`mi${i.bad ? ' bad' : ''}`} onclick=${i.do}>${icon(i.icon, 18)}${i.text}</button>`)}</div>` : ''}</div>`
}
/** What they felt, each with its number, to press. */
const feltBy = (cx, m, w = 30) => (m.faces.length ? html`<ul class="tfa" aria-label="What they felt">${m.faces.map((f) => { const names = f.who.map((x) => (x === 0 ? 'you' : nameOf(byId(x)) || 'someone')); return html`<li key=${f.face}><button type="button" aria-pressed=${String(f.who.includes(0))} aria-label=${`${f.face}, ${all(names)}`} data-tip=${all(names)} onclick=${() => feel(cx, m, f.face)}>${face(f.face, w)}<span>${f.who.length}</span></button></li>` })}</ul>` : '')
const touches = (S, m) => !m.gone && !roomOf(S.room)?.closed
function inFront(cx, S, M, x, up) {
  const m = x.m, to = m.answers && M.said.find((y) => y.id === m.answers.id)?.m
  return html`<div class="fc8" key="front" aria-current="true" tabindex="-1" data-cx="said" data-id=${m.id}><div class=${wordless(m) ? 'vh' : 'tbu'}><p class="sm"><b>${named(m)}</b> ${m.answers ? html`to ${to ? toWhom(to) : m.answers.name ?? 'you'} ` : ''}${when(m.at)}${told(m)}${alone(m)}${m.pinned ? star() : ''}</p>${spoken(cx, m)}</div>${worksOf(cx, m)}
${feltBy(cx, m)}
${touches(S, m) ? acts(cx, S, m, up, false) : ''}</div>`
}
const told = (m) => `${m.about ? ` about “${m.about}”` : ''}${m.passed ? ', passed on' : ''}${m.editedAt ? ', said better' : ''}${m.aside ? ', aside' : ''}`
/** A room of more reads like a list: the face and the name of who speaks, in its colour, and under them all it said in a row. */
function inRoom(cx, S, M, x, on, up, was) {
  const m = x.m, phone = isPhone(), asides = (M.asides.get(m.id) ?? []).length, has = m.gone ? '' : holds(m, asides), on_ = !has && goesOn(m, was), at = clock(m.at)
  const go_ = () => go(cx, m.id), first = (f) => () => { go_(); f() }
  const head = html`<b class="gnm">${named(m)}</b> <span class="gat">${at}${told(m)}${has ? `, ${has}` : ''}</span>${alone(m)}${m.pinned ? star() : ''}`
  const top = on ? html`<p class=${`sm gmh${on_ ? ' vh' : ''}`}>${head}</p>` : on_ ? html`<button type="button" class="gti" aria-label=${`${named(m)}, ${at}`} onclick=${go_}>${at}</button>` : html`<button type="button" class="sm gmh frh" onclick=${go_}>${head}</button>`
  const body = html`${top}${spoken(cx, m)}${feltBy(cx, m, 22)}`
  const words_ = on ? html`<div class="fc8 gwd" key="front" aria-current="true" tabindex="-1" data-cx="said" data-id=${m.id}>${body}${touches(S, m) ? acts(cx, S, m, up, !phone) : ''}</div>`
    : html`<div class="fr8 gwd" key="far" data-cx="said" data-id=${m.id} onclick=${(e) => { if (!e.target.closest('a, button, video, input, pre, .rtb') && getSelection().isCollapsed) go_() }}>${body}${!phone && touches(S, m) ? html`<div class="tac gho">${[['Answer', 'undo', () => answer(cx, m)], ['Feel', 'smile', () => open(cx, 'feel')], ['More', 'more', () => open(cx, 'more')]].map(([text, pic, f]) => html`<button type="button" class="acb" tabindex="-1" aria-label=${text} data-tip=${text} onclick=${first(f)}>${icon(pic, 18, pic === 'more' ? 2.4 : undefined)}</button>`)}</div>` : ''}</div>`
  return html`<li key=${x.id} data-id=${x.id} class=${`grw ${on ? 'on' : 'far'}${on && S.at !== null ? ' sel' : ''}${on_ ? ' gon' : ''}${m.creature === null ? ' mine' : ''}`} style=${`--k:${m.creature === null ? 'var(--acc)' : colourOf(byId(m.creature) ?? { id: m.creature })}`}><span class="gav" aria-hidden="true">${on_ ? '' : who(m.creature, 38)}</span>${words_}${on && phone && !S.cat ? html`<div class="lin">${lens(S, m, roomOf(S.room), M.asides.get(m.id) ?? [])}</div>` : ''}</li>`
}
function moment(cx, S, M, x, on, up, was) {
  const phone = isPhone()
  if (x.done) return html`<li class="tdi" key=${x.id}>${didCard(x.done)}</li>`
  if (x.job || x.it) {
    // the one that is open in the box is a line meanwhile, so that it stands there once
    const { it } = x, on_ = !!it && isOpen(S, S.room, it), open_ = () => { openWait(cx, idOf(it)); cx.draw() }
    return html`<li class="tnc" key=${x.id} data-id=${it ? idOf(it) : x.id}>${on_ || (!x.job && !x.whole) ? lineOf(it, { on: on_, open: open_ }) : x.job ? jobCard(cx, x, it, open_) : x.panel ? panelOf(cx, it, x.panel, open_) : askCard(cx, it, open_)}</li>`
  }
  if (x.news) return newLine()
  if (x.day) return html`<li class="tdy" key=${x.id}><span>${x.day}</span></li>`
  if (x.was) return html`<li class="tev" key=${x.id}>${events(x.was)}</li>`
  // a question that was answered is one line, until it is pressed; which of two works was whose is worth the room
  if (x.m.asks && !x.m.asks.open && !x.m.asks.which && !on && !x.m.gone) return html`<li class="tnc" key=${x.id} data-id=${x.id}><button type="button" class="wsk ok" onclick=${() => go(cx, x.id)}>${icon('check', 16)}<span class="el"><b>${named(x.m)}</b> asked: ${plain(x.m)}</span></button></li>`
  if (roomOf(S.room)?.kind === 'room') return inRoom(cx, S, M, x, on, up, was)
  const m = x.m, side = M.asides.get(m.id) ?? [], has = m.gone ? '' : holds(m, side.length), to = m.answers && M.said.find((y) => y.id === m.answers.id)?.m
  const bead = phone ? html`<span class="bn8" aria-hidden="true">${on ? who(m.creature, 40) : html`<i></i>`}</span>` : ''
  const words_ = on ? inFront(cx, S, M, x, up) : html`<div class=${wordless(m) ? 'fr8 twn' : 'fr8 tbu'} key="far" data-cx="said" data-id=${m.id} onclick=${(e) => { if (!e.target.closest('a, button, video, input, pre, .rtb') && getSelection().isCollapsed) go(cx, m.id) }}><button type="button" class="sm frh" onclick=${() => go(cx, m.id)}>${named(m)}${to ? ` to ${toWhom(to)}` : ''}, ${when(m.at)}${has ? `, ${has}` : ''}${alone(m)}${m.pinned ? star() : ''}${felt(m)}</button>${spoken(cx, m)}</div>${worksOf(cx, m)}`
  return html`<li key=${x.id} data-id=${x.id} class=${`${on ? 'on' : 'far'}${m.creature === null ? ' mine' : ''}`} style=${`--k:${m.creature === null ? 'var(--acc)' : colourOf(byId(m.creature) ?? { id: m.creature })}`}>${bead}${words_}${on && phone && !S.cat ? html`<div class="lin">${lens(S, m, roomOf(S.room), side)}</div>` : ''}</li>`
}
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
  if (!M.said.length) return html`<div class="tno">${M.list.map((x) => (x.done ? didCard(x.done) : x.was ? html`<p class="sm">${events(x.was)}</p>` : ''))}${hello(S)}<ol class="tnl">${M.list.filter((x) => x.it || x.job).map((x) => moment(cx, S, M, x, false, false))}</ol></div>`
  const f = M.said.indexOf(front(S, M)), n = M.said.length
  return html`<ol class="tl">${M.list.map((x, k) => { const i = M.said.indexOf(x); return moment(cx, S, M, x, i === f, i >= n - 2 && n > 3, M.list[k - 1]?.m) })}</ol>`
}

/** A command that was done just now, for those who hear the page. */
const lately = (S) => { const m = chat.words.get(S.room)?.at(-1); return m?.kind === 'did' && Date.now() - m.at < 8000 ? `${m.did.whole ? '' : `${m.text}: `}${m.did.project ? 'it is a project now' : m.did.say ?? (m.did.ok ? 'done' : 'it did not work for all')}` : '' }
const about = (r) => (r.kind === 'one' ? `Only you and ${roomName(r)}` : r.members.length > 6 ? `${r.members.length} of them and you` : `${all([...r.members.map((m) => m.name), 'you'])}`)
async function find(cx) { const m = await findDialog(); if (m && !closedRoom(m)) { if (String(cx.sub[0]) === String(m.room) && String(cx.sub[1]) === String(m.id)) void jump(cx, m.id); else cx.go('talk', { sub: [m.room, m.id] }) } }
const change = async (cx, r) => { const a = await roomDialog(r); if (a === 'closed') { cx.state.room = null; cx.go('talk') } }

/** Whom you write to, beside the words. */
const whom = (r) => html`<span class="cmf" aria-hidden="true">${(r.kind === 'one' ? [{ creature: r.creature }] : r.members).slice(0, isPhone() ? 1 : 3).map((m) => { const c = byId(m.creature); return c ? creature(c, isPhone() ? 32 : 38) : '' })}</span>`
function composer(cx, S, r) {
  const B = boxOf(cx, S, r.id), d = draftOf(r.id), phone = isPhone(), re = d.answers && chat.words.get(r.id)?.find((m) => m.id === d.answers), again = () => { cx.draw(); box(cx) }, onlyTo = d.only === null ? '' : r.members?.find((m) => String(m.creature) === String(d.only))?.name ?? 'one of them'
  const tag = (text, drop) => html`<button type="button" class="tgx" aria-label=${`${text}, take it away`} onclick=${() => { drop(); again() }}><span class="el">${text}</span>${icon('close', 14, 2.2)}</button>`
  const to = d.edit ? 'Say it better' : B.hint ? B.hint : d.only !== null ? `Only ${onlyTo} gets this` : r.kind === 'one' ? `Write to ${roomName(r)}` : `Write to everyone in ${placeOf(r.id)?.name ?? roomName(r)}`
  const after = () => { Object.assign(S, { fresh: Infinity, at: null, cat: null, card: null, seek: null, go: 'end' }); saidThere(S); cx.draw() }
  const go_ = async () => { S.at = null; S.seen = false; S.stay.end = true; const was = S.wait?.key; if (await B.send(() => sendDraft(r.id))) { const more_ = S.wait.key !== was || !!B.hint; after(); if (more_) S.wait.was = true; cx.draw() } box(cx) }
  const key = (e) => { if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && !d.text) { e.preventDefault(); step(cx, e.key === 'ArrowUp' ? -1 : 1) } else if (e.key === 'Escape' && (d.edit || d.answers || d.about || d.only !== null)) { e.preventDefault(); e.stopPropagation(); if (d.edit) d.text = ''; Object.assign(d, { edit: null, answers: null, about: '', only: null }); cx.draw() } }
  const bring = (pic, text, kind) => html`<button type="button" class="mi" onclick=${() => { S.menu = ''; cx.draw(); pickFiles(r.id, kind) }}>${icon(pic)}${text}</button>`
  const plus = html`<button type="button" class="rnd" key="plus" aria-label="Add something" data-tip="Add something" aria-expanded=${String(S.menu === 'plus')} ?disabled=${!!d.edit} onclick=${() => open(cx, 'plus')}>${icon('plus', 21)}</button>`
  return html`<div class="tcm" key=${`c${r.id}`}>${r.kind === 'one' ? staysSoon(r.creature, () => cx.draw()) : ''}${r.kind === 'one' && !phone ? liveView(chat.words.get(r.id) ?? [], { sign: who(r.creature, 22), name: roomName(r), draw: () => cx.draw(), beside: (f, files) => void openFile(f, files) }) : ''}${chatState(r, { wake: true })}<form class="cmp" onsubmit=${(e) => { e.preventDefault(); void go_() }}>${B.html}${commandList(r.id, again)}
${S.menu === 'plus' ? html`<div class="flo up tmm" key="plus" role="group" aria-label="Add something">${bring(PIC, 'Pictures', 'picture')}${bring(FILM, 'Videos', 'film')}${bring('play', 'Sounds', 'sound')}${bring('file', 'Any files', '')}<hr>${r.kind === 'room' ? html`<button type="button" class="mi" onclick=${() => { S.menu = ''; S.poll = { q: '', at: ['', ''], busy: false }; cx.draw(); setTimeout(() => cx.el.querySelector('#tq')?.focus(), 0) }}>${icon('ask')}Ask everyone</button>${r.members.length > 1 ? html`<button type="button" class="mi" onclick=${() => { S.menu = ''; open(cx, 'only') }}>${icon('eye')}Say it to only one</button>` : ''}` : ''}<button type="button" class="mi" onclick=${() => { S.menu = ''; d.text = '/'; again() }}>${icon('house')}Ask the house for something</button></div>` : ''}
${S.menu === 'only' ? html`<div class="flo up tmm" key="only" role="group" aria-label="Who alone gets it">${r.members.map((m) => html`<button type="button" class="mi" key=${m.creature} ?disabled=${m.takesOnly === false} onclick=${() => { S.menu = ''; d.only = m.creature; again() }}>${who(m.creature, 28)}<span>${m.name}${m.takesOnly === false ? html`<span class="sm">Not until it is updated</span>` : ''}</span></button>`)}</div>` : ''}
${d.answers && !B.ours ? answering(re, (id) => void jump(cx, id), () => { d.answers = null; again() }) : ''}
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

/** Brings the line of the one that was asked for to where it can be read. One that is answered meanwhile is a message again. */
function toLine(cx, view, bring) {
  const S = cx.state, id = S.seek
  if (!id || !house.needs) return
  const li = [...cx.el.querySelectorAll('.tnc[data-id]')].find((e) => e.dataset.id === id)
  S.seek = null
  // answered meanwhile: nothing else opens in its place
  if (!li) { if (!entriesIn(S.room).some((e) => e.items.some((i) => idOf(i) === id))) leaveWait(S); const m = /^k(\d+)$/.exec(id); if (m && !entriesIn(S.room).some((e) => e.items.some((i) => idOf(i) === id))) void jump(cx, Number(m[1])); return }
  S.card = id
  const top = bring(li)
  if (top !== null) view.scrollTop = top
  // no longer at the end: a new word doesn't take it away
  if (S.stay.scrolled(view)) cx.draw()
}
/** Keeps what is read where it is, brings what was chosen to where it can be read, and draws the braid beside the list. */
function place(cx) {
  const S = cx.state, phone = isPhone()
  // the box is as high as what is open in it, and the words end over it
  if (phone) { const foot_ = cx.el.querySelector('.tkph > .tcm'); cx.el.firstElementChild?.style?.setProperty('--foot', `${foot_ ? foot_.offsetHeight : 0}px`) }
  const M = moments(S), li = cx.el.querySelector('.tl > .on'), view = phone ? cx.el : cx.el.querySelector('.tks')
  if (!M || !view) return
  const head = phone ? cx.el.querySelector('.tph')?.offsetHeight ?? 0 : 0, foot = phone ? (cx.el.querySelector('.tcm')?.offsetHeight ?? 0) + 80 : 0
  // where the list has to stand for one of it to be read; null where it can be seen whole already
  const bring = (e) => {
    const r = e.getBoundingClientRect(), v = view.getBoundingClientRect(), top = v.top + head + 44, tall = v.bottom - foot - top
    return r.top < top || r.bottom > top + tall ? Math.max(0, view.scrollTop + r.top - top - Math.max(0, (tall - r.height) * 0.36)) : null
  }
  if (!li) return toLine(cx, view, bring)
  const x = front(S, M), newest = x === M.said.at(-1), rows = [...cx.el.querySelectorAll('.tl > li[data-id]:not(.tnc)')], cards = [...cx.el.querySelectorAll('.tl > .tnc[data-id]')], go_ = S.go
  S.go = null
  if (go_ !== null) S.stay.end = newest
  const moved = S.stay.drawn(view, [...rows, ...cards], { room: `${S.room} ${phone}`, last: M.said.at(-1).id, from: head, hold: go_ ?? S.card })
  // one that was chosen and can be seen whole stays there
  if (go_ !== null && !newest) { const top = bring(li); if (top !== null) S.stay.glide(view, top) }
  toLine(cx, view, bring)
  // a room of more has faces beside its words, and no braid
  if (phone || !cx.el.querySelector('.tkb')) return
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

/** On a phone all chats are a list of their own too, those with something that waits first. */
function chats(cx) {
  const order = [...inOrder().map((r) => ({ r, w: entriesIn(r.id) }))].sort((a, b) => (b.w.length > 0) - (a.w.length > 0) || stops(b.w) - stops(a.w)), app = entriesIn(APP)
  const row = (key, to, pic, name, line, end) => html`<li key=${key}><a class="wrw" href=${to}><span class="wfc">${pic}</span><span><b class="el">${name}</b><span class="el">${line}</span></span>${end}</a></li>`
  const last = (r) => (r.last ? `${r.last.creature === null && r.last.kind === 'said' ? 'You: ' : ''}${r.last.kind === 'said' ? plain(r.last) : event(r.last)}` : about(r))
  return html`<div class="tkph wpl">${night()}<header class="tpl"><h1>Talk</h1><button type="button" class="rnd" aria-label="Find" onclick=${() => void find(cx)}>${icon('find', 21)}</button><button type="button" class="rnd" aria-label="Open a room" onclick=${() => void openRoom(cx)}>${icon('plus', 21)}</button></header>
<ul class="wcl" aria-label="Your chats">${app.length ? row(APP, href('talk', { sub: APP }), appMark(30), 'Evoflock', app[0].items[0].text, mark(app)) : ''}${order.map(({ r, w }) => row(r.id, href('talk', { sub: r.id }), faces(r, r.kind === 'one' ? 38 : 21), roomName(r), w.length ? bare(w[0].items[0].text) : last(r), w.length ? mark(w) : r.unread ? html`<span class="pnn">${r.unread > 99 ? '99+' : r.unread}<span class="vh"> new</span></span>` : ''))}</ul></div>`
}
/** What stands in the head of the place while its talk is open. */
function tools_(cx) {
  const S = cx.state, r = S.room && !S.app && !S.gone && !S.list ? roomOf(S.room) : null, phone = isPhone()
  if (!r) return ''
  const canCatch = S.missed > 0 && S.fresh !== null && S.fresh !== Infinity && !S.cat, b = (name, pic, go_) => html`<button type="button" class="rnd" aria-label=${name} data-tip=${name} onclick=${go_}>${icon(pic, 21)}</button>`
  return html`${canCatch ? phone ? b('Catch me up', 'lines', () => void catchUp(S, r.id, S.fresh - 1)) : html`<button type="button" class="pon acc" onclick=${() => void catchUp(S, r.id, S.fresh - 1)}>${icon('lines', 18)}Catch me up</button>` : ''}${r.kind === 'room' ? b('Who is in this room, and its name', 'people', () => void change(cx, r)) : ''}${b('Find', 'find', () => void find(cx))}`
}
/** What waits and belongs to no agent, in a home that nobody looks after: a chat without words. */
function itself(cx, S, phone) {
  const B = boxOf(cx, S, APP), l = linesIn(APP), title = html`<h1 class="vh">Evoflock</h1>`
  const words_ = html`${l.length ? html`<ol class="tl">${l.map((it) => html`<li class="tnc" key=${it.key} data-id=${idOf(it)}>${lineOf(it, { on: isOpen(S, APP, it), open: () => { wantWait(S, idOf(it)); cx.draw() } })}</li>`)}</ol>` : html`<div class="tno"><p class="tbg">Nothing waits here.</p></div>`}`, foot = html`<div class="tcm" key="app"><div class="cmp bare">${B.html}</div></div>`
  return phone ? html`<div class="tkph">${title}${words_}${foot}</div>`
    : html`<div class="tk8">${night()}<div class="tkmn">${title}<section class="tks" aria-label="What waits" tabindex="0"><div class="tkn">${words_}</div></section>${foot}</div></div>`
}

export default {
  css: true, finds: true,
  async load(cx) {
    if (!chat.loaded) { await loadChat(); if (!chat.loaded) throw new Error('Evoflock can’t be reached.') }
    void loadCommands(); cx.state.draw = cx.draw; cx.state.el = cx.el
    // with the first words, so that nothing moves once they stand; a home that is slow with them is not waited for
    await Promise.race([loadJobs(), new Promise((r) => { setTimeout(r, 600) })])
    seat(cx)
    return {}
  },
  enter(cx) {
    const S = cx.state
    S.off = onChat(() => { if (S.draw && !S.room && !S.gone && rooms().length) seat(cx); cx.draw() })
    S.jobs = setInterval(() => { if (!document.hidden && roomOf(S.room)?.kind === 'one') void loadJobs() }, 5000)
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
  leave(cx) { const S = cx.state; leaveWait(S); showBeside(null); removeEventListener('resize', S.beside); S.off?.(); dropVoice(S); clearInterval(S.listen); clearInterval(S.jobs); document.removeEventListener('keydown', S.keys); cx.el.removeEventListener('scroll', S.roll); watch(null) },
  turn(cx) { seat(cx); write(cx); },
  drawn(cx) { place(cx) },
  tools: tools_,
  view(cx) {
    const phone = isPhone()
    // a window that was made wide has no page that only lists the chats
    if (!!cx.state.list !== (phone && !['', undefined].includes(cx.state.list)) || (phone && !cx.sub[0] && !cx.state.list && rooms().length)) seat(cx)
    const S = cx.state, r = S.room ? roomOf(S.room) : null
    if (S.list) return chats(cx)
    if (S.app) return itself(cx, S, phone)
    if (S.gone || !r) return html`<div class=${phone ? 'tkph' : 'tk8'}>${night()}<div class="none">${S.gone ? html`<h1>This room is not open</h1><p>It may have been closed. What was said there is kept.</p><a class="btn pri" href=${href('talk')}>Your other rooms</a>` : html`<h1>Nobody to talk to yet</h1><p>When somebody lives here, you talk to them on this page.</p><a class="btn pri" href=${href('birth')}>Wake the first one</a>`}</div></div>`
    const M = moments(S), x = M && front(S, M), i = x ? M.said.indexOf(x) : -1, n = M?.said.length ?? 0, D = drops(cx), last = M?.said.at(-1)?.m
    const back = () => { go(cx, M.said.at(-1).id) }
    const over = S.drag ? html`<div class="tdr" key="drag"><span class="dpo" aria-hidden="true"><i></i><i></i><i></i>${icon('plus', 54, 1.8)}</span><b>Let go, and ${r.kind === 'one' ? `${roomName(r)} gets them` : 'everyone here gets them'}</b><span>Pictures, videos, sounds or any files</span></div>` : ''
    const news = html`<p class="vh" aria-live="polite">${last && last.creature !== null && isNew(S, last) ? `${named(last)}: ${plain(last)}` : ''}</p><p class="vh" role="status">${lately(S)}</p>`
    const jumpTo = (id) => { if (phone) S.cat = null; void jump(cx, id) }
    if (phone) return html`<div class=${`tkph${r.kind === 'room' ? ' grp' : ''}`} ondragover=${D.over} ondragleave=${D.leave} ondrop=${D.drop}><h1 class="vh">${roomName(r)}</h1>${news}${S.cat ? html`<div class="tcp">${missed(S, jumpTo)}</div>` : ''}${list(cx, S, M)}${composer(cx, S, r)}${over}</div>`
    const long = opened()
    return html`<div class=${`tk8${long ? ' av' : ''}${r.kind === 'room' ? ' grp' : ''}`} ondragover=${D.over} ondragleave=${D.leave} ondrop=${D.drop}>${night()}${news}
<div class="tkmn"><h1 class="vh">${roomName(r)}</h1><div class="tti"><span class="tud">${n && (!S.stay.end || i < n - 1) ? html`<button type="button" class="tx" onclick=${back}>To now</button>` : ''}<button type="button" class="rnd" aria-label="One back" ?disabled=${i <= 0} onclick=${() => step(cx, -1)}>${icon('M5 12l5-5 5 5')}</button><button type="button" class="rnd" aria-label="One on" ?disabled=${i >= n - 1} onclick=${() => step(cx, 1)}>${icon('M5 8l5 5 5-5')}</button></span></div>
<section class="tks" key=${`l${r.id}`} aria-label="What was said" tabindex="0" onscroll=${(e, el) => scrolled(cx, el)} onkeydown=${(e) => { if (typing(e) || e.target.closest('.flo')) return; const d = { ArrowUp: -1, ArrowDown: 1 }[e.key]; if (d) { e.preventDefault(); step(cx, d) } else if (e.key === 'End' && n) { e.preventDefault(); back() } else if (e.key === 'Home' && n) { e.preventDefault(); go(cx, M.said[0].id) } }}><div class="tkn">${r.kind === 'room' ? '' : html`<div class="tkb" data-own aria-hidden="true"></div>`}${list(cx, S, M)}</div></section>${composer(cx, S, r)}</div>
${long ? html`<div class="tsa" key="text">${textView(long, shutText)}</div>` : html`<div class="tsd" key="lens"><section class="ln8" aria-label="What belongs to it">${S.cat ? missed(S, jumpTo) : x ? lens(S, x.m, r, M.asides.get(x.id) ?? []) : ''}</section>${here(cx, S, r)}</div>`}${over}</div>`
  },
}
