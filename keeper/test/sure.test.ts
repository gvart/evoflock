import { test } from 'node:test'
import assert from 'node:assert/strict'
import { nearest, whichThere } from '../src/nearest.ts'
import { countsOf, MAX_ROUNDS, saySure, sureOf, sureOfCounts, type Marks } from '../src/sure.ts'

const m = (s: string): Marks => [...s].map((c) => (c === '-' ? null : c === '1' ? 1 : 0))
test('task by task: who was right, and what can be said from it', () => {
  assert.deepEqual(countsOf(m('1100-1'), m('101011')), { own: 1, alone: 1, both: 2, neither: 0 + 1 })
  const s = (own: number, alone: number, same: number) => { const x = sureOfCounts(own, alone, same)!; return [x.word, saySure(x)] }
  assert.deepEqual(s(15, 0, 5), ['better', 'The draft is better than the model alone, by more than luck.'])
  assert.deepEqual(s(0, 12, 8), ['worse', 'The model alone is better without the draft, by more than luck.'])
  assert.deepEqual(s(0, 0, 20), ['about the same', 'No difference so far between the draft and the model alone.'])
  assert.match(s(1, 0, 19)[1]!, /too small to be told from luck/)
  assert.match(s(8, 3, 9)[1]!, /^Not clear yet\. At least (40|80|120|160) more answers are needed to settle it\.$/)
  assert.equal(sureOfCounts(2, 1)!.word, 'about the same')
  assert.equal(sureOfCounts(0, 0), null)
})
test('a task that was done again counts once: the same answers twice make nothing surer', () => {
  const own = '11111111110000000000', alone = '11111100000000000000', one = sureOf(m(own), m(alone))!, two = sureOf(m(own + own), m(alone + alone), 2)!
  assert.deepEqual([one.by, two.by, one.word], [20, 20, 'about the same'])
  assert.ok(two.give >= one.give)
  // nothing changed from round to round, so more rounds cannot help either
  assert.deepEqual([two.word, two.more], ['about the same', null])
  // what wavers gets clearer, with a number for how much more it takes
  const a = sureOf(m('1011011010' + '1101101101' + '0110110111' + '1011011010'), m('0100100100' + '0010010010' + '1000100100' + '0010001001'), 2)!
  assert.ok(a.word === 'better' || a.more! % 40 === 0)
})
test('two that are the same are called different in few of many trainings, however often one looks', () => {
  let seed = 7
  const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648 }
  let wrong = 0
  for (let k = 0; k < 2000; k++) {
    const p = Array.from({ length: 20 }, rnd), own: Marks = [], alone: Marks = []
    for (let r = 1; r <= MAX_ROUNDS; r++) { for (const x of p) { own.push(rnd() < x ? 1 : 0); alone.push(rnd() < x ? 1 : 0) } if (sureOf(own, alone, r)!.word !== 'about the same') { wrong++; break } }
  }
  assert.ok(wrong / 2000 < 0.07, `${wrong} of 2000`)
})
test('for a name that nobody has, those that were meant are named', () => {
  const names = ['Video creator (explainers)', 'Video creator (films)', 'Sorrel', 'Script writer']
  assert.equal(nearest('Video creator explainers', names)[0], 'Video creator (explainers)')
  assert.deepEqual([nearest('Sorel', names), nearest('Quill', names)], [['Sorrel'], []])
  assert.equal(whichThere('sorel', names, 'Your drafts are'), ' Did you mean “Sorrel”? Write the name exactly like that.')
  assert.match(whichThere('Quill', names, 'Your drafts are'), /^ Your drafts are: “Video creator \(explainers\)”, /)
  assert.equal(whichThere('Quill', [], 'Your drafts are'), '')
})
