import type { EventLog } from './log.ts'
import type { Now } from './clock.ts'

const REPEAT_MS = 10 * 60_000

/** Records a recorder-error event, at most once per 10 minutes per message. Never throws. */
export function makeReporter(log: EventLog, now: Now): (name: string, err: unknown) => void {
  const last = new Map<string, number>()
  return (name, err) => {
    try {
      const message = err instanceof Error ? err.message : String(err)
      const key = `${name}: ${message}`
      const t = now()
      const prev = last.get(key)
      if (prev !== undefined && t - prev < REPEAT_MS) return
      last.set(key, t)
      log.append({ at: t, wakeId: null, source: 'keeper', type: 'recorder-error', payload: { name, message } })
    } catch (inner) {
      console.error('recorder-error could not be recorded:', err, inner)
    }
  }
}
