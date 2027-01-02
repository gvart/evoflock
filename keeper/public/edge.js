// The heads at the bottom edge, on every page: press one and the chat comes up under it. On a phone there are none: there
// the tab Talk opens the page. It shows the same rooms as the page Talk (lib/chat.js).
import { answerTo, bringFiles, filesFrom, chat, draftOf, endEdit, loadCommands, loadWords, onChat, openRooms, roomName, roomOf, roomWith, sendDraft, startChat, unsent, watch, words } from './lib/chat.js'
import { chatState } from './lib/chat-state.js'
import { suggestions } from './lib/suggest.js'
import { answersLine } from './lib/whom.js'
import { aloud, answering, canWake, choices, didCard, others, quote, wakeNow, firstSeen, freshFrom, fromFirst, goesOn, lastSaid, newLine, votes } from './lib/chat-parts.js'
import { briefly, field, strands, tools, tray } from './lib/compose.js'
import { copyText } from './lib/copy.js'
import { media } from './lib/media.js'
import { rich } from './lib/rich.js'
import { dropVoice, voiceRow } from './lib/voice.js'
import { byId, hearsAt, house, isCard, living, nameOf, onHouse, wakesFor } from './lib/house.js'
import { boxOf, idOf, isOpen, leaveWait, lineOf, linesIn, wantWait } from './lib/waiting.js'
import { colourOf, creature } from './lib/creature.js'
import { face, faces as FACES, faceSays } from './lib/faces.js'
import { clock, when } from './lib/time.js'
import { stays } from './lib/stay.js'
import { did, icon, isPhone, say } from './lib/ui.js'
import { draw, html } from './lib/view.js'
import { asWritten, plain, wordsOf } from './lib/words.js'
import { menuFor } from './lib/menu.js'
import { href } from './routes.js'

const S = { open: false, list: false, at: null, find: '', /** the message whose faces are to choose from */ feel: null, /** room ids */ pinned: new Set(), closed: new Map(), recent: [], row: [], last: null }
const keep = () => { try { localStorage.setItem('heads', JSON.stringify({ pinned: [...S.pinned], closed: [...S.closed], recent: S.recent })) } catch { /* private window */ } }
try { const k = JSON.parse(localStorage.getItem('heads') ?? '{}'); S.pinned = new Set(k.pinned); S.closed = new Map(k.closed); S.recent = k.recent ?? [] } catch { /* nothing kept */ }

const DOWN = 'M4 7l6 6 6-6', BIG = 'M8 4H4v4M12 4h4v4M8 16H4v-4M12 16h4v-4'
/** Who can be written to, most useful first: rooms with one that lives, and rooms of more. */
const all = () => openRooms().filter((r) => r.kind === 'room' || byId(r.creature)?.alive)
const id_ = (r) => String(r.id)
const news = (r) => (S.closed.get(id_(r)) === 'away' ? 0 : r.unread ?? 0)
const faces = (r, w) => (r.kind === 'one' ? creature(byId(r.creature), w) : html`<span class="two">${r.members.slice(0, 2).map((m) => creature(byId(m.creature) ?? { id: m.creature }, Math.round(w * 0.72)))}</span>`)

/** The heads that stand at the edge: kept there, open now, where you have words that you did not send, the last you talked to, who wrote to you, talked to lately. They keep their places. */
function row() {
  const rooms = all(), has = new Set(rooms.map(id_)), most = rooms.length > 6 ? 5 : 6
  const open = S.open && !S.list && S.at ? [S.at] : []
  const want = [...new Set([...S.pinned, ...open, ...S.recent.filter((i) => left(i)), ...S.recent.slice(0, 1), ...rooms.filter(news).map(id_), ...S.recent, ...rooms.map(id_)])].filter((i) => has.has(i) && (S.pinned.has(i) || open.includes(i) || news(roomOf(i)) || !S.closed.has(i))).slice(0, most)
  return (S.row = [...want.filter((i) => !S.row.includes(i)), ...S.row.filter((i) => want.includes(i))])
}
/** Words in its box that were not sent, while it is not open. */
const left = (i) => !(S.open && !S.list && S.at === i) && !!unsent(i)
const cap = (n) => (n > 9 ? '9+' : n)
function heads() {
  const shown = row(), /** while closed only those with a mark stand there, and the last you talked to */ lately = S.recent.find((i) => shown.includes(i)) ?? shown[0], rest = all().filter((r) => !shown.includes(id_(r))), restNew = rest.reduce((n, r) => n + news(r), 0)
  return html`${rest.length || S.list ? html`<span class="ldw" key="*"><button type="button" class="ldf lda" data-tip="Everyone else" aria-expanded=${String(S.open && S.list)} aria-label=${`Everyone else, ${rest.length}${restNew ? `, ${restNew} new` : ''}`} onclick=${() => (S.open && S.list ? shut() : openList())}>${rest.length ? `+${rest.length}` : 'All'}${restNew ? html`<span class="ldn" aria-hidden="true">${cap(restNew)}</span>` : ''}</button></span>` : ''}${shown.map((i) => {
    const r = roomOf(i), n = news(r), on = S.open && !S.list && S.at === i
    return html`<span class=${`ldw${i === lately ? ' lately' : ''}`} key=${i}><button type="button" class="ldf" data-cx="head" data-id=${i} data-tip=${roomName(r)} aria-expanded=${String(on)} aria-label=${`Talk to ${roomName(r)}${n ? `, ${n} new` : ''}${left(i) ? ', your words are not sent yet' : ''}`} onclick=${() => (on ? shut() : openHead(i))} onkeydown=${headKeys} onpointerdown=${pull}>${faces(r, 44)}${n ? html`<span class="ldn" aria-hidden="true">${cap(n)}</span>` : left(i) ? html`<span class="ldn mine" aria-hidden="true">${icon('pen', 14, 2)}</span>` : ''}</button><button type="button" class="ldz" tabindex="-1" aria-label=${`Close ${roomName(r)}`} onclick=${() => close(i)}>${icon('close', 14, 2.4)}</button></span>`
  })}`
}
function headKeys(e, b) {
  if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); close(b.dataset.id) }
  if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { const l = [...root.querySelectorAll('.ldf')], i = l.indexOf(b) + (e.key === 'ArrowRight' ? 1 : -1); e.preventDefault(); l[(i + l.length) % l.length].focus() }
}
/** A head can be pulled down under the edge. */
function pull(e, b) {
  if (e.button !== 0) return
  const y = e.clientY, w = b.closest('.ldw'); let d = 0
  const move = (x) => { d = x.clientY - y; if (d > 5) { w.classList.add('dr'); b.style.transform = `translateY(${12 + d}px)` } }
  const up = () => { removeEventListener('pointermove', move); removeEventListener('pointerup', up); removeEventListener('pointercancel', up); w.classList.remove('dr'); b.style.transform = ''; if (d > 5) addEventListener('click', (c) => { c.preventDefault(); c.stopPropagation() }, { capture: true, once: true }); setTimeout(() => d > 20 && close(b.dataset.id), 0) }
  addEventListener('pointermove', move); addEventListener('pointerup', up); addEventListener('pointercancel', up)
}
/** Closes a head; it comes back when it writes. 'away': it stays away, and its words wait in the list. */
function close(i, how = 'shut') {
  const was = S.closed.get(i), pinned = S.pinned.has(i), recent = S.recent, n = roomName(roomOf(i))
  if (S.open && S.at === i) shut()
  S.closed.set(i, how); S.pinned.delete(i); S.recent = recent.filter((x) => x !== i); keep(); paint()
  say(how === 'away' ? `${n} stays away. What it writes waits under everyone else.` : `${n} is closed. It comes back when it writes to you.`, { undo: () => { if (was) S.closed.set(i, was); else S.closed.delete(i); if (pinned) S.pinned.add(i); S.recent = recent; keep(); paint() } })
}
function pin(i) {
  if (S.pinned.has(i)) S.pinned.delete(i)
  else if (S.pinned.size >= 4) return say('Four can stay at the edge. Let one go first.')
  else { S.pinned.add(i); S.closed.delete(i) }
  keep(); paint()
}

const how = (r) => { if (r.kind === 'room') return r.members.map((m) => m.name).join(', '); const c = byId(r.creature); return !c ? '' : c.awake ? 'awake' : c.paused ? `on pause, reads it ${hearsAt(c) || 'later'}` : c.reach?.why === 'stopped' ? 'its program does not run' : c.holds ? `can’t wake, reads it ${hearsAt(c) || 'later'}` : wakesFor(c) ? `${c.onCall ? 'on call' : 'asleep'}, wakes up when you write` : `asleep, reads it ${hearsAt(c) || 'when it wakes'}` }
function line(r) {
  const n = roomName(r), kept = S.pinned.has(id_(r))
  return html`<div class="ldr" key=${r.id}><button type="button" class="go" onclick=${() => openHead(id_(r))}><span class="fc">${faces(r, 40)}</span><span><b>${n}</b><small>${lastSaid(r) || how(r)}</small></span>${r.unread ? html`<span class="ldn"><span class="vh">new: </span>${cap(r.unread)}</span>` : ''}</button><button type="button" class="pp" aria-pressed=${String(kept)} aria-label=${`Keep ${n} at the edge`} data-tip=${kept ? 'Let it go from the edge' : 'Keep it at the edge'} onclick=${() => pin(id_(r))}>${icon('pin', 18)}</button></div>`
}
function list() {
  const q = wordsOf(S.find).map(asWritten), rooms = all().sort((a, b) => roomName(a).localeCompare(roomName(b))), part = (t, l) => (l.length ? html`<h3 key=${t}>${t}</h3>${l.map(line)}` : '')
  if (q.length) { const hit = rooms.filter((r) => { const n = plain(roomName(r)); return q.every((has) => has(n)) }); return hit.length ? hit.map(line) : html`<p class="sm">Nobody has that name.</p>` }
  return html`${part('Wrote to you', rooms.filter((r) => r.unread).sort((a, b) => (b.last?.at ?? 0) - (a.last?.at ?? 0)))}${part('Everyone', rooms.filter((r) => !r.unread))}`
}

/** One thing that was said, as the small chat shows it. */
function message(m, was) {
  if (m.kind === 'did') return html`<div class="ldm" key=${m.id} style="--k:var(--edge-hi)">${didCard(m)}</div>`
  if (m.kind !== 'said') return html`<div class="ldm" key=${m.id} style="--k:var(--edge-hi)"><small>${m.kind === 'came' ? `${m.name} came in` : m.kind === 'went' ? `${m.name} left` : m.kind === 'named' ? `The room is called ${m.text}` : 'The room was closed'}, ${when(m.at)}</small></div>`
  const me = m.creature === null, c = byId(m.creature), mine = (f) => m.faces.some((x) => x.face === f && x.who.includes(0)), names = (f) => f.who.map((w) => (w === 0 ? 'you' : nameOf(byId(w)) || 'someone')).join(', ')
  const feel = (f) => { S.feel = null; paint(); void did(() => words.face(m.room, m.id, f, !mine(f))) }
  const on = goesOn(m, was)
  const extra = `${m.answers ? ` to ${m.answers.name ?? 'you'}` : ''}${m.only ? `, only to ${m.creature === null ? m.only.name ?? 'one' : 'you'}` : ''}${m.aside ? ', aside' : ''}, ${clock(m.at)}${m.about ? `, about “${m.about}”` : ''}${m.passed ? ', passed on' : ''}${m.editedAt ? ', changed' : ''}`
  return html`<div role="article" class=${`ldm grp${on ? ' gon' : ''}${me ? ' me' : ''}`} key=${m.id} data-cx=${m.gone ? null : 'word'} data-id=${m.id} style=${`--k:${me ? 'var(--acc)' : colourOf(c ?? { id: m.creature })}`}><span class="gav" aria-hidden="true">${on ? '' : me ? html`<span class="tyou" style="width:30px;height:28px"></span>` : creature(c ?? { id: m.creature }, 30)}</span><small class=${on ? 'vh' : null}><span><b class="gnm">${me ? 'You' : m.name}</b>${extra}</span></small><div class="ldb">${quote(m, seek)}${m.gone ? html`<i>taken back</i>` : html`${aloud(m) ? media(m.files) : ''}${m.text ? rich(m.text) : ''}${choices(m)}${votes(m)}${aloud(m) ? '' : media(others(m))}`}</div>${m.gone ? '' : html`<span class="ldi">${m.faces.map((f) => html`<button type="button" key=${f.face} aria-pressed=${String(f.who.includes(0))} aria-label=${`${f.face}, ${names(f)}`} data-tip=${names(f)} onclick=${() => feel(f.face)}>${face(f.face, 22)}${f.who.length > 1 ? f.who.length : ''}</button>`)}<button type="button" class="ad" key="+" aria-label="Give it a face" data-tip="Give it a face" aria-expanded=${String(S.feel === m.id)} onclick=${() => { S.feel = S.feel === m.id ? null : m.id; paint() }}>${icon('smile', 18)}</button></span>${S.feel === m.id ? html`<span class="ldi all" key="all" role="group" aria-label="How it feels">${FACES.map((f) => html`<button type="button" aria-label=${`${f}, ${faceSays(f)}`} aria-pressed=${String(mine(f))} data-tip=${f} onclick=${() => feel(f)}>${face(f, 28)}</button>`)}</span>` : ''}`}</div>`
}
/** The newest thirty, and what was scrolled to before them: a new one doesn't push out the oldest under the eyes. */
const shownOf = (l) => { let i = l.findIndex((m) => m.id === S.first); if (i < 0 || (stay.end && l.length - i < 30)) { i = Math.max(0, l.length - 30); S.first = l[i].id } return l.slice(i) }
/** What waits has a line where it was asked, and is answered in the box. */
function withAsks(l, asks) {
  const line_ = (it) => html`<div class="ldm" key=${`w${idOf(it)}`} style="--k:none">${lineOf(it, { on: isOpen(S, S.at, it), open: () => { wantWait(S, idOf(it)); paint() } })}</div>`
  if (S.missed && S.fresh === null && chat.words.has(roomOf(S.at)?.id)) S.fresh = freshFrom(chat.words.get(roomOf(S.at).id), S.missed, roomOf(S.at).last)
  let told = !S.missed || S.fresh === null
  const mark = (id) => { if (!told && id >= S.fresh) { told = true; out.push(newLine('div')) } }
  const put = (it) => { const m = /^k(\d+)$/.exec(idOf(it)); if (m) mark(Number(m[1])); out.push(line_(it)) }
  const rest = asks.toSorted((a, b) => (a.at ?? Infinity) - (b.at ?? Infinity)), out = []
  let last = null, was = null
  for (const m of l) { while (rest.length && (rest[0].at ?? Infinity) < m.at) put(rest.shift()); if (m.kind === 'said' && m.creature !== null) mark(m.id); out.push(message(m, out.length && out.at(-1) === last ? was : null)); last = out.at(-1); was = m }
  rest.forEach(put)
  return out
}
/** Shows one that was said before, here when it is among those shown, else on the page. */
function seek(id) { const e = root?.querySelector(`.ldm[data-id="${id}"]`); if (e) e.scrollIntoView({ block: 'nearest' }); else { location.hash = href('talk', { sub: [roomOf(S.at).id, id] }); shut(false) } }
/** The first that is new stands at the top, and what follows is read from there. */
function toNew(room, id) {
  S.fresh = id; S.first = id; stay.end = false; paint()
  requestAnimationFrame(() => requestAnimationFrame(() => root.querySelector('.nwl8')?.scrollIntoView({ block: 'start' })))
}
async function rolled(room, view) {
  stay.scrolled(view); firstSeen(S, root, view)
  const l = chat.words.get(room)
  if (view.scrollTop > 400 || stay.end || !l) return
  const i = l.findIndex((m) => m.id === S.first)
  if (i > 0) { S.first = l[Math.max(0, i - 30)].id; paint() } else if (chat.more.get(room) && !S.older) { S.older = true; await loadWords(room, { older: true }).catch(() => {}); S.older = false }
}
function panel() {
  if (S.list) return html`<div class="ldt"><div><b>Everyone</b><span>${all().length} to talk to</span></div>${closer()}</div><div class="lde"><input type="search" placeholder="Find someone" aria-label="Find someone" value=${S.find} oninput=${(e, i) => { S.find = i.value; paint() }}><div class="ldo">${list()}</div></div>`
  const r = S.at && roomOf(S.at)
  if (!r) return ''
  const l = chat.words.get(r.id)?.filter((m) => !isCard(m)), d = draftOf(r.id), again = () => { paint(); typing() }, tag = (text, drop) => html`<span class="ldx"><span>${text}</span><button type="button" aria-label=${`${text}, take it away`} onclick=${() => { drop(); again() }}>${icon('close', 14, 2.2)}</button></span>`, c = r.kind === 'one' ? byId(r.creature) : null, asks = linesIn(r.id), B = boxOf(CARDS, S, r.id, true)
  return html`<div class="ldt" key=${`t${r.id}`}><div><b>${roomName(r)}</b><span>${how(r)}</span></div>${c && canWake(c) ? html`<button type="button" class="wk" onclick=${() => wakeNow(c)}>Wake it now</button>` : ''}<a href=${href('talk', { sub: r.id })} aria-label="Open it large" data-tip="Open it large" onclick=${() => shut(false)}>${icon(BIG)}</a>${closer()}</div>
<div class="ldl" key=${`l${r.id}`} tabindex="0" role="log" aria-live="polite" aria-label="What was said" onscroll=${(e, el) => rolled(r.id, el)}>${!l ? html`<div class="sk" style="height:60px"></div>` : l.length || asks.length ? withAsks(l.length ? shownOf(l) : [], asks) : html`<p class="sm">Nobody has said anything yet.</p>`}</div>
<div class="ldc" key=${`c${r.id}`}>${fromFirst(S, r.id, (id) => toNew(r.id, id))}${chatState(r)}${suggestions(r.id)}${answersLine(r)}${d.about ? tag(`About “${d.about}”`, () => { d.about = '' }) : ''}${d.answers && !B.ours ? answering(chat.words.get(r.id)?.find((m) => m.id === d.answers), seek, () => { d.answers = null; again() }) : ''}${d.only !== null ? tag(`Only to ${nameOf(byId(d.only)) || 'one of them'}`, () => { d.only = null }) : ''}${d.edit ? tag('Saying it better', () => endEdit(r.id)) : ''}
<form ondragover=${(e) => { if ([...(e.dataTransfer?.types ?? [])].includes('Files')) e.preventDefault() }} ondrop=${(e) => { if (e.dataTransfer?.files.length) { e.preventDefault(); void bringFiles(r.id, filesFrom(e.dataTransfer)) } }} onsubmit=${(e) => { e.preventDefault(); void go(r.id) }}>${B.html}${tray(r.id, paint)}${S.voice ? voiceRow(S, () => typing()) : html`${field({ S, id: 'ldq', room: r.id, label: 'Your words', holds: B.hint ?? `${c ? 'Say something to' : 'Write in'} ${c ? nameOf(c) : briefly(roomName(r))}`, draw: paint, send: () => void go(r.id) })}${tools({ S, room: r.id, draw: paint })}`}${strands(S, r)}</form></div>`
}
/** What a card needs of the place it stands in. */
const CARDS = { draw: () => paint(), href, talkTo: ({ creature: id }) => { const r = roomWith(id); if (r) openHead(id_(r)) } }
const closer = () => html`<button type="button" aria-label="Close" onclick=${() => shut()}>${icon(DOWN)}</button>`
async function go(room) {
  // what was typed since the last frame is drawn first: the box is emptied only when what it holds is known
  if (drawn) { cancelAnimationFrame(drawn); drawn = 0; now() }
  stay.end = true; S.missed = 0; S.seen = false; await boxOf(CARDS, S, room, true).send(() => sendDraft(room)); if (S.open && S.at === String(room)) typing()
}

let root = null, drawn = 0, stay = stays()
/** The heads' own place, and the column beside a whiteboard while the chat stands there. */
let heads_ = null, docked = null
/** Shows this room in a column of a page: always open, and without the heads. */
export function dock(el, room) {
  if (docked === el && S.at === String(room)) return
  if (S.open && !docked) shut(false)
  root = docked = S.el = el; heads_.hidden = true
  dropVoice(S); leaveWait(S); stay = stays()
  Object.assign(S, { open: true, list: false, at: String(room), first: null, feel: null, seen: false, missed: roomOf(room)?.unread ?? 0, fresh: null, been: false })
  watch(room); void loadCommands(); paint()
}
export function undock() {
  if (!docked) return
  dropVoice(S); leaveWait(S); watch(null)
  docked = null; root = S.el = heads_; S.open = false; S.at = null; heads_.hidden = isPhone(); paint()
}
function now() {
  if (docked) {
    if (!docked.isConnected) return
    draw(docked, html`<section class="ldp" aria-label="Talk">${panel()}</section>`)
    const k = docked.querySelector('.ldl')
    if (k) stay.drawn(k, k.querySelectorAll('.ldm'), { room: S.at, last: chat.words.get(roomOf(S.at)?.id)?.at(-1)?.id })
    firstSeen(S, docked, k)
    return
  }
  if (!root || root.hidden) return
  root.className = `ldg${S.open ? ' op' : ''}`
  draw(root, html`<div class="ldh" role="group" aria-label="Talk to">${heads()}</div><section class="ldp" aria-label="Talk" ?inert=${!S.open}>${S.open ? panel() : ''}</section>`)
  root.classList.toggle('ls', S.open && S.list)
  // what else stands in this corner keeps clear of the heads
  if (!S.open && !isPhone()) document.documentElement.style.setProperty('--chat', `${Math.ceil(root.querySelector('.ldh').getBoundingClientRect().width)}px`)
  const k = root.querySelector('.ldl')
  if (k) stay.drawn(k, k.querySelectorAll('.ldm'), { room: S.at, last: chat.words.get(roomOf(S.at)?.id)?.at(-1)?.id })
  firstSeen(S, root, k)
}
const paint = () => { if (!drawn) drawn = requestAnimationFrame(() => { drawn = 0; now() }) }
const typing = () => setTimeout(() => root.querySelector(S.list ? '.lde input' : '#ldq')?.focus({ preventScroll: true }), 60)
function openList() { S.last = document.activeElement; S.open = S.list = true; S.find = ''; watch(null); paint(); typing() }
/** What the next words are about; what it was before goes, unless something was already written about it. */
const aboutThis = (r, about) => { const d = draftOf(r.id); if (about || !d.text.trim()) d.about = about.slice(0, 60) }
function openHead(i, about = '') {
  const r = roomOf(i)
  if (!r) return
  if (!S.open || S.list || S.at !== String(i)) Object.assign(S, { missed: r.unread ?? 0, fresh: null, been: false })
  if (!S.open) S.last = document.activeElement
  if (S.at !== String(i)) { dropVoice(S); leaveWait(S); S.seen = false }
  if (!S.open || S.list || S.at !== String(i)) { stay = stays(); S.first = null }
  S.open = true; S.list = false; S.at = String(i); S.feel = null; aboutThis(r, about); S.recent = [S.at, ...S.recent.filter((x) => x !== S.at)].slice(0, 5); if (S.closed.get(S.at) === 'shut') S.closed.delete(S.at)
  keep(); watch(r.id); void loadCommands(); paint(); typing()
}
function shut(back = true) {
  if (!S.open || docked) return
  const at = S.at
  S.open = false; leaveWait(S); dropVoice(S); watch(null); paint()
  if (back) setTimeout(() => (S.last?.isConnected && S.last !== document.body ? S.last : root.querySelector(`.ldf[data-id="${CSS.escape(at ?? '')}"]`) ?? root.querySelector('.ldf'))?.focus({ preventScroll: true }), 60)
}
/** Opens the chat with this creature, or in this room: talkTo({ creature: 2, about: 'the tide clock' }). */
export async function talkTo({ creature: c, room, about = '' } = {}) {
  if (!chat.loaded) await startChat()
  const r = room !== undefined ? roomOf(room) : c !== undefined ? roomWith(c) : null
  if (docked && r && id_(r) === S.at) { aboutThis(r, about); paint(); return typing() }
  if (isPhone() || docked || root.hidden) { if (r) { aboutThis(r, about); chat.write = r.id } location.hash = href('talk', r ? { sub: r.id } : {}); return }
  if (r) openHead(id_(r), about); else openList()
}
/** The page Talk is the same chat, large: the heads make room for it. */
export const showEdge = (on) => { if (!heads_) return; const hide = !on || isPhone() || !!docked; if (hide && S.open) shut(false); heads_.hidden = hide; if (!hide) paint() }

export function initEdge(at) {
  root = heads_ = at; S.draw = paint; S.el = at
  menuFor('head', (e) => { const i = e.dataset.id, r = roomOf(i); return r && { title: roomName(r), items: [{ icon: 'talk', text: 'Write', key: 'w', do: () => openHead(i) }, ...(r.kind === 'one' ? [{ icon: 'next', text: `Go to ${roomName(r)}`, key: 'g', do: () => { location.hash = href('home', { c: r.creature }) } }] : []), { icon: 'pin', text: S.pinned.has(i) ? 'Let it go from the edge' : 'Keep it at the edge', key: 'k', do: () => pin(i) }, '-', { icon: 'close', text: 'Close it', key: 'c', do: () => close(i) }, { icon: 'bell', text: 'Keep it away', do: () => close(i, 'away') }] } })
  menuFor('word', (e) => { const m = chat.words.get(roomOf(S.at)?.id)?.find((x) => x.id === Number(e.dataset.id)); return m && { title: `${m.creature === null ? 'You' : m.name}, ${when(m.at)}`, items: [{ icon: 'undo', text: 'Answer', key: 'a', do: () => { answerTo(m); paint(); typing() } }, { icon: 'smile', text: 'Give it a face', key: 'g', do: () => { S.feel = m.id; paint(); setTimeout(() => root.querySelector('.ldi.all button')?.focus(), 80) } }, { icon: 'star', text: m.pinned ? 'Don’t keep it' : 'Keep it', key: 'k', do: () => void did(() => words.pin(m.room, m.id, !m.pinned)) }, { icon: 'copy', text: 'Copy the words', key: 'c', do: () => void copyText(m.text) }] } })
  onChat(paint); onHouse(paint)
  document.addEventListener('keydown', (e) => {
    if (S.open && e.key === 'Escape' && root.contains(e.target)) { e.preventDefault(); if (S.feel !== null) { S.feel = null; paint(); typing() } else shut() }
    if (e.altKey && e.code === 'Space' && !root.hidden) { e.preventDefault(); if (S.open) shut(); else { const c = byId(house.chosen) ?? living()[0]; void talkTo(c ? { creature: c.id } : {}) } }
    if (e.altKey && e.code === 'KeyF' && !root.hidden) { e.preventDefault(); openList() }
    if (e.altKey && e.code === 'KeyN' && !root.hidden) { const r = all().find((x) => news(x)); e.preventDefault(); if (r) openHead(id_(r)); else say('Nobody wrote to you since.') }
  })
  paint()
}
