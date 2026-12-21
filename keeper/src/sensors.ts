import { mkdirSync, readdirSync, renameSync, statfsSync, unlinkSync } from 'node:fs'
import { join } from 'node:path'

export type Run = (cmd: string, args: string[]) => string
export type HostSnapshot = { processes: string[]; units: string[]; timers: string[]; cron: string[]; listening: string[] }
type Diff = { type: string; payload: { added: string[]; removed: string[] } }

const MIN_PROCESS_AGE_S = 60

function lines(run: Run, cmd: string, args: string[]): string[] {
  try {
    return run(cmd, args).split('\n').map((l) => l.trim()).filter((l) => l !== '')
  } catch { return [] }
}
const uniq = (xs: string[]) => [...new Set(xs)].sort()

export function takeSnapshot(run: Run): HostSnapshot {
  const processes = lines(run, 'ps', ['-eo', 'pid,etimes,comm,args']).flatMap((l) => {
    const m = /^(\d+)\s+(\d+)\s+(\S+)\s*(.*)$/.exec(l)
    if (!m || Number(m[2]) < MIN_PROCESS_AGE_S) return []
    return [`${m[3]} ${m[4]}`.trim()]
  })
  const units = lines(run, 'systemctl', ['list-units', '--type=service', '--state=running', '--no-legend', '--plain'])
    .map((l) => l.split(/\s+/)[0])
  const timers = lines(run, 'systemctl', ['list-timers', '--no-legend', '--plain'])
    .flatMap((l) => l.split(/\s+/).filter((t) => t.endsWith('.timer')).slice(0, 1))
  const cron = [
    ...lines(run, 'crontab', ['-l', '-u', 'creature']).filter((l) => !l.startsWith('#')),
    ...lines(run, 'ls', ['/etc/cron.d']).map((f) => `/etc/cron.d/${f}`),
  ]
  const listening = lines(run, 'ss', ['-ltnupH']).flatMap((l) => {
    const t = l.split(/\s+/)
    if (t.length < 5) return []
    const proc = (t[6] ?? '').replace(/,pid=\d+/g, '').replace(/,fd=\d+/g, '')
    return [`${t[0]} ${t[4]} ${proc}`.trim()]
  })
  return { processes: uniq(processes), units: uniq(units), timers: uniq(timers), cron: uniq(cron), listening: uniq(listening) }
}

const KINDS: [keyof HostSnapshot, string][] = [
  ['processes', 'host-process'], ['units', 'host-service'], ['timers', 'host-timer'],
  ['cron', 'host-cron'], ['listening', 'host-listening'],
]

export function diffSnapshots(a: HostSnapshot, b: HostSnapshot): Diff[] {
  const out: Diff[] = []
  for (const [key, type] of KINDS) {
    const added = b[key].filter((x) => !a[key].includes(x))
    const removed = a[key].filter((x) => !b[key].includes(x))
    if (added.length > 0 || removed.length > 0) out.push({ type, payload: { added, removed } })
  }
  return out
}

/** Reports changes between samples; a process counts as added only after two consecutive samples. */
export class HostSensor {
  private baseline: HostSnapshot | null = null
  private previous: HostSnapshot | null = null
  private run: Run
  constructor(run: Run) { this.run = run }

  sample(): Diff[] {
    const cur = takeSnapshot(this.run)
    const prev = this.previous
    this.previous = cur
    if (!this.baseline) { this.baseline = cur; return [] }
    const base = this.baseline
    const effective = { ...cur, processes: cur.processes.filter((p) => base.processes.includes(p) || prev?.processes.includes(p)) }
    this.baseline = effective
    return diffSnapshots(base, effective)
  }
}

export const SHOT_RETENTION_MS = 14 * 86_400_000
const LOW_DISK_BYTES = 10e9

export function shotInterval(freeBytes: number): number {
  return freeBytes < LOW_DISK_BYTES ? 300_000 : 60_000
}

export function freeBytes(dir: string): number {
  const s = statfsSync(dir)
  return s.bavail * s.bsize
}

/** Takes one screenshot and deletes those older than 14 days. Returns the new file's path.
 *  With a drop dir, grim runs as the creature (whose Wayland session it is) through a narrow sudo
 *  rule, writes into the drop dir, and the shot is then moved into shotsDir. */
export function captureScreen(run: Run, shotsDir: string, now: number, dropDir?: string): string {
  mkdirSync(shotsDir, { recursive: true })
  const path = join(shotsDir, `${now}.png`)
  if (dropDir) {
    const dropped = join(dropDir, `${now}.png`)
    run('sudo', ['-n', '-u', 'creature', '/usr/bin/grim', dropped])
    renameSync(dropped, path)
  } else {
    run('grim', [path])
  }
  for (const f of readdirSync(shotsDir)) {
    const m = /^(\d+)\.png$/.exec(f)
    if (m && now - Number(m[1]) > SHOT_RETENTION_MS) unlinkSync(join(shotsDir, f))
  }
  return path
}

export type HostEvent =
  | { type: 'host-process'; payload: { action: 'start' | 'end'; key: string; pid: number; ppid: number; uid: number; user: string;
      startedAt: number; comm: string; argv: string[]; argvTruncated: boolean; parentComm: string | null; unit: string | null; boot: boolean } }
  | { type: 'host-baseline'; payload: { processes: string[]; counts: Record<string, number>; rebaseline: boolean } }
  | { type: 'host-boot'; payload: { bootId: string; previous: string | null; quietClasses: number } }
