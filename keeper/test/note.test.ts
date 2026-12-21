import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { EventLog } from '../src/log.ts'
import { note } from '../src/note.ts'

test('an owner-update note is appended and verifies', () => {
  const db = join(mkdtempSync(join(tmpdir(), 'keeper-note-')), 'events.db')
  note(db, 'owner-update', 'host upgrade', () => 1_800_000_000_000)
  const log = new EventLog(db)
  const [e] = log.since(0, 10)
  assert.equal(e.source, 'keeper')
  assert.equal(e.type, 'owner-update')
  assert.deepEqual(e.payload, { text: 'host upgrade' })
  assert.equal(e.at, 1_800_000_000_000)
  assert.equal(log.verify().ok, true)
  assert.throws(() => note(db, 'note', 'x'), /type/)
})
