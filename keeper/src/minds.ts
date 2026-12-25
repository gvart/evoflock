import { execFile } from 'node:child_process'
import { chmodSync, chownSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { randomBytes } from 'node:crypto'
import { join } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { envSecret } from './claude-auth.ts'
import { writeAs, type Owner } from './creature-fs.ts'
import { assign, BASE, brokenModels, CLAUDE, cleanPrice, earlier, fixedBase, formatOf, givenTo, inUse, isLimit, isPaid, keyOf, largestOf, limitOf, moneyTrouble, nanoLimit, normalUrl, PAID_WINDOW, PLAN, priceMark, putGiven, readModels, removeModel, saveKey, saveModel, unassign, type Format, type Limit, type ModelEntry, type Money } from './models.ts'
import type { Price } from './money.ts'
import { higher, type Listed } from './prices.ts'
import { Invalid } from './settings.ts'

/** A refusal in plain words, with the HTTP status it means. */
export class Refused extends Invalid {
  readonly status: number
  constructor(status: number, message: string) { super(message); this.status = status }
}

export type Lacking = { creature: number; name: string | null }
/** Those who have not woken once, so that there is nothing to copy or to test. `others`: it can go on without them, when the person says so. */
export class NoMind extends Refused {
  readonly creatures: Lacking[]
  readonly others: boolean
  constructor(creatures: Lacking[], others = false) {
    const names = creatures.map((c) => c.name ?? `Number ${c.creature}`), one = names.length === 1
    super(409, `${names.join(', ').replace(/, ([^,]*)$/, ' and $1')} ${one ? 'has' : 'have'} no mind yet; ${one ? 'it gets one when it first wakes' : 'they get one when they first wake'}`)
    this.creatures = creatures
    this.others = others
  }
}

// --- a copy of engine/src/mind.ts Mind and its rules; test/minds.test.ts checks the engine takes what is written here ---
export type Mind = { via: 'claude' | 'relay'; name: string; model: string; deep: string | null; contextWindow: number | null; limit: Exclude<Limit, { kind: 'money' }> | { kind: 'money' }
  /** how its model is spoken to, when that is not chat; and that it thinks before it answers. An engine that does not know them passes them over */
  format?: Format; thinks?: true }
/** Something the engine takes as a model id. */
export const isModelId = (v: unknown): v is string => typeof v === 'string' && v.length <= 200 && /^[^\s\p{C}-][^\p{C}\u2028\u2029]*$/u.test(v)
const DAY_MIN = 24 * 60
// --- end of copy ---
const MIN_WINDOW = 16_000
const GOOD_WINDOW = 64_000

/** The program a creature thinks with when it is not Claude, at the same place on a host and in both images. */
export const PI_BIN = '/opt/pi/node_modules/.bin/pi'
const UPDATE = 'It has to be updated, and to finish one wake with the new version first.'
export const OLD_ENGINE = `This creature cannot keep to a limit in money yet. ${UPDATE}`
/** Said when its engine cannot think with a model that is spoken to in this way. */
export const oldEngine = (format?: Format) => (format && format !== 'chat' ? `This creature cannot think with a model of this provider yet. ${UPDATE}` : OLD_ENGINE)
export const NO_PROGRAM = 'this machine lacks the program that a creature needs to think with this model; update it again while it is online'

/** Where a creature's model is kept, and how it reaches it. */
export type MindLink = { dir: string; creature: number; url: string; readEnv(): string; writeEnv(content: string): void
  /** whether PI_BIN is there, where it lives */
  ready(): boolean | Promise<boolean>
  /** what ready() last said, for this one command */
  has?: boolean
  /** what sleeps() last found, for this one command */
  asleep?: boolean }
export type MindHost = MindLink & {
  owner: Owner; dataDir: string
  /** its own Claude models, as its settings have them */
  claude(): { routine: string; deep: string }
  /** when its life ends, by the record it cannot change; null: never. undefined: that cannot be read */
  lifeEnds(): number | null | undefined
  /** whether its engine, and the older one the guard can put back, rest before the money ends, and can speak to a model in this way. One from before that takes such a limit for no
   *  mind at all, and thinks with Claude */
  knowsMoney(format?: Format): boolean
  running(): boolean
  /** whether it should be running */
  enabled(): boolean
  /** stops and starts it; throws unless it did both */
  restart(): void
}

/** Writes a file only root can read, whole. */
export function writeSecret(path: string, content: string): void {
  const tmp = `${path}.tmp`
  // one left by an earlier write could be open to others
  rmSync(tmp, { force: true })
  writeFileSync(tmp, content, { mode: 0o600, flag: 'wx' })
  chmodSync(tmp, 0o600)
  if (process.getuid?.() === 0) chownSync(tmp, 0, 0)
  renameSync(tmp, path)
}

/** A secret file, '' when there is none. Any other trouble is an error: taken for empty, it would be written over. */
export function readSecret(path: string): string {
  try { return readFileSync(path, 'utf8') } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return ''
    throw err
  }
}

const MINE = /^(MIND_(URL|TOKEN)|PI_BIN)=/
const others = (env: string) => env.split('\n').filter((l) => l.trim() && !MINE.test(l))
/** An env file with the address of its model, its token and the program for it. Unchanged when it has them; first, as the board's lines go last. */
export function mindEnv(env: string, url: string, token: string): string {
  const mine = [`MIND_URL=${url}`, `MIND_TOKEN=${token}`, `PI_BIN=${PI_BIN}`]
  const has = env.split('\n').filter((l) => MINE.test(l))
  return has.length === mine.length && mine.every((l) => has.includes(l)) ? env : [...mine, ...others(env)].join('\n') + '\n'
}
const hasMind = (env: string) => /^MIND_(URL|TOKEN)=/m.test(env)
const hasToken = (h: MindLink) => { const g = givenTo(h.dir, h.creature); return g !== null && mindEnv(h.readEnv(), h.url, g.token) === h.readEnv() }

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const isWhole = (v: unknown, hi: number): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 1 && v <= hi

/** The model and limit a creature may be given, or the reason why not. Nothing is written. `has`: whether the program for it
 *  is there. */
export function checkGive(dir: string, model: unknown, limit: unknown, has = true): { model: string; limit: Limit } {
  if (typeof model !== 'string') throw new Refused(400, 'model must be the id of a model')
  const l = isObj(limit) ? limit : {}
  if (model === CLAUDE) {
    if (limit !== undefined && l.kind !== 'usage') throw new Refused(400, "Claude's limit is its usage")
    return { model, limit: { kind: 'usage' } }
  }
  const m = readModels(dir).find((x) => x.id === model)
  if (!m) throw new Refused(404, 'no such model')
  if (m.money) {
    const why = moneyTrouble(m) ?? limitWarning(m)
    if (why) throw new Refused(409, why)
    const share = checkShare(m, l, limit === undefined)
    usable(m, has)
    return { model, limit: share }
  }
  if (m.far?.money) { usable(m, has); return { model, limit: { kind: 'money', day: null, week: null } } }
  if (l.kind !== 'time') throw new Refused(400, 'this model needs a limit in minutes a day')
  if (!isWhole(l.minutesPerDay, DAY_MIN)) throw new Refused(400, 'the minutes a day must be a whole number from 1 to 1440')
  usable(m, has)
  return { model, limit: { kind: 'time', minutesPerDay: l.minutesPerDay } }
}

function usable(m: ModelEntry, has: boolean): void {
  if (m.test && !m.test.answered) throw new Refused(409, `this model failed its test: it did not answer${m.test.error ? `: ${m.test.error}` : ''}`)
  if (m.test && !m.test.tools) throw new Refused(409, 'this model failed its test: it cannot use tools, so a creature could not remember or act with it')
  if (m.contextWindow !== null && m.contextWindow < MIN_WINDOW) throw new Refused(409, 'this model holds too little text at once: a creature needs at least 16,000 tokens')
  if (!has) throw new Refused(409, NO_PROGRAM)
}

const usd = (n: number) => `$${n.toFixed(2)}`
/** Rounded up: a limit of what it names is enough. */
const oneAnswer = (m: ModelEntry) => `One answer from this model can cost up to ${usd(Math.ceil(largestOf(m) / 10_000_000) / 100)}.`
const tooLow = (m: ModelEntry, limit: number) => nanoLimit(limit) < largestOf(m)
/** Said of a model whose price rose, or whose limit no single call fits in for any other reason. */
export const limitWarning = (m: ModelEntry): string | null => (m.money && tooLow(m, m.money.day) ? `${oneAnswer(m)} The daily limit must be at least that.` : null)

/** What of its model's money a creature may use; null for up to all of it. */
function checkShare(m: ModelEntry, l: Record<string, unknown>, none: boolean): Limit {
  if (!none && l.kind !== 'money') throw new Refused(400, 'this model has a limit in money, not in minutes')
  const extra = Object.keys(l).filter((k) => !['kind', 'day', 'week'].includes(k))
  if (extra.length) throw new Refused(400, `unexpected fields in the limit: ${extra.join(', ')}`)
  const part = (k: 'day' | 'week'): number | null => {
    const v = l[k]
    if (v === undefined || v === null) return null
    if (!isLimit(v)) throw new Refused(400, `the limit for a ${k} must be an amount in dollars above 0, with at most two decimals`)
    if (v > m.money![k]) throw new Refused(400, `all creatures with this model share ${usd(m.money![k])} a ${k}; one of them cannot have more`)
    if (tooLow(m, v)) throw new Refused(400, `${oneAnswer(m)} A limit must be at least that.`)
    return v
  }
  const day = part('day'), week = part('week')
  if (day !== null && week !== null && week < day) throw new Refused(400, 'the limit for a week must be at least the one for a day')
  return { kind: 'money', day, week }
}

/** What it is told: the model's own name, never the one typed for the entry. */
function claudeName(model: string): string {
  const family = /haiku|sonnet|opus|fable/.exec(model.toLowerCase())?.[0]
  return family ? `Claude ${family[0]!.toUpperCase()}${family.slice(1)}` : 'Claude'
}
function mindOf(h: MindHost, g: { model: string; limit?: Limit }): Mind {
  if (g.model === CLAUDE) {
    const { routine, deep } = h.claude()
    return { via: 'claude', name: claudeName(routine), model: routine, deep, contextWindow: null, limit: { kind: 'usage' } }
  }
  const m = readModels(h.dir).find((x) => x.id === g.model)
  const limit = m && limitOf(m, g)
  if (!m || !limit) throw new Error(`creature ${h.creature} has a model that is not there`)
  const format = formatOf(m)
  // no amounts: only the relay judges those
  return { via: 'relay', name: m.modelId, model: m.modelId, deep: m.deepId, contextWindow: m.contextWindow, limit: limit.kind === 'money' ? { kind: 'money' } : limit,
    ...(format === 'chat' ? {} : { format }), ...(m.thinks && format !== 'chat' ? { thinks: true as const } : {}) }
}

const ASLEEP = `
const [brain] = process.argv.slice(1);
let st = null;
try { st = require('fs').lstatSync(brain) } catch (e) { if (e.code !== 'ENOENT') throw e }
if (st && !st.isFile()) throw new Error('not a regular file');
const row = st && new (require('node:sqlite').DatabaseSync)(brain, { readOnly: true, timeout: 1000 }).prepare('SELECT 1 FROM wakes WHERE ended_at IS NULL LIMIT 1').get();
process.stdout.write(row ? 'busy' : 'asleep');
`
/** Whether no wake or sleep runs; null when its brain does not tell. The brain is the creature's own and may hold
 *  anything, also something that never ends: it is asked as the creature, beside the helper, and not for long. */
export function sleeps(owner: Owner, dataDir: string, ms = 3000): Promise<boolean | null> {
  return new Promise((resolve) => {
    execFile(process.execPath, ['--disable-warning=ExperimentalWarning', '-e', ASLEEP, join(dataDir, 'brain.db')], {
      uid: owner.uid, gid: owner.gid, cwd: '/', env: { PATH: '/usr/local/bin:/usr/bin:/bin' }, timeout: ms, killSignal: 'SIGKILL', maxBuffer: 1024,
    }, (err, out) => resolve(err ? null : out === 'asleep' ? true : out === 'busy' ? false : null))
  })
}

/** Brings what the creature has in line with what it was given: the token in its env file, then its mind.json. A running
 *  creature takes a token only when it starts, and is started again only while asleep: until then neither is written, and
 *  the steward tries again. That it has to be started is noted before the env file changes, so it is not forgotten. */
export function deliver(h: MindHost): void {
  let g = givenTo(h.dir, h.creature)
  if (!g) return
  const mind = mindOf(h, g)
  if ((mind.limit.kind === 'money' || mind.format) && !h.knowsMoney(mind.format)) throw new Refused(409, oldEngine(mind.format))
  const ends = h.lifeEnds()
  if (ends !== undefined && ends !== (g.lifeEnds ?? null)) putGiven(h.dir, h.creature, g = { ...g, lifeEnds: ends ?? undefined })
  const old = h.readEnv()
  const env = mind.via === 'relay' ? mindEnv(old, h.url, g.token) : old
  const running = (env !== old || g.restart === true) && h.running()
  if (mind.via === 'relay' && running && !h.asleep) return
  if (env !== old) {
    if (running) putGiven(h.dir, h.creature, { ...g, restart: true })
    h.writeEnv(env)
  }
  try { writeAs(h.owner, h.dataDir, join(h.dataDir, 'control', 'mind.json'), JSON.stringify(mind)) } catch (err) {
    if (env !== old) { h.writeEnv(old); putGiven(h.dir, h.creature, g) }
    throw err
  }
}

/** What waits for the end of a wake: the earlier models are dropped, and a restart that is owed is made. */
export function finish(h: MindHost): void {
  const g = givenTo(h.dir, h.creature)
  if (!g || (!g.before && !g.restart)) return
  const running = h.running()
  if (running && !h.asleep) {
    if (g.before && !earlier(g).length) putGiven(h.dir, h.creature, { ...g, before: undefined })
    return
  }
  if (g.before) putGiven(h.dir, h.creature, { ...g, before: undefined })
  if (!g.restart) return
  if (running || h.enabled()) h.restart()
  putGiven(h.dir, h.creature, { ...g, before: undefined, restart: undefined })
}

/** Given a model, but still running without the token for it. */
export const waits = (h: MindLink): boolean => { const g = givenTo(h.dir, h.creature); return g !== null && g.model !== CLAUDE && (g.restart === true || !hasToken(h)) }

/** What it thinks with, for the page. */
export type ThinksWith = { model: { id: string; name: string; /** its calls ask for as little chance as its server takes */ calm?: true } | null; limit: Limit | null; waiting: boolean; before: { id: string; name: string } | null }
export function thinksWith(h: MindLink): ThinksWith {
  const named = (id: string) => ({ id, name: id === CLAUDE ? 'Claude' : [...readModels(h.dir), ...brokenModels(h.dir)].find((m) => m.id === id)?.name ?? id })
  const g = givenTo(h.dir, h.creature)
  if (!g) return envSecret(h.readEnv()) ? { model: named(CLAUDE), limit: { kind: 'usage' }, waiting: false, before: null } : { model: null, limit: null, waiting: false, before: null }
  const [was] = earlier(g)
  const m = readModels(h.dir).find((x) => x.id === g.model)
  return { model: { ...named(g.model), ...(m?.calm ? { calm: true as const } : {}) }, limit: (m ? limitOf(m, g) : g.limit) ?? null, waiting: waits(h), before: was ? named(was.model) : null }
}

/** Takes its model and token away: when it died, or for a birth without a model. */
export function forget(h: MindLink): void {
  unassign(h.dir, h.creature)
  const env = h.readEnv()
  if (hasMind(env)) h.writeEnv(others(env).map((l) => l + '\n').join(''))
}

export function give(h: MindHost, model: unknown, limit: unknown): void {
  const want = checkGive(h.dir, model, limit, h.has)
  const had = givenTo(h.dir, h.creature)
  if (want.model === CLAUDE) {
    if (!envSecret(h.readEnv())) throw new Refused(409, 'Claude is not connected for this creature; connect it first')
    if (!had) return
    // it never came to the other model, so there is nothing to tell it
    if (waits(h) && !hasMind(h.readEnv())) return forget(h)
  }
  assign(h.dir, h.creature, want.model, want.limit, envSecret(h.readEnv()) ? CLAUDE : undefined)
  try { deliver(h) } catch (err) {
    putGiven(h.dir, h.creature, had)
    throw err
  }
  // it stays owed, and is tried again
  try { finish(h) } catch (err) { console.error(`could not start creature ${h.creature} again:`, (err as Error).message) }
}

// ---- the saved models

/** A key as it can be sent; null for none. The error never repeats it. */
export function checkKey(v: unknown): string | null {
  if (v === undefined || v === null) return null
  const s = typeof v === 'string' ? v.trim() : null
  if (s === null || !/^[\x21-\x7e]{0,500}$/.test(s)) throw new Refused(400, 'that does not look like a key')
  return s || null
}
export function checkUrl(v: unknown): string {
  if (typeof v !== 'string' || !v.trim() || v.length > 500) throw new Refused(400, 'this model needs an address')
  try { return normalUrl(v) } catch (err) { throw new Refused(400, (err as Error).message) }
}

/** Something that can be a model here: `:online` adds a search to every call, which no limit counts. */
export function checkModelId(v: unknown, what = 'a model id'): string {
  if (!isModelId(v)) throw new Refused(400, `that is not ${what}`)
  if (/:online(:|$)/i.test(v)) throw new Refused(400, 'a model id with :online cannot be used: it adds web searches, which cost extra')
  return v
}

type MoneySet = Partial<Pick<Money, 'price' | 'deepPrice' | 'day' | 'week'>>
/** The given parts of a model's money, checked; null for none. */
function checkMoney(v: unknown): MoneySet | null {
  if (v === null) return null
  if (!isObj(v)) throw new Refused(400, 'money must be an object')
  const extra = Object.keys(v).filter((k) => !['price', 'deepPrice', 'day', 'week', 'priceMark', 'priceFor'].includes(k))
  if (extra.length) throw new Refused(400, `unexpected fields in money: ${extra.join(', ')}`)
  const out: MoneySet = {}
  for (const k of ['price', 'deepPrice'] as const) {
    if (!(k in v) || (k === 'deepPrice' && v[k] === null)) continue
    const p = cleanPrice(v[k])
    if (!p) throw new Refused(400, 'that is not a price: each part must be a number of dollars from 0 to 10,000')
    out[k] = p
  }
  for (const k of ['day', 'week'] as const) {
    if (!(k in v)) continue
    if (!isLimit(v[k])) throw new Refused(400, `the ${k === 'day' ? 'daily' : 'weekly'} limit must be an amount in dollars above 0, with at most two decimals`)
    out[k] = v[k]
  }
  return out
}

const find = (found: Listed[] | null, id: string | null) => found?.find((l) => l.id === id)
const SELLERS: Record<keyof typeof BASE, string> = { openrouter: 'OpenRouter', openai: 'OpenAI', gemini: 'Google', anthropic: 'Anthropic' }
export const keyNo = (provider: keyof typeof BASE) => `${SELLERS[provider]} does not accept this key. Check it, or enter another one.`
export const LIST_AWAY = 'The price list could not be read. Try again in a moment.'

/** The memory of a model of a plan: a long book, and not so much that a long wake eats the plan. */
const PLAN_WINDOW = 128_000
const NO_KEY = 'a model of your plan has no key: sign in with ChatGPT', NO_MONEY = 'what a plan costs does not depend on use, so there is no money to count; it gets a limit in hours'
/** What an entry that is about to be saved holds at once, and whether it thinks, where nobody said so. */
function settleSize(m: ModelEntry, old: ModelEntry | null, counted: boolean, found: Listed[] | null): void {
  const thinks = [find(found, m.modelId), find(found, m.deepId)].flatMap((l) => l?.thinks ?? [])
  const known = thinks.length ? thinks.includes(true) : m.modelId === old?.modelId && old?.thinks !== undefined ? old.thinks : m.provider === 'openai' || m.provider === PLAN || m.provider === 'gemini' ? true : undefined
  if (known === undefined) delete m.thinks
  else m.thinks = known
  const pictures = find(found, m.modelId)?.pictures ?? (m.modelId === old?.modelId && m.baseUrl === old?.baseUrl ? old.pictures : undefined)
  if (pictures === undefined) delete m.pictures
  else m.pictures = pictures
  if (m.provider === PLAN && find(found, m.modelId)?.plainTools) m.plainTools = true
  else if (m.modelId !== old?.modelId) delete m.plainTools
  if (m.provider === PLAN) m.contextWindow ??= Math.min(PLAN_WINDOW, find(found, m.modelId)?.contextWindow ?? PLAN_WINDOW)
  if (!counted && !isPaid(m.provider)) return
  m.contextWindow ??= Math.min(PAID_WINDOW, find(found, m.modelId)?.contextWindow ?? PAID_WINDOW)
  // no test changes it from now on: the limit was checked with it
  delete m.measured
}

/** Whether a change asks for nothing but less: a lower limit or a smaller memory. That is never refused for what a price
 *  list says, or for a price that rose. */
function onlyLowers(m: ModelEntry, saved: ModelEntry | null, set: MoneySet | undefined): boolean {
  const had = saved?.money
  if (!saved || !had || m.modelId !== saved.modelId || m.deepId !== saved.deepId || (m.contextWindow ?? PAID_WINDOW) > (saved.contextWindow ?? PAID_WINDOW)) return false
  return (['price', 'deepPrice'] as const).every((k) => !set?.[k] || isDeepStrictEqual(set[k], had[k])) && (['day', 'week'] as const).every((k) => !set?.[k] || set[k] <= had[k])
}

/** The money of an entry `m` that is about to be saved: what was sent, over what it has. `saved`: the entry in the file.
 *  `now`: the same after the price lists were read again (`found`; null when that failed). */
function settleMoney(m: ModelEntry, saved: ModelEntry | null, now: ModelEntry | null, set: MoneySet | undefined, found: Listed[] | null): Money {
  const same = m.modelId === saved?.modelId, sameDeep = m.deepId === saved?.deepId
  const lowers = onlyLowers(m, saved, set)
  if (!found && m.provider === 'openrouter' && !lowers && (set || !same || !sameDeep)) throw new Refused(503, LIST_AWAY)
  const said = [m.modelId, m.deepId].flatMap((id) => find(found, id) ?? [])
  const varies = said.some((l) => l.varies) || (same && now?.money?.varies === true && (sameDeep || !find(found, m.modelId)?.price))
  if (varies && !lowers) throw new Refused(400, 'this model has no fixed price, so its money cannot be counted; choose another one, or give it a limit in hours')

  /** One of its two prices. One that is sent was confirmed by someone, unless the list has risen above it since: that is news to them. */
  const settle = (k: 'price' | 'deepPrice', id: string | null, kept: boolean) => {
    const sent = set?.[k], had = kept ? now?.money?.[k] : null, before = kept ? saved?.money?.[k] : null
    const list = find(found, id)?.price ?? (kept ? now?.money?.list?.[k] : null) ?? null
    if (!sent) return { price: had ?? null, list: kept ? now?.money?.list?.[k] ?? null : list, confirmed: false }
    const rose = had && !isDeepStrictEqual(had, before) && !isDeepStrictEqual(higher(sent, had), sent)
    return rose ? { price: higher(sent, had), list, confirmed: false } : { price: sent, list, confirmed: found !== null }
  }
  const main = settle('price', m.modelId, same)
  if (!main.price) throw new Refused(400, 'enter the price of this model')
  const deep = m.deepId === null ? { price: null, list: null, confirmed: true } : settle('deepPrice', m.deepId, sameDeep)
  if (m.deepId !== null && !deep.price) throw new Refused(400, 'the model for deep thinking needs a price too')

  const had = now?.money
  const day = set?.day ?? had?.day, week = set?.week ?? had?.week
  if (day === undefined) throw new Refused(400, 'enter a daily limit')
  if (week === undefined) throw new Refused(400, 'enter a weekly limit')
  if (week < day) throw new Refused(400, 'the limit for a week must be at least the one for a day')
  const money: Money = {
    price: main.price, deepPrice: deep.price, day, week, checkedAt: main.confirmed || !had ? Date.now() : had.checkedAt,
    ...(main.list || deep.list ? { list: { price: main.list, deepPrice: deep.list } } : {}),
    ...(had?.confirm && !(main.confirmed && deep.confirmed) ? { confirm: true as const } : {}), ...(varies ? { varies: true as const } : {}),
  }
  // a lower limit is measured by the price it was set under, and by none when that one was too low already
  const low = !lowers ? limitWarning({ ...m, money }) : limitWarning(saved!) ? null : limitWarning({ ...saved!, contextWindow: m.contextWindow, money: { ...saved!.money!, day } })
  if (low) throw new Refused(400, low)
  return money
}

/** An entry after the price lists were read again. A price that rose there counts at once, one that fell changes nothing;
 *  either way someone has to confirm it. What a list said before is no news, also when another price was typed. */
export function relist(m: ModelEntry, found: Listed[]): ModelEntry {
  const own = find(found, m.modelId), deep = find(found, m.deepId)
  const said = [own, deep].flatMap((l) => l?.thinks ?? [])
  const next = { ...m, ...(said.length ? { thinks: said.includes(true) } : {}), ...(own?.pictures === undefined ? {} : { pictures: own.pictures }) }
  if (!m.money) return next
  const money = { ...m.money, list: { price: m.money.list?.price ?? null, deepPrice: m.money.list?.deepPrice ?? null } }
  let news = false
  if (own?.varies || deep?.varies) { news = !money.varies; money.varies = true }
  else if (money.varies && own?.price && (m.deepId === null || deep?.price)) { news = true; delete money.varies }
  for (const [k, now] of [['price', own?.price], ['deepPrice', deep?.price]] as const) {
    if (!now || isDeepStrictEqual(now, money.list[k])) continue
    news = true
    if (!isDeepStrictEqual(now, money[k])) money.confirm = true
    money.list[k] = now
    money[k] = higher(money[k], now) as Price
  }
  if (!news) return next
  if (!money.list.price && !money.list.deepPrice) return { ...next, money: (({ list: _, ...rest }) => rest)(money) }
  return { ...next, money }
}

const FIELDS = ['name', 'provider', 'modelId', 'deepId', 'baseUrl', 'key', 'contextWindow', 'money', 'calm']
export const ONLY_OWN = 'only a model on a server of your own can be asked for less chance: other makers set that themselves, and some refuse a call that names it'
/** The given fields, checked, without the key and the money. */
function checkEntry(v: unknown): Partial<ModelEntry> {
  if (!isObj(v)) throw new Refused(400, 'a model must be an object')
  const extra = Object.keys(v).filter((k) => !FIELDS.includes(k))
  if (extra.length) throw new Refused(400, `unexpected fields: ${extra.join(', ')}`)
  const out: Partial<ModelEntry> = {}
  if ('name' in v) {
    const name = typeof v.name === 'string' ? v.name.trim() : ''
    if (name.length > 80 || /[\p{C}\u2028\u2029]/u.test(name) || !/[\p{L}\p{N}]/u.test(name)) throw new Refused(400, 'the name must be 1 to 80 characters')
    out.name = name
  }
  if ('provider' in v) {
    if (v.provider === CLAUDE) throw new Refused(400, 'Claude is not added here: it is connected for each creature')
    if (v.provider !== 'local' && v.provider !== PLAN && !isPaid(v.provider)) throw new Refused(400, `provider must be local, ${PLAN}, ${Object.keys(BASE).slice(0, -1).join(', ')} or ${Object.keys(BASE).at(-1)}`)
    out.provider = v.provider
  }
  if ('modelId' in v) {
    out.modelId = checkModelId(v.modelId)
  }
  if ('deepId' in v) {
    out.deepId = v.deepId === null || v.deepId === '' ? null : checkModelId(v.deepId, 'a model id for deep thinking')
  }
  if ('baseUrl' in v && fixedBase(v.provider) === null) out.baseUrl = checkUrl(v.baseUrl)
  if ('contextWindow' in v) {
    if (v.contextWindow !== null && !isWhole(v.contextWindow, 100_000_000)) throw new Refused(400, 'the context window must be a whole number of tokens')
    out.contextWindow = v.contextWindow
  }
  if ('calm' in v && typeof v.calm !== 'boolean') throw new Refused(400, 'calm must be true or false')
  return out
}
/** Whether its calls ask for as little chance as its server takes: as it was, unless it is said anew. */
function settleCalm(m: ModelEntry, set: Record<string, unknown>): void {
  if (set.calm === true && m.provider !== 'local') throw new Refused(400, ONLY_OWN)
  if (set.calm === true) m.calm = true
  else if (set.calm === false || m.provider !== 'local') delete m.calm
}
const endOf = (key: string | null) => (key !== null && key.length >= 12 ? key.slice(-4) : null)

const FIXED = 'the address of this provider is fixed and cannot be entered'
/** What is only for a model that is paid by use. */
function noPlan(set: Record<string, unknown>): void {
  if (set.key !== undefined && set.key !== null && set.key !== '') throw new Refused(400, NO_KEY)
  if (set.money !== undefined && set.money !== null) throw new Refused(400, NO_MONEY)
}
/** `found`: what the price lists say of its models; null when they could not be read. */
export function addModel(dir: string, v: unknown, found: Listed[] | null = []): ModelEntry {
  const e = checkEntry(v)
  const set = v as Record<string, unknown>
  const key = checkKey(set.key)
  if (!e.name || !e.provider || !e.modelId) throw new Refused(400, 'a model needs a name, a provider and a model id')
  const fixed = fixedBase(e.provider)
  if (fixed !== null) {
    if ('baseUrl' in set) throw new Refused(400, FIXED)
    e.baseUrl = fixed
  }
  if (e.provider === PLAN) noPlan(set)
  if (!e.baseUrl) throw new Refused(400, 'this model needs an address')
  const m: ModelEntry = { id: `m${randomBytes(6).toString('hex')}`, name: e.name, provider: e.provider, modelId: e.modelId, deepId: e.deepId ?? null, baseUrl: e.baseUrl, keyEnd: endOf(key), contextWindow: e.contextWindow ?? null, test: null }
  const money = 'money' in set ? checkMoney(set.money) : null
  settleCalm(m, set)
  settleSize(m, null, money !== null, found)
  if (money) m.money = settleMoney(m, null, null, money, found)
  if (key) saveKey(dir, m.id, key, m.baseUrl)
  try { saveModel(dir, m) } catch (err) { if (key) saveKey(dir, m.id, null); throw err }
  return m
}

export function known(dir: string, id: unknown, done = 'changed'): ModelEntry {
  if (id === CLAUDE) throw new Refused(400, `Claude cannot be ${done} here: it is connected for each creature`)
  const m = readModels(dir).find((x) => x.id === id)
  if (!m) throw new Refused(404, 'no such model')
  return m
}

/** Changes an entry. `told`: whether its creatures' mind.json changes with it. When that is refused, a price that was found
 *  to have changed is kept all the same. */
export function changeModel(dir: string, id: unknown, v: unknown, found: Listed[] | null = []): { model: ModelEntry; told: boolean } {
  const old = known(dir, id)
  const sent = isObj(v) && isObj(v.money) ? v.money : {}
  if (old.money && (sent.price || sent.deepPrice) && sent.priceMark !== priceMark(old)) throw new Refused(409, 'The price changed in the meantime. Please look at it again.')
  // an entry whose money is not counted yet has no mark: its price goes with the models it was shown for
  if ('priceFor' in sent && !isDeepStrictEqual(sent.priceFor, [old.modelId, old.deepId])) throw new Refused(409, 'This is another model by now. Please look at its price.')
  try { return change(dir, old, v, found) } catch (err) {
    const { money } = relist(old, found ?? [])
    if (err instanceof Refused && !isDeepStrictEqual(money, old.money)) saveModel(dir, { ...old, money })
    throw err
  }
}
function change(dir: string, old: ModelEntry, v: unknown, found: Listed[] | null): { model: ModelEntry; told: boolean } {
  const e = checkEntry(v)
  const set = v as Record<string, unknown>
  if (e.provider !== undefined && e.provider !== old.provider) throw new Refused(400, 'the provider of a saved model cannot be changed; add it as a new model')
  if (fixedBase(old.provider) !== null && 'baseUrl' in set) throw new Refused(400, FIXED)
  if (old.provider === PLAN) noPlan(set)
  const money = 'money' in set ? checkMoney(set.money) : undefined
  if (money === null && old.money && inUse(dir, old.id)) throw new Refused(409, 'this model is in use, so its money stays counted; give its creatures another one first')
  const saved = keyOf(dir, old.id)
  const oldKey = saved?.key ?? null
  const key = 'key' in set ? checkKey(set.key) : oldKey
  const m: ModelEntry = { ...old, ...e, keyEnd: 'key' in set ? endOf(key) : old.keyEnd }
  const moved = m.baseUrl !== old.baseUrl
  // Entered again after a helper that stopped between the two writes below: it is the same key, saved for another address.
  // Only an entered key goes to another address.
  const rebound = 'key' in set && key !== null && saved?.url !== m.baseUrl
  if (moved && !('key' in set) && (oldKey !== null || old.keyEnd !== null)) throw new Refused(400, 'the saved key belongs to the old address: enter the key again, or leave it empty to remove it')
  // the window was the other model's
  if (m.modelId !== old.modelId && !('contextWindow' in e)) m.contextWindow = null
  // and one that a test found belongs to that server; another one that is entered stays
  if (moved && old.measured && !('contextWindow' in e)) m.contextWindow = null
  if (m.contextWindow !== old.contextWindow) delete m.measured
  // a new name or key alone is never refused for a price that rose meanwhile
  if (['money', 'modelId', 'deepId', 'contextWindow'].some((k) => k in set)) {
    const counted = money !== null && (money !== undefined || old.money !== undefined)
    settleSize(m, old, counted, found)
    if (counted) m.money = settleMoney(m, old, relist(old, found ?? []), money, found)
    else delete m.money
  }
  if (moved || m.modelId !== old.modelId || key !== oldKey || rebound) m.test = null
  settleCalm(m, set)
  saveModel(dir, m)
  // Between the two writes the old key is there beside the new address. The relay sends a key only to the address it was
  // saved with, so it then sends none.
  if (key !== oldKey || moved || rebound) try { saveKey(dir, m.id, key, m.baseUrl) } catch (err) {
    try { saveModel(dir, old) } catch { /* the first error says why */ }
    throw err
  }
  return { model: m, told: Object.keys(set).some((k) => k !== 'name' && k !== 'key' && k !== 'calm') }
}

/** What is worth knowing about its window before a creature gets it. */
export const windowWarning = (m: ModelEntry): string | null => (m.contextWindow !== null && m.contextWindow < GOOD_WINDOW
  ? `it holds ${m.contextWindow.toLocaleString('en-US')} tokens at once; with less than 64,000 a creature may lose the thread in a long wake` : null)

export function deleteModel(dir: string, id: unknown): void {
  const m = brokenModels(dir).find((x) => x.id === id) ?? known(dir, id)
  if (inUse(dir, m.id)) throw new Refused(409, 'this model is in use; give its creatures another one first, and wait for a wake that still has it to end')
  // the key first: one without its model would stay here unseen
  const saved = keyOf(dir, m.id)
  saveKey(dir, m.id, null)
  try { removeModel(dir, m.id) } catch (err) {
    if (saved) saveKey(dir, m.id, saved.key, saved.url)
    throw err
  }
}
