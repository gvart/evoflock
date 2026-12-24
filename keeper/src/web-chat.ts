import { existsSync } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { Board } from './board.ts'
import { Chat, No, type BrainWord, type Life, type People, type RoomView } from './chat.ts'
import { sendFile, takeFile } from './chat-serve.ts'
import type { Command, Result } from './helper.ts'
import { tiesOf, type Feelings } from './ties.ts'

/** The one chat, for the owner: /api/chat and below. */
export type ChatContext = {
  chatDb: string
  /** where creatures met before there were rooms */
  boardDb?: string
  now: () => number
  people: People
  /** what a creature and its owner said to each other alone, from its brain, up to `count` before the message `before`, in
   *  order; null when that cannot be read */
  talk(id: number, count: number, before: number): BrainWord[] | null
  /** what it said of how it feels, from its brain; null when that cannot be read */
  feelings(id: number): Feelings | null
  talkUnread(id: number): number
  markTalk(id: number): void
  /** a command to the helper for one creature, kept in its log */
  tell(id: number, c: Command, note: Record<string, unknown>): Promise<Result>
  /** the name of a project that needs this room as it is */
  uses?(room: number): string | null
  json(res: ServerResponse, status: number, body: unknown): void
  readBody(req: IncomingMessage): Promise<unknown>
}
const PAGE = 300
const obj = (v: unknown): Record<string, unknown> => (typeof v === 'object' && v !== null && !Array.isArray(v) ? v as Record<string, unknown> : {})

/** Creatures that wrote in the same thread under their own names, in the lives they live now. */
function metOnBoards(boardDb: string, now: () => number, people: People): [Life, Life][] {
  if (!existsSync(boardDb)) return []
  const lives = new Map(people.ids().flatMap((id) => { const l = people.life(id), name = people.name(id); return l && name ? [[id, { ...l, name }] as const] : [] }))
  const b = new Board(boardDb, now, { readOnly: true })
  try {
    const threads = new Map<number, Set<number>>()
    for (const p of b.db.prepare('SELECT thread_id AS thread, creature_id AS creature, name, at FROM posts').all() as { thread: number; creature: number; name: string | null; at: number }[]) {
      const l = lives.get(p.creature)
      if (l && p.at >= l.bornAt && p.name === l.name) threads.set(p.thread, (threads.get(p.thread) ?? new Set()).add(p.creature))
    }
    return [...threads.values()].flatMap((s) => { const ids = [...s]; return ids.flatMap((x, i) => ids.slice(i + 1).map((y): [Life, Life] => [{ creature: x, life: lives.get(x)!.id }, { creature: y, life: lives.get(y)!.id }])) })
  } finally { b.close() }
}

export function chatRoutes(c: ChatContext) {
  let made: Chat | undefined
  /** Opened when it is first asked for: a page that never does makes no file. */
  const chat = (): Chat => {
    if (!made) {
      made = new Chat(c.chatDb, c.now, c.people)
      made.before(() => { try { return c.boardDb ? metOnBoards(c.boardDb, c.now, c.people) : [] } catch (err) { console.error('chat: whom they met on boards', err); return [] } })
    }
    return made
  }
  /** Its brain back to what is here already; the first time all of it. */
  function sync(ch: Chat, id: number): void {
    const have = ch.syncedTo(id), rows: BrainWord[] = []
    for (let before = Number.MAX_SAFE_INTEGER; ;) {
      const page = c.talk(id, PAGE, before)
      if (!page) return
      rows.unshift(...page)
      if (page.length < PAGE || page[0]!.at < have) break
      before = page[0]!.id
    }
    ch.sync(id, rows)
  }
  const unread = (r: RoomView) => (r.kind === 'one' && !r.closed ? { ...r, unread: c.talkUnread(r.creature!) } : r)

  /** Into a room with one creature, through the helper: only what it took was said. */
  async function deliver(ch: Chat, id: number, roomId: number): Promise<void> {
    const r = ch.rooms().find((x) => x.id === roomId)!
    if (r.kind !== 'one') return
    const p = ch.parcel(id)
    const sent = await c.tell(r.creature!, { do: 'message', ...p }, { length: p.text.length, ...(p.files.length ? { files: p.files.length } : {}) })
    if (sent.ok) return
    ch.unsay(id)
    throw new No(sent.error ?? 'it could not be sent', /Talk is closed|nobody lives here/.test(sent.error ?? '') ? 409 : 502)
  }

  async function answer(req: IncomingMessage, res: ServerResponse, path: string, q: URLSearchParams): Promise<unknown> {
    const ch = chat(), method = req.method ?? 'GET'
    const body = async () => { try { return obj(await c.readBody(req)) } catch (err) { throw new No((err as Error).message) } }
    const num = (k: string) => { const v = q.get(k); return v !== null && /^\d{1,15}$/.test(v) ? Number(v) : undefined }
    const at = path.slice('/api/chat'.length)
    ch.settle()
    if (method === 'GET' && at === '') {
      const creatures = c.people.ids().flatMap((id) => {
        const l = c.people.life(id)
        if (!l) return []
        ch.roomWith(id)
        sync(ch, id)
        return [{ id, name: c.people.name(id), alone: l.alone, hears: ch.hears(id) }]
      })
      return { rooms: ch.rooms().map(unread), creatures, known: ch.known() }
    }
    if (method === 'GET' && at === '/ties') return tiesOf(ch, c.people, c.feelings, c.now())
    if (method === 'GET' && at === '/find') { for (const id of c.people.ids()) if (c.people.life(id)) sync(ch, id); return { messages: ch.find((q.get('q') ?? '').slice(0, 200)) } }
    if (method === 'POST' && at === '/strangers') return { strangers: ch.strangers((await body()).members) }
    if (method === 'POST' && at === '/rooms') {
      const b = await body()
      // counted before it is open: from then on they know each other
      const strangers = ch.strangers(b.members), id = ch.openRoom(b.name, b.members)
      return { ok: true, room: ch.rooms().find((r) => r.id === id), strangers }
    }
    if (method === 'POST' && at === '/files') return { ok: true, file: await takeFile(ch, req, null, q.get('name')) }
    const f = /^\/files\/([a-f0-9]{24})$/.exec(at)
    if (method === 'GET' && f) {
      const file = ch.file(f[1]!, null)
      if (!file) throw new No('no such file', 404)
      sendFile(ch, req, res, file)
      return undefined
    }
    const r = /^\/rooms\/(\d{1,15})(\/messages|\/read)?$/.exec(at)
    if (r) {
      const id = Number(r[1]), room = ch.rooms().find((x) => x.id === id)
      if (!room) throw new No('no such room', 404)
      const now = () => ({ ok: true, room: unread(ch.rooms().find((x) => x.id === id)!) })
      const project = () => { const p = c.uses?.(id); if (p) throw new No(`the project ${JSON.stringify(p)} needs this room: change its team, or end it first`, 409) }
      if (!r[2] && method === 'PATCH') { const b = await body(); if (b.remove !== undefined) project(); ch.changeRoom(id, b); return now() }
      if (!r[2] && method === 'DELETE') { project(); ch.closeRoom(id); return now() }
      if (r[2] === '/messages' && method === 'GET') {
        if (room.kind === 'one' && !room.closed) sync(ch, room.creature!)
        return { messages: ch.words(id, { before: num('before'), after: num('after'), limit: num('limit'), pinned: q.get('pinned') === '1' }) }
      }
      if (r[2] === '/messages' && method === 'POST') {
        const said = ch.say(id, await body())
        await deliver(ch, said.id, id)
        return { ok: true, ...said }
      }
      if (r[2] === '/read' && method === 'POST') {
        const b = await body()
        ch.see(id, b.message)
        if (room.kind === 'one' && !room.closed) c.markTalk(room.creature!)
        return { ok: true }
      }
    }
    const m = /^\/messages\/(\d{1,15})(\/undo|\/pin|\/face|\/answer|\/pass)?$/.exec(at)
    if (m) {
      const id = Number(m[1]), on = method !== 'DELETE'
      if (!m[2] && method === 'PATCH') { const b = await body(); ch.edit(id, b.text, b.namesOk); return { ok: true } }
      if (!m[2] && method === 'DELETE') { ch.takeBack(id); return { ok: true } }
      if (m[2] === '/undo' && method === 'POST') { ch.bringBack(id); return { ok: true } }
      if (m[2] === '/pin' && (method === 'PUT' || !on)) { ch.pin(id, on); return { ok: true } }
      if (m[2] === '/face' && (method === 'PUT' || !on)) { ch.face(id, on ? (await body()).face : q.get('face'), on); return { ok: true } }
      if (m[2] === '/answer' && (method === 'PUT' || !on)) {
        const a = on ? (await body()).answer : null
        if (on && typeof a !== 'number') throw new No('answer must be the number of an answer, from 0')
        ch.stand(id, a)
        return { ok: true }
      }
      if (m[2] === '/pass' && method === 'POST') {
        const to = (await body()).room, made = ch.pass(id, to)
        await deliver(ch, made, to as number)
        return { ok: true, id: made }
      }
    }
    throw new No('not found', 404)
  }

  return {
    chat,
    /** Whether a request brings a file, and not JSON as every other does. */
    takesFile: (req: IncomingMessage, path: string) => req.method === 'POST' && path === '/api/chat/files' && /^application\/octet-stream\b/i.test(req.headers['content-type'] ?? ''),
    async route(req: IncomingMessage, res: ServerResponse, path: string, q: URLSearchParams): Promise<boolean> {
      if (path !== '/api/chat' && !path.startsWith('/api/chat/')) return false
      try {
        const v = await answer(req, res, path, q)
        if (v !== undefined) c.json(res, 200, v)
      } catch (err) {
        if (res.headersSent) { res.destroy(); return true }
        if (!(err instanceof No)) { console.error('web: chat', err); c.json(res, 500, { ok: false, error: 'the chat failed; the log has the details' }) } else c.json(res, err.status, { ok: false, error: err.message, ...err.more })
      }
      return true
    },
    close: () => { made?.close(); made = undefined },
  }
}
