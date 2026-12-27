import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { creatureOfToken } from '../src/board-tokens.ts'
import { peopleOf } from '../src/chat-serve.ts'
import { pathsOf, readRegistry } from '../src/creatures.ts'
import { lastBirth } from '../src/helper.ts'
import { byToken, givenTo } from '../src/models.ts'
import { readLives } from '../src/lives.ts'
import { localWeb } from '../src/local-web.ts'
import { EventLog } from '../src/log.ts'
import { T } from './fixtures/life.ts'
import { mindWorld } from './fixtures/minds.ts'

const DAY = 86_400_000
function world() {
  const w = mindWorld()
  const at = (id: number) => (id === 1 ? w.brain : join(w.dataOf(id), 'brain.db'))
  const sql = <R>(id: number, fn: (db: DatabaseSync) => R): R => { const db = new DatabaseSync(at(id)); try { return fn(db) } finally { db.close() } }
  sql(1, (db) => db.exec(`INSERT INTO wakes (id, reason, started_at, ended_at, status, note, cost_usd, next_wake_at) VALUES (1, 'curiosity', ${T}, ${T}, 'rested', 'Ask Kim about tides', 2, ${T}), (2, 'curiosity', ${T}, ${T}, 'rested', NULL, 1, NULL);
    INSERT INTO nodes (id, kind, text, created_at, strength, source_wake) VALUES (1, 'belief', 'Rain is good.', ${T + 1}, 0.8, 1), (2, 'episode', 'I saw a boat.', ${T + 2}, 0.5, 2), (3, 'person', 'Kim likes tea.', ${T + 3}, 0.5, 2);
    INSERT INTO links (from_node, to_node, kind, source_wake) VALUES (1, 2, 'supports', 1);
    INSERT INTO messages (id, direction, text, at) VALUES (1, 'in', 'A secret between us', ${T});
    INSERT INTO identity (version, text, created_at) VALUES (1, 'I am Moss.', ${T});
    INSERT INTO state (key, value) VALUES ('name', 'Moss'), ('born', '1'), ('chat', '1')`))
  const texts = (id: number) => sql(id, (db) => db.prepare('SELECT text FROM nodes ORDER BY id').all().map((r) => String(r.text)))
  const ok = async (cmd: unknown) => { const r = await w.s.handle(cmd); assert.equal(r.ok, true, r.error); return r }
  const no = async (cmd: unknown, status: number | undefined, what: RegExp) => { const r = await w.s.handle(cmd); assert.equal(r.ok, false); assert.match(r.error!, what); assert.equal(r.status, status, r.error) }
  const NEW = { do: 'creature-new', runtime: 'container', mode: 'with', lifespanDays: null }
  const copy = async (over: Record<string, unknown> = {}, from: Record<string, unknown> = {}) => {
    const r = await ok({ ...NEW, from: { creature: 1, whole: true, ...from }, ...over })
    await lastBirth
    return r.creatureId!
  }
  const lives = (id: number) => readLives(id === 1 ? w.e.keeperData : pathsOf(w.roots, id).keeper)
  const end = async (id: number) => ok({ do: 'creature-end', creature: id, confirmName: 'Moss' })
  const staged = () => { const d = join(w.roots.keeperData, 'copies'); return existsSync(d) ? readdirSync(d) : [] }
  return { ...w, sql, texts, ok, no, copy, end, livesOf: lives, staged, NEW, at }
}
const over = { mode: 'with', lifespanDays: null }
test('who lived before is brought back with its mind and its files, and is no copy', async () => {
  const w = world(), kid = await w.copy()
  await w.ok({ do: 'copy-keep', creature: kid })
  const p = pathsOf(w.roots, kid), note = join(p.home, 'home', 'plans', 'note.md')
  mkdirSync(join(p.home, 'home', 'plans'), { recursive: true })
  writeFileSync(note, 'Buy a boat.')
  const back = { do: 'creature-new', ...over, from: { creature: kid, life: 1, back: true } }
  await w.no(back, 409, /not over/)
  await w.end(kid)
  assert.equal(existsSync(note), false)
  const r = await w.ok(back)
  assert.equal(r.creatureId, kid, 'nobody else lives in its place')
  await w.no(back, 409, /being brought back|brought back before/)
  await lastBirth
  assert.deepEqual(w.texts(kid), w.texts(1))
  assert.equal(readFileSync(note, 'utf8'), 'Buy a boat.')
  writeFileSync(note, 'Sold.')
  writeFileSync(join(p.home, 'home', 'plans', 'new.md'), 'It can write there.')
  const [was, is] = w.livesOf(kid)
  assert.deepEqual([is!.diedAt, is!.name, is!.copyOf, is!.back, is!.parents], [null, was!.name, undefined, { creature: kid, lifeId: 1 }, was!.parents])
  assert.equal(readFileSync(join(was!.archivePath!, 'home', 'plans', 'note.md'), 'utf8'), 'Buy a boat.', 'what was put away stays')
  const tree = (await w.ok({ do: 'family-get' })).family!.people
  assert.deepEqual(tree.filter((x) => x.creature === kid).map((x) => [x.id, x.back, x.goesOn, x.kept]), [[`${kid}-1`, null, `${kid}-2`, true], [`${kid}-2`, `${kid}-1`, null, false]])
  assert.deepEqual(w.staged(), [])
  // its next end keeps whose life it was, and it can come once more
  await w.end(kid)
  assert.deepEqual(w.livesOf(kid)[1]!.back, { creature: kid, lifeId: 1 })
  await w.no(back, 409, /later life/)
  await w.ok({ ...back, from: { creature: kid, life: 2, back: true } })
  await lastBirth
  assert.equal(w.livesOf(kid).length, 3)
})

test('who is brought back gets a place of its own when somebody else lives there now', async () => {
  const w = world(), kid = await w.copy()
  await w.ok({ do: 'copy-keep', creature: kid })
  await w.end(kid)
  await w.ok({ do: 'creature-new', ...over, creature: kid })
  await lastBirth
  const r = await w.ok({ do: 'creature-new', ...over, from: { creature: kid, life: 1, back: true } })
  await lastBirth
  assert.equal(r.creatureId, kid + 1)
  assert.deepEqual(w.texts(kid + 1), w.texts(1))
  assert.deepEqual(w.livesOf(kid + 1)[0]!.back, { creature: kid, lifeId: 1 })
})

test('wrong words about whom to bring back are refused', async () => {
  const w = world()
  const from = { creature: 1, life: 1, back: true }
  await w.no({ do: 'creature-new', ...over, from: { ...from, with: ['name'] } }, undefined, /nothing can be chosen/)
  await w.no({ do: 'creature-new', ...over, from: { ...from, life: 9 } }, 404, /no such life/)
  await w.no({ do: 'creature-new', ...over, from: { ...from, creature: 9 } }, 404, /no such creature/)
  await w.no({ do: 'creature-new', ...over, from, name: 'Bo' }, 400, /cannot be given: name/)
  await w.no({ do: 'creature-new', ...over, from, runtime: 'container' }, 400, /has a place already/)
  assert.deepEqual(w.staged(), [])
})

const files = (dir: string): string[] => readdirSync(dir, { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).map((f) => join(f.parentPath, f.name))

test('a copy has the whole mind, and nothing of what the other one lived through or was told', async () => {
  const w = world()
  const id = await w.copy({ task: 'Sort these papers' })
  assert.deepEqual(w.texts(id), w.texts(1))
  const all = (q: string) => w.sql(id, (db) => db.prepare(q).all().map((r) => ({ ...r })))
  assert.deepEqual(all('SELECT id, status, cost_usd, note FROM wakes'), [{ id: 1, status: 'rested', cost_usd: 0, note: null }])
  assert.deepEqual(all('SELECT * FROM messages'), [])
  assert.deepEqual(all('SELECT key, value FROM state ORDER BY key'), [{ key: 'born', value: '1' }, { key: 'name', value: 'Moss' }])
  assert.deepEqual(all('SELECT text FROM identity'), [{ text: 'I am Moss.' }])
  assert.equal(all("SELECT rowid FROM nodes_fts WHERE nodes_fts MATCH 'rain'").length, 1)
  assert.equal(all('PRAGMA foreign_key_check').length, 0)
  assert.equal(readFileSync(w.at(id)).includes('A secret between us'), false)
  assert.equal(existsSync(join(w.dataOf(id), 'genes.json')), false)
  assert.equal(JSON.parse(readFileSync(join(w.dataOf(id), 'life.json'), 'utf8')).task, 'Sort these papers')
  const life = w.livesOf(id)[0]!
  assert.deepEqual([life.name, life.copyOf, life.parents], ['Wren', { creature: 1, lifeId: 1, name: 'Wren', version: null }, undefined])
  assert.deepEqual(w.staged(), [])
  const people = peopleOf({ ids: () => [id], clock: () => T, place: (n) => ({ keeper: pathsOf(w.roots, n).keeper, brain: w.at(n) }) })
  assert.equal(people.life(id)!.copy, true, 'so that nobody gives it a step of a project')
  // it is in no family, and nobody hears of it
  assert.deepEqual((await w.ok({ do: 'family-get' })).family!.people.map((p) => p.creature), [1])
  assert.deepEqual(w.texts(1).length, 3)
})

test('a copy is not on the boards, and nothing of it stays; the next one gets its place', async () => {
  const w = world()
  const id = await w.copy()
  assert.doesNotMatch(w.envOf(id), /BOARD_/)
  const p = pathsOf(w.roots, id)
  const log = new EventLog(join(p.keeper, 'events.db'))
  log.appendWithPosition([], { file: '2026-12-22.jsonl', offset: 5, size: 5, tailLen: 0, check: '', prefixLen: 0, prefixHash: '' })
  mkdirSync(join(p.home, '.cache'), { recursive: true })
  for (const f of [join(p.home, 'home', 'note.md'), join(p.home, '.cache', 'x')]) writeFileSync(f, 'Rain is good.')
  await w.ok({ do: 'version-save', creature: id })
  await w.end(id)
  assert.deepEqual([p.home, p.data, p.keeper].flatMap(files).filter((f) => /rain is good/i.test(readFileSync(f, 'latin1'))), [])
  assert.equal(existsSync(p.lives) && readdirSync(p.lives).length > 0, false)
  assert.equal(log.positions().size, 0)
  const web = () => localWeb({ keeperData: w.roots.keeperData, creatureData: w.e.dataDir, socketPath: '', creatureUid: 1, roots: w.roots, send: w.s.handle }).creatures!.list().map((c) => c.id)
  assert.deepEqual(web(), [1])
  assert.equal(await w.copy(), id)
  assert.deepEqual(web(), [1, id])
  assert.deepEqual(w.livesOf(id).map((l) => [l.lifeId, l.diedAt !== null, l.archivePath]), [[1, true, null], [2, false, null]])
  assert.equal(await w.copy(), id + 1, 'two at once have two places')
  await w.no({ ...w.NEW, creature: id }, 409, /only copies/)
})

test('a memory that is deleted for good is deleted in the copies too, and in copies of copies', async () => {
  const w = world()
  const a = await w.copy(), b = await w.copy({}, { creature: a })
  const r = await w.ok({ do: 'memory-forget', id: 2, made: T + 2 })
  assert.deepEqual(r.kin, [a, b])
  for (const id of [1, a, b]) assert.deepEqual(w.texts(id), ['Rain is good.', 'Kim likes tea.'])
})

test('a memory that is deleted while a copy is on its way does not arrive with it', async () => {
  const w = world()
  const was = console.error
  console.error = () => {}
  try {
    const r = await w.ok({ ...w.NEW, from: { creature: 1, whole: true } }), birth = lastBirth
    await Promise.all([birth, w.ok({ do: 'memory-forget', id: 2, made: T + 2 })])
    const { keeper } = pathsOf(w.roots, r.creatureId!)
    if (w.livesOf(r.creatureId!).length) assert.ok(!w.texts(r.creatureId!).includes('I saw a boat.'))
    else { assert.match(readFileSync(join(keeper, 'birth.json'), 'utf8'), /deleted meanwhile/); assert.equal(existsSync(w.at(r.creatureId!)), false) }
    assert.deepEqual(w.staged(), [])
  } finally { console.error = was }
})

test('one that never changes is copied as it is kept, and a version as it was', async () => {
  const w = world()
  await w.ok({ do: 'lock-set', how: 'self' })
  w.sql(1, (db) => db.exec("INSERT INTO nodes (id, kind, text, created_at) VALUES (9, 'episode', 'A long day.', 1)"))
  assert.equal(w.texts(await w.copy()).length, 3)
  assert.equal(w.texts(await w.copy({}, { version: 'now' })).length, 4)
  const { version } = await w.ok({ do: 'version-save' })
  assert.equal(w.texts(await w.copy({ name: 'Fern' }, { version })).length, 4)
  const last = readRegistry(w.roots.keeperData).at(-1)!.id
  assert.equal(w.livesOf(last)[0]!.name, 'Fern')
  assert.equal(w.sql(last, (db) => db.prepare("SELECT value FROM state WHERE key = 'name'").get()!.value), 'Fern')
})

test('a copy that is kept becomes one like all others', async () => {
  const w = world()
  const id = await w.copy()
  await w.ok({ do: 'copy-keep', creature: id })
  const token = /^BOARD_TOKEN=(.+)$/m.exec(w.envOf(id))![1]!
  assert.equal(creatureOfToken(w.roots.keeperData)(token), id)
  assert.equal(readRegistry(w.roots.keeperData).find((c) => c.id === id)!.copy, undefined)
  const life = w.livesOf(id)[0]!
  assert.deepEqual([life.copyOf, life.parents![0]!.creature, life.generation], [undefined, 1, 2])
  assert.deepEqual((await w.ok({ do: 'family-get' })).family!.people.map((p) => p.children), [[`${id}-1`], []])
  await w.no({ do: 'copy-keep', creature: id }, 409, /no copy/)
  await w.end(id)
  assert.ok(lstatSync(w.livesOf(id)[0]!.archivePath!).isDirectory())
  assert.notEqual(await w.copy(), id)
})

test('bodies of copies do not grow, and wrong words are refused before a place is made', async () => {
  const w = world()
  const from = { creature: 1, whole: true }
  await w.no({ ...w.NEW, runtime: undefined, from }, 400, /container/)
  await w.no({ ...w.NEW, from: { ...from, with: ['self'] } }, undefined, /everything/)
  await w.no({ ...w.NEW, from: { creature: 1, whole: 1 } }, undefined, /true/)
  await w.no({ ...w.NEW, from, nature: { curious: 1 } }, 400, /nature/)
  await w.no({ ...w.NEW, from: { ...from, creature: 7 } }, 404, /no such creature/)
  await w.no({ ...w.NEW, from: { ...from, version: '../x' } }, 404, /no such version/)
  assert.deepEqual([readRegistry(w.roots.keeperData), w.staged()], [[], []])
  await w.no({ do: 'copy-keep' }, 409, /no copy/)
  const id = await w.copy(), { keeper } = pathsOf(w.roots, id)
  new EventLog(join(keeper, 'events.db')).db.close()
  w.l.now.t += 6 * DAY
  await w.s.growAll()
  assert.equal(existsSync(join(keeper, 'backups', 'evolution.json')), false)
})

test("what a copy of the lab spends is the lab's until it is kept or over", async () => {
  const w = world()
  await w.no({ ...w.NEW, from: { creature: 1, whole: true, lab: 1 } }, undefined, /lab must be true/)
  const m = await w.add(), limit = { kind: 'time', minutesPerDay: 60 }
  const id = await w.copy({ model: m.id, limit }, { lab: true }), plain = await w.copy({ model: m.id, limit })
  const lab = (n: number) => byToken(w.models, givenTo(w.models, n)!.token)?.lab === true
  assert.deepEqual([lab(id), lab(plain)], [true, false])
  await w.ok({ do: 'creature-model', creature: id, model: m.id, limit: { ...limit, minutesPerDay: 30 } })
  assert.equal(lab(id), true)
  await w.ok({ do: 'copy-keep', creature: id })
  assert.equal(lab(id), false)
})
