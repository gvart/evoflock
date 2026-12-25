import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { formatOf, save, type Format, type ModelEntry } from './models.ts'

/** Creatures that live on a paired computer and think with a model of the house, or use its connections. The keys, the
 *  money and the limits stay in the house: a call goes from the creature to the relay of its own computer, from there to
 *  the door beside it (far-door.ts), over the pinned certificates to the door of the house, and to the relay of the house.
 *
 *  On the paired computer, far.json in the folder of the models says what each of its creatures has in the house:
 *  `mind` is the token the house knows it by, which the creature itself never sees; `connections`: its calls to
 *  connections go on to the house, with the token it holds for them.
 *  In the house, far-hosts.json says of which paired computer a creature is: its token is of no use from any other. */
export type Far = { mind?: string; connections?: true }

/** From this number on a creature is one of a paired computer: the number the boards gave it (board-server.ts). */
export const FAR_BASE = 1_000_000
/** Says which paired computer a call came from. Only the door of the house may say so: it knows it by the certificate. */
export const FAR_HEADER = 'x-far-host'
/** Under which name the paired computer keeps a model of the house. */
export const farModel = (id: string) => `far${id}`
export const isFarModel = (id: unknown): id is string => typeof id === 'string' && /^far[a-z0-9]{1,37}$/.test(id)
/** Where the door stands on a paired computer when nobody says otherwise: only on the computer itself. */
export const DOOR = 'http://127.0.0.1:8093'

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
/** A file that cannot be read gives nothing to anybody. */
function read(file: string): Record<string, unknown> {
  try { const v: unknown = JSON.parse(readFileSync(file, 'utf8')); return isObj(v) ? v : {} } catch { return {} }
}
const farFile = (dir: string) => join(dir, 'far.json')
const hostsFile = (dir: string) => join(dir, 'far-hosts.json')

export function farOf(dir: string, creature: number): Far | null {
  const v = read(farFile(dir))[creature]
  if (!isObj(v)) return null
  return { ...(typeof v.mind === 'string' && v.mind ? { mind: v.mind } : {}), ...(v.connections === true ? { connections: true as const } : {}) }
}
/** Changes what one creature has in the house; a part that is null is taken away, one that is left out stays. */
export function setFar(dir: string, creature: number, set: { mind?: string | null; connections?: boolean }): void {
  const all = read(farFile(dir)), was = farOf(dir, creature) ?? {}
  const mind = set.mind === undefined ? was.mind : set.mind ?? undefined
  const connections = set.connections === undefined ? was.connections : set.connections || undefined
  const { [creature]: _, ...rest } = all
  save(dir, farFile(dir), mind || connections ? { ...rest, [creature]: { ...(mind ? { mind } : {}), ...(connections ? { connections } : {}) } } : rest)
}

/** The paired computer a creature of the house's list lives on; null for one that is not known. */
export function farHost(dir: string, creature: number): string | null {
  const v = read(hostsFile(dir))[creature]
  return typeof v === 'string' && v ? v : null
}
export function setFarHost(dir: string, creature: number, host: string | null): void {
  const { [creature]: _, ...rest } = read(hostsFile(dir))
  save(dir, hostsFile(dir), host ? { ...rest, [creature]: host } : rest)
}
/** Every creature of a paired computer that has something in the house. */
export const farCreatures = (dir: string, host: string): number[] => Object.entries(read(hostsFile(dir))).flatMap(([id, h]) => (h === host ? [Number(id)] : []))

/** What the house tells a paired computer of one of its models: enough to speak to it, and nothing of its key, price or address. */
export type FarEntry = { id: string; name: string; modelId: string; deepId: string | null; contextWindow: number | null; thinks?: boolean; pictures?: boolean; format: Format; money: boolean }
export const farEntry = (m: ModelEntry): FarEntry => ({ id: m.id, name: m.name, modelId: m.modelId, deepId: m.deepId, contextWindow: m.contextWindow, ...(m.thinks === undefined ? {} : { thinks: m.thinks }), ...(m.pictures === undefined ? {} : { pictures: m.pictures }), format: formatOf(m), money: !!m.money })
const isId = (v: unknown): v is string => typeof v === 'string' && v.length <= 200 && /^[^\s\p{C}-][^\p{C}\u2028\u2029]*$/u.test(v)
/** The entry a paired computer keeps of it. What the house said is checked: it is another computer. */
export function mirrorOf(v: unknown): ModelEntry {
  const e = isObj(v) ? v : {}
  const window = e.contextWindow ?? null
  if (typeof e.id !== 'string' || !/^[a-z0-9]{1,37}$/.test(e.id) || typeof e.name !== 'string' || !e.name || e.name.length > 80 || !isId(e.modelId) || !(e.deepId === null || isId(e.deepId))
    || !(window === null || (typeof window === 'number' && Number.isSafeInteger(window) && window >= 1 && window <= 100_000_000)) || !['chat', 'responses', 'gemini', 'messages'].includes(e.format as string) || typeof e.money !== 'boolean') throw new Error('that is not a model of the house')
  return { id: farModel(e.id), name: e.name, provider: 'local', modelId: e.modelId, deepId: e.deepId as string | null, baseUrl: null, keyEnd: null, contextWindow: window as number | null,
    ...(typeof e.thinks === 'boolean' ? { thinks: e.thinks } : {}), ...(typeof e.pictures === 'boolean' ? { pictures: e.pictures } : {}), far: { format: e.format as Format, money: e.money }, test: null }
}
