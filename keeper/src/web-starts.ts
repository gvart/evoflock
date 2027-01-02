import type { IncomingMessage, ServerResponse } from 'node:http'
import { No } from './chat.ts'
import { isObj } from './projects.ts'
import { MAX_CAME, type Starts } from './starts.ts'
import { wentWrong } from './full.ts'

/** What starts jobs by itself: /api/starts for the owner, and /api/call/<number>, which other programs call with a key. */
type Needs = { starts: Starts; json(res: ServerResponse, status: number, v: unknown): void; readBody(req: IncomingMessage): Promise<unknown> }
export type StartRoutes = ReturnType<typeof startRoutes>
const MAX_BODY = 128 * 1024

async function bodyOf(req: IncomingMessage): Promise<string> {
  const parts: Buffer[] = []
  let size = 0
  for await (const b of req) { size += (b as Buffer).length; if (size > MAX_BODY) throw new No('that is too much text', 413); parts.push(b as Buffer) }
  return Buffer.concat(parts).toString('utf8')
}
/** What a program sent: a title and a text, or anything else, which is passed on as it is. */
function read(body: string, json: boolean): { title: string; text: string } {
  if (!json) return { title: '', text: body.trim() }
  let v: unknown
  try { v = body.trim() ? JSON.parse(body) : {} } catch { throw new No('that is not JSON') }
  if (isObj(v) && Object.keys(v).every((k) => k === 'title' || k === 'text')) {
    if ([v.title, v.text].some((x) => x !== undefined && typeof x !== 'string')) throw new No('title and text must be texts')
    return { title: (v.title as string | undefined) ?? '', text: (v.text as string | undefined) ?? '' }
  }
  return { title: '', text: JSON.stringify(v, null, 2) }
}

export function startRoutes({ starts, json, readBody }: Needs) {
  const guarded = async (res: ServerResponse, fn: () => Promise<[number, unknown]>) => {
    try { json(res, ...(await fn())) } catch (err) {
      if (!(err instanceof No)) console.error('web: starts', err)
      if (res.destroyed) return
      json(res, err instanceof No ? err.status : 500, err instanceof No ? { ok: false, error: err.message, ...err.more } : { ok: false, error: wentWrong(err, 'it failed; the log has the details') })
    }
  }
  return {
    list: () => starts.list(),
    /** Before any login: the key is asked for here. */
    async outside(req: IncomingMessage, res: ServerResponse, path: string): Promise<boolean> {
      if (!path.startsWith('/api/call/')) return false
      await guarded(res, async () => {
        const [, id, job] = /^\/api\/call\/(\d{1,9})(?:\/(\d{1,12}))?$/.exec(path) ?? []
        // a program, never a page in a browser: that could be any page
        if (req.headers.origin !== undefined || req.headers['sec-fetch-site'] !== undefined) throw new No('this address is for programs, not for pages', 403)
        const key = /^Bearer +(\S{1,200})$/i.exec(req.headers.authorization ?? '')?.[1], n = Number(id ?? 0)
        starts.mayCall(n, key)
        if (job !== undefined && req.method === 'GET') return [200, { ok: true, ...starts.resultOf(n, key, Number(job)) }]
        if (job !== undefined || req.method !== 'POST') throw new No('not found', 404)
        const once = req.headers['idempotency-key']
        if (once !== undefined && (typeof once !== 'string' || !/^[\x21-\x7e]{1,200}$/.test(once))) throw new No('idempotency-key must be 1 to 200 characters without spaces')
        if (Number(req.headers['content-length'] ?? 0) > MAX_BODY) throw new No(`the text may have ${MAX_CAME} characters`, 413)
        const e = read(await bodyOf(req), /^application\/([\w.-]+\+)?json\b/i.test(req.headers['content-type'] ?? ''))
        const r = await starts.call(n, key, { ...e, once: once ?? null })
        return [r.again ? 200 : 202, { ok: true, job: r.job, ...(r.again ? { again: true } : {}) }]
      })
      return true
    },
    async route(req: IncomingMessage, res: ServerResponse, path: string): Promise<boolean> {
      if (path !== '/api/starts' && !path.startsWith('/api/starts/')) return false
      await guarded(res, async () => {
        const [, id, word] = /^\/api\/starts(?:\/(\d{1,9})(\/key)?)?$/.exec(path) ?? [], what = `${req.method} ${id ? 'one' : path === '/api/starts' ? 'all' : ''}${word ?? ''}`, n = Number(id)
        if (what === 'GET all') return [200, { starts: starts.list(), folders: starts.folders() }]
        if (!['POST all', 'PATCH one', 'DELETE one', 'POST one/key'].includes(what)) throw new No('not found', 404)
        if (req.headers.origin === undefined) throw new No('cross-origin request refused', 403)
        if (what === 'DELETE one') return [200, { ok: true, start: await starts.remove(n) }]
        let b: unknown
        try { b = await readBody(req) } catch (err) { throw new No((err as Error).message) }
        if (what === 'POST all') return [200, { ok: true, ...(await starts.add(b)) }]
        return [200, { ok: true, ...(what === 'PATCH one' ? { start: await starts.change(n, b) } : starts.rekey(n)) }]
      })
      return true
    },
  }
}
