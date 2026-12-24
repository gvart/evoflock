import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { formatOf, isLimit, save, type ModelEntry } from './models.ts'
import { CAP, cost, FLOOR, most, usd, type Price } from './money.ts'
import { Invalid } from './settings.ts'

/** The money of the lab: what mixing, and later tests, training and experiments, may cost in a day, whatever the model. It
 *  lies beside the models, as the relay holds every call of the lab to it. The limits of the models hold as well. */

const FILE = 'lab.json'
/** Until somebody chose another: enough to try things, and nobody is surprised. */
export const FIRST_LIMIT = 5
/** From this part of the lab's day on, a start is asked about first. */
const BIG = 0.05
const isDay = (v: unknown): v is number => v === 0 || isLimit(v)

/** In dollars. Throws when it is there and cannot be read: then nobody knows what is allowed. */
export function labLimit(dir: string): number {
  if (!existsSync(join(dir, FILE))) return FIRST_LIMIT
  const v = JSON.parse(readFileSync(join(dir, FILE), 'utf8'))
  if (!isDay(v?.day)) throw new Error('lab.json holds no limit')
  return v.day
}
export function setLabLimit(dir: string, day: unknown): void {
  if (!isDay(day)) throw new Invalid('day must be an amount in dollars with whole cents, or 0 for nothing')
  save(dir, join(dir, FILE), { day })
}

/** What the relay says of the lab's day; dollars, and a time. */
export type LabSpent = { day: number; open: number; broken: number; ends: number; /** with everything else that was spent today */ all: number }
export type LabMoney = { /** what it may spend in a day */ limit: number; today: number; left: number; /** when it can spend anew; null where nothing is counted, as no model has a price */ fills: number | null }
export const moneyOf = (limit: number, s: LabSpent | null): LabMoney => ({ limit, today: s?.day ?? 0, left: Math.max(0, limit - (s?.day ?? 0)), fills: s?.ends ?? null })

/** All that was spent today, in one place; dollars. */
export type Costs = {
  today: number; /** when a day begins anew */ midnight: number | null
  lab: LabMoney & { /** of today: set aside for calls that still run */ open: number; /** and what broken answers may have cost */ broken: number }
  models: { id: string; name: string; today: number; week: number; day: number; weekly: number }[]
  /** plan: it thinks with the Claude plan, which has no price for a single thought */
  creatures: { creature: number; today: number; plan?: true }[]
  /** the short tests of a model */ tests: number
}

/** One sort of call that is about to be made: so many of them, each with a text of so many bytes, and an answer of so many tokens, as
 *  a guess and at most. */
export type Work = { calls: number; bytes: number; answer: number; atMost?: number }
export type Estimate = {
  /** the model has no price: nothing is counted */ free: boolean
  /** a guess, and what it cannot go over; dollars */ about: number; most: number
  /** a part of the lab's day worth asking about before it starts */ big: boolean
  /** whether it can start now, and if not, whose money is too little */ fits: boolean; short?: 'lab' | 'model'
  lab: LabMoney
}
/** What some work would cost with a model. `room`: what is left of the model's own money. */
export function estimate(m: ModelEntry, work: Work[], lab: LabMoney, room: number): Estimate {
  if (!m.money) return { free: true, about: 0, most: 0, big: false, fits: true, lab }
  const p: Price = m.money.price, margin = formatOf(m) === 'messages' ? 1.1 : 1
  let about = 0, top = 0, least = 0
  for (const w of work) {
    // a token is about four bytes of plain text, and never less than one
    about += w.calls * cost(p, { prompt: Math.ceil(w.bytes / 4), cached: 0, write: 0, output: w.answer })
    const input = w.bytes + 3000, dearest = (cap: number) => Math.ceil(most(p, input, cap) * margin)
    // less than this is not enough for one call to begin
    least = Math.max(least, dearest(Math.min(w.atMost ?? CAP, FLOOR)))
    top += w.calls * dearest(w.atMost ?? CAP)
  }
  const at = { about: usd(about), most: usd(top) }, needs = usd(Math.max(about, least))
  const short = needs > lab.left ? 'lab' as const : needs > room ? 'model' as const : null
  return { free: false, ...at, big: at.about >= lab.limit * BIG, fits: short === null, ...(short ? { short } : {}), lab }
}
