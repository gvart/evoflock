import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Result } from './helper.ts'
import type { PackCommand } from './shared-packages.ts'

type Needs = {
  ask(c: PackCommand): Promise<Result>
  json(res: ServerResponse, status: number, v: unknown): void
  log(payload: Record<string, unknown>): void
}
const AT = '/api/packages'

/** The packages of npm and PyPI that all agents of this home share. GET /api/packages: which, and who uses them. DELETE
 *  /api/packages/<id> takes one set away, DELETE /api/packages/unused all that nobody uses. They come by agents asking for
 *  them (rights-serve.ts), never from here. */
export function packagePages({ ask, json, log }: Needs) {
  return async function route(req: IncomingMessage, res: ServerResponse, path: string): Promise<boolean> {
    if (path !== AT && !path.startsWith(`${AT}/`)) return false
    const id = path.slice(AT.length + 1), gone = req.method === 'DELETE' && /^([0-9a-f]{16}|unused)$/.test(id)
    if (!gone && !(req.method === 'GET' && !id)) { json(res, 404, { ok: false, error: 'not found' }); return true }
    if (gone) {
      const r = await ask({ do: 'packages-remove', ...(id === 'unused' ? {} : { id }) })
      try { log({ do: 'packages-remove', ok: r.ok, ...(r.error ? { error: r.error } : {}) }) } catch { /* it ran */ }
      if (!r.ok) { json(res, r.status ?? 502, { ok: false, error: r.error ?? 'the helper failed' }); return true }
    }
    const r = await ask({ do: 'packages-list' }), l = r.packs?.list
    if (!r.ok || !l) json(res, r.status ?? 502, { ok: false, error: r.error ?? 'the helper failed' })
    else json(res, 200, { ...l, busy: l.busy.length, sets: l.sets.map((s) => ({ ...s, by: s.by.map((b) => b.creature) })) })
    return true
  }
}
