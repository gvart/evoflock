import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { pathsOf } from '../src/creatures.ts'
import { HOME_WORDS } from '../src/home.ts'
import { lastBirth } from '../src/helper.ts'
import { readLives } from '../src/lives.ts'
import { ERASE, KEEP, LET_GO, ofTemp, TRAIN } from '../src/web-needs.ts'
import { readIndex } from '../src/version-list.ts'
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

const HOME = { home: true, name: 'Evo' }
const mine = async (w: Awaited<ReturnType<typeof world>>, by: number) => (await w.ok({ do: 'role-mine', by })).role!.mine

test('one looks after the home from the first day: it has the role for that, and its life cannot be ended', async () => {
  const w = await world(), who = async () => (await w.ok({ do: 'caretaker-get' })).home!
  assert.deepEqual(await who(), { creature: null, life: null, later: false })
  const id = await w.born(HOME)
  assert.deepEqual(await who(), { creature: id, life: 1, later: false })
  const life = w.lives(id)[0]!, role = (await mine(w, id))!
  assert.deepEqual([life.name, life.colours, life.lifespanDays, life.parents], ['Evo', ['#F7D35E'], null, []])
  assert.ok(role.job.endsWith(HOME_WORDS))
  assert.deepEqual([role.tools.remind, role.tools.wake, role.tools.born, role.tools.end, role.tools.thoughts], ['alone', 'alone', 'asks', 'asks', undefined])
  await w.no({ do: 'creature-end', confirmName: 'Evo', creature: id }, 409, /looks after this home, so its life cannot be ended/)
  await w.no({ do: 'task-set', minutes: 15, creature: id }, 409, /looks after this home/)
  assert.equal(w.lives(id)[0]!.diedAt, null)
  for (const more of [{ lifespanDays: 30 }, { temp: 'Some work' }, { from: { creature: id } }]) await w.no({ do: 'creature-new', runtime: 'container', mode: 'with', lifespanDays: null, home: true, ...more }, 400, /somebody new/)
})

test('it is started over: a new one has its name and its place, and the one before is in the past', async () => {
  const w = await world(), id = await w.born(HOME)
  await w.no({ do: 'caretaker-over', x: 1 }, 400, /unexpected/)
  const r = await w.ok({ do: 'caretaker-over' })
  await lastBirth
  const next = r.creatureId!
  assert.notEqual(next, id)
  assert.deepEqual([r.home!.creature, w.lives(next)[0]!.name, w.lives(id)[0]!.diedAt !== null, w.lives(id)[0]!.archivePath !== null], [next, 'Evo', true, true])
  assert.deepEqual([(await mine(w, id)) ?? null, (await mine(w, next))!.name], [null, 'Looks after the home'])
})

test('in a home that was there before, one that lives here takes it on, and can give it to another', async () => {
  const w = await world(), a = await w.born({ name: 'Moss' }), b = await w.born({ name: 'Fern' }), t = await w.born({ temp: 'Some work' })
  await w.ok({ do: 'caretaker-later' })
  assert.equal((await w.ok({ do: 'caretaker-get' })).home!.later, true)
  await w.no({ do: 'caretaker-set', creature: 99 }, 404, /nobody/)
  await w.no({ do: 'caretaker-set', creature: t }, 409, /only for some work/)
  // what its person made it before stays its role
  await w.ok({ do: 'role-add', set: { who: a, name: 'Watcher', job: 'Look at them.', over: { all: true }, tools: { how: 'alone' } } })
  await w.ok({ do: 'caretaker-set', creature: a })
  const role = (await mine(w, a))!
  assert.deepEqual([role.name, role.tools.wake], ['Watcher', undefined])
  assert.ok(role.job.startsWith('Look at them. You are the one'))
  assert.ok(Object.values(readIndex(join(pathsOf(w.roots, a).keeper, 'backups')).versions).some((v) => v.name === 'Before it looked after the home'))
  await w.ok({ do: 'caretaker-set', creature: b })
  assert.deepEqual([(await mine(w, a))!.job, (await mine(w, b))!.name], ['Look at them.', 'Looks after the home'])
  await w.ok({ do: 'creature-end', confirmName: 'Moss', creature: a })
})

test('it suggests to keep one at most once a week and once each, unless it was asked', async () => {
  const w = await world(), home = await w.born(HOME), a = await w.born({ temp: 'Invoices', name: 'Tuck' }), b = await w.born({ temp: 'A trip' }), t0 = w.now.t
  const suggest = (of: number, more: Record<string, unknown> = {}) => ({ do: 'temp-suggest', by: home, of, why: 'You took all four.', asked: false, ...more })
  await w.no(suggest(a, { by: b }), 403, /only the one that looks after the home/)
  await w.no(suggest(a, { why: ' ' }), 400, /say why/)
  await w.no(suggest(home), 409, /not here only for some work/)
  await w.ok(suggest(a))
  await w.no(suggest(a), 409, /was asked about it already/)
  await w.no(suggest(b), 429, /once a week/)
  await w.ok(suggest(b, { asked: true }))
  const waits = (await w.ok({ do: 'temp-get' })).temporary!.waits
  assert.deepEqual(waits.map((x) => [x.what, x.creature, x.name, x.work, x.why]), [['keep', a, 'Tuck', 'Invoices', 'You took all four.'], ['keep', b, null, 'A trip', 'You took all four.']])
  assert.deepEqual((({ creature, text, options, temp }) => [creature, text, options, temp!.name])(ofTemp(waits[0]!, home)), [home, 'Tuck is worth keeping. Shall it stay?', [KEEP, TRAIN, LET_GO], 'Tuck'])
  await w.ok({ do: 'temp-heard', creature: a, life: 1, what: 'keep' })
  await w.ok({ do: 'temp-keep', creature: b, life: 1 })
  assert.deepEqual((await w.ok({ do: 'temp-get' })).temporary!.waits, [])
  w.now.t = t0 + 8 * DAY
  await w.no(suggest(a), 409, /Do not ask again/)
})

test('a week before one is erased its person is asked, and it is erased only after that', async () => {
  const w = await world(), home = await w.born(HOME), id = await w.born({ temp: 'Invoices', name: 'Tuck' })
  await w.ok({ do: 'temp-end', creature: id })
  w.now.t += 23 * DAY
  const { waits } = await w.sweep(), it = ofTemp(waits[0]!, home)
  assert.deepEqual([waits.length, it.text, it.options, it.temp!.when], [1, 'Tuck is erased within a week. Do you still need it?', [KEEP, ERASE], w.now.t + 7 * DAY])
  await w.ok({ do: 'temp-heard', creature: id, life: 1, what: 'erase' })
  assert.deepEqual((await w.sweep()).waits, [])
  assert.equal(w.lives(id)[0]!.erased, undefined, 'a word that it may go does not make it go earlier')
  w.now.t += 7 * DAY
  await w.sweep()
  assert.equal(w.lives(id)[0]!.erased, w.now.t)
  assert.equal(w.lives(home)[0]!.erased, undefined)
})
