// An agent trains a draft of its own in the lab: it hands in a version, the person says yes once, the lab writes an exam and
// measures the version against the model alone, the agent reads its practice, writes the draft again, and the next one is better.
// The real steward, lab, relay, web service and board service; only the model is a stand-in.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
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
import { changesOf } from '../src/trainings.ts'
import { hashPassword, startWeb } from '../src/web.ts'
import { HABIT, lab } from './fixtures/trials-lab.ts'

const EXAM = 'It says blue whenever a color is asked for.'
async function trainer(t: any, warmth: { is: number | null } = { is: 60 }) {
  const w = await lab(t, ({ system }) => (system.startsWith('You write small tests') ? JSON.stringify({ name: 'Blue exam', about: 'It asks for a color.', tasks: Array.from({ length: 20 }, (_, i) => ({ ask: i < 10 ? `Counted color ${i}?` : `Practice color ${i}?`, look: { words: [['blue']] } })) }) : undefined), { lab: { room: () => 4, atOnce: () => 2, warmth: () => warmth.is } })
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
  const [mine] = ((await w.me.training()) as any).drafts
  assert.deepEqual([mine.state, mine.practice.length, mine.practice[0].answer, mine.practice[0].right], ['measured', 10, 'Red.', false])
  assert.match(JSON.stringify(mine), /Practice color/)
  assert.doesNotMatch(JSON.stringify([mine, await w.me.tests()]), /Counted color|New color|Blue exam/)
  await assert.rejects(w.me.train({ draft: 'Assay' }), /this very text, and was measured: 0 of 20/)

  // the next version: no second question, the same tasks, and the model alone isn't asked again
  w.draft(['Answers at once.', HABIT], 2000)
  const before = w.asked()
  assert.deepEqual(await w.me.train({ draft: 'Assay', changed: 'It says blue now.' }), { state: 'queued', version: 2 })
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
  assert.equal((await w.call('PUT', '/training', { limits: { atOnce: 1 }, paused: true })).status, 200)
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
