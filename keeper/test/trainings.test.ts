// An agent trains a draft of its own in the lab: it hands in a version, the person says yes once, the lab writes an exam and
// measures the version against the model alone, the agent reads its practice, writes the draft again, and the next one is better.
// The real steward, lab, relay, web service and board service; only the model is a stand-in.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { writeDraft } from '../../engine/src/drafts.ts'
import { rightsFrom } from '../../engine/src/rights.ts'
import { startBoardServer } from '../src/board-server.ts'
import { creatureOfToken, ensureToken } from '../src/board-tokens.ts'
import { Board } from '../src/board.ts'
import { peopleHere } from '../src/chat-serve.ts'
import { Chat } from '../src/chat.ts'
import { pathsOf } from '../src/creatures.ts'
import { localWeb } from '../src/local-web.ts'
import { Projects } from '../src/projects.ts'
import { rightsForCreature } from '../src/rights-serve.ts'
import { writeSetup } from '../src/setup.ts'
import { readChoice, trainingNews } from '../src/training-news.ts'
import { cutGenes, cutTasks, parseTest, sheet, upTo, written } from '../src/trial-marks.ts'
import { changesOf, makeTrainings, type TrainingHost } from '../src/trainings.ts'
import { hashPassword, startWeb } from '../src/web.ts'
import { HABIT, lab } from './fixtures/trials-lab.ts'

const EXAM = 'It says blue whenever a color is asked for.'
async function trainer(t: any, warmth: { is: number | null } = { is: 60 }, hook: (q: { system: string; prompt: string }) => string | undefined = () => undefined) {
  const w = await lab(t, (q) => hook(q) ?? (({ system }) => (system.startsWith('You write small tests') ? JSON.stringify({ name: 'Blue exam', about: 'It asks for a color.', tasks: Array.from({ length: 20 }, (_, i) => ({ ask: i < 10 ? `Counted color ${i}?` : `Practice color ${i}?`, look: { words: [['blue']] } })) }) : undefined))(q), { lab: { room: () => 4, atOnce: () => 2, warmth: () => warmth.is } })
  const { keeperData } = w.roots, id = w.other
  writeSetup(keeperData, { setupDone: true, passwordChanged: true, choices: {} })
  await w.ok({ do: 'creature-model', creature: id, model: 'openrouter' })
  mkdirSync(join(keeperData, 'board'), { recursive: true })
  const send = (c: any, creature?: number) => w.s.handle(creature === undefined ? c : { ...c, creature })
  const people = peopleHere(w.roots, w.e.dataDir, true, w.e.clock), chat = new Chat(join(keeperData, 'board', 'chat.db'), w.e.clock, people), board = new Board(join(keeperData, 'board', 'board.db'), w.e.clock)
  const rights = rightsForCreature({ people, chat, projects: new Projects(join(keeperData, 'board', 'projects.db'), w.e.clock, people, () => chat), ask: (c) => send(c) })
  const s = await startBoardServer({ board, port: 0, host: '127.0.0.1', creatureOf: creatureOfToken(keeperData), nameOf: people.name, also: rights })
  const web = await startWeb({ port: 0, host: '127.0.0.1', passwordHash: hashPassword('pw'), clock: w.e.clock, ...localWeb({ keeperData, creatureData: w.e.dataDir, socketPath: '/nonexistent', creatureUid: w.e.owner.uid, roots: w.roots, send }) })
  t.after(async () => { await s.close(); await web.close(); board.close(); chat.close() })
  const base = `http://127.0.0.1:${web.port}`, cookie = (await fetch(`${base}/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"password":"pw"}' })).headers.get('set-cookie')!.split(';')[0]!
  const call = async (method: string, path: string, body?: unknown) => { const r = await fetch(`${base}/api${path}`, { method, headers: { cookie, origin: base, ...(body ? { 'content-type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) }); return { status: r.status, ...await r.json() as any } }
  const me = rightsFrom(`http://127.0.0.1:${s.port}`, ensureToken(keeperData, id))!
  const cards = async () => (await call('GET', '/needs')).creatures.flatMap((c: any) => c.reasons.flatMap((x: any) => x.waits ?? [])).filter((x: any) => x.permit)
  const news = async () => { await trainingNews((c) => send(c), chat); return (chat.next(chat.me(id)!, 0, 0) as any).events.filter((e: any) => e.kind === 'answer').map((e: any) => e.text as string) }
  /** Steps the house until the lab is quiet again. */
  const settle = async () => { for (let i = 0; i < 400; i++) { await w.s.stepTrials(); const l = (await call('GET', '/training')).lines; if (!l.some((x: any) => x.versions.at(-1).state === 'runs')) { await w.s.stepTrials(); if (!(await call('GET', '/training')).lines.some((x: any) => x.versions.at(-1).state === 'runs')) return } await new Promise((r) => setTimeout(r, 10)) } throw new Error('the lab never rests') }
  const home = join(pathsOf(w.roots, id).home, 'home')
  mkdirSync(home, { recursive: true })
  return { ...w, id, call, me, cards, news, settle, chat, warmth, draft: (skills: string[], at: number, name = 'Assay') => writeDraft(home, { name, self: 'You are Assay. You answer.', skills } as any, at) }
}

test('a draft is trained: one yes, an exam its trainer never sees, and a second version that is better', async (t) => {
  const w = await trainer(t)
  await assert.rejects(w.me.train({ draft: 'Assay', skill: EXAM }), /you have no draft of the name “Assay”/)
  assert.deepEqual(await w.cards(), [])
  w.draft(['Answers at once.'], 1000)
  await assert.rejects(w.me.train({ draft: 'Assay' }), /say in skill/)
  assert.deepEqual(await w.me.train({ draft: 'assay', skill: EXAM, why: 'So that you can watch.' }), { state: 'asked', version: 1 })
  const [card] = await w.cards()
  assert.deepEqual([card.permit.title, card.permit.trains, card.why], ['train its drafts in the lab', true, 'So that you can watch.'])

  // nothing runs before the yes, and the page says what it waits for
  await w.settle()
  let page = await w.call('GET', '/training')
  assert.deepEqual([w.asked(), page.holds, page.limits, page.lines[0].versions[0].state, page.lines[0].trainer], [0, 'asks', { atOnce: 2, plan: 25, heat: 78 }, 'waits', 'Moss'])
  assert.equal((await w.call('POST', `/needs/${card.id}`, { yes: true })).status, 200)
  await w.settle()
  page = await w.call('GET', '/training')
  const [first] = page.lines[0].versions
  assert.deepEqual([first.state, first.own.length, first.own.filter(Boolean).length, first.alone.filter(Boolean).length, first.against.word, page.holds], ['done', 20, 0, 0, 'about the same', null])
  assert.match((await w.news()).at(-1)!, /measured version 1 of your draft “Assay”: 0 of 20 right, and the model alone 0\. That is too close/)

  // its practice, and not one of the tasks that count
  const list = await w.me.training() as any
  assert.deepEqual(list.drafts, [{ draft: 'Assay', state: 'measured', version: 1, score: { version: 1, right: 0, of: 20, alone: 0, means: 'too close to the model alone to call' } }])
  assert.match(list.more, /with the name of one/)
  await assert.rejects(w.me.training('Asay'), /does not know a draft “Asay” of yours.*Assay/s)
  const [mine] = ((await w.me.training('assay')) as any).drafts
  assert.deepEqual([mine.state, mine.practice.length, mine.practice[0].answer, mine.practice[0].right], ['measured', 10, 'Red.', false])
  assert.match(JSON.stringify(mine), /Practice color/)
  assert.doesNotMatch(JSON.stringify([mine, await w.me.tests()]), /Counted color|New color|Blue exam/)
  await assert.rejects(w.me.train({ draft: 'Assay' }), /this very text, and was measured: 0 of 20/)

  // the next version: no second question, the same tasks, and the model alone isn't asked again
  w.draft(['Answers at once.', HABIT], 2000)
  const before = w.asked()
  assert.deepEqual(await w.me.train({ draft: 'Assay', changed: 'It says blue now.' }), { state: 'queued', version: 2, says: 'waits for its turn' })
  await w.settle()
  const line = (await w.call('GET', '/training')).lines[0], two = line.versions[1]
  assert.deepEqual([two.state, two.own.filter(Boolean).length, two.against.word, two.since.word, two.added, two.removed, two.note], ['done', 20, 'better', 'better', [HABIT], [], 'It says blue now.'])
  assert.equal(w.asked() - before, 30)
  assert.match((await w.news()).at(-1)!, /version 2 .* 20 of 20 right, version 1 had 0, and the model alone 0\. That is better/)
  // the person reads each task with both answers, and none of it stands among the runs they began themselves
  const run = (await w.call('GET', `/trials/${two.run}`)).run
  assert.deepEqual([run.asked.length, run.own.said[0], run.alone.said[0]], [20, 'Blue.', 'Red.'])
  const all = await w.call('GET', '/trials')
  assert.deepEqual([all.runs.length, all.tests.some((x: any) => x.name === 'Blue exam')], [0, false])

  // stopped by its person: the trainer hears it, and cannot go on
  assert.equal((await w.call('POST', `/training/${line.id}/stop`, {})).status, 200)
  assert.match((await w.news()).at(-1)!, /Your person stopped the training/)
  w.draft(['Answers at once.', HABIT, 'Sings.'], 3000)
  await assert.rejects(w.me.train({ draft: 'Assay' }), /your person stopped the training/)
  assert.equal((await w.call('POST', `/training/${line.id}/go`, {})).status, 200)
  assert.equal((await w.me.train({ draft: 'Assay' })).version, 3)
})

test('it waits while the computer is hot or the person paused it, runs no more at once than allowed, and a no ends it', async (t) => {
  const w = await trainer(t, { is: 82 })
  for (const n of ['One', 'Two', 'Three']) { w.draft(['Answers.'], 1000, n); await w.me.train({ draft: n, skill: `${EXAM} ${n}` }) }
  const [card, ...more] = await w.cards()
  assert.equal(more.length, 0)
  await w.call('POST', `/needs/${card.id}`, { yes: true })
  await w.settle()
  const see = async () => { const p = await w.call('GET', '/training'); return [p.holds, p.lines.filter((l: any) => l.versions[0].state === 'runs').length] }
  assert.deepEqual([await see(), w.asked()], [['hot', 0], 0])
  assert.match(((await w.me.training()) as any).drafts[0].state, /too warm/)
  assert.equal((await w.call('PUT', '/training', { limits: { atOnce: 9 } })).status, 400)
  assert.equal((await w.call('PUT', '/training', { limits: { atOnce: 1, plan: 100 }, paused: true })).status, 200)
  w.warmth.is = 60
  await w.settle()
  assert.deepEqual(await see(), ['paused', 0])
  await w.call('PUT', '/training', { paused: false })
  w.at.hang = 60
  await w.s.stepTrials()
  assert.deepEqual(await see(), [null, 1])
  w.at.hang = 0
  await w.settle()
  assert.equal((await w.call('GET', '/training')).lines.filter((l: any) => l.versions[0].state === 'done').length, 3)

  const other = await trainer(t)
  other.draft(['Answers.'], 1000)
  await other.me.train({ draft: 'Assay', skill: EXAM })
  await other.call('POST', `/needs/${(await other.cards())[0].id}`, { yes: false })
  await other.settle()
  assert.deepEqual([other.asked(), (await other.call('GET', '/training')).lines[0].versions[0].state], [0, 'stopped'])
  await assert.rejects(other.me.train({ draft: 'Assay' }), /said no/)
})

test('two films: the person chooses blind in Talk, in a press or in words, and both learn whose it was', async (t) => {
  const w = await trainer(t)
  w.draft(['Answers.'], 1000)
  await assert.rejects(w.me.which({ draft: 'Assay', brief: 'Ice' }), /Hand it in with train_draft first/)
  await w.me.train({ draft: 'Assay', skill: EXAM })
  const p = await w.me.which({ draft: 'Assay', brief: 'Ten seconds on why ice floats' }) as any
  assert.ok(p.first === 'own' || p.first === 'alone')
  const at = w.e.clock(), room = w.chat.roomWith(w.id)
  w.chat.sync(w.id, [{ id: 5, direction: 'out', text: 'Which is better?', at, readAt: null, ask: JSON.stringify(p.answers.map((text: string) => ({ text, file: null }))), brief: JSON.stringify({ about: 'Training Assay', which: p.id }) }])
  const word = w.chat.questions()[0]!
  assert.equal(word.asks!.which, p.id)
  assert.equal((await w.call('GET', '/training')).lines[0].versions[0].picks[0].chosen, undefined)
  w.chat.say(room, { by: null, text: 'A is better because you see the rain first', answers: word.id } as any)
  const pick = (await w.call('GET', '/training')).lines[0].versions[0].picks[0]
  assert.deepEqual([pick.chosen, pick.why], [p.first, 'you see the rain first'])
  assert.match((await w.news()).at(-1)!, p.first === 'own' ? /the one by your draft\. In their words: "you see the rain first"/ : /the one by the model alone\./)
})

test('what an answer means, and what changed between two versions', () => {
  for (const [said, chosen, why] of [['A is better', 'a', ''], ['B is better, the rain comes first', 'b', 'the rain comes first'], ['b', 'b', ''], ['I like A because of the end', 'a', 'of the end'], ['Both the same', 'same', ''], ['Neither is good. Too loud', 'none', 'Too loud'], ['A bit slow, both of them', 'words', 'A bit slow, both of them'], ['Actually make a new one', 'words', 'Actually make a new one']]) assert.deepEqual(readChoice(said!), { chosen, why }, said)
  const g = (self: string, skills: string[]) => ({ genes: { self, skills: skills.map((text) => ({ text, strength: 1, valence: 0 })) } }) as any
  assert.deepEqual(changesOf(g('You are kind. Be brief.', ['Sings.']), g('You are kind.', ['Sings.', 'Counts.'])), { added: ['Counts.'], removed: ['Be brief.'] })
})

/** An exam whose tasks ask for `what`: the model alone always says Red, so it knows the easy ones. */
const examOf = (name: string, what: string) => JSON.stringify({ name, about: 'It asks for a color.', tasks: Array.from({ length: 20 }, (_, i) => ({ ask: `${name} ${i < 10 ? 'counted' : 'practice'} ${i}?`, look: { words: [[what]] } })) })
const moreOf = (name: string, what: string, prompt: string) => JSON.stringify({ tasks: Array.from({ length: 15 }, (_, i) => ({ ask: `${name} more ${prompt.split(`${name} more`).length}-${i}?`, look: { words: [[what]] } })) })

test('an exam that the model alone can do is written anew, and harder, before anybody is measured with it', async (t) => {
  let easy = 0, tried = 0
  const w = await trainer(t, { is: 60 }, ({ system, prompt }) => {
    if (system.startsWith('You write small tests')) { if (!prompt.includes('far too easy')) { easy++; return examOf('Easy', 'red') } assert.match(prompt, /Easy practice 10\?/); assert.doesNotMatch(prompt, /Easy counted/); return examOf('Hard', 'blue') }
    if (system.startsWith('You write more tasks')) return prompt.includes('Hard counted') ? moreOf('Hard', 'blue', prompt) : moreOf('Easy', 'red', prompt)
    if (/(Easy|Hard) practice/.test(prompt)) tried++
    assert.doesNotMatch(prompt, /^Easy (counted|more)/, 'a draft took the easy exam')
    return undefined
  })
  w.draft([HABIT], 1000)
  await w.me.train({ draft: 'Assay', skill: EXAM })
  await w.call('POST', `/needs/${(await w.cards())[0].id}`, { yes: true })
  await w.settle()
  const [v] = (await w.call('GET', '/training')).lines[0].versions
  assert.deepEqual([v.state, v.own.filter(Boolean).length, v.alone.filter(Boolean).length, v.against.word, easy, tried], ['done', 20, 0, 'better', 1, 30], v.why)
})

/** The lines and limits of training, with a lab that only pretends: each run is what the test says it is. */
function pretend(o: { zone?: string; week?: () => number | null } = {}) {
  const at = { now: Date.UTC(2026, 11, 29, 20) }, runs = new Map<string, any>(), did: any[] = [], file = join(mkdtempSync(join(tmpdir(), 'tr-')), 'trainings.json'), kept = new Set(['exam-1'])
  let n = 0
  const files = new Map<string, any>(), exams = new Map<string, any>()
  const h: TrainingHost = {
    file, now: () => at.now, zone: () => o.zone ?? 'Europe/Berlin', warmth: () => 60, week: o.week ?? (() => null), life: () => 1, may: () => 'yes', genes: (id) => files.has(id) ? files.get(id) : ({ genes: {} }) as any, letGo: () => {}, drafts: async () => [], bring: () => ({}) as any,
    lab: async (c: any) => {
      did.push(c)
      if (c.do === 'trial-own') return { ok: true, trial: { own: { model: { id: 'm', name: 'M' }, tests: [{ id: 'named', name: 'Named', kind: 'test' }] } } } as any
      if (c.do === 'trial-get') return runs.has(c.id) ? { ok: true, trial: { run: runs.get(c.id) } } as any : { ok: false, status: 404, error: 'gone' }
      if (c.do === 'trial-stop') { runs.get(c.id).state = 'stopped'; return { ok: true } }
      if (c.do === 'trial-more') { runs.get(c.id).state = 'running'; return { ok: true, trial: { run: runs.get(c.id) } } as any }
      if (c.do === 'trial-test-get') return exams.has(c.id) ? { ok: true, trial: { test: exams.get(c.id) } } as any : { ok: false, status: 404, error: 'gone' }
      if (c.do === 'trial-test-remove') { kept.delete(c.id); return { ok: true } }
      const r = { id: `r${++n}`, kind: c.kind, state: 'running', calls: 0, model: 'm', tests: c.test ? [{ id: c.test, name: 'Exam' }] : [], own: null, alone: null, practised: [], asked: [], step: { done: 0, total: 0 } }
      runs.set(r.id, r)
      return { ok: true, trial: { run: r } } as any
    },
  }
  const score = (k: number) => ({ scores: Array.from({ length: 20 }, (_, i) => (i < k ? 1 : 0)) })
  const line = (id: string, x: object = {}) => ({ id, by: 2, life: 1, name: id, skill: 'It counts.', test: 'exam-1', versions: [{ n: 1, mark: 'x', genome: 'g', at: 1, state: 'waits', note: '', added: [], removed: [] }], ...x })
  const begin = (lines: object[], used: object = { day: '2026-12-29', week: 0, questions: 0 }) => { writeFileSync(file, JSON.stringify({ v: 1, limits: { atOnce: 2, plan: 25, heat: 78 }, used, news: [], lines })); return makeTrainings(h) }
  return { h, at, runs, did, kept, files, exams, score, line, begin }
}
const listed = async (x: ReturnType<typeof makeTrainings>) => x.handle({ do: 'training-list' })

test('when the lab has used its part of the plan, the page and the trainer hear when it goes on, and it does so by itself', async () => {
  const w = pretend(), noon = w.at.now, open = noon + 3 * 3_600_000
  let shut: number | null = open
  w.h.shut = () => shut
  const x = w.begin([w.line('a'), w.line('b')])
  await x.tick()
  let l = await listed(x)
  assert.deepEqual([l.shut, l.lines![0]!.versions[0]!.state, l.lines![0]!.versions[0]!.until, w.runs.size], [open, 'waits', open, 0])
  assert.match(l.lines![0]!.versions[0]!.why!, /used its part of the plan.*It goes on by itself from \d\d:\d\d\.$/)
  const said = async () => (await x.handle({ do: 'training-mine', by: 2 })).brief![0]!.state
  assert.match(await said(), /^waits: the lab has used its part of the plan\. It goes on by itself from \d\d:\d\d\. You need not do anything/)
  assert.deepEqual((await x.handle({ do: 'training-waits', by: 2, drafts: ['A', 'zz'] })).waits!.map((d) => [d.draft, d.open]), [['a', true], ['zz', false]])
  shut = null; w.at.now = open + 60_000
  await x.tick()
  l = await listed(x)
  assert.deepEqual([l.shut, l.lines![0]!.versions[0]!.state, l.lines![0]!.versions[0]!.until], [undefined, 'runs', undefined])
})

test('the questions of training count while it runs; at the limit it stops where it is, and goes on when the day of this computer is over', async () => {
  const w = pretend(), x = w.begin([w.line('a')])
  await x.tick()
  w.runs.get('r1').calls = 60
  await x.tick(); await x.tick()
  let l = await listed(x)
  // 60 of 480, and nothing twice
  assert.deepEqual([l.used, l.holds, l.lines![0]!.versions[0]!.state, l.until], [13, null, 'runs', Date.UTC(2026, 11, 29, 23)])
  w.runs.get('r1').calls = 121
  await x.tick()
  l = await listed(x)
  assert.deepEqual([l.used, l.holds, l.lines![0]!.versions[0]!.state, w.runs.get('r1').state], [25, 'plan', 'waits', 'stopped'])
  w.at.now = Date.UTC(2026, 11, 29, 22, 59)
  await x.tick()
  assert.equal((await listed(x)).holds, 'plan')
  // midnight in Berlin, an hour before it is that in UTC
  w.at.now = Date.UTC(2026, 11, 29, 23, 0, 30)
  await x.tick()
  l = await listed(x)
  assert.deepEqual([l.used, l.holds, l.lines![0]!.versions[0]!.state, w.runs.get('r1').state], [0, null, 'runs', 'running'])
  w.runs.get('r1').calls = 125
  await x.tick()
  assert.equal(w.did.filter((c) => c.do === 'trial-start').length, 1)
  assert.equal((await listed(x)).used, 1)
})

test('what the agents use of the plan meanwhile is not taken for training, and what the plan says beats the guess', async () => {
  let week = 0.1
  const w = pretend({ week: () => week }), x = w.begin([w.line('a')])
  await x.tick()
  // somebody makes a film: the week rises by a tenth, while the lab asked ten questions
  week = 0.2; w.runs.get('r1').calls = 10
  await x.tick()
  assert.deepEqual([(await listed(x)).used, (await listed(x)).holds], [2, null])
  const y = pretend({ week: () => 0.1 }), z = y.begin([y.line('a')])
  await z.tick(); await z.tick()
  // many small questions, and the plan did not move by one percent
  y.runs.get('r1').calls = 300
  await z.tick()
  assert.deepEqual([(await listed(z)).used, (await listed(z)).holds], [7, null])
})

test('a draft that was measured with an exam that is too easy gets a harder one, once; one with a test that was named keeps it', async () => {
  const w = pretend(), s = (k: number) => w.score(k).scores, done = (n: number, x: object = {}) => ({ n, mark: 'x', genome: 'g', at: n, state: 'done', note: '', added: [], removed: [], run: `old${n}`, own: s(20), alone: s(19), against: { by: 5, give: 9, word: 'about the same' }, ...x })
  const x = w.begin([w.line('easy', { versions: [done(1), done(2)] }), w.line('named', { test: 'named', versions: [done(1)] }), w.line('fine', { versions: [done(1, { alone: s(4), against: { by: 80, give: 20, word: 'better' } })] })])
  await x.tick()
  let l = (await listed(x)).lines!
  assert.deepEqual(l.map((y) => y.versions.at(-1)!.state), ['runs', 'done', 'done'])
  assert.deepEqual([l[0]!.versions[0]!.past, l[0]!.versions[1]!.own, w.did.find((c) => c.do === 'trial-start')], [true, undefined, { do: 'trial-start', model: 'm', start: true, kind: 'write', wish: 'It counts.', exam: true, after: 'exam-1' }])
  assert.match((await x.handle({ do: 'training-news' })).news![0]!.text, /too easy: the model alone had 19 of 20 right/)
  Object.assign(w.runs.get('r1'), { state: 'done', test: 'exam-2' })
  await x.tick(); await x.tick()
  const run = [...w.runs.values()].at(-1)
  assert.deepEqual([run.kind, run.tests[0].id, w.kept.has('exam-1')], ['measure', 'exam-2', false])
  // the model does this one too: it is said, and that is the end of it
  Object.assign(run, { state: 'done', own: w.score(20), alone: w.score(20) })
  await x.tick(); await x.tick()
  l = (await listed(x)).lines!
  assert.deepEqual([l[0]!.versions[1]!.state, l[0]!.versions[1]!.past, l[0]!.versions[1]!.since, w.did.filter((c) => c.kind === 'write').length], ['done', undefined, undefined, 1])
  assert.match((await x.handle({ do: 'training-news' })).news!.at(-1)!.text, /20 of 20 right, and the model alone 20\. .*does nearly all of this by itself/)
})

test('one that is stopped in the middle asks nobody again what was answered', async (t) => {
  const w = await trainer(t)
  w.draft([HABIT], 1000)
  await w.me.train({ draft: 'Assay', skill: EXAM })
  await w.call('POST', `/needs/${(await w.cards())[0].id}`, { yes: true })
  const now = async () => (await w.call('GET', '/training')).lines[0]
  for (let i = 0; !(await now()).test; i++) { assert.ok(i < 400); await w.s.stepTrials(); await new Promise((r) => setTimeout(r, 10)) }
  const before = w.asked()
  w.at.hang = 30
  for (let i = 0; !((await now()).now?.own.filter((x: any) => x !== null).length >= 5); i++) { assert.ok(i < 400); await w.s.stepTrials(); await new Promise((r) => setTimeout(r, 5)) }
  await w.call('PUT', '/training', { paused: true })
  await new Promise((r) => setTimeout(r, 200))
  const half = w.asked() - before
  assert.ok(half < 20, `${half} were asked`)
  w.at.hang = 0
  await w.call('PUT', '/training', { paused: false })
  await w.settle()
  const l = await now()
  assert.deepEqual([l.versions[0].state, l.versions[0].own.filter(Boolean).length], ['done', 20], l.versions[0].why)
  // only those that were on their way when it was stopped are asked twice
  assert.ok(w.asked() - before <= 50 + 4, `${w.asked() - before} questions`)
})

const taskOf = (ask: string, judge = 'It is right.') => ({ ask, look: { judge } }), CUT = `${'x'.repeat(999)}…`
test('a task, its rule and what a draft says are whole, or refused with the reason; a text that is shown in part says so', () => {
  const five = Array.from({ length: 5 }, (_, i) => taskOf(`Task ${i}?`)), made = (t: object) => parseTest({ name: 'Briefs', tasks: [t, ...five.slice(1)], more: five })
  const long = 'A fact. '.repeat(400).trim(), rule = 'Name it. '.repeat(150).trim()
  assert.deepEqual([made(taskOf(long, rule)).tasks[0]!.ask, (made(taskOf(long, rule)).tasks[0]!.look as any).judge], [long, rule])
  assert.throws(() => made(taskOf('y'.repeat(4001))), /tasks, number 1: what is asked has 4001 characters, and may have 4000\. Nothing is cut off/)
  assert.throws(() => made(taskOf('Short?', 'y'.repeat(2001))), /the rule for its points has 2001 characters/)
  // one that a model wrote too long is left out, and the others are taken
  const wrote = written(JSON.stringify({ name: 'B', about: 'B.', tasks: [taskOf('y'.repeat(4001)), ...Array.from({ length: 20 }, (_, i) => taskOf(`${long} ${i}`))] }))
  assert.deepEqual([wrote.tasks.length + wrote.more.length, wrote.tasks[0]!.ask], [20, `${long} 0`])
  const text = (n: number) => 'b'.repeat(n), item = (t: string) => ({ text: t, strength: 1, valence: 0 })
  const { system, prompt } = sheet('Brief', { self: text(4000), skills: Array.from({ length: 50 }, (_, i) => item(`${text(1900)} end ${i}.`)) }, taskOf(long))
  assert.equal(prompt, long)
  assert.ok(system.includes(text(4000)) && Array.from({ length: 50 }, (_, i) => i).every((i) => system.includes(`end ${i}.`)))
  assert.match(upTo(text(30), 20), /^b{20}\n\[10 more characters are not shown here by the lab\]$/)
  assert.deepEqual([cutTasks({ tasks: [taskOf(CUT), taskOf('ok'), taskOf('ok', `${'x'.repeat(499)}…`)], more: [taskOf(text(1000))] } as any), cutGenes({ skills: [item(text(301))] }), cutGenes({ self: text(2000), skills: [item(text(300))] })], [2, true, false])
})

test('scores of tasks that were cut off do not count: the exam is written anew, and the newest version is measured again', async () => {
  const w = pretend(), s = (k: number) => w.score(k).scores, done = (n: number, x: object = {}) => ({ n, mark: 'x', genome: 'g', at: n, state: 'done', note: '', added: [], removed: [], run: `old${n}`, own: s(11), alone: s(11), against: { by: 0, give: 9, word: 'about the same' }, ...x })
  const old = (id: string, test: string, asked: string[]) => w.runs.set(id, { id, kind: 'measure', state: 'done', tests: [{ id: test, name: 'E' }], asked, practised: [], own: w.score(11), alone: w.score(11), model: 'm' })
  old('old1', 'exam-0', ['Whole?']); old('old2', 'exam-1', [CUT])
  w.exams.set('exam-1', { id: 'exam-1', exam: true, tasks: [taskOf(CUT)], more: [] })
  const x = w.begin([w.line('Product', { versions: [done(1), done(2), done(3)], harder: true }), w.line('Held', { stopped: true, versions: [done(2)] })])
  await x.tick()
  const [l, held] = (await listed(x)).lines!
  // the first was of another exam and whole, the second was cut, the third is measured again
  assert.deepEqual(l!.versions.map((v) => [v.whole, v.past, v.own?.length, v.state]), [[true, true, 20, 'done'], [false, true, 20, 'done'], [undefined, undefined, undefined, 'runs']])
  assert.deepEqual([held!.versions[0]!.whole, held!.versions[0]!.state], [false, 'done'])
  assert.deepEqual(w.did.filter((c) => c.do === 'trial-start'), [{ do: 'trial-start', model: 'm', start: true, kind: 'write', wish: 'It counts.', exam: true }])
  assert.equal(w.kept.has('exam-1'), false)
  assert.match((await x.handle({ do: 'training-news' })).news![0]!.text, /version 3 of your draft “Product”, 11 of 20, does not count.*tasks after 1,000 characters.*a fault of the lab/)
  Object.assign([...w.runs.values()].at(-1), { state: 'done', test: 'exam-2' })
  await x.tick(); await x.tick()
  const run = [...w.runs.values()].at(-1)
  Object.assign(run, { state: 'done', own: w.score(18), alone: w.score(6) })
  await x.tick(); await x.tick()
  const v = (await listed(x)).lines![0]!.versions[2]!
  assert.deepEqual([v.state, v.whole, v.past, v.against!.word, v.since, w.did.filter((c) => c.do === 'trial-start').length], ['done', true, undefined, 'better', undefined, 2])
  // the person lets the other go on: it is measured then
  await x.handle({ do: 'training-go', id: 'Held' }); await x.tick()
  assert.equal((await listed(x)).lines![1]!.versions[0]!.state, 'runs')
})

test('a draft whose lines were cut off takes the same exam again, and what changed stands there whole', async () => {
  const w = pretend(), s = (k: number) => w.score(k).scores, item = (t: string) => ({ text: t, strength: 1, valence: 0 }), long = `When a brief is thin, ${'I ask, and '.repeat(40)}then I compare.`
  w.files.set('a', { genes: { skills: [item('Asks.')] } }); w.files.set('b', { genes: { skills: [item('Asks.'), item(long)] } })
  w.exams.set('exam-1', { id: 'exam-1', exam: true, tasks: [taskOf('Whole?')], more: [] })
  const v = (n: number, genome: string, x: object = {}) => ({ n, mark: genome, genome, at: n, state: 'done', note: '', added: [], removed: [], own: s(8), alone: s(9), against: { by: 0, give: 9, word: 'about the same' }, ...x })
  const x = w.begin([w.line('Pilot', { versions: [v(1, 'a'), v(2, 'b', { added: [long.slice(0, 300)] })] })])
  await x.tick()
  const [l] = (await listed(x)).lines!
  assert.deepEqual(l!.versions.map((y) => [y.whole, y.past, y.state]), [[true, undefined, 'done'], [true, undefined, 'runs']])
  assert.deepEqual([l!.versions[1]!.added, l!.versions[1]!.own], [[long], undefined])
  assert.deepEqual(w.did.filter((c) => c.do === 'trial-start').map((c) => [c.kind, c.test]), [['measure', 'exam-1']])
})

test('what is not clear is measured again with fresh answers, added up; a round that fails or is overtaken leaves what was there', async () => {
  const w = pretend(), s = (k: number) => w.score(k).scores
  const x = w.begin([w.line('Sorrel', { versions: [{ n: 1, mark: 'x', genome: 'g', at: 1, state: 'done', whole: true, note: '', added: [], removed: [], run: 'r0', own: s(11), alone: s(7) }] }), w.line('waits')])
  w.runs.set('r0', { id: 'r0', kind: 'measure', state: 'done', tests: [{ id: 'exam-1', name: 'E' }], asked: [], practised: ['P?'], own: w.score(11), alone: w.score(7), practice: { scores: [0], said: ['No.'], why: [null] } })
  let l = (await listed(x)).lines![0]!
  assert.deepEqual([l.versions[0]!.sure!.own, l.versions[0]!.sure!.alone, l.versions[0]!.sure!.both, l.versions[0]!.sure!.neither, l.versions[0]!.against!.word], [4, 0, 7, 9, 'about the same'])
  assert.match(l.versions[0]!.sure!.says, /At least \d+ more answers/)
  await x.handle({ do: 'training-again', id: 'Sorrel' })
  await assert.rejects(x.handle({ do: 'training-again', id: 'Sorrel' }), /measured again already/)
  await assert.rejects(x.handle({ do: 'training-again', id: 'waits' }), /waiting to be measured/)
  // what it had is seen meanwhile
  assert.equal((await listed(x)).lines![0]!.versions[0]!.own!.length, 20)
  await x.tick()
  const run = () => [...w.runs.values()].findLast((r) => r.id !== 'r0' && w.did.some((c) => c.again) && r.kind === 'measure' && r.state === 'running')
  const start = w.did.find((c) => c.again)
  assert.deepEqual([start.kind, start.test, start.who], ['measure', 'exam-1', { genome: 'g' }])
  for (const r of w.runs.values()) if (r.state === 'running') Object.assign(r, { state: 'done', own: w.score(12), alone: w.score(6) })
  await x.tick(); await x.tick()
  l = (await listed(x)).lines![0]!
  const v = l.versions[0]!
  assert.deepEqual([v.state, v.rounds, v.own!.length, v.own!.filter(Boolean).length, v.alone!.filter(Boolean).length, v.run, v.more], ['done', 2, 40, 23, 13, 'r0', undefined])
  assert.match((await x.handle({ do: 'training-news' })).news!.map((n) => n.text).join('\n'), /measured version 1 of your draft “Sorrel” again: 23 of 40 right over 2 rounds, and the model alone 13/)
  const mine = (await x.handle({ do: 'training-mine', by: 2, draft: 'Sorrel' })).mine!.find((m) => m.draft === 'Sorrel')!
  assert.deepEqual([mine.versions[0]!.rounds, mine.versions[0]!.only_draft_right, mine.versions[0]!.only_model_alone_right, mine.practice![0]!.answer], [2, 10, 0, 'No.'])
  // a round that fails
  await x.handle({ do: 'training-again', id: 'Sorrel' }); await x.tick()
  Object.assign(run(), { state: 'failed', why: 'it broke' })
  await x.tick()
  assert.deepEqual([(await listed(x)).lines![0]!.versions[0]!.state, (await listed(x)).lines![0]!.versions[0]!.own!.length], ['done', 40])
  // one that the person stops
  await x.handle({ do: 'training-again', id: 'Sorrel' }); await x.tick()
  await x.handle({ do: 'training-stop', id: 'Sorrel' })
  assert.deepEqual([(await listed(x)).lines![0]!.versions[0]!.state, (await listed(x)).lines![0]!.versions[0]!.rounds], ['done', 2])
  await assert.rejects(x.handle({ do: 'training-again', id: 'Sorrel' }), /stopped/)
})

test('an exam that stays too easy says so before the draft is measured, with what the model alone had', async () => {
  const w = pretend(), x = w.begin([w.line('a', { test: undefined })])
  await x.tick()
  Object.assign(w.runs.get('r1'), { state: 'done', test: 'exam-2', tried: { right: 9, of: 10 } })
  await x.tick()
  let l = (await listed(x)).lines![0]!
  assert.deepEqual([l.hardly, l.tried, l.versions[0]!.state], [true, { right: 9, of: 10 }, 'runs'])
  assert.match((await x.handle({ do: 'training-news' })).news![0]!.text, /still had 9 of 10 right before the draft was measured.*will hardly help here/)
  assert.match((await x.handle({ do: 'training-mine', by: 2, draft: 'a' })).mine![0]!.model_alone_before!, /^9 of 10 .*hardly help here$/)
  // what was measured says more than what was tried
  Object.assign(w.runs.get('r2'), { state: 'done', own: w.score(20), alone: w.score(8) })
  await x.tick()
  l = (await listed(x)).lines![0]!
  assert.equal(l.hardly, undefined)
})

test('an agent has its draft measured again, and is told what to do about a wrong name or a text that is too long', async (t) => {
  const w = await trainer(t)
  w.draft(['Answers at once.'], 1000, 'Video creator (explainers)')
  await assert.rejects(w.me.train({ draft: 'Video creator explainers', skill: EXAM }), /no draft of the name “Video creator explainers”\. Did you mean “Video creator \(explainers\)”\?/)
  await assert.rejects(w.me.train({ draft: 'Quill', skill: EXAM }), /Your drafts are: “Video creator \(explainers\)”/)
  await assert.rejects(w.me.train({ draft: 'Video creator (explainers)', skill: 'x'.repeat(1034) }), /1034 characters, 34 too many/)
  await assert.rejects(w.me.train({ draft: 'Video creator (explainers)', again: true }), /not measured yet/)
  await w.me.train({ draft: 'Video creator (explainers)', skill: EXAM })
  await assert.rejects(w.me.which({ draft: 'Video creator', brief: 'A film' }), /Did you mean “Video creator \(explainers\)”/)
  await w.call('POST', `/needs/${(await w.cards())[0].id}`, { yes: true })
  await w.call('PUT', '/training', { limits: { plan: 100 } })
  await w.settle()
  const before = w.asked()
  assert.equal((await w.me.train({ draft: 'Video creator (explainers)', again: true })).version, 1)
  await w.settle()
  const v = (await w.call('GET', '/training')).lines[0].versions[0]
  // both sides anew, and no practice
  assert.deepEqual([v.rounds, v.own.length, v.sure.neither, w.asked() - before], [2, 40, 40, 40])
  // the person may as well; a draft that says something else now is not that version
  assert.equal((await w.call('POST', `/training/${(await w.call('GET', '/training')).lines[0].id}/again`, {})).status, 200)
  await w.settle()
  assert.equal((await w.call('GET', '/training')).lines[0].versions[0].rounds, 3)
  w.draft(['Answers at once.', HABIT], 2000, 'Video creator (explainers)')
  await assert.rejects(w.me.train({ draft: 'Video creator (explainers)', again: true }), /says something else now than version 1/)
})
