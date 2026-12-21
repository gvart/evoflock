import { opendirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import type { HostEvent } from './sensors.ts'
import { readRegular } from './sensors.ts'
import type { SensorState } from './sensor-state.ts'

type Report = (name: string, err: unknown) => void
type Manager = 'dpkg' | 'npm' | 'pip'
type Change = { name: string; from: string | null; to: string | null }

const MAX_STATUS_BYTES = 64 * 1024 * 1024
const MAX_MANIFEST_BYTES = 1024 * 1024
const MAX_NAMES = 5000
const MAX_VERSION = 200
const CHANGE_CAP = 1000

/** Names in a directory, sorted, at most MAX_NAMES (a bounded read: the rest is ignored). Errors are thrown. */
function listNames(dir: string): string[] {
  const d = opendirSync(dir)
  const out: string[] = []
  try {
    for (let e = d.readSync(); e !== null && out.length < MAX_NAMES; e = d.readSync()) out.push(e.name)
  } finally { d.closeSync() }
  return out.sort()
}
const namesOrEmpty = (dir: string): string[] => {
  try { return listNames(dir) } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT' || (err as NodeJS.ErrnoException).code === 'ENOTDIR') return []
    throw err
  }
}

/** Installed packages in a dpkg status file: only "install ok installed". Names from another architecture than the native one
 *  (the most common non-"all" one in the file) get ":arch". */
export function readDpkg(statusFile: string): Map<string, string> {
  const text = readRegular(statusFile, MAX_STATUS_BYTES)
  if (text === null) throw new Error(`${statusFile} is not a regular file`)
  const found: { name: string; version: string; arch: string }[] = []
  const archCount = new Map<string, number>()
  for (const para of text.split(/\r?\n\r?\n/)) {
    const f: Record<string, string> = {}
    for (const line of para.split('\n')) {
      if (line === '' || line[0] === ' ' || line[0] === '\t') continue
      const i = line.indexOf(':')
      if (i > 0) f[line.slice(0, i)] = line.slice(i + 1).trim()
    }
    if (f.Status !== 'install ok installed' || !f.Package || !f.Version) continue
    const arch = f.Architecture ?? ''
    found.push({ name: f.Package, version: f.Version.slice(0, MAX_VERSION), arch })
    if (arch !== '' && arch !== 'all') archCount.set(arch, (archCount.get(arch) ?? 0) + 1)
  }
  const native = [...archCount].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0]?.[0]
  const out = new Map<string, string>()
  for (const p of found) out.set(p.arch === '' || p.arch === 'all' || p.arch === native ? p.name : `${p.name}:${p.arch}`, p.version)
  return out
}

const versionOf = (file: string): string | null => {
  try {
    const text = readRegular(file, MAX_MANIFEST_BYTES)
    if (text === null) return null
    const v = (JSON.parse(text) as { version?: unknown } | null)?.version
    return typeof v === 'string' && v !== '' ? v.slice(0, MAX_VERSION) : null
  } catch { return null } // one odd package.json (a FIFO, bad JSON, too big) skips that package, not the source
}

/** Global npm packages: <dir>/<name>/package.json and <dir>/@scope/<name>/package.json. A missing dir has none. */
export function readNpm(dirs: string[]): Map<string, string> {
  const out = new Map<string, string>()
  for (const dir of dirs) {
    for (const n of namesOrEmpty(dir)) {
      if (n.startsWith('.')) continue
      const members = n.startsWith('@') ? namesOrEmpty(join(dir, n)).filter((m) => !m.startsWith('.')).map((m) => `${n}/${m}`) : [n]
      for (const name of members) {
        const v = versionOf(join(dir, name, 'package.json'))
        if (v !== null) out.set(name, v)
      }
    }
  }
  return out
}

/** A glob is a path with at most one `python3*` segment: the directories it matches. */
function expand(glob: string): string[] {
  const parts = glob.split('/')
  const i = parts.findIndex((p) => p === 'python3*')
  if (i < 0) return [glob]
  const parent = parts.slice(0, i).join('/') || '/'
  return namesOrEmpty(parent).filter((n) => /^python3/.test(n)).map((n) => join(parent, n, ...parts.slice(i + 1)))
}

/** Pip packages from "<name>-<version>.dist-info" directory names; names are normalised (lower case, runs of -_. become -). */
export function readPip(globs: string[]): Map<string, string> {
  const out = new Map<string, string>()
  for (const glob of globs) {
    for (const dir of expand(glob)) {
      for (const n of namesOrEmpty(dir)) {
        const m = /^(.+)-([^-]+)\.dist-info$/.exec(n)
        if (m) out.set(m[1].toLowerCase().replace(/[-_.]+/g, '-'), m[2].slice(0, MAX_VERSION))
      }
    }
  }
  return out
}

type Readers = { dpkg: (file: string) => Map<string, string>; npm: (dirs: string[]) => Map<string, string>; pip: (globs: string[]) => Map<string, string> }

const mtime = (path: string): number | null => {
  try { return statSync(path).mtimeMs } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT' || (err as NodeJS.ErrnoException).code === 'ENOTDIR') return null
    throw err
  }
}

/** Installed packages per manager. A manager is re-read only when the mtime of its watched paths changed; the mtimes are kept in
 *  meta and stored only after a good read, so a failing read is retried and keeps the last state. */
export class PackageSensor {
  private readonly state: SensorState
  private readonly paths: { dpkg: string; npm: string[]; pip: string[] }
  private readonly report: Report
  private readonly read: Readers
  constructor(state: SensorState, paths: { dpkg: string; npm: string[]; pip: string[] }, report: Report, opts: { read?: Partial<Readers> } = {}) {
    this.state = state; this.paths = paths; this.report = report
    this.read = { dpkg: readDpkg, npm: readNpm, pip: readPip, ...opts.read }
  }

  sample(): HostEvent[] {
    const events: HostEvent[] = []
    for (const manager of ['dpkg', 'npm', 'pip'] as const) {
      const name = `packages:${manager}`
      try {
        const sig = this.signature(manager)
        if (this.state.meta(`mtime:${name}`) === sig) continue
        const next = manager === 'dpkg' ? this.read.dpkg(this.paths.dpkg) : manager === 'npm' ? this.read.npm(this.paths.npm) : this.read.pip(this.paths.pip)
        const prev = this.state.get(name)
        this.state.replace(name, next, prev)
        this.state.setMeta(`mtime:${name}`, sig)
        const first = this.state.meta(`seen:${name}`) === null
        this.state.setMeta(`seen:${name}`, '1')
        if (first) continue
        const changes: Change[] = []
        for (const k of new Set([...prev.keys(), ...next.keys()])) {
          const from = prev.get(k) ?? null; const to = next.get(k) ?? null
          if (from !== to) changes.push({ name: k, from, to })
        }
        changes.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
        if (changes.length > 0) events.push({ type: 'host-package', payload: { manager, changes: changes.slice(0, CHANGE_CAP) } })
      } catch (err) { this.report(name, err) }
    }
    return events
  }

  /** The mtimes of what is watched; a missing dpkg status file is an error, a missing npm or pip dir is an empty one. */
  private signature(manager: Manager): string {
    if (manager === 'dpkg') {
      const m = mtime(this.paths.dpkg)
      if (m === null) throw new Error(`${this.paths.dpkg} is missing`)
      return String(m)
    }
    const watched = manager === 'npm' ? this.paths.npm : this.paths.pip.flatMap(expand)
    return JSON.stringify(watched.map((p) => [p, mtime(p)]))
  }
}
