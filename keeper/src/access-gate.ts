import { decide } from './access-rules.ts'
import type { AccessOf } from './access.ts'
import type { Result } from './helper.ts'

/** The policies as the board and the chat ask them: the helper keeps them, and what it said of one agent is used for a few
 *  seconds, so that reading a board does not ask it at every call. */
export class Barred extends Error {
  status: number
  constructor(message: string, status = 403) { super(message); this.status = status }
}
export type Gate = {
  /** Goes on when the policies allow it. With ask first the person is asked, and it is refused until they said yes. */
  need(act: string, thing: string, named?: string, bring?: { who: number; board: number }): Promise<void>
  /** For what only reads: it cannot wait for a yes, so ask first lets it read. */
  sees(act: string, thing: string): boolean
  /** Its level on one whiteboard (0 look to 3 manage); undefined when none was set for it there. */
  level?(board: number): number | undefined
}
const FRESH = 3000

export function accessGate(ask: (c: { do: 'access-of' } | { do: 'access-ask'; act: string; thing: string; named: string; bring?: { who: number; board: number } }, creature: number) => Promise<Result>, now: () => number = Date.now) {
  const kept = new Map<number, { at: number; of: AccessOf }>()
  async function gateOf(creature: number): Promise<Gate> {
    let k = kept.get(creature)
    if (!k || now() - k.at > FRESH) {
      const r = await ask({ do: 'access-of' }, creature)
      if (r.ok && r.access?.of) kept.set(creature, k = { at: now(), of: r.access.of })
      // the helper is away for a moment: as it said last. Never without anything it said
      else if (!k) throw new Barred('what you may do cannot be looked up right now; try again in a moment', 503)
    }
    const { rules, yes, levels } = k.of
    return {
      async need(act, thing, named = '', bring) {
        const { effect } = decide(rules, act, [thing])
        if (effect === 'allow' || (effect === 'ask' && yes.some((y) => y.act === act && y.thing === thing))) return
        if (effect !== 'ask') throw new Barred('your person has not allowed you to do that here')
        const r = await ask({ do: 'access-ask', act, thing, named, ...(bring ? { bring } : {}) }, creature)
        if (!r.ok) throw new Barred(r.error ?? 'your person could not be asked', r.status ?? 503)
        throw new Barred('your person is asked whether you may do that. Nothing was done. Try again later: a yes holds for a day, and you are not told of it')
      },
      sees: (act, thing) => { const { effect } = decide(rules, act, [thing]); return effect === 'allow' || effect === 'ask' },
      level: (board) => levels?.[String(board)],
    }
  }
  /** What was said of one is asked again at its next act: its level on a whiteboard changed. */
  return Object.assign(gateOf, { forget: (creature: number) => { kept.delete(creature) } })
}
export type GateOf = ReturnType<typeof accessGate>
