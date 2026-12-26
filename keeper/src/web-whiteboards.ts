import { existsSync } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { No, type Chat, type People } from './chat.ts'
import type { Looked } from './search.ts'
import { withPictures } from './whiteboard-serve.ts'
import { Whiteboards, type Waits } from './whiteboards.ts'

/** The whiteboards for the owner: /api/whiteboards and below. */
export type WhiteboardContext = {
  whiteboardsDb: string
  now: () => number
  people: People
  chat(): Chat
  /** the newest kept copy of the page a creature made for itself (its canvas), when it has one */
  page(creature: number): { id: string; at: number } | null
  json(res: ServerResponse, status: number, body: unknown): void
  readBody(req: IncomingMessage): Promise<unknown>
  /** an address at which a page runs closed in, for the login that asks; null when it was not asked from the app itself */
  live(req: IncomingMessage, version: string, read: (rel: string) => Promise<Buffer | null>): string | null
  /** in the log of the page */
  log(payload: Record<string, unknown>): void
}
export type WhiteboardRoutes = ReturnType<typeof whiteboardRoutes>

const obj = (v: unknown): Record<string, unknown> => (typeof v === 'object' && v !== null && !Array.isArray(v) ? v as Record<string, unknown> : {})

export function whiteboardRoutes(c: WhiteboardContext) {
  let made: Whiteboards | undefined
  /** Opened when it is first asked for. */
  const all = () => {
    if (!made) { made = new Whiteboards(c.whiteboardsDb, c.now, c.people, (to, d) => c.chat().tellBoard(to, d)); withPictures(made, c.chat()) }
    return made
  }
  /** Those who can be put on one. */
  const agents = () => c.people.ids().filter((id) => all().joins(id)).map((id) => ({ id, name: c.people.name(id) }))
  /** A creature's own, with the page it made for itself before there were whiteboards laid on it once. */
  function own(creature: number) {
    const w = all(), v = w.ownOf(creature)
    if (!v) throw new No('it has no whiteboard: it lives on its own, or is a copy', 404)
    if (c.page(creature) && !w.hadPage(v.id)) w.put(v.id, null, { kind: 'page', creature, x: 60, y: 200 })
    return v
  }

  async function route(req: IncomingMessage, res: ServerResponse, path: string, q: URLSearchParams): Promise<boolean> {
    if (path !== '/api/whiteboards' && !path.startsWith('/api/whiteboards/')) return false
    const method = req.method ?? 'GET', at = path.slice('/api/whiteboards'.length), w = all()
    const body = async () => obj(await c.readBody(req)), int = (s: string | undefined) => Number(s)
    try {
      const done = (v: unknown = {}) => { c.json(res, 200, { ok: true, ...obj(v) }); return true }
      if (at === '') {
        if (method === 'GET') return done({ whiteboards: w.list(null, { closed: q.get('closed') === '1' }), agents: agents() })
        if (method === 'POST') {
          const v = w.create(await body(), null)
          c.log({ do: 'whiteboard-new', whiteboard: v.id, title: v.title })
          return done({ whiteboard: v })
        }
      }
      const o = /^\/own\/(\d{1,9})$/.exec(at)
      if (o && method === 'GET') return done({ whiteboard: own(int(o[1])) })
      const m = /^\/(\d{1,12})(?:\/(seen|pointer|items|comments|ask|states|threads)(?:\/(\d{1,12})(?:\/(drafts|answer|back|live|state))?)?)?$/.exec(at)
      if (!m) throw new No('not found', 404)
      const id = int(m[1]), part = m[2], n = m[3] === undefined ? undefined : int(m[3]), last = m[4], what = `${method} ${part ?? ''}${n === undefined ? '' : '/n'}${last ? `/${last}` : ''}`
      switch (what) {
        case 'GET ': {
          const cursor = q.get('cursor'), v = w.get(id, null, cursor === null ? undefined : Number(cursor))
          if (v) for (const i of v.items) if (i.kind === 'page') i.data.page = c.page(i.data.creature as number)
          return done(v ? { whiteboard: v, agents: agents() } : { same: true })
        }
        case 'PATCH ': {
          const b = await body(), v = w.change(id, b)
          c.log({ do: 'whiteboard-change', whiteboard: id, ...(b.closed === undefined ? {} : { closed: b.closed }) })
          return done({ whiteboard: v })
        }
        case 'POST seen': w.see(id, null); return done()
        case 'POST pointer': w.pointer(id, null, await body()); return done()
        case 'POST items': {
          const b = await body()
          if (b.kind === 'picture' && b.file !== undefined) { const [f] = c.chat().filesBy([b.file], null); b.name ??= f!.name }
          const i = w.put(id, null, b)
          if (i.kind === 'picture') c.chat().hold(c.chat().filesBy([i.data.file], null), `whiteboard:${i.id}`)
          return done({ item: i })
        }
        case 'PATCH items/n': return done({ item: w.alter(id, null, n, await body()) })
        case 'DELETE items/n': w.remove(id, null, n); return done()
        case 'GET items/n/drafts': return done({ drafts: w.drafts(id, null, n) })
        case 'POST items/n/live': {
          // an address to run it at, for this login and a short time: a stranger's program, closed in like a canvas
          const want = q.get('version'), page = w.appPage(id, null, n, want === null ? undefined : Number(want))
          if (!page) throw new No('there is no such app', 404)
          const data = Buffer.from(page.html), url = c.live(req, String(page.version), async (rel) => (rel === 'index.html' ? data : null))
          if (!url) throw new No('cross-origin request refused', 403)
          return done({ url, version: page.version })
        }
        case 'GET items/n/state': { const k = w.appState(id, null, n); return done({ state: k.state === null ? null : JSON.parse(k.state), rev: k.rev }) }
        case 'PUT items/n/state': return done({ rev: w.setAppState(id, null, n, (await body()).state ?? null) })
        case 'POST items/n/answer': {
          const b = await body(), i = w.answer(id, n, b)
          c.log({ do: 'whiteboard-answer', whiteboard: id, section: n, ok: b.ok === true })
          return done({ item: i })
        }
        case 'POST comments': return done({ thread: w.comment(id, null, await body()) })
        case 'POST threads/n': w.settle(id, null, n, (await body()).done); return done()
        case 'POST ask': {
          const r = w.ask(id, await body())
          c.log({ do: 'whiteboard-ask', whiteboard: id, to: r.told })
          return done(r)
        }
        case 'GET states': return done({ states: w.states(id) })
        case 'GET states/n': return done(w.state(id, n))
        case 'POST states/n/back': w.back(id, n); c.log({ do: 'whiteboard-back', whiteboard: id, state: n }); return done()
        default: throw new No('not found', 404)
      }
    } catch (err) {
      if (!(err instanceof No)) console.error('whiteboards:', err)
      c.json(res, err instanceof No ? err.status : 500, { ok: false, error: err instanceof No ? err.message : 'that failed' })
      return true
    }
  }
  return {
    route,
    /** Those that are open, for the Access page. */
    open: () => all().list(null).map((v) => ({ id: v.id, name: v.title, on: v.members.map((m) => m.creature) })),
    find: (l: Looked) => all().find(l),
    /** What waits for the person on all of them. Before there is a whiteboard, none is made for this. */
    waits: (): Waits[] => (made || existsSync(c.whiteboardsDb) ? all().waits() : []),
    /** The person's answer to one of these: words to a question, or whether a section is good and what should change. */
    answer(w: Waits, d: { ok?: boolean; text?: string }): void {
      if (w.thread !== null) all().comment(w.board, null, { thread: w.thread, text: d.text })
      else all().answer(w.board, w.item, d)
      c.log({ do: 'whiteboard-answer', whiteboard: w.board, ...(w.thread === null ? { section: w.item, ok: d.ok === true } : { thread: w.thread }) })
    },
    close: () => { made?.close(); made = undefined },
  }
}
