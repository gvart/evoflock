// An experiment with a task from end to end: the real web API, steward and helper (the container runtime faked), the real
// board service with the place behind it, the real engine with its own tools in each copy, and a server that plays the model.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, readFileSync } from 'node:fs'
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
import { MAX_PAPER, workTools } from '../../engine/src/place-work.ts'
import { placeFrom } from '../../engine/src/place.ts'
import { selfTools } from '../../engine/src/selftools.ts'
import { Board } from '../src/board.ts'
import { startBoardServer } from '../src/board-server.ts'
import { creatureOfToken, PLACES_FILE } from '../src/board-tokens.ts'
import { pathsOf, readRegistry } from '../src/creatures.ts'
import type { TaskView } from '../src/experiments.ts'
import * as helper from '../src/helper.ts'
import { localWeb } from '../src/local-web.ts'
import { helperClient } from '../src/helper-client.ts'
import { placeForCopies } from '../src/place-serve.ts'
import * as mine from '../src/task-try.ts'
import { hashPassword, startWeb } from '../src/web.ts'
import { T } from './fixtures/life.ts'
import { mindWorld } from './fixtures/minds.ts'

test('one alone and two together write a story; a model that is not told whose they are compares them', async (t) => {
  assert.equal(MAX_PAPER, mine.MAX_PAPER)
  assert.equal(typeof workTools, 'function')
  const questions: { auth: string; body: any }[] = []
  const relay = createServer((req, res) => {
    let b = ''
    req.on('data', (d) => (b += d)).on('end', () => {
      const body = JSON.parse(b), read = JSON.parse(body.messages[1].content.split('-----')[1])
      questions.push({ auth: req.headers.authorization!, body })
      const at = (s: string) => ({ points: s.includes('The end.') ? 9 : 2, found: s.includes('The end.') ? 'it ends well' : 'it breaks off' })
      res.setHeader('content-type', 'application/json')
      res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ counts: [{ n: 1, first: at(read.first), second: at(read.second) }] }) } }] }))
    })
  })
  await new Promise<void>((r) => relay.listen(0, '127.0.0.1', r))
  const w = mindWorld({ relayPort: (relay.address() as AddressInfo).port }), { keeperData } = w.roots, now = w.l.now, clock = { now: () => now.t }
  const real = new DatabaseSync(w.brain)
  real.exec(`INSERT INTO wakes (id, reason, started_at, ended_at, status) VALUES (1, 'curiosity', ${T}, ${T}, 'rested'); INSERT INTO state (key, value) VALUES ('name', 'Moss'), ('born', '1')`)
  real.close()
  const before = readFileSync(w.brain), model = await w.add()
  // the board asks over the real socket, as a whole paper has to fit through it
  const socketPath = join(w.root, 'h.sock'), sock = helper.startHelper({ socketPath, env: w.one, dispatch: (c: unknown) => w.s.handle(c) } as any)
  const web = await startWeb({ port: 0, host: '127.0.0.1', passwordHash: hashPassword('pw'), clock: w.e.clock,
    ...localWeb({ keeperData, creatureData: w.e.dataDir, socketPath: '/nonexistent', creatureUid: w.e.owner.uid, roots: w.roots, send: (cmd, creature) => w.s.handle(JSON.parse(JSON.stringify(creature === undefined ? cmd : { ...cmd, creature }))) }) })
  const board = await startBoardServer({ board: new Board(join(keeperData, 'board.db'), w.e.clock), port: 0, host: '127.0.0.1', creatureOf: creatureOfToken(keeperData), nameOf: () => null,
    apart: placeForCopies({ creatureOf: creatureOfToken(keeperData, PLACES_FILE), ask: helperClient(socketPath) as any }) })
  t.after(async () => { await web.close(); await board.close(); relay.close(); (await sock as any)?.close?.() })
  const base = `http://127.0.0.1:${web.port}`, url = `http://127.0.0.1:${board.port}`
  const cookie = (await fetch(`${base}/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"password":"pw"}' })).headers.get('set-cookie')!.split(';')[0]!
  const call = async (method: string, path: string, body?: unknown) => {
    const r = await fetch(`${base}/api${path}`, { method, headers: { cookie, origin: base, ...(body === undefined ? {} : { 'content-type': 'application/json' }) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) })
    return { status: r.status, v: await r.json() as any }
  }

  const LONG = 'Ü'.repeat(MAX_PAPER - 40), prompts: string[] = [], engines = new Map<number, InstanceType<typeof Life>>()
  function engineOf(id: number) {
    const p = pathsOf(w.roots, id), home = join(p.home, 'home')
    mkdirSync(home, { recursive: true })
    const env = Object.fromEntries(readFileSync(p.envFile, 'utf8').trim().split('\n').map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]))
    const journal = openJournal(p.data, clock), db = openBrainDb(p.data, clock), brain = new Brain(db, clock, journal)
    const config = () => ({ ...loadConfig(p.data, {}), homeDir: home, timeZone: 'UTC' })
    const step = async (req: any) => {
      prompts.push(req.prompt)
      assert.equal(brain.state('place'), 'work')
      Object.assign(process.env, { PLACE_URL: url, PLACE_TOKEN: env.PLACE_TOKEN })
      const server = selfTools(brain, config(), clock, req.wakeId)
      delete process.env.PLACE_URL; delete process.env.PLACE_TOKEN
      const [a, b] = InMemoryTransport.createLinkedPair(), cl = new Client({ name: 't', version: '0' })
      await Promise.all([server.connect(a), cl.connect(b)])
      const use = async (name: string, args: Record<string, unknown> = {}) => { const r: any = await cl.callTool({ name, arguments: args }); return { text: String(r.content[0].text), no: r.isError === true } }
      assert.ok(!(await cl.listTools()).tools.some((x) => x.name.startsWith('place_')))
      const look = (await use('work_look')).text
      if (/The paper is still empty/.test(look)) {
        assert.equal((await use('work_ready')).no, true)
        const r = await use('work_write', { text: `The sea. ${LONG}` })
        assert.equal(r.no, false, r.text)
      } else if (/together with "Fern"/.test(look) || !/together/.test(look)) assert.equal((await use('work_ready')).no, false)
      else {
        if (!/The end\./.test(look)) { await use('work_say', { words: 'It needs an end.' }); await use('work_write', { text: 'The sea. The end.' }) }
        await use('work_ready')
      }
      assert.match((await use('rest', { note: 'Done for now.' })).text, /You are woken when it is your turn again/)
      await cl.close()
      return [{ type: 'text' as const, text: 'ok' }]
    }
    return new Life({ brain, adapter: fakeAdapter(Array(20).fill(step)), config, clock, journal, place: placeFrom(url, env.PLACE_TOKEN), body: { memoryMb: 4096, diskFreeMb: 20_000, cpus: 4, screens: [], touch: false, audioOut: false, microphone: false, camera: false, desktop: null }, onState: () => {} })
  }

  const set = { task: 'Write a short story about the sea', better: ['It has a real ending'], model: model.id, sides: [{ name: 'Alone', who: [{ creature: 1 }] }, { name: 'Together', who: [{ creature: 1 }, { new: 'curious' }] }] }
  const plan = await call('POST', '/experiments', { set })
  assert.deepEqual([plan.status, plan.v.estimate.free, plan.v.fair, plan.v.plan.length, plan.v.ids], [200, true, { differs: ['number'], warning: null }, 7, undefined])
  assert.ok(plan.v.plan[4].includes('Home server'))
  const id = (await call('POST', '/experiments', { set, start: true, times: 1 })).v.ids[0] as number
  const one = async () => (await call('GET', `/experiments/${id}`)).v as TaskView
  for (let i = 0; i < 300 && (await one()).state !== 'done'; i++) {
    await w.s.stepExperiments(); await helper.lastBirth
    for (const c of readRegistry(keeperData)) {
      if (!w.state.running.has(`creature-${c.id}`)) continue
      if (!engines.has(c.id)) engines.set(c.id, engineOf(c.id))
      await engines.get(c.id)!.tick(); await engines.get(c.id)!.settled()
    }
    now.t += 6_000
  }
  const v = await one()
  assert.equal(v.state, 'done', v.line)
  assert.deepEqual([v.answer!.text, v.sides.map((s) => [s.ready, s.messages, s.missed])], ['This time “Together” was better.', [[true, 0, 0], [true, 1, 0]]], JSON.stringify(v.rounds))
  assert.equal(v.answer!.why, 'It has a real ending: “Together” yes (it ends well), “Alone” no (it breaks off).')
  assert.equal(v.sides[0]!.paper!.text.length, LONG.length + 9)
  assert.equal(questions.length, 2)
  assert.ok(questions.every((q) => /^Bearer \S{20,}/.test(q.auth) && !/Moss|Fern|Alone|Together/.test(JSON.stringify(q.body))))
  assert.ok(prompts.every((p) => /What is wanted, in the words of the person/.test(p)))
  assert.equal(w.state.running.size, 0)
  assert.equal((await call('POST', `/experiments/${id}/compare`, {})).status, 409)
  assert.equal((await call('POST', `/experiments/${id}/keep`, { side: 1, n: 1 })).status, 200)
  const forReal = (await one()).sides[0]!.real!
  assert.deepEqual([forReal.give!.to, forReal.missing, forReal.notes], ['jobs', [], []])
  assert.ok(readFileSync(w.brain).equals(before), 'the real one was not touched')
})
