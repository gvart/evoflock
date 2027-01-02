import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { pathsOf } from '../src/creatures.ts'
import { lastBirth } from '../src/helper.ts'
import { readLives } from '../src/lives.ts'
import { lockOf } from '../src/lock.ts'
import { readOnTask, waitsForYou, waitsIn } from '../src/on-task.ts'
import { readPause } from '../src/pause.ts'
import { LARGE_FROM_MB, readRoom } from '../src/room.ts'
import { totalmem } from 'node:os'
import { T } from './fixtures/life.ts'
import { mindWorld } from './fixtures/minds.ts'

const DAY = 86_400_000, MIN = 60_000
/** Creature 2 has lived here for a while, and can be called for tasks. */
async function world(lifespanDays: number | null = 30) {
  const w = mindWorld()
  const sql = <R>(id: number, fn: (db: DatabaseSync) => R): R => { const db = new DatabaseSync(id === 1 ? w.brain : join(w.dataOf(id), 'brain.db')); try { return fn(db) } finally { db.close() } }
  sql(1, (db) => db.exec(`INSERT INTO wakes (id, reason, started_at, ended_at, status) VALUES (1, 'birth', ${T}, ${T}, 'rested');
    INSERT INTO nodes (id, kind, text, created_at, strength, source_wake) VALUES (1, 'skill', 'I check numbers.', ${T}, 0.8, 1);
    INSERT INTO identity (version, text, created_at) VALUES (1, 'I am Moss.', ${T});
    INSERT INTO state (key, value) VALUES ('name', 'Moss'), ('born', '1')`))
  const ok = async (cmd: Record<string, unknown>) => { const r = await w.s.handle(cmd); assert.equal(r.ok, true, r.error); return r }
  const no = async (cmd: Record<string, unknown>, status: number, what: RegExp) => { const r = await w.s.handle(cmd); assert.equal(r.ok, false); assert.match(r.error!, what); assert.equal(r.status, status, r.error) }
  const id = (await ok({ do: 'creature-new', runtime: 'container', mode: 'with', lifespanDays, from: { creature: 1, whole: true } })).creatureId!
  await lastBirth
  const p = pathsOf(w.roots, id), note = join(p.home, 'home', 'note.md')
  mkdirSync(join(p.home, 'home'), { recursive: true })
  writeFileSync(note, 'as it was')
  const task = () => readOnTask(p.keeper, readLives(p.keeper).at(-1)!.lifeId)
  const step = (work: boolean, more: object = {}) => ok({ do: 'task-step', creature: id, work, ...more })
  const texts = () => sql(id, (db) => db.prepare('SELECT text FROM nodes ORDER BY id').all().map((r) => String(r.text)))
  let wake = 10
  const wakes = (s: string, status = 'rested') => sql(id, (db) => db.exec(`INSERT INTO wakes (id, reason, started_at, ended_at, status) VALUES (${++wake}, 'job', ${T}, ${status === 'running' ? 'NULL' : T}, '${status}'); ${s}`))
  const up = () => w.host.pidOf(id) !== null
  return { ...w, ok, no, id, p, note, task, step, texts, wakes, up, sql, life: () => readLives(p.keeper).at(-1)! }
}
const LEARNS = `INSERT INTO nodes (kind, text, created_at) VALUES ('episode', 'I saw an invoice.', ${T})`

test('it is gone until a job waits for it, starts the same each time, and is gone again once that is done', async () => {
  const w = await world()
  await w.ok({ do: 'copy-keep', creature: w.id })
  await w.ok({ do: 'task-set', creature: w.id, minutes: 15 })
  assert.deepEqual([w.task()!.ready, w.up()], [false, true])
  await w.step(false)
  assert.deepEqual([w.task()!.ready, w.task()!.gone, w.up()], [true, true, false])
  assert.deepEqual([lockOf(join(w.p.keeper, 'backups'))!.how, lockOf(join(w.p.keeper, 'backups'))!.home], ['all', true])
  assert.ok(readPause(w.p.keeper), 'no day of its life goes by')
  const dies = w.life().diesAt!
  for (const t of [1, 2]) {
    w.l.now.t += 3 * DAY
    await w.step(true)
    assert.deepEqual([w.up(), w.task()!.gone, readPause(w.p.keeper)], [true, false, null], `time ${t}`)
    assert.equal(w.life().diesAt, dies + t * 3 * DAY)
    w.wakes(LEARNS, 'running')
    writeFileSync(w.note, 'scribbled on')
    await w.step(true)
    w.sql(w.id, (db) => db.exec("UPDATE wakes SET status = 'rested', ended_at = started_at WHERE status = 'running'"))
    await w.step(false)
    assert.deepEqual([w.up(), w.task()!.gone], [false, true])
    assert.deepEqual(w.texts(), ['I check numbers.'])
    assert.equal(readFileSync(w.note, 'utf8'), 'as it was')
  }
  // its days there are still known
  assert.equal(w.sql(w.id, (db) => db.prepare("SELECT count(*) AS n FROM wakes WHERE reason = 'job'").get()!.n), 2)
  await w.step(false)
  assert.equal(w.up(), false)
  // nobody else wakes it or lets it change
  for (const c of [{ do: 'wake-now' }, { do: 'resume' }, { do: 'pause', until: w.l.now.t + DAY }, { do: 'lock-set', how: null }, { do: 'settings', set: { onCall: false } }]) await w.no({ ...c, creature: w.id }, 409, /only comes for tasks/)
})

test('it lives here again as it did before', async () => {
  const w = await world()
  await w.ok({ do: 'copy-keep', creature: w.id })
  await w.ok({ do: 'task-set', creature: w.id, minutes: 5 })
  await w.step(true)
  await w.no({ do: 'task-set', creature: w.id, minutes: null }, 409, /at a task now/)
  await w.step(false)
  await w.ok({ do: 'task-set', creature: w.id, minutes: null })
  assert.deepEqual([w.task(), w.up(), readPause(w.p.keeper), lockOf(join(w.p.keeper, 'backups'))], [null, true, null, undefined])
  assert.equal((await w.ok({ do: 'settings-get', creature: w.id })).settings!.onCall, false)
  await w.step(false)
  assert.equal(w.up(), true)
})

test('one that does not stop is sent to rest, and then stopped; what a cut off wake did to it is gone', async () => {
  const w = await world()
  await w.ok({ do: 'copy-keep', creature: w.id })
  await w.ok({ do: 'task-set', creature: w.id, minutes: 5 })
  await w.step(true)
  w.wakes(LEARNS, 'running')
  await w.step(false)
  assert.equal(w.up(), true, 'it may say a last word')
  await w.step(false, { cut: true })
  w.l.now.t += 30_000
  await w.step(false)
  assert.equal(w.up(), true)
  w.l.now.t += MIN
  const was = console.error
  console.error = () => {}
  try { await w.step(false) } finally { console.error = was }
  assert.deepEqual([w.up(), w.task()!.gone, w.texts()], [false, true, ['I check numbers.']])
})

test('its life can be ended while it is gone, and it is kept like any other', async () => {
  const w = await world()
  await w.ok({ do: 'copy-keep', creature: w.id })
  await w.ok({ do: 'task-set', creature: w.id, minutes: 5 })
  await w.step(false)
  await w.ok({ do: 'creature-end', creature: w.id, confirmName: 'Moss' })
  const life = w.life()
  assert.ok(life.diedAt !== null && existsSync(join(life.archivePath!, 'brain.db')))
  assert.equal(w.task()?.gone ?? null, true, 'of the life that is over')
  await w.ok({ do: 'creature-new', creature: w.id, mode: 'with', lifespanDays: null })
  await lastBirth
  assert.deepEqual([w.task(), w.up()], [null, true], 'who lives there next lives there all the time')
})

test('who cannot come for tasks is told so', async () => {
  const w = await world()
  await w.no({ do: 'task-set', creature: 1, minutes: 15 }, 409, /directly on this computer|nobody lives there/)
  await w.no({ do: 'task-set', creature: w.id, minutes: 15 }, 409, /a copy/)
  await w.ok({ do: 'copy-keep', creature: w.id })
  await w.no({ do: 'task-set', creature: w.id, minutes: 7 }, 400, /5, 15, 60/)
  await w.no({ do: 'task-set', creature: w.id, minutes: null, agents: true }, 400, /agents/)
  await w.ok({ do: 'task-set', creature: w.id, minutes: 5, agents: true })
  await w.ok({ do: 'task-set', creature: w.id, minutes: 15 })
  assert.deepEqual([w.task()!.agents, w.task()!.minutes], [true, 15])
  await w.ok({ do: 'task-set', creature: w.id, minutes: 15, agents: false })
  assert.equal(w.task()!.agents, undefined)
  await w.no({ do: 'task-set', creature: w.id, minutes: 5, by: 1 }, 400, /unexpected/)
  await w.ok({ do: 'task-set', creature: w.id, minutes: null })
})

test('its person can pause it: nobody calls it then, and one at a task stops where it is', async () => {
  const w = await world()
  await w.ok({ do: 'copy-keep', creature: w.id })
  await w.ok({ do: 'task-set', creature: w.id, minutes: 5 })
  await w.step(false)
  await w.ok({ do: 'pause', creature: w.id })
  await w.step(true)
  assert.deepEqual([w.task()!.held, w.task()!.gone, w.up()], [true, true, false])
  await w.ok({ do: 'resume', creature: w.id })
  assert.deepEqual([w.task()!.held, w.up()], [undefined, false], 'it does not come without a task')
  await w.step(true)
  assert.equal(w.up(), true)
  w.wakes(LEARNS)
  await w.ok({ do: 'pause', creature: w.id })
  await w.step(false)
  assert.deepEqual([w.task()!.gone, readPause(w.p.keeper) !== null, w.texts().length], [false, true, 2], 'nothing is put back meanwhile')
  await w.ok({ do: 'resume', creature: w.id })
  assert.equal(readPause(w.p.keeper), null)
  await w.step(true)
  await w.step(false)
  assert.deepEqual([w.task()!.gone, w.up(), w.texts()], [true, false, ['I check numbers.']])
})

test('its person gives an agent in a container more memory, from its next start', async () => {
  const w = await world()
  assert.equal(readRoom(w.p.keeper), 2)
  await w.no({ do: 'room-set', creature: w.id, memory: 8 }, 400, /2 or 4/)
  await w.no({ do: 'room-set', creature: w.id, memory: 4, more: 1 }, 400, /unexpected/)
  await w.no({ do: 'room-set', creature: 1, memory: 4 }, 409, /on the computer itself/)
  if (totalmem() / 1024 / 1024 >= LARGE_FROM_MB) {
    await w.ok({ do: 'room-set', creature: w.id, memory: 4 })
    assert.equal(readRoom(w.p.keeper), 4)
  } else await w.no({ do: 'room-set', creature: w.id, memory: 4 }, 409, /too little memory/)
  await w.ok({ do: 'room-set', creature: w.id, memory: 2 })
  assert.deepEqual([readRoom(w.p.keeper), existsSync(join(w.p.keeper, 'room.json'))], [2, false])
})

test('who waits for an answer is asked now and then, and stays as it was while nobody can say', async () => {
  let t = 0, asked = 0, now: { asks?: { creature: number; state: string }[]; away?: true } | undefined = { asks: [{ creature: 2, state: 'waiting' }, { creature: 3, state: 'done' }, { creature: 4, state: 'running' }] }
  const who = waitsForYou(async () => { asked++; if (!now) throw new Error('away'); return now }, () => t)
  assert.deepEqual([...await who()], [2, 4])
  now = { asks: [] }
  assert.deepEqual([[...await who()], asked], [[2, 4], 1])
  for (const x of [undefined, { asks: [], away: true as const }]) { now = x; t += 11_000; assert.deepEqual([...await who()], [2, 4]) }
  now = { asks: [] }; t += 11_000
  assert.deepEqual([...await who()], [])
})

test('who named the project in every question waits for an answer only there', async () => {
  const ask = (creature: number, project?: number) => ({ creature, state: 'waiting', call: project === undefined ? {} : { project } }), w = await waitsForYou(async () => ({ asks: [ask(2, 7), ask(3, 7), ask(3), { creature: 4, state: 'waiting' }] }), () => 0)()
  assert.deepEqual([w.has(2), waitsIn(w, 2, 7), waitsIn(w, 2, 8), waitsIn(w, 3, 8), waitsIn(w, 4, 8), waitsIn(w, 5, 7)], [true, true, false, true, true, false])
})
