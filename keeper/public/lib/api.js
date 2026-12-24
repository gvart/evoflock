// The server's answers. A creature's own addresses are /api/c/<id>/...; `id` is 2 here, or "h1:2" on a paired computer.
let lost = () => {}
export const onSignedOut = (fn) => { lost = fn }

export class Failed extends Error { constructor(message, status, body) { super(message); this.status = status; this.body = body } }
async function call(method, path, body, signal) {
  let res
  try { res = await fetch(`/api${path}`, { method, signal, ...(body === undefined ? {} : { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }) }) } catch (err) {
    if (err.name === 'AbortError') throw err
    throw new Failed('The observatory can’t be reached.', 0)
  }
  if (res.status === 401) { lost(); throw new Failed('Please sign in again.', 401) }
  let data = null
  try { data = await res.json() } catch { /* not every answer has a body */ }
  if (!res.ok || data?.ok === false) throw new Failed(data?.error ?? `It didn’t work (${res.status}).`, res.status, data)
  return data
}
export const get = (path, signal) => call('GET', path, undefined, signal)
export const post = (path, body = {}) => call('POST', path, body)
export const put = (path, body = {}) => call('PUT', path, body)
export const patch = (path, body = {}) => call('PATCH', path, body)
export const del = (path, body) => call('DELETE', path, body)
/** The same for one creature: of(2).get('/now'). */
export const of = (id) => { const p = `/c/${id}`; return { get: (path, signal) => get(p + path, signal), post: (path, b) => post(p + path, b), put: (path, b) => put(p + path, b), patch: (path, b) => patch(p + path, b), del: (path, b) => del(p + path, b), url: (path) => `/api${p}${path}` } }
