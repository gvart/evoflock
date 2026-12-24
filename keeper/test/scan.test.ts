import { test } from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { openBrain } from '../src/brain-read.ts'
import { scanOf } from '../src/scan.ts'
import { MIGRATIONS } from './fixtures/brain-schema.ts'
import { migrations } from '../../engine/src/db.ts'
import { makeWorld, PASSWORD } from './fixtures/seed.ts'

const DAY = 86_400_000

test('topics with their sizes on every day of its life; a fresh brain and one of an older engine are read too', async () => {
  const w = await makeWorld({ seed: false })
  try {
    const now = w.now.t, t = (days: number) => now - days * DAY
    const db = w.brain()
    db.exec("INSERT INTO wakes (id, reason, started_at) VALUES (1, 'x', 0); INSERT INTO topics (id, name, place, created_at) VALUES (1, 'Birds', 0, 0), (2, 'Clocks', 3, 0)")
    const node = (id: number, topic: number | null, kind: string, made: number, strength: number, archivedAt: number | null = null) => db.prepare('INSERT INTO nodes (id, topic, kind, text, created_at, decayed_at, strength, archived, archived_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').run(id, topic, kind, `m${id}`, made, archivedAt === null ? now : null, strength, archivedAt === null ? 0 : 1, archivedAt)
    node(1, 1, 'belief', t(30), 0.9)
    node(2, 1, 'episode', t(30), 0.12) // two or three nights left
    node(3, 2, 'episode', t(20), 0.09, t(5)) // faded away
    node(4, 2, 'episode', t(20), 0.5, t(15)) // folded into 5
    node(5, null, 'episode', t(15), 0.5)
    const moved = db.prepare("INSERT INTO changes (at, subject, subject_id, action) VALUES (?, 'node', ?, ?)")
    for (const [at, id, what] of [[t(15), 4, 'merged'], [t(12), 3, 'archived'], [t(11), 3, 'restored'], [t(5), 3, 'archived']] as const) moved.run(at, String(id), what)
    db.prepare('INSERT INTO wake_uses VALUES (1, 1, ?)').run(t(3))
    db.close()
    const read = openBrain(w.brainPath)
    const s = scanOf(read, now)
    read.close()
    assert.deepEqual(s.topics, [
      { id: 1, name: 'Birds', place: 0, memories: 2, used: 1, fading: 1, beliefs: 1 },
      { id: 2, name: 'Clocks', place: 3, memories: 0, used: 0, fading: 0, beliefs: 0 },
    ])
    assert.deepEqual([s.believes, s.remembers, s.fading, s.unsorted, s.days.length, s.days.at(-1)!.at], [1, 2, 1, 1, 31, now])
    const day = (n: number) => { const d = s.days.at(-1 - n)!; return [d.believes, d.remembers, d.fading, ...d.topics.map((x) => `${x.memories}/${x.used}/${x.fading}`)] }
    assert.deepEqual(day(30), [1, 1, 0, '2/2/0', '0/0/0'])
    assert.deepEqual(day(18), [1, 3, 1, '2/0/0', '2/2/1'])
    assert.deepEqual(day(13), [1, 3, 1, '2/0/0', '1/0/1'])
    assert.deepEqual(day(12), [1, 2, 0, '2/0/0', '0/0/0'])
    assert.deepEqual(day(10), [1, 3, 1, '2/0/0', '1/0/1'])

    const cookie = (await fetch(w.base + '/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: PASSWORD }) })).headers.get('set-cookie')!.split(';')[0]!
    const get = async (p: string) => (await (await fetch(w.base + p, { headers: { cookie } })).json()) as any
    assert.deepEqual(await get('/api/brain/topics'), { brain: 'ok', ...JSON.parse(JSON.stringify(s)) })
    assert.deepEqual((await get('/api/brain')).nodes.map((n: any) => [n.id, n.topic]).sort(), [[1, 1], [2, 1], [3, 2], [4, 2], [5, null]])
    assert.equal((await fetch(w.base + '/api/brain/topics')).status, 401)

    const old = join(w.dir, 'old.db')
    const o = new DatabaseSync(old)
    for (const sql of MIGRATIONS.slice(0, 5)) o.exec(sql)
    o.prepare("INSERT INTO nodes (kind, text, created_at) VALUES ('belief', 'x', ?)").run(t(2))
    o.close()
    const before = openBrain(old), b = scanOf(before, now)
    before.close()
    assert.deepEqual([b.topics, b.unsorted, b.believes, b.days.length], [null, 1, 1, 3])
    const empty = join(w.dir, 'empty.db')
    const e = new DatabaseSync(empty)
    for (const sql of MIGRATIONS) e.exec(sql)
    e.close()
    const none = openBrain(empty)
    assert.deepEqual(scanOf(none, now).days.map((d) => d.believes), [0])
    none.close()
  } finally { await w.close() }
})

test('the brain that tests are made with has the tables of the engine', () => {
  const tables = (list: string[]) => { const db = new DatabaseSync(':memory:'); for (const sql of list) db.exec(sql); return db.prepare("SELECT name, sql FROM sqlite_schema ORDER BY name").all() }
  assert.deepEqual(tables(MIGRATIONS), tables(migrations))
})
