import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { chmodSync, chownSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { sizes, type Price, type Rate } from './money.ts'

/** The saved models (models.json), which one each creature was given, with the token the relay knows it by
 *  (minds.json), and the models' keys (keys.json, {model id: {key, url}}, each with the address it was saved for), in one folder: root:keeper-relay 0750, files 0640.
 *  Only the helper writes them, one change at a time; the relay reads them at every call, and no one else can. */
export type Provider = 'claude' | 'local' | 'chatgpt' | 'openrouter' | 'openai' | 'gemini' | 'anthropic'
export type Format = 'chat' | 'responses' | 'gemini' | 'messages'
/** What a model costs and may cost, in dollars. `list`: what a price list said last, by which a later rise is known.
 *  `confirm`: the list has changed since someone confirmed the price. `varies`: the list has no fixed price for it now. */
export type Money = { price: Price; deepPrice: Price | null; day: number; week: number; checkedAt: number
  list?: { price: Price | null; deepPrice: Price | null }; confirm?: true; varies?: true }
/** An entry without `money` has a limit in hours. */
export type ModelEntry = {
  id: string; name: string; provider: Provider
  modelId: string; deepId: string | null
  baseUrl: string | null; keyEnd: string | null // last four characters
  contextWindow: number | null
  /** the window is what a test found, not what someone entered: the next test may change it */
  measured?: true
  /** whether it thinks before it answers, where that is known */
  thinks?: boolean
  /** whether it understands pictures, where that is known */
  pictures?: boolean
  /** it takes its tools only in the older place; see format-responses.ts */
  plainTools?: true
  /** every call asks for as little chance as its server takes: temperature 0 and one seed. Only for a server of one's own:
   *  other makers set this themselves, and some refuse a call that names it */
  calm?: true
  money?: Money
  /** it is a model of the house this computer is paired with: every call goes on there, where its key and money are.
   *  `format`: how it is spoken to; `money`: whether the house counts money for it */
  far?: { format: Format; money: boolean }
  /** `ms`: how long its first answer took */
  test: { at: number; answered: boolean; tools: boolean; error: string | null; ms?: number } | null
}
/** What a creature may use of its model: the shares of Claude's own numbers, minutes awake a day, or its share of the
 *  model's money in dollars, null for up to all of it. */
export type Limit = { kind: 'usage' } | { kind: 'time'; minutesPerDay: number } | { kind: 'money'; day: number | null; week: number | null }
/** A model a creature had, with its limit for that one. */
export type Earlier = { model: string; until: number; limit?: Limit }
/** `before`: the models it had, one of which the wake that runs now may have: allowed until that is over, and for a day at
 *  most. `restart`: it has to be started again to know its token. `lifeEnds`: from the helper's own record. */
export type Given = { model: string; token: string; limit?: Limit; lifeEnds?: number; before?: Earlier[]; restart?: true; /** a copy that the lab made: its calls count for the lab's day as well */ lab?: true }
type Minds = {
  creatures: Record<string, Given>
  /** tokens of test runs; they end by themselves in case the helper dies */
  tests: { model: string; token: string; until: number; /** a call of the lab, which has a limit of its own */ lab?: true }[]
}

export const MODELS_DIR = '/etc/creature-models'
/** Claude as a creature's own login gives it: always there, never saved, and not reached through here. */
export const CLAUDE = 'claude'
/** The provider of models that are used with a ChatGPT plan, and the name its one sign-in has among the keys. */
export const PLAN = 'chatgpt'
/** Where each provider is. Never entered by anyone, and a key is only ever sent there. */
export const BASE: Record<Exclude<Provider, 'claude' | 'local' | 'chatgpt'>, string> = {
  openrouter: 'https://openrouter.ai/api/v1', openai: 'https://api.openai.com/v1',
  gemini: 'https://generativelanguage.googleapis.com/v1beta', anthropic: 'https://api.anthropic.com',
}
export const isPaid = (p: unknown): p is keyof typeof BASE => typeof p === 'string' && Object.hasOwn(BASE, p)
const FORMAT: Partial<Record<Provider, Format>> = { openai: 'responses', chatgpt: 'responses', gemini: 'gemini', anthropic: 'messages' }
/** The address of a provider that has one of its own, null for a server of one's own. */
export const fixedBase = (p: unknown): string | null => (isPaid(p) ? BASE[p] : p === PLAN ? BASE.openai : null)
/** Under which name its key is saved: all models of the plan share one. */
export const keyIdOf = (m: { id: string; provider: Provider }): string => (m.provider === PLAN ? PLAN : m.id)
export const formatOf = (m: ModelEntry): Format => m.far?.format ?? FORMAT[m.provider] ?? 'chat'
/** The memory of a paid model when nobody chose another: what one call sets aside grows with it. */
export const PAID_WINDOW = 64_000
const TEST_MS = 10 * 60_000
const BEFORE_MS = 24 * 3_600_000
const modelsFile = (dir: string) => join(dir, 'models.json')
const mindsFile = (dir: string) => join(dir, 'minds.json')

const isObject = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v)
const isMinds = (v: unknown): v is Minds => isObject(v) && isObject(v.creatures) && Array.isArray(v.tests)

// what each file last held when it could be read whole
const good = new Map<string, unknown>()
function load<T>(file: string, valid: (v: unknown) => v is T, empty: T, writing = false): T {
  try {
    const v: unknown = JSON.parse(readFileSync(file, 'utf8'))
    if (valid(v)) { good.set(file, v); return v }
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') { good.delete(file); return empty }
  }
  if (writing && !good.has(file)) throw new Error(`${file} cannot be read; it is left as it is`)
  return (good.get(file) as T | undefined) ?? empty
}
/** A group's number in /etc/group. */
export function groupId(text: string, name: string): number | null {
  const gid = Number(text.split('\n').map((l) => l.split(':')).find((f) => f[0] === name)?.[2] || NaN)
  return Number.isInteger(gid) ? gid : null
}
/** A folder of ours that the relay reads, as the installer makes it: closed to everyone else from the first moment. */
export function makeDir(dir: string): void {
  if (existsSync(dir)) return
  const root = process.getuid?.() === 0
  const gid = root ? groupId(readFileSync('/etc/group', 'utf8'), 'keeper-relay') : null
  if (root && gid === null) throw new Error('there is no group keeper-relay on this host')
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  try {
    if (gid !== null) chownSync(dir, 0, gid)
    chmodSync(dir, 0o750)
  } catch (err) { rmSync(dir, { recursive: true, force: true }); throw err }
}
export function save(dir: string, file: string, v: unknown): void {
  makeDir(dir)
  const tmp = `${file}.${randomBytes(6).toString('hex')}.tmp`
  try {
    writeFileSync(tmp, JSON.stringify(v, null, 2) + '\n', { mode: 0o640, flag: 'wx' })
    chmodSync(tmp, 0o640)
    // written by root, read by the relay through the folder's group
    if (process.getuid?.() === 0) chownSync(tmp, 0, statSync(dir).gid)
    renameSync(tmp, file)
  } catch (err) { rmSync(tmp, { force: true }); throw err }
}

const RATES = ['input', 'cached', 'write', 'output'] as const
const MAX_RATE = 10_000
const isRate = (v: unknown): v is number => typeof v === 'number' && v >= 0 && v <= MAX_RATE
const rateOf = (v: Record<string, unknown>) => (RATES.every((k) => isRate(v[k])) ? Object.fromEntries(RATES.map((k) => [k, v[k]])) as Rate : null)
const only = (v: Record<string, unknown>, keys: readonly string[]) => Object.keys(v).every((k) => keys.includes(k))
/** A price, or null when any of it is not one: part of a price would make a call cheap. */
export function cleanPrice(v: unknown): Price | null {
  if (!isObject(v) || !only(v, [...RATES, 'call', 'over'])) return null
  const base = rateOf(v)
  if (!base || (v.call !== undefined && !isRate(v.call))) return null
  const call = v.call === undefined ? {} : { call: v.call as number }
  if (v.over === undefined) return { ...base, ...call }
  if (!isObject(v.over) || !only(v.over, [...RATES, 'above'])) return null
  const { above } = v.over
  const over = rateOf(v.over)
  return over && typeof above === 'number' && Number.isSafeInteger(above) && above > 0 ? { ...base, ...call, over: { above, ...over } } : null
}
/** An amount someone may set as a limit: dollars above 0 with whole cents. */
export const isLimit = (v: unknown): v is number => typeof v === 'number' && v > 0 && v <= 1_000_000 && Math.round(v * 100) / 100 === v
/** A limit in whole nano-dollars, as the count wants it. */
export const nanoLimit = (dollars: number): number => Math.round(dollars * 100) * 10_000_000

function cleanMoney(v: unknown, deep: boolean): Money | null {
  if (!isObject(v)) return null
  const price = cleanPrice(v.price), deepPrice = cleanPrice(v.deepPrice)
  if (!price || (deep && !deepPrice) || !isLimit(v.day) || !isLimit(v.week) || typeof v.checkedAt !== 'number') return null
  const l = isObject(v.list) ? v.list : null
  return { price, deepPrice: deep ? deepPrice : null, day: v.day, week: v.week, checkedAt: v.checkedAt,
    ...(l ? { list: { price: cleanPrice(l.price), deepPrice: cleanPrice(l.deepPrice) } } : {}), ...(v.confirm === true ? { confirm: true as const } : {}), ...(v.varies === true ? { varies: true as const } : {}) }
}

/** What calls of a model with money can cost, by the format it speaks: `price` is its own or the one for deep thinking.
 *  What Claude's format is sent is never small. */
export function sizesOf(m: ModelEntry, price: Price = m.money!.price): ReturnType<typeof sizes> {
  const window = m.contextWindow ?? PAID_WINDOW
  return sizes(price, m.provider === 'anthropic' ? Math.max(window, 100_000) : window, formatOf(m) === 'responses' ? 9 : 6)
}
/** The most one call of it can cost, deep thinking included, in nano-dollars. */
export const largestOf = (m: ModelEntry): number => Math.max(...[m.money!.price, m.money!.deepPrice].flatMap((p) => (p ? [sizesOf(m, p).largest] : [])))

/** How fast it is, by how long a short answer took when it was tested; null when no test says. */
export const speedOf = (t: ModelEntry['test']): 'fast' | 'middling' | 'slow' | null => (!t?.answered || t.ms === undefined ? null : t.ms < 3000 ? 'fast' : t.ms < 10_000 ? 'middling' : 'slow')

/** Stands for the price and what the list said, as they are now: a form that sends a price gives back the one it was filled
 *  with, so a price that changed meanwhile is not confirmed unseen. null: no money is counted. */
export const priceMark = (m: ModelEntry): string | null => (m.money
  ? createHash('sha256').update(JSON.stringify([m.modelId, m.deepId, m.money.price, m.money.deepPrice, m.money.list ?? null, m.money.varies ?? false])).digest('hex').slice(0, 16) : null)

/** Why no call of a model with money may be made, whatever is left of it; null when there is no reason. */
export const moneyTrouble = (m: ModelEntry): string | null => (m.money?.varies ? 'this model has no fixed price any more, so its money cannot be counted' : null)

/** The limit of a creature as its model has it now: when money came to be counted, minutes are no limit of it any more, and
 *  a share is never more than the model's own limit. null: it has none that fits. */
export function limitOf(m: ModelEntry, g: { limit?: Limit }): Limit | null {
  // the house knows the amounts, and judges them
  if (m.far?.money) return { kind: 'money', day: null, week: null }
  if (m.money) {
    const { day, week } = g.limit?.kind === 'money' ? g.limit : { day: null, week: null }
    return { kind: 'money', day: day === null ? null : Math.min(day, m.money.day), week: week === null ? null : Math.min(week, m.money.week) }
  }
  return g.limit?.kind === 'time' ? g.limit : null
}

const str = (v: unknown) => (typeof v === 'string' && v !== '' ? v : null)
function clean(v: unknown): ModelEntry[] {
  if (!isObject(v)) return []
  const id = str(v.id), modelId = str(v.modelId)
  if (id === null || modelId === null || (v.provider !== 'claude' && v.provider !== 'local' && v.provider !== PLAN && !isPaid(v.provider))) return []
  // without its money it would be a model whose money nobody counts
  const money = v.money === undefined ? null : cleanMoney(v.money, str(v.deepId) !== null)
  if (v.money !== undefined && !money) return []
  if (v.provider === PLAN && money) return []
  const t = isObject(v.test) ? v.test : null
  const far = isObject(v.far) && v.provider === 'local' && !money && ['chat', 'responses', 'gemini', 'messages'].includes(v.far.format as string) ? { format: v.far.format as Format, money: v.far.money === true } : null
  if (v.far !== undefined && !far) return []
  return [{
    id, name: str(v.name) ?? modelId, provider: v.provider, modelId, deepId: str(v.deepId), baseUrl: fixedBase(v.provider) ?? str(v.baseUrl), keyEnd: str(v.keyEnd),
    contextWindow: typeof v.contextWindow === 'number' ? v.contextWindow : null,
    ...(v.measured === true ? { measured: true as const } : {}),
    ...(typeof v.thinks === 'boolean' ? { thinks: v.thinks } : {}),
    ...(typeof v.pictures === 'boolean' ? { pictures: v.pictures } : {}),
    ...(v.plainTools === true ? { plainTools: true as const } : {}),
    ...(v.calm === true && v.provider === 'local' ? { calm: true as const } : {}),
    ...(money ? { money } : {}),
    ...(far ? { far } : {}),
    test: t && { at: Number(t.at), answered: t.answered === true, tools: t.tools === true, error: str(t.error), ...(typeof t.ms === 'number' && t.ms >= 0 ? { ms: t.ms } : {}) },
  }]
}
const entries = (dir: string, writing = false) => load(modelsFile(dir), Array.isArray as (v: unknown) => v is unknown[], [], writing)
const models = (dir: string, writing = false) => entries(dir, writing).flatMap(clean)
/** An entry of which only the money cannot be read, without it. */
const broken = (v: unknown): ModelEntry[] => (isObject(v) && v.money !== undefined && !clean(v).length ? clean({ ...v, money: undefined }) : [])
/** Entries whose money cannot be read: for showing and removing only. Nobody can call them, as they would not be counted. */
export const brokenModels = (dir: string): ModelEntry[] => entries(dir).flatMap(broken)
/** The list to be saved again: those are kept as they are in the file. */
const kept = (dir: string) => entries(dir, true).flatMap((v): { id: string }[] => (broken(v).length ? [v as { id: string }] : clean(v)))
const minds = (dir: string, writing = false) => load(mindsFile(dir), isMinds, { creatures: {}, tests: [] }, writing)
const mustExist = (dir: string, id: string) => { if (id !== CLAUDE && !models(dir).some((m) => m.id === id)) throw new Error('no such model') }
const newToken = () => randomBytes(32).toString('hex')

export const readModels = (dir: string): ModelEntry[] => models(dir)

export function saveModel(dir: string, m: ModelEntry): void {
  const [entry] = clean(m)
  if (!entry) throw new Error('a model needs an id, a provider and a model id')
  const list = kept(dir)
  const i = list.findIndex((x) => x.id === entry.id)
  save(dir, modelsFile(dir), i < 0 ? [...list, entry] : list.with(i, entry))
}

/** The earlier models a creature may still use. */
export const earlier = (g: Given): Earlier[] => (g.before ?? []).filter((b) => b.until > Date.now())

/** Whether a creature has it, or may still be in a wake with it. */
export const inUse = (dir: string, id: string): boolean => Object.values(minds(dir, true).creatures).some((c) => c.model === id || earlier(c).some((b) => b.model === id))

export function removeModel(dir: string, id: string): void {
  const list = kept(dir)
  if (inUse(dir, id)) throw new Error('this model is in use')
  save(dir, modelsFile(dir), list.filter((m) => m.id !== id))
}

/** Gives a creature a model. Its token is made the first time and stays, so a change needs no restart. The model it had
 *  until now (`from`, when none was kept here) stays allowed until someone clears `before`. */
export function assign(dir: string, creature: number, modelId: string, limit?: Limit, from?: string): { token: string } {
  if (!Number.isInteger(creature) || creature < 1) throw new Error('no such creature')
  mustExist(dir, modelId)
  const all = minds(dir, true)
  const had = all.creatures[creature]
  const token = had?.token ?? newToken()
  // The wake that runs now may have any of them: the first of several changes, or a later one it started with
  const was = had?.model ?? from
  const before = [...(had ? earlier(had) : []).filter((b) => b.model !== was), ...(was ? [{ model: was, until: Date.now() + BEFORE_MS, limit: had?.limit }] : [])].filter((b) => b.model !== modelId)
  save(dir, mindsFile(dir), { ...all, creatures: { ...all.creatures, [creature]: { ...had, model: modelId, token, limit, before: before.length ? before : undefined } } })
  return { token }
}

/** Whether what a creature spends is the lab's too. It stays so whatever model it is given, until this is called again or it dies. */
export function setLab(dir: string, creature: number, lab: boolean): void {
  const g = givenTo(dir, creature)
  if (g && (g.lab === true) !== lab) putGiven(dir, creature, { ...g, lab: lab ? true : undefined })
}

/** Takes a creature's model and token away, as when it died. */
export function unassign(dir: string, creature: number): void {
  const all = minds(dir, true)
  const { [creature]: gone, ...creatures } = all.creatures
  if (gone) save(dir, mindsFile(dir), { ...all, creatures })
}

export const assignmentOf = (dir: string, creature: number): string | null => minds(dir).creatures[creature]?.model ?? null
/** The same with its token and limit. */
export const givenTo = (dir: string, creature: number): Given | null => minds(dir).creatures[creature] ?? null
/** Every creature with what it was given. */
export const givens = (dir: string): [number, Given][] => Object.entries(minds(dir).creatures).map(([id, g]) => [Number(id), g])
/** Writes that whole; null takes it away. */
export function putGiven(dir: string, creature: number, g: Given | null): void {
  const all = minds(dir, true)
  const { [creature]: _, ...rest } = all.creatures
  save(dir, mindsFile(dir), { ...all, creatures: g ? { ...rest, [creature]: g } : rest })
}

const digest = (s: string) => createHash('sha256').update(s).digest()
/** Who a token belongs to and the model it may use, with those a wake that still runs may have; creature 0 is a test run. */
export function byToken(dir: string, token: string): { creature: number; lab?: true; model: ModelEntry; before: ModelEntry[] } | null {
  const all = minds(dir)
  const given = digest(token)
  let found: { creature: number; lab: boolean; may: string[] } | null = null
  const look = (t: unknown, creature: number, lab: boolean, ...may: string[]) => { if (typeof t === 'string' && timingSafeEqual(digest(t), given)) found = { creature, lab, may } }
  for (const [id, c] of Object.entries(all.creatures)) look(c?.token, Number(id), c?.lab === true, c?.model, ...(c ? earlier(c).map((b) => b.model) : []))
  for (const t of all.tests) if (t?.until > Date.now()) look(t.token, 0, t.lab === true, t.model)
  const hit = found as { creature: number; lab: boolean; may: string[] } | null
  if (!hit) return null
  const saved = models(dir)
  const [model, ...before] = hit.may.flatMap((id) => saved.find((m) => m.id === id) ?? [])
  return model ? { creature: hit.creature, ...(hit.lab ? { lab: true as const } : {}), model, before } : null
}

// ---- the lab's own limit, over all models: lab.ts sets it, and the relay reads it
export const LAB_FILE = 'lab.json'
/** Until somebody chose another: enough to try things, and nobody is surprised. */
export const FIRST_LAB_LIMIT = 5
export const isLabLimit = (v: unknown): v is number => v === 0 || isLimit(v)
/** What the lab may spend in a day, in dollars. Throws when it is there and cannot be read: then nobody knows what is allowed. */
export function labLimit(dir: string): number {
  if (!existsSync(join(dir, LAB_FILE))) return FIRST_LAB_LIMIT
  const v = JSON.parse(readFileSync(join(dir, LAB_FILE), 'utf8'))
  if (!isLabLimit(v?.day)) throw new Error('lab.json holds no limit')
  return v.day
}

/** A token for one test run of a model, or for something the lab does with it. */
export function tempToken(dir: string, modelId: string, lab = false): { token: string; end(): void } {
  mustExist(dir, modelId)
  const token = newToken()
  const others = (all: Minds) => all.tests.filter((t) => t.token !== token && t.until > Date.now())
  const all = minds(dir, true)
  save(dir, mindsFile(dir), { ...all, tests: [...others(all), { model: modelId, token, until: Date.now() + TEST_MS, ...(lab ? { lab: true as const } : {}) }] })
  return { token, end: () => { const now = minds(dir, true); save(dir, mindsFile(dir), { ...now, tests: others(now) }) } }
}

const savedKey = (v: unknown) => (isObject(v) && str(v.key) !== null ? { key: v.key as string, url: str(v.url), ...(typeof v.until === 'number' ? { until: v.until } : {}) } : null)
/** A model's key, read at every call: only for the address it was saved with, so no other one ever gets it. */
export const keyReader = (dir: string) => (id: string, url: string): string | null => {
  const k = keyOf(dir, id)
  return k?.url === url && (k.until === undefined || k.until > Date.now()) ? k.key : null
}
/** The saved key with its address, whatever the model's address is now. */
export const keyOf = (dir: string, id: string): { key: string; url: string | null; until?: number } | null => {
  const all = load(join(dir, 'keys.json'), isObject, {})
  return Object.hasOwn(all, id) ? savedKey(all[id]) : null
}

/** Keeps a model's key and the address it is for, or removes it. `until`: when it ends by itself. */
export function saveKey(dir: string, id: string, key: string | null, url: string | null = null, until?: number): void {
  const file = join(dir, 'keys.json')
  const { [id]: old, ...rest } = load(file, isObject, {}, true)
  if (key !== null) save(dir, file, { ...rest, [id]: { key, url, ...(until === undefined ? {} : { until }) } })
  else if (old !== undefined) save(dir, file, rest)
}

/** One way to write a server's address: ends in /v1, no trailing slash. */
export function normalUrl(raw: string): string {
  const s = raw.trim()
  let u: URL
  try { u = new URL(/^[a-z][a-z\d+.-]*:\/\//i.test(s) ? s : `http://${s}`) } catch { throw new Error('that is not an address') }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new Error('the address must start with http:// or https://')
  // the address is shown on the page; a password in it would be too
  if (u.username || u.password) throw new Error('the address cannot hold a user name or password')
  if (/[?#]/.test(s)) throw new Error('the address cannot have a ? or # part')
  // in a house in one container "this computer" is the one around it, where the person started their program
  const around = process.env.AROUND_HOST
  if (around && /^(?:localhost|127(?:\.\d+){3}|\[::1\])$/.test(u.hostname)) u.hostname = around
  const path = u.pathname.replace(/\/+$/, '')
  return u.origin + (path.endsWith('/v1') ? path : `${path}/v1`)
}

/** Read by the relay at every call: when a day begins, and the word with which the helper may ask it for totals. */
export type Desk = { timeZone: string; ask: string }
const deskFile = (dir: string) => join(dir, 'desk.json')
const isDesk = (v: unknown): v is Desk => isObject(v) && isZone(v.timeZone) && str(v.ask) !== null
export function isZone(z: unknown): z is string {
  if (typeof z !== 'string' || z === '') return false
  try { new Intl.DateTimeFormat('en', { timeZone: z }); return true } catch { return false }
}
/** Throws when there is none: without it nobody knows what counts as today. */
export function readDesk(dir: string): Desk {
  const d = load<Desk | null>(deskFile(dir), isDesk, null)
  if (!d) throw new Error('desk.json cannot be read')
  return { timeZone: d.timeZone, ask: d.ask }
}
export function saveDesk(dir: string, d: Desk): void {
  if (!isDesk(d)) throw new Error('a desk needs a time zone and a word')
  save(dir, deskFile(dir), { timeZone: d.timeZone, ask: d.ask })
}
