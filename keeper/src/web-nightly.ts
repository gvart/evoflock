import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Result } from './helper.ts'
import type { NightlyCommand } from './nightly.ts'
import { addressHere, type Keeping } from './s3-serve.ts'

type Needs = {
  ask(c: NightlyCommand): Promise<Result>
  json(res: ServerResponse, status: number, v: unknown): void
  readBody(req: IncomingMessage): Promise<unknown>
  log(payload: Record<string, unknown>): void
  /** what this home keeps for another one */
  keeping: Keeping
}
const AT = '/api/nightly'
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {})

/** The home, saved every night. GET /api/nightly: how it stands. POST {place, password, over} chooses where and begins; PATCH
 *  {hour}; DELETE turns it off. POST .../now, .../stop. In a home where nobody ever lived: POST .../look {place, password} gives
 *  the copies, POST .../fetch {id} brings one, which then is a file as in /api/house-file. POST .../keep gives the code with
 *  which another home saves itself here, DELETE .../keep ends that and deletes what came. */
export function nightlyPages({ ask, json, readBody, log, keeping }: Needs) {
  return async function route(req: IncomingMessage, res: ServerResponse, path: string): Promise<boolean> {
    if (path !== AT && !path.startsWith(`${AT}/`)) return false
    const what = `${req.method} ${path.slice(AT.length)}`
    let b: Record<string, unknown> = {}
    if (req.method === 'POST' || req.method === 'PATCH') try { b = obj(await readBody(req)) } catch (err) { json(res, 400, { ok: false, error: (err as Error).message }); return true }
    let code: string | undefined
    if (what === 'POST /keep') try { code = keeping.code(addressHere(req.headers.origin ?? `http://${req.headers.host ?? 'localhost'}`)) } catch (err) { console.error('web: copies of another home', (err as Error).message); json(res, 500, { ok: false, error: 'the code could not be saved' }); return true }
    if (what === 'DELETE /keep') keeping.end()
    const c = ({
      'GET ': { do: 'nightly-state' }, 'POST /keep': { do: 'nightly-state' }, 'DELETE /keep': { do: 'nightly-state' },
      'POST ': { do: 'nightly-start', place: b.place, password: b.password, ...(b.over === true ? { over: true } : {}) }, 'PATCH ': { do: 'nightly-hour', hour: b.hour }, 'DELETE ': { do: 'nightly-off' },
      'POST /now': { do: 'nightly-now' }, 'POST /stop': { do: 'nightly-stop' }, 'POST /look': { do: 'nightly-look', place: b.place, password: b.password }, 'POST /fetch': { do: 'nightly-fetch', id: b.id },
    } as Record<string, NightlyCommand>)[what]
    if (!c) { json(res, 404, { ok: false, error: 'not found' }); return true }
    const r = await ask(c)
    // never where, or with what
    const did = what.endsWith('/keep') ? (code ? 'nightly-keep' : 'nightly-keep-end') : c.do
    if (did !== 'nightly-state') try { log({ do: did, ok: r.ok, ...(r.error ? { error: r.error } : {}) }) } catch { /* it ran */ }
    if (!r.ok || !r.nightly) json(res, r.status ?? 502, { ok: false, error: r.error ?? 'the helper failed' })
    else json(res, 200, { ...r.nightly, ...(r.copies ? { copies: r.copies } : {}), keeps: keeping.view(), ...(code ? { code } : {}) })
    return true
  }
}
