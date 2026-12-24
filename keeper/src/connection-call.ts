import type { IncomingMessage, ServerResponse } from 'node:http'
import { baseOf, HEADERS, isSecret, onlyLooks } from './connection-kinds.ts'
import { creatureWith, kindFor, readStore, type Connection } from './connection-store.ts'
import { Refused } from './formats.ts'

/** How a creature uses a connection: it says what to call, and the call is made here with the secret added. It gets the
 *  answer with the secret taken out, should the service repeat it. What it reads from here must not tell of anything
 *  around it. */
export type Call = { method: string; path: string; headers?: Record<string, string>; body?: Buffer }
export type Answer = { status: number; headers: Record<string, string>; body: Buffer }

const MB = 1024 * 1024
const MAX_SENT = 5 * MB, MAX_ANSWER = 5 * MB
const MAX_MS = 60_000
const MAX_OPEN = 8, MAX_OWN = 2
const METHODS = ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE']
// nothing that could change who is calling, or whom
const MAY_SEND = /^(accept|accept-language|content-type|if-match|if-none-match|prefer|range|idempotency-key|notion-version|x-github-api-version|mcp-[a-z0-9-]{1,60})$/
const COMES_BACK = ['content-type', 'etag', 'link', 'location', 'retry-after', 'mcp-session-id', 'mcp-protocol-version']

export const SAY = { away: 'it could not be reached', slow: 'it took too long to answer', big: 'its answer is longer than 5 MB', none: 'you have no such connection',
  look: 'you may only look here, not change anything', path: 'path must begin with / and stay below the address of the connection' }

const literal = (s: string) => s.replace(/[.*+?^${}()|[\]\\\/]/g, '\\$&')
const bytes = (s: string) => Buffer.from(s, 'utf8').toString('latin1')
/** A secret as a service may repeat it: plain, escaped as in JSON, or as in an address. For a text of bytes. */
const anyForm = (s: string) => [...s].map((c) => {
  const units = [...Array(c.length).keys()].map((i) => `\\\\u${c.charCodeAt(i).toString(16).padStart(4, '0')}`).join('')
  const percent = [...Buffer.from(c, 'utf8')].map((b) => `%${b.toString(16).padStart(2, '0')}`).join('')
  return `(?:${literal(bytes(c))}|\\\\${literal(bytes(c))}|${units}|${percent})`
}).join('')
function hiderOf(c: Connection): (b: Buffer) => Buffer {
  const kind = kindFor(c), use = kind?.use
  const secrets = (kind?.fields ?? []).filter(isSecret).map((f) => c.values[f.id]).filter((v): v is string => typeof v === 'string' && v !== '')
  const coded = secrets.flatMap((s) => [s, ...(use?.user ? [`${c.values[use.user] ?? ''}:${s}`] : [])]).flatMap((s) => [Buffer.from(s).toString('base64').replace(/=+$/, ''), Buffer.from(s).toString('base64url')])
  if (!secrets.length) return (b) => b
  const plain = new RegExp(secrets.map(anyForm).join('|'), 'gi'), code = new RegExp(coded.map(literal).join('|'), 'g')
  return (b) => {
    const was = b.toString('latin1'), now = was.replace(plain, '***').replace(code, '***')
    return now === was ? b : Buffer.from(now, 'latin1')
  }
}

/** The address of a call, and what of it lies below the connection's own. */
function whereTo(base: string, path: string): { url: URL; below: string } {
  const root = new URL(base), top = root.pathname.replace(/\/+$/, '')
  if (typeof path !== 'string' || path.length > 4000 || (path !== '' && !path.startsWith('/')) || path.includes('#')) throw new Refused(400, SAY.path)
  const url = path === '' ? root : URL.parse(root.origin + top + path)
  if (!url || url.origin !== root.origin || url.username || url.password || !(url.pathname + '/').startsWith(`${top}/`)) throw new Refused(400, SAY.path)
  // some servers read these as a way up, which is not seen here
  if (top && /%(2e|2f|5c)/i.test(url.pathname.slice(top.length))) throw new Refused(400, SAY.path)
  return { url, below: url.pathname.slice(top.length) }
}

const OF_NET = /^(ENOTFOUND|ECONNREFUSED|ECONNRESET|EHOSTUNREACH|ENETUNREACH|ETIMEDOUT|EAI_AGAIN|CERT_[A-Z_]+|DEPTH_ZERO_SELF_SIGNED_CERT|SELF_SIGNED_CERT_IN_CHAIN|ERR_TLS_[A-Z_]+|UND_ERR_[A-Z_]+)$/
/** Makes one call. `free`: also what "only look" does not allow, for a test by a person. */
export async function callWith(c: Connection, a: Call, o: { gone?: AbortSignal; ms?: number; free?: boolean } = {}): Promise<Answer> {
  const use = kindFor(c)?.use
  if (!use) throw new Refused(409, 'this connection cannot be used yet')
  if (!METHODS.includes(a.method)) throw new Refused(400, `method must be one of ${METHODS.join(', ')}`)
  const { url, below } = whereTo(baseOf(c.kind, use, c.values), a.path)
  const headers: Record<string, string> = { 'user-agent': 'connection', ...HEADERS[c.kind] }
  for (const [k, v] of Object.entries(a.headers ?? {})) {
    const name = k.toLowerCase()
    if (!MAY_SEND.test(name)) throw new Refused(400, `the header ${JSON.stringify(k.slice(0, 60))} cannot be sent`)
    if (typeof v !== 'string' || !/^[\t\x20-\x7e]{0,2000}$/.test(v)) throw new Refused(400, `the header ${name} must be plain text`)
    headers[name] = v
  }
  let body = a.body?.length ? a.body : undefined
  if (body && (a.method === 'GET' || a.method === 'HEAD')) throw new Refused(400, 'a GET has no body')
  let rpc: unknown
  if (c.kind === 'mcp' && c.may === 'look' && !o.free) {
    // sent as it was understood here: a name given twice could be read in another way there
    let v: unknown
    try { v = JSON.parse(body?.toString('utf8') ?? '') } catch { throw new Refused(400, 'the body must be one JSON-RPC message') }
    rpc = (v as { method?: unknown } | null)?.method
    if (Array.isArray(v) || typeof rpc !== 'string') throw new Refused(400, 'the body must be one JSON-RPC message')
    body = Buffer.from(JSON.stringify(v))
    headers['mcp-method'] = rpc
  }
  if (c.may === 'look' && !o.free && !onlyLooks(c.kind, a.method, below, rpc)) throw new Refused(403, SAY.look)
  if (body) headers['content-type'] ??= 'application/json'
  if (c.kind === 'mcp') headers.accept ??= 'application/json, text/event-stream'
  const secret = c.values[use.secret]
  // after all else, so nothing takes its place
  if (typeof secret === 'string' && secret) {
    if (use.how === 'bearer') headers.authorization = `Bearer ${secret}`
    if (use.how === 'basic') headers.authorization = `Basic ${Buffer.from(`${c.values[use.user ?? ''] ?? ''}:${secret}`).toString('base64')}`
    if (use.how === 'header') headers[use.header!.toLowerCase()] = secret
  }
  const late = AbortSignal.timeout(o.ms ?? MAX_MS), signal = AbortSignal.any([late, ...(o.gone ? [o.gone] : [])])
  try {
    // a redirect is told, never followed: it could lead the secret elsewhere
    const r = await fetch(url, { method: a.method, headers, redirect: 'manual', signal, ...(body ? { body: new Uint8Array(body) } : {}) })
    // what was not unpacked here cannot be looked through for the secret
    if (!/^((identity|gzip|x-gzip|deflate|br)(, *|$))*$/i.test(r.headers.get('content-encoding') ?? '')) { await r.body?.cancel(); throw new Refused(502, 'it answered in a form that cannot be read') }
    const parts: Uint8Array[] = []
    let size = 0
    for await (const p of r.body ?? []) {
      size += p.length
      if (size > MAX_ANSWER) throw new Refused(502, SAY.big)
      parts.push(p)
    }
    const hide = hiderOf(c)
    const back = Object.fromEntries(COMES_BACK.flatMap((h) => { const v = r.headers.get(h); return v === null ? [] : [[h, hide(Buffer.from(v, 'latin1')).toString('latin1')]] }))
    return { status: r.status, headers: back, body: hide(Buffer.concat(parts)) }
  } catch (err) {
    if (err instanceof Refused) throw err
    if (late.aborted) throw new Refused(504, SAY.slow)
    // an error of the network by its short name only: its text can hold the address, and that the secret
    const code = String((err as { cause?: { code?: unknown } }).cause?.code ?? '')
    throw new Refused(502, `${SAY.away}${OF_NET.test(code) ? ` (${code})` : ''}`)
  }
}

const readAll = (req: IncomingMessage, max: number): Promise<Buffer> => new Promise((resolve, reject) => {
  let size = 0
  const parts: Buffer[] = []
  req.on('data', (b: Buffer) => { size += b.length; if (size <= max) parts.push(b); else parts.length = 0 })
  req.on('end', () => (size > max ? reject(new Refused(413, 'that is more than 5 MB')) : resolve(Buffer.concat(parts))))
  req.on('error', reject)
  req.on('close', () => reject(new Error('the client left')))
})

/** What the relay answers below /connections. Read anew at every call: one that was taken back ends at once. */
export function connectionRoutes(dir: string) {
  const open = new Map<number, number>()
  const json = (res: ServerResponse, v: unknown) => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(v)) }
  return async function route(req: IncomingMessage, res: ServerResponse, address: string, token: string | undefined): Promise<void> {
    const me = token ? creatureWith(dir, token) : null
    if (me === null) throw new Refused(401, 'this needs your token')
    const mine = () => {
      try { return readStore(dir).connections.filter((c) => c.given.some((g) => g.creature === me) && kindFor(c)?.use) } catch (err) {
        console.error('connections:', (err as Error).message)
        throw new Refused(503, 'your connections cannot be read right now')
      }
    }
    const about = (c: Connection) => ({ id: c.id, name: c.name, kind: kindFor(c)!.name, may: c.may })
    if (address === '/connections' && req.method === 'GET') return json(res, { connections: mine().map(about) })
    const id = /^\/connections\/([a-z0-9]{1,40})$/.exec(address)?.[1]
    if (!id || (req.method !== 'GET' && req.method !== 'POST')) throw new Refused(404, 'not found')
    const find = () => { const c = mine().find((x) => x.id === id); if (!c) throw new Refused(404, SAY.none); return c }
    const c = find()
    if (req.method === 'GET') return json(res, { ...about(c), guide: c.guide, values: kindFor(c)!.fields.filter((f) => !isSecret(f) && c.values[f.id] !== undefined).map((f) => ({ name: f.name, value: c.values[f.id] })) })

    const own = open.get(me) ?? 0
    if (own >= MAX_OWN || [...open.values()].reduce((x, y) => x + y, 0) >= MAX_OPEN) throw new Refused(429, 'too many calls are open at once; try again in a moment')
    open.set(me, own + 1)
    const gone = new AbortController(), from = Date.now()
    res.on('close', () => gone.abort())
    let how = 'refused'
    try {
      let v: Record<string, unknown>
      try { v = JSON.parse((await readAll(req, Math.ceil(MAX_SENT * 4 / 3) + 64 * 1024)).toString('utf8')) as Record<string, unknown> } catch (err) { if (err instanceof SyntaxError) throw new Refused(400, 'that is not JSON'); throw err }
      if (typeof v !== 'object' || v === null || typeof v.method !== 'string' || typeof v.path !== 'string') throw new Refused(400, 'a call needs a method and a path')
      if (v.headers !== undefined && (typeof v.headers !== 'object' || v.headers === null || Array.isArray(v.headers))) throw new Refused(400, 'headers must be names with texts')
      // as it is now: sending may have taken long
      const a = await callWith(find(), { method: v.method.toUpperCase(), path: v.path, headers: v.headers as Record<string, string> | undefined, ...(typeof v.body === 'string' ? { body: Buffer.from(v.body, 'base64') } : {}) }, { gone: gone.signal })
      how = String(a.status)
      json(res, { status: a.status, headers: a.headers, body: a.body.toString('base64') })
    } finally {
      const left = open.get(me)! - 1
      if (left) open.set(me, left); else open.delete(me)
      // the path is in the creature's own journal, and can say more than a log should
      console.log(`creature ${me}: connection ${id}: ${how} in ${Date.now() - from} ms`)
    }
  }
}
