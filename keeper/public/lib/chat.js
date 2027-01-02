// The one chat of the app. The heads at the edge, the page Talk and every "Write to ..." show these same rooms and words.
import { Failed, get, post, patch, del, put } from './api.js'
import { nameOf, byId, house, refresh } from './house.js'
import { agentTalks } from './features.js'
import { ask, say as tell } from './ui.js'
import { clock, dayKey } from './time.js'

export const chat = {
  /** GET /api/chat: each with unread and last. kind 'one': you and one creature; 'room': more */ rooms: [], creatures: [], known: [],
  loaded: false, /** room id -> its words, oldest first */ words: new Map(), /** room id -> there are older ones that were not asked for */ more: new Map(),
  /** GET /api/commands */ commands: [], /** "Write to …" was pressed: the page Talk begins in the box */ write: null,
}
const listeners = new Set()
export const onChat = (fn) => { listeners.add(fn); return () => listeners.delete(fn) }
/** Draws every place that shows the chat again. */
export const changed = () => { for (const fn of listeners) fn(chat) }

export const roomOf = (id) => chat.rooms.find((r) => String(r.id) === String(id)) ?? null
/** The room of you and this creature alone. */
export const roomWith = (creature) => chat.rooms.find((r) => r.kind === 'one' && !r.closed && String(r.creature) === String(creature)) ?? null
export const roomName = (r) => (r.kind === 'one' ? nameOf(byId(r.creature)) || chat.creatures.find((c) => String(c.id) === String(r.creature))?.name || 'Someone' : r.name ?? 'A room')
/** The open rooms. A copy in a test or an experiment is nobody to talk to, and a talk between agents is there only when the
 *  person wants to see those; a link to it opens it all the same. */
export const openRooms = () => chat.rooms.filter((r) => !r.closed && (!r.among || agentTalks()) && !(r.kind === 'one' && house.copies.some((c) => String(c.id) === String(r.creature))))
export const unread = () => openRooms().reduce((n, r) => n + (r.unread ?? 0), 0)

let busy = null
export function loadChat() {
  return (busy ??= get('/chat').then((c) => { Object.assign(chat, { rooms: c.rooms, creatures: c.creatures, known: c.known ?? [], loaded: true }); changed() }, () => {}).finally(() => { busy = null }))
}
const SOME = 60
/** room id -> which question for its newest words was answered last: an answer that was overtaken by a later one is old */
const heard = new Map()
let asks = 0
/** All that was said in a room, as a text to keep: who, when, and the words as they were written. Files are named. */
export async function asText(room) {
  const all = []
  for (;;) {
    const { messages } = await get(`/chat/rooms/${room.id}/messages?limit=200${all.length ? `&before=${all[0].id}` : ''}`)
    if (!messages.length) break
    all.unshift(...messages);
  }
  let day = ''
  const lines = all.filter((m) => m.kind === 'said' && !m.gone).map((m) => {
    const d = dayKey(m.at), head = d === day ? '' : `## ${d}\n\n`; day = d
    return `${head}**${m.creature === null ? 'You' : m.name ?? 'Someone'}**, ${clock(m.at)}${m.aside ? ', aside' : ''}\n\n${[m.text.trim(), ...m.files.map((f) => `(File: ${f.name})`)].filter(Boolean).join('\n\n')}\n`
  })
  return `# ${roomName(room)}\n\n${lines.join('\n')}`
}
/** The newest words of a room; `older` adds those before. Resolves true when there are more before. */
export async function loadWords(id, { older = false } = {}) {
  const first = chat.words.get(id)?.[0]?.id, turn = ++asks
  const { messages } = await get(`/chat/rooms/${id}/messages?limit=${SOME}${older && first ? `&before=${first}` : ''}`)
  if (!older) { if (turn < (heard.get(id) ?? 0)) return messages.length === SOME; heard.set(id, turn) }
  // the newest come again whole, as one may have been edited, taken back or given a face
  let have = chat.words.get(id) ?? []
  // it was left and made shorter meanwhile: these would stand there with a gap after them
  if (older && have[0]?.id !== first) return true
  const from = messages[0]?.id ?? Infinity
  // so many came since that some between are missing: begin again from the newest, and the others are asked for as older ones
  if (!older && messages.length === SOME && have.length && have.at(-1).id < from) have = []
  if (older || !have.length) chat.more.set(id, messages.length === SOME)
  chat.words.set(id, older ? [...messages.filter((m) => m.id < (have[0]?.id ?? Infinity)), ...have] : [...have.filter((m) => m.id < from), ...messages])
  changed()
  return messages.length === SOME
}
/** Of a chat that was scrolled far back and is left now only the newest stay: a thousand messages would be drawn at once when it is
 *  opened the next time. What is new stays whole, and so does a chat with an answer begun to something far back. */
export function lighten(id) {
  const l = chat.words.get(id), most = Math.max(SOME * 2, (roomOf(id)?.unread ?? 0) + SOME), d = drafts.get(String(id)), to = d?.answers ?? d?.edit
  if (!l || l.length <= most + SOME || (to && !l.slice(-most).some((m) => m.id === to))) return
  chat.words.set(id, l.slice(-most)); chat.more.set(id, true)
}
export async function sawRoom(id) {
  const r = roomOf(id), last = (chat.words.get(id) ?? []).at(-1)
  if (!r || !last || !r.unread || marked === id) return
  r.unread = 0; changed()
  await post(`/chat/rooms/${id}/read`, { message: last.id }).catch(() => {})
}
/** The room that was marked as new again and is still open: it counts as read when it is opened the next time. */
let marked = null
export async function newFrom(m) {
  await post(`/chat/rooms/${m.room}/again`, { message: m.id }); marked = m.room
  const r = roomOf(m.room); if (r) { r.unread = (chat.words.get(m.room) ?? []).filter((x) => x.id >= m.id && x.kind === 'said' && x.creature !== null).length; changed() }
}
/** draft: {text, files: [file ids], about, answers, aside, ask, only}. Resolves what the server said, or null when it was not sent. */
export async function send(id, draft) {
  let said; const last = (chat.words.get(id) ?? []).at(-1)?.id ?? Infinity
  try { said = await post(`/chat/rooms/${id}/messages`, draft) } catch (err) {
    // no answer is not the same as not said: it may have arrived before the line broke
    if (!err.status || [502, 503, 504].includes(err.status)) {
      await again(id)
      const mine = (chat.words.get(id) ?? []).find((m) => m.id > last && m.creature === null && m.kind === 'said' && m.text === draft.text && m.files.length === (draft.files?.length ?? 0))
      if (mine) { void loadChat(); return { ok: true, id: mine.id } }
    }
    if (needsNames(err)) return (await mayName(err)) ? send(id, { ...draft, namesOk: true }) : null
    if (err.status !== 401) tell(err.message, { bad: true })
    return null
  }
  await again(id); void loadChat()
  return said
}
/** What a room has now, after something was done there. That it can't be read at this moment doesn't undo what was done: the words
 *  come with the next news, and nobody is told to send them a second time. */
const again = (room) => loadWords(room).catch(() => {})
/** Somebody there would hear a name they don't know. */
const needsNames = (err) => err instanceof Failed && err.body?.needs === 'names'
const mayName = (err) => { const n = err.body.names.join(' and '); return ask({ title: `Say ${n} in there?`, text: `Somebody in this room doesn’t know ${n} yet. After this they do.`, yes: 'Send it', no: 'Change it' }) }
/** Brings a file of the person's; resolves {id, name, ...} for a draft's `files`. `on.part(0 to 1)` hears how far it is, and
 *  `on.stop()` is put there to end it. */
export function bringFile(file, on = {}) {
  return new Promise((done, no) => {
    const x = new XMLHttpRequest(), gone = () => no(new Failed('The file could not be brought.', 0))
    x.open('POST', `/api/chat/files?name=${encodeURIComponent(file.name)}`); x.setRequestHeader('content-type', 'application/octet-stream')
    x.upload.onprogress = (e) => { if (e.lengthComputable) on.part?.(e.loaded / e.total) }
    x.onload = () => { let a = null; try { a = JSON.parse(x.responseText) } catch { /* no answer of ours */ } if (x.status >= 200 && x.status < 300 && a?.ok) done(a.file); else no(new Failed(a?.error ?? 'The file could not be brought.', x.status, a)) }
    x.onerror = gone; x.onabort = () => no(Object.assign(new Failed('', 0), { stopped: true }))
    on.stop = () => x.abort()
    x.send(file)
  })
}
export const fileUrl = (id) => `/api/chat/files/${id}`
/** What is in a small file that was sent, read as JSON; null: it is none. Tried a few times, because the house may be far away or
 *  busy; undefined: it could not be read. */
export async function jsonIn(id, waits = [1500, 6000, 20_000]) {
  for (let n = 0; ; n++) {
    let text
    try { const r = await fetch(fileUrl(id)); if (!r.ok) throw new Error(); text = await r.text() } catch { if (n >= waits.length) return undefined; await new Promise((done) => setTimeout(done, waits[n])); continue }
    try { return JSON.parse(text) } catch { return null }
  }
}
const word = (fn) => async (room, id, ...a) => { await fn(id, ...a); await again(room) }
/** What can be done with something that was said: words.pin(room, message, true) */
export const words = {
  edit: word((id, text, namesOk) => patch(`/chat/messages/${id}`, { text, ...(namesOk ? { namesOk } : {}) })), takeBack: word((id) => del(`/chat/messages/${id}`)), bringBack: word((id) => post(`/chat/messages/${id}/undo`)),
  pin: word((id, on) => (on ? put : del)(`/chat/messages/${id}/pin`)), face: word((id, face, on) => (on ? put(`/chat/messages/${id}/face`, { face }) : del(`/chat/messages/${id}/face?face=${encodeURIComponent(face)}`))),
  answer: word((id, n) => (n === null ? del(`/chat/messages/${id}/answer`) : put(`/chat/messages/${id}/answer`, { answer: n }))), pass: word((id, to) => post(`/chat/messages/${id}/pass`, { room: to })),
}

// ---- what is being written: one draft for each room, the same in the small chat and on the page Talk
/** What one writes, without what is on its way. */
const writing = () => ({ text: '', files: [], about: '', /** the message it answers */ answers: null, /** in a room of more: the only one who gets it */ only: null, /** the message of yours it says better */ edit: null, /** what was being written before that, and comes back after it */ before: null })
const drafts = new Map(), nothing = () => ({ ...writing(), /** while something goes out: a promise of its end */ sending: null, /** what goes out right now, once that takes a moment: {text, files} */ out: null, /** files on their way */ coming: 0, /** it goes out when they are there: {done} */ soon: null, /** of each: {name, part, stop} */ going: [], /** the ones that did not come, to be tried again: the files themselves */ failed: [] })
// a draft outlives a reload, its files too: the home has them already, and keeps one in no message for a day
const KEPT = 'drafts', store = () => { try { return JSON.parse(localStorage.getItem(KEPT) ?? '{}') } catch { return {} } }
const KEPT_FILES = 'draft-files', A_WHILE = 20 * 3600_000, brought = () => { try { return JSON.parse(localStorage.getItem(KEPT_FILES) ?? '{}') } catch { return {} } }
export const draftOf = (room) => { let d = drafts.get(String(room)); if (!d) { const l = brought()[room]; drafts.set(String(room), d = { ...nothing(), text: store()[room] ?? '', files: Array.isArray(l) ? l.filter((f) => f?.id && f.at > Date.now() - A_WHILE) : [] }) } return d }
/** What was written in a chat and not sent, for the lists that lead to it; '' when there is nothing. */
export const unsent = (room) => { if (room === null || room === undefined) return ''; const d = draftOf(room), by = d.edit ? d.before ?? writing() : d; return by.text.trim().replace(/\s+/g, ' ').slice(0, 120) || by.files[0]?.name || '' }
export function keepDrafts() {
  const all = store(), files = brought()
  for (const [room, d] of drafts) { const text = d.edit ? d.before?.text ?? '' : d.text; if (text.trim()) all[room] = text; else delete all[room]; const l = [...d.before?.files ?? [], ...d.files].filter((f) => f.at); if (l.length) files[room] = l; else delete files[room] }
  try { localStorage.setItem(KEPT, JSON.stringify(all)); localStorage.setItem(KEPT_FILES, JSON.stringify(files)) } catch { /* private window */ }
}
// another window of the same app: what is written or sent there is so here too, unless one wrote something else here meanwhile
addEventListener('storage', (e) => {
  if (e.key !== KEPT && e.key !== KEPT_FILES) return
  const read = (v) => { try { return JSON.parse(v ?? '{}') ?? {} } catch { return {} } }, was = read(e.oldValue), now = read(e.newValue), ids = (l) => (Array.isArray(l) ? l : []).map((f) => f.id).join()
  let some = false
  for (const [room, d] of drafts) {
    const by = d.edit ? d.before : d; if (!by || d.sending) continue
    if (e.key === KEPT) { if ((was[room] ?? '') !== (now[room] ?? '') && by.text === (was[room] ?? '')) { by.text = now[room] ?? ''; some = true } } else if (ids(was[room]) !== ids(now[room]) && ids(by.files) === ids(was[room])) { by.files = now[room] ?? []; some = true }
  }
  if (some) changed()
})
/** What went out last in a room without a word that it arrived. Sent again, the same words carry the same key, and the home says them once. */
const KEPT_KEYS = 'draft-keys', AN_HOUR = 3600_000
const keysNow = () => { try { return JSON.parse(localStorage.getItem(KEPT_KEYS) ?? '{}') } catch { return {} } }
const keepKeys = (v) => { try { localStorage.setItem(KEPT_KEYS, JSON.stringify(v)) } catch { /* private window */ } }
const sentKeys = new Map()
function keyFor(room, text, files) {
  const what = JSON.stringify([text, files.map((f) => f.id)]), had = sentKeys.get(String(room)) ?? keysNow()[room]
  if (had?.what === what && had.at > Date.now() - AN_HOUR) return had.key
  const k = { what, key: Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, '0')).join(''), at: Date.now() }
  sentKeys.set(String(room), k); keepKeys({ ...keysNow(), [room]: k })
  return k.key
}
function keyDone(room) { sentKeys.delete(String(room)); const { [room]: _, ...others } = keysNow(); keepKeys(others) }
let keeping = 0
/** Not by itself any more: it is written on, or a file did not come. */
const unsoon = (d) => { const s = d.soon; d.soon = null; s?.done(false) }
/** Called at every letter. */
export const typed = (room, text) => { const d = draftOf(room); d.text = text; unsoon(d); clearTimeout(keeping); keeping = setTimeout(keepDrafts, 400) }
/** A message of yours is said better. What you were writing waits meanwhile. */
export function editIn(m) {
  const d = draftOf(m.room), { text, files, about, answers, only } = d
  Object.assign(d, { ...writing(), before: d.edit ? d.before : { text, files, about, answers, only }, edit: m.id, text: m.text })
}
/** No better words after all, or they are said: what was being written is there again. */
export function endEdit(room) { const d = draftOf(room); if (d.edit) Object.assign(d, writing(), d.before, { files: [...d.before?.files ?? [], ...d.files] }); keepDrafts() }
/** The next words answer this. What was between you and one alone stays so, until you say otherwise. */
export function answerTo(m) { endEdit(m.room); Object.assign(draftOf(m.room), { answers: m.id, only: m.only?.creature ?? null }) }
export const MOST_FILES = 20
/** What was dropped or pasted, without the folders: a browser gives those no content. */
export function filesFrom(data) {
  const folders = [...data.items ?? []].map((i) => i.webkitGetAsEntry?.()).filter((e) => e?.isDirectory).map((e) => e.name), left = [...folders]
  const l = [...data.files].filter((f) => { const i = left.indexOf(f.name); if (i < 0) return true; left.splice(i, 1); return false })
  if (folders.length) tell(`“${folders[0]}” is a folder. Drop the files that are in it, or make a zip of it.`, { bad: true })
  return l
}
/** What did not come, once more. */
export function bringAgain(room) { const d = draftOf(room), l = d.failed; d.failed = []; return bringFiles(room, l) }
/** Nothing comes along after all. */
export function takeAllOut(room) { const d = draftOf(room); d.files = []; d.failed = []; for (const f of [...d.going]) f.drop?.(); keepDrafts(); changed() }
/** `keep`: a file that did not come stays in the box, to be tried again. */
export async function bringFiles(room, list, keep = true) {
  const d = draftOf(room), all = [...list], free = Math.max(0, MOST_FILES - d.files.length - d.coming), few = all.slice(0, free).map((file) => ({ file, name: file.name, part: 0 }))
  if (few.length < all.length) tell(all.length - few.length === 1 ? `${MOST_FILES} files go with one message. ${all.at(-1).name} stayed out.` : `${MOST_FILES} files go with one message. The last ${all.length - few.length} stayed out, from ${all[few.length].name} on.`)
  d.coming += few.length; d.going.push(...few); changed()
  // the newest is the one to see, where not all have room
  requestAnimationFrame(() => { for (const u of document.querySelectorAll('.tyr')) u.scrollLeft = u.scrollWidth })
  const gone = (f) => { d.going = d.going.filter((x) => x !== f); d.coming--; changed() }
  let shown = 0, failed = false
  for (const f of few) {
    // taken out before its turn came
    f.drop = () => { f.off = true; f.stop?.() }
    f.on = { part: (n) => { f.part = n; if (Date.now() - shown > 100) { shown = Date.now(); changed() } } }
  }
  for (const f of few) {
    if (f.off) { gone(f); continue }
    try {
      if (!f.file.size) throw new Failed(`${f.name} is empty.`, 400)
      if (f.file.size > 1024 ** 3) throw new Failed(`${f.name} is larger than 1 GB.`, 413)
      const p = bringFile(f.file, f.on); f.stop = f.on.stop
      const got = await p
      if (!f.off) { d.files.push({ ...got, at: Date.now(), ...(f.file.head ? { head: f.file.head } : {}) }); keepDrafts() }
    } catch (err) { if (!err.stopped) failed = true; if (keep && !err.stopped && (!err.status || err.status >= 500)) d.failed.push(f.file); if (err.status !== 401 && !err.stopped) tell(!err.status ? `${f.name} could not be brought.` : err.message.includes(f.name) ? err.message : `${f.name}: ${err.message}`, { bad: true }) }
    gone(f)
  }
  // another handful may still be on its way
  if (failed) unsoon(d); else if (!d.coming) d.soon?.done(true)
}
const TAKES = { picture: 'image/png,image/jpeg,image/gif,image/webp', film: 'video/*', sound: 'audio/*' }
/** Opens the computer's own window to choose files. `kind`: picture, film or sound, else any. `now`: a phone makes a new one. */
export function pickFiles(room, kind = '', now = false) {
  const i = document.createElement('input')
  i.type = 'file'; i.multiple = !now; if (TAKES[kind]) i.accept = TAKES[kind]
  if (now) i.capture = 'user'
  i.onchange = () => void bringFiles(room, i.files)
  i.click()
}

// ---- pasting: a long text becomes a file of its own, to be opened beside the chat, and doesn't fill the box
const LONG_TEXT = 1500, LONG_LINES = 24, MOST_WORDS = 4000
const LOOKS = [['json', (t) => { if (!/^\s*[[{]/.test(t)) return false; try { JSON.parse(t); return true } catch { return false } }], ['html', /^\s*<(!doctype html|html)\b/i], ['xml', /^\s*<\?xml\b/], ['sh', /^#!.*\b(ba|z)?sh\b/], ['py', /^#!.*python|^(def \w+\(.*\).*:|from [\w.]+ import |class \w+.*:)\s*$/m], ['kt', /^\s*(?:(?:private|internal|override|suspend|data|public) )*(?:fun |val \w+\s*[:=]|data class )/m], ['java', /^\s*(?:public|private|protected) (?:static |final |abstract )*[\w<>[\]]+ \w+|^import (?:static )?[\w.]+;$/m], ['ts', /^\s*(?:export )?(?:interface|type|enum) \w+|:\s*(?:string|number|boolean)\b.*[;,{]$/m], ['js', /^\s*(?:const|let|function|export|import) .*[;{]?$|=>/m], ['sql', /^\s*(?:select|insert into|create table|update|with) /i], ['md', /^#{1,6} \S|^```|^\s*[-*] \S.*\n\s*[-*] \S/m]]
const endOf = (t) => LOOKS.find(([, is]) => (typeof is === 'function' ? is(t) : is.test(t)))?.[0] ?? 'txt'
/** What was pasted into the box: files and long texts come along with the message, all else goes into the box by itself. */
export function pasted(room, e, field) {
  const from = e.clipboardData, text = from?.getData('text/plain') ?? '', d = draftOf(room)
  // an office program puts a picture of the words beside them
  if (from?.files.length && !(text.trim() && from.types.includes('text/html'))) { e.preventDefault(); return void bringFiles(room, filesFrom(from)) }
  const over = field.value.length - (field.selectionEnd - field.selectionStart) + text.length > MOST_WORDS
  if (d.edit || (text.length <= LONG_TEXT && text.split('\n').length <= LONG_LINES && !over)) return
  e.preventDefault()
  const n = d.files.filter((f) => f.name.startsWith('pasted')).length + d.going.length, file = new File([text], `pasted${n ? `-${n + 1}` : ''}.${endOf(text)}`)
  file.head = text.trim().slice(0, 300)
  void bringFiles(room, [file])
}
/** True once all files are there. Sent before that, a message goes out with the last of them, unless one is written on or a file fails. */
async function there(d) {
  if (!d.coming) return true
  if (d.soon) return false
  const mine = d.soon = { done: null }
  changed()
  const all = await new Promise((done) => { mine.done = done })
  if (d.soon === mine) d.soon = null
  changed()
  return all
}
/** Sends the draft of a room, does what it commands, or says a message better. True when it is done and the draft is empty. */
export async function sendDraft(room) {
  if (!await there(draftOf(room))) return false
  const d = draftOf(room)
  // one after the other, in the order they were written
  while (d.sending) if (!await d.sending) return false
  const text = d.text.trim(), edit = d.edit
  if (d.coming || (!text && !d.files.length)) return false
  let over; d.sending = new Promise((done) => { over = done }); changed()
  let ok = false
  try { return ok = await goesOut(room, d, text, edit) } finally { d.sending = null; d.out = null; keepDrafts(); changed(); over(ok) }
}
const MOMENT = 300
async function goesOut(room, d, text, edit) {
  let done = null
  if (d.edit) done = await sayBetter(room, d.edit, text)
  else if (commandIn(text) && !d.files.length) done = await command(room, text)
  else {
    // the box is free for the next words at once; where the home is slow, these stand above it until they are there
    const { files, about, answers, only } = d
    Object.assign(d, { text: '', files: [], about: '', answers: null, only: null })
    const slow = setTimeout(() => { d.out = { text, files }; changed() }, MOMENT)
    changed()
    done = await send(room, { text, key: keyFor(room, text, files), ...(files.length ? { files: files.map((f) => f.id) } : {}), ...(about ? { about } : {}), ...(answers ? { answers } : {}), ...(roomOf(room)?.kind === 'room' && (answers || only !== null) ? { only } : {}) })
    clearTimeout(slow)
    if (done) keyDone(room)
    // it did not go out: it is in the box again, before what was written since
    if (!done) { const was = d.edit ? d.before : d; Object.assign(was, { text: [text, was.text].filter((t) => t.trim()).join('\n'), files: [...files, ...was.files], about: was.about || about, answers: was.answers ?? answers, only: was.only ?? only }) }
    return !!done
  }
  if (done && edit) { if (d.edit === edit) endEdit(room) } else if (done && d.text.trim() === text) d.text = ''
  return !!done
}
async function sayBetter(room, id, text, namesOk) {
  try { await words.edit(room, id, text, namesOk); return true } catch (err) {
    if (needsNames(err)) return (await mayName(err)) ? sayBetter(room, id, text, true) : false
    if (err.status !== 401) tell(err.message, { bad: true })
    return false
  }
}

// ---- commands: "/pause Moss". They are done by the house at once. What was done stays in the room, for the person alone (kind 'did')
export async function loadCommands() { if (!chat.commands.length) { chat.commands = (await get('/commands').catch(() => null))?.commands ?? []; changed() } }
export const commandIn = (text) => { const w = /^\/(\w+)/.exec(text)?.[1]; return chat.commands.find((c) => c.word === w) ?? null }
/** Those that begin like what is typed, while the first word is typed. */
export const commandsLike = (text) => (/^\/\w*$/.test(text) ? chat.commands.filter((c) => c.word.startsWith(text.slice(1))) : [])
async function command(room, text) {
  try { await post('/commands', { text, room }) } catch (err) { if (err.status !== 401) tell(err.message, { bad: true }); return false }
  await again(room); void refresh()
  return true
}
export const undoCommand = (room, log) => post(`/roles/log/${log}/undo`).then(() => { void refresh(); return loadWords(room) })
/** Takes back what one was allowed with an answer in this conversation. */
export const takeBack = (room, grant) => del(`/access/grants/${grant}`).finally(() => loadWords(room))

let timer = null, watching = null
/** The room whose words are on the screen: asked for more often. null: none. */
export const watch = (id) => { if (marked !== id) marked = null; watching = id; if (id !== null) void loadWords(id).then(() => watching === id && sawRoom(id)).catch(() => {}) }
export function startChat() {
  clearInterval(timer)
  let n = 0
  timer = setInterval(() => { if (document.hidden) return; if (watching !== null) void loadWords(watching).then(() => watching !== null && sawRoom(watching)).catch(() => {}); if (++n % 2 === 0) void loadChat() }, 3000)
  return loadChat()
}
export const stopChat = () => { clearInterval(timer); timer = null }
