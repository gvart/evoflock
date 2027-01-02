// A project of a team from end to end: the real web API, steward and helper (the container runtime faked), the real board
// service with the projects behind it, and for each creature the real engine and its own tools, with a fake model.
import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readdirSync, readFileSync, utimesSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { Client } from '../../engine/node_modules/@modelcontextprotocol/sdk/dist/esm/client/index.js'
import { InMemoryTransport } from '../../engine/node_modules/@modelcontextprotocol/sdk/dist/esm/inMemory.js'
import { fakeAdapter } from '../../engine/src/adapter/fake.ts'
import { Brain } from '../../engine/src/brain.ts'
import { chatFrom, Rooms } from '../../engine/src/chat.ts'
import { fakeClock } from '../../engine/src/clock.ts'
import { loadConfig } from '../../engine/src/config.ts'
import { openBrainDb } from '../../engine/src/db.ts'
import { openJournal } from '../../engine/src/journal.ts'
import { Life } from '../../engine/src/life.ts'
import { projectsFrom } from '../../engine/src/projects.ts'
import { selfTools } from '../../engine/src/selftools.ts'
import { Board } from '../src/board.ts'
import { startBoardServer } from '../src/board-server.ts'
import { creatureOfToken, ensureToken } from '../src/board-tokens.ts'
import { Chat } from '../src/chat.ts'
import { chatForCreature, peopleHere } from '../src/chat-serve.ts'
import { pathsOf } from '../src/creatures.ts'
import * as helper from '../src/helper.ts'
import type { AnyCommand } from '../src/helper-client.ts'
import { localWeb } from '../src/local-web.ts'
import { lookAfter, projectForCreature } from '../src/project-serve.ts'
import { Projects } from '../src/projects.ts'
import { howIs } from '../src/role-serve.ts'
import { writeSetup } from '../src/setup.ts'
import { makeSteward } from '../src/steward.ts'
import { hashPassword, startWeb } from '../src/web.ts'
import { containerWorld } from './fixtures/container.ts'
import { lifeWorld } from './fixtures/life.ts'

const MINUTE = 60_000

/** the lab, as far as a step that waits for it asks */
const drafts = new Map<string, boolean>()
const labSays = (l: string[]) => ({ ok: true, training: { waits: l.map((d) => (drafts.has(d) ? { draft: d, open: drafts.get(d)!, says: drafts.get(d) ? 'waits for its turn' : 'measured' } : { draft: d, open: false, says: 'the lab does not know it. It knows “Assay”' })) } }) as any

async function world() {
  const c = containerWorld()
  const { e, now } = lifeWorld()
  const { keeperData } = c.roots
  writeSetup(keeperData, { setupDone: true, passwordChanged: true, choices: {} })
  const one: helper.HelperEnv = { dataDir: e.dataDir, backupDir: e.backupDir, creatureHome: e.creatureHome, service: () => {}, isEnabled: () => true, clock: e.clock, owner: e.owner, life: { keeperData, livesDir: e.livesDir, ops: e.ops } }
  const steward = makeSteward({ roots: c.roots, host: c.host, one, clock: e.clock, owner: () => e.owner })
  for (const runtime of ['bare', 'container', 'container']) {
    assert.equal((await steward.handle({ do: 'creature-new', runtime, lifespanDays: null, mode: 'with' })).ok, true)
    await helper.lastBirth
  }
  const web = await startWeb({ port: 0, host: '127.0.0.1', passwordHash: hashPassword('pw'), clock: e.clock,
    ...localWeb({ keeperData, creatureData: e.dataDir, socketPath: '/nonexistent', creatureUid: e.owner.uid, roots: c.roots, send: (cmd, creature) => steward.handle(creature === undefined ? cmd : { ...cmd, creature }) }) })
  const people = peopleHere(c.roots, e.dataDir, true, e.clock)
  const board = new Board(join(keeperData, 'board', 'board.db'), e.clock)
  const chat = new Chat(join(keeperData, 'board', 'chat.db'), e.clock, people)
  // two processes, two connections to the same file: the page's own is made by startWeb
  const projects = new Projects(join(keeperData, 'board', 'projects.db'), e.clock, people, () => chat)
  const dataOf = (id: number) => (id === 1 ? e.dataDir : pathsOf(c.roots, id).data)
  const project = projectForCreature({ projects, chat, ask: async (x) => (x.do === 'training-waits' ? labSays(x.drafts as string[]) : { ok: false, error: 'not here' }), how: (id) => howIs(join(dataOf(id), 'brain.db'), existsSync(join(dataOf(id), 'control', 'pause')), now.t) })
  const s = await startBoardServer({ board, port: 0, host: '127.0.0.1', creatureOf: creatureOfToken(keeperData), nameOf: people.name, also: async (id, req, res) => await chatForCreature(chat, id, req, res) || await project(id, req, res) })
  const base = `http://127.0.0.1:${web.port}`, url = `http://127.0.0.1:${s.port}`
  const cookie = (await fetch(`${base}/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"password":"pw"}' })).headers.get('set-cookie')!.split(';')[0]!
  const call = async (method: string, path: string, body?: unknown, more: Record<string, string> = { origin: base }) => {
    const r = await fetch(`${base}/api${path}`, { method, headers: { cookie, ...more, ...(body === undefined ? {} : { 'content-type': 'application/json' }) }, body: body === undefined ? undefined : JSON.stringify(body) })
    return { status: r.status, ...(await r.json() as any) }
  }

  function creature(id: number, name: string) {
    const dataDir = dataOf(id), home = join(id === 1 ? e.creatureHome : pathsOf(c.roots, id).home, 'home')
    mkdirSync(home, { recursive: true })
    const inbox = join(dataDir, 'control', 'inbox')
    mkdirSync(inbox, { recursive: true })
    const token = ensureToken(keeperData, id)
    const clock = fakeClock(now.t), journal = openJournal(dataDir, clock), brain = new Brain(openBrainDb(dataDir, clock), clock, journal)
    brain.setState('name', name)
    const client = chatFrom(url, token)!, rooms = new Rooms(brain, client, clock, journal)
    const config = () => ({ ...loadConfig(dataDir, {}), homeDir: home, timeZone: 'UTC' })
    const prompts: string[] = []
    let act: (() => Promise<void>) | null = null
    const step = async (req: any) => {
      prompts.push(req.prompt)
      if (act) await act()
      act = null
      brain.rest(req.wakeId, { note: 'rested', nextWakeAt: clock.now() + 24 * 60 * MINUTE, deepNext: false })
      return [{ type: 'text' as const, text: 'ok' }]
    }
    const life = new Life({ brain, chat: client, projects: projectsFrom(url, token), adapter: fakeAdapter(Array(30).fill(step)), config, clock, journal, body: { memoryMb: 4096, diskFreeMb: 20_000, cpus: 4, screens: [], touch: false, audioOut: false, microphone: false, camera: false, desktop: null }, onState: () => {} })
    let asks = false
    const mcp = async () => {
      // as main.ts starts its tools: with the address only while it is in a project
      if (brain.state('projects')) Object.assign(process.env, { PROJECT_URL: url, PROJECT_TOKEN: token })
      if (asks) Object.assign(process.env, { PROJECT_URL: url, PROJECT_TOKEN: token, RIGHTS_URL: url, RIGHTS_TOKEN: token })
      const server = selfTools(brain, config(), clock, brain.lastWakes(1)[0]!.id, null, client)
      for (const k of ['PROJECT_URL', 'PROJECT_TOKEN', 'RIGHTS_URL', 'RIGHTS_TOKEN']) delete process.env[k]
      const [a, b] = InMemoryTransport.createLinkedPair(), cl = new Client({ name: 't', version: '0' })
      await Promise.all([server.connect(a), cl.connect(b)])
      return cl
    }
    return { brain, token, home, dataDir,
      /** from now on it can start projects, as every one with a chat can */
      canStart() { asks = true },
      tools: async () => (await (await mcp()).listTools()).tools.map((x) => x.name).filter((x) => x.startsWith('project_')),
      use: async (tool: string, args: Record<string, unknown>) => { const r = await (await mcp()).callTool({ name: tool, arguments: args }) as any; return { error: r.isError === true, text: r.content[0].text as string } },
      last: () => prompts.at(-1)!,
      /** a minute goes by: its engine takes what came, and wakes if there is a reason; returns what it was told */
      async minute(during?: () => Promise<void>): Promise<string> {
        now.t += MINUTE
        clock.advance(now.t - clock.now())
        brain.setState('aliveAt', String(now.t))
        for (const f of readdirSync(inbox)) utimesSync(join(inbox, f), new Date(now.t - 5000), new Date(now.t - 5000))
        const n = prompts.length
        if (brain.state('chat') === '1') await rooms.ask(inbox)
        act = during ?? null
        await life.tick(); await life.settled()
        await rooms.ask(inbox)
        return prompts.slice(n).join('\n')
      } }
  }
  /** what the relay would say each stretch of work cost */
  const prices = { usd: 0, asked: 0 }
  const look = () => lookAfter(projects, async (x: AnyCommand, creature?: number) => {
    if (x.do === 'training-waits') return labSays(x.drafts as string[])
    if (x.do !== 'project-spent') return steward.handle(creature === undefined ? x : { ...x, creature })
    prices.asked++
    return { ok: true, workCosts: x.of.map((s) => ({ id: s.id, usd: prices.usd, counted: true })) }
  })
  return { call, creature, base, cookie, url, steward, chat, look, prices, close: async () => { await web.close(); await s.close(); projects.close(); chat.close(); board.close() } }
}

type C = ReturnType<Awaited<ReturnType<typeof world>>['creature']>
let w: Awaited<ReturnType<typeof world>>, alba: C, moss: C, fern: C, id: number
before(async () => {
  w = await world()
  alba = w.creature(1, 'Alba'); moss = w.creature(2, 'Moss'); fern = w.creature(3, 'Fern')
  for (const c of [alba, moss, fern]) await c.minute()
})
after(() => w.close())

test('without a project: no word of it, no tools, and the address is not there', async () => {
  assert.doesNotMatch(alba.last(), /project_|In charge/)
  assert.deepEqual(await alba.tools(), [])
  const [r, other] = await Promise.all(['/project', '/nothing'].map(async (p) => { const x = await fetch(w.url + p, { headers: { authorization: `Bearer ${alba.token}` } }); return [x.status, await x.text()] }))
  assert.deepEqual(r, other)
})

test('the person makes a project and puts one in charge: it wakes, plans, and the plan waits for a yes', async () => {
  const set = { name: 'A bird guide', about: 'The birds of our garden, on two pages.', team: [1, 2], lead: 1, most: 4, show: 'each' }
  assert.equal((await w.call('POST', '/team-projects', set, {})).status, 403, 'not from another page')
  const made = await w.call('POST', '/team-projects', set)
  assert.equal(made.status, 200, made.error)
  id = made.project.id
  const told = await alba.minute(async () => {
    const r = await alba.use('project_plan', { steps: [{ title: 'Record the calls', about: 'Seven mornings', who: 'Moss' }, { title: 'Draw the birds', after: [] }, { title: 'Write it up', after: [1, 2] }] })
    assert.equal(r.error, false, r.text)
  })
  assert.match(told, /You woke because of: project/)
  assert.match(told, /Project 1, "A bird guide"\. In your person's words: "The birds of our garden, on two pages\." You are in charge of it\. With you: "Moss"\./)
  assert.deepEqual(await alba.tools(), ['project_look', 'project_step', 'project_page', 'project_check', 'project_plan', 'project_lead', 'project_board'])
  assert.equal(await moss.minute(), '', 'nobody else wakes for a plan')
  const { asks } = await w.call('GET', '/asks')
  assert.deepEqual([asks.length, asks[0].creature.name, asks[0].work.kind], [1, 'Alba', 'plan'])
  const needs = await w.call('GET', '/needs')
  assert.ok(needs.creatures.find((c: any) => c.id === 1).reasons.some((r: any) => r.kind === 'asks' && /bird guide/.test(r.text)))
  const [plan] = needs.creatures.find((c: any) => c.id === 1).reasons.find((r: any) => r.kind === 'asks').waits
  assert.deepEqual([plan.from, plan.what, plan.answer, plan.needsWhy, plan.project.id, plan.see], ['project', 'plan', 'yes', true, id, `/api/team-projects/${id}`])
  const step = (await w.call('GET', `/team-projects/${id}`)).project.steps[0]
  assert.deepEqual((await w.call('PATCH', `/team-projects/${id}`, { overview: { numbers: ['open', 'done'] } })).project.overview.numbers, ['open', 'done'])
  await w.call('PATCH', `/team-projects/${id}/steps/${step.id}`, { about: 'Seven mornings, early' })
  const old = await w.call('POST', `/needs/${plan.id}`, { yes: true })
  assert.deepEqual([old.status, old.needs.yes], [409, 1], 'that plan was another one')
  await w.call('PATCH', `/team-projects/${id}/steps/${step.id}`, { about: 'Seven mornings' })
  const [now] = (await w.call('GET', '/needs')).creatures.find((c: any) => c.id === 1).reasons.find((r: any) => r.kind === 'asks').waits
  assert.equal((await w.call('POST', `/needs/${now.id}`, { yes: false })).status, 400, 'a no says why')
  const yes = await w.call('POST', `/needs/${now.id}`, { yes: true })
  assert.deepEqual([yes.ok, yes.ask.state, yes.needs.yes], [true, 'done', 0], yes.error)
  const v = await w.call('GET', `/team-projects/${id}`)
  assert.deepEqual([v.project.state, v.project.steps.map((s: any) => [s.n, s.who.name, s.state, s.after])], ['running', [[1, 'Moss', 'ready', []], [2, 'Alba', 'ready', []], [3, 'Alba', 'waits', [1, 2]]]])
})

test('each does its step; a no comes back to it, a yes lets the next begin, with the files of the one before', async () => {
  const told = await moss.minute(async () => {
    assert.deepEqual(await moss.tools(), ['project_look', 'project_step', 'project_page', 'project_check'])
    assert.equal((await moss.use('project_step', { do: 'take', step: 1 })).error, false)
    writeFileSync(join(moss.home, 'calls.txt'), 'tweet')
    const r = await moss.use('project_step', { do: 'hand_in', step: 1, text: 'Seven mornings', files: ['calls.txt'] })
    assert.equal(r.error, false, r.text)
  })
  assert.match(told, /You woke because of: project/)
  assert.match(told, /Yours to do now: step 1, "Record the calls"\. "Seven mornings"/)
  assert.doesNotMatch(told, /Fern|project_lead/)
  let ask = (await w.call('GET', '/asks')).asks[0]
  assert.deepEqual([ask.work.kind, ask.creature.name], ['result', 'Moss'])
  assert.equal((await w.call('POST', `/asks/${ask.id}`, { yes: false, why: 'The robin is missing' })).ok, true)
  assert.match(await moss.minute(async () => { await moss.use('project_step', { do: 'hand_in', step: 1, text: 'With the robin', files: ['calls.txt'] }) }), /Said about it: "The robin is missing"/)
  ask = (await w.call('GET', '/asks')).asks[0]
  await w.call('POST', `/asks/${ask.id}`, { yes: true })
  await alba.minute(async () => { await alba.use('project_step', { do: 'hand_in', step: 2, text: 'Four drawings' }) })
  ask = (await w.call('GET', '/asks')).asks[0]
  await w.call('POST', `/asks/${ask.id}`, { yes: true })
  const last = await alba.minute(async () => {
    const file = /"calls\.txt" \(id ([0-9a-f]+)\)/.exec(alba.last())![1]!
    const got = await alba.use('get_file', { id: file })
    assert.equal(got.error, false, got.text)
    assert.equal(readFileSync(join(alba.home, 'from-talk', 'calls.txt'), 'utf8'), 'tweet')
    assert.equal((await alba.use('project_step', { do: 'take', step: 3 })).error, false)
  })
  assert.match(last, /Yours to do now: step 3, "Write it up"\.\n\s+It rests on step 1, "Record the calls": "With the robin"/)
})

test('one that is at a step says so, a room it needs cannot be closed, and the one outside hears nothing', async () => {
  assert.equal(alba.brain.state('atWork'), '1')
  const room = (await w.call('GET', `/team-projects/${id}`)).project.room
  const r = await w.call('DELETE', `/chat/rooms/${room}`)
  assert.equal(r.status, 409, JSON.stringify(r))
  assert.match(r.error, /A bird guide/)
  assert.equal(await fern.minute(), '')
  assert.equal(await (await fetch(`${w.url}/project`, { headers: { authorization: `Bearer ${fern.token}` } })).status, 404)
})

test('when its money is used up it stops, and the one at work is sent to rest', async () => {
  // one with an engine that can be sent to rest
  mkdirSync(join(alba.home, '..', 'engine', 'src'), { recursive: true })
  writeFileSync(join(alba.home, '..', 'engine', 'src', 'roles.ts'), '')
  w.prices.usd = 1
  await w.look()
  assert.ok(w.prices.asked > 0)
  const spent = (await w.call('GET', `/team-projects/${id}`)).project
  assert.deepEqual([spent.state, spent.why], ['paused', 'money'], JSON.stringify(spent.spent))
  assert.equal(existsSync(join(alba.dataDir, 'control', 'rest-now')), true)
  assert.equal(existsSync(join(moss.dataDir, 'control', 'rest-now')), false, 'Moss is not at work')
  assert.match((await alba.use('project_step', { do: 'hand_in', step: 3, text: 'x' })).text, /used up/)
  assert.equal((await w.call('POST', `/team-projects/${id}/go`, {})).status, 409)
  assert.equal((await w.call('PATCH', `/team-projects/${id}`, { most: 9 })).ok, true)
  assert.equal((await w.call('POST', `/team-projects/${id}/go`, {})).ok, true)
})

test('the last yes ends it; then there is no word of it any more, and the room is free', async () => {
  await alba.minute(async () => { const r = await alba.use('project_step', { do: 'hand_in', step: 3, text: 'The guide' }); assert.equal(r.error, false, r.text) })
  const ask = (await w.call('GET', '/asks')).asks[0]
  assert.equal((await w.call('POST', `/asks/${ask.id}`, { yes: true })).ok, true)
  const v = await w.call('GET', '/team-projects')
  assert.deepEqual([v.projects[0].state, v.projects[0].done, v.waiting], ['done', 3, []])
  assert.ok((await w.call('GET', `/team-projects/${id}/log`)).log.length > 5)
  await alba.minute() // it hears of it, and does not wake
  assert.equal(await alba.minute(), '')
  await w.call('POST', '/chat/rooms/' + v.projects[0].room + '/messages', { text: 'thank you both' })
  const told = await alba.minute()
  assert.match(told, /All steps of the project "A bird guide" are done/)
  assert.doesNotMatch(told, /Projects your person gave you/)
  assert.deepEqual(await alba.tools(), [])
  assert.equal((await w.call('DELETE', `/chat/rooms/${v.projects[0].room}`)).ok, true)
  // a ticket over the address: its key, what is written on it, also when the project is over
  const step = (await w.call('GET', `/team-projects/${id}`)).project.steps[0]
  assert.deepEqual([step.key, step.column, step.comments], ['BIRD-1', 'done', []])
  const said = await w.call('POST', `/team-projects/${id}/steps/${step.id}/comments`, { text: 'The robin was the best.' })
  assert.deepEqual(said.project.steps[0].comments.map((c: any) => [c.who, c.text]), [[null, 'The robin was the best.']])
  assert.equal((await w.call('POST', `/team-projects/${id}/steps/${step.id}/comments`, { text: '' })).status, 400)
})

test('a job for a team: the app chooses who, a plan with minutes, changed before it starts, a question answered, a part seen before it is done', async () => {
  const fit = await w.call('POST', '/team-projects/fit', { text: 'A song about rain' })
  assert.equal(fit.status, 200, fit.error)
  assert.deepEqual([fit.fit.team.length, fit.fit.team.every((f: any) => typeof f.why.text === 'string'), fit.fit.lead], [3, true, fit.fit.team[0].id])
  const up = await (await fetch(`${w.base}/api/chat/files?name=rain.txt`, { method: 'POST', headers: { cookie: w.cookie, origin: w.base, 'content-type': 'application/octet-stream' }, body: 'plip' })).json() as any
  const sent = (up.file ?? up).id as string
  const { project: p } = await w.call('POST', '/team-projects', { about: 'A song about rain', team: 'fit', files: [sent] })
  assert.deepEqual([p.state, p.team.length, p.lead.id, p.time], ['planning', 3, fit.fit.lead, null])
  const all = [alba, moss, fern], lead = all[p.lead.id - 1]!, other = all.find((c) => c !== lead)!, name = other.brain.state('name')!
  await lead.minute(async () => {
    assert.match(lead.last(), /rain\.txt/)
    const got = await lead.use('get_file', { id: sent })
    assert.equal(got.error, false, got.text)
    assert.equal(readFileSync(join(lead.home, 'from-talk', 'rain.txt'), 'utf8'), 'plip')
    const r = await lead.use('project_plan', { gives: 'A song', steps: [{ title: 'Words', who: name, minutes: 10 }, { title: 'Hum it', minutes: 5 }, { title: 'Write it down', minutes: 15 }] })
    assert.equal(r.error, false, r.text)
  })
  const at = `/team-projects/${p.id}`, plan = (await w.call('GET', at)).project
  assert.deepEqual([plan.state, plan.gives, plan.time.minutes, plan.time.waits, plan.time.away], ['planned', 'A song', 30, 3, []])
  assert.equal(plan.time.ready.about > 0 && plan.time.ready.soonest < plan.time.ready.about, true)
  const less = await w.call('DELETE', `${at}/steps/${plan.steps[1].id}`)
  assert.equal(less.project.time.minutes, 25)
  assert.equal((await w.call('POST', `${at}/start`, { plan: plan.plan })).status, 409)
  const go = await w.call('POST', `${at}/start`, { plan: less.project.plan, most: 4 })
  assert.deepEqual([go.project.state, go.project.most], ['running', 4], go.error)
  await other.minute(async () => {
    assert.equal((await other.use('project_step', { do: 'take', step: 1 })).error, false)
    writeFileSync(join(other.home, 'first.txt'), 'drip')
    const so = await other.use('project_step', { do: 'progress', step: 1, text: 'one verse', done: 1, of: 3, files: ['first.txt'] })
    assert.equal(so.error, false, so.text)
    const q = await other.use('project_step', { do: 'ask', step: 1, text: 'Sad or happy?', options: ['Sad', 'Happy'] })
    assert.equal(q.error, false, q.text)
  })
  assert.equal(other.brain.state('atWork'), '')
  const [q] = (await w.call('GET', at)).waiting, s = (await w.call('GET', at)).project.steps[0]
  assert.deepEqual([q.kind, q.options, s.question.text, s.progress.done], ['question', ['Sad', 'Happy'], 'Sad or happy?', 1])
  const needs = await w.call('GET', '/needs')
  assert.ok(needs.creatures.some((c: any) => c.reasons.some((r: any) => /Sad or happy/.test(r.text))), JSON.stringify(needs.creatures))
  assert.ok(!(await w.call('GET', '/asks')).asks.some((a: any) => a.work?.kind === 'question'), 'a yes or no is no answer to it')
  const need = needs.creatures.flatMap((c: any) => c.reasons).flatMap((r: any) => r.waits ?? []).find((x: any) => x.what === 'question')
  assert.deepEqual([need.answer, need.options, need.project.step.title], ['words', ['Sad', 'Happy'], 'Words'])
  assert.equal((await w.call('POST', `/needs/${need.id}`, { text: 'Happy' })).ok, true)
  assert.match(await other.minute(async () => { await other.use('project_step', { do: 'hand_in', step: 1, text: 'Three verses' }) }), /You asked: "Sad or happy\?" Your person answered: "Happy"/)
  const part = (await w.call('GET', at)).project
  assert.deepEqual([part.fresh, part.steps[0].fresh, part.steps[0].result], [1, true, 'Three verses'])
  assert.equal((await w.call('POST', `${at}/seen`, {})).project.fresh, 0)
})

test('something big its person asked of one alone: a project at once, seen under Work and in their talk, and it goes on until it is done', async () => {
  moss.canStart()
  assert.equal((await w.call('POST', '/chat/rooms/' + w.chat.roomWith(2) + '/messages', { text: 'Make a calendar of our garden' })).ok, true)
  const steps = ['Collect the dates', 'Draw it', 'Print it']
  const told = await moss.minute(async () => {
    const goal = await moss.use('set_goal', { text: 'the calendar', reason: 'asked', asked: true, steps })
    assert.deepEqual([goal.error, /start_project/.test(goal.text)], [true, true], goal.text)
    assert.equal((await moss.use('set_goal', { text: 'learn owls', reason: 'mine', steps })).error, false, 'a wish of its own stays a goal')
    const r = await moss.use('start_project', { name: 'Garden calendar', about: 'Make a calendar of our garden', steps: steps.map((title) => ({ title })) })
    assert.equal(r.error, false, r.text)
    assert.match(r.text, /You are at step 1 now/)
  })
  assert.match(told, /make it a project with start_project before you begin/)
  const p = (await w.call('GET', '/team-projects')).projects.find((x: any) => x.name === 'Garden calendar')
  assert.deepEqual([p.state, p.steps.map((s: any) => s.state), p.lead.name], ['running', ['working', 'waits', 'waits'], 'Moss'])
  assert.deepEqual(w.chat.words(w.chat.roomWith(2)).filter((x) => x.did?.project).map((x) => x.did), [{ project: p.id }])
  assert.equal(moss.brain.state('atWork'), '1')
  // it rested for a day, and goes on within minutes all the same
  const woke: string[] = []
  for (let i = 0; i < 6; i++) woke.push(await moss.minute(async () => { assert.equal((await moss.use('project_step', { do: 'hand_in', step: 1, text: 'All dates' })).error, false) }))
  assert.equal(woke.filter(Boolean).length, 1)
  assert.match(woke.find(Boolean)!, /You are at: step 1, "Collect the dates"/)
  assert.deepEqual((await w.call('GET', `/team-projects/${p.id}`)).project.steps.map((s: any) => s.state), ['done', 'working', 'waits'])
})

test('a step that waits for the lab rests, wakes nobody, and is handed back when the result is there', async () => {
  const made = await w.call('POST', '/team-projects', { name: 'Train them', about: 'The drafts.', team: [3], lead: null, start: true, steps: [{ title: 'Train Assay', who: 3, after: [] }] })
  assert.equal(made.status, 200, made.error)
  const at = made.project.id, state = async () => { const [s] = (await w.call('GET', `/team-projects/${at}`)).project.steps; return [s.state, s.lab] }
  drafts.set('Assay', true).set('Juno', false)
  const told = await fern.minute(), project = Number(/Project (\d+), "Train them"/.exec(told)?.[1])
  assert.match(told, /Train Assay/)
  {
    const wait = (l: string[]) => fern.use('project_step', { project, step: 1, do: 'wait', drafts: l })
    assert.match((await wait(['Asay'])).text, /"Asay": the lab does not know it\. It knows “Assay”/)
    assert.match((await wait(['Juno'])).text, /nothing to wait for: "Juno": measured/)
    const r = await wait(['Assay', 'Juno'])
    assert.equal(r.error, false, r.text)
    assert.match(r.text, /rests until the lab has the result of "Assay"/)
  }
  assert.deepEqual(await state(), ['waits', ['Assay']])
  await w.look()
  assert.deepEqual([await state(), await fern.minute()], [['waits', ['Assay']], ''])
  drafts.set('Assay', false)
  await w.look()
  assert.deepEqual(await state(), ['ready', null])
  assert.match(await fern.minute(), /the lab has what step 1, "Train Assay" waited for, and you can go on with it\. "Assay: measured"/)
})
