import { test } from 'node:test'
import assert from 'node:assert/strict'
import { OnTheWay } from '../src/on-the-way.ts'

test('quitting waits for what changes the house and is still on its way, not for looking, and not for longer than it is given', async () => {
  const w = new OnTheWay()
  assert.equal(await w.idle(10), true, 'nothing is on its way')
  w.began(1, 'GET'); w.began(2, 'HEAD')
  assert.equal(w.count, 0)
  w.began(3, 'POST'); w.began(4, 'PUT')
  assert.equal(w.count, 2)
  const waited = w.idle(2000)
  w.ended(3); w.ended(3); w.ended(99)
  assert.equal(w.count, 1)
  setTimeout(() => w.ended(4), 20)
  assert.equal(await waited, true)
  // one that never ends does not hold the app for ever
  w.began(5, 'DELETE')
  const began = Date.now()
  assert.equal(await w.idle(60), false)
  assert.ok(Date.now() - began < 1000)
  // and a later wait is told when it does end
  const again = w.idle(2000); w.ended(5)
  assert.equal(await again, true)
})
