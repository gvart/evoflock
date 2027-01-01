// Roles from end to end: the real web API, steward and helper (the container runtime faked), the real board service with the
// roles behind it, and the real engine with its own tools and a fake model.
import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { Client } from '../../engine/node_modules/@modelcontextprotocol/sdk/dist/esm/client/index.js'
import { InMemoryTransport } from '../../engine/node_modules/@modelcontextprotocol/sdk/dist/esm/inMemory.js'
import { fakeAdapter } from '../../engine/src/adapter/fake.ts'
import { Brain } from '../../engine/src/brain.ts'
import { fakeClock } from '../../engine/src/clock.ts'
import { loadConfig } from '../../engine/src/config.ts'
import { openBrainDb } from '../../engine/src/db.ts'
import { openJournal } from '../../engine/src/journal.ts'
import { Life } from '../../engine/src/life.ts'
import { rolesFrom } from '../../engine/src/roles.ts'
import { selfTools } from '../../engine/src/selftools.ts'
import { Board } from '../src/board.ts'
import { startBoardServer } from '../src/board-server.ts'
import { creatureOfToken, ensureToken } from '../src/board-tokens.ts'
import { Chat } from '../src/chat.ts'
import { chatForCreature, peopleHere } from '../src/chat-serve.ts'
import { pathsOf } from '../src/creatures.ts'
import * as helper from '../src/helper.ts'
import { localWeb } from '../src/local-web.ts'
import { projectForCreature } from '../src/project-serve.ts'
import { Projects } from '../src/projects.ts'
import { rightsForCreature } from '../src/rights-serve.ts'
import { howIs, roleForCreature } from '../src/role-serve.ts'
import { writeSetup } from '../src/setup.ts'
import { makeSteward } from '../src/steward.ts'
import { hashPassword, startWeb } from '../src/web.ts'
import { containerWorld } from './fixtures/container.ts'
import { lifeWorld } from './fixtures/life.ts'

async function world() {
  const c = containerWorld()
  const { e, now } = lifeWorld()
  const { keeperData } = c.roots
  writeSetup(keeperData, { setupDone: true, passwordChanged: true, choices: {} })
  const one: helper.HelperEnv = { dataDir: e.dataDir, backupDir: e.backupDir, creatureHome: e.creatureHome, service: () => {}, isEnabled: () => true, clock: e.clock, owner: e.owner, life: { keeperData, livesDir: e.livesDir, ops: e.ops } }
  const dir = join(keeperData, 'models')
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'models.json'), JSON.stringify([{ id: 'm1', name: 'At home', provider: 'local', modelId: 'x', deepId: null, baseUrl: 'http://127.0.0.1:9/v1', keyEnd: null, contextWindow: null, test: null }]))
  const steward = makeSteward({ roots: c.roots, host: c.host, one, clock: e.clock, owner: () => e.owner, models: { dir, relayPort: 1, lists: async () => [] } })
  for (const runtime of ['bare', 'container', 'container']) {
    assert.equal((await steward.handle({ do: 'creature-new', runtime, lifespanDays: null, mode: 'with' })).ok, true)
    await helper.lastBirth
  }
  const web = await startWeb({ port: 0, host: '127.0.0.1', passwordHash: hashPassword('pw'), clock: e.clock,
    ...localWeb({ keeperData, creatureData: e.dataDir, socketPath: '/nonexistent', creatureUid: e.owner.uid, roots: c.roots, send: (cmd, creature) => steward.handle(creature === undefined ? cmd : { ...cmd, creature }) }) })
  const people = peopleHere(c.roots, e.dataDir, true, e.clock)
  const board = new Board(join(keeperData, 'board', 'board.db'), e.clock)
  const chat = new Chat(join(keeperData, 'board', 'chat.db'), e.clock, people)
  const dataOf = (id: number) => (id === 1 ? e.dataDir : pathsOf(c.roots, id).data)
  const role = roleForCreature({ people, chat, board, mind: (id) => ({ brain: join(dataOf(id), 'brain.db'), hidden: [] }), ask: (x) => steward.handle(x), how: (id) => howIs(join(dataOf(id), 'brain.db'), existsSync(join(dataOf(id), 'control', 'pause')), now.t) })
  const projects = new Projects(join(keeperData, 'board', 'projects.db'), e.clock, people, () => chat)
  const rights = rightsForCreature({ people, chat, projects, ask: (x) => steward.handle(x), can: (id) => (id === 2 ? ['Reads a script aloud, calmly'] : []), find: async (words) => { if (words === 'down') throw new Error('evoflock.com does not answer'); return [{ ref: '@ada/vesper', name: 'Vesper', about: `Found for ${words}`, official: true, tags: ['voice'] }] } }), project = projectForCreature({ projects, chat, how: (id) => howIs(join(dataOf(id), 'brain.db'), false, e.clock()) })
  const s = await startBoardServer({ board, port: 0, host: '127.0.0.1', creatureOf: creatureOfToken(keeperData), nameOf: people.name, also: async (id, req, res) => await chatForCreature(chat, id, req, res) || await role(id, req, res) || await rights(id, req, res) || await project(id, req, res) })
  const base = `http://127.0.0.1:${web.port}`, url = `http://127.0.0.1:${s.port}`
  const cookie = (await fetch(`${base}/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"password":"pw"}' })).headers.get('set-cookie')!.split(';')[0]!
  const call = async (method: string, path: string, body?: unknown, more: Record<string, string> = { origin: base }) => {
    const r = await fetch(`${base}/api${path}`, { method, headers: { cookie, ...more, ...(body === undefined ? {} : { 'content-type': 'application/json' }) }, body: body === undefined ? undefined : JSON.stringify(body) })
    return { status: r.status, ...(await r.json() as any) }
  }

  const brains: Brain[] = []
  function creature(id: number, name: string) {
    const dataDir = dataOf(id), home = join(id === 1 ? e.creatureHome : pathsOf(c.roots, id).home, 'home')
    mkdirSync(home, { recursive: true })
    const token = ensureToken(keeperData, id)
    const clock = fakeClock(now.t), journal = openJournal(dataDir, clock), brain = new Brain(openBrainDb(dataDir, clock), clock, journal)
    brain.setState('name', name)
    brains.push(brain)
    const config = () => ({ ...loadConfig(dataDir, {}), homeDir: home, timeZone: 'UTC' })
    const prompts: string[] = []
    let act: (() => Promise<void>) | null = null
    const step = async (req: any) => {
      prompts.push(req.prompt)
      if (act) await act()
      act = null
      brain.rest(req.wakeId, { note: 'rested', nextWakeAt: clock.now() + 3_600_000, deepNext: false })
      return [{ type: 'text' as const, text: 'ok' }]
    }
    const life = new Life({ brain, roles: rolesFrom(url, token), adapter: fakeAdapter(Array(20).fill(step)), config, clock, journal, body: { memoryMb: 4096, diskFreeMb: 20_000, cpus: 4, screens: [], touch: false, audioOut: false, microphone: false, camera: false, desktop: null }, onState: () => {} })
    const client = async (roomy = false) => {
      // as main.ts starts its tools: with the address only while it has a role
      if (brain.state('role') === '1' || brain.state('ownModel') === '1') Object.assign(process.env, { ROLE_URL: url, ROLE_TOKEN: token })
      if (roomy) Object.assign(process.env, { ROLE_URL: url, ROLE_TOKEN: token, PROJECT_URL: url, PROJECT_TOKEN: token, RIGHTS_URL: url, RIGHTS_TOKEN: token, RIGHTS_ALL: '1' })
      const server = selfTools(brain, config(), clock, brain.lastWakes(1)[0]!.id)
      for (const k of ['ROLE_URL', 'ROLE_TOKEN', 'PROJECT_URL', 'PROJECT_TOKEN', 'RIGHTS_URL', 'RIGHTS_TOKEN', 'RIGHTS_ALL']) delete process.env[k]
      const [a, b] = InMemoryTransport.createLinkedPair()
      const cl = new Client({ name: 't', version: '0' })
      await Promise.all([server.connect(a), cl.connect(b)])
      return cl
    }
    return { brain, token, prompts, life, clock,
      tools: async () => (await (await client()).listTools()).tools.map((x) => x.name),
      /** with every tool there from the start, as with a model that has room for them */
      roomy: () => client(true),
      use: async (tool: string, args: Record<string, unknown>) => { const r = await (await client()).callTool({ name: tool, arguments: args }) as any; return { error: r.isError === true, text: r.content[0].text as string } },
      /** two hours later it wakes; returns what it was told */
      async wake(during?: () => Promise<void>): Promise<string> {
        now.t += 2 * 3_600_000
        for (const b of brains) b.setState('aliveAt', String(now.t)) // the program of each says so every minute
        clock.advance(now.t - clock.now())
        act = during ?? null
        const n = prompts.length
        await life.tick(); await life.settled()
        assert.equal(prompts.length, n + 1, 'it woke')
        return prompts.at(-1)!
      } }
  }
  const eventsOf = (id: number) => { const { DatabaseSync } = process.getBuiltinModule('node:sqlite'); const db = new DatabaseSync(id === 1 ? join(keeperData, 'events.db') : join(pathsOf(c.roots, id).keeper, 'events.db'), { readOnly: true }); try { return (db.prepare("SELECT payload FROM events WHERE type = 'owner-command'").all() as { payload: string }[]).map((r) => JSON.parse(r.payload)) } finally { db.close() } }
  return { call, creature, dataOf, url, steward, eventsOf, chat, board, roots: c.roots, models: dir, state: c.state, close: async () => { await web.close(); await s.close() } }
}

let w: Awaited<ReturnType<typeof world>>, wren: ReturnType<typeof w.creature>, moss: ReturnType<typeof w.creature>, fern: ReturnType<typeof w.creature>, role: string
before(async () => { w = await world(); wren = w.creature(1, 'Wren'); moss = w.creature(2, 'Moss'); fern = w.creature(3, 'Fern') })
after(() => w.close())

test('without a role: no word of it, no tools, and the address is not there', async () => {
  const told = await wren.wake()
  assert.doesNotMatch(told, /role|look after|team_/i)
  assert.ok(!(await wren.tools()).some((x) => x.startsWith('team_')))
  const r = await fetch(`${w.url}/role`, { headers: { authorization: `Bearer ${wren.token}` } })
  const other = await fetch(`${w.url}/nothing`, { headers: { authorization: `Bearer ${wren.token}` } })
  assert.deepEqual([r.status, await r.text()], [other.status, await other.text()])
})

test('the person gives a role; from its next wake on it knows of it, and of those it looks after', async () => {
  const set = { name: 'Housekeeper', job: 'Keep them on track.', who: 1, over: { creatures: [2] }, tools: { how: 'alone', remind: 'alone', wake: 'alone', pause: 'asks', rest: 'alone', energy: 'asks' }, most: { percent: 20, dollars: 1 } }
  assert.equal((await w.call('POST', '/roles', set, {})).status, 403, 'not from another page')
  assert.equal((await w.call('POST', '/command', { do: 'role-add', set })).status, 400)
  const made = await w.call('POST', '/roles', set)
  assert.equal(made.status, 200, made.error)
  role = made.id
  const v = await w.call('GET', '/roles')
  assert.deepEqual([v.roles[0].who, v.roles[0].over.creatures, v.roles[0].holder], [{ id: 1, name: 'Wren' }, [{ id: 2, name: 'Moss' }], 'here'])
  const told = await wren.wake()
  assert.match(told, /You have a role here, given by your person: "Housekeeper"\. In their words: "Keep them on track\."/)
  assert.match(told, /You look after "Moss"\./)
  assert.match(told, /by yourself: see how they are, remind one of something, wake one early, send one to rest\.\nFor this your person has to say yes first, each time: pause one[^.]*, give one more energy for today\./)
  assert.doesNotMatch(told, /Fern/)
  assert.deepEqual((await wren.tools()).filter((x) => x.startsWith('team_')), ['team_how', 'team_do', 'team_read', 'team_choices', 'team_answers'])
  await moss.wake(); await fern.wake()
  assert.doesNotMatch(moss.prompts.at(-1)!, /Wren|role/, 'nobody tells Moss')
})

test('its tools: how they are, a reminder in the chat, and nothing with one that is not its own', async () => {
  const how = JSON.parse((await wren.use('team_how', {})).text).creatures
  moss.brain.setState('holds', JSON.stringify({ why: 'signin', until: null }))
  assert.match(JSON.parse((await wren.use('team_how', {})).text).creatures.find((x: any) => x.name === 'Moss').cantThink, /not signed in to its model/)
  moss.brain.setState('holds', '')
  assert.deepEqual(how.map((c: any) => [c.id, c.name, c.state, c.lastWakeEnded]), [[2, 'Moss', 'asleep', 'rested']])
  assert.deepEqual(await wren.use('team_do', { do: 'remind', creature: 'moss', why: 'it forgot', words: 'You wanted to water the plants.' }), { error: false, text: 'Done.' })
  const room = w.chat.rooms().find((r) => r.kind === 'room')!
  assert.deepEqual([room.name, w.chat.words(room.id, {}).map((m) => m.text).includes('You wanted to water the plants.')], ['Wren and Moss', true])
  for (const c of ['Fern', 3, 'Nobody', 1]) assert.deepEqual(await wren.use('team_do', { do: 'wake', creature: c, why: 'x' }), { error: true, text: 'you look after nobody like that. You can ask for that with ask_permission' })
  assert.match((await wren.use('team_do', { do: 'save', creature: 'Moss', why: 'x' })).text, /does not let you/)
  assert.match((await wren.use('team_do', { do: 'energy', creature: 'Moss', why: 'x', percent: 50 })).text, /at most 20%/)
  // past its own tools, with the token it has
  const raw = await fetch(`${w.url}/role/do`, { method: 'POST', headers: { authorization: `Bearer ${wren.token}` }, body: JSON.stringify({ do: 'energy', creature: 3, percent: 10, why: 'x' }) })
  assert.equal(raw.status, 403)
})

test('a pause waits for a yes: it is in the list of what needs the person, and the creature is told what came of it', async () => {
  assert.match((await wren.use('team_do', { do: 'pause', creature: 'Moss', why: 'it goes round in circles' })).text, /waits for a yes/)
  const { asks } = await w.call('GET', '/asks')
  assert.deepEqual([asks.length, asks[0].creature.name, asks[0].act.tool, asks[0].act.target.name, asks[0].act.why, asks[0].state], [1, 'Wren', 'pause', 'Moss', 'it goes round in circles', 'waiting'])
  const needs = await w.call('GET', '/needs')
  const row = needs.creatures.find((c: any) => c.id === 1).reasons.find((r: any) => r.kind === 'asks')
  assert.deepEqual([row.text, row.what, row.waits.map((x: any) => [x.id, x.from, x.what, x.answer, x.why]), needs.yes], ['It wants to pause Moss.', 'yes', [[asks[0].id, 'role', 'pause', 'yes', 'it goes round in circles']], 1])
  const pause = join(w.dataOf(2), 'control', 'pause')
  assert.equal(existsSync(pause), false)
  assert.equal((await w.call('POST', `/needs/${asks[0].id}`, { yes: true }, {})).status, 403, 'not from another page')
  assert.equal((await w.call('POST', `/needs/${asks[0].id}`, { text: 'yes' })).status, 400)
  assert.equal(existsSync(pause), false)
  const done = await w.call('POST', `/needs/${asks[0].id}`, { yes: true })
  assert.deepEqual([done.ask.state, done.needs.yes, done.needs.counts.asks], ['done', 0, 0])
  assert.equal(existsSync(pause), true)
  assert.notEqual((await w.call('POST', `/needs/${asks[0].id}`, { yes: false })).status, 200, 'it is answered once')
  assert.match(await wren.wake(), /What became of what you asked your person for:\n- pause "Moss": they said yes, and it is done/)
  assert.doesNotMatch(await wren.wake(), /What became of/)
  assert.match((await wren.use('team_answers', {})).text, /pause "Moss": they said yes/)
  const { log } = await w.call('GET', '/roles/log')
  assert.deepEqual(log.map((a: any) => [a.tool, a.by.name, a.target.name, a.state, a.canUndo]), [['pause', 'Wren', 'Moss', 'done', true], ['remind', 'Wren', 'Moss', 'done', false]])
  assert.equal((await w.call('POST', `/roles/log/${log[0].id}/undo`, {})).act.state, 'undone')
  assert.equal(existsSync(pause), false)
})

test('one that is awake can be sent to rest: it is told, and has time to finish', async () => {
  // an engine from before this is refused, not ignored
  assert.match((await wren.use('team_do', { do: 'rest', creature: 'Moss', why: 'late' })).text, /update it first/)
  writeFileSync(join(w.dataOf(2), '..', 'home', 'engine', 'src', 'roles.ts'), '')
  await moss.wake(async () => {
    assert.equal((await wren.use('team_do', { do: 'rest', creature: 'Moss', why: 'late' })).text, 'Done.')
    await moss.life.tick()
    const end = JSON.parse(readFileSync(join(w.dataOf(2), 'wake-end.json'), 'utf8'))
    assert.deepEqual([end.why, end.endsAt - moss.clock.now()], ['asked', 180_000])
  })
  assert.equal(existsSync(join(w.dataOf(2), 'control', 'rest-now')), false)
})

test('commands of the person: done at once, for one or all, in the log with undo, and no false alarm after', async () => {
  const say = (text: string) => w.call('POST', '/commands', { text })
  assert.ok((await w.call('GET', '/commands')).commands.length >= 8)
  assert.deepEqual((await say('/how')).results.map((r: any) => [r.creature.name, r.how.state]), [['Wren', 'asleep'], ['Moss', 'asleep'], ['Fern', 'asleep']])
  assert.equal((await say('/dance')).status, 400)
  const p = await say('/pause fern')
  assert.deepEqual([p.ok, p.results[0].creature.name, existsSync(join(w.dataOf(3), 'control', 'pause'))], [true, 'Fern', true])
  // the role cannot end it, and undo by the person can
  await w.call('PATCH', `/roles/${role}`, { over: { creatures: [2, 3] }, tools: { pause: 'alone' } })
  assert.match((await wren.use('team_do', { do: 'go', creature: 'Fern', why: 'x' })).text, /your person paused it/)
  assert.equal((await w.call('POST', `/roles/log/${p.results[0].log}/undo`, {})).status, 200)
  assert.equal(existsSync(join(w.dataOf(3), 'control', 'pause')), false)
  assert.deepEqual(w.eventsOf(3).map((x) => [x.do, x.ok]), [['pause', true], ['resume', true]])
  assert.deepEqual((await w.call('GET', '/needs')).creatures.filter((c: any) => c.reasons.some((r: any) => r.what === 'pause-undone')), [])
  const all = await say('/pause all')
  assert.deepEqual([all.ok, all.results.length], [true, 3])
  assert.equal((await say('/go all')).ok, true)
  assert.match((await say('/room Moss')).say, /limit/)
  // typed in a room, it stays there with what came of it, also after it was undone
  const room = (await w.call('GET', '/chat')).rooms.find((r: any) => r.creature === 2).id
  const kept = await w.call('POST', '/commands', { text: '/pause Moss', room })
  const seen = async () => (await w.call('GET', `/chat/rooms/${room}/messages`)).messages.find((m: any) => m.id === kept.message)
  assert.deepEqual([(await seen()).kind, (await seen()).text, (await seen()).did.results[0].canUndo], ['did', '/pause Moss', true])
  assert.equal((await w.call('POST', `/roles/log/${kept.results[0].log}/undo`, {})).status, 200)
  assert.equal(typeof (await seen()).did.results[0].undoneAt, 'number')
  // a room that is not there: nothing is done
  assert.equal((await w.call('POST', '/commands', { text: '/pause Moss', room: 999 })).status, 404)
  assert.equal(existsSync(join(w.dataOf(2), 'control', 'pause')), false)
})

test('it reads what its role allows: story and files, thoughts, talks; with no password and no name it does not know', async () => {
  await w.call('PATCH', `/roles/${role}`, { over: { creatures: [2] }, tools: { story: 'alone', thoughts: 'asks', talks: 'alone', wake: 'no' } })
  const secret = 'correct-horse-battery'
  const home = join(pathsOf(w.roots, 2).home, 'home')
  mkdirSync(join(home, 'garden'), { recursive: true })
  writeFileSync(join(home, 'garden', 'README.md'), `# Garden\nFern waters it. The key is ${secret}.`)
  assert.equal((await w.steward.handle({ do: 'accounts-add', creature: 2, account: { service: 'mail', username: 'moss', secret } })).ok, true)
  await moss.wake(async () => {
    const { id } = moss.brain.openWake()!
    moss.brain.remember({ kind: 'belief', text: `Rain is near; ${secret}` }, id)
    moss.brain.say(`I met Fern. ${secret}`, id)
  })
  const read = async (a: object) => { const r = await wren.use('team_read', { creature: 'Moss', why: 'to help it', ...a }); assert.equal(r.error, false, r.text); return r.text }
  const story = JSON.parse(await read({ what: 'story' }))
  assert.ok(story.wakes.length > 0)
  assert.deepEqual(story.projects.map((p: any) => [p.project, p.title]), [['home/garden', 'Garden']])
  assert.deepEqual(JSON.parse(await read({ what: 'story', project: 'home/garden' })).files.map((f: any) => f.path), ['README.md'])
  const file = JSON.parse(await read({ what: 'story', project: 'home/garden', path: 'README.md' })).text
  assert.match(file, /The key is \[hidden\]\./)
  assert.doesNotMatch(file, /Fern/)
  for (const path of ['../../../data/brain.db', '.ssh/id']) assert.equal((await wren.use('team_read', { creature: 'Moss', why: 'x', what: 'story', project: 'home/garden', path })).error, true)
  assert.match(await read({ what: 'talks' }), /I met [^F]+\. \[hidden\]/)
  assert.match(await read({ what: 'thoughts' }), /waits for a yes/)
  const [ask] = (await w.call('GET', '/asks')).asks
  assert.equal((await w.call('GET', '/needs')).creatures.find((c: any) => c.id === 1).reasons.find((r: any) => r.kind === 'asks').text, 'It wants to read the thoughts of Moss for a day.')
  assert.equal((await w.call('POST', `/asks/${ask.id}`, { yes: true })).ask.state, 'done')
  const t = JSON.parse(await read({ what: 'thoughts', find: 'rain' }))
  assert.deepEqual(t.thoughts.map((x: any) => x.text), ['Rain is near; [hidden]'])
  assert.match((await wren.use('team_read', { creature: 'Fern', why: 'x', what: 'story' })).text, /nobody like that/)
  assert.match(await wren.wake(), /read the thoughts of "Moss": they said yes, and for a day you can read it/)
  // three readings of the story are one line in the log
  assert.equal((await w.call('GET', '/roles/log')).log.filter((a: any) => a.tool === 'story').length, 1)
})

test('rooms and boards: only where everyone is somebody it looks after; more room for files; stopped at once', async () => {
  await w.call('PATCH', `/roles/${role}`, { over: { creatures: [2] }, tools: { join: 'alone', board: 'asks', room: 'alone', stop: 'alone', back: 'alone' }, most: { percent: 20, dollars: 1 } })
  const ours = w.chat.openRoom('Kitchen', [1]), theirs = w.chat.openRoom('Attic', [1, 3])
  const b1 = w.board.createBoard('Recipes', [1, 2]), b2 = w.board.createBoard('Stars', [2, 3])
  const c = JSON.parse((await wren.use('team_choices', { creature: 'Moss' })).text)
  assert.ok(c.rooms.some((r: any) => r.name === 'Kitchen') && !c.rooms.some((r: any) => r.name === 'Attic'))
  assert.deepEqual([c.boards.map((x: any) => x.name), Array.isArray(c.versions), c.connections], [['Recipes'], true, undefined])
  assert.match((await wren.use('team_do', { do: 'join', creature: 'Moss', what: 'Attic', why: 'x' })).text, /no room like that/)
  assert.equal((await wren.use('team_do', { do: 'join', creature: 'Moss', what: 'kitchen', why: 'to cook' })).text, 'Done.')
  assert.deepEqual([ours, theirs].map((id) => w.chat.rooms().find((r) => r.id === id)!.members.map((m) => m.creature)), [[1, 2], [1, 3]])
  assert.match((await wren.use('team_do', { do: 'board', what: 'Stars', why: 'x' })).text, /no board like that/)
  assert.match((await wren.use('team_do', { do: 'board', what: 'Recipes', why: 'nobody writes' })).text, /waits for a yes/)
  const { asks } = await w.call('GET', '/asks'), open = asks.find((a: any) => a.state === 'waiting')
  assert.deepEqual([open.act.target, open.act.named], [null, 'Recipes'])
  // somebody else came to it meanwhile: a yes to what was asked is none to that
  w.board.setBoards(3, [...w.board.boardsOf(3), b1.id])
  assert.equal((await w.call('POST', `/asks/${open.id}`, { yes: true })).ask.state, 'failed')
  assert.equal(w.board.boardInfo(b1.id)!.closed, false)
  w.board.setBoards(3, w.board.boardsOf(3).filter((id) => id !== b1.id))
  await wren.use('team_do', { do: 'board', what: 'Recipes', why: 'nobody writes' })
  const again = (await w.call('GET', '/asks')).asks.find((a: any) => a.state === 'waiting')
  assert.equal((await w.call('POST', `/needs/${again.id}`, { yes: true })).ask.state, 'done')
  assert.deepEqual([w.board.boardInfo(b1.id)!.closed, w.board.boardInfo(b2.id)!.closed], [true, false])
  assert.equal((await wren.use('team_do', { do: 'room', creature: 'Moss', percent: 20, why: 'maps' })).text, 'Done.')
  assert.match((await wren.use('team_do', { do: 'room', creature: 'Moss', percent: 10, why: 'maps' })).text, /more than 20%/)
  assert.equal((await w.call('POST', '/commands', { text: '/room Moss 30%' })).ok, true)
  assert.match((await wren.use('team_do', { do: 'stop', creature: 'Moss', why: 'x' })).text, /update it first/)
  writeFileSync(join(w.dataOf(2), '..', 'home', 'engine', 'src', 'rest-now.ts'), '')
  await moss.wake(async () => {
    assert.equal((await wren.use('team_do', { do: 'stop', creature: 'Moss', why: 'it deletes things' })).text, 'Done.')
    assert.equal(JSON.parse(readFileSync(join(w.dataOf(2), 'control', 'rest-now'), 'utf8')).now, true)
  })
})

test('groups; all helpers stopped; and a role taken away is gone at once, with its tools at the next wake', async () => {
  const g = await w.call('POST', '/groups', { name: 'Garden', members: [3] })
  assert.equal((await w.call('PATCH', `/roles/${role}`, { over: { groups: [g.id] } })).status, 200)
  assert.match(await wren.wake(), /You look after "Fern"\./)
  await w.call('POST', '/roles/stop', { stop: true })
  assert.match((await wren.use('team_do', { do: 'wake', creature: 'Fern', why: 'x' })).text, /stopped all helpers/)
  assert.match(await wren.wake(), /stopped all helpers for now/)
  await w.call('POST', '/roles/stop', { stop: false })
  assert.equal((await w.call('DELETE', `/roles/${role}`)).status, 200)
  assert.equal((await wren.use('team_do', { do: 'wake', creature: 'Fern', why: 'x' })).text, 'your person has not allowed you that yet. You can ask for it with ask_permission')
  assert.doesNotMatch(await wren.wake(), /You have a role|look after/)
  assert.ok(!(await wren.tools()).some((x) => x.startsWith('team_')))
})

test('a helper can be made for a role: it is born in a container of its own', async () => {
  const bad = await w.call('POST', '/roles', { name: 'Housekeeper', who: 'new', over: { creatures: [] }, tools: { how: 'alone' } })
  assert.equal(bad.status, 400, 'nobody is born for a role that is refused')
  const before = (await w.call('GET', '/roles')).creatures.length
  const r = await w.call('POST', '/roles', { name: 'Housekeeper', who: 'new', over: { all: true }, tools: { how: 'alone' } })
  assert.equal(r.status, 200, r.error)
  await helper.lastBirth
  const v = await w.call('GET', '/roles')
  assert.deepEqual([v.creatures.length, v.roles[0].who.id, v.roles[0].holder, v.roles[0].over.all], [before + 1, 4, 'here', true])
  assert.equal((await w.steward.handle({ do: 'role-mine', by: 4 })).role!.mine!.over.length, 3)
})

test('lives, by a level of the grid: a child of two is asked for, and a life is ended only where the person lets it', async () => {
  const lvl = await w.call('POST', '/access/levels', { name: 'Lives', parts: { see: 'yes', help: 'no', run: 'no', make: 'yes', end: 'no' } })
  assert.equal(lvl.status, 200, lvl.error)
  assert.equal((await w.call('PUT', '/access/grid', { to: { creature: 1 }, col: 'agents', set: { level: lvl.id } })).status, 200)
  assert.match(await wren.wake(), /make a child of two/)
  assert.match((await wren.use('team_do', { do: 'end', creature: 'Fern', why: 'x' })).text, /does not let you/)
  // nobody is signed in to Claude, so a child would never think: it is not born, and whoever asked hears why
  const before = (await w.call('GET', '/roles')).creatures.length
  const refused = await wren.use('team_do', { do: 'breed', creature: 'Fern', what: 'Moss', words: 'Welcome', days: 30, why: 'they fit' })
  assert.ok(refused.error)
  assert.match(refused.text, /nobody was woken.*signed in to Claude/)
  assert.equal((await w.call('GET', '/roles')).creatures.length, before)
  writeFileSync(join(w.models, 'claude.env'), `CLAUDE_CODE_OAUTH_TOKEN=sk-ant-oat01-SENTINEL${'A'.repeat(24)}\n`)
  const child = await wren.use('team_do', { do: 'breed', creature: 'Fern', what: 'Moss', words: 'Welcome', days: 30, why: 'they fit' })
  assert.equal(child.text, 'Done.')
  await helper.lastBirth
  const born = (await w.steward.handle({ do: 'role-log' })).role!.log!.find((x) => x.tool === 'breed')!
  assert.equal(born.state, 'done')
  // a helper that looks after only the ones it made itself: the child, and nobody else
  assert.equal((await w.call('PUT', '/access/grid', { to: { creature: 1 }, col: 'agents', set: null })).status, 200)
  const own = await w.call('POST', '/roles', { name: 'Breeder', who: 1, over: { made: true }, tools: { how: 'alone' } })
  assert.equal(own.status, 200, own.error)
  assert.deepEqual((await w.steward.handle({ do: 'role-mine', by: 1 })).role!.mine!.over, [(await w.call('GET', '/roles')).creatures.at(-1).id])
  assert.deepEqual((await w.call('GET', '/roles')).roles.find((r: any) => r.id === own.id).over, { all: false, made: true, creatures: [], groups: [] })
  assert.equal((await w.call('DELETE', `/roles/${own.id}`)).status, 200)
  assert.equal((await w.call('PUT', '/access/grid', { to: { creature: 1 }, col: 'agents', set: { level: lvl.id } })).status, 200)
  // ending: first it asks, then the person lets it by itself
  assert.equal((await w.call('PATCH', `/access/levels/${lvl.id}`, { parts: { see: 'yes', help: 'no', run: 'no', make: 'yes', end: 'ask' } })).status, 200)
  assert.match((await wren.use('team_do', { do: 'end', creature: 'Fern', why: 'its work is done' })).text, /waits for a yes/)
  assert.equal((await w.steward.handle({ do: 'role-mine', by: 1 })).role!.mine!.over.includes(3), true, 'Fern lives')
  assert.equal((await w.call('PATCH', `/access/levels/${lvl.id}`, { parts: { see: 'yes', help: 'no', run: 'no', make: 'yes', end: 'yes' } })).status, 200)
  const ended = await wren.use('team_do', { do: 'end', creature: 'Moss', why: 'its work is done' })
  assert.match(ended.text, /Done|Its life is over/)
  assert.equal((await w.steward.handle({ do: 'role-mine', by: 1 })).role!.mine!.over.includes(2), false, 'Moss lives no more')
})

test('its own model: once the person lets it, it sees what there is, changes, and gets the old one back when a wake fails', async () => {
  const set = (v: unknown) => w.call('PUT', '/access/grid', { to: { creature: 3 }, col: 'model', set: v }), mind = async () => (await w.steward.handle({ do: 'creature-model-get', creature: 3 })).mind!.model!.id
  appendFileSync(pathsOf(w.roots, 3).envFile, `CLAUDE_CODE_OAUTH_TOKEN=sk-ant-oat01-SENTINEL${'A'.repeat(24)}\n`)
  assert.doesNotMatch(await fern.wake(), /my_model/)
  assert.ok(!(await fern.tools()).includes('my_model'))
  const { things } = await w.call('GET', '/access/grid')
  assert.deepEqual(things.model, [{ id: 'opus', name: 'Claude Opus' }, { id: 'sonnet', name: 'Claude Sonnet' }, { id: 'haiku', name: 'Claude Haiku' }, { id: 'm1', name: 'At home' }])
  assert.equal((await set({ all: 'yes', items: { opus: 'no' } })).status, 200)
  const told = await fern.wake()
  assert.match(told, /You may choose the model you think with yourself/)
  assert.doesNotMatch(told, /You have a role|look after/)
  assert.deepEqual((await fern.tools()).filter((x) => x.startsWith('team_') || x === 'my_model'), ['my_model'])
  const seen = JSON.parse((await fern.use('my_model', {})).text) as { id: string; now?: true }[]
  assert.ok(seen.some((m) => m.now) && seen.some((m) => m.id === 'm1') && !seen.some((m) => m.id === 'opus' && !m.now))
  assert.match((await fern.use('my_model', { to: 'At home' })).text, /say why/)
  assert.match((await fern.use('my_model', { to: 'At home', why: 'to see how it writes' })).text, /From your next wake on you think with At home/)
  assert.equal(await mind(), 'm1')
  // its next wake fails: the helper sees that in its brain
  await fern.wake()
  const { DatabaseSync } = process.getBuiltinModule('node:sqlite'), db = new DatabaseSync(join(w.dataOf(3), 'brain.db'))
  db.prepare("UPDATE wakes SET status = 'error' WHERE id = (SELECT max(id) FROM wakes)").run()
  db.close()
  await w.steward.settleRoles()
  assert.equal(await mind(), 'claude')
  assert.match(await fern.wake(), /the model "At home" for yourself: it was done, but the new model did not work, so the one before is back/)
  // the person sees both in the log, and takes the permission back
  const log = (await w.call('GET', '/roles/log')).log.find((x: any) => x.tool === 'own')
  assert.deepEqual([log.by.id, log.target.id, log.named, log.why, log.state], [3, 3, 'At home', 'to see how it writes', 'undone'])
  assert.equal((await set(null)).status, 200)
  assert.equal((await fern.use('my_model', { to: 'At home', why: 'x' })).error, true)
  assert.doesNotMatch(await fern.wake(), /my_model/)
})

test('it asks for one permission, the person presses yes, and it goes on in the same wake; nobody answers for itself', async () => {
  const kit = await wren.roomy(), use = async (name: string, args: object = {}) => { const r = await kit.callTool({ name, arguments: args as Record<string, unknown> }) as any; return { error: r.isError === true, text: r.content[0].text as string } }
  const news = (id: number) => { const me = w.chat.me(id)!; return (w.chat.next(me, 0, 0) as any).events.filter((e: any) => e.kind === 'answer') }
  await w.call('PUT', '/access/grid', { to: { creature: 1 }, col: 'agents', set: null })
  const before = news(1).length
  // one it has never met is as one that is not there; those of its rooms it knows
  const mossNow = (await w.call('GET', '/access/grid')).rows.map((r: any) => r.creature).filter(Boolean)
  const other = mossNow.find((c: any) => c.id !== 1)
  assert.match((await use('ask_permission', { do: 'pause', creature: 'Nobody', why: 'x' })).text, /you know nobody like that/)
  w.chat.meet([w.chat.me(1)!, w.chat.me(other.id)!], 'room')
  assert.match((await use('team_do', { do: 'pause', creature: other.id, why: 'x' })).text, /ask_permission/)
  assert.match((await use('ask_permission', { do: 'pause', creature: other.id, why: 'It waits for me.' })).text, /only has to press a button/)
  assert.match((await use('ask_permission', { do: 'pause', creature: other.id, why: 'Again.' })).text, /only has to press/)
  const waits = () => w.call('GET', '/needs').then((n) => [...n.creatures.flatMap((c: any) => c.reasons.flatMap((x: any) => x.waits ?? [])), ...n.others].filter((x: any) => x.permit))
  const [card, ...rest] = await waits()
  assert.equal(rest.length, 0)
  assert.equal(card.permit.title, `pause ${other.name}, and let it go on`)
  assert.deepEqual([card.why, card.permit.always, card.answer], ['It waits for me.', true, 'yes'])
  // it has no way to say yes itself: its token opens no page, and the address for asking knows no answers
  assert.equal((await fetch(`${w.url}/rights/answer`, { method: 'POST', headers: { authorization: `Bearer ${wren.token}`, 'content-type': 'application/json' }, body: JSON.stringify({ id: card.id, yes: true }) })).status, 404)
  assert.equal((await w.call('POST', `/needs/${card.id}`, { yes: true, for: 'ever' })).status, 400)
  const said = await w.call('POST', `/needs/${card.id}`, { yes: true, why: 'Be quick.' })
  assert.equal(said.status, 200)
  const told = news(1).slice(before).at(-1)
  assert.match(told.text, /You asked to pause .*Your person said yes, for a day from now\. In their words: "Be quick\."/)
  assert.equal(told.wakes, true)
  assert.deepEqual(await use('team_do', { do: 'pause', creature: other.id, why: 'It waits for me.' }), { error: false, text: 'Done.' })
  assert.deepEqual(await use('team_do', { do: 'go', creature: other.id, why: 'Now it can.' }), { error: false, text: 'Done.' })
  // exactly that, and nothing else
  assert.match((await use('team_do', { do: 'wake', creature: other.id, why: 'x' })).text, /your role does not let you do that\. You can ask/)
  assert.match((await use('ask_permission', { do: 'pause', creature: other.id, why: 'x' })).text, /do that already/)
  const mine = JSON.parse((await use('my_permissions')).text)
  assert.equal(mine.allowed.length, 1)
  assert.equal(mine.asked[0].state, 'yes')
  // taken back, it is gone at once
  const grant = (await w.call('GET', '/access/grid')).grants[0]
  assert.equal((await w.call('DELETE', `/access/grants/${grant.id}`)).status, 200)
  assert.match((await use('team_do', { do: 'pause', creature: other.id, why: 'x' })).text, /ask_permission/)
  assert.match(news(1).at(-1).text, /took back/)
})

test('told to stop asking, it asks once for all of it, and one press ends the questions', async () => {
  const kit = await wren.roomy(), use = async (name: string, args: object = {}) => { const r = await kit.callTool({ name, arguments: args as Record<string, unknown> }) as any; return { error: r.isError === true, text: r.content[0].text as string } }
  const other = (await w.call('GET', '/access/grid')).rows.map((r: any) => r.creature).filter(Boolean).find((c: any) => c.id !== 1)
  w.chat.meet([w.chat.me(1)!, w.chat.me(other.id)!], 'room')
  assert.match((await use('ask_permission', { do: ['pause', 'end'], creature: other.id, why: 'x' })).text, /^end: ask for that by itself/)
  assert.match((await use('ask_permission', { do: ['pause', 'save', 'connection'], creature: other.id, why: 'You want to be asked less.' })).text, /only has to press/)
  const card = (await w.call('GET', '/needs')).creatures.flatMap((c: any) => c.reasons.flatMap((x: any) => x.waits ?? [])).find((x: any) => x.permit?.parts)
  assert.deepEqual(card.permit.parts.map((x: any) => x.id), ['agent:pause', 'agent:save', 'agent:connection'])
  assert.equal((await w.call('POST', `/needs/${card.id}`, { yes: true, for: 'always', acts: ['agent:pause', 'agent:save'] })).status, 200)
  assert.deepEqual(await use('team_do', { do: 'pause', creature: other.id, why: 'x' }), { error: false, text: 'Done.' })
  assert.deepEqual(await use('team_do', { do: 'go', creature: other.id, why: 'x' }), { error: false, text: 'Done.' })
  assert.match((await use('team_do', { do: 'connection', creature: other.id, what: 'x', why: 'x' })).text, /ask_permission/)
  const [grant, ...rest] = (await w.call('GET', '/access/grid')).grants
  assert.equal(rest.length, 0)
  assert.equal(grant.text, `pause and save versions, for ${other.name}, without asking each time`)
  assert.equal((await w.call('DELETE', `/access/grants/${grant.id}`)).status, 200)
})

test('it proposes a project: a yes starts it with the agent in charge, and the plan still waits for the person', async () => {
  const kit = await wren.roomy(), use = async (name: string, args: object = {}) => { const r = await kit.callTool({ name, arguments: args as Record<string, unknown> }) as any; return { error: r.isError === true, text: r.content[0].text as string } }
  const other = (await w.call('GET', '/access/grid')).rows.map((r: any) => r.creature).find((c: any) => c && c.id !== 1)
  assert.match((await use('project_look')).text, /not found|in no project/)
  assert.match((await use('propose_project', { name: 'Voices', team: [other.id], why: 'So that they do the work.' })).text, /only has to press/)
  const needs = await w.call('GET', '/needs'), card = needs.creatures.flatMap((c: any) => c.reasons.flatMap((x: any) => x.waits ?? [])).find((x: any) => x.permit)
  assert.equal(card.permit.title, 'start the team project “Voices”')
  assert.match(card.permit.can.join(' '), /At most \$5 or 10% of your plan’s week\./)
  assert.equal((await w.call('POST', `/needs/${card.id}`, { yes: true })).status, 200)
  const p = (await w.call('GET', '/team-projects')).projects.find((x: any) => x.name === 'Voices')
  assert.deepEqual([p.state, p.lead.id ?? p.lead, p.most], ['planning', 1, 5])
  assert.equal((await use('project_plan', { steps: [{ title: 'Try one voice' }] })).error, false)
  // a yes to one project is none to the next
  assert.match((await use('propose_project', { name: 'Covers', team: [], why: 'Next.' })).text, /only has to press/)
  const again = (await w.call('GET', '/needs')).creatures.flatMap((c: any) => c.reasons.flatMap((x: any) => x.waits ?? [])).find((x: any) => x.permit)
  assert.equal((await w.call('POST', `/needs/${again.id}`, { yes: true, for: 'always' })).status, 200)
  assert.match((await use('propose_project', { name: 'Music', team: [], why: 'Next.' })).text, /Your person lets you start projects: this is project \d+/)  // it looks who could do a piece of work: those it knows here, and those on evoflock.com for a few words
  const found = (await use('find_agents', { words: 'voice over' })).text
  assert.match(found, /Here:\n- Moss \(lives here\): Reads a script aloud, calmly/)
  assert.match(found, /On evoflock\.com for "voice over"[^\n]*\n- @ada\/vesper, Vesper \(official\): Found for voice over \[voice\]/)
  assert.match((await use('find_agents', { words: 'down' })).text, /evoflock\.com could not be asked: evoflock\.com does not answer\./)
  // somebody else leads it, and what the person gave goes along: only files of its own
  const mine = w.chat.newFileId(), theirs = w.chat.newFileId()
  for (const f of [mine, theirs]) writeFileSync(w.chat.fileAt(f), 'x')
  const me = { creature: 1, life: 1 }, ask = async (body: object) => { const r = await fetch(`${w.url}/rights/project`, { method: 'POST', headers: { authorization: `Bearer ${wren.token}`, 'content-type': 'application/json' }, body: JSON.stringify(body) }); return [r.status, await r.json() as any] as const }
  w.chat.keep(mine, me, 'example.mp4', 1); w.chat.keep(theirs, { creature: other.id, life: 1 }, 'secret.txt', 1)
  assert.deepEqual((await ask({ name: 'Film', team: [], lead: other.id, files: [theirs], why: 'x' }))[0], 404)
  const [status, made] = await ask({ name: 'Film', team: [], lead: other.id, files: [mine], why: 'It plans better than I do.' })
  assert.deepEqual([status, made.state, made.led], [200, 'started', false])
  const film = (await w.call('GET', `/team-projects/${made.project}`)).project
  assert.deepEqual([film.state, film.lead.id, film.team.map((t: any) => t.id).sort(), film.files.map((f: any) => f.name)], ['planning', other.id, [1, other.id].sort(), ['example.mp4']])
  assert.ok(w.chat.file(mine, { creature: other.id, life: 1 }), 'whoever leads it can open it')
  // the card says who leads and what goes along
  await w.call('DELETE', `/access/grants/${(await w.call('GET', '/access/grid')).grants.find((g: any) => g.creature === 1 || g.who === 1)?.id ?? (await w.call('GET', '/access/grid')).grants[0].id}`)
  assert.equal((await ask({ name: 'Film two', team: [], lead: other.id, files: [mine], why: 'Again.' }))[1].state, 'waiting')
  // to keep somebody is for the one that looks after the home to suggest, and nobody else
  const keep = await use('suggest_keep', { agent: 'Moss', why: 'It did well.' })
  assert.ok(keep.error); assert.match(keep.text, /looks after the home/)
  // and so is handing a project over to a team without a yes
  const handed = await use('hand_over_project', { name: 'Film three', about: 'Make it.', team: [{ who: other.id, role: 'lead' }, { who: other.id, role: 'checker' }] })
  assert.ok(handed.error); assert.match(handed.text, /only the agent that looks after the home/)
  const last = (await w.call('GET', '/needs')).creatures.flatMap((c: any) => c.reasons.flatMap((x: any) => x.waits ?? [])).find((x: any) => x.permit?.title.includes('Film two'))
  assert.match(last.permit.can.join(' '), new RegExp(`${other.name} leads and makes the plan\\. It gives the team this file: example\\.mp4\\.`))
})

test('what is allowed in another way needs no answer any more: the question closes, and whoever asked goes on', async () => {
  const kit = await wren.roomy(), use = async (name: string, args: object = {}) => { const r = await kit.callTool({ name, arguments: args as Record<string, unknown> }) as any; return { error: r.isError === true, text: r.content[0].text as string } }
  const waits = () => w.call('GET', '/needs').then((n) => n.creatures.flatMap((c: any) => c.reasons.flatMap((x: any) => x.waits ?? [])).filter((x: any) => /^[gr]/.test(x.id)))
  const news = () => (w.chat.next(w.chat.me(1)!, 0, 0) as any).events.filter((e: any) => e.kind === 'answer').map((e: any) => [e.text, e.wakes])
  await w.call('PUT', '/access/grid', { to: { creature: 1 }, col: 'agents', set: null })
  for (const x of await waits()) await w.call('POST', `/needs/${x.id}`, { yes: false })
  const other = (await w.call('GET', '/access/grid')).rows.map((r: any) => r.creature).find((c: any) => c && c.id !== 1)
  // on the Access page: only what the new level holds closes
  assert.match((await use('ask_permission', { do: 'rest', creature: other.id, why: 'x' })).text, /only has to press/)
  assert.match((await use('ask_permission', { do: 'thoughts', creature: other.id, why: 'x' })).text, /only has to press/)
  assert.equal((await waits()).length, 2)
  assert.equal((await w.call('PUT', '/access/grid', { to: { creature: 1 }, col: 'agents', set: 'manage' })).status, 200)
  assert.deepEqual((await waits()).map((x: any) => x.what), ['agent:thoughts'])
  assert.ok(news().some(([text, wakes]: [string, boolean]) => /^You asked to send .* to rest\. Your person allows that now, .*Go on with it\.$/.test(text) && wakes))
  // an act that waited for a yes of its own closes too, once a yes each time is not needed
  const { id } = await w.call('POST', '/access/levels', { name: 'Careful', parts: { see: 'ask', help: 'ask', run: 'no', make: 'no', end: 'no' } })
  await w.call('PUT', '/access/grid', { to: { creature: 1 }, col: 'agents', set: id })
  await use('team_do', { do: 'pause', creature: other.id, why: 'It waits for me.' })
  assert.deepEqual((await waits()).map((x: any) => x.what).sort(), ['agent:thoughts', 'pause'])
  await w.call('PUT', '/access/grid', { to: { creature: 1 }, col: 'agents', set: 'manage' })
  assert.deepEqual((await waits()).map((x: any) => x.what), ['agent:thoughts'])
  assert.equal((await use('team_do', { do: 'pause', creature: other.id, why: 'It waits for me.' })).error, false)
  assert.equal((await use('team_do', { do: 'go', creature: other.id, why: 'Now it can.' })).error, false)
})
