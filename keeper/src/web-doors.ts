import type { IncomingMessage, ServerResponse } from 'node:http'
import type { DoorCommand } from './door-ask.ts'
import type { Result } from './helper.ts'

/** The addresses for the Evoflock app on a person's computer, which does there what a creature asks of a folder it was
 *  given: POST /api/doors/next {computer, wait} answers with the calls that wait for it, POST /api/doors/answer {computer, id,
 *  answer} brings what came of one. Whoever is signed in here may be such a computer: it offers something, and gets nothing
 *  that the person did not give. */
type Needs = { ask(c: DoorCommand): Promise<Result>; json(res: ServerResponse, status: number, v: unknown): void }
const MAX = 1_700_000
const read = (req: IncomingMessage): Promise<Record<string, unknown> | null> => new Promise((resolve) => {
  let size = 0
  const parts: Buffer[] = []
  req.on('data', (b: Buffer) => { size += b.length; if (size <= MAX) parts.push(b); else parts.length = 0 })
  req.on('end', () => { try { const v: unknown = size > MAX ? null : JSON.parse(Buffer.concat(parts).toString('utf8')); resolve(typeof v === 'object' && v !== null && !Array.isArray(v) ? v as Record<string, unknown> : null) } catch { resolve(null) } })
  req.on('error', () => resolve(null))
})
export function doorPages({ ask, json }: Needs) {
  return async (req: IncomingMessage, res: ServerResponse, path: string): Promise<boolean> => {
    if (path !== '/api/doors/next' && path !== '/api/doors/answer') return false
    if (req.method !== 'POST') { json(res, 405, { ok: false, error: 'method not allowed' }); return true }
    const v = await read(req)
    if (!v) { json(res, 400, { ok: false, error: 'that is not JSON, or it is too long' }); return true }
    const r = await ask(path === '/api/doors/next' ? { do: 'door-next', computer: v.computer, wait: v.wait } : { do: 'door-answer', computer: v.computer, id: v.id, answer: v.answer })
    if (!r.ok) json(res, r.status ?? 502, { ok: false, error: r.error ?? 'that did not work' })
    else json(res, 200, { ok: true, ...(path === '/api/doors/next' ? { calls: r.door?.calls ?? [] } : {}) })
    return true
  }
}
