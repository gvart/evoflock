import { closeSync, constants, fstatSync, mkdirSync, openSync, readdirSync, readFileSync, readSync, renameSync, statSync, statfsSync, unlinkSync, type Dirent } from 'node:fs'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import type { Now } from './clock.ts'
import type { SensorState } from './sensor-state.ts'
import type { FileChange } from './files.ts'

export type Run = (cmd: string, args: string[]) => string
export type Paths = { cronSpool: string; etc: string; creatureHome: string; cgroup: string; creatureUid: number }
type Report = (name: string, err: unknown) => void

/** A source whose whole state is a set of strings: it reports what was added and removed since the last good read.
 *  A read that throws changes nothing, so a flaky command cannot make units look stopped and then started again. */
export class SetSensor {
  private readonly state: SensorState
  readonly name: string
  private readonly read: () => string[]
  private readonly toEvents: (added: string[], removed: string[]) => HostEvent[]
  private readonly report: Report
  constructor(state: SensorState, name: string, read: () => string[], toEvents: (added: string[], removed: string[]) => HostEvent[], report: Report) {
    this.state = state; this.name = name; this.read = read; this.toEvents = toEvents; this.report = report
  }

  /** How many items were in the last good read. */
  count(): number { return this.state.get(this.name).size }

  sample(): HostEvent[] {
    let cur: Set<string>
    try { cur = new Set(this.read()) } catch (err) { this.report(this.name, err); return [] }
    const prev = this.state.get(this.name)
    const first = this.state.meta(`seen:${this.name}`) === null
    this.state.replace(this.name, new Map([...cur].map((k) => [k, '1'])))
    this.state.setMeta(`seen:${this.name}`, '1')
    if (first) return []
    const added = [...cur].filter((k) => !prev.has(k)).sort()
    const removed = [...prev.keys()].filter((k) => !cur.has(k)).sort()
    return added.length === 0 && removed.length === 0 ? [] : this.toEvents(added, removed)
  }
}

const CONN_PRUNE_MS = 24 * 3_600_000
const CONN_REFRESH_MS = 3_600_000

/** Ports opened and closed, from keys `proto local uid:N`. */
export function portEvents(added: string[], removed: string[]): HostEvent[] {
  const ev = (action: 'opened' | 'closed') => (k: string): HostEvent => {
    const [proto, local, uid] = k.split(' ')
    return { type: 'host-port', payload: { action, proto: proto === 'udp' ? 'udp' : 'tcp', local, port: splitAddr(local).port, uid: uid === 'uid:none' ? null : Number(uid.slice(4)) } }
  }
  return [...added.map(ev('opened')), ...removed.map(ev('closed'))]
}

/** Outbound connections: one event per (uid, remote, port) the first time it is seen in 24 h. */
export class ConnSensor {
  readonly name = 'conns'
  private readonly state: SensorState
  private readonly read: () => string[]
  private readonly report: Report
  private readonly now: Now
  constructor(state: SensorState, read: () => string[], report: Report, now: Now) {
    this.state = state; this.read = read; this.report = report; this.now = now
  }

  count(): number { return this.state.get(this.name).size }

  sample(): HostEvent[] {
    let cur: string[]
    try { cur = this.read() } catch (err) { this.report(this.name, err); return [] }
    const t = this.now()
    const prev = this.state.get(this.name)
    const first = this.state.meta('seen:conns') === null
    const next = new Map<string, string>()
    for (const [k, v] of prev) if (t - Number(v) <= CONN_PRUNE_MS) next.set(k, v)
    const added: string[] = []
    for (const k of new Set(cur)) {
      const old = next.get(k)
      if (old === undefined) { added.push(k); next.set(k, String(t)) }
      else if (t - Number(old) >= CONN_REFRESH_MS) next.set(k, String(t))
    }
    this.state.replace(this.name, next)
    this.state.setMeta('seen:conns', '1')
    if (first) return []
    return added.sort().map((k) => {
      const [uid, rest] = [k.slice(0, k.indexOf(' ')), k.slice(k.indexOf(' ') + 1)]
      const i = rest.lastIndexOf(':')
      return { type: 'host-conn', payload: { uid: uid === 'none' ? null : Number(uid), remote: rest.slice(0, i), port: Number(rest.slice(i + 1)) } }
    })
  }
}

// System units that are never worth an event. Matched by exact shape, never by a prefix the creature could pick
// (it is root: `keeper-` or `systemd-` in a name proves nothing). `run-uN.service` is skipped only when systemd
// says the unit is transient; our own units are exact names and are tracked by their ExecStart instead.
const TRANSIENT = [/^user@\d+\.service$/, /^user-runtime-dir@\d+\.service$/, /^session-\d+\.scope$/, /\.scope$/]
const RUN_UNIT = /^run-u\d+\.service$/
// Not keeper-agent: it is installed where it does not run, so a creature could start its own program behind that name.
export const OWN_UNITS: ReadonlySet<string> = new Set(['creature.service', ...['board', 'helper', 'recorder', 'relay', 'sensors', 'web'].map((n) => `keeper-${n}.service`)])
const MAX_CGROUP_DEPTH = 8
const MAX_SHOW = 65_536

const lines = (out: string): string[] => out.split('\n').map((l) => l.trim()).filter((l) => l !== '')

/** Directory entries; a missing directory is empty, anything else (permissions) is a failure. */
function entries(dir: string): Dirent[] {
  try { return readdirSync(dir, { withFileTypes: true }) } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return []
    throw err
  }
}

/** Follows symlinks, so a symlinked directory counts as a directory. */
const isDir = (path: string): boolean => { try { return statSync(path).isDirectory() } catch { return false } }
const isFile = (path: string): boolean => { try { return statSync(path).isFile() } catch { return false } }

/** Text of a regular file, or null for anything else. Opens non-blocking and checks the opened descriptor,
 *  so a FIFO swapped in after a stat cannot stall the read. Errors (ENOENT, EACCES) are thrown. */
export function readRegular(path: string, maxBytes?: number): string | null {
  const fd = openSync(path, constants.O_RDONLY | constants.O_NONBLOCK)
  try {
    const st = fstatSync(fd)
    if (!st.isFile()) return null
    if (maxBytes === undefined) return readFileSync(fd, 'utf8')
    // bounded: sized from fstat (one spare byte shows growth), never past maxBytes + 1, whatever the file does while being read
    let buf = Buffer.alloc(Math.min(st.size + 1, maxBytes + 1))
    let n = 0
    for (;;) {
      if (n === buf.length) {
        if (n > maxBytes) throw new Error(`${path} is larger than ${maxBytes} bytes`)
        const grown = Buffer.alloc(Math.min(buf.length * 2, maxBytes + 1)) // the file grew after fstat
        buf.copy(grown); buf = grown
      }
      const r = readSync(fd, buf, n, buf.length - n, null)
      if (r === 0) break
      n += r
    }
    return buf.toString('utf8', 0, n)
  } finally { closeSync(fd) }
}
function regularText(path: string): string | null {
  try { return readRegular(path) } catch { return null }
}

function walkServices(dir: string, depth: number): string[] {
  const out: string[] = []
  for (const e of entries(dir)) {
    if (!e.isDirectory()) continue
    if (e.name.endsWith('.service')) out.push(e.name)
    if (depth < MAX_CGROUP_DEPTH) out.push(...walkServices(join(dir, e.name), depth + 1))
  }
  return out
}

/** One property of a system unit; throws when systemctl fails. */
const show = (run: Run, prop: string, unit: string): string => run('systemctl', ['show', '-p', prop, '--value', unit]).trim()

function parseExec(out: string): string | null {
  const m = /argv\[\]=(.*?) ;/.exec(out) ?? /path=(.*?) ;/.exec(out)
  return m && m[1].trim() !== '' ? m[1].trim() : null
}

function systemExec(run: Run, unit: string): string | null {
  try {
    return unit.endsWith('.timer') ? show(run, 'Unit', unit) || null : parseExec(show(run, 'ExecStart', unit))
  } catch { return null }
}

function userExec(userDir: string, unit: string): string | null {
  const key = unit.endsWith('.timer') ? 'Unit' : 'ExecStart'
  const m = new RegExp(`^${key}=(.*)$`, 'm').exec(regularText(join(userDir, unit)) ?? '')
  return m && m[1].trim() !== '' ? m[1].trim() : null
}

const loopback = (ip: string): boolean => /^127\./.test(ip) || ip === '::1' || /^::ffff:127\./i.test(ip)
const splitAddr = (a: string): { host: string; port: number } => {
  const i = a.lastIndexOf(':')
  return { host: a.slice(0, i).replace(/^\[|\]$/g, '').replace(/%.*$/, ''), port: Number(a.slice(i + 1)) }
}
const uidOf = (line: string): string => /\buid:(\d+)/.exec(line)?.[1] ?? 'none'

function cronFiles(paths: Paths): { file: string; names: boolean }[] {
  const out: { file: string; names: boolean }[] = []
  const filesIn = (dir: string) => entries(dir).map((e) => join(dir, e.name)).filter(isFile).sort()
  for (const f of filesIn(paths.cronSpool)) out.push({ file: f, names: false })
  out.push({ file: join(paths.etc, 'crontab'), names: false })
  for (const f of filesIn(join(paths.etc, 'cron.d'))) out.push({ file: f, names: false })
  for (const d of ['hourly', 'daily', 'weekly', 'monthly']) out.push({ file: join(paths.etc, `cron.${d}`), names: true })
  return out
}

/** Keys are `file<TAB>line`. A file that cannot be read keeps its previous lines and is reported, so it neither
 *  blinds the other files nor looks like a mass deletion. */
function readCron(paths: Paths, prev: Map<string, string>, report: Report): string[] {
  const out: string[] = []
  for (const { file, names } of cronFiles(paths)) {
    try {
      if (names) {
        for (const e of entries(file)) out.push(`${file}\t${e.name}`)
        continue
      }
      let text: string | null
      try { text = readRegular(file) } catch (err) {
        if ((err as NodeJS.ErrnoException).code === 'ENOENT') continue
        throw err
      }
      for (const l of lines(text ?? '')) if (!l.startsWith('#')) out.push(`${file}\t${l}`)
    } catch (err) {
      report('cron', err)
      for (const k of prev.keys()) if (k.startsWith(`${file}\t`)) out.push(k)
    }
  }
  return out
}

export function hostSensors(state: SensorState, run: Run, paths: Paths, report: Report, now: Now): { sample(): HostEvent[]; counts(): Record<string, number> } {
  const portPids = new Map<string, number>()
  const userDir = join(paths.creatureHome, '.config/systemd/user')
  type Change = 'started' | 'stopped' | 'enabled' | 'disabled'
  const ev = (scope: 'system' | 'user', unit: string, change: Change, exec: string | null): HostEvent => ({ type: 'host-unit', payload: { scope, unit, change, exec } })
  const userEvents = (running: boolean) => (added: string[], removed: string[]): HostEvent[] => [
    ...added.map((u) => ev('user', u, running ? 'started' : 'enabled', userExec(userDir, u))),
    ...removed.map((u) => ev('user', u, running ? 'stopped' : 'disabled', null)),
  ]
  // System sources. Names come from whitespace-split command output, so they never contain whitespace; our own
  // units are stored under `own <unit> <exec>` (a key no real name can match). Their last-known exec lives in
  // meta across stops, and any appearance with a different exec is reported; plain start/stop/restart is not.
  const OWN = 'own '
  const systemSource = (name: string, args: string[], suffix: RegExp, running: boolean): SetSensor => {
    let pending: HostEvent[] = []
    return new SetSensor(state, name, () => {
      pending = []
      const found: { unit: string; exec: string }[] = []
      const keys = lines(run('systemctl', args)).map((l) => l.split(/\s+/)[0]).filter((u) => suffix.test(u)).flatMap((u) => {
        if (TRANSIENT.some((r) => r.test(u))) return []
        if (OWN_UNITS.has(u)) {
          const exec = parseExec(show(run, 'ExecStart', u)) ?? ''   // throws: the source keeps its state
          found.push({ unit: u, exec })
          return [`${OWN}${u} ${exec}`]
        }
        if (RUN_UNIT.test(u) && show(run, 'Transient', u) === 'yes') return []
        return [u]
      })
      for (const { unit, exec } of found) {
        const known = state.meta(`own-exec:${name}:${unit}`)
        if (known !== null && known !== exec) pending.push(ev('system', unit, running ? 'started' : 'enabled', exec || null))
        state.setMeta(`own-exec:${name}:${unit}`, exec)
      }
      return keys
    }, (added, removed) => [
      ...pending,
      ...added.filter((k) => !k.startsWith(OWN)).map((u) => ev('system', u, running ? 'started' : 'enabled', systemExec(run, u))),
      ...removed.filter((k) => !k.startsWith(OWN)).map((u) => ev('system', u, running ? 'stopped' : 'disabled', null)),
    ], report)
  }
  const userSlice = join(paths.cgroup, 'user.slice', `user-${paths.creatureUid}.slice`, `user@${paths.creatureUid}.service`)

  const sets: SetSensor[] = [
    systemSource('system-running', ['list-units', '--type=service', '--state=running', '--no-legend', '--plain'], /\.service$/, true),
    systemSource('system-enabled', ['list-unit-files', '--state=enabled', '--no-legend', '--plain'], /\.(service|timer)$/, false),
    // The creature is root and owns its user units: no exclusions, whatever they are called.
    new SetSensor(state, 'user-enabled', () => entries(userDir).filter((e) => e.name.endsWith('.wants') && isDir(join(userDir, e.name)))
      .flatMap((w) => entries(join(userDir, w.name)).map((e) => e.name)), userEvents(false), report),
    new SetSensor(state, 'user-running', () => walkServices(userSlice, 1), userEvents(true), report),
    new SetSensor(state, 'cron', () => readCron(paths, state.get('cron'), report), (added, removed) => {
      const byFile = new Map<string, { added: string[]; removed: string[] }>()
      const slot = (k: string) => {
        const i = k.indexOf('\t')
        const file = k.slice(0, i)
        if (!byFile.has(file)) byFile.set(file, { added: [], removed: [] })
        return { entry: byFile.get(file)!, line: k.slice(i + 1) }
      }
      for (const k of added) { const s = slot(k); s.entry.added.push(s.line) }
      for (const k of removed) { const s = slot(k); s.entry.removed.push(s.line) }
      return [...byFile].sort(([a], [b]) => (a < b ? -1 : 1)).map(([file, d]) => ({ type: 'host-cron', payload: { file, ...d } }))
    }, report),
    // the owner's pid goes with a port it opens (the engine's own face is routine), never into the key
    new SetSensor(state, 'ports', () => lines(run('ss', ['-ltnuHep'])).flatMap((l) => {
      const t = l.split(/\s+/)
      if (t.length < 5) return []
      const key = `${t[0]} ${t[4]} uid:${uidOf(l)}`
      const pid = /\bpid=(\d+)/.exec(l)?.[1]
      if (pid) portPids.set(key, Number(pid)); else portPids.delete(key)
      return [key]
    }), (added, removed) => portEvents(added, removed).map((e, i) => {
      const pid = i < added.length ? portPids.get(added[i]!) : undefined
      return pid === undefined ? e : { ...e, payload: { ...e.payload, pid } } as HostEvent
    }), report),
  ]
  const conns = new ConnSensor(state, () => lines(run('ss', ['-tnHe', 'state', 'established'])).flatMap((l) => {
    const t = l.split(/\s+/)
    if (t.length < 4) return []
    const peer = splitAddr(t[3])
    return loopback(peer.host) ? [] : [`${uidOf(l)} ${peer.host}:${peer.port}`]
  }), report, now)
  // systemd's own word on which process is each own unit's main process: the matcher exempts only those (and the keeper's trees)
  const ownUnits = {
    name: 'own-units',
    sample: (): HostEvent[] => {
      const units: Record<string, number> = {}
      const fingerprints: Record<string, string> = {}
      // root can inject code with no ExecStart change: a unit Environment=, a runtime drop-in, or the manager environment (LD_PRELOAD, PATH, NODE_OPTIONS…)
      const fp = (text: string) => createHash('sha256').update(text).digest('hex').slice(0, 16)
      let manager: string
      try { manager = fp(lines(run('systemctl', ['show-environment']).slice(0, MAX_SHOW)).sort().join('\n')) } catch { manager = '(unreadable)' }
      const out = run('systemctl', ['show', '-p', 'Id', '-p', 'MainPID', '-p', 'Environment', '-p', 'DropInPaths', ...OWN_UNITS]).slice(0, MAX_SHOW)
      for (const block of out.split(/\n\s*\n/)) {
        const id = /^Id=(.+)$/m.exec(block)?.[1]?.trim()
        if (id === undefined || !OWN_UNITS.has(id)) continue
        const pid = Number(/^MainPID=(\d+)$/m.exec(block)?.[1])
        if (Number.isInteger(pid) && pid > 0) units[id] = pid
        const prop = (k: string) => new RegExp(`^${k}=(.*)$`, 'm').exec(block)?.[1] ?? ''
        fingerprints[id] = fp([prop('Environment'), prop('DropInPaths')].join('\n'))
      }
      const snap = JSON.stringify({ units, fingerprints, manager })
      if (snap === (state.meta('own-units') ?? JSON.stringify({ units: {}, fingerprints: {}, manager: fp('') }))) return []
      state.setMeta('own-units', snap)
      return [{ type: 'host-own-units', payload: { units, fingerprints, manager } }]
    },
  }
  const all = [...sets, conns, ownUnits]
  return {
    sample: () => all.flatMap((s) => {
      try { return s.sample() } catch (err) { report(s.name, err); return [] }
    }),
    counts: () => Object.fromEntries([...sets, conns].map((s) => [s.name, s.count()])),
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
  pruneShots(shotsDir, now)
  return path
}

/** Deletes screenshots older than 14 days. A missing folder is nothing to prune. */
export function pruneShots(shotsDir: string, now: number): void {
  let names: string[]
  try { names = readdirSync(shotsDir) } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return
    throw err
  }
  for (const f of names) {
    const m = /^(\d+)\.png$/.exec(f)
    if (m && now - Number(m[1]) > SHOT_RETENTION_MS) unlinkSync(join(shotsDir, f))
  }
}

export type HostEvent =
  | { type: 'host-process'; payload: { action: 'start' | 'end'; key: string; pid: number; ppid: number; uid: number; user: string;
      startedAt: number; comm: string; argv: string[]; argvTruncated: boolean; parentComm: string | null; unit: string | null; boot: boolean } }
  | { type: 'host-unit'; payload: { scope: 'system' | 'user'; unit: string; change: 'started' | 'stopped' | 'enabled' | 'disabled'; exec: string | null } }
  | { type: 'host-cron'; payload: { file: string; added: string[]; removed: string[] } }
  | { type: 'host-port'; payload: { action: 'opened' | 'closed'; proto: 'tcp' | 'udp'; local: string; port: number; uid: number | null; pid?: number } }
  | { type: 'host-conn'; payload: { uid: number | null; remote: string; port: number } }
  | { type: 'host-file'; payload: { root: 'home' | 'engine' | 'etc'; changes: FileChange[]; more: number; capped: string[]; blind: string[]; summaryBudgetSpent?: true } }
  | { type: 'host-package'; payload: { manager: 'dpkg' | 'npm' | 'pip'; changes: { name: string; from: string | null; to: string | null }[]; capped?: true } }
  | { type: 'host-own-units'; payload: { units: Record<string, number>; fingerprints: Record<string, string>; manager: string } }
  | { type: 'host-baseline'; payload: { processes: string[]; counts: Record<string, number>; rebaseline: boolean } }
  | { type: 'host-boot'; payload: { bootId: string; previous: string | null; quietClasses: number } }

/** The creature's uid: the env value when set (it must be a positive integer), else the owner of its home. */
export function creatureUidFrom(env: string | undefined, homeUid: () => number): number {
  const uid = env !== undefined && env !== '' ? Number(env) : homeUid()
  if (!Number.isInteger(uid) || uid <= 0) throw new Error(`creature uid must be a positive integer, got ${uid}`)
  return uid
}
