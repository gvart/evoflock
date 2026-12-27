// Tests of real work: a copy is born for each task, finds its files, does it, hands in a paper, and is gone again. The engine in the
// copies is played here; the steward, the helper, the relay and its count are real. trial-work-e2e.test.ts has the real engine.
import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { pathsOf, readRegistry } from '../src/creatures.ts'
import { givenTo } from '../src/models.ts'
import { fromJobs, judging, parseTest, planning, proofFrom, teaching, worth } from '../src/trial-marks.ts'
import { isWork, TESTS, type Task } from '../src/trial-tasks.ts'
import { benchTasks } from '../src/bench-tasks.ts'
import { WORK_TESTS } from '../src/trial-work.ts'
import { HABIT, lab } from './fixtures/trials-lab.ts'
import { planSays } from './fixtures/claude.ts'

const task = (i: number, words = 'blue'): Task => ({ ask: `Work ${i}: which color?`, work: { files: [{ name: 'note.txt', text: `The color is ${words}.` }], result: [] }, look: { words: [[words]] } })
const WORK = { name: 'Reads a note', about: 'It reads.', tasks: [0, 1, 2].map((i) => task(i)), more: [3, 4, 5].map((i) => task(i)) }
type Copy = { id: number; told: string; home: string; mind: string[]; act(a: Record<string, unknown>): Promise<{ ok: boolean; error?: string }>; pay(): Promise<number> }

/** `plays`: what a copy does in its wake; 'sleeps on' when it does not even come. */
async function works(t: TestContext, plays: (c: Copy) => Promise<unknown>, o: { atOnce?: number; room?: () => number; comes?: () => boolean; hook?: Parameters<typeof lab>[1]; claude?: NonNullable<Parameters<typeof lab>[2]>['claude'] } = {}) {
  const w = await lab(t, o.hook, { lab: { room: o.room ?? (() => 9), atOnce: () => o.atOnce ?? 1, step: 5 }, ...(o.claude ? { claude: o.claude } : {}) }), seen: Copy[] = [], at = { ahead: 0, jump: 0, over: false }
  // the relay counts by the real time, so this house has it too, but for the moments that a wake takes
  Object.defineProperty(w.l.now, 't', { get: () => Date.now() + at.ahead + at.jump })
  const done = new Set<string>(), copies = () => readRegistry(w.roots.keeperData).filter((c) => c.copy).map((c) => c.id)
  const engine = (async () => {
    while (!at.over) {
      for (const id of copies()) {
        const p = pathsOf(w.roots, id), genes = existsSync(join(p.data, 'genes.json'))
        if (genes && !existsSync(join(p.data, 'brain.db'))) await w.starts(id)
        if (existsSync(join(p.data, 'control', 'pause')) || !existsSync(join(p.data, 'control', 'wake-now'))) continue
        const key = `${id} ${readFileSync(join(p.data, 'life.json'), 'utf8')}`
        if (done.has(key)) continue
        if (o.comes && !o.comes()) { at.jump += 5 * 60_000; await new Promise((r) => setTimeout(r, 30)); continue }
        done.add(key)
        const come = await w.s.handle({ do: 'village-mine', by: id })
        assert.equal(come.ok, true, come.error)
        const c: Copy = { id, told: come.experiment!.mine!.text, home: join(p.home, 'home'), mind: w.texts(id), act: (act) => w.s.handle({ do: 'village-act', by: id, act }) as never,
          pay: async () => (await fetch(`http://127.0.0.1:${w.relay.port}/v1/chat/completions`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${/MIND_TOKEN=(.+)/.exec(w.envOf(id))![1]}` }, body: JSON.stringify({ model: 'z/plain', max_tokens: 500, messages: [{ role: 'system', content: 'You work.' }, { role: 'user', content: 'Go on.' }] }) })).status }
        seen.push(c)
        await plays(c)
        at.ahead = 6000
        for (let i = 0; i < 400 && copies().includes(id) && existsSync(join(p.data, 'control', 'wake-now')) && existsSync(join(p.data, 'brain.db')); i++) await new Promise((r) => setTimeout(r, 5))
        at.ahead = 0
      }
      await new Promise((r) => setTimeout(r, 5))
    }
  })()
  t.after(async () => { at.over = true; await engine })
  const alive = () => copies().filter((id) => w.state.running.has(`creature-${id}`))
  const own = (await w.ok({ do: 'trial-test-add', test: WORK })).trial!.test!.id
  return { ...w, seen, alive, own, jump: (ms: number) => { at.jump += ms }, leftOver: () => { const db = new DatabaseSync(join(w.roots.keeperData, 'trials.db')); try { return db.prepare('SELECT count(*) AS n FROM benches').get()!.n } finally { db.close() } } }
}
const hand = async (c: Copy, text: string) => { assert.equal((await c.act({ do: 'write', text })).ok, true); assert.equal((await c.act({ do: 'ready' })).ok, true) }

test('a copy lives for each task: it has the genes and the files, its result is marked, its cost counted, and nothing is left', async (t) => {
  const w = await works(t, async (c) => {
    assert.equal(await c.pay(), 200)
    assert.match((await c.act({ do: 'ready' })).error!, /nothing is on the paper yet/)
    assert.match((await c.act({ do: 'say', words: 'Hello?' })).error!, /nobody is here/)
    await hand(c, readFileSync(join(c.home, 'note.txt'), 'utf8'))
  })
  w.remember(1, 7, 'skill', 'Reads twice.')
  const start = w.start('test', { who: [{ creature: 1 }], tests: [w.own] }), price = await w.ok(start)
  assert.ok(price.estimate!.about > 0 && price.estimate!.time!.from === 'usual')
  assert.equal(w.seen.length, 0)
  const r = await w.did(start)
  assert.deepEqual([r.state, r.cells[0][0].right, r.cells[0][0].points], ['done', 3, 100], r.why)
  assert.equal(r.cells[0][0].said[0], 'The color is blue.')
  assert.equal(r.cells[0][0].why[0], 'It said “blue”.')
  assert.equal(w.seen.length, 3)
  for (const c of w.seen) {
    assert.match(c.told, /This is a test, and you are a copy/); assert.match(c.told, /which color\?/); assert.match(c.told, /note\.txt/)
    assert.ok(!c.told.includes('blue'), 'it is told what counts'); assert.ok(c.mind.includes('Reads twice.'))
  }
  assert.ok(r.spent > 0, 'its calls cost something')
  assert.ok(Math.abs(w.spend.lab().day / 1e9 - r.spent) < 1e-6, `${w.spend.lab().day / 1e9} ${r.spent}`)
  assert.deepEqual([w.alive(), w.leftOver()], [[], 0])
  assert.equal(w.texts(1).includes('The color is blue.'), false)
  // the next one is told how long it takes by this one
  assert.equal((await w.ok(start)).estimate!.time!.from, 'before')
  const { tests } = (await w.ok({ do: 'trial-list' })).trial!
  assert.deepEqual(tests!.filter((x) => x.work).map((x) => [x.id, x.tasks, x.more]), [['files-1', 5, 5], ['repair-1', 5, 5], [w.own, 3, 3]])
})

test('copies can do the work with the Claude plan: signed in like the agents, told which Claude, and the sign-in goes with them', async (t) => {
  const asked: string[] = [], envs: string[] = [], told: unknown[] = []
  const w = await works(t, async (c) => {
    envs.push(w.envOf(c.id))
    told.push(JSON.parse(readFileSync(join(pathsOf(w.roots, c.id).data, 'control', 'limits.json'), 'utf8')).models)
    await hand(c, 'It is blue.')
  }, { claude: async (q) => { asked.push(q.prompt); return planSays('ok', 0.1, 0.1, Date.now()) } })
  const start = { ...w.start('test', { who: [{ creature: 1 }], tests: [w.own] }), model: 'claude-haiku' }, price = await w.ok(start)
  assert.deepEqual([price.estimate!.free, price.estimate!.plan!.questions], [true, 30])
  const r = await w.did(start)
  assert.deepEqual([r.state, r.cells[0][0].right], ['done', 3], r.why)
  assert.deepEqual(told, Array(3).fill({ routine: 'haiku', deep: 'haiku' }))
  for (const e of envs) { assert.match(e, /CLAUDE_CODE_OAUTH_TOKEN=/); assert.doesNotMatch(e, /MIND_TOKEN/) }
  assert.deepEqual(asked, ['Reply with the word ok.'], 'one word shows how much of the plan is used')
  assert.deepEqual([w.alive(), w.leftOver()], [[], 0])
  for (const c of w.seen) assert.doesNotMatch(w.envOf(c.id), /CLAUDE_CODE_OAUTH_TOKEN/)
  assert.match(w.env(), /CLAUDE_CODE_OAUTH_TOKEN=/, 'the real one keeps it')
})

test('training with real work: the copies are born with the habit, and 30 new questions are not offered', async (t) => {
  const w = await works(t, async (c) => hand(c, c.mind.includes(HABIT) ? 'It is blue.' : 'It is red.'), { atOnce: 3 })
  const r = await w.did(w.start('train', { who: { creature: 1 }, test: w.own, goal: 3, rounds: 1 }))
  assert.deepEqual([r.state, r.work, r.rounds.map((x: any) => x.right), r.lessons.map((l: any) => l.text)], ['done', true, [0, 3], [HABIT]], r.why)
  await w.no({ do: 'trial-fresh', id: r.id }, 409, /for questions only/)
  assert.deepEqual([w.alive(), w.leftOver()], [[], 0])
  const few = (await w.ok({ do: 'trial-test-add', test: { ...WORK, name: 'Few', more: [] } })).trial!.test!.id
  await w.no(w.start('train', { who: { creature: 1 }, test: few }), 409, /“Few” has too few tasks for practice/)
  await w.no(w.start('breed', { goal: 'blue', a: { creature: 1 }, b: { creature: w.other }, tests: [few] }), 409, /too few tasks for breeding/)
})

test('who hands in nothing gets nothing, who never woke is not counted, and a file that is a link is not read', async (t) => {
  let n = 0
  const w = await works(t, async (c) => { n++; if (n === 1) return; if (n === 2) return symlinkSync('/etc/passwd', join(c.home, 'out.txt')); writeFileSync(join(c.home, 'out.txt'), 'blue'); return hand(c, 'It is in the file.') })
  const files = { name: 'Files', tasks: [0, 1, 2].map((i) => ({ ...task(i), work: { files: [], result: ['out.txt'] } })), more: [] }
  const id = (await w.ok({ do: 'trial-test-add', test: files })).trial!.test!.id, r = await w.did(w.start('test', { who: [{ creature: 1 }], tests: [id] }))
  assert.equal(r.state, 'done', r.why)
  assert.deepEqual([r.cells[0][0].scores, r.cells[0][0].why], [[0, 0, 1], ['It handed in nothing.', 'It handed in nothing.', 'It said “blue”.']])
  assert.equal(r.cells[0][0].said[2], 'It is in the file.\n\nout.txt:\nblue')
})

test('copies that do not wake say nothing about it: the test fails and says so', async (t) => {
  const w = await works(t, async () => {}, { comes: () => false }), r = await w.did(w.start('test', { who: [{ creature: 1 }], tests: [w.own] }))
  assert.deepEqual([r.state, r.why], ['failed', 'the copies did not wake for 3 of 3 tasks; try again'])
  assert.deepEqual([w.alive(), w.leftOver()], [[], 0])
})

test('stopped in the middle, the copy is ended; what is left of a helper that stopped is ended by the next', async (t) => {
  const w = await works(t, () => new Promise((r) => setTimeout(r, 150)))
  const { id } = (await w.ok({ ...w.start('test', { who: [{ creature: 1 }], tests: [w.own] }), start: true })).trial!.run!
  while (!w.seen.length) await new Promise((r) => setTimeout(r, 5))
  const at = w.seen[0]!.id
  // nobody else has to do with it
  assert.equal((await w.s.handle({ do: 'experiment-list' })).ok, true)
  await w.ok({ do: 'trial-stop', id })
  assert.deepEqual([(await w.end(id)).state, w.alive(), w.leftOver()], ['stopped', [], 0])
  await w.no({ do: 'village-mine', by: at }, 404, /not found/)
})

test('a run may not spend more than it was given: a copy only begins when all it could spend is left', async (t) => {
  const w = await works(t, async (c) => { await c.pay(); await hand(c, 'blue') })
  const r = await w.did({ ...w.start('test', { who: [{ creature: 1 }], tests: [w.own] }), most: 0.01 })
  assert.deepEqual([r.state, w.seen.length], ['stopped', 0]); assert.match(r.why, /used what it may spend/)
})

test('a copy has a part of the lab’s money and no more, and thinks with the model of the test', async (t) => {
  const limits: unknown[] = []
  const w = await works(t, async (c) => { limits.push(givenTo(w.models, c.id)); await hand(c, 'blue') })
  await w.did(w.start('test', { who: [{ creature: 1 }], tests: [w.own] }))
  const g = limits[0] as { model: string; lab: boolean; limit: { day: number } }
  assert.deepEqual([g.model, g.lab], ['openrouter', true]); assert.ok(g.limit.day > 0 && g.limit.day <= 50)
})

// ---- the tests themselves
test('the tests of the app that are real work come out the same each time, and their programs are wrong until they are put right', () => {
  assert.deepEqual(WORK_TESTS.map((x) => [x.id, x.tasks.length, x.more.length]), [['files-1', 5, 5], ['repair-1', 5, 5]])
  const { name, about, tasks, more } = WORK_TESTS[0]!
  assert.deepEqual(parseTest({ name, about, tasks, more }), { name, about, tasks, more })
  assert.equal(new Set(WORK_TESTS.flatMap((x) => [...x.tasks, ...x.more]).map((x) => JSON.stringify(x))).size, 20)
  // a test never changes: another one gets another id
  assert.deepEqual(WORK_TESTS.map((x) => [...x.tasks, ...x.more].map((y) => ('words' in y.look ? y.look.words.map((g) => g[0]).join() : ''))), RIGHT)
  const mends: [RegExp | string, string][] = [['len(numbers) - 1', 'len(numbers)'], ['sorted(lines)', 'sorted(lines, key=int)'], ['line.strip()', 'line.strip().lower()'], ['total = int(count)', 'total += int(count)'], ['* 100', '* 60']]
  for (const list of [WORK_TESTS[1]!.tasks, WORK_TESTS[1]!.more]) list.forEach((x, i) => {
    const dir = mkdtempSync(join(tmpdir(), 'repair-')), [program, data] = x.work!.files, run = (text: string) => { writeFileSync(join(dir, 'check.py'), text); return execFileSync('python3', ['-I', 'check.py'], { cwd: dir, encoding: 'utf8' }) }
    writeFileSync(join(dir, 'data.txt'), data!.text)
    assert.equal(worth(x.look, run(program!.text)), 0, x.ask)
    assert.equal(worth(x.look, run(program!.text.replace(...mends[i]!))), 1, x.ask)
  })
})
const RIGHT = [
  ['98', 'Dan Fischer,Cleo Engel,Ada Abel', 'B154,B157', 'wire,hooks,gloves', '38', '38', 'Ines Engel,Hugo Duarte,Ben Abel', 'B153,B156', 'sandpaper,hooks,brushes', '35'],
  ['581', '144', '8', '4360', '1225', '593', '157', '7', '5005', '1315'],
]

test('what a person may write as real work', () => {
  const bad = (over: object, say: RegExp) => assert.throws(() => parseTest({ ...WORK, ...over }), say), with1 = (work: object) => ({ tasks: [{ ...task(0), work }, task(1), task(2)] })
  assert.equal(parseTest(WORK).tasks[0]!.work!.files[0]!.name, 'note.txt')
  for (const name of ['../x', 'a/b', '.profile', '', 'a\nb', '..']) bad(with1({ files: [{ name, text: 'x' }], result: [] }), /number 1: a task has/)
  bad(with1({ files: [{ name: 'a', text: 'x' }, { name: 'a', text: 'y' }], result: [] }), /number 1/)
  bad(with1({ files: [], result: ['../x'] }), /number 1/)
  bad({ tasks: [task(0), task(1), { ask: 'Why?', look: { judge: 'It says why.' } }] }, /real work, or it is questions/)
  bad({ tasks: Array.from({ length: 8 }, (_, i) => ({ ...task(i), work: { files: [{ name: 'a', text: 'x'.repeat(190_000) }], result: [] } })) }, /too large together/)
  bad({ tasks: [task(0), task(1)] }, /3 to 50/)
})

test('finished jobs become a test: what had to be different is what the result is marked by, and the copy is not told', () => {
  const job = (i: number) => ({ text: `Write offer ${i}`, files: [{ name: 'prices.csv', text: 'a,1' }], changed: i === 0 ? ['Leave out the discount.'] : [], answers: i === 1 ? ['In euros.'] : [] })
  const few = fromJobs('Offers', [0, 1, 2, 3].map(job)), many = fromJobs('Offers', [0, 1, 2, 3, 4, 5, 6].map(job))
  assert.deepEqual([few.tasks.length, few.more.length, many.tasks.length, many.more.length], [4, 0, 4, 3])
  assert.deepEqual(parseTest(few), few)
  const [a, b] = few.tasks as [Task, Task]
  assert.match((a.look as { judge: string }).judge, /Leave out the discount/); assert.ok(!JSON.stringify([a.ask, a.notes, a.work]).includes('discount'))
  assert.deepEqual(b.notes, ['The person said about it: In euros.'])
  assert.match(judging([{ task: a, said: 'Here.' }]).prompt, /prices\.csv/)
})

test('how jobs went is told to whoever trains or plans, and only what the web app may say of them', () => {
  const p = proofFrom({ good: 4, once: 1, changed: ['Shorter, please.', 7], cannot: ['Book a table'], more: 'x' })!
  assert.deepEqual(p, { good: 4, once: 1, changed: ['Shorter, please.'], cannot: ['Book a table'] })
  for (const v of [null, {}, { good: 1, once: 2 }, { good: -1, once: 0 }]) assert.equal(proofFrom(v), null)
  const t = TESTS[0]!, weak = [{ task: t.more[0]!, said: 'Yes.', score: 0 }]
  assert.match(teaching(t, weak, [], p).prompt, /Shorter, please\./); assert.ok(!teaching(t, weak, []).prompt.includes('real jobs'))
  const plan = planning('writes well', [{ n: 1, genes: {}, proof: p }, { n: 2, genes: {} }], TESTS).prompt
  assert.match(plan, /"acceptedAtOnce":1/); assert.match(plan, /"realWork":true/)
  assert.equal(TESTS.filter(isWork).length, 2)
})

test('the benchmark of real work: copies do tasks made from a seed, and so does a copy with nobody\'s thoughts', async (t) => {
  const seed = '0badc0de', parts = benchTasks('work-1', seed), keys = parts.flatMap((p) => p.tasks.map((x, k) => ({ x, right: p.keys[k]!.right })))
  const w = await works(t, async (c) => {
    const { x, right } = keys.find((k) => c.told.includes(k.x.ask.slice(0, 60)))!
    for (const f of x.work!.files) assert.equal(readFileSync(join(c.home, f.name), 'utf8'), f.text)
    // whoever has the habit does it; the one with no thoughts of its own gives up
    const can = c.mind.includes('Reads twice.')
    for (const name of x.work!.result) if (can) writeFileSync(join(c.home, name), `${right}\n`)
    await hand(c, can ? right : 'I could not find it out.')
  }, { atOnce: 4 })
  w.remember(1, 7, 'skill', 'Reads twice.')
  await w.ok({ do: 'lab-set', day: 40 })
  const r = await w.did(w.start('bench', { bench: 'work-1', who: [{ creature: 1 }], seed, times: 1 }))
  assert.deepEqual([r.state, r.grades.who[0].parts.map((g: any) => [g.right, g.of]), r.grades.bare.parts.map((g: any) => [g.right, g.of]), r.grades.who[0].change.word], ['done', [[5, 5], [5, 5]], [[0, 5], [0, 5]], 'better'], r.why)
  assert.equal(w.seen.length, 20)
  assert.deepEqual([w.alive(), w.leftOver()], [[], 0])
})
