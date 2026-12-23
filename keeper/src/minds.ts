import { execFile } from 'node:child_process'
import { chmodSync, chownSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { randomBytes } from 'node:crypto'
import { join } from 'node:path'
import { envSecret } from './claude-auth.ts'
import { writeAs, type Owner } from './creature-fs.ts'
import { assign, CLAUDE, earlier, givenTo, inUse, keyOf, normalUrl, putGiven, readModels, removeModel, saveKey, saveModel, unassign, type Limit, type ModelEntry } from './models.ts'
import { Invalid } from './settings.ts'

/** A refusal in plain words, with the HTTP status it means. */
export class Refused extends Invalid {
  readonly status: number
  constructor(status: number, message: string) { super(message); this.status = status }
}

// --- a copy of engine/src/mind.ts Mind and its rules; test/minds.test.ts checks the engine takes what is written here ---
export type Mind = { via: 'claude' | 'relay'; name: string; model: string; deep: string | null; contextWindow: number | null; limit: Limit }
/** Something the engine takes as a model id. */
export const isModelId = (v: unknown): v is string => typeof v === 'string' && v.length <= 200 && /^[^\s\p{C}-][^\p{C}\u2028\u2029]*$/u.test(v)
const DAY_MIN = 24 * 60
// --- end of copy ---
const MIN_WINDOW = 16_000
const GOOD_WINDOW = 64_000

/** The program a creature thinks with when it is not Claude, at the same place on a host and in both images. */
export const PI_BIN = '/opt/pi/node_modules/.bin/pi'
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
  if (l.kind !== 'time') throw new Refused(400, 'this model needs a limit in minutes a day')
  if (!isWhole(l.minutesPerDay, DAY_MIN)) throw new Refused(400, 'the minutes a day must be a whole number from 1 to 1440')
  if (m.test && !m.test.answered) throw new Refused(409, `this model failed its test: it did not answer${m.test.error ? `: ${m.test.error}` : ''}`)
  if (m.test && !m.test.tools) throw new Refused(409, 'this model failed its test: it cannot use tools, so a creature could not remember or act with it')
  if (m.contextWindow !== null && m.contextWindow < MIN_WINDOW) throw new Refused(409, 'this model holds too little text at once: a creature needs at least 16,000 tokens')
  if (!has) throw new Refused(409, NO_PROGRAM)
  return { model, limit: { kind: 'time', minutesPerDay: l.minutesPerDay } }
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
  if (!m || !g.limit) throw new Error(`creature ${h.creature} has a model that is not there`)
  return { via: 'relay', name: m.modelId, model: m.modelId, deep: m.deepId, contextWindow: m.contextWindow, limit: g.limit }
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
  const g = givenTo(h.dir, h.creature)
  if (!g) return
  const mind = mindOf(h, g)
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
export type ThinksWith = { model: { id: string; name: string } | null; limit: Limit | null; waiting: boolean; before: { id: string; name: string } | null }
export function thinksWith(h: MindLink): ThinksWith {
  const named = (id: string) => ({ id, name: id === CLAUDE ? 'Claude' : readModels(h.dir).find((m) => m.id === id)?.name ?? id })
  const g = givenTo(h.dir, h.creature)
  if (!g) return envSecret(h.readEnv()) ? { model: named(CLAUDE), limit: { kind: 'usage' }, waiting: false, before: null } : { model: null, limit: null, waiting: false, before: null }
  const [was] = earlier(g)
  return { model: named(g.model), limit: g.limit ?? null, waiting: waits(h), before: was ? named(was.model) : null }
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

const FIELDS = ['name', 'provider', 'modelId', 'deepId', 'baseUrl', 'key', 'contextWindow']
/** The given fields, checked, without the key. */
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
    if (v.provider !== 'local') throw new Refused(400, 'provider must be local')
    out.provider = v.provider
  }
  if ('modelId' in v) {
    if (!isModelId(v.modelId)) throw new Refused(400, 'that is not a model id')
    out.modelId = v.modelId
  }
  if ('deepId' in v) {
    if (v.deepId !== null && v.deepId !== '' && !isModelId(v.deepId)) throw new Refused(400, 'that is not a model id for deep thinking')
    out.deepId = (v.deepId as string) || null
  }
  if ('baseUrl' in v) out.baseUrl = checkUrl(v.baseUrl)
  if ('contextWindow' in v) {
    if (v.contextWindow !== null && !isWhole(v.contextWindow, 100_000_000)) throw new Refused(400, 'the context window must be a whole number of tokens')
    out.contextWindow = v.contextWindow
  }
  return out
}
const endOf = (key: string | null) => (key !== null && key.length >= 12 ? key.slice(-4) : null)

export function addModel(dir: string, v: unknown): ModelEntry {
  const e = checkEntry(v)
  const key = checkKey((v as { key?: unknown }).key)
  if (!e.name || !e.provider || !e.modelId) throw new Refused(400, 'a model needs a name, a provider and a model id')
  if (!e.baseUrl) throw new Refused(400, 'this model needs an address')
  const m: ModelEntry = { id: `m${randomBytes(6).toString('hex')}`, name: e.name, provider: e.provider, modelId: e.modelId, deepId: e.deepId ?? null, baseUrl: e.baseUrl, keyEnd: endOf(key), contextWindow: e.contextWindow ?? null, test: null }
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

/** Changes an entry. `told`: whether its creatures' mind.json changes with it. */
export function changeModel(dir: string, id: unknown, v: unknown): { model: ModelEntry; told: boolean } {
  const old = known(dir, id)
  const e = checkEntry(v)
  const set = v as Record<string, unknown>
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
  if (moved || m.modelId !== old.modelId || key !== oldKey || rebound) m.test = null
  saveModel(dir, m)
  // Between the two writes the old key is there beside the new address. The relay sends a key only to the address it was
  // saved with, so it then sends none.
  if (key !== oldKey || moved || rebound) try { saveKey(dir, m.id, key, m.baseUrl) } catch (err) {
    try { saveModel(dir, old) } catch { /* the first error says why */ }
    throw err
  }
  return { model: m, told: Object.keys(set).some((k) => k !== 'name' && k !== 'key') }
}

/** What is worth knowing about its window before a creature gets it. */
export const windowWarning = (m: ModelEntry): string | null => (m.contextWindow !== null && m.contextWindow < GOOD_WINDOW
  ? `it holds ${m.contextWindow.toLocaleString('en-US')} tokens at once; with less than 64,000 a creature may lose the thread in a long wake` : null)

export function deleteModel(dir: string, id: unknown): void {
  const m = known(dir, id)
  if (inUse(dir, m.id)) throw new Refused(409, 'this model is in use; give its creatures another one first, and wait for a wake that still has it to end')
  // the key first: one without its model would stay here unseen
  const saved = keyOf(dir, m.id)
  saveKey(dir, m.id, null)
  try { removeModel(dir, m.id) } catch (err) {
    if (saved) saveKey(dir, m.id, saved.key, saved.url)
    throw err
  }
}
