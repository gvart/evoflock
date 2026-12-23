import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { chmodSync, chownSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

/** The saved models (models.json), which one each creature was given, with the token the relay knows it by
 *  (minds.json), and the models' keys (keys.json, {model id: {key, url}}, each with the address it was saved for), in one folder: root:keeper-relay 0750, files 0640.
 *  Only the helper writes them, one change at a time; the relay reads them at every call, and no one else can. */
export type ModelEntry = {
  id: string; name: string; provider: 'claude' | 'local'
  modelId: string; deepId: string | null
  baseUrl: string | null; keyEnd: string | null // last four characters
  contextWindow: number | null
  /** the window is what a test found, not what someone entered: the next test may change it */
  measured?: true
  test: { at: number; answered: boolean; tools: boolean; error: string | null } | null
}
/** What a creature may use of its model: the shares of Claude's own numbers, or minutes awake a day. */
export type Limit = { kind: 'usage' } | { kind: 'time'; minutesPerDay: number }
/** `before`: the models it had, one of which the wake that runs now may have: allowed until that is over, and for a day at
 *  most. `restart`: it has to be started again to know its token. */
export type Given = { model: string; token: string; limit?: Limit; before?: { model: string; until: number }[]; restart?: true }
type Minds = {
  creatures: Record<string, Given>
  /** tokens of test runs; they end by themselves in case the helper dies */
  tests: { model: string; token: string; until: number }[]
}

export const MODELS_DIR = '/etc/creature-models'
/** Claude as a creature's own login gives it: always there, never saved, and not reached through here. */
export const CLAUDE = 'claude'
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
/** Its folder, as the installer makes it: closed to everyone else from the first moment. */
function makeDir(dir: string): void {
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
function save(dir: string, file: string, v: unknown): void {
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

const str = (v: unknown) => (typeof v === 'string' && v !== '' ? v : null)
function clean(v: unknown): ModelEntry[] {
  if (!isObject(v)) return []
  const id = str(v.id), modelId = str(v.modelId)
  if (id === null || modelId === null || (v.provider !== 'claude' && v.provider !== 'local')) return []
  const t = isObject(v.test) ? v.test : null
  return [{
    id, name: str(v.name) ?? modelId, provider: v.provider, modelId, deepId: str(v.deepId), baseUrl: str(v.baseUrl), keyEnd: str(v.keyEnd),
    contextWindow: typeof v.contextWindow === 'number' ? v.contextWindow : null,
    ...(v.measured === true ? { measured: true as const } : {}),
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

/** The earlier models a creature may still use. */
export const earlier = (g: Given): { model: string; until: number }[] => (g.before ?? []).filter((b) => b.until > Date.now())

/** Whether a creature has it, or may still be in a wake with it. */
export const inUse = (dir: string, id: string): boolean => Object.values(minds(dir, true).creatures).some((c) => c.model === id || earlier(c).some((b) => b.model === id))

export function removeModel(dir: string, id: string): void {
  const list = models(dir, true)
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
  const before = [...(had ? earlier(had) : []).filter((b) => b.model !== was), ...(was ? [{ model: was, until: Date.now() + BEFORE_MS }] : [])].filter((b) => b.model !== modelId)
  save(dir, mindsFile(dir), { ...all, creatures: { ...all.creatures, [creature]: { ...had, model: modelId, token, limit, before: before.length ? before : undefined } } })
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
export const givenTo = (dir: string, creature: number): Given | null => minds(dir).creatures[creature] ?? null
/** Writes that whole; null takes it away. */
export function putGiven(dir: string, creature: number, g: Given | null): void {
  const all = minds(dir, true)
  const { [creature]: _, ...rest } = all.creatures
  save(dir, mindsFile(dir), { ...all, creatures: g ? { ...rest, [creature]: g } : rest })
}

const digest = (s: string) => createHash('sha256').update(s).digest()
/** Who a token belongs to and the model it may use, with those a wake that still runs may have; creature 0 is a test run. */
export function byToken(dir: string, token: string): { creature: number; model: ModelEntry; before: ModelEntry[] } | null {
  const all = minds(dir)
  const given = digest(token)
  let found: { creature: number; may: string[] } | null = null
  const look = (t: unknown, creature: number, ...may: string[]) => { if (typeof t === 'string' && timingSafeEqual(digest(t), given)) found = { creature, may } }
  for (const [id, c] of Object.entries(all.creatures)) look(c?.token, Number(id), c?.model, ...(c ? earlier(c).map((b) => b.model) : []))
  for (const t of all.tests) if (t?.until > Date.now()) look(t.token, 0, t.model)
  const hit = found as { creature: number; may: string[] } | null
  if (!hit) return null
  const saved = models(dir)
  const [model, ...before] = hit.may.flatMap((id) => saved.find((m) => m.id === id) ?? [])
  return model ? { creature: hit.creature, model, before } : null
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

const savedKey = (v: unknown) => (isObject(v) && str(v.key) !== null ? { key: v.key as string, url: str(v.url) } : null)
/** A model's key, read at every call: only for the address it was saved with, so no other one ever gets it. */
export const keyReader = (dir: string) => (id: string, url: string): string | null => {
  const k = keyOf(dir, id)
  return k?.url === url ? k.key : null
}
/** The saved key with its address, whatever the model's address is now. */
export const keyOf = (dir: string, id: string): { key: string; url: string | null } | null => {
  const all = load(join(dir, 'keys.json'), isObject, {})
  return Object.hasOwn(all, id) ? savedKey(all[id]) : null
}

/** Keeps a model's key and the address it is for, or removes it. */
export function saveKey(dir: string, id: string, key: string | null, url: string | null = null): void {
  const file = join(dir, 'keys.json')
  const { [id]: old, ...rest } = load(file, isObject, {}, true)
  if (key !== null) save(dir, file, { ...rest, [id]: { key, url } })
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
