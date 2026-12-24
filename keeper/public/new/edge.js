// The heads at the bottom edge, on every page: press one and the chat comes up under it. On a phone there are none: there
// the tab Talk opens the page. It shows the same rooms as the page Talk (lib/chat.js).
import { bringFile, chat, fileUrl, onChat, openRooms, roomName, roomOf, roomWith, send, startChat, watch } from './lib/chat.js'
import { byId, house, living, nameOf, onHouse } from './lib/house.js'
import { colourOf, creature } from './lib/creature.js'
import { clock, when } from './lib/time.js'
import { did, icon, isPhone, say } from './lib/ui.js'
import { draw, html } from './lib/view.js'
import { menuFor } from './lib/menu.js'
import { href } from './routes.js'

const S = { open: false, list: false, at: null, about: '', files: [], find: '', sending: false, /** room ids */ pinned: new Set(), closed: new Map(), recent: [], row: [], last: null }
const keep = () => { try { localStorage.setItem('heads', JSON.stringify({ pinned: [...S.pinned], closed: [...S.closed], recent: S.recent })) } catch { /* private window */ } }
try { const k = JSON.parse(localStorage.getItem('heads') ?? '{}'); S.pinned = new Set(k.pinned); S.closed = new Map(k.closed); S.recent = k.recent ?? [] } catch { /* nothing kept */ }

const DOWN = 'M4 7l6 6 6-6', BIG = 'M8 4H4v4M12 4h4v4M8 16H4v-4M12 16h4v-4', CLIP = 'M10 4v12M4 10h12'
/** Who can be written to, most useful first: rooms with one that lives, and rooms of more. */
const all = () => openRooms().filter((r) => r.kind === 'room' || byId(r.creature)?.alive)
const id_ = (r) => String(r.id)
const news = (r) => (S.closed.get(id_(r)) === 'away' ? 0 : r.unread ?? 0)
const faces = (r, w) => (r.kind === 'one' ? creature(byId(r.creature), w) : html`<span class="two">${r.members.slice(0, 2).map((m) => creature(byId(m.creature) ?? { id: m.creature }, Math.round(w * 0.72)))}</span>`)

/** The heads that stand at the edge: kept there, open now, wrote to you, talked to lately. They keep their places. */
function row() {
  const rooms = all(), has = new Set(rooms.map(id_)), most = rooms.length > 6 ? 5 : 6
  const open = S.open && !S.list && S.at ? [S.at] : []
  const want = [...new Set([...S.pinned, ...open, ...rooms.filter(news).map(id_), ...S.recent, ...rooms.map(id_)])].filter((i) => has.has(i) && (S.pinned.has(i) || open.includes(i) || news(roomOf(i)) || !S.closed.has(i))).slice(0, most)
  return (S.row = [...want.filter((i) => !S.row.includes(i)), ...S.row.filter((i) => want.includes(i))])
}
const cap = (n) => (n > 9 ? '9+' : n)
function heads() {
  const shown = row(), rest = all().filter((r) => !shown.includes(id_(r))), restNew = rest.reduce((n, r) => n + news(r), 0)
  return html`${rest.length || S.list ? html`<span class="ldw" key="*"><button type="button" class="ldf lda" data-tip="Everyone else" aria-expanded=${String(S.open && S.list)} aria-label=${`Everyone else, ${rest.length}${restNew ? `, ${restNew} new` : ''}`} onclick=${() => (S.open && S.list ? shut() : openList())}>${rest.length ? `+${rest.length}` : 'All'}${restNew ? html`<span class="ldn" aria-hidden="true">${cap(restNew)}</span>` : ''}</button></span>` : ''}${shown.map((i) => {
    const r = roomOf(i), n = news(r), on = S.open && !S.list && S.at === i
    return html`<span class="ldw" key=${i}><button type="button" class="ldf" data-cx="head" data-id=${i} data-tip=${roomName(r)} aria-expanded=${String(on)} aria-label=${`Talk to ${roomName(r)}${n ? `, ${n} new` : ''}`} onclick=${() => (on ? shut() : openHead(i))} onkeydown=${headKeys} onpointerdown=${pull}>${faces(r, 44)}${n ? html`<span class="ldn" aria-hidden="true">${cap(n)}</span>` : ''}</button><button type="button" class="ldz" tabindex="-1" aria-label=${`Close ${roomName(r)}`} onclick=${() => close(i)}>${icon('close', 14, 2.4)}</button></span>`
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

const how = (r) => { if (r.kind === 'room') return r.members.map((m) => m.name).join(', '); const c = byId(r.creature); return !c ? '' : c.awake ? 'awake' : c.paused ? 'on pause, reads it later' : c.onCall ? 'on call, wakes up when you write' : 'asleep, reads it when it wakes' }
function line(r) {
  const n = roomName(r), kept = S.pinned.has(id_(r))
  return html`<div class="ldr" key=${r.id}><button type="button" class="go" onclick=${() => openHead(id_(r))}><span class="fc">${faces(r, 40)}</span><span><b>${n}</b><small>${r.last?.text || how(r)}</small></span>${r.unread ? html`<span class="ldn"><span class="vh">new: </span>${cap(r.unread)}</span>` : ''}</button><button type="button" class="pp" aria-pressed=${String(kept)} aria-label=${`Keep ${n} at the edge`} data-tip=${kept ? 'Let it go from the edge' : 'Keep it at the edge'} onclick=${() => pin(id_(r))}>${icon('pin', 18)}</button></div>`
}
function list() {
  const q = S.find.trim().toLowerCase(), rooms = all().sort((a, b) => roomName(a).localeCompare(roomName(b))), part = (t, l) => (l.length ? html`<h3 key=${t}>${t}</h3>${l.map(line)}` : '')
  if (q) { const hit = rooms.filter((r) => roomName(r).toLowerCase().includes(q)); return hit.length ? hit.map(line) : html`<p class="sm">Nobody has that name.</p>` }
  return html`${part('Wrote to you', rooms.filter((r) => r.unread))}${part('Everyone', rooms.filter((r) => !r.unread))}`
}

/** One thing that was said, as the small chat shows it. */
function message(m) {
  if (m.kind !== 'said') return html`<div class="ldm" key=${m.id} style="--k:var(--edge-hi)"><small>${m.kind === 'came' ? `${m.name} came in` : m.kind === 'went' ? `${m.name} left` : m.kind === 'named' ? `The room is called ${m.text}` : 'The room was closed'}, ${when(m.at)}</small></div>`
  const me = m.creature === null, c = byId(m.creature)
  return html`<div role="article" class=${`ldm${me ? ' me' : ''}`} key=${m.id} style=${`--k:${me ? 'var(--acc)' : colourOf(c ?? { id: m.creature })}`}><small>${me ? 'You' : m.name}, ${clock(m.at)}${m.about ? `, about “${m.about}”` : ''}${m.editedAt ? ', changed' : ''}</small>${m.gone ? html`<i>taken back</i>` : m.text}${m.files.map((f) => html` <a href=${fileUrl(f.id)} target="_blank" rel="noopener">${f.name}</a>`)}</div>`
}
function panel() {
  if (S.list) return html`<div class="ldt"><div><b>Everyone</b><span>${all().length} to talk to</span></div>${closer()}</div><div class="lde"><input type="search" placeholder="Find someone" aria-label="Find someone" value=${S.find} oninput=${(e, i) => { S.find = i.value; paint() }}><div class="ldo">${list()}</div></div>`
  const r = S.at && roomOf(S.at)
  if (!r) return ''
  const words = chat.words.get(r.id), c = r.kind === 'one' ? byId(r.creature) : null
  return html`<div class="ldt" key=${`t${r.id}`}><div><b>${roomName(r)}</b><span>${how(r)}</span></div><a href=${href('talk', { sub: r.id })} aria-label="Open it large" data-tip="Open it large" onclick=${() => shut(false)}>${icon(BIG)}</a>${closer()}</div>
<div class="ldl" key=${`l${r.id}`} tabindex="0" role="log" aria-live="polite" aria-label="What was said">${!words ? html`<div class="sk" style="height:60px"></div>` : words.length ? words.slice(-30).map(message) : html`<p class="sm">Nobody has said anything yet.</p>`}</div>
<div class="ldc" key=${`c${r.id}`}>${S.about ? html`<span class="ldx"><span>About “${S.about}”</span><button type="button" aria-label="Not about this" onclick=${() => { S.about = ''; paint() }}>${icon('close', 14, 2.2)}</button></span>` : ''}${S.files.length ? html`<div class="lat">${S.files.map((f, n) => html`<span><em>${f.name}</em><button type="button" aria-label=${`Take out ${f.name}`} onclick=${() => { S.files.splice(n, 1); paint() }}>×</button></span>`)}</div>` : ''}
<form onsubmit=${(e, f) => { e.preventDefault(); void go(f) }}><button type="button" aria-label="Add files" onclick=${attach}>${icon(CLIP)}</button><label class="vh" for="ldq">Your words</label><textarea id="ldq" rows="1" placeholder=${`Say something to ${c ? nameOf(c) : 'all of them'}`} oninput=${() => paint()} onkeydown=${(e, t) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); void go(t.form) } }}></textarea><button type="submit" class="snd" aria-label="Send" ?disabled=${S.sending || !(S.files.length || root.querySelector('#ldq')?.value.trim())}>${icon('up', 20, 2)}</button></form></div>`
}
const closer = () => html`<button type="button" aria-label="Close" onclick=${() => shut()}>${icon(DOWN)}</button>`
function attach() {
  const i = document.createElement('input')
  i.type = 'file'; i.multiple = true
  i.onchange = async () => { for (const f of i.files) { const b = await did(() => bringFile(f)); if (b) S.files.push(b) } paint() }
  i.click()
}
async function go(form) {
  const t = form.querySelector('textarea'), text = t.value.trim(), r = roomOf(S.at)
  if (S.sending || (!text && !S.files.length)) return
  S.sending = true; paint()
  const sent = await send(r.id, { text, ...(S.files.length ? { files: S.files.map((f) => f.id) } : {}), ...(S.about ? { about: S.about } : {}) })
  S.sending = false
  if (sent) { t.value = ''; S.files = []; S.about = '' }
  paint(); t.focus()
}

let root = null, drawn = 0
function now() {
  if (!root || root.hidden) return
  const l = root.querySelector('.ldl'), low = !l || l.scrollHeight - l.scrollTop - l.clientHeight < 60, at = root.dataset.at
  root.className = `ldg${S.open ? ' op' : ''}`
  draw(root, html`<div class="ldh" role="group" aria-label="Talk to">${heads()}</div><section class="ldp" aria-label="Talk" ?inert=${!S.open}>${S.open ? panel() : ''}</section>`)
  root.classList.toggle('ls', S.open && S.list)
  root.dataset.at = S.at ?? ''
  const k = root.querySelector('.ldl')
  if (k && (low || at !== root.dataset.at)) k.scrollTop = k.scrollHeight
}
const paint = () => { if (!drawn) drawn = requestAnimationFrame(() => { drawn = 0; now() }) }
const typing = () => setTimeout(() => root.querySelector(S.list ? '.lde input' : '#ldq')?.focus({ preventScroll: true }), 60)
function openList() { S.last = document.activeElement; S.open = S.list = true; S.find = ''; watch(null); paint(); typing() }
function openHead(i, about = '') {
  const r = roomOf(i)
  if (!r) return
  if (!S.open) S.last = document.activeElement
  S.open = true; S.list = false; S.at = String(i); S.about = about; S.recent = [S.at, ...S.recent.filter((x) => x !== S.at)].slice(0, 5); if (S.closed.get(S.at) === 'shut') S.closed.delete(S.at)
  keep(); watch(r.id); paint(); typing()
}
function shut(back = true) {
  if (!S.open) return
  const at = S.at
  S.open = false; watch(null); paint()
  if (back) setTimeout(() => (S.last?.isConnected && S.last !== document.body ? S.last : root.querySelector(`.ldf[data-id="${CSS.escape(at ?? '')}"]`) ?? root.querySelector('.ldf'))?.focus({ preventScroll: true }), 60)
}
/** Opens the chat with this creature, or in this room: talkTo({ creature: 2, about: 'the tide clock' }). */
export async function talkTo({ creature: c, room, about = '' } = {}) {
  if (!chat.loaded) await startChat()
  const r = room !== undefined ? roomOf(room) : c !== undefined ? roomWith(c) : null
  if (isPhone() || root.hidden) { location.hash = href('talk', r ? { sub: r.id } : {}); return }
  if (r) openHead(id_(r), about.slice(0, 60)); else openList()
}
/** The page Talk is the same chat, large: the heads make room for it. */
export const showEdge = (on) => { if (!root) return; const hide = !on || isPhone(); if (hide && S.open) shut(false); root.hidden = hide; if (!hide) paint() }

export function initEdge(at) {
  root = at
  menuFor('head', (e) => { const i = e.dataset.id, r = roomOf(i); return r && { title: roomName(r), items: [{ icon: 'talk', text: 'Write', key: 'w', do: () => openHead(i) }, ...(r.kind === 'one' ? [{ icon: 'next', text: `Go to ${roomName(r)}`, key: 'g', do: () => { location.hash = href('home', { c: r.creature }) } }] : []), { icon: 'pin', text: S.pinned.has(i) ? 'Let it go from the edge' : 'Keep it at the edge', key: 'k', do: () => pin(i) }, '-', { icon: 'close', text: 'Close it', key: 'c', do: () => close(i) }, { icon: 'bell', text: 'Keep it away', do: () => close(i, 'away') }] } })
  onChat(paint); onHouse(paint)
  document.addEventListener('keydown', (e) => {
    if (S.open && e.key === 'Escape' && root.contains(e.target)) { e.preventDefault(); shut() }
    if (e.altKey && e.code === 'Space' && !root.hidden) { e.preventDefault(); if (S.open) shut(); else { const c = byId(house.chosen) ?? living()[0]; void talkTo(c ? { creature: c.id } : {}) } }
    if (e.altKey && e.code === 'KeyF' && !root.hidden) { e.preventDefault(); openList() }
    if (e.altKey && e.code === 'KeyN' && !root.hidden) { const r = all().find((x) => news(x)); e.preventDefault(); if (r) openHead(id_(r)); else say('Nobody wrote to you since.') }
  })
  paint()
}
