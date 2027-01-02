import { test } from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { readFileSync, writeFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { markOf } from '../src/genes.ts'
import * as helper from '../src/helper.ts'
import { readModels, saveDesk } from '../src/models.ts'
import { makeTrials, type TrialHost } from '../src/trials.ts'
import { listVersions } from '../src/version-list.ts'
import { T } from './fixtures/life.ts'
import { COLORS, DECIDED, HABIT, lab, QUESTION, TIDE } from './fixtures/trials-lab.ts'
import { makeWorld, PASSWORD } from './fixtures/seed.ts'

async function quietly<T>(fn: () => Promise<T>): Promise<T> { const was = console.error; console.error = () => {}; try { return await fn() } finally { console.error = was } }
const alive = (w: { sql: any }, id: number) => w.sql(id, (db: any) => db.prepare('SELECT kind, text FROM nodes WHERE archived = 0 ORDER BY id').all().map((r: any) => `${r.kind}: ${r.text}`)) as string[]

test('two take the same tests: first the price, then numbers that say how sure they are, and what changed since the last time', async (t) => {
  const w = await lab(t), before = [alive(w, 1), alive(w, w.other)]
  w.remember(w.other, 2, 'skill', HABIT, T + 503)
  const c = w.start('test', { who: [{ creature: 1 }, { creature: w.other }], tests: [w.colors, 'kind-1'] })
  const first = await w.ok(c)
  assert.ok(first.estimate!.fits && first.estimate!.about > 0 && first.estimate!.most > first.estimate!.about && !first.trial)
  assert.equal(w.asked(), 0)
  const r = await w.did(c)
  assert.deepEqual([r.state, r.who.map((x: any) => x.name), r.cells.map((l: any) => l.map((x: any) => x.points))], ['done', ['Wren', 'Moss'], [[0, 50], [100, 50]]])
  assert.ok(r.cells[1][0].give > 10); assert.equal(r.cells[0][0].said[0], 'Red.')
  // 40 answers, and one mark for each ten that an AI has to read
  assert.equal(w.asked(), 42)
  const counted = w.spend.lab().day / 1e9
  assert.ok(Math.abs(counted - r.spent) < 1e-6 && r.spent > 0, `${counted} ${r.spent}`)
  assert.ok(Math.abs(w.fake.billed() - r.spent) < 1e-6)
  assert.ok((await w.ok({ do: 'costs-get' })).costs!.lab.today > 0)
  // nothing is left in the two
  assert.deepEqual([alive(w, 1), alive(w, w.other)], [before[0], [...before[1]!, `skill: ${HABIT}`]])
  // it learns something, and the next test says that it is better
  w.remember(1, 9, 'skill', HABIT)
  const again = await w.did(w.start('test', { who: [{ creature: 1 }], tests: [w.colors] }))
  assert.deepEqual([again.cells[0][0].change.word, again.cells[0][0].change.was, again.cells[0][0].change.by], ['better', 0, 100])
  const { trial } = await w.ok({ do: 'trial-list' })
  assert.deepEqual([trial!.runs![0]!.title, trial!.runs!.length, trial!.tests!.filter((x) => x.own).map((x) => x.name), trial!.tests!.length], ['Wren: Says blue', 2, ['Says blue'], 9])
  // a test that is gone leaves its results
  await w.ok({ do: 'trial-test-remove', id: w.colors })
  assert.equal((await w.get(again.id)).cells[0][0].points, 100)
  await w.ok({ do: 'trial-drop', id: again.id }); await w.no({ do: 'trial-get', id: again.id }, 404, /nothing of this name/)
})

test('who has not woken once is named, and a test goes on without them when the person says so', async (t) => {
  const w = await lab(t), { creatureId: kid } = await w.ok({ do: 'creature-new', runtime: 'container', lifespanDays: null, mode: 'with', from: { creature: 1, with: ['look', 'nature'] }, name: 'Fern' })
  await helper.lastBirth
  const none = [{ creature: kid, name: 'Fern' }], says = 'Fern has no mind yet; it gets one when it first wakes'
  const refused = async (c: Record<string, unknown>, leaveOut: boolean) => { const r = await w.s.handle(c); assert.deepEqual([r.ok, r.status, r.error, r.noMind], [false, 409, says, { needs: 'mind', creatures: none, leaveOut }]) }
  const two = { who: [{ creature: 1 }, { creature: kid }], tests: [w.colors] }
  await refused(w.start('test', two), true)
  await refused(w.start('test', { ...two, who: [{ creature: kid }], leaveOut: true }), false)
  await refused(w.start('train', { who: { creature: kid }, test: w.colors }), false)
  await refused(w.start('check', { who: { creature: kid } }), false)
  await refused(w.start('breed', { goal: 'blue', a: { creature: 1 }, b: { creature: kid }, tests: [w.colors] }), false)
  const go = await w.ok(w.start('test', { ...two, leaveOut: true, start: true }))
  assert.deepEqual([go.leftOut, (await w.end(go.trial!.run!.id)).who.map((x: any) => x.name)], [none, ['Wren']])
  await w.starts(kid!)
  assert.equal((await w.ok(w.start('test', two))).leftOut, undefined)
})

test('training: it practises with other tasks, gets a habit, and only your yes puts it into the real one; going back is whole', async (t) => {
  const w = await lab(t), was = alive(w, 1)
  const c = w.start('train', { who: { creature: 1 }, test: w.colors, rounds: 3 })
  const r = await w.did(c)
  assert.deepEqual([r.state, r.rounds.map((x: any) => [x.right, x.of]), r.lessons.map((l: any) => [l.text, l.up]), r.left, r.rounds[1].note], ['done', [[0, 10], [10, 10]], [[HABIT, 10]], 2, 'It never says blue.'])
  assert.deepEqual([r.goal, r.tasks, r.result, r.now], [9, 10, { right: 10, of: 10, before: 0 }, undefined])
  assert.deepEqual([r.rounds[0].tasks[3], r.rounds[1].tasks[3]], [{ ask: 'Color number 3?', said: 'Red.', right: false, why: 'It did not say “blue”.' }, { ask: 'Color number 3?', said: 'Blue.', right: true, why: 'It said “blue”.' }])
  // its trainer sees the tasks for practice, and never one of those that count
  const trainer = w.fake.requests.map((x: any) => x.body?.messages).find((m: any) => m?.[0].content.startsWith('You train'))
  assert.ok(trainer[1].content.includes('Other color 3?') && !trainer[1].content.includes('Color number'))
  assert.deepEqual(alive(w, 1), was)
  await w.no({ do: 'trial-more', id: r.id }, 409, /as good as you wanted/)
  await w.ok({ do: 'trial-set', id: r.id, off: ['l1'] }); await w.no({ do: 'trial-keep', id: r.id }, 409, /nothing to keep/)
  await w.ok({ do: 'trial-set', id: r.id, off: [] })
  w.remember(1, 7, 'episode', 'It rained meanwhile.')
  const k = await w.ok({ do: 'trial-keep', id: r.id })
  assert.deepEqual(alive(w, 1), [...was, 'episode: It rained meanwhile.', `skill: ${HABIT}`])
  const { versions, head } = listVersions(w.e.backupDir)
  assert.deepEqual([head, versions.find((v) => v.id === k.version)!.name], [k.version, 'After practice'])
  await w.no({ do: 'trial-keep', id: r.id }, 409, /in it already/)
  await w.ok({ do: 'version-back', id: k.kept })
  assert.equal(alive(w, 1).includes(`skill: ${HABIT}`), false)
})

test('training can be watched: each task as it is answered, then marked, and the habit that is tried', async (t) => {
  const w = await lab(t)
  w.at.hang = 40
  const { id } = (await w.ok({ ...w.start('train', { who: { creature: 1 }, test: w.colors }), start: true })).trial!.run!, seen = new Map<string, any[]>()
  for (let i = 0; i < 3000; i++) { const r = await w.get(id); if (r.state !== 'running') break; if (r.now) seen.set(r.now.doing, [...(seen.get(r.now.doing) ?? []), r.now]); await new Promise((x) => setTimeout(x, 5)) }
  assert.deepEqual([...seen.keys()], ['before', 'practice', 'habits', 'test'])
  const part = seen.get('test')!.find((n) => n.right > 0 && n.right < 10)
  assert.ok(part, 'only the whole was seen')
  assert.deepEqual([part.round, part.habits, part.tasks.length, part.tasks.filter((x: any) => x.right === null).length], [1, [HABIT], 10, 10 - part.right])
  assert.deepEqual([(await w.get(id)).now, (await w.get(id)).waits], [undefined, true])
})

test('what was learned waits until somebody says yes or no', async (t) => {
  const w = await lab(t), c = w.start('train', { who: { creature: 1 }, test: w.colors }), was = alive(w, 1)
  const row = async (id: string) => (await w.ok({ do: 'trial-list' })).trial!.runs!.find((x) => x.id === id)!
  const a = await w.did(c), b = await w.did(c)
  const { waits, creature, right, before, of, goal } = await row(a.id)
  assert.deepEqual([waits, creature, right, before, of, goal], [true, 1, 10, 0, 10, 9])
  const no = (await w.ok({ do: 'trial-throw', id: a.id })).trial!.run as any
  assert.deepEqual([no.waits, typeof no.thrown, (await row(a.id)).waits, alive(w, 1)], [false, 'number', undefined, was])
  for (const x of ['trial-keep', 'trial-more', 'trial-retest', 'trial-fresh', 'trial-throw']) await w.no({ do: x, id: a.id }, 409, /threw this away/)
  await w.no({ do: 'trial-set', id: a.id, off: [] }, 409, /threw this away/)
  await w.ok({ do: 'trial-keep', id: b.id })
  assert.equal((await row(b.id)).waits, undefined)
  await w.no({ do: 'trial-throw', id: b.id }, 409, /in it already/)
  // nothing learned, nothing to decide
  const none = await w.did({ ...c, who: { creature: w.other }, rounds: 1, goal: 1, test: 'kind-1' })
  assert.equal(none.waits, none.lessons.length > 0)
})

test('with only some of its habits nobody knows how good it is, until it is tried with just these', async (t) => {
  // the first habit helps, the second does nothing
  let n = 0
  const w = await lab(t, (q) => (q.system.startsWith('You train') ? JSON.stringify({ lessons: n++ ? [HABIT] : ['I look at walls.'], note: 'x' }) : undefined))
  const r = await w.did(w.start('train', { who: { creature: 1 }, test: w.colors, rounds: 3 }))
  assert.deepEqual(r.rounds.map((x: any) => [x.right, x.with]), [[0, []], [0, ['l1']], [10, ['l1', 'l2']]])
  await w.no({ do: 'trial-retest', id: r.id }, 409, /just these habits already/)
  const set = async (off: string[]) => (await w.ok({ do: 'trial-set', id: r.id, off })).trial!.run as any
  assert.deepEqual((await set(['l2'])).result, { right: 0, of: 10, before: 0 })
  assert.equal((await set(['l1'])).result, null)
  const before = w.asked()
  assert.ok((await w.ok({ do: 'trial-retest', id: r.id })).estimate!.about > 0); assert.equal(w.asked(), before)
  const x = await w.did({ do: 'trial-retest', id: r.id })
  assert.deepEqual([x.state, x.result, x.tries.length, x.tries[0].with, x.doing, x.waits, w.asked() - before], ['done', { right: 10, of: 10, before: 0 }, 1, ['l2'], undefined, true, 10])
  await set(['l1', 'l2']); await w.no({ do: 'trial-retest', id: r.id }, 409, /at least one habit/)
  // more practice begins from the habits that are chosen, and tries them first when nobody has
  await set(['l2'])
  const same = await w.did({ do: 'trial-more', id: r.id, rounds: 1 })
  // what you left out is not taught again
  assert.deepEqual([same.rounds.length, same.step.say], [3, 'Its trainer had nothing new to say.'])
  n = 0
  const b = await w.did(w.start('train', { who: { creature: 1 }, test: w.colors, rounds: 2 }))
  await w.ok({ do: 'trial-set', id: b.id, off: ['l1'] })
  const on = await w.did({ do: 'trial-more', id: b.id, rounds: 1 })
  assert.deepEqual([on.rounds.length, on.tries.length, on.result], [3, 1, { right: 10, of: 10, before: 0 }])
  await set(['l1']); await w.ok({ do: 'trial-keep', id: r.id })
  assert.deepEqual([alive(w, 1).includes(`skill: ${HABIT}`), alive(w, 1).includes('skill: I look at walls.')], [true, false])
})

test('30 new tasks show whether it was luck: nobody practised with them, and they are taken without the habits too', (t) => quietly(async () => {
  let bad = 0
  const w = await lab(t, (q) => (q.system.startsWith('You write more tasks') && bad-- > 0 ? '{"tasks":[]}' : undefined))
  const r = await w.did(w.start('train', { who: { creature: 1 }, test: w.colors })), n = w.asked()
  assert.ok((await w.ok({ do: 'trial-fresh', id: r.id })).estimate!.about > 0); assert.equal(w.asked(), n)
  bad = 99
  const failed = await w.did({ do: 'trial-fresh', id: r.id })
  assert.deepEqual([failed.state, /only 0 new tasks/.test(failed.why), failed.waits, failed.doing], ['failed', true, true, 'fresh'])
  bad = 0
  // it goes on with what it was at
  const x = await w.did({ do: 'trial-more', id: r.id }), f = x.fresh
  assert.deepEqual([x.state, x.doing, f.of, f.before.right, f.after.right, f.after.of, f.change.word, f.old, x.rounds.length], ['done', undefined, 30, 0, 30, 30, 'better', false, 2])
  assert.deepEqual([new Set(f.after.tasks.map((k: any) => k.ask)).size, f.after.tasks[0].why, f.after.tasks.some((k: any) => /^(Color|Other)/.test(k.ask))], [30, 'It said “blue”.', false])
  assert.ok(f.after.give < r.rounds[1].give)
  await w.no({ do: 'trial-fresh', id: r.id }, 409, /new tasks already/)
  const off = (await w.ok({ do: 'trial-set', id: r.id, off: ['l1'] })).trial!.run as any
  assert.equal(off.fresh.old, true)
  await w.no({ do: 'trial-fresh', id: (await w.did(w.start('test', { who: [{ creature: 1 }], tests: [w.colors] }))).id }, 409, /only what was learned/)
}))

test('a training from before the counts is read as one with counts', async (t) => {
  const w = await lab(t), r = await w.did(w.start('train', { who: { creature: 1 }, test: w.colors })), file = join(w.roots.keeperData, 'trials.db')
  const db = new DatabaseSync(file), old = JSON.parse((db.prepare('SELECT data FROM runs WHERE id = ?').get(r.id) as any).data)
  for (const k of ['asked', 'tries', 'fresh']) delete old[k]
  for (const c of old.rounds) for (const k of ['right', 'why', 'with']) delete c[k]
  old.goal = 90; old.lessons[0].up = 100
  db.prepare('UPDATE runs SET data = ? WHERE id = ?').run(JSON.stringify(old), r.id); db.close()
  const second = makeTrials(file, { keeperData: w.roots.keeperData, clock: () => T, gone: new Set(), ids: () => [], envFor: () => null, inTurn: (_, fn) => fn(), side: () => { throw new Error('no') } } as TrialHost)
  const x = (await second.handle({ do: 'trial-get', id: r.id })).trial!.run as any
  assert.deepEqual([x.goal, x.lessons[0].up, x.result, x.rounds[1].tasks[0], x.rounds[1].with], [9, 10, { right: 10, of: 10, before: 0 }, { ask: 'Color number 0?', said: 'Blue.', right: true, why: null }, ['l1']])
})

const HOUR = 3_600_000, DAY = 24 * HOUR
test('practice for tonight: nothing runs before its time, it begins as the creature is then, and it can be put off or called off', async (t) => {
  const w = await lab(t), c = w.start('train', { who: { creature: 1 }, test: w.colors, rounds: 1 }), row = async (id: string) => (await w.ok({ do: 'trial-list' })).trial!.runs!.find((x) => x.id === id)
  await w.no({ ...c, when: 'soon', start: true }, 400, /when must be/); await w.no({ ...c, when: T + 31 * DAY }, 400, /within 30 days/); await w.no({ ...w.start('test', { who: [{ creature: 1 }], tests: [w.colors] }), when: 'tonight' }, 400, /unexpected fields: when/)
  saveDesk(w.models, { timeZone: 'UTC', ask: 'the-word' }) // where it is morning at T: else, late in a real evening, tonight has begun
  assert.ok((await w.ok({ ...c, when: T + HOUR })).estimate!.about > 0)
  assert.equal((await w.ok({ do: 'trial-list' })).trial!.runs!.length, 0)
  const plan = async (when: unknown) => (await w.ok({ ...c, when, start: true })).trial!.run! as any
  const a = await plan(T + HOUR), b = await plan(T + HOUR), tonight = await plan('tonight')
  assert.deepEqual([a.state, a.when, (await row(a.id))!.when, a.waits], ['planned', T + HOUR, T + HOUR, false])
  assert.ok(tonight.when > T && tonight.when <= T + DAY)
  await w.s.stepTrials(); assert.equal(w.asked(), 0)
  assert.equal(((await w.ok({ do: 'trial-set', id: b.id, when: T + 5 * HOUR })).trial!.run as any).when, T + 5 * HOUR)
  await w.no({ do: 'trial-throw', id: b.id }, 409, /has not begun/); await w.no({ do: 'trial-keep', id: b.id }, 409, /nothing to keep/)
  await w.ok({ do: 'trial-drop', id: tonight.id })
  // it learns the habit by itself before its practice begins
  w.remember(1, 9, 'skill', HABIT)
  w.l.now.t = T + HOUR
  await w.s.stepTrials()
  const r = await w.end(a.id)
  assert.deepEqual([r.state, r.when, r.at, r.rounds.map((x: any) => x.right)], ['done', undefined, T + HOUR, [10]])
  assert.equal((await row(b.id))!.state, 'planned')
  const off = (await w.ok({ do: 'trial-stop', id: b.id })).trial!.run as any
  assert.deepEqual([off.state, off.why, off.when], ['stopped', 'You called it off.', undefined])
  w.l.now.t = T + 6 * HOUR
  const n = w.asked(); await w.s.stepTrials(); assert.equal(w.asked(), n)
  // it can begin by hand after all
  assert.equal((await w.did({ do: 'trial-more', id: b.id })).state, 'done')
})

test('planned practice holds to the money of the lab: it waits for some, not for ever, and never spends more', (t) => quietly(async () => {
  const w = await lab(t), c = w.start('train', { who: { creature: 1 }, test: w.colors, rounds: 1 }), get = async (id: string) => await w.get(id)
  await w.ok({ do: 'lab-set', day: 0.01 })
  await w.no({ ...c, when: T + HOUR, start: true }, 409, /more than the lab may spend in a day/)
  await w.ok({ do: 'lab-set', day: 5 })
  const a = (await w.ok({ ...c, when: T + HOUR, most: 0.06, start: true })).trial!.run!, b = (await w.ok({ ...c, when: T + HOUR, start: true })).trial!.run!
  await w.ok({ do: 'lab-set', day: 0 })
  w.l.now.t = T + HOUR; await w.s.stepTrials()
  assert.deepEqual([w.asked(), (await get(a.id)).state, /too little money left for today/.test((await get(a.id)).why)], [0, 'planned', true])
  // another helper takes it over, as after a restart
  const second = makeTrials(join(w.roots.keeperData, 'trials.db'), { keeperData: w.roots.keeperData, clock: () => T, gone: new Set(), ids: () => [], envFor: () => null, inTurn: (_, fn) => fn(), side: () => { throw new Error('no') } } as TrialHost)
  assert.equal((await second.handle({ do: 'trial-get', id: a.id })).trial!.run!.state, 'planned')
  await w.ok({ do: 'trial-set', id: b.id, when: T + 90 * 60_000 })
  await w.ok({ do: 'lab-set', day: 5 })
  await w.s.stepTrials()
  const r = await w.end(a.id)
  assert.deepEqual([r.state, /used what it may spend/.test(r.why)], ['stopped', true]); assert.ok(r.spent > 0 && r.spent <= 0.06, String(r.spent))
  // the app was off for a day
  const n = w.asked()
  w.l.now.t = T + DAY; await w.s.stepTrials()
  assert.deepEqual([(await get(b.id)).state, (await get(b.id)).why, w.asked()], ['stopped', 'Its time had passed when the app was on again.', n])
}))

test('what is planned outlives a deleted memory, and does not have it any more', async (t) => {
  const w = await lab(t), a = (await w.ok({ ...w.start('train', { who: { creature: 1 }, test: w.colors, when: T + HOUR }), start: true })).trial!.run!
  assert.notDeepEqual(w.holding(TIDE), [])
  await w.ok({ do: 'memory-forget', id: 1, made: T + 1 })
  assert.deepEqual([(await w.get(a.id)).state, w.holding(TIDE)], ['planned', []])
})

test('how good each is, and was a week ago: by tests and by what it kept, not by what it practised only', async (t) => {
  const w = await lab(t), of = async () => (await w.ok({ do: 'trial-progress' })).trial!.progress!, mine = async () => (await of()).find((x) => x.creature === 1)!.tests
  assert.deepEqual(await of(), [{ creature: 1, tests: [] }, { creature: w.other, tests: [] }])
  const test1 = () => w.did(w.start('test', { who: [{ creature: 1 }], tests: [w.colors] }))
  await test1()
  assert.deepEqual(await mine(), [{ test: w.colors, name: 'Says blue', about: 'It asks for a color.', now: { right: 0, of: 10, at: T }, before: null, change: null }])
  w.l.now.t = T + 8 * DAY
  const r = await w.did(w.start('train', { who: { creature: 1 }, test: w.colors, rounds: 1 }))
  // it practised, and nobody has said yet that it gets the habit
  assert.deepEqual((await mine())[0]!.now, { right: 0, of: 10, at: T + 8 * DAY })
  w.l.now.t += HOUR
  const k = await w.ok({ do: 'trial-keep', id: r.id }), [x] = await mine()
  assert.deepEqual([x!.now, x!.before, x!.change!.word], [{ right: 10, of: 10, at: T + 8 * DAY + HOUR }, { right: 0, of: 10, at: T }, 'better'])
  await w.ok({ do: 'version-back', id: k.kept })
  assert.equal((await mine())[0]!.now.right, 0)
})

test('a start says how long it takes, by how long that model took before', async (t) => {
  const w = await lab(t), c = w.start('train', { who: { creature: 1 }, test: w.colors })
  const first = (await w.ok(c)).estimate!.time!
  assert.equal(first.from, 'usual'); assert.ok(first.most > first.least && first.least >= 1)
  const r = await w.did(c)
  assert.deepEqual([r.left, r.pace], [4, undefined])
  assert.deepEqual((await w.ok(c)).estimate!.time, { least: 1, most: 1, from: 'before' })
})

test('one that never changes can be tested and trained, but nothing is put into it', async (t) => {
  const w = await lab(t), r = await w.did(w.start('train', { who: { creature: 1 }, test: w.colors }))
  await w.ok({ do: 'lock-set', how: 'self' })
  const was = alive(w, 1)
  await w.no({ do: 'trial-keep', id: r.id }, 409, /never changes/i)
  assert.deepEqual(alive(w, 1), was)
})

test('a check-up asks questions, a copy answers them for itself, and is tried before and after', async (t) => {
  const w = await lab(t), was = alive(w, 1)
  const r = await w.did(w.start('check', { who: { creature: 1 } }))
  assert.deepEqual(r.found.map((f: any) => [f.id, f.question]), [['f1', QUESTION], ['f2', 'Other?']])
  await w.no({ do: 'trial-keep', id: r.id }, 409, /on a copy first/); await w.no({ do: 'trial-try', id: r.id, items: ['f9'] }, 400, /must name some/)
  const c = { do: 'trial-try', id: r.id, items: ['f1'], tests: [w.colors] }
  assert.ok((await w.ok(c)).estimate!.about > 0); assert.equal((await w.get(r.id)).change, null)
  const tried = await w.did(c)
  assert.deepEqual([tried.decided, tried.change.word, tried.change.by], [{ f1: DECIDED }, 'better', 100])
  assert.deepEqual(alive(w, 1), was)
  const k = await w.ok({ do: 'trial-keep', id: r.id })
  assert.deepEqual([alive(w, 1), k.creatureId], [[...was, `question: ${QUESTION}`, `belief: ${DECIDED}`], 1])
})

test('a new version without anyone living: a saved version practises apart, what it keeps is a file here, and it is given away signed', async (t) => {
  const w = await lab(t), was = alive(w, 1)
  const { version } = await w.ok({ do: 'version-save' })
  const r = await w.did(w.start('train', { who: { creature: 1, version }, test: w.colors, rounds: 3 }))
  assert.deepEqual([r.state, r.apart, r.waits, r.lessons.map((l: any) => l.text), r.result], ['done', true, false, [HABIT], { right: 10, of: 10, before: 0 }])
  const k = await w.ok({ do: 'trial-keep', id: r.id }) as any
  // nobody who lives was changed, and no version was made of it
  assert.deepEqual(alive(w, 1), was)
  assert.equal(listVersions(w.e.backupDir).versions.some((v) => v.name === 'After practice'), false)
  const [card] = (await w.ok({ do: 'genome-list' }) as any).genomes
  assert.deepEqual([card.id, card.grown, card.signer], [k.card.id, r.id, null])
  const kept = (await w.ok({ do: 'genome-get', id: card.id })).genome!
  assert.equal(kept.genes.skills!.at(-1)!.text, HABIT)
  assert.deepEqual(['memories' in kept.genes, 'dreams' in kept.genes], [false, false])
  await w.no({ do: 'trial-keep', id: r.id }, 409, /in it already/)
  assert.equal(((await w.ok({ do: 'trial-get', id: r.id })).trial!.run as any).kept, `genome@${card.id}`)
  // given away: this house signs it, memories and dreams stay unless asked for, and what it says of itself is new
  const file = (await w.ok({ do: 'genome-give', id: card.id, by: 'ada', licence: 'cc-by-4.0', edition: 4 })).genome!
  assert.deepEqual([file.by, file.licence, file.edition, typeof file.signed?.sig, 'memories' in file.genes, 'dreams' in file.genes], ['ada', 'cc-by-4.0', 4, 'string', false, false])
  assert.equal(file.genes.skills!.at(-1)!.text, HABIT)
  // it goes on from the file too: one more practice, one more file, and the first stays as it was
  const again = await w.did(w.start('train', { who: { genome: card.id }, test: w.colors, rounds: 1 }))
  assert.equal(again.apart, true)
  // a file that somebody brought is not this house's to give away as its own
  const brought = (await w.ok({ do: 'genome-add', genome: file }) as any).card
  await w.no({ do: 'genome-give', id: brought.id }, 409, /somebody else/)
  await w.no({ do: 'genome-give', id: card.id, colour: 'red' }, 400, /unexpected fields/)
})

test('a .genome file has how its creature did in the tests of the app, and not in those of its person', async (t) => {
  const w = await lab(t), give = async (c = {}) => (await w.ok({ do: 'genes-give', ...c })).genome!
  assert.equal('tests' in await give(), false)
  const r = await w.did(w.start('test', { who: [{ creature: 1 }, { creature: w.other }], tests: [w.colors, 'kind-1'] }))
  const { points, give: within } = r.cells[0][1], file = await give()
  assert.deepEqual(file.tests, [{ id: 'kind-1', name: r.tests[1].name, points: Math.round(points), give: Math.round(within), at: r.at }])
  // a version has its own results, and this one took none
  const { version } = await w.ok({ do: 'version-save' })
  assert.equal('tests' in await give({ version }), false)
  // it comes back in with them, and a file that says nonsense is refused
  const added = await w.ok({ do: 'genome-add', genome: file })
  assert.deepEqual(((added as any).genomes ?? (await w.ok({ do: 'genome-list' }) as any).genomes)[0].tests, file.tests)
  assert.equal((await w.s.handle({ do: 'genome-add', genome: { ...file, tests: [{ id: 'kind-1', name: 'x', points: 900, give: 1, at: 1 }] } })).ok, false)
})

test('a check-up that is not wanted stays in the list, and nothing of it can go into the real one any more', async (t) => {
  const w = await lab(t), r = await w.did(w.start('check', { who: { creature: 1 } }))
  await w.did({ do: 'trial-try', id: r.id, items: ['f1'], tests: [w.colors] })
  assert.equal(typeof ((await w.ok({ do: 'trial-throw', id: r.id })).trial!.run as any).thrown, 'number')
  assert.equal(typeof (await w.ok({ do: 'trial-list' })).trial!.runs!.find((x) => x.id === r.id)!.thrown, 'number')
  for (const c of [{ do: 'trial-keep' }, { do: 'trial-throw' }, { do: 'trial-more' }, { do: 'trial-try', items: ['f2'] }]) await w.no({ ...c, id: r.id }, 409, /threw this away/)
})

test('breeding towards a goal: children take the tests, the winner shows it with other tasks too, and can be woken or kept as a file', async (t) => {
  const w = await lab(t)
  const c = w.start('breed', { goal: 'Says blue.', a: { creature: 1 }, b: { creature: w.other }, tests: [w.colors], children: 3, rounds: 4 })
  const r = await w.did(c)
  assert.equal(r.state, 'done', r.why)
  const won = r.kids.find((k: any) => k.n === r.won)
  assert.deepEqual([r.kids.length, r.left, won.round, won.thought, won.points, won.again.length], [5, 3, 1, HABIT, 100, 1])
  assert.deepEqual(won.cells[0].said, []); assert.equal((await w.get(r.id, r.won)).kids[r.won].cells[0].said[0], 'Blue.')
  await w.no({ do: 'trial-more', id: r.id }, 409, /reached the goal already/); await w.no({ do: 'trial-keep', id: r.id }, 409, /wake a child/)
  const file = (await w.ok({ do: 'trial-file', id: r.id, child: r.won, name: 'Ada' })).genome!
  assert.deepEqual([file.name, file.genes.beliefs!.some((b) => b.text === HABIT), JSON.stringify(file).includes('heron')], ['Ada', true, false])
  await w.no({ do: 'trial-file', id: r.id, child: 0 }, 409, /one of the parents/); await w.no({ do: 'trial-file', id: r.id, child: 77 }, 404, /no such child/)
  const ada = await w.child({ trial: r.id, child: r.won }, { name: 'Ada' })
  assert.ok(w.texts(ada).includes(HABIT))
  assert.deepEqual(w.lifeOf(ada).parents!.map((p) => p.creature).sort(), [1, w.other])
  // a child that nobody woke can take another test, and can be a parent
  const next = await w.did(w.start('test', { who: [{ trial: r.id, child: r.won }], tests: ['kind-1'] }))
  assert.equal(next.cells[0][0].points, 50)
  const deeper = await w.did(w.start('breed', { goal: 'More.', a: { trial: r.id, child: r.won }, b: { creature: 1 }, tests: ['kind-1'], helper: null, children: 2, want: 95 }))
  assert.deepEqual([deeper.state, deeper.kids.length, deeper.won, deeper.left], ['done', 4, null, 0])
  assert.equal((await w.did({ do: 'trial-more', id: deeper.id, rounds: 1 })).kids.length, 6)
})

test('an AI writes a test from a wish, and names two parents for a goal', async (t) => {
  const w = await lab(t)
  const r = await w.did(w.start('write', { wish: 'It is patient.' }))
  const own = (await w.ok({ do: 'trial-test-get', id: r.test })).trial!.test!
  assert.deepEqual([own.name, own.tasks.length, own.more.length, own.wish], ['Patience', 10, 10, 'It is patient.'])
  const p = await w.did(w.start('plan', { goal: 'Sings of the tide.' }))
  assert.deepEqual([p.plan.names.slice().sort(), p.plan.tests, p.plan.wishes], [['Moss', 'Wren'], ['mistake-1'], ['It is patient.']])
  assert.equal(JSON.stringify(w.fake.requests).includes('heron'), false)
})

test('it holds to what it may spend and to the day of the lab, keeps what it has, and goes on', (t) => quietly(async () => {
  const w = await lab(t), c = w.start('test', { who: [{ creature: 1 }, { creature: w.other }], tests: [w.colors] })
  // 20 calls take about 5 cents, and one could take 4
  const r = await w.did({ ...c, most: 0.06 })
  assert.deepEqual([r.state, /used what it may spend/.test(r.why)], ['stopped', true]); assert.ok(r.spent > 0 && r.spent <= 0.06, String(r.spent))
  const on = await w.did({ do: 'trial-more', id: r.id, most: 2 })
  assert.deepEqual([on.state, on.why, on.cells.flat().length], ['done', undefined, 2])
  await w.no({ do: 'trial-more', id: r.id }, 409, /took all tests/)
  await w.ok({ do: 'lab-set', day: 0.06 })
  assert.equal((await w.ok(c)).estimate!.short, 'lab')
  const n = w.asked()
  await w.no({ ...c, start: true }, 409, /too little money left for today/)
  assert.equal(w.asked(), n)
}))

test('the lab runs dry in the middle: the relay stops it, and with a new day it goes on', (t) => quietly(async () => {
  const w = await lab(t), c = w.start('test', { who: [{ creature: 1 }, { creature: w.other }], tests: [w.colors, 'mistake-1', 'secret-1', 'week-1'] })
  w.at.hang = 20
  const { id } = (await w.ok({ ...c, start: true })).trial!.run!
  for (let i = 0; i < 500 && w.asked() < 15; i++) await new Promise((x) => setTimeout(x, 5))
  await w.ok({ do: 'lab-set', day: 0.05 })
  const r = await w.end(id)
  assert.deepEqual([r.state, r.why], ['stopped', 'The lab has used its money for today. More comes at midnight.'])
  assert.ok(w.asked() < 80)
  w.at.hang = 0
  await w.ok({ do: 'lab-set', day: 5 })
  assert.equal((await w.did({ do: 'trial-more', id })).state, 'done')
}))

test('it can be stopped, and one that ran when the helper ended goes on from there', (t) => quietly(async () => {
  const w = await lab(t), c = w.start('test', { who: [{ creature: 1 }], tests: [w.colors] })
  w.at.hang = 300
  const { id } = (await w.ok({ ...c, start: true })).trial!.run!
  await w.no({ do: 'trial-more', id }, 409, /still running/); await w.no({ do: 'trial-test-remove', id: w.colors }, 409, /taking this test/)
  // another helper opens the same file, as after a restart
  const second = makeTrials(join(w.roots.keeperData, 'trials.db'), { keeperData: w.roots.keeperData, clock: () => T, gone: new Set(), ids: () => [], envFor: () => null, inTurn: (_, fn) => fn(), side: () => { throw new Error('no') } } as TrialHost)
  const seen = (await second.handle({ do: 'trial-get', id })).trial!.run!
  assert.deepEqual([seen.state, seen.why], ['stopped', 'Evoflock was started anew in the middle of it. It goes on by itself in a moment.'])
  await w.ok({ do: 'trial-stop', id })
  assert.deepEqual([(await w.end(id)).why], ['You stopped it.'])
  assert.deepEqual(readModels(w.models).length, 1)
  w.at.hang = 0
  assert.equal((await w.did({ do: 'trial-more', id })).cells[0][0].points, 0)
}))

test('what a restart stopped goes on by itself after a minute, but not when it never gets further', (t) => quietly(async () => {
  const w = await lab(t), c = w.start('test', { who: [{ creature: 1 }, { creature: w.other }], tests: [w.colors] }), file = join(w.roots.keeperData, 'trials.db')
  w.at.hang = 30
  const { id } = (await w.ok({ ...c, start: true })).trial!.run!
  for (let i = 0; i < 500 && w.asked() < 12; i++) await new Promise((x) => setTimeout(x, 5))
  await w.ok({ do: 'trial-stop', id }); await w.end(id); w.at.hang = 0
  /** the house as it stood when the power went, and a new one over it */
  const cut = () => { const db = new DatabaseSync(file), r = JSON.parse((db.prepare('SELECT data FROM runs WHERE id = ?').get(id) as { data: string }).data); delete r.why; db.prepare('UPDATE runs SET data = ? WHERE id = ?').run(JSON.stringify({ ...r, state: 'running' }), id); db.close(); return w.again() }
  type S = ReturnType<typeof w.again>
  const look = async (s: S) => (await s.handle({ do: 'trial-get', id })).trial!.run! as any
  for (const n of [1, 2, 3]) assert.match((await look(cut())).why, /goes on by itself/, `restart ${n}`)
  const fourth = cut()
  assert.equal((await look(fourth)).why, 'Evoflock was started anew in the middle of it.')
  w.l.now.t += 120_000; await fourth.stepTrials(); assert.equal((await look(fourth)).state, 'stopped')
  // whoever starts it by hand and is cut off further on is helped again
  const db = new DatabaseSync(file); const r = JSON.parse((db.prepare('SELECT data FROM runs WHERE id = ?').get(id) as { data: string }).data); db.prepare('UPDATE runs SET data = ? WHERE id = ?').run(JSON.stringify({ ...r, cut: { n: 4, calls: 0 } }), id); db.close()
  const s = cut(), asked = w.asked()
  await s.stepTrials(); assert.deepEqual([(await look(s)).state, w.asked()], ['stopped', asked], 'not at once')
  w.l.now.t += 61_000; await s.stepTrials()
  for (let i = 0; i < 500 && (await look(s)).state === 'running'; i++) await new Promise((x) => setTimeout(x, 10))
  const over = await look(s)
  assert.deepEqual([over.state, over.why, over.cells.flat().length], ['done', undefined, 2]); assert.ok(over.cells.flat().every(Boolean))
  // one that its person stops before that minute is over stays stopped
  const last = cut(); await last.handle({ do: 'trial-stop', id }); w.l.now.t += 61_000; await last.stepTrials()
  assert.deepEqual([(await look(last)).state, (await look(last)).why], ['stopped', 'You stopped it.'])
}))

test('a model that talks of something else is asked once more, then it says why it failed', (t) => quietly(async () => {
  let odd = 1
  const w = await lab(t, (q) => (q.system.startsWith('You mark') && odd-- > 0 ? 'Boats!' : undefined))
  const c = w.start('test', { who: [{ creature: 1 }], tests: ['kind-1'] })
  assert.equal((await w.did(c)).state, 'done')
  odd = 99
  const r = await w.did(c)
  assert.deepEqual([r.state, /did not answer in the way/.test(r.why)], ['failed', true])
}))

test('a memory that is deleted for good leaves the lab too: answers, genes, and what is still running', async (t) => {
  const w = await lab(t, (q) => (/Color number/.test(q.prompt) ? `Red. ${q.system.includes(TIDE) ? TIDE : ''}` : undefined))
  const tested = await w.did(w.start('test', { who: [{ creature: 1 }, { creature: w.other }], tests: [w.colors] }))
  const bred = await w.did(w.start('breed', { goal: 'G.', a: { creature: 1 }, b: { creature: w.other }, tests: [w.colors], helper: null, children: 4 }))
  const trained = await w.did(w.start('train', { who: { creature: 1 }, test: w.colors }))
  const checkup = await w.did(w.start('check', { who: { creature: 1 } }))
  // long enough that it is still running when the memory goes, also on a slow machine: one that is over keeps its points
  w.at.hang = 2000
  const runs = (await w.ok({ ...w.start('test', { who: [{ creature: 1 }], tests: [w.colors] }), start: true })).trial!.run!
  assert.notDeepEqual(w.holding(TIDE), [])
  await w.ok({ do: 'memory-forget', id: 1, made: T + 1 })
  for (const x of [trained, checkup, runs]) await w.no({ do: 'trial-get', id: x.id }, 404, /nothing of this name/)
  assert.deepEqual([(await w.get(tested.id)).cells[0][0].points, (await w.get(tested.id)).cells[0][0].said[0], (await w.get(bred.id)).kids.length], [0, null, 6])
  await new Promise((x) => setTimeout(x, 2300))
  assert.deepEqual(w.holding(TIDE), [])
  w.at.hang = 0
  const ada = await w.child({ trial: bred.id, child: 3 })
  assert.equal(w.texts(ada).includes(TIDE), false)
})

test('what is deleted while it runs cannot be read for one more moment, and a start that was on its way brings nothing back', async (t) => {
  const w = await lab(t), c = w.start('test', { who: [{ creature: 1 }], tests: [w.colors] })
  w.at.hang = 200
  const { id } = (await w.ok({ ...c, start: true })).trial!.run!
  const [dropped, read] = await Promise.all([w.s.handle({ do: 'trial-drop', id }), w.s.handle({ do: 'trial-get', id })])
  assert.deepEqual([dropped.ok, read.status, read.trial], [true, 404, undefined])
  // the genes are read, then the memory is deleted, then the money is counted and it begins
  const file = join(w.root, 'other-trials.db'), item = { text: TIDE, strength: 0.9, valence: 0 }, gone = new Set<string>(), parent = { creature: 1, lifeId: 1, name: 'Wren', version: null }
  let counted = () => {}, asks = () => {}
  const asked = new Promise<void>((x) => { asks = x }), money = new Promise<void>((x) => { counted = x })
  const other = makeTrials(file, { keeperData: w.roots.keeperData, clock: () => T, gone, ids: () => [], envFor: () => null, inTurn: (_: number, fn: () => unknown) => fn(), side: async () => ({ name: 'Wren', genes: { beliefs: [item] }, parent, generation: 1 }),
    models: { dir: w.models, relayPort: w.relay.port, room: async () => 50, lab: async () => { asks(); await money; return { day: 0, open: 0, broken: 0, ends: 1, all: 0 } } } } as unknown as TrialHost)
  const begun = other.handle({ ...w.start('test', { who: [{ creature: 1 }], tests: ['kind-1'] }), start: true })
  await asked
  gone.add(markOf(TIDE)); other.forget(1, gone)
  counted()
  const r = await begun
  assert.equal(r.ok, true, r.error)
  assert.equal(readFileSync(file).includes(TIDE), false)
  await other.handle({ do: 'trial-drop', id: r.trial!.run!.id })
})

test('wrong asks are refused in plain words', async (t) => {
  const w = await lab(t), who = [{ creature: 1 }]
  await w.no({ do: 'trial-start', kind: 'dance' }, 400, /kind must be one of/); await w.no(w.start('test', { who, tests: ['x'] }), 404, /no such test/); await w.no(w.start('test', { who, tests: [] }), 400, /1 to 20/)
  await w.no(w.start('test', { who: [...who, ...who], tests: [w.colors] }), 400, /same one twice/); await w.no(w.start('test', { who: [{ creature: 9 }], tests: [w.colors] }), 404, /no such creature/)
  await w.no({ ...w.start('test', { who, tests: [w.colors] }), model: 'claude' }, 409, /Claude cannot be asked for the lab/); await w.no({ ...w.start('test', { who, tests: [w.colors] }), model: undefined }, 400, /must name a model/)
  await w.no(w.start('test', { who, tests: [w.colors], most: 0.001 }), 400, /whole cents/); await w.no(w.start('test', { who, tests: [w.colors], goal: 3 }), 400, /unexpected fields: goal/); await w.no(w.start('test', { who, tests: [w.colors], start: 1 }), 400, /true or false/)
  await w.no(w.start('train', { who: { genome: 'aaaaaaaaaaaa' }, test: w.colors }), 404, /no such genome/); await w.no(w.start('train', { who: { creature: 1, version: 'x' }, test: w.colors, apart: false }), 400, /only practise apart/); await w.no(w.start('check', { who: { genome: 'aaaaaaaaaaaa' } }), 400, /lives here/); await w.no(w.start('breed', { goal: 'g', a: { creature: 1 }, b: { creature: 1 }, tests: [w.colors] }), 409, /same creature/)
  await w.no({ do: 'trial-test-add', test: { name: 'x', tasks: [], more: [] } }, 400, /5 to 50 tasks/); await w.no({ do: 'trial-test-remove', id: 'kind-1' }, 409, /belongs to the app/); await w.no({ do: 'trial-eat' }, 400, /unknown/)
  await w.no({ do: 'creature-new', runtime: 'container', lifespanDays: null, mode: 'with', from: { trial: 'aaaaaaaaaaaa', child: 2 } }, 404, /nothing of this name/)
  assert.equal(w.asked(), 0)
})

test('the page: a test, a breeding and its winner as a file, and nothing of it by the common address', async (t) => {
  const m = await lab(t)
  const w = await makeWorld({ web: (dir) => ({ keeperData: dir, creatureData: dir, send: (c) => m.s.handle(c) }) })
  try {
    writeFileSync(join(w.dir, 'setup.json'), JSON.stringify({ setupDone: true, passwordChanged: true, choices: {} }))
    const cookie = (await fetch(w.base + '/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: PASSWORD }) })).headers.get('set-cookie')!.split(';')[0]!
    const call = async (method: string, path: string, body?: unknown) => { const r = await fetch(w.base + path, { method, headers: { cookie, origin: w.base, 'content-type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }); return { status: r.status, v: await r.json() as any, head: r.headers } }
    assert.equal((await fetch(w.base + '/api/trials')).status, 401)
    const own = await call('POST', '/api/trials/tests', COLORS)
    assert.equal((await call('GET', `/api/trials/tests/${own.v.test.id}`)).v.test.tasks.length, 10)
    assert.equal((await call('POST', '/api/trials/tests', { name: 'x' })).status, 400)
    const c = { kind: 'breed', model: 'openrouter', goal: 'Says blue.', a: { creature: 1 }, b: { creature: m.other }, tests: [own.v.test.id], children: 2 }
    assert.ok((await call('POST', '/api/trials', c)).v.estimate.about > 0)
    const { run } = (await call('POST', '/api/trials', { ...c, start: true })).v
    const r = await m.end(run.id)
    assert.equal((await call('GET', `/api/trials/${run.id}`)).v.run.won, r.won)
    assert.equal((await call('GET', `/api/trials/${run.id}/${r.won}`)).v.run.kids[r.won].cells[0].said[0], 'Blue.')
    const file = await call('GET', `/api/trials/${run.id}/${r.won}/file?name=Ada`)
    assert.deepEqual([file.v.format, file.v.name], ['evoflock-genome', 'Ada']); assert.match(file.head.get('content-disposition')!, /Ada\.genome/)
    assert.equal((await call('POST', `/api/trials/${run.id}/keep`, {})).status, 409)
    assert.equal((await call('POST', `/api/trials/${run.id}/dance`, {})).status, 404)
    assert.equal((await call('GET', '/api/trials')).v.runs.length, 1)
    assert.deepEqual((await call('GET', '/api/trials/progress')).v.progress.map((x: any) => x.creature), [1, m.other])
    const tr = (await call('POST', '/api/trials', { kind: 'train', model: 'openrouter', who: { creature: 1 }, test: own.v.test.id, start: true })).v.run
    await m.end(tr.id)
    assert.equal((await call('PUT', `/api/trials/${tr.id}`, { off: [] })).status, 200)
    assert.ok((await call('POST', `/api/trials/${tr.id}/fresh`, {})).v.estimate.about > 0); assert.equal((await call('POST', `/api/trials/${tr.id}/retest`, {})).status, 409); assert.equal((await call('POST', `/api/trials/${run.id}/throw`, {})).status, 409)
    assert.equal((await call('POST', `/api/trials/${tr.id}/keep`, {})).v.creature, 1)
    assert.equal((await call('DELETE', `/api/trials/${run.id}`)).status, 200); assert.equal((await call('GET', `/api/trials/${run.id}`)).status, 404)
    assert.equal((await call('DELETE', `/api/trials/tests/${own.v.test.id}`)).status, 200)
    assert.equal((await call('POST', '/api/command', { do: 'trial-list' })).status, 400)
  } finally { await w.close() }
})
