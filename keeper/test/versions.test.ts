import { test } from 'node:test'
import assert from 'node:assert/strict'
import { appendFileSync, chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { EventLog, REMOVED } from '../src/log.ts'
import { handle, type HelperEnv } from '../src/helper.ts'
import { BRAIN, isVersionFile, listBackups, listVersions, OLD, readIndex, versionFiles, writeIndex } from '../src/version-list.ts'
import { tailJournal } from '../src/tail.ts'
import { CUT } from '../src/words.ts'
import { differences } from '../src/versions-view.ts'
import { createBrain, makeWorld, PASSWORD, type World } from './fixtures/seed.ts'

const get = (w: World, path: string, cookie: string) => fetch(w.base + path, { headers: { cookie } })
const post = (w: World, path: string, body: unknown, o: { cookie?: string } = {}) => fetch(w.base + path, { method: 'POST', headers: { 'content-type': 'application/json', ...(o.cookie ? { cookie: o.cookie } : {}) }, body: JSON.stringify(body) })
const login = async (w: World) => (await post(w, '/login', { password: PASSWORD })).headers.get('set-cookie')!.split(';')[0]!
const DAY = 86_400_000
const T = Date.UTC(2026, 11, 20, 3)

function setup() {
  const root = mkdtempSync(join(tmpdir(), 'versions-'))
  const [dataDir, backupDir, creatureHome] = ['data', 'backups', 'home'].map((d) => { mkdirSync(join(root, d)); return join(root, d) }) as [string, string, string]
  const now = { t: T }, calls: string[] = []
  const env: HelperEnv = { dataDir, backupDir, creatureHome, service: (a) => { calls.push(a) }, isEnabled: () => true, clock: () => now.t }
  const brain = join(dataDir, 'brain.db')
  createBrain(brain).close()
  const sql = <T>(fn: (db: DatabaseSync) => T, file = brain): T => { const db = new DatabaseSync(file); try { return fn(db) } finally { db.close() } }
  sql((db) => { db.exec(`INSERT INTO wakes (id, reason, started_at, status) VALUES (1, 'curiosity', ${T}, 'rested')`) })
  return { root, dataDir, backupDir, now, calls, env, brain, sql }
}
type W = ReturnType<typeof setup>
const remember = (w: W, id: number, text: string, made = T + id, kind = 'belief') => w.sql((db) => { db.prepare('INSERT INTO nodes (id, kind, text, created_at, source_wake) VALUES (?, ?, ?, ?, 1)').run(id, kind, text, made) })
const texts = (w: W, file = w.brain) => w.sql((db) => (db.prepare('SELECT text FROM nodes ORDER BY id').all() as { text: string }[]).map((n) => n.text), file)
const ok = async (w: W, cmd: unknown) => { const r = await handle(cmd, w.env); assert.equal(r.ok, true, r.error); return r }
/** Every file under a folder that has these words anywhere in its bytes. */
const holding = (dir: string, words: string): string[] => readdirSync(dir, { recursive: true, withFileTypes: true }).filter((f) => f.isFile() && readFileSync(join(f.parentPath, f.name)).toString('latin1').toLowerCase().includes(words.toLowerCase())).map((f) => f.name).sort()
async function quietly<T>(fn: () => Promise<T>): Promise<T> { const was = console.error; console.error = () => {}; try { return await fn() } finally { console.error = was } }

test('a version has a name, a note and a star, and stands after the one before it', async () => {
  const w = setup()
  const a = (await ok(w, { do: 'version-save', name: ' First week ', note: 'It found the feeder.\nTwice.', star: true })).version!
  w.now.t += 1000
  await ok(w, { do: 'backup', why: 'night' })
  const l = listVersions(w.backupDir)
  assert.deepEqual(l.versions.map((v) => [v.why, v.name, v.star, v.parent, v.goes]), [['night', null, false, a, { nights: 14 }], ['hand', 'First week', true, null, null]])
  assert.equal(l.versions[1]!.note, 'It found the feeder.\nTwice.')
  assert.equal(l.head, l.versions[0]!.id)
  await ok(w, { do: 'version-set', id: a, name: null, star: false })
  assert.deepEqual([listVersions(w.backupDir).versions[1]!.name, listVersions(w.backupDir).versions[1]!.goes], [null, { at: T + 28 * DAY }])
})

test('two versions of one second are two files', async () => {
  const w = setup()
  const [a, b] = [await ok(w, { do: 'version-save' }), await ok(w, { do: 'version-save' })]
  assert.notEqual(a.version, b.version)
  assert.equal(versionFiles(w.backupDir).length, 2)
})

test('wrong words about versions are refused', async () => {
  const w = setup()
  const { version: id } = await ok(w, { do: 'version-save' })
  for (const cmd of [{ do: 'version-save', name: 5 }, { do: 'version-save', name: 'x'.repeat(81) }, { do: 'version-save', name: 'two\nlines' }, { do: 'version-save', why: 'night' }, { do: 'version-set', id, star: 'yes' },
    { do: 'version-set' }, { do: 'version-set', id: '../data/brain.db', star: true }, { do: 'version-set', id: '__proto__', star: true }, { do: 'version-back', id: '../data/brain.db' }, { do: 'version-back', id: 'constructor' },
    { do: 'memory-forget', id: 1 }, { do: 'memory-forget', id: '1', made: 2 }, { do: 'backup', why: 'hand' }]) assert.equal((await handle(cmd, w.env)).ok, false, JSON.stringify(cmd))
  assert.deepEqual(w.calls, [])
})

test('the last 14 nights stay, one with a star stays for good, and one saved by hand stays 28 days', async () => {
  const w = setup()
  const hand = (await ok(w, { do: 'version-save' })).version!
  const nights: string[] = []
  for (let i = 0; i < 20; i++) {
    w.now.t += DAY
    await ok(w, { do: 'backup', why: 'night' })
    nights.push(listBackups(w.backupDir).at(-1)!)
    if (i === 2) await ok(w, { do: 'version-set', id: nights[2]!, star: true })
  }
  assert.deepEqual(versionFiles(w.backupDir), [hand, nights[2]!, ...nights.slice(-14)])
  const l = listVersions(w.backupDir).versions
  assert.equal(l.find((v) => v.id === nights[6])!.goes && JSON.stringify(l.find((v) => v.id === nights[6])!.goes), '{"nights":1}')
  // the ones between are gone: the line closes
  assert.equal(l.find((v) => v.id === nights[6])!.parent, nights[2])
  w.now.t += 8 * DAY
  await ok(w, { do: 'backup', why: 'night' })
  assert.equal(existsSync(join(w.backupDir, hand)), false)
  assert.equal(existsSync(join(w.backupDir, nights[2]!)), true)
})

test('a deleted version can be brought back for a day', async () => {
  const w = setup()
  const id = (await ok(w, { do: 'version-save', star: true })).version!
  await ok(w, { do: 'version-save' })
  await ok(w, { do: 'version-set', id, gone: true })
  assert.equal(listVersions(w.backupDir).versions.length, 1)
  assert.equal(listVersions(w.backupDir).versions[0]!.parent, null, 'nobody stands on one that was deleted')
  assert.equal((await handle({ do: 'version-back', id }, w.env)).ok, false)
  await ok(w, { do: 'version-set', id, gone: false })
  assert.equal(listVersions(w.backupDir).versions.length, 2)
  await ok(w, { do: 'version-set', id, gone: true })
  w.now.t += DAY
  await ok(w, { do: 'backup', why: 'night' })
  assert.equal(existsSync(join(w.backupDir, id)), false)
})

test('the newest one is deleted: it lives on from the one before, and from the deleted one again when that comes back', async () => {
  const w = setup()
  const a = (await ok(w, { do: 'version-save' })).version!, b = (await ok(w, { do: 'version-save' })).version!
  await ok(w, { do: 'version-set', id: b, gone: true })
  assert.equal(listVersions(w.backupDir).head, a)
  const c = (await ok(w, { do: 'version-save' })).version!, parent = () => listVersions(w.backupDir).versions.find((v) => v.id === c)!.parent
  assert.deepEqual([listVersions(w.backupDir).head, parent()], [c, a])
  await ok(w, { do: 'version-set', id: b, gone: false })
  assert.equal(parent(), b)
  for (const id of [a, b, c]) await ok(w, { do: 'version-set', id, gone: true })
  assert.deepEqual([listVersions(w.backupDir).head, listVersions(w.backupDir).versions], [null, []])
})

test('going back keeps today first, and going back to that undoes it', async () => {
  const w = setup()
  remember(w, 1, 'The fan is only a fan.')
  const old = (await ok(w, { do: 'version-save' })).version!
  w.now.t += DAY
  remember(w, 2, 'The fan is alive.')
  const { version: today } = await ok(w, { do: 'version-back', id: old })
  assert.deepEqual(texts(w), ['The fan is only a fan.'])
  assert.deepEqual(w.calls, ['stop', 'start'])
  assert.equal(listVersions(w.backupDir).head, old)
  // what it lives from now on leaves the line at the old one
  w.now.t += DAY
  const next = (await ok(w, { do: 'version-save' })).version!
  assert.equal(listVersions(w.backupDir).versions.find((v) => v.id === next)!.parent, old)
  await ok(w, { do: 'version-back', id: today! })
  assert.deepEqual(texts(w), ['The fan is only a fan.', 'The fan is alive.'])
})

test('a list that cannot be read is not written over, and takes no version away', () => quietly(async () => {
  const w = setup()
  for (let i = 0; i < 15; i++) { await ok(w, { do: 'version-save', star: true }); w.now.t += 40 * DAY }
  writeFileSync(join(w.backupDir, 'versions.json'), '{')
  await ok(w, { do: 'backup', why: 'night' })
  assert.equal(versionFiles(w.backupDir).length, 16)
  assert.equal(readFileSync(join(w.backupDir, 'versions.json'), 'utf8'), '{')
  assert.equal((await handle({ do: 'version-save' }, w.env)).ok, false)
}))

test('copies from before there were versions are nights, and what was kept at a restore', async () => {
  const w = setup()
  for (const f of ['brain-2026-12-19T03-00-00.db', 'before-restore-2026-12-19T09-30-00.db']) copyFileSync(w.brain, join(w.backupDir, f))
  assert.deepEqual(listVersions(w.backupDir).versions.map((v) => [v.why, v.at]), [['before', Date.UTC(2026, 11, 19, 9, 30)], ['night', Date.UTC(2026, 11, 19, 3)]])
})

const SECRET = 'Vera hides her zirconium key'
/** A brain in which one memory has left its traces everywhere, and a second one that must keep all of its own. */
function traces(w: W) {
  remember(w, 1, 'Mornings are for birds.')
  remember(w, 2, SECRET, T + 2, 'episode')
  remember(w, 3, 'People have secrets.')
  w.sql((db) => {
    db.exec(`INSERT INTO links (from_node, to_node, kind) VALUES (2, 3, 'supports'), (1, 3, 'associated');
      INSERT INTO derived_from (node_id, from_node) VALUES (3, 2), (2, 1), (3, 1);
      INSERT INTO wake_uses (wake_id, node_id, at) VALUES (1, 2, 1), (1, 1, 1);
      INSERT INTO changes (at, subject, subject_id, action, detail) VALUES (1, 'node', '2', 'created', NULL), (1, 'node', '3', 'created', '{"from":[2,1]}'), (1, 'node', '1', 'merged', '{"into":2}'), (1, 'link', '2-3', 'wired', NULL), (1, 'link', '12-3', 'wired', NULL)`)
    db.prepare('INSERT INTO revisions (node_id, before, after, why, at) VALUES (2, ?, ?, ?, 1), (1, ?, ?, ?, 1)').run('Vera has a palladium box', SECRET, 'I looked', 'Mornings are for work.', 'Mornings are for birds.', 'the feeder')
    db.prepare('UPDATE wakes SET note = ?').run(`${SECRET}\n`)
    db.prepare("INSERT INTO sleeps (wake_id, started_at, status, output) VALUES (1, 1, 'invalid', ?)").run(JSON.stringify({ merges: [{ episodes: [1], text: SECRET }], beliefs: [{ text: 'Rain is loud.' }] }))
  })
}

test('a memory deleted for good is in no byte of its brain or of any version, and the others keep everything', async () => {
  const w = setup()
  traces(w)
  const versions = [(await ok(w, { do: 'version-save', star: true })).version!]
  w.now.t += 1000
  await ok(w, { do: 'backup', why: 'night' })
  await ok(w, { do: 'version-back', id: versions[0] })
  const gone = (await ok(w, { do: 'version-save' })).version!
  await ok(w, { do: 'version-set', id: gone, gone: true })
  mkdirSync(join(w.dataDir, 'backups'))
  copyFileSync(join(w.backupDir, gone), join(w.dataDir, 'backups', 'pre-migration-4.db'))
  // open in WAL, as the engine leaves it when it is killed: part of it is only in the log beside it
  const open = new DatabaseSync(w.brain)
  open.exec('PRAGMA journal_mode = WAL; UPDATE nodes SET strength = 0.9 WHERE id = 2')
  assert.ok(holding(w.root, 'zirconium').length >= 6)
  w.env.service = (a) => { w.calls.push(a); if (a === 'stop') open.close() }
  w.calls.length = 0
  const r = await ok(w, { do: 'memory-forget', id: 2, made: T + 2 })
  assert.deepEqual([r.left, r.grew, r.from], [[], [3], [1]])
  assert.deepEqual(w.calls, ['stop', 'start'])
  // unicode61 keeps the words of the search table in lower case; the older text of it is gone too
  for (const word of ['zirconium', 'palladium']) assert.deepEqual(holding(w.root, word), [])
  for (const file of [w.brain, ...versionFiles(w.backupDir).map((f) => join(w.backupDir, f)), join(w.dataDir, 'backups', 'pre-migration-4.db')]) w.sql((db) => {
    const all = (sql: string) => db.prepare(sql).all().map((x) => Object.values(x).join(' '))
    assert.deepEqual(all('SELECT text FROM nodes ORDER BY id'), ['Mornings are for birds.', 'People have secrets.'])
    assert.deepEqual(all("SELECT rowid FROM nodes_fts WHERE nodes_fts MATCH 'birds OR secrets OR vera' ORDER BY rowid"), ['1', '3'])
    assert.deepEqual(all('SELECT from_node, to_node FROM links'), ['1 3'])
    assert.deepEqual(all('SELECT node_id, from_node FROM derived_from'), ['3 1'])
    assert.deepEqual(all('SELECT node_id FROM wake_uses'), ['1'])
    assert.deepEqual(all('SELECT before FROM revisions'), ['Mornings are for work.'])
    assert.deepEqual(all('SELECT subject_id, detail FROM changes'), ['3 {"from":[1]}', '1 {}', '12-3 '])
    assert.deepEqual(all('SELECT note FROM wakes'), [''])
    assert.match(all('SELECT output FROM sleeps')[0]!, /Rain is loud/)
    assert.deepEqual(all('PRAGMA integrity_check'), ['ok'])
    db.exec("INSERT INTO nodes_fts(nodes_fts, rank) VALUES ('integrity-check', 1)")
  }, file)
  assert.deepEqual(readIndex(w.backupDir).forgotten, [])
  assert.deepEqual(readdirSync(w.backupDir).filter((f) => !isVersionFile(f)), [])
  assert.deepEqual(readdirSync(w.dataDir).sort(), ['backups', 'brain.db'])
  assert.equal((await handle({ do: 'memory-forget', id: 2, made: T + 2 }, w.env)).status, 404)
})

test('another memory that has the same number in another version stays', async () => {
  const w = setup()
  remember(w, 1, 'first')
  const early = (await ok(w, { do: 'version-save' })).version!
  remember(w, 2, 'lived in the first life of day two', T + 500)
  const other = (await ok(w, { do: 'version-save' })).version!
  await ok(w, { do: 'version-back', id: early })
  remember(w, 2, 'lived after going back', T + 900)
  await ok(w, { do: 'memory-forget', id: 2, made: T + 900 })
  assert.deepEqual(texts(w), ['first'])
  assert.deepEqual(texts(w, join(w.backupDir, other)), ['first', 'lived in the first life of day two'])
  // a page from before it went back asks for one that is not there: nothing is stopped for that
  w.calls.length = 0
  remember(w, 2, 'a new one', T + 1000)
  assert.equal((await handle({ do: 'memory-forget', id: 2, made: T + 900 }, w.env)).status, 404)
  assert.deepEqual([w.calls, texts(w)], [[], ['first', 'a new one']])
})

test('a memory deleted for good leaves nothing in its topics or its feelings', async () => {
  const w = setup()
  for (const [id, text] of [[1, 'Robins like zirconium.'], [2, 'Robins sing early.'], [3, 'Vera likes tea.'], [4, 'Vera has a palladium ring.'], [5, 'A lone thought.']] as const) remember(w, id, text)
  w.sql((db) => db.exec(`INSERT INTO topics (id, name, place, created_at) VALUES (1, 'Robins', 0, 1), (2, 'Palladium', 1, 1), (3, 'Thoughts', 2, 1);
    UPDATE nodes SET topic = CASE WHEN id < 3 THEN 1 WHEN id < 5 THEN 2 ELSE 3 END;
    INSERT INTO sleeps (wake_id, started_at, status, output) VALUES (1, 1, 'invalid', '{"topics":[{"name":"Palladium","ids":[4]}]}');
    INSERT INTO mood (at, label, note, towards) VALUES (1, 'cross', ' Vera has a palladium ring. ', 'Moss'), (2, 'glad', 'tea', 'Moss')`))
  await ok(w, { do: 'version-save', star: true })
  for (const id of [1, 4, 5]) await ok(w, { do: 'memory-forget', id, made: T + id })
  for (const word of ['zirconium', 'palladium', 'thought']) assert.deepEqual(holding(w.root, word), [])
  for (const file of [w.brain, ...versionFiles(w.backupDir).map((f) => join(w.backupDir, f))]) w.sql((db) => {
    // the first one keeps its name, which the memory that is left speaks of; one that lost its name is sorted again
    assert.deepEqual(db.prepare('SELECT name FROM topics').all().map((t) => t.name), ['Robins'])
    assert.deepEqual(db.prepare('SELECT id, topic FROM nodes ORDER BY id').all().map((n) => [n.id, n.topic]), [[2, 1], [3, null]])
    assert.deepEqual(db.prepare('SELECT note, towards FROM mood ORDER BY id').all().map((m) => [m.note, m.towards]), [['', 'Moss'], ['tea', 'Moss']])
  }, file)
})

test('a version that does not answer is named, cannot bring the memory back, and is tried again', () => quietly(async () => {
  const w = setup()
  traces(w)
  const { version: id } = await ok(w, { do: 'version-save' })
  const file = join(w.backupDir, id!), whole = readFileSync(file)
  writeFileSync(file, 'not a brain')
  assert.deepEqual((await ok(w, { do: 'memory-forget', id: 2, made: T + 2 })).left, [id])
  assert.equal(texts(w).includes(SECRET), false)
  assert.equal(listVersions(w.backupDir).owed, 1)
  assert.match((await handle({ do: 'version-back', id }, w.env)).error!, /deleted for good/)
  writeFileSync(file, whole)
  await ok(w, { do: 'memory-forget' })
  assert.equal(listVersions(w.backupDir).owed, 0)
  assert.equal(texts(w, file).includes(SECRET), false)
  await ok(w, { do: 'version-back', id })
}))

test('when its brain cannot be changed nothing is deleted, not later either, and it is started again', () => quietly(async () => {
  const w = setup()
  traces(w)
  const { version: id } = await ok(w, { do: 'version-save' })
  // a rule of its own that keeps the memory
  w.sql((db) => db.exec("CREATE TRIGGER keep BEFORE DELETE ON nodes BEGIN SELECT RAISE(IGNORE); END"))
  const r = await handle({ do: 'memory-forget', id: 2, made: T + 2 }, w.env)
  assert.equal(r.ok, false)
  assert.deepEqual(w.calls, ['stop', 'start'])
  assert.ok(texts(w).includes(SECRET))
  assert.ok(texts(w, join(w.backupDir, id!)).includes(SECRET))
  assert.deepEqual(readIndex(w.backupDir).forgotten, [])
}))

/** What a recorder has of a creature with those traces: of two days, one of which it has not read to its end. */
function recorded(w: W) {
  const journal = join(w.dataDir, 'journal'), keeperData = join(w.root, 'keeper'), clock = { t: T }
  mkdirSync(journal); mkdirSync(keeperData)
  const line = (type: string, payload: unknown) => JSON.stringify({ at: T, wakeId: 1, type, payload }) + '\n'
  const [one, two] = ['2026-12-19.jsonl', '2026-12-20.jsonl'].map((f) => join(journal, f)) as [string, string]
  appendFileSync(one, line('memory-added', { id: 2, kind: 'episode', text: SECRET }) + line('said', { text: 'Tea?' }))
  appendFileSync(two, line('prompt', { prompt: `Things you remember:\n- [2, episode] ${SECRET}\n- [3, belief] People have secrets.` }) + line('belief-revised', { id: 2, before: 'Vera has a palladium box', after: SECRET, why: 'I looked' }) + `half of it: ${SECRET}\n`)
  const log = new EventLog(join(keeperData, 'events.db')), tail = tailJournal(journal, log, () => clock.t)
  w.env.life = { keeperData, livesDir: join(w.root, 'lives'), ops: {} as never }
  const said = () => log.since(0, 100).filter((e) => e.source === 'creature').map((e) => e.payload)
  const types = () => log.since(0, 100).filter((e) => e.source === 'keeper').map((e) => e.type)
  return { journal, one, two, log, tail, clock, line, said, types, poll: () => { clock.t += 61_000; tail.poll() } }
}

test('a deleted memory is gone from its journal and the log, and neither looks changed by somebody else', async () => {
  const w = setup()
  traces(w)
  const r = recorded(w)
  r.poll()
  appendFileSync(r.two, r.line('model-tool_result', { output: JSON.stringify([{ id: 2, text: SECRET }]) }) + r.line('said', { text: 'Good night.' }))
  // the recorder goes on meanwhile
  const goes = setInterval(() => r.poll(), 5)
  try { assert.deepEqual((await ok(w, { do: 'memory-forget', id: 2, made: T + 2 })).left, []) } finally { clearInterval(goes) }
  r.poll(); r.poll()
  assert.deepEqual(r.types(), [REMOVED])
  assert.equal(r.log.verify().ok, true)
  assert.deepEqual(r.said(), [
    { id: 2, kind: 'episode', text: CUT }, { text: 'Tea?' }, { prompt: `Things you remember:\n- [2, episode] ${CUT}\n- [3, belief] People have secrets.` },
    { id: 2, before: CUT, after: CUT, why: CUT }, { line: `half of it: ${CUT}` }, { output: JSON.stringify([{ id: 2, text: CUT }]) }, { text: 'Good night.' },
  ])
  for (const word of ['zirconium', 'palladium']) assert.deepEqual(holding(w.root, word), [])
  assert.equal(readFileSync(r.one, 'utf8'), r.line('memory-added', { id: 2, kind: 'episode', text: CUT }) + r.line('said', { text: 'Tea?' }))
  // it goes on where it was, and a change by somebody else is still told
  appendFileSync(r.two, r.line('said', { text: 'Morning.' }))
  r.poll()
  assert.deepEqual([r.said().length, r.types()], [8, [REMOVED]])
  writeFileSync(r.one, readFileSync(r.one, 'utf8').replace('Tea?', 'Rum?'))
  r.poll()
  assert.deepEqual(r.types(), [REMOVED, 'journal-tampered'])
  r.log.close()
})

test('a journal that was changed before a memory is deleted is still told', async () => {
  const w = setup()
  traces(w)
  const r = recorded(w)
  r.poll()
  writeFileSync(r.one, readFileSync(r.one, 'utf8').replace('Tea?', 'Rum?'))
  await ok(w, { do: 'memory-forget', id: 2, made: T + 2 })
  r.poll()
  assert.ok(r.types().includes('journal-tampered'))
  assert.deepEqual(holding(w.root, 'zirconium'), [])
  r.log.close()
})

test('a journal that cannot be written is named, and done later without its words in the list', () => quietly(async () => {
  const w = setup()
  traces(w)
  const r = recorded(w)
  r.poll()
  chmodSync(r.journal, 0o500)
  const { left } = await ok(w, { do: 'memory-forget', id: 2, made: T + 2 })
  chmodSync(r.journal, 0o700)
  assert.deepEqual(left, ['journal'])
  assert.deepEqual(holding(w.root, 'zirconium'), ['2026-12-19.jsonl', '2026-12-20.jsonl'])
  w.calls.length = 0
  await ok(w, { do: 'memory-forget' })
  assert.deepEqual([w.calls, holding(w.root, 'zirconium'), listVersions(w.backupDir).owed], [['stop', 'start'], [], 0])
  r.poll()
  assert.equal(r.types().includes('journal-tampered'), false)
  r.log.close()
}))

test('one that was cut short is finished later, also in a version saved meanwhile', async () => {
  const w = setup()
  traces(w)
  await ok(w, { do: 'version-save' })
  writeIndex(w.backupDir, { ...readIndex(w.backupDir), forgotten: [{ id: 2, made: T + 2, left: [BRAIN, OLD, ...versionFiles(w.backupDir)] }] })
  await ok(w, { do: 'version-save' })
  await ok(w, { do: 'memory-forget' })
  assert.deepEqual(holding(w.root, 'zirconium'), [])
  assert.equal(listVersions(w.backupDir).owed, 0)
})

test('differences: a memory is the same by its number and its time', () => {
  const n = (id: number, made: number, text: string, strength = 0.5, archived = 0) => ({ id, made, kind: 'belief', text, strength, archived })
  const d = differences([n(1, 1, 'a'), n(2, 2, 'b'), n(3, 3, 'c'), n(4, 4, 'd'), n(5, 5, 'e')], [n(1, 1, 'A'), n(2, 9, 'b'), n(3, 3, 'c', 0.9), n(4, 4, 'd', 0.1, 1), n(5, 5, 'e', 0.55)]).belief!
  assert.deepEqual([d.from, d.to], [5, 4])
  assert.deepEqual(d.changed, [{ id: 1, made: 1, text: 'A', before: 'a' }])
  assert.deepEqual(d.came, [{ id: 2, made: 9, text: 'b' }])
  assert.deepEqual(d.went, [{ id: 2, made: 2, text: 'b' }, { id: 4, made: 4, text: 'd', faded: true }])
  assert.deepEqual(d.moved, [{ id: 3, made: 3, text: 'c', before: 0.5, after: 0.9 }])
})

test('the page: the list, one version, what is different, and a log that has only which one', async () => {
  const w = await makeWorld()
  try {
    const cookie = await login(w)
    const id = 'brain-2026-12-20T03-00-00.db'
    const db = w.brain()
    db.exec('PRAGMA wal_checkpoint(TRUNCATE)')
    db.prepare('VACUUM INTO ?').run(join(w.backupDir, 'x.db')); copyFileSync(join(w.backupDir, 'x.db'), join(w.backupDir, id))
    const node = db.prepare("SELECT id, created_at AS made FROM nodes WHERE kind = 'belief' AND archived = 0 LIMIT 1").get() as { id: number; made: number }
    db.prepare("UPDATE nodes SET text = 'something else' WHERE id = ?").run(node.id)
    db.close()
    const json = async (p: string) => { const r = await get(w, p, cookie); return { status: r.status, body: await r.json() as any } }
    assert.equal((await json('/api/versions')).body.versions[0].id, id)
    const one = (await json(`/api/versions/${id}`)).body
    assert.equal(one.brain, 'ok'); assert.ok(one.inside.memories > 0)
    const diff = (await json(`/api/versions/compare?from=${id}&to=now`)).body
    assert.deepEqual(diff.kinds.belief.changed.map((x: any) => [x.id, x.text]), [[node.id, 'something else']])
    for (const p of ['/api/versions/x.db', '/api/versions/compare', `/api/versions/compare?from=${id}&to=..%2Fbrain.db`]) assert.equal((await json(p)).status, 404, p)
    // one that is being deleted is not shown from a copy that still has it
    writeIndex(w.backupDir, { ...readIndex(w.backupDir), forgotten: [{ ...node, left: [id] }] })
    assert.equal(JSON.stringify((await json(`/api/versions/compare?from=${id}&to=now`)).body).includes('something else'), false)
    await post(w, '/api/command', { do: 'version-save', name: 'a private name' }, { cookie })
    await post(w, '/api/command', { do: 'memory-forget', ...node }, { cookie })
    const logged = w.log.since(0, 1000).filter((e) => e.type === 'owner-command').map((e) => e.payload)
    assert.deepEqual(logged, [{ do: 'version-save', ok: true }, { do: 'memory-forget', ok: true, id: node.id }])
  } finally { await w.close() }
})
