import type { IncomingMessage, ServerResponse } from 'node:http'
import type { ExperimentCommand } from './experiments.ts'
import type { Result } from './helper.ts'

/** The place of an experiment, as the copies in it reach it: under /place on the board's address, with a token of its own
 *  that opens nothing else here. The helper says each time what one knows, and decides what it may do. */
export type PlaceServe = { creatureOf(token: string): number | null; ask(c: ExperimentCommand): Promise<Result> }

/** A whole paper fits, also in letters that take more than one byte. */
const MAX = 64 * 1024
async function readBody(req: IncomingMessage): Promise<unknown> {
  const parts: Buffer[] = []
  let size = 0
  for await (const c of req) { size += (c as Buffer).length; if (size > MAX) throw new Error('that is too long'); parts.push(c as Buffer) }
  try { return JSON.parse(Buffer.concat(parts).toString('utf8') || '{}') } catch { throw new Error('the body must be JSON') }
}

export function placeForCopies(o: PlaceServe) {
  const send = (res: ServerResponse, status: number, body: unknown) => { res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }); res.end(JSON.stringify(body)) }
  return async function route(req: IncomingMessage, res: ServerResponse): Promise<boolean> {
    const path = new URL(req.url ?? '/', 'http://board').pathname
    if (path !== '/place') return false
    const token = /^Bearer (\S+)$/.exec(req.headers.authorization ?? '')?.[1], by = token ? o.creatureOf(token) : null
    if (by === null) { send(res, 401, { error: 'this needs your token' }); return true }
    if (req.method !== 'GET' && req.method !== 'POST') { send(res, 404, { error: 'not found' }); return true }
    let c: ExperimentCommand
    try { c = req.method === 'GET' ? { do: 'village-mine', by } : { do: 'village-act', by, act: await readBody(req) } } catch (err) { send(res, 400, { error: (err as Error).message }); return true }
    try {
      const r = await o.ask(c), mine = r.experiment?.mine
      if (r.ok && mine) send(res, 200, mine)
      else send(res, r.ok ? 500 : r.status ?? 503, { error: r.status && r.status < 500 ? r.error ?? 'that was refused' : 'that cannot be done right now' })
    } catch (err) { console.error('a place:', (err as Error).message); send(res, 503, { error: 'that cannot be done right now' }) }
    return true
  }
}
