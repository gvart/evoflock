import type { IncomingMessage, ServerResponse } from 'node:http'
import { No } from './chat.ts'
import type { Result } from './helper.ts'
import type { Proof } from './jobs.ts'
import type { TrialCommand } from './trials.ts'
import type { Again } from './web-jobs.ts'
import type { Said } from './web-roles.ts'

/** The addresses of the lab for tests, training, check-ups and breeding. The helper does and decides all of it. */
type Needs = {
  ask(c: TrialCommand): Promise<Result>
  json(res: ServerResponse, status: number, v: unknown): void
  readBody(req: IncomingMessage, max?: number): Promise<unknown>
  /** in the log of the page for all, or in the one of the creature that was changed */
  log(payload: Record<string, unknown>, creature?: number): void
  /** the finished jobs, which this side keeps; without them the lab goes by its tests alone */
  jobs?: { proofs(): Record<number, Proof>; finished(): Again[]; asTest(ids: unknown, name: string): object }
  /** sends a .genome file */
  file(res: ServerResponse, r: Result): void
  /** asks the site where agents are shared to choose the seed of a benchmark; null when it does not */
  ticket?: (bench: string) => Promise<{ ticket: string; seed: string } | null>
  /** the benchmarks that the site where agents are shared signed, and the file of one; what they throw has a status */
  official?: { list(): Promise<object[]>; text(id: string): Promise<string> }
}
const MAX_TEST = 512 * 1024
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {})

export function trialPages({ ask, json, readBody, log, file, jobs, ticket, official }: Needs) {
  /** What jobs show; the lab goes on without it. */
  const proofs = (): Record<number, Proof> => { try { return jobs?.proofs() ?? {} } catch (err) { console.error('what finished jobs show could not be read:', (err as Error).message); return {} } }
  /** What is asked for at this address; null when there is nothing. */
  function commandOf(method: string, path: string, q: URLSearchParams, b: Record<string, unknown>): TrialCommand | null {
    const { do: _, id: __, ...said } = b, make = (c: object) => c as TrialCommand
    if (path === '/api/trials') return method === 'GET' ? { do: 'trial-list' } : method === 'POST' ? make({ do: 'trial-start', ...said, ...(b.kind === 'train' || b.kind === 'plan' ? { jobs: proofs() } : {}) }) : null
    if (path === '/api/trials/progress') return method === 'GET' ? { do: 'trial-progress' } : null
    const by = /^\/api\/trials\/of\/(\d{1,9})$/.exec(path)?.[1]
    if (by) return method === 'GET' ? { do: 'trial-own', by: Number(by) } : null
    if (path === '/api/trials/tests') return method === 'POST' ? { do: 'trial-test-add', test: jobs && Array.isArray(b.jobs) ? jobs.asTest(b.jobs, typeof b.name === 'string' && b.name.trim() ? b.name : 'Your finished jobs') : b } : null
    // `official` in the command is never what the page said: only a file that this side fetched and checked has it
    if (path === '/api/trials/packs') return method === 'POST' ? { do: 'trial-pack-add', text: b.text } : null
    if (path === '/api/trials/official') return method === 'GET' || method === 'POST' ? { do: 'trial-list' } : null
    const pk = /^\/api\/trials\/packs\/([a-z0-9-]{1,40})$/.exec(path)?.[1]
    if (pk) return method === 'DELETE' ? { do: 'trial-pack-remove', id: pk } : null
    const t = /^\/api\/trials\/tests\/([a-z0-9-]{1,40})$/.exec(path)?.[1]
    if (t) return method === 'GET' ? { do: 'trial-test-get', id: t } : method === 'DELETE' ? { do: 'trial-test-remove', id: t } : null
    const [, id, n, act] = /^\/api\/trials\/([a-f0-9]{12})(?:\/(\d{1,4}))?(?:\/(more|try|stop|keep|throw|retest|fresh|file|pair|judge))?$/.exec(path) ?? []
    if (!id) return null
    const child = Number(n)
    if (n !== undefined) return method !== 'GET' ? null : act === 'file' ? { do: 'trial-file', id, child, ...(q.get('name') ? { name: q.get('name') } : {}) } : act ? null : { do: 'trial-get', id, child }
    if (act === 'pair') return method === 'GET' ? { do: 'trial-pair', id } : null
    if (act) return method === 'POST' && act !== 'file' ? make({ do: `trial-${act}`, id, ...said }) : null
    return method === 'GET' ? { do: 'trial-get', id } : method === 'PUT' ? make({ do: 'trial-set', id, ...said }) : method === 'DELETE' ? { do: 'trial-drop', id } : null
  }
  /** Asks for it and keeps in the log what was done. */
  async function run(c: TrialCommand, get = false): Promise<{ r: Result; said: Said }> {
    const r = await ask(c), at = r.trial
    // never what was asked or answered; and what only says a price is no deed
    if (!get && !(r.ok && r.estimate && !at)) log({ do: c.do, ok: r.ok, ...('kind' in c && typeof c.kind === 'string' ? { kind: c.kind.slice(0, 20) } : {}), ...('id' in c ? { id: c.id } : at?.run || at?.test ? { id: at.run?.id ?? at.test?.id } : {}), ...(r.version ? { version: r.version } : {}), ...(r.error ? { error: r.error } : {}) }, r.creatureId)
    return { r, said: !r.ok ? { status: r.status ?? 502, body: { ok: false, error: r.error ?? 'the helper failed', ...r.noMind } }
      : { status: 200, body: { ok: true, ...at, ...(r.estimate ? { estimate: r.estimate } : {}), ...(r.leftOut ? { leftOut: r.leftOut } : {}), ...(r.creatureId !== undefined ? { creature: r.creatureId, version: r.version, kept: r.kept, ...(r.note ? { note: r.note } : {}) } : {}), ...(r.card ? { genome: r.card.id } : {}) } } }
  }
  /** Whether it was one of these addresses. */
  async function route(req: IncomingMessage, res: ServerResponse, path: string, q: URLSearchParams): Promise<boolean> {
    const method = req.method ?? 'GET'
    // not from the helper: what could be made into a test
    if (path === '/api/trials/jobs' && method === 'GET') { json(res, 200, { ok: true, jobs: jobs?.finished() ?? [] }); return true }
    if (!/^\/api\/trials(\/|$)/.test(path) || !commandOf(method, path, q, {})) return false
    const failed = (err: unknown) => { const e = err as { status?: number; message?: string }; json(res, typeof e.status === 'number' ? e.status : 502, { ok: false, error: e.message ?? 'the site did not answer' }) }
    // the official benchmarks: the list as the site signed it
    if (path === '/api/trials/official' && method === 'GET') { if (!official) { json(res, 200, { ok: true, packs: [] }); return true } try { json(res, 200, { ok: true, packs: await official.list() }) } catch (err) { failed(err) } return true }
    let b: Record<string, unknown> = {}
    if (method === 'POST' || method === 'PUT') try { b = obj(await readBody(req, MAX_TEST)) } catch (err) { json(res, 400, { ok: false, error: (err as Error).message }); return true }
    let c: TrialCommand
    if (path === '/api/trials/official') {
      if (!official || typeof b.id !== 'string' || !/^[a-z][a-z0-9-]{0,39}$/.test(b.id)) { json(res, 400, { ok: false, error: 'id must name an official benchmark' }); return true }
      let text: string
      try { text = await official.text(b.id) } catch (err) { failed(err); return true }
      const { said } = await run({ do: 'trial-pack-add', text, official: true })
      json(res, said.status, said.body); return true
    }
    try { c = commandOf(method, path, q, b)! } catch (err) { if (!(err instanceof No)) throw err; json(res, err.status, { ok: false, error: err.message }); return true }
    // a benchmark that really begins, with tasks nobody named: the site chooses them, when somebody is signed in there
    if (ticket && c.do === 'trial-start' && b.kind === 'bench' && b.start === true && b.seed === undefined && b.ticket === undefined && typeof b.bench === 'string') { const t = await ticket(b.bench); if (t) Object.assign(c, t) }
    const { r, said } = await run(c, method === 'GET')
    if (c.do === 'trial-progress' && r.trial?.progress) { const by = proofs(); for (const p of r.trial.progress) if (by[p.creature]) p.jobs = by[p.creature] }
    if (r.ok && c.do === 'trial-file') file(res, r)
    else json(res, said.status, said.body)
    return true
  }
  /** What was learned in a training: the real one gets it, or nobody. */
  const answer = async (id: string, yes: boolean): Promise<Said> => (await run({ do: yes ? 'trial-keep' : 'trial-throw', id })).said
  return { route, answer }
}
