import { join } from 'node:path'
import { formatOf, isLabLimit, LAB_FILE, save, type ModelEntry } from './models.ts'
import { CAP, cost, FLOOR, most, usd, type Price } from './money.ts'
import type { PlanUse } from './claude-lab.ts'
import { Invalid } from './settings.ts'

/** The money of the lab: what mixing, and later tests, training and experiments, may cost in a day, whatever the model. The
 *  limit lies beside the models (labLimit in models.ts), as the relay holds every call of the lab to it. The limits of the models hold as well. */

/** From this part of the lab's day on, a start is asked about first. */
const BIG = 0.05

export function setLabLimit(dir: string, day: unknown): void {
  if (!isLabLimit(day)) throw new Invalid('day must be an amount in dollars with whole cents, or 0 for nothing')
  save(dir, join(dir, LAB_FILE), { day })
}

/** What the relay says of the lab's day; dollars, and a time. */
export type LabSpent = { day: number; /** of it what no copy spent */ alone?: number; open: number; broken: number; ends: number; /** with everything else that was spent today */ all: number }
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

/** What the relay says of the last days; dollars. */
export type DaysAsCounted = { since: number | null; days: { start: number; end: number; of: { model: string; creature: number; lab: boolean; usd: number }[] }[] }
/** What the last days cost, today last. Every `days` below has one amount for each of `days` above. */
export type SpentDays = {
  /** the first call that is still kept; null: nothing was ever counted */ since: number | null
  days: { start: number; end: number; usd: number }[]
  /** each life that spent something. A place can have had more than one: a day on which one ended and the next began counts for the next */
  creatures: { creature: number; life: number | null; name: string | null; alive: boolean; usd: number; days: number[] }[]
  /** name: null for one that was removed since */
  models: { id: string; name: string | null; usd: number; days: number[] }[]
  /** with the copies that were made for it */ lab: { usd: number; days: number[] }
  /** the short tests of a model */ tests: { usd: number; days: number[] }
}
export function spentDays(c: DaysAsCounted, name: (model: string) => string | null, lifeAt: (creature: number, day: { start: number; end: number }) => { life: number; name: string | null; alive: boolean } | null): SpentDays {
  const micro = (n: number) => Math.round(n * 1e6) / 1e6, none = () => ({ usd: 0, days: c.days.map(() => 0) })
  const lab = none(), tests = none(), models = new Map<string, SpentDays['models'][number]>(), creatures = new Map<string, SpentDays['creatures'][number]>()
  const had = <K, V>(m: Map<K, V>, k: K, make: () => V): V => { let v = m.get(k); if (v === undefined) m.set(k, (v = make())); return v }
  c.days.forEach((d, i) => {
    for (const x of d.of) {
      const who = x.lab ? lab : !x.creature ? tests : (() => {
        const l = lifeAt(x.creature, d)
        return had(creatures, `${x.creature} ${l?.life ?? ''}`, () => ({ creature: x.creature, life: l?.life ?? null, name: l?.name ?? null, alive: l?.alive ?? false, ...none() }))
      })()
      for (const to of [who, had(models, x.model, () => ({ id: x.model, name: name(x.model), ...none() }))]) { to.usd += x.usd; to.days[i]! += x.usd }
    }
  })
  const round = <T extends { usd: number; days: number[] }>(x: T): T => ({ ...x, usd: micro(x.usd), days: x.days.map(micro) })
  const list = <T extends { usd: number; days: number[] }>(m: Map<string, T>) => [...m.values()].map(round).filter((x) => x.usd > 0).sort((a, b) => b.usd - a.usd)
  return { since: c.since, days: c.days.map((d) => ({ start: d.start, end: d.end, usd: micro(d.of.reduce((n, x) => n + x.usd, 0)) })), creatures: list(creatures), models: list(models), lab: round(lab), tests: round(tests) }
}

/** One sort of call that is about to be made: so many of them, each with a text of so many bytes, and an answer of so many tokens, as
 *  a guess and at most. */
export type Work = { calls: number; bytes: number; answer: number; atMost?: number }
export type Estimate = {
  /** the model has no price: nothing is counted */ free: boolean
  /** a guess, and what it cannot go over; dollars */ about: number; most: number
  /** a part of the lab's day worth asking about before it starts */ big: boolean
  /** whether it can start now, and if not, whose money is too little */ fits: boolean; short?: 'lab' | 'model' | 'plan'
  /** it is asked with the Claude plan, which has limits and no price */ plan?: PlanUse
  /** how long it takes, in minutes: `most` with all its rounds, `least` when one is enough. from: how long that model took before, or only a usual time */ time?: { least: number; most: number; from: 'before' | 'usual' }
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
