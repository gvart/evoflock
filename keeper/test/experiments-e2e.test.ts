// An experiment from end to end: the real web API, steward and helper (the container runtime faked), the real board service
// with the place behind it, and in each copy the real engine with its own tools and a model that is not real.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { Client } from '../../engine/node_modules/@modelcontextprotocol/sdk/dist/esm/client/index.js'
import { InMemoryTransport } from '../../engine/node_modules/@modelcontextprotocol/sdk/dist/esm/inMemory.js'
import { fakeAdapter } from '../../engine/src/adapter/fake.ts'
import { Brain } from '../../engine/src/brain.ts'
import { loadConfig } from '../../engine/src/config.ts'
import { openBrainDb } from '../../engine/src/db.ts'
import { openJournal } from '../../engine/src/journal.ts'
import { Life } from '../../engine/src/life.ts'
import { placeFrom } from '../../engine/src/place.ts'
import { selfTools } from '../../engine/src/selftools.ts'
import { Board } from '../src/board.ts'
import { startBoardServer } from '../src/board-server.ts'
import { creatureOfToken, PLACES_FILE } from '../src/board-tokens.ts'
import { pathsOf, readRegistry } from '../src/creatures.ts'
import type { OneView } from '../src/experiments.ts'
import * as helper from '../src/helper.ts'
import { readLives } from '../src/lives.ts'
import { givenTo } from '../src/models.ts'
import { localWeb } from '../src/local-web.ts'
import { placeForCopies } from '../src/place-serve.ts'
import { hashPassword, startWeb } from '../src/web.ts'
import { T } from './fixtures/life.ts'
import { mindWorld, PRICE } from './fixtures/minds.ts'

test('copies of a real one live three days in two villages; it is told as a story, and the real one never hears of it', async (t) => {
  const w = mindWorld(), { keeperData } = w.roots, now = w.l.now, clock = { now: () => now.t }
  const real = new DatabaseSync(w.brain)
  real.exec(`INSERT INTO wakes (id, reason, started_at, ended_at, status) VALUES (1, 'curiosity', ${T}, ${T}, 'rested'); INSERT INTO nodes (id, kind, text, created_at, strength) VALUES (1, 'belief', 'Rain is good.', ${T}, 0.8); INSERT INTO state (key, value) VALUES ('name', 'Moss'), ('born', '1')`)
  real.close()
  const before = readFileSync(w.brain)
  const model = await w.add()
  const web = await startWeb({ port: 0, host: '127.0.0.1', passwordHash: hashPassword('pw'), clock: w.e.clock,
    ...localWeb({ keeperData, creatureData: w.e.dataDir, socketPath: '/nonexistent', creatureUid: w.e.owner.uid, roots: w.roots, send: (cmd, creature) => w.s.handle(JSON.parse(JSON.stringify(creature === undefined ? cmd : { ...cmd, creature }))) }) })
  const board = await startBoardServer({ board: new Board(join(keeperData, 'board.db'), w.e.clock), port: 0, host: '127.0.0.1', creatureOf: creatureOfToken(keeperData), nameOf: () => null,
    apart: placeForCopies({ creatureOf: creatureOfToken(keeperData, PLACES_FILE), ask: (c) => w.s.handle(c) }) })
  t.after(async () => { await web.close(); await board.close() })
  const base = `http://127.0.0.1:${web.port}`, url = `http://127.0.0.1:${board.port}`
  const cookie = (await fetch(`${base}/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"password":"pw"}' })).headers.get('set-cookie')!.split(';')[0]!
  const call = async (method: string, path: string, body?: unknown, more: Record<string, string> = { origin: base }) => {
    const r = await fetch(`${base}/api${path}`, { method, headers: { cookie, ...more, ...(body === undefined ? {} : { 'content-type': 'application/json' }) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) })
    return { status: r.status, type: r.headers.get('content-type') ?? '', text: await r.text() }
  }
  const get = async (path: string) => JSON.parse((await call('GET', path)).text)

  type One = { life: InstanceType<typeof Life>; db: DatabaseSync; prompts: string[]; wakes: number }
  const engines = new Map<number, One>(), prompts: string[] = []
  /** The engine of a copy, as main.ts puts it together, with the address its container was given. */
  function engineOf(id: number): One {
    const p = pathsOf(w.roots, id), home = join(p.home, 'home')
    mkdirSync(home, { recursive: true })
    const env = Object.fromEntries(readFileSync(p.envFile, 'utf8').trim().split('\n').map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]))
    assert.match(env.PLACE_URL!, /^http:\/\/10\.90\.\d+\.1:8090$/)
    assert.equal(env.BOARD_URL, undefined)
    const journal = openJournal(p.data, clock), db = openBrainDb(p.data, clock), brain = new Brain(db, clock, journal)
    const config = () => ({ ...loadConfig(p.data, {}), homeDir: home, timeZone: 'UTC' })
    const x: One = { life: null!, db, prompts: [], wakes: 0 }
    const step = async (req: any) => {
      x.prompts.push(req.prompt); prompts.push(req.prompt); x.wakes++
      assert.equal(brain.state('place'), '1')
      Object.assign(process.env, { PLACE_URL: url, PLACE_TOKEN: env.PLACE_TOKEN })
      const server = selfTools(brain, config(), clock, req.wakeId)
      delete process.env.PLACE_URL; delete process.env.PLACE_TOKEN
      const [a, b] = InMemoryTransport.createLinkedPair(), cl = new Client({ name: 't', version: '0' })
      await Promise.all([server.connect(a), cl.connect(b)])
      const use = async (name: string, args: Record<string, unknown> = {}) => { const r: any = await cl.callTool({ name, arguments: args }); return { text: String(r.content[0].text), no: r.isError === true } }
      const look = (await use('place_look')).text, has = Number(/You have (\d+) /.exec(look)?.[1] ?? 0)
      const poor = /"([^"]+)" nothing/.exec(/What the others had this morning: .*/.exec(look)![0])?.[1]
      if (has === 0) assert.match((await use('place_ask', { words: 'Has anybody some left?' })).text, /you asked everyone for water: "Has anybody some left\?"/)
      else if (/"Everyone sees who gave"/.test(look)) { if (poor && has > 1) assert.match((await use('place_give', { to: poor, amount: 1 })).text, /you gave "[^"]+" 1\./) } else if (/It is morning/.test(look)) await use('place_hide')
      assert.equal((await use('place_give', { to: 'Nobody', amount: 1 })).no, true)
      // it can rest at once: nobody asks it to stay up
      assert.match((await use('rest', { note: 'My turn is over.' })).text, /You are woken when it is your turn again/)
      await cl.close()
      return [{ type: 'text' as const, text: 'ok' }]
    }
    x.life = new Life({ brain, adapter: fakeAdapter(Array(40).fill(step)), config, clock, journal, place: placeFrom(url, env.PLACE_TOKEN), body: { memoryMb: 4096, diskFreeMb: 20_000, cpus: 4, screens: [], touch: false, audioOut: false, microphone: false, camera: false, desktop: null }, onState: () => {} })
    return x
  }

  const set = { size: 4, days: 3, model: model.id }
  assert.equal((await call('POST', '/experiments', { set, start: true }, {})).status, 403)
  assert.match((await call('POST', '/experiments', { set: { ...set, model: 'claude' }, start: true })).text, /cannot be asked for the lab on this computer/)
  assert.match((await call('POST', '/command', { do: 'experiment-list' })).text, /routes of their own/)
  assert.deepEqual(JSON.parse((await call('POST', '/experiments', { set })).text).estimate.free, true)
  const id = JSON.parse((await call('POST', '/experiments', { set, start: true })).text).ids[0] as number
  const one = (): Promise<OneView> => get(`/experiments/${id}`)
  const failures: string[] = [], was = console.error
  console.error = (...a) => { failures.push(a.join(' ')) }
  try {
    for (let i = 0; i < 400 && (await one()).state !== 'done'; i++) {
      await w.s.stepExperiments(); await helper.lastBirth
      for (const c of readRegistry(keeperData)) {
        // its program runs only while its container does
        if (!w.state.running.has(`creature-${c.id}`)) continue
        if (!engines.has(c.id)) engines.set(c.id, engineOf(c.id))
        const x = engines.get(c.id)!, paused = existsSync(join(w.dataOf(c.id), 'control', 'pause')), n = x.wakes
        await x.life.tick(); await x.life.settled()
        if (paused) assert.equal(x.wakes, n, 'out of its turn nobody wakes')
      }
      now.t += 6_000
    }
  } finally { console.error = was }
  assert.deepEqual(failures, [])
  const v = await one()
  assert.equal(v.state, 'done', v.line)
  assert.deepEqual([engines.size, [...engines.values()].map((x) => x.wakes)], [8, Array(8).fill(6)], 'twice a day for each, and never else')
  assert.match(v.answer!.text, /^In this run: yes\./)
  assert.ok(v.chapters.every((c) => c.over && c.line))
  assert.ok(!v.chapters.some((c) => c.parts.some((p) => p.villages.some((g) => g.lines.some((l) => ['missed', 'late', 'gone'].includes(l.kind))))))
  assert.ok(prompts.every((p) => p.includes('This is an experiment, and you are a copy') && p.includes('You can stay up 30 min')), prompts[0])
  assert.ok(prompts.some((p) => /Your last note to yourself:\nMy turn is over\./.test(p)), 'it remembers its days there')

  // the table, and one that is kept
  const csv = await call('GET', `/experiments/${id}/table`)
  assert.match(csv.type, /text\/csv/)
  assert.match(csv.text, /Moss \d,Moss,give,Moss \d,1,/)
  const giver = v.villagers.find((x) => x.facts.some((f) => /^Gave to/.test(f)))!, kept = giver.creature!
  for (const x of engines.values()) x.db.close()
  assert.equal(w.state.running.size, 0, 'a copy whose days are over takes no memory')
  assert.ok(readRegistry(keeperData).every((c) => readLives(pathsOf(w.roots, c.id).keeper)[0]!.held), 'each is marked as one of an experiment')
  const k = await call('POST', `/experiments/${id}/keep`, { village: giver.village, n: giver.n, name: 'Four' })
  assert.equal(k.status, 200, k.text)
  assert.equal(readRegistry(keeperData).find((c) => c.id === kept)!.copy, undefined)
  assert.equal(readLives(pathsOf(w.roots, kept).keeper)[0]!.held, undefined)
  assert.match(w.envOf(kept), /^BOARD_TOKEN=/m)
  assert.doesNotMatch(w.envOf(kept), /PLACE_/)
  assert.deepEqual([w.state.running.has(`creature-${kept}`), existsSync(join(w.dataOf(kept), 'control', 'pause'))], [true, false])
  now.t += 86_400_001
  await w.s.stepExperiments()
  for (const c of readRegistry(keeperData)) assert.equal(readLives(pathsOf(w.roots, c.id).keeper)[0]!.diedAt === null, c.id === kept)
  assert.ok(readRegistry(keeperData).every((c) => c.id === kept || !existsSync(join(w.dataOf(c.id), 'brain.db'))), 'nothing of the others stays')
  assert.equal((await one()).chapters.length, 3)
  assert.ok(readFileSync(w.brain).equals(before), 'the real one was not touched')
})

test("new ones with a paid model: the lab's money, a part for each, a wait when it is used up, and nothing of them stays", async (t) => {
  const spent = { day: 0 }, now = T
  const relay = createServer((req, res) => {
    res.end(JSON.stringify(req.url === '/spend/lab' ? { day: spent.day, alone: 0, open: 0, broken: 0, ends: now + 3_600_000, all: spent.day } : {}))
  })
  await new Promise<void>((r) => relay.listen(0, '127.0.0.1', r))
  t.after(() => relay.close())
  const w = mindWorld({ relayPort: (relay.address() as AddressInfo).port })
  w.s.openDesk()
  w.listed.now = [{ id: 'z/plain', contextWindow: 64_000, price: PRICE, tools: true }] as any
  const added = await w.addPaid({ money: { price: PRICE, day: 20, week: 100 } })
  assert.equal(added.ok, true, added.error)
  const set = { size: 4, days: 3, model: added.model!.id, of: 'new' }, ask = (c: Record<string, unknown>) => w.s.handle(c)
  const e = (await ask({ do: 'experiment-new', set })).estimate!
  assert.deepEqual([e.free, e.about > 1, e.lab.limit], [false, true, 5])
  const no = await ask({ do: 'experiment-new', set, start: true })
  assert.deepEqual([no.ok, no.status], [false, 409], 'more than the lab has today')
  const yes = await ask({ do: 'experiment-new', set, start: true, wait: true })
  assert.equal(yes.ok, true, yes.error)
  const id = yes.experiment!.ids![0]!, one = async () => (await ask({ do: 'experiment-get', id })).experiment!.one!
  for (let i = 0; i < 30 && (await one()).state !== 'running'; i++) { await w.s.stepExperiments(); await helper.lastBirth; w.l.now.t += 5_000 }
  const v = await one()
  assert.equal(v.state, 'running', v.line)
  assert.deepEqual(v.villagers.slice(0, 2).map((m) => [m.name, m.of]), [['Ash', null], ['Birch', null]])
  const g = givenTo(w.models, v.villagers[0]!.creature!)!
  assert.deepEqual([g.lab, g.limit!.kind, (g.limit as { day: number }).day >= 1.12], [true, 'money', true])
  assert.equal(JSON.parse(readFileSync(join(w.dataOf(v.villagers[0]!.creature!), 'genes.json'), 'utf8')).name, 'Ash')
  spent.day = 5
  await w.s.stepExperiments()
  assert.equal((await one()).held, 'The lab has used its money for today.')
  // a role that looks after everyone has nothing to do with them
  assert.equal((await ask({ do: 'role-do', act: { tool: 'wake', target: v.villagers[0]!.creature! } })).ok, false)
  assert.equal((await ask({ do: 'experiment-stop', id })).ok, true)
  assert.equal((await one()).state, 'stopped')
  assert.equal((await ask({ do: 'experiment-remove', id })).ok, true)
  for (const c of readRegistry(w.roots.keeperData)) { assert.equal(existsSync(join(w.dataOf(c.id), 'genes.json')), false); assert.equal(readLives(pathsOf(w.roots, c.id).keeper)[0]!.archivePath, null) }
  assert.deepEqual((await ask({ do: 'family-get' })).family!.people.map((p) => p.creature), [1])
})
