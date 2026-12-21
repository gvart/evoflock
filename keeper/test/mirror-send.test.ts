import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { EventLog } from '../src/log.ts'
import { parseRequest, send } from '../src/mirror-send.ts'

const T0 = 1_800_000_000_000

function world(n: number) {
  const dir = mkdtempSync(join(tmpdir(), 'keeper-mirror-'))
  const eventsDb = join(dir, 'events.db')
  const log = new EventLog(eventsDb, () => T0)
  for (let i = 1; i <= n; i++) log.append({ at: T0 + i, wakeId: null, source: 'keeper', type: 'note', payload: { i } })
  const lines: string[] = []
  return { dir, eventsDb, log, stateFile: join(dir, 'state.json'), lines, out: (l: string) => { lines.push(l) } }
}

test('only "pull N" with an optional status is accepted', () => {
  for (const bad of ['pull 5; rm -rf /', 'pull -1', 'pull 5 ok', '', undefined, 'pull 5 ok 5 x', 'pull 1234567890123456', ' pull 5', 'pull 5\n']) {
    assert.equal(parseRequest(bad), null, String(bad))
  }
  assert.deepEqual(parseRequest('pull 0'), { after: 0, status: 'ok', verified: 0 })
  assert.deepEqual(parseRequest('pull 12 broken 11'), { after: 12, status: 'broken', verified: 11 })
})

test('rows from the anchor onward are streamed with an end line', () => {
  const w = world(10)
  send({ eventsDb: w.eventsDb, stateFile: w.stateFile, req: parseRequest('pull 4')!, now: () => T0, client: null, out: w.out })
  const rows = w.lines.map((l) => JSON.parse(l))
  assert.deepEqual(rows.slice(0, -1).map((r) => r.seq), [4, 5, 6, 7, 8, 9, 10])
  assert.deepEqual(rows.at(-1), { end: true, head: 10, more: false })
  const r = rows[0]
  const stored = w.log.db.prepare('SELECT * FROM events WHERE seq = 4').get() as Record<string, unknown>
  assert.deepEqual(r, {
    seq: 4, at: stored.at, wakeId: null, source: 'keeper', type: 'note', payload: stored.payload, payloadSha: stored.payload_sha,
    payloadBytes: stored.payload_bytes, recordedAt: stored.recorded_at, trimmed: 0, prev: stored.prev, hash: stored.hash,
  })
  w.lines.length = 0
  send({ eventsDb: w.eventsDb, stateFile: w.stateFile, req: parseRequest('pull 0')!, now: () => T0, client: null, out: w.out })
  assert.equal(JSON.parse(w.lines[0]).seq, 1)
})

test('the batch limit sets more', () => {
  const w = world(10)
  send({ eventsDb: w.eventsDb, stateFile: w.stateFile, req: parseRequest('pull 4')!, now: () => T0, client: null, out: w.out, limit: 3 })
  const rows = w.lines.map((l) => JSON.parse(l))
  assert.deepEqual(rows.slice(0, -1).map((r) => r.seq), [4, 5, 6])
  assert.deepEqual(rows.at(-1), { end: true, head: 10, more: true })
})

test("the mirror's status is written to the state file", () => {
  const w = world(3)
  send({ eventsDb: w.eventsDb, stateFile: w.stateFile, req: parseRequest('pull 3 gap 2')!, now: () => T0 + 5, client: '192.0.2.7', out: w.out })
  assert.deepEqual(JSON.parse(readFileSync(w.stateFile, 'utf8')), { at: T0 + 5, status: 'gap', verified: 2, client: '192.0.2.7' })
  assert.deepEqual(readdirSync(w.dir).filter((f) => f.includes('.tmp')), [])
})
