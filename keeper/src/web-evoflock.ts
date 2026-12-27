import type { IncomingMessage, ServerResponse } from 'node:http'
import type { AnyCommand } from './helper-client.ts'
import type { Result } from './helper.ts'
import { NotDone, parseSaid, refFrom, type Evoflock } from './evoflock.ts'
import { MAX_GENOME } from './genes.ts'

/** evoflock.com for the pages: /api/evoflock. The key of the account never comes out. */
export function evoflockRoutes(c: { site: Evoflock; ask(cmd: AnyCommand): Promise<Result>; json(res: ServerResponse, status: number, v: unknown): void; readBody(req: IncomingMessage, max?: number): Promise<unknown>; log(payload: Record<string, unknown>): void }) {
  const s = c.site
  const obj = (v: unknown): Record<string, unknown> => (typeof v === 'object' && v !== null && !Array.isArray(v) ? v as Record<string, unknown> : {})
  const body = async (req: IncomingMessage, max?: number) => { try { return await c.readBody(req, max) } catch (err) { throw new NotDone((err as Error).message) } }
  /** Lays the file with those that were brought. The same version is there only once. */
  async function bring(typed: unknown) {
    const { from, genome } = await s.fetch(typed), here = await c.ask({ do: 'genome-list' })
    const old = here.genomes?.find((g) => g.from?.maker === from.maker && g.from.agent === from.agent && g.from.version === from.version)
    if (old) return { genome: old, again: true }
    // asked for the newest, and offered one from before what is here already: the answer is not the site's newest, whoever gave it
    const newest = Math.max(0, ...(here.genomes ?? []).flatMap((g) => (g.from?.maker === from.maker && g.from.agent === from.agent ? [g.from.version] : [])))
    if (refFrom(typed)?.version == null && from.version < newest) throw new NotDone(`Version ${from.version} was offered as the newest of this agent, but version ${newest} is here already. It was not taken. Try again later.`, 502)
    const r = await c.ask({ do: 'genome-add', genome, from })
    c.log({ do: 'genome-add', ok: r.ok, from: `@${from.maker}/${from.agent}`, ...(r.card ? { id: r.card.id } : {}), ...(r.error ? { error: r.error } : {}) })
    if (!r.ok || !r.card) throw new NotDone(r.error ?? 'the helper failed', r.status ?? 400)
    return { genome: r.card }
  }
  const DOES: Record<string, (req: IncomingMessage, q: URLSearchParams) => unknown> = {
    'GET ': () => s.view(),
    'POST /login': async (req) => { await s.begin(obj(await body(req)).fresh === true); return s.view() },
    'DELETE /login': () => { s.cancel(); return s.view() },
    'DELETE ': async () => { await s.out(); return s.view() },
    'GET /mine': async () => ({ agents: await s.mine() }),
    'GET /agent': async (_req, q) => ({ agent: await s.offer(q.get('at')) }),
    'GET /agents': async (_req, q) => s.find({ q: q.get('q'), tag: q.get('tag'), sort: q.get('sort'), page: q.get('page'), official: q.get('official') }),
    'GET /newer': async () => ({ agents: await s.newer(((await c.ask({ do: 'genome-list' })).genomes ?? []).flatMap((g) => (g.from ? [g.from] : []))) }),
    'POST /bring': async (req) => bring(obj(await body(req)).at),
    'POST /share': async (req, q) => {
      const v = await body(req, MAX_GENOME + 64 * 1024), o = obj(v)
      return { review: 'genome' in o ? await s.share(o.genome, q.get('agent'), parseSaid(o)) : await s.share(v, q.get('agent')) }
    },
  }
  return async (req: IncomingMessage, res: ServerResponse, path: string, q: URLSearchParams): Promise<boolean> => {
    if (path !== '/api/evoflock' && !path.startsWith('/api/evoflock/')) return false
    const method = req.method ?? 'GET', does = `${method} ${path.slice('/api/evoflock'.length)}`
    try {
      if (!Object.hasOwn(DOES, does)) throw new NotDone('not found', 404)
      if (method !== 'GET' && req.headers.origin === undefined) throw new NotDone('cross-origin request refused', 403)
      c.json(res, 200, { ok: true, ...await DOES[does]!(req, q) as object })
    } catch (err) {
      if (!(err instanceof NotDone)) console.error('web: evoflock', err)
      c.json(res, err instanceof NotDone ? err.status : 500, { ok: false, error: err instanceof NotDone ? err.message : 'it failed; the log has the details' })
    }
    return true
  }
}
