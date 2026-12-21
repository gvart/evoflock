import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { EventLog, TRIM_AFTER_MS } from './log.ts'
import { SensorState } from './sensor-state.ts'
import { ProcessSensor, selfPidFrom } from './proc.ts'
import { FileSensor, type Root } from './files.ts'
import { PackageSensor } from './packages.ts'
import { creatureUidFrom, hostSensors, pruneShots, type HostEvent, type Paths, type Run } from './sensors.ts'
import { systemNow, type Now } from './clock.ts'
import { makeReporter } from './errors.ts'

const SLOW_TICK_MS = 5_000
const VERIFY_CHUNK = 5000

type SensorPaths = Paths & { proc: string; passwd: string; dpkg: string; npm: string[]; pip: string[] }

/** The sensor loop. Each tick samples what is due, appends all events at once, and only then keeps the sensors' new
 *  state: sensors.db is written in one transaction that is rolled back when the append fails, so the change is seen again. */
export function startSensors(o: {
  log: EventLog; state: SensorState; run: Run; paths: SensorPaths; roots: Root[]; now: Now
  every?: { fast: number; files: number }; selfPid?: number
}): { tick(): void; stop(): void } {
  const every = o.every ?? { fast: 60_000, files: 300_000 }
  const report = makeReporter(o.log, o.now)
  const hasEarlierHostEvents = () => o.log.db.prepare("SELECT 1 FROM events WHERE source = 'host' LIMIT 1").get() !== undefined
  const procs = new ProcessSensor(o.state, { proc: o.paths.proc, passwd: o.paths.passwd }, o.now, { selfPid: o.selfPid, hasEarlierHostEvents })
  const host = hostSensors(o.state, o.run, o.paths, report, o.now)
  const packages = new PackageSensor(o.state, { dpkg: o.paths.dpkg, npm: o.paths.npm, pip: o.paths.pip }, report, o.now)
  const files = new FileSensor(o.state, o.roots, report)
  let lastFast = -Infinity
  let lastFiles = -Infinity

  const tick = () => {
    try {
      const start = o.now()
      const fast = start - lastFast >= every.fast
      const scan = start - lastFiles >= every.files
      o.state.atomically(() => {
        const events: HostEvent[] = []
        const one = (name: string, fn: () => HostEvent[]) => {
          try { events.push(...fn()) } catch (err) { report(name, err) }
        }
        if (fast) {
          one('host', () => host.sample())
          one('packages', () => packages.sample())
          one('processes', () => procs.sample())
        }
        if (scan) one('files', () => files.sample())
        for (const e of events) if (e.type === 'host-baseline') Object.assign(e.payload.counts, host.counts())
        const at = o.now()
        if (events.length > 0) o.log.appendWithPosition(events.map((e) => ({ at, wakeId: null, source: 'host' as const, type: e.type, payload: e.payload })), null)
        o.state.setMeta('sensors:lastSampleAt', String(at))
        o.state.setMeta('sensors:lastAt', String(at))
      })
      if (fast) lastFast = start
      if (scan) lastFiles = start
      const ms = o.now() - start
      if (ms > SLOW_TICK_MS) report('slow-tick', new Error(`tick took ${Math.floor(ms / 1000)} s`))
    } catch (err) { report('sensors', err) }
  }
  const timer = setInterval(tick, Math.min(every.fast, every.files))
  return { tick, stop: () => clearInterval(timer) }
}

/** Records that a keeper service started, and how long it was down (from the `${service}:lastAt` its loop keeps current). */
export function recordStart(log: EventLog, state: SensorState, service: 'sensors' | 'recorder', now: Now, bootId: string): void {
  const t = now()
  const raw = state.meta(`${service}:lastAt`)
  const lastAt = raw === null ? null : Number(raw)
  const previousBoot = state.meta(`${service}:bootId`)
  log.append({ at: t, wakeId: null, source: 'keeper', type: 'recorder-start', payload: {
    service, lastAt, downMs: lastAt === null ? null : t - lastAt, bootId, rebooted: previousBoot !== null && previousBoot !== bootId,
  } })
  state.setMeta(`${service}:bootId`, bootId)
  state.setMeta(`${service}:lastAt`, String(t))
}

/** Retention: large payloads older than 90 days are trimmed, screenshots older than 14 days deleted. Then the whole chain
 *  is verified from the start (no stored checkpoint to trust), in chunks that yield to the event loop, and a break is recorded. */
export async function sweep(log: EventLog, shotsDir: string, now: Now,
  o: { chunk?: number; defer?: (fn: () => void) => void } = {}): Promise<void> {
  const t = now()
  log.trim(t - TRIM_AFTER_MS)
  pruneShots(shotsDir, t)
  const defer = o.defer ?? setImmediate
  let from: { seq: number; hash: string } | undefined
  for (;;) {
    const v = log.verify({ from, limit: o.chunk ?? VERIFY_CHUNK })
    if (!v.ok) {
      log.append({ at: now(), wakeId: null, source: 'keeper', type: 'recorder-error', payload: { name: 'chain', message: `first break at event ${v.seq}` } })
      return
    }
    if (v.done) return
    from = { seq: v.seq, hash: v.hash }   // kept in memory only, for this one walk
    await new Promise<void>((resolve) => defer(resolve))
  }
}

export function userEntry(passwd: string, user: string): { uid: number; home: string } {
  for (const l of readFileSync(passwd, 'utf8').split('\n')) {
    const f = l.split(':')
    if (f[0] === user && f.length >= 6) return { uid: creatureUidFrom(f[2], () => NaN), home: f[5] }
  }
  throw new Error(`${user} is not in ${passwd}`)
}

function main(): void {
  const keeperData = process.env.KEEPER_DATA
  if (!keeperData) {
    console.error('KEEPER_DATA must be set')
    process.exit(1)
  }
  const proc = '/proc'
  const passwd = '/etc/passwd'
  let creature: { uid: number; home: string }
  let selfPid: number
  try {
    creature = userEntry(passwd, process.env.CREATURE_USER || 'creature')
    selfPid = selfPidFrom(proc)
  } catch (err) {
    console.error(String(err))
    process.exit(1)
  }
  mkdirSync(keeperData, { recursive: true })
  const log = new EventLog(join(keeperData, 'events.db'))
  const state = new SensorState(join(keeperData, 'sensors.db'))
  const run: Run = (cmd, args) => execFileSync(cmd, args, { encoding: 'utf8', timeout: 20_000, stdio: ['ignore', 'pipe', 'ignore'] })
  recordStart(log, state, 'sensors', systemNow, readFileSync(join(proc, 'sys/kernel/random/boot_id'), 'utf8').trim())
  const engine = join(creature.home, 'engine')
  const svc = startSensors({
    log, state, run, now: systemNow, selfPid,
    paths: {
      cronSpool: '/var/spool/cron/crontabs', etc: '/etc', creatureHome: creature.home, cgroup: '/sys/fs/cgroup', creatureUid: creature.uid,
      proc, passwd, dpkg: '/var/lib/dpkg/status',
      npm: ['/usr/lib/node_modules', '/usr/local/lib/node_modules'],
      pip: ['/usr/lib/python3/dist-packages', '/usr/local/lib/python3*/dist-packages', join(creature.home, '.local/lib/python3*/site-packages')],
    },
    roots: [
      { name: 'home', path: creature.home, skip: [engine] },
      { name: 'engine', path: engine, skip: [] },
      { name: 'etc', path: '/etc', skip: [] },
    ],
  })
  svc.tick()
}

if (import.meta.main) main()
