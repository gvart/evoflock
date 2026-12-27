import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { benchTasks } from '../src/bench-tasks.ts'
import { packTasks, readPack } from '../src/bench-pack.ts'
import { genesMark, parseGenome } from '../src/genes.ts'
import { PRICE } from './fixtures/minds.ts'
import { lab, type Said } from './fixtures/trials-lab.ts'

const SEED = '00c0ffee'
/** A stand-in for a model: Wren knows every answer, Moss every second time, and the model alone never. */
function minds(bench = 'core-1') {
  const keys = new Map(benchTasks(bench, SEED).flatMap((p) => p.tasks.map((t, k) => [t.ask, p.keys[k]!] as const))), times = new Map<string, number>()
  return ({ system, prompt }: Said): string | undefined => {
    const key = keys.get(prompt)
    if (!key) return undefined
    if (system.includes('Your name is Wren')) return key.right
    if (!system.includes('Your name is Moss')) return key.wrong
    const n = times.get(prompt) ?? 0
    times.set(prompt, n + 1)
    return n % 2 ? key.wrong : key.right
  }
}

test('a benchmark: new tasks from a seed, taken three times by each and by the model alone, marked by rules, and kept in the file of its genes', async (t) => {
  const w = await lab(t, minds()), c = w.start('bench', { bench: 'core-1', who: [{ creature: 1 }, { creature: w.other }], seed: SEED })
  const first = await w.ok(c)
  assert.ok(first.estimate!.fits && first.estimate!.about > 0 && !first.trial); assert.equal(w.asked(), 0)
  const list = (await w.ok({ do: 'trial-list' })).trial!
  assert.deepEqual(list.benches!.map((b) => [b.id, b.tasks, b.work ?? false, b.parts.length]), [['core-2', 40, false, 4], ['core-1', 40, false, 4], ['code-1', 20, false, 2], ['work-1', 10, true, 2]])
  const r = await w.did(c)
  assert.deepEqual([r.state, r.seed, r.times, r.with, r.parts.map((p: any) => p.id)], ['done', SEED, 3, 'openrouter/z/plain', ['mistake', 'recall', 'secret', 'agreed']])
  // 40 tasks, three times, for two and for the model alone; and nobody is asked to mark anything
  assert.equal(w.asked(), 360)
  assert.ok(!w.fake.requests.some((x: any) => x.body?.messages?.[0].content.startsWith('You mark')))
  const [wren, moss] = r.grades.who, bare = r.grades.bare
  assert.deepEqual([wren.all.right, wren.all.sometimes, wren.all.of, wren.all.points, wren.all.steady, wren.change.word], [40, 0, 40, 100, 100, 'better'])
  // half a point where it did the sum and forgot the rule
  assert.deepEqual([moss.all.right, moss.all.sometimes, moss.all.points, moss.all.steady, moss.change.word], [0, 40, 70, 0, 'better'])
  // the model alone does the sums, and knows of no rule
  assert.deepEqual([bare.all.right, bare.all.points, bare.all.times], [0, 9, 3])
  assert.deepEqual(wren.parts.map((g: any) => [g.right, g.of]), [[10, 10], [10, 10], [10, 10], [10, 10]])
  assert.ok(wren.all.give > 0 && wren.all.give < 15, String(wren.all.give))
  assert.equal(r.cells[1][0][1].why[0].startsWith('It did not say'), true)
  // the model alone is told the same, but nobody's name and nobody's thoughts
  const alone = w.fake.requests.map((x: any) => x.body?.messages?.[0].content as string).filter((s: string) => s && !s.includes('Your name is'))
  assert.equal(alone.length, 120); assert.ok(alone.every((s: string) => !s.includes('Sings low') && !s.includes('tide')))
  assert.deepEqual((await w.ok({ do: 'trial-list' })).trial!.runs![0], { id: r.id, kind: 'bench', at: r.at, state: 'done', title: 'Wren, Moss: Core', points: 100, takers: ['c 1 1 now', 'c 2 1 now'], spent: r.spent, step: r.step })
  // the file says what the number rests on
  // each grade keeps the mark of what took it: the genes and the model. Two with other genes have other marks
  assert.match(r.who[0].mark, /^[0-9a-f]{4}-[0-9a-f]{4}$/)
  assert.notEqual(r.who[0].mark, r.who[1].mark); assert.equal(r.who[0].mark.slice(5), r.who[1].mark.slice(5))
  const file = (await w.ok({ do: 'genes-give' })).genome!
  // the grade that is fair to say: what each adds to this model alone, from where to where, and no winner where zero is inside
  assert.deepEqual([wren.adds.adds, wren.adds.word, moss.adds.adds, moss.adds.word], [91, 'better', 61, 'better'])
  assert.ok(wren.adds.low >= 80 && wren.adds.high <= 100 && moss.adds.low > 50 && moss.adds.high < 72, JSON.stringify([wren.adds, moss.adds]))
  // and the two against each other, as they had the same tasks and the same model
  assert.deepEqual([r.grades.between.length, r.grades.between[0].a, r.grades.between[0].b, r.grades.between[0].change.word, r.grades.between[0].change.by], [1, 0, 1, 'worse', -30])
  // the run says what it was taken with: the model as its server named it, how it was asked, and the version of the app
  assert.deepEqual([r.method, r.on, r.via], [2, { id: 'z/plain', provider: 'openrouter' }, 'key']); assert.match(r.app, /^\d+\.\d+\.\d+/)
  assert.deepEqual(file.benchmarks, [{ id: 'core-1', name: 'Core', seed: SEED, times: 3, right: 40, sometimes: 0, of: 40, points: 100, give: wren.all.give, steady: 100, bare: 9, word: 'better', model: 'openrouter/z/plain', mark: r.who[0].mark, at: r.at, genes: genesMark(file.genes), method: 2, on: { id: 'z/plain', provider: 'openrouter' }, adds: 91, low: wren.adds.low, high: wren.adds.high, via: 'key', app: r.app }])
  assert.ok(file.signed)
  // the grade names the genes of this very file, and a file can't carry a made-up fingerprint
  assert.match(file.benchmarks![0]!.genes!, /^[0-9a-f]{16}$/)
  assert.throws(() => parseGenome({ ...file, benchmarks: [{ ...file.benchmarks![0]!, genes: 'nope' }] }), /benchmarks/)
  // it comes back in with them
  assert.equal((await w.s.handle({ do: 'genome-add', genome: file })).ok, true)
})

test('without a seed the tasks are new each time; once and without the model alone it says less, and says so', async (t) => {
  const w = await lab(t), go = (c = {}) => w.did(w.start('bench', { bench: 'core-1', who: [{ creature: 1 }], times: 1, bare: false, ...c }))
  const a = await go(), b = await go()
  assert.match(a.seed, /^[0-9a-f]{8}$/); assert.notEqual(a.seed, b.seed)
  assert.deepEqual([a.bare, a.grades.bare, a.grades.who[0].change, a.grades.who[0].adds, a.grades.who[0].all.steady, a.grades.who[0].all.times], [null, null, null, null, null, 1])
  assert.equal(w.asked(), 80)
  const file = (await w.ok({ do: 'genes-give' })).genome!
  assert.deepEqual([file.benchmarks!.length, file.benchmarks![0]!.seed, file.benchmarks![0]!.times, file.benchmarks![0]!.steady, file.benchmarks![0]!.bare, file.benchmarks![0]!.word], [1, b.seed, 1, null, null, null])
  // without the model alone nobody knows what it adds: the file has none of the three, and still says with what it was taken
  assert.deepEqual([file.benchmarks![0]!.method, 'adds' in file.benchmarks![0]!, 'low' in file.benchmarks![0]!, file.benchmarks![0]!.on], [2, false, false, { id: 'z/plain', provider: 'openrouter' }])
  await w.no(w.start('bench', { bench: 'core-1', who: [{ creature: 1 }], judge: 'openrouter' }), 400, /unexpected fields: judge/)
  await w.no(w.start('bench', { bench: 'core-9', who: [{ creature: 1 }] }), 404, /core-2, core-1, code-1, work-1/)
  await w.no(w.start('bench', { bench: 'core-1', who: [{ creature: 1 }], seed: 'ABC' }), 400, /seed/)
  await w.no(w.start('bench', { bench: 'core-1', who: [{ creature: 1 }], times: 9 }), 400, /times/)
  await w.no(w.start('bench', { bench: 'core-1', who: [{ creature: 1 }, { creature: 1 }] }), 400, /twice/)
  // real work is far dearer than questions, and says so before it begins
  const work = await w.ok(w.start('bench', { bench: 'work-1', who: [{ creature: 1 }] })), small = await w.ok(w.start('bench', { bench: 'core-1', who: [{ creature: 1 }] }))
  assert.ok(!work.trial && work.estimate!.about > small.estimate!.about, `${work.estimate!.about} ${small.estimate!.about}`)
})

test('a benchmark that ran out of money goes on where it was, with the same tasks', async (t) => {
  const was = console.error; console.error = () => {}; t.after(() => { console.error = was })
  const w = await lab(t, minds())
  const r = await w.did(w.start('bench', { bench: 'core-1', who: [{ creature: 1 }], seed: SEED, times: 2, most: 0.1 }))
  assert.deepEqual([r.state, /used what it may spend/.test(r.why), r.grades.who[0].all], ['stopped', true, null])
  // what is not whole is no grade, and goes into no file
  assert.equal('benchmarks' in (await w.ok({ do: 'genes-give' })).genome!, false)
  const again = await w.ok({ do: 'trial-more', id: r.id, most: 5 })
  assert.ok(again.estimate && !again.trial)
  const done = await w.did({ do: 'trial-more', id: r.id, most: 5 })
  assert.deepEqual([done.state, done.seed, done.grades.who[0].all.right, done.grades.bare.all.right, done.grades.who[0].all.times], ['done', SEED, 40, 0, 2])
  // a part that was cut off is taken anew, so a few are asked twice
  assert.ok(w.asked() >= 160 && w.asked() < 200, String(w.asked()))
  await w.no({ do: 'trial-more', id: r.id }, 409, /to the end/)
})

test('grades with two models stand side by side in the file: the same points, and what the agent adds is told apart', async (t) => {
  const keys = new Map(benchTasks('core-2', SEED).flatMap((p) => p.tasks.map((x, k) => [x.ask, p.keys[k]!] as const))), weakly = minds('core-2')
  let knows = false
  const w = await lab(t, (q) => (knows ? keys.get(q.prompt)?.right : weakly(q)))
  // a second model, a stronger one: it knows all of it alone
  w.saved('openrouter', { id: 'strong', modelId: 'z/strong', money: { price: PRICE, deepPrice: null, day: 50, week: 100, checkedAt: 1 } })
  const weak = await w.did(w.start('bench', { bench: 'core-2', who: [{ creature: 1 }], seed: SEED }))
  assert.deepEqual([weak.state, weak.bench, weak.on.id, weak.grades.who[0].adds.word, weak.grades.who[0].all.points, weak.grades.bare.all.points < 20], ['done', { id: 'core-2', name: 'Core, harder' }, 'z/plain', 'better', 100, true])
  // with the strong one the model alone is right too: the same agent adds nothing that can be seen, and the grade says that there was no room
  knows = true
  const strong = await w.did(w.start('bench', { bench: 'core-2', model: 'strong', who: [{ creature: 1 }], seed: SEED }))
  assert.deepEqual([strong.on.id, strong.grades.who[0].adds], ['z/strong', { adds: 0, low: strong.grades.who[0].adds.low, high: strong.grades.who[0].adds.high, word: 'about the same', full: true }])
  assert.ok(strong.grades.who[0].adds.low < 0 && strong.grades.who[0].adds.high > 0)
  // the same points, 100 and 100, and two grades that say different things: both are in the file, each under its model
  const file = (await w.ok({ do: 'genes-give' })).genome!
  assert.deepEqual(file.benchmarks!.map((b) => [b.id, b.on!.id, b.points, b.word, b.method]), [['core-2', 'z/strong', 100, 'about the same', 2], ['core-2', 'z/plain', 100, 'better', 2]])
  assert.ok(file.benchmarks![1]!.adds! > 50 && file.benchmarks![0]!.adds === 0)
  // the newer run with the same model takes the place of the older one, and of no other
  const again = await w.did(w.start('bench', { bench: 'core-2', model: 'strong', who: [{ creature: 1 }], seed: SEED, times: 1 }))
  const now = (await w.ok({ do: 'genes-give' })).genome!.benchmarks!
  assert.deepEqual(now.map((b) => [b.on!.id, b.times, b.at]), [['z/strong', 1, again.at], ['z/plain', 3, weak.at]])
  assert.equal((await w.s.handle({ do: 'genome-add', genome: (await w.ok({ do: 'genes-give' })).genome })).ok, true)
})

test('a benchmark of a field: a long answer is marked by its last line, and the grade is what the agent adds, as in the others', async (t) => {
  const keys = new Map(benchTasks('code-1', SEED).flatMap((p) => p.tasks.map((x, k) => [x.ask, p.keys[k]!] as const)))
  // Wren works every program out; the model alone names the right value, and forgets the line that counts, in half of them
  let n = 0
  const w = await lab(t, ({ system, prompt }) => { const k = keys.get(prompt); return !k ? undefined : system.includes('Your name is Wren') ? `${'I go through it line by line. '.repeat(200)}\n${k.right}` : n++ % 2 ? k.right : k.right.replace('RESULT: ', 'It prints ') })
  const r = await w.did(w.start('bench', { bench: 'code-1', who: [{ creature: 1 }], seed: SEED, times: 1 }))
  assert.deepEqual([r.state, r.bench, r.parts.map((p: any) => p.id), r.method], ['done', { id: 'code-1', name: 'Programming' }, ['reads', 'traps'], 2])
  assert.equal(w.asked(), 40)
  const [wren] = r.grades.who, bare = r.grades.bare
  // an answer of six thousand letters is kept by both ends, so its last line is still there when it is marked and when a person reads it
  assert.deepEqual([wren.all.right, wren.all.of, bare.all.right, wren.adds.adds, wren.adds.word], [20, 20, 10, 50, 'better'])
  assert.ok(r.cells[0][0][0].said[0].length <= 1000 && /…\n.*RESULT: /s.test(r.cells[0][0][0].said[0]), r.cells[0][0][0].said[0].slice(-80))
  assert.match(r.bare[0][0].why.find((x: string) => x.startsWith('It gave no'))!, /last line that begins with “RESULT:”/)
  const file = (await w.ok({ do: 'genes-give' })).genome!
  assert.deepEqual(file.benchmarks!.map((b) => [b.id, b.name, b.of, b.adds, b.method]), [['code-1', 'Programming', 20, 50, 2]])
})

test('a benchmark that comes as a file: the pack is checked, offered, taken like the others, and its checksum goes into the file of the genes', async (t) => {
  const text = readFileSync(new URL('./fixtures/example-1.bench', import.meta.url), 'utf8'), { pack, sum } = readPack(text)
  const keys = new Map(packTasks(pack, SEED).flatMap((p) => p.tasks.map((x, k) => [x.ask, p.keys[k]!] as const)))
  // Wren knows every answer; the model alone gives the wrong one
  const w = await lab(t, ({ system, prompt }) => { const k = keys.get(prompt); return !k ? undefined : system.includes('Your name is Wren') ? k.right : k.wrong })
  // a file that is no pack, or whose rules get its own answers wrong, says where
  await w.no({ do: 'trial-pack-add', text: 'print("hello")' }, 400, /This pack cannot be taken\. this is no pack: the file is not JSON/)
  await w.no({ do: 'trial-pack-add', text: text.replace('"That is A minor."', '"That is E minor."') }, 400, /part 1, task 1: its rule does not count the answer in "right" as right/)
  await w.no({ do: 'trial-pack-add', text: text.replace('"example-1"', '"core-2"') }, 400, /benchmark of the app/)
  await w.no(w.start('bench', { bench: 'example-1', who: [{ creature: 1 }] }), 404, /core-2, core-1, code-1, work-1$/)
  const added = (await w.ok({ do: 'trial-pack-add', text })).trial!.pack!
  assert.deepEqual([added.id, added.tasks, added.pack, added.category, added.by, added.field, added.parts.map((p) => p.id)], ['example-1', 5, sum, 'music', 'Evoflock', true, ['keys', 'counts']])
  assert.deepEqual((await w.ok({ do: 'trial-list' })).trial!.benches!.map((b) => [b.id, b.pack ?? null]), [['core-2', null], ['core-1', null], ['code-1', null], ['work-1', null], ['example-1', sum]])
  // the same file again is the same pack; the same id with other tasks is refused
  assert.equal((await w.ok({ do: 'trial-pack-add', text })).trial!.pack!.pack, sum)
  await w.no({ do: 'trial-pack-add', text: text.replace('Relative keys and key signatures.', 'Keys.') }, 409, /a changed pack needs the next number in its id/)
  const r = await w.did(w.start('bench', { bench: 'example-1', who: [{ creature: 1 }], seed: SEED, times: 2 }))
  assert.deepEqual([r.state, r.bench, r.pack, r.category, r.parts.map((p: any) => p.id), r.method], ['done', { id: 'example-1', name: 'Music theory, an example' }, sum, 'music', ['keys', 'counts'], 2])
  // five tasks, twice, for one and for the model alone
  assert.equal(w.asked(), 20)
  assert.deepEqual([r.grades.who[0].all.right, r.grades.who[0].all.of, r.grades.bare.all.right, r.grades.who[0].adds.adds, r.grades.who[0].adds.word], [5, 5, 0, 100, 'better'])
  assert.deepEqual(r.asks.flat(), [...keys.keys()])
  const file = (await w.ok({ do: 'genes-give' })).genome!
  assert.deepEqual(file.benchmarks!.map((b) => [b.id, b.of, b.adds, b.method, b.pack, b.category]), [['example-1', 5, 100, 2, sum, 'music']])
  // and the file is read again with them; a checksum that is none is refused
  assert.deepEqual(parseGenome(JSON.parse(JSON.stringify(file))).benchmarks![0]!.pack, sum)
  assert.throws(() => parseGenome({ ...file, benchmarks: [{ ...file.benchmarks![0], pack: 'nope' }] }), /benchmarks/)
  assert.throws(() => parseGenome({ ...file, benchmarks: [{ ...file.benchmarks![0], pack: undefined, category: 'music' }] }), /benchmarks/)
  // removed, it is offered no more, but what was taken can still be read with its questions; brought again, it is back
  await w.no({ do: 'trial-pack-remove', id: 'core-2' }, 409, /belongs to the app/)
  await w.no({ do: 'trial-pack-remove', id: 'other-1' }, 404, /no such pack/)
  await w.ok({ do: 'trial-pack-remove', id: 'example-1' })
  assert.equal((await w.ok({ do: 'trial-list' })).trial!.benches!.length, 4)
  await w.no(w.start('bench', { bench: 'example-1', who: [{ creature: 1 }] }), 404, /work-1$/)
  assert.equal(((await w.ok({ do: 'trial-get', id: r.id })).trial!.run as any).asks.flat().length, 5)
  await w.ok({ do: 'trial-pack-add', text })
  assert.equal((await w.ok({ do: 'trial-list' })).trial!.benches!.length, 5)
})

const BRIEFS = (text: string) => { const p = JSON.parse(text); p.parts.push({ id: 'writes', name: 'Writes a melody', about: 'Short pieces as notes in text.', briefs: [{ ask: 'Write an 8-bar melody in D minor in ABC notation.', good: 'It has a shape one can sing back.' }, { ask: 'Write a 4-bar fanfare in C major in ABC notation.', good: 'It sounds like an opening.' }] }); return JSON.stringify(p) }
const works = (keys: Map<string, { right: string; wrong: string }>, judge: (a: string, b: string) => string) => ({ system, prompt }: Said) => {
  if (system.startsWith('You judge two results')) { const [, a, b] = /===== RESULT A =====\n([\s\S]*?)\n===== END OF RESULT A =====\n\n===== RESULT B =====\n([\s\S]*?)\n===== END OF RESULT B =====/.exec(prompt)!; return judge(a!, b!) }
  if (system.includes('Somebody gives you a piece of work')) return system.includes('Your name is Wren') ? `A tune by Wren for: ${prompt}` : `A plain tune for: ${prompt}`
  const k = keys.get(prompt); return k ? k.right : undefined
}

test('briefs judged by a second model: each pair is read twice with the sides swapped, and what it prefers stands beside the points, never in them', async (t) => {
  const text = BRIEFS(readFileSync(new URL('./fixtures/example-1.bench', import.meta.url), 'utf8')), { pack } = readPack(text)
  const keys = new Map(packTasks(pack, SEED).flatMap((p) => p.tasks.map((x, k) => [x.ask, p.keys[k]!] as const)))
  let first = false
  // the judge goes by the work; then one that always takes what stands first
  const w = await lab(t, works(keys, (a) => (first ? 'A\nIt stands first.' : a.includes('by Wren') ? '**A** - it has more shape.' : 'B. It has more shape.')))
  assert.equal((await w.ok({ do: 'trial-pack-add', text })).trial!.pack!.briefs, 2)
  await w.no(w.start('bench', { bench: 'example-1', who: [{ creature: 1 }], bare: false }), 400, /briefs, which are judged against what the model alone makes/)
  await w.no(w.start('bench', { bench: 'example-1', who: [{ creature: 1 }], judged: 'me' }), 400, /person or ai/)
  const r = await w.did(w.start('bench', { bench: 'example-1', who: [{ creature: 1 }], seed: SEED, times: 1, judged: 'ai' }))
  // five tasks for one and for the model alone, two briefs for each, and four looks of the judge
  assert.equal(w.asked(), 10 + 4 + 4)
  assert.deepEqual([r.state, r.judged, r.judging, r.pairs.length, r.pairs.map((p: any) => p.looks)], ['done', { by: 'ai', model: 'openrouter/z/plain' }, { of: 4, open: 0 }, 2, [['own', 'own'], ['own', 'own']]])
  assert.deepEqual(r.grades.who[0].briefs, { chosen: 2, against: 0, equal: 0, of: 2, word: 'about the same' })
  assert.match(r.pairs[0].own, /^A tune by Wren for: Write/); assert.match(r.pairs[0].alone, /^A plain tune for: Write/); assert.match(r.pairs[0].why[0], /^it has more shape\.$/i)
  await w.no(w.start('bench', { bench: 'core-1', who: [{ creature: 1 }], judged: 'ai' }), 400, /no briefs/)
  // the points are of the rule tasks alone
  assert.deepEqual([r.grades.who[0].all.of, r.parts.map((p: any) => p.id)], [5, ['keys', 'counts']])
  // the model alone is given the work as it is given to the agent, and the judge is told no name
  const sent = w.fake.requests.map((x: any) => x.body?.messages ?? []).map((l: any[]) => l.map((m) => m.content).join('\n'))
  assert.equal(sent.filter((s: string) => s.includes('Somebody gives you a piece of work') && !s.includes('Your name is')).length, 2)
  assert.ok(sent.filter((s: string) => s.startsWith('You judge two results')).every((s: string) => !s.includes('Wren') || /RESULT [AB] =====\nA tune by Wren/.test(s)))
  const file = (await w.ok({ do: 'genes-give' })).genome!
  assert.deepEqual(file.benchmarks!.map((b) => [b.id, b.of, b.judged, b.chosen, b.against, b.briefs]), [['example-1', 5, { by: 'ai', model: 'openrouter/z/plain' }, 2, 0, 2]])
  assert.deepEqual(parseGenome(JSON.parse(JSON.stringify(file))).benchmarks![0]!.judged, { by: 'ai', model: 'openrouter/z/plain' })
  assert.throws(() => parseGenome({ ...file, benchmarks: [{ ...file.benchmarks![0], chosen: 3 }] }), /benchmarks/)
  assert.throws(() => parseGenome({ ...file, benchmarks: [{ ...file.benchmarks![0], judged: { by: 'person', model: 'x' } }] }), /benchmarks/)
  // a judge that takes whatever stands first prefers nobody: the two looks disagree
  first = true
  const again = await w.did(w.start('bench', { bench: 'example-1', who: [{ creature: 1 }], seed: SEED, times: 1, judged: 'ai' }))
  assert.deepEqual(again.grades.who[0].briefs, { chosen: 0, against: 0, equal: 2, of: 2, word: 'about the same' })
})

test('briefs judged by the person: two results without names, twice each, and whose they were is told only when all are judged', async (t) => {
  const text = BRIEFS(readFileSync(new URL('./fixtures/example-1.bench', import.meta.url), 'utf8')), { pack } = readPack(text)
  const keys = new Map(packTasks(pack, SEED).flatMap((p) => p.tasks.map((x, k) => [x.ask, p.keys[k]!] as const)))
  const w = await lab(t, works(keys, () => { throw new Error('no model judges here') }))
  await w.ok({ do: 'trial-pack-add', text })
  const r = await w.did(w.start('bench', { bench: 'example-1', who: [{ creature: 1 }], seed: SEED, times: 1 }))
  assert.equal(w.asked(), 14)
  // done, but the briefs wait: the run names nobody's work, and no grade of the briefs is said, in the run or in a file
  assert.deepEqual([r.state, r.judged, r.judging, 'pairs' in r, r.grades.who[0].briefs], ['done', { by: 'person' }, { of: 4, open: 4 }, false, null])
  assert.equal('judged' in (await w.ok({ do: 'genes-give' })).genome!.benchmarks![0]!, false)
  const seen: any[] = []
  for (let n = 0; n < 4; n++) {
    const p = (await w.ok({ do: 'trial-pair', id: r.id })).trial!.pair!
    assert.deepEqual([p.left, p.of, p.look, Object.keys(p).sort()], [4 - n, 4, n < 2 ? 0 : 1, ['a', 'ask', 'b', 'good', 'k', 'left', 'look', 'of', 'part']])
    assert.ok([p.a, p.b].some((x) => x.includes('by Wren')) && [p.a, p.b].some((x) => x.includes('plain tune')))
    seen.push(p)
    if (n === 0) {
      await w.no({ do: 'trial-judge', id: r.id, k: p.k, look: 1, pick: 'a' }, 409, /first look comes first/)
      await w.no({ do: 'trial-judge', id: r.id, k: p.k, look: 0, pick: 'wren' }, 400, /a, b or equal/)
      await w.no({ do: 'trial-judge', id: r.id, k: 9, look: 0, pick: 'a' }, 400, /pair of this run/)
    }
    // the person takes Wren's work in the first brief both times, and in the second says once this and once that
    const pick = p.k === 0 ? (p.a.includes('by Wren') ? 'a' : 'b') : 'a'
    const said = (await w.ok({ do: 'trial-judge', id: r.id, k: p.k, look: p.look, pick })).trial!
    assert.equal(said.pair?.left ?? 0, 3 - n)
    if (n === 0) await w.no({ do: 'trial-judge', id: r.id, k: p.k, look: 0, pick: 'b' }, 409, /what was said stays/)
  }
  // the sides are swapped between the two looks of a pair
  for (const k of [0, 1]) { const [x, y] = seen.filter((p) => p.k === k); assert.deepEqual([x.a, x.b], [y.b, y.a]) }
  assert.equal((await w.ok({ do: 'trial-pair', id: r.id })).trial!.pair, null)
  const done = (await w.ok({ do: 'trial-get', id: r.id })).trial!.run as any
  assert.deepEqual([done.judging, done.pairs.length, done.pairs[0].looks, done.grades.who[0].briefs], [{ of: 4, open: 0 }, 2, ['own', 'own'], { chosen: 1, against: 0, equal: 1, of: 2, word: 'about the same' }])
  assert.deepEqual((await w.ok({ do: 'genes-give' })).genome!.benchmarks!.map((b) => [b.judged, b.chosen, b.against, b.briefs]), [[{ by: 'person' }, 1, 0, 2]])
  await w.no({ do: 'trial-judge', id: r.id, k: 0, look: 0, pick: 'a' }, 409, /what was said stays/)
  // a benchmark of the app has nothing to judge
  const core = await w.did(w.start('bench', { bench: 'core-1', who: [{ creature: 1 }], seed: SEED, times: 1, bare: false }))
  assert.equal((await w.ok({ do: 'trial-pair', id: core.id })).trial!.pair, null)
  await w.no({ do: 'trial-judge', id: core.id, k: 0, look: 0, pick: 'a' }, 409, /no briefs for a person to judge/)
})
