import type { IncomingMessage, ServerResponse } from 'node:http'
import type { ConnectionCommand } from './connections.ts'
import type { Result } from './helper.ts'

/** The addresses for connections. A secret goes to the helper and never comes back; only the fields named here are passed on. */
type Needs = {
  ask(c: ConnectionCommand): Promise<Result>
  json(res: ServerResponse, status: number, v: unknown): void
  readBody(req: IncomingMessage): Promise<unknown>
  withName(id: number): { id: number; name: string | null }
  log(payload: Record<string, unknown>): void
}
const ID = '([a-z0-9]{1,40})'
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {})

/** Whether it answered: GET and POST /api/connections, PATCH and DELETE of one, PUT .../creatures/<n> {give}, PUT /api/connections/creatures/<n> {asks}, POST .../test
 *  of a saved one and POST /api/connections/test of a form; the same without the last two for /api/connection-kinds. */
export function connectionPages({ ask, json, readBody, withName, log }: Needs) {
  /** The command an address and its body mean; null when there is none. */
  function commandOf(method: string, path: string, body: Record<string, unknown>): ConnectionCommand | null {
    if (method === 'POST' && path === '/api/connections') return { do: 'connection-add', set: body }
    if (method === 'POST' && path === '/api/connections/test') return { do: 'connection-test', set: body }
    if (method === 'POST' && path === '/api/connection-kinds') return { do: 'connection-kind-add', set: body }
    const kind = new RegExp(`^/api/connection-kinds/${ID}$`).exec(path)?.[1]
    if (kind) return method === 'PATCH' ? { do: 'connection-kind-change', id: kind, set: body } : method === 'DELETE' ? { do: 'connection-kind-remove', id: kind } : null
    const asker = /^\/api\/connections\/creatures\/(\d{1,4})$/.exec(path)?.[1]
    if (asker) return method === 'PUT' ? { do: 'connection-asks', creature: Number(asker), asks: body.asks } : null
    const [, id, test, creature] = new RegExp(`^/api/connections/${ID}(?:(/test)|/creatures/(\\d{1,4}))?$`).exec(path) ?? []
    if (!id) return null
    if (test) return method === 'POST' ? { do: 'connection-test', id } : null
    if (creature) return method === 'PUT' ? { do: 'connection-give', id, creature: Number(creature), give: body.give } : null
    return method === 'PATCH' ? { do: 'connection-change', id, set: body } : method === 'DELETE' ? { do: 'connection-remove', id } : null
  }

  return async function route(req: IncomingMessage, res: ServerResponse, path: string): Promise<boolean> {
    if (!/^\/api\/connection(s|-kinds)(\/|$)/.test(path)) return false
    const method = req.method ?? 'GET'
    const failed = (r: Result) => json(res, r.status ?? 502, { ok: false, error: r.error ?? 'the helper failed', ...(r.connect?.wrong ? { wrong: r.connect.wrong } : {}) })
    if (method === 'GET') {
      if (path === '/api/connection-kinds') {
        const r = await ask({ do: 'connection-kinds' })
        if (!r.ok || !r.connect?.kinds) failed(r)
        else json(res, 200, { kinds: r.connect.kinds })
        return true
      }
      if (path !== '/api/connections') return false
      const r = await ask({ do: 'connection-list' })
      if (!r.ok || !r.connect?.connections) failed(r)
      else json(res, 200, {
        connections: r.connect.connections.map((c) => ({ id: c.id, name: c.name, kind: c.kind, kindName: c.kindName, icon: c.icon, fields: c.fields, guide: c.guide, may: c.may, usable: c.usable, values: c.values, who: c.who.map(withName), test: c.test })),
        creatures: (r.connect.creatures ?? []).map((c) => ({ ...withName(c.creature), asks: c.asks, ...(c.old ? { old: true } : {}) })),
      })
      return true
    }
    if (!commandOf(method, path, {})) return false
    if (req.headers.origin === undefined) { json(res, 403, { ok: false, error: 'cross-origin request refused' }); return true }
    let body: Record<string, unknown> = {}
    try { if (method !== 'DELETE' && !path.endsWith('/test') || path === '/api/connections/test') body = obj(await readBody(req)) } catch (err) { json(res, 400, { ok: false, error: (err as Error).message }); return true }
    const c = commandOf(method, path, body)!
    const r = await ask(c)
    // only which one it is, never what was typed
    const x = r.connect?.about
    log({ do: c.do, ok: r.ok, ...(x ? { connection: x.name, kind: x.kind } : {}), ...(c.do === 'connection-give' ? { creature: c.creature, give: c.give === true } : c.do === 'connection-asks' ? { creature: c.creature, asks: c.asks === true } : {}), ...(r.error && !r.connect?.wrong ? { error: r.error } : {}) })
    if (!r.ok) failed(r)
    else json(res, 200, { ok: true, ...(x ? { id: x.id } : {}), ...(r.connect?.kind ? { kind: r.connect.kind } : {}), ...(r.connect?.test ? { test: r.connect.test } : {}), ...(r.connect?.note ? { note: r.connect.note } : {}) })
    return true
  }
}
