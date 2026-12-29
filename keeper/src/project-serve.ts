import type { IncomingMessage, ServerResponse } from 'node:http'
import { No, type Chat } from './chat.ts'
import type { AnyCommand } from './helper-client.ts'
import type { Result } from './helper.ts'
import type { Cost, Projects, Stretch } from './projects.ts'
import { stretchUse, type StretchUse } from './plan-use.ts'
import { openBrain } from './brain-read.ts'
import { readSmall, type How } from './role-serve.ts'

/** The projects of a team as its creatures reach them: under /project on the board's address, with the same token. One that is
 *  in none gets the answer of any address that is not there. */
export type ProjectServe = { projects: Projects; chat: Chat; how(id: number): How }

const MAX_BODY = 256 * 1024
const send = (res: ServerResponse, status: number, body: unknown) => { res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }); res.end(JSON.stringify(body)) }

export function projectForCreature(o: ProjectServe) {
  o.chat.lent = (id, by) => o.projects.lends(id, by)
  return async function route(id: number, req: IncomingMessage, res: ServerResponse): Promise<boolean> {
    const path = new URL(req.url ?? '/', 'http://board').pathname
    if (path !== '/project' && !path.startsWith('/project/')) return false
    try {
      const me = o.chat.me(id)
      if (me && req.method === 'POST' && path === '/project/begin') {
        const b = await readSmall(req, MAX_BODY), h = o.how(id)
        const { id: project, room, name, ...r } = o.projects.startOwn(me, b, h.state === 'awake' && h.since ? Date.parse(h.since) : null)
        // it stands in their talk from then on, at the time it began
        o.chat.keepCommand(room, name as string, { project })
        send(res, 200, r)
        return true
      }
      const seen = me && o.projects.seenBy(me)
      if (me && !seen && path === '/project/do') throw new No('you are in no project. For what your person asked of you alone use start_project; with others, propose_project', 409)
      if (!me || !seen) throw new No('not found', 404)
      const what = `${req.method} ${path}`
      if (what === 'GET /project') send(res, 200, seen)
      else if (what === 'POST /project/do') {
        const b = await readSmall(req, MAX_BODY), h = o.how(id)
        send(res, 200, o.projects.act(me, b, h.state === 'awake' && h.since ? Date.parse(h.since) : null))
      } else throw new No('not found', 404)
    } catch (err) {
      if (!(err instanceof No)) console.error('project:', err)
      send(res, err instanceof No ? err.status : 500, { error: err instanceof No ? err.message : 'that failed' })
    }
    return true
  }
}

type Ask = (c: AnyCommand, creature?: number) => Promise<Result>
/** What a stretch took of a plan, or of its time, by the brain of the one who worked; null when that cannot be read. */
export type Use = (w: Stretch) => StretchUse | null
export const useFrom = (brainOf: (creature: number) => string, now: () => number): Use => (w) => {
  let db
  try { db = openBrain(brainOf(w.creature)); return stretchUse(db, w, now()) } catch { return null } finally { db?.close() }
}
/** What stretches of work cost: from the relay through the helper, and what no price says from `use`. */
export const costsFrom = (ask: Ask, use: Use = () => null) => async (of: Stretch[]): Promise<Cost[]> => {
  const r = await ask({ do: 'project-spent', of })
  if (!r.ok || !r.workCosts) throw new Error(r.error ?? 'the helper failed')
  const by = new Map(of.map((w) => [w.id, w]))
  return r.workCosts.map((c) => {
    const w = by.get(c.id), u = w ? use(w) : null
    if (!u) return c
    // whoever has a price now can have worked on a plan before
    return { id: c.id, usd: c.usd + u.usd, counted: !u.plan && u.ms === 0 && (c.counted || u.usd > 0), week: u.week, ms: u.ms, ...(u.open ? { open: true } : {}) }
  })
}

/** What is looked at every minute: who is gone, what is still owed, what the work costs. */
export async function lookAfter(projects: Projects, ask: Ask, use?: Use): Promise<void> {
  projects.settle()
  projects.turns()
  const stopped = await projects.count(costsFrom(ask, use))
  for (const { project, who } of stopped) for (const l of who) {
    // its engine tells it as well; one from before that goes on until its own limit
    const r = await ask({ do: 'project-rest', why: `sent it to rest: what the project ${JSON.stringify(project)} may use is used up` }, l.creature)
    if (!r.ok) console.error(`creature ${l.creature} could not be sent to rest:`, r.error)
  }
}
