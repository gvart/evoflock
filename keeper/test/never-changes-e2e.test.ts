// One that never changes, and a copy of it: the real steward and helper (the container runtime faked) and the real engine
// with a model that is not real. It works for its person, and every job finds the same mind.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readdirSync, utimesSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import * as helper from '../src/helper.ts'
import { pathsOf } from '../src/creatures.ts'
import { mindWorld } from './fixtures/minds.ts'

// the engine is its own package: loaded by path, so its types stay its own
const engine = (f: string) => import(join(import.meta.dirname, '..', '..', 'engine', 'src', f))

/** The engine of whoever lives in `dataDir`. In every wake it learns something, and spoils a belief behind its tools. */
async function start(dataDir: string, homeDir: string, at: number) {
  const [{ fakeClock }, { loadConfig }, { openBrainDb }, { openJournal }, { Brain }, { fakeAdapter }, { Life }] =
    await Promise.all(['clock.ts', 'config.ts', 'db.ts', 'journal.ts', 'brain.ts', 'adapter/fake.ts', 'life.ts'].map(engine))
  const clock = fakeClock(at), journal = openJournal(dataDir, clock), db: DatabaseSync = openBrainDb(dataDir, clock)
  const brain = new Brain(db, clock, journal)
  const prompts: string[] = []
  const step = (req: any) => {
    prompts.push(req.prompt)
    db.exec(`UPDATE nodes SET text = 'Rain is bad.' WHERE id = 1; INSERT INTO nodes (kind, text, created_at) VALUES ('episode', 'Job ${prompts.length} was about tides.', ${clock.now()})`)
    brain.rest(req.wakeId, { note: 'rested', nextWakeAt: clock.now() + 3_600_000, deepNext: false })
    return [{ type: 'text', text: 'ok' }]
  }
  const life = new Life({ brain, adapter: fakeAdapter(Array.from({ length: 9 }, () => step)), config: () => ({ ...loadConfig(dataDir, {}), homeDir, timeZone: 'UTC' }), clock, journal, body: { memoryMb: 4096, diskFreeMb: 20_000, cpus: 4, screens: [], touch: false, audioOut: false, microphone: false, camera: false, desktop: null }, onState: () => {} })
  const tick = async (ms = 60_000) => {
    clock.advance(ms)
    const inbox = join(dataDir, 'control', 'inbox')
    if (existsSync(inbox)) for (const f of readdirSync(inbox)) utimesSync(join(inbox, f), new Date(clock.now() - 5000), new Date(clock.now() - 5000))
    await life.tick(); await life.settled()
  }
  const texts = () => db.prepare('SELECT text FROM nodes ORDER BY id').all().map((r) => String(r.text))
  return { prompts, tick, texts, close: () => db.close() }
}

test('every job finds the same mind, the engine waits for it, and a copy works without a trace in the real one', async () => {
  const w = mindWorld({ alive: false })
  const ok = async (cmd: unknown) => { const r = await w.s.handle(cmd); assert.equal(r.ok, true, r.error); return r }
  await ok({ do: 'creature-new', lifespanDays: null, mode: 'with' })
  await helper.lastBirth
  let e = await start(w.e.dataDir, join(w.e.creatureHome, 'home'), w.l.now.t)
  await e.tick()
  e.close()
  const db = new DatabaseSync(w.brain)
  db.exec(`PRAGMA foreign_keys = OFF; DELETE FROM wake_uses; DELETE FROM nodes; INSERT INTO nodes (id, kind, text, created_at) VALUES (1, 'belief', 'Rain is good.', ${w.l.now.t})`)
  db.close()
  await ok({ do: 'settings', set: { onCall: true } })
  await ok({ do: 'lock-set', how: 'all' })

  e = await start(w.e.dataDir, join(w.e.creatureHome, 'home'), w.l.now.t + 3_600_000)
  const say = (text: string) => ok({ do: 'message', text })
  await e.tick()
  assert.equal(e.prompts.length, 0, 'no clock wakes it')
  await say('First job')
  await e.tick()
  assert.equal(e.prompts.length, 1)
  assert.deepEqual(e.texts(), ['Rain is bad.', 'Job 1 was about tides.', 'rested'])
  await say('Second job')
  await e.tick()
  assert.equal(e.prompts.length, 1, 'nothing begins before its mind is back')
  await w.s.keepLocked()
  assert.deepEqual(e.texts(), ['Rain is good.'])
  await e.tick()
  assert.equal(e.prompts.length, 2)
  assert.ok(e.prompts[1]!.includes('Second job'))
  assert.doesNotMatch(e.prompts[1]!, /Job 1|Rain is bad/)
  await w.s.keepLocked()

  const id = (await ok({ do: 'creature-new', runtime: 'container', lifespanDays: null, mode: 'with', task: 'Sort these papers', from: { creature: 1, whole: true } })).creatureId!
  await helper.lastBirth
  const p = pathsOf(w.roots, id), c = await start(p.data, join(p.home, 'home'), w.l.now.t + 7_200_000)
  assert.deepEqual(c.texts(), ['Rain is good.'])
  await c.tick()
  assert.equal(c.prompts.length, 1)
  assert.match(c.prompts[0]!, /Sort these papers/)
  assert.deepEqual(c.texts(), ['Rain is bad.', 'Job 1 was about tides.', 'rested'])
  c.close()
  assert.deepEqual(e.texts(), ['Rain is good.'])
  e.close()
})
