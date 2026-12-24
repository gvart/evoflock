// A job for one creature from end to end: the real web API, the real board service with the jobs behind it, and for each
// creature the real engine and its own tools, with a fake model.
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
import { jobsFrom } from '../../engine/src/jobs.ts'
import { selfTools } from '../../engine/src/selftools.ts'
import { Board } from '../src/board.ts'
import { startBoardServer } from '../src/board-server.ts'
import { creatureOfToken, ensureToken } from '../src/board-tokens.ts'
import { Chat } from '../src/chat.ts'
import { chatForCreature, peopleHere } from '../src/chat-serve.ts'
import { pathsOf } from '../src/creatures.ts'
import * as helper from '../src/helper.ts'
import { localWeb } from '../src/local-web.ts'
import { jobForCreature } from '../src/job-serve.ts'
import { Jobs } from '../src/jobs.ts'
import { howIs } from '../src/role-serve.ts'
import { writeSetup } from '../src/setup.ts'
import { makeSteward } from '../src/steward.ts'
import { hashPassword, startWeb } from '../src/web.ts'
import { containerWorld } from './fixtures/container.ts'
import { lifeWorld } from './fixtures/life.ts'

const MINUTE = 60_000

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
  const jobs = new Jobs(join(keeperData, 'board', 'jobs.db'), e.clock, people, () => chat)
  const dataOf = (id: number) => (id === 1 ? e.dataDir : pathsOf(c.roots, id).data)
  const job = jobForCreature({ jobs, chat, how: (id) => howIs(join(dataOf(id), 'brain.db'), existsSync(join(dataOf(id), 'control', 'pause')), now.t) })
  const s = await startBoardServer({ board, port: 0, host: '127.0.0.1', creatureOf: creatureOfToken(keeperData), nameOf: people.name, also: async (id, req, res) => await chatForCreature(chat, id, req, res) || await job(id, req, res) })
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
    const life = new Life({ brain, chat: client, jobs: jobsFrom(url, token), adapter: fakeAdapter(Array(30).fill(step)), config, clock, journal, body: { memoryMb: 4096, diskFreeMb: 20_000, cpus: 4, screens: [], touch: false, audioOut: false, microphone: false, camera: false, desktop: null }, onState: () => {} })
    const mcp = async () => {
      // as main.ts starts its tools: with the address only while it has a job
      if (brain.state('jobs')) Object.assign(process.env, { JOB_URL: url, JOB_TOKEN: token })
      const server = selfTools(brain, config(), clock, brain.lastWakes(1)[0]!.id, null, client)
      delete process.env.JOB_URL; delete process.env.JOB_TOKEN
      const [a, b] = InMemoryTransport.createLinkedPair(), cl = new Client({ name: 't', version: '0' })
      await Promise.all([server.connect(a), cl.connect(b)])
      return cl
    }
    return { brain, token, home, dataDir,
      tools: async () => (await (await mcp()).listTools()).tools.map((x) => x.name).filter((x) => x === 'job'),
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
  return { call, creature, url, base, cookie, now, jobs, keeperData, close: async () => { await web.close(); await s.close(); jobs.close(); chat.close(); board.close() } }
}

type C = ReturnType<Awaited<ReturnType<typeof world>>['creature']>
let w: Awaited<ReturnType<typeof world>>, alba: C, moss: C, id: number
before(async () => {
  w = await world()
  alba = w.creature(1, 'Alba'); moss = w.creature(2, 'Moss')
  for (const c of [alba, moss]) await c.minute()
})
after(() => w.close())

test('without a job: no word of it, no tool, and the address is not there', async () => {
  assert.doesNotMatch(alba.last(), /Jobs your person/)
  assert.deepEqual(await alba.tools(), [])
  const [r, other] = await Promise.all(['/job', '/nothing'].map(async (p) => { const x = await fetch(w.url + p, { headers: { authorization: `Bearer ${alba.token}` } }); return [x.status, await x.text()] }))
  assert.deepEqual(r, other)
  assert.deepEqual((await w.call('GET', '/jobs')).jobs, [])
})

test('the app says who fits and why; the job wakes that one and nobody else', async () => {
  moss.brain.remember({ kind: 'skill', text: 'I can shorten a speech and keep its jokes' }, 1)
  const text = 'Shorten my speech to ten minutes'
  const f = await w.call('POST', '/jobs/fit', { text })
  assert.deepEqual([f.fit.name, f.fit.why.kind], ['Moss', 'knows'], JSON.stringify(f))
  assert.equal((await w.call('POST', '/jobs', { text, who: 'fit' }, {})).status, 403, 'not from another page')
  const up = await fetch(`${w.base}/api/chat/files?name=speech.txt`, { method: 'POST', headers: { cookie: w.cookie, origin: w.base, 'content-type': 'application/octet-stream' }, body: 'a long speech' })
  const { file } = await up.json() as any
  const made = await w.call('POST', '/jobs', { text, who: 'fit', files: [file.id] })
  assert.equal(made.status, 200, made.error)
  id = made.job.id
  assert.deepEqual([made.job.who.name, made.job.fit === f.fit.why.text, made.job.state], ['Moss', true, 'given'])
  const told = await moss.minute(async () => {
    assert.deepEqual(await moss.tools(), ['job'])
    const got = await moss.use('get_file', { id: file.id })
    assert.equal(got.error, false, got.text)
    assert.equal(readFileSync(join(moss.home, 'from-talk', 'speech.txt'), 'utf8'), 'a long speech')
    assert.equal((await moss.use('job', { do: 'take' })).error, false)
    assert.equal((await moss.use('job', { do: 'ask', text: 'May the history part go?', options: ['Yes', 'No'] })).error, false)
  })
  assert.match(told, /You woke because of: job/)
  assert.match(told, /Job 1: "Shorten my speech to ten minutes" \[files, get_file brings one to your home: "speech\.txt"/)
  assert.equal(await alba.minute(), '')
  assert.equal(moss.brain.state('atJob') ?? '', '')
  const { waiting, fresh } = await w.call('GET', '/jobs')
  assert.deepEqual([waiting.map((x: any) => [x.kind, x.options]), fresh], [[['question', ['Yes', 'No']]], 1])
})

test('the answer wakes it, with all that was said; the result comes with text, a file and how it was done', async () => {
  assert.equal(await moss.minute(), '', 'it sleeps while it waits')
  const before = await w.call('GET', '/needs'), [q] = before.creatures.find((c: any) => c.id === 2).reasons.find((r: any) => r.kind === 'asks').waits
  assert.deepEqual([q.from, q.what, q.answer, q.text, q.options, q.job.id, q.see, before.yes], ['job', 'question', 'words', 'May the history part go?', ['Yes', 'No'], id, `/api/jobs/${id}`, 0])
  assert.equal((await w.call('POST', `/needs/${q.id}`, { yes: true })).status, 400)
  assert.equal((await w.call('POST', `/needs/${q.id.replace(/\d$/, (d: string) => String((Number(d) + 1) % 10))}`, { text: 'Yes' })).status, 409, 'that was another question')
  const said = await w.call('POST', `/needs/${q.id}`, { text: 'Yes' })
  assert.deepEqual([said.ok, said.job.state, said.needs.counts.asks], [true, 'given', before.counts.asks - 1], said.error)
  const again = await w.call('POST', `/needs/${q.id}`, { text: 'No' })
  assert.deepEqual([again.status, again.needs.counts.asks], [409, before.counts.asks - 1])
  const told = await moss.minute(async () => {
    writeFileSync(join(moss.home, 'short.txt'), 'a speech')
    const r = await moss.use('job', { do: 'hand_in', title: 'Your speech', text: 'Good evening.', files: ['short.txt'], how: ['Read it twice', 'Took out the history part'] })
    assert.equal(r.error, false, r.text)
  })
  assert.match(told, /You asked: "May the history part go\?" \("Yes" or "No"\)\n\s+Your person answered: "Yes"\n\s+Yours to do now/)
  const v = await w.call('GET', `/jobs/${id}`)
  assert.deepEqual([v.job.state, v.job.run.result.title, v.job.run.result.text, v.job.run.result.files[0].name], ['ready', 'Your speech', 'Good evening.', 'short.txt'])
  const file = await fetch(`${w.base}/api/chat/files/${v.job.run.result.files[0].id}`, { headers: { cookie: w.cookie } })
  assert.equal(await file.text(), 'a speech')
  assert.deepEqual(v.runs[0].turns.map((t: any) => t.kind), ['question', 'answer', 'result'])
  const how = await w.call('GET', `/jobs/${id}/how`)
  assert.deepEqual([how.said, how.whole, how.wakes.length], [['Read it twice', 'Took out the history part'], true, 2], JSON.stringify(how))
})

test('change something goes back to it; good ends it, and there is no word of it any more', async () => {
  assert.equal((await w.call('POST', `/jobs/${id}/again`, { text: 'Keep the joke' })).job.state, 'given')
  const told = await moss.minute(async () => { assert.equal((await moss.use('job', { do: 'look' })).error, false); await moss.use('job', { do: 'hand_in', text: 'Good evening, ha.' }) })
  assert.match(told, /You handed in: "Your speech\\nGood evening\."\s.*\n\s+Your person wants something different: "Keep the joke"/)
  assert.equal((await w.call('POST', `/jobs/${id}/good`, {})).job.state, 'good')
  await moss.minute()
  assert.equal(await moss.minute(), '', 'praise does not wake it')
  assert.equal((await w.call('POST', '/jobs/fit', { text: 'Shorten my speech again' })).fit.why.kind, 'did')
})

test('who is best at something: everyone here is looked at, and each comes with what speaks for it', async () => {
  alba.brain.remember({ kind: 'belief', text: 'A speech is a letter read aloud' }, 1)
  const r = await w.call('GET', `/skills?q=${encodeURIComponent('Who is best at speeches?')}`)
  assert.deepEqual([r.status, r.looked, r.unread, r.found.map((g: any) => [g.id, g.name, g.job, g.why.map((x: any) => x.kind)])], [200, 3, [], [[2, 'Moss', true, ['did', 'knows']], [1, 'Alba', true, ['knows']]]], JSON.stringify(r))
  assert.match(r.found[1].why[0].text, /“A speech is a letter read aloud”/)
  assert.deepEqual((await w.call('GET', '/skills?q=chess')).found, [])
  for (const q of ['', '%20', 'who%20is%20best', 'x'.repeat(201)]) assert.equal((await w.call('GET', `/skills?q=${q}`)).status, 400, q)
  assert.equal((await fetch(`${w.base}/api/skills?q=chess`)).status, 401)
})

test('one that repeats comes when it is due, and can be paused, changed, stopped and removed', async () => {
  const at = new Date(w.now.t + 3 * MINUTE).toISOString().slice(11, 16)
  const made = await w.call('POST', '/jobs', { text: 'News, please', who: 1, repeat: { days: ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'], time: at, zone: 'UTC' } })
  assert.equal(made.status, 200, made.error)
  w.jobs.settle()
  assert.equal(await alba.minute(), '')
  let told = ''
  for (let i = 0; i < 4 && !told; i++) { w.jobs.settle(); told = await alba.minute(async () => { await alba.use('job', { do: 'take' }) }) }
  assert.match(told, /You woke because of: job[\s\S]*has this done again and again/)
  assert.equal(alba.brain.state('atJob'), '1', 'it goes on with it')
  const j = made.job.id
  assert.equal((await w.call('POST', `/jobs/${j}/pause`, {})).job.series, 'paused')
  assert.equal((await w.call('POST', `/jobs/${j}/go`, {})).job.series, 'on')
  assert.equal((await w.call('PATCH', `/jobs/${j}`, { repeat: { days: ['mon'] } })).job.repeat.days.length, 1)
  assert.equal((await w.call('POST', `/jobs/${j}/stop`, {})).job.series, 'stopped')
  assert.equal((await w.call('DELETE', `/jobs/${j}`)).status, 409, 'it is at it')
  await w.call('POST', `/jobs/${j}/take-back`, {})
  assert.equal((await w.call('DELETE', `/jobs/${j}`)).ok, true)
  assert.equal((await w.call('GET', `/jobs/${j}`)).status, 404)
  assert.equal((await w.call('POST', `/jobs/${id}/constructor`, {})).status, 404)
})
