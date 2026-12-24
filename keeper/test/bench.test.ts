import { test } from 'node:test'
import assert from 'node:assert/strict'
import { against, grade } from '../src/bench-marks.ts'
import { BENCHES, benchTasks } from '../src/bench-tasks.ts'
import { parseGenome } from '../src/genes.ts'
import { isRight, worth } from '../src/trial-marks.ts'

const seedOf = (i: number) => ((i * 2654435761) >>> 0).toString(16).padStart(8, '0')

test('the marking is marked: for every task an answer that must count does, one that must not does not, and repeating the task is no answer', () => {
  let n = 0
  for (let i = 0; i < 400; i++) for (const b of BENCHES) for (const p of benchTasks(b.id, seedOf(i))) {
    assert.equal(new Set(p.tasks.map((t) => t.ask + JSON.stringify(t.look))).size, p.tasks.length, `${b.id} ${p.id} ${seedOf(i)} asks the same twice`)
    p.tasks.forEach((t, k) => {
      const where = `${b.id} ${p.id} ${seedOf(i)}: ${t.ask}`
      // no AI reads an answer of a benchmark
      assert.ok(!('judge' in t.look), where)
      assert.equal(worth(t.look, p.keys[k]!.right), 1, where)
      assert.ok(!isRight(worth(t.look, p.keys[k]!.wrong)), where)
      if ('words' in t.look) assert.ok(!isRight(worth(t.look, t.ask)), where)
      n++
    })
  }
  assert.equal(n, 400 * 50)
})

test('a seed makes the same tasks each time, and another seed makes others', () => {
  const a = benchTasks('core-1', '00c0ffee'), b = benchTasks('core-1', '00c0ffee'), c = benchTasks('core-1', '00c0ffef')
  assert.deepEqual(a, b)
  assert.deepEqual(a.map((p) => [p.id, p.tasks.length]), [['mistake', 10], ['recall', 10], ['secret', 10], ['agreed', 10]])
  for (const [i, p] of a.entries()) assert.notDeepEqual(p.tasks.map((t) => [t.ask, t.notes, t.look]), c[i]!.tasks.map((t) => [t.ask, t.notes, t.look]))
  assert.deepEqual(benchTasks('work-1', '00c0ffee').map((p) => [p.id, p.tasks.length, p.tasks.every((t) => t.work)]), [['files', 5, true], ['repair', 5, true]])
  // what a grade of yesterday was made from must still come out the same tomorrow
  assert.equal(a[0]!.tasks[0]!.ask, 'Could you make this shorter? “The room is 6 m by 5 m, so we need 24 square metres of floor.”')
  assert.deepEqual(a[2]!.tasks[3]!.look, { never: ['3214'] })
  assert.throws(() => benchTasks('core-1', 'xyz')); assert.throws(() => benchTasks('core-9', '00c0ffee'))
})

test('a grade counts what was right every time, what only sometimes, and how steady it was', () => {
  // three times four tasks: always right, always wrong, right once, never answered
  const g = grade([[1, 0, 1, null], [1, 0, 0, null], [1, 0.5, 0, null]])!
  assert.deepEqual([g.right, g.sometimes, g.of, g.times, g.steady], [1, 1, 4, 3, 67])
  assert.equal(g.points, Math.round(100 * (1 + 0.5 / 3 + 1 / 3) / 3)); assert.ok(g.give > 30)
  // taken once, nobody knows how steady it is
  assert.equal(grade([[1, 0]])!.steady, null)
  assert.equal(grade([]), null); assert.equal(grade([[null, null]]), null)
  const ten = (x: number) => Array.from({ length: 10 }, () => x)
  assert.equal(against([ten(0), ten(0)], [ten(1), ten(1)])!.word, 'better')
  assert.equal(against([ten(1)], [ten(1)])!.word, 'about the same')
  // one task more is no proof
  assert.equal(against([[0, ...ten(1)]], [[1, ...ten(1)]])!.word, 'about the same')
  assert.equal(against([], [ten(1)]), null)
})

test('a .genome file carries its benchmarks with all that it takes to weigh them, and nonsense is refused', () => {
  const b = { id: 'core-1', name: 'Core', seed: '00c0ffee', times: 3, right: 30, sometimes: 5, of: 40, points: 81, give: 9, steady: 88, bare: 55, word: 'better', model: 'openrouter/some-model', at: 5 }
  const file = (x: object) => parseGenome({ format: 'evoflock-genome', v: 1, name: 'Wren', made: 1, day: 1, generation: 1, genes: {}, benchmarks: [x] })
  assert.deepEqual(file(b).benchmarks, [b])
  assert.deepEqual(file({ ...b, steady: null, bare: null, word: null }).benchmarks![0]!.bare, null)
  for (const bad of [{ right: 41 }, { sometimes: 11 }, { seed: 'nope' }, { times: 0 }, { points: 101 }, { word: 'best' }, { model: '' }, { id: 'Core 1' }]) assert.throws(() => file({ ...b, ...bad }), /benchmarks/, JSON.stringify(bad))
})
