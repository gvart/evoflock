import type { IncomingMessage, ServerResponse } from 'node:http'
import { Refusal, type Telegram } from './telegram.ts'
import { wentWrong } from './full.ts'

/** The owner's Telegram on a page: /api/telegram. The key of the bot goes in, and never comes out. */
export function telegramRoutes(c: { telegram: Telegram; json(res: ServerResponse, status: number, v: unknown): void; readBody(req: IncomingMessage): Promise<unknown> }) {
  const t = c.telegram, obj = (v: unknown): Record<string, unknown> => (typeof v === 'object' && v !== null && !Array.isArray(v) ? v as Record<string, unknown> : {})
  const DOES: Record<string, (b: Record<string, unknown>) => unknown> = {
    'GET ': () => {}, 'PUT ': (b) => t.connect(b.key), 'PATCH ': (b) => t.set(b), 'DELETE ': () => t.forget(true),
    'POST /code': () => t.newCode(), 'POST /test': () => t.test(), 'DELETE /person': () => t.forget(false),
  }
  return async (req: IncomingMessage, res: ServerResponse, path: string): Promise<boolean> => {
    if (path !== '/api/telegram' && !path.startsWith('/api/telegram/')) return false
    const method = req.method ?? 'GET', does = `${method} ${path.slice('/api/telegram'.length)}`
    try {
      if (!Object.hasOwn(DOES, does)) throw new Refusal('not found', 404)
      if (method !== 'GET' && req.headers.origin === undefined) throw new Refusal('cross-origin request refused', 403)
      let b: Record<string, unknown> = {}
      if (method !== 'GET' && method !== 'DELETE') try { b = obj(await c.readBody(req)) } catch (err) { throw new Refusal((err as Error).message) }
      await DOES[does]!(b)
      c.json(res, 200, { ok: true, ...t.view() })
    } catch (err) {
      if (!(err instanceof Refusal)) console.error('web: telegram', err)
      c.json(res, err instanceof Refusal ? err.status : 500, { ok: false, error: err instanceof Refusal ? err.message : wentWrong(err, 'it failed; the log has the details') })
    }
    return true
  }
}
