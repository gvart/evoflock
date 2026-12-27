// The one chat of the app. The heads at the edge, the page Talk and every "Write to ..." show these same rooms and words.
import { Failed, get, post, patch, del, put } from './api.js'
import { nameOf, byId, house, refresh } from './house.js'
import { ask, say as tell } from './ui.js'

export const chat = {
  /** GET /api/chat: each with unread and last. kind 'one': you and one creature; 'room': more */ rooms: [], creatures: [], known: [],
  loaded: false, /** room id -> its words, oldest first */ words: new Map(), /** room id -> there are older ones that were not asked for */ more: new Map(),
  /** GET /api/commands */ commands: [], /** "Write to …" was pressed: the page Talk begins in the box */ write: null,
}
const listeners = new Set()
export const onChat = (fn) => { listeners.add(fn); return () => listeners.delete(fn) }
const changed = () => { for (const fn of listeners) fn(chat) }

export const roomOf = (id) => chat.rooms.find((r) => String(r.id) === String(id)) ?? null
/** The room of you and this creature alone. */
export const roomWith = (creature) => chat.rooms.find((r) => r.kind === 'one' && !r.closed && String(r.creature) === String(creature)) ?? null
export const roomName = (r) => (r.kind === 'one' ? nameOf(byId(r.creature)) || chat.creatures.find((c) => String(c.id) === String(r.creature))?.name || 'Someone' : r.name ?? 'A room')
/** The open rooms. A copy in a test or an experiment is nobody to talk to. */
export const openRooms = () => chat.rooms.filter((r) => !r.closed && !(r.kind === 'one' && house.copies.some((c) => String(c.id) === String(r.creature))))
export const unread = () => openRooms().reduce((n, r) => n + (r.unread ?? 0), 0)

let busy = null
export function loadChat() {
  return (busy ??= get('/chat').then((c) => { Object.assign(chat, { rooms: c.rooms, creatures: c.creatures, known: c.known ?? [], loaded: true }); changed() }, () => {}).finally(() => { busy = null }))
}
const SOME = 60
/** The newest words of a room; `older` adds those before. Resolves true when there are more before. */
export async function loadWords(id, { older = false } = {}) {
  const first = chat.words.get(id)?.[0]?.id
  const { messages } = await get(`/chat/rooms/${id}/messages?limit=${SOME}${older && first ? `&before=${first}` : ''}`)
  // the newest come again whole, as one may have been edited, taken back or given a face
  let have = chat.words.get(id) ?? []
  const from = messages[0]?.id ?? Infinity
  // so many came since that some between are missing: begin again from the newest, and the others are asked for as older ones
  if (!older && messages.length === SOME && have.length && have.at(-1).id < from) have = []
  if (older || !have.length) chat.more.set(id, messages.length === SOME)
  chat.words.set(id, older ? [...messages.filter((m) => m.id < (have[0]?.id ?? Infinity)), ...have] : [...have.filter((m) => m.id < from), ...messages])
  changed()
  return messages.length === SOME
}
export async function sawRoom(id) {
  const r = roomOf(id), last = (chat.words.get(id) ?? []).at(-1)
  if (!r || !last || !r.unread) return
  r.unread = 0; changed()
  await post(`/chat/rooms/${id}/read`, { message: last.id }).catch(() => {})
}
/** draft: {text, files: [file ids], about, answers, aside, ask, only}. Resolves what the server said, or null when it was not sent. */
export async function send(id, draft) {
  try { const said = await post(`/chat/rooms/${id}/messages`, draft); await loadWords(id); void loadChat(); return said } catch (err) {
    if (needsNames(err)) return (await mayName(err)) ? send(id, { ...draft, namesOk: true }) : null
    if (err.status !== 401) tell(err.message, { bad: true })
    return null
  }
}
/** Somebody there would hear a name they don't know. */
const needsNames = (err) => err instanceof Failed && err.body?.needs === 'names'
const mayName = (err) => { const n = err.body.names.join(' and '); return ask({ title: `Say ${n} in there?`, text: `Somebody in this room doesn’t know ${n} yet. After this they do.`, yes: 'Send it', no: 'Change it' }) }
/** Brings a file of the person's; resolves {id, name, ...} for a draft's `files`. */
export async function bringFile(file) {
  const res = await fetch(`/api/chat/files?name=${encodeURIComponent(file.name)}`, { method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body: file })
  const a = await res.json().catch(() => null)
  if (!res.ok || !a?.ok) throw new Failed(a?.error ?? 'The file could not be brought.', res.status, a)
  return a.file
}
export const fileUrl = (id) => `/api/chat/files/${id}`
const word = (fn) => async (room, id, ...a) => { await fn(id, ...a); await loadWords(room) }
/** What can be done with something that was said: words.pin(room, message, true) */
export const words = {
  edit: word((id, text, namesOk) => patch(`/chat/messages/${id}`, { text, ...(namesOk ? { namesOk } : {}) })), takeBack: word((id) => del(`/chat/messages/${id}`)), bringBack: word((id) => post(`/chat/messages/${id}/undo`)),
  pin: word((id, on) => (on ? put : del)(`/chat/messages/${id}/pin`)), face: word((id, face, on) => (on ? put(`/chat/messages/${id}/face`, { face }) : del(`/chat/messages/${id}/face?face=${encodeURIComponent(face)}`))),
  answer: word((id, n) => (n === null ? del(`/chat/messages/${id}/answer`) : put(`/chat/messages/${id}/answer`, { answer: n }))), pass: word((id, to) => post(`/chat/messages/${id}/pass`, { room: to })),
}

// ---- what is being written: one draft for each room, the same in the small chat and on the page Talk
const drafts = new Map(), nothing = () => ({ text: '', files: [], about: '', /** the message it answers */ answers: null, /** in a room of more: the only one who gets it */ only: null, /** the message of yours it says better */ edit: null, sending: false, /** files on their way */ coming: 0 })
export const draftOf = (room) => { let d = drafts.get(String(room)); if (!d) drafts.set(String(room), d = nothing()); return d }
/** The next words answer this. What was between you and one alone stays so, until you say otherwise. */
export function answerTo(m) { const d = draftOf(m.room); Object.assign(d, { answers: m.id, only: m.only?.creature ?? null, ...(d.edit ? { edit: null, text: '' } : {}) }) }
export const MOST_FILES = 20
export async function bringFiles(room, list) {
  const d = draftOf(room), all = [...list], free = Math.max(0, MOST_FILES - d.files.length - d.coming), few = all.slice(0, free)
  if (few.length < all.length) tell(`${MOST_FILES} files at a time. The first ones are in.`)
  d.coming += few.length; changed()
  for (const f of few) {
    try { if (f.size > 100 * 1024 * 1024) throw new Failed(`${f.name} is larger than 100 MB.`, 413); d.files.push(await bringFile(f)) } catch (err) { if (err.status !== 401) tell(err instanceof Failed ? err.message : `${f.name} could not be brought.`, { bad: true }) }
    d.coming--; changed()
  }
}
/** Opens the computer's own window to choose files. */
export function chooseFiles(room) {
  const i = document.createElement('input')
  i.type = 'file'; i.multiple = true; i.onchange = () => void bringFiles(room, i.files)
  i.click()
}
/** Sends the draft of a room, does what it commands, or says a message better. True when it is done and the draft is empty. */
export async function sendDraft(room) {
  const d = draftOf(room), text = d.text.trim()
  if (d.sending || d.coming || (!text && !d.files.length)) return false
  d.sending = true; changed()
  let done = null
  if (d.edit) done = await sayBetter(room, d.edit, text)
  else if (commandIn(text) && !d.files.length) done = await command(room, text)
  else done = await send(room, { text, ...(d.files.length ? { files: d.files.map((f) => f.id) } : {}), ...(d.about ? { about: d.about } : {}), ...(d.answers ? { answers: d.answers } : {}), ...(roomOf(room)?.kind === 'room' && (d.answers || d.only !== null) ? { only: d.only } : {}) })
  d.sending = false
  // what was typed while it was on its way stays
  if (done) Object.assign(d, { ...nothing(), coming: d.coming, text: d.text.trim() === text ? '' : d.text })
  changed()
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
  await loadWords(room).catch(() => {}); void refresh()
  return true
}
export const undoCommand = (room, log) => post(`/roles/log/${log}/undo`).then(() => { void refresh(); return loadWords(room) })

let timer = null, watching = null
/** The room whose words are on the screen: asked for more often. null: none. */
export const watch = (id) => { watching = id; if (id !== null) void loadWords(id).then(() => watching === id && sawRoom(id)).catch(() => {}) }
export function startChat() {
  clearInterval(timer)
  let n = 0
  timer = setInterval(() => { if (document.hidden) return; if (watching !== null) void loadWords(watching).then(() => watching !== null && sawRoom(watching)).catch(() => {}); if (++n % 2 === 0) void loadChat() }, 3000)
  return loadChat()
}
export const stopChat = () => { clearInterval(timer); timer = null }
