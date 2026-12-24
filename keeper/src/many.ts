import type { Command, ModelCommand, Result } from './helper.ts'
import type { CreatureKey } from './web-society.ts'

/** Doing something with many creatures at once. Each step is for one creature, and what undoes them is a list of steps
 *  again, for the same address. */
export type Step = { creature: CreatureKey } & (
  | { do: 'pause' } | { do: 'resume' } | { do: 'wake-now' }
  /** lowers what it may cost a day, and never raises it */
  | { do: 'at-most'; day: number }
  /** its share of the money of this model, as it was; null: all of it */
  | { do: 'limit'; model: string; day: number | null; week: number | null })
export type Done = { creature: CreatureKey; ok: boolean; /** nothing had to be changed */ same?: true; error?: string }
export type Outcome = { ok: boolean; results: Done[]; undo?: Step[] }
/** One creature of this machine, as the steps need it. */
export type Doer = {
  lives(): boolean
  paused(): boolean
  /** sends it a command and keeps that in its log */
  order(c: Command): Promise<Result>
  /** asks without a trace */
  ask(c: Command | ModelCommand): Promise<Result>
}

const MAX_STEPS = 300
const FIELDS: Record<Step['do'], string[]> = { pause: [], resume: [], 'wake-now': [], 'at-most': ['day'], limit: ['model', 'day', 'week'] }
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const isAmount = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0

/** The whole list is checked before anything is done. */
export function readSteps(body: unknown): Step[] {
  if (!isObj(body) || !Array.isArray(body.steps) || Object.keys(body).length !== 1) throw new Error('give a list of steps')
  if (body.steps.length < 1 || body.steps.length > MAX_STEPS) throw new Error(`give 1 to ${MAX_STEPS} steps`)
  const seen = new Set<string>()
  return body.steps.map((s): Step => {
    if (!isObj(s) || typeof s.do !== 'string' || !Object.hasOwn(FIELDS, s.do)) throw new Error(`a step must be one of ${Object.keys(FIELDS).join(', ')}`)
    const fields = FIELDS[s.do as Step['do']]
    if (Object.keys(s).some((k) => k !== 'do' && k !== 'creature' && !fields.includes(k)) || !fields.every((k) => k in s)) throw new Error(`${s.do} takes ${['creature', ...fields].join(', ')}`)
    const c = s.creature
    if (!(typeof c === 'number' && Number.isInteger(c) && c > 0) && !(typeof c === 'string' && /^h\d{1,6}:\d{1,4}$/.test(c))) throw new Error('creature must be a creature id')
    if (seen.has(String(c))) throw new Error(`creature ${c} is there twice`)
    seen.add(String(c))
    if (s.do === 'at-most' && !isAmount(s.day)) throw new Error('day must be an amount in dollars')
    if (s.do === 'limit' && (typeof s.model !== 'string' || ![s.day, s.week].every((v) => v === null || isAmount(v)))) throw new Error('a limit needs its model, and day and week in dollars or null')
    return s as Step
  })
}

type Did = { ok: true; same?: true; undo?: Step } | { ok: false; error: string }
const no = (error: string): Did => ({ ok: false, error })

async function setLimit(d: Doer, s: Step & { do: 'at-most' | 'limit' }): Promise<Did> {
  const r = await d.ask({ do: 'creature-model-get' })
  if (!r.ok || !r.mind) return no(r.error ?? 'what it thinks with cannot be read')
  const { model, limit } = r.mind
  if (!model) return no('it has no model to think with')
  if (limit?.kind === 'usage') return no('it thinks with Claude on a plan, which has no price a day')
  if (limit?.kind !== 'money') return no('its model has no price')
  let { day, week } = limit
  if (s.do === 'limit') {
    if (s.model !== model.id) return no('it thinks with another model now')
    ;({ day, week } = s)
  } else {
    // without a share of its own it may use all that its model may cost
    const most = day ?? (await d.ask({ do: 'model-list' })).models?.find((m) => m.id === model.id)?.money?.day
    if (most === undefined) return no('what its model may cost cannot be read')
    if (most <= s.day) return { ok: true, same: true }
    day = s.day
  }
  if (day === limit.day && week === limit.week) return { ok: true, same: true }
  const set = await d.order({ do: 'creature-model', model: model.id, limit: { kind: 'money', day, week } })
  return set.ok ? { ok: true, undo: { creature: s.creature, do: 'limit', model: model.id, day: limit.day, week: limit.week } } : no(set.error ?? 'the helper failed')
}

async function doStep(d: Doer, s: Step): Promise<Did> {
  if (!d.lives()) return no('nobody lives there')
  if (s.do === 'at-most' || s.do === 'limit') return setLimit(d, s)
  const paused = d.paused()
  if (s.do === 'wake-now' ? paused : paused === (s.do === 'pause')) return s.do === 'wake-now' ? no('it is paused') : { ok: true, same: true }
  const r = await d.order({ do: s.do })
  if (!r.ok) return no(r.error ?? 'the helper failed')
  // a wake that was asked for cannot be taken back
  return { ok: true, ...(s.do === 'wake-now' ? {} : { undo: { creature: s.creature, do: s.do === 'pause' ? 'resume' : 'pause' } }) }
}

/** `here`: a creature of this machine, null when there is none. `there`: gives the steps for a paired host to that host. */
export async function doMany(steps: Step[], here: (id: number) => Doer | null, there: (host: string, steps: Step[]) => Promise<Outcome>): Promise<Outcome> {
  const done = new Map<CreatureKey, Done>()
  const undo: Step[] = []
  const hosts = new Map<string, Step[]>()
  for (const s of steps) {
    if (typeof s.creature === 'string') {
      const [host, id] = s.creature.split(':') as [string, string]
      hosts.set(host, [...(hosts.get(host) ?? []), { ...s, creature: Number(id) }])
      continue
    }
    const d = here(s.creature)
    let r: Did
    try { r = d ? await doStep(d, s) : no('no such creature') } catch (err) { console.error('web: many', s.creature, err); r = no('something failed; the log has the details') }
    done.set(s.creature, r.ok ? { creature: s.creature, ok: true, ...(r.same ? { same: true } : {}) } : { creature: s.creature, ...r })
    if (r.ok && r.undo) undo.push(r.undo)
  }
  await Promise.all([...hosts].map(async ([host, list]) => {
    let o: Outcome
    try { o = await there(host, list) } catch (err) { o = { ok: false, results: list.map((s) => ({ creature: s.creature, ok: false, error: (err as Error).message })) } }
    for (const r of o.results) done.set(`${host}:${r.creature}`, { ...r, creature: `${host}:${r.creature}` })
    for (const u of o.undo ?? []) undo.push({ ...u, creature: `${host}:${u.creature}` })
  }))
  const results = steps.map((s) => done.get(s.creature) ?? { creature: s.creature, ok: false, error: 'its machine did not say' })
  return { ok: results.every((r) => r.ok), results, ...(undo.length ? { undo } : {}) }
}
