// A home with several agents, each with its own real engine and only the model pretended: web API, steward, relay and board service are the real ones.
import type { TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readdirSync, readFileSync, utimesSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { Client } from '../../../engine/node_modules/@modelcontextprotocol/sdk/dist/esm/client/index.js'
import { InMemoryTransport } from '../../../engine/node_modules/@modelcontextprotocol/sdk/dist/esm/inMemory.js'
import { fakeAdapter } from '../../../engine/src/adapter/fake.ts'
import { Brain } from '../../../engine/src/brain.ts'
import { callsFrom } from '../../../engine/src/calls.ts'
import { chatFrom, Rooms } from '../../../engine/src/chat.ts'
import { fakeClock } from '../../../engine/src/clock.ts'
import { loadConfig } from '../../../engine/src/config.ts'
import { openBrainDb } from '../../../engine/src/db.ts'
import { jobsFrom } from '../../../engine/src/jobs.ts'
import { openJournal } from '../../../engine/src/journal.ts'
import { Life } from '../../../engine/src/life.ts'
import { projectsFrom } from '../../../engine/src/projects.ts'
import { selfTools } from '../../../engine/src/selftools.ts'
import { Board } from '../../src/board.ts'
import { startBoardServer } from '../../src/board-server.ts'
import { creatureOfToken, ensureToken } from '../../src/board-tokens.ts'
import { Chat } from '../../src/chat.ts'
import { chatForCreature, peopleHere } from '../../src/chat-serve.ts'
import { addCreature, pathsOf } from '../../src/creatures.ts'
import { jobForCreature } from '../../src/job-serve.ts'
import { Jobs } from '../../src/jobs.ts'
import { localWeb } from '../../src/local-web.ts'
import { tellLate } from '../../src/asks.ts'
import { keepOnTask, waitsForYou } from '../../src/on-task.ts'
import { callForSteps, lookAfter, projectForCreature, tellDelivery } from '../../src/project-serve.ts'
import { Projects } from '../../src/projects.ts'
import { rightsForCreature } from '../../src/rights-serve.ts'
import { howIs } from '../../src/role-serve.ts'
import { hashPassword, startWeb } from '../../src/web.ts'
import type { world } from './tools-world.ts'

export const MINUTE = 60_000, DAY = 24 * 60 * MINUTE
type X = Pick<Awaited<ReturnType<typeof world>>, 'w' | 'again'>

/** A home with its own people in it: each has a name and a number from 2, and comes only for a task when it is named in `onTask`. `home`: who looks after it. */
export async function teamWorld<N extends string>(t: TestContext, x: X, now: { t: number }, names: Record<N, number>, o: { onTask?: number[]; home?: number; outside?: NonNullable<Parameters<typeof startWeb>[0]>['outside']; /** what a home does besides in each minute */ also?(h: { projects: Projects }): Promise<void>; /** what a stretch of work costs, in dollars */ /** how long each rests after a wake; a day without it */ rests?(name: string): number; price?(of: { creature: number; from: number; to: number | null }): number } = {}) {
  const { m } = x.w, { roots } = m, { keeperData } = roots, { e } = m
  m.l.now.t = now.t
  const ids = (Object.values(names) as number[]).sort((a, b) => a - b), tasks = o.onTask ?? [], home = (id: number) => id === o.home
  const tick = (ms: number) => { now.t += ms; m.l.now.t = now.t }
  for (const id of ids) if (id > 3) addCreature(keeperData, 1)
  const dataOf = (id: number) => pathsOf(roots, id).data
  for (const id of ids) {
    const p = pathsOf(roots, id)
    for (const d of [p.home, p.data, p.keeper]) mkdirSync(d, { recursive: true })
    writeFileSync(join(p.keeper, 'lives.json'), JSON.stringify([{ lifeId: 1, name: null, bornAt: now.t, lifespanDays: null, diesAt: null, mode: 'with', diedAt: null, lastWords: null, archivePath: null }]))
    writeFileSync(join(p.data, 'life.json'), JSON.stringify({ lifeId: 1, bornAt: now.t, lifespanDays: null, diesAt: null, mode: 'with' }))
    mkdirSync(join(p.data, 'control', 'inbox'), { recursive: true })
  }
  for (const id of tasks) keepOnTask(pathsOf(roots, id).keeper, { lifeId: 1, at: now.t, minutes: 15, was: null, ready: true, gone: true, agents: true })
  const people = peopleHere(roots, e.dataDir, true, e.clock), dir = join(keeperData, 'board')
  const ask = (c: any, creature?: number) => m.s.handle(creature === undefined ? c : { ...c, creature })
  const how = (id: number) => howIs(join(dataOf(id), 'brain.db'), false, now.t)
  /** The programs of the home, started on what is kept in its folder. */
  const begin = async () => {
    const web = await startWeb({ port: 0, host: '127.0.0.1', passwordHash: hashPassword('pw'), clock: e.clock, ...(o.outside ? { outside: o.outside } : {}),
      ...localWeb({ keeperData, creatureData: e.dataDir, socketPath: '/nonexistent', creatureUid: e.owner.uid, roots, send: (c, creature) => m.s.handle(creature === undefined ? c : { ...c, creature }) }) })
    const board = new Board(join(dir, 'board.db'), e.clock), chat = new Chat(join(dir, 'chat.db'), e.clock, people)
    const projects = new Projects(join(dir, 'projects.db'), e.clock, people, () => chat), jobs = new Jobs(join(dir, 'jobs.db'), e.clock, people, () => chat)
    // what may be merged, and by whom, is known to the relay before whoever does it hears that it is their turn
    const changed = tellDelivery(projects, (c) => m.s.handle(c as never))
    const routes = [(id: number, a: any, b: any) => chatForCreature(chat, id, a, b), rightsForCreature({ people, chat, projects, ask, home }), projectForCreature({ projects, chat, ask, how, home, changed }), jobForCreature({ jobs, chat, how, called: (by, who, n) => projects.calledAgain(by, who, n) })]
    const s = await startBoardServer({ board, port: 0, host: '127.0.0.1', creatureOf: creatureOfToken(keeperData), nameOf: people.name, also: async (id, a, b) => { for (const r of routes) if (await r(id, a, b)) return true; return false } })
    return { base: `http://127.0.0.1:${web.port}`, url: `http://127.0.0.1:${s.port}`, projects, jobs, chat, changed, close: async () => { await web.close(); await s.close(); jobs.close(); projects.close(); chat.close(); board.close() } }
  }
  let up = await begin(), { base, url, projects, jobs, chat } = up
  t.after(() => up.close())
  let cookie = '', times = 0, off: () => void = () => {}, over = new Promise<void>((done) => { off = done })
  const signIn = async () => { cookie = (await fetch(`${base}/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"password":"pw"}' })).headers.get('set-cookie')!.split(';')[0]! }
  await signIn()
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
    const born = times, clock = fakeClock(now.t), journal = openJournal(dataDir, clock), brain = new Brain(openBrainDb(dataDir, clock), clock, journal)
    brain.setState('name', name)
    const token = ensureToken(keeperData, id), client = chatFrom(url, token)!, rooms = new Rooms(brain, client, clock, journal)
    const config = () => ({ ...loadConfig(dataDir, {}), homeDir: home, timeZone: 'UTC' })
    const prompts: string[] = []
    let act: (() => Promise<void>) | null = null, broke: unknown
    const step = async (req: any) => {
      prompts.push(req.prompt)
      if (act) await act().catch((err) => { broke = err })
      act = null
      brain.rest(req.wakeId, { note: 'rested', nextWakeAt: clock.now() + (o.rests?.(name) ?? DAY), deepNext: false })
      return [{ type: 'text' as const, text: 'ok' }]
    }
    const life = new Life({ brain, chat: client, projects: projectsFrom(url, token), jobs: jobsFrom(url, token), calls: callsFrom(url, token), adapter: fakeAdapter(Array(60).fill(step)), config, clock, journal, body: { memoryMb: 4096, diskFreeMb: 20_000, cpus: 4, screens: [], touch: false, audioOut: false, microphone: false, camera: false, desktop: null }, onState: () => {} })
    if (times) life.recover()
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
        await Promise.race([life.tick().then(() => life.settled()), over])
        if (times !== born) return ''
        await rooms.ask(inbox)
        if (broke) throw broke
        const said = prompts.slice(n).join('\n')
        if (process.env.PLAY && said) console.info(`\n### ${new Date(now.t).toISOString()} ${name} wakes\n${said.split('\n').filter((l) => l && !/^(Energy|You were born|When your person asks for|Body:|Mood:|Your face:|Your engine:|You have \d|Your last note|rested$)/.test(l)).join('\n')}\n`)
        return said
      } }
  }
  type One = ReturnType<typeof creature>
  // whoever talks with the person is first
  const who = Object.fromEntries((Object.entries(names) as [N, number][]).map(([name, id]) => [name, creature(id, name)])) as Record<N, One>, all = Object.values(who) as One[]
  // as main-board.ts does it: one that comes for a task runs only while there is one
  const here = (c: One) => !tasks.includes(c.id) || jobs.calls({ creature: c.id, life: 1 }).work
  const whoWaits = waitsForYou(async () => (await ask({ do: 'ask-list' })).ask, () => now.t, (l) => tellLate(l, chat))
  /** A minute of the whole home; who woke, with what they were told. `does`: what each does if it wakes now. */
  async function minute(does: Partial<Record<string, () => Promise<void>>> = {}, ms = MINUTE): Promise<Record<string, string>> {
    tick(ms)
    callForSteps(projects, jobs)
    jobs.beat()
    for (const id of tasks) { const c = jobs.calls({ creature: id, life: 1 }); if (c.run !== null && c.ms > 17 * MINUTE) jobs.cut(c.run, 15) }
    const woke: Record<string, string> = {}
    for (const c of all) if (here(c)) { const was = times, said = await c.minute(does[c.name]); if (times !== was) return woke; if (said) woke[c.name] = said }
    jobs.settle()
    await up.changed()
    await o.also?.({ projects })
    await lookAfter(projects, async (c, creature) => c.do === 'project-spent' ? { ok: true, workCosts: c.of.map((w) => ({ id: w.id, usd: o.price?.(w as never) ?? 0.1, counted: true })) } : ask(c, creature), undefined, whoWaits)
    return woke
  }
  /** The power goes, also in the middle of what an agent does: that is never finished. Some time later all begins again from what is kept. */
  async function restart(ms: number): Promise<void> {
    times++
    await up.close(); await x.again()
    tick(ms)
    up = await begin(); ({ base, url, projects, jobs, chat } = up)
    await up.changed()
    await signIn()
    for (const c of all) Object.assign(c, creature(c.id, c.name))
    off(); over = new Promise((done) => { off = done })
  }
  /** What waits for the person, in one list. */
  const needs = async () => { const n = await call('GET', '/needs'), l = [...n.others, ...n.creatures.flatMap((c: any) => c.reasons.flatMap((r: any) => r.waits ?? []))] as any[]; if (process.env.PLAY) console.info('   WAITS', JSON.stringify(l.map((w) => [w.id, w.from, w.what, w.creature, w.text, w.project?.step])).slice(0, 2000)); return l }
  /** Presses on the only card there. */
  const press = async (what: string, b: object) => { const l = await needs(); assert.deepEqual(l.map((w) => w.what), [what]); await call('POST', `/needs/${l[0].id}`, b); return l[0] }
  return { x, now, signIn, get base() { return base }, get cookie() { return cookie }, call, upload, who, minute, needs, press, restart, get projects() { return projects }, get jobs() { return jobs }, get chat() { return chat }, ask, dataOf }
}
