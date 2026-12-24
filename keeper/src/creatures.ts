import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { Invalid } from './settings.ts'

/** Creatures that live in containers. Creature 1 is the one living bare on the host; it is never listed here. */
export type CreatureEntry = {
  id: number
  runtime: 'container'
  uid: number
  createdAt: number
  /** whether it should be running: set by a birth, cleared by a death */
  enabled: boolean
  /** the container it runs in now, as the runtime names it; its processes are told apart by this */
  containerId: string | null
  /** a place for copies, one after the other: whoever lives here is not on the boards, and nothing of it stays */
  copy?: true
}

/** Where things live on this host. */
export type Roots = {
  keeperData: string
  /** each container creature's home and data: <creaturesDir>/<id>/{home,data} */
  creaturesDir: string
  /** each container creature's secret env file: <envDir>/<id>.env */
  envDir: string
  /** archived lives: <livesDir>/c<id>/ for a container creature */
  livesDir: string
}

export const FIRST_UID = 60000
export const MAX_CREATURES = 250

const registryFile = (keeperData: string) => join(keeperData, 'creatures.json')

export function readRegistry(keeperData: string): CreatureEntry[] {
  let v: unknown
  try { v = JSON.parse(readFileSync(registryFile(keeperData), 'utf8')) } catch { return [] }
  if (!Array.isArray(v)) return []
  return v.flatMap((e): CreatureEntry[] => {
    const o = (e && typeof e === 'object' ? e : {}) as Record<string, unknown>
    if (typeof o.id !== 'number' || !Number.isInteger(o.id) || o.id < 2 || o.runtime !== 'container' || typeof o.uid !== 'number') return []
    return [{
      id: o.id, runtime: 'container', uid: o.uid, createdAt: typeof o.createdAt === 'number' ? o.createdAt : 0,
      enabled: o.enabled === true, containerId: typeof o.containerId === 'string' ? o.containerId : null, ...(o.copy === true ? { copy: true as const } : {}),
    }]
  }).sort((a, b) => a.id - b.id)
}

export function writeRegistry(keeperData: string, list: CreatureEntry[]): void {
  mkdirSync(keeperData, { recursive: true })
  const tmp = registryFile(keeperData) + '.tmp'
  writeFileSync(tmp, JSON.stringify(list, null, 2) + '\n')
  renameSync(tmp, registryFile(keeperData))
}

export function updateEntry(keeperData: string, id: number, patch: { [K in Exclude<keyof CreatureEntry, 'id'>]?: CreatureEntry[K] | undefined }): CreatureEntry {
  const list = readRegistry(keeperData)
  const i = list.findIndex((c) => c.id === id)
  if (i < 0) throw new Error(`no creature ${id}`)
  list[i] = { ...list[i]!, ...patch } as CreatureEntry
  writeRegistry(keeperData, list)
  return list[i]!
}

/** A new container creature: the next free id, with its own uid. */
export function addCreature(keeperData: string, now: number, copy = false): CreatureEntry {
  const list = readRegistry(keeperData)
  const id = Math.max(1, ...list.map((c) => c.id)) + 1
  if (id > MAX_CREATURES) throw new Invalid('no room for another creature')
  const entry: CreatureEntry = { id, runtime: 'container', uid: FIRST_UID + id, createdAt: now, enabled: false, containerId: null, ...(copy ? { copy: true as const } : {}) }
  writeRegistry(keeperData, [...list, entry])
  return entry
}

/** Forgets a creature that was never born; its folders are left for whoever looks. */
export function removeCreature(keeperData: string, id: number): void {
  writeRegistry(keeperData, readRegistry(keeperData).filter((c) => c.id !== id))
}

export type CreaturePaths = {
  root: string; home: string; data: string; engine: string; envFile: string
  /** its keeper-side data: events.db, sensors.db, lives.json, backups/ */
  keeper: string
  lives: string
  name: string; network: string; subnet: string; gateway: string
}

export function pathsOf(r: Roots, id: number): CreaturePaths {
  const root = join(r.creaturesDir, String(id))
  return {
    root, home: join(root, 'home'), data: join(root, 'data'), engine: join(root, 'home', 'engine'),
    envFile: join(r.envDir, `${id}.env`), keeper: join(r.keeperData, 'creatures', String(id)), lives: join(r.livesDir, `c${id}`),
    name: `creature-${id}`, network: `creature-${id}`, subnet: `10.90.${id}.0/24`, gateway: `10.90.${id}.1`,
  }
}

export const isCreature = (keeperData: string, id: number) => id === 1 || readRegistry(keeperData).some((c) => c.id === id)
export const hasKeeperDir = (r: Roots, id: number) => existsSync(pathsOf(r, id).keeper)
