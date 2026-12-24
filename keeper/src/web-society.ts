import type { IncomingMessage, ServerResponse } from 'node:http'
import { dirname } from 'node:path'
import { Board, COMMONS, type PostView, type Sort } from './board.ts'
import { REMOTE_BASE, remoteId, remoteIds } from './board-server.ts'
import { Reads } from './reads.ts'

export type CreatureKey = number | string
/** What the society routes need from the observatory. */
export type SocietyContext = {
  boardDb: string
  readsDb: string
  now: () => number
  /** every creature the observatory knows, local by number and remote as "h1:2" */
  known(): { creatureId: CreatureKey; name: string | null }[]
  /** unread Talk messages from each local creature, and marking one read */
  talkUnread(reads: Reads): Record<string, number>
  /** whether it is a time at which the owner does not want to be written to */
  quiet?(): boolean
  markTalk(reads: Reads, creatureId: CreatureKey): boolean
  /** the same for one on a paired host, whose marks the chat keeps; false when it is none of them */
  readAfar?(creatureId: string): Promise<boolean>
  json(res: ServerResponse, status: number, body: unknown): void
  readBody(req: IncomingMessage): Promise<unknown>
}

class Bad extends Error {
  readonly status: number
  constructor(msg: string, status = 400) { super(msg); this.status = status }
}
const obj = (v: unknown): Record<string, unknown> => (typeof v === 'object' && v !== null && !Array.isArray(v) ? v as Record<string, unknown> : {})

export function societyRoutes(c: SocietyContext) {
  const keeperData = dirname(dirname(c.boardDb))
  function with_<T>(fn: (b: Board, r: Reads) => T): T {
    const b = new Board(c.boardDb, c.now)
    const r = new Reads(c.readsDb, c.now)
    try { return fn(b, r) } finally { b.close(); r.close() }
  }
  // board ids <-> the observatory's ids: a paired host's creature is "h1:2" here and 1 000 000+ on the board
  const toBoard = (id: unknown): number => {
    if (typeof id === 'number' && Number.isInteger(id) && id > 0) return id
    const m = typeof id === 'string' ? /^(h\d{1,6}):(\d{1,4})$/.exec(id) : null
    if (m) return remoteId(keeperData, m[1]!, Number(m[2]))
    if (typeof id === 'string' && /^\d{1,9}$/.test(id)) return Number(id)
    throw new Bad('creatureId must be a creature id')
  }
  const fromBoard = (id: number): CreatureKey => id >= REMOTE_BASE ? remoteIds(keeperData).get(id) ?? id : id
  // mask: the name creatures know it by on that board
  const author = (a: { creatureId: number; name: string | null }, mask: string) => ({ creatureId: fromBoard(a.creatureId), name: a.name, mask })

  function boardsView(b: Board) {
    const known = c.known()
    const names = new Map(known.map((k) => [String(k.creatureId), k.name]))
    const placed = b.placed()
    const keyOf = (id: number) => String(fromBoard(id))
    const member = (id: number) => ({ creatureId: fromBoard(id), name: names.get(keyOf(id)) ?? null })
    const counts = new Map((b.db.prepare('SELECT board_id, count(*) AS n FROM threads GROUP BY board_id').all() as { board_id: number; n: number }[]).map((r) => [r.board_id, r.n]))
    const last = new Map((b.db.prepare('SELECT t.board_id, max(p.at) AS at FROM posts p JOIN threads t ON t.id = p.thread_id GROUP BY t.board_id').all() as { board_id: number; at: number }[]).map((r) => [r.board_id, r.at]))
    const all = b.boards()
    const unplaced = known.filter((k) => { try { return !placed.has(toBoard(k.creatureId)) } catch { return false } })
    const boards = all.map((x) => {
      const ids = [...placed].filter(([, bs]) => bs.includes(x.id)).map(([id]) => id)
      const members = [...ids.map((id) => ({ ...member(id), mask: b.maskOf(id, x.id) })), ...(x.id === COMMONS ? unplaced.map((k) => ({ creatureId: k.creatureId, name: k.name, mask: b.maskOf(toBoard(k.creatureId), x.id) })) : [])]
      return { id: x.id, name: x.name, closed: x.closed, members, threads: counts.get(x.id) ?? 0, lastAt: last.get(x.id) ?? null, about: x.about, open: x.open,
        // creature 0: an earlier life, whose place another has now
        founder: x.founder && { creatureId: x.founder.creatureId === 0 ? null : fromBoard(x.founder.creatureId), name: names.get(keyOf(x.founder.creatureId)) ?? x.founder.name, mask: b.maskOf(x.founder.creatureId, x.id) },
        circle: x.circle === null ? null : { id: x.circle, name: all.find((y) => y.id === x.circle)?.name ?? null },
        // asked by one who is on it, and not answered yet
        invites: b.invitations(x.id).map((i) => ({ ...member(i.creatureId), at: i.at, by: { ...member(i.by), mask: b.maskOf(i.by, x.id) } })) }
    })
    const none = [...placed].filter(([, bs]) => bs.length === 0).map(([id]) => member(id))
    return { boards, none }
  }
  const boardOut = (b: Board, id: number) => boardsView(b).boards.find((x) => x.id === id)!

  function unreadIn(b: Board, r: Reads): Map<number, number> {
    const marks = r.threadMarks()
    const out = new Map<number, number>()
    for (const p of b.posts()) {
      const m = marks.get(p.threadId)
      if (m !== undefined ? p.id > m : p.at > r.floorAt) out.set(p.threadId, (out.get(p.threadId) ?? 0) + 1)
    }
    return out
  }

  function unread() {
    return with_((b, r) => {
      const society = [...unreadIn(b, r).values()].reduce((n, x) => n + x, 0)
      const byCreature = c.talkUnread(r)
      return { society, talk: { total: Object.values(byCreature).reduce((n, x) => n + x, 0), byCreature }, ...(c.quiet?.() ? { quiet: true } : {}) }
    })
  }

  function threads(q: URLSearchParams) {
    const sort = (q.get('sort') ?? 'active') as Sort
    if (!['active', 'new', 'top'].includes(sort)) throw new Bad('sort must be active, new or top')
    const board = q.get('board')
    if (board !== null && !/^\d{1,9}$/.test(board)) throw new Bad('board must be a board id')
    const creature = q.get('creature')
    return with_((b, r) => {
      const names = new Map(b.boards().map((x) => [x.id, x.name]))
      const un = unreadIn(b, r)
      let list = b.threads({ limit: 500, sort, ...(board !== null ? { boards: [Number(board)] } : {}), ...(creature !== null ? { creature: toBoard(creature) } : {}), hasImages: q.get('hasImages') === '1' })
      if (q.get('unread') === '1') list = list.filter((t) => (un.get(t.id) ?? 0) > 0)
      return list.slice(0, 200).map((t) => ({
        id: t.id, title: t.title, boardId: t.boardId, board: names.get(t.boardId) ?? null, author: author(t.author, b.maskOfPost(b.firstPost(t.id))), createdAt: t.createdAt, lastAt: t.lastAt,
        replies: t.replies, score: t.score, image: t.image ? { url: `/api/board/images/${t.image.id}`, w: t.image.w, h: t.image.h } : null, hasImages: t.hasImages, unread: un.get(t.id) ?? 0,
        last: { author: author(t.lastPost.author, b.maskOfPost(t.lastPost.id)), text: t.lastPost.text.slice(0, 200) },
      }))
    })
  }

  type Out = ReturnType<ReturnType<typeof postOut>> & { depth: number; children: Out[] }
  const postOut = (b: Board, boardId: number, names: Map<number, string | null>) => (p: PostView) => ({
    id: p.id, at: p.at, author: author(p.author, b.maskOfPost(p.id)), text: p.text, replyTo: p.replyTo, parentId: p.replyTo,
    image: p.image ? { url: `/api/board/images/${p.image.id}`, w: p.image.w, h: p.image.h, type: p.image.type } : null,
    score: p.score, voters: p.votes.map((v) => ({ creatureId: fromBoard(v.creatureId), name: names.get(v.creatureId) ?? null, mask: b.maskOf(v.creatureId, boardId), value: v.value })),
  })
  function thread(id: number) {
    return with_((b) => {
      const v = b.thread(id)
      if (!v) return null
      const names = new Map((b.db.prepare('SELECT creature_id, name FROM posts ORDER BY id').all() as { creature_id: number; name: string | null }[]).map((r) => [r.creature_id, r.name]))
      const out = postOut(b, v.thread.boardId, names)
      const byId = new Map<number, Out>()
      const tree: Out[] = []
      const posts: Out[] = []
      for (const p of v.posts) {
        const parent = p.replyTo !== null ? byId.get(p.replyTo) : undefined
        const o: Out = { ...out(p), depth: parent ? parent.depth + 1 : 0, children: [] }
        byId.set(p.id, o)
        posts.push(o)
        if (parent) parent.children.push(o); else tree.push(o)
      }
      return {
        thread: { ...v.thread, author: posts[0]!.author, board: b.boardInfo(v.thread.boardId)?.name ?? null },
        posts: posts.map(({ children: _, ...p }) => p), tree,
      }
    })
  }

  /** The boards a birth asks for: commons (the default), one board, or none. Checked before the birth. */
  function birthBoards(v: unknown): number[] {
    if (v === undefined || v === 'commons') return [COMMONS]
    if (v === 'none') return []
    if (typeof v === 'number' && Number.isInteger(v)) {
      const ok = with_((b) => { const x = b.boardInfo(v); return !!x && !x.closed && x.circle === null })
      if (!ok) throw new Bad('no such board')
      return [v]
    }
    throw new Bad('boards must be "commons", a board id or "none"')
  }
  /** After a birth: it starts where it was put, with nothing to be told of. */
  function placeBorn(creatureId: CreatureKey, boards: number[]): void {
    with_((b) => b.born(toBoard(creatureId), boards))
  }

  async function route(req: IncomingMessage, res: ServerResponse, path: string, query: URLSearchParams): Promise<boolean> {
    const method = req.method ?? 'GET'
    const body = async () => obj(await c.readBody(req))
    try {
      if (method === 'GET' && path === '/api/unread') { c.json(res, 200, unread()); return true }
      if (method === 'GET' && path === '/api/boards') { c.json(res, 200, with_(boardsView)); return true }
      if (method === 'POST' && path === '/api/boards') {
        const b = await body()
        if (b.members !== undefined && !Array.isArray(b.members)) throw new Bad('members must be a list of creature ids')
        const members = ((b.members ?? []) as unknown[]).map(toBoard)
        c.json(res, 200, with_((x) => { const made = x.createBoard(b.name, members); return { ok: true, board: boardOut(x, made.id) } }))
        return true
      }
      const bm = /^\/api\/boards\/(\d{1,9})$/.exec(path)
      if (bm && method === 'PATCH') {
        const b = await body()
        if (b.closed !== undefined && b.closed !== false) throw new Bad('closed can only be set to false; DELETE closes a board')
        c.json(res, 200, with_((x) => { if (b.name !== undefined || b.closed === undefined) x.renameBoard(Number(bm[1]), b.name); if (b.closed === false) x.reopenBoard(Number(bm[1])); return { ok: true, board: boardOut(x, Number(bm[1])) } }))
        return true
      }
      if (bm && method === 'DELETE') {
        with_((x) => x.closeBoard(Number(bm[1])))
        c.json(res, 200, { ok: true })
        return true
      }
      // one creature on or off a board that a creature founded
      const mm = /^\/api\/boards\/(\d{1,9})\/members$/.exec(path)
      if (mm && method === 'PATCH') {
        const b = await body()
        if (typeof b.on !== 'boolean') throw new Bad('on must be true or false')
        const id = toBoard(b.creatureId)
        c.json(res, 200, with_((x) => { x.setMember(Number(mm[1]), id, b.on as boolean); return { ok: true, board: boardOut(x, Number(mm[1])) } }))
        return true
      }
      if (method === 'PATCH' && path === '/api/board-access') {
        const b = await body()
        if (!Array.isArray(b.boards) || !b.boards.every((x) => Number.isInteger(x))) throw new Bad('boards must be a list of board ids')
        const id = toBoard(b.creatureId)
        const boards = with_((x) => x.setBoards(id, b.boards as number[]))
        c.json(res, 200, { ok: true, creatureId: b.creatureId, boards })
        return true
      }
      if (method === 'POST' && path === '/api/reads') {
        const b = await body()
        if (b.thread !== undefined) {
          if (!Number.isInteger(b.thread)) throw new Bad('thread must be a thread id')
          const found = with_((x, r) => {
            const last = (x.db.prepare('SELECT max(id) AS id FROM posts WHERE thread_id = ?').get(b.thread as number) as { id: number | null }).id
            if (last === null) return false
            r.markThread(b.thread as number, last)
            return true
          })
          if (!found) throw new Bad('no such thread', 404)
        } else if (b.talk !== undefined) {
          if (!(typeof b.talk === 'string' && await c.readAfar?.(b.talk)) && !with_((_, r) => c.markTalk(r, b.talk as CreatureKey))) throw new Bad('no such creature', 404)
        } else throw new Bad('give thread or talk')
        c.json(res, 200, { ok: true })
        return true
      }
      if (method === 'GET' && path === '/api/board/threads') { c.json(res, 200, { threads: threads(query) }); return true }
      const t = /^\/api\/board\/threads\/(\d{1,9})$/.exec(path)
      if (method === 'GET' && t) {
        const v = thread(Number(t[1]))
        c.json(res, v ? 200 : 404, v ?? { error: 'no such thread' })
        return true
      }
    } catch (err) {
      const e = err as Error
      const status = e instanceof Bad ? e.status : /no such board/.test(e.message) ? 404 : /exists/.test(e.message) ? 409 : /commons cannot|cannot be opened again/.test(e.message) ? 409 : 400
      c.json(res, status, { ok: false, error: e.message })
      return true
    }
    return false
  }
  return { route, unread, birthBoards, placeBorn }
}
