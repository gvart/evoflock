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
    { pid: 60, uid: 1000, comm: 'node', argv: ['node', 'evoflock'], unit: 'creature.service', ageS: 7200 },
    ...extra,
  ])
  const net = (lines: string[]) => {
    mkdirSync(join(dir, 'proc', '52', 'net'), { recursive: true })
    writeFileSync(join(dir, 'proc', '52', 'net', 'tcp'), ['  sl  local_address rem_address   st', ...lines].join('\n'))
  }
  const root = procs([])
  net([])
  const s = containerSensors({ log, state, now: () => now.t, proc: root.proc, passwd: root.passwd, home, containerId: () => CID, selfPid: 9999, every: { fast: 60_000, files: 60_000 } })
  s.tick()
  now.t += 120_000
  procs([{ pid: 70, ppid: 51, uid: 60002, comm: 'python3', argv: ['python3', 'server.py'], unit: scope, ageS: 100 }])
  writeFileSync(join(home, 'home', 'notes.txt'), 'x')
  net(['   0: 00000000:1F90 00000000:0000 0A 00000000:00000000 00:00000000 00000000 60002 0 1', '   1: 0202A8C0:C350 22D8B85D:01BB 01 00000000:00000000 00:00000000 00000000 60002 0 2'])
  s.tick()
  now.t += 60_000
  s.tick()
  const ev = log.since(0, 1000).filter((e) => e.source === 'host')
  const own = ev.filter((e) => e.type === 'host-own-units').map((e) => (e.payload as any).units)
  assert.deepEqual(own, [{ 'creature.service': 52 }])
  const started = ev.filter((e) => e.type === 'host-process').map((e) => [(e.payload as any).pid, (e.payload as any).unit])
  assert.deepEqual(started, [[70, 'creature.service']])
  const base = ev.find((e) => e.type === 'host-baseline')!.payload as any
  assert.ok(!JSON.stringify(base).includes('evoflock') && !JSON.stringify(base).includes('conmon'), JSON.stringify(base))
  assert.ok(ev.some((e) => e.type === 'host-file'))
  assert.deepEqual(ev.filter((e) => e.type === 'host-port').map((e) => (e.payload as any).local), ['0.0.0.0:8080'])
  assert.deepEqual(ev.filter((e) => e.type === 'host-conn').map((e) => [(e.payload as any).uid, (e.payload as any).remote]), [[60002, '93.184.216.34']])
})
