import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, renameSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { Chat, type Life } from '../src/chat.ts'
import { pathsOf } from '../src/creatures.ts'
import { lastBirth } from '../src/helper.ts'
import { Jobs } from '../src/jobs.ts'
import { checkNewLife } from '../src/lifecycle.ts'
import { readLives, writeLives } from '../src/lives.ts'
import { readRule, leavesAt } from '../src/temporary.ts'
import { createBrain } from './fixtures/seed.ts'
import { mindWorld } from './fixtures/minds.ts'

const DAY = 86_400_000

async function world() {
  const w = mindWorld()
  const ok = async (cmd: Record<string, unknown>) => { const r = await w.s.handle(cmd); assert.equal(r.ok, true, r.error); return r }
  const no = async (cmd: Record<string, unknown>, status: number, what: RegExp) => { const r = await w.s.handle(cmd); assert.equal(r.ok, false); assert.match(r.error!, what); assert.equal(r.status, status, r.error) }
  /** One that is here for some work, has woken once and rests, with a file at home. */
  const born = async (more: Record<string, unknown> = { temp: 'Plan the trip to Portugal' }) => {
    const id = (await ok({ do: 'creature-new', runtime: 'container', mode: 'with', lifespanDays: null, ...more })).creatureId!
    await lastBirth
    livesIn(id)
    return id
  }
  const livesIn = (id: number) => {
    const p = pathsOf(w.roots, id), brain = join(p.data, 'brain.db')
    if (!existsSync(brain)) createBrain(brain).close()
    const db = new DatabaseSync(brain)
    db.exec("INSERT INTO wakes (kind, reason, started_at, ended_at, status) VALUES ('wake', 'x', 1, 2, 'rested')")
    db.close()
    mkdirSync(join(p.home, 'home'), { recursive: true })
    writeFileSync(join(p.home, 'home', 'route.md'), 'Lisbon, then Porto')
  }
  const lives = (id: number) => readLives(pathsOf(w.roots, id).keeper)
  const sweep = async () => (await ok({ do: 'temp-sweep' })).temporary!
  return { ...w, ok, no, born, livesIn, lives, sweep, now: w.l.now }
}

test('one that is here for some work leaves when that is done, and is erased a month later, with a word a week before', async () => {
  const w = await world(), id = await w.born(), t = w.now.t
  assert.deepEqual(w.lives(id)[0]!.temp, { work: 'Plan the trip to Portugal', since: t })
  await w.ok({ do: 'temp-step', creature: id, leaves: t + DAY })
  assert.deepEqual([w.lives(id)[0]!.temp!.leaves, w.lives(id)[0]!.diedAt], [t + DAY, null])
  // it was written to: it stays on
  await w.ok({ do: 'temp-step', creature: id, leaves: null })
  assert.equal(w.lives(id)[0]!.temp!.leaves, undefined)
  w.now.t = t + DAY
  await w.ok({ do: 'temp-step', creature: id, leaves: t + DAY })
  const over = w.lives(id)[0]!, dir = over.archivePath!
  assert.deepEqual([over.diedAt, over.endReason, over.temp!.work, existsSync(join(dir, 'home', 'route.md'))], [t + DAY, undefined, 'Plan the trip to Portugal', true])
  const key = `${id}-1`
  assert.deepEqual(await w.sweep(), { days: 30, erased: { [key]: over.diedAt! + 30 * DAY }, waits: [] })
  assert.equal(w.lives(id)[0]!.temp!.told, undefined)
  w.now.t = over.diedAt! + 23 * DAY
  await w.sweep()
  assert.equal(w.lives(id)[0]!.temp!.told, w.now.t)
  w.now.t = over.diedAt! + 30 * DAY - 1
  await w.sweep()
  assert.equal(existsSync(dir), true)
  w.now.t++
  assert.deepEqual((await w.sweep()).erased, {})
  const gone = w.lives(id)[0]!
  assert.deepEqual([gone.archivePath, gone.erased, gone.temp!.work, existsSync(dir)], [null, w.now.t, 'Plan the trip to Portugal', false])
  assert.deepEqual(readdirSync(pathsOf(w.roots, id).lives), [], 'nothing is left of it')
  await w.no({ do: 'temp-keep', creature: id, life: 1 }, 409, /was erased/)
  const kin = (await w.ok({ do: 'family-get' })).family!.people.find((p) => p.id === key)!
  assert.deepEqual([kin.kept, kin.erased, kin.temp], [false, gone.erased, 'Plan the trip to Portugal'])
})

test('one that was away for a month is still told a week ahead, also when the rule was just made shorter', async () => {
  const w = await world(), id = await w.born()
  await w.ok({ do: 'temp-end', creature: id })
  assert.equal(w.lives(id)[0]!.endReason, 'ended by you')
  w.now.t += 60 * DAY
  await w.ok({ do: 'temp-rule', days: 7 })
  const from = w.now.t
  assert.equal((await w.sweep()).erased[`${id}-1`], from + 7 * DAY)
  w.now.t = from + 7 * DAY - 1
  await w.sweep()
  assert.ok(w.lives(id)[0]!.archivePath)
  w.now.t++
  await w.sweep()
  assert.equal(w.lives(id)[0]!.archivePath, null)
})

test('nobody else is ever erased: those that live here, were kept, come for tasks or have children, or when the rule is never', async () => {
  const w = await world()
  const plain = await w.born({}), kept = await w.born(), later = await w.born(), called = await w.born(), parent = await w.born(), child = await w.born({})
  await w.ok({ do: 'temp-keep', creature: kept })
  assert.equal(w.lives(kept)[0]!.temp, undefined)
  await w.no({ do: 'temp-end', creature: kept }, 409, /not here only for some work/)
  await w.ok({ do: 'task-set', creature: called, minutes: 5 })
  assert.equal(w.lives(called)[0]!.temp, undefined)
  const k = pathsOf(w.roots, child).keeper
  writeLives(k, readLives(k).map((l) => ({ ...l, parents: [{ creature: parent, lifeId: 1, name: null, version: null }] })))
  for (const id of [plain, kept, called]) await w.ok({ do: 'creature-end', creature: id, confirmName: '', sure: true })
  for (const id of [later, parent]) await w.ok({ do: 'temp-end', creature: id })
  await w.ok({ do: 'temp-keep', creature: later, life: 1 })
  for (let i = 0; i < 3; i++) { w.now.t += 100 * DAY; assert.deepEqual((await w.sweep()).erased, {}) }
  for (const id of [plain, kept, called, later, parent]) assert.ok(existsSync(w.lives(id)[0]!.archivePath!), String(id))
  const other = await w.born()
  await w.ok({ do: 'temp-end', creature: other })
  await w.ok({ do: 'temp-rule', days: null })
  for (let i = 0; i < 3; i++) { w.now.t += 100 * DAY; assert.deepEqual(await w.sweep(), { days: null, erased: {}, waits: [] }) }
  assert.ok(w.lives(other)[0]!.archivePath)
  await w.no({ do: 'temp-rule', days: 1 }, 400, /days must be 7, 30, 90/)
  writeFileSync(join(w.roots.keeperData, 'temporary.json'), 'half a li')
  assert.equal(readRule(w.roots.keeperData), null, 'a rule that cannot be read erases nobody')
})

test('one that is awake finishes first, one on pause waits, and one brought back goes on with its work', async () => {
  const w = await world(), id = await w.born(), p = pathsOf(w.roots, id)
  const sql = (s: string) => { const db = new DatabaseSync(join(p.data, 'brain.db')); try { db.exec(s) } finally { db.close() } }
  sql("INSERT INTO wakes (kind, reason, started_at, status) VALUES ('wake', 'x', 3, 'running')")
  w.now.t += DAY
  await w.ok({ do: 'temp-step', creature: id, leaves: w.now.t })
  assert.equal(w.lives(id)[0]!.diedAt, null)
  sql("UPDATE wakes SET ended_at = 4, status = 'rested'")
  await w.ok({ do: 'pause', creature: id })
  await w.ok({ do: 'temp-step', creature: id, leaves: w.now.t })
  assert.deepEqual([w.lives(id)[0]!.diedAt, w.lives(id)[0]!.temp!.leaves], [null, undefined])
  await w.ok({ do: 'resume', creature: id })
  await w.ok({ do: 'temp-step', creature: id, leaves: w.now.t })
  assert.equal(w.lives(id)[0]!.diedAt, w.now.t)
  await w.no({ do: 'temp-end', creature: id }, 404, /nobody/)
  await w.ok({ do: 'creature-new', mode: 'with', lifespanDays: 90, from: { creature: id, life: 1, back: true } })
  await lastBirth
  const now = w.lives(id).at(-1)!
  assert.deepEqual([now.lifeId, now.temp, now.lifespanDays, now.diesAt], [2, { work: 'Plan the trip to Portugal', since: w.now.t }, null, null])
})

test('an erasing that was cut short is finished', async () => {
  const w = await world(), id = await w.born()
  await w.ok({ do: 'temp-end', creature: id })
  const l = w.lives(id)[0]!, lives = pathsOf(w.roots, id).lives
  renameSync(l.archivePath!, join(lives, '.erasing-1-x'))
  writeLives(pathsOf(w.roots, id).keeper, [{ ...l, archivePath: null, erased: w.now.t, lost: 'x' }])
  await w.sweep()
  assert.deepEqual(readdirSync(lives), [])
})

test('what it is here for is said at its birth, and only a place of its own is given for that', async () => {
  const w = await world(), life = { mode: 'with', lifespanDays: null }
  assert.equal(checkNewLife({ ...life, temp: '  Plan \n the trip ' }).temp, 'Plan the trip')
  for (const bad of [{ temp: '' }, { temp: 'x'.repeat(301) }, { temp: 5 }, { temp: 'x', lifespanDays: 3 }, { temp: 'x', mode: 'alone' }]) assert.throws(() => checkNewLife({ ...life, ...bad }), /temp|here for some work/)
  assert.match((await w.s.handle({ do: 'creature-new', ...life, temp: 'x' })).error!, /a place of its own/)
  assert.match((await w.s.handle({ do: 'creature-new', runtime: 'container', ...life, temp: 'x', from: { creature: 1, whole: true } })).error!, /a copy is not/)
})

test('when it leaves: a day after its result was taken, or two quiet weeks later, and never with open work', () => {
  const t = { work: 'x', since: 0 }, seen = { open: false, took: 0, said: 0, last: 0 }
  assert.equal(leavesAt(t, seen), 15 * DAY)
  assert.equal(leavesAt(t, { ...seen, said: DAY, last: 2 * DAY }), 17 * DAY)
  assert.equal(leavesAt(t, { ...seen, took: 3 * DAY, said: DAY, last: 3 * DAY }), 4 * DAY)
  assert.equal(leavesAt(t, { ...seen, took: 3 * DAY, said: 3 * DAY + 1, last: 3 * DAY }), 18 * DAY + 1, 'it was written to after that')
  assert.equal(leavesAt(t, { ...seen, took: 3 * DAY, open: true }), null)
})

test('what its jobs and its talk say of it', () => {
  const dir = mkdtempSync(join(tmpdir(), 'temp-')), now = { t: 1000 }
  const people = { ids: () => [1, 2], name: (id: number) => ['', 'Alba', 'Moss'][id]!, life: () => ({ id: 1, bornAt: 0, alone: false }) }
  const chat = new Chat(join(dir, 'chat.db'), () => now.t, people), jobs = new Jobs(join(dir, 'jobs.db'), () => now.t, people, () => chat), me: Life = { creature: 1, life: 1 }
  assert.deepEqual([jobs.seenOf(me), chat.lastSaidNear(me)], [{ open: false, took: 0, last: 0 }, 0])
  const j = jobs.give({ text: 'Find a hotel', who: 1 })
  assert.equal(jobs.seenOf(me).open, true)
  jobs.act(me, { do: 'take' }, null)
  now.t = 2000
  jobs.act(me, { do: 'hand_in', text: 'This one' }, null)
  assert.equal(jobs.seenOf(me).open, true, 'its result was not taken yet')
  now.t = 3000
  jobs.good(j.id)
  assert.deepEqual(jobs.seenOf(me), { open: false, took: 3000, last: 3000 })
  const room = chat.openRoom('Trip', [1, 2])
  now.t = 4000
  chat.say(room, { text: 'Thanks' } as never)
  assert.deepEqual([chat.lastSaidNear(me), chat.lastSaidTo(1)], [4000, 0])
  assert.deepEqual(jobs.seenOf({ creature: 2, life: 1 }), { open: false, took: 0, last: 0 })
})
