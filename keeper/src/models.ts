import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { chmodSync, chownSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

/** The saved models (models.json), which one each creature was given, with the token the relay knows it by
 *  (minds.json), and the models' keys (keys.json, {model id: key}), in one folder: root:keeper-relay 0750, files 0640.
 *  Only the helper writes them, one change at a time; the relay reads them at every call, and no one else can. */
export type ModelEntry = {
  id: string; name: string; provider: 'claude' | 'local'
  modelId: string; deepId: string | null
  baseUrl: string | null; keyEnd: string | null // last four characters
  contextWindow: number | null
  test: { at: number; answered: boolean; tools: boolean; error: string | null } | null
}
/** What a creature may use of its model: the shares of Claude's own numbers, or minutes awake a day. */
export type Limit = { kind: 'usage' } | { kind: 'time'; minutesPerDay: number }
type Minds = {
  creatures: Record<string, { model: string; token: string; limit?: Limit }>
  /** tokens of test runs; they end by themselves in case the helper dies */
  tests: { model: string; token: string; until: number }[]
}

export const MODELS_DIR = '/etc/creature-models'
/** Claude as a creature's own login gives it: always there, never saved, and not reached through here. */
export const CLAUDE = 'claude'
const TEST_MS = 10 * 60_000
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
function save(dir: string, file: string, v: unknown): void {
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  const tmp = `${file}.${randomBytes(6).toString('hex')}.tmp`
  try {
    writeFileSync(tmp, JSON.stringify(v, null, 2) + '\n', { mode: 0o640, flag: 'wx' })
    chmodSync(tmp, 0o640)
    // written by root, read by the relay through the folder's group
    if (process.getuid?.() === 0) chownSync(tmp, 0, statSync(dir).gid)
    renameSync(tmp, file)
  } catch (err) { rmSync(tmp, { force: true }); throw err }
}

const str = (v: unknown) => (typeof v === 'string' && v !== '' ? v : null)
function clean(v: unknown): ModelEntry[] {
  if (!isObject(v)) return []
  const id = str(v.id), modelId = str(v.modelId)
  if (id === null || modelId === null || (v.provider !== 'claude' && v.provider !== 'local')) return []
  const t = isObject(v.test) ? v.test : null
  return [{
    id, name: str(v.name) ?? modelId, provider: v.provider, modelId, deepId: str(v.deepId), baseUrl: str(v.baseUrl), keyEnd: str(v.keyEnd),
    contextWindow: typeof v.contextWindow === 'number' ? v.contextWindow : null,
    test: t && { at: Number(t.at), answered: t.answered === true, tools: t.tools === true, error: str(t.error) },
  }]
}
const models = (dir: string, writing = false) => load(modelsFile(dir), Array.isArray as (v: unknown) => v is unknown[], [], writing).flatMap(clean)
const minds = (dir: string, writing = false) => load(mindsFile(dir), isMinds, { creatures: {}, tests: [] }, writing)
const mustExist = (dir: string, id: string) => { if (id !== CLAUDE && !models(dir).some((m) => m.id === id)) throw new Error('no such model') }
const newToken = () => randomBytes(32).toString('hex')

export const readModels = (dir: string): ModelEntry[] => models(dir)

export function saveModel(dir: string, m: ModelEntry): void {
  const [entry] = clean(m)
  if (!entry) throw new Error('a model needs an id, a provider and a model id')
  const list = models(dir, true)
  const i = list.findIndex((x) => x.id === entry.id)
  save(dir, modelsFile(dir), i < 0 ? [...list, entry] : list.with(i, entry))
}

export function removeModel(dir: string, id: string): void {
  const list = models(dir, true)
  if (Object.values(minds(dir, true).creatures).some((c) => c.model === id)) throw new Error('this model is in use')
  save(dir, modelsFile(dir), list.filter((m) => m.id !== id))
}

/** Gives a creature a model. Its token is made the first time and stays, so a change needs no restart. */
export function assign(dir: string, creature: number, modelId: string, limit?: Limit): { token: string } {
  if (!Number.isInteger(creature) || creature < 1) throw new Error('no such creature')
  mustExist(dir, modelId)
  const all = minds(dir, true)
  const token = all.creatures[creature]?.token ?? newToken()
  save(dir, mindsFile(dir), { ...all, creatures: { ...all.creatures, [creature]: { model: modelId, token, limit } } })
  return { token }
}

/** Takes a creature's model and token away, as when it died. */
export function unassign(dir: string, creature: number): void {
  const all = minds(dir, true)
  const { [creature]: gone, ...creatures } = all.creatures
  if (gone) save(dir, mindsFile(dir), { ...all, creatures })
}

export const assignmentOf = (dir: string, creature: number): string | null => minds(dir).creatures[creature]?.model ?? null
/** The same with its token and limit. */
export const givenTo = (dir: string, creature: number): { model: string; token: string; limit?: Limit } | null => minds(dir).creatures[creature] ?? null

const digest = (s: string) => createHash('sha256').update(s).digest()
/** Who a token belongs to and the model it may use; creature 0 is a test run. */
export function byToken(dir: string, token: string): { creature: number; model: ModelEntry } | null {
  const all = minds(dir)
  const given = digest(token)
  let found: { creature: number; model: string } | null = null
  const look = (t: unknown, creature: number, model: string) => { if (typeof t === 'string' && timingSafeEqual(digest(t), given)) found = { creature, model } }
  for (const [id, c] of Object.entries(all.creatures)) look(c?.token, Number(id), c?.model)
  for (const t of all.tests) if (t?.until > Date.now()) look(t.token, 0, t.model)
  const hit = found as { creature: number; model: string } | null
  const model = hit && models(dir).find((m) => m.id === hit.model)
  return hit && model ? { creature: hit.creature, model } : null
}

/** A token for one test run of a model. */
export function tempToken(dir: string, modelId: string): { token: string; end(): void } {
  mustExist(dir, modelId)
  const token = newToken()
  const others = (all: Minds) => all.tests.filter((t) => t.token !== token && t.until > Date.now())
  const all = minds(dir, true)
  save(dir, mindsFile(dir), { ...all, tests: [...others(all), { model: modelId, token, until: Date.now() + TEST_MS }] })
  return { token, end: () => { const now = minds(dir, true); save(dir, mindsFile(dir), { ...now, tests: others(now) }) } }
}

/** A model's key, read at every call. */
export const keyReader = (dir: string) => (id: string): string | null => {
  const all = load(join(dir, 'keys.json'), isObject, {})
  return Object.hasOwn(all, id) ? str(all[id]) : null
}

/** Keeps a model's key, or removes it. */
export function saveKey(dir: string, id: string, key: string | null): void {
  const file = join(dir, 'keys.json')
  const { [id]: old, ...rest } = load(file, isObject, {}, true)
  if (key !== null) save(dir, file, { ...rest, [id]: key })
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
  const path = u.pathname.replace(/\/+$/, '')
  return u.origin + (path.endsWith('/v1') ? path : `${path}/v1`)
}
