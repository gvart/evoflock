import type { Change } from './trial-marks.ts'
import { offOf } from './trial-marks.ts'

/** How sure it is that one of two is better, when both did the same tasks. The method, which docs/reference.md says too:
 *  1. For each task: how often the draft was right, less how often the model alone was, from -1 to 1. Tasks done several times count
 *     once, with their average: the same task again says more about that task, and nothing about others.
 *  2. The mean of these is the difference. Around it stands a range (95 of 100, by Student), as if one more task had gone all the
 *     way for each side (less far with more rounds). A difference that is larger than the range is more than luck.
 *  3. Whoever looks again and again finds something by luck in the end. So from the second round on the range is 1.4 times as wide,
 *     and there are five rounds at most: over all of them, two that are the same are called different in at most 6 of 100 cases
 *     (tried with 10,000 made-up trainings for each of seven kinds, 20 tasks each; at most 5 of 100 after the first round).
 *     One that does 20 of 100 more tasks is found after one round in 26 of 100 cases, and after five in 60.
 *  4. What more rounds would bring is an estimate: the difference stays as it is, and only what changes from round to round gets
 *     smaller. After one round nobody knows how much that is, so all of it is taken for it, and the number is the least. */
export const MAX_ROUNDS = 5
const AGAIN = 1.4
/** 1 right, 0 not, null not marked; round after round, each with the tasks in the same order. */
export type Marks = (0 | 1 | null)[]
export type Counts = { /** only the draft was right */ own: number; /** only the model alone */ alone: number; both: number; neither: number }
/** more: about so many answers of both sides together could settle it; null: these tasks cannot, however often. Left out when it is settled. */
export type Sure = Change & { rounds: number; more?: number | null }
const mean = (l: number[]) => l.reduce((a, b) => a + b, 0) / l.length

export function countsOf(own: Marks, alone: Marks): Counts {
  const c: Counts = { own: 0, alone: 0, both: 0, neither: 0 }
  own.forEach((x, i) => { const y = alone[i]; if (x !== null && y !== null && y !== undefined) c[x ? y ? 'both' : 'own' : y ? 'alone' : 'neither']++ })
  return c
}
/** Of the differences, task by task, each a list with one for every round. */
function settle(tasks: number[][], rounds: number): Sure | null {
  if (!tasks.length) return null
  const d = tasks.map(mean), by = mean(d), n = d.length
  const wide = (shrink: number, at: number) => offOf(d.map((x) => by + (x - by) * shrink), -1 / Math.sqrt(at), 1 / Math.sqrt(at)) * (at > 1 ? AGAIN : 1), clear = (give: number) => Math.abs(by) > give
  const give = wide(1, rounds), is = { by: Math.round(by * 100), give: Math.ceil(give * 100), rounds }
  if (clear(give)) return { ...is, word: by > 0 ? 'better' : 'worse' }
  const all = mean(d.map((x) => (x - by) ** 2)), many = tasks.filter((l) => l.length > 1)
  // what one round differs from the next, for the same task
  const chance = many.length ? mean(many.map((l) => l.reduce((a, x) => a + (x - mean(l)) ** 2, 0) / (l.length - 1))) : all * rounds
  const stays = Math.max(0, all - chance / rounds)
  for (let r = rounds + 1; r <= MAX_ROUNDS; r++) if (clear(wide(all ? Math.sqrt(Math.min(1, (stays + chance / r) / all)) : 1, r))) return { ...is, word: 'about the same', more: (r - rounds) * n * 2 }
  return { ...is, word: 'about the same', more: null }
}
/** Of the marks of a version. */
export function sureOf(own: Marks, alone: Marks, rounds = 1): Sure | null {
  const n = own.length / rounds
  return settle(Array.from({ length: n }, (_, i) => Array.from({ length: rounds }, (_, r) => [own[r * n + i], alone[r * n + i]]).flatMap(([x, y]) => (x === null || y === null || x === undefined || y === undefined ? [] : [x - y]))).filter((l) => l.length), rounds)
}
/** Of plain counts, each of something that was tried once: for so many the one was better, for so many the other, and for so many neither. */
export const sureOfCounts = (one: number, other: number, same = 0): Sure | null => settle([...Array<number[]>(one).fill([1]), ...Array<number[]>(other).fill([-1]), ...Array<number[]>(same).fill([0])], 1)
/** In one sentence, for people and for whoever trains it. */
export function saySure(s: Sure): string {
  if (s.word === 'better') return 'The draft is better than the model alone, by more than luck.'
  if (s.word === 'worse') return 'The model alone is better without the draft, by more than luck.'
  if (s.more) return `Not clear yet. ${s.rounds > 1 ? 'About' : 'At least'} ${s.more} more answers are needed to settle it.`
  return s.by === 0 ? 'No difference so far between the draft and the model alone.' : 'The difference is too small to be told from luck, and asking the same tasks again would hardly settle it.'
}
