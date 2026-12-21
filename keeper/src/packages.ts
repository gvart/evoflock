import { opendirSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type { Now } from './clock.ts'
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
const MAX_ENTRIES = 20_000
const MAX_NAME = 200
const CHANGE_CAP = 1000
const PAYLOAD_BYTES = 256 * 1024
const MIN_GAP_MS = 5 * 60_000
const FAIL_SKIP_MS = 30 * 60_000
const FORCE_MS = 6 * 60 * 60_000
const CONTROL = /[\u0000-\u001f\u007f]/
const ARCH = /^[A-Za-z0-9_-]{1,40}$/

type Info = { capped: boolean; native?: string }

/** Names in a directory, sorted, at most MAX_NAMES; a longer directory sets info.capped. Errors are thrown. */
function listNames(dir: string, info: Info): string[] {
  const d = opendirSync(dir)
  const out: string[] = []
  try {
    for (let e = d.readSync(); e !== null && out.length <= MAX_NAMES; e = d.readSync()) out.push(e.name)
  } finally { d.closeSync() }
  if (out.length > MAX_NAMES) { info.capped = true; out.length = MAX_NAMES }
  return out.sort()
}
const namesOrEmpty = (dir: string, info: Info): string[] => {
  try { return listNames(dir, info) } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT' || (err as NodeJS.ErrnoException).code === 'ENOTDIR') return []
    throw err
  }
}
/** A name or version that is usable: no control characters or NUL; too long is cut (and flagged). Null when unusable. */
const clean = (s: string, info: Info): string | null => {
  if (CONTROL.test(s)) return null
  if (s.length > MAX_NAME) { info.capped = true; return s.slice(0, MAX_NAME) }
  return s
}

/** Installed packages in a dpkg status file: only "install ok installed". A package of another architecture than `native`
 *  (given, else the architecture of the dpkg package itself) gets ":arch"; "all" never does. info.native says what was used. */
export function readDpkg(statusFile: string, native?: string, info: Info = { capped: false }): Map<string, string> {
  const text = readRegular(statusFile, MAX_STATUS_BYTES)
  if (text === null) throw new Error(`${statusFile} is not a regular file`)
  const found: { name: string; version: string; arch: string }[] = []
  let f: Record<string, string> = Object.create(null)
  let capped = false
  const flush = () => {
    const cur = f
    f = Object.create(null)
    if (cur.status !== 'install ok installed' || !cur.package || !cur.version) return
    if (found.length >= MAX_ENTRIES) { capped = true; return }
    const name = clean(cur.package, info); const version = clean(cur.version, info)
    if (name === null || version === null) return
    found.push({ name, version, arch: cur.architecture ?? '' })
  }
  for (const line of text.split('\n')) {
    if (/^\s*$/.test(line)) { flush(); continue }
    if (line[0] === ' ' || line[0] === '\t') continue
    const i = line.indexOf(':')
    if (i > 0) f[line.slice(0, i).toLowerCase()] = line.slice(i + 1).trim()
  }
  flush()
  if (capped) info.capped = true
  const nativeArch = native ?? found.find((p) => p.name === 'dpkg')?.arch
  if (nativeArch !== undefined && nativeArch !== '') info.native = nativeArch
  const out = new Map<string, string>()
  for (const p of found) out.set(p.arch === '' || p.arch === 'all' || nativeArch === undefined || p.arch === nativeArch ? p.name : `${p.name}:${p.arch}`, p.version)
  return out
}

const versionOf = (file: string, info: Info): string | null => {
  try {
    const text = readRegular(file, MAX_MANIFEST_BYTES)
    if (text === null) return null
    const v = (JSON.parse(text) as { version?: unknown } | null)?.version
    return typeof v === 'string' && v !== '' ? clean(v, info) : null
  } catch { return null } // one odd package.json (a FIFO, bad JSON, too big) skips that package, not the source
}

/** Global npm packages: <dir>/<name>/package.json and <dir>/@scope/<name>/package.json. A missing dir has none. */
export function readNpm(dirs: string[], info: Info = { capped: false }): Map<string, string> {
  const out = new Map<string, string>()
  for (const dir of dirs) {
    for (const n of namesOrEmpty(dir, info)) {
      if (n.startsWith('.')) continue
      const members = n.startsWith('@') ? namesOrEmpty(join(dir, n), info).filter((m) => !m.startsWith('.')).map((m) => `${n}/${m}`) : [n]
      for (const name of members) {
        const key = clean(name, info)
        const v = key === null ? null : versionOf(join(dir, name, 'package.json'), info)
        if (key !== null && v !== null) out.set(key, v)
      }
    }
  }
  return out
}

/** A glob is a path with at most one `python3*` segment: the directories it matches. */
function expand(glob: string, info: Info): string[] {
  const parts = glob.split('/')
  const i = parts.findIndex((p) => p === 'python3*')
  if (i < 0) return [glob]
  const parent = parts.slice(0, i).join('/') || '/'
  return namesOrEmpty(parent, info).filter((n) => /^python3/.test(n)).map((n) => join(parent, n, ...parts.slice(i + 1)))
}

/** Pip packages from "<name>-<version>.dist-info" directory names; names are normalised (lower case, runs of -_. become -). */
export function readPip(globs: string[], info: Info = { capped: false }): Map<string, string> {
  const out = new Map<string, string>()
  for (const glob of globs) {
    for (const dir of expand(glob, info)) {
      for (const n of namesOrEmpty(dir, info)) {
        const m = /^(.+)-([^-]+)\.dist-info$/.exec(n)
        if (!m) continue
        const name = clean(m[1].toLowerCase().replace(/[-_.]+/g, '-'), info); const version = clean(m[2], info)
        if (name !== null && version !== null) out.set(name, version)
      }
    }
  }
  return out
}

type Readers = {
  dpkg: (file: string, native?: string, info?: Info) => Map<string, string>
  npm: (dirs: string[], info?: Info) => Map<string, string>
  pip: (globs: string[], info?: Info) => Map<string, string>
}
type Paths = { dpkg: string; npm: string[]; pip: string[] }
type Opts = { read?: Partial<Readers>; archFile?: string }

const statKey = (path: string): number[] | null => {
  try { const st = statSync(path); return [st.mtimeMs, st.ctimeMs, st.size, st.ino] } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT' || (err as NodeJS.ErrnoException).code === 'ENOTDIR') return null
    throw err
  }
}

/** Installed packages per manager. A manager is re-read when its watched paths changed (mtime, ctime, size, inode), and at
 *  least every 6 hours. Re-reads are 5 minutes apart at the least; the first read and the forced one are exempt. A signature
 *  that failed is not tried again for 30 minutes unless it changes. A failing read keeps the last state. */
export class PackageSensor {
  private readonly state: SensorState
  private readonly paths: Paths
  private readonly report: Report
  private readonly now: Now
  private readonly read: Readers
  private readonly archFile: string
  constructor(state: SensorState, paths: Paths, report: Report, now: Now, opts: Opts = {}) {
    this.state = state; this.paths = paths; this.report = report; this.now = now
    this.read = { dpkg: readDpkg, npm: readNpm, pip: readPip, ...opts.read }
    this.archFile = opts.archFile ?? join(dirname(paths.dpkg), 'arch')
  }

  sample(): HostEvent[] {
    const events: HostEvent[] = []
    for (const manager of ['dpkg', 'npm', 'pip'] as const) {
      const name = `packages:${manager}`
      try {
        const ev = this.one(manager, name)
        if (ev !== null) events.push(ev)
      } catch (err) { this.report(name, err) }
    }
    return events
  }

  private num(key: string): number | null {
    const v = this.state.meta(key)
    return v === null ? null : Number(v)
  }

  private one(manager: Manager, name: string): HostEvent | null {
    const sig = this.signature(manager)
    const now = this.now()
    const lastGood = this.num(`good:${name}`)
    const lastTry = this.num(`try:${name}`)
    const forced = lastGood !== null && now - lastGood >= FORCE_MS
    if (!forced && this.state.meta(`sig:${name}`) === sig) return null
    // the gap and the failure skip bind a forced re-read too
    if (lastGood !== null && lastTry !== null && now - lastTry < MIN_GAP_MS) return null
    const failed = this.state.meta(`fail:${name}`)
    if (failed !== null && failed !== '') {
      const f = JSON.parse(failed) as { sig: string; at: number }
      if ((f.sig === sig || forced) && now - f.at < FAIL_SKIP_MS) return null
    }
    this.state.setMeta(`try:${name}`, String(now))
    const info: Info = { capped: false }
    let next: Map<string, string>
    let arch: string | null = null
    try {
      if (manager === 'dpkg') {
        const fileArch = this.fileArch()
        next = this.read.dpkg(this.paths.dpkg, fileArch ?? undefined, info)
        arch = fileArch ?? info.native ?? null
      } else next = manager === 'npm' ? this.read.npm(this.paths.npm, info) : this.read.pip(this.paths.pip, info)
    } catch (err) {
      this.state.setMeta(`fail:${name}`, JSON.stringify({ sig, at: now }))
      throw err
    }
    const prev = this.state.get(name)
    const prevArch = this.state.meta(`arch:${name}`)
    const flipped = prevArch !== null && arch !== null && prevArch !== arch
    this.state.replace(name, next, prev)
    this.state.setMeta(`sig:${name}`, sig)
    this.state.setMeta(`good:${name}`, String(now))
    this.state.setMeta(`fail:${name}`, '')
    if (arch !== null) this.state.setMeta(`arch:${name}`, arch)
    const first = this.state.meta(`seen:${name}`) === null
    this.state.setMeta(`seen:${name}`, '1')
    if (first) return null
    if (flipped) return { type: 'host-package', payload: { manager, changes: [{ name: 'arch', from: prevArch, to: arch }] } }
    const all: Change[] = []
    for (const k of new Set([...prev.keys(), ...next.keys()])) {
      const from = prev.get(k) ?? null; const to = next.get(k) ?? null
      if (from !== to) all.push({ name: k, from, to })
    }
    if (all.length === 0) return null
    all.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
    const changes: Change[] = []
    let bytes = 0
    for (const c of all) {
      bytes += JSON.stringify(c).length + 1
      if (changes.length >= CHANGE_CAP || bytes > PAYLOAD_BYTES) break
      changes.push(c)
    }
    const capped = info.capped || changes.length < all.length
    return { type: 'host-package', payload: { manager, changes, ...(capped ? { capped: true as const } : {}) } }
  }

  /** The first line of the arch file, when it looks like an architecture name. */
  private fileArch(): string | null {
    try {
      const line = (readRegular(this.archFile, 4096) ?? '').split('\n')[0].trim()
      return ARCH.test(line) ? line : null
    } catch { return null }
  }

  /** What is watched, with mtime, ctime, size and inode. A missing dpkg status file is an error, a missing npm or pip dir is an empty one. */
  private signature(manager: Manager): string {
    if (manager === 'dpkg') {
      const k = statKey(this.paths.dpkg)
      if (k === null) throw new Error(`${this.paths.dpkg} is missing`)
      return JSON.stringify([k, statKey(this.archFile)])
    }
    const info: Info = { capped: false }
    const watched: string[] = []
    if (manager === 'npm') {
      for (const dir of this.paths.npm) {
        watched.push(dir)
        for (const n of namesOrEmpty(dir, info)) {
          if (n.startsWith('.')) continue
          watched.push(join(dir, n))
          if (n.startsWith('@')) {
            for (const m of namesOrEmpty(join(dir, n), info)) if (!m.startsWith('.')) watched.push(join(dir, n, m), join(dir, n, m, 'package.json'))
          } else watched.push(join(dir, n, 'package.json'))
        }
      }
    } else for (const g of this.paths.pip) watched.push(...expand(g, info))
    return JSON.stringify(watched.map((p) => [p, statKey(p)]))
  }
}
