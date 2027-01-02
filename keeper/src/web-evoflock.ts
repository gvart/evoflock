import type { IncomingMessage, ServerResponse } from 'node:http'
import type { AnyCommand } from './helper-client.ts'
import type { Result } from './helper.ts'
import { NotDone, parseSaid, refFrom, sameAgent, type Evoflock } from './evoflock.ts'
import { MAX_GENOME, parseGenome } from './genes.ts'
import { oddOf } from './genome-check.ts'
import { wentWrong } from './full.ts'

/** evoflock.com for the pages: /api/evoflock. The key of the account never comes out. */
export function evoflockRoutes(c: { site: Evoflock; ask(cmd: AnyCommand): Promise<Result>; json(res: ServerResponse, status: number, v: unknown): void; readBody(req: IncomingMessage, max?: number): Promise<unknown>; log(payload: Record<string, unknown>): void }) {
  const s = c.site
  const obj = (v: unknown): Record<string, unknown> => (typeof v === 'object' && v !== null && !Array.isArray(v) ? v as Record<string, unknown> : {})
  const body = async (req: IncomingMessage, max?: number) => { try { return await c.readBody(req, max) } catch (err) { throw new NotDone((err as Error).message) } }
  /** Lays the file with those that were brought. The same version is there only once. */
  async function bring(typed: unknown) {
    const { from, genome, pieces } = await s.fetch(typed), here = await c.ask({ do: 'genome-list' })
    const old = here.genomes?.find((g) => g.from && sameAgent(g.from, from) && g.from.version === from.version)
    if (old) { await lay(pieces); return { genome: old, again: true } }
    // asked for the newest, and offered one from before what is here already: the answer is not the site's newest, whoever gave it
    const newest = Math.max(0, ...(here.genomes ?? []).flatMap((g) => (g.from && sameAgent(g.from, from) ? [g.from.version] : [])))
    if (refFrom(typed)?.version == null && from.version < newest) throw new NotDone(`Version ${from.version} was offered as the newest of this agent, but version ${newest} is here already. It was not taken. Try again later.`, 502)
    const r = await c.ask({ do: 'genome-add', genome, from })
    c.log({ do: 'genome-add', ok: r.ok, from: `@${from.maker}/${from.agent}`, ...(r.card ? { id: r.card.id } : {}), ...(r.error ? { error: r.error } : {}) })
    if (!r.ok || !r.card) throw new NotDone(r.error ?? 'the helper failed', r.status ?? 400)
    await lay(pieces)
    return { genome: r.card }
  }
  async function lay(pieces: { sha256: string; data: Buffer }[]) {
    for (const p of pieces) { const r = await c.ask({ do: 'genome-piece-add', sha256: p.sha256, data: p.data.toString('base64') }); if (!r.ok) throw new NotDone(r.error ?? 'the helper failed', r.status ?? 400) }
  }
  const piece = async (sha256: string) => { const r = await c.ask({ do: 'genome-piece', sha256 }); if (!r.ok || r.data === undefined) throw new NotDone(r.error ?? 'the helper failed', r.status ?? 400); return Buffer.from(r.data, 'base64') }
  /** Sends what a finished benchmark of a brought agent came to, when it was taken on the tasks and the model its maker names. */
  async function confirm(run: unknown, genome: unknown) {
    if (typeof run !== 'string' || typeof genome !== 'string') throw new NotDone('run and genome must be named')
    const r = (await c.ask({ do: 'trial-get', id: run } as AnyCommand)).trial?.run as { kind?: string; state?: string; method?: number; bench: { id: string }; seed: string; times: number; on?: { id: string }; who: { key: string }[]; grades: { who: { adds: { adds: number; low: number; high: number } | null }[] } } | undefined
    const g = (await c.ask({ do: 'genome-list' })).genomes?.find((x) => x.id === genome), i = r?.who?.findIndex((w) => w.key === `g ${genome}`) ?? -1
    if (!r || r.kind !== 'bench' || !g?.from || i < 0) throw new NotDone('This is no benchmark of an agent from evoflock.com.', 404)
    const adds = r.grades.who[i]?.adds, model = r.on?.id.trim().toLowerCase().slice(0, 80)
    if (r.state !== 'done' || r.method !== 2 || !adds || !model) throw new NotDone('This benchmark is not finished, or the model did not take it alone. Only a finished one with the model alone says what the agent adds.', 409)
    const theirs = (g.benchmarks ?? []).find((b) => b.method === 2 && b.id === r.bench.id && b.on?.id.trim().toLowerCase() === model)
    if (!theirs || theirs.seed !== r.seed || r.times < 3) throw new NotDone(`Its maker measured it on other tasks or another model${theirs && r.times < 3 ? ', or more often' : ''}. Only the same tasks with the same model, each three times or more, confirm anything.`, 409)
    const said = await s.confirm({ maker: g.from.maker, agent: g.from.agent, version: g.from.version, bench: r.bench.id, model, seed: r.seed, times: r.times, adds: adds.adds, low: adds.low, high: adds.high })
    s.keepSent(run, said)
    c.log({ do: 'evoflock-confirm', ok: true, from: `@${g.from.maker}/${g.from.agent}`, fits: said.fits })
    return { ...said, theirs: { adds: theirs.adds, low: theirs.low, high: theirs.high } }
  }
  const DOES: Record<string, (req: IncomingMessage, q: URLSearchParams) => unknown> = {
    'GET ': () => s.view(),
    'POST /login': async (req) => { await s.begin(obj(await body(req)).fresh === true); return s.view() },
    'DELETE /login': () => { s.cancel(); return s.view() },
    'DELETE ': async () => { await s.out(); return s.view() },
    'GET /mine': async () => ({ agents: await s.mine() }),
    'GET /one': async (_req, q) => ({ agent: await s.one(q.get('of')) }),
    'GET /agent': async (_req, q) => ({ agent: await s.offer(q.get('at')) }),
    'GET /agents': async (_req, q) => s.find({ q: q.get('q'), tag: q.get('tag'), sort: q.get('sort'), page: q.get('page'), official: q.get('official') }),
    'GET /newer': async () => {
      const { agents, learned } = await s.newer(((await c.ask({ do: 'genome-list' })).genomes ?? []).flatMap((g) => (g.from ? [g.from] : [])))
      for (const l of learned) await c.ask({ do: 'genome-account', ...l })
      return { agents }
    },
    'POST /bring': async (req) => bring(obj(await body(req)).at),
    'GET /confirms': () => ({ sent: s.sent() }),
    'POST /confirm': async (req) => { const o = obj(await body(req)); return confirm(o.run, o.genome) },
    // which lines of a file to look at twice: before it is published it is read as the site has it, and marked as any file here
    'POST /marks': async (req) => { const g = obj(await body(req, MAX_GENOME + 1024)).genome; try { return { odd: oddOf(parseGenome(g)) } } catch (err) { throw new NotDone((err as Error).message) } },
    'POST /share': async (req, q) => {
      const v = await body(req, MAX_GENOME + 64 * 1024), o = obj(v)
      const review = 'genome' in o ? await s.share(o.genome, q.get('agent'), parseSaid(o), piece) : await s.share(v, q.get('agent'), undefined, piece)
      // upload: by this the desktop app finds it on the site
      return { review, upload: review.slice(review.lastIndexOf('/') + 1) }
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
      c.json(res, err instanceof NotDone ? err.status : 500, { ok: false, error: err instanceof NotDone ? err.message : wentWrong(err, 'it failed; the log has the details') })
    }
    return true
  }
}
