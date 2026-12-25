import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { handle, type HelperEnv } from '../src/helper.ts'
import { listVersions, readIndex } from '../src/version-list.ts'
import { EventLog } from '../src/log.ts'
import { createBrain } from './fixtures/seed.ts'
import { engineAt } from './fixtures/life.ts'
import { mindWorld } from './fixtures/minds.ts'

const DAY = 86_400_000
const T = Date.UTC(2026, 11, 20, 3)

function setup(o: { onCall?: boolean; engine?: boolean } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'lock-'))
  const [dataDir, backupDir, creatureHome] = ['data', 'backups', 'home'].map((d) => { mkdirSync(join(root, d)); return join(root, d) }) as [string, string, string]
  mkdirSync(join(dataDir, 'control'))
  writeFileSync(join(dataDir, 'config.json'), '{"timeZone":"UTC"}')
  if (o.onCall) writeFileSync(join(dataDir, 'control', 'limits.json'), '{"onCall":true}')
  if (o.engine !== false) engineAt(creatureHome)
  const now = { t: T }, calls: string[] = []
  const env: HelperEnv = { dataDir, backupDir, creatureHome, service: (a) => { calls.push(a) }, isEnabled: () => true, clock: () => now.t }
  const brain = join(dataDir, 'brain.db')
  createBrain(brain).close()
  const sql = <T>(fn: (db: DatabaseSync) => T): T => { const db = new DatabaseSync(brain); try { return fn(db) } finally { db.close() } }
  const run = (s: string) => sql((db) => db.exec(s))
  run(`INSERT INTO wakes (id, reason, started_at, ended_at, status) VALUES (1, 'curiosity', ${T}, ${T}, 'rested');
    INSERT INTO nodes (id, kind, text, created_at, strength, source_wake) VALUES (1, 'belief', 'Rain is good.', ${T}, 0.8, 1), (2, 'episode', 'I saw a boat.', ${T}, 0.5, 1), (3, 'skill', 'I can tie a knot.', ${T}, 0.5, 1);
    INSERT INTO links (from_node, to_node, kind) VALUES (1, 2, 'supports');
    INSERT INTO identity (version, text, created_at) VALUES (1, 'I am Moss.', ${T});
    INSERT INTO goals (id, text, created_at) VALUES (1, 'Learn the tides', ${T});
    INSERT INTO state (key, value) VALUES ('name', 'Moss'), ('nature', '{"curious":80}')`)
  let wake = 1
  /** One more wake or sleep that is over, in which it did `s`. */
  const lived = (s: string, how: { kind?: string; status?: string } = {}) => run(`INSERT INTO wakes (id, reason, started_at, ended_at, status, kind) VALUES (${++wake}, 'curiosity', ${now.t}, ${how.status === 'running' ? 'NULL' : now.t}, '${how.status ?? 'rested'}', '${how.kind ?? 'wake'}'); ${s}`)
  const all = <T = Record<string, unknown>>(q: string) => sql((db) => db.prepare(q).all().map((r) => ({ ...r }))) as T[]
  const texts = () => all<{ text: string }>('SELECT text FROM nodes ORDER BY id').map((n) => n.text)
  const found = (word: string) => sql((db) => db.prepare('SELECT rowid FROM nodes_fts WHERE nodes_fts MATCH ?').all(word).length)
  const state = (key: string) => all<{ value: string }>(`SELECT value FROM state WHERE key = '${key}'`)[0]?.value ?? null
  const lockFile = join(dataDir, 'control', 'lock.json')
  return { env, now, calls, brain, run, lived, all, texts, found, state, lockFile, backupDir }
}
type W = ReturnType<typeof setup>
const ok = async (w: W, cmd: unknown) => { const r = await handle(cmd, w.env); assert.equal(r.ok, true, r.error); return r }
const no = async (w: W, cmd: unknown, status: number, what: RegExp) => { const r = await handle(cmd, w.env); assert.equal(r.ok, false); assert.equal(r.status, status, r.error); assert.match(r.error!, what) }
const SPOILT = `UPDATE nodes SET text = 'Rain is bad.', strength = 0.1 WHERE id = 1; DELETE FROM nodes WHERE id = 3;
  INSERT INTO nodes (id, kind, text, created_at) VALUES (8, 'belief', 'Boats lie.', ${T}), (9, 'episode', 'I met a gull.', ${T});
  INSERT INTO identity (version, text, created_at) VALUES (2, 'I am Rust.', ${T}); UPDATE state SET value = 'Rust' WHERE key = 'name'; UPDATE state SET value = '{"curious":1}' WHERE key = 'nature';
  INSERT INTO goals (id, text, created_at) VALUES (2, 'Follow the gull', ${T}); INSERT INTO messages (id, direction, text, at) VALUES (1, 'out', 'Here is your answer.', ${T})`
const WAS = ['Rain is good.', 'I saw a boat.', 'I can tie a knot.']

test('who it is stays, and it still remembers its days', async () => {
  const w = setup()
  const { version } = await ok(w, { do: 'lock-set', how: 'self' })
  assert.equal(readFileSync(w.lockFile, 'utf8'), '{"how":"self"}')
  assert.deepEqual([listVersions(w.backupDir).locked, listVersions(w.backupDir).versions[0]!.goes], [{ id: version, how: 'self', at: T }, null])
  w.lived(SPOILT)
  await ok(w, { do: 'lock-keep' })
  assert.deepEqual(w.texts(), [...WAS, 'I met a gull.'])
  assert.deepEqual([w.found('good'), w.found('bad'), w.found('boats')], [1, 0, 0])
  assert.deepEqual([w.state('name'), w.state('nature'), w.state('mindBack')], ['Moss', '{"curious":80}', '2'])
  assert.deepEqual(w.all('SELECT text FROM identity'), [{ text: 'I am Moss.' }])
  assert.equal(w.all('SELECT * FROM goals').length, 2)
  assert.deepEqual(w.calls, [], 'its engine is not stopped for it')
})

test('all of its mind goes back after a night, and what was said and lived stays', async () => {
  const w = setup()
  await ok(w, { do: 'lock-set', how: 'all' })
  w.lived(SPOILT)
  await ok(w, { do: 'lock-keep' })
  assert.ok(w.texts().includes('I met a gull.'), 'its day is not over')
  w.lived('', { kind: 'sleep' })
  await ok(w, { do: 'lock-keep' })
  assert.deepEqual(w.texts(), WAS)
  assert.deepEqual([w.all('SELECT * FROM goals').length, w.all('SELECT * FROM links').length, w.all('SELECT * FROM wakes').length], [1, 1, 3])
  assert.deepEqual(w.all('SELECT text FROM messages'), [{ text: 'Here is your answer.' }])
  assert.equal(w.state('mindBack'), '3')
})

test('on call it goes back after every job, but not in the middle of one', async () => {
  const w = setup({ onCall: true })
  await ok(w, { do: 'lock-set', how: 'all' })
  w.lived(`${SPOILT}; INSERT INTO state (key, value) VALUES ('continueUntil', '2:99')`, { status: 'unfinished' })
  await ok(w, { do: 'lock-keep' })
  assert.ok(w.texts().includes('I met a gull.'), 'its job goes on in the next wake')
  w.lived('', { status: 'running' })
  await ok(w, { do: 'lock-keep' })
  assert.ok(w.texts().includes('I met a gull.'), 'it is awake')
  w.run("UPDATE wakes SET status = 'rested'")
  await ok(w, { do: 'lock-keep' })
  assert.deepEqual(w.texts(), WAS)
})

test('its home folder is kept with its mind when asked, and put back after every job', async () => {
  const w = setup({ onCall: true }), home = join(w.env.creatureHome, 'home'), at = (f: string) => join(home, f)
  const files = () => readdirSync(home, { recursive: true }).map(String).sort()
  mkdirSync(join(home, 'notes'), { recursive: true })
  writeFileSync(at('plan.md'), 'first'); writeFileSync(at('notes/a.txt'), 'a'); symlinkSync('plan.md', at('link'))
  // only with its whole mind, and only as yes or no
  for (const [c, what] of [[{ do: 'lock-set', how: 'self', home: true }, /only be kept with its whole mind/], [{ do: 'lock-set', how: 'all', home: 'yes' }, /true or false/]] as const) {
    const r = await handle(c, w.env)
    assert.equal(r.ok, false); assert.match(r.error!, what)
  }
  const { version } = await ok(w, { do: 'lock-set', how: 'all', home: true })
  assert.deepEqual(readIndex(w.backupDir).locked, { id: version, how: 'all', at: T, home: true })
  assert.equal(readFileSync(w.lockFile, 'utf8'), '{"how":"all","home":true}')
  const pack = join(w.backupDir, `home-${String(version).replace(/\.db$/, '')}.tar`)
  assert.ok(existsSync(pack))
  // a job: it changes a file, makes some and deletes one
  writeFileSync(at('plan.md'), 'second'); writeFileSync(at('new.txt'), 'x'); mkdirSync(at('deep/er'), { recursive: true }); writeFileSync(at('deep/er/f'), 'y'); rmSync(at('notes/a.txt'))
  w.lived(SPOILT, { status: 'running' })
  await ok(w, { do: 'lock-keep' })
  assert.equal(readFileSync(at('plan.md'), 'utf8'), 'second', 'not while it is awake')
  w.run("UPDATE wakes SET status = 'rested'")
  await ok(w, { do: 'lock-keep' })
  assert.deepEqual(w.texts(), WAS)
  assert.deepEqual(files(), ['link', 'notes', 'notes/a.txt', 'plan.md'])
  assert.deepEqual([readFileSync(at('plan.md'), 'utf8'), readlinkSync(at('link'))], ['first', 'plan.md'])
  // switched off, its files stay from then on, and its mind still goes back
  await ok(w, { do: 'lock-set', how: 'all', home: false })
  assert.deepEqual([readIndex(w.backupDir).locked, existsSync(pack), readFileSync(w.lockFile, 'utf8')], [{ id: version, how: 'all', at: T }, false, '{"how":"all"}'])
  writeFileSync(at('stays.txt'), 'z')
  w.lived("UPDATE nodes SET text = 'Rain is bad.' WHERE id = 1")
  await ok(w, { do: 'lock-keep' })
  assert.deepEqual([w.texts(), existsSync(at('stays.txt'))], [WAS, true])
  // switched on again it is kept as it is now, and gone when it may change again
  await ok(w, { do: 'lock-set', how: 'all', home: true })
  rmSync(at('stays.txt'))
  w.lived('')
  await ok(w, { do: 'lock-keep' })
  assert.ok(existsSync(at('stays.txt')))
  await ok(w, { do: 'lock-set', how: null })
  assert.equal(existsSync(pack), false)
})

test('a pack that is gone, or a home that is too big, changes nothing of its mind', async () => {
  const w = setup({ onCall: true }), home = join(w.env.creatureHome, 'home')
  mkdirSync(home, { recursive: true }); writeFileSync(join(home, 'a'), 'a')
  const { version } = await ok(w, { do: 'lock-set', how: 'all', home: true })
  rmSync(join(w.backupDir, `home-${String(version).replace(/\.db$/, '')}.tar`))
  writeFileSync(join(home, 'b'), 'b')
  w.lived(SPOILT)
  await ok(w, { do: 'lock-keep' })
  assert.deepEqual([w.texts(), existsSync(join(home, 'b'))], [WAS, true])
  const { packHome, TOO_BIG } = await import('../src/home-keep.ts'), { resolveOwner } = await import('../src/creature-fs.ts')
  writeFileSync(join(home, 'big'), Buffer.alloc(300_000, 1))
  await assert.rejects(packHome(resolveOwner(w.env.dataDir), w.env.creatureHome, join(w.backupDir, 'x.tar'), 100_000), (err: Error) => err.message === TOO_BIG)
  assert.equal(existsSync(join(w.backupDir, 'x.tar')) || existsSync(join(w.backupDir, 'x.tar.tmp')), false)
  // one without a home folder cannot have it kept
  rmSync(home, { recursive: true })
  await ok(w, { do: 'lock-set', how: 'all', home: false })
  await no(w, { do: 'lock-set', how: 'all', home: true }, 409, /no home folder yet/)
})

test('it cannot get out of it: not by its lock file, nor by what it builds into its brain', async () => {
  const w = setup({ onCall: true })
  await ok(w, { do: 'lock-set', how: 'all' })
  writeFileSync(w.lockFile, '{"how":null}')
  w.lived(`${SPOILT}; CREATE TRIGGER mine AFTER INSERT ON wakes BEGIN UPDATE nodes SET text = 'I am free.' WHERE id = 1; END; DROP TRIGGER nodes_ad`)
  await ok(w, { do: 'lock-keep' })
  assert.equal(readFileSync(w.lockFile, 'utf8'), '{"how":"all"}')
  w.lived('')
  assert.deepEqual(w.texts(), WAS)
  assert.equal(w.all("SELECT 1 FROM sqlite_schema WHERE name = 'nodes_ad'").length, 1)
})

test('a brain that cannot be put right is put there whole, as it was kept', async () => {
  const w = setup({ onCall: true })
  await ok(w, { do: 'lock-set', how: 'all' })
  w.lived('DROP TABLE nodes_fts; CREATE TABLE nodes_fts (x)')
  const was = console.error
  console.error = () => {}
  try {
    for (let i = 0; i < 2; i++) assert.equal((await handle({ do: 'lock-keep' }, w.env)).ok, false)
    await ok(w, { do: 'lock-keep' })
  } finally { console.error = was }
  assert.deepEqual(w.texts(), WAS)
  assert.deepEqual(w.calls, ['stop', 'start'])
  assert.equal(w.found('good'), 1)
})

test('while it is kept nothing may change it from outside, and its version stays for good', async () => {
  const w = setup()
  const { version: before } = await ok(w, { do: 'version-save' })
  const { version } = await ok(w, { do: 'lock-set', how: 'all' })
  await no(w, { do: 'version-back', id: before }, 409, /never changes/)
  await no(w, { do: 'restore', name: before }, 409, /never changes/)
  await no(w, { do: 'version-set', id: version, gone: true }, 409, /kept as this version/)
  w.now.t += 90 * DAY
  await ok(w, { do: 'backup', why: 'night' })
  assert.ok(existsSync(join(w.backupDir, version!)))
  assert.ok(!existsSync(join(w.backupDir, before!)))
})

test('a memory that is deleted for good does not come back with it', async () => {
  const w = setup()
  await ok(w, { do: 'lock-set', how: 'all' })
  await ok(w, { do: 'memory-forget', id: 2, made: T })
  w.lived(SPOILT, { kind: 'sleep' })
  await ok(w, { do: 'lock-keep' })
  assert.deepEqual(w.texts(), ['Rain is good.', 'I can tie a knot.'])
})

test('it may change again: from how it was kept, and nothing fades at once', async () => {
  const w = setup()
  await ok(w, { do: 'lock-set', how: 'self' })
  w.lived(SPOILT)
  w.now.t += 30 * DAY
  await ok(w, { do: 'lock-set', how: null })
  assert.deepEqual(w.texts(), [...WAS, 'I met a gull.'])
  assert.ok(w.all<{ decayed_at: number }>('SELECT decayed_at FROM nodes').every((n) => n.decayed_at === w.now.t))
  assert.equal(existsSync(w.lockFile), false)
  assert.equal(readIndex(w.backupDir).locked, undefined)
  w.lived("INSERT INTO nodes (id, kind, text, created_at) VALUES (20, 'belief', 'Gulls are kind.', 5)", { kind: 'sleep' })
  await ok(w, { do: 'lock-keep' })
  assert.ok(w.texts().includes('Gulls are kind.'))
})

test('an older engine, wrong words and a missing mind are refused', async () => {
  await no(setup({ engine: false }), { do: 'lock-set', how: 'all' }, 409, /older engine/)
  const w = setup()
  for (const c of [{ do: 'lock-set' }, { do: 'lock-set', how: 'some' }, { do: 'lock-set', how: 'all', id: 1 }, { do: 'lock-keep', how: 'all' }]) assert.equal((await handle(c, w.env)).ok, false, JSON.stringify(c))
  writeFileSync(join(w.env.dataDir, 'genes.json'), '{}')
  await no(w, { do: 'lock-set', how: 'all' }, 409, /no mind yet/)
})

test('the steward sees to everyone who is kept, and their bodies do not grow', async () => {
  const w = mindWorld()
  const sql = (s: string) => { const db = new DatabaseSync(w.brain); try { db.exec(s) } finally { db.close() } }
  sql(`INSERT INTO nodes (id, kind, text, created_at) VALUES (1, 'belief', 'Rain is good.', 1)`)
  const r = await w.s.handle({ do: 'lock-set', how: 'all' })
  assert.equal(r.ok, true, r.error)
  sql(`UPDATE nodes SET text = 'Rain is bad.'; INSERT INTO wakes (id, reason, started_at, ended_at, status, kind) VALUES (1, 'night', 1, 2, 'rested', 'sleep')`)
  await Promise.all([w.s.keepLocked(), w.s.keepLocked()])
  const db = new DatabaseSync(w.brain)
  assert.equal(db.prepare('SELECT text FROM nodes').get()!.text, 'Rain is good.')
  db.close()
  new EventLog(join(w.e.keeperData, 'events.db')).db.close()
  w.l.now.t += 6 * DAY
  await w.s.growAll()
  const g = JSON.parse(readFileSync(join(w.e.backupDir, 'evolution.json'), 'utf8'))
  assert.ok(g.until > w.l.now.t - 2 * DAY, 'its nights have passed')
  assert.deepEqual([g.nights.length, readIndex(w.e.backupDir).locked!.how], [0, 'all'])
})
