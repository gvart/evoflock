import type { IncomingMessage, ServerResponse } from 'node:http'
import { openBrain } from './brain-read.ts'
import { No, type Chat, type People } from './chat.ts'
import type { Result } from './helper.ts'
import type { ActView, MyRole, RoleCommand } from './roles.ts'

/** A role as its creature reaches it: under /role on the board's address, with the same token. The helper decides every time
 *  whether it has one and what it may do; here is only what the helper does not do itself: seeing how they are, and the
 *  chat. One without a role gets the answer of any address that is not there. */
export type RoleServe = {
  people: People
  chat: Chat
  ask(c: RoleCommand): Promise<Result>
  how(id: number): How
}
/** How somebody is, in what can be seen from outside: no thought, no word and no file of its own is in it. */
export type How = { state: 'awake' | 'long sleep' | 'asleep' | 'paused' | 'stopped' | 'unknown'; /** in this state since */ since: string | null; wakesAt: string | null; lastWakeEnded: string | null; wakesToday: number; costTodayUsd: number }

const MIN = 60_000, STOPPED_AFTER = 20 * MIN
const iso = (t: unknown) => (typeof t === 'number' && Number.isFinite(t) && Math.abs(t) < 8e15 ? new Date(t).toISOString() : null)
/** `status` in the words of its brain, which it can write itself: only the known ones are passed on. */
const ENDS = new Set(['rested', 'unfinished', 'interrupted', 'limit', 'error'])

export function howIs(brain: string, paused: boolean, now: number): How {
  let db
  const nothing: How = { state: paused ? 'paused' : 'unknown', since: null, wakesAt: null, lastWakeEnded: null, wakesToday: 0, costTodayUsd: 0 }
  try {
    db = openBrain(brain)
    const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null)
    const last = db.prepare('SELECT * FROM wakes ORDER BY id DESC LIMIT 1').get()
    const next = db.prepare('SELECT next_wake_at AS at FROM wakes WHERE next_wake_at IS NOT NULL ORDER BY id DESC LIMIT 1').get()?.at
    const alive = Number(db.prepare("SELECT value FROM state WHERE key = 'aliveAt'").get()?.value) || null
    const midnight = new Date(now).setHours(0, 0, 0, 0)
    const today = db.prepare("SELECT count(*) AS n, coalesce(sum(cost_usd), 0) AS cost FROM wakes WHERE started_at >= ?").get(midnight)
    const runs = last !== undefined && last.ended_at === null
    const state = alive !== null && now - alive > STOPPED_AFTER ? 'stopped' : paused ? 'paused' : runs ? (last.kind === 'sleep' ? 'long sleep' : 'awake') : 'asleep'
    return { state, since: iso(state === 'stopped' ? alive : runs ? last.started_at : last?.ended_at), wakesAt: state === 'asleep' ? iso(num(next)) : null, lastWakeEnded: typeof last?.status === 'string' && ENDS.has(last.status) ? last.status : null,
      wakesToday: num(today?.n) ?? 0, costTodayUsd: Math.round((num(today?.cost) ?? 0) * 100) / 100 }
  } catch { return nothing } finally { db?.close() }
}

/** What the caller has to do when the helper answered `yours`; what came of it is told to the helper. */
export async function doYours(a: ActView, chat: Chat, people: People, tell: (c: RoleCommand) => Promise<Result>): Promise<Result> {
  let error: string | undefined
  try {
    const life = a.by === null ? null : people.life(a.by), me = life && !life.alone ? { creature: a.by!, life: life.id } : null
    if (a.tool !== 'remind' || !me) throw new No('that cannot be done', 409)
    chat.settle()
    chat.remindAs(me, a.target, a.words ?? '')
  } catch (err) {
    if (!(err instanceof No)) console.error('a reminder:', err)
    error = err instanceof No ? err.message : 'the chat failed'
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
  const nameOf = (id: number) => o.people.name(id) ?? `number ${id}`
  const said = (r: Result): Result => { if (!r.ok) throw new No(r.status && r.status < 500 ? r.error ?? 'that was refused' : 'that cannot be done right now', r.status ?? 503); return r }
  const mine = async (id: number): Promise<MyRole> => { const m = said(await o.ask({ do: 'role-mine', by: id })).role?.mine; if (!m) throw new No('not found', 404); return m }
  const told = (a: ActView) => ({ id: a.id, do: a.tool === 'pause' && a.off ? 'go' : a.tool, creature: nameOf(a.target), ...(a.percent ? { percent: a.percent } : {}), state: a.state, say: a.say, askedAt: iso(a.at), answeredAt: iso(a.answeredAt), answered: a.answeredAt })
  /** By name or number, and only among those it looks after: for any other it is as if nobody were there. */
  function whom(m: MyRole, v: unknown): number {
    if (typeof v === 'number' || (typeof v === 'string' && /^\d{1,4}$/.test(v.trim()))) { const n = Number(v); if (m.over.includes(n)) return n }
    const name = typeof v === 'string' ? v.trim().toLowerCase() : ''
    const found = m.over.filter((id) => nameOf(id).toLowerCase() === name)
    if (found.length > 1) throw new No(`more than one has that name: say the number, ${found.join(' or ')}`, 409)
    if (found.length === 0) throw new No('you look after nobody like that', 403)
    return found[0]!
  }
  return async function route(id: number, req: IncomingMessage, res: ServerResponse): Promise<boolean> {
    const path = new URL(req.url ?? '/', 'http://board').pathname
    if (path !== '/role' && !path.startsWith('/role/')) return false
    try {
      const m = await mine(id), what = `${req.method} ${path}`
      if (what === 'GET /role') {
        // from here on it knows that they are there
        const me = o.people.life(id)
        const over = m.over.flatMap((n) => { const l = o.people.life(n); if (l && me) o.chat.meet([{ creature: id, life: me.id }, { creature: n, life: l.id }], 'role'); return l ? [{ id: n, name: nameOf(n) }] : [] })
        send(res, 200, { role: { name: m.name, job: m.job }, may: m.tools, most: m.most, stopped: m.stopped, over, answers: m.answers.map(told) })
      } else if (what === 'GET /role/how') {
        if (m.tools.how !== 'alone') throw new No('your role does not let you do that', 403)
        if (m.stopped) throw new No('your person has stopped all helpers for now', 403)
        send(res, 200, { creatures: m.over.map((n) => ({ id: n, name: nameOf(n), ...o.how(n) })) })
      } else if (what === 'POST /role/do') {
        const b = await readSmall(req), go = b.do === 'go'
        const act = { tool: go ? 'pause' : b.do, target: whom(m, b.creature), ...(go ? { off: true } : {}), ...(b.why === undefined ? {} : { why: b.why }), ...(b.percent === undefined ? {} : { percent: b.percent }), ...(b.words === undefined ? {} : { words: b.words }) }
        let r = said(await o.ask({ do: 'role-act', by: id, act }))
        if (r.role?.yours) r = said(await doYours(r.role.act!, o.chat, o.people, o.ask))
        const a = r.role!.act!
        if (a.state === 'failed') throw new No(a.say ?? 'it could not be done', 409)
        send(res, 200, told(a))
      } else throw new No('not found', 404)
    } catch (err) {
      if (!(err instanceof No)) console.error('role:', err)
      send(res, err instanceof No ? err.status : 500, { error: err instanceof No ? err.message : 'that failed' })
    }
    return true
  }
}
