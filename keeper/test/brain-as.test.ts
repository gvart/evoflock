import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { chosenName, cleanName, closeBrain, copyBrain } from '../src/brain-as.ts'
import { badBrain, holdOpen, pauser } from './fixtures/brain.ts'

const me = { uid: process.getuid!(), gid: process.getgid!() }
const world = (how: string) => { const root = mkdtempSync(join(tmpdir(), 'brain-as-')); const dir = mkdtempSync(join(root, 'data-')); badBrain(dir, how); return { root, dir, brain: join(dir, 'brain.db'), to: join(root, 'copy.db') } }

for (const [how, why] of [['a pipe', /not a regular file/], ['a link', /not a regular file/], ['a huge file', /not a database/]] as const) {
  test(`${how} in place of a brain is not copied, and leaves nothing behind`, async () => {
    const w = world(how)
    await assert.rejects(copyBrain(me, w.brain, w.to), why)
    assert.equal(existsSync(w.to), false)
    assert.deepEqual(readdirSync(w.dir), ['brain.db'])
  })
}

test('a copy that the creature pauses is given up in time, and leaves nothing behind', async () => {
  const w = world('a brain')
  await copyBrain(me, w.brain, w.to)
  const done = pauser('copy', w.brain)
  // one that was over before it could be paused does not count
  try { await assert.rejects(async () => { for (;;) await copyBrain(me, w.brain, w.to, 4000) }, /did not answer in time/) } finally { done() }
  assert.equal(existsSync(w.to), false)
  assert.deepEqual(readdirSync(w.dir), ['brain.db'])
})

test('a name is asked for as the creature, for a short time; none comes of a view that never ends', async () => {
  assert.equal(await chosenName(me, world('a brain').dir), 'Moss')
  const w = world('a view')
  const from = Date.now()
  assert.equal(await chosenName(me, w.dir), null)
  assert.ok(Date.now() - from < 8000)
  await assert.rejects(closeBrain(me, w.brain, 1500), /did not answer in time/)
  for (const how of ['a pipe', 'a link', 'a huge file']) assert.equal(await chosenName(me, world(how).dir), null)
})

test('only what choose_name takes is a name', () => {
  assert.deepEqual([' Moss ', 'x'.repeat(41), 'a\nb', '', 7, null].map(cleanName), ['Moss', null, null, null, null, null])
})

test('nothing the creature can read of this process says whose it is', () => {
  const script = /const SCRIPT = `([^]*?)\n`\n/.exec(readFileSync(join(import.meta.dirname, '..', 'src', 'brain-as.ts'), 'utf8'))![1]!
  assert.doesNotMatch(script, /owner|keeper|observ|monitor|watch|recorder|sensor|mirror|seen/i)
})

test('a brain that somebody has open is waited for; whole numbers that are too large for here do not make it unreadable', async () => {
  const w = world('a brain')
  const db = new DatabaseSync(w.brain)
  db.exec('PRAGMA journal_mode = WAL; CREATE TABLE mood (at INTEGER); INSERT INTO mood VALUES (9007199254740993)')
  const done = await holdOpen(w.brain, 1500)
  db.close()
  try { await closeBrain(me, w.brain) } finally { done() }
  assert.deepEqual(readdirSync(w.dir), ['brain.db'])
})

test('a brain of any size is copied; one whose pages lead in circles is given up before it fills the disk', async () => {
  const w = world('a brain')
  const db = new DatabaseSync(w.brain)
  db.exec('CREATE TABLE big (b)')
  for (let i = 0; i < 3; i++) db.exec('INSERT INTO big VALUES (zeroblob(90000000))')
  db.close()
  await copyBrain(me, w.brain, w.to)
  assert.ok(statSync(w.to).size > 256 * 1024 * 1024)
  assert.deepEqual(readdirSync(w.dir), ['brain.db'])
  const l = world('a loop')
  await assert.rejects(copyBrain(me, l.brain, l.to), /too large/)
  assert.equal(existsSync(l.to), false)
  assert.deepEqual(readdirSync(l.dir), ['brain.db'])
})
