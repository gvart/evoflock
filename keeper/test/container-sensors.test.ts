import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { EventLog } from '../src/log.ts'
import { SensorState } from '../src/sensor-state.ts'
import { containerSensors } from '../src/main-sensors.ts'
import { fakeProc, T0 } from './fixtures/host.ts'

const CID = 'abcdef0123456789'

test("a container creature's sensors record only its own processes, its engine as creature.service's main one, and its files", () => {
  const dir = mkdtempSync(join(tmpdir(), 'csens-'))
  const home = join(dir, 'home')
  mkdirSync(join(home, 'engine'), { recursive: true })
  mkdirSync(join(home, 'home'), { recursive: true })
  const log = new EventLog(join(dir, 'events.db'))
  const state = new SensorState(join(dir, 'sensors.db'))
  const now = { t: T0 }
  const scope = `libpod-${CID}.scope`
  const procs = (extra: Parameters<typeof fakeProc>[1]) => fakeProc(dir, [
    { pid: 50, uid: 0, comm: 'conmon', unit: `libpod-conmon-${CID}.scope`, ageS: 7200 },
    { pid: 51, ppid: 50, uid: 60002, comm: 'catatonit', unit: scope, ageS: 7200 },
    { pid: 52, ppid: 51, uid: 60002, comm: 'node', argv: ['node', 'main.ts'], unit: scope, ageS: 7200 },
    { pid: 60, uid: 1000, comm: 'node', argv: ['node', 'wren'], unit: 'creature.service', ageS: 7200 },
    ...extra,
  ])
  const root = procs([])
  const s = containerSensors({ log, state, now: () => now.t, proc: root.proc, passwd: root.passwd, home, containerId: () => CID, selfPid: 9999, every: { fast: 60_000, files: 60_000 } })
  s.tick()
  now.t += 120_000
  procs([{ pid: 70, ppid: 51, uid: 60002, comm: 'python3', argv: ['python3', 'server.py'], unit: scope, ageS: 100 }])
  writeFileSync(join(home, 'home', 'notes.txt'), 'x')
  s.tick()
  now.t += 60_000
  s.tick()
  const ev = log.since(0, 1000).filter((e) => e.source === 'host')
  const own = ev.filter((e) => e.type === 'host-own-units').map((e) => (e.payload as any).units)
  assert.deepEqual(own, [{ 'creature.service': 52 }])
  const started = ev.filter((e) => e.type === 'host-process').map((e) => [(e.payload as any).pid, (e.payload as any).unit])
  assert.deepEqual(started, [[70, 'creature.service']])
  const base = ev.find((e) => e.type === 'host-baseline')!.payload as any
  assert.ok(!JSON.stringify(base).includes('wren') && !JSON.stringify(base).includes('conmon'), JSON.stringify(base))
  assert.ok(ev.some((e) => e.type === 'host-file'))
})
