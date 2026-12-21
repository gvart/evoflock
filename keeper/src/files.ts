import { lstatSync, readdirSync, readlinkSync } from 'node:fs'
import { join } from 'node:path'
import type { HostEvent } from './sensors.ts'
import type { SensorState } from './sensor-state.ts'

export type Entry = { type: 'f' | 'd' | 'l'; size: number; mtimeMs: number; mode: number; uid: number; target?: string }
export type Root = { name: 'home' | 'engine' | 'etc'; path: string; skip: string[] }
export type FileChange = { path: string; change: 'removed' | 'added' | 'changed'; entry: Entry | null; before: Entry | null }
type Fs = { lstatSync: typeof lstatSync; readdirSync: typeof readdirSync; readlinkSync: typeof readlinkSync }
type Report = (name: string, err: unknown) => void

const MAX_ENTRIES = 20_000
const MAX_DEPTH = 12
const CHANGE_CAP = 200
const SKIPPED_DIRS = new Set(['node_modules', '.cache', '.npm'])
const GIT_KEPT = new Set(['HEAD', 'config', 'hooks'])
const CLAUDE_NOISE = new Set(['projects', 'shell-snapshots', 'todos', 'statsig', 'debug'])

export type Scan = {
  entries: Map<string, Entry>
  capped: boolean
  /** Directories (or '' for the root) that could not be read, with the error. Their old entries must be kept. */
  unreadable: { path: string; error: unknown }[]
  /** The last path recorded, in scan order: everything after it was not looked at when the scan is capped. */
  last: string | null
}

/** lstat and readdir only: nothing is opened, nothing is read, no symlink is followed.
 *  Excluded directories are still recorded as entries but not entered. Names are sorted so a capped scan is stable. */
export function scanTree(root: Root, opts: { maxEntries?: number; maxDepth?: number; fs?: Fs } = {}): Scan {
  const maxEntries = opts.maxEntries ?? MAX_ENTRIES
  const maxDepth = opts.maxDepth ?? MAX_DEPTH
  const fs: Fs = opts.fs ?? { lstatSync, readdirSync, readlinkSync }
  const skip = new Set(root.skip)
  const scan: Scan = { entries: new Map(), capped: false, unreadable: [], last: null }

  const walk = (rel: string, depth: number, filter: Set<string> | null): void => {
    let names: string[]
    try { names = (fs.readdirSync(rel === '' ? root.path : join(root.path, rel)) as string[]).slice().sort() } catch (error) { scan.unreadable.push({ path: rel, error }); return }
    for (const name of names) {
      if (scan.capped) return
      if (filter !== null && !filter.has(name)) continue
      const childRel = rel === '' ? name : `${rel}/${name}`
      const abs = join(root.path, childRel)
      if (skip.has(abs)) continue
      let entry: Entry
      try {
        const st = fs.lstatSync(abs)
        entry = { type: st.isSymbolicLink() ? 'l' : st.isDirectory() ? 'd' : 'f', size: st.size, mtimeMs: st.mtimeMs, mode: st.mode & 0o7777, uid: st.uid }
        if (entry.type === 'l') entry.target = String(fs.readlinkSync(abs))
      } catch (error) { scan.unreadable.push({ path: childRel, error }); continue }
      if (scan.entries.size >= maxEntries) { scan.capped = true; return }
      scan.entries.set(childRel, entry)
      scan.last = childRel
      if (entry.type !== 'd' || depth + 1 >= maxDepth) continue
      if (SKIPPED_DIRS.has(name) || (rel === '.claude' && CLAUDE_NOISE.has(name))) continue
      walk(childRel, depth + 1, name === '.git' ? GIT_KEPT : null)
    }
  }
  walk('', 0, null)
  return scan
}

const same = (a: Entry, b: Entry): boolean =>
  a.type === b.type && a.size === b.size && a.mtimeMs === b.mtimeMs && a.mode === b.mode && a.uid === b.uid && a.target === b.target

/** At most `cap` changes, ordered removed, added, changed and by path inside each; `more` counts the rest. */
export function diffTrees(a: Map<string, Entry>, b: Map<string, Entry>, cap = CHANGE_CAP): { changes: FileChange[]; more: number } {
  const removed: FileChange[] = []
  const added: FileChange[] = []
  const changed: FileChange[] = []
  for (const [path, before] of a) {
    const entry = b.get(path)
    if (entry === undefined) removed.push({ path, change: 'removed', entry: null, before })
    else if (!same(before, entry)) changed.push({ path, change: 'changed', entry, before })
  }
  for (const [path, entry] of b) if (!a.has(path)) added.push({ path, change: 'added', entry, before: null })
  const byPath = (x: FileChange, y: FileChange) => (x.path < y.path ? -1 : x.path > y.path ? 1 : 0)
  const all = [removed.sort(byPath), added.sort(byPath), changed.sort(byPath)].flat()
  return { changes: all.slice(0, cap), more: Math.max(0, all.length - cap) }
}

/** Scan order is depth first over sorted names, which is the order of the paths split on '/'. */
const after = (path: string, last: string): boolean => {
  const p = path.split('/'); const l = last.split('/')
  for (let i = 0; i < Math.min(p.length, l.length); i++) if (p[i] !== l[i]) return p[i] > l[i]
  return p.length > l.length
}

export class FileSensor {
  private readonly state: SensorState
  private readonly roots: Root[]
  private readonly report: Report
  private readonly opts: { maxEntries?: number; maxDepth?: number; cap?: number; fs?: Fs }
  constructor(state: SensorState, roots: Root[], report: Report, opts: { maxEntries?: number; maxDepth?: number; cap?: number; fs?: Fs } = {}) {
    this.state = state; this.roots = roots; this.report = report; this.opts = opts
  }

  sample(): HostEvent[] {
    const events: HostEvent[] = []
    for (const root of this.roots) {
      const name = `files:${root.name}`
      const scan = scanTree(root, this.opts)
      for (const u of scan.unreadable) this.report(u.path === '' ? name : `${name}:${u.path}`, u.error)
      if (scan.unreadable.some((u) => u.path === '')) continue // the root itself is unreadable: nothing is known, nothing changes
      const prev = new Map<string, Entry>()
      for (const [k, v] of this.state.get(name)) prev.set(k, JSON.parse(v) as Entry)
      // what was not looked at keeps its old entry: under an unreadable directory, or past the cap
      const next = new Map(scan.entries)
      for (const [path, entry] of prev) {
        if (next.has(path)) continue
        const blind = scan.unreadable.some((u) => path === u.path || path.startsWith(`${u.path}/`))
        if (blind || (scan.capped && (scan.last === null || after(path, scan.last)))) next.set(path, entry)
      }
      this.state.replace(name, new Map([...next].map(([k, v]) => [k, JSON.stringify(v)])))
      const first = this.state.meta(`seen:${name}`) === null
      this.state.setMeta(`seen:${name}`, '1')
      if (first) continue
      const { changes, more } = diffTrees(prev, next, this.opts.cap)
      if (changes.length > 0) events.push({ type: 'host-file', payload: { root: root.name, changes, more, capped: scan.capped } })
    }
    return events
  }
}
