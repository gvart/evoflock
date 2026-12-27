import type { LabTake } from './access.ts'
import type { Estimate } from './lab.ts'
import type { TrialCommand } from './trials.ts'

/** So often it practises at most, when it asked for that itself. */
const ROUNDS = 2
/** What an agent takes in the lab by its own wish, as the lab is told it: always itself, with the model it thinks with. */
export function startOf(creature: number, l: LabTake, start: boolean): Extract<TrialCommand, { do: 'trial-start' }> {
  const who = { creature }
  const c = { do: 'trial-start' as const, kind: l.kind as unknown, model: l.model, ...(l.kind === 'bench' ? { who: [who], bench: l.test, times: l.times } : l.kind === 'test' ? { who: [who], tests: [l.test] } : { who, test: l.test, rounds: ROUNDS }), ...(l.most === null ? {} : { most: l.most }), start }
  return c
}
const usd = (n: number) => `$${n < 0.01 ? '0.01' : n.toFixed(2)}`
/** What it costs, for the card with the yes. */
export function costOf(e: Estimate, model: string): string {
  const min = e.time ? Math.max(1, Math.round(e.time.most)) : null
  const what = e.plan ? `Asks ${model} ${e.plan.questions === 1 ? 'one question' : `about ${e.plan.questions} questions`} with your plan. The lab stops long before the plan is used up.` : e.free ? `Costs nothing with ${model}.` : `Costs about ${usd(e.about)} with ${model}, and never more than ${usd(mostOf(e)!)}.`
  return `${what}${min === null ? '' : ` Takes up to ${min < 90 ? `${min} ${min === 1 ? 'minute' : 'minutes'}` : `${Math.round(min / 60)} hours`}.`}`
}
/** What it may spend, in whole cents; null where nothing is paid. */
export const mostOf = (e: Estimate): number | null => (e.free || e.plan ? null : Math.max(0.01, Math.ceil(e.most * 100 - 1e-6) / 100))
