import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { chmodSync, chownSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

/** The saved models (KEEPER_DATA/models.json), and which one each creature was given, with the token the relay
 *  knows it by (KEEPER_DATA/minds.json). The helper writes both; the relay reads them at every call. */
export type ModelEntry = {
  id: string; name: string; provider: 'claude' | 'local'
  modelId: string; deepId: string | null
  baseUrl: string | null; keyEnd: string | null // last four characters
  contextWindow: number | null
  test: { at: number; answered: boolean; tools: boolean; error: string | null } | null
}
type Minds = {
  creatures: Record<string, { model: string; token: string }>
  /** tokens of test runs; they end by themselves in case the helper dies */
  tests: { model: string; token: string; until: number }[]
}

/** The keys, {model id: key}, root:keeper-relay 0640: only root and the relay read them. */
export const KEYS_FILE = process.env.MODEL_KEYS ?? '/etc/creature-models.json'
const TEST_MS = 10 * 60_000
const modelsFile = (keeperData: string) => join(keeperData, 'models.json')
const mindsFile = (keeperData: string) => join(keeperData, 'minds.json')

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
function save(keeperData: string, file: string, v: unknown): void {
  mkdirSync(keeperData, { recursive: true })
  const tmp = `${file}.tmp`
  writeFileSync(tmp, JSON.stringify(v, null, 2) + '\n', { mode: 0o640 })
  chmodSync(tmp, 0o640)
  // written by root, read by the relay through the group
  if (process.getuid?.() === 0) chownSync(tmp, 0, statSync(keeperData).gid)
  renameSync(tmp, file)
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
const models = (keeperData: string, writing = false) => load(modelsFile(keeperData), Array.isArray as (v: unknown) => v is unknown[], [], writing).flatMap(clean)
const minds = (keeperData: string, writing = false) => load(mindsFile(keeperData), isMinds, { creatures: {}, tests: [] }, writing)
const mustExist = (keeperData: string, id: string) => { if (!models(keeperData).some((m) => m.id === id)) throw new Error('no such model') }
const newToken = () => randomBytes(32).toString('hex')

export const readModels = (keeperData: string): ModelEntry[] => models(keeperData)

export function saveModel(keeperData: string, m: ModelEntry): void {
  const [entry] = clean(m)
  if (!entry) throw new Error('a model needs an id, a provider and a model id')
  const list = models(keeperData, true)
  const i = list.findIndex((x) => x.id === entry.id)
  save(keeperData, modelsFile(keeperData), i < 0 ? [...list, entry] : list.with(i, entry))
}

export function removeModel(keeperData: string, id: string): void {
  const list = models(keeperData, true)
  if (Object.values(minds(keeperData, true).creatures).some((c) => c.model === id)) throw new Error('this model is in use')
  save(keeperData, modelsFile(keeperData), list.filter((m) => m.id !== id))
}

/** Gives a creature a model. Its token is made the first time and stays, so a change needs no restart. */
export function assign(keeperData: string, creature: number, modelId: string): { token: string } {
  if (!Number.isInteger(creature) || creature < 1) throw new Error('no such creature')
  mustExist(keeperData, modelId)
  const all = minds(keeperData, true)
  const token = all.creatures[creature]?.token ?? newToken()
  save(keeperData, mindsFile(keeperData), { ...all, creatures: { ...all.creatures, [creature]: { model: modelId, token } } })
  return { token }
}

export const assignmentOf = (keeperData: string, creature: number): string | null => minds(keeperData).creatures[creature]?.model ?? null

const digest = (s: string) => createHash('sha256').update(s).digest()
/** Who a token belongs to and the model it may use; creature 0 is a test run. */
export function byToken(keeperData: string, token: string): { creature: number; model: ModelEntry } | null {
  const all = minds(keeperData)
  const given = digest(token)
  let found: { creature: number; model: string } | null = null
  const look = (t: unknown, creature: number, model: string) => { if (typeof t === 'string' && timingSafeEqual(digest(t), given)) found = { creature, model } }
  for (const [id, c] of Object.entries(all.creatures)) look(c?.token, Number(id), c?.model)
  for (const t of all.tests) if (t?.until > Date.now()) look(t.token, 0, t.model)
  const hit = found as { creature: number; model: string } | null
  const model = hit && models(keeperData).find((m) => m.id === hit.model)
  return hit && model ? { creature: hit.creature, model } : null
}

/** A token for one test run of a model. */
export function tempToken(keeperData: string, modelId: string): { token: string; end(): void } {
  mustExist(keeperData, modelId)
  const token = newToken()
  const others = (all: Minds) => all.tests.filter((t) => t.token !== token && t.until > Date.now())
  const all = minds(keeperData, true)
  save(keeperData, mindsFile(keeperData), { ...all, tests: [...others(all), { model: modelId, token, until: Date.now() + TEST_MS }] })
  return { token, end: () => { const now = minds(keeperData, true); save(keeperData, mindsFile(keeperData), { ...now, tests: others(now) }) } }
}

/** A model's key, read at every call. */
export const keyReader = (file: string) => (id: string): string | null => {
  const all = load(file, isObject, {})
  return Object.hasOwn(all, id) ? str(all[id]) : null
}

/** One way to write a server's address: ends in /v1, no trailing slash. */
export function normalUrl(raw: string): string {
  const s = raw.trim()
  let u: URL
  try { u = new URL(/^[a-z][a-z\d+.-]*:\/\//i.test(s) ? s : `http://${s}`) } catch { throw new Error('that is not an address') }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new Error('the address must start with http:// or https://')
  // the address is shown on the page; a password in it would be too
  if (u.username || u.password) throw new Error('the address cannot hold a user name or password')
  const path = u.pathname.replace(/\/+$/, '')
  return u.origin + (path.endsWith('/v1') ? path : `${path}/v1`)
}
