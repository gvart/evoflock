import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { EventLog, canonical, hashV2, TRIM_AFTER_MS } from '../src/log.ts'
import { send, parseRequest } from '../src/mirror-send.ts'
import { checkRow } from '../../mirror/chain.ts'

const T0 = 1_800_000_000_000
const sha = (s: string) => createHash('sha256').update(s).digest('hex')

test("events made by EventLog (v1 and v2, trimmed and not) pass the mirror's checkRow", () => {
  const path = join(mkdtempSync(join(tmpdir(), 'keeper-compat-')), 'events.db')
  let now = T0
  new EventLog(path, () => now).close() // create the schema
  // a Stage 2 (v1) row and a first-build v2 row, written as those builds wrote them
  const raw = new DatabaseSync(path)
  const ZERO = '0'.repeat(64)
  const v1 = { at: T0, wakeId: 1, source: 'creature', type: 'said', payload: { text: 'hi' } }
  const h1 = sha(ZERO + canonical(v1))
  raw.prepare('INSERT INTO events (at, wake_id, source, type, payload, prev, hash) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(v1.at, v1.wakeId, v1.source, v1.type, JSON.stringify(v1.payload), ZERO, h1)
  const v2a = { at: T0 + 1, wakeId: null, source: 'host' as const, type: 'note', payload: [1, 'x'] }
  const ps = sha(canonical(v2a.payload))
  const h2 = hashV2(h1, v2a, ps)
  raw.prepare('INSERT INTO events (at, wake_id, source, type, payload, prev, hash, payload_sha) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .run(v2a.at, null, v2a.source, v2a.type, JSON.stringify(v2a.payload), h1, h2, ps)
  raw.prepare('INSERT OR REPLACE INTO meta (id, seq, hash) VALUES (1, 2, ?)').run(h2)
  raw.close()

  const log = new EventLog(path, () => now)
  log.append({ at: T0 + 2, wakeId: 3, source: 'keeper', type: 'big', payload: { blob: 'é'.repeat(5000) } })
  log.append({ at: T0 + 3, wakeId: null, source: 'keeper', type: 'small', payload: { b: 2, a: [null, true, 1.5] } })
  log.append({ at: T0 + 4, wakeId: null, source: 'keeper', type: 'none', payload: undefined })
  now = T0 + TRIM_AFTER_MS + 1
  assert.equal(log.trim(now), 1)
  assert.equal(log.verify().ok, true)

  const lines: string[] = []
  send({ eventsDb: path, stateFile: join(path, '..', 'state.json'), req: parseRequest('pull 0')!, now: () => now, client: null, out: (l) => { lines.push(l) } })
  const rows = lines.slice(0, -1).map((l) => JSON.parse(l))
  assert.equal(rows.length, 5)
  assert.equal(rows[2].trimmed, 1)
  let prev = ZERO
  for (const r of rows) {
    assert.equal(checkRow(prev, r, now), true, `seq ${r.seq}`)
    prev = r.hash
  }
  // and a trimmed row younger than 90 days, or an altered one, does not pass
  assert.equal(checkRow(rows[1].hash, rows[2], T0 + 5), false)
  assert.equal(checkRow(rows[0].hash, { ...rows[1], type: 'other' }, now), false)
  assert.equal(checkRow(ZERO, { ...rows[0], payload: '{"text":"ho"}' }, now), false)
  log.close()
})
