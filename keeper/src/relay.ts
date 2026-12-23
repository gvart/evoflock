import { createServer, request as httpRequest, type IncomingMessage, type OutgoingHttpHeaders, type ServerResponse } from 'node:http'
import { request as httpsRequest } from 'node:https'
import type { Socket } from 'node:net'
import { byToken } from './models.ts'

/** How a creature reaches the model it was given: it brings its own token, and the call goes on to the model's server
 *  with the key in the token's place. The creature never learns the key or the address. What it reads from here must
 *  not tell of anything around it. */
export type RelayOptions = {
  dir: string
  port: number
  host?: string
  /** the key of a saved model, if it was saved for this address; else null */
  keyOf(id: string, url: string): string | null
}

/** What it says of itself: whoever reads why a call failed knows it by these words. */
export const SAYS = {
  away: 'your model cannot be reached right now', strange: 'your model answered with something that is not an answer',
  token: 'this needs your token', other: 'this is not the model you think with', open: 'you have too many calls open at once',
}

const MAX_BODY = 8 * 1024 * 1024
const TOO_BIG = 'that is too big: up to 8 MB'
// values in one body: a long context has some ten thousand; millions of tiny ones would hold up every creature
const MAX_VALUES = 100_000
const MAX_OPEN = 8
const MAX_ERROR = 2000
// what one answer may hold, in MB. A server that never ends its line would fill the memory of whoever reads it
const MAX_ANSWER = 64
const MAX_TEST_ANSWER = 4
// what a call may say. Anything else is dropped: some servers let a field such as `models` or `provider` choose another model
const FIELDS = ['model', 'messages', 'tools', 'tool_choice', 'parallel_tool_calls', 'stream', 'stream_options', 'max_tokens', 'max_completion_tokens', 'temperature', 'top_p', 'top_k', 'min_p',
  'presence_penalty', 'frequency_penalty', 'repetition_penalty', 'seed', 'stop', 'n', 'response_format', 'reasoning', 'reasoning_effort', 'chat_template_kwargs', 'store', 'user']

class Refused extends Error {
  readonly status: number
  constructor(status: number, message: string) { super(message); this.status = status }
}

/** The whole body. One that is too big is read to its end and dropped, so the client is there to hear why. Kept in one
 *  piece: a body sent byte by byte would take far more memory than it holds. */
const read = (req: IncomingMessage): Promise<Buffer> => new Promise((resolve, reject) => {
  if (req.destroyed) return reject(new Error('the client left'))
  let size = 0
  let buf = Buffer.allocUnsafe(64 * 1024)
  req.on('data', (c: Buffer) => {
    size += c.length
    if (size > MAX_BODY) { buf = Buffer.alloc(0); return }
    if (size > buf.length) { const old = buf; buf = Buffer.allocUnsafe(Math.min(MAX_BODY, Math.max(size, buf.length * 2))); old.copy(buf) }
    c.copy(buf, size - c.length)
  })
  req.on('end', () => (size > MAX_BODY ? reject(new Refused(413, TOO_BIG)) : resolve(buf.subarray(0, size))))
  req.on('error', reject)
  req.on('close', () => reject(new Error('the client left')))
})

/** Whether the text holds too many values, found before it is parsed: by commas and opening brackets outside of strings. */
function tooMany(b: Buffer): boolean {
  let n = 0
  let inText = false
  for (let i = 0; i < b.length; i++) {
    const c = b[i]
    if (inText) { if (c === 0x5c) i++; else if (c === 0x22) inText = false }
    else if (c === 0x22) inText = true
    else if ((c === 0x2c || c === 0x5b || c === 0x7b) && ++n > MAX_VALUES) return true
  }
  return false
}

/** The body written anew, with the fields a call may have and one of each: of two, or of `model` and `Model`, a server
 *  might take the other one than was checked. */
function rewrite(raw: Buffer): { model: unknown; body: Buffer } {
  if (tooMany(raw)) throw new Refused(413, 'that is too many values for one call')
  let model: unknown, body: Buffer
  try {
    const v = JSON.parse(raw.toString('utf8'))
    if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Error('not an object')
    model = v.model
    const out = Object.fromEntries(FIELDS.filter((k) => Object.hasOwn(v, k)).map((k) => [k, k === 'n' ? 1 : k === 'store' ? false : v[k]]))
    body = Buffer.from(JSON.stringify(out), 'utf8')
  } catch { throw new Refused(400, 'the body must be a JSON object') }
  if (body.length > MAX_BODY) throw new Refused(413, TOO_BIG)
  return { model, body }
}

const literal = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
/** A key, plain or as any JSON writer may escape it. */
const anyForm = (key: string) => new RegExp([...key].map((c) => `(?:${literal(c)}|\\\\${literal(c)}|\\\\u${c.charCodeAt(0).toString(16).padStart(4, '0')})`).join(''), 'gi')
/** A server's own error text without its key and address. */
function plain(text: string, key: string | null, hosts: string[]): string {
  let s = key ? text.replace(anyForm(key), '…') : text
  for (const h of hosts) s = s.replace(new RegExp(`(?:https?:(?:\\\\?/){2})?(?<![\\w.-])${literal(h)}(?::\\d+)?(?![\\w-]|\\.\\w)`, 'gi'), 'the model server')
  return s.slice(0, MAX_ERROR)
}

export function startRelay(o: RelayOptions): Promise<{ port: number; close(): Promise<void> }> {
  const refuse = (res: ServerResponse, status: number, message: string) => {
    if (res.headersSent) return void res.destroy()
    res.writeHead(status, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ error: { message } }))
  }

  // what ends with each connection. A response waiting behind another one on it never closes by itself
  const ends = new WeakMap<Socket, Set<() => void>>()
  /** Runs `what` once: when the answer is sent, or when the client left. */
  const atEnd = (req: IncomingMessage, res: ServerResponse, what: () => void) => {
    const all = ends.get(req.socket)!
    const end = () => { if (all.delete(end)) what() }
    all.add(end)
    res.on('close', end)
  }

  // the tokens of tests whose answer was too long: whoever asks with one hears of it
  const long = new Set<string>()

  function forward(req: IncomingMessage, res: ServerResponse, url: URL, headers: OutgoingHttpHeaders, body: Buffer, key: string | null, mb: number, tooLong: () => void) {
    let answered = false
    const unreachable = () => { if (!answered) { answered = true; refuse(res, 502, SAYS.away) } }
    // no timeout anywhere: a server may be silent for minutes while it loads a model. A connection of its own for each
    // call, and probes on it, so a machine that is switched off is still found out.
    const up = (url.protocol === 'https:' ? httpsRequest : httpRequest)(url, { method: 'POST', agent: false, headers })
    up.on('socket', (s) => s.setKeepAlive(true, 60_000))
    up.on('error', unreachable)
    // also without an error, when the server wants to speak another protocol
    up.on('close', unreachable)
    atEnd(req, res, () => up.destroy())
    up.on('response', (r) => {
      answered = true
      const status = r.statusCode ?? 0
      if (status < 200 || (status >= 300 && status < 400)) { r.on('error', () => {}); up.destroy(); return refuse(res, 502, SAYS.strange) }
      const pass: OutgoingHttpHeaders = {}
      for (const h of ['content-type', 'retry-after'] as const) if (r.headers[h]) pass[h] = r.headers[h]
      if (status < 400) {
        res.writeHead(status, pass)
        // broken off in the middle: the client must not take it for a whole answer
        r.on('error', () => res.destroy())
        let size = 0
        r.on('data', (c: Buffer) => {
          size += c.length
          if (size <= mb * 1024 * 1024 || res.destroyed) return
          tooLong()
          res.destroy()
          up.destroy()
        })
        return void r.pipe(res)
      }
      // it would speak of the key or its account
      if (status === 401 || status === 403) { r.on('error', () => {}); up.destroy(); return refuse(res, status, 'your model did not accept this call') }
      const address = r.socket.remoteAddress?.replace(/^::ffff:/i, '')
      const hosts = [url.hostname.replace(/^\[|\]$/g, ''), ...(address ? [address] : [])]
      let text = ''
      const done = () => {
        if (res.headersSent) return
        res.writeHead(status, pass)
        res.end(plain(text, key, hosts))
      }
      r.setEncoding('utf8')
      r.on('data', (c: string) => { text += c; if (text.length > 64 * 1024) { done(); up.destroy() } })
      r.on('end', done)
      r.on('error', done)
    })
    up.end(body)
  }

  // calls open now, and the last body being read, by creature
  const open = new Map<number, number>()
  const turn = new Map<number, Promise<unknown>>()
  /** Reads a creature's bodies one after the other, so a slow or big one costs only its own next call. */
  const inTurn = (creature: number, req: IncomingMessage): Promise<Buffer> => {
    const mine = (turn.get(creature) ?? Promise.resolve()).then(() => read(req))
    turn.set(creature, mine.catch(() => {}))
    return mine
  }

  async function route(req: IncomingMessage, res: ServerResponse) {
    const at = Date.now()
    const token = /^Bearer (\S+)$/.exec(req.headers.authorization ?? '')?.[1]
    const who = token ? byToken(o.dir, token) : null
    if (!who) throw new Refused(401, SAYS.token)
    atEnd(req, res, () => console.log(`${who.creature ? `creature ${who.creature}` : 'test'}: ${res.writableFinished ? res.statusCode : 'broken off'} in ${Date.now() - at} ms`))
    if (long.has(token!)) throw new Refused(413, 'that answer was too long')
    if (req.method !== 'POST' || req.url !== '/v1/chat/completions') throw new Refused(404, 'not found')
    const calls = open.get(who.creature) ?? 0
    if (calls >= MAX_OPEN) throw new Refused(429, `${SAYS.open}: up to ${MAX_OPEN}`)
    open.set(who.creature, calls + 1)
    atEnd(req, res, () => open.set(who.creature, open.get(who.creature)! - 1))
    const { model, body } = rewrite(await inTurn(who.creature, req))
    if (req.socket.destroyed) return
    // read anew: the creature decides how long its body takes, and all this may have changed meanwhile
    const now = byToken(o.dir, token!)
    if (now?.creature !== who.creature) throw new Refused(401, SAYS.token)
    const m = [now.model, ...now.before].find((x) => model === x.modelId || model === x.deepId)
    if (!m || m.provider !== 'local' || !m.baseUrl || typeof model !== 'string') throw new Refused(403, SAYS.other)
    const key = o.keyOf(m.id, m.baseUrl)
    forward(req, res, new URL(`${m.baseUrl}/chat/completions`), {
      'content-type': 'application/json', 'content-length': body.length,
      ...(req.headers.accept ? { accept: req.headers.accept } : {}),
      // its encoding is not passed on, so there must be none
      'accept-encoding': 'identity',
      ...(key ? { authorization: `Bearer ${key}` } : {}),
    }, body, key, who.creature ? MAX_ANSWER : MAX_TEST_ANSWER, () => {
      console.log(`${who.creature ? `creature ${who.creature}` : 'test'}: its answer was longer than ${who.creature ? MAX_ANSWER : MAX_TEST_ANSWER} MB and was ended`)
      if (who.creature) return
      // each test has a token of its own; the old ones are of no use
      if (long.size >= 100) long.clear()
      long.add(token!)
    })
  }

  // probes, so a client that vanished without a word gives its place back
  const server = createServer({ keepAlive: true, keepAliveInitialDelay: 60_000 }, (req, res) => {
    // a client that left is no fault of ours
    res.on('error', () => {})
    route(req, res).catch((err) => {
      if (res.destroyed) return
      if (err instanceof Refused) refuse(res, err.status, err.message)
      // a key node will not send, for one; its message is not repeated anywhere
      else refuse(res, 502, SAYS.away)
    })
  })
  server.on('connection', (s: Socket) => {
    const all = new Set<() => void>()
    ends.set(s, all)
    s.on('close', () => { for (const end of all) end() })
  })
  return new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(o.port, o.host ?? '0.0.0.0', () => {
      const addr = server.address()
      resolve({ port: typeof addr === 'object' && addr ? addr.port : o.port, close: () => new Promise<void>((done) => { server.close(() => done()); server.closeAllConnections() }) })
    })
  })
}
