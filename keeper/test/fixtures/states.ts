// Worlds for each of Now's states, built on the seeded world (asleep, next wake at T0 + 80 min, 23:00 in Berlin).
import { makeWorld, seedLeads, seedToday, CREATURE_UID, T0, type World } from './seed.ts'

const MIN = 60_000
export type NowState = 'awake' | 'asleep' | 'longsleep' | 'paused' | 'stopped' | 'attention' | 'error' | 'firstday'

const ev = (w: World, at: number, type: string, payload: unknown, wakeId: number | null = null, source: 'creature' | 'keeper' = 'creature') =>
  w.log.append({ at, wakeId, source, type, payload })

/** Awake for 43 minutes, with something said aloud. */
export function makeAwake(w: World): void {
  const db = w.brain()
  db.prepare("INSERT INTO wakes (id, reason, started_at, ended_at, status, model, cost_usd, note) VALUES (5, 'its alarm', ?, NULL, 'running', 'sonnet', 0, NULL)").run(T0 - 43 * MIN)
  db.prepare("INSERT INTO mood (at, label, intensity, note, valence, arousal, source_wake) VALUES (?, 'curious', 0.6, 'the tide clock', 0.6, 0.7, 5)").run(T0 - 20 * MIN)
  db.close()
  ev(w, T0 - 43 * MIN, 'wake-start', { reason: 'its alarm', model: 'sonnet' }, 5)
  ev(w, T0 - 10 * MIN, 'model-text', { type: 'text', text: 'High tide at four. I drew it as a little clock.' }, 5)
}

/** In the long sleep since 22:30. */
export function makeLongSleep(w: World): void {
  const db = w.brain()
  db.prepare("INSERT INTO wakes (id, reason, started_at, ended_at, status, model, cost_usd, note, kind, next_wake_at) VALUES (5, 'sleep', ?, NULL, 'running', 'opus', 0, NULL, 'sleep', ?)").run(T0 - 30 * MIN, T0 + 5 * 60 * MIN)
  db.close()
  ev(w, T0 - 30 * MIN, 'wake-start', { reason: 'sleep', model: 'opus', kind: 'sleep' }, 5)
}

/** Paused by the owner at 22:40. */
export function makePaused(w: World): void {
  ev(w, T0 - 20 * MIN, 'owner-command', { do: 'pause', ok: true }, null, 'keeper')
  ev(w, T0 - 20 * MIN, 'paused', {})
}

/** Its wake was due at 22:30 and never came. */
export function makeStopped(w: World): void {
  const db = w.brain()
  db.prepare('UPDATE wakes SET next_wake_at = ? WHERE id = 3').run(T0 - 30 * MIN)
  db.close()
}

/** A world for a state. `attention` has planted leads; `error` has no readable brain; `firstday` one new wake. */
export async function stateWorld(state: NowState | 'today'): Promise<World> {
  if (state === 'attention') {
    const w = await makeWorld({ seed: false, settings: true, web: () => ({ creatureUid: CREATURE_UID }) })
    seedLeads(w)
    return w
  }
  if (state === 'error') return makeWorld({ brain: false, settings: true })
  if (state === 'firstday') {
    const w = await makeWorld({ seed: false, settings: true })
    const db = w.brain()
    db.prepare("INSERT INTO wakes (id, reason, started_at, ended_at, status, model, cost_usd, note) VALUES (1, 'first light', ?, NULL, 'running', 'sonnet', 0, NULL)").run(T0 - 2 * MIN)
    db.close()
    ev(w, T0 - 2 * MIN, 'wake-start', { reason: 'first light', model: 'sonnet' }, 1)
    return w
  }
  const w = await makeWorld({ settings: true })
  seedToday(w)
  if (state === 'awake') makeAwake(w)
  if (state === 'longsleep') makeLongSleep(w)
  if (state === 'paused') makePaused(w)
  if (state === 'stopped') makeStopped(w)
  return w
}
