import assert from 'node:assert/strict'
import { test } from 'node:test'
// @ts-expect-error a page's own file, without types
import { amount } from '../public/lib/amount.js'

test('an amount is read the way people type it', () => {
  for (const [s, n] of [['2', 2], ['2.50', 2.5], ['2,50', 2.5], ['$ 3', 3], ['3$', 3], ['.5', 0.5], ['5.', 5], ['1,200', 1200], ['$1,200.50', 1200.5], ['1.200,50', 1200.5], ['1 200', 1200], ['1.200.000', 1_200_000], ['0,125', 0.125], ['0', 0], ['1200', 1200]] as const) assert.equal(amount(s), n, s)
  for (const s of ['', ' ', 'much', '-1', '1,2,3', '2 50', '1e3', null, undefined]) assert.equal(amount(s), null, String(s))
  // a price may have more places than cents; a limit or a budget has none
  assert.equal(amount('1.125'), 1.125)
  assert.equal(amount('1.200', { whole: true }), 1200)
  assert.equal(amount('0.125', { whole: true }), 0.125)
})
