import { mock, test, type TestContext } from 'node:test'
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

const newFile = () => join(mkdtempSync(join(tmpdir(), 'spend-')), 'spend.db')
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
     const s = openSpend(${JSON.stringify(file)}, { zone: () => 'Europe/Berlin', now: () => ${NOON} })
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
  assert.equal(refused(s, 101).why, 'day')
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
  for (const bad of [NaN, -5, -0.5, Infinity, 2 ** 53]) s.settle(take(s, 10), bad)
  assert.deepEqual(s.totals('a'), { day: 50, week: 50, broken: 50 })
  s.settle(take(s, 10), 2.1)
  assert.equal(s.totals('a').day, 53)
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
    // the new day may end sooner, but that brings nothing yet
    assert.ok(refused(w.s, 1).more >= midnight, zone)
    w.now = monday - 1
    // in Tokyo the next week has begun, but Berlin's has not ended
    assert.equal(refused(w.s, 1, { total: { day: 100, week: 100 } }).why, 'week', zone)
    // once the old ones have ended and the new ones began, it is over
    w.now = monday + DAY
    assert.deepEqual(w.s.totals('a'), { day: 0, week: 0, broken: 0 })
  }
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

test('a zone that does not exist is an error, and the one before stays', (t) => {
  const w = count(t)
  w.zone = 'Mars/Olympus'
  assert.throws(() => w.s.reserve(ask(1)))
  w.zone = BERLIN
  take(w.s, 1)
})

test('100 children take from one file at once: the sum stays within the limit', { timeout: 30_000 }, async (t) => {
  const file = newFile()
  const { s } = count(t, NOON, BERLIN, file)
  const total = { day: 300, week: BIG }
  // each tries again when the file was held for too long: only an answer counts
  const kids = Array.from({ length: 100 }, () => child(t, file, `
    process.on('message', () => {
      for (let tries = 1; ; tries++) try { process.send(s.reserve({ ...ask, need: 10, total: ${JSON.stringify(total)} }).ok, () => process.exit()); break } catch (e) { if (e.errcode !== 5 || tries > 10) throw e }
    })
    process.send('ready')`))
  await Promise.all(kids.map((k) => once(k, 'message')))
  const answers = await Promise.all(kids.map(async (k) => { const a = once(k, 'message'); k.send('go'); return (await a)[0] as boolean }))
  assert.equal(answers.filter(Boolean).length, 30)
  assert.equal(s.totals('a').day, 300)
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

test('opened again after more than 60 days, old calls are gone; with a clock that runs ahead, none of today are', (t) => {
  const w = count(t)
  paid(w.s, 1)
  w.now += 61 * DAY
  paid(w.s, 2)
  w.again()
  assert.equal(w.s.spentSince(2, 0), 2)
  w.now += 400 * DAY
  w.again()
  w.now -= 400 * DAY
  assert.equal(w.s.totals('a').day, 2)
})

test('what is set aside is on the disk before the answer: the connection of the count syncs the folder too', (t) => {
  const exec = mock.method(DatabaseSync.prototype, 'exec')
  t.after(() => exec.mock.restore())
  count(t)
  const db = exec.mock.calls[0].this as DatabaseSync
  assert.deepEqual({ ...db.prepare('PRAGMA synchronous').get() }, { synchronous: 3 }) // EXTRA
  assert.deepEqual({ ...db.prepare('PRAGMA journal_mode').get() }, { journal_mode: 'delete' })
})

test('dayStart agrees with localDay of the engine on every hour of 2026 in four zones', () => {
  // the last two change their clocks at midnight, and by half an hour
  for (const zone of [BERLIN, LA, 'Africa/Cairo', 'Australia/Lord_Howe']) {
    for (let h = at('2026-01-01T00:00:00Z'); h < at('2027-01-01T00:00:00Z'); h += HOUR) {
      if (dayStart(h, zone) !== localDay(h, zone).start) assert.fail(`${zone} ${new Date(h).toISOString()}`)
    }
  }
})
