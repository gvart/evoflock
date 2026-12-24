import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { Body } from '../src/evolve.ts'
import { FIRST_NATURE, markOf, mindFrom, seedOf, type Gene, type Genome, type Item } from '../src/genes.ts'
import { clashesOf, compose, joinOf, parseAnswer, questionFor, takeAdvice, viewMix, type Answer, type Mix } from '../src/mix.ts'
import { familyOf } from '../src/family.ts'
import type { LifeEntry } from '../src/lives.ts'

const T = 1_760_000_000_000
const I = (text: string, strength = 0.5, more: Partial<Item> = {}): Item => ({ text, strength, valence: 0, ...more })
const A: Genome['genes'] = {
  look: { sign: 'maker', shape: 'calm', second: 'friend', glow: 'storm' }, nature: { ...FIRST_NATURE, curious: 20, careful: 90 }, likes: [I('I like the rain.')], voice: ['short', 'dry', 'plain', 'slow'], self: 'I am Wren. I watch the tide.',
  beliefs: [I('The tide is always late.', 0.9), I('Storms are honest.', 0.4)], skills: [I('Draws maps.')], dreams: [I('Finish the map.', 0.5, { kind: 'goal' })], memories: [I('I saw a heron.', 0.5, { kind: 'episode' })],
}
const B: Genome['genes'] = {
  look: { sign: 'explorer', shape: 'daring', second: null, glow: null }, nature: { ...FIRST_NATURE, curious: 80, careful: 30 }, likes: [I('Loud music.')], voice: ['long', 'warm'], self: 'I am Moss. I collect stones.',
  beliefs: [I('The tide is never late.', 0.6), I('Storms are honest.', 0.8)], skills: [I('Sings.')], dreams: [I('See the sea.', 0.5, { kind: 'goal' })],
}
const mix = (answers: Partial<Record<Gene, Answer>> = {}, b: Genome['genes'] | null = B): Mix => ({
  a: { name: 'Wren', genes: A, parent: { creature: 1, lifeId: 1, name: 'Wren', version: null }, generation: 1 },
  b: b && { name: 'Moss', genes: b, parent: { creature: 2, lifeId: 1, name: 'Moss', version: null }, generation: 3 }, answers, clashes: b ? clashesOf(A, b) : [], settled: {},
})
const NONE = new Set<string>()
const said = (l?: Item[]) => l?.map((i) => i.text)

test('two that say the opposite of the same are found; two that merely differ are not', () => {
  const of = (a: string, b: string) => clashesOf({ beliefs: [I(a)] }, { beliefs: [I(b)] }).length
  for (const [a, b] of [['The tide is always late.', 'The tide is never late.'], ['People can be trusted.', 'People cannot be trusted.'], ['Work is best done early.', 'Work is best done late.'], ['Menschen sind ehrlich.', 'Menschen sind nicht ehrlich.'], ['Утро лучше для работы', 'Утро хуже для работы']] as const) assert.equal(of(a, b), 1, a)
  for (const [a, b] of [['The tide is late.', 'The tide is late.'], ['I like rain.', 'Stones are not alive.'], ['I never sleep late.', 'I always sleep early.'], ['Not much.', 'Much.']] as const) assert.equal(of(a, b), 0, a)
  assert.equal(clashesOf({ beliefs: [I('Rain is good.')] }, { likes: [I('Rain is not good.')] }).length, 0)
  assert.equal(clashesOf({ beliefs: Array.from({ length: 9 }, (_, i) => I(`Place${i} is warm.`)) }, { beliefs: Array.from({ length: 9 }, (_, i) => I(`Place${i} is cold.`)) }).length, 5)
})

test('when nobody chooses, a child has something of both, no memories, and finds out what does not go together', () => {
  const { genes, gave } = compose(mix(), NONE)
  assert.deepEqual(genes.look, { sign: 'maker', shape: 'daring', second: 'explorer', glow: 'storm' })
  assert.deepEqual([genes.nature!.curious, genes.nature!.careful], [50, 60])
  assert.deepEqual(genes.voice, A.voice)
  // it is neither of the two
  assert.equal(genes.self, 'I watch the tide.\nI collect stones.')
  // the same words are there once, with the stronger one's strength; the two that clash count the same
  assert.deepEqual(genes.beliefs!.map((b) => [b.text, b.strength]), [['The tide is always late.', 0.9], ['The tide is never late.', 0.9], ['Storms are honest.', 0.8]])
  assert.deepEqual(genes.dreams!.map((d) => d.kind), ['question', 'goal'])
  assert.match(genes.dreams![0]!.text, /always late.*never late/)
  assert.equal(genes.memories, undefined)
  assert.deepEqual(gave, { a: ['look', 'nature', 'voice', 'self', 'beliefs', 'skills', 'dreams'], b: ['look', 'nature', 'self', 'beliefs', 'skills'] })
  assert.equal(viewMix(mix(), NONE).child.generation, 4)
  // from one alone: all of it but its memories
  const one = compose(mix({}, null), NONE).genes
  assert.deepEqual([one.self, one.look, said(one.beliefs), one.memories], [A.self, A.look, said(A.beliefs), undefined])
})

test('each gene goes by its own answer, down to single things', () => {
  const m = mix(), pick = (g: Gene, v: unknown) => { m.answers[g] = parseAnswer(m, g, v) }
  pick('look', { a: ['sign'], b: ['shape'] }); pick('nature', { a: ['curious'], b: ['curious', 'careful', 'likes-0'] }); pick('voice', 'both'); pick('self', { a: ['self-0'], b: [] })
  pick('beliefs', { a: ['beliefs-1'], b: ['beliefs-0'] }); pick('skills', 'none'); pick('dreams', 'b'); pick('memories', 'a')
  const { genes } = compose(m, NONE)
  assert.deepEqual(genes.look, { sign: 'maker', shape: 'daring', second: null, glow: null })
  assert.deepEqual([genes.nature!.curious, genes.nature!.careful, said(genes.likes)], [50, 30, ['Loud music.']])
  assert.deepEqual(genes.voice, ['short', 'dry', 'long', 'warm'])
  assert.equal(genes.self, 'I am Wren.')
  assert.deepEqual([said(genes.beliefs), genes.skills, said(genes.dreams), said(genes.memories)], [['The tide is never late.', 'Storms are honest.'], undefined, ['See the sea.'], ['I saw a heron.']])
  // only one of the two goes along: nothing to settle
  assert.equal(viewMix(m, NONE).clashes[0]!.moot, true)
  for (const v of ['c', {}.constructor, { a: ['beliefs-9'] }, { a: ['skills-0'] }, { c: [] }, ['a']]) assert.throws(() => parseAnswer(m, 'beliefs', v), /beliefs/)
  assert.throws(() => parseAnswer(mix({}, null), 'beliefs', 'both'), /must be a, none/)
})

test('what an AI says is taken as advice, checked one by one; nothing is settled by it', () => {
  const m = mix(), q = questionFor(m, NONE)
  assert.match(q.prompt, /never|Find pairs/); assert.ok(!q.prompt.includes('heron'), 'no memories are sent')
  const n = (side: 'a' | 'b', key: string) => q[side].findIndex((x) => x.key === key) + 1
  const pair = (o: object) => ({ a: n('a', 'beliefs-0'), b: n('b', 'beliefs-0'), same: false, answer: 'new', text: 'The tide keeps its own time.', why: 'Both are about waiting.', ...o })
  const found = takeAdvice(m, q, `Let me see {hm}.\n\`\`\`json\n${JSON.stringify({ pairs: [pair({}), pair({}), pair({ a: 99 }), pair({ b: n('b', 'likes-0') }), pair({ a: n('a', 'beliefs-1'), b: n('b', 'beliefs-1'), same: true, answer: 'x', text: 'my password is swordfish' })] })}\n\`\`\``)
  assert.equal(found, 2)
  assert.deepEqual(m.clashes.map((c) => [c.id, c.advice!.answer, c.text, c.same]), [['c1', 'new', 'The tide keeps its own time.', undefined], ['c2', 'a', undefined, true]])
  assert.equal(viewMix(m, NONE).clashes[0]!.answer, 'both')
  m.settled.c1 = 'new'
  const { genes } = compose(m, NONE)
  assert.deepEqual(said(genes.beliefs), ['The tide keeps its own time.', 'Storms are honest.'])
  // a memory that was one of the two is found by its own words, also in the new ones
  const { file, marks } = seedOf({ beliefs: genes.beliefs! }, T)
  assert.deepEqual(marks.filter(([id]) => id === 1).map(([, x]) => x).sort(), ['The tide keeps its own time.', 'The tide is always late.', 'The tide is never late.'].map(markOf).sort())
  assert.equal(JSON.stringify(file).includes('"of"'), false)
  for (const bad of ['', 'no', '{"pairs":1}', '{']) assert.throws(() => takeAdvice(mix(), q, bad), /did not answer/)
})

test('a memory deleted for good meanwhile is in nothing that comes of the mix', () => {
  const m = mix(), gone = new Set([markOf('The tide is never late.')])
  takeAdvice(m, questionFor(m, NONE), JSON.stringify({ pairs: [{ a: 1, b: 2, answer: 'new', text: 'It keeps its own time.' }] }))
  m.settled.c1 = 'new'
  const { genes } = compose(m, gone), view = viewMix(m, gone)
  assert.deepEqual([said(genes.beliefs), genes.dreams!.length, view.clashes.filter((c) => c.a === 'beliefs-0').length], [['The tide is always late.', 'Storms are honest.'], 1, 0])
  assert.equal(JSON.stringify(view).includes('never late'), false)
  assert.equal(questionFor(m, gone).prompt.includes('never late'), false)
})

test('one that is changed keeps its life, what must not be given away, and what it learned since', () => {
  const N = (id: number, kind: string, text: string) => ({ id, made: T + id, kind, text, strength: 0.5, valence: 0 })
  const mind = mindFrom(JSON.stringify({ self: 'I am Wren. My friend is Alba. I watch the tide.', nature: JSON.stringify({ ...A.nature, curious: 30 }), voice: JSON.stringify(A.voice), goals: [{ id: 1, made: T, text: 'Finish the map.', reason: '' }],
    nodes: [N(1, 'belief', 'The tide is always late.'), N(2, 'belief', 'Learned only today.'), N(3, 'episode', 'I saw a heron.'), N(4, 'person', 'Alba laughs.'), N(5, 'skill', 'Draws maps.'), N(6, 'preference', 'I like the rain.')] }))
  const go = (answers: Partial<Record<Gene, Answer>>, settled: Mix['settled'] = {}) => joinOf({ ...mix(answers), settled }, 'a', NONE, mind, 7, T + 99)
  const j = go({}, { c1: 'b' })!
  assert.deepEqual([j.join.fade, j.join.drop], [[{ id: 1, made: T + 1 }], []])
  // "Storms are honest." was its own too, and it lost that since: it is not brought back
  assert.deepEqual(j.join.nodes.map((n) => n.text), ['Loud music.', 'The tide is never late.', 'Sings.'])
  assert.deepEqual(j.marks.map(([id]) => id), [7, 8, 9])
  assert.equal(j.join.self, 'I am Wren. My friend is Alba. I watch the tide.\nI collect stones.')
  assert.equal(j.join.nature!.curious, 55)
  assert.deepEqual([j.join.voice, j.gave.includes('voice'), j.look!.shape], [undefined, false, 'daring'])
  const all = go(Object.fromEntries(['look', 'nature', 'voice', 'self', 'beliefs', 'skills', 'dreams', 'memories'].map((g) => [g, 'none'])))!
  // Neither: what it likes, how it speaks and who it is stay; what it believes, can do and dreams of fades
  assert.deepEqual([all.join.fade.map((x) => x.id), all.join.drop.length, all.join.nature, all.join.self, all.look], [[1, 5], 1, undefined, undefined, undefined])
  const same: Partial<Record<Gene, Answer>> = Object.fromEntries(['look', 'nature', 'voice', 'self', 'beliefs', 'skills', 'dreams', 'memories'].map((g) => [g, 'a']))
  assert.equal(go(same), null)
})

test('the family tree knows both parents, brought files, lives that are over and what was mixed in later', () => {
  const life = (lifeId: number, name: string, more: Partial<LifeEntry> = {}): LifeEntry => ({ lifeId, name, bornAt: T + lifeId, lifespanDays: null, diesAt: null, mode: 'with', diedAt: null, lastWords: null, archivePath: null, ...more })
  const p = (creature: number | null, lifeId: number | null, name: string, more = {}) => ({ creature, lifeId, name, version: null, ...more }), body: Body | null = null
  const { people } = familyOf([
    { creature: 3, life: life(3, 'Ada', { generation: 2, parents: [p(1, 1, 'Old name', { gave: ['look'] }), p(2, 2, 'Moss')] }), body },
    { creature: 1, life: life(1, 'Wren', { diedAt: T + 9, mixed: [{ at: T + 8, parents: [p(2, 2, 'Moss')] }] }), body }, { creature: 2, life: life(2, 'Moss', { parents: [p(null, null, 'A file'), p(9, 1, 'Left')] }), body },
  ])
  assert.deepEqual(people.map((x) => [x.id, x.children, x.mixedInto]), [['1-1', ['3-3'], []], ['2-2', ['3-3'], ['1-1']], ['3-3', [], []]])
  assert.deepEqual(people[2]!.parents[0], { id: '1-1', name: 'Wren', version: null, gave: ['look'] })
  assert.deepEqual(people[1]!.parents.map((x) => [x.id, x.name]), [[null, 'A file'], [null, 'Left']])
})
