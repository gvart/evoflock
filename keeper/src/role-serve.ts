import type { IncomingMessage, ServerResponse } from 'node:http'
import { openBrain } from './brain-read.ts'
import { paysOf } from './plan-use.ts'
import { No, type Chat, type People } from './chat.ts'
import type { Result } from './helper.ts'
import type { AnyCommand } from './helper-client.ts'
import type { Board } from './board.ts'
import { boardsOf, pickOf, readFor, roomsOf, type Reading } from './role-read.ts'
import { holdsOf, type Holds } from './reach.ts'
import { READS, type ActView, type MyRole, type Read, type RoleCommand } from './roles.ts'
import { wentWrong } from './full.ts'

/** A role as its creature reaches it: under /role on the board's address, with the same token. The helper decides every time
 *  whether it has one and what it may do; here is only what the helper does not do itself: seeing how they are, reading, the
 *  chat and the boards. One without a role gets the answer of any address that is not there. */
export type RoleServe = {
  people: People
  chat: Chat
  board: Board
  ask(c: AnyCommand): Promise<Result>
  mind: Reading['mind']
  how(id: number): How
}
/** How somebody is, in what can be seen from outside: no thought, no word and no file of its own is in it. */
export type How = { state: 'awake' | 'long sleep' | 'asleep' | 'paused' | 'stopped' | 'unknown'; /** in this state since */ since: string | null; wakesAt: string | null; lastWakeEnded: string | null; wakesToday: number; costTodayUsd: number; /** the part of its plan's week it used today, where it thinks with one */ planWeekToday?: number; /** what keeps it from thinking now, in words */ cantThink?: string }

/** A person can give so much more room for files, in percent of what everyone has. */
const MOST_ROOM = 1000
const MIN = 60_000, STOPPED_AFTER = 20 * MIN
const iso = (t: unknown) => (typeof t === 'number' && Number.isFinite(t) && Math.abs(t) < 8e15 ? new Date(t).toISOString() : null)
/** `status` in the words of its brain, which it can write itself: only the known ones are passed on. */
const ENDS = new Set(['rested', 'unfinished', 'interrupted', 'limit', 'error'])

const HOLDS: Record<Holds['why'], string> = {
  signin: 'it is not signed in to its model, so it cannot think until your person signs it in under App settings, Models',
  model: 'it has no model that works, so it cannot think until your person gives it another one',
  busy: 'its model gives no answer just now, and it tries again by itself', usage: 'its plan is used up for now',
  minutes: 'it was awake as long as it may be today', money: 'its money for today is used up',
}
export function howIs(brain: string, paused: boolean, now: number, comes = false): How {
  let db
  const nothing: How = { state: paused ? 'paused' : 'unknown', since: null, wakesAt: null, lastWakeEnded: null, wakesToday: 0, costTodayUsd: 0 }
  try {
    db = openBrain(brain)
    const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null)
    const last = db.prepare('SELECT * FROM wakes ORDER BY id DESC LIMIT 1').get()
    const next = db.prepare('SELECT next_wake_at AS at FROM wakes WHERE next_wake_at IS NOT NULL ORDER BY id DESC LIMIT 1').get()?.at
    const holds = holdsOf(String(db.prepare("SELECT value FROM state WHERE key = 'holds'").get()?.value ?? ''))
    const alive = Number(db.prepare("SELECT value FROM state WHERE key = 'aliveAt'").get()?.value) || null
    const midnight = new Date(now).setHours(0, 0, 0, 0)
    const today = db.prepare(`SELECT count(*) AS n, coalesce(sum(CASE WHEN paid = 'money' THEN cost_usd END), 0) AS cost, sum(CASE WHEN paid = 'plan' THEN coalesce(week_delta, 0) END) AS week FROM (SELECT *, ${paysOf(db)} AS paid FROM wakes WHERE started_at >= ?)`).get(midnight)
    const runs = last !== undefined && last.ended_at === null
    const state = !comes && alive !== null && now - alive > STOPPED_AFTER ? 'stopped' : paused ? 'paused' : runs ? (last.kind === 'sleep' ? 'long sleep' : 'awake') : 'asleep'
    return { state, since: iso(state === 'stopped' ? alive : runs ? last.started_at : last?.ended_at), wakesAt: state === 'asleep' && !comes ? iso(num(next)) : null, lastWakeEnded: typeof last?.status === 'string' && ENDS.has(last.status) ? last.status : null,
      wakesToday: num(today?.n) ?? 0, costTodayUsd: Math.round((num(today?.cost) ?? 0) * 100) / 100, ...(num(today?.week) === null ? {} : { planWeekToday: Math.round(num(today!.week)! * 1000) / 1000 }), ...(holds && !runs ? { cantThink: HOLDS[holds.why] } : {}) }
  } catch { return nothing } finally { db?.close() }
}

/** How its wakes ended that began after that, newest first; [] when that cannot be read. */
export function endedSince(brain: string, since: number): string[] {
  let db
  try {
    db = openBrain(brain)
    return db.prepare('SELECT status FROM wakes WHERE started_at > ? AND ended_at IS NOT NULL ORDER BY id DESC LIMIT 20').all(since).map((w) => String(w.status))
  } catch { return [] } finally { db?.close() }
}

/** What the caller has to do when the helper answered `yours`; what came of it is told to the helper. */
export async function doYours(a: ActView, o: { chat: Chat; people: People; /** null: there are none here */ boards<T>(fn: (b: Board) => T): T | null; tell(c: RoleCommand): Promise<Result> }): Promise<Result> {
  const { chat, people, tell } = o
  let error: string | undefined
  try {
    const life = a.by === null ? null : people.life(a.by), me = life && !life.alone ? { creature: a.by!, life: life.id } : null
    // a person may do it to anyone; a role reaches those it looks after now, which may be others than when it asked
    const role = a.by === null ? null : (await tell({ do: 'role-mine', by: a.by })).role?.mine
    if (a.by !== null && (!me || !role)) throw new No('that cannot be done', 409)
    chat.settle()
    if (a.tool === 'remind' && me) chat.remindAs(me, a.target, a.words ?? '')
    else if (a.tool === 'room') chat.giveRoom(a.target!, a.percent!, role ? role.most.percent : MOST_ROOM)
    else if (a.tool === 'join' && role) {
      const room = roomsOf(chat, a.by!, role.over).find((r) => r.id === a.pick)
      if (!room) throw new No('there is no room like that for you any more', 409)
      if (room.with.includes(a.target!)) throw new No('it is in that room already', 409)
      chat.changeRoom(Number(room.id), { add: [a.target] })
    } else if (a.tool === 'board' && role) {
      if (o.boards((b) => { const x = boardsOf(b, a.by!, role.over).find((y) => y.id === a.pick); if (x) b.closeBoard(Number(x.id)); return x !== undefined }) !== true) throw new No('there is no board like that for you any more', 409)
    } else throw new No('that cannot be done', 409)
  } catch (err) {
    if (!(err instanceof No)) console.error('what a role does in the chat or on a board:', err)
    error = err instanceof No ? err.message : 'the chat or the boards failed'
  }
  return tell({ do: 'role-done', id: a.id, ok: error === undefined, ...(error === undefined ? {} : { error }) })
}

const send = (res: ServerResponse, status: number, body: unknown) => { res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }); res.end(JSON.stringify(body)) }
/** The body of a small request of a creature. */
export async function readSmall(req: IncomingMessage, max = 8 * 1024): Promise<Record<string, unknown>> {
  const parts: Buffer[] = []
  let size = 0
  for await (const c of req) { size += (c as Buffer).length; if (size > max) throw new No('that is too long', 413); parts.push(c as Buffer) }
  let v: unknown
  try { v = JSON.parse(Buffer.concat(parts).toString('utf8') || '{}') } catch { throw new No('the body must be JSON') }
  return v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : {}
}

export function roleForCreature(o: RoleServe) {
  const nameOf = (id: number) => o.people.name(id) ?? o.people.role?.(id) ?? `number ${id}`
  const said = (r: Result): Result => { if (!r.ok) throw new No(r.status && r.status < 500 ? r.error ?? 'that was refused' : 'that cannot be done right now', r.status ?? 503); return r }
  const mine = async (id: number): Promise<MyRole> => { const m = said(await o.ask({ do: 'role-mine', by: id })).role?.mine; if (!m) throw new No('not found', 404); return m }
  const told = (a: ActView) => ({ id: a.id, do: a.tool === 'pause' && a.off ? 'go' : a.tool, creature: a.target === null ? null : nameOf(a.target), ...(a.percent ? { percent: a.percent } : {}), ...(a.named ? { what: a.named } : {}), state: a.state, say: a.say, askedAt: iso(a.at), answeredAt: iso(a.answeredAt), answered: a.answeredAt })
  /** By name or number, and only among those it looks after: for any other it is as if nobody were there. */
  function whom(m: MyRole, v: unknown): number {
    if (typeof v === 'number' || (typeof v === 'string' && /^\d{1,4}$/.test(v.trim()))) { const n = Number(v); if (m.over.includes(n)) return n }
    const name = typeof v === 'string' ? v.trim().toLowerCase() : ''
    const found = m.over.filter((id) => nameOf(id).toLowerCase() === name)
    if (found.length > 1) throw new No(`more than one has that name: say the number, ${found.join(' or ')}`, 409)
    if (found.length === 0) throw new No('you look after nobody like that. You can ask for that with ask_permission', 403)
    return found[0]!
  }
  return async function route(id: number, req: IncomingMessage, res: ServerResponse): Promise<boolean> {
    const path = new URL(req.url ?? '/', 'http://board').pathname
    if (path !== '/role' && !path.startsWith('/role/')) return false
    try {
      const m = await mine(id).catch((err) => {
        // it has the tools all the same, as it can be allowed something in the middle of a wake
        if (err instanceof No && err.status === 404 && path !== '/role') throw new No('your person has not allowed you that yet. You can ask for it with ask_permission', 403)
        throw err
      }), what = `${req.method} ${path}`
      if (what === 'GET /role') {
        // from here on it knows that they are there
        const me = o.people.life(id)
        const over = m.over.flatMap((n) => { const l = o.people.life(n); if (l && me) o.chat.meet([{ creature: id, life: me.id }, { creature: n, life: l.id }], 'role'); return l ? [{ id: n, name: nameOf(n) }] : [] })
        send(res, 200, { role: { name: m.name, job: m.job }, may: m.tools, ...(m.just ? { just: true } : {}), most: m.most, stopped: m.stopped, over, answers: m.answers.map(told) })
      } else if (what === 'GET /role/how') {
        if (m.tools.how !== 'alone') throw new No('your role does not let you do that', 403)
        if (m.stopped) throw new No('your person has stopped all helpers for now', 403)
        send(res, 200, { creatures: m.over.map((n) => ({ id: n, name: nameOf(n), ...o.how(n) })) })
      } else if (what === 'GET /role/choices') {
        // what it may choose from, for the tools it has
        const q = new URL(req.url!, 'http://board').searchParams.get('creature'), has = (t: keyof MyRole['tools']) => m.tools[t] !== undefined
        if (m.stopped) throw new No('your person has stopped all helpers for now', 403)
        const c = said(await o.ask({ do: 'role-choices', by: id, ...(q === null ? {} : { target: whom(m, q) }) })).role!.choices!
        o.chat.settle()
        send(res, 200, { ...c, ...(c.versions ? { versions: c.versions.map((v) => ({ ...v, at: iso(v.at) })) } : {}),
          ...(has('join') ? { rooms: roomsOf(o.chat, id, m.over).map((r) => ({ ...r, with: r.with.map(nameOf) })) } : {}), ...(has('board') ? { boards: boardsOf(o.board, id, m.over) } : {}) })
      } else if (what === 'POST /role/read') {
        const b = await readSmall(req), target = whom(m, b.creature), me = o.people.life(id)
        if (!READS.includes(b.what as Read) || !me) throw new No(`what to read must be one of ${READS.join(', ')}`)
        const a = said(await o.ask({ do: 'role-act', by: id, act: { tool: b.what, target, ...(b.why === undefined ? {} : { why: b.why }) } })).role!.act!
        if (a.state !== 'done') return send(res, 200, told(a)), true
        send(res, 200, { state: 'done', creature: nameOf(target), read: await readFor({ creature: id, life: me.id }, target, b.what as Read, b, o) })
      } else if (what === 'POST /role/do') {
        const b = await readSmall(req), go = b.do === 'go', alone = b.do === 'computer' || b.do === 'board' || b.do === 'born'
        if (READS.includes(b.do as Read)) throw new No('that is read, not done')
        const other = b.do === 'breed' ? whom(m, b.what) : null
        const place = other !== null ? { id: String(other), name: nameOf(other) } : b.do === 'join' ? pickOf(roomsOf(o.chat, id, m.over), b.what, 'room') : b.do === 'board' ? pickOf(boardsOf(o.board, id, m.over), b.what, 'board') : null
        const act = { tool: go ? 'pause' : b.do, ...(alone ? {} : { target: b.do === 'own' ? id : whom(m, b.creature) }), ...(place ? { pick: place.id, named: place.name } : b.what === undefined ? {} : { pick: b.what }), ...(b.days === undefined ? {} : { days: b.days }), ...(go ? { off: true } : {}), ...(b.why === undefined ? {} : { why: b.why }), ...(b.percent === undefined ? {} : { percent: b.percent }), ...(b.words === undefined ? {} : { words: b.words }) }
        let r = said(await o.ask({ do: 'role-act', by: id, act }))
        if (r.role?.yours) r = said(await doYours(r.role.act!, { chat: o.chat, people: o.people, boards: (fn) => fn(o.board), tell: o.ask }))
        const a = r.role!.act!
        if (a.state === 'failed') throw new No(a.say ?? 'it could not be done', 409)
        send(res, 200, told(a))
      } else throw new No('not found', 404)
    } catch (err) {
      if (!(err instanceof No)) console.error('role:', err)
      send(res, err instanceof No ? err.status : 500, { error: err instanceof No ? err.message : wentWrong(err, 'that failed') })
    }
    return true
  }
}
