// A test of real work from end to end: the real steward and helper (the container runtime faked), the real board service with the
// place behind it, and the real engine with its own tools in each copy. Only the model is played.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { Client } from '../../engine/node_modules/@modelcontextprotocol/sdk/dist/esm/client/index.js'
import { InMemoryTransport } from '../../engine/node_modules/@modelcontextprotocol/sdk/dist/esm/inMemory.js'
import { fakeAdapter } from '../../engine/src/adapter/fake.ts'
import { Brain } from '../../engine/src/brain.ts'
import { loadConfig } from '../../engine/src/config.ts'
import { openBrainDb } from '../../engine/src/db.ts'
import { openJournal } from '../../engine/src/journal.ts'
import { takeGenes } from '../../engine/src/genes.ts'
import { Life } from '../../engine/src/life.ts'
import { placeFrom } from '../../engine/src/place.ts'
import { selfTools } from '../../engine/src/selftools.ts'
import { Board } from '../src/board.ts'
import { startBoardServer } from '../src/board-server.ts'
import { creatureOfToken, PLACES_FILE } from '../src/board-tokens.ts'
import { pathsOf, readRegistry } from '../src/creatures.ts'
import * as helper from '../src/helper.ts'
import { helperClient } from '../src/helper-client.ts'
import { placeForCopies } from '../src/place-serve.ts'
import { house } from './fixtures/house.ts'

test('the real engine finds the work in its first wake, does it with its files, hands it in and rests', async (t) => {
  const w = house({ lab: { room: () => 9, atOnce: () => 2, step: 10 } }), { keeperData } = w.roots, now = w.l.now, clock = { now: () => now.t }
  w.remember(1, 1, 'skill', 'I count twice.')
  const model = await w.add(), socketPath = join(w.root, 'h.sock'), sock = helper.startHelper({ socketPath, env: w.one, dispatch: (c: unknown) => w.s.handle(c) } as any)
  const board = await startBoardServer({ board: new Board(join(keeperData, 'board.db'), w.e.clock), port: 0, host: '127.0.0.1', creatureOf: creatureOfToken(keeperData), nameOf: () => null,
    apart: placeForCopies({ creatureOf: creatureOfToken(keeperData, PLACES_FILE), ask: helperClient(socketPath) as any }) })
  t.after(async () => { await board.close(); (await sock as any)?.close?.() })
  const url = `http://127.0.0.1:${board.port}`, prompts: string[] = [], engines = new Map<string, InstanceType<typeof Life>>()
  const lifeIn = (id: number): string | null => { try { return `${id} ${JSON.parse(readFileSync(join(pathsOf(w.roots, id).data, 'life.json'), 'utf8')).lifeId}` } catch { return null } }
  function engineOf(id: number) {
    const p = pathsOf(w.roots, id), home = join(p.home, 'home')
    mkdirSync(home, { recursive: true })
    const env = Object.fromEntries(readFileSync(p.envFile, 'utf8').trim().split('\n').map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]))
    const journal = openJournal(p.data, clock), db = openBrainDb(p.data, clock)
    takeGenes(db, p.data, journal)
    const brain = new Brain(db, clock, journal), config = () => ({ ...loadConfig(p.data, {}), homeDir: home, timeZone: 'UTC' })
    const step = async (req: any) => {
      prompts.push(req.prompt)
      assert.equal(brain.state('place'), 'work')
      Object.assign(process.env, { PLACE_URL: url, PLACE_TOKEN: env.PLACE_TOKEN })
      const server = selfTools(brain, config(), clock, req.wakeId)
      delete process.env.PLACE_URL; delete process.env.PLACE_TOKEN
      const [a, b] = InMemoryTransport.createLinkedPair(), cl = new Client({ name: 't', version: '0' })
      await Promise.all([server.connect(a), cl.connect(b)])
      const use = async (name: string, args: Record<string, unknown> = {}) => { const r: any = await cl.callTool({ name, arguments: args }); return { text: String(r.content[0].text), no: r.isError === true } }
      const n = readFileSync(join(req.cwd, 'list.txt'), 'utf8').trim().split('\n').length
      writeFileSync(join(req.cwd, 'count.txt'), `${n}\n`)
      const wrote = await use('work_write', { text: 'I counted the lines.' })
      assert.equal(wrote.no, false, wrote.text); assert.match(wrote.text, /I counted the lines/)
      assert.match((await use('work_ready')).text, /You handed in your work/)
      await use('rest', { note: 'Done.' })
      await cl.close()
      return [{ type: 'text' as const, text: 'ok' }]
    }
    return new Life({ brain, adapter: fakeAdapter(Array(20).fill(step)), config, clock, journal, place: placeFrom(url, env.PLACE_TOKEN), body: { memoryMb: 4096, diskFreeMb: 20_000, cpus: 4, screens: [], touch: false, audioOut: false, microphone: false, camera: false, desktop: null }, onState: () => {} })
  }
  const tasks = [12, 15, 18].map((n) => ({ ask: 'How many lines has list.txt? Save the number in count.txt.', look: { words: [[String(n)]] }, work: { files: [{ name: 'list.txt', text: 'line\n'.repeat(n) }], result: ['count.txt'] } }))
  const own = (await w.ok({ do: 'trial-test-add', test: { name: 'Counts', tasks, more: [] } })).trial!.test!.id
  const { id } = (await w.ok({ do: 'trial-start', kind: 'test', model: model.id, who: [{ creature: 1 }], tests: [own], start: true })).trial!.run!
  const get = async () => (await w.ok({ do: 'trial-get', id })).trial!.run as any
  for (let i = 0; i < 1500 && (await get()).state === 'running'; i++) {
    await helper.lastBirth
    for (const c of readRegistry(keeperData)) {
      // when its life is over, the next one can live at the same place
      const now = lifeIn(c.id)
      if (now === null || !w.state.running.has(`creature-${c.id}`)) continue
      if (!engines.has(now)) engines.set(now, engineOf(c.id))
      try { await engines.get(now)!.tick(); await engines.get(now)!.settled() } catch (err) { if (lifeIn(c.id) === now) throw err }
    }
    now.t += 2_000
    await new Promise((r) => setTimeout(r, 10))
  }
  const r = await get()
  assert.deepEqual([r.state, r.cells?.[0][0]?.right], ['done', 3], r.why)
  assert.equal(r.cells[0][0].said[0], 'I counted the lines.\n\ncount.txt:\n12')
  assert.equal(prompts.length, 3)
  for (const p of prompts) { assert.match(p, /This is a test, and you are a copy/); assert.match(p, /These files are in your home folder: list\.txt/); assert.match(p, /I count twice/) }
  assert.equal(w.state.running.size, 0)
})
