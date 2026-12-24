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
