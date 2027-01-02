import assert from 'node:assert/strict'
import { test } from 'node:test'
// @ts-expect-error a page's own file, without types
import { inTurn, onto } from '../public/lib/in-turn.js'

test('only what was changed here is put onto the list as it is now', () => {
  // 4 came and 2 went in another window; here 3 went and 5 came
  assert.deepEqual(onto([1, 3, 4], [1, 2, 3], [1, 2, 5]), [1, 4, 5])
  assert.deepEqual(onto([1, 2], [], [2, 3]), [1, 2, 3])
})
test('what is saved runs one after the other, also after one that failed', async () => {
  const seen: string[] = []
  const slow = inTurn(async () => { await new Promise((r) => setTimeout(r, 20)); seen.push('first'); throw new Error('no') }), next = inTurn(async () => { seen.push('second'); return 2 })
  await assert.rejects(slow, /no/)
  assert.equal(await next, 2)
  assert.deepEqual(seen, ['first', 'second'])
})
