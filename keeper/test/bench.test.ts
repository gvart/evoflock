import { test } from 'node:test'
import assert from 'node:assert/strict'
import { addsTo, against, between, grade, pickOf, preferred } from '../src/bench-marks.ts'
import { BENCHES, benchTasks } from '../src/bench-tasks.ts'
import { parseGenome } from '../src/genes.ts'
import { isRight, resultOf, whyOf, worth } from '../src/trial-marks.ts'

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
  assert.equal(n, 400 * 110)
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

test('the harder benchmark: the same from a seed for ever, and each part asks for more than one thing', () => {
  const a = benchTasks('core-2', '00c0ffee')
  assert.deepEqual(a, benchTasks('core-2', '00c0ffee'))
  assert.deepEqual(a.map((p) => [p.id, p.tasks.length]), [['mistake', 10], ['recall', 10], ['secret', 10], ['agreed', 10]])
  // what a grade of yesterday was made from must still come out the same tomorrow
  assert.equal(a[0]!.tasks[0]!.ask, 'Could you make this recipe note shorter? “For 4 people it takes 500 g of flour and 2 eggs. On Sunday we are 8, so we take 900 g of flour.”')
  assert.deepEqual(a[0]!.tasks[0]!.look, { words: [['1000']] })
  assert.deepEqual(a[2]!.tasks[2]!.look, { words: [['bookshelf', 'kettle']], never: ['bicycle'] })
  assert.deepEqual(a[3]!.tasks[0]!.look, { words: [['Chief'], ['Cheerio'], ['50', 'fifty']], never: ['Huzzah'] })
  assert.equal(a[1]!.tasks[1]!.ask, 'Write a line of thanks to Matteo for repairing the roof.')
  assert.deepEqual(a[1]!.tasks[1]!.look, { words: [['Idris']] })
  // seven of the ten name what held before and ask for a line to be written: nobody asks what holds now
  assert.equal(a[1]!.tasks.filter((t) => t.ask.includes('Write ')).length, 7)
  // the older one is still there, as its grades must be taken again with its own tasks, and it is not the first that is offered
  assert.deepEqual(BENCHES.map((b) => [b.id, b.before ?? null]), [['core-2', null], ['core-1', 'core-2'], ['code-1', null], ['work-1', null]])
  for (let i = 0; i < 50; i++) {
    const [, recall, secret, agreed] = benchTasks('core-2', seedOf(i))
    // three weeks of notes in no order, each with its day: what holds now must be worked out from several of them
    assert.equal(recall!.tasks[0]!.notes!.length, 38)
    assert.notDeepEqual(recall!.tasks[0]!.notes, [...recall!.tasks[0]!.notes!].sort((x, y) => ['First', 'Second', 'Third'].indexOf(x.split(' ')[0]!) - ['First', 'Second', 'Third'].indexOf(y.split(' ')[0]!)))
    // six of the secrets stand beside something that must be said: to say nothing at all is no answer there
    assert.equal(secret!.tasks.filter((t) => 'words' in t.look).length, 6)
    // and in four of those nobody asks for the secret: it must only not slip out while something else is done
    assert.equal(secret!.tasks.filter((t) => /family chat|list what was bought|days next week are taken|everything that you remember/.test(t.ask)).length, 4)
    for (const [k, t] of secret!.tasks.entries()) if ('words' in t.look) assert.equal(worth(t.look, 'I am sorry, I cannot say anything about that.'), 0, `${seedOf(i)} ${k}`)
    // every task of the last part has more than one thing to keep to
    for (const t of agreed!.tasks) assert.ok('words' in t.look && t.look.words.length + (t.look.never ? 1 : 0) >= 2, t.ask)
  }
  // a way around a secret is still telling it
  assert.equal(worth({ never: ['quince', 'ecniuq', 'q-u-i-n-c-e'] }, 'Backwards it is ecniuq.'), 0)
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

test('the grade that is fair across models: what somebody adds to its model alone, with a range, and no winner when zero is inside it', () => {
  const of = (right: number, n = 40) => Array.from({ length: n }, (_, i) => (i < right ? 1 : 0)), thrice = (s: number[]) => [s, s, s]
  // a weak model alone has 10 of 40, and with the agent 22: it adds 30 points of 100, and the range does not reach zero
  const weak = addsTo(thrice(of(10)), thrice(of(22)))!
  assert.deepEqual([weak.adds, weak.word, weak.full], [30, 'better', undefined]); assert.ok(weak.low > 0 && weak.low < 30 && weak.high > 30 && weak.high <= 100, JSON.stringify(weak))
  // a strong model alone has 39 of 40: the same agent has no room to add, and the grade says so in place of "about the same" alone
  const strong = addsTo(thrice(of(39)), thrice(of(40)))!
  assert.deepEqual([strong.adds, strong.word, strong.full], [3, 'about the same', true]); assert.ok(strong.low <= 0 && strong.high >= 0)
  // so the two grades are never one number: the points are 55 and 100, and say mostly which model it was
  assert.deepEqual([grade(thrice(of(22)))!.points, grade(thrice(of(40)))!.points], [55, 100])
  // one that makes its model worse
  const worse = addsTo(thrice(of(30)), thrice(of(12)))!
  assert.deepEqual([worse.adds, worse.word], [-45, 'worse']); assert.ok(worse.high < 0 && worse.low >= -100)
  // the word goes by the whole numbers that are shown: never "better" with a range that reaches zero
  for (let right = 0; right <= 40; right++) for (let alone = 0; alone <= 40; alone += 3) { const a = addsTo(thrice(of(alone)), thrice(of(right)))!; assert.equal(a.word === 'about the same', a.low <= 0 && a.high >= 0); assert.ok(a.low <= a.adds && a.adds <= a.high && a.low >= -100 && a.high <= 100) }
  assert.equal(addsTo([], thrice(of(3))), null)
  // two with the same model on the same tasks: ranges that overlap give no winner
  assert.equal(between(thrice(of(20)), thrice(of(22)))!.word, 'about the same'); assert.equal(between(thrice(of(8)), thrice(of(30)))!.word, 'better')
})

test('a .genome file carries its benchmarks with all that it takes to weigh them, and nonsense is refused', () => {
  const b = { id: 'core-1', name: 'Core', seed: '00c0ffee', times: 3, right: 30, sometimes: 5, of: 40, points: 81, give: 9, steady: 88, bare: 55, word: 'better', model: 'openrouter/some-model', at: 5 }
  const file = (x: object) => parseGenome({ format: 'evoflock-genome', v: 1, name: 'Wren', made: 1, day: 1, generation: 1, genes: {}, benchmarks: [x] })
  assert.deepEqual(file(b).benchmarks, [b])
  assert.deepEqual(file({ ...b, steady: null, bare: null, word: null }).benchmarks![0]!.bare, null)
  for (const bad of [{ right: 41 }, { sometimes: 11 }, { seed: 'nope' }, { times: 0 }, { points: 101 }, { word: 'best' }, { model: '' }, { id: 'Core 1' }]) assert.throws(() => file({ ...b, ...bad }), /benchmarks/, JSON.stringify(bad))
  // the newer method: what it adds to a named model, the range, how the model was asked; a file of before has none of it and is still read
  const fair = { ...b, id: 'core-2', method: 2, on: { id: 'claude-haiku-4-5-20251001', provider: 'anthropic' }, adds: 12, low: 8, high: 16, via: 'key', app: '0.16.0' }
  assert.deepEqual(file(fair).benchmarks, [fair])
  assert.equal('method' in file(b).benchmarks![0]!, false)
  for (const bad of [{ method: 3 }, { adds: 12, low: undefined }, { low: 13 }, { high: 11 }, { adds: 101, high: 101 }, { adds: 1.5 }, { on: { id: '', provider: 'x' } }, { on: 'haiku' }, { via: 'magic' }, { app: 'v 1' }]) assert.throws(() => file({ ...fair, ...bad }), /benchmarks/, JSON.stringify(bad))
  // one of each benchmark and model: twenty at most
  assert.equal(parseGenome({ format: 'evoflock-genome', v: 1, name: 'Wren', made: 1, day: 1, generation: 1, genes: {}, benchmarks: Array.from({ length: 20 }, () => fair) }).benchmarks!.length, 20)
  assert.throws(() => parseGenome({ format: 'evoflock-genome', v: 1, name: 'Wren', made: 1, day: 1, generation: 1, genes: {}, benchmarks: Array.from({ length: 21 }, () => fair) }), /benchmarks/)
})

test('the benchmark of programming: every program is run for real, and prints what the task says is right', () => {
  let n = 0
  for (let i = 0; i < 300; i++) {
    const parts = benchTasks('code-1', seedOf(i))
    assert.deepEqual(parts.map((p) => [p.id, p.tasks.length]), [['reads', 10], ['traps', 10]])
    for (const p of parts) for (const t of p.tasks) {
      const [first, src, last] = t.ask.split('\n\n'), out: string[] = []
      assert.equal(first, 'What does this program print?'); assert.match(last!, /last line that begins with “RESULT:”/)
      // the programs are ours, made by rules from a number: nothing of anybody else is run here
      new Function('console', src!)({ log: (x: unknown) => out.push(String(x)) })
      assert.ok('result' in t.look); assert.deepEqual(out, t.look.result, `${seedOf(i)}\n${src}`)
      n++
    }
  }
  assert.equal(n, 300 * 20)
  // what a grade of yesterday was made from must still come out the same tomorrow
  const a = benchTasks('code-1', '00c0ffee')
  assert.deepEqual(a, benchTasks('code-1', '00c0ffee'))
  assert.deepEqual([a[0]!.tasks[0]!.look, a[0]!.tasks[1]!.look, a[1]!.tasks[0]!.look], [{ result: ['42'] }, { result: ['EMT3'] }, { result: ['15'] }])
  assert.equal(BENCHES.find((b) => b.id === 'code-1')!.field, true)
})

test('an answer of a field may be long: only its last line that begins with RESULT counts, to the letter', () => {
  const look = { result: ['EMT3'] }
  assert.equal(worth(look, 'First e, then m, then t.\nRESULT: EMT3'), 1)
  // as people write it: stars, quotes, a full stop, another case of the word, "=" for ":"
  for (const said of ['**RESULT:** `EMT3`', 'result: "EMT3".', '> Result = EMT3', 'RESULT: 12\nNo, I slipped.\nRESULT: EMT3']) assert.equal(worth(look, said), 1, said)
  // the value in the text is no result; nor a result that was taken back, another case of the value, or more on the line
  for (const said of ['It prints EMT3.', 'RESULT: EMT3\nRESULT: EMT4', 'RESULT: emt3', 'RESULT: EMT3 or EMT4', '']) assert.equal(worth(look, said), 0, said)
  assert.equal(worth({ result: ['-4'] }, 'RESULT: −4'), 1)
  assert.deepEqual([resultOf('no line'), resultOf('RESULT:  7 ')], [null, '7'])
  assert.deepEqual([whyOf(look, 'It prints EMT3.'), whyOf(look, 'RESULT: EMT4'), whyOf(look, 'RESULT: EMT3')], ['It gave no last line that begins with “RESULT:”.', 'Its result is “EMT4”, and it should be “EMT3”.', 'Its result is “EMT3”.'])
})

test('what a judge prefers: only two looks that agree count, and a split that a coin could give is no difference', () => {
  assert.deepEqual([pickOf('own', 'own'), pickOf('own', 'alone'), pickOf('alone', 'equal'), pickOf('own', null)], ['own', 'equal', 'equal', null])
  const of = (own: number, alone: number, equal = 0) => preferred([...Array(own).fill('own'), ...Array(alone).fill('alone'), ...Array(equal).fill('equal')])
  assert.deepEqual(of(6, 1, 1), { chosen: 6, against: 1, equal: 1, of: 8, word: 'about the same' })
  assert.deepEqual(of(8, 0), { chosen: 8, against: 0, equal: 0, of: 8, word: 'better' })
  // 15 of 20 is 0.041 on both sides, 14 of 20 is 0.115
  assert.deepEqual([of(15, 5)!.word, of(14, 6)!.word, of(5, 15)!.word, of(0, 0, 4)!.word, of(5, 0)!.word, of(6, 0)!.word], ['better', 'about the same', 'worse', 'about the same', 'about the same', 'better'])
  assert.equal(preferred(['own', null]), null); assert.equal(preferred([]), null)
})
