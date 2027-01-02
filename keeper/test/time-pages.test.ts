import assert from 'node:assert/strict'
import { test } from 'node:test'
// @ts-expect-error a page's module, plain JavaScript
import { clock, date, dayKey, midnight, minuteOf, setZone, when } from '../public/lib/time.js'

test('the clock of the pages: minutes are remembered, for each time zone its own, and seconds still count', () => {
  const at = Date.UTC(2027, 0, 1, 23, 40, 30)
  setZone('UTC')
  assert.deepEqual([clock(at), dayKey(at), minuteOf(at), minuteOf(at + 15_000)], ['23:40', '2027-01-01', 1420.5, 1420.75])
  assert.equal(midnight(at), Date.UTC(2027, 0, 1))
  setZone('Europe/Berlin')
  assert.deepEqual([clock(at), dayKey(at), date(at), minuteOf(at)], ['00:40', '2027-01-02', '2 Jan', 40.5])
  assert.equal(when(at, at + 24 * 3600_000), 'yesterday, 00:40')
  setZone('Asia/Kathmandu')
  assert.equal(clock(at), '05:25')
  // the hour that is there twice
  setZone('Europe/Berlin')
  assert.deepEqual([clock(Date.UTC(2026, 9, 25, 0, 30)), clock(Date.UTC(2026, 9, 25, 1, 30))], ['02:30', '02:30'])
})
