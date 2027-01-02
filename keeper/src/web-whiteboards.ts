import { existsSync } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { No, type Chat, type People } from './chat.ts'
import type { Looked } from './search.ts'
import { isWbLevel } from './access-rules.ts'
import type { AccessCommand } from './access.ts'
import type { Result } from './helper.ts'
import { levelOr, withPictures } from './whiteboard-serve.ts'
import { Whiteboards, type BoardView, type Waits } from './whiteboards.ts'
import { wentWrong } from './full.ts'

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
  /** Access, which keeps what each may do on a single whiteboard. Without it everybody on one is as before there were levels. */
  ask?(c: AccessCommand): Promise<Result>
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

  /** What each on it may do: Access keeps the levels, and says whether one must ask first or may nothing. */
  async function withLevels<T extends BoardView>(v: T): Promise<T> {
    if (v.own !== null) return v
    const r = c.ask && v.members.length ? await c.ask({ do: 'access-wb-on', board: v.id, creatures: v.members.map((m) => m.creature) }).catch((): Result => ({ ok: false })) : null
    const on = new Map((r?.ok ? r.access?.on ?? [] : []).map((x) => [x.creature, x]))
    const members = v.members.map((m) => { const x = on.get(m.creature); return { ...m, level: levelOr(x?.level, v.maker.creature === m.creature), ...(x?.write === 'ask' ? { asks: true } : {}), ...(x && (x.write === 'deny' || x.write === 'none') ? { never: true } : {}) } })
    // a room of Talk is one row: all who are on it with the room may do the same
    const room = v.room === null ? undefined : roomOf(v.room)
    return { ...v, members, ...(room ? { roomOn: { id: room.id, name: room.name, level: members.find((m) => m.room !== undefined)?.level ?? 0 } } : {}) }
  }
  /** A room of Talk that is open, with what it is called and who is in it. */
  function roomOf(id: number): { id: number; name: string; ids: number[] } | undefined {
    const r = c.chat().rooms().find((x) => x.id === id && !x.closed)
    if (!r) return undefined
    const ids = [...new Set([...r.members.map((m) => m.creature), ...(r.creature === null ? [] : [r.creature])])]
    return { id, name: r.name || ids.map((i) => c.people.name(i) ?? `number ${i}`).join(', ') || 'A room', ids }
  }
  /** What those may do who are on it with its room: as the first of them, or look. */
  async function roomLevelOf(board: number): Promise<number> {
    const first = all().withRoom(board)[0]
    if (first === undefined || !c.ask) return 0
    const r = await c.ask({ do: 'access-wb-on', board, creatures: [first] }).catch((): Result => ({ ok: false }))
    return (r.ok ? r.access?.on?.[0]?.level : null) ?? 0
  }
  /** Who came into its room since is put on it, with what the room may do there. */
  async function withRoom(v: BoardView): Promise<BoardView> {
    const room = v.room === null || v.closed ? undefined : roomOf(v.room), w = all()
    const missing = room ? room.ids.filter((i) => w.joins(i) && !w.keptOut(v.id, i) && !v.members.some((m) => m.creature === i)) : []
    if (!room || !missing.length) return v
    const level = await roomLevelOf(v.id)
    for (const i of missing) await setLevel(i, v.id, level)
    return w.change(v.id, { add: missing, level, via: room.id })
  }
  async function setLevel(creature: number, board: number, level: number | null): Promise<number | null> {
    if (!c.ask) throw new No('what one may do on a whiteboard is kept by Access, which is not here', 409)
    const r = await c.ask({ do: 'access-wb-set', creature, board, level })
    if (!r.ok) throw new No(r.error ?? 'what it may do there could not be kept', r.status ?? 502)
    return r.access?.was ?? null
  }

  async function route(req: IncomingMessage, res: ServerResponse, path: string, q: URLSearchParams): Promise<boolean> {
    if (path !== '/api/whiteboards' && !path.startsWith('/api/whiteboards/')) return false
    const method = req.method ?? 'GET', at = path.slice('/api/whiteboards'.length), w = all()
    const body = async () => { try { return obj(await c.readBody(req)) } catch (err) { throw err instanceof No ? err : new No((err as Error).message) } }, int = (s: string | undefined) => Number(s)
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
      const m = /^\/(\d{1,12})(?:\/(seen|copy|pointer|items|comments|ask|states|threads)(?:\/(\d{1,12})(?:\/(drafts|answer|back|live|state))?)?)?$/.exec(at)
      if (!m) throw new No('not found', 404)
      const id = int(m[1]), part = m[2], n = m[3] === undefined ? undefined : int(m[3]), last = m[4], what = `${method} ${part ?? ''}${n === undefined ? '' : '/n'}${last ? `/${last}` : ''}`
      switch (what) {
        case 'GET ': {
          const cursor = q.get('cursor'), v = w.get(id, null, cursor === null ? undefined : Number(cursor))
          if (v) for (const i of v.items) if (i.kind === 'page') i.data.page = c.page(i.data.creature as number)
          if (v && v.room !== null && v.own === null) { const now = await withRoom(v).catch(() => v); if (now !== v) Object.assign(v, { members: now.members }) }
          return done(v ? { whiteboard: await withLevels(v), agents: agents() } : { same: true })
        }
        case 'PATCH ': {
          // `level`: what those who are added may do; `levels`: what those on it may do from now on, by their numbers
          const { level, levels, room, roomLevel, ...b } = await body(), ids = (l: unknown) => (Array.isArray(l) ? l.filter((i): i is number => typeof i === 'number' && Number.isInteger(i)) : [])
          if (level !== undefined && !isWbLevel(level)) throw new No('level is 0 (look), 1 (comment), 2 (edit) or 3 (manage)')
          const set = Object.entries(obj(levels)).map(([k, n]) => { if (!/^\d{1,9}$/.test(k) || !isWbLevel(n)) throw new No('levels are numbers of agents, each with 0 (look), 1 (comment), 2 (edit) or 3 (manage)'); return [Number(k), n] as const })
          const before = w.list(null, { closed: true }).find((x) => x.id === id)
          if (level !== undefined) for (const i of ids(b.add)) if (w.me(i) && !before?.members.some((m) => m.creature === i)) await setLevel(i, id, level)
          let v = w.change(id, { ...b, ...(level === undefined ? {} : { level }) })
          for (const i of ids(b.remove)) if (c.ask && w.me(i)) await setLevel(i, id, null).catch(() => {})
          for (const [i, n] of set) { if (!v.members.some((m) => m.creature === i)) throw new No('it is not on this whiteboard', 404); const was = await setLevel(i, id, n); w.apart(id, i); w.levelSet(id, null, i, n, levelOr(was ?? undefined, before?.maker.creature === i)) }
          // `room`: a room of Talk is on it as one row, with `level` for all in it (look when left out); null takes it off with all who came with it
          if (room !== undefined) {
            const r = room === null ? null : typeof room === 'number' ? roomOf(room) : undefined
            if (r === undefined) throw new No('there is no such room in Talk, or it is closed', 404)
            const old = v.room === null || v.room === r?.id ? [] : w.withRoom(id), gone = v.room === null ? undefined : roomOf(v.room)
            if (old.length || (r === null && v.room !== null)) { const off = r === null ? w.withRoom(id) : old; if (off.length) w.change(id, { remove: off }); for (const i of off) await setLevel(i, id, null).catch(() => {}) }
            w.roomOn(id, r?.id ?? null, r?.name ?? gone?.name ?? '')
            if (r) { const lv = level ?? 0, missing = r.ids.filter((i) => w.joins(i) && !w.list(null, { closed: true }).find((x) => x.id === id)!.members.some((m) => m.creature === i)); for (const i of missing) await setLevel(i, id, lv); if (missing.length) w.change(id, { add: missing, level: lv, via: r.id }) }
          }
          if (roomLevel !== undefined) {
            if (!isWbLevel(roomLevel)) throw new No('roomLevel is 0 (look), 1 (comment), 2 (edit) or 3 (manage)')
            const now = w.list(null, { closed: true }).find((x) => x.id === id)!
            if (now.room === null) throw new No('no room of Talk is on this whiteboard', 409)
            for (const i of w.withRoom(id)) await setLevel(i, id, roomLevel)
            w.roomLevel(id, roomLevel, roomOf(now.room)?.name ?? '')
          }
          if (set.length || room !== undefined || roomLevel !== undefined) v = w.list(null, { closed: true }).find((x) => x.id === id)!
          c.log({ do: 'whiteboard-change', whiteboard: id, ...(b.closed === undefined ? {} : { closed: b.closed }), ...(ids(b.add).length ? { add: ids(b.add), ...(level === undefined ? {} : { level }) } : {}), ...(ids(b.remove).length ? { remove: ids(b.remove) } : {}), ...(set.length ? { levels: Object.fromEntries(set) } : {}) })
          return done({ whiteboard: await withLevels(v) })
        }
        case 'POST copy': {
          const v = w.copy(id)
          // the pictures are kept for the copy too, also when the first one is deleted
          for (const i of w.get(v.id, null)!.items) if (i.kind === 'picture') try { c.chat().hold(c.chat().filesBy([i.data.file], null), `whiteboard:${i.id}`) } catch { /* its file is gone already, as on the first */ }
          // what each may do on it is as on the first
          const levels = (await withLevels(w.list(null, { closed: true }).find((x) => x.id === id)!)).members
          for (const m of v.members) { const l = levels.find((x) => x.creature === m.creature)?.level; if (c.ask && isWbLevel(l)) await setLevel(m.creature, v.id, l) }
          c.log({ do: 'whiteboard-copy', whiteboard: v.id, from: id })
          return done({ whiteboard: await withLevels(v) })
        }
        case 'DELETE ': {
          const { members, things } = w.drop(id)
          // what was kept elsewhere for it goes too: the pictures on it, and what each could do there
          for (const i of things) c.chat().letGo(`whiteboard:${i}`)
          for (const i of members) if (c.ask) await setLevel(i, id, null).catch(() => {})
          c.log({ do: 'whiteboard-delete', whiteboard: id })
          return done()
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
        case 'POST items/n/back': return done({ item: w.putBack(id, null, n) })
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
        case 'PUT items/n/state': { const b = await body(); return done({ rev: w.setAppState(id, null, n, b.state ?? null, b.saw) }) }
        case 'POST items/n/answer': {
          const b = await body(), i = w.answer(id, n, b)
          c.log({ do: 'whiteboard-answer', whiteboard: id, section: n, ok: b.ok === true })
          return done({ item: i })
        }
        case 'POST comments': {
          // one that may only look could not answer
          const d = await body(), on = (await withLevels(w.get(id, null)!)).members as { creature: number; level?: number; never?: boolean }[]
          const { told, ...thread } = w.comment(id, null, d, on.filter((m) => m.never || (m.level ?? 2) < 1).map((m) => m.creature))
          c.log({ do: 'whiteboard-comment', whiteboard: id, to: told })
          return done({ thread, told })
        }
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
      c.json(res, err instanceof No ? err.status : 500, { ok: false, error: err instanceof No ? err.message : wentWrong(err, 'that failed'), ...(err instanceof No ? err.more : {}) })
      return true
    }
  }
  return {
    route,
    /** Those that are open, for the Access page. */
    open: () => all().list(null).map((v) => ({ id: v.id, name: v.title, on: v.members.map((m) => m.creature), maker: v.maker.creature, own: v.own !== null })),
    all,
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
