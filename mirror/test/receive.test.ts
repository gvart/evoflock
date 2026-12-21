import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { EventLog } from '../../keeper/src/log.ts'
import { send } from '../../keeper/src/mirror-send.ts'
import { pull, type Fetch } from '../receive.ts'

const T0 = 1_800_000_000_000

function pi(n: number, change?: number) {
  const dir = mkdtempSync(join(tmpdir(), 'mirror-pi-'))
  const eventsDb = join(dir, 'events.db')
  const log = new EventLog(eventsDb, () => T0)
  for (let i = 1; i <= n; i++) log.append({ at: T0 + i, wakeId: null, source: 'keeper', type: 'note', payload: { i, x: i === change ? 'other' : 'same' } })
  log.close()
  return eventsDb
}

function setup(n: number) {
  const s = { eventsDb: pi(n), requests: [] as string[], alerts: [] as string[] }
  const dir = mkdtempSync(join(tmpdir(), 'mirror-'))
  const fetch: Fetch = async (after, status, verified) => {
    s.requests.push(`pull ${after} ${status} ${verified}`)
    const lines: string[] = []
    send({ eventsDb: s.eventsDb, stateFile: join(s.eventsDb, '..', 'state.json'), req: { after, status, verified }, now: () => T0, client: null, out: (l) => { lines.push(l) }, limit: 10 })
    return lines
  }
  const o = { db: join(dir, 'events.db'), fetch, now: () => T0 + 99, alert: (m: string) => { s.alerts.push(m) } }
  const stored = () => (new DatabaseSync(o.db).prepare('SELECT seq FROM events ORDER BY seq').all() as { seq: number }[]).map((r) => r.seq)
  const alertsLog = () => existsSync(join(dir, 'alerts.log')) ? readFileSync(join(dir, 'alerts.log'), 'utf8').split('\n').filter(Boolean) : []
  return { s, o, stored, alertsLog }
}

const range = (a: number, b: number) => Array.from({ length: b - a + 1 }, (_, i) => a + i)

test('a fresh mirror catches up in batches and verifies', async () => {
  const { s, o, stored } = setup(25)
  assert.deepEqual(await pull(o), { status: 'ok', head: 25, added: 25 })
  assert.deepEqual(stored(), range(1, 25))
  assert.deepEqual(s.requests, ['pull 0 new 0', 'pull 10 ok 10', 'pull 19 ok 19'])
  assert.deepEqual(s.alerts, [])
})

test('after being off it continues from its head', async () => {
  const { s, o, stored } = setup(12)
  await pull(o)
  const log = new EventLog(s.eventsDb, () => T0)
  for (let i = 13; i <= 18; i++) log.append({ at: T0 + i, wakeId: null, source: 'keeper', type: 'note', payload: { i, x: 'same' } })
  log.close()
  s.requests.length = 0
  assert.deepEqual(await pull(o), { status: 'ok', head: 18, added: 6 })
  assert.deepEqual(s.requests, ['pull 12 ok 12'])
  assert.deepEqual(stored(), range(1, 18))
})

test('a missing row is a gap and stops the pull', async () => {
  const { s, o, stored, alertsLog } = setup(25)
  const db = new DatabaseSync(s.eventsDb)
  db.exec('DELETE FROM events WHERE seq = 15')
  db.close()
  const r = await pull(o)
  assert.equal(r.status, 'gap')
  assert.deepEqual(stored(), range(1, 14))
  assert.equal(alertsLog().length, 1)
  assert.match(alertsLog()[0], /^\S+Z gap at seq 15$/)
  assert.equal(s.alerts.length, 1)
})

test('an edited payload is broken', async () => {
  const { s, o, stored } = setup(25)
  const db = new DatabaseSync(s.eventsDb)
  db.exec(`UPDATE events SET payload = '{"i":7,"x":"edited"}' WHERE seq = 7`)
  db.close()
  assert.equal((await pull(o)).status, 'broken')
  assert.deepEqual(stored(), range(1, 6))
})

test("a rewritten but valid chain on the Pi is caught at the mirror's head", async () => {
  const { s, o, stored, alertsLog } = setup(25)
  await pull(o)
  s.eventsDb = pi(25, 5)
  const log = new EventLog(s.eventsDb, () => T0)
  assert.equal(log.verify().ok, true)
  log.close()
  assert.deepEqual(await pull(o), { status: 'rewritten', head: 25, added: 0 })
  assert.deepEqual(stored(), range(1, 25))
  assert.match(alertsLog()[0], / rewritten at seq 25$/)
})

test('a shorter history on the Pi is caught', async () => {
  const { s, o } = setup(25)
  await pull(o)
  s.eventsDb = pi(20)
  assert.equal((await pull(o)).status, 'rewritten')
})

test('the status reaches the Pi on the next pull', async () => {
  const { s, o } = setup(25)
  await pull(o)
  s.eventsDb = pi(25, 5)
  await pull(o)
  await pull(o)
  assert.equal(s.requests.at(-1), 'pull 25 rewritten 25')
  const state = JSON.parse(readFileSync(join(s.eventsDb, '..', 'state.json'), 'utf8'))
  assert.equal(state.status, 'rewritten')
})

test('a failed fetch keeps the last verdict for the next pull', async () => {
  const { s, o } = setup(25)
  await pull(o)
  s.eventsDb = pi(25, 5)
  await pull(o)
  await assert.rejects(pull({ ...o, fetch: async () => { throw new Error('ssh timed out') } }))
  await pull(o)
  assert.equal(s.requests.at(-1), 'pull 25 rewritten 25')
})
