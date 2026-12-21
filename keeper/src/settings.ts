// The owner's settings: the engine's schedule, limits and model keys. The keeper ships without the
// engine, so the validation and defaults are copied here; test/settings.test.ts checks they agree.

// maxWakeMinutes: run time per wake in that window; missing means the engine's 60 minute fallback
// maxRestMinutes: the longest rest between wakes in that window; missing means the engine's 5 minutes
export type WindowSpec = { start: string; end: string; share: number; maxWakeMinutes?: number; maxRestMinutes?: number } // "HH:MM" local time
export type Model = 'haiku' | 'sonnet' | 'opus'
export type Settings = {
  schedule: WindowSpec[]; weeklyShare: number; fiveHourReserve: number; weeklyReserve: number
  // what the engine runs with; config.json may name any model, only a patch is held to MODELS
  models: { routine: string; deep: string }; nightStartHour: number; nightEndHour: number
}

export const DEFAULTS: Settings = {
  schedule: [{ start: '00:00', end: '00:00', share: 1, maxWakeMinutes: 60 }],
  weeklyShare: 0.5, fiveHourReserve: 0.7, weeklyReserve: 0.85,
  models: { routine: 'opus', deep: 'opus' }, nightStartHour: 22, nightEndHour: 6,
}
export const KEYS = Object.keys(DEFAULTS) as (keyof Settings)[]
const MODELS: readonly string[] = ['haiku', 'sonnet', 'opus']

export class Invalid extends Error {}

// --- a copy of engine/src/schedule.ts validSchedule ---
const DAY_MIN = 24 * 60
function minutes(t: unknown): number | null {
  if (typeof t !== 'string') return null
  const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(t)
  if (!m) return null
  const v = Number(m[1]) * 60 + Number(m[2])
  return v % 15 === 0 ? v : null
}
const validShare = (v: unknown) =>
  typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1 && Math.abs(v * 20 - Math.round(v * 20)) < 1e-9

/** null when valid, else the reason */
export function validSchedule(v: unknown): string | null {
  if (!Array.isArray(v) || v.length < 1 || v.length > 8) return 'schedule must be a list of 1 to 8 windows'
  const ws = v as Partial<Record<keyof WindowSpec, unknown>>[]
  if (!ws.every((w) => w && typeof w === 'object' && minutes(w.start) !== null && minutes(w.end) !== null)) {
    return 'times must be HH:MM in steps of 15 minutes'
  }
  if (!ws.every((w) => validShare(w.share))) return 'share must be 0 to 1 in steps of 5%'
  const len = (w: (typeof ws)[number]) => (minutes(w.end)! - minutes(w.start)! + DAY_MIN) % DAY_MIN || DAY_MIN
  const validMax = (w: (typeof ws)[number]) =>
    w.maxWakeMinutes === undefined || (typeof w.maxWakeMinutes === 'number' && Number.isInteger(w.maxWakeMinutes) && w.maxWakeMinutes >= 0 && w.maxWakeMinutes <= len(w))
  if (!ws.every(validMax)) return "run time per wake must be whole minutes from 0 to the window's length"
  const validRest = (w: (typeof ws)[number]) =>
    w.maxRestMinutes === undefined || (typeof w.maxRestMinutes === 'number' && Number.isInteger(w.maxRestMinutes) && w.maxRestMinutes >= 0 && w.maxRestMinutes <= DAY_MIN)
  if (!ws.every(validRest)) return 'rest between wakes must be whole minutes from 0 to 1440'
  let total = 0
  for (let i = 0; i < ws.length; i++) {
    const s = minutes(ws[i]!.start)!
    const e = minutes(ws[i]!.end)!
    total += (e - s + DAY_MIN) % DAY_MIN || DAY_MIN
    if (i + 1 < ws.length && e !== minutes(ws[i + 1]!.start)) return 'windows must follow each other with no gap or overlap'
  }
  if (total > DAY_MIN) return 'windows must follow each other with no gap or overlap'
  if (total < DAY_MIN || minutes(ws.at(-1)!.end) !== minutes(ws[0]!.start)) return 'windows must cover all 24 hours'
  return null
}
// --- end of copy ---

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const isNum = (v: unknown, lo: number, hi: number): v is number => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi
const isStr = (v: unknown): v is string => typeof v === 'string' && v.length > 0
const isHour = (v: unknown): v is number => isNum(v, 0, 23) && Number.isInteger(v)
const copySchedule = (s: WindowSpec[]): WindowSpec[] =>
  s.map((w) => ({
    start: w.start, end: w.end, share: w.share,
    ...(w.maxWakeMinutes === undefined ? {} : { maxWakeMinutes: w.maxWakeMinutes }),
    ...(w.maxRestMinutes === undefined ? {} : { maxRestMinutes: w.maxRestMinutes }),
  }))

/** A validated copy of the patch, holding only known keys. Throws Invalid with the first reason. */
export function checkPatch(p: unknown): Partial<Settings> {
  if (!isObj(p)) throw new Invalid('settings must be an object')
  const extra = Object.keys(p).filter((k) => !(KEYS as string[]).includes(k))
  if (extra.length) throw new Invalid(`unexpected fields: ${extra.join(', ')}`)
  const out: Partial<Settings> = {}
  if ('schedule' in p) {
    const why = validSchedule(p.schedule)
    if (why) throw new Invalid(why)
    out.schedule = copySchedule(p.schedule as WindowSpec[])
  }
  for (const k of ['weeklyShare', 'fiveHourReserve', 'weeklyReserve'] as const) {
    if (!(k in p)) continue
    if (!isNum(p[k], 0, 1)) throw new Invalid(`${k} must be a number from 0 to 1`)
    out[k] = p[k]
  }
  for (const k of ['nightStartHour', 'nightEndHour'] as const) {
    if (!(k in p)) continue
    if (!isHour(p[k])) throw new Invalid(`${k} must be a whole hour from 0 to 23`)
    out[k] = p[k]
  }
  if ('models' in p) {
    const m = p.models
    if (!isObj(m)) throw new Invalid('models must be an object')
    const bad = Object.keys(m).filter((k) => k !== 'routine' && k !== 'deep')
    if (bad.length) throw new Invalid(`unexpected fields: ${bad.map((k) => 'models.' + k).join(', ')}`)
    const mm: Partial<Settings['models']> = {}
    for (const k of ['routine', 'deep'] as const) {
      if (!(k in m)) continue
      if (typeof m[k] !== 'string' || !MODELS.includes(m[k])) throw new Invalid(`models.${k} must be haiku, sonnet or opus`)
      mm[k] = m[k]
    }
    out.models = mm as Settings['models']
  }
  if (Object.keys(out).length === 0) throw new Invalid('nothing to change')
  return out
}

/** Applies one layer the way engine/src/config.ts loadConfig does; returns the keys it took. */
function layer(c: Settings, l: unknown): (keyof Settings)[] {
  if (!isObj(l)) return []
  const took: (keyof Settings)[] = []
  if (validSchedule(l.schedule) === null) { c.schedule = copySchedule(l.schedule as WindowSpec[]); took.push('schedule') }
  for (const k of ['weeklyShare', 'fiveHourReserve', 'weeklyReserve'] as const) if (isNum(l[k], 0, 1)) { c[k] = l[k]; took.push(k) }
  for (const k of ['nightStartHour', 'nightEndHour'] as const) if (isHour(l[k])) { c[k] = l[k]; took.push(k) }
  if (isObj(l.models)) {
    let any = false
    if (isStr(l.models.routine)) { c.models.routine = l.models.routine; any = true }
    if (isStr(l.models.deep)) { c.models.deep = l.models.deep; any = true }
    if (any) took.push('models')
  }
  return took
}

export function effective(configJson: unknown, limitsJson: unknown): Settings {
  return effectiveWith(configJson, limitsJson).settings
}

/** `overridden`: the keys the owner's limits.json decides. */
export function effectiveWith(configJson: unknown, limitsJson: unknown): { settings: Settings; overridden: (keyof Settings)[] } {
  const c: Settings = { ...DEFAULTS, schedule: copySchedule(DEFAULTS.schedule), models: { ...DEFAULTS.models } }
  layer(c, configJson)
  return { settings: c, overridden: layer(c, limitsJson) }
}
