// A creature can put in its brain.db what never answers. The page of everyone else, the sign-in, and what can be done
// about this creature must go on.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { openBrain } from '../src/brain-read.ts'
import { pathsOf } from '../src/creatures.ts'
import * as helper from '../src/helper.ts'
import { readLives } from '../src/lives.ts'
import { localWeb } from '../src/local-web.ts'
import { nameReader } from '../src/names.ts'
import { writeSetup } from '../src/setup.ts'
import { makeSteward } from '../src/steward.ts'
import { hashPassword, startWeb } from '../src/web.ts'
import { badBrain } from './fixtures/brain.ts'
import { containerWorld } from './fixtures/container.ts'
import { lifeWorld } from './fixtures/life.ts'
import { createBrain } from './fixtures/seed.ts'

for (const how of ['a view', 'a loop', 'a pipe']) test(`${how} in the brain of one creature: the others, the sign-in, and Pause and End for this one go on`, async () => {
  const c = containerWorld()
  const { e } = lifeWorld()
  const { keeperData } = c.roots
  writeSetup(keeperData, { setupDone: true, passwordChanged: true, choices: {} })
  const one: helper.HelperEnv = { dataDir: e.dataDir, backupDir: e.backupDir, creatureHome: e.creatureHome, service: () => {}, isEnabled: () => true, clock: e.clock, owner: e.owner, life: { keeperData, livesDir: e.livesDir, ops: e.ops } }
  const steward = makeSteward({ roots: c.roots, host: c.host, one, clock: e.clock, owner: () => e.owner })
  const web = await startWeb({ port: 0, host: '127.0.0.1', passwordHash: hashPassword('pw'), clock: e.clock,
    ...localWeb({ keeperData, creatureData: e.dataDir, socketPath: '/nonexistent', creatureUid: e.owner.uid, roots: c.roots, send: (cmd, creature) => steward.handle(creature === undefined ? cmd : { ...cmd, creature }) }) })
  try {
    for (const runtime of ['bare', 'container']) {
      assert.equal((await steward.handle({ do: 'creature-new', runtime, lifespanDays: null, mode: 'with' })).ok, true)
      await helper.lastBirth
    }
    const bad = pathsOf(c.roots, 2)
    createBrain(join(e.dataDir, 'brain.db')).close()
    rmSync(join(bad.data, 'brain.db'), { force: true })
    badBrain(bad.data, how)
    if (how === 'a pipe') { rmSync(join(bad.data, 'life.json'), { force: true }); execFileSync('mkfifo', [join(bad.data, 'life.json')]) }

    const post = (path: string, body: unknown, cookie = '') => fetch(`http://127.0.0.1:${web.port}${path}`, { method: 'POST', headers: { 'content-type': 'application/json', cookie, origin: `http://127.0.0.1:${web.port}` }, body: JSON.stringify(body) })
    const began = performance.now()
    const cookie = (await post('/login', { password: 'pw' })).headers.get('set-cookie')!.split(';')[0]!
    const get = async (path: string) => { const r = await fetch(`http://127.0.0.1:${web.port}${path}`, { headers: { cookie } }); assert.equal(r.status, 200, path); return await r.json() as any }
    for (const page of ['now', 'today', 'week', 'wakes', 'self', 'brain', 'origins', 'messages', 'lives', 'projects', 'saidvsdid']) {
      await get(`/api/c/2/${page}`)
      const own = await get(`/api/${page}`)
      if ('brain' in own) assert.equal(own.brain, 'ok', page)
    }
    assert.equal((await get('/api/c/2/now')).brain, 'unavailable')
    assert.deepEqual((await get('/api/creatures')).creatures.map((x: any) => x.id), [1, 2])
    assert.equal(nameReader(c.roots, e.dataDir)(2), null, 'its name, as the boards ask for it')
    assert.equal((await post('/login', { password: 'pw' })).status, 200)
    assert.ok(performance.now() - began < 20_000, 'it held everyone up once, not at each page')
    const paused = await post('/api/c/2/command', { do: 'pause' }, cookie)
    assert.equal(paused.status, 200, await paused.text())
    const ended = await post('/api/c/2/creature/end', { name: 'life 1' }, cookie)
    assert.equal(ended.status, 200, await ended.text())
    assert.notEqual(readLives(bad.keeper).at(-1)!.diedAt, null)
  } finally { await web.close() }
})

test('a brain that did not answer rests, and holds up no other; one that is only wrong does not rest', () => {
  const [bad, good] = ['a view', 'a brain'].map((how) => { const d = mkdtempSync(join(tmpdir(), 'brain-read-')); badBrain(d, how); return join(d, 'brain.db') }) as [string, string]
  const name = (path: string) => { const db = openBrain(path); try { return db.prepare("SELECT value FROM state WHERE key = 'name'").get()?.value } finally { db.close() } }
  assert.equal(name(good), 'Moss')
  assert.throws(() => name(bad), /does not answer/)
  const began = performance.now()
  for (let i = 0; i < 20; i++) assert.throws(() => name(bad), /does not answer/)
  assert.ok(performance.now() - began < 1500, 'it is not asked again')
  assert.equal(name(good), 'Moss')
  for (let i = 0; i < 3; i++) assert.throws(() => openBrain(good).prepare('SELECT x FROM nope').get(), /no such table/)
  assert.equal(name(good), 'Moss')
})

test('more than a page can use is not read', () => {
  const path = join(mkdtempSync(join(tmpdir(), 'brain-read-')), 'brain.db')
  const w = new DatabaseSync(path)
  w.exec(`CREATE TABLE many AS WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 60000) SELECT i FROM n;
    CREATE TABLE big (t); INSERT INTO big VALUES (hex(zeroblob(10000000))), (hex(zeroblob(50000000)))`)
  w.close()
  const db = openBrain(path)
  assert.throws(() => db.prepare('SELECT i FROM many').all(), /too much/)
  assert.throws(() => db.prepare('SELECT t FROM big').get(), /too much/)
  assert.throws(() => db.prepare('SELECT t FROM big ORDER BY rowid DESC').get(), /memory|answer/)
  assert.deepEqual(openBrain(path).prepare('SELECT count(*) AS n FROM many').get(), { n: 60000 })
})
