import { test } from 'node:test'
import assert from 'node:assert/strict'
import { openTimes, type Day } from '../src/project-hours.ts'
import { minutesOf, timeOf, type Pace, type Task } from '../src/project-time.ts'

const MIN = 60_000, HOUR = 60 * MIN, T0 = Date.UTC(2026, 11, 24, 12)
const who = (creature: number) => ({ creature, life: 1 })
const task = (n: number, by: number | null, after: number[] = [], over: Partial<Task> = {}): Task => ({ n, who: by === null ? null : who(by), state: 'waits', after, guess: 10, worked: 0, yes: false, ...over })
const pace = (creature: number, minutes: number, guess: number | null = null, usd: number | null = null): Pace => ({ creature, life: 1, ms: minutes * MIN, guess, usd })
const always = () => null
const DAY: Day = { zone: 'UTC', pause: null, parts: [{ start: '08:00', end: '13:00', profile: 'steady' }, { start: '13:00', end: '14:00', profile: 'steady', kind: 'rest' }, { start: '14:00', end: '22:00', profile: 'steady', kind: 'work' }, { start: '22:00', end: '08:00', profile: 'asleep' }] }
const about = (t: ReturnType<typeof timeOf>) => (t.ready!.about - T0) / MIN

test('steps side by side cost no extra time, but one creature does one after the other', () => {
  assert.equal(about(timeOf([task(1, 1), task(2, 2), task(3, 1, [1, 2])], [], always, T0)), 20)
  assert.equal(about(timeOf([task(1, 1), task(2, 1), task(3, 1, [1, 2])], [], always, T0)), 30)
  const t = timeOf([task(1, 1), task(2, 2), task(3, 1, [1, 2])], [], always, T0)
  assert.deepEqual([t.minutes, (t.ready!.soonest - T0) / MIN, (t.ready!.latest! - T0) / MIN], [30, 10, 40])
  assert.deepEqual(t.steps.map((s) => [(s.begins! - T0) / MIN, (s.ends! - T0) / MIN]), [[0, 10], [0, 10], [10, 20]])
})

test('what is done counts no more, what somebody is at counts for the rest of it, and what is left out holds nobody up', () => {
  assert.equal(about(timeOf([task(1, 1, [], { state: 'done' }), task(2, 1, [1], { state: 'working', worked: 4 * MIN }), task(3, 2, [2])], [], always, T0)), 16)
  assert.equal(about(timeOf([task(1, 1, [], { state: 'working', worked: HOUR })], [], always, T0)), 1, 'longer than thought: about to be done')
  assert.equal(about(timeOf([task(1, 1), task(2, 1, [1], { state: 'dropped' }), task(3, 2, [2])], [], always, T0)), 10)
  const none = timeOf([task(1, 1, [], { state: 'done' })], [], always, T0)
  assert.deepEqual([none.ready, none.minutes, none.waits], [null, 0, 0])
})

test('the owner takes no time, but it is said how often it waits for them', () => {
  const t = timeOf([task(1, null), task(2, 1, [1], { yes: true }), task(3, 1, [2], { state: 'asks' }), task(4, 1, [3], { state: 'shown', yes: true })], [], always, T0)
  assert.deepEqual([about(t), t.waits], [20, 4])
})

test('minutes: what was thought, held against how that turned out; else earlier work of the same one; else the usual', () => {
  assert.deepEqual(minutesOf({ who: who(1), guess: 60 }, []), { minutes: 60, from: 'thought' })
  assert.deepEqual(minutesOf({ who: who(1), guess: 60 }, [pace(1, 10, 60), pace(1, 20, 60)]), { minutes: 60, from: 'thought' }, 'two are not enough')
  assert.deepEqual(minutesOf({ who: who(1), guess: 60 }, [pace(2, 10, 60), pace(2, 20, 120), pace(2, 5, 30)]), { minutes: 10, from: 'thought' })
  assert.deepEqual(minutesOf({ who: who(1), guess: null }, [pace(1, 5), pace(1, 9), pace(1, 300), pace(2, 1)]), { minutes: 9, from: 'before' })
  assert.deepEqual(minutesOf({ who: who(1), guess: null }, [pace(2, 5), pace(2, 5), pace(2, 5)]), { minutes: 20, from: 'usual' })
})

test('nobody works in its sleep or its free time, and work goes on after it', () => {
  // 12:00 to 13:00, then 14:00 to 22:00, then from 08:00
  assert.deepEqual(openTimes(DAY, T0).slice(0, 3).map((o) => [(o.from - T0) / HOUR, (o.to - T0) / HOUR]), [[0, 1], [2, 10], [20, 25]])
  assert.equal(about(timeOf([task(1, 1, [], { guess: 90 })], [], () => DAY, T0)), 150)
  assert.equal(about(timeOf([task(1, 1, [], { guess: 11 * 60 })], [], () => DAY, T0)), 22 * 60)
  // the clock there counts, not the one here
  assert.equal((openTimes({ ...DAY, zone: 'Asia/Tokyo' }, T0)[0]!.from - T0) / HOUR, 0)
  assert.equal((openTimes({ ...DAY, zone: 'Asia/Tokyo' }, T0)[0]!.to - T0) / HOUR, 1, '22:00 there is 13:00 here')
})

test('one on pause: until then when that is known, else nothing can be said', () => {
  const on = (until: number | null) => () => ({ ...DAY, parts: [{ start: '00:00', end: '00:00', profile: 'steady' }], pause: { until } })
  assert.equal(about(timeOf([task(1, 1)], [], on(T0 + HOUR), T0)), 70)
  const t = timeOf([task(1, 2), task(2, 1, [1]), task(3, 2, [2])], [], (id) => (id === 1 ? on(null)() : null), T0)
  assert.deepEqual([t.ready, t.away, t.steps.map((s) => s.begins === null)], [null, [1], [false, true, true]])
})

test('what it costs is said only when earlier steps of all of them say so', () => {
  const mine = [pace(1, 1, null, 0.1), pace(1, 1, null, 0.2), pace(1, 1, null, 0.9)]
  assert.equal(timeOf([task(1, 1), task(2, 1)], mine, always, T0).cost, 0.4)
  assert.equal(timeOf([task(1, 1), task(2, 2)], mine, always, T0).cost, null)
})
