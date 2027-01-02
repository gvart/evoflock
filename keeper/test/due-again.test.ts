import { test } from 'node:test'
import assert from 'node:assert/strict'
import { dueAgain, dueOf, withDue, type Planned } from '../src/due-again.ts'

const HOUR = 3_600_000, DAY = 24 * HOUR, NOW = Date.UTC(2027, 0, 20, 10)
const p = (id: string, due: number, more: Partial<Planned> = {}): Planned => ({ id, due, at: due, fixed: false, ...more })
const days = (m: Map<string, number>) => Object.fromEntries([...m].map(([k, t]) => [k, (t - NOW) / DAY]))

test('what waited too long for a yes gets new days, one after the other at the pace, at its own time of day', () => {
  const at = (d: number, h = 18) => Date.UTC(2027, 0, d, h), three = [p('a', at(5)), p('a2', at(5, 20)), p('b', at(7)), p('c', at(9))]
  const m = dueAgain(three, NOW, 7 * DAY / 3)
  assert.deepEqual([...m].map(([k, t]) => [k, new Date(t).toISOString().slice(5, 16)]), [['a', '01-20T18:00'], ['a2', '01-20T20:00'], ['b', '01-23T18:00'], ['c', '01-26T18:00']])
  // without a pace as far apart as they were planned
  assert.deepEqual(days(dueAgain([p('a', at(5)), p('b', at(6)), p('c', at(7))], NOW, null)), { a: 8 / 24, b: 1 + 8 / 24, c: 2 + 8 / 24 })
  // asked again a minute later nothing moves, and after a further week without a yes all of it does
  const moved = three.map((x) => ({ ...x, at: m.get(x.id)! }))
  assert.equal(dueAgain(moved, NOW + 60_000, 7 * DAY / 3).size, 0)
  const again = dueAgain(moved, NOW + 7 * DAY, 7 * DAY / 3)
  assert.ok([...again.values()].every((t) => t > NOW + 7 * DAY)); assert.equal(again.size, 4)
})
test('a day that was agreed to stays, its other places go with it, and what is planned later makes room', () => {
  const due = NOW - 9 * DAY, a = p('a', due, { at: NOW + 8 * HOUR, fixed: true }), b = p('b', due + 2 * DAY)
  const m = dueAgain([a, p('a2', due), b, p('new', NOW + 2 * DAY)], NOW, 2 * DAY)
  assert.equal(m.has('a'), false); assert.equal(m.get('a2'), NOW + 8 * HOUR)
  assert.ok(m.get('b')! - a.at >= 1.8 * DAY); assert.ok(m.get('new')! - m.get('b')! >= 1.8 * DAY)
  // nothing is late: nothing moves, however close together it was planned
  assert.equal(dueAgain([p('x', NOW + DAY), p('y', NOW + 1.6 * DAY)], NOW, 2 * DAY).size, 0)
})
test('the time of a call is read as it was meant, and only that is changed in it', () => {
  const body = Buffer.from(JSON.stringify({ title: 'Low', publish_at: '2027-01-05T18:00', $files: [{ held: 'f1' }] }))
  assert.equal(dueOf('/tools/post', body, 'Europe/Berlin'), Date.UTC(2027, 0, 5, 17))
  assert.equal(dueOf('/v1/x', body, 'UTC'), null); assert.equal(dueOf('/tools/post', Buffer.from('no'), 'UTC'), null)
  assert.deepEqual(JSON.parse(withDue(body, NOW).toString()), { title: 'Low', publish_at: '2027-01-20T10:00:00.000Z', $files: [{ held: 'f1' }] })
})
