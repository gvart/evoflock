// The owner's settings: the day's parts and their activity profiles, the quota, the reserves and the models.
// The keeper ships without the engine, so the validation, the built-in profiles and the reading of the older
// schedule form are copied here; test/settings.test.ts checks they agree with the engine.
//
// What the owner sees (Settings) and what limits.json holds differ in two ways: a profile's name is kept on the
// keeper's side (names.json in the creature's keeper data), never where the creature can read it; and limits.json
// calls a session maxWakeMinutes, as the engine does.
//
// The quota is the creature's own use, not the account's. The engine reads the account's usage (five-hour and weekly
// percentages) before and during each wake and counts the rise during its own wakes as its own (ownFive, ownWeek);
// what the owner or another creature uses between its wakes never counts against it. The limit: anything else using
// the same account while it is awake is counted as its own, since the usage reading cannot tell them apart. When
// usage cannot be read and its five-hour quota is under 100%, its wake time in the last five hours stands in
// (a quota of 40% allows 2 hours in any 5). When the whole subscription runs out, the usual backoff applies.
import { wentWrong } from './full.ts'

/** the older window form, still read and migrated */
export type WindowSpec = { start: string; end: string; share: number; maxWakeMinutes?: number; maxRestMinutes?: number } // "HH:MM" local time
/** maxSessionMinutes null: the whole part (0 only for the built-in asleep); maxRestMinutes null: no limit */
export type ProfileView = { id: string; name: string; builtin: boolean; maxSessionMinutes: number | null; maxRestMinutes: number | null }
/** What a part of the day is for. Asleep is the only profile of sleep, and of nothing else. */
export type Kind = 'sleep' | 'rest' | 'work' | 'anything'
const KINDS: readonly unknown[] = ['sleep', 'rest', 'work', 'anything'] satisfies Kind[]
/** kind: left out when nobody said what the part is for */
export type PartView = { start: string; end: string; profile: string; kind?: Kind }
/** A part as it is sent. No profile: it stays as long awake as it was at these hours. No kind: what these hours were for stays
 *  as it is; null: nothing is said of it. */
export type PartIn = { start: string; end: string; profile?: string | null; kind?: Kind | null }
export type Quota = { fiveHour: number; week: number }
export type Model = 'haiku' | 'sonnet' | 'opus'
export type Settings = {
  quota: Quota; profiles: ProfileView[]; schedule: PartView[]; fiveHourReserve: number; weeklyReserve: number
  // what the engine runs with; config.json may name any model, only a patch is held to MODELS
  models: { routine: string; deep: string }; nightStartHour: number; nightEndHour: number
  /** it wakes only when you write to it. Its hours are kept for when it is not on call any more */
  onCall: boolean
}
/** a custom profile as the owner sends it: id null or 'new-…' for a new one */
export type ProfileIn = { id: string | null; name: string; maxSessionMinutes: number | null; maxRestMinutes: number | null }
export type Patch = Partial<Omit<Settings, 'quota' | 'profiles' | 'schedule'>> & {
  quota?: Partial<Quota>; profiles?: ProfileIn[]; schedule?: PartIn[]
  /** the older form of a schedule: migrated by the helper against the profiles it has */
  oldSchedule?: WindowSpec[]
}

// --- a copy of engine/src/schedule.ts BUILTIN_PROFILES, with the names the owner sees ---
export const BUILTINS: ProfileView[] = [
  { id: 'asleep', name: 'Asleep', builtin: true, maxSessionMinutes: 0, maxRestMinutes: 0 },
  { id: 'dozing', name: 'Dozing', builtin: true, maxSessionMinutes: 20, maxRestMinutes: 180 },
  { id: 'steady', name: 'Steady', builtin: true, maxSessionMinutes: 60, maxRestMinutes: 45 },
  { id: 'restless', name: 'Restless', builtin: true, maxSessionMinutes: null, maxRestMinutes: 5 },
]
const BUILTIN_IDS = new Set(BUILTINS.map((b) => b.id))
// the engine's run time per wake and its rest, when an older window does not set them
const WAKE_LIMIT_MIN = 60
const OLD_MAX_REST_MIN = 5
// --- end of copy ---

export const KEYS = ['quota', 'profiles', 'schedule', 'fiveHourReserve', 'weeklyReserve', 'models', 'nightStartHour', 'nightEndHour', 'onCall'] as const
const MODELS: readonly string[] = ['haiku', 'sonnet', 'opus']

export class Invalid extends Error {}
/** What the page may show of an error: our own words only. What the system or a program said holds paths and commands. */
export const plainReason = (err: unknown): string => (err instanceof Invalid ? err.message : wentWrong(err, 'something failed on its machine; the log there has the details'))

// --- a copy of engine/src/schedule.ts validSchedule ---
const DAY_MIN = 24 * 60
const MAX_PARTS = 96 // one for every quarter of an hour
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
  if (!Array.isArray(v) || v.length < 1 || v.length > MAX_PARTS) return `schedule must be a list of 1 to ${MAX_PARTS} windows`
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
const isMin = (v: unknown, lo: number, hi: number) => typeof v === 'number' && Number.isInteger(v) && v >= lo && v <= hi
const lenOf = (w: { start: string; end: string }) => (minutes(w.end)! - minutes(w.start)! + DAY_MIN) % DAY_MIN || DAY_MIN
const PROFILE_ID = /^[a-z0-9][a-z0-9-]{0,39}$/
const NEW_ID = /^new-[A-Za-z0-9_-]{1,30}$/

/** A part's shape (times that follow each other over 24 hours) and a profile name on each. */
function validPartShape(v: unknown): string | null {
  const why = validSchedule(Array.isArray(v) ? v.map((w) => ({ start: w?.start, end: w?.end, share: 1 })) : v)
  if (why) return why
  return (v as Record<string, unknown>[]).every((w) => typeof w.profile === 'string') ? null : 'every part must name a profile'
}
/** limits.json's custom profiles: {id: {maxWakeMinutes, maxRestMinutes}} — a copy of the engine's validProfile rule */
function validStored(p: unknown): boolean {
  if (!isObj(p)) return false
  return Object.entries(p).every(([id, v]) => PROFILE_ID.test(id) && !BUILTIN_IDS.has(id) && isObj(v) &&
    (v.maxWakeMinutes === null || isMin(v.maxWakeMinutes, 1, DAY_MIN)) && (v.maxRestMinutes === null || isMin(v.maxRestMinutes, 0, DAY_MIN)))
}
/** Whether a part with this profile can be for that. */
const fits = (kind: unknown, profile: string): kind is Kind => KINDS.includes(kind) && (kind === 'sleep') === (profile === 'asleep')
const isNew = (l: Record<string, unknown>) => Array.isArray(l.schedule) && l.schedule.length > 0 && l.schedule.every((w) => isObj(w) && 'profile' in w)

/** The older windows as parts and profiles: share 0 or no run time sleeps, a missing run time is the engine's
 *  wake limit, a missing rest is 5 minutes, a rest as long as the window is no limit. Profiles with the same
 *  numbers are one; new ones get ids after `taken`. */
export function migrate(ws: WindowSpec[], customs: ProfileView[], taken: Set<string>, wakeLimitMin = WAKE_LIMIT_MIN): { schedule: PartView[]; customs: ProfileView[]; fiveHour: number } {
  const out = [...customs]
  let n = 0
  const schedule = ws.map((w) => {
    if (w.share === 0 || w.maxWakeMinutes === 0) return { start: w.start, end: w.end, profile: 'asleep' }
    const session = w.maxWakeMinutes === undefined ? wakeLimitMin : w.maxWakeMinutes >= lenOf(w) ? null : w.maxWakeMinutes
    const rest = w.maxRestMinutes === undefined ? OLD_MAX_REST_MIN : w.maxRestMinutes >= lenOf(w) ? null : w.maxRestMinutes
    let p = out.find((c) => c.maxSessionMinutes === session && c.maxRestMinutes === rest)
    if (!p) {
      let id: string
      do id = `p${++n}`; while (taken.has(id) || out.some((c) => c.id === id))
      p = { id, name: `Custom ${out.length + 1}`, builtin: false, maxSessionMinutes: session, maxRestMinutes: rest }
      out.push(p)
    }
    return { start: w.start, end: w.end, profile: p.id }
  })
  const most = Math.max(0, ...ws.map((w) => w.share))
  return { schedule, customs: out, fiveHour: most > 0 ? most : 1 }
}

type View = Settings & { customs: ProfileView[] }
function defaults(): View {
  const m = migrate([{ start: '00:00', end: '00:00', share: 1, maxWakeMinutes: WAKE_LIMIT_MIN, maxRestMinutes: DAY_MIN }], [], new Set())
  return {
    quota: { fiveHour: 1, week: 0.5 }, profiles: [], schedule: m.schedule, customs: m.customs,
    fiveHourReserve: 0.7, weeklyReserve: 0.85, models: { routine: 'opus', deep: 'opus' }, nightStartHour: 22, nightEndHour: 6, onCall: false,
  }
}

/** Applies one layer the way engine/src/config.ts loadConfig does; returns the keys it took. */
function layer(c: View, l: unknown, wakeLimitMin: number): (keyof Settings)[] {
  if (!isObj(l)) return []
  const took = new Set<keyof Settings>()
  if (isNum(l.weeklyShare, 0, 1)) { c.quota.week = l.weeklyShare; took.add('quota') }
  for (const k of ['fiveHourReserve', 'weeklyReserve'] as const) if (isNum(l[k], 0, 1)) { c[k] = l[k]; took.add(k) }
  for (const k of ['nightStartHour', 'nightEndHour'] as const) if (isHour(l[k])) { c[k] = l[k]; took.add(k) }
  if (typeof l.onCall === 'boolean') { c.onCall = l.onCall; took.add('onCall') }
  if (isNew(l)) {
    const stored = l.profiles === undefined ? {} : l.profiles
    if (validPartShape(l.schedule) === null && validStored(stored) &&
      (l.schedule as PartView[]).every((w) => BUILTIN_IDS.has(w.profile) || Object.hasOwn(stored as object, w.profile))) {
      c.schedule = (l.schedule as PartView[]).map((w) => ({ start: w.start, end: w.end, profile: w.profile, ...(fits(w.kind, w.profile) ? { kind: w.kind } : {}) }))
      c.customs = Object.entries(stored as Record<string, { maxWakeMinutes: number | null; maxRestMinutes: number | null }>)
        .map(([id, v], i) => ({ id, name: `Custom ${i + 1}`, builtin: false, maxSessionMinutes: v.maxWakeMinutes, maxRestMinutes: v.maxRestMinutes }))
      took.add('schedule'); took.add('profiles')
    }
  } else if (validSchedule(l.schedule) === null) {
    const m = migrate(l.schedule as WindowSpec[], [], new Set(), wakeLimitMin)
    c.schedule = m.schedule; c.customs = m.customs; c.quota.fiveHour = m.fiveHour
    took.add('schedule'); took.add('profiles'); took.add('quota')
  }
  if (isObj(l.quota)) {
    if (isNum(l.quota.week, 0, 1)) { c.quota.week = l.quota.week; took.add('quota') }
    if (isNum(l.quota.fiveHour, 0, 1)) { c.quota.fiveHour = l.quota.fiveHour; took.add('quota') }
  }
  if (isObj(l.models)) {
    let any = false
    if (isStr(l.models.routine)) { c.models.routine = l.models.routine; any = true }
    if (isStr(l.models.deep)) { c.models.deep = l.models.deep; any = true }
    if (any) took.add('models')
  }
  return [...took]
}

export function effective(configJson: unknown, limitsJson: unknown, names: Record<string, string> = {}): Settings {
  return effectiveWith(configJson, limitsJson, names).settings
}

/** The settings as the owner sees them. `overridden`: the keys the owner's limits.json decides. */
export function effectiveWith(configJson: unknown, limitsJson: unknown, names: Record<string, string> = {}): { settings: Settings; customs: ProfileView[]; overridden: (keyof Settings)[] } {
  const c = defaults()
  const wakeLimitMin = isObj(configJson) && isNum(configJson.wakeLimitMs, 1, Number.MAX_SAFE_INTEGER) ? configJson.wakeLimitMs / 60_000 : WAKE_LIMIT_MIN
  layer(c, configJson, wakeLimitMin)
  const overridden = layer(c, limitsJson, wakeLimitMin)
  const customs = c.customs.map((p) => ({ ...p, name: typeof names[p.id] === 'string' && names[p.id] ? names[p.id]! : p.name }))
  const { customs: _, ...rest } = c
  return { settings: { ...rest, profiles: [...BUILTINS.map((b) => ({ ...b })), ...customs] }, customs, overridden }
}

/** The numbers a part's profile gives, as the engine reads them. */
export const resolve = (s: Settings) => s.schedule.map((w) => {
  const p = s.profiles.find((x) => x.id === w.profile)!
  return { start: w.start, end: w.end, maxWakeMinutes: p.maxSessionMinutes, maxRestMinutes: p.maxRestMinutes }
})

/** A validated copy of the patch, holding only known keys. Throws Invalid with the first reason. Whether every part
 *  names a profile that exists is the helper's to check, against the profiles it has. */
export function checkPatch(p: unknown): Patch {
  if (!isObj(p)) throw new Invalid('settings must be an object')
  const allowed = [...KEYS, 'weeklyShare'] as string[]
  const extra = Object.keys(p).filter((k) => !allowed.includes(k))
  if (extra.length) throw new Invalid(`unexpected fields: ${extra.join(', ')}`)
  const out: Patch = {}
  if ('quota' in p || 'weeklyShare' in p) {
    const q = 'quota' in p ? p.quota : {}
    if (!isObj(q)) throw new Invalid('quota must be an object')
    const bad = Object.keys(q).filter((k) => k !== 'fiveHour' && k !== 'week')
    if (bad.length) throw new Invalid(`unexpected fields: ${bad.map((k) => 'quota.' + k).join(', ')}`)
    const qq: Partial<Quota> = {}
    // weeklyShare: the older name of the weekly quota
    if ('weeklyShare' in p) { if (!isNum(p.weeklyShare, 0, 1)) throw new Invalid('weeklyShare must be a number from 0 to 1'); qq.week = p.weeklyShare }
    for (const k of ['fiveHour', 'week'] as const) {
      if (!(k in q)) continue
      if (!validShare(q[k])) throw new Invalid(`quota.${k} must be 0 to 1 in steps of 5%`)
      qq[k] = q[k] as number
    }
    out.quota = qq
  }
  if ('profiles' in p) {
    const ps = p.profiles
    if (!Array.isArray(ps) || ps.length > 16) throw new Invalid('profiles must be a list of up to 16')
    const names = new Set<string>()
    out.profiles = ps.map((x) => {
      if (!isObj(x)) throw new Invalid('each profile must be an object')
      const extra = Object.keys(x).filter((k) => !['id', 'name', 'builtin', 'maxSessionMinutes', 'maxRestMinutes'].includes(k))
      if (extra.length) throw new Invalid(`unexpected fields: ${extra.map((k) => 'profiles.' + k).join(', ')}`)
      if (x.builtin === true || (typeof x.id === 'string' && BUILTIN_IDS.has(x.id))) throw new Invalid('the built-in profiles cannot be changed')
      if (!(x.id === null || x.id === undefined || (typeof x.id === 'string' && (PROFILE_ID.test(x.id) || NEW_ID.test(x.id))))) throw new Invalid('a profile id must be null, new-… or one it has')
      const name = typeof x.name === 'string' ? x.name.trim() : ''
      if (name.length < 1 || name.length > 40) throw new Invalid('a profile name must be 1 to 40 characters')
      const key = name.toLowerCase()
      if (names.has(key) || BUILTINS.some((b) => b.name.toLowerCase() === key)) throw new Invalid(`two profiles are called ${name}`)
      names.add(key)
      if (!(x.maxSessionMinutes === null || isMin(x.maxSessionMinutes, 1, DAY_MIN))) throw new Invalid('a session must be 1 to 1440 minutes, or the whole part')
      if (!(x.maxRestMinutes === null || isMin(x.maxRestMinutes, 0, DAY_MIN))) throw new Invalid('a rest must be 0 to 1440 minutes, or no limit')
      return { id: (x.id ?? null) as string | null, name, maxSessionMinutes: x.maxSessionMinutes as number | null, maxRestMinutes: x.maxRestMinutes as number | null }
    })
  }
  if ('schedule' in p) {
    const v = p.schedule
    if (Array.isArray(v) && v.length > 0 && v.every((w) => isObj(w) && 'share' in w && !('profile' in w))) {
      // the older form, as first-run setup may still send it
      const why = validSchedule(v)
      if (why) throw new Invalid(why)
      out.oldSchedule = (v as WindowSpec[]).map((w) => ({
        start: w.start, end: w.end, share: w.share,
        ...(w.maxWakeMinutes === undefined ? {} : { maxWakeMinutes: w.maxWakeMinutes }),
        ...(w.maxRestMinutes === undefined ? {} : { maxRestMinutes: w.maxRestMinutes }),
      }))
    } else {
      const why = validSchedule(Array.isArray(v) ? v.map((w) => ({ start: w?.start, end: w?.end, share: 1 })) : v)
      if (why) throw new Invalid(why)
      out.schedule = (v as Record<string, unknown>[]).map((w) => {
        const { start, end, profile = null, kind } = w
        if (kind !== undefined && kind !== null && !KINDS.includes(kind)) throw new Invalid('what a part is for must be sleep, rest, work or anything')
        if (profile === null ? !kind : typeof profile !== 'string') throw new Invalid('every part must name a profile, or say what it is for')
        if (typeof profile === 'string' && kind && !fits(kind, profile)) throw new Invalid('only a part for sleep has the profile asleep, and it has no other')
        return { start, end, ...(profile === null ? {} : { profile }), ...(kind === undefined ? {} : { kind }) } as PartIn
      })
    }
  }
  for (const k of ['fiveHourReserve', 'weeklyReserve'] as const) {
    if (!(k in p)) continue
    if (!isNum(p[k], 0, 1)) throw new Invalid(`${k} must be a number from 0 to 1`)
    out[k] = p[k]
  }
  for (const k of ['nightStartHour', 'nightEndHour'] as const) {
    if (!(k in p)) continue
    if (!isHour(p[k])) throw new Invalid(`${k} must be a whole hour from 0 to 23`)
    out[k] = p[k]
  }
  if ('onCall' in p) {
    if (typeof p.onCall !== 'boolean') throw new Invalid('onCall must be true or false')
    out.onCall = p.onCall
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

const pastStart = (w: { start: string }, m: number) => (m - minutes(w.start)! + DAY_MIN) % DAY_MIN
/** What was left out of the parts is taken from the day as it was, hour by hour. Parts of a day with kinds that are alike and
 *  follow each other become one: a wake ends with its part. `known`: whether there is such a profile. */
function fill(set: PartIn[], was: PartView[], known: (id: string) => boolean): PartView[] {
  const spoken = set.some((w) => w.kind) || was.some((w) => w.kind)
  if (!spoken) return set.map(({ start, end, profile }) => ({ start, end, profile: profile! }))
  // the profile it is awake with for most of its day, where these hours had none
  const awake = new Map<string, number>()
  for (const w of was) if (w.profile !== 'asleep' && known(w.profile)) awake.set(w.profile, (awake.get(w.profile) ?? 0) + lenOf(w))
  const usual = [...awake].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 'steady'
  const hm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
  const out: PartView[] = []
  for (const w of set) {
    const at = minutes(w.start)!, whole = lenOf(w)
    const cuts = w.profile && w.kind !== undefined ? [] : was.map((x) => pastStart(w, minutes(x.start)!)).filter((d) => d > 0 && d < whole)
    for (const d of [0, ...new Set(cuts)].sort((a, b) => a - b)) {
      const m = (at + d) % DAY_MIN, before = was.find((x) => pastStart(x, m) < lenOf(x))!
      const profile = w.profile ?? (w.kind === 'sleep' ? 'asleep' : before.profile !== 'asleep' && known(before.profile) ? before.profile : usual)
      const kind = w.kind !== undefined ? w.kind : fits(before.kind, profile) ? before.kind : before.kind ? (profile === 'asleep' ? 'sleep' : 'anything') : null
      const last = out.at(-1)
      if (last && last.profile === profile && last.kind === (kind ?? undefined)) continue
      out.push({ start: hm(m), end: '', profile, ...(kind ? { kind } : {}) })
    }
  }
  const [first, last] = [out[0]!, out.at(-1)!]
  // also over midnight
  if (out.length > 1 && first.profile === last.profile && first.kind === last.kind) out.shift()
  return out.map((w, i) => ({ ...w, end: out[(i + 1) % out.length]!.start }))
}

/** The patch applied to what limits.json holds: the new limits.json, and the names of its own profiles.
 *  Throws Invalid when a part names a profile that would not exist. */
export function applyPatch(configJson: unknown, limitsJson: Record<string, unknown>, names: Record<string, string>, set: Patch): { limits: Record<string, unknown>; names: Record<string, string> | null } {
  const { settings: cur, customs } = effectiveWith(configJson, limitsJson, names)
  const { quota, profiles, schedule, oldSchedule, models, ...plain } = set
  const out: Record<string, unknown> = { ...limitsJson, ...plain }
  if (models) {
    const old = limitsJson.models
    out.models = isObj(old) ? { ...old, ...models } : models
  }
  if (!quota && !profiles && !schedule && !oldSchedule) return { limits: out, names: null }
  // anything about the day or the quota writes all three in the newer form: a save migrates the older one
  let mine = customs
  const ids = new Map<string, string>()
  // ids in use stay theirs; a profile that is dropped frees its id
  const kept = (p: ProfileIn) => p.id !== null && customs.some((c) => c.id === p.id)
  const taken = new Set(profiles ? profiles.filter(kept).map((p) => p.id!) : customs.map((c) => c.id))
  const fresh = () => { let n = 0, id: string; do id = `p${++n}`; while (taken.has(id)); taken.add(id); return id }
  if (profiles) {
    mine = profiles.map((p) => {
      const keep = kept(p)
      const id = keep ? p.id! : fresh()
      if (p.id !== null && !keep) ids.set(p.id, id)
      return { id, name: p.name, builtin: false, maxSessionMinutes: p.maxSessionMinutes, maxRestMinutes: p.maxRestMinutes }
    })
  }
  let parts = cur.schedule
  let q = { ...cur.quota }
  if (oldSchedule) {
    // merged with the profiles it keeps in the newer form; profiles read from an older or missing schedule go with it
    const m = migrate(oldSchedule, profiles || isNew(limitsJson) ? mine : [], profiles ? taken : new Set())
    parts = m.schedule; mine = m.customs; q.fiveHour = m.fiveHour
  }
  if (schedule) parts = fill(schedule.map((w) => (w.profile ? { ...w, profile: ids.get(w.profile) ?? w.profile } : w)), cur.schedule, (id) => BUILTIN_IDS.has(id) || mine.some((c) => c.id === id))
  if (!parts.every((w) => BUILTIN_IDS.has(w.profile) || mine.some((c) => c.id === w.profile))) throw new Invalid('every part must name a known profile')
  q = { ...q, ...quota }
  delete out.weeklyShare
  out.quota = q
  out.profiles = Object.fromEntries(mine.map((c) => [c.id, { maxWakeMinutes: c.maxSessionMinutes, maxRestMinutes: c.maxRestMinutes }]))
  out.schedule = parts
  return { limits: out, names: Object.fromEntries(mine.map((c) => [c.id, c.name])) }
}
