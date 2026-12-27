import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { hostname } from 'node:os'
import { join } from 'node:path'
import type { HostStatus } from './federation.ts'
import type { Machine } from './machine.ts'
import type { Versioned } from './upgrade.ts'

/** What a place where creatures run is: Docker, the small Linux that the app brings to a Mac, a Linux system itself, or
 *  a computer of which nothing more is known. */
export type Place = 'docker' | 'linux-vm' | 'system'
const PLACES: readonly string[] = ['docker', 'linux-vm', 'system']
export const isPlace = (v: unknown): v is Place => typeof v === 'string' && PLACES.includes(v)

/** What this one is: as whoever installed it wrote down (EVOFLOCK_PLACE), else by what is to be seen. */
export function placeHere(env: NodeJS.ProcessEnv = process.env, root = '/'): Place {
  if (isPlace(env.EVOFLOCK_PLACE)) return env.EVOFLOCK_PLACE
  if (existsSync(join(root, '.dockerenv')) || existsSync(join(root, 'run/.containerenv'))) return 'docker'
  // Lima hands a virtual machine its first settings here
  if (existsSync(join(root, 'mnt/lima-cidata'))) return 'linux-vm'
  return 'system'
}

const tidy = (v: string, max: number) => v.replace(/[\u0000-\u001f\u007f-\u009f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max)
/** The name this computer has by itself: as whoever installed it wrote down (EVOFLOCK_NAME), else what the system calls
 *  itself. Null where that says nothing: inside a container, or in the small Linux that the app keeps. */
export function nameHere(env: NodeJS.ProcessEnv = process.env, host = hostname()): string | null {
  const said = tidy(env.EVOFLOCK_NAME ?? '', 40)
  if (said) return said
  const h = tidy(host.replace(/\.(local|lan|home|fritz\.box)$/i, ''), 40)
  return !h || /^[0-9a-f]{12}$|^localhost$|^evoflock(-place)?$|^lima-/i.test(h) ? null : h
}

/** What the person set for one environment. `most`: how many may live there at once; null is no limit. */
export type EnvSettings = { name: string | null; most: number | null }
export type Environment = EnvSettings & {
  /** 'here', or the id of a paired host */
  id: string
  here: boolean
  /** null: a paired computer from before it could say */
  kind: Place | null
  /** its own name: that of the computer */
  called: string
  /** whether that name is the computer's own; false while this computer could not say and nobody told */
  own: boolean
  status: HostStatus['status']
  lastSeen: number | null
  url: string | null
  machine: Machine | null
  /** the version of Evoflock it runs; null: it is from before it could say (older than 0.12.0), or was never reached */
  version: string | null
  /** whether it brings itself to a newer version when asked (POST /api/environments/<id>/upgrade) */
  upgrades: boolean
  /** an upgrade that is running there, or the last one that failed */
  upgrade: Versioned['upgrade']
  /** how many live there now */
  lives: number
  full: boolean
  default: boolean
}
export const HERE = 'here'
export const MOST = 500
type File = { default: string; of: Record<string, Partial<EnvSettings> & { called?: string }> }

/** The environments of a house: its own computer and the paired ones, each with what the person set for it, and the one
 *  a new creature is put in when nothing else is said. Kept in KEEPER_DATA/environments.json. */
export class Environments {
  private readonly dir: string
  constructor(dir: string) { this.dir = dir }
  private file() { return join(this.dir, 'environments.json') }
  private read(): File {
    try {
      const v = JSON.parse(readFileSync(this.file(), 'utf8'))
      const of: File['of'] = {}
      for (const [id, s] of Object.entries(v?.of ?? {})) {
        const x = s as Record<string, unknown>
        if (!/^(here|h\d{1,6})$/.test(id) || typeof x !== 'object' || x === null) continue
        of[id] = { ...(typeof x.name === 'string' ? { name: x.name } : {}), ...(id === HERE && typeof x.called === 'string' && x.called ? { called: x.called } : {}), ...(Number.isInteger(x.most) ? { most: x.most as number } : {}) }
      }
      return { default: typeof v?.default === 'string' ? v.default : HERE, of }
    } catch { return { default: HERE, of: {} } }
  }
  private write(v: File) {
    mkdirSync(this.dir, { recursive: true })
    const tmp = `${this.file()}.tmp`
    writeFileSync(tmp, JSON.stringify(v, null, 2), { mode: 0o640 })
    chmodSync(tmp, 0o640)
    renameSync(tmp, this.file())
  }

  /** `lives`: how many live in each, by id. */
  list(here: { kind: Place; machine: Machine | null; called?: string | null } & Partial<Versioned>, hosts: (HostStatus & { kind?: Place | null } & Partial<Versioned>)[], lives: Map<string, number>): Environment[] {
    const f = this.read()
    const def = f.default !== HERE && hosts.some((h) => h.id === f.default) ? f.default : HERE
    // what the computer says of itself comes first; what the app around it told is for where it can say nothing
    const own = here.called || f.of[HERE]?.called || null
    const said = (v: Partial<Versioned>): Versioned => ({ version: v.version ?? null, upgrades: v.upgrades === true, upgrade: v.upgrade ?? null })
    const one = (id: string, o: Pick<Environment, 'here' | 'kind' | 'called' | 'own' | 'status' | 'lastSeen' | 'url' | 'machine' | 'version' | 'upgrades' | 'upgrade'>): Environment => {
      const s = f.of[id] ?? {}, n = lives.get(id) ?? 0, most = s.most ?? null
      return { id, ...o, name: s.name ?? null, most, lives: n, full: most !== null && n >= most, default: id === def }
    }
    return [
      one(HERE, { here: true, kind: here.kind, called: own ?? 'This computer', own: own !== null, status: 'online', lastSeen: null, url: null, machine: here.machine, ...said(here) }),
      ...hosts.map((h) => one(h.id, { here: false, kind: h.kind ?? null, called: h.name, own: true, status: h.status, lastSeen: h.lastSeen, url: h.url, machine: h.machine, ...said(h) })),
    ]
  }

  /** Changes what was said of one: its name, how many it takes, or that it is the one for new creatures. Throws what is
   *  wrong in words. `known`: whether there is such an environment. */
  change(id: string, b: Record<string, unknown>, known: (id: string) => boolean): void {
    if (!known(id)) throw new Error('no such environment')
    const f = this.read(), s = { ...(f.of[id] ?? {}) }
    if ('name' in b) {
      if (b.name !== null && typeof b.name !== 'string') throw new Error('name must be text')
      const name = typeof b.name === 'string' ? tidy(b.name, 60) : ''
      if (name) s.name = name
      else delete s.name
    }
    // the app that keeps this house in a container or a small Linux tells what the computer around it is called
    if ('called' in b) {
      if (id !== HERE) throw new Error('only this computer can be told its own name')
      if (b.called !== null && typeof b.called !== 'string') throw new Error('called must be text')
      const called = typeof b.called === 'string' ? tidy(b.called, 40) : ''
      if (called) s.called = called
      else delete s.called
    }
    if ('most' in b) {
      if (b.most === null) delete s.most
      else if (!Number.isInteger(b.most) || (b.most as number) < 1 || (b.most as number) > MOST) throw new Error(`most must be a whole number from 1 to ${MOST}, or null for no limit`)
      else s.most = b.most as number
    }
    if ('default' in b && b.default !== true) throw new Error('default can only be set to true: choose another environment to change it')
    this.write({ default: b.default === true ? id : f.default, of: { ...f.of, [id]: s } })
  }

  /** An environment left the house: what was said of it goes with it. */
  forget(id: string): void {
    const f = this.read()
    if (!(id in f.of) && f.default !== id) return
    const { [id]: _, ...of } = f.of
    this.write({ default: f.default === id ? HERE : f.default, of })
  }
}
