// One video through a whole team, from a sentence in Talk to the planned post and the first look at its numbers. All of it is
// the real thing but the models and YouTube: web API, steward, relay, board service, and each agent's own engine and tools.
import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readdirSync, readFileSync, utimesSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { Client } from '../../engine/node_modules/@modelcontextprotocol/sdk/dist/esm/client/index.js'
import { InMemoryTransport } from '../../engine/node_modules/@modelcontextprotocol/sdk/dist/esm/inMemory.js'
import { fakeAdapter } from '../../engine/src/adapter/fake.ts'
import { hasFfmpeg } from '../../engine/src/hardware.ts'
import { Brain } from '../../engine/src/brain.ts'
import { callsFrom } from '../../engine/src/calls.ts'
import { chatFrom, Rooms } from '../../engine/src/chat.ts'
import { fakeClock } from '../../engine/src/clock.ts'
import { loadConfig } from '../../engine/src/config.ts'
import { openBrainDb } from '../../engine/src/db.ts'
import { jobsFrom } from '../../engine/src/jobs.ts'
import { openJournal } from '../../engine/src/journal.ts'
import { Life } from '../../engine/src/life.ts'
import { projectsFrom } from '../../engine/src/projects.ts'
import { selfTools } from '../../engine/src/selftools.ts'
import { Board } from '../src/board.ts'
import { startBoardServer } from '../src/board-server.ts'
import { creatureOfToken, ensureToken } from '../src/board-tokens.ts'
import { Chat } from '../src/chat.ts'
import { chatForCreature, peopleHere } from '../src/chat-serve.ts'
import { addCreature, pathsOf } from '../src/creatures.ts'
import { jobForCreature } from '../src/job-serve.ts'
import { Jobs } from '../src/jobs.ts'
import { localWeb } from '../src/local-web.ts'
import { keepOnTask } from '../src/on-task.ts'
import { callForSteps, lookAfter, projectForCreature } from '../src/project-serve.ts'
import { Projects } from '../src/projects.ts'
import { rightsForCreature } from '../src/rights-serve.ts'
import { howIs } from '../src/role-serve.ts'
import { hashPassword, startWeb } from '../src/web.ts'
import { T } from './fixtures/life.ts'
import { tube } from './fixtures/youtube.ts'

const MINUTE = 60_000, DAY = 24 * 60 * MINUTE

/** Pia talks with the person, Lena leads and has the channel, Vox speaks and Cut edits: both come only for a task. */
async function world(t: TestContext) {
  const now = { t: T }
  const x = await tube(t, 'ask', { clock: { now: () => now.t, mono: () => performance.now() } })
  const signed = await (await x.sign()).end()
  assert.equal(signed.ok, true, signed.error)
  const { m } = x.w, { roots } = m, { keeperData } = roots, { e } = m
  m.l.now.t = T
  const tick = (ms: number) => { now.t += ms; m.l.now.t = now.t }
  for (const _ of [4, 5]) addCreature(keeperData, 1)
  const dataOf = (id: number) => pathsOf(roots, id).data
  for (const id of [2, 3, 4, 5]) {
    const p = pathsOf(roots, id)
    for (const d of [p.home, p.data, p.keeper]) mkdirSync(d, { recursive: true })
    writeFileSync(join(p.keeper, 'lives.json'), JSON.stringify([{ lifeId: 1, name: null, bornAt: T, lifespanDays: null, diesAt: null, mode: 'with', diedAt: null, lastWords: null, archivePath: null }]))
    writeFileSync(join(p.data, 'life.json'), JSON.stringify({ lifeId: 1, bornAt: T, lifespanDays: null, diesAt: null, mode: 'with' }))
    mkdirSync(join(p.data, 'control', 'inbox'), { recursive: true })
  }
  for (const id of [4, 5]) keepOnTask(pathsOf(roots, id).keeper, { lifeId: 1, at: T, minutes: 15, was: null, ready: true, gone: true, agents: true })
  const web = await startWeb({ port: 0, host: '127.0.0.1', passwordHash: hashPassword('pw'), clock: e.clock,
    ...localWeb({ keeperData, creatureData: e.dataDir, socketPath: '/nonexistent', creatureUid: e.owner.uid, roots, send: (c, creature) => m.s.handle(creature === undefined ? c : { ...c, creature }) }) })
  const people = peopleHere(roots, e.dataDir, true, e.clock), dir = join(keeperData, 'board')
  const board = new Board(join(dir, 'board.db'), e.clock), chat = new Chat(join(dir, 'chat.db'), e.clock, people)
  const projects = new Projects(join(dir, 'projects.db'), e.clock, people, () => chat), jobs = new Jobs(join(dir, 'jobs.db'), e.clock, people, () => chat)
  const ask = (c: any, creature?: number) => m.s.handle(creature === undefined ? c : { ...c, creature })
  const how = (id: number) => howIs(join(dataOf(id), 'brain.db'), false, now.t)
  const routes = [(id: number, a: any, b: any) => chatForCreature(chat, id, a, b), rightsForCreature({ people, chat, projects, ask }), projectForCreature({ projects, chat, ask, how }), jobForCreature({ jobs, chat, how, called: (by, who, n) => projects.calledAgain(by, who, n) })]
  const s = await startBoardServer({ board, port: 0, host: '127.0.0.1', creatureOf: creatureOfToken(keeperData), nameOf: people.name, also: async (id, a, b) => { for (const r of routes) if (await r(id, a, b)) return true; return false } })
  t.after(async () => { await web.close(); await s.close(); jobs.close(); projects.close(); chat.close(); board.close() })
  const base = `http://127.0.0.1:${web.port}`, url = `http://127.0.0.1:${s.port}`
  const cookie = (await fetch(`${base}/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"password":"pw"}' })).headers.get('set-cookie')!.split(';')[0]!
  const call = async (method: string, path: string, body?: unknown) => {
    const r = await fetch(`${base}/api${path}`, { method, headers: { cookie, origin: base, ...(body === undefined ? {} : { 'content-type': 'application/json' }) }, body: body === undefined ? undefined : JSON.stringify(body) })
    const v = { status: r.status, ...(await r.json() as any) }
    assert.ok(r.status < 300, `${method} ${path}: ${JSON.stringify(v)}`)
    return v
  }
  const upload = async (name: string, data: Buffer) => { const r = await fetch(`${base}/api/chat/files?name=${encodeURIComponent(name)}`, { method: 'POST', headers: { cookie, origin: base, 'content-type': 'application/octet-stream' }, body: new Uint8Array(data) }); const v = await r.json() as any; assert.ok(r.ok, JSON.stringify(v)); return v.file.id as string }

  function creature(id: number, name: string) {
    const dataDir = dataOf(id), home = join(pathsOf(roots, id).home, 'home'), inbox = join(dataDir, 'control', 'inbox')
    for (const d of [home, inbox]) mkdirSync(d, { recursive: true })
    const clock = fakeClock(now.t), journal = openJournal(dataDir, clock), brain = new Brain(openBrainDb(dataDir, clock), clock, journal)
    brain.setState('name', name)
    const token = ensureToken(keeperData, id), client = chatFrom(url, token)!, rooms = new Rooms(brain, client, clock, journal)
    const config = () => ({ ...loadConfig(dataDir, {}), homeDir: home, timeZone: 'UTC' })
    const prompts: string[] = []
    let act: (() => Promise<void>) | null = null, broke: unknown
    const step = async (req: any) => {
      prompts.push(req.prompt)
      if (act) await act().catch((err) => { broke = err })
      act = null
      brain.rest(req.wakeId, { note: 'rested', nextWakeAt: clock.now() + DAY, deepNext: false })
      return [{ type: 'text' as const, text: 'ok' }]
    }
    const life = new Life({ brain, chat: client, projects: projectsFrom(url, token), jobs: jobsFrom(url, token), calls: callsFrom(url, token), adapter: fakeAdapter(Array(60).fill(step)), config, clock, journal, body: { memoryMb: 4096, diskFreeMb: 20_000, cpus: 4, screens: [], touch: false, audioOut: false, microphone: false, camera: false, desktop: null }, onState: () => {} })
    const door = join(dataDir, 'control', 'connect.json')
    const use = async (tool: string, args: Record<string, unknown>) => {
      Object.assign(process.env, { RIGHTS_URL: url, RIGHTS_TOKEN: token, PROJECT_URL: url, PROJECT_TOKEN: token, JOB_URL: url, JOB_TOKEN: token })
      // the door of its network, which is not there in a test
      if (existsSync(door)) writeFileSync(door, readFileSync(door, 'utf8').replace(/10\.90\.\d+\.1/, '127.0.0.1'))
      const server = selfTools(brain, config(), clock, brain.lastWakes(1)[0]!.id, null, client)
      for (const k of ['RIGHTS', 'PROJECT', 'JOB']) for (const w of ['URL', 'TOKEN']) delete process.env[`${k}_${w}`]
      const [a, b] = InMemoryTransport.createLinkedPair(), cl = new Client({ name: 't', version: '0' })
      await Promise.all([server.connect(a), cl.connect(b)])
      const r = await cl.callTool({ name: tool, arguments: args }) as any, text = r.content[0].text as string
      if (process.env.PLAY) console.info(`   ${name} ${tool} ${JSON.stringify(args).slice(0, 300)}\n     ${r.isError ? 'ERROR ' : ''}${text.slice(0, 1500)}`)
      assert.ok(!r.isError, `${name} ${tool}: ${text}`)
      return text
    }
    return { id, name, brain, home, dataDir, use, prompts,
      put: (file: string, data: string | Buffer) => { writeFileSync(join(home, file), data); return file },
      async minute(during?: () => Promise<void>): Promise<string> {
        clock.advance(now.t - clock.now())
        if (existsSync(door)) writeFileSync(door, readFileSync(door, 'utf8').replace(/10\.90\.\d+\.1/, '127.0.0.1'))
        brain.setState('aliveAt', String(now.t))
        for (const f of readdirSync(inbox)) utimesSync(join(inbox, f), new Date(now.t - 5000), new Date(now.t - 5000))
        const n = prompts.length
        if (brain.state('chat') === '1') await rooms.ask(inbox)
        act = during ?? null
        await life.tick(); await life.settled()
        await rooms.ask(inbox)
        if (broke) throw broke
        const said = prompts.slice(n).join('\n')
        if (process.env.PLAY && said) console.info(`\n### ${new Date(now.t).toISOString()} ${name} wakes\n${said.split('\n').filter((l) => l && !/^(Energy|You were born|When your person asks for|Body:|Mood:|Your face:|Your engine:|You have \d|Your last note|rested$)/.test(l)).join('\n')}\n`)
        return said
      } }
  }
  const pia = creature(3, 'Pia'), lena = creature(2, 'Lena'), vox = creature(4, 'Vox'), cut = creature(5, 'Cut'), all = [pia, lena, vox, cut]
  // as main-board.ts does it: one that comes for a task runs only while there is one
  const here = (c: typeof pia) => c.id < 4 || jobs.calls({ creature: c.id, life: 1 }).work
  /** A minute of the whole home; who woke, with what they were told. `does`: what each does if it wakes now. */
  async function minute(does: Partial<Record<string, () => Promise<void>>> = {}, ms = MINUTE): Promise<Record<string, string>> {
    tick(ms)
    callForSteps(projects, jobs)
    const woke: Record<string, string> = {}
    for (const c of all) if (here(c)) { const said = await c.minute(does[c.name]); if (said) woke[c.name] = said }
    jobs.settle()
    await lookAfter(projects, async (c, creature) => c.do === 'project-spent' ? { ok: true, workCosts: c.of.map((w) => ({ id: w.id, usd: 0.1, counted: true })) } : ask(c, creature))
    return woke
  }
  /** What waits for the person, in one list. */
  const needs = async () => { const n = await call('GET', '/needs'), l = [...n.others, ...n.creatures.flatMap((c: any) => c.reasons.flatMap((r: any) => r.waits ?? []))] as any[]; if (process.env.PLAY) console.info('   WAITS', JSON.stringify(l.map((w) => [w.id, w.from, w.what, w.creature, w.text, w.project?.step])).slice(0, 2000)); return l }
  /** Presses on the only card there. */
  const press = async (what: string, b: object) => { const l = await needs(); assert.deepEqual(l.map((w) => w.what), [what]); await call('POST', `/needs/${l[0].id}`, b); return l[0] }
  return { x, now, call, upload, pia, lena, vox, cut, minute, needs, press, projects, jobs, chat, ask }
}

test('one video, from a sentence in Talk to its first numbers', async (t) => {
  const w = await world(t), { pia, lena, vox, cut } = w
  for (let i = 0; i < 2; i++) await w.minute()
  // an agent proposes only those it knows: these two are in a room together
  await w.call('POST', '/chat/rooms', { name: 'Videos', members: [pia.id, lena.id] })
  const room = w.chat.roomWith(pia.id), say = (text: string, more: object = {}) => w.call('POST', `/chat/rooms/${room}/messages`, { text, ...more })

  await say('Make a YouTube video about my tide clock and use my voice')
  let woke = await w.minute({ Pia: async () => { await pia.use('ask_all', { text: 'Then I can begin.', questions: [{ question: 'How long?', suggestion: 'One minute' }, { question: 'Your voice, read by you', file: true, by: 'Vox' }, { question: 'An example to follow', file: true }] }) } })
  assert.deepEqual(Object.keys(woke), ['Pia'])
  const [q] = await w.needs()
  const voice = await w.upload('my-voice.wav', Buffer.from('a voice')), example = await w.upload('example.mp4', Buffer.from('an example'))
  await say('How long? One minute. Your voice: my-voice.wav. An example: example.mp4', { answers: Number(q.id.slice(1)), files: [voice, example] })
  woke = await w.minute({ Pia: async () => {
    const at = []
    for (const id of [voice, example]) at.push(/\/\S+\w/.exec(await pia.use('get_file', { id }))![0])
    await pia.use('propose_project', { name: 'Tide clock video', about: 'One minute about the tide clock, in the voice of the person, like the example.', team: ['Lena'], lead: 'Lena', files: at, why: 'It takes a voice, a cut and the channel.' })
  } })
  await w.press('work:start', { yes: true })
  // the one who leads is told, and plans
  woke = await w.minute({ Lena: async () => {
    await lena.use('project_plan', { steps: [
      { title: 'Write the words', about: 'What is said in the film, one minute of it.', who: 'Pia', after: [] },
      { title: 'Speak the words', about: 'All of them, in the voice of the recording.', calls: 'Vox', takes: ['my-voice.wav'] },
      { title: 'Cut the film', about: 'One minute, like the example.', calls: 'Cut', takes: ['example.mp4'] },
      { title: 'Plan the post', about: 'On Thursday at 18:00.' },
    ], gives: 'a planned video on YouTube' })
  } })
  assert.match(woke.Lena!, /puts you in charge/); assert.match(woke.Lena!, /my-voice\.wav.*example\.mp4/)
  await w.press('plan', { yes: true })

  // the words reach the one who speaks them whole, and only who has something to do wakes
  const words = `Words: ${Array.from({ length: 24 }, (_, i) => `Sentence ${i + 1} is about the tide and the clock.`).join(' ')}`
  await w.minute({ Pia: async () => { await pia.use('project_step', { do: 'hand_in', step: 1, text: words }) } })
  await w.press('result', { yes: true })
  woke = await w.minute()
  assert.deepEqual(Object.keys(woke), ['Vox'], 'the one who only checks it is not woken before there is something to check')
  const upTo = (name: string) => join(lena.home, 'from-talk', name)
  const speaks = async (file: string, heard: RegExp[]) => {
    const said = (await w.minute({ Vox: async () => { await vox.use('job', { do: 'hand_in', text: 'Spoken, 58 seconds.', files: [vox.put(file, file)] }) } })).Vox!
    for (const r of heard) assert.match(said, r)
    assert.doesNotMatch(said, /example\.mp4/, 'it gets only the files that were named for it')
    woke = await w.minute({ Lena: async () => {
      const l = JSON.parse(await lena.use('call_agent', { do: 'look' }))
      await lena.use('get_file', { id: l.tasks[0].files[0].id })
      await lena.use('project_step', { do: 'hand_in', step: 2, text: 'The words, spoken. 58 seconds.', files: [upTo(file)] })
    } })
    assert.deepEqual(Object.keys(woke), ['Lena']); assert.match(woke.Lena!, /"Vox" handed in the task you called it for, task \d, "Speak the words: one step/)
  }
  await speaks('spoken.mp3', [/Sentence 24 is about the tide and the clock\."/, /"my-voice\.wav"/])
  // sent back, it is called anew, with what it made before
  await w.press('result', { yes: false, why: 'Slower, please' })
  await speaks('slower.mp3', [/Asked of it now: Slower, please/, /Sentence 24 is/, /"my-voice\.wav".*"spoken\.mp3"/])
  await w.press('result', { yes: true })

  assert.deepEqual(Object.keys(await w.minute()), ['Cut'])
  woke = await w.minute({ Cut: async () => {
    const at = cut.put('tide.mp4', Buffer.alloc(300_000, 7))
    // only where there is ffmpeg does a film have to be looked at before it goes out
    if (hasFfmpeg()) await cut.use('check_film', { file: at }).catch(() => {})
    await cut.use('job', { do: 'hand_in', text: 'One minute, cut like the example.', files: [at] })
  } })
  assert.match(woke.Cut!, /"example\.mp4".*"slower\.mp3"/); assert.doesNotMatch(woke.Cut!, /my-voice/)
  await w.minute({ Lena: async () => {
    const l = JSON.parse(await lena.use('call_agent', { do: 'look' }))
    await lena.use('get_file', { id: l.tasks[0].files[0].id })
    await lena.use('project_step', { do: 'hand_in', step: 3, text: 'The film, one minute.', files: [upTo('tide.mp4')] })
  } })
  await w.press('result', { yes: true })

  // the post: a no and a yes both wake the one who is at it, and until then nothing does
  const at = new Date(Math.floor(Date.now() / MINUTE) * MINUTE + 3 * DAY).toISOString() // the relay's tools look at the real clock
  const post = (title: string) => lena.use('connection_tool', { connection: w.x.id, tool: 'upload_video', files: [upTo('tide.mp4')], inputs: { title, description: 'One minute', made_for_kids: false, made_with_ai: true, visibility: 'public', publish_at: at }, why: 'The film you said yes to.' })
  await w.minute({ Lena: async () => { await lena.use('project_step', { do: 'take', step: 4 }); await post('Tides') } })
  const quiet = async (n: number, ms: number) => { for (let i = 0; i < n; i++) assert.deepEqual(Object.keys(await w.minute({}, ms)), [], `nobody has anything to do after ${i}`) }
  await quiet(70, MINUTE)
  await w.press('sends', { yes: false })
  woke = await w.minute({ Lena: async () => { await post('A tide clock') } })
  assert.match(woke.Lena!, /Your person said no/); assert.match(woke.Lena!, /go on with what waited for it/); assert.doesNotMatch(woke.Lena!, /answer it first, with say and the room/)
  const { id: yes } = await w.press('sends', { yes: true })
  await w.x.until(yes)
  woke = await w.minute({ Lena: async () => {
    await assert.rejects(lena.use('project_step', { do: 'hand_in', step: 4, text: 'It is planned.', yes_to: 'c000000000000' }), /said yes to/)
    await lena.use('project_step', { do: 'hand_in', step: 4, text: 'It is planned: https://youtu.be/vid1234, for everyone in three days.', yes_to: yes, look_in: 6 })
  } })
  assert.match(woke.Lena!, /Your person said yes, and it is done: https:\/\/youtu\.be\/vid1234/)
  assert.deepEqual(await w.needs(), [], 'the yes to the upload was the yes to this step')
  assert.equal((await w.call('GET', '/team-projects')).projects[0].state, 'done')

  // days later, in a project that is long done, somebody looks how it did
  let day = 0
  for (let h = 1; h <= 7 * 24 && !day; h++) {
    woke = await w.minute({}, 60 * MINUTE)
    if (/It is time to look how/.test(Object.values(woke).join(''))) day = h / 24
  }
  assert.ok(day >= 6 && day <= 6.1, `after ${day} days`)
  assert.match(woke.Lena!, /step 4, "Plan the post" of the project "Tide clock video" did.*youtu\.be\/vid1234/)
  assert.match(await lena.use('connection_tool', { connection: w.x.id, tool: 'video_numbers', inputs: { ids: ['vid1234'] } }), /"views": ?1204/)
  await lena.use('say', { text: 'The first three days: 1,204 views.' })
  await quiet(3, 60 * MINUTE)
})
