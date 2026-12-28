import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { asksOf, benchOf, briefsOf, isBad, packBriefs, packTasks, readPack } from '../src/bench-pack.ts'
import { isRight, worth } from '../src/trial-marks.ts'

const TEXT = readFileSync(new URL('./fixtures/example-1.bench', import.meta.url), 'utf8')
const seedOf = (i: number) => ((i * 2654435761) >>> 0).toString(16).padStart(8, '0')
const changed = (f: (p: any) => void): string => { const p = JSON.parse(TEXT); f(p); return JSON.stringify(p) }
const refused = (text: string, says: RegExp) => assert.throws(() => readPack(text, ['core-2']), (e) => isBad(e) && says.test((e as Error).message), String(says))

test('a pack is read: what it is, how many tasks a run asks, and a checksum of the file as it came', () => {
  const { pack, sum } = readPack(TEXT)
  assert.equal(pack.id, 'example-1')
  assert.equal(pack.category, 'music')
  assert.equal(asksOf(pack), 5)
  assert.match(sum, /^[0-9a-f]{16}$/)
  assert.equal(readPack(TEXT).sum, sum)
  // one more space is another file: its results are not those of this pack
  assert.notEqual(readPack(TEXT + ' ').sum, sum)
  assert.deepEqual(benchOf(pack), { id: 'example-1', name: pack.name, about: pack.about, field: true, parts: [{ id: 'keys', name: 'Knows the keys', about: 'Relative keys and key signatures.' }, { id: 'counts', name: 'Counts bars', about: 'How long a piece is. A long answer is fine; its last line counts.' }] })
})

test('the same seed gives the same tasks, another seed gives others, and every task is marked right by its own rule', () => {
  const { pack } = readPack(TEXT), asks = new Set<string>(), firsts = new Set<string>()
  for (let i = 0; i < 300; i++) {
    const l = packTasks(pack, seedOf(i))
    assert.deepEqual(packTasks(pack, seedOf(i)), l)
    assert.deepEqual(l.map((p) => p.tasks.length), [3, 2])
    firsts.add(l[0]!.tasks.map((t) => t.ask).join('|'))
    for (const p of l) {
      assert.equal(new Set(p.tasks.map((t) => t.ask)).size, p.tasks.length)
      p.tasks.forEach((t, k) => {
        assert.ok(!/\{who\}|\{what\}/.test(t.ask + p.keys[k]!.right), t.ask)
        assert.equal(worth(t.look, p.keys[k]!.right), 1, t.ask)
        assert.ok(!isRight(worth(t.look, p.keys[k]!.wrong)), t.ask)
        asks.add(t.ask)
      })
    }
  }
  // three keys questions and both ways of the fourth, and two counting tasks with three names and two dances
  assert.equal(asks.size, 5 + 2 * 3 * 2)
  assert.ok(firsts.size > 20, `only ${firsts.size} different first parts in 300 runs`)
  assert.throws(() => packTasks(pack, 'nope'))
})

test('a pack whose rule gets its own answers wrong is refused, with the place', () => {
  refused(changed((p) => { p.parts[0].tasks[0].right = 'It is E minor.' }), /part 1, task 1: its rule does not count the answer in "right" as right/)
  refused(changed((p) => { p.parts[0].tasks[1].wrong = 'Not G major but D major.' }), /part 1, task 2: its rule counts the answer in "wrong" as right/)
  refused(changed((p) => { p.parts[0].tasks[3].any[1].right = 'A major.' }), /part 1, task 4, way 2/)
  // the answer stands in the question: whoever repeats the question would be right
  refused(changed((p) => { p.parts[0].tasks[2].ask = 'Is it F major that has one flat?' }), /the question itself/)
  // a value of a blank that breaks the rule is found, though it is not the first
  refused(changed((p) => { p.parts[1].tasks[0] = { ask: 'Which dance in three is slow and turns?', look: { words: [['{what}']] }, right: 'A {what}.', wrong: 'A minuet, I think.' } }), /part 2, task 1: its rule counts the answer in "wrong" as right \(with what = minuet\)/)
})

test('what is no pack is refused: a program, an AI as marker, a name of the app, unknown fields, too much', () => {
  refused('print("hello")', /not JSON/)
  refused('{"id":"x-1"}', /must begin with "pack": 1/)
  refused(changed((p) => { p.id = 'core-2' }), /benchmark of the app/)
  refused(changed((p) => { p.id = 'Music' }), /end in a number/)
  refused(changed((p) => { p.category = 'cooking' }), /category: must be one of: team, /)
  refused(changed((p) => { p.parts[0].tasks[0].look = { judge: 'Is it nice?' } }), /only rules mark its tasks/)
  refused(changed((p) => { p.run = 'rm -rf' }), /unknown fields: run/)
  refused(changed((p) => { p.parts[0].tasks[0].script = 'x' }), /unknown fields: script/)
  refused(changed((p) => { p.parts[0].take = 9 }), /take: must be a whole number from 1 to 4/)
  refused(changed((p) => { p.parts[1].id = 'keys' }), /no part may have the id of another/)
  refused(changed((p) => { p.parts[0].tasks[0].ask = 'Which key\u202e is that?' }), /cannot be seen/)
  refused(changed((p) => { p.parts[0].tasks = Array.from({ length: 150 }, (_, i) => ({ ask: `Say the word number ${i}.`, look: { words: [[`w${i}x`]] }, right: `w${i}x`, wrong: 'no' })); delete p.parts[0].take }), /asks 152 tasks in one run; at most 100/)
  refused('x'.repeat(400_001), /at most 400000 letters/)
})

test('braces that the part does not name as a blank stay as they are', () => {
  const { pack } = readPack(changed((p) => { p.parts[1].tasks[1] = { ask: 'What does `const o = {who}; f({x})` mean for {who}? End with RESULT:', look: { result: ['ok'] }, right: 'RESULT: ok', wrong: 'RESULT: no' } }))
  const t = packTasks(pack, '00c0ffee')[1]!.tasks.find((x) => x.ask.includes('f({x})'))!
  assert.match(t.ask, /const o = (Mira|Tomas|Ines); f\(\{x\}\)` mean for (Mira|Tomas|Ines)\?/)
})

test('a part with briefs is work that no rule marks: it is kept apart from the tasks, and a pack of briefs alone is refused', () => {
  const withBriefs = changed((p) => { p.parts.push({ id: 'writes', name: 'Writes a melody', about: 'Short pieces as notes in text.', take: 2, briefs: [{ ask: 'Write an 8-bar melody in D minor for a slow walk home in the rain, in ABC notation.', good: 'It has a shape one can sing back.' }, { ask: 'Write a 4-bar fanfare in C major in ABC notation.', good: 'It sounds like an opening.' }, { ask: 'Write a lullaby of 8 bars in ABC notation.', good: 'It is calm and simple.' }] }) })
  const { pack } = readPack(withBriefs)
  assert.deepEqual([asksOf(pack), briefsOf(pack), benchOf(pack).parts.map((x) => x.id), packTasks(pack, '00c0ffee').map((x) => x.id)], [5, 2, ['keys', 'counts'], ['keys', 'counts']])
  const l = packBriefs(pack, '00c0ffee')
  assert.deepEqual([l.length, l.every((b) => b.part === 'writes' && b.good.length > 0), packBriefs(pack, '00c0ffee')], [2, true, l])
  assert.ok(new Set(Array.from({ length: 40 }, (_, i) => packBriefs(pack, seedOf(i)).map((b) => b.ask).join('|'))).size > 3)
  refused(changed((p) => { p.parts[0].briefs = [{ ask: 'x', good: 'y' }] }), /either tasks, which rules mark, or briefs/)
  refused(changed((p) => { p.parts = [{ id: 'writes', name: 'W', about: 'A', briefs: [{ ask: 'Write a tune.', good: 'It is a tune.' }] }] }), /briefs alone are not possible yet/)
  refused(changed((p) => { p.parts.push({ id: 'writes', name: 'W', about: 'A', briefs: [{ ask: 'Write a tune.', good: 'Fine.' }, { ask: 'Write a tune.', good: 'Good.' }] }) }), /same brief twice/)
  refused(changed((p) => { p.parts.push({ id: 'writes', name: 'W', about: 'A', briefs: [{ ask: 'Write a tune.', good: 'Fine.', judge: 'gpt' }] }) }), /unknown fields: judge/)
  refused(changed((p) => { p.parts.push({ id: 'writes', name: 'W', about: 'A', briefs: Array.from({ length: 31 }, (_, i) => ({ ask: `Write tune ${i}.`, good: 'Fine.' })) }) }), /has 31 briefs in one run; at most 30/)
})
