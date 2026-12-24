// The one chat of the app. The heads at the edge, the page Talk and every "Write to ..." show these same rooms and words.
import { Failed, get, post, patch, del, put } from './api.js'
import { nameOf, byId } from './house.js'
import { ask, say as tell } from './ui.js'

export const chat = {
  /** GET /api/chat: each with unread and last. kind 'one': you and one creature; 'room': more */ rooms: [], creatures: [], known: [],
  loaded: false, /** room id -> its words, oldest first */ words: new Map(),
}
const listeners = new Set()
export const onChat = (fn) => { listeners.add(fn); return () => listeners.delete(fn) }
const changed = () => { for (const fn of listeners) fn(chat) }

export const roomOf = (id) => chat.rooms.find((r) => String(r.id) === String(id)) ?? null
/** The room of you and this creature alone. */
export const roomWith = (creature) => chat.rooms.find((r) => r.kind === 'one' && !r.closed && String(r.creature) === String(creature)) ?? null
export const roomName = (r) => (r.kind === 'one' ? nameOf(byId(r.creature)) || chat.creatures.find((c) => String(c.id) === String(r.creature))?.name || 'Someone' : r.name ?? 'A room')
/** Open rooms whose creature lives, or that have more than one in them. */
export const openRooms = () => chat.rooms.filter((r) => !r.closed)
export const unread = () => openRooms().reduce((n, r) => n + (r.unread ?? 0), 0)

let busy = null
export function loadChat() {
  return (busy ??= get('/chat').then((c) => { Object.assign(chat, { rooms: c.rooms, creatures: c.creatures, known: c.known ?? [], loaded: true }); changed() }, () => {}).finally(() => { busy = null }))
}
const SOME = 60
/** The newest words of a room; `older` adds those before. Resolves true when there are more before. */
export async function loadWords(id, { older = false } = {}) {
  const have = chat.words.get(id) ?? [], first = have[0]?.id
  const { messages } = await get(`/chat/rooms/${id}/messages?limit=${SOME}${older && first ? `&before=${first}` : ''}`)
  // the newest come again whole, as one may have been edited, taken back or given a face
  const from = messages[0]?.id ?? Infinity
  chat.words.set(id, older ? [...messages, ...have] : [...have.filter((m) => m.id < from), ...messages])
  changed()
  return messages.length === SOME
}
export async function sawRoom(id) {
  const r = roomOf(id), last = (chat.words.get(id) ?? []).at(-1)
  if (!r || !last || !r.unread) return
  r.unread = 0; changed()
  await post(`/chat/rooms/${id}/read`, { message: last.id }).catch(() => {})
}
/** draft: {text, files: [file ids], about, answers, aside, ask}. Resolves what the server said, or null when it was not sent. */
export async function send(id, draft) {
  try { const said = await post(`/chat/rooms/${id}/messages`, draft); await loadWords(id); void loadChat(); return said } catch (err) {
    // somebody there would hear a name they don't know
    if (err instanceof Failed && err.body?.needs === 'names') {
      const n = err.body.names.join(' and ')
      return (await ask({ title: `Say ${n} in there?`, text: `Somebody in this room doesn’t know ${n} yet. After this they do.`, yes: 'Send it', no: 'Change it' })) ? send(id, { ...draft, namesOk: true }) : null
    }
    if (err.status !== 401) tell(err.message, { bad: true })
    return null
  }
}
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
  edit: word((id, text) => patch(`/chat/messages/${id}`, { text })), takeBack: word((id) => del(`/chat/messages/${id}`)), bringBack: word((id) => post(`/chat/messages/${id}/undo`)),
  pin: word((id, on) => (on ? put : del)(`/chat/messages/${id}/pin`)), face: word((id, face, on) => (on ? put(`/chat/messages/${id}/face`, { face }) : del(`/chat/messages/${id}/face?face=${encodeURIComponent(face)}`))),
  answer: word((id, n) => (n === null ? del(`/chat/messages/${id}/answer`) : put(`/chat/messages/${id}/answer`, { answer: n }))), pass: word((id, to) => post(`/chat/messages/${id}/pass`, { room: to })),
}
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
