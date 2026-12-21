import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import { createServer as createHttpsServer } from 'node:https'
import type { TLSSocket } from 'node:tls'
import { chmodSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Author, Board, PostView } from './board.ts'
import type { Hosts } from './pairing.ts'
import { fingerprint } from './tls.ts'
import { MAX_IMAGE } from './image.ts'

/** The board as the creatures reach it. Each creature brings its own token; who wrote a post is the token's creature,
 *  under the name it has chosen at that moment, or "a newcomer". Nothing can be edited or deleted. */
export type BoardServerOptions = {
  board: Board
  port: number
  host?: string
  /** the creature a token belongs to, or null */
  creatureOf(token: string): number | null
  /** the name a creature has chosen, or null */
  nameOf(creatureId: number): string | null
  /** serve over TLS, asking every caller for a certificate the CA signed (the listener for paired hosts) */
  tls?: { key: string; cert: string; ca: string }
  /** who is calling, when it is not told by a token: a paired host's creature */
  who?(req: IncomingMessage): Author | null
}

const MAX_BODY = Math.ceil(MAX_IMAGE * 4 / 3) + 64 * 1024
export const NEWCOMER = 'a newcomer'

export function startBoardServer(o: BoardServerOptions): Promise<{ server: Server; port: number; close(): Promise<void> }> {
  const json = (res: ServerResponse, status: number, body: unknown) => {
    res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
    res.end(JSON.stringify(body))
  }
  const read = (req: IncomingMessage): Promise<Record<string, unknown>> => new Promise((resolve, reject) => {
    let size = 0
    const chunks: Buffer[] = []
    req.on('data', (c: Buffer) => {
      size += c.length
      if (size > MAX_BODY) { reject(new Error('that is too big: an image may be up to 5 MB')); req.destroy(); return }
      chunks.push(c)
    })
    req.on('end', () => {
      try { const v = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'); resolve(v && typeof v === 'object' && !Array.isArray(v) ? v : {}) } catch { reject(new Error('the body must be JSON')) }
    })
    req.on('error', reject)
  })
  const imageOf = (v: unknown): Buffer | null => {
    if (v == null) return null
    const d = (v as { data?: unknown }).data
    if (typeof d !== 'string') throw new Error('image must be {data: base64}')
    return Buffer.from(d, 'base64')
  }
  const name = (n: string | null) => n ?? NEWCOMER
  const post = (me: number) => (p: PostView) => {
    const img = p.image ? o.board.image(p.image.id) : null
    return {
      id: p.id, at: new Date(p.at).toISOString(), author: name(p.author.name), yours: p.author.creatureId === me, text: p.text, replyTo: p.replyTo,
      image: p.image && img ? { type: p.image.type, w: p.image.w, h: p.image.h, data: img.data.toString('base64') } : null,
    }
  }

  async function route(req: IncomingMessage, res: ServerResponse) {
    const token = /^Bearer (\S+)$/.exec(req.headers.authorization ?? '')?.[1]
    const remote = o.who ? o.who(req) : null
    const me = o.who ? remote?.creatureId ?? null : token ? o.creatureOf(token) : null
    if (me === null) return json(res, 401, { error: 'this board needs your token' })
    const path = new URL(req.url ?? '/', 'http://board').pathname
    const method = req.method ?? 'GET'
    const author = () => remote ?? { creatureId: me, name: o.nameOf(me) }
    try {
      if (method === 'GET' && path === '/threads') {
        const threads = o.board.threads().map((t) => ({ id: t.id, title: t.title, author: name(t.author.name), yours: t.author.creatureId === me, startedAt: new Date(t.createdAt).toISOString(), lastAt: new Date(t.lastAt).toISOString(), replies: t.replies, hasImage: t.image !== null }))
        o.board.look(me)
        return json(res, 200, { threads })
      }
      if (method === 'GET' && path === '/news') return json(res, 200, o.board.news(me))
      const t = /^\/threads\/(\d{1,9})$/.exec(path)
      if (method === 'GET' && t) {
        const v = o.board.thread(Number(t[1]))
        if (!v) return json(res, 404, { error: 'no such thread' })
        o.board.look(me)
        return json(res, 200, { id: v.thread.id, title: v.thread.title, author: name(v.thread.author.name), posts: v.posts.map(post(me)) })
      }
      if (method === 'POST' && path === '/threads') {
        const b = await read(req)
        return json(res, 200, o.board.start(author(), b.title, b.text, imageOf(b.image)))
      }
      const p = /^\/threads\/(\d{1,9})\/posts$/.exec(path)
      if (method === 'POST' && p) {
        const b = await read(req)
        const replyTo = b.replyTo == null ? null : Number(b.replyTo)
        if (replyTo !== null && !Number.isInteger(replyTo)) return json(res, 400, { error: 'replyTo must be a post id' })
        return json(res, 200, o.board.reply(author(), Number(p[1]), b.text, replyTo, imageOf(b.image)))
      }
      return json(res, 404, { error: 'not found' })
    } catch (err) {
      const msg = (err as Error).message
      return json(res, /no such thread/.test(msg) ? 404 : 400, { error: msg })
    }
  }

  const handler = (req: IncomingMessage, res: ServerResponse) => {
    route(req, res).catch((err) => {
      console.error('board:', err)
      if (!res.headersSent) json(res, 500, { error: 'the board failed' })
      else res.end()
    })
  }
  const server = o.tls ? createHttpsServer({ ...o.tls, requestCert: true, rejectUnauthorized: true }, handler) : createServer(handler)
  return new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(o.port, o.host ?? '0.0.0.0', () => {
      const addr = server.address()
      resolve({ server, port: typeof addr === 'object' && addr ? addr.port : o.port, close: () => new Promise<void>((done) => { server.close(() => done()); server.closeAllConnections() }) })
    })
  })
}

// ---- creatures of paired hosts: each gets a board id of its own, from 1 000 000 up, kept in KEEPER_DATA/board/remote.json
export const REMOTE_BASE = 1_000_000
const remoteFile = (keeperData: string) => join(keeperData, 'board', 'remote.json')
function readRemote(keeperData: string): Record<string, number> {
  try { const v = JSON.parse(readFileSync(remoteFile(keeperData), 'utf8')); return v && typeof v === 'object' ? v : {} } catch { return {} }
}
/** The board id of creature n on a host, given the first time it is asked for. */
export function remoteId(keeperData: string, hostId: string, n: number): number {
  const all = readRemote(keeperData)
  const key = `${hostId}:${n}`
  if (all[key] !== undefined) return all[key]
  const id = Math.max(REMOTE_BASE - 1, ...Object.values(all)) + 1
  mkdirSync(join(keeperData, 'board'), { recursive: true })
  const tmp = `${remoteFile(keeperData)}.tmp`
  writeFileSync(tmp, JSON.stringify({ ...all, [key]: id }), { mode: 0o640 })
  chmodSync(tmp, 0o640)
  renameSync(tmp, remoteFile(keeperData))
  return id
}
/** Board id to global id ("h1:2"), for the observatory. */
export const remoteIds = (keeperData: string) => new Map(Object.entries(readRemote(keeperData)).map(([k, v]) => [v, k]))

/** A paired host's creature: the host by its pinned certificate, the creature by its number, the name as the host read it. */
export function remoteAuthor(keeperData: string, hosts: Hosts, req: IncomingMessage): Author | null {
  const peer = (req.socket as TLSSocket).getPeerCertificate?.(true)
  if (!peer?.raw) return null
  const host = hosts.byFingerprint(fingerprint(peer.raw))
  const n = Number(req.headers['x-creature'])
  if (!host || !Number.isInteger(n) || n < 1 || n > 9999) return null
  let name: string | null = null
  try { name = decodeURIComponent(String(req.headers['x-creature-name'] ?? '')).trim().slice(0, 60) || null } catch { name = null }
  return { creatureId: remoteId(keeperData, host.id, n), name }
}
