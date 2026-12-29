import { askCounted, type Question } from './ai-help.ts'
import { onPlan, PLAN_MODELS, questionsOf, type ClaudeLab } from './claude-lab.ts'
import { estimate, moneyOf, type Estimate, type LabSpent, type Work } from './lab.ts'
import { Refused } from './minds.ts'
import { CLAUDE, labLimit, moneyTrouble, readModels, tempToken, type ModelEntry } from './models.ts'

/** How the lab asks a model, whichever it is: a saved one through the relay, which counts its money, or Claude with the plan (claude-lab.ts). */
export type LabModels = { dir: string; relayPort: number; /** what is left of a model's own money */ room(m: ModelEntry): Promise<number>; /** what the lab spent */ lab(): Promise<LabSpent>
  /** Claude with the plan of this house; not there on a host that cannot run it */ claude?: ClaudeLab }

/** A model the lab can ask, or the reason why not. */
export function labModel(o: LabModels, id: unknown, what = 'model'): ModelEntry {
  const claude = id === CLAUDE ? PLAN_MODELS[0]! : PLAN_MODELS.find((m) => m.id === id)
  if (claude) {
    const no = o.claude ? o.claude.lacks() : 'Claude cannot be asked for the lab on this computer. Take another model.'
    if (no) throw new Refused(409, no)
    return claude
  }
  const m = readModels(o.dir).find((x) => x.id === id)
  if (!m) throw new Refused(id === undefined ? 400 : 404, id === undefined ? `${what} must name a model` : 'no such model')
  const trouble = moneyTrouble(m)
  if (trouble) throw new Refused(409, trouble)
  return m
}
/** What the plan has to say to some work; nothing for a model that is not Claude. */
export function planned(o: LabModels, m: ModelEntry, work: Work[], e: Estimate): Estimate {
  if (!onPlan(m)) return e
  const plan = o.claude!.use(questionsOf(work))
  return { ...e, plan, ...(plan.until === undefined ? {} : { fits: false, short: 'plan' as const }) }
}
export const estimateFor = async (o: LabModels, m: ModelEntry, work: Work[]): Promise<Estimate> =>
  planned(o, m, work, estimate(m, work, moneyOf(labLimit(o.dir), m.money ? await o.lab() : null), m.money ? await o.room(m) : 0))
/** Why something cannot start, in words. */
export const tooLittle = ({ short, plan }: Pick<Estimate, 'short' | 'plan'>): string => (short === 'plan' ? `The lab has used its part of your Claude plan for now, and leaves the rest to your agents. ${plan?.from ? `It can go on from ${plan.from}` : 'Try again later'}, or take another model.`
  : short === 'lab' ? 'The lab has too little money left for today. More comes at midnight.' : 'This model has too little money left. Raise its limit, or take another one.')
/** One question, with a token that is gone when it is answered. */
export async function askOnce(o: LabModels, m: ModelEntry, q: Question, signal: AbortSignal): Promise<string> {
  if (onPlan(m)) return o.claude!.ask(m, q, signal)
  const { token, end } = tempToken(o.dir, m.id, true)
  try { return (await askCounted(m, q, { relayUrl: `http://127.0.0.1:${o.relayPort}/v1`, token, signal })).text } finally { end() }
}
