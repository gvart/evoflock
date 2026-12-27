import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { Day } from '../src/project-hours.ts'
import { holdsOf, reachOf } from '../src/reach.ts'

const HOUR = 3_600_000
const T0 = Date.UTC(2026, 11, 24, 12)
// in Berlin: sleep from 22:00 to 06:00, free time from 06:00 to 08:00
const DAY: Day = { zone: 'Europe/Berlin', pause: null, parts: [
  { start: '06:00', end: '08:00', profile: 'steady', kind: 'rest' }, { start: '08:00', end: '22:00', profile: 'steady', kind: 'work' }, { start: '22:00', end: '06:00', profile: 'asleep', kind: 'sleep' }] }
const at = (over: Partial<Parameters<typeof reachOf>[0]> = {}, now = T0) => {
  const r = reachOf({ day: DAY, onCall: false, alone: false, aliveAt: now, ...over }, now)!, h = (t: number | null) => (t === null ? null : (t - now) / HOUR)
  return { now: r.now, why: r.why, until: h(r.until), times: r.times.map((x) => [h(x.from), h(x.to)]), onCall: r.onCall }
}

test('one with an engine from before: a word reaches it at all hours but those for sleep, also in its free time', () => {
  // it is 13:00 there
  assert.deepEqual(at(), { now: true, why: null, until: 9, times: [[0, 9], [17, 24]], onCall: false })
  assert.deepEqual(at({}, T0 + 10 * HOUR), { now: false, why: 'sleep', until: 7, times: [[7, 23]], onCall: false })
})
test('its engine wakes for words at any hour: they reach it in its hours for sleep, but not on pause', () => {
  assert.deepEqual(at({ night: true }, T0 + 10 * HOUR), { now: true, why: null, until: null, times: [[0, 24]], onCall: false })
  assert.equal(at({ night: true, day: { ...DAY, pause: { until: T0 + 10 * HOUR } } }).until, 10)
  assert.equal(at({ night: true, aliveAt: T0 - HOUR }).why, 'stopped')
})
test('what holds back the words is taken only as the engine writes it', () => {
  assert.deepEqual(holdsOf('{"why":"usage","until":5}'), { why: 'usage', until: 5 })
  assert.deepEqual(holdsOf('{"why":"signin","until":null}'), { why: 'signin', until: null })
  assert.deepEqual(holdsOf('{"why":"busy","until":"<b>"}'), { why: 'busy', until: null })
  for (const t of ['', 'null', '[]', '7', '{', '{"why":"other"}', '{"until":3}']) assert.equal(holdsOf(t), null, t)
})
test('on call it is reached at every hour', () => {
  assert.deepEqual(at({ onCall: true }, T0 + 10 * HOUR), { now: true, why: null, until: null, times: [[0, 24]], onCall: true })
})
test('a pause: its hours stay what they are, and a pause that ends in its sleep lasts until it wakes', () => {
  assert.deepEqual(at({ day: { ...DAY, pause: { until: null } } }), { now: false, why: 'pause', until: null, times: [[0, 9], [17, 24]], onCall: false })
  assert.equal(at({ day: { ...DAY, pause: { until: T0 + 3 * HOUR } } }).until, 3)
  assert.equal(at({ day: { ...DAY, pause: { until: T0 + 10 * HOUR } } }).until, 17)
  assert.equal(at({ day: { ...DAY, pause: { until: T0 + 30 * 24 * HOUR } } }).until, 30 * 24)
  assert.equal(at({ onCall: true, day: { ...DAY, pause: { until: T0 + 10 * HOUR } } }).until, 10)
})
test('one whose program stopped, one on its own, one that always sleeps, and one whose hours are not known', () => {
  assert.deepEqual([at({ aliveAt: T0 - HOUR }).why, at({ aliveAt: T0 - HOUR }).now], ['stopped', false])
  assert.equal(at({ aliveAt: null }).now, true)
  assert.deepEqual(at({ alone: true }), { now: false, why: 'alone', until: null, times: [], onCall: false })
  assert.deepEqual(at({ day: { ...DAY, parts: [{ start: '00:00', end: '00:00', profile: 'asleep' }] } }), { now: false, why: 'sleep', until: null, times: [], onCall: false })
  assert.equal(reachOf({ day: null, onCall: false, alone: false, aliveAt: null }, T0), null)
})
