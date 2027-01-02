// The server's answers. A creature's own addresses are /api/c/<id>/...; `id` is 2 here, or "h1:2" on a paired computer.
let lost = () => {}
export const onSignedOut = (fn) => { lost = fn }

export class Failed extends Error { constructor(message, status, body) { super(message); this.status = status; this.body = body } }

// ---- what was answered before. A page that is opened again begins with it and is brought up to date at once: the first loading
// of a page may look back (`lookBack`), every other question goes to the server as ever. It is only in this window, never on the disk.
const HOUR = 3_600_000, LONGEST = 512 * 1024, ALL = 12 * 1024 * 1024
const kept = new Map() // path -> {text, at: when it was asked for}, the oldest first
const flying = new Map() // path -> {at, text: a promise}: asked for ahead, and still on its way
const looks = new WeakMap() // the signal of a page -> how far it may look back
let size = 0, changedAt = -1
function leave(path) { const k = kept.get(path); if (k) { kept.delete(path); size -= k.text.length } }
function keep(path, text, at) {
  if (at <= changedAt || text.length > LONGEST || (kept.get(path)?.at ?? -1) > at) return
  leave(path); kept.set(path, { text, at }); size += text.length
  for (const old of kept.keys()) { if (size <= ALL) break; leave(old) }
}
/** Forgets every answer: something was changed, or somebody signed out. */
export function forget() { kept.clear(); flying.clear(); size = 0; changedAt = performance.now() }
// these change nothing that a page shows from before
const QUIET = /^\/(chat\/files\/[^/]+\/live|chat\/rooms\/[^/]+\/(read|messages)|jobs\/[^/]+\/seen|models\/prices)$/
/** Lets the questions that carry this signal be answered by what is known. {old(): something was from before `since`,
 *  only(since): from now on only what was asked for after that, end()}. */
export function lookBack(signal) {
  const began = performance.now(), look = { since: began - HOUR, began, old: false }
  looks.set(signal, look)
  return { old: () => look.old, only: () => { look.since = began }, end: () => looks.delete(signal) }
}
/** Whether the answer to this is known and at most `ms` old, or is on its way. */
export const knows = (path, ms) => { const at = kept.get(path)?.at ?? flying.get(path)?.at; return at !== undefined && performance.now() - at < ms }
/** Asks ahead: the answer is kept for the page that will want it. */
export function asked(path) {
  const had = flying.get(path)
  if (had) return had.done
  const f = { at: performance.now() }
  f.done = call('GET', path).finally(() => { if (flying.get(path) === f) flying.delete(path) })
  flying.set(path, f)
  return f.done
}
async function known(path, signal) {
  const look = signal && looks.get(signal)
  if (!look) return undefined
  const k = kept.get(path)
  if (k && k.at >= look.since) { if (k.at < look.began) look.old = true; return JSON.parse(k.text) }
  const f = flying.get(path)
  if (!f) return undefined
  // each who asks gets an answer of its own, as pages sort and change what they are given
  try { await f.done } catch { return undefined }
  signal.throwIfAborted()
  const now = kept.get(path)
  return now && now.at >= f.at ? JSON.parse(now.text) : undefined
}

async function call(method, path, body, signal, early) {
  const at = performance.now(), changes = method !== 'GET' && !QUIET.test(path)
  if (changes) forget()
  try { return await send(method, path, body, signal, at, early) } finally { if (changes) forget() }
}
// A change that got no answer may have been made. Each carries a mark of its own, and the same one pressed again carries the
// same mark: the home then gives the answer that got lost, and does not do it twice (keeper/src/once.ts).
const unsure = new Map() // what was sent -> {mark, at}
const newMark = () => Array.from(crypto.getRandomValues(new Uint32Array(4)), (n) => n.toString(36)).join('-')
async function send(method, path, body, signal, at, early) {
  const text_ = body === undefined ? undefined : JSON.stringify(body), what = method === 'GET' ? null : `${method} ${path} ${text_ ?? ''}`
  const before = what === null ? undefined : unsure.get(what), mark = before && at - before.at < HOUR ? before.mark : what === null ? null : newMark()
  if (what !== null) unsure.delete(what)
  const noAnswer = () => { if (what === null) return; unsure.set(what, { mark, at }); for (const k of unsure.keys()) { if (unsure.size <= 50) break; unsure.delete(k) } }
  let res
  try { res = await fetch(`/api${path}`, { method, signal, headers: { ...(mark === null ? {} : { 'x-evoflock-once': mark }), ...(body === undefined ? {} : { 'content-type': 'application/json' }) }, ...(body === undefined ? {} : { body: text_ }) }) } catch (err) {
    noAnswer()
    if (err.name === 'AbortError') throw err
    throw new Failed('Evoflock can’t be reached.', 0)
  }
  if (res.status === 401) { if (!early) { forget(); lost() } throw new Failed('Please sign in again.', 401) }
  let data = null, text = ''
  try { text = await res.text(); data = JSON.parse(text) } catch (err) { if (err.name === 'AbortError') { noAnswer(); throw err } /* else: not every answer has a body */ }
  // not the home's own words: whatever stands before it gave up waiting
  if (data === null && [502, 503, 504].includes(res.status)) noAnswer()
  // a page of something that stands between: a sign-in of the network, a proxy. It is no answer, and nothing was done
  if (res.ok && data === null && text.trim()) { noAnswer(); throw new Failed('Evoflock can’t be reached: something else answers at its address.', 0) }
  if (!res.ok || data?.ok === false) throw new Failed(data?.error ?? `It didn’t work (${res.status}).`, res.status, data)
  if (method === 'GET' && data !== null) keep(path, text, at)
  return data
}
const early = new Map()
/** Asks for several at once at the start; whoever asks for one of them next, once, gets that answer. A home far away is then waited
 *  for once, not for each answer that another one waits for. A refusal counts only when it is asked for again: a late one must not
 *  send somebody back who has signed in meanwhile. */
export function atOnce(paths) { early.clear(); for (const p of paths) { const a = call('GET', p, undefined, undefined, true); a.catch(() => {}); early.set(p, a) } }
const took = (path) => { const a = early.get(path); early.delete(path); return a?.catch((err) => { if (err.status === 401) return undefined; throw err }) }
export const get = async (path, signal) => (await known(path, signal)) ?? (await took(path)) ?? call('GET', path, undefined, signal)
export const post = (path, body = {}) => call('POST', path, body)
export const put = (path, body = {}) => call('PUT', path, body)
export const patch = (path, body = {}) => call('PATCH', path, body)
export const del = (path, body) => call('DELETE', path, body)
/** The same for one creature: of(2).get('/now'). */
export const of = (id) => { const p = `/c/${id}`; return { get: (path, signal) => get(p + path, signal), post: (path, b) => post(p + path, b), put: (path, b) => put(p + path, b), patch: (path, b) => patch(p + path, b), del: (path, b) => del(p + path, b), url: (path) => `/api${p}${path}` } }
/** Ends the sign-in of this browser, in the home too: it is kept there for 30 days otherwise. */
export async function signOut() {
  const r = await fetch('/logout', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' }).catch(() => null)
  if (!r?.ok) throw new Failed('Your home doesn’t answer, so you are still signed in. Try again.', r?.status ?? 0)
  forget()
}
