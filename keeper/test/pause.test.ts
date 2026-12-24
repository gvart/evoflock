import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { handle, type HelperEnv } from '../src/helper.ts'
import { birth, checkDeath, checkNewLife, endNow, startBirth, DAY_FILE, DEATH_GRACE, type NewLife } from '../src/lifecycle.ts'
import { readLives } from '../src/lives.ts'
import { lifeAt, readPause } from '../src/pause.ts'
import { makeWorld, PASSWORD, T0 } from './fixtures/seed.ts'
import { lifeWorld, T } from './fixtures/life.ts'

const MIN = 60_000, HOUR = 60 * MIN, DAY = 24 * HOUR

const life = (e: { keeperData: string }) => readLives(e.keeperData)[0]!

/** A creature that lives for `days`, and the helper that acts on it. */
async function living(days: number | null = 10, more: Partial<NewLife> = {}) {
  const w = lifeWorld(), { e } = w
  const n: NewLife = { lifespanDays: days, mode: 'with', ...more }
  await birth(e, n, await startBirth(e, n))
  const env: HelperEnv = { dataDir: e.dataDir, backupDir: e.backupDir, creatureHome: e.creatureHome, service: () => {}, isEnabled: () => true, clock: e.clock, owner: e.owner, life: { keeperData: e.keeperData, livesDir: e.livesDir, ops: e.ops } }
  const flag = join(e.dataDir, 'control', 'pause')
  return { ...w, env, flag, do: (c: object) => handle(c, env), told: () => JSON.parse(readFileSync(join(e.dataDir, 'life.json'), 'utf8')) }
}

test('days on pause are no days of its life: the end moves by as long as the pause took', async () => {
  const w = await living()
  w.now.t = T + 2 * DAY
  assert.deepEqual(await w.do({ do: 'pause' }), { ok: true })
  assert.deepEqual(readPause(w.e.keeperData), { lifeId: 1, at: T + 2 * DAY, until: null })
  // its first end passes, and it is not over
  w.now.t = T + 32 * DAY
  assert.deepEqual(await w.do({ do: 'life-check' }), { ok: true, note: 'alive' })
  assert.equal(life(w.e).diesAt, T + 10 * DAY, 'written once the pause is over')
  assert.equal(lifeAt(life(w.e), readPause(w.e.keeperData), w.now.t).diesAt, T + 40 * DAY)
  assert.deepEqual(await w.do({ do: 'resume' }), { ok: true })
  assert.deepEqual([existsSync(w.flag), readPause(w.e.keeperData)], [false, null])
  assert.deepEqual([life(w.e).diesAt, life(w.e).pausedMs], [T + 40 * DAY, 30 * DAY])
  assert.deepEqual([w.told().diesAt, w.told().pausedMs], [T + 40 * DAY, 30 * DAY])
  // a second one adds to the first; resuming one that is not on pause changes nothing
  await w.do({ do: 'pause' }); w.now.t += DAY; await w.do({ do: 'resume' })
  w.now.t += DAY; await w.do({ do: 'resume' })
  assert.deepEqual([life(w.e).diesAt, life(w.e).pausedMs], [T + 41 * DAY, 31 * DAY])
  w.now.t = T + 41 * DAY + DEATH_GRACE
  assert.equal((await w.do({ do: 'life-check' })).note, 'died')
  assert.deepEqual([readLives(w.e.keeperData)[0]!.pausedMs, readLives(w.e.keeperData)[0]!.diesAt], [31 * DAY, T + 41 * DAY])
})

test('a pause until a time ends by itself; it can be given another end, and none', async () => {
  const w = await living()
  for (const until of [T, T - 1, T + 11 * 365 * DAY, 1.5, 'tomorrow']) assert.equal((await w.do({ do: 'pause', until })).ok, false, String(until))
  assert.equal(existsSync(w.flag), false)
  await w.do({ do: 'pause', until: T + DAY })
  w.now.t = T + HOUR
  await w.do({ do: 'pause', until: T + 3 * DAY })
  assert.deepEqual(readPause(w.e.keeperData), { lifeId: 1, at: T, until: T + 3 * DAY }, 'it began when it began')
  w.now.t = T + 3 * DAY - MIN
  await w.do({ do: 'life-check' })
  assert.equal(existsSync(w.flag), true)
  w.now.t = T + 3 * DAY
  await w.do({ do: 'life-check' })
  assert.deepEqual([existsSync(w.flag), life(w.e).diesAt], [false, T + 13 * DAY])
  assert.equal(w.notes.filter((n) => /pause is over/.test(n)).length, 1)
  await w.do({ do: 'pause', until: w.now.t + DAY }); await w.do({ do: 'pause' })
  w.now.t += 5 * DAY
  await w.do({ do: 'life-check' })
  assert.equal(existsSync(w.flag), true, 'it has no end any more')
})

test('a pause that somebody took away without a word still gives back its days', async () => {
  const w = await living()
  await w.do({ do: 'pause', until: T + 9 * DAY })
  rmSync(w.flag)
  w.now.t = T + 2 * DAY
  assert.equal(await checkDeath(w.e), 'alive')
  assert.deepEqual([readPause(w.e.keeperData), life(w.e).diesAt], [null, T + 12 * DAY])
  assert.equal(w.notes.some((n) => /pause is over/.test(n)), false, 'not as it was set')
})

test('ending a pause that was cut short is finished by the next check, and counts once', async () => {
  const w = await living()
  await w.do({ do: 'pause' })
  w.now.t = T + 2 * DAY
  // the record is written, the lives file too, and then the power went
  const p = readPause(w.e.keeperData)!, after = { diesAt: T + 12 * DAY, pausedMs: 2 * DAY }
  writeFileSync(join(w.e.keeperData, 'pause.json'), JSON.stringify({ ...p, after }))
  writeFileSync(join(w.e.keeperData, 'lives.json'), JSON.stringify([{ ...life(w.e), ...after }]))
  w.now.t += HOUR
  await checkDeath(w.e)
  assert.deepEqual([existsSync(w.flag), readPause(w.e.keeperData), life(w.e).diesAt, w.told().diesAt], [false, null, T + 12 * DAY, T + 12 * DAY])
})

test('one on pause can still be ended by hand, and the next one is not on pause', async () => {
  const w = await living(null)
  w.now.t = T + DAY; await w.do({ do: 'pause' }); w.now.t = T + 4 * DAY
  await endNow(w.e, 'life 1')
  assert.deepEqual([readLives(w.e.keeperData)[0]!.pausedMs, readPause(w.e.keeperData)], [3 * DAY, null])
})

test('what it changed in life.json does not count, and an unreadable one stops nothing', async () => {
  const w = await living()
  await w.do({ do: 'pause' })
  writeFileSync(join(w.e.dataDir, 'life.json'), 'not json')
  w.now.t = T + DAY
  assert.deepEqual(await w.do({ do: 'resume' }), { ok: true })
  assert.equal(life(w.e).diesAt, T + 11 * DAY)
})

test('on call and more than 8 parts need an engine that knows them; one that lives alone is never on call', async () => {
  const day = Array.from({ length: 24 }, (_, i) => ({ start: `${String(i).padStart(2, '0')}:00`, end: `${String((i + 1) % 24).padStart(2, '0')}:00`, kind: i < 8 ? 'sleep' : i % 2 ? 'work' : 'rest' }))
  const w = await living()
  const limits = () => JSON.parse(readFileSync(join(w.e.dataDir, 'control', 'limits.json'), 'utf8'))
  assert.deepEqual(await w.do({ do: 'settings', set: { onCall: true, schedule: day } }), { ok: true })
  assert.deepEqual([limits().onCall, limits().schedule.length], [true, 17])
  assert.equal((await w.do({ do: 'settings-get' })).settings!.onCall, true)
  rmSync(join(w.e.creatureHome, 'engine', DAY_FILE))
  const before = limits()
  for (const set of [{ onCall: true }, { schedule: day }]) {
    const r = await w.do({ do: 'settings', set })
    assert.deepEqual([r.ok, r.status], [false, 409]); assert.match(r.error!, /older engine/)
  }
  assert.deepEqual(limits(), before)
  assert.equal((await w.do({ do: 'settings', set: { onCall: false, schedule: [{ start: '08:00', end: '22:00', kind: 'anything' }, { start: '22:00', end: '08:00', kind: 'sleep' }] } })).ok, true)
  const alone = await living(10, { mode: 'alone' })
  assert.match((await alone.do({ do: 'settings', set: { onCall: true } })).error!, /on its own/)
})

test('a first task is given at birth; an engine from before it is told in a message', async () => {
  const w = await living(10, { task: 'Draw a map.' })
  assert.equal(w.told().task, 'Draw a map.')
  assert.equal(existsSync(join(w.e.dataDir, 'control', 'inbox')), false, 'no message says it again')
  const o = lifeWorld(), fresh = o.e.ops.freshEngine
  o.e.ops.freshEngine = (dir) => { fresh(dir); rmSync(join(dir, DAY_FILE)) }
  const n = checkNewLife({ lifespanDays: 10, mode: 'with', task: ' Draw a map. ', firstMessage: 'Hello' })
  await birth(o.e, n, await startBirth(o.e, n))
  assert.equal('task' in JSON.parse(readFileSync(join(o.e.dataDir, 'life.json'), 'utf8')), false)
  const inbox = join(o.e.dataDir, 'control', 'inbox')
  assert.deepEqual(readdirSync(inbox).sort().map((f) => JSON.parse(readFileSync(join(inbox, f), 'utf8')).text), ['This is for you to do first: Draw a map.', 'Hello'])
  assert.equal('task' in checkNewLife({ lifespanDays: 1, mode: 'with', task: '  ' }), false)
  for (const task of [1, 'x'.repeat(2001)]) assert.throws(() => checkNewLife({ lifespanDays: 1, mode: 'with', task }), /task/)
})

test('the page: when a pause ends, its days as they are lived, and being on call', async () => {
  const w = await makeWorld({ web: (dir) => ({ keeperData: dir, creatureData: dir }) })
  try {
    mkdirSync(join(w.dir, 'control'), { recursive: true })
    const put = (f: string, v: unknown) => writeFileSync(join(w.dir, f), JSON.stringify(v))
    put('lives.json', [{ lifeId: 1, name: 'Wren', bornAt: T0 - 5 * DAY, lifespanDays: 10, diesAt: T0 + 5 * DAY, diedAt: null, mode: 'with', archivePath: null, lastWords: null }])
    const cookie = (await fetch(w.base + '/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: PASSWORD }) })).headers.get('set-cookie')!.split(';')[0]!
    const now = async () => (await (await fetch(w.base + '/api/now', { headers: { cookie } })).json()) as any
    const order = async (c: object) => (await fetch(w.base + '/api/command', { method: 'POST', headers: { cookie, origin: w.base, 'content-type': 'application/json' }, body: JSON.stringify(c) })).status
    const ev = (type: string) => w.log.append({ at: w.now.t, wakeId: null, source: 'creature', type, payload: {} })
    const until = T0 + 3 * DAY
    assert.equal(await order({ do: 'pause', until }), 200)
    assert.deepEqual(w.sent.at(-1), { do: 'pause', until })
    put('pause.json', { lifeId: 1, at: T0, until })
    writeFileSync(join(w.dir, 'control', 'pause'), '')
    ev('paused')
    const first = await now()
    assert.deepEqual(first.pause, { at: T0, byOwner: true, until })
    w.now.t = T0 + 2 * DAY
    const later = await now()
    assert.deepEqual([later.creature.day, later.creature.daysLeft], [first.creature.day, first.creature.daysLeft])
    // it ends by itself, and that is no alarm
    w.now.t = until; writeFileSync(join(w.dir, 'pause.json'), ''); rmSync(join(w.dir, 'control', 'pause')); ev('resumed')
    assert.deepEqual([(await now()).pause, (await now()).alerts.some((a: any) => a.kind === 'pause-undone')], [null, false])
    // one that is taken away before its time is
    await order({ do: 'pause', until: until + DAY }); ev('paused'); w.now.t += HOUR; ev('resumed')
    assert.equal((await now()).alerts.some((a: any) => a.kind === 'pause-undone'), true)
    assert.equal((await now()).onCall, false)
    put('control/limits.json', { onCall: true })
    const db = w.brain(); db.exec("UPDATE wakes SET status = 'rested', ended_at = COALESCE(ended_at, started_at)"); db.close()
    assert.deepEqual([(await now()).onCall, (await now()).nextWakeAt], [true, null])
    put('life.json', { mode: 'alone' })
    assert.equal((await now()).onCall, false)
  } finally { await w.close() }
})
