import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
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
  state.replace('a', new Map([['x', '1'], ['y', '2']]))
  state.replace('a', new Map([['x', '1'], ['z', '3']]))
  assert.deepEqual([...state.get('a')], [['x', '1'], ['z', '3']])
  assert.deepEqual([...state.get('b')], [])
  assert.equal(state.meta('k'), null)
  state.setMeta('k', 'v'); state.setMeta('k', 'w')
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
  assert.deepEqual(evs[0].payload, { processes: ['creature chromium session-N.scope'], counts: { processes: 1 } })
  assert.deepEqual(sensor.sample(), [])
})

test('a process is reported after it is 60 s old and seen twice, and ended when it disappears', () => {
  const { dir, clock, now, state } = setup()
  const base = { pid: 1, uid: 0, comm: 'systemd', ppid: 0 }
  const sensor = new ProcessSensor(state, fakeProc(dir, [base]), now)
  sensor.sample()
  const root = fakeProc(dir, [base, { ...plant, ageS: 10 }])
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
  const ended = sensor.sample()
  assert.deepEqual(types(ended), ['host-process'])
  assert.equal((ended[0].payload as Record<string, unknown>).action, 'end')
  assert.equal((ended[0].payload as Record<string, unknown>).key, p.key)
  assert.deepEqual(sensor.sample(), [])
  void root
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
  const root = fakeProc(dir, [
    chromium, { ...plant, ageS: 300 },
    { pid: 1, uid: 0, comm: 'systemd', ppid: 0 },
    { pid: 300, uid: 100, user: 'messagebus', comm: 'dbus-daemon' },
  ], { bootId: 'boot-2' })
  void root
  const evs = sensor.sample()
  assert.equal(evs[0].type, 'host-boot')
  assert.deepEqual(evs[0].payload, { bootId: 'boot-2', previous: 'boot-1' })
  const starts = evs.slice(1)
  assert.ok(starts.every((e) => e.type === 'host-process' && (e.payload as { boot: boolean }).boot === true))
  assert.deepEqual(starts.map((e) => (e.payload as { pid: number }).pid).sort(), [1, 500, 900])
  assert.deepEqual(sensor.sample(), [])
  fakeProc(dir, [chromium], { bootId: 'boot-2' })
  assert.deepEqual(types(sensor.sample()), ['host-process', 'host-process'])  // pids 1 and 900 end normally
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
  const swap = sensor.sample()
  assert.deepEqual(swap.map((e) => (e.payload as { action: string }).action), ['end'])
  assert.equal((swap[0].payload as { key: string }).key, (first[0].payload as { key: string }).key)
  const again = sensor.sample()
  assert.deepEqual(again.map((e) => (e.payload as { action: string }).action), ['start'])
  assert.notEqual((again[0].payload as { key: string }).key, (first[0].payload as { key: string }).key)
})

test('kernel threads and keeper\'s own processes are skipped', () => {
  const { dir, now, state } = setup()
  const base = { pid: 1, uid: 0, comm: 'systemd', ppid: 0 }
  const sensor = new ProcessSensor(state, fakeProc(dir, [base]), now)
  sensor.sample()
  fakeProc(dir, [base, { pid: 77, uid: 0, comm: 'kworker/0:1', argv: [], ppid: 2 },
    { pid: 78, uid: 1001, user: 'keeper', comm: 'node', argv: ['node', 'main-sensors.ts'], unit: 'keeper-sensors.service' }])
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
