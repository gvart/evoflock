import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createBrain, T0 } from './fixtures/seed.ts'
import { openBrain } from '../src/brain-read.ts'
import { costsFrom, useFrom } from '../src/project-serve.ts'
import { moneySpent, paysNow, planSpent, stretchUse, type Pays } from '../src/plan-use.ts'

const HOUR = 3_600_000, DAY = 24 * HOUR, MAY = { quota: { fiveHour: 1, week: 0.5 }, weeklyReserve: 0.85 }
type W = { from: number; to: number | null; usd?: number; week?: number | null; pays?: Pays | null }
/** A brain with these wakes, open to be read. `old`: from before an engine kept how a wake is paid. */
function brain(wakes: W[], state: Record<string, unknown> = {}, old = false) {
  const path = join(mkdtempSync(join(tmpdir(), 'plan-')), 'brain.db'), db = createBrain(path)
  for (const w of wakes) db.prepare("INSERT INTO wakes (reason, started_at, ended_at, cost_usd, week_delta, pays, status) VALUES ('x', ?, ?, ?, ?, ?, 'ok')").run(w.from, w.to, w.usd ?? 0, w.week ?? null, w.pays ?? null)
  db.exec("UPDATE wakes SET kind = 'wake'")
  for (const [k, v] of Object.entries(state)) db.prepare('INSERT OR REPLACE INTO state (key, value) VALUES (?, ?)').run(k, typeof v === 'string' ? v : JSON.stringify(v))
  if (old) db.exec('ALTER TABLE wakes DROP COLUMN pays')
  db.close()
  return { path, db: openBrain(path) }
}
const at = (h: number, more: Partial<W> = {}): W => ({ from: T0 + h * HOUR, to: T0 + (h + 1) * HOUR, ...more })

test('who changed the model during the day has some of each: dollars only for what was paid by use', () => {
  const { db } = brain([at(1, { usd: 2, week: 0.03, pays: 'plan' }), at(3, { usd: 0.4, pays: 'money' }), at(5, { usd: 9, pays: 'time' })], { mind: { via: 'relay', limit: { kind: 'money' } } })
  assert.equal(moneySpent(db, T0).today, 0.4)
  assert.equal(planSpent(db, T0 + 6 * HOUR, T0, MAY).today, 0.03)
  assert.equal(paysNow(db), 'money')
  db.close()
})

test('from before it was kept: a wake with Claude was on the plan, one that is listed as another model’s was not', () => {
  const { db } = brain([at(1, { usd: 10.57, week: 0.02 }), at(3, { usd: 0.4 })], { otherWakes: [2] }, true)
  assert.deepEqual([moneySpent(db, T0).today, planSpent(db, T0 + 6 * HOUR, T0, MAY).today, paysNow(db)], [0.4, 0.02, 'plan'])
  db.close()
})

test('with a key of its own Claude is paid by use, also for the wakes from before', () => {
  const { db } = brain([at(1, { usd: 1 }), at(3, { usd: 2, pays: 'money' })])
  assert.deepEqual([moneySpent(db, T0).today, paysNow(db)], [3, 'money'])
  db.close()
})

test('a usual day is over the days since the first wake on the plan, and what is over counts no more', () => {
  const days = [1, 2, 3, 4].map((d) => at(-24 * d, { week: 0.02, pays: 'plan' }))
  const usage = { fiveHour: { used: 0.6, resetsAt: T0 + 2 * HOUR }, week: { used: 0.7, resetsAt: T0 + 3 * DAY }, at: T0 }
  const { db } = brain([...days, at(0, { week: 0.05, pays: 'plan' })], { usage, ownFive: '0.4', ownWeek: '0.13' })
  assert.deepEqual(planSpent(db, T0 + HOUR, T0, MAY), { today: 0.05, usual: 0.02, five: 0.4, fiveOf: 1, week: 0.13, weekOf: 0.5 })
  assert.equal(planSpent(db, T0 + 3 * HOUR, T0, MAY).five, 0, 'the five hours are over')
  assert.equal(planSpent(db, T0, T0, { ...MAY, quota: { fiveHour: 1, week: 1 } }).weekOf, 0.85, 'all stop there')
  db.close()
})

test('a stretch of work: its share of each wake, and hours where nothing says more', async () => {
  const usage = { week: { used: 0.1, resetsAt: T0 + DAY }, at: T0 + 20 * HOUR }
  const { path, db } = brain([at(0, { usd: 5, week: 0.04, pays: 'plan' }), at(2, { usd: 5, pays: 'time' }), at(4, { usd: 2, pays: 'money' })], { usage })
  const half = stretchUse(db, { from: T0 + HOUR / 2, to: T0 + 5 * HOUR }, T0 + 9 * HOUR)
  assert.deepEqual(half, { usd: 2, week: 0.02, ms: HOUR, open: false, plan: true })
  db.close()
  // what the relay counted, and what the brain says beside it
  const relay = async () => ({ ok: true, workCosts: [{ id: 7, usd: 1, counted: true }] })
  const cost = costsFrom(relay as never, useFrom(() => path, () => T0 + 9 * HOUR))
  assert.deepEqual(await cost([{ id: 7, creature: 1, from: T0, to: T0 + HOUR }]), [{ id: 7, usd: 1, counted: false, week: 0.04, ms: 0 }])
  assert.deepEqual(await costsFrom(relay as never, useFrom(() => '/nowhere/brain.db', () => T0))([{ id: 7, creature: 1, from: T0, to: null }]), [{ id: 7, usd: 1, counted: true }])
})

test('a wake that still runs, and a plan that never said how much is used, count as time awake', () => {
  const { db } = brain([{ from: T0, to: null, pays: 'plan' }], {})
  assert.deepEqual(stretchUse(db, { from: T0, to: null }, T0 + HOUR), { usd: 0, week: 0, ms: HOUR, open: true, plan: true })
  db.close()
})
