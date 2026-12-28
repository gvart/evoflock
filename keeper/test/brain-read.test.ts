// A creature can put in its brain.db what never answers. The page of everyone else, the sign-in, and what can be done
// about this creature must go on.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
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

test('woken by the late call of the answer before, a question still gets its own answer', () => {
  const path = join(mkdtempSync(join(tmpdir(), 'late-')), 'brain.db')
  createBrain(path).close()
  const db = openBrain(path), real = Atomics.wait
  const n = (i: number) => { try { return db.prepare('SELECT ? AS n').get(i)?.n } catch (err) { return (err as Error).message } }
  assert.equal(n(0), 0)
  let early = true
  Atomics.wait = ((...a: Parameters<typeof real>) => { if (early) { early = false; return 'ok' } return real(...a) }) as typeof real
  try { assert.deepEqual([1, 2, 3].map(n), [1, 2, 3]) } finally { Atomics.wait = real; db.close() }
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

test('an honest brain on a slow machine is read for as long as there are pages to show', () => {
  const dir = mkdtempSync(join(tmpdir(), 'brain-read-'))
  badBrain(dir, 'a brain')
  const db = openBrain(join(dir, 'brain.db'))
  let spent = 0
  // more in all than a brain that does not answer may take
  while (spent < 5000) {
    const from = performance.now()
    db.prepare('WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 100000) SELECT count(*) AS n FROM n').get()
    spent += performance.now() - from
  }
  db.close()
})

test('a brain that ends its reader each time rests too', () => {
  const [bad, good] = [0, 1].map(() => { const d = mkdtempSync(join(tmpdir(), 'brain-read-')); badBrain(d, 'a brain'); return join(d, 'brain.db') }) as [string, string]
  const w = new DatabaseSync(bad); w.exec('CREATE VIEW bad AS SELECT zeroblob(30000000) AS b'); w.close()
  const tries: number[] = []
  for (let i = 0; i < 12; i++) { const from = performance.now(); assert.throws(() => openBrain(bad).prepare('SELECT b FROM bad').get()); tries.push(performance.now() - from) }
  assert.ok(Math.max(...tries.slice(4)) < 50, tries.map(Math.round).join())
  assert.equal(openBrain(good).prepare('SELECT count(*) AS n FROM state').get()!.n, 1)
})

/** What a program says that reads a good brain, then does `what`, in a process of its own. */
function said(what: string, limit = ''): string {
  const dir = mkdtempSync(join(tmpdir(), 'brain-read-'))
  badBrain(dir, 'a brain')
  const script = join(dir, 'p.ts')
  writeFileSync(script, `import { openBrain } from ${JSON.stringify(join(import.meta.dirname, '..', 'src', 'brain-read.ts'))}
import { execFileSync, spawn } from 'node:child_process'
import { closeSync, openSync } from 'node:fs'
const ask = () => { const from = performance.now(); let r; try { r = openBrain(${JSON.stringify(join(dir, 'brain.db'))}).prepare('SELECT value FROM state').get()!.value } catch (err) { r = 'error' } console.log(r, performance.now() - from < 10_000 ? 'soon' : 'late') }
// the brackets keep the shell from finding itself
const readers = () => execFileSync('sh', ['-c', 'pgrep -P ' + process.pid + ' -f "[r]ead-brains" || true'], { encoding: 'utf8' }).trim()
const nap = (ms: number) => new Promise((r) => setTimeout(r, ms))
ask()
process.kill(Number(readers()), 'SIGKILL')
await nap(500)
${what}
process.exit()`)
  const r = spawnSync('sh', ['-c', `${limit} exec "$0" --disable-warning=ExperimentalWarning "$1"`, process.execPath, script], { encoding: 'utf8', timeout: 60_000 })
  return r.stdout.trim() + r.stderr
}
test('a reader that ends before it has begun is an error at once, and the next one reads', () => {
  const kill = `const k = spawn('sh', ['-c', 'echo; until p=$(pgrep -P ' + process.pid + ' -f "[r]ead-brains"); do :; done; kill -9 $p'], { stdio: ['ignore', 'pipe', 'inherit'] })
await new Promise((r) => k.stdout.once('data', r))`
  assert.equal(said(`${kill}\nask(); ask()`), 'Moss soon\nerror soon\nMoss soon')
})
test('a reader that cannot be started at all is an error, and the process that asks lives on', () => {
  const full = `const fds: number[] = []; try { for (;;) fds.push(openSync('/dev/null', 'r')) } catch { /* no more files */ }`
  assert.equal(said(`${full}\nask()\nfor (const f of fds) closeSync(f)\nask()`, 'ulimit -n 128;'), 'Moss soon\nerror soon\nMoss soon')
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
  assert.throws(() => db.prepare('SELECT t FROM big ORDER BY rowid DESC').get(), /too big|memory|answer/)
  // as much as may be read, in letters of two bytes
  assert.equal((db.prepare("SELECT replace(hex(zeroblob(8000000)), '0', 'я') AS t").get()!.t as string).length, 16_000_000)
  // each value is small enough, all of them are not
  const wide = Array.from({ length: 40 }, (_, i) => `hex(zeroblob(7000000)) AS c${i}`).join()
  assert.throws(() => db.prepare(`SELECT ${wide}`).get(), /out of memory/)
  assert.deepEqual(openBrain(path).prepare('SELECT count(*) AS n FROM many').get(), { n: 60000 })
})

test('what a sleeping brain said is said again without asking; after a write it is asked anew', async () => {
  const path = join(mkdtempSync(join(tmpdir(), 'kept-')), 'brain.db'), brain = createBrain(path, { wal: true }), real = MessagePort.prototype.postMessage
  const put = (v: string) => brain.prepare("INSERT OR REPLACE INTO state (key, value) VALUES ('name', ?)").run(v)
  const db = openBrain(path), name = () => db.prepare("SELECT value FROM state WHERE key = 'name'").get()?.value
  let asked = 0
  // the questions are counted, not the waiting for them: an answer can be there before anybody waits
  MessagePort.prototype.postMessage = function (this: MessagePort, ...a: unknown[]) { asked++; return Reflect.apply(real, this, a) } as typeof real
  const asks = (fn: () => void) => { asked = 0; fn(); return asked > 0 }
  try {
    put('Moss')
    assert.equal(name(), 'Moss')
    assert.ok(asks(() => assert.equal(name(), 'Moss')), 'it was written a moment ago')
    await new Promise((r) => setTimeout(r, 1100))
    name()
    assert.ok(!asks(() => assert.equal(name(), 'Moss')))
    const one = db.prepare("SELECT value FROM state WHERE key = 'name'").get()!; one.value = 'changed by whoever got it'
    assert.equal(name(), 'Moss')
    put('Alba')
    assert.ok(asks(() => assert.equal(name(), 'Alba')))
  } finally { MessagePort.prototype.postMessage = real; db.close(); brain.close() }
})
