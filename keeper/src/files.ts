import { lstatSync, opendirSync, readlinkSync, type Stats } from 'node:fs'
import { join } from 'node:path'
import type { HostEvent } from './sensors.ts'
import type { SensorState } from './sensor-state.ts'

export type Summary = { count: number; maxMtimeMs: number }
export type Entry = {
  type: 'f' | 'd' | 'l' | 'p' | 'c' | 's' | 'b'; size: number; mtimeMs: number; ctimeMs: number; mode: number; uid: number; gid: number
  target?: string
  /** An excluded directory (or a .git) is not entered; this is a bounded look at what is directly inside it. */
  summary?: Summary
  /** The directory has more names than the limit, so it was not entered. The value is the limit. */
  overfull?: number
}
export type Root = { name: 'home' | 'engine' | 'etc'; path: string; skip: string[] }
export type FileChange = { path: string; change: 'removed' | 'added' | 'changed'; entry: Entry | null; before: Entry | null }
type Dirish = { readSync(): { name: string } | null; closeSync(): void }
type Fs = { lstatSync: typeof lstatSync; opendirSync: (path: string) => Dirish; readlinkSync: typeof readlinkSync }
type Report = (name: string, err: unknown) => void
type Opts = { maxEntries?: number; maxDepth?: number; maxNames?: number; fs?: Fs }

const MAX_ENTRIES = 20_000
const MAX_DEPTH = 12
const MAX_NAMES = 5000
const SUMMARY_STATS = 50
const SUMMARY_BUDGET = 20_000
const CHANGE_CAP = 200
const BLIND_CAP = 50
const REPORT_CAP = 10
const GIT_KEPT = new Set(['HEAD', 'config', 'hooks'])
const CLAUDE_NOISE = new Set(['projects', 'shell-snapshots', 'todos', 'statsig', 'debug'])

export type Scan = {
  entries: Map<string, Entry>
  /** Top-level names whose subtree was cut by its share of the cap ('.' when the root had more names than the cap). */
  capped: string[]
  /** Everything whose inside was not seen: excluded, overfull, too deep, .git internals, unreadable. */
  blind: string[]
  /** Directories (or '' for the root) that could not be read, with the error. Their old entries must be kept. */
  unreadable: { path: string; error: unknown }[]
  /** For each cut top-level subtree, the last path recorded in it (scan order). */
  partial: Map<string, string | null>
  /** Directories not entered because they have too many names: what was known under them stays. */
  overfull: Set<string>
  /** The scan-wide limit on summary lstats ran out, so some summaries have maxMtimeMs -1. */
  summaryBudgetSpent: boolean
  /** The last top-level name scanned when the root itself was cut. */
  rootLast: string | undefined
}

const typeOf = (st: Stats): Entry['type'] =>
  st.isSymbolicLink() ? 'l' : st.isDirectory() ? 'd' : st.isFIFO() ? 'p' : st.isCharacterDevice() ? 'c' : st.isSocket() ? 's' : st.isBlockDevice() ? 'b' : 'f'

type Sub = { summaryUsed: number; entries: Map<string, Entry>; truncated: boolean; last: string | null; blind: string[]; unreadable: Scan['unreadable'] }

/** lstat, opendir and readlink only: nothing is opened for content and no symlink is followed. Names are read up to a limit
 *  and sorted, so a cut scan is stable. The cap is split evenly between the top-level names (what one leaves unused goes to the
 *  ones that ran out), so a huge directory cannot starve the others. */
export function scanTree(root: Root, opts: Opts = {}): Scan {
  const maxEntries = opts.maxEntries ?? MAX_ENTRIES
  const maxDepth = opts.maxDepth ?? MAX_DEPTH
  const maxNames = opts.maxNames ?? MAX_NAMES
  const fs: Fs = opts.fs ?? { lstatSync, opendirSync, readlinkSync }
  const skip = new Set(root.skip)
  const scan: Scan = { entries: new Map(), capped: [], blind: [], unreadable: [], partial: new Map(), overfull: new Set(), summaryBudgetSpent: false, rootLast: undefined }

  const names = (abs: string): { names: string[]; over: boolean } => {
    const dir = fs.opendirSync(abs)
    const out: string[] = []
    try {
      for (let e = dir.readSync(); e !== null && out.length <= maxNames; e = dir.readSync()) out.push(e.name)
    } finally { dir.closeSync() }
    const over = out.length > maxNames
    return { names: (over ? out.slice(0, maxNames) : out).sort(), over }
  }

  const excluded = (rel: string, name: string): boolean => {
    if (root.name === 'home') return (!rel.includes('/') && (name === 'node_modules' || name === '.cache' || name === '.npm')) || (rel.startsWith('.claude/') && !rel.slice(8).includes('/') && CLAUDE_NOISE.has(name))
    if (root.name === 'engine') return rel === 'node_modules'
    return false
  }

  let summaryLeft = SUMMARY_BUDGET
  let used = 0
  const summarize = (abs: string): Summary => {
    const { names: ns } = names(abs)
    const take = ns.slice(0, SUMMARY_STATS)
    if (take.length > summaryLeft) { scan.summaryBudgetSpent = true; return { count: ns.length, maxMtimeMs: -1 } }
    summaryLeft -= take.length; used += take.length
    let maxMtimeMs = 0
    for (const n of take) {
      try { maxMtimeMs = Math.max(maxMtimeMs, fs.lstatSync(join(abs, n)).mtimeMs) } catch { /* gone since the listing */ }
    }
    return { count: ns.length, maxMtimeMs }
  }

  const subtree = (top: string, budget: number): Sub => {
    used = 0
    const sub: Sub = { summaryUsed: 0, entries: new Map(), truncated: false, last: null, blind: [], unreadable: [] }
    // returns false once the budget ran out
    const visit = (rel: string, name: string, depth: number, filter: Set<string> | null): boolean => {
      if (filter !== null && !filter.has(name)) return true
      const abs = join(root.path, rel)
      if (skip.has(abs)) return true
      let entry: Entry
      try {
        const st = fs.lstatSync(abs)
        entry = { type: typeOf(st), size: st.size, mtimeMs: st.mtimeMs, ctimeMs: st.ctimeMs, mode: st.mode & 0o7777, uid: st.uid, gid: st.gid }
        if (entry.type === 'l') entry.target = String(fs.readlinkSync(abs))
      } catch (error) { sub.unreadable.push({ path: rel, error }); return true }
      if (sub.entries.size >= budget) { sub.truncated = true; return false }
      sub.entries.set(rel, entry)
      sub.last = rel
      if (entry.type !== 'd') return true
      const isGit = name === '.git' && root.name !== 'etc'
      const cut = depth >= maxDepth || excluded(rel, name)
      if (cut || isGit) {
        sub.blind.push(rel)
        try { entry.summary = summarize(abs) } catch (error) { sub.unreadable.push({ path: rel, error }) }
        if (cut) return true
      }
      let listing: { names: string[]; over: boolean }
      try { listing = names(abs) } catch (error) { sub.unreadable.push({ path: rel, error }); sub.blind.push(rel); return true }
      if (listing.over) { entry.overfull = maxNames; scan.overfull.add(rel); sub.blind.push(rel); return true }
      for (const n of listing.names) if (!visit(`${rel}/${n}`, n, depth + 1, isGit ? GIT_KEPT : null)) return false
      return true
    }
    visit(top, top, 1, null)
    sub.summaryUsed = used
    return sub
  }

  let tops: string[]
  try {
    const l = names(root.path)
    tops = l.names
    // too many names to list stably: see nothing, keep everything known, and say so
    if (l.over) { tops = []; scan.rootLast = ''; scan.capped.push('.'); scan.blind.push('.') }
  } catch (error) { scan.unreadable.push({ path: '', error }); return scan }
  tops = tops.filter((n) => !skip.has(join(root.path, n)))
  if (tops.length > maxEntries) { tops = tops.slice(0, maxEntries); scan.rootLast = tops[tops.length - 1]; scan.capped.push('.') }
  const subs = new Map<string, Sub>()
  if (tops.length > 0) {
    const share = Math.max(1, Math.floor(maxEntries / tops.length))
    let spare = 0
    for (const t of tops) { const s = subtree(t, share); subs.set(t, s); if (!s.truncated) spare += share - s.entries.size }
    const cut = tops.filter((t) => subs.get(t)!.truncated)
    if (cut.length > 0 && spare > 0) {
      for (const t of cut) {
        const old = subs.get(t)!
        summaryLeft += old.summaryUsed // the rescan redoes the summaries, so give back what the first pass spent
        for (const k of old.entries.keys()) scan.overfull.delete(k)
        subs.set(t, subtree(t, share + Math.floor(spare / cut.length)))
      }
    }
  }
  for (const [t, s] of subs) {
    for (const [k, v] of s.entries) scan.entries.set(k, v)
    scan.blind.push(...s.blind)
    scan.unreadable.push(...s.unreadable)
    if (s.truncated) { scan.partial.set(t, s.last); scan.capped.push(t) }
  }
  scan.blind.sort()
  scan.capped.sort()
  return scan
}

const same = (a: Entry, b: Entry): boolean =>
  a.type === b.type && a.size === b.size && a.mtimeMs === b.mtimeMs && a.ctimeMs === b.ctimeMs && a.mode === b.mode && a.uid === b.uid && a.gid === b.gid &&
  a.target === b.target && a.overfull === b.overfull && a.summary?.count === b.summary?.count && a.summary?.maxMtimeMs === b.summary?.maxMtimeMs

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

/** True when the path, or any directory above it, is in `dirs`. */
const under = (path: string, dirs: Set<string>): boolean => {
  if (dirs.size === 0) return false
  for (let i = path.indexOf('/'); ; i = path.indexOf('/', i + 1)) {
    if (dirs.has(i < 0 ? path : path.slice(0, i))) return true
    if (i < 0) return false
  }
}

export class FileSensor {
  private readonly state: SensorState
  private readonly roots: Root[]
  private readonly report: Report
  private readonly opts: Opts & { cap?: number }
  constructor(state: SensorState, roots: Root[], report: Report, opts: Opts & { cap?: number } = {}) {
    this.state = state; this.roots = roots; this.report = report; this.opts = opts
  }

  sample(): HostEvent[] {
    const events: HostEvent[] = []
    for (const root of this.roots) {
      const name = `files:${root.name}`
      const scan = scanTree(root, this.opts)
      for (const u of scan.unreadable.slice(0, REPORT_CAP)) this.report(u.path === '' ? name : `${name}:${u.path}`, u.error)
      if (scan.unreadable.some((u) => u.path === '')) continue // the root itself is unreadable: nothing is known, nothing changes
      const raw = this.state.get(name)
      const prev = new Map<string, Entry>()
      for (const [k, v] of raw) prev.set(k, JSON.parse(v) as Entry)
      const unreadable = new Set([...scan.unreadable.map((u) => u.path), ...scan.overfull])
      // what was not looked at keeps its old entry: under an unreadable directory, or past a cut subtree's last path
      const unscanned = (path: string): boolean => {
        const top = path.split('/', 1)[0]
        if (scan.rootLast !== undefined && top > scan.rootLast) return true
        const last = scan.partial.get(top)
        return last !== undefined && (last === null || after(path, last))
      }
      const next = new Map(scan.entries)
      for (const [path, entry] of prev) if (!next.has(path) && (under(path, unreadable) || unscanned(path))) next.set(path, entry)
      this.state.replace(name, new Map([...next].map(([k, v]) => [k, JSON.stringify(v)])), raw)
      const first = this.state.meta(`seen:${name}`) === null
      this.state.setMeta(`seen:${name}`, '1')
      const blind = [...new Set([...scan.blind, ...scan.unreadable.map((u) => u.path)])].sort().slice(0, BLIND_CAP)
      const capKey = JSON.stringify(scan.capped); const blindKey = JSON.stringify(blind)
      const stateChanged = this.state.meta(`capped:${name}`) !== capKey || this.state.meta(`blind:${name}`) !== blindKey
      this.state.setMeta(`capped:${name}`, capKey); this.state.setMeta(`blind:${name}`, blindKey)
      if (first) continue
      const { changes, more } = diffTrees(prev, next, this.opts.cap)
      if (changes.length > 0 || stateChanged) events.push({ type: 'host-file', payload: { root: root.name, changes, more, capped: scan.capped, blind, ...(scan.summaryBudgetSpent ? { summaryBudgetSpent: true } : {}) } })
    }
    return events
  }
}
