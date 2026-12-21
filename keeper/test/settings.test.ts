import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { loadConfig } from '../../engine/src/config.ts'
import { validSchedule as engineValid } from '../../engine/src/schedule.ts'
import { DEFAULTS, validSchedule, checkPatch, effective } from '../src/settings.ts'

const pick = (c: Record<string, unknown>) => Object.fromEntries(Object.keys(DEFAULTS).map((k) => [k, c[k]]))

test('defaults match the engine\'s', () => {
  const dir = mkdtempSync(join(tmpdir(), 'settings-'))
  assert.deepEqual(DEFAULTS, pick(loadConfig(dir, {}) as unknown as Record<string, unknown>))
})

const w = (start: string, end: string, share = 1) => ({ start, end, share })
const CASES: unknown[] = [
  [w('00:00', '00:00')],
  [w('08:00', '20:00', 0.5), w('20:00', '08:00', 0)],
  [w('22:00', '06:00', 0), w('06:00', '22:00', 1)],
  [w('00:00', '12:00'), w('13:00', '00:00')],
  [w('00:00', '13:00'), w('12:00', '00:00')],
  [w('00:00', '12:00'), w('12:00', '23:00')],
  [w('12:00', '12:00'), w('12:00', '12:00')],
  [w('00:00', '12:10'), w('12:10', '00:00')],
  [w('0:00', '12:00'), w('12:00', '0:00')],
  [w('24:00', '24:00')],
  [w('00:00', '00:00', 0.33)],
  [w('00:00', '00:00', 1.05)],
  [w('00:00', '00:00', -0.05)],
  [{ start: '00:00', end: '00:00', share: '1' }],
  [],
  Array.from({ length: 9 }, (_, i) => w(`${String(i * 2).padStart(2, '0')}:00`, `${String(i * 2 + 2).padStart(2, '0')}:00`)),
  null,
  'all day',
  [null],
  [w('06:00', '18:00', 0.05), w('18:00', '06:00', 0.95)],
  [{ ...w('06:00', '18:00'), maxWakeMinutes: 720 }, { ...w('18:00', '06:00'), maxWakeMinutes: 0 }],
  [{ ...w('06:00', '18:00'), maxWakeMinutes: 721 }, w('18:00', '06:00')],
  [{ ...w('06:00', '18:00'), maxWakeMinutes: 1.5 }, w('18:00', '06:00')],
  [{ ...w('06:00', '18:00'), maxWakeMinutes: -5 }, w('18:00', '06:00')],
  [{ ...w('00:00', '00:00'), maxWakeMinutes: '60' }],
  [{ ...w('00:00', '00:00'), maxRestMinutes: 0 }],
  [{ ...w('00:00', '00:00'), maxRestMinutes: 1440 }],
  [{ ...w('00:00', '00:00'), maxRestMinutes: 1441 }],
  [{ ...w('00:00', '00:00'), maxRestMinutes: 7.5 }],
  [{ ...w('00:00', '00:00'), maxRestMinutes: -1 }],
]

test('validSchedule agrees with the engine\'s on 30 cases', () => {
  assert.equal(CASES.length, 30)
  for (const c of CASES) assert.equal(validSchedule(c), engineValid(c), JSON.stringify(c))
})

test('effective layers limits.json over config.json over defaults', () => {
  const sched = [w('08:00', '20:00', 0.5), w('20:00', '08:00', 0)]
  const s = effective(
    { weeklyShare: 0.2, weeklyBudgetUsd: 50, models: { routine: 'haiku' }, nightStartHour: 23, schedule: [w('00:00', '01:00')] },
    { weeklyShare: 0.4, schedule: sched, nightEndHour: 7.5 },
  )
  assert.equal(s.weeklyShare, 0.4)
  assert.equal('weeklyBudgetUsd' in s, false, 'an old budget key is ignored')
  assert.deepEqual(s.models, { routine: 'haiku', deep: 'opus' })
  assert.equal(s.nightStartHour, 23)
  assert.equal(s.nightEndHour, 6)
  assert.deepEqual(s.schedule, sched)
  assert.deepEqual(effective(null, 'junk'), DEFAULTS)
  // the engine agrees
  const dir = mkdtempSync(join(tmpdir(), 'settings-'))
  mkdirSync(join(dir, 'control'))
  writeFileSync(join(dir, 'config.json'), JSON.stringify({ weeklyShare: 0.2, weeklyBudgetUsd: 50, models: { routine: 'haiku' }, nightStartHour: 23 }))
  writeFileSync(join(dir, 'control', 'limits.json'), JSON.stringify({ weeklyShare: 0.4, schedule: sched, nightEndHour: 7.5 }))
  assert.deepEqual(pick(loadConfig(dir, {}) as unknown as Record<string, unknown>), effective(
    { weeklyShare: 0.2, weeklyBudgetUsd: 50, models: { routine: 'haiku' }, nightStartHour: 23 },
    { weeklyShare: 0.4, schedule: sched, nightEndHour: 7.5 }))
})

test('checkPatch keeps valid fields and refuses the rest', () => {
  assert.deepEqual(checkPatch({ weeklyShare: 0.3, models: { deep: 'sonnet' } }), { weeklyShare: 0.3, models: { deep: 'sonnet' } })
  for (const bad of [null, [], { extra: 1 }, { models: { routine: 'gpt' } }, { models: { other: 'opus' } }, { weeklyBudgetUsd: 20 }, { nightStartHour: 24 }, { nightEndHour: 1.5 }, { fiveHourReserve: 2 }, { schedule: [w('00:00', '12:00')] }, {}]) {
    assert.throws(() => checkPatch(bad), JSON.stringify(bad))
  }
})

test('a schedule keeps maxWakeMinutes through checkPatch and effective', () => {
  const sched = [{ ...w('08:00', '20:00', 0.5), maxWakeMinutes: 720 }, w('20:00', '08:00', 0)]
  assert.deepEqual(checkPatch({ schedule: sched }), { schedule: sched })
  assert.deepEqual(effective(null, { schedule: sched }).schedule, sched)
  assert.throws(() => checkPatch({ schedule: [{ ...w('08:00', '20:00'), maxWakeMinutes: 721 }, w('20:00', '08:00')] }), /run time per wake/)
})

test('a schedule keeps maxRestMinutes through checkPatch and effective', () => {
  const sched = [{ ...w('08:00', '20:00', 0.5), maxRestMinutes: 0 }, { ...w('20:00', '08:00', 0), maxRestMinutes: 1440 }]
  assert.deepEqual(checkPatch({ schedule: sched }), { schedule: sched })
  assert.deepEqual(effective(null, { schedule: sched }).schedule, sched)
  assert.throws(() => checkPatch({ schedule: [{ ...w('08:00', '20:00'), maxRestMinutes: 1441 }, w('20:00', '08:00')] }), /rest between wakes/)
})
