import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Chat, No, type Life } from '../src/chat.ts'
import { Projects, type Cost, type Stretch } from '../src/projects.ts'

const T0 = Date.UTC(2026, 11, 24), MIN = 60_000
function world() {
  const dir = mkdtempSync(join(tmpdir(), 'projects-'))
  const now = { t: T0 }
  const who = new Map<number, { name: string | null; life: number; alone?: boolean; dead?: boolean; copy?: true }>([[1, { name: 'Alba', life: 1 }], [2, { name: 'Moss', life: 1 }], [3, { name: 'Pip', life: 1 }], [4, { name: 'Fern', life: 1 }], [5, { name: 'Solo', life: 1, alone: true }], [6, { name: 'Alba', life: 1, copy: true }]])
  const people = {
    ids: () => [...who.keys()], name: (id: number) => who.get(id)?.name ?? null,
    life: (id: number) => { const w = who.get(id); return !w ? undefined : w.dead ? null : { id: w.life, bornAt: T0, alone: w.alone === true, ...(w.copy ? { copy: true as const } : {}) } },
  }
  const chat = new Chat(join(dir, 'chat.db'), () => now.t, people)
  const all = new Projects(join(dir, 'projects.db'), () => now.t, people, () => chat)
  chat.lent = (id, by) => all.lends(id, by)
  const me = (id: number): Life => ({ creature: id, life: who.get(id)!.life })
  const act = (id: number, what: string, x: object = {}, awake: number | null = null) => all.act(me(id), { do: what, ...x }, awake)
  /** what it was told of projects since the last time */
  const seen = new Map<number, number>()
  const news = (id: number) => { const v = chat.next(me(id), seen.get(id) ?? 0, 0); seen.set(id, v.seen); return v.events.filter((e) => e.kind === 'work').map((e) => [e.what, e.step ?? null, e.wakes]) }
  const file = (by: number, name: string) => { const id = chat.newFileId(); writeFileSync(chat.fileAt(id), 'x'); return chat.keep(id, me(by), name, 1).id }
  const states = (id: number) => all.get(id).steps.map((s) => s.state)
  return { all, chat, now, who, me, act, news, file, states, dir, people }
}
const no = (fn: () => unknown, m: RegExp, status?: number) => assert.throws(fn, (e) => e instanceof No && m.test(e.message) && (status === undefined || e.status === status), String(m))
/** Two begin side by side, a third step rests on both. */
const GUIDE = { name: 'A bird guide', team: [1, 2], lead: null, steps: [{ title: 'Record', who: 2, after: [] }, { title: 'Draw', who: 1, after: [] }, { title: 'Write', who: 1, after: [0, 1] }] }

test('steps begin when what they rest on is done, and only whoever does them is told', () => {
  const { all, act, news, states, chat } = world()
  const p = all.create(GUIDE)
  assert.deepEqual([p.state, p.lead, p.of], ['planned', null, 3])
  assert.deepEqual([news(1), news(2)], [[], []], 'nobody is woken before it starts')
  no(() => act(2, 'take', { step: 1 }), /does not run/)
  all.start(p.id)
  assert.deepEqual(states(p.id), ['ready', 'ready', 'waits'])
  assert.deepEqual([news(1), news(2)], [[['step', 2, true]], [['step', 1, true]]])
  no(() => act(1, 'take', { step: 1 }), /somebody else/, 403)
  no(() => act(1, 'take', { step: 3 }), /waits for others/)
  act(2, 'take', { step: 1 })
  assert.equal(act(2, 'hand_in', { step: 1, text: 'Seven recordings.' }).working, false)
  assert.deepEqual(states(p.id), ['shown', 'ready', 'waits'])
  assert.deepEqual(all.waiting().map((w) => [w.kind, w.creature, w.step!.n, w.yes]), [['result', 2, 1, true]])
  all.answer(all.waiting()[0]!.id, true, undefined)
  act(1, 'hand_in', { step: 2, text: 'Four drawings.' })
  assert.equal(states(p.id)[2], 'waits', 'not before the yes')
  all.answer(all.waiting()[0]!.id, true, undefined)
  assert.deepEqual(news(1), [['step', 3, true]])
  act(1, 'hand_in', { step: 3, text: 'The guide.' })
  all.answer(all.waiting()[0]!.id, true, undefined)
  const done = all.get(p.id)
  assert.deepEqual([done.state, done.done, done.of], ['done', 3, 3])
  assert.deepEqual([news(1), news(2)], [[['done', null, false]], [['done', null, false]]])
  no(() => act(1, 'take', { step: 3 }), /in no project/, 404)
  assert.equal(all.seenBy({ creature: 1, life: 1 }), null)
  // the team hears of each result in the room
  assert.ok(chat.words(p.room).some((w) => w.text === 'Step 1 is done: Seven recordings.' && w.creature === 2))
})

test('a no goes back to the same one with the reason, and what rests on it waits on', () => {
  const { all, act, news, states } = world()
  const { id } = all.create({ ...GUIDE, start: true })
  act(2, 'hand_in', { step: 1, text: 'One recording.' }); news(2)
  const w = all.waiting()[0]!
  no(() => all.answer(w.id, false, ''), /what should be different/)
  assert.equal(all.answer(w.id, false, 'All seven days, please').state, 'no')
  assert.deepEqual(news(2), [['back', 1, true]])
  assert.deepEqual([states(id), all.get(id).steps[0]!.said], [['ready', 'ready', 'waits'], 'All seven days, please'])
  no(() => all.answer(w.id, true, undefined), /answered already/)
})

test('with only the end to be shown, results go on at once and the last one waits for the owner', () => {
  const { all, act, states } = world()
  const { id } = all.create({ ...GUIDE, show: 'end', start: true })
  act(2, 'hand_in', { step: 1, text: 'a' }); act(1, 'hand_in', { step: 2, text: 'b' })
  assert.deepEqual(states(id), ['done', 'done', 'ready'])
  act(1, 'hand_in', { step: 3, text: 'c' })
  assert.deepEqual([states(id)[2], all.get(id).state], ['shown', 'running'])
})

test('nobody learns of a project it is not in, and one in it only of its team', () => {
  const { all, act, me, chat } = world()
  const { id } = all.create({ ...GUIDE, start: true })
  all.create({ name: 'Attic', team: [3], steps: [{ title: 'Look' }] })
  assert.equal(all.seenBy(me(4)), null)
  no(() => act(4, 'take', { step: 1 }), /in no project/, 404)
  no(() => act(1, 'take', { project: 2, step: 1 }), /no such project/, 404)
  assert.doesNotMatch(JSON.stringify(all.seenBy(me(1))), /Attic|Pip|Fern/)
  assert.equal((all.seenBy(me(3))!.projects[0] as { project: number }).project, 1, 'numbered as if it were the only one')
  assert.deepEqual(chat.known().map((k) => [k.a, k.b, k.how]), [[1, 2, 'project']])
  // names of others in what the owner writes: asked first. By a creature: not said
  no(() => all.stepAdd(id, { title: 'Ask Pip' }), /does not know Pip/, 409)
  assert.equal(all.stepAdd(id, { title: 'Ask Pip', namesOk: true }).steps.length, 4)
  no(() => all.create({ ...GUIDE, name: 'For Fern' }), /does not know Fern/)
  chat.openRoom('side', [1, 4])
  no(() => act(1, 'stuck', { step: 2, text: 'Fern could help' }), /names "Fern"/, 409)
  no(() => act(1, 'hand_in', { step: 2, text: 'Fern helped' }), /names "Fern"/, 409)
  assert.equal(all.get(id).steps[1]!.state, 'ready', 'and nothing was handed in')
})

test('one who comes later gets the results and their files, without names it does not know', () => {
  const { all, act, me, chat, file } = world()
  const { id } = all.create({ ...GUIDE, show: 'end', start: true })
  const f = file(2, 'mornings.txt')
  act(2, 'hand_in', { step: 1, text: 'Alba liked them. So did Moss.', files: [f] })
  no(() => act(1, 'hand_in', { step: 2, text: 'x', files: [f] }), /no such file/, 404)
  assert.equal(chat.file(f, me(3)), null)
  all.change(id, { team: [2, 3] })
  assert.equal(chat.file(f, me(3))!.name, 'mornings.txt')
  const p = all.seenBy(me(3))!.projects[0] as { steps: { result?: string; who: string }[] }
  assert.deepEqual([p.steps[0]!.result, p.steps[0]!.who, p.steps[1]!.who], ['someone liked them. So did Moss.', 'Moss', 'your person'], 'steps of one who left go to whoever is in charge')
  assert.equal(all.seenBy(me(1)), null)
  assert.equal(chat.file(f, me(4)), null)
})

test('the one in charge plans, and nothing begins before the owner says yes', () => {
  const { all, act, news, states } = world()
  const { id, state } = all.create({ name: 'A song', team: [1, 2], lead: 3, most: 4 })
  assert.equal(state, 'planning')
  assert.deepEqual([news(3), news(1)], [[['plan', null, true]], []])
  no(() => all.start(id), /no plan yet/)
  const steps = [{ title: 'Words', who: 'alba' }, { title: 'Tune', who: 'Moss' }, { title: 'Both', who: 'you', after: [1, 2] }]
  no(() => act(1, 'plan', { steps }), /not in charge/, 403)
  no(() => act(3, 'plan', { steps: [{ title: 'x', who: 'Fern' }] }), /nobody in the team/, 404)
  no(() => act(3, 'plan', { steps: [{ title: 'x', after: [2] }, { title: 'y', after: [1] }] }), /circle/)
  act(3, 'plan', { steps })
  assert.deepEqual(all.get(id).steps.map((s) => [s.n, s.who!.name, s.after]), [[1, 'Alba', []], [2, 'Moss', [1]], [3, 'Pip', [1, 2]]])
  assert.deepEqual([all.get(id).state, news(1)], ['planned', []])
  const [w] = all.waiting()
  assert.deepEqual([w!.kind, w!.creature], ['plan', 3])
  all.answer(w!.id, false, 'Fewer steps')
  assert.deepEqual([all.get(id).state, news(3)], ['planning', [['plan', null, true]]])
  act(3, 'plan', { steps: steps.slice(0, 1) })
  all.answer(all.waiting()[0]!.id, true, undefined)
  assert.deepEqual([all.get(id).state, states(id), news(1)], ['running', ['ready'], [['step', 1, true]]])
})

test('the one in charge shares out and sends back, but not without end, and never what is the owner’s', () => {
  const { all, act, news, states } = world()
  const { id } = all.create({ ...GUIDE, team: [1, 2, 3], lead: 3, show: 'end', start: true })
  news(1); news(2)
  for (const what of ['give', 'drop', 'back', 'add']) no(() => act(1, what, { step: 1, title: 'x', text: 'x', who: 'you' }), /not in charge/, 403)
  no(() => act(3, 'drop', { step: 1 }), /your person wrote/, 403)
  act(3, 'add', { title: 'Check', who: 'Moss', after: [3] })
  act(3, 'drop', { step: 4 })
  assert.equal(states(id)[3], 'dropped')
  // back while nothing was begun with it
  act(2, 'hand_in', { step: 1, text: 'a' })
  act(3, 'back', { step: 1, text: 'louder' })
  assert.deepEqual(news(2), [['step', 1, true], ['back', 1, true]].slice(1))
  let n = 0
  assert.throws(() => { for (; n < 20; n++) { act(2, 'stuck', { step: 1, text: 'no' }); act(3, 'give', { step: 1, who: 'Moss', text: 'try' }) } }, /went back and forth/)
  assert.ok(n < 7)
  assert.deepEqual(all.waiting().map((w) => [w.kind, w.creature]), [['stuck', 2]], 'then the owner is asked')
  no(() => act(3, 'give', { step: 1, who: 'Alba' }), /your person/)
  all.stepChange(id, all.get(id).steps[0]!.id, { who: 1, words: 'Do it with the phone' })
  assert.deepEqual([states(id)[0], all.waiting()], ['ready', []])
  act(1, 'take', { step: 1 })
  no(() => act(3, 'give', { step: 1, who: 'Moss' }), /at it now/)
})

test('one step at a time; putting it down, a pause and the end stop the work', () => {
  const { all, act, news, states, me } = world()
  const { id } = all.create({ ...GUIDE, start: true })
  const other = all.create({ name: 'Second', team: [1], steps: [{ title: 'One' }], lead: 1, start: true })
  act(1, 'take', { project: 1, step: 2 })
  no(() => act(1, 'take', { project: 2, step: 1 }), /another step: "Draw"/)
  no(() => act(1, 'take', { step: 1 }), /more than one project/)
  act(1, 'leave', { project: 1, step: 2 })
  assert.equal(act(1, 'take', { project: 2, step: 1 }).working, true)
  news(1)
  all.pause(other.id)
  assert.deepEqual([news(1), all.seenBy(me(1))!.working], [[['paused', 1, false]], false])
  no(() => act(1, 'hand_in', { project: 2, step: 1, text: 'x' }), /does not run/)
  all.go(other.id)
  assert.deepEqual(news(1), [['step', 1, true]])
  act(1, 'take', { project: 2, step: 1 }); all.end(other.id)
  assert.deepEqual(news(1), [['ended', 1, false], ['ended', null, false]])
  no(() => all.change(other.id, { name: 'x' }), /over/)
  assert.deepEqual(states(id), ['ready', 'ready', 'waits'])
})

test('the work is counted from taking up to handing in, and a project stops when its money is used up', async () => {
  const { all, act, news, now, states } = world()
  const { id } = all.create({ ...GUIDE, most: 1, start: true })
  const asked: Stretch[][] = []
  const cost = (usd: number, counted = true) => async (of: Stretch[]): Promise<Cost[]> => { asked.push(of); return of.map((w) => ({ id: w.id, usd, counted })) }
  act(2, 'take', { step: 1 })
  now.t += 5 * MIN
  act(1, 'hand_in', { step: 2, text: 'b' }, now.t - 3 * MIN)
  assert.deepEqual(await all.count(cost(0.4)), [])
  assert.deepEqual(asked[0]!.map((w) => [w.creature, w.from - T0, w.to === null ? null : w.to - T0]), [[2, 0, null], [1, 2 * MIN, 5 * MIN]], 'one that never said it began: from when it woke')
  assert.deepEqual([all.get(id).spent, all.get(id).steps[0]!.spent], [0.8, 0.4])
  await assert.rejects(all.count(async () => { throw new Error('away') }))
  assert.equal(all.get(id).spent, 0.8)
  news(2)
  const stopped = await all.count(cost(0.5))
  assert.deepEqual(stopped, [{ project: 'A bird guide', who: [{ creature: 2, life: 1 }] }])
  assert.deepEqual([all.get(id).state, all.get(id).why, news(2)], ['paused', 'money', [['money', 1, false]]])
  assert.ok(all.waiting().some((w) => w.kind === 'money' && !w.yes))
  no(() => all.go(id), /used up/)
  no(() => act(2, 'take', { step: 1 }), /used up/)
  all.change(id, { most: 2 }); all.go(id)
  assert.equal(states(id)[0], 'ready')
  // looked at until late calls have their real cost, then no more
  now.t += 20 * MIN
  await all.count(cost(0.45)); asked.length = 0
  await all.count(cost(9))
  assert.deepEqual([asked, all.get(id).spent], [[], 0.9])
})

test('one who dies is in no team any more: its steps go to whoever is in charge, and then to the owner', () => {
  const { all, act, who, now, news, states } = world()
  const { id } = all.create({ ...GUIDE, team: [1, 2], lead: 3, start: true })
  act(2, 'take', { step: 1 }); news(3)
  who.get(2)!.life = 2
  now.t += MIN
  all.settle()
  assert.deepEqual([all.get(id).steps[0]!.who!.name, states(id)[0], news(3)], ['Pip', 'ready', [['step', 1, true]]])
  assert.equal(all.seenBy({ creature: 2, life: 2 }), null, 'a new life there is somebody else')
  who.get(3)!.dead = true
  all.settle()
  const p = all.get(id)
  assert.deepEqual([p.lead, p.steps[0]!.who], [null, null])
  assert.deepEqual(all.waiting().map((w) => [w.kind, w.creature]), [['yours', 1]])
  all.stepDone(id, p.steps[0]!.id, { text: 'Did it myself' })
  assert.equal(states(id)[0], 'done')
})

test('what cannot be told right away is told later, once', () => {
  const { all, chat, news } = world()
  const p = all.create(GUIDE)
  const real = chat.tellWork.bind(chat)
  chat.tellWork = () => { throw new Error('the disk') }
  const { error } = console; console.error = () => {}
  try { all.start(p.id) } finally { console.error = error }
  chat.tellWork = real
  assert.deepEqual(news(1), [])
  all.settle(); all.settle()
  assert.deepEqual(news(1), [['step', 2, true]])
})

test('what a project may not be', () => {
  const { all, chat } = world()
  no(() => all.create({ ...GUIDE, name: '' }), /1 to 60/)
  no(() => all.create({ ...GUIDE, team: [] }), /who is in the team/)
  no(() => all.create({ ...GUIDE, team: [1, 2, 5] }), /lives on its own/)
  no(() => all.create({ ...GUIDE, team: [2, 6] }), /is a copy/)
  no(() => all.create({ ...GUIDE, team: [1, 9] }), /no such creature/)
  no(() => all.create({ ...GUIDE, team: ['h1:2'] }), /another machine/)
  no(() => all.create({ ...GUIDE, steps: [{ title: 'x', who: 4 }] }), /in the team/)
  no(() => all.create({ ...GUIDE, steps: [{ title: 'x', after: [1] }, { title: 'y', after: [0] }] }), /circle/)
  no(() => all.create({ ...GUIDE, steps: [], start: true }), /needs steps/)
  for (const most of [0, -1, 0.001, NaN, '4', 5000]) no(() => all.create({ ...GUIDE, most }), /most must be/)
  no(() => all.create({ ...GUIDE, budget: 4 }), /unexpected/)
  assert.equal(chat.rooms().length, 0, 'and none left a room behind')
  // without `after` one follows the other
  assert.deepEqual(all.create({ name: 'Row', team: [1], steps: [{ title: 'a' }, { title: 'b' }] }).steps.map((s) => s.after), [[], [1]])
  const p = all.create({ name: 'Row', team: [1], steps: [{ title: 'a', who: 1 }] })
  assert.equal(chat.rooms().find((r) => r.id === p.room)!.name, 'Row 2')
  no(() => all.stepChange(p.id, p.steps[0]!.id, { after: [1] }), /circle/)
})
