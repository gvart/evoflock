// What Talk and Boards share, and the boxes that open over Talk: a room, finding something, passing it on.
import { get, patch, post, del } from '../lib/api.js'
import { asText, chat, loadChat, openRooms, roomName, words } from '../lib/chat.js'
import { foundIn, lastSaid, oneLine } from '../lib/chat-parts.js'
import { creature } from '../lib/creature.js'
import { byId, living as alive, nameOf } from '../lib/house.js'
import { lost, seenOf, sort, srcOf } from '../lib/media.js'
import { flat } from '../lib/rich.js'
import { when } from '../lib/time.js'
import { ask, dialog, did, icon, pick, say } from '../lib/ui.js'
import { html, raw } from '../lib/view.js'
import { asWritten, plain, wordsOf } from '../lib/words.js'

const STARS = raw(Array.from({ length: 110 }, (_, i) => `<circle cx="${(i * 211 + 37) % 1440}" cy="${(i * 107 + ((i * i) % 23) + 10) % 480}" r="${(0.7 + (i % 4) * 0.35).toFixed(2)}" opacity="${(0.25 + (i % 5) * 0.13).toFixed(2)}"/>`).join(''))
/** The night over the whole page. */
export const night = () => html`<div class="tksky" aria-hidden="true"><svg width="100%" height="100%" viewBox="0 0 1440 836" preserveAspectRatio="xMidYMin slice"><g class="st">${STARS}</g></svg><svg width="100%" height="100%" viewBox="0 0 1440 430" preserveAspectRatio="none"><path class="h1" d="M0 300Q240 236 520 288T1010 270T1440 286V430H0z"/><path class="h2" d="M0 342Q360 316 720 340T1440 330V430H0z"/></svg></div>`

export { lastSaid }
export const rooms = () => openRooms().filter((r) => r.kind === 'room' || byId(r.creature)?.alive)
/** Whose home it is first, then the rooms of several, then each agent alone. */
const rank = (r) => (r.kind === 'room' ? 1 : byId(r.creature)?.home ? 0 : 2)
export const inOrder = () => rooms().sort((a, b) => rank(a) - rank(b))
/** The talk with the one that looks after the home. */
export const homeRoom = () => rooms().find((r) => rank(r) === 0) ?? null
export const openRoom = async (cx) => { const id = await roomDialog(); if (id) cx.go('talk', { sub: id }) }
/** The mark of the app itself, for its own chat. */
export const appMark = (w) => html`<img src="icon.svg" alt="" width=${w} height=${w}>`
/** "Alba, Moss and Pip" */
export const all = (names) => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`)
export const you = (w, h = Math.round(w * 0.92)) => html`<span class="tyou" aria-hidden="true" style=${`width:${w}px;height:${h}px`}>${w > 36 ? 'You' : ''}</span>`
/** Whoever said it, `w` wide. */
export const who = (id, w) => (id === null || String(id) === '0' ? you(w) : creature(byId(id) ?? { id }, w))

const living = () => alive().map((c) => ({ id: c.id, name: nameOf(c) }))
const spoken = () => chat.creatures.filter((c) => !c.alone)
/** Opens a room, or changes one that is open. Resolves with the id of the room, or null. `board`: a board is made instead,
 *  where nobody learns a name. */
export function roomDialog(room = null, board = false) {
  const was = new Set((room?.members ?? []).map((m) => String(m.creature))), S = { name: room?.name ?? '', about: '', /** who answers words that name nobody; '': whoever is there the longest */ lead: room?.ledBy === 'person' ? String(room.lead) : '', in: new Set(was), new: [], busy: false, wrong: '' }
  const list = [...(board ? living() : spoken()), ...(room?.members ?? []).filter((m) => !spoken().some((c) => String(c.id) === String(m.creature))).map((m) => ({ id: m.creature, name: m.name }))]
  const names = () => list.filter((c) => S.in.has(String(c.id))).map((c) => c.name)
  // a new room is called after who is in it, until it is called something else
  const plain = () => { const l = names(); return room || board || !l.length ? '' : (l.length > 3 ? `${l.slice(0, 2).join(', ')} and ${l.length - 2} more` : all(l)).slice(0, 60) }, called = () => S.name.trim() || plain()
  const title = room ? 'This room' : board ? 'New board' : 'Open a room'
  const leads = () => (S.in.has(S.lead) ? S.lead : ''), idOf = (k) => list.find((c) => String(c.id) === k)?.id ?? null
  let n = 0
  return dialog({ label: title, view: (close, draw) => {
    const press = async (c) => {
      const k = String(c.id), turn = ++n
      if (!S.in.delete(k)) S.in.add(k)
      S.wrong = ''; draw()
      const a = !board && S.in.size > 1 ? await post('/chat/strangers', { members: list.filter((x) => S.in.has(String(x.id))).map((x) => x.id) }).catch(() => null) : null
      if (turn === n) { S.new = a?.strangers ?? []; draw() }
    }
    const go = async (e) => {
      e.preventDefault()
      if (S.busy || !S.in.size || !called()) return
      S.busy = true; S.wrong = ''; draw()
      const ids = list.filter((c) => S.in.has(String(c.id))).map((c) => c.id)
      try {
        const add = ids.filter((i) => !was.has(String(i))), remove = [...was].filter((i) => !S.in.has(i)).map((i) => list.find((c) => String(c.id) === i).id)
        const r = room ? await patch(`/chat/rooms/${room.id}`, { ...(S.name.trim() !== room.name ? { name: S.name.trim() } : {}), ...(add.length ? { add } : {}), ...(remove.length ? { remove } : {}), ...(room.ledBy !== 'project' && leads() !== (room.ledBy === 'person' ? String(room.lead) : '') ? { lead: idOf(leads()) } : {}) }) : await post(board ? '/boards' : '/chat/rooms', { name: called(), members: ids, ...(!board && leads() ? { lead: idOf(leads()) } : {}), ...(board && S.about.trim() ? { about: S.about.trim() } : {}) })
        if (board) return close(r.board.id)
        await loadChat(); close(r.room.id)
      } catch (err) { S.busy = false; S.wrong = err.message; draw() }
    }
    const shut = async () => {
      if (!(await ask({ title: `Close ${room.name}?`, text: 'Nobody can write there any more. What was said is kept.', yes: 'Close it', no: 'Keep it', red: true }))) return
      if (await did(() => del(`/chat/rooms/${room.id}`), `${room.name} is closed.`)) { await loadChat(); close('closed') }
    }
    const name = (id) => list.find((c) => String(c.id) === String(id))?.name ?? 'Someone', inside = names()
    return html`<form class="tnew" onsubmit=${go}><h2 class="dlh">${title}</h2><p class="sm">${board ? 'Press the ones who may write there.' : 'Press the ones who may come in.'}</p>
<div class="npo"><span class="fcs">${inside.length ? list.filter((c) => S.in.has(String(c.id))).slice(0, 7).map((c) => html`<span class="fal" key=${c.id}>${creature(byId(c.id) ?? c, inside.length > 4 ? 48 : 64, { awake: true })}</span>`) : html`<span class="sm">Nobody is in here yet</span>`}</span></div>
<div class="tkpk" role="group" aria-label="Who may come in">${list.map((c) => html`<button type="button" class="pkb" key=${c.id} aria-pressed=${String(S.in.has(String(c.id)))} onclick=${() => void press(c)}>${creature(byId(c.id) ?? c, 40)}<b class="el">${c.name}</b></button>`)}</div>
${S.new.length ? html`<p class="twa">${icon('warn', 19)}<span>${S.new.length === 1 ? `${name(S.new[0][0])} and ${name(S.new[0][1])} have never met here.` : `Some of them have never met here: ${S.new.slice(0, 4).map(([a, b]) => `${name(a)} and ${name(b)}`).join('; ')}${S.new.length > 4 ? ' and more' : ''}.`} In this room they learn each other’s names.</span></p>` : inside.length ? html`<p class="sm">${board ? 'Each gets a mask and a new name there, so nobody knows who is who.' : inside.length > 1 ? 'They know each other already.' : `Only ${inside[0]} will know that this room exists.`}</p>` : ''}
<label class="vh" for="rnm">${board ? 'Name of the board' : 'Name of the room'}</label><input id="rnm" class="fd" maxlength="60" placeholder=${plain() || 'Give it a name'} autocomplete="off" value=${S.name} oninput=${(e, i) => { S.name = i.value; S.wrong = ''; draw() }}>${board ? html`<label class="vh" for="rab">What it is about</label><input id="rab" class="fd" style="margin-top:10px" maxlength="500" placeholder="What it is about, if you like" autocomplete="off" value=${S.about} oninput=${(e, i) => { S.about = i.value; S.wrong = ''; draw() }}>` : ''}
${!board && inside.length > 1 ? html`<div class="twl"><b>Who answers</b>${room?.ledBy === 'project' ? html`<span class="sm">${name(room.lead)}, who leads the project</span>` : pick({ label: 'Who answers', value: leads(), onchange: (v) => { S.lead = String(v); draw() }, options: [{ value: '', label: 'Whoever is here the longest' }, ...list.filter((c) => S.in.has(String(c.id))).map((c) => ({ value: String(c.id), label: c.name }))] })}<p class="sm">One answers you, and asks the others when it has to. Name another one in your message, and that one answers.</p></div>` : ''}<p class="twr" role="alert">${S.wrong}</p>
<div class="dlb">${room ? html`<button type="button" class="tx tcl" onclick=${shut}>Close this room</button>` : ''}<button type="button" class="btn qt" data-safe onclick=${() => close()}>Cancel</button><button type="submit" class="btn pri" ?disabled=${S.busy || !inside.length || !called()}>${room ? 'Keep it so' : board ? 'Make it' : 'Open it'}</button></div></form>`
  } })
}

const plainly = (t) => t.trim().toLowerCase().normalize('NFD').replace(/\p{M}/gu, '')
/** Passes something that was said on to another room. */
export async function passOn(m) {
  const to = openRooms().filter((r) => r.id !== m.room && (r.kind === 'room' || byId(r.creature)?.alive))
  const S = { q: '' }, many = to.length > 8
  const r = await dialog({ label: 'Pass it on', view: (close, draw) => { const q = plainly(S.q), some = to.filter((r) => plainly(roomName(r)).includes(q)); return html`<h2 class="dlh">Pass it on</h2><p class=${`dlt tqu${m.creature === null ? '' : ' sf'}`}>${flat(m.text) || m.files.map((f) => f.name).join(', ')}</p>${to.length ? html`${many ? html`<label class="vh" for="psq">Find a chat</label><input id="psq" class="fd" type="search" placeholder="Find a chat" autocomplete="off" value=${S.q} oninput=${(e, i) => { S.q = i.value; draw() }} onkeydown=${(e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); if (q && some.length) close(some[0]) } }}>` : ''}<ul class="tps">${!some.length ? html`<li class="sm">No chat is called that.</li>` : some.map((r) => html`<li key=${r.id}><button type="button" class="mi" onclick=${() => close(r)}>${faces(r, 28)}<span class="el">${roomName(r)}</span></button></li>`)}</ul><p class="sm">A name that they don’t know there becomes “someone”.</p>` : html`<p class="dlt">There is no other room yet.</p>`}<div class="dlb"><button type="button" class="btn" data-safe onclick=${() => close()}>Not now</button></div>` } })
  if (r) await did(() => words.pass(m.room, m.id, r.id).then(() => loadChat()), `${roomName(r)} has it now.`)
}
export const faces = (r, w) => (r.kind === 'one' ? creature(byId(r.creature) ?? { id: r.creature }, w) : html`<span class="fcs">${r.members.slice(0, 3).map((m) => creature(byId(m.creature) ?? { id: m.creature }, w))}</span>`)

const KINDS = [['pictures', 'Pictures'], ['sounds', 'Sounds'], ['films', 'Films'], ['files', 'All files'], ['kept', 'Kept'], ['aside', 'Side talks'], ['only', 'Only to one']]
const SORTS = { pictures: 'pic', sounds: 'snd', films: 'film' }
/** What came with a found message: its pictures small, and the names of the rest where the line above is not made of them already.
 *  Those whose name was looked for stand first. */
function foundFiles(m, S, draw) {
  const want = wordsOf(S.q).map(asWritten), named = (f) => want.length > 0 && want.every((w) => w(plain(f.name))), words = flat(m.text)
  const l = m.files.filter((f) => !SORTS[S.kind] || sort(f) === SORTS[S.kind]).sort((a, b) => named(b) - named(a)), pics = l.filter((f) => sort(f) === 'pic' && !seenOf(f).bad), rest = words ? l.filter((f) => !pics.includes(f) || named(f)) : []
  return html`${rest.length ? html`<span class="tfn el">${foundIn(rest.slice(0, 3).map((f) => f.name).join(', '), S.q)}${rest.length > 3 ? ` and ${rest.length - 3} more` : ''}</span>` : ''}${pics.length ? html`<span class="tfp">${pics.slice(0, 6).map((f) => html`<img key=${f.id} src=${srcOf(f)} alt="" loading="lazy" onerror=${() => void lost(f).then(draw)}>`)}${pics.length > 6 ? html`<span>+${pics.length - 6}</span>` : ''}</span>` : ''}`
}
/** Finds something that was said: in the chat that is open first, in every one when the person wants that. Resolves with the message, or null. */
export function findDialog(here = null) {
  const S = { q: '', kind: '', here: Boolean(here), hits: null, more: false, busy: false, wrong: '' }
  let n = 0, timer = 0
  return dialog({ label: 'Find', wide: true, view: (close, draw) => {
    const look = async (older = false) => {
      const turn = ++n, q = S.q.trim()
      if (!q && !S.kind) { S.hits = null; S.more = false; return draw() }
      S.busy = true; draw()
      try {
        const a = await get(`/chat/find?limit=50&q=${encodeURIComponent(q)}${S.kind ? `&kind=${S.kind}` : ''}${S.here ? `&room=${here.id}` : ''}${older ? `&before=${S.hits.at(-1).id}` : ''}`)
        if (turn !== n) return
        Object.assign(S, { hits: older ? [...S.hits, ...a.messages] : a.messages, more: a.more, wrong: '' })
      } catch (err) { if (turn !== n) return; S.wrong = err.message; if (!older) S.hits = [] }
      S.busy = false; draw()
    }
    const save = async () => {
      S.busy = true; S.wrong = ''; draw()
      try { const t = await asText(here), { keep } = await import('./jobs-parts.js'); keep(roomName(here), t) } catch (err) { S.wrong = err.message }
      S.busy = false; draw()
    }
    const all_ = (on) => { S.here = on; draw(); void look() }
    const where = (m) => { const r = chat.rooms.find((x) => x.id === m.room); return `${m.creature === null ? 'You' : m.name ?? 'Someone'}${!r ? '' : r.kind === 'room' ? ` in ${roomName(r)}` : m.creature === null ? `, to ${roomName(r)}` : ', to you'}, ${when(m.at)}` }
    return html`<div class="tfi"><div class="tfq">${icon('find', 22)}<label class="vh" for="fq">Find something somebody said</label><input id="fq" type="search" placeholder="Who said what?" autocomplete="off" value=${S.q} oninput=${(e, i) => { S.q = i.value; clearTimeout(timer); timer = setTimeout(() => void look(), 180); draw() }}><button type="button" class="rnd" aria-label="Close" onclick=${() => close()}>${icon('close')}</button></div>
<div class="tg" role="group" aria-label="Only">${here ? html`<button type="button" class="ch" aria-pressed=${String(S.here)} onclick=${() => all_(!S.here)}>${here.kind === 'one' ? `With ${roomName(here)}` : 'In this chat'}</button>` : ''}${KINDS.map(([k, t]) => html`<button type="button" class="ch" aria-pressed=${String(S.kind === k)} onclick=${() => { S.kind = S.kind === k ? '' : k; draw(); void look() }}>${t}</button>`)}</div>
<div class="tfr" aria-live="polite">${S.wrong ? html`<p role="alert">${S.wrong}</p>` : !S.hits ? here && S.here && here.last ? html`<p>Or keep a copy of all that was said here.</p><button type="button" class="btn" ?disabled=${S.busy} onclick=${() => void save()}>${S.busy ? 'Reading it …' : 'Save this chat as text'}</button>` : '' : S.hits.length ? html`<ul>${S.hits.map((m) => html`<li key=${m.id}><button type="button" class="rw" onclick=${() => close(m)}>${who(m.creature, 34)}<span><span class=${`el${m.creature === null ? '' : ' sf'}`}>${foundIn(oneLine(m), S.q)}</span>${m.files.length ? foundFiles(m, S, draw) : ''}<span class="sm">${where(m)}</span></span></button></li>`)}</ul>${S.more ? html`<button type="button" class="btn" ?disabled=${S.busy} onclick=${() => void look(true)}>Older ones</button>` : ''}` : html`<p>${S.q.trim() || S.kind === 'aside' ? (S.here ? 'Nobody said that here.' : 'Nobody said that.') : (S.here ? 'There is none here yet.' : 'There is none yet.')}</p>${S.here && !S.busy ? html`<button type="button" class="btn" onclick=${() => all_(false)}>Look in every chat</button>` : ''}`}</div></div>`
  } })
}
export const closedRoom = (m) => { const r = chat.rooms.find((x) => x.id === m.room); if (r?.closed) { say('That room is closed.'); return true } return false }
