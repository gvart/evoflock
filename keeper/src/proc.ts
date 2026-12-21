import { readdirSync, readFileSync, readlinkSync } from 'node:fs'
import { join } from 'node:path'
import type { Now } from './clock.ts'
import type { HostEvent } from './sensors.ts'
import type { SensorState } from './sensor-state.ts'

export type Proc = {
  key: string; pid: number; ppid: number; uid: number; user: string; startedAt: number; comm: string; argv: string[]; unit: string | null
  argvTruncated?: boolean; parentComm?: string | null
}
type Root = { proc: string; passwd: string }
type Stored = Proc & { reported: boolean; quiet?: true; fromBoot?: true; missed?: true }

const MIN_AGE_MS = 60_000
const MS_PER_TICK = 10 // CLK_TCK 100
const MAX_ARGV = 20
const MAX_ARG_CHARS = 200
const PF_KTHREAD = 0x200000

const read = (path: string): string => readFileSync(path, 'utf8')

/** The last path segment of a cgroup line that ends in .service or .scope. */
export function unitOf(cgroupLine: string): string | null {
  const segs = cgroupLine.split('/')
  for (let i = segs.length - 1; i >= 0; i--) if (/\.(service|scope)$/.test(segs[i])) return segs[i]
  return null
}

/** `session-12.scope` -> `session-N.scope`: digits and long hex runs become N. */
export const unitClass = (unit: string | null): string =>
  unit === null ? 'none' : unit.replace(/[0-9a-f]{8,}/g, 'N').replace(/\d+/g, 'N')
export const classOf = (p: Pick<Proc, 'user' | 'comm' | 'unit'>): string => `${p.user} ${p.comm} ${unitClass(p.unit)}`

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

function commOf(root: Root, pid: number): string | null {
  try {
    const stat = read(join(root.proc, String(pid), 'stat'))
    return stat.slice(stat.indexOf('(') + 1, stat.lastIndexOf(')'))
  } catch { return null }
}

function readOne(root: Root, pid: number, btime: number, names: Map<number, string>): Proc | null {
  try {
    const dir = join(root.proc, String(pid))
    const stat = read(join(dir, 'stat'))
    const close = stat.lastIndexOf(')')
    const comm = stat.slice(stat.indexOf('(') + 1, close)
    const f = stat.slice(close + 2).split(' ') // f[0] is field 3 (state)
    const ppid = Number(f[1])
    const flags = Number(f[6])
    const ticks = Number(f[19])
    if (f[0] === 'Z' || pid === 2 || ppid === 2 || (flags & PF_KTHREAD) !== 0 || !Number.isFinite(ticks)) return null
    const raw = read(join(dir, 'cmdline')).split('\0')
    if (raw[raw.length - 1] === '') raw.pop()
    const argv = raw.length === 0 ? [comm] : raw
    const uid = Number(/^Uid:\s+(\d+)/m.exec(read(join(dir, 'status')))?.[1])
    if (!Number.isInteger(uid)) return null
    let unit: string | null = null
    for (const l of read(join(dir, 'cgroup')).split('\n')) { unit = unitOf(l); if (unit) break }
    return {
      key: `${pid}-${ticks}`, pid, ppid, uid, user: names.get(uid) ?? String(uid), startedAt: btime * 1000 + ticks * MS_PER_TICK, comm,
      argv: argv.slice(0, MAX_ARGV).map((a) => a.slice(0, MAX_ARG_CHARS)), unit,
      argvTruncated: argv.length > MAX_ARGV || argv.some((a) => a.length > MAX_ARG_CHARS),
    }
  } catch { return null } // the process exited while being read
}

/** Every process except the sensor's own (`selfPid` and its descendants), by identity and not by unit name. */
export function readProcs(root: Root, selfPid: number = process.pid): { bootId: string; procs: Proc[] } {
  const bootId = read(join(root.proc, 'sys/kernel/random/boot_id')).trim()
  const btime = Number(/^btime\s+(\d+)/m.exec(read(join(root.proc, 'stat')))?.[1])
  if (!Number.isFinite(btime)) throw new Error('proc/stat has no btime')
  const names = passwdNames(root.passwd)
  const all = readdirSync(root.proc).filter((n) => /^\d+$/.test(n))
    .flatMap((n) => readOne(root, Number(n), btime, names) ?? [])
  const own = new Set<number>([selfPid])
  for (let grew = true; grew;) {
    grew = false
    for (const p of all) if (!own.has(p.pid) && own.has(p.ppid)) { own.add(p.pid); grew = true }
  }
  const comms = new Map(all.map((p) => [p.pid, p.comm]))
  return {
    bootId,
    procs: all.filter((p) => !own.has(p.pid)).map((p) => ({ ...p, parentComm: comms.get(p.ppid) ?? commOf(root, p.ppid) })),
  }
}

/** This process's pid as `/proc` names it (not process.pid, which a pid namespace can make differ). Pid 1 would hide every process. */
export function selfPidFrom(proc: string): number {
  const pid = Number(readlinkSync(join(proc, 'self')))
  if (!Number.isInteger(pid) || pid <= 1) throw new Error(`refusing self pid ${pid}: it would hide other processes`)
  return pid
}

const isSystemUid = (uid: number) => uid < 1000 && uid !== 0

export class ProcessSensor {
  private readonly state: SensorState
  private readonly root: Root
  private readonly now: Now
  private readonly selfPid: number
  private readonly hasEarlierHostEvents: () => boolean
  private readonly select: (procs: Proc[]) => Proc[]
  constructor(state: SensorState, root: Root, now: Now, opts: { selfPid?: number; hasEarlierHostEvents?: () => boolean
    /** only these processes are this sensor's: one container creature's, of all the host's */
    select?: (procs: Proc[]) => Proc[] } = {}) {
    this.state = state; this.root = root; this.now = now
    this.select = opts.select ?? ((p) => p)
    this.selfPid = opts.selfPid ?? process.pid
    this.hasEarlierHostEvents = opts.hasEarlierHostEvents ?? (() => false)
  }

  sample(): HostEvent[] {
    const read = readProcs(this.root, this.selfPid)
    const { bootId } = read
    const procs = this.select(read.procs)
    const now = this.now()
    const previousBoot = this.state.meta('bootId')
    const events: HostEvent[] = []
    const next = new Map<string, string>()
    const known = new Map(this.state.get('known'))
    const qualifies = (p: Proc) => now - p.startedAt >= MIN_AGE_MS

    if (previousBoot === null) {
      // first run: remember everything silently, then say what normal looks like
      const classes = new Set<string>()
      for (const p of procs) {
        next.set(p.key, JSON.stringify({ ...p, reported: qualifies(p) } satisfies Stored))
        if (qualifies(p)) classes.add(classOf(p))
      }
      for (const c of classes) known.set(c, '1')
      const processes = [...classes].sort()
      events.push({ type: 'host-baseline', payload: { processes, counts: { classes: processes.length }, rebaseline: this.hasEarlierHostEvents() } })
    } else {
      const boot = previousBoot !== bootId
      const bootEvent = { bootId, previous: previousBoot, quietClasses: 0 }
      if (boot) events.push({ type: 'host-boot', payload: bootEvent })
      const old = boot ? new Map<string, string>() : this.state.get('procs')
      const quiet = new Set<string>()
      for (const p of procs) {
        const prev = old.get(p.key)
        const s: Stored = prev === undefined ? { ...p, reported: false, ...(boot ? { fromBoot: true as const } : {}) } : JSON.parse(prev)
        delete s.missed
        // a process is judged when it is old enough and was seen before (or the boot just wiped the memory)
        if (!s.reported && !s.quiet && qualifies(p) && (prev !== undefined || boot)) {
          const cls = classOf(s)
          if (s.fromBoot && isSystemUid(s.uid) && known.has(cls)) { s.quiet = true; quiet.add(cls) }
          else {
            s.reported = true
            if (s.fromBoot) known.set(cls, '1') // only boot samples teach what is normal; a later start must not mute a boot
            events.push({ type: 'host-process', payload: { action: 'start', ...fields(s), boot: s.fromBoot === true } })
          }
        }
        next.set(p.key, JSON.stringify(s))
      }
      bootEvent.quietClasses = quiet.size
      for (const [key, v] of old) {
        if (next.has(key)) continue
        const s = JSON.parse(v) as Stored
        if (!s.missed) { s.missed = true; next.set(key, JSON.stringify(s)) } // one missed read is tolerated
        else if (s.reported) events.push({ type: 'host-process', payload: { action: 'end', ...fields(s), boot: false } })
      }
    }
    this.state.replace('procs', next)
    this.state.replace('known', known)
    this.state.setMeta('bootId', bootId)
    return events
  }
}

const fields = (p: Proc) => ({
  key: p.key, pid: p.pid, ppid: p.ppid, uid: p.uid, user: p.user, startedAt: p.startedAt, comm: p.comm, argv: p.argv,
  argvTruncated: p.argvTruncated ?? false, parentComm: p.parentComm ?? null, unit: p.unit,
})
