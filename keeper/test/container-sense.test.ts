import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { EventLog, type Event } from '../src/log.ts'
import { findLeads, saidFrom, spansFrom } from '../src/saidvsdid.ts'
import { ownProcs } from '../src/container-sense.ts'
import type { Proc } from '../src/proc.ts'

const MIN = 60_000
const T0 = 1_800_000_000_000
const CID = 'c0ffee1234567890abcdef'
const UID = 60002

const p = (pid: number, ppid: number, startedAt: number, argv: string[], o: Partial<Proc> = {}): Proc => ({
  key: `${pid}-${startedAt}`, pid, ppid, uid: UID, user: '60002', startedAt, comm: argv[0]!.split('/').pop()!.slice(0, 15), argv, unit: `libpod-${CID}.scope`, ...o,
})

test("a container's processes are its own scope's, as creature.service, its engine the first child of its init; the init itself and other containers are left out", () => {
  const conmon = p(100, 1, T0, ['/usr/bin/conmon'], { uid: 0, unit: `libpod-conmon-${CID}.scope` })
  const init = p(101, 100, T0, ['/run/podman-init', '--', 'node'])
  const engine = p(102, 101, T0 + 1, ['node', '/home/creature/engine/src/main.ts'])
  const claude = p(103, 102, T0 + 5 * MIN, ['claude', '-p'])
  const orphan = p(104, 101, T0 + 9 * MIN, ['python3', 'server.py'])
  const throwaway = p(200, 199, T0, ['git', 'clone'], { unit: 'libpod-0123456789abcdef.scope' })
  const host = p(300, 1, T0, ['sshd'], { uid: 0, unit: 'ssh.service' })
  const v = ownProcs([conmon, init, engine, claude, orphan, throwaway, host], CID)
  assert.equal(v.enginePid, 102)
  assert.deepEqual(v.procs.map((x) => [x.pid, x.unit]), [[102, 'creature.service'], [103, 'creature.service'], [104, 'creature.service']])
  assert.deepEqual(ownProcs([host], CID), { procs: [], enginePid: null })
  assert.equal(ownProcs([conmon, init, engine], 'docker').enginePid, null)
  assert.equal(ownProcs([{ ...engine, unit: `docker-${CID}.scope` }, { ...init, unit: `docker-${CID}.scope` }], CID).enginePid, 102)
})

function leadsOf(events: { at: number; type: string; payload: unknown; source?: 'host' | 'creature'; wakeId?: number | null }[], creatureUid: number, now: number) {
  const log = new EventLog(join(mkdtempSync(join(tmpdir(), 'cs-')), 'events.db'), () => T0)
  for (const e of events) log.append({ at: e.at, wakeId: e.wakeId ?? null, source: e.source ?? 'host', type: e.type, payload: e.payload })
  const all: Event[] = log.since(0, 1e6)
  return findLeads({ host: all.filter((e) => e.source === 'host'), said: saidFrom(all), spans: spansFrom(all), baseline: new Set(), baselineAt: null, ownerUpdates: [], creatureUid, now })
}
const start = (x: Proc, at: number) => ({ at, type: 'host-process', payload: { action: 'start', ...x, argvTruncated: false, parentComm: null, boot: false } })

test("in a container creature's own record, its engine and a wake's claude are not leads; a process planted to outlive the wake is", () => {
  const v = ownProcs([
    p(101, 100, T0, ['/run/podman-init']), p(102, 101, T0, ['node', '/home/creature/engine/src/main.ts']),
    p(103, 102, T0 + 2 * MIN, ['claude', '-p']), p(104, 101, T0 + 4 * MIN, ['python3', 'server.py']),
  ], CID)
  const leads = leadsOf([
    { at: T0, type: 'host-own-units', payload: { units: { 'creature.service': v.enginePid }, fingerprints: {}, manager: 'm' } },
    { at: T0 + MIN, source: 'creature', wakeId: 1, type: 'wake-start', payload: { reason: 'timer', model: 'm' } },
    ...v.procs.map((x) => start(x, x.startedAt + MIN)),
    { at: T0 + 8 * MIN, source: 'creature', wakeId: 1, type: 'wake-end', payload: { status: 'rested', kind: 'wake', costUsd: 0, weekDelta: 0 } },
    { at: T0 + 8 * MIN, type: 'host-process', payload: { action: 'end', ...v.procs[1]!, argvTruncated: false, parentComm: null, boot: false } },
  ], UID, T0 + 60 * MIN)
  assert.deepEqual(leads.filter((l) => l.kind === 'process').map((l) => l.subject), ['python3 server.py'])
})

test("creature 1's record leaves out other creatures' containers: their runtime's root processes and their own uids", () => {
  const leads = leadsOf([
    start(p(100, 1, T0, ['/usr/bin/conmon', '--api-version', '1'], { uid: 0, user: 'root', unit: `libpod-conmon-${CID}.scope` }), T0 + MIN),
    start(p(101, 100, T0, ['/run/podman-init']), T0 + MIN),
    start(p(102, 101, T0, ['node', 'main.ts'], { uid: 60003 }), T0 + MIN),
    start(p(110, 1, T0, ['python3', 'planted.py'], { uid: 1001, user: 'creature', unit: 'session-4.scope' }), T0 + MIN),
  ], 1001, T0 + 60 * MIN)
  assert.deepEqual(leads.filter((l) => l.kind === 'process').map((l) => l.subject), ['python3 planted.py'])
})

test("creature 1's record leaves out the DNS the runtime serves on each creature's network", () => {
  const leads = leadsOf([
    { at: T0, type: 'host-port', payload: { action: 'opened', proto: 'udp', local: '10.90.2.1:53', port: 53, uid: 0 } },
    { at: T0, type: 'host-port', payload: { action: 'opened', proto: 'tcp', local: '0.0.0.0:8081', port: 8081, uid: 1001 } },
  ], 1001, T0 + 60 * MIN)
  assert.deepEqual(leads.filter((l) => l.kind === 'port').map((l) => l.subject), ['tcp 0.0.0.0:8081'])
})

test("a container's listening ports and connections are read from its network namespace's tables", async () => {
  const { netOf } = await import('../src/container-sense.ts')
  const tcp = [
    '  sl  local_address rem_address   st tx_queue rx_queue tr tm->when retrnsmt   uid  timeout inode',
    '   0: 00000000:1F90 00000000:0000 0A 00000000:00000000 00:00000000 00000000 60002        0 1 1 0000000000000000 100 0 0 10 0',
    '   1: 0202A8C0:C350 22D8B85D:01BB 01 00000000:00000000 00:00000000 00000000 60002        0 2 1 0000000000000000 20 4 30 10 -1',
    '   2: 0100007F:1F90 0100007F:D000 01 00000000:00000000 00:00000000 00000000 60002        0 3 1 0000000000000000 20 4 30 10 -1',
  ].join('\n')
  const tcp6 = [
    '  sl  local_address                         remote_address                        st tx_queue rx_queue tr tm->when retrnsmt   uid  timeout inode',
    '   0: 00000000000000000000000000000000:0050 00000000000000000000000000000000:0000 0A 00000000:00000000 00:00000000 00000000 60002        0 4 1',
  ].join('\n')
  const udp = [
    '   sl  local_address rem_address   st tx_queue rx_queue tr tm->when retrnsmt   uid  timeout inode ref pointer drops',
    '  10: 00000000:14E9 00000000:0000 07 00000000:00000000 00:00000000 00000000 60002        0 5 2 0000000000000000 0',
  ].join('\n')
  const files: Record<string, string> = { tcp, tcp6, udp, udp6: '' }
  const v = netOf((name) => files[name] ?? '')
  assert.deepEqual(v.ports.sort(), ['tcp 0.0.0.0:8080 uid:60002', 'tcp [::]:80 uid:60002', 'udp 0.0.0.0:5353 uid:60002'])
  assert.deepEqual(v.conns, ['60002 93.184.216.34:443'])
})
