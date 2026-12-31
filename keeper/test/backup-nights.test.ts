import { test } from 'node:test'
import assert from 'node:assert/strict'

const HOUR = 3_600_000, DAY = 24 * HOUR
const { setZone } = await import('../public/lib/time.js' as string)
const { nights, nightWords } = await import('../public/pages/nights.js' as string)
setZone('UTC')
const NOW = Date.UTC(2026, 11, 31, 10), night = (ago: number, h = 4) => Date.UTC(2026, 11, 31, h, 3) - ago * DAY
const n = (ago: number[], o: object = {}) => ({ hour: 4, running: null, failed: null, copies: ago.map((a) => ({ at: night(a) })), ...o })

test('the last nights: one piece each, and none for the nights before the first copy', () => {
  assert.deepEqual(nights(n([]), NOW), [])
  assert.deepEqual(nights(n([0, 1, 2]), NOW), ['ok', 'ok', 'ok'])
  assert.deepEqual(nights(n([0, 1, 3]), NOW), ['ok', 'no', 'ok', 'ok'])
  // more than a week: only the last seven, as older copies are thinned out
  assert.deepEqual(nights(n([0, 1, 2, 3, 4, 5, 6, 13, 20]), NOW), Array(7).fill('ok'))
})
test('the last night may still come: it is no failure before one was tried', () => {
  assert.deepEqual(nights(n([1, 2]), NOW), ['ok', 'ok', ''])
  assert.deepEqual(nights(n([1, 2], { running: {} }), NOW), ['ok', 'ok', 'go'])
  assert.deepEqual(nights(n([1, 2], { failed: {} }), NOW), ['ok', 'ok', 'no'])
  // at two in the morning tonight's is not due yet
  assert.deepEqual(nights(n([1, 2]), Date.UTC(2026, 11, 31, 2)), ['ok', 'ok'])
})
test('in words', () => {
  assert.equal(nightWords([]), 'Not saved yet')
  assert.equal(nightWords(['ok']), 'The first copy is there')
  assert.equal(nightWords(['ok', 'ok', '']), '2 nights in a row')
  assert.equal(nightWords(['ok', 'no', 'ok']), '2 of the last 3 nights')
})
