// An agent takes a test of the lab by its own wish: it asks, the person sees what it costs and presses yes, the lab begins it,
// and the agent reads its grade. The real steward, lab, relay, web service and board service; only the model is a stand-in.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { rightsFrom } from '../../engine/src/rights.ts'
import { startBoardServer } from '../src/board-server.ts'
import { creatureOfToken, ensureToken } from '../src/board-tokens.ts'
import { Board } from '../src/board.ts'
import { peopleHere } from '../src/chat-serve.ts'
import { Chat } from '../src/chat.ts'
import { costOf, mostOf } from '../src/lab-own.ts'
import { localWeb } from '../src/local-web.ts'
import { Projects } from '../src/projects.ts'
import { rightsForCreature } from '../src/rights-serve.ts'
import { writeSetup } from '../src/setup.ts'
import { hashPassword, startWeb } from '../src/web.ts'
import { lab } from './fixtures/trials-lab.ts'

test('an agent asks to take a test, a yes begins it, and it reads its grade', async (t) => {
  const w = await lab(t), { keeperData } = w.roots, id = w.other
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
  const news = () => (chat.next(chat.me(id)!, 0, 0) as any).events.filter((e: any) => e.kind === 'answer').at(-1)?.text

  const seen = await me.tests() as any
  assert.deepEqual([seen.now, seen.results, seen.benchmarks], [null, [], []])
  assert.ok(seen.tests.some((x: any) => x.id === 'core-2') && !seen.tests.some((x: any) => x.id === 'core-1'))
  await assert.rejects(me.test({ test: 'my own exam', why: 'x' }), /no such test/)
  assert.equal(w.asked(), 0)

  // the card says what, why and what it costs; nothing runs before the yes
  assert.equal((await me.test({ test: 'Says blue', why: 'To see where I stand.' })).what, 'take the test “Says blue”')
  const [card, ...rest] = await cards()
  assert.deepEqual([rest.length, card.permit.title, card.permit.always, card.permit.once, card.why], [0, 'take the test “Says blue”', false, true, 'To see where I stand.'])
  assert.match(card.permit.can[0], /^Costs about \$0\.\d\d with .*, and never more than \$0\.\d\d\. Takes up to/)
  // another wish does not take the place of the one that waits
  assert.equal((await me.test({ test: 'core-2', why: 'Another.' })).what, 'take the test “Says blue”')
  assert.equal(w.asked(), 0)
  assert.equal((await call('POST', `/needs/${card.id}`, { yes: true, for: 'always' })).status, 400)
  assert.equal((await call('POST', `/needs/${card.id}`, { yes: true })).status, 200)
  assert.match(news(), /Your person said yes, and it has begun\./)
  const run = (await w.ok({ do: 'trial-list' })).trial!.runs![0]!
  const done = await w.end(run.id)
  assert.deepEqual([done.kind, done.state, done.who.map((x: any) => x.name), done.model], ['test', 'done', ['Moss'], 'openrouter'])
  assert.ok(done.most > 0 && done.spent <= done.most)
  const after = await me.tests() as any
  assert.deepEqual(after.results.map((r: any) => [r.name, r.right, r.of]), [['Says blue', 0, 10]])
  // its person sees the same on its first page
  const page = (await call('GET', `/trials/of/${id}`)).own
  assert.deepEqual([page.tested.map((x: any) => [x.name, x.now.right]), page.now, page.waits], [[['Says blue', 0]], null, []])
  assert.equal((await call('GET', '/trials/of/77')).status, 404)
  // its grade, and nothing that would help it the next time
  assert.doesNotMatch(JSON.stringify(after), /Color number/)

  // one yes was for one test
  await me.test({ test: 'Says blue', practise: true, why: 'To get better.' })
  const [again] = await cards()
  assert.equal(again.permit.title, 'practise with “Says blue”')
  assert.equal((await call('POST', `/needs/${again.id}`, { yes: false, why: 'Take the shorter one.' })).status, 200)
  // a no with words may be about how it was asked, one without is for today
  await me.test({ test: 'kind-1', why: 'The shorter one.' })
  assert.equal((await call('POST', `/needs/${(await cards())[0].id}`, { yes: false })).status, 200)
  await assert.rejects(me.test({ test: 'kind-1', why: 'Please.' }), /said no to that/)
})

test('what it costs is said as it is paid: money, a plan or nothing', () => {
  const e = { free: false, about: 0.123, most: 0.401, big: false, fits: true, lab: {} as never }
  assert.equal(costOf(e, 'Mini'), 'Costs about $0.12 with Mini, and never more than $0.41.')
  assert.equal(mostOf(e), 0.41)
  assert.equal(costOf({ ...e, free: true, time: { least: 1, most: 1, from: 'usual' } }, 'Mini'), 'Costs nothing with Mini. Takes up to 1 minute.')
  const plan = { ...e, free: true, plan: { questions: 240, used: null, stops: {} as never } }
  assert.match(costOf(plan, 'Claude Sonnet'), /^Asks Claude Sonnet about 240 questions with your plan\./)
  assert.equal(mostOf(plan), null)
})
