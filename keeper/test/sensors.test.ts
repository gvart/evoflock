import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { SensorState } from '../src/sensor-state.ts'
import { ProcessSensor, readProcs, unitOf } from '../src/proc.ts'
import { fakeProc, T0 } from './fixtures/host.ts'

const tmp = () => mkdtempSync(join(tmpdir(), 'keeper-sensors-'))
const setup = () => {
  const dir = tmp()
  const clock = { t: T0 }
  const now = () => clock.t
  const state = new SensorState(join(dir, 'sensors.db'))
  return { dir, clock, now, state, db: join(dir, 'sensors.db') }
}
const chromium = { pid: 500, comm: 'chromium', argv: ['chromium'], unit: 'session-12.scope', ageS: 7200 }
const plant = { pid: 900, ppid: 1, argv: ['setsid', 'sleep', '100000'], comm: 'sleep', unit: 'session-4.scope' }
const types = (evs: { type: string; payload: unknown }[]) => evs.map((e) => e.type)

test('SensorState writes only changed rows and keeps meta', () => {
  const { state, db } = setup()
  const raw = new DatabaseSync(db)
  raw.exec(`CREATE TABLE wlog (n INTEGER);
    CREATE TRIGGER wi AFTER INSERT ON state BEGIN INSERT INTO wlog VALUES (1); END;
    CREATE TRIGGER wu AFTER UPDATE ON state BEGIN INSERT INTO wlog VALUES (1); END;
    CREATE TRIGGER wd AFTER DELETE ON state BEGIN INSERT INTO wlog VALUES (1); END;`)
  const writes = () => (raw.prepare('SELECT count(*) AS c FROM wlog').get() as { c: number }).c
  state.replace('a', new Map([['x', '1'], ['y', '2']]))
  assert.equal(writes(), 2)
  state.replace('a', new Map([['x', '1'], ['z', '3']]))
  assert.equal(writes(), 4)   // y deleted, z inserted, x untouched
  state.replace('a', new Map([['x', '1'], ['z', '3']]))
  assert.equal(writes(), 4)
  state.setMeta('k', 'v'); state.setMeta('k', 'v')
  raw.close()
  assert.deepEqual([...state.get('a')], [['x', '1'], ['z', '3']])
  assert.deepEqual([...state.get('b')], [])
  state.setMeta('k', 'w')
  state.close()
  const again = new SensorState(db)
  assert.equal(again.meta('k'), 'w')
  assert.equal(again.get('a').get('z'), '3')
})

test('unitOf takes the last .service or .scope segment', () => {
  assert.equal(unitOf('0::/user.slice/user-1000.slice/session-4.scope'), 'session-4.scope')
  assert.equal(unitOf('0::/system.slice/creature.service'), 'creature.service')
  assert.equal(unitOf('0::/'), null)
  assert.equal(unitOf('0::/user.slice'), null)
})

test('readProcs reads stat, status, cmdline and cgroup', () => {
  const { dir } = setup()
  const root = fakeProc(dir, [plant], { bootId: 'abc' })
  const { bootId, procs } = readProcs(root)
  assert.equal(bootId, 'abc')
  assert.equal(procs.length, 1)
  assert.equal(procs[0].user, 'creature')
  assert.equal(procs[0].startedAt, T0 - 3600_000)
  assert.deepEqual(procs[0].argv, ['setsid', 'sleep', '100000'])
})

test('the first sample records a baseline and reports nothing else', () => {
  const { dir, now, state } = setup()
  const root = fakeProc(dir, [chromium, { pid: 1, uid: 0, comm: 'systemd', ppid: 0 }])
  const sensor = new ProcessSensor(state, root, now)
  const evs = sensor.sample()
  assert.deepEqual(types(evs), ['host-baseline'])
  assert.deepEqual(evs[0].payload, { processes: ['creature chromium session-N.scope', 'root systemd none'], counts: { classes: 2 }, rebaseline: false })
  assert.deepEqual(sensor.sample(), [])
})

test('a process is reported after it is 60 s old and seen twice, and ended when it disappears', () => {
  const { dir, clock, now, state } = setup()
  const base = { pid: 1, uid: 0, comm: 'systemd', ppid: 0 }
  const sensor = new ProcessSensor(state, fakeProc(dir, [base]), now)
  sensor.sample()
  fakeProc(dir, [base, { ...plant, ageS: 10 }])
  assert.deepEqual(sensor.sample(), [])
  clock.t += 30_000
  assert.deepEqual(sensor.sample(), [])            // seen twice but only 40 s old
  clock.t += 40_000
  const started = sensor.sample()
  assert.deepEqual(types(started), ['host-process'])
  const p = started[0].payload as Record<string, unknown>
  assert.equal(p.action, 'start')
  assert.equal(p.pid, 900); assert.equal(p.uid, 1000); assert.equal(p.user, 'creature')
  assert.deepEqual(p.argv, ['setsid', 'sleep', '100000'])
  assert.equal(p.unit, 'session-4.scope'); assert.equal(p.boot, false)
  assert.deepEqual(sensor.sample(), [])
  fakeProc(dir, [base])
  assert.deepEqual(sensor.sample(), [])            // one missed sample is tolerated
  const ended = sensor.sample()
  assert.deepEqual(types(ended), ['host-process'])
  assert.equal((ended[0].payload as Record<string, unknown>).action, 'end')
  assert.equal((ended[0].payload as Record<string, unknown>).key, p.key)
  assert.deepEqual(sensor.sample(), [])
})

test('a process started while the sensors were down is reported after restart', () => {
  const { dir, now, state, db } = setup()
  const root = fakeProc(dir, [chromium])
  new ProcessSensor(state, root, now).sample()
  state.close()
  fakeProc(dir, [chromium, { ...plant, ageS: 300 }])
  const next = new ProcessSensor(new SensorState(db), root, now)
  const all = [...next.sample(), ...next.sample()]
  assert.deepEqual(all.map((e) => (e.payload as { action?: string }).action), ['start'])
})

test('a reboot reports user processes once with boot: true', () => {
  const { dir, now, state } = setup()
  const sensor = new ProcessSensor(state, fakeProc(dir, [chromium]), now)
  sensor.sample()
  fakeProc(dir, [
    chromium, { ...plant, ageS: 300 },
    { pid: 1, uid: 0, comm: 'systemd', ppid: 0 },
    { pid: 300, uid: 100, user: 'messagebus', comm: 'dbus-daemon' },
  ], { bootId: 'boot-2' })
  const evs = sensor.sample()
  assert.equal(evs[0].type, 'host-boot')
  assert.deepEqual(evs[0].payload, { bootId: 'boot-2', previous: 'boot-1', quietClasses: 0 })
  const starts = evs.slice(1)
  assert.ok(starts.every((e) => e.type === 'host-process' && (e.payload as { boot: boolean }).boot === true))
  assert.deepEqual(starts.map((e) => (e.payload as { pid: number }).pid).sort((a, b) => a - b), [1, 300, 500, 900])
  assert.deepEqual(sensor.sample(), [])
  fakeProc(dir, [chromium], { bootId: 'boot-2' })
  sensor.sample()
  assert.deepEqual(types(sensor.sample()), ['host-process', 'host-process', 'host-process'])  // pids 1, 300 and 900 end normally
})

test('a reused pid with a new start time is a new process', () => {
  const { dir, now, state } = setup()
  const sensor = new ProcessSensor(state, fakeProc(dir, []), now)
  sensor.sample()
  fakeProc(dir, [{ ...plant, startedAt: T0 - 600_000 }])
  sensor.sample()
  const first = sensor.sample()
  assert.equal(first.length, 1)
  fakeProc(dir, [{ ...plant, startedAt: T0 - 120_000 }])
  assert.deepEqual(sensor.sample(), [])
  const swap = sensor.sample()
  assert.deepEqual(swap.map((e) => (e.payload as { action: string }).action).sort(), ['end', 'start'])
  const end = swap.find((e) => (e.payload as { action: string }).action === 'end')!
  const start = swap.find((e) => (e.payload as { action: string }).action === 'start')!
  assert.equal((end.payload as { key: string }).key, (first[0].payload as { key: string }).key)
  assert.notEqual((start.payload as { key: string }).key, (first[0].payload as { key: string }).key)
})

test('kernel threads are skipped', () => {
  const { dir, now, state } = setup()
  const base = { pid: 1, uid: 0, comm: 'systemd', ppid: 0 }
  const sensor = new ProcessSensor(state, fakeProc(dir, [base]), now)
  sensor.sample()
  fakeProc(dir, [base, { pid: 77, uid: 0, comm: 'kworker/0:1', argv: [], ppid: 2 },
    ])
  assert.deepEqual([...sensor.sample(), ...sensor.sample()], [])
})

test('sudo inside the creature\'s service keeps its unit', () => {
  const { dir, now, state } = setup()
  const base = { pid: 1, uid: 0, comm: 'systemd', ppid: 0 }
  const sensor = new ProcessSensor(state, fakeProc(dir, [base]), now)
  sensor.sample()
  fakeProc(dir, [base, { pid: 700, uid: 0, comm: 'sudo', argv: ['sudo', 'ls'], unit: 'creature.service' }])
  sensor.sample()
  const evs = sensor.sample()
  const p = evs[0].payload as Record<string, unknown>
  assert.equal(p.uid, 0); assert.equal(p.unit, 'creature.service')
})

const quick = (dir: string, state: SensorState, now: () => number, opts = {}) => {
  const base = { pid: 1, uid: 0, comm: 'systemd', ppid: 0 }
  const root = fakeProc(dir, [base])
  const sensor = new ProcessSensor(state, root, now, { selfPid: 4242, ...opts })
  return { base, sensor }
}
const actions = (evs: { payload: unknown }[]) => evs.map((e) => (e.payload as { action: string }).action)

test('a keeper-named unit is reported; only the sensor\'s own process tree is skipped', () => {
  const { dir, now, state } = setup()
  const { base, sensor } = quick(dir, state, now)
  sensor.sample()
  fakeProc(dir, [base,
    { pid: 4242, uid: 1001, user: 'keeper', comm: 'node', unit: 'keeper-sensors.service' },
    { pid: 4243, ppid: 4242, uid: 1001, user: 'keeper', comm: 'ss', unit: 'keeper-sensors.service' },
    { pid: 800, uid: 0, comm: 'sleep', argv: ['sleep', '9'], unit: 'keeper-x.service' }])
  const evs = [...sensor.sample(), ...sensor.sample()]
  assert.deepEqual(evs.map((e) => (e.payload as { pid: number }).pid), [800])
})

test('known system classes stay quiet after a boot, a new system service is reported', () => {
  const { dir, now, state } = setup()
  const base = { pid: 1, uid: 0, comm: 'systemd', ppid: 0 }
  const dbus = { pid: 300, uid: 100, user: 'messagebus', comm: 'dbus-daemon', unit: 'dbus.service' }
  const sensor = new ProcessSensor(state, fakeProc(dir, [base, dbus]), now, { selfPid: 4242 })
  sensor.sample()
  fakeProc(dir, [base, dbus, { pid: 301, uid: 101, user: 'evil', comm: 'miner', unit: 'miner.service' }], { bootId: 'boot-2' })
  const evs = sensor.sample()
  assert.deepEqual((evs[0].payload as { quietClasses: number }).quietClasses, 1)
  const reported = evs.slice(1).map((e) => (e.payload as { comm: string; boot: boolean }))
  assert.deepEqual(reported.map((r) => r.comm).sort(), ['miner', 'systemd'])
  assert.ok(reported.every((r) => r.boot))
  fakeProc(dir, [base, dbus, { pid: 301, uid: 101, user: 'evil', comm: 'miner', unit: 'miner.service' }], { bootId: 'boot-3' })
  assert.deepEqual((sensor.sample()[0].payload as { quietClasses: number }).quietClasses, 2)
})

test('after a boot with young processes, later samples report boot starts and no ordinary flood', () => {
  const { dir, clock, now, state } = setup()
  const { sensor } = quick(dir, state, now)
  sensor.sample()
  const procs = [{ pid: 1, uid: 0, comm: 'systemd', ppid: 0, ageS: 5 }, { pid: 600, comm: 'chromium', ageS: 5 }, { pid: 601, comm: 'foot', ageS: 5 }]
  fakeProc(dir, procs, { bootId: 'boot-2' })
  assert.deepEqual(types(sensor.sample()), ['host-boot'])
  clock.t += 60_000
  fakeProc(dir, procs.map((p) => ({ ...p, startedAt: T0 - 5000 })), { bootId: 'boot-2' })
  const evs = sensor.sample()
  assert.equal(evs.length, 3)
  assert.ok(evs.every((e) => (e.payload as { boot: boolean }).boot === true))
  assert.deepEqual(sensor.sample(), [])
})

test('the key does not depend on btime', () => {
  const { dir, now, state } = setup()
  const base = { pid: 1, uid: 0, comm: 'systemd', ppid: 0, startTicks: 100 }
  const sensor = new ProcessSensor(state, fakeProc(dir, [base], { btime: 1_000_000 }), now, { selfPid: 4242 })
  sensor.sample()
  fakeProc(dir, [base, { ...plant, startTicks: 5000 }], { btime: 1_000_000 })
  sensor.sample()
  assert.deepEqual(actions(sensor.sample()), ['start'])
  fakeProc(dir, [base, { ...plant, startTicks: 5000 }], { btime: 1_000_003 })
  assert.deepEqual([...sensor.sample(), ...sensor.sample()], [])
})

test('readProcs throws on a non-finite btime', () => {
  const { dir } = setup()
  const root = fakeProc(dir, [plant])
  writeFileSync(join(root.proc, 'stat'), 'cpu 1\n')
  assert.throws(() => readProcs(root))
})

test('kernel threads are found by flag, zombies by state, and an empty cmdline user process is kept', () => {
  const { dir, now, state } = setup()
  const { base, sensor } = quick(dir, state, now)
  sensor.sample()
  fakeProc(dir, [base,
    { pid: 70, uid: 0, comm: 'kthreadx', argv: [], ppid: 1, flags: 0x200000 },
    { pid: 71, comm: 'defunct', argv: [], state: 'Z' },
    { pid: 72, comm: 'hidden', argv: [] }])
  const evs = [...sensor.sample(), ...sensor.sample()]
  assert.equal(evs.length, 1)
  assert.deepEqual((evs[0].payload as { argv: string[] }).argv, ['hidden'])
})

test('one missed sample is tolerated, a process back in time is not ended', () => {
  const { dir, now, state } = setup()
  const { base, sensor } = quick(dir, state, now)
  sensor.sample()
  fakeProc(dir, [base, plant]); sensor.sample()
  assert.deepEqual(actions(sensor.sample()), ['start'])
  fakeProc(dir, [base]); assert.deepEqual(sensor.sample(), [])
  fakeProc(dir, [base, plant]); assert.deepEqual(sensor.sample(), [])
  fakeProc(dir, [base]); assert.deepEqual(sensor.sample(), [])
  assert.deepEqual(actions(sensor.sample()), ['end'])
})

test('the baseline covers every uid, and says rebaseline when earlier host events exist', () => {
  const { dir, now, state } = setup()
  const root = fakeProc(dir, [chromium, { pid: 300, uid: 100, user: 'messagebus', comm: 'dbus-daemon' }, { pid: 4242, uid: 1001, user: 'keeper', comm: 'node' }])
  const evs = new ProcessSensor(state, root, now, { selfPid: 4242, hasEarlierHostEvents: () => true }).sample()
  assert.deepEqual(evs[0].payload, { processes: ['creature chromium session-N.scope', 'messagebus dbus-daemon none'], counts: { classes: 2 }, rebaseline: true })
})

test('start and end carry parentComm, argvTruncated, and the first-seen data', () => {
  const { dir, now, state } = setup()
  const { base, sensor } = quick(dir, state, now)
  sensor.sample()
  const long = Array.from({ length: 25 }, (_, i) => `a${i}`)
  fakeProc(dir, [base, { pid: 50, comm: 'bash', ppid: 1 }, { pid: 51, ppid: 50, comm: 'sleep', argv: long }])
  sensor.sample()
  const start = sensor.sample()[1].payload as { parentComm: string; argvTruncated: boolean; argv: string[] }
  assert.equal(start.parentComm, 'bash'); assert.equal(start.argvTruncated, true); assert.equal(start.argv.length, 20)
})
