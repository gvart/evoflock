import { after, mock, test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { chmodSync, mkdtempSync, rmSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { localDay } from '../../engine/src/mind.ts'
import { dayStart, openSpend, weekStart, type Ask, type Spend } from '../src/spend.ts'

const HOUR = 3_600_000, DAY = 24 * HOUR
const BERLIN = 'Europe/Berlin', LA = 'America/Los_Angeles', TOKYO = 'Asia/Tokyo'
const at = (s: string) => Date.parse(s)
const NOON = at('2026-12-23T12:00:00+01:00') // a Wednesday
const BIG = 1_000_000

const root = mkdtempSync(join(tmpdir(), 'spend-'))
after(() => rmSync(root, { recursive: true, force: true }))
const newFile = () => join(mkdtempSync(join(root, 'd-')), 'spend.db')
const ask = (need: number, o: Partial<Ask> = {}): Ask => ({ model: 'a', creature: 2, need, total: { day: 100, week: BIG }, share: null, held: { day: 0, week: 0 }, ...o })

/** A count whose clock and zone the test moves. */
function count(t: TestContext, now = NOON, zone = BERLIN, file = newFile()) {
  const w = { now, zone, file, s: null as unknown as Spend, again() { w.s.close(); w.s = open() } }
  const open = () => openSpend(file, { now: () => w.now, zone: () => w.zone })
  w.s = open()
  t.after(() => { try { w.s.close() } catch { /* the test closed it */ } })
  return w
}
function take(s: Spend, need: number, o: Partial<Ask> = {}): number {
  const r = s.reserve(ask(need, o))
  assert.ok(r.ok, JSON.stringify(r))
  return r.id
}
const paid = (s: Spend, n: number, o: Partial<Ask> = {}) => s.settle(take(s, n, o), n)
function refused(s: Spend, need: number, o: Partial<Ask> = {}) {
  const r = s.reserve(ask(need, o))
  assert.ok(!r.ok, 'it was let through')
  return r
}

/** `code` in a process of its own, with openSpend and the file. It ends with the test, also when that fails. */
function child(t: TestContext, file: string, code: string) {
  const p = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', '--input-type=module', '-e',
    `import { openSpend } from ${JSON.stringify(new URL('../src/spend.ts', import.meta.url).href)}
     // again when the file was held for too long: only an answer counts
     const patient = (fn) => { for (let tries = 1; ; tries++) try { return fn() } catch (e) { if (e.errcode !== 5 || tries > 10) throw e } }
     const s = patient(() => openSpend(${JSON.stringify(file)}, { zone: () => 'Europe/Berlin', now: () => ${NOON} }))
     const ask = ${JSON.stringify(ask(1))}
     ${code}`], { stdio: ['ignore', 'ignore', 'inherit', 'ipc'] })
  t.after(() => { p.kill('SIGKILL') })
  return p
}

test('two calls at once that fit alone but not together: one is ok, the other is busy, and after the first settles low it fits', (t) => {
  const { s } = count(t)
  const first = take(s, 60)
  assert.deepEqual(refused(s, 60), { ok: false, why: 'busy', whose: 'model', more: at('2026-12-24T00:00:00+01:00') })
  s.settle(first, 5)
  take(s, 95)
})

test('exactly the limit fits, one more does not; a limit of nothing allows nothing', (t) => {
  const { s } = count(t)
  // more than a whole day has: no midnight helps, so it is the end of the day, or of the week
  assert.deepEqual(refused(s, 101), { ok: false, why: 'day', whose: 'model', more: at('2026-12-24T00:00:00+01:00') })
  assert.equal(refused(s, 101, { total: { day: 100, week: 100 } }).more, at('2026-12-28T00:00:00+01:00'))
  paid(s, 100)
  assert.equal(refused(s, 1).why, 'day')
  assert.equal(refused(s, 1, { model: 'b', total: { day: 0, week: 0 } }).why, 'week')
})

test('the day, the week, a share of the day and a share of the week each stop it, and the answer says which', (t) => {
  const { s } = count(t)
  paid(s, 50)
  const midnight = at('2026-12-24T00:00:00+01:00'), monday = at('2026-12-28T00:00:00+01:00')
  const no = (o: Partial<Ask>) => refused(s, 11, o)
  assert.deepEqual(no({ total: { day: 60, week: BIG } }), { ok: false, why: 'day', whose: 'model', more: midnight })
  assert.deepEqual(no({ total: { day: BIG, week: 60 } }), { ok: false, why: 'week', whose: 'model', more: monday })
  assert.deepEqual(no({ share: { day: 60, week: null } }), { ok: false, why: 'day', whose: 'share', more: midnight })
  assert.deepEqual(no({ share: { day: null, week: 60 } }), { ok: false, why: 'week', whose: 'share', more: monday })
  // both at once: money at midnight would not help
  assert.deepEqual(no({ total: { day: 60, week: 60 } }), { ok: false, why: 'week', whose: 'model', more: monday })
  assert.deepEqual(no({ total: { day: 60, week: BIG }, share: { day: null, week: 60 } }), { ok: false, why: 'week', whose: 'share', more: monday })
  take(s, 10, { total: { day: 60, week: 60 }, share: { day: 60, week: 60 } })
})

test('waiting is only said to help where it does: what is paid already stops it, whatever is open', (t) => {
  const { s } = count(t)
  paid(s, 50)
  take(s, 40)
  assert.equal(refused(s, 50).why, 'busy')
  assert.equal(refused(s, 51).why, 'day')
  // the day would come free, the week would not
  assert.equal(refused(s, 50, { total: { day: 100, week: 99 } }).why, 'week')
})

test('one creature at its share does not stop another; the total stops both', (t) => {
  const { s } = count(t)
  const share = { day: 50, week: 50 }
  paid(s, 50, { creature: 2, share })
  assert.equal(refused(s, 1, { creature: 2, share }).whose, 'share')
  paid(s, 50, { creature: 3, share })
  for (const creature of [2, 3, 4]) assert.equal(refused(s, 1, { creature }).whose, 'model')
  paid(s, 100, { model: 'b' }) // another model has money of its own
})

test('two shares that are together more than the total do not pass it', (t) => {
  const { s } = count(t)
  const share = { day: 80, week: 80 }
  take(s, 80, { creature: 2, share })
  const r = refused(s, 80, { creature: 3, share })
  assert.deepEqual([r.why, r.whose], ['busy', 'model'])
  take(s, 20, { creature: 3, share })
})

test('held money is refused, waiting does not help, and more held than the limit leaves nothing', (t) => {
  const { s } = count(t)
  const held = { day: 40, week: 40 }
  assert.equal(refused(s, 61, { held }).why, 'day')
  take(s, 60, { held })
  assert.equal(refused(s, 60, { held }).why, 'busy')
  assert.equal(refused(s, 1, { model: 'b', held: { day: 500, week: 0 } }).why, 'day')
  assert.deepEqual(s.room(ask(0, { model: 'b', held: { day: 500, week: 0 } })), { day: 0, week: BIG, open: 0 })
})

test('a limit lowered under what is spent: nothing more, and what is left is 0', (t) => {
  const { s } = count(t)
  paid(s, 90)
  const total = { day: 50, week: 50 }
  assert.equal(refused(s, 1, { total }).why, 'week')
  assert.deepEqual(s.room(ask(0, { total })), { day: 0, week: 0, open: 0 })
})

test('room is the smaller of the total and the share, after everything set aside; totals count it too', (t) => {
  const { s } = count(t)
  paid(s, 10)
  take(s, 20, { creature: 3 })
  const total = { day: 100, week: 200 }
  assert.deepEqual(s.room(ask(0, { total })), { day: 70, week: 170, open: 20 })
  assert.deepEqual(s.room(ask(0, { total, held: { day: 5, week: 6 }, share: { day: 50, week: null } })), { day: 40, week: 164, open: 20 })
  assert.deepEqual(s.totals('a'), { day: 30, week: 30, broken: 0 })
  assert.deepEqual(s.totals('a', 3), { day: 20, week: 20, broken: 0 })
  assert.deepEqual(s.totals('nobody'), { day: 0, week: 0, broken: 0 })
})

test('creatures: everyone with a call that counts today or this week, and together they are the total', (t) => {
  const w = count(t, at('2026-12-20T12:00:00+01:00'))
  const total = { day: BIG, week: BIG }
  const all = (want: number[], name: string) => {
    const who = w.s.creatures('a')
    assert.deepEqual(who, want, name)
    const sum = { day: 0, week: 0, broken: 0 }
    for (const n of who) { const one = w.s.totals('a', n); sum.day += one.day; sum.week += one.week; sum.broken += one.broken }
    assert.deepEqual(sum, w.s.totals('a'), name)
  }
  all([], 'nobody yet')
  paid(w.s, 1, { creature: 9, total }) // the week before
  w.now = at('2026-12-22T12:00:00+01:00')
  paid(w.s, 2, { creature: 10, total })
  w.now = at('2026-12-23T00:30:00+01:00')
  paid(w.s, 4, { creature: 2, total })
  w.s.settle(take(w.s, 8, { creature: 0, total }), null)
  paid(w.s, 16, { creature: 5, model: 'b', total })
  w.now = NOON + DAY
  paid(w.s, 32, { creature: 7, total })
  w.now = NOON
  take(w.s, 64, { creature: 3, total })
  all([0, 2, 3, 7, 10], 'one of them from ahead of the clock')
  assert.deepEqual(w.s.totals('a'), { day: 108, week: 110, broken: 8 })
  w.zone = LA
  all([0, 2, 3, 7, 10], 'another zone')
  assert.deepEqual(w.s.totals('a'), { day: 108, week: 110, broken: 8 })
  assert.deepEqual(w.s.creatures('b'), [5])
  // Monday 00:30 in Berlin is still Sunday there: the week that ended in Berlin counts on
  w.now = at('2026-12-28T00:30:00+01:00')
  all([0, 2, 3, 7, 10], 'the week of the new zone goes on')
  w.now = at('2026-12-28T09:00:00+01:00')
  all([], 'a new week')
})

test('killed between reserve and settle: opened again, the whole reserve counts', async (t) => {
  const file = newFile()
  const p = child(t, file, `process.send(s.reserve({ ...ask, need: 70 })); setInterval(() => {}, 1000)`)
  const [answer] = await once(p, 'message') as [{ ok: boolean; id: number }]
  assert.equal(answer.ok, true)
  p.kill('SIGKILL')
  await once(p, 'exit')
  const { s } = count(t, NOON, BERLIN, file)
  assert.deepEqual(s.totals('a'), { day: 70, week: 70, broken: 70 })
  assert.equal(refused(s, 31).why, 'day') // not busy: nobody is there to settle it
  s.settle(answer.id, 1)
  s.release(answer.id)
  assert.equal(s.totals('a').day, 70)
  take(s, 30)
})

test('settled without a usage: the whole reserve counts; released: nothing', (t) => {
  const { s } = count(t)
  s.settle(take(s, 60), null)
  assert.deepEqual(s.totals('a'), { day: 60, week: 60, broken: 60 })
  assert.equal(refused(s, 60).why, 'day')
  s.release(take(s, 40))
  assert.deepEqual(s.totals('a'), { day: 60, week: 60, broken: 60 })
  take(s, 40)
})

test('a call is settled once: a second end, or a release after it, changes nothing', (t) => {
  const { s } = count(t)
  const a = take(s, 50)
  s.settle(a, 30)
  s.settle(a, 1)
  s.settle(a, null)
  s.release(a)
  assert.deepEqual(s.totals('a'), { day: 30, week: 30, broken: 0 })
  const b = take(s, 50)
  s.settle(b, null)
  s.settle(b, 1)
  s.release(b)
  assert.equal(s.totals('a').day, 80)
})

test('a reserve kept without a known cost: a real cost that comes later and is higher takes its place', (t) => {
  const w = count(t)
  const a = take(w.s, 10)
  w.s.settle(a, null)
  w.s.settle(a, 25)
  assert.deepEqual(w.s.totals('a'), { day: 25, week: 25, broken: 0 })
  w.s.settle(a, 30) // that one was its end
  assert.equal(w.s.totals('a').day, 25)
  const b = take(w.s, 10)
  w.again()
  w.s.settle(b, 40)
  assert.equal(w.s.totals('a').day, 65)
})

test('the number of a released call is not given again, so a late word about it touches no other', (t) => {
  const { s } = count(t)
  const a = take(s, 50)
  s.release(a)
  const b = take(s, 60)
  assert.notEqual(a, b)
  s.release(a)
  assert.throws(() => s.settle(a, 1), /no such call/)
  assert.throws(() => s.settle(999, 1), /no such call/)
  assert.equal(s.totals('a').day, 60)
})

test('a cost that is no number of money keeps the reserve; a part of a nano-dollar is a whole one', (t) => {
  const { s } = count(t)
  const bads: unknown[] = [NaN, -5, -0.5, Infinity, 2 ** 53, undefined, '', '3', false, []]
  for (const [i, bad] of bads.entries()) {
    s.settle(take(s, 10), bad as number)
    assert.equal(s.totals('a').broken, 10 * (i + 1), JSON.stringify(bad))
  }
  s.settle(take(s, 10, { model: 'b' }), 2.1)
  assert.equal(s.totals('b').day, 3)
})

test('a cost above its reserve is counted as it is, and logged with the model and the amount only', (t) => {
  const { s } = count(t)
  const log = mock.method(console, 'log', () => {})
  t.after(() => log.mock.restore())
  s.settle(take(s, 10, { creature: 77 }), 10)
  assert.equal(log.mock.callCount(), 0)
  s.settle(take(s, 10, { creature: 77 }), 250_000_000)
  assert.deepEqual(log.mock.calls.map((c) => c.arguments), [['a: a call cost $0.25, more than was set aside for it']])
  assert.equal(s.totals('a').day, 250_000_010)
  assert.equal(refused(s, 1).why, 'week')
})

test('overran: every model with a call that cost more than its reserve, also when opened again', (t) => {
  const w = count(t)
  t.after(() => mock.restoreAll())
  mock.method(console, 'log', () => {})
  const call = (model: string, ...costs: (number | null)[]) => { const id = take(w.s, 10, { model }); for (const c of costs) w.s.settle(id, c) }
  call('equal', 10)
  call('less', 9)
  call('kept', null)
  call('open')
  assert.deepEqual(w.s.overran(), [])
  call('over', 11)
  call('over', 12)
  call('later', null, 11) // kept at its reserve first, and then its cost was known
  for (const name of ['before', 'opened again']) {
    assert.deepEqual(w.s.overran(), ['later', 'over'], name)
    w.again()
  }
})

test('what is not whole money is an error and never ok, and leaves nothing behind', (t) => {
  const { s } = count(t)
  const no = { day: 0, week: 0 }
  for (const bad of [NaN, -1, 0.5, Infinity, 2 ** 53, undefined as unknown as number]) {
    for (const o of [{ need: bad }, { creature: bad }, { total: { day: bad, week: 9 } }, { total: { day: 9, week: bad } }, { share: { day: bad, week: null } },
      { share: { day: null, week: bad } }, { held: { ...no, day: bad } }, { held: { ...no, week: bad } }]) assert.throws(() => s.reserve(ask(1, o)), RangeError, `${JSON.stringify(o)} ${bad}`)
  }
  assert.throws(() => s.room(ask(0, { total: { day: NaN, week: 1 } })), RangeError)
  assert.throws(() => s.spentSince(2, NaN), RangeError)
  assert.equal(s.totals('a').day, 0)
  take(s, 100)
})

test('sums too large to be exact are an error, not a rounded number', (t) => {
  const { s } = count(t)
  t.after(() => mock.restoreAll())
  mock.method(console, 'log', () => {})
  const huge = Number.MAX_SAFE_INTEGER, total = { day: huge, week: huge }
  const two = [take(s, 0, { total }), take(s, 0, { total })]
  s.settle(two[0], huge)
  assert.equal(refused(s, 1, { total }).why, 'week')
  s.settle(two[1], huge)
  assert.throws(() => s.reserve(ask(0, { total })))
  assert.throws(() => s.room(ask(0, { total })))
})

test('23:59:59 and 00:00:00 in Europe/Berlin, on both days the clocks change, and Sunday to Monday', (t) => {
  for (const [last, first, monday] of [
    ['2026-03-28T23:59:59+01:00', '2026-03-29T00:00:00+01:00', false], ['2026-03-29T23:59:59+02:00', '2026-03-30T00:00:00+02:00', true], // 23 hours
    ['2026-10-24T23:59:59+02:00', '2026-10-25T00:00:00+02:00', false], ['2026-10-25T23:59:59+01:00', '2026-10-26T00:00:00+01:00', true], // 25 hours
    ['2026-12-23T23:59:59+01:00', '2026-12-24T00:00:00+01:00', false],
  ] as const) {
    const w = count(t, at(last))
    const total = { day: 100, week: 150 }
    const open = take(w.s, 100, { total })
    assert.equal(refused(w.s, 1).more, at(first), last)
    w.now = at(first)
    assert.equal(w.s.room(ask(0)).day, 100, first)
    // settled after midnight, it stays in the day it was set aside in
    w.s.settle(open, 90)
    assert.deepEqual(w.s.room(ask(0, { total })), { day: 100, week: monday ? 150 : 60, open: 0 }, first)
  }
})

test('the week begins on Monday at midnight, whatever the clocks do in it', () => {
  assert.equal(weekStart(at('2026-03-29T23:59:59+02:00'), BERLIN), at('2026-03-23T00:00:00+01:00'))
  assert.equal(weekStart(at('2026-03-30T00:00:00+02:00'), BERLIN), at('2026-03-30T00:00:00+02:00'))
  assert.equal(weekStart(at('2026-10-25T23:59:59+01:00'), BERLIN), at('2026-10-19T00:00:00+02:00'))
  assert.equal(weekStart(NOON, BERLIN), at('2026-12-21T00:00:00+01:00'))
  assert.equal(weekStart(NOON, TOKYO), at('2026-12-21T00:00:00+09:00'))
  assert.equal(weekStart(at('2026-04-25T12:00:00+03:00'), 'Africa/Cairo'), at('2026-04-20T00:00:00+02:00')) // changed on a Friday
})

test('the clock goes back a day: nothing is free again. It ran ahead a day and is put right: those calls still count', (t) => {
  const w = count(t)
  paid(w.s, 100)
  w.now -= DAY
  assert.equal(refused(w.s, 1).why, 'day')
  w.now = NOON + DAY
  paid(w.s, 100)
  w.now = NOON
  assert.equal(w.s.totals('a').day, 200)
  assert.equal(refused(w.s, 1).why, 'day')
  w.now = NOON + DAY // their own day: they count, the ones before do not
  assert.equal(w.s.totals('a').day, 100)
  w.now = NOON + 2 * DAY
  assert.equal(w.s.totals('a').day, 0)
})

test('another zone, in both directions: nothing spent today or this week becomes free again', (t) => {
  // a Monday in Berlin. Tokyo is 8 hours ahead, so its Tuesday begins at 16:00; in Los Angeles it is Sunday, of the week before, until 09:00
  const midnight = at('2026-12-22T00:00:00+01:00'), monday = at('2026-12-28T00:00:00+01:00')
  for (const [zone, clock] of [[TOKYO, '08'], [LA, '08'], [TOKYO, '17'], [LA, '10']]) {
    const now = at(`2026-12-21T${clock}:00:00+01:00`)
    const w = count(t, at('2026-12-21T00:00:01+01:00'))
    paid(w.s, 100)
    w.now = now
    w.s.totals('a')
    w.zone = zone
    for (const when of [now, now + HOUR, midnight - 1]) { w.now = when; assert.equal(refused(w.s, 1).why, 'day', `${zone} ${new Date(when).toISOString()}`) }
    w.again() // the file remembers
    w.now = now
    // the new day may end sooner, but that brings nothing yet; or later, but what was spent is over by then
    assert.equal(refused(w.s, 1).more, midnight, zone)
    w.now = monday - 1
    // in Tokyo the next week has begun, but Berlin's has not ended
    assert.equal(refused(w.s, 1, { total: { day: 100, week: 100 } }).why, 'week', zone)
    // once the old ones have ended and the new ones began, it is over
    w.now = monday + DAY
    assert.deepEqual(w.s.totals('a'), { day: 0, week: 0, broken: 0 })
  }
})

test('once the day of the old zone has ended, only the new one counts', (t) => {
  const w = count(t)
  w.s.totals('a')
  w.zone = LA
  w.s.totals('a')
  w.now = at('2026-12-25T03:00:00+01:00')
  paid(w.s, 100)
  w.now = at('2026-12-25T09:30:00+01:00') // half an hour into the 25th there
  assert.equal(w.s.totals('a').day, 0)
})

test('a zone changed while it was not running, and changed again the same day, gives nothing free either', (t) => {
  const w = count(t, at('2026-12-23T00:30:00+01:00'))
  paid(w.s, 100)
  w.now = at('2026-12-23T18:00:00+01:00') // in Tokyo it is the 24th
  w.zone = TOKYO
  w.again()
  assert.equal(refused(w.s, 1).why, 'day')
  w.zone = 'Australia/Sydney'
  assert.equal(refused(w.s, 1).why, 'day')
  w.zone = TOKYO
  w.now = at('2026-12-23T23:59:59+01:00')
  assert.equal(refused(w.s, 1).why, 'day')
})

test('the zone changes while the clock is wrong: put right, what was spent today and this week still counts', (t) => {
  const spent = at('2026-12-23T00:30:00+01:00')
  for (const [wrong, zone] of [[NOON + DAY, LA], [NOON - DAY, LA], [NOON - DAY, TOKYO], [NOON + 7 * DAY, LA], [NOON - 7 * DAY, TOKYO], [NOON + 400 * DAY, LA]] as const) {
    // on the 23rd at noon Los Angeles is at 03:00 of the same day, which began at 09:00 in Berlin
    const w = count(t, spent)
    paid(w.s, 100)
    w.now = wrong
    w.s.totals('a')
    w.zone = zone
    w.s.totals('a')
    w.now = NOON
    const name = `${zone} ${new Date(wrong).toISOString()}`
    assert.equal(refused(w.s, 1).why, 'day', name)
    assert.ok(refused(w.s, 1).more <= NOON + 2 * DAY, `${name}: more is not as far away as the clock was`)
  }
  // the week: Monday 00:30 in Berlin is Sunday in Los Angeles until 09:00, and a week that began on the 21st at 09:00 leaves it out
  const w = count(t, at('2026-12-21T00:30:00+01:00'))
  paid(w.s, 100)
  w.now = NOON + 7 * DAY
  w.s.totals('a')
  w.zone = LA
  w.s.totals('a')
  w.now = NOON
  assert.equal(refused(w.s, 1, { total: { day: BIG, week: 100 } }).why, 'week')
})

test('after a change of zone, more comes at the first midnight that brings enough', (t) => {
  // the day: spent at 00:30 in Berlin, over at its midnight, while the day in Los Angeles goes on until 09:00
  const d = count(t, at('2026-12-23T00:30:00+01:00'))
  paid(d.s, 100)
  d.now = NOON
  d.zone = LA
  assert.equal(refused(d.s, 1).more, at('2026-12-24T00:00:00+01:00'))
  // the week: in London it ends an hour after the one in Berlin, and then the money is back
  const w = count(t, at('2026-12-27T20:00:00Z'), 'Europe/London')
  const total = { day: BIG, week: 100 }
  paid(w.s, 100, { total })
  w.zone = BERLIN
  w.s.totals('a')
  w.now = at('2026-12-27T23:15:00Z')
  assert.deepEqual(refused(w.s, 1, { total }), { ok: false, why: 'week', whose: 'model', more: at('2026-12-28T00:00:00Z') })
  w.now = at('2026-12-28T00:00:00Z')
  take(w.s, 100, { total })
})

test('a call from ahead of the clock: more comes when its own day has ended, not only with the week', (t) => {
  const w = count(t, at('2026-12-22T12:00:00+01:00'))
  const total = { day: 100, week: 1000 }
  paid(w.s, 100, { total })
  w.now = at('2026-12-21T12:00:00+01:00')
  const wednesday = at('2026-12-23T00:00:00+01:00')
  assert.deepEqual(refused(w.s, 1, { total }), { ok: false, why: 'day', whose: 'model', more: wednesday })
  w.now = wednesday
  take(w.s, 100, { total })
  // from a Sunday: the last midnight of the week is one of those tried
  w.now = at('2026-12-27T12:00:00+01:00')
  paid(w.s, 100, { total })
  w.now = at('2026-12-26T12:00:00+01:00')
  assert.equal(refused(w.s, 1, { total }).more, at('2026-12-28T00:00:00+01:00'))
})

test('when: the same moment that a refusal names, null when it fits, and nothing is set aside', (t) => {
  const { s } = count(t)
  assert.equal(s.when(ask(100)), null)
  assert.deepEqual(s.totals('a'), { day: 0, week: 0, broken: 0 })
  paid(s, 60)
  take(s, 20)
  const share = { day: null, week: 80 }
  for (const a of [ask(21), ask(41), ask(1, { share }), ask(1, { total: { day: 80, week: 80 } }), ask(1, { held: { day: 20, week: 0 } }), ask(500)]) {
    const r = s.reserve(a)
    assert.ok(!r.ok)
    assert.equal(s.when(a), r.more)
  }
  assert.equal(s.when(ask(20)), null)
  assert.equal(s.when(ask(1, { share })), at('2026-12-28T00:00:00+01:00'))
  assert.throws(() => s.when(ask(NaN)), RangeError)
})

test('clock and zone jump at random: a call counts until its own day and week have ended where it was made, and no longer than in any zone', (t) => {
  let seed = 20261223
  const upTo = (n: number) => { // mulberry32
    seed = (seed + 0x6d2b79f5) | 0
    let x = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x
    return ((x ^ (x >>> 14)) >>> 0) % (n + 1)
  }
  const zones = [BERLIN, LA, TOKYO, 'Pacific/Kiritimati', 'Pacific/Pago_Pago']
  const dayEnd = (m: number, zone: string) => localDay(m, zone).end
  const weekEnd = (m: number, zone: string) => weekStart(weekStart(m, zone) + 8 * DAY, zone)
  const total = { day: 1e9, week: 1e9 }
  let kept = 0, told = 0, notNext = 0
  for (let round = 0; round < 30; round++) {
    let right = at('2026-03-20T00:00:00Z') + upTo(20 * 24) * HOUR
    const w = count(t, right)
    const calls: { n: number; at: number; day: number; week: number }[] = []
    for (let step = 0; step < 25; step++) {
      right += upTo(12) * HOUR
      const dice = upTo(9)
      w.now = dice < 6 ? right : right + (upTo(20) - 10) * DAY + upTo(23) * HOUR
      if (dice === 9) w.now = right + (upTo(1) ? 90 : -90) * DAY
      if (upTo(3) === 0) w.zone = zones[upTo(4)]
      if (upTo(7) === 0) w.again()
      if (upTo(1)) {
        const n = 1 + upTo(1000)
        paid(w.s, n, { total })
        calls.push({ n, at: w.now, day: dayEnd(w.now, w.zone), week: weekEnd(w.now, w.zone) })
      }
      const got = w.s.totals('a')
      const sum = (is: (c: (typeof calls)[number]) => boolean) => calls.filter(is).reduce((a, c) => a + c.n, 0)
      const earliest = (of: typeof dayStart) => Math.min(...zones.map((z) => of(w.now, z)))
      const day = earliest(dayStart), week = earliest(weekStart), here = dayStart(w.now, w.zone)
      const name = `round ${round}, step ${step}, ${w.zone} ${new Date(w.now).toISOString()}`
      assert.ok(got.day >= sum((c) => c.day > w.now), `day too low: ${name}`)
      assert.ok(got.week >= sum((c) => c.week > w.now), `week too low: ${name}`)
      assert.ok(got.day <= sum((c) => c.at >= day), `day too high: ${name}`)
      assert.ok(got.week <= sum((c) => c.at >= week), `week too high: ${name}`)
      if (got.day > sum((c) => c.at >= here)) kept++
      // more: there the same call fits, and at no midnight before. With calls from ahead of the clock it may be too early,
      // as they can count for longer than a week, but never too late
      const ahead = calls.some((c) => c.at > w.now)
      const a = ask(1, { total: { day: upTo(1) ? 1 + upTo(got.day) : 1e9, week: 1 + upTo(got.week) } })
      const answer = w.s.reserve(a)
      if (answer.ok) { w.s.release(answer.id); assert.equal(w.s.when(a), null, name); continue }
      told++
      assert.ok(answer.more > w.now, `more is over already: ${name}`)
      assert.equal(w.s.when(a), answer.more, name)
      const from = w.now
      const ends = zones.flatMap((z) => [dayEnd(from, z), weekEnd(from, z)])
      // every midnight before it only in some rounds: each question goes through a week
      for (const m of [answer.more - 1, ...(round % 4 ? [] : ends.filter((e) => e < answer.more))]) { w.now = m; assert.notEqual(w.s.when(a), null, `${name}: it fits before, at ${new Date(m).toISOString()}`) }
      w.now = answer.more
      if (!ahead) assert.equal(w.s.when(a), null, `${name}: it does not fit at ${new Date(answer.more).toISOString()}`)
      if (answer.more > Math.min(...ends) && answer.more < Math.max(...ends)) notNext++
      w.now = from
    }
    w.s.close()
  }
  assert.ok(kept > 20, 'the day of an old zone made a difference now and then')
  assert.ok(told > 100 && notNext > 20, `refusals: ${told}, neither at the first nor at the last midnight: ${notNext}`)
})

test('a zone that does not exist is an error, and the one before stays', (t) => {
  const w = count(t)
  w.zone = 'Mars/Olympus'
  assert.throws(() => w.s.reserve(ask(1)))
  w.zone = BERLIN
  take(w.s, 1)
})

test('30 children take from one file at once: the sum stays within the limit', { timeout: 30_000 }, async (t) => {
  const file = newFile()
  const { s } = count(t, NOON, BERLIN, file)
  const total = { day: 100, week: BIG }
  const kids = Array.from({ length: 30 }, () => child(t, file, `
    process.on('message', () => {
      const { ok } = patient(() => s.reserve({ ...ask, need: 10, total: ${JSON.stringify(total)} }))
      process.send(ok, () => process.exit())
    })
    process.send('ready')`))
  await Promise.all(kids.map((k) => once(k, 'message')))
  const answers = await Promise.all(kids.map(async (k) => { const a = once(k, 'message'); k.send('go'); return (await a)[0] as boolean }))
  assert.equal(answers.filter(Boolean).length, 10)
  assert.equal(s.totals('a').day, 100)
})

test('a file that cannot be written: reserve throws', (t) => {
  const gone = count(t)
  rmSync(gone.file)
  assert.throws(() => gone.s.reserve(ask(1)))
  if (process.getuid?.() === 0) return // root writes anywhere
  const w = count(t)
  const dir = join(w.file, '..')
  chmodSync(dir, 0o500)
  try { assert.throws(() => w.s.reserve(ask(1))) } finally { chmodSync(dir, 0o700) }
  assert.equal(w.s.totals('a').day, 0)
  take(w.s, 100) // and it goes on once it can
})

test('a file that another holds: reserve waits two seconds and throws, and never says ok', (t) => {
  const w = count(t)
  const other = new DatabaseSync(w.file)
  t.after(() => other.close())
  other.exec('BEGIN IMMEDIATE')
  const from = performance.now()
  assert.throws(() => w.s.reserve(ask(1)), { errcode: 5 })
  assert.ok(performance.now() - from > 1500)
  other.exec('ROLLBACK')
  assert.equal(w.s.totals('a').day, 0)
  take(w.s, 100)
})

test('what one creature spent since a moment, with every model, open calls at their reserve', (t) => {
  const w = count(t)
  paid(w.s, 10)
  w.now += 1000
  paid(w.s, 20)
  paid(w.s, 5, { model: 'b' })
  take(w.s, 30)
  paid(w.s, 7, { creature: 3 })
  assert.equal(w.s.spentSince(2, NOON + 1000), 55)
  assert.equal(w.s.spentSince(2, NOON), 65)
  assert.equal(w.s.spentSince(9, 0), 0)
})

test('opened again, calls of more than 60 days ago are gone, but never one of the newest 20,000', (t) => {
  const w = count(t)
  for (let i = 0; i < 3; i++) paid(w.s, 1)
  w.s.release(take(w.s, 1)) // a gap in the numbers is not a call
  w.now += 61 * DAY
  const more = (n: number) => {
    const db = new DatabaseSync(w.file)
    db.prepare(`WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < ?)
      INSERT INTO calls (at, model, creature, reserved, cost) SELECT ?, 'a', 3, 0, 0 FROM n`).run(n, w.now)
    db.close()
  }
  more(19_998)
  w.again()
  assert.equal(w.s.spentSince(2, 0), 2)
  more(2)
  w.again()
  assert.equal(w.s.spentSince(2, 0), 0)
})

test('a call and two starts while the clock is 61 days ahead: put right, what was spent today still counts', (t) => {
  const w = count(t)
  paid(w.s, 90)
  w.now += 61 * DAY
  paid(w.s, 1)
  w.again()
  w.again()
  w.now = NOON
  assert.equal(w.s.totals('a').day, 91)
})

test('what is set aside is on the disk before the answer: the connection of the count syncs the folder too', (t) => {
  const exec = mock.method(DatabaseSync.prototype, 'exec')
  t.after(() => exec.mock.restore())
  count(t)
  const db = exec.mock.calls[0].this as DatabaseSync
  assert.deepEqual({ ...db.prepare('PRAGMA synchronous').get() }, { synchronous: 3 }) // EXTRA
  assert.deepEqual({ ...db.prepare('PRAGMA journal_mode').get() }, { journal_mode: 'delete' })
})

test("the lab has one limit over all models, that holds nobody else; it begins anew at midnight", (t) => {
  const w = count(t), lab = { lab: 50 }
  paid(w.s, 30, { ...lab, creature: 0 })
  const open = take(w.s, 15, { ...lab, creature: 0, model: 'b' })
  const no = w.s.reserve(ask(10, { ...lab, creature: 0, model: 'c' }))
  assert.deepEqual([no.ok, !no.ok && no.why, !no.ok && no.whose], [false, 'busy', 'lab'])
  assert.deepEqual([w.s.room(ask(1, { ...lab, model: 'c' })).day, w.s.room(ask(1, { ...lab, model: 'c' })).open], [5, 15])
  w.s.settle(open, 15)
  const day = w.s.reserve(ask(10, { ...lab, creature: 0, model: 'c' }))
  assert.deepEqual([!day.ok && day.why, !day.ok && day.whose, !day.ok && day.more], ['day', 'lab', at('2026-12-24T00:00:00+01:00')])
  paid(w.s, 60) // a creature's own
  assert.deepEqual(w.s.lab(), { day: 45, alone: 45, open: 0, broken: 0, ends: at('2026-12-24T00:00:00+01:00'), all: 105 })
  w.now += DAY
  assert.equal(w.s.lab().day, 0)
  take(w.s, 50, { ...lab, model: 'c' })
  assert.deepEqual([w.s.lab().day, w.s.lab().alone], [50, 0], 'of a copy')
})

test('a count from before the lab had a limit is read on', (t) => {
  const file = newFile(), db = new DatabaseSync(file)
  db.exec('CREATE TABLE calls (id INTEGER PRIMARY KEY, at INTEGER NOT NULL, model TEXT NOT NULL, creature INTEGER NOT NULL, reserved INTEGER NOT NULL, cost INTEGER, broken INTEGER NOT NULL DEFAULT 0)')
  db.prepare("INSERT INTO calls (at, model, creature, reserved, cost) VALUES (?, 'a', 2, 9, 7)").run(NOON)
  db.close()
  const s = openSpend(file, { zone: () => BERLIN, now: () => NOON })
  t.after(() => s.close())
  assert.deepEqual([s.totals('a').day, s.lab().day, s.lab().all], [7, 0, 7])
})

test('dayStart agrees with localDay of the engine on every hour of 2026 in four zones', () => {
  // the last two change their clocks at midnight, and by half an hour
  for (const zone of [BERLIN, LA, 'Africa/Cairo', 'Australia/Lord_Howe']) {
    for (let h = at('2026-01-01T00:00:00Z'); h < at('2027-01-01T00:00:00Z'); h += HOUR) {
      if (dayStart(h, zone) !== localDay(h, zone).start) assert.fail(`${zone} ${new Date(h).toISOString()}`)
    }
  }
})

test('the last days: each from midnight to midnight where the owner lives, also when a clock was changed, today last', (t) => {
  const w = count(t, at('2026-10-24T12:00:00+02:00'))
  assert.deepEqual([w.s.days(2).since, w.s.days(2).days.map((d) => d.of)], [null, [[], []]])
  const first = w.now
  paid(w.s, 5); paid(w.s, 7); paid(w.s, 3, { model: 'b' })
  w.now = at('2026-10-25T23:59:00+01:00'); paid(w.s, 11, { creature: 0, lab: BIG })
  w.now = at('2026-10-26T00:01:00+01:00'); take(w.s, 13)
  const { since, days } = w.s.days(4)
  assert.equal(since, first)
  assert.deepEqual(days.map((d) => (d.end - d.start) / HOUR), [24, 24, 25, 24])
  assert.deepEqual(days.map((d) => d.start), ['2026-10-23T00:00+02:00', '2026-10-24T00:00+02:00', '2026-10-25T00:00+02:00', '2026-10-26T00:00+01:00'].map(at))
  assert.deepEqual(days.map((d) => d.of), [[], [{ model: 'a', creature: 2, lab: false, cost: 12 }, { model: 'b', creature: 2, lab: false, cost: 3 }], [{ model: 'a', creature: 0, lab: true, cost: 11 }], [{ model: 'a', creature: 2, lab: false, cost: 13 }]], 'an open call counts with what was set aside')
  assert.deepEqual(w.s.days(1).days, days.slice(3))
  for (const n of [0, 1.5, 57]) assert.throws(() => w.s.days(n), /not kept/)
  assert.equal(w.s.days(56).days.length, 56)
})
