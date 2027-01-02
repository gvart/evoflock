// A disk without room: it is said as that, before and when it happens, and the chat can still be read.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { diskTrouble, FULL, isFull, wentWrong } from '../src/full.ts'
import { plainReason } from '../src/settings.ts'
import { Chat } from '../src/chat.ts'

const filled = (): unknown => {
  const db = new DatabaseSync(':memory:')
  db.exec('CREATE TABLE t (x); PRAGMA max_page_count = 2')
  try { db.exec("INSERT INTO t VALUES (zeroblob(100000))") } catch (err) { return err } finally { db.close() }
  throw new Error('it had room')
}
test('a full disk is known by what the system, a database and another program say', () => {
  for (const err of [Object.assign(new Error('x'), { code: 'ENOSPC' }), filled(), Object.assign(new Error('disk I/O error'), { errcode: 4874 }), new Error('Error: ENOSPC: no space left on device, write')]) { assert.equal(isFull(err), true); assert.equal(plainReason(err), FULL) }
  for (const err of [null, undefined, 'x', new Error('no'), Object.assign(new Error('disk I/O error'), { errcode: 10 }), Object.assign(new Error('x'), { code: 'ENOENT' })]) assert.equal(wentWrong(err, 'other'), 'other')
})
test('its person hears of it while there is still some room', () => {
  assert.equal(diskTrouble('/', () => 2e9), null)
  assert.match(diskTrouble('/', () => 1.2e9)!, /^The disk of this computer has only 1\.2 GB left\. Without room /)
  assert.match(diskTrouble('/', () => 400e6)!, /only 400 MB left/)
  assert.match(diskTrouble('/', () => 0)!, /^The disk of this computer is full\. /)
  assert.equal(diskTrouble('/', () => { throw new Error('not here') }), null)
})
test('the room of one alone is only read once it is there, and an undone step says why it was undone', () => {
  const ch = new Chat(':memory:', () => 1, { ids: () => [1], life: () => ({ id: 1, alone: false }), name: () => 'Alba' } as never), db = (ch as unknown as { db: DatabaseSync }).db
  const id = ch.roomWith(1)
  db.exec('PRAGMA query_only = 1')
  assert.equal(ch.roomWith(1), id)
  db.exec('PRAGMA query_only = 0')
  // a database that is full has taken the step back by itself
  const tx = (ch as unknown as { tx(fn: () => void): void }).tx.bind(ch)
  assert.throws(() => tx(() => { db.exec('ROLLBACK'); throw Object.assign(new Error('database or disk is full'), { errcode: 13 }) }), /disk is full/)
})
