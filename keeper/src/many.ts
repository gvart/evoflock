import { isDeepStrictEqual } from 'node:util'
import type { Command, ModelCommand, Result } from './helper.ts'
import type { CreatureKey } from './web-society.ts'
import { checkPatch, type PartIn, type Patch } from './settings.ts'
import { wentWrong } from './full.ts'

/** Doing something with many creatures at once. Each step is for one creature, and what undoes them is a list of steps
 *  again, for the same address. */
export type Step = { creature: CreatureKey } & (
  /** until: when it ends by itself */
  | { do: 'pause'; until?: number | null } | { do: 'resume' } | { do: 'wake-now' }
  /** the hours of its day, and whether it is on call; null: that stays as it is. Its limits stay in any case */
  | { do: 'day'; schedule: PartIn[] | null; onCall: boolean | null }
  /** lowers what it may cost a day, and never raises it */
  | { do: 'at-most'; day: number }
  /** on a plan: which part of its five hours it may use, 0 to 1 */
  | { do: 'part'; five: number }
  /** its share of the money of this model, as it was; null: all of it */
  | { do: 'limit'; model: string; day: number | null; week: number | null })
export type Done = { creature: CreatureKey; ok: boolean; /** nothing had to be changed */ same?: true; error?: string }
export type Outcome = { ok: boolean; results: Done[]; undo?: Step[] }
/** One creature of this machine, as the steps need it. */
export type Doer = {
  lives(): boolean
  paused(): boolean
  /** when its pause ends by itself; null: when you say so */
  pausedUntil(): number | null
  /** sends it a command and keeps that in its log */
  order(c: Command): Promise<Result>
  /** asks without a trace */
  ask(c: Command | ModelCommand): Promise<Result>
}

const MAX_STEPS = 300
const FIELDS: Record<Step['do'], string[]> = { pause: [], resume: [], 'wake-now': [], day: ['schedule', 'onCall'], 'at-most': ['day'], part: ['five'], limit: ['model', 'day', 'week'] }
const OPTIONAL: Partial<Record<Step['do'], string>> = { pause: 'until' }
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
    if (Object.keys(s).some((k) => k !== 'do' && k !== 'creature' && k !== OPTIONAL[s.do as Step['do']] && !fields.includes(k)) || !fields.every((k) => k in s)) throw new Error(`${s.do} takes ${['creature', ...fields].join(', ')}`)
    const c = s.creature
    if (!(typeof c === 'number' && Number.isInteger(c) && c > 0) && !(typeof c === 'string' && /^h\d{1,6}:\d{1,4}$/.test(c))) throw new Error('creature must be a creature id')
    if (seen.has(String(c))) throw new Error(`creature ${c} is there twice`)
    seen.add(String(c))
    if (s.do === 'at-most' && !isAmount(s.day)) throw new Error('day must be an amount in dollars')
    if (s.do === 'part' && !(isAmount(s.five) && s.five <= 1)) throw new Error('five must be a part of the five hours, above 0 and up to 1')
    if (s.do === 'limit' && (typeof s.model !== 'string' || ![s.day, s.week].every((v) => v === null || isAmount(v)))) throw new Error('a limit needs its model, and day and week in dollars or null')
    if (s.do === 'pause' && s.until !== undefined && s.until !== null && !Number.isInteger(s.until)) throw new Error('until must be a time in milliseconds, or null')
    if (s.do === 'day') checkPatch(daySet(s))
    return s as Step
  })
}

const daySet = (s: { schedule?: unknown; onCall?: unknown }): Patch => ({ ...(s.schedule === null ? {} : { schedule: s.schedule }), ...(s.onCall === null ? {} : { onCall: s.onCall }) }) as Patch

type Did = { ok: true; same?: true; undo?: Step } | { ok: false; error: string }
const no = (error: string): Did => ({ ok: false, error })

async function setLimit(d: Doer, s: Step & { do: 'at-most' | 'limit' }): Promise<Did> {
  const r = await d.ask({ do: 'creature-model-get' })
  if (!r.ok || !r.mind) return no(r.error ?? 'what it thinks with cannot be read')
  const { model, limit } = r.mind
  if (!model) return no('it has no model to think with')
  if (limit?.kind === 'usage') return no('it thinks with a plan, which has no price a day')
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

async function setPart(d: Doer, s: Step & { do: 'part' }): Promise<Did> {
  const mind = await d.ask({ do: 'creature-model-get' })
  if (mind.ok && mind.mind?.limit && mind.mind.limit.kind !== 'usage') return no('it does not think with a plan')
  const { ok, settings, error } = await d.ask({ do: 'settings-get' })
  if (!ok || !settings) return no(error ?? 'its limits cannot be read')
  const had = settings.quota.fiveHour
  if (had === s.five) return { ok: true, same: true }
  const r = await d.order({ do: 'settings', set: { quota: { fiveHour: s.five } } })
  return r.ok ? { ok: true, undo: { creature: s.creature, do: 'part', five: had } } : no(r.error ?? 'the helper failed')
}

async function setDay(d: Doer, s: Step & { do: 'day' }): Promise<Did> {
  const now = async () => {
    const { ok, settings, error } = await d.ask({ do: 'settings-get' })
    if (!ok || !settings) throw new Error(error ?? 'its day cannot be read')
    // no kind is a word of its own: undone, it must not stay as it was
    return { schedule: settings.schedule.map((w): PartIn => ({ ...w, kind: w.kind ?? null })), onCall: settings.onCall === true }
  }
  const was = await now()
  const r = await d.order({ do: 'settings', set: daySet(s) })
  if (!r.ok) return no(r.error ?? 'the helper failed')
  const is = await now()
  const same = { schedule: isDeepStrictEqual(is.schedule, was.schedule), onCall: is.onCall === was.onCall }
  if (same.schedule && same.onCall) return { ok: true, same: true }
  return { ok: true, undo: { creature: s.creature, do: 'day', schedule: same.schedule ? null : was.schedule, onCall: same.onCall ? null : was.onCall } }
}

async function doStep(d: Doer, s: Step): Promise<Did> {
  if (!d.lives()) return no('nobody lives there')
  if (s.do === 'at-most' || s.do === 'limit') return setLimit(d, s)
  if (s.do === 'part') return setPart(d, s)
  if (s.do === 'day') return setDay(d, s)
  const paused = d.paused(), until = paused ? d.pausedUntil() : null
  const pauseAgain: Step = { creature: s.creature, do: 'pause', ...(until === null ? {} : { until }) }
  if (s.do === 'pause' && paused && s.until !== undefined && s.until !== until) {
    const r = await d.order({ do: 'pause', until: s.until })
    return r.ok ? { ok: true, undo: { ...pauseAgain, until } } : no(r.error ?? 'the helper failed')
  }
  if (s.do === 'wake-now' ? paused : paused === (s.do === 'pause')) return s.do === 'wake-now' ? no('it is paused') : { ok: true, same: true }
  const r = await d.order(s.do === 'pause' && s.until ? { do: 'pause', until: s.until } : { do: s.do })
  if (!r.ok) return no(r.error ?? 'the helper failed')
  // a wake that was asked for cannot be taken back
  return { ok: true, ...(s.do === 'wake-now' ? {} : { undo: s.do === 'pause' ? { creature: s.creature, do: 'resume' } : pauseAgain }) }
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
    try { r = d ? await doStep(d, s) : no('no such creature') } catch (err) { console.error('web: many', s.creature, err); r = no(wentWrong(err, 'something failed; the log has the details')) }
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
