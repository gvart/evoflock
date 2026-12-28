import { test } from 'node:test'
import assert from 'node:assert/strict'
import { makeRoom, tableSize, type Placed } from '../src/whiteboard-room.ts'

const long = 'Runs. You said of the podcast that it is extremely good. Ten languages. Slow here: about twenty seconds of work for one second of speech.'
const over = (a: Placed, b: Placed) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h

test('a table is as large as its words need, and a long column gets more of it', () => {
  const t = { title: 'Ways', cols: ['Way', 'Cost', 'State'], rows: [['A rented machine', 'Free', long]] }
  const s = tableSize(t, 0, true)
  assert.ok(s.fit[2]! > s.fit[0]! && s.fit[0]! > s.fit[1]!, String(s.fit))
  assert.ok(Math.abs(s.fit.reduce((a, b) => a + b, 0) - 1) < 0.001)
  // narrower is higher, and never so narrow that a word has to be broken
  const slim = tableSize(t, 0, false)
  assert.ok(slim.w < s.w && slim.h > s.h)
  assert.equal(tableSize(t, 5000, true).w, 5000)
  // more rows are higher; an empty table still has a size
  assert.ok(tableSize({ ...t, rows: [...t.rows, ...t.rows] }, 0, true).h > s.h)
  assert.ok(tableSize({ title: '', cols: ['', ''], rows: [] }, 0, true).h > 40)
  // a path without a space is broken, not as wide as it is long
  assert.ok(tableSize({ title: '', cols: ['Where'], rows: [['/home/'.repeat(60)]] }, 0, false).w < 400)
})

test('what lies beside and under a thing that grew moves away, and the section grows with it', () => {
  const at = (id: number, kind: string, x: number, y: number, w: number, h: number): Placed => ({ id, kind, x, y, w, h })
  const all = [at(1, 'section', 0, 0, 500, 700), at(2, 'table', 30, 30, 400, 200), at(3, 'table', 30, 240, 400, 200), at(4, 'note', 30, 460, 100, 100),
    at(5, 'section', 560, 0, 300, 300), at(6, 'note', 600, 50, 100, 100), at(7, 'note', 0, 720, 100, 100), at(8, 'note', -300, 0, 100, 100), at(9, 'line', 0, 0, 0, 0)]
  const was = { ...all[1]! }
  Object.assign(all[1]!, { w: 600, h: 500 })
  const moved = makeRoom(all, 2, was).map((i) => i.id).sort()
  assert.deepEqual(moved, [1, 3, 4, 5, 6, 7])
  const by = (id: number) => all.find((i) => i.id === id)!
  for (const [a, b] of [[2, 3], [3, 4], [2, 4], [1, 5], [1, 7]] as const) assert.ok(!over(by(a), by(b)), `${a} and ${b}`)
  assert.equal(by(3).y, 540, 'as far apart as before')
  assert.ok(by(1).w >= 630 && by(1).h >= by(4).y + by(4).h)
  assert.deepEqual([by(6).x - by(5).x, by(6).y - by(5).y], [40, 50], 'what lies in a section goes with it')
  assert.deepEqual([by(8).x, by(8).y], [-300, 0])
})
