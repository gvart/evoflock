import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Result } from './helper.ts'
import type { TrialCommand } from './trials.ts'

/** The addresses of the lab for tests, training, check-ups and breeding. The helper does and decides all of it. */
type Needs = {
  ask(c: TrialCommand): Promise<Result>
  json(res: ServerResponse, status: number, v: unknown): void
  readBody(req: IncomingMessage, max?: number): Promise<unknown>
  /** in the log of the page for all, or in the one of the creature that was changed */
  log(payload: Record<string, unknown>, creature?: number): void
  /** sends a .genome file */
  file(res: ServerResponse, r: Result): void
}
const MAX_TEST = 512 * 1024
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {})

export function trialPages({ ask, json, readBody, log, file }: Needs) {
  /** What is asked for at this address; null when there is nothing. */
  function commandOf(method: string, path: string, q: URLSearchParams, b: Record<string, unknown>): TrialCommand | null {
    const { do: _, id: __, ...said } = b, make = (c: object) => c as TrialCommand
    if (path === '/api/trials') return method === 'GET' ? { do: 'trial-list' } : method === 'POST' ? make({ do: 'trial-start', ...said }) : null
    if (path === '/api/trials/tests') return method === 'POST' ? { do: 'trial-test-add', test: b } : null
    const t = /^\/api\/trials\/tests\/([a-z0-9-]{1,40})$/.exec(path)?.[1]
    if (t) return method === 'GET' ? { do: 'trial-test-get', id: t } : method === 'DELETE' ? { do: 'trial-test-remove', id: t } : null
    const [, id, n, act] = /^\/api\/trials\/([a-f0-9]{12})(?:\/(\d{1,4}))?(?:\/(more|try|stop|keep|throw|retest|fresh|file))?$/.exec(path) ?? []
    if (!id) return null
    const child = Number(n)
    if (n !== undefined) return method !== 'GET' ? null : act === 'file' ? { do: 'trial-file', id, child, ...(q.get('name') ? { name: q.get('name') } : {}) } : act ? null : { do: 'trial-get', id, child }
    if (act) return method === 'POST' && act !== 'file' ? make({ do: `trial-${act}`, id, ...said }) : null
    return method === 'GET' ? { do: 'trial-get', id } : method === 'PUT' ? make({ do: 'trial-set', id, ...said }) : method === 'DELETE' ? { do: 'trial-drop', id } : null
  }
  /** Whether it was one of these addresses. */
  return async function route(req: IncomingMessage, res: ServerResponse, path: string, q: URLSearchParams): Promise<boolean> {
    const method = req.method ?? 'GET'
    if (!/^\/api\/trials(\/|$)/.test(path) || !commandOf(method, path, q, {})) return false
    let b: Record<string, unknown> = {}
    if (method === 'POST' || method === 'PUT') try { b = obj(await readBody(req, MAX_TEST)) } catch (err) { json(res, 400, { ok: false, error: (err as Error).message }); return true }
    const c = commandOf(method, path, q, b)!, r = await ask(c), at = r.trial
    // never what was asked or answered; and what only says a price is no deed
    if (method !== 'GET' && !(r.ok && r.estimate && !at)) log({ do: c.do, ok: r.ok, ...('kind' in c && typeof c.kind === 'string' ? { kind: c.kind.slice(0, 20) } : {}), ...('id' in c ? { id: c.id } : at?.run || at?.test ? { id: at.run?.id ?? at.test?.id } : {}), ...(r.version ? { version: r.version } : {}), ...(r.error ? { error: r.error } : {}) }, r.creatureId)
    if (!r.ok) json(res, r.status ?? 502, { ok: false, error: r.error ?? 'the helper failed' })
    else if (c.do === 'trial-file') file(res, r)
    else json(res, 200, { ok: true, ...at, ...(r.estimate ? { estimate: r.estimate } : {}), ...(r.creatureId !== undefined ? { creature: r.creatureId, version: r.version, kept: r.kept, ...(r.note ? { note: r.note } : {}) } : {}) })
    return true
  }
}
