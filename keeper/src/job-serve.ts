import type { IncomingMessage, ServerResponse } from 'node:http'
import { No, type Chat } from './chat.ts'
import type { Jobs } from './jobs.ts'
import { readSmall, type How } from './role-serve.ts'
import { wentWrong } from './full.ts'

/** Its jobs as a creature reaches them: under /job on the board's address, with the same token. One that has none gets the
 *  answer of any address that is not there. */
export type JobServe = { jobs: Jobs; chat: Chat; how(id: number): How; /** what one is good at, in its own words */ can?(id: number): string[]; /** one called another itself: as whom, whom, and the task's number */ called?(by: { creature: number; life: number }, who: number, job: number): void }

const MAX_BODY = 512 * 1024
const send = (res: ServerResponse, status: number, body: unknown) => { res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }); res.end(JSON.stringify(body)) }

export function jobForCreature(o: JobServe) {
  const others = o.chat.lent
  o.chat.lent = (id, by) => others?.(id, by) ?? o.jobs.lends(id, by)
  return async function route(id: number, req: IncomingMessage, res: ServerResponse): Promise<boolean> {
    const path = new URL(req.url ?? '/', 'http://board').pathname
    if (path !== '/job' && !path.startsWith('/job/')) return false
    try {
      const me = o.chat.me(id), seen = me && o.jobs.seenBy(me), what = `${req.method} ${path}`
      if (me && what === 'GET /job/agents') {
        const c = o.jobs.calledBy(me)
        if (!c) throw new No('not found', 404)
        send(res, 200, { ...c, agents: c.agents.map((a) => ({ ...a, can: (o.can?.(a.id) ?? []).map((t) => o.chat.readableFor(me, t)) })) })
        return true
      }
      if (me && what === 'POST /job/call') {
        const r = o.jobs.call(me, await readSmall(req, MAX_BODY))
        // one more try for a step of a project that this one is called for
        try { o.called?.(me, r.who as number, r.task as number) } catch (err) { console.error('job:', err) }
        send(res, 200, { ok: true, task: r.task })
        return true
      }
      if (!me || !seen) throw new No('not found', 404)
      if (what === 'GET /job') send(res, 200, seen)
      else if (what === 'POST /job/do') {
        const b = await readSmall(req, MAX_BODY), h = o.how(id)
        send(res, 200, o.jobs.act(me, b, h.state === 'awake' && h.since ? Date.parse(h.since) : null))
      } else throw new No('not found', 404)
    } catch (err) {
      if (!(err instanceof No)) console.error('job:', err)
      send(res, err instanceof No ? err.status : 500, { error: err instanceof No ? err.message : wentWrong(err, 'that failed') })
    }
    return true
  }
}
