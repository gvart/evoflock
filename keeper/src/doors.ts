import { randomBytes } from 'node:crypto'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { Refused } from './formats.ts'
import { Unsure, type Result } from './tool-kit.ts'

/** Things on a person's own computer, such as a folder. Nothing here reaches into that computer: the Evoflock app there asks
 *  what is wanted, does it itself and answers. Which folder it is, and whether anything in it may be changed, is kept by the
 *  app alone, so a house that was taken over gets no further than the person allowed on that computer. A call waits here, in
 *  the relay, until the app fetches it. */
export type DoorCall = { id: string; door: string; tool: string; inputs: Record<string, unknown> }
type Waits = DoorCall & { computer: string; taken: boolean; changes: boolean; done(r: Result): void; failed(e: Error): void }

/** how long a computer counts as there after it last asked */
const SEEN_MS = 30_000
const MAX_WAITING = 40, MAX_COMPUTERS = 200, MAX_WAIT_MS = 25_000
/** of an answer, as it is sent: a file in it takes a third more */
export const MAX_DOOR_ANSWER = 1_500_000
const ID = /^[0-9a-f]{32}$/
export const SAY_AWAY = 'that computer cannot be reached right now: it is off or asleep, or the Evoflock app is closed there. Nothing was done'
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

/** The two halves of what a connection keeps as its secret: which computer, and which door of it. */
export function doorOf(secret: unknown): { computer: string; door: string } {
  const [computer, door, ...more] = typeof secret === 'string' ? secret.split('.') : []
  if (!computer || !door || more.length || !ID.test(computer) || !ID.test(door)) throw new Refused(409, 'this was not made by the Evoflock app on a computer, so it leads nowhere')
  return { computer, door }
}

export function doorHub(now: () => number = Date.now) {
  const seen = new Map<string, number>(), waiting = new Map<string, Waits>(), idle = new Map<string, Set<() => void>>()
  const there = (computer: string) => (seen.get(computer) ?? -Infinity) > now() - SEEN_MS
  const forOne = (computer: string) => [...waiting.values()].filter((w) => w.computer === computer && !w.taken)
  return {
    there,
    /** Has the app on that computer use a tool, and waits for what it answers. */
    ask(secret: unknown, tool: string, inputs: Record<string, unknown>, changes: boolean, signal: AbortSignal): Promise<Result> {
      let key: ReturnType<typeof doorOf>
      try { key = doorOf(secret) } catch (err) { return Promise.reject(err as Error) }
      const { computer, door } = key
      if (!there(computer)) return Promise.reject(new Refused(503, SAY_AWAY))
      if (waiting.size >= MAX_WAITING) return Promise.reject(new Refused(429, 'too much waits for that computer already; try again in a moment'))
      const id = randomBytes(16).toString('hex')
      return new Promise<Result>((resolve, reject) => {
        const end = () => { waiting.delete(id); signal.removeEventListener('abort', gone) }
        const w: Waits = { id, computer, door, tool, inputs, changes, taken: false, done: (r) => { end(); resolve(r) }, failed: (e) => { end(); reject(e) } }
        // fetched already: nobody knows whether it was done. Not fetched: it never left this house
        const gone = () => w.failed(w.taken && changes ? new Unsure(504, 'that computer took too long to answer') : new Refused(504, w.taken ? 'that computer took too long to answer' : SAY_AWAY))
        if (signal.aborted) return gone()
        signal.addEventListener('abort', gone)
        waiting.set(id, w)
        for (const wake of idle.get(computer) ?? []) wake()
      })
    },
    /** What waits for a computer, for its app. Each call is given out once. With nothing there it waits a while for something. */
    async next(computer: unknown, waitMs: number, gone?: AbortSignal): Promise<DoorCall[]> {
      if (typeof computer !== 'string' || !ID.test(computer)) throw new Refused(400, 'computer must be the id the app made for itself')
      if (!seen.has(computer) && seen.size >= MAX_COMPUTERS) for (const [k, at] of seen) if (at < now() - SEEN_MS) seen.delete(k)
      if (!seen.has(computer) && seen.size >= MAX_COMPUTERS) throw new Refused(429, 'too many computers ask at once')
      seen.set(computer, now())
      if (!forOne(computer).length && waitMs > 0 && !gone?.aborted) await new Promise<void>((resolve) => {
        const mine = idle.get(computer) ?? new Set<() => void>()
        idle.set(computer, mine)
        const end = () => { clearTimeout(timer); mine.delete(end); if (!mine.size) idle.delete(computer); gone?.removeEventListener('abort', end); resolve() }
        const timer = setTimeout(end, Math.min(waitMs, MAX_WAIT_MS))
        mine.add(end)
        gone?.addEventListener('abort', end)
      })
      seen.set(computer, now())
      if (gone?.aborted) return []
      return forOne(computer).map((w) => { w.taken = true; return { id: w.id, door: w.door, tool: w.tool, inputs: w.inputs } })
    },
    /** What the app answers to one call: {ok: true, type, body in base64}, or {ok: false, status, error, unsure}. */
    answer(computer: unknown, id: unknown, a: unknown): void {
      const w = typeof id === 'string' ? waiting.get(id) : undefined
      if (!w || w.computer !== computer || !w.taken) throw new Refused(404, 'nobody waits for that answer any more')
      if (!isObj(a)) throw new Refused(400, 'an answer must be an object')
      if (a.ok === true) {
        if (typeof a.body !== 'string' || a.body.length > MAX_DOOR_ANSWER || typeof a.type !== 'string' || !/^[a-z0-9.+-]{1,60}\/[a-z0-9.+-]{1,60}$/i.test(a.type)) return w.failed(new Refused(502, 'that computer answered in a form that cannot be read'))
        return w.done({ type: a.type, body: Buffer.from(a.body, 'base64') })
      }
      const status = typeof a.status === 'number' && a.status >= 400 && a.status < 500 ? a.status : 502
      const say = typeof a.error === 'string' && a.error.trim() ? a.error.replace(/\p{Cc}+/gu, ' ').trim().slice(0, 500) : 'that computer could not do it'
      w.failed(a.unsure === true && w.changes ? new Unsure(502, say) : new Refused(status, say))
    },
  }
}
export type DoorHub = ReturnType<typeof doorHub>
/** The one of this relay. */
export const hub = doorHub()

const readJson = (req: IncomingMessage, max: number): Promise<Record<string, unknown>> => new Promise((resolve, reject) => {
  let size = 0
  const parts: Buffer[] = []
  req.on('data', (b: Buffer) => { size += b.length; if (size <= max) parts.push(b); else parts.length = 0 })
  req.on('end', () => {
    if (size > max) return reject(new Refused(413, 'that is too long'))
    try { const v: unknown = JSON.parse(Buffer.concat(parts).toString('utf8')); resolve(isObj(v) ? v : {}) } catch { reject(new Refused(400, 'that is not JSON')) }
  })
  req.on('error', reject)
})
/** What the relay answers below /doors, to the helper alone: POST /doors/next {computer, wait} and POST /doors/answer {computer, id, answer}. */
export async function doorRoutes(h: DoorHub, req: IncomingMessage, res: ServerResponse, address: string): Promise<void> {
  if (req.method !== 'POST') throw new Refused(404, 'not found')
  const v = await readJson(req, MAX_DOOR_ANSWER + 64 * 1024)
  const json = (body: unknown) => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)) }
  if (address === '/doors/next') {
    const gone = new AbortController()
    res.on('close', () => gone.abort())
    return json({ calls: await h.next(v.computer, typeof v.wait === 'number' && v.wait > 0 ? v.wait : 0, gone.signal) })
  }
  if (address === '/doors/answer') { h.answer(v.computer, v.id, v.answer); return json({}) }
  throw new Refused(404, 'not found')
}
