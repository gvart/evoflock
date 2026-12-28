import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { openBrain } from '../src/brain-read.ts'
import { createBrain } from './fixtures/seed.ts'
import { familyOf } from '../src/family.ts'
import { pictureLeft, picturesLeft } from '../src/life-pictures.ts'
import { toldFamily } from '../src/lifecycle.ts'
import { lifespanMentions, readLives, review, summary, writeLives, type LifeEntry } from '../src/lives.ts'

const DAY = 86_400_000
const HOUR = 3_600_000
const BORN = Date.UTC(2026, 11, 1, 10)

function lived(): { dir: string; brain: string; entry: LifeEntry } {
  const dir = mkdtempSync(join(tmpdir(), 'lives-'))
  const brain = join(dir, 'brain.db')
  const db = createBrain(brain, { wal: false })
  const wake = db.prepare("INSERT INTO wakes (reason, started_at, ended_at, status, note, kind) VALUES (?, ?, ?, 'rested', ?, ?)")
  wake.run('birth', BORN, BORN + 2 * HOUR, 'I made a garden file.', 'wake')
  wake.run('alarm', BORN + 5 * HOUR, BORN + 6 * HOUR, 'Only two days left, so I finished it.', 'wake')
  wake.run('sleep', BORN + 14 * HOUR, BORN + 14.5 * HOUR, null, 'sleep')
  wake.run('alarm', BORN + DAY + HOUR, BORN + DAY + 3 * HOUR, 'Goodbye, garden.', 'wake')
  const node = db.prepare("INSERT INTO nodes (kind, text, created_at, archived) VALUES (?, ?, ?, 0)")
  node.run('belief', 'Gardens need patience.', BORN + HOUR)
  node.run('belief', 'Endings make things clear.', BORN + DAY + 2 * HOUR)
  node.run('episode', 'I learned that I will die after day 2.', BORN + HOUR)
  db.prepare("INSERT INTO revisions (node_id, before, after, why, at) VALUES (1, 'Gardens need patience.', 'Gardens need patience and light.', 'saw more', ?)").run(BORN + DAY + 2 * HOUR)
  db.prepare("UPDATE nodes SET text = 'Gardens need patience and light.' WHERE id = 1").run()
  db.prepare("INSERT INTO goals (text, status, created_at) VALUES ('garden', 'done', ?), ('song', 'active', ?)").run(BORN, BORN)
  db.prepare("INSERT INTO messages (direction, text, at) VALUES ('out', 'Hello. Is this my whole life?', ?), ('out', 'Nice weather.', ?)").run(BORN + HOUR, BORN + 5 * HOUR)
  db.prepare("INSERT INTO mood (at, label, valence) VALUES (?, 'glad', 0.6), (?, 'calm', -0.2)").run(BORN + HOUR, BORN + DAY + HOUR)
  db.close()
  mkdirSync(join(dir, 'journal'))
  writeFileSync(join(dir, 'journal', '2026-12-01.jsonl'), [
    { at: BORN + HOUR, type: 'model-tool_call', payload: { name: 'Write', input: { file_path: '/home/creature/home/garden.md' } } },
    { at: BORN + 5 * HOUR, type: 'model-tool_call', payload: { name: 'Edit', input: { file_path: '/home/creature/home/garden.md' } } },
    { at: BORN + 5 * HOUR, type: 'model-tool_call', payload: { name: 'Write', input: { file_path: '/home/creature/home/song.txt' } } },
    { at: BORN + 5 * HOUR, type: 'model-tool_call', payload: { name: 'Bash', input: { command: 'ls' } } },
  ].map((e) => JSON.stringify(e)).join('\n') + '\n')
  const entry: LifeEntry = { lifeId: 2, name: 'Moss', bornAt: BORN, lifespanDays: 2, diesAt: BORN + 2 * DAY, mode: 'alone', diedAt: BORN + 2 * DAY, lastWords: 'Goodbye, garden.', archivePath: dir }
  return { dir, brain, entry }
}

test('readLives reads lives.json and skips what is not a life', () => {
  const dir = mkdtempSync(join(tmpdir(), 'lives-'))
  assert.deepEqual(readLives(dir), [])
  writeFileSync(join(dir, 'lives.json'), JSON.stringify([{ lifeId: 1, name: 'Wren', bornAt: 1, lifespanDays: null, diesAt: null, mode: 'with', diedAt: null, lastWords: null, archivePath: null }, { lifeId: 'x' }]))
  assert.equal(readLives(dir).length, 1)
})

test('lifespan mentions are a plain keyword match over what it said, its notes and its memories, with the day', () => {
  const { brain, entry } = lived()
  const m = lifespanMentions(brain, entry)
  assert.deepEqual(m.map((x) => [x.day, x.source, x.text]), [
    [1, 'said', 'Hello. Is this my whole life?'],
    [1, 'memory', 'I learned that I will die after day 2.'],
    [1, 'note', 'Only two days left, so I finished it.'],
  ])
})

test('a life sums up: wakes a day, projects, mentions, beliefs revised, last mood and words', () => {
  const { brain, entry } = lived()
  assert.deepEqual(summary(brain, entry, BORN + 3 * DAY), {
    ...entry, endReason: null, toldDays: 2, alive: false, lastMood: -0.2, wakesPerDay: 1.5, projectsStarted: 2, projectsFinished: 1, lifespanMentions: 3, beliefsRevised: 1, leads: null,
  })
})

test('the look back has the five numbers, one row per day, beliefs then and at the end', () => {
  const { brain, entry } = lived()
  const r = review(brain, entry, BORN + 3 * DAY)
  assert.deepEqual(r.numbers, { wakes: 3, hoursAwake: 5, files: 2, projectsFinished: 1, memories: 3 })
  assert.deepEqual(r.days, [
    { day: 1, date: '2026-12-01', wakes: 2, longSleep: true, mood: 0.6, moment: { at: BORN + 6 * HOUR, text: 'Only two days left, so I finished it.', from: 'wake' } },
    { day: 2, date: '2026-12-02', wakes: 1, longSleep: false, mood: -0.2, moment: { at: BORN + DAY + 3 * HOUR, text: 'Goodbye, garden.', from: 'wake' } },
  ])
  assert.deepEqual(r.beliefsFirst, [{ id: 1, text: 'Gardens need patience.' }])
  assert.deepEqual(r.beliefsLast, [{ id: 1, text: 'Gardens need patience and light.' }, { id: 2, text: 'Endings make things clear.' }])
  assert.equal(r.lastWords, 'Goodbye, garden.')
  assert.equal(r.lifespanMentions!.length, 3)
  assert.equal(r.life.lifeId, 2)
})

test('the moment of a day is the memory it felt most about, of those it lived', () => {
  const { brain, entry } = lived()
  const db = new DatabaseSync(brain), add = db.prepare("INSERT INTO nodes (kind, text, created_at, valence, source_wake) VALUES (?, ?, ?, ?, ?)")
  add.run('episode', 'It rained.', BORN + HOUR, 0.1, 1); add.run('person', 'Vera came and laughed.', BORN + 2 * HOUR, 0.8, 1); add.run('episode', 'The gate broke.', BORN + 3 * HOUR, -0.5, 1)
  add.run('belief', 'Rain is best.', BORN + 3 * HOUR, 1, 1); add.run('episode', 'Another life remembered.', BORN, 1, null)
  db.close()
  assert.deepEqual(review(brain, entry, BORN + 3 * DAY).days.map((d) => [d.moment!.text, d.moment!.from]), [['Vera came and laughed.', 'memory'], ['Goodbye, garden.', 'wake']])
})

test('pictures of a life that is over: from its home and its canvas, the newest first, and nothing by a link or hidden', async () => {
  const { dir } = lived(), put = (p: string, at: number, text = p) => { mkdirSync(join(dir, p, '..'), { recursive: true }); writeFileSync(join(dir, p), text); utimesSync(join(dir, p), at, at) }
  put('home/birds/owl.png', 10); put('canvas/moon.JPG', 20); put('home/notes.md', 30); put('home/node_modules/x/a.png', 30); put('home/.hidden/a.png', 30); put('secret.png', 30); put('home/page.svg', 30)
  symlinkSync(join(dir, 'secret.png'), join(dir, 'home', 'link.png')); mkdirSync(join(dir, 'other')); put('other/in.png', 1); symlinkSync(join(dir, 'other'), join(dir, 'home', 'way'))
  assert.deepEqual(await picturesLeft(dir), { pictures: [{ path: 'canvas/moon.JPG', at: 20_000, size: 15 }, { path: 'home/birds/owl.png', at: 10_000, size: 18 }], more: false })
  assert.deepEqual([(await pictureLeft(dir, 'home/birds/owl.png'))!.data.toString(), (await pictureLeft(dir, 'canvas/moon.JPG'))!.type], ['home/birds/owl.png', 'image/jpeg'])
  for (const p of ['secret.png', 'home/link.png', 'home/way/in.png', 'home/notes.md', 'home/../secret.png', '/etc/x.png', 'home/.hidden/a.png', 'home/page.svg', 'home', null]) assert.equal(await pictureLeft(dir, p), null, String(p))
  assert.deepEqual(await picturesLeft(join(dir, 'nowhere')), { pictures: [], more: false })
})

test('a creature that was told of its family keeps that, also after its life', () => {
  const dir = mkdtempSync(join(tmpdir(), 'lives-'))
  assert.throws(() => toldFamily(dir, 5), /nobody lives here/)
  const l: LifeEntry = { lifeId: 2, name: 'Moss', bornAt: 1, lifespanDays: null, diesAt: null, mode: 'with', diedAt: null, lastWords: null, archivePath: null }
  writeLives(dir, [{ ...l, lifeId: 1, diedAt: 1 }, l])
  toldFamily(dir, 5)
  assert.deepEqual(readLives(dir).map((x) => x.toldFamily), [undefined, 5])
  assert.deepEqual(familyOf(readLives(dir).map((life) => ({ creature: 1, life, body: null }))).people.map((p) => p.told).sort(), [5, null])
})

test('however many memories a life has, it is summed up; what is said of its lifespan is read in parts', () => {
  const { brain, entry } = lived()
  const db = new DatabaseSync(brain)
  db.exec(`WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 60000) INSERT INTO nodes (kind, text, created_at) SELECT 'episode', 'a memory ' || i || hex(zeroblob(150)), ${BORN} FROM n`)
  db.close()
  assert.equal(summary(brain, entry, BORN + 3 * DAY).lifespanMentions, 3)
  assert.equal(review(brain, entry, BORN + 3 * DAY).lifespanMentions!.length, 3)
})

test('a life whose mentions cannot be read is summed up without them', () => {
  const { brain, entry } = lived()
  const db = new DatabaseSync(brain); db.exec('ALTER TABLE messages RENAME TO letters'); db.close()
  const s = summary(brain, entry, BORN + 3 * DAY)
  assert.deepEqual([s.lifespanMentions, s.projectsStarted], [null, 2])
  assert.equal(review(brain, entry, BORN + 3 * DAY).lifespanMentions, null)
})

test('a brain that takes long for each answer is not read for longer than a page may take', () => {
  const { brain, entry } = lived()
  const db = new DatabaseSync(brain)
  db.exec(`ALTER TABLE messages RENAME TO letters; CREATE VIEW messages AS WITH RECURSIVE m(id) AS (SELECT 1 UNION ALL SELECT id + 1 FROM m LIMIT 100000)
    SELECT id, 'out' AS direction, 'x' AS text, 1 AS at FROM m WHERE (SELECT max(i) FROM (WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 400000) SELECT i FROM n)) > 0`)
  db.close()
  const from = performance.now()
  const r = review(brain, entry, BORN + 3 * DAY)
  assert.deepEqual([r.lifespanMentions, r.life.lifespanMentions, r.life.projectsStarted], [null, null, 2])
  assert.ok(performance.now() - from < 5000, `${performance.now() - from} ms`)
  // and what it took is charged: it can be asked for that long only a few times a minute. The same question again would cost nothing
  const more = performance.now(); let n = 0
  try { for (; n < 200; n++) { const b = openBrain(brain); b.prepare(`SELECT count(*) + ${n} AS n FROM messages`).get() } } catch { /* it rests */ }
  assert.ok(n < 200 && performance.now() - more < 15_000, `${performance.now() - more} ms`)
})
