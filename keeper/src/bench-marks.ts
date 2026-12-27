import { compare, isRight, pointsOf, type Change, type Score } from './trial-marks.ts'

/** What a benchmark says of somebody who took its tasks several times. One answer of a model is one throw of dice: only when
 *  the same task is taken more than once does a number say how good somebody is, and how far one can count on it. */

/** `right`: tasks that were right every time; `sometimes`: right at one time and wrong at another; `steady`: of 100 tasks, so
 *  many came out the same each time (null when they were taken once, as nobody can know it then). points and give as in a test. */
export type Grade = { right: number; sometimes: number; of: number; times: number; points: number; give: number; steady: number | null }
/** Each task by the mean of its times; null when it was never answered. `runs` has one list of marks for each time. */
export const meanOf = (runs: Score[]): Score => (runs[0] ?? []).map((_, i) => { const l = runs.flatMap((r) => (typeof r[i] === 'number' ? [r[i]] : [])); return l.length ? l.reduce((a, b) => a + b, 0) / l.length : null })
export function grade(runs: Score[]): Grade | null {
  const m = meanOf(runs)
  if (!m.some((x) => x !== null)) return null
  const seen = m.map((_, i) => runs.flatMap((r) => (typeof r[i] === 'number' ? [isRight(r[i])] : []))), every = seen.filter((l) => l.length > 0 && l.every(Boolean)).length, some = seen.filter((l) => l.some(Boolean)).length
  const twice = seen.filter((l) => l.length > 1)
  return { right: every, sometimes: some - every, of: m.length, times: runs.length, ...pointsOf(m), steady: twice.length ? Math.round(100 * twice.filter((l) => l.every(Boolean) || !l.some(Boolean)).length / twice.length) : null }
}
/** Against the model alone, task by task: what the creature adds to what it thinks with. */
export const against = (bare: Score[], own: Score[]): Change | null => (bare.length && own.length ? compare(meanOf(bare), meanOf(own)) : null)

/** The grade that is fair to say of somebody, whatever it thinks with: not how many points it has, as a strong model has many
 *  by itself, but how many it adds to its model alone on the same tasks, from `low` to `high`. Zero inside that range means that
 *  nobody can tell a difference. `full`: the model alone had nearly all of it right already, so there was no room to add. */
export type Adds = { adds: number; low: number; high: number; word: Change['word']; full?: true }
const FULL = 95, held = (x: number) => Math.max(-100, Math.min(100, x))
export function addsTo(bare: Score[], own: Score[]): Adds | null {
  const c = against(bare, own)
  if (!c) return null
  const low = held(c.by - c.give), high = held(c.by + c.give), alone = pointsOf(meanOf(bare)).points
  return { adds: c.by, low, high, word: low <= 0 && high >= 0 ? 'about the same' : c.by > 0 ? 'better' : 'worse', ...(alone >= FULL && c.by >= 0 && low <= 0 ? { full: true as const } : {}) }
}
/** Two who took the same tasks with the same model, the second against the first. Only such two can be compared at all. */
export const between = (a: Score[], b: Score[]): Change | null => against(a, b)
