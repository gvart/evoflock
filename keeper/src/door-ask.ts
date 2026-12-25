import type { DoorCall } from './doors.ts'
import { Refused } from './minds.ts'
import { readDesk } from './models.ts'

/** What the Evoflock app on a person's computer asks through the page's own login: which calls wait for that computer, and
 *  what it answers to one. The relay keeps them; this passes them on with the helper's word. */
export type DoorCommand = { do: 'door-next'; computer: unknown; wait?: unknown } | { do: 'door-answer'; computer: unknown; id: unknown; answer: unknown }
export type DoorAnswer = { calls?: DoorCall[] }
/** shorter than the helper's socket waits without a sign */
const MAX_WAIT_MS = 8000

/** `relay`: where it is reached and where the word for it is kept; null where there are no connections. */
export function makeDoors(relay: { port: number; models: string } | null) {
  async function ofRelay(path: string, ms: number, body: unknown): Promise<Record<string, unknown>> {
    if (!relay) throw new Refused(404, 'connections are not kept on this host')
    let r: Response, v: { error?: { message?: unknown } } & Record<string, unknown>
    try {
      r = await fetch(`http://127.0.0.1:${relay.port}/doors${path}`, { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(ms), headers: { authorization: `Bearer ${readDesk(relay.models).ask}`, 'content-type': 'application/json' }, body: JSON.stringify(body) })
      v = await r.json() as typeof v
    } catch (err) {
      console.error('the relay did not answer about a computer:', (err as Error).message)
      throw new Refused(503, 'the relay did not answer')
    }
    if (!r.ok) throw new Refused(r.status === 401 ? 503 : r.status, typeof v.error?.message === 'string' && r.status !== 401 ? v.error.message : 'the relay did not answer')
    return v
  }
  return {
    async handle(c: Record<string, unknown>): Promise<DoorAnswer> {
      switch (c.do) {
        case 'door-next': {
          const wait = typeof c.wait === 'number' && c.wait > 0 ? Math.min(c.wait, MAX_WAIT_MS) : 0
          return { calls: (await ofRelay('/next', wait + 5000, { computer: c.computer, wait })).calls as DoorCall[] }
        }
        case 'door-answer': await ofRelay('/answer', 5000, { computer: c.computer, id: c.id, answer: c.answer }); return {}
        default: throw new Refused(400, 'unknown command')
      }
    },
  }
}
