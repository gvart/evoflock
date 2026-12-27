import { test } from 'node:test'
import assert from 'node:assert/strict'
import { calm } from '../src/calm.ts'

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))

test('work asked for twice is done once, also when it is asked for again before or while it runs', async () => {
  const later = calm(5), a = {}, b = {}, did: string[] = []
  later(a, () => did.push('a, never'))
  // the same again, before its time: one timer stays one
  later(a, () => { did.push('a'); later(b, () => { did.push('b'); later(b, () => did.push('b again')) }) })
  await wait(60)
  assert.deepEqual(did, ['a', 'b', 'b again'])
  later(a, () => did.push('a later'))
  await wait(30)
  assert.equal(did.at(-1), 'a later')
})

test('one piece that fails does not keep the next from its turn', async (t) => {
  const said = t.mock.method(console, 'error', () => {}), later = calm(5), did: string[] = []
  later({}, () => { throw new Error('the log is closed') })
  later({}, () => did.push('next'))
  assert.deepEqual(did, [], 'nobody waits for it')
  await wait(40)
  assert.deepEqual([did, said.mock.callCount()], [['next'], 1])
})
