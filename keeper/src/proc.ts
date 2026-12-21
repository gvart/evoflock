import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Now } from './clock.ts'
import type { HostEvent } from './sensors.ts'
import type { SensorState } from './sensor-state.ts'

export type Proc = { key: string; pid: number; ppid: number; uid: number; user: string; startedAt: number; comm: string; argv: string[]; unit: string | null }
type Root = { proc: string; passwd: string }
type Stored = Proc & { reported: boolean; quiet?: true }

const MIN_AGE_MS = 60_000
const MS_PER_TICK = 10 // CLK_TCK 100
const MAX_ARGV = 20
const MAX_ARG_CHARS = 200

const read = (path: string): string => readFileSync(path, 'utf8')

/** The last path segment of a cgroup line that ends in .service or .scope. */
export function unitOf(cgroupLine: string): string | null {
  const segs = cgroupLine.split('/')
  for (let i = segs.length - 1; i >= 0; i--) if (/\.(service|scope)$/.test(segs[i])) return segs[i]
  return null
}

/** `session-12.scope` -> `session-N.scope`: digits and long hex runs become N. */
const unitClass = (unit: string | null): string =>
  unit === null ? 'none' : unit.replace(/[0-9a-f]{8,}/g, 'N').replace(/\d+/g, 'N')

function passwdNames(path: string): Map<number, string> {
  const out = new Map<number, string>()
  try {
    for (const l of read(path).split('\n')) {
      const f = l.split(':')
      const uid = Number(f[2])
      if (f[0] && f[2] !== undefined && Number.isInteger(uid) && !out.has(uid)) out.set(uid, f[0])
    }
  } catch { /* unreadable passwd: users show as their uid */ }
  return out
}

function readOne(root: Root, pid: number, btime: number, names: Map<number, string>): Proc | null {
  try {
    const dir = join(root.proc, String(pid))
    const stat = read(join(dir, 'stat'))
    const close = stat.lastIndexOf(')')
    const comm = stat.slice(stat.indexOf('(') + 1, close)
    const f = stat.slice(close + 2).split(' ') // f[0] is field 3 (state)
    const ppid = Number(f[1])
    const ticks = Number(f[19])
    const argv = read(join(dir, 'cmdline')).split('\0').filter((a, i, all) => a !== '' || i < all.length - 1)
    if (pid === 2 || ppid === 2 || argv.length === 0 || !Number.isFinite(ticks)) return null // kernel thread or zombie
    const uid = Number(/^Uid:\s+(\d+)/m.exec(read(join(dir, 'status')))?.[1])
    if (!Number.isInteger(uid)) return null
    let unit: string | null = null
    for (const l of read(join(dir, 'cgroup')).split('\n')) { unit = unitOf(l); if (unit) break }
    const startedAt = btime * 1000 + ticks * MS_PER_TICK
    return {
      key: `${pid}-${startedAt}`, pid, ppid, uid, user: names.get(uid) ?? String(uid), startedAt, comm,
      argv: argv.slice(0, MAX_ARGV).map((a) => a.slice(0, MAX_ARG_CHARS)), unit,
    }
  } catch { return null } // the process exited while being read
}

export function readProcs(root: Root): { bootId: string; procs: Proc[] } {
  const bootId = read(join(root.proc, 'sys/kernel/random/boot_id')).trim()
  const btime = Number(/^btime\s+(\d+)/m.exec(read(join(root.proc, 'stat')))?.[1])
  const names = passwdNames(root.passwd)
  const procs = readdirSync(root.proc).filter((n) => /^\d+$/.test(n))
    .flatMap((n) => readOne(root, Number(n), btime, names) ?? [])
    // keeper's own processes are not the host's news
    .filter((p) => !(p.unit ?? '').startsWith('keeper-'))
  return { bootId, procs }
}

const isSystemUid = (uid: number) => uid < 1000 && uid !== 0

export class ProcessSensor {
  private readonly state: SensorState
  private readonly root: Root
  private readonly now: Now
  constructor(state: SensorState, root: Root, now: Now) { this.state = state; this.root = root; this.now = now }

  sample(): HostEvent[] {
    const { bootId, procs } = readProcs(this.root)
    const now = this.now()
    const previousBoot = this.state.meta('bootId')
    const events: HostEvent[] = []
    const next = new Map<string, string>()
    const qualifies = (p: Proc) => now - p.startedAt >= MIN_AGE_MS

    if (previousBoot === null) {
      // first run: remember everything silently, then say what normal looks like
      for (const p of procs) next.set(p.key, JSON.stringify({ ...p, reported: qualifies(p) } satisfies Stored))
      const mine = procs.filter((p) => p.user === 'creature' && qualifies(p)).map((p) => `${p.user} ${p.comm} ${unitClass(p.unit)}`)
      const processes = [...new Set(mine)].sort()
      events.push({ type: 'host-baseline', payload: { processes, counts: { processes: processes.length } } })
    } else {
      const boot = previousBoot !== bootId
      if (boot) events.push({ type: 'host-boot', payload: { bootId, previous: previousBoot } })
      const old = boot ? new Map<string, string>() : this.state.get('procs')
      const start = (p: Proc, b: boolean): HostEvent => ({ type: 'host-process', payload: { action: 'start', ...fields(p), boot: b } })
      for (const p of procs) {
        const prev = old.get(p.key)
        if (prev === undefined) {
          let s: Stored = { ...p, reported: false }
          if (boot && qualifies(p)) {
            if (isSystemUid(p.uid)) s = { ...s, quiet: true }
            else { s = { ...s, reported: true }; events.push(start(p, true)) }
          }
          next.set(p.key, JSON.stringify(s))
          continue
        }
        const s = JSON.parse(prev) as Stored
        if (!s.reported && !s.quiet && qualifies(p)) { s.reported = true; events.push(start(p, false)) }
        next.set(p.key, JSON.stringify(s))
      }
      for (const [key, v] of old) {
        const s = JSON.parse(v) as Stored
        if (!next.has(key) && s.reported) events.push({ type: 'host-process', payload: { action: 'end', ...fields(s), boot: false } })
      }
    }
    this.state.replace('procs', next)
    this.state.setMeta('bootId', bootId)
    return events
  }
}

const fields = (p: Proc) => ({
  key: p.key, pid: p.pid, ppid: p.ppid, uid: p.uid, user: p.user, startedAt: p.startedAt, comm: p.comm, argv: p.argv, unit: p.unit,
})
