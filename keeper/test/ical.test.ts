import { test } from 'node:test'
import assert from 'node:assert/strict'
import { eventsIn, momentIn, readIcal, ruleOf, setProp, shownTime, turnsOf, typedTime, writeIcal } from '../src/ical.ts'

const Z = 'Europe/Berlin', at = (s: string) => typedTime(s, Z)!.at
const cal = (...l: string[]) => readIcal(['BEGIN:VCALENDAR', ...l, 'END:VCALENDAR'].join('\r\n'))
const event = (...l: string[]) => ['BEGIN:VEVENT', ...l, 'END:VEVENT']
const starts = (c: ReturnType<typeof cal>, from: string, to: string) => eventsIn(c, at(from), at(to), Z).map((e) => shownTime(e.start, Z))
const turns = (start: string, rule: string, from: string, to: string) => turnsOf(Date.parse(`${start}Z`), ruleOf(rule)!, Date.parse(`${from}Z`), Date.parse(`${to}Z`), Infinity).map((t) => new Date(t).toISOString().slice(0, 10))

test('times as they are typed, and across the change of the clocks', () => {
  assert.equal(shownTime(at('2026-12-24T14:00'), Z), '2026-12-24T14:00+01:00')
  assert.equal(shownTime(at('2026-07-01 14:00'), Z), '2026-07-01T14:00+02:00')
  assert.equal(at('2026-12-24T14:00Z'), Date.UTC(2026, 11, 24, 14)); assert.equal(at('2026-12-24T14:00-03:30'), Date.UTC(2026, 11, 24, 17, 30))
  for (const s of ['2026-02-30', 'tomorrow', '2026-12-24T25:00', '']) assert.equal(typedTime(s, Z), null)
  // 02:30 is not there in spring, and there twice in autumn
  assert.equal(shownTime(momentIn(Date.UTC(2026, 2, 29, 2, 30), Z), Z), '2026-03-29T03:30+02:00')
  assert.match(shownTime(momentIn(Date.UTC(2026, 9, 25, 2, 30), Z), Z), /^2026-10-25T02:30/)
})

test('repeats: what a rule names', () => {
  assert.deepEqual(turns('2026-01-31T10:00', 'FREQ=MONTHLY', '2026-01-01', '2026-06-01'), ['2026-01-31', '2026-03-31', '2026-05-31'])
  assert.deepEqual(turns('2026-01-01T10:00', 'FREQ=MONTHLY;BYDAY=-1FR', '2026-02-01', '2026-04-01'), ['2026-02-27', '2026-03-27'])
  assert.deepEqual(turns('2026-01-01T10:00', 'FREQ=MONTHLY;BYDAY=MO,TU,WE,TH,FR;BYSETPOS=-1', '2026-01-01', '2026-03-01'), ['2026-01-30', '2026-02-27'])
  assert.deepEqual(turns('2020-02-29T10:00', 'FREQ=YEARLY', '2021-01-01', '2029-01-01'), ['2024-02-29', '2028-02-29'])
  assert.deepEqual(turns('2026-01-05T10:00', 'FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE;COUNT=4', '2026-01-06', '2027-01-01'), ['2026-01-07', '2026-01-19', '2026-01-21'])
  assert.deepEqual(turns('2000-01-01T10:00', 'FREQ=DAILY;INTERVAL=3', '2026-01-01', '2026-01-08'), ['2026-01-02', '2026-01-05'])
  assert.deepEqual(turns('2026-11-26T10:00', 'FREQ=YEARLY;BYMONTH=11;BYDAY=4TH', '2026-01-01', '2028-01-01'), ['2026-11-26', '2027-11-25'])
  assert.equal(ruleOf('FREQ=HOURLY'), null); assert.equal(ruleOf('FREQ=DAILY;BYHOUR=1'), null)
})

test('a series keeps its hour when the clocks change; what was moved or left out is', () => {
  const c = cal(...event('UID:a', 'SUMMARY:Stand-up\\, short', 'DTSTART;TZID=Europe/Berlin:20260323T090000', 'DURATION:PT15M', 'RRULE:FREQ=WEEKLY;UNTIL=20260420T070000Z', 'EXDATE;TZID=Europe/Berlin:20260406T090000'),
    ...event('UID:a', 'RECURRENCE-ID;TZID=Europe/Berlin:20260413T090000', 'DTSTART;TZID=Europe/Berlin:20260414T110000', 'DTEND;TZID=Europe/Berlin:20260414T120000', 'SUMMARY:Later'))
  assert.deepEqual(starts(c, '2026-03-01', '2026-06-01'), ['2026-03-23T09:00+01:00', '2026-03-30T09:00+02:00', '2026-04-14T11:00+02:00', '2026-04-20T09:00+02:00'])
  assert.deepEqual(eventsIn(c, at('2026-03-23'), at('2026-03-24'), Z).map((e) => [e.title, e.end - e.start, e.repeats]), [['Stand-up, short', 900_000, true]])
})

test('whole days, a zone only the calendar explains, and what was called off', () => {
  const zone = ['BEGIN:VTIMEZONE', 'TZID:W. Europe Standard Time', 'BEGIN:STANDARD', 'DTSTART:16010101T030000', 'TZOFFSETFROM:+0200', 'TZOFFSETTO:+0100', 'RRULE:FREQ=YEARLY;INTERVAL=1;BYDAY=-1SU;BYMONTH=10', 'END:STANDARD', 'BEGIN:DAYLIGHT', 'DTSTART:16010101T020000', 'TZOFFSETFROM:+0100', 'TZOFFSETTO:+0200', 'RRULE:FREQ=YEARLY;INTERVAL=1;BYDAY=-1SU;BYMONTH=3', 'END:DAYLIGHT', 'END:VTIMEZONE']
  const c = cal(...zone, ...event('UID:1', 'DTSTART;TZID="W. Europe Standard Time":20260701T100000', 'DTEND;TZID="W. Europe Standard Time":20260701T110000'), ...event('UID:2', 'DTSTART;TZID=W. Europe Standard Time:20261224T100000'),
    ...event('UID:3', 'DTSTART;VALUE=DATE:20260329', 'DTEND;VALUE=DATE:20260330'), ...event('UID:4', 'STATUS:CANCELLED', 'DTSTART:20260702T100000Z'))
  assert.deepEqual(starts(c, '2026-01-01', '2027-01-01'), ['2026-03-29T00:00+01:00', '2026-07-01T10:00+02:00', '2026-12-24T10:00+01:00'])
  // the day the clocks go ahead has 23 hours
  assert.equal(eventsIn(c, at('2026-03-01'), at('2026-04-01'), Z)[0]!.end, at('2026-03-30'))
})

test('a line is changed and the rest stays as it came; long lines are folded between letters', () => {
  const c = cal(...event('UID:1', 'X-OWN;A="b:c":kept', `DESCRIPTION:${'ü'.repeat(100)}`, 'BEGIN:VALARM', 'TRIGGER:-PT5M', 'END:VALARM'))
  setProp(c.comps[0]!.comps[0]!, 'SUMMARY', 'New')
  const out = writeIcal(c)
  assert.ok(out.split('\r\n').every((l) => Buffer.byteLength(l) <= 75) && !out.includes('\ufffd'))
  assert.match(out, /X-OWN;A="b:c":kept\r\n/); assert.match(out, /SUMMARY:New\r\n/); assert.match(out, /BEGIN:VALARM\r\nTRIGGER:-PT5M/)
  assert.equal(readIcal(out).comps[0]!.comps[0]!.props.find((p) => p.name === 'DESCRIPTION')!.value, 'ü'.repeat(100))
})
