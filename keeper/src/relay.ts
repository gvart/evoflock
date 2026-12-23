import { createServer, request as httpRequest, type IncomingMessage, type OutgoingHttpHeaders, type ServerResponse } from 'node:http'
import { request as httpsRequest } from 'node:https'
import { byToken } from './models.ts'

/** How a creature reaches the model it was given: it brings its own token, and the call goes on to the model's server
 *  with the key in the token's place. The creature never learns the key or the address. What it reads from here must
 *  not tell of anything around it. */
export type RelayOptions = {
  keeperData: string
  port: number
  host?: string
  /** the key of a saved model, or null */
  keyOf(id: string): string | null
}

const MAX_BODY = 32 * 1024 * 1024
const MAX_ERROR = 2000

class Refused extends Error {
  readonly status: number
  constructor(status: number, message: string) { super(message); this.status = status }
}

/** The whole body. One that is too big is read to its end and dropped, so the client is there to hear why. */
const read = (req: IncomingMessage): Promise<string> => new Promise((resolve, reject) => {
  let size = 0
  let chunks: Buffer[] = []
  req.on('data', (c: Buffer) => { size += c.length; if (size > MAX_BODY) chunks = []; else chunks.push(c) })
  req.on('end', () => (size > MAX_BODY ? reject(new Refused(413, 'that is too big: up to 32 MB')) : resolve(Buffer.concat(chunks).toString('utf8'))))
  req.on('error', reject)
})

/** The body with exactly one model in it: of two, or of `model` and `Model`, a server might take the other one. */
function oneModel(raw: string): { model: unknown; body: string } {
  try {
    const v = JSON.parse(raw)
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      const { model } = v
      return { model, body: JSON.stringify(Object.fromEntries(Object.entries(v).filter(([k]) => k === 'model' || k.toLowerCase() !== 'model'))) }
    }
  } catch { /* said below */ }
  throw new Refused(400, 'the body must be a JSON object')
}

const literal = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
/** A server's own error text without its key and address. */
function plain(text: string, key: string | null, hosts: string[]): string {
  let s = key ? text.replaceAll(key, '…') : text
  for (const h of hosts) s = s.replace(new RegExp(`(?:https?:(?:\\\\?/){2})?(?<![\\w.-])${literal(h)}(?::\\d+)?(?![\\w-]|\\.\\w)`, 'gi'), 'the model server')
  return s.slice(0, MAX_ERROR)
}

export function startRelay(o: RelayOptions): Promise<{ port: number; close(): Promise<void> }> {
  const refuse = (res: ServerResponse, status: number, message: string) => {
    if (res.headersSent) return void res.destroy()
    res.writeHead(status, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ error: { message } }))
  }

  function forward(res: ServerResponse, url: URL, headers: OutgoingHttpHeaders, body: string, key: string | null) {
    let answered = false
    const unreachable = () => { if (!answered) { answered = true; refuse(res, 502, 'your model cannot be reached right now') } }
    // no timeout anywhere: a server may be silent for minutes while it loads a model. A connection of its own for each
    // call, and probes on it, so a machine that is switched off is still found out.
    const up = (url.protocol === 'https:' ? httpsRequest : httpRequest)(url, { method: 'POST', agent: false, headers })
    up.on('socket', (s) => s.setKeepAlive(true, 60_000))
    up.on('error', unreachable)
    // also without an error, when the server wants to speak another protocol
    up.on('close', unreachable)
    res.on('close', () => up.destroy())
    up.on('response', (r) => {
      answered = true
      const status = r.statusCode ?? 0
      if (status < 200 || (status >= 300 && status < 400)) { r.on('error', () => {}); up.destroy(); return refuse(res, 502, 'your model answered with something that is not an answer') }
      const pass: OutgoingHttpHeaders = {}
      for (const h of ['content-type', 'retry-after'] as const) if (r.headers[h]) pass[h] = r.headers[h]
      if (status < 400) {
        res.writeHead(status, pass)
        // broken off in the middle: the client must not take it for a whole answer
        r.on('error', () => res.destroy())
        return void r.pipe(res)
      }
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

  async function route(req: IncomingMessage, res: ServerResponse) {
    const at = Date.now()
    const token = /^Bearer (\S+)$/.exec(req.headers.authorization ?? '')?.[1]
    const who = token ? byToken(o.keeperData, token) : null
    if (!who) throw new Refused(401, 'this needs your token')
    res.on('close', () => console.log(`${who.creature ? `creature ${who.creature}` : 'test'}: ${res.writableFinished ? res.statusCode : 'broken off'} in ${Date.now() - at} ms`))
    if (req.method !== 'POST' || req.url !== '/v1/chat/completions') throw new Refused(404, 'not found')
    const { model, body } = oneModel(await read(req))
    const m = who.model
    if (m.provider !== 'local' || !m.baseUrl || typeof model !== 'string' || (model !== m.modelId && model !== m.deepId)) throw new Refused(403, 'this is not the model you think with')
    const key = o.keyOf(m.id)
    forward(res, new URL(`${m.baseUrl}/chat/completions`), {
      'content-type': req.headers['content-type'] ?? 'application/json', 'content-length': Buffer.byteLength(body),
      ...(req.headers.accept ? { accept: req.headers.accept } : {}),
      // its encoding is not passed on, so there must be none
      'accept-encoding': 'identity',
      ...(key ? { authorization: `Bearer ${key}` } : {}),
    }, body, key)
  }

  const server = createServer((req, res) => {
    // a client that left is no fault of ours
    res.on('error', () => {})
    route(req, res).catch((err) => {
      if (res.destroyed) return
      if (err instanceof Refused) refuse(res, err.status, err.message)
      // a key node will not send, for one; its message is not repeated anywhere
      else refuse(res, 502, 'your model cannot be reached right now')
    })
  })
  return new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(o.port, o.host ?? '0.0.0.0', () => {
      const addr = server.address()
      resolve({ port: typeof addr === 'object' && addr ? addr.port : o.port, close: () => new Promise<void>((done) => { server.close(() => done()); server.closeAllConnections() }) })
    })
  })
}
