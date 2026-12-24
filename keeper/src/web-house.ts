import { appendFileSync, createReadStream, mkdirSync, renameSync, rmSync, statSync } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { join } from 'node:path'
import type { Result } from './helper.ts'
import { COMING, MADE } from './house-parts.ts'
import type { MoveCommand } from './moving.ts'

type Needs = {
  ask(c: MoveCommand): Promise<Result>
  json(res: ServerResponse, status: number, v: unknown): void
  readBody(req: IncomingMessage): Promise<unknown>
  log(payload: Record<string, unknown>): void
  /** the folder of the files, in the keeper's own */
  dir: string
}
const AT = '/api/house-file', BRING = `${AT}/bring`
export const MAX_PIECE = 16 * 1024 * 1024
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {})
/** Whether a request brings a piece of a file, and not JSON as every other does. */
export const bringsHouse = (req: IncomingMessage, path: string) => req.method === 'POST' && path === BRING && /^application\/octet-stream\b/i.test(req.headers['content-type'] ?? '')

/** The file of the whole house. GET /api/house-file: how it stands. POST {password, moving} makes one, DELETE throws it away,
 *  GET .../download gives it. For a house where nobody ever lived: POST .../bring?at=<bytes so far>&last=1 takes one piece after
 *  the other, DELETE .../bring throws it away, POST .../open {password} reads it, POST .../in unpacks it, and the house starts
 *  again. POST .../go lets those who came go on. A password goes to the helper and is kept nowhere. */
export function housePages({ ask, json, readBody, log, dir }: Needs) {
  const half = join(dir, `${COMING}.part`)
  const size = (f: string) => { try { return statSync(f).size } catch { return 0 } }

  async function bring(req: IncomingMessage, res: ServerResponse, q: URLSearchParams): Promise<void> {
    const at = Number(q.get('at')), parts: Buffer[] = []
    let n = 0
    for await (const b of req) { n += (b as Buffer).length; if (n <= MAX_PIECE) parts.push(b as Buffer); else parts.length = 0 }
    if (n > MAX_PIECE) return json(res, 413, { ok: false, error: 'a piece may be up to 16 MB' })
    if (!req.complete) return
    const state = await ask({ do: 'house-state' })
    if (!state.ok || !state.house) return json(res, state.status ?? 502, { ok: false, error: state.error ?? 'the helper failed' })
    if (!state.house.empty) return json(res, 409, { ok: false, error: 'somebody lives here already' })
    if (state.house.coming?.reading) return json(res, 409, { ok: false, error: 'a file is being read' })
    try {
      mkdirSync(dir, { recursive: true, mode: 0o750 })
      if (at === 0) { rmSync(half, { force: true }); rmSync(join(dir, COMING), { force: true }) }
      if (at !== size(half)) return json(res, 409, { ok: false, error: 'a piece is missing', have: size(half) })
      appendFileSync(half, Buffer.concat(parts), { mode: 0o640 })
      if (q.get('last') === '1') renameSync(half, join(dir, COMING))
      return json(res, 200, { ok: true, have: at + n })
    } catch (err) {
      const full = (err as NodeJS.ErrnoException).code === 'ENOSPC'
      if (full) rmSync(half, { force: true })
      else console.error('web: a file of a house', (err as Error).message)
      return json(res, 500, { ok: false, error: full ? 'There is not enough room on the disk of this computer.' : 'the file could not be saved' })
    }
  }

  async function download(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const made = (await ask({ do: 'house-state' })).house?.made, file = join(dir, MADE)
    if (!made) return json(res, 404, { ok: false, error: 'there is no file; make one first' })
    // a browser goes on with a download that broke off
    const from = Number(/^bytes=(\d+)-$/.exec(req.headers.range ?? '')?.[1] ?? 0), tag = `"${made.at}"`
    const part = from > 0 && from < made.size && (req.headers['if-range'] === undefined || req.headers['if-range'] === tag)
    res.writeHead(part ? 206 : 200, {
      'content-type': 'application/octet-stream', 'content-length': String(made.size - (part ? from : 0)), 'cache-control': 'no-store', 'accept-ranges': 'bytes', etag: tag,
      ...(part ? { 'content-range': `bytes ${from}-${made.size - 1}/${made.size}` } : {}),
      'content-disposition': `attachment; filename="evoflock-house-${new Date(made.at).toISOString().slice(0, 10)}.evoflock"`,
    })
    if (req.method === 'HEAD') return void res.end()
    createReadStream(file, part ? { start: from } : {}).on('error', () => res.destroy()).pipe(res)
  }

  return async function route(req: IncomingMessage, res: ServerResponse, path: string, q: URLSearchParams): Promise<boolean> {
    if (path !== AT && !path.startsWith(`${AT}/`)) return false
    const what = `${req.method} ${path.slice(AT.length)}`
    if (what === 'GET /download') { await download(req, res); return true }
    if (what === 'POST /bring') {
      if (!bringsHouse(req, path)) json(res, 415, { ok: false, error: 'content-type must be application/octet-stream' })
      else await bring(req, res, q)
      return true
    }
    let b: Record<string, unknown> = {}
    if (req.method === 'POST') try { b = obj(await readBody(req)) } catch (err) { json(res, 400, { ok: false, error: (err as Error).message }); return true }
    const c: MoveCommand | undefined = ({
      'GET ': { do: 'house-state' }, 'POST ': { do: 'house-save', password: b.password, moving: b.moving ?? false }, 'DELETE ': { do: 'house-drop' },
      'DELETE /bring': { do: 'house-leave' }, 'POST /open': { do: 'house-open', password: b.password }, 'POST /in': { do: 'house-in' }, 'POST /go': { do: 'house-go' },
    } as Record<string, MoveCommand>)[what]
    if (!c) { json(res, 404, { ok: false, error: 'not found' }); return true }
    if (c.do === 'house-leave') rmSync(half, { force: true })
    const r = await ask(c)
    if (c.do === 'house-save' || c.do === 'house-go') try { log({ do: c.do, ok: r.ok, ...(c.do === 'house-save' ? { moving: c.moving === true } : {}), ...(r.error ? { error: r.error } : {}) }) } catch { /* it ran */ }
    if (!r.ok || !r.house) json(res, r.status ?? 502, { ok: false, error: r.error ?? 'the helper failed' })
    else json(res, 200, r.house)
    return true
  }
}
