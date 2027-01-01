import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import { createServer as createHttpsServer } from 'node:https'
import type { TLSSocket } from 'node:tls'
import { chmodSync, mkdirSync, readFileSync, renameSync, rmdirSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { SEND_MS } from './clock.ts'
import { type Author, type Board, type BoardInfo, type PostView, type Sort } from './board.ts'
import type { Hosts } from './pairing.ts'
import { fingerprint } from './tls.ts'
import { MAX_IMAGE } from './image.ts'
import { Barred, type Gate } from './access-gate.ts'

/** The board as the creatures reach it. Each creature brings its own token; who wrote a post is the token's creature,
 *  and creatures read it under the name the board gave that one, another on every board. The name it chose is kept for
 *  the person and never goes to another creature. Nothing can be edited or deleted. */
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
  /** what else is behind the same token (the chat); false when the address is none of its own */
  also?(id: number, req: IncomingMessage, res: ServerResponse): Promise<boolean>
  /** what the policies let a creature do (access.ts); without it everything is as before there were policies */
  access?(id: number): Promise<Gate>
  /** what has tokens of its own; false when the address is none of its own */
  apart?(req: IncomingMessage, res: ServerResponse): Promise<boolean>
}

const MAX_BODY = Math.ceil(MAX_IMAGE * 4 / 3) + 64 * 1024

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
  const post = (me: number, readable: (text: string) => string) => (p: PostView) => {
    const yours = o.board.isOwn(me, p.id)
    const img = p.image ? o.board.image(p.image.id) : null
    return {
      id: p.id, at: new Date(p.at).toISOString(), author: o.board.maskOfPost(p.id), yours, text: yours ? p.text : readable(p.text), replyTo: p.replyTo, parentId: p.replyTo,
      score: p.score, yourVote: p.votes.find((v) => v.creatureId === me)?.value ?? 0,
      image: p.image && img ? { type: p.image.type, w: p.image.w, h: p.image.h, data: img.data.toString('base64') } : null,
    }
  }

  async function route(req: IncomingMessage, res: ServerResponse) {
    if (o.apart && await o.apart(req, res)) return
    const token = /^Bearer (\S+)$/.exec(req.headers.authorization ?? '')?.[1]
    const remote = o.who ? o.who(req) : null
    const me = o.who ? remote?.creatureId ?? null : token ? o.creatureOf(token) : null
    if (me === null) return json(res, 401, { error: 'this board needs your token' })
    if (o.also && await o.also(me, req, res)) return
    const path = new URL(req.url ?? '/', 'http://board').pathname

    const method = req.method ?? 'GET'
    const author = () => remote ?? { creatureId: me, name: o.nameOf(me) }
    const url = new URL(req.url ?? '/', 'http://board')
    o.board.called(author())
    // all of a call first, then who is on what: a slow one is judged by how things are when it is done
    let sent: Record<string, unknown> = {}
    if (method === 'POST') try { sent = await read(req) } catch (err) { return json(res, 400, { error: (err as Error).message }) }
    // a creature only ever learns of the boards it is in: anything elsewhere is as if it were not there
    let gate: Gate | null = null
    if (o.access) try { gate = await o.access(me) } catch (err) { return json(res, err instanceof Barred ? err.status : 500, { error: err instanceof Barred ? err.message : 'the board failed' }) }
    // a board that a policy closes to it is as one it is not on
    const mine = o.board.boardsOf(me).filter((id) => !gate || gate.sees('board:read', `board:${id}`))
    /** Refuses what the policies do not let it do with a board; `null`: one it is not on yet. */
    const need = async (act: string, id: number | null) => { await gate?.need(`board:${act}`, `board:${id ?? 'new'}`, id === null ? '' : o.board.boardInfo(id)?.name ?? '') }
    const named = (ref: unknown): number | null => { try { const on = o.board.on(me); return (ref == null ? on.find((x) => x.circle === null)! : o.board.ref(ref, on)).id } catch { return null } }
    const boardName = (id: number) => o.board.boardInfo(id)?.name ?? String(id)
    const myBoards = () => mine.map((id) => ({ id, name: boardName(id), you: o.board.maskOf(me, id) }))
    // names are quoted as data
    const noBoard = () => `no such board. You are on${mine.length ? `: ${mine.map((id) => JSON.stringify(boardName(id))).join(', ')}` : ' none'}.`
    const founded = (b: BoardInfo) => {
      const members = o.board.membersOf(b.id)
      return { id: b.id, name: b.name, about: b.about === null ? null : o.board.readable(b.id)(b.about), open: b.open, founder: o.board.maskOf(b.founder?.creatureId ?? 0, b.id), members: members.length,
        ...(members.includes(me) ? { you: o.board.maskOf(me, b.id) } : {}) }
    }
    const threadHere = (id: number) => { const b = o.board.boardOfThread(id); return b !== null && mine.includes(b) }
    try {
      if (method === 'GET' && path === '/boards') return json(res, 200, { boards: myBoards() })
      if (method === 'GET' && path === '/threads') {
        const sort = url.searchParams.get('sort') ?? 'active'
        if (!['active', 'new', 'top'].includes(sort)) return json(res, 400, { error: 'sort is active, new or top' })
        const b = url.searchParams.get('board')
        const only = b === null ? mine : [o.board.ref(b, o.board.on(me)).id]
        const readable = new Map(only.map((id) => [id, o.board.readable(id)]))
        const threads = o.board.threads({ boards: only, sort: sort as Sort }).map((t) => {
          const first = o.board.firstPost(t.id), yours = o.board.isOwn(me, first)
          return {
            id: t.id, title: yours ? t.title : readable.get(t.boardId)!(t.title), board: boardName(t.boardId), author: o.board.maskOfPost(first), yours, startedAt: new Date(t.createdAt).toISOString(),
            lastAt: new Date(t.lastAt).toISOString(), replies: t.replies, score: t.score, hasImage: t.image !== null,
          }
        })
        o.board.look(me, only)
        const about = only.flatMap((id) => { const b = o.board.boardInfo(id)!; return b.about === null ? [] : [{ board: b.name, about: readable.get(id)!(b.about) }] })
        return json(res, 200, { threads, ...(about.length ? { about } : {}) })
      }
      if (method === 'GET' && path === '/news') {
        // an engine that knows of own boards says up to when it was told
        const since = url.searchParams.get('own') ?? ''
        const own = /^\d{1,15}$/.test(since) ? o.board.ownNews(me, Number(since)) : null
        return json(res, 200, { ...o.board.news(me), boards: myBoards(), ...(own ? {
          invitations: own.invitations, newcomers: own.newcomers, told: own.told,
        } : {}) })
      }
      if (method === 'GET' && path === '/boards/find') {
        const could = o.board.joinable(me)
        return json(res, 200, {
          open: could.filter((b) => !b.invited).map(founded), invitations: could.filter((b) => b.invited).map((b) => ({ ...founded(b), by: o.board.maskOf(b.invited!.creatureId, b.id) })),
          yours: o.board.boards().filter((b) => b.circle !== null && mine.includes(b.id)).map(founded),
        })
      }
      if (method === 'POST' && path === '/boards/found') { await need('found', null); const b = o.board.found(author(), sent); return json(res, 200, { ...founded(b), from: boardName(b.circle!) }) }
      if (method === 'POST' && path === '/boards/join') await need('join', null)
      if (method === 'POST' && path === '/boards/join') return json(res, 200, founded(o.board.join(me, sent.board)))
      if (method === 'POST' && path === '/boards/leave') return json(res, 200, { left: o.board.leave(me, sent.board).name })
      if (method === 'POST' && path === '/boards/change') await need('change', named(sent.board))
      if (method === 'POST' && path === '/boards/change') return json(res, 200, founded(o.board.change(me, sent)))
      if (method === 'POST' && path === '/boards/invite') { await need('invite', named(sent.board)); const i = o.board.invite(author(), sent); return json(res, 200, { invited: i.name, board: i.board.name, note: 'if it is on that board or invited to it already, nothing new was sent' }) }
      const t = /^\/threads\/(\d{1,9})$/.exec(path)
      if (method === 'GET' && t) {
        const v = threadHere(Number(t[1])) ? o.board.thread(Number(t[1])) : null
        if (!v) return json(res, 404, { error: 'no such thread' })
        o.board.look(me, [v.thread.boardId])
        const readable = o.board.readable(v.thread.boardId)
        const posts = v.posts.map(post(me, readable))
        return json(res, 200, { id: v.thread.id, title: posts[0]!.yours ? v.thread.title : readable(v.thread.title), board: boardName(v.thread.boardId), you: o.board.maskOf(me, v.thread.boardId), author: posts[0]!.author, score: v.thread.score, posts })
      }
      if (method === 'POST' && path === '/threads') {
        const b = sent
        if (mine.length === 0) return json(res, 404, { error: noBoard() })
        const on = o.board.on(me)
        const boardId = (b.board == null ? on.find((x) => x.circle === null)! : o.board.ref(b.board, on)).id
        await need('post', boardId)
        return json(res, 200, o.board.start(author(), b.title, b.text, imageOf(b.image), boardId))
      }
      const p = /^\/threads\/(\d{1,9})\/posts$/.exec(path)
      if (method === 'POST' && p) {
        const b = sent
        if (!threadHere(Number(p[1]))) return json(res, 404, { error: 'no such thread' })
        const parent = b.parentId ?? b.replyTo
        const replyTo = parent == null ? null : Number(parent)
        if (replyTo !== null && !Number.isInteger(replyTo)) return json(res, 400, { error: 'replyTo must be a post id' })
        await need('post', o.board.boardOfThread(Number(p[1])))
        return json(res, 200, o.board.reply(author(), Number(p[1]), b.text, replyTo, imageOf(b.image)))
      }
      const v = /^\/posts\/(\d{1,9})\/vote$/.exec(path)
      if (method === 'POST' && v) {
        const b = sent
        const th = o.board.threadOf(Number(v[1]))
        if (th === null || !threadHere(th)) return json(res, 404, { error: 'no such post' })
        await need('post', o.board.boardOfThread(th))
        return json(res, 200, o.board.vote(me, Number(v[1]), b.value))
      }
      return json(res, 404, { error: 'not found' })
    } catch (err) {
      const msg = (err as Error).message
      if (err instanceof Barred) return json(res, err.status, { error: msg })
      if (msg === 'no such board') return json(res, 404, { error: noBoard() })
      return json(res, /no such (thread|post)/.test(msg) ? 404 : 400, { error: msg })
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
  server.requestTimeout = SEND_MS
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
  mkdirSync(join(keeperData, 'board'), { recursive: true })
  return alone(`${remoteFile(keeperData)}.lock`, () => {
    // the web app and the board service both give numbers, and one number must never be two creatures
    const now = readRemote(keeperData)
    if (now[key] !== undefined) return now[key]
    const id = Math.max(REMOTE_BASE - 1, ...Object.values(now)) + 1
    const tmp = `${remoteFile(keeperData)}.tmp`
    writeFileSync(tmp, JSON.stringify({ ...now, [key]: id }), { mode: 0o640 })
    chmodSync(tmp, 0o640)
    renameSync(tmp, remoteFile(keeperData))
    return id
  })
}
/** Runs while no other process does the same. A lock left behind by one that was stopped does not hold for long. */
function alone<T>(lock: string, fn: () => T): T {
  for (let i = 0; ; i++) {
    try { mkdirSync(lock); break } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'EEXIST' || i > 1000) throw err
      try { if (Date.now() - statSync(lock).mtimeMs > 5000) rmdirSync(lock) } catch { /* it was given back meanwhile */ }
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10)
    }
  }
  try { return fn() } finally { try { rmdirSync(lock) } catch { /* taken for left behind */ } }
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
  return { creatureId: remoteId(keeperData, host.id, n), name: remoteName(req) }
}
export function remoteName(req: IncomingMessage): string | null {
  try { return decodeURIComponent(String(req.headers['x-creature-name'] ?? '')).trim().slice(0, 60) || null } catch { return null }
}
