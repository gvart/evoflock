import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { loadConfig } from '../../engine/src/config.ts'
import { KINDS } from '../../engine/src/day.ts'
import { BUILTIN_PROFILES, validSchedule as engineValid } from '../../engine/src/schedule.ts'
import { BUILTINS, applyPatch, validSchedule, checkPatch, effective, resolve, Invalid, type Settings } from '../src/settings.ts'

/** what the engine makes of config.json and limits.json, in the owner's terms */
function engineSees(config: unknown, limits: unknown) {
  const dir = mkdtempSync(join(tmpdir(), 'settings-'))
  mkdirSync(join(dir, 'control'))
  writeFileSync(join(dir, 'config.json'), JSON.stringify(config ?? {}))
  writeFileSync(join(dir, 'control', 'limits.json'), JSON.stringify(limits ?? {}))
  const c = loadConfig(dir, {})
  return { schedule: c.schedule, quota: { fiveHour: c.fiveHourShare, week: c.weeklyShare }, fiveHourReserve: c.fiveHourReserve, weeklyReserve: c.weeklyReserve, models: c.models, nightStartHour: c.nightStartHour, nightEndHour: c.nightEndHour }
}
const keeperSees = (s: Settings) => ({ schedule: resolve(s).map((p, i) => ({ ...p, ...(s.schedule[i]!.kind ? { kind: s.schedule[i]!.kind } : {}) })), quota: s.quota, fiveHourReserve: s.fiveHourReserve, weeklyReserve: s.weeklyReserve, models: s.models, nightStartHour: s.nightStartHour, nightEndHour: s.nightEndHour })
const agree = (config: unknown, limits: unknown, why = '') => assert.deepEqual(keeperSees(effective(config, limits)), engineSees(config, limits), why)

test('defaults and the built-in profiles match the engine\'s', () => {
  agree({}, {})
  assert.deepEqual(Object.fromEntries(BUILTINS.map((b) => [b.id, { maxWakeMinutes: b.maxSessionMinutes, maxRestMinutes: b.maxRestMinutes }])), BUILTIN_PROFILES)
  assert.deepEqual(BUILTINS.map((b) => b.name), ['Asleep', 'Dozing', 'Steady', 'Restless'])
})

test('with no limits set there is no limit on rest, and saving that page as it is does not bring one', () => {
  const s = effective({}, {})
  const own = s.profiles.filter((p) => !p.builtin)
  assert.deepEqual(own.map((p) => [p.maxSessionMinutes, p.maxRestMinutes]), [[60, null]])
  const saved = applyPatch({}, {}, {}, checkPatch({ quota: s.quota, profiles: own.map(({ builtin: _, ...p }) => p), schedule: s.schedule, models: s.models, fiveHourReserve: s.fiveHourReserve, weeklyReserve: s.weeklyReserve })).limits
  assert.deepEqual(resolve(effective({}, saved)).map((p) => p.maxRestMinutes), [null])
  agree({}, saved)
  // an older window that does not say keeps meaning 5 minutes
  assert.deepEqual(resolve(effective({}, { schedule: [w('00:00', '00:00')] })).map((p) => p.maxRestMinutes), [5])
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
  Array.from({ length: 24 }, (_, i) => w(`${String(i).padStart(2, '0')}:00`, `${String((i + 1) % 24).padStart(2, '0')}:00`)),
  Array.from({ length: 97 }, () => w('00:00', '00:15')),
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

test('validSchedule agrees with the engine\'s on 31 cases', () => {
  assert.equal(CASES.length, 31)
  for (const c of CASES) assert.equal(validSchedule(c), engineValid(c), JSON.stringify(c))
})

test('effective layers limits.json over config.json over defaults, as the engine does, in either form', () => {
  const sched = [w('08:00', '20:00', 0.5), w('20:00', '08:00', 0)]
  const s = effective(
    { weeklyShare: 0.2, weeklyBudgetUsd: 50, models: { routine: 'haiku' }, nightStartHour: 23, schedule: [w('00:00', '01:00')] },
    { weeklyShare: 0.4, schedule: sched, nightEndHour: 7.5 },
  )
  assert.equal(s.quota.week, 0.4)
  assert.equal('weeklyBudgetUsd' in s, false, 'an old budget key is ignored')
  assert.deepEqual(s.models, { routine: 'haiku', deep: 'opus' })
  assert.equal(s.nightStartHour, 23)
  assert.equal(s.nightEndHour, 6)
  agree({ weeklyShare: 0.2, weeklyBudgetUsd: 50, models: { routine: 'haiku' }, nightStartHour: 23 }, { weeklyShare: 0.4, schedule: sched, nightEndHour: 7.5 })
  const newer = {
    quota: { fiveHour: 0.3, week: 0.25 }, profiles: { p1: { maxWakeMinutes: null, maxRestMinutes: null }, p2: { maxWakeMinutes: 90, maxRestMinutes: 0 } },
    schedule: [{ start: '07:00', end: '12:00', profile: 'p1' }, { start: '12:00', end: '23:00', profile: 'p2' }, { start: '23:00', end: '07:00', profile: 'asleep' }],
  }
  agree({ wakeLimitMs: 45 * 60_000 }, newer)
  agree({ schedule: [w('00:00', '00:00', 0.35)], wakeLimitMs: 45 * 60_000 }, { weeklyShare: 0.3 })
  // an invalid newer schedule is ignored by both
  agree({}, { ...newer, profiles: {} })
  agree({}, { ...newer, profiles: { p1: { maxWakeMinutes: 0, maxRestMinutes: 5 }, p2: newer.profiles.p2 } })
})

test("Wren's limits migrate: rests as long as the part are no limit, share 0 sleeps, same numbers are one profile", () => {
  // the limits on the Pi as they were set by hand, rest = the part's length for "no limit"
  const pi = {
    weeklyShare: 0.5,
    schedule: [
      { start: '08:00', end: '13:00', share: 1, maxWakeMinutes: 60, maxRestMinutes: 300 },
      { start: '13:00', end: '18:00', share: 1, maxWakeMinutes: 60, maxRestMinutes: 300 },
      { start: '18:00', end: '23:00', share: 0.5, maxWakeMinutes: 30, maxRestMinutes: 300 },
      { start: '23:00', end: '08:00', share: 0 },
    ],
  }
  const s = effective({}, pi, { p2: 'Evenings' })
  assert.deepEqual(s.profiles.filter((p) => !p.builtin), [
    { id: 'p1', name: 'Custom 1', builtin: false, maxSessionMinutes: 60, maxRestMinutes: null },
    { id: 'p2', name: 'Evenings', builtin: false, maxSessionMinutes: 30, maxRestMinutes: null },
  ])
  assert.deepEqual(s.schedule.map((p) => p.profile), ['p1', 'p1', 'p2', 'asleep'])
  assert.deepEqual(s.quota, { fiveHour: 1, week: 0.5 })
  agree({}, pi)
})

test("the Pi's limits as they are: a session as long as its part is the whole part, a rest as long as its part no limit", () => {
  const pi = { schedule: [
    { start: '01:30', end: '10:00', share: 1, maxWakeMinutes: 510, maxRestMinutes: 510 },
    { start: '10:00', end: '01:30', share: 1, maxWakeMinutes: 270, maxRestMinutes: 930 },
  ] }
  const s = effective({}, pi)
  assert.deepEqual(s.profiles.filter((p) => !p.builtin).map((p) => [p.id, p.maxSessionMinutes, p.maxRestMinutes]), [['p1', null, null], ['p2', 270, null]])
  assert.deepEqual(s.schedule.map((p) => p.profile), ['p1', 'p2'])
  agree({}, pi)
  const saved = applyPatch({}, pi, {}, checkPatch({ quota: { week: 0.5 } })).limits
  assert.deepEqual(saved.profiles, { p1: { maxWakeMinutes: null, maxRestMinutes: null }, p2: { maxWakeMinutes: 270, maxRestMinutes: null } })
  agree({}, saved)
})

test('checkPatch keeps valid fields and refuses the rest', () => {
  assert.deepEqual(checkPatch({ quota: { week: 0.3 }, models: { deep: 'sonnet' } }), { quota: { week: 0.3 }, models: { deep: 'sonnet' } })
  assert.deepEqual(checkPatch({ weeklyShare: 0.3 }), { quota: { week: 0.3 } }, 'the older name still works')
  const prof = { id: null, name: ' Night owl ', maxSessionMinutes: null, maxRestMinutes: null }
  assert.deepEqual(checkPatch({ profiles: [prof] }), { profiles: [{ ...prof, name: 'Night owl' }] })
  const part = (profile: string) => [{ start: '00:00', end: '00:00', profile }]
  assert.deepEqual(checkPatch({ schedule: part('steady') }), { schedule: part('steady') })
  for (const bad of [null, [], { extra: 1 }, { models: { routine: 'gpt' } }, { models: { other: 'opus' } }, { weeklyBudgetUsd: 20 }, { nightStartHour: 24 }, { nightEndHour: 1.5 }, { fiveHourReserve: 2 },
    { schedule: [w('00:00', '12:00')] }, {}, { quota: { fiveHour: 0.33 } }, { quota: { day: 0.5 } }, { quota: 0.5 },
    { profiles: [{ ...prof, maxSessionMinutes: 0 }] }, { profiles: [{ ...prof, maxRestMinutes: 1441 }] }, { profiles: [{ ...prof, maxRestMinutes: undefined }] },
    { profiles: [prof, { ...prof, id: 'new-2', name: 'night OWL' }] }, { profiles: [{ ...prof, name: 'Steady' }] }, { profiles: [{ ...prof, id: 'steady' }] },
    { profiles: [{ ...prof, name: '' }] }, { profiles: [{ ...prof, id: '../x' }] }, { schedule: [{ start: '00:00', end: '12:00', profile: 'steady' }] },
    { schedule: [{ start: '00:00', end: '00:00' }] }]) {
    assert.throws(() => checkPatch(bad), JSON.stringify(bad))
  }
})

test('a patch: new profiles get ids, a part may name them by the id it sent, an unknown profile is refused', () => {
  const set = checkPatch({
    profiles: [{ id: 'new-1', name: 'Night owl', maxSessionMinutes: null, maxRestMinutes: null }],
    schedule: [{ start: '20:00', end: '08:00', profile: 'new-1' }, { start: '08:00', end: '20:00', profile: 'dozing' }],
    quota: { fiveHour: 0.4 },
  })
  const r = applyPatch({}, { weeklyShare: 0.3, models: { routine: 'haiku' } }, {}, set)
  assert.deepEqual(r.limits, {
    models: { routine: 'haiku' }, quota: { fiveHour: 0.4, week: 0.3 },
    profiles: { p1: { maxWakeMinutes: null, maxRestMinutes: null } },
    schedule: [{ start: '20:00', end: '08:00', profile: 'p1' }, { start: '08:00', end: '20:00', profile: 'dozing' }],
  })
  assert.deepEqual(r.names, { p1: 'Night owl' })
  assert.ok(!JSON.stringify(r.limits).includes('Night owl'), 'its name is not where the creature reads')
  // renamed and changed in place, by its id; a new one does not take a used id
  const again = applyPatch({}, r.limits, r.names!, checkPatch({ profiles: [{ id: 'p1', name: 'Owl', maxSessionMinutes: 30, maxRestMinutes: null }, { id: null, name: 'Calm', maxSessionMinutes: 10, maxRestMinutes: 60 }] }))
  assert.deepEqual(again.names, { p1: 'Owl', p2: 'Calm' })
  assert.deepEqual((again.limits.profiles as any).p1, { maxWakeMinutes: 30, maxRestMinutes: null })
  // a profile still used cannot go without the schedule changing too
  assert.throws(() => applyPatch({}, r.limits, r.names!, checkPatch({ profiles: [] })), /known profile/)
  assert.throws(() => applyPatch({}, r.limits, r.names!, checkPatch({ schedule: [{ start: '00:00', end: '00:00', profile: 'p9' }] })), /known profile/)
  assert.deepEqual(applyPatch({}, r.limits, r.names!, checkPatch({ profiles: [], schedule: [{ start: '00:00', end: '00:00', profile: 'steady' }] })).limits.profiles, {})
  // the engine reads what was written
  agree({}, r.limits)
})

test("the older form, as first-run setup sends it, is migrated on save; a save of anything else leaves the day alone", () => {
  const r = applyPatch({}, {}, {}, checkPatch({ schedule: [w('08:00', '20:00', 0.5), w('20:00', '08:00', 0)] }))
  assert.deepEqual(r.limits.schedule, [{ start: '08:00', end: '20:00', profile: 'p1' }, { start: '20:00', end: '08:00', profile: 'asleep' }])
  assert.deepEqual(r.limits.quota, { fiveHour: 0.5, week: 0.5 })
  assert.deepEqual(r.names, { p1: 'Custom 1' })
  agree({}, r.limits)
  const old = { schedule: [w('00:00', '00:00')], weeklyShare: 0.2 }
  assert.deepEqual(applyPatch({}, old, {}, checkPatch({ nightStartHour: 21 })), { limits: { ...old, nightStartHour: 21 }, names: null })
})

const DAY24 = 'sssssssrrwwwwwwwrrrraaas'
const KIND = { s: 'sleep', r: 'rest', w: 'work', a: 'anything' } as Record<string, string>
const hour = (i: number) => `${String(i % 24).padStart(2, '0')}:00`
const slots = (letters: string) => [...letters].map((l, i) => ({ start: hour(i), end: hour(i + 1), kind: KIND[l] }))
const short = (parts: any) => parts.map((p: any) => `${p.start} ${p.kind ?? '-'} ${p.profile}`)

test('24 slots with what each is for become the parts of a day, one per stretch, also over midnight', () => {
  const r = applyPatch({}, {}, {}, checkPatch({ schedule: slots(DAY24) }))
  assert.deepEqual(short(r.limits.schedule), ['07:00 rest p1', '09:00 work p1', '16:00 rest p1', '20:00 anything p1', '23:00 sleep asleep'])
  agree({}, r.limits)
  assert.equal(validSchedule((r.limits.schedule as any[]).map((p) => ({ ...p, share: 1 }))), null)
  // the engine reads the same kinds
  const dir = mkdtempSync(join(tmpdir(), 'settings-')); mkdirSync(join(dir, 'control'))
  writeFileSync(join(dir, 'config.json'), '{}'); writeFileSync(join(dir, 'control', 'limits.json'), JSON.stringify({ ...r.limits, onCall: true }))
  assert.equal(loadConfig(dir, {}).onCall, true)
  assert.equal(effective({}, { onCall: true }).onCall, true)
  writeFileSync(join(dir, 'control', 'limits.json'), JSON.stringify(r.limits))
  assert.deepEqual(loadConfig(dir, {}).schedule.map((p) => p.kind), effective({}, r.limits).schedule.map((p) => p.kind))
  assert.deepEqual([...KINDS].sort(), Object.values(KIND).sort())
  // a whole day of one kind is one part
  assert.equal((applyPatch({}, {}, {}, checkPatch({ schedule: slots('w'.repeat(24)) })).limits.schedule as any[]).length, 1)
})

test('what a part leaves out stays as it was at these hours', () => {
  const first = applyPatch({}, {}, {}, checkPatch({ schedule: [{ start: '08:00', end: '12:00', profile: 'restless', kind: 'work' }, { start: '12:00', end: '22:00', profile: 'dozing', kind: 'anything' }, { start: '22:00', end: '08:00', kind: 'sleep' }] })).limits
  const to = (schedule: unknown) => short(applyPatch({}, first, {}, checkPatch({ schedule })).limits.schedule)
  // no profile: as long awake as before, and where it slept the one of most of its day
  assert.deepEqual(to([{ start: '06:00', end: '22:00', kind: 'rest' }, { start: '22:00', end: '06:00', kind: 'sleep' }]), ['06:00 rest dozing', '08:00 rest restless', '12:00 rest dozing', '22:00 sleep asleep'])
  // no kind, as an older page sends it: what the hours were for
  assert.deepEqual(to([{ start: '08:00', end: '22:00', profile: 'steady' }, { start: '22:00', end: '08:00', profile: 'asleep' }]), ['08:00 work steady', '12:00 anything steady', '22:00 sleep asleep'])
  assert.deepEqual(to([{ start: '10:00', end: '23:00', profile: 'steady' }, { start: '23:00', end: '10:00', profile: 'asleep' }]), ['10:00 work steady', '12:00 anything steady', '23:00 sleep asleep'])
  // null takes it away
  assert.deepEqual(to([{ start: '08:00', end: '22:00', profile: 'steady', kind: null }, { start: '22:00', end: '08:00', profile: 'asleep', kind: null }]), ['08:00 - steady', '22:00 - asleep'])
  // a day nobody gave kinds to is kept as it is sent
  assert.deepEqual(short(applyPatch({}, {}, {}, checkPatch({ schedule: [{ start: '08:00', end: '12:00', profile: 'steady' }, { start: '12:00', end: '08:00', profile: 'steady' }] })).limits.schedule), ['08:00 - steady', '12:00 - steady'])
  for (const part of [{ kind: 'play' }, {}, { kind: null }, { kind: 'sleep', profile: 'steady' }, { kind: 'work', profile: 'asleep' }]) {
    assert.throws(() => checkPatch({ schedule: [{ start: '00:00', end: '00:00', ...part }] }), Invalid, JSON.stringify(part))
  }
  assert.throws(() => checkPatch({ onCall: 'yes' }), Invalid)
})
