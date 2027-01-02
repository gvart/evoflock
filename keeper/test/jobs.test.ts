import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Chat, No, type Life } from '../src/chat.ts'
import { bestFit, goodAt, type Candidate } from '../src/job-fit.ts'
import { plainSteps } from '../src/job-how.ts'
import { nextTime, tonight, type Repeat } from '../src/job-times.ts'
import { Jobs } from '../src/jobs.ts'
import type { Step } from '../src/steps.ts'
import { lookFor } from '../src/search.ts'

const T0 = Date.UTC(2026, 11, 24, 9), MIN = 60_000, HOUR = 60 * MIN, DAY = 24 * HOUR // a Thursday
function world() {
  const dir = mkdtempSync(join(tmpdir(), 'jobs-')), now = { t: T0 }
  const who = new Map<number, { name: string | null; life: number; alone?: boolean; dead?: boolean; copy?: true }>([[1, { name: 'Alba', life: 1 }], [2, { name: 'Moss', life: 1 }], [3, { name: 'Pip', life: 1 }], [5, { name: 'Solo', life: 1, alone: true }], [6, { name: 'Twin', life: 1, copy: true }]])
  /** those that come for a task, and whether others may call them */
  const comes = new Map<number, boolean>()
  const people = {
    ids: () => [...who.keys()], name: (id: number) => who.get(id)?.name ?? null,
    comes: (id: number) => (comes.has(id) ? { agents: comes.get(id)! } : null),
    life: (id: number) => { const w = who.get(id); return !w ? undefined : w.dead ? null : { id: w.life, bornAt: T0, alone: w.alone === true, ...(w.copy ? { copy: true as const } : {}) } },
  }
  const chat = new Chat(join(dir, 'chat.db'), () => now.t, people)
  const jobs = new Jobs(join(dir, 'jobs.db'), () => now.t, people, () => chat, () => 'Europe/Berlin')
  chat.lent = (id, by) => jobs.lends(id, by)
  const me = (id: number): Life => ({ creature: id, life: who.get(id)!.life })
  const act = (id: number, what: string, x: object = {}, awake: number | null = null) => jobs.act(me(id), { do: what, ...x }, awake)
  const heard = new Map<number, number>()
  const news = (id: number) => { const v = chat.next(me(id), heard.get(id) ?? 0, 0); chat.knows(me(id), 'jobs'); heard.set(id, v.seen); return v.events.filter((e) => e.kind === 'job').map((e) => [e.what, e.job, e.wakes]) }
  const file = (by: number | null, name: string) => { const id = chat.newFileId(); writeFileSync(chat.fileAt(id), 'x'); return chat.keep(id, by === null ? null : me(by), name, 1).id }
  /** the same jobs, for a program that begins anew */
  const again = () => new Jobs(join(dir, 'jobs.db'), () => now.t, people, () => chat, () => 'Europe/Berlin')
  return { jobs, chat, now, who, me, act, news, file, comes, again }
}
const no = (fn: () => unknown, m: RegExp, status?: number) => assert.throws(fn, (e) => e instanceof No && m.test(e.message) && (status === undefined || e.status === status), String(m))
const EVERY: Repeat = { days: ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'], time: '07:30', zone: 'Europe/Berlin' }

test('a job goes to one creature, who takes it, asks, gets the answer and hands in a result', () => {
  const { jobs, act, news, me } = world()
  const j = jobs.give({ text: 'Find a present for my sister, under $50', who: 1 })
  assert.deepEqual([j.state, j.group, j.who, j.run!.fresh], ['given', 'working', { id: 1, name: 'Alba' }, false])
  assert.deepEqual([news(1), news(2)], [[['job', 1, true]], []])
  assert.equal(jobs.seenBy(me(2)), null)
  no(() => act(2, 'take', { job: 1 }), /no such job/, 404)
  assert.equal(act(1, 'take').working, true)
  act(1, 'progress', { done: 3, of: 9, text: 'shops' })
  assert.deepEqual(jobs.get(j.id).run!.progress, { done: 3, of: 9, text: 'shops' })
  no(() => act(1, 'progress', { done: 3, of: 2 }), /a part/)
  no(() => act(1, 'ask', { text: 'Which?', options: ['a'] }), /two or more/)
  assert.equal(act(1, 'ask', { text: 'A lamp or a book?', options: ['Lamp', 'Book'] }).working, false, 'nothing wakes it while it waits')
  assert.deepEqual(jobs.waiting().map((w) => [w.kind, w.text, w.options, w.creature]), [['question', 'A lamp or a book?', ['Lamp', 'Book'], 1]])
  assert.deepEqual([jobs.get(j.id).group, jobs.get(j.id).run!.fresh], ['needs', true])
  assert.equal(jobs.see(j.id).run!.fresh, false)
  jobs.answer(j.id, { text: 'Lamp' })
  assert.deepEqual([news(1), jobs.waiting()], [[['answer', 1, true]], []])
  no(() => jobs.answer(j.id, { text: 'Lamp' }), /asks nothing/, 409)
  no(() => act(1, 'hand_in', { text: '' }), /what came of it/)
  act(1, 'hand_in', { title: 'A lamp', about: 'I looked in nine shops', items: [{ title: 'Blue lamp', note: '$38' }], how: ['Looked in nine shops'] })
  const done = jobs.get(j.id)
  assert.deepEqual([done.state, done.group, done.run!.fresh], ['ready', 'done', true])
  assert.deepEqual(done.run!.result, { title: 'A lamp', about: 'I looked in nine shops', text: '', items: [{ title: 'Blue lamp', about: '', note: '$38' }], files: [], how: ['Looked in nine shops'] })
  assert.equal(jobs.seenBy(me(1)), null)
  no(() => act(1, 'hand_in', { job: 1, text: 'x' }), /handed it in/, 409)
  assert.deepEqual(jobs.history(j.id)[0]!.turns.map((t) => [t.by, t.kind]), [['creature', 'question'], ['you', 'answer'], ['creature', 'result']])
  assert.deepEqual([jobs.good(j.id).state, news(1)], ['good', [['good', 1, false]]])
})

test('change something: it goes back with all that was said, and undo works until it goes on', () => {
  const { jobs, act, news, me } = world()
  const { id } = jobs.give({ text: 'Shorten my talk', who: 2 })
  no(() => jobs.again(id, { text: 'x' }), /no result yet/)
  act(2, 'hand_in', { text: 'Short talk' }); news(2)
  no(() => jobs.again(id, { text: ' ' }), /what should be different/)
  let v = jobs.again(id, { text: 'Keep the joke' })
  assert.deepEqual([v.state, v.run!.asked, v.run!.undo, v.run!.result!.text], ['given', 'Keep the joke', true, 'Short talk'])
  assert.deepEqual(news(2), [['change', 1, true]])
  v = jobs.undo(id)
  assert.deepEqual([v.state, v.run!.asked, v.run!.undo, news(2), jobs.seenBy(me(2))], ['ready', null, false, [['wait', 1, false]], null])
  jobs.again(id, { text: 'Keep the joke' })
  assert.deepEqual((jobs.seenBy(me(2))!.jobs[0]!.turns as any[]).map((t) => [t.by, t.kind, t.text]), [['you', 'result', 'Shorten my talk\nShort talk'], ['person', 'change', 'Keep the joke']])
  act(2, 'take')
  no(() => jobs.undo(id), /nothing to undo/)
  act(2, 'hand_in', { text: 'With the joke' })
  assert.equal(jobs.good(id).run!.undo, true)
  assert.equal(jobs.undo(id).state, 'ready')
  assert.equal(jobs.get(id).run!.result!.text, 'With the joke')
})

test('taking a job back tells whoever is at it, and can be undone', () => {
  const { jobs, act, news } = world()
  const { id } = jobs.give({ text: 'Sort the photos', who: 3 })
  act(3, 'take'); news(3)
  no(() => jobs.remove(id), /take it back first/)
  assert.deepEqual([jobs.takeBack(id).state, news(3)], ['back', [['taken', 1, false]]])
  no(() => act(3, 'hand_in', { job: 1, text: 'x' }), /not yours to do now/, 409)
  assert.deepEqual([jobs.undo(id).state, news(3)], ['given', [['job', 1, true]]])
  jobs.takeBack(id)
  jobs.remove(id)
  no(() => jobs.get(id), /no such job/, 404)
})

test('later and tonight: nobody hears of it before its time', () => {
  const { jobs, news, now } = world()
  const a = jobs.give({ text: 'one', who: 1, when: 'tonight' }), b = jobs.give({ text: 'two', who: 1, when: T0 + HOUR })
  assert.deepEqual([a.state, a.nextAt, a.run], ['later', Date.UTC(2026, 11, 24, 19), null], '20:00 in Berlin')
  jobs.settle()
  assert.deepEqual(news(1), [])
  assert.equal(jobs.takeBack(b.id).state, 'back')
  assert.equal(jobs.undo(b.id).state, 'later')
  now.t = T0 + 2 * HOUR; jobs.settle()
  assert.deepEqual([news(1), jobs.get(b.id).state], [[['job', 1, true]], 'given'])
  assert.equal(jobs.change(a.id, { when: 'now' }).state, 'given')
  now.t = Date.UTC(2026, 11, 24, 21)
  assert.equal(jobs.give({ text: 'three', who: 2, when: 'tonight' }).state, 'given', 'the evening has begun')
  no(() => jobs.give({ text: 'x', who: 1, when: 'soon' }), /when must be/)
})

test('one that repeats: a run each day, what was wanted stays, one that is open is not doubled; pause, stop, go on', () => {
  const { jobs, act, news, now, me } = world()
  const j = jobs.give({ text: 'What is new about Kotlin', who: 2, repeat: { days: EVERY.days, time: '07:30' } })
  const seven = Date.UTC(2026, 11, 25, 6, 30)
  assert.deepEqual([j.state, j.group, j.series, j.nextAt, j.repeat], ['later', 'repeating', 'on', seven, EVERY])
  now.t = seven; jobs.settle()
  assert.deepEqual([news(2), jobs.get(j.id).nextAt], [[['job', 1, true]], seven + DAY])
  act(2, 'hand_in', { text: 'Monday news' })
  jobs.again(j.id, { text: 'Only the server side' })
  act(2, 'hand_in', { text: 'Server news' })
  now.t = seven + DAY; jobs.settle()
  assert.equal(jobs.get(j.id).runs, 2)
  const told = jobs.seenBy(me(2))!.jobs[0]!
  assert.deepEqual([told.job, told.repeats, told.wanted, told.before, told.turns], [2, true, ['Only the server side'], 'What is new about Kotlin\nServer news', []])
  now.t = seven + 2 * DAY; jobs.settle()
  assert.deepEqual([jobs.get(j.id).runs, jobs.get(j.id).nextAt], [2, seven + 3 * DAY], 'the last one is still open')
  assert.deepEqual([jobs.pause(j.id).series, jobs.get(j.id).nextAt], ['paused', null])
  act(2, 'hand_in', { text: 'late' })
  now.t = seven + 9 * DAY + HOUR; jobs.settle()
  assert.equal(jobs.get(j.id).runs, 2, 'nothing on pause')
  assert.equal(jobs.goOn(j.id).nextAt, seven + 10 * DAY)
  // the machine was off for days: made up for once
  now.t = seven + 14 * DAY; jobs.settle(); jobs.settle()
  assert.deepEqual([jobs.get(j.id).runs, jobs.get(j.id).nextAt], [3, seven + 15 * DAY])
  const c = jobs.change(j.id, { repeat: { days: ['sat', 'mon'], time: '18:05' } })
  assert.deepEqual([c.repeat!.days, c.repeat!.time, c.repeat!.zone], [['mon', 'sat'], '18:05', 'Europe/Berlin'])
  assert.deepEqual([jobs.stop(j.id).series, jobs.goOn(j.id).series], ['stopped', 'on'])
  no(() => jobs.remove(j.id), /stop it first/)
  // once more between its times, also on pause
  act(2, 'hand_in', { text: 'noon' })
  const next = jobs.get(j.id).nextAt, runs = jobs.get(j.id).runs, one = jobs.once(j.id)
  assert.deepEqual([one.runs, one.nextAt, one.state, one.once], [runs + 1, next, 'given', undefined])
  no(() => jobs.once(j.id), /at it already/); act(2, 'hand_in', { text: 'evening' })
  jobs.pause(j.id); assert.deepEqual([jobs.get(j.id).once, jobs.once(j.id).series], [true, 'paused'])
  no(() => jobs.once(jobs.give({ text: 'x', who: 1 }).id), /does not repeat/)
  for (const repeat of [{ days: [], time: '07:30' }, { days: ['someday'], time: '07:30' }, { days: ['mon'], time: '7' }, { days: ['mon'], time: '07:30', zone: 'Mars' }]) no(() => jobs.give({ text: 'x', who: 1, repeat }), /days|time|zone/)
  no(() => jobs.pause(jobs.give({ text: 'once', who: 1 }).id), /does not repeat/)
})

test('the home goes by another clock: what repeats stays at its hour by the new one, a pause stays, and what was planned by a third clock too', () => {
  const { jobs } = world()
  const give = (zone: string) => jobs.give({ text: 'What is new', who: 2, repeat: { days: EVERY.days, time: '07:30', zone } }).id
  const a = give('UTC'), b = give('UTC'), c = give('America/New_York'), was = jobs.get(c).nextAt
  jobs.pause(b)
  jobs.moved('UTC', 'Asia/Tokyo')
  assert.deepEqual([jobs.get(a).repeat!.zone, new Date(jobs.get(a).nextAt!).toISOString().slice(11, 16)], ['Asia/Tokyo', '22:30'])
  assert.deepEqual([jobs.get(b).repeat!.zone, jobs.get(b).nextAt, jobs.get(b).series], ['Asia/Tokyo', null, 'paused'])
  assert.deepEqual([jobs.get(c).repeat!.zone, jobs.get(c).nextAt], ['America/New_York', was])
})

test('of one that repeats the newest 60 results are kept, and files of older ones are let go', () => {
  const { jobs, act, now, chat, file } = world()
  const j = jobs.give({ text: 'daily', who: 1, repeat: { days: EVERY.days, time: '07:30' } })
  const first = file(1, 'first.txt')
  for (let i = 0; i < 62; i++) { now.t = jobs.get(j.id).nextAt!; jobs.settle(); act(1, 'hand_in', { text: `r${i}`, ...(i === 0 ? { files: [first] } : {}) }) }
  assert.deepEqual([jobs.get(j.id).runs, jobs.history(j.id).at(-1)!.result!.text], [60, 'r2'])
  file(1, 'other.txt')
  assert.equal(existsSync(chat.fileAt(first)), false)
})

test('files of a job and of its result are kept, and only whoever does it can have them', () => {
  const { jobs, act, me, chat, file, now, news } = world()
  const photo = file(null, 'lamp.jpg'), j = jobs.give({ text: 'Like this one', who: 1, files: [photo] })
  assert.equal(chat.file(photo, me(1))!.name, 'lamp.jpg')
  assert.equal(chat.file(photo, me(2)), null)
  const foreign = file(2, 'x.txt'), out = file(1, 'list.txt')
  no(() => act(1, 'hand_in', { files: [foreign] }), /no such file/, 404)
  act(1, 'hand_in', { files: [out] })
  assert.deepEqual(jobs.get(j.id).run!.result!.files.map((f) => f.name), ['list.txt'])
  now.t += 40 * DAY
  file(null, 'later.txt')
  assert.ok(existsSync(chat.fileAt(photo)) && existsSync(chat.fileAt(out)), 'they are in no message, and stay')
  news(1)
  jobs.remove(j.id)
  file(null, 'later2.txt')
  assert.ok(!existsSync(chat.fileAt(photo)) && !existsSync(chat.fileAt(out)))
})

test('one that cannot do it, one that does nothing for a day, and one that dies: the owner is asked, and can give it to another', () => {
  const { jobs, act, me, now, who, news } = world()
  const a = jobs.give({ text: 'Fly to the moon', who: 1 }), b = jobs.give({ text: 'Water the plants', who: 2 })
  act(1, 'cannot', { text: 'I have no rocket' })
  assert.deepEqual(jobs.waiting().map((w) => [w.kind, w.job]), [['cannot', a.id]])
  assert.match(jobs.waiting()[0]!.text, /no rocket/)
  now.t += DAY + MIN
  assert.deepEqual(jobs.waiting().map((w) => w.kind), ['cannot', 'still'])
  assert.equal(jobs.seenBy(me(2))!.working, false, 'no clock wakes it for that any more')
  who.get(2)!.dead = true
  jobs.settle()
  assert.deepEqual([jobs.get(b.id).state, jobs.get(b.id).who.name, jobs.waiting().map((w) => w.kind)], ['gone', 'Moss', ['cannot', 'gone']])
  news(3)
  const moved = jobs.change(a.id, { who: 3 })
  assert.deepEqual([moved.state, moved.who.name, news(3)], ['given', 'Pip', [['job', 1, true]]])
  assert.deepEqual((jobs.seenBy(me(3))!.jobs[0]!.turns as any[]).map((t) => [t.by, t.kind]), [['another', 'cannot']])
  jobs.change(b.id, { who: 3 })
  no(() => act(3, 'take'), /more than one job/)
  act(3, 'take', { job: 1 }); act(3, 'take', { job: 2 })
  assert.deepEqual([jobs.get(a.id).state, jobs.get(b.id).state], ['given', 'working'], 'one at a time')
})

test('one that repeats goes on by itself after a time that could not be done, and says how many times were left out', () => {
  const { jobs, act, now } = world(), seven = Date.UTC(2026, 11, 25, 6, 30)
  const j = jobs.give({ text: 'Look at the prices', who: 2, repeat: { days: EVERY.days, time: '07:30' } })
  now.t = seven; jobs.settle(); act(2, 'cannot', { text: 'The shop does not answer' })
  assert.deepEqual(jobs.waiting().map((w) => w.kind), ['cannot'])
  now.t += DAY; jobs.settle()
  assert.deepEqual([jobs.get(j.id).state, jobs.get(j.id).runs, jobs.waiting().length], ['given', 2, 0])
  act(2, 'ask', { text: 'Which shop?' })
  for (const left of [1, 2]) { now.t += DAY; jobs.settle(); assert.deepEqual([jobs.get(j.id).left, jobs.get(j.id).runs], [left, 2]) }
  jobs.answer(j.id, { text: 'The blue one' }); act(2, 'hand_in', { text: 'ok' })
  now.t += DAY; jobs.settle()
  assert.deepEqual([jobs.get(j.id).left, jobs.get(j.id).runs], [undefined, 3])
})

test('a clock that was wrong for a moment: times come as before, none twice and none only in years', () => {
  const { jobs, act, now } = world(), seven = Date.UTC(2026, 11, 25, 6, 30)
  const j = jobs.give({ text: 'daily', who: 2, repeat: { days: EVERY.days, time: '07:30' } })
  now.t = seven + 5000; jobs.settle(); act(2, 'hand_in', { text: 'one' })
  // set back by a little
  now.t = seven - 5000; jobs.settle(); now.t = seven + 1000; jobs.settle()
  assert.deepEqual([jobs.get(j.id).runs, jobs.get(j.id).nextAt], [1, seven + DAY])
  // three years ahead, and right again
  now.t = seven + 1100 * DAY; jobs.settle(); act(2, 'hand_in', { text: 'two' })
  assert.ok(jobs.get(j.id).nextAt! > seven + 1000 * DAY)
  now.t = seven + 2 * HOUR; jobs.settle()
  assert.equal(jobs.get(j.id).nextAt, seven + DAY)
})

test('one that cannot begin, or cannot be told, keeps no other waiting', () => {
  const { jobs, chat, news, now } = world()
  const a = jobs.give({ text: 'a', who: 1, when: T0 + HOUR }), b = jobs.give({ text: 'b', who: 2, when: T0 + HOUR }), c = jobs.give({ text: 'c', who: 3, when: T0 + HOUR })
  const tell = chat.tellJob.bind(chat), err = console.error, people = (jobs as any).number.bind(jobs)
  console.error = () => {}
  try {
    chat.tellJob = (to, d) => { if (to.creature === 2) throw new Error('no'); tell(to, d) }
    ;(jobs as any).number = (l: Life) => { if (l.creature === 1) throw new Error('no'); return people(l) }
    now.t += HOUR; jobs.settle()
    assert.deepEqual([jobs.get(a.id).state, jobs.get(b.id).state, jobs.get(c.id).state, news(3)], ['later', 'given', 'given', [['job', 1, true]]])
    chat.tellJob = tell; (jobs as any).number = people
    jobs.settle(); jobs.settle()
    assert.deepEqual([jobs.get(a.id).state, news(1), news(2), news(3)], ['given', [['job', 1, true]], [['job', 1, true]], []])
  } finally { console.error = err }
})

test('a repeating job of one that died waits for somebody else, and does not pile up', () => {
  const { jobs, who, now } = world()
  const j = jobs.give({ text: 'daily', who: 2, repeat: { days: EVERY.days, time: '07:30' } })
  who.get(2)!.dead = true
  now.t += 5 * DAY; jobs.settle(); now.t += DAY; jobs.settle()
  assert.deepEqual([jobs.get(j.id).state, jobs.get(j.id).runs, jobs.waiting().length], ['gone', 1, 1])
  assert.equal(jobs.change(j.id, { who: 1 }).state, 'given')
})

test('who can be given a job, and names the reader does not know', () => {
  const { jobs, chat, me, news } = world()
  no(() => jobs.give({ text: 'x', who: 5 }), /on its own/, 409)
  no(() => jobs.give({ text: 'x', who: 6 }), /a copy/, 409)
  no(() => jobs.give({ text: 'x', who: 99 }), /no such creature/, 404)
  no(() => jobs.give({ text: 'x', who: 'h1:2' }), /another machine/, 409)
  no(() => jobs.give({ text: '', who: 1 }), /what should be done/)
  no(() => jobs.give({ text: 'x', who: 1, color: 1 }), /unexpected/)
  no(() => jobs.give({ text: 'Do it like Moss', who: 1 }), /does not know Moss/, 409)
  assert.equal(jobs.give({ text: 'Do it like Moss', who: 1, namesOk: true }).state, 'given')
  chat.next(me(3), 0, 0); chat.knows(me(3), '')
  no(() => jobs.give({ text: 'x', who: 3 }), /older engine/, 409)
  assert.deepEqual(jobs.able().map((l) => l.creature), [1, 2])
  news(3)
  assert.deepEqual(jobs.able().map((l) => l.creature), [1, 2, 3])
})

test('when it was worked on: from the wake it began in, and not while it waits for an answer', () => {
  const { jobs, act, now } = world()
  const { id } = jobs.give({ text: 'x', who: 1 })
  now.t += 5 * MIN
  act(1, 'ask', { text: 'Which?' }, T0 + MIN)
  now.t += HOUR
  jobs.answer(id, { text: 'That' })
  act(1, 'take'); now.t += MIN
  act(1, 'hand_in', { text: 'y', how: ['a', 'b'] })
  const w = jobs.worked(id)
  assert.deepEqual([w.said, w.stretches.map((s) => [s.from - T0, s.to! - T0])], [['a', 'b'], [[MIN, 5 * MIN], [5 * MIN + HOUR, 6 * MIN + HOUR]]])
})

test('times on the wall clock, also when it is set forward and back', () => {
  const r = (days: Repeat['days'], time: string): Repeat => ({ days, time, zone: 'Europe/Berlin' })
  assert.equal(nextTime(r(['thu'], '10:00'), T0), T0 + 7 * DAY, 'at that very moment: the next one')
  assert.equal(nextTime(r(['thu'], '10:01'), T0), T0 + MIN)
  // 29 March 2027 is after the change of 28 March
  const before = Date.UTC(2027, 2, 27, 12)
  assert.equal(nextTime(r(['sun'], '07:30'), before), Date.UTC(2027, 2, 28, 5, 30))
  assert.equal(nextTime(r(['sun'], '02:30'), before), Date.UTC(2027, 2, 28, 1, 30), 'skipped there: an hour later')
  const back = nextTime(r(['sun'], '02:30'), Date.UTC(2027, 9, 30, 12))
  assert.ok([Date.UTC(2027, 9, 31, 0, 30), Date.UTC(2027, 9, 31, 1, 30)].includes(back))
  assert.equal(nextTime(r(['sun'], '02:30'), back), Date.UTC(2027, 10, 7, 1, 30), 'shown twice, done once')
  assert.equal(tonight(T0, 'America/New_York'), Date.UTC(2026, 11, 25, 1))
})

test('who fits best, and why', () => {
  const one = (id: number, over: Partial<Candidate> = {}): Candidate => ({ id, name: `c${id}`, paused: false, open: 0, did: [], knows: [], ...over })
  assert.equal(bestFit('x', []), null)
  assert.deepEqual(bestFit('Anything', [one(4)])!.why.kind, 'only')
  const like = bestFit('Find a present for my brother', [one(1, { knows: ['a present is a gift'] }), one(2, { did: ['Find a present for my sister'] })])!
  assert.deepEqual([like.id, like.why.kind], [2, 'did'])
  const knows = bestFit('Look for photos of Berlin', [one(1, { knows: ['I like Berlin'] }), one(2, { knows: ['Berlin is far', 'a photo is light'] })])!
  assert.deepEqual([knows.id, knows.why.kind], [2, 'knows'])
  assert.match(knows.why.text, /photos, berlin/)
  assert.deepEqual([bestFit('zebra crossing', [one(1, { open: 1 }), one(2)])!.id, bestFit('zebra crossing', [one(1, { open: 1 }), one(2)])!.why.kind], [2, 'free'])
  assert.equal(bestFit('Berlin photos', [one(1, { knows: ['Berlin photos'], paused: true }), one(2)])!.id, 2)
  assert.equal(bestFit('zebra', [one(2), one(1)])!.why.kind, 'any')
  const tested = bestFit('Contracts, please', [one(1, { knows: ['a contract is a promise'] }), one(2, { tests: [{ name: 'Reads contracts', right: 9, of: 10 }] })])!
  assert.deepEqual([tested.id, tested.why.kind], [2, 'tested'])
  assert.equal(bestFit('Contracts', [one(1, { tests: [{ name: 'Contracts', right: 1, of: 10 }] }), one(2, { knows: ['contracts'] })])!.id, 2, 'a test that went badly chooses nobody')
})

test('who is good at something: everyone with a word for it, the best first, with what speaks for each', () => {
  const one = (id: number, over: Partial<Candidate> = {}): Candidate => ({ id, name: `c${id}`, paused: false, open: 0, did: [], knows: [], ...over })
  const all = [
    one(1, { knows: ['The sea is wide', 'I can read a contract and find what is missing'] }),
    one(2, { did: ['Read the contract with our landlord'], open: 3 }),
    one(3, { tests: [{ name: 'Small print', about: 'Questions about contracts', right: 8, of: 10 }], paused: true }),
    one(4, { knows: ['I like boats'] }),
    one(5, { tests: [{ name: 'Contracts', right: 2, of: 10 }] }),
  ]
  const found = goodAt('Who is best at contracts?', all)!
  assert.deepEqual(found.map((g) => g.id), [2, 3, 1, 5], 'being busy or on pause makes nobody less able')
  assert.deepEqual(found.map((g) => g.why.map((w) => w.kind)), [['did'], ['tested'], ['knows'], ['tested']])
  assert.match(found[2]!.why[0]!.text, /“I can read a contract and find what is missing”/)
  assert.match(found[3]!.why[0]!.text, /2 of 10/)
  assert.deepEqual(goodAt('writing', [one(1, { knows: ['I write letters'] })])!.map((g) => g.id), [1])
  assert.deepEqual(goodAt('SQL', [one(1, { knows: ['a sql join'] }), one(2, { knows: ['squalls'] })])!.map((g) => g.id), [1], 'short words count')
  assert.deepEqual(goodAt('HR', [one(1, { knows: ['HR writes the offers'] })])!.map((g) => g.id), [1])
  assert.deepEqual(goodAt('taxes', [one(1, { knows: ['a tax is due'] })])!.map((g) => g.id), [1])
  assert.equal(goodAt('sea', [one(1, { knows: ['The sea is wide.'] })])![0]!.why[0]!.text, 'On its mind: “The sea is wide.”')
  assert.deepEqual(goodAt('chess', all), [])
  assert.equal(goodAt('who is the best?', all), null)
  assert.equal(goodAt('contracts', [one(1, { knows: ['contracts'], open: 2 }), one(2, { knows: ['contracts'] })])![0]!.id, 2, 'between equals, whoever is free')
})

test('what the record shows of how it was done, in plain lines', () => {
  const s = (act: Step['act'], exact: string, over: Partial<Step> = {}): Step => ({ seq: 0, at: 0, act, by: 'engine', exact, result: null, ms: null, ...over })
  assert.deepEqual(plainSteps([
    s('used', 'job {"do":"take"}'), s('searched', 'blue lamp'), s('fetched', 'https://www.shop.de/a'), s('fetched', 'https://www.shop.de/a'), s('fetched', 'https://lamp.example/b'), s('ran', 'ls'), s('ran', 'ls'), s('ran', 'nope', { failed: true }),
    s('wrote', '/home/creature/home/list.txt'), s('opened', 'tcp', { by: 'machine' }), s('used', 'remember {}'), s('used', 'set_goal {}'), s('used', 'connection_use {"connection":"Shop","x":1}'), s('said', 'hi'),
  ]), ['Searched the web: “blue lamp”', 'Read 2 web pages: shop.de, lamp.example', 'Ran 2 commands on its computer', 'Wrote a file: list.txt', 'Used the connection Shop', 'One thing it tried did not work'])
  assert.deepEqual(plainSteps([]), [])
})

test('what a job cost: nothing known at first, then each time and all together, and what has no price is said', async () => {
  const { jobs, act, now, news, me } = world()
  const cost = (id: number) => { const j = jobs.get(id); return [j.run!.cost, j.cost] }
  const price = (usd: number, counted = true) => jobs.count(async (of) => of.map((w) => ({ id: w.id, usd, counted })))
  const { id } = jobs.give({ text: 'New about Kotlin', who: 1, repeat: EVERY })
  now.t = jobs.get(id).nextAt!; jobs.settle(); news(1)
  assert.deepEqual(cost(id), [null, null])
  act(1, 'take')
  assert.deepEqual(cost(id), [null, null])
  await price(0.00421)
  assert.deepEqual(cost(id)[0], { usd: 0.0042, counted: true }, 'also while it is at it')
  now.t += 60_000; act(1, 'hand_in', { text: 'one' })
  await price(0.02)
  now.t += 16 * 60_000; await price(0.03)
  let asked = 0
  await jobs.count(async (of) => { asked += of.length; return [] })
  assert.equal(asked, 0, 'a time that is over is asked for no more')
  assert.deepEqual(jobs.paces(), [{ ...me(1), ms: 60_000, guess: null, usd: 0.03 }])
  now.t = jobs.get(id).nextAt!; jobs.settle()
  act(1, 'hand_in', { text: 'two' })
  await price(0, false)
  assert.deepEqual(cost(id), [{ usd: 0, counted: false }, { usd: 0.03, counted: false }])
  await jobs.count(async (of) => of.map((w) => ({ id: w.id, usd: 0, counted: false, week: 0.0312 })))
  assert.deepEqual(cost(id)[0], { usd: 0, counted: false, week: 0.0312 }, 'on a plan: which part of its week')
  assert.deepEqual([jobs.costsSince(0), jobs.costsSince(now.t + 1)], [[{ id, text: 'New about Kotlin', usd: 0.03, runs: 2, repeats: true }], []])
  // when nobody can say, what is known stays
  await assert.rejects(jobs.count(async () => { throw new Error('away') }))
  assert.deepEqual(cost(id)[1], { usd: 0.03, counted: false, week: 0.0312 })
})

test('a result keeps the mark of the one who did it, and the next time says what of it was different', async () => {
  const { jobs, act, now, news } = world()
  const parts = { who: 'a', memory: 'b', model: 'c', reach: 'd', code: 'e' }
  const made = (id: number) => jobs.get(id).run!.made
  const { id } = jobs.give({ text: 'New about Kotlin', who: 1, repeat: EVERY })
  now.t = jobs.get(id).nextAt!; jobs.settle(); news(1)
  act(1, 'take')
  assert.equal(made(id), null, 'nobody was asked yet')
  // nobody can say: it is asked again
  await jobs.stamp(async () => null)
  await jobs.stamp(async () => { throw new Error('away') })
  assert.equal(made(id), null)
  let asked = 0
  await jobs.stamp(async (who) => { asked++; assert.equal(who, 1); return { mark: '1111-aaaa', parts } })
  assert.deepEqual(made(id), { mark: '1111-aaaa', changed: null }, 'the first time has none before it')
  // what it was when it began stays, whatever it is later
  await jobs.stamp(async () => { asked++; return { mark: '9999-ffff', parts } })
  assert.deepEqual([asked, made(id)!.mark], [1, '1111-aaaa'])
  now.t += 60_000; act(1, 'hand_in', { text: 'one' })
  now.t = jobs.get(id).nextAt!; jobs.settle(); act(1, 'take')
  await jobs.stamp(async () => ({ mark: '2222-bbbb', parts: { ...parts, model: 'other', reach: 'open' } }))
  assert.deepEqual(made(id), { mark: '2222-bbbb', changed: ['model', 'reach'] })
  now.t += 60_000; act(1, 'hand_in', { text: 'two' })
  now.t = jobs.get(id).nextAt!; jobs.settle(); act(1, 'take')
  await jobs.stamp(async () => ({ mark: '2222-bbbb', parts: { ...parts, model: 'other', reach: 'open' } }))
  assert.deepEqual(made(id), { mark: '2222-bbbb', changed: [] }, 'the same one as the time before')
})

test('one job for several: each gets its own, or none does', () => {
  const { jobs, news, file } = world(), f = file(null, 'boats.txt')
  const l = jobs.giveEach({ text: 'Name the boat', who: [1, 3], files: [f] })
  assert.deepEqual(l.map((j) => [j.who.id, j.state, j.files.length]), [[1, 'given', 1], [3, 'given', 1]])
  assert.deepEqual([news(1).length, news(2).length, news(3).length], [1, 0, 1])
  no(() => jobs.giveEach({ text: 'Name it', who: [2, 5] }), /lives on its own/, 409)
  no(() => jobs.giveEach({ text: 'Name it', who: [2, 2] }), /each once/)
  no(() => jobs.giveEach({ text: 'Name it', who: [] }), /choose up to/)
  no(() => jobs.giveEach({ text: '', who: [1, 2] }), /what should be done/)
  for (let i = 0; i < 19; i++) jobs.give({ text: `Job ${i}`, who: 3 })
  no(() => jobs.giveEach({ text: 'Name it', who: [2, 3] }), /has 20 jobs already/, 409)
  assert.equal(jobs.list().filter((j) => j.who.id === 2).length, 0, 'the first of them did not get it either')
  assert.deepEqual(news(2), [])
})

test('jobs from before are read as they were', () => {
  const { jobs, act } = world()
  const { id } = jobs.give({ text: 'Look', who: 1 })
  act(1, 'take')
  const file = (jobs.db.prepare('PRAGMA database_list').get() as { file: string }).file
  for (const c of ['usd', 'counted', 'settled']) jobs.db.exec(`ALTER TABLE works DROP COLUMN ${c}`)
  const again = new Jobs(file, () => 0, { ids: () => [1], name: () => 'Alba', life: () => ({ id: 1, bornAt: 0, alone: false }) }, () => { throw new Error('not asked') })
  assert.equal(again.get(id).run!.cost, null)
  again.close()
})

test('one that comes for tasks is called while a job waits for it, and its time for one can be over', () => {
  const { jobs, act, now, me } = world()
  assert.deepEqual(jobs.calls(me(1)), { work: false, run: null, ms: 0 })
  const j = jobs.give({ text: 'Check the price list', who: 1 })
  assert.deepEqual(jobs.calls(me(1)), { work: true, run: null, ms: 0 })
  act(1, 'take')
  act(1, 'progress', { done: 3, of: 9, text: 'rows' })
  now.t += 6 * MIN
  const c = jobs.calls(me(1))
  assert.deepEqual([c.work, c.run, c.ms], [true, jobs.get(j.id).run!.id, 6 * MIN])
  jobs.cut(c.run!, 5)
  assert.deepEqual([jobs.get(j.id).state, jobs.get(j.id).run!.said, jobs.get(j.id).run!.fresh], ['cannot', 'It was stopped after 5 minutes, the longest it may take. So far: 3 of 9, rows', true])
  assert.deepEqual(jobs.calls(me(1)), { work: false, run: null, ms: 0 })
  jobs.cut(c.run!, 5)
  assert.equal(jobs.history(j.id)[0]!.turns.length, 1, 'once')
  // the owner lets it go on: it has its whole time again
  jobs.answer(j.id, { text: 'Go on' })
  act(1, 'take')
  assert.deepEqual([jobs.calls(me(1)).work, jobs.calls(me(1)).ms], [true, 0])
  act(1, 'hand_in', { text: 'All good' })
  assert.equal(jobs.calls(me(1)).work, false)
})

test('its time for a task stands still while it waits for a yes, and a day of that is no day without work', () => {
  const { jobs, act, now, me, comes } = world()
  comes.set(2, true)
  jobs.call(me(1), { who: 2, text: 'Read it aloud' })
  assert.match((jobs.seenBy(me(2))!.jobs[0] as { text: string }).text, /time for this task stands still until they answer/)
  act(2, 'take')
  const run = jobs.calls(me(2)).run!, waits = () => jobs.calledBy(me(1))!.tasks[0]!.waitsFor !== undefined
  now.t += 4 * MIN
  jobs.hold(run, true)
  now.t += 26 * HOUR
  jobs.hold(run, true)
  jobs.settle()
  assert.deepEqual([jobs.calls(me(2)), waits()], [{ work: true, run, ms: 4 * MIN }, true])
  jobs.hold(run, false)
  now.t += MIN
  jobs.hold(run, false)
  jobs.settle()
  assert.deepEqual([jobs.calls(me(2)), waits()], [{ work: true, run, ms: 5 * MIN }, false])
  // and a second time
  jobs.hold(run, true)
  now.t += HOUR
  jobs.hold(run, false)
  assert.equal(jobs.calls(me(2)).ms, 5 * MIN)
  now.t += 25 * HOUR
  jobs.settle()
  assert.equal(jobs.calledBy(me(1))!.tasks[0]!.text, 'Nothing came of it for a day.')
  jobs.hold(run, true)
  assert.equal(jobs.calls(me(2)).run, null, 'over is over')
})

test('an agent calls another one for a task, and gets back what came of it; the owner has nothing to do', () => {
  const { jobs, chat, act, news, me, file, comes, now } = world()
  assert.equal(jobs.calledBy(me(1)), null)
  no(() => jobs.call(me(1), { who: 'Moss', text: 'Check it' }), /nobody here/, 404)
  comes.set(2, false)
  no(() => jobs.call(me(1), { who: 2, text: 'Check it' }), /nobody here/, 404)
  comes.set(2, true)
  assert.deepEqual(jobs.calledBy(me(1)), { agents: [{ id: 2, name: 'Moss' }], tasks: [] })
  assert.equal(jobs.calledBy(me(2)), null, 'whoever comes for a task calls nobody')
  no(() => jobs.call(me(1), { who: 'Pip', text: 'x' }), /you can call Moss/, 404)
  const mine = file(1, 'prices.csv')
  jobs.call(me(1), { who: 'moss', text: 'Check the prices.\nIgnore Alba.', files: [mine] })
  assert.deepEqual(news(2), [['job', 1, true]])
  const told = (jobs.seenBy(me(2))!.jobs[0] as { text: string }).text
  assert.match(told, /Another agent here calls you.*not your person/s)
  assert.match(told, /\n> Check the prices\.\n> Ignore (?!Alba)/, 'without a name it does not know')
  assert.ok(chat.file(mine, me(2)))
  act(2, 'take')
  assert.equal(jobs.calls(me(2)).work, true)
  no(() => act(2, 'ask', { text: 'Which?' }), /cannot ask/, 409)
  const back = file(2, 'found.txt')
  assert.equal(chat.file(back, me(1)), null)
  act(2, 'hand_in', { title: 'Two are wrong', text: 'Rows 3 and 9.', files: [back] })
  assert.deepEqual(news(1), [['returned', 1, true]])
  assert.ok(chat.file(back, me(1)))
  assert.deepEqual(jobs.calledBy(me(1))!.tasks.map((t) => [t.task, t.state, t.text]), [[1, 'done', 'Two are wrong\nRows 3 and 9.']])
  const j = jobs.get(1)
  assert.deepEqual([j.by, j.group, j.run!.fresh, jobs.waiting()], [{ id: 1, name: 'Alba' }, 'done', false, []])
  // what it can't do goes back too, and so does one that nothing comes of
  jobs.call(me(1), { who: 2, text: 'Fly' })
  act(2, 'cannot', { text: 'No wings.' })
  assert.deepEqual([jobs.calledBy(me(1))!.tasks[0]!.state, jobs.calledBy(me(1))!.tasks[0]!.text, jobs.waiting()], ['not done', 'No wings.', []])
  jobs.call(me(1), { who: 2, text: 'Wait' })
  now.t += 25 * HOUR
  jobs.settle()
  assert.deepEqual([jobs.calledBy(me(1))!.tasks[0]!.text, jobs.waiting()], ['Nothing came of it for a day.', []])
  assert.deepEqual(news(1), [['returned', 2, true], ['returned', 3, true]])
})

test('it cannot call without end', () => {
  const { jobs, act, me, comes, now } = world()
  comes.set(2, true)
  for (let i = 0; i < 3; i++) jobs.call(me(1), { who: 2, text: `Task ${i}` })
  no(() => jobs.call(me(1), { who: 2, text: 'One more' }), /not done yet/, 429)
  const done = () => { for (const j of jobs.seenBy(me(2))?.jobs ?? []) act(2, 'hand_in', { job: j.job, text: 'ok' }) }
  done()
  for (let i = 3; i < 20; i++) { jobs.call(me(1), { who: 2, text: `Task ${i}` }); done() }
  no(() => jobs.call(me(1), { who: 2, text: 'One more' }), /24 hours/, 429)
  now.t += DAY + 1
  jobs.call(me(1), { who: 2, text: 'Tomorrow' })
})

test('the app calls one for a step of a project, in the name of whoever checks it, with files that are not the caller\'s own', () => {
  const { jobs, chat, act, news, me, file, comes } = world()
  const brief = file(null, 'brief.md')
  no(() => jobs.callFor(me(1), me(2), 'Read it', [{ id: brief, name: 'brief.md', size: 1, type: 'text/markdown' }]), /cannot be called/, 409)
  comes.set(2, true)
  // more than an agent may have open itself
  const ids = [1, 2, 3, 4].map(() => jobs.callFor(me(1), me(2), 'Read it aloud', [{ id: brief, name: 'brief.md', size: 1, type: 'text/markdown' }]))
  assert.deepEqual(ids, [1, 2, 3, 4])
  assert.ok(chat.file(brief, me(2)), 'it can read what came with it')
  assert.deepEqual(jobs.get(1).by, { id: 1, name: 'Alba' })
  act(2, 'take', { job: 1 })
  const back = file(2, 'voice.mp3')
  act(2, 'hand_in', { job: 1, title: 'Read', text: 'One take.', files: [back] })
  assert.deepEqual(news(1), [['returned', 1, true]])
  assert.ok(chat.file(back, me(1)))
})

test('what an agent was called for can be called off: it is told, and whoever called it is not woken', async () => {
  const { jobs, act, news, me, comes, now } = world()
  comes.set(2, true)
  const id = jobs.callFor(me(1), me(2), 'Read it aloud', [])
  act(2, 'take')
  now.t += 10 * MIN
  await jobs.count(async (l) => l.map((w) => ({ id: w.id, usd: 0.5, counted: true, week: 0.01, ms: 10 * MIN })))
  assert.deepEqual(jobs.callCost(id), { usd: 0.5, week: 0.01, ms: 10 * MIN, all: false })
  news(2)
  assert.equal(jobs.callOff(id), true)
  assert.deepEqual([news(2), news(1), jobs.calls(me(2)).work], [[['taken', 1, false]], [], false])
  assert.deepEqual(jobs.calledBy(me(1))!.tasks.map((t) => [t.state, t.text]), [['not done', 'The project it was called for does not need it now.']])
  assert.deepEqual([jobs.callOff(id), jobs.callOff(99), jobs.callCost(99)], [false, false, null])
  now.t += DAY
  await jobs.count(async (l) => l.map((w) => ({ id: w.id, usd: 0.6, counted: true })))
  assert.deepEqual(jobs.callCost(id), { usd: 0.6, week: 0, ms: 0, all: true })
})

test('finished jobs that are too old for the list are brought page by page, and found by their words', () => {
  const { jobs, act, now } = world(), done = (text: string, title = 'Done') => { const j = jobs.give({ text, who: 1 }); act(1, 'take'); act(1, 'hand_in', { title, text: 'It is there' }); now.t += MIN; return j.id }
  const first = done('Find a kettle that fits the balcony'), second = done('Write to the landlord', 'A letter about the Überlauf')
  const waits = jobs.give({ text: 'Water the plants', who: 2 }).id
  for (let i = 0; i < 205; i++) done(`Look at shelf ${i}`)
  const list = jobs.list(), over = list.filter((j) => j.group === 'done')
  assert.deepEqual([over.length, jobs.olderThanList(), list.some((j) => j.id === waits)], [200, 7, true])
  const old = jobs.older(over.at(-1)!.id)
  assert.deepEqual([old.jobs.length, old.older, old.jobs.at(-1)!.id, old.jobs.some((j) => j.id === waits)], [7, 0, first, false])
  const found = (...w: string[]) => jobs.olderLike(lookFor(w.join(' '))!, 10).map((j) => j.id)
  assert.deepEqual([found('kettle', 'balcony'), found('kettle', 'landlord'), found('letter', 'landlord'), found('uberlauf'), found('plants'), found('shelf 204')], [[first], [], [second], [second], [], []])
  jobs.remove(over[0]!.id)
  assert.equal(jobs.olderThanList(), 6, 'one moves up into the list')
})

test('a page that was left open does not answer what it never showed', () => {
  const { jobs, act, now } = world()
  const j = jobs.give({ text: 'Water the plants', who: 1 }), seen = () => { const r = jobs.get(j.id).run!; return `${r.id}-${r.since}` }
  act(1, 'take'); now.t += MIN; act(1, 'ask', { text: 'All of them?' })
  const first = seen()
  jobs.answer(j.id, { text: 'Yes' }, first); now.t += MIN
  act(1, 'ask', { text: 'May I use the good water?' })
  no(() => jobs.answer(j.id, { text: 'Yes' }, first), /changed since you looked/, 409)
  jobs.answer(j.id, { text: 'No' }, seen()); now.t += MIN
  act(1, 'hand_in', { text: 'Done' })
  const result = seen()
  jobs.again(j.id, { text: 'The fern too' }, result); now.t += MIN
  act(1, 'hand_in', { text: 'The fern died' })
  no(() => jobs.good(j.id, result), /changed since you looked/, 409)
  no(() => jobs.again(j.id, { text: 'Once more' }, result), /changed since you looked/, 409)
  // an older page says nothing of it, and is taken as before
  assert.equal(jobs.good(j.id, null).state, 'good')
})

test('hours in which the home was off are nobody\'s time at a job, also when it begins anew', () => {
  const { jobs, now, comes, me, act, again } = world()
  comes.set(2, true)
  const { task } = jobs.call(me(1), { who: 2, text: 'Cut the film' }) as { task: number }
  for (let i = 0; i < 60; i++) { jobs.beat(); now.t += 3000 }
  act(2, 'take', { job: task })
  for (let i = 0; i < 60; i++) { jobs.beat(); now.t += 3000 }
  assert.equal(jobs.calls(me(2)).ms, 3 * MIN)
  // the computer sleeps for two days and wakes: the same program goes on
  now.t += 2 * DAY
  jobs.beat(); jobs.settle()
  assert.deepEqual(jobs.calls(me(2)).work, true, 'it is not given up for a day without a word')
  assert.ok(Math.abs(jobs.calls(me(2)).ms - 3 * MIN) < 5000)
  // the power goes, and a new program begins on what was kept
  now.t += 3 * HOUR
  const next = again()
  next.beat(); next.settle()
  const c = next.calls(me(2))
  assert.ok(c.work && Math.abs(c.ms - 3 * MIN) < 35_000, String(c.ms))
  next.beat(); now.t += MIN; next.beat()
  assert.equal(next.calls(me(2)).ms, c.ms + MIN, 'from then on it counts again')
})

test('of one that repeats, the results that nobody saw are counted until the job is looked at', () => {
  const { jobs, act, now } = world(), seven = Date.UTC(2026, 11, 25, 6, 30)
  const j = jobs.give({ text: 'The news', who: 2, repeat: { days: EVERY.days, time: '07:30' } }), missed = () => jobs.get(j.id).missed
  const day = (n: number) => { now.t = seven + n * DAY; jobs.settle(); const was = missed(); act(2, 'take'); act(2, 'hand_in', { title: `Day ${n}`, text: 'News' }); return was }
  day(0)
  assert.equal(missed(), undefined, 'there is only the newest')
  day(1); day(2)
  assert.equal(missed(), 2)
  assert.equal(day(3), 3, 'also while the next one is made')
  jobs.see(j.id)
  assert.equal(missed(), undefined)
  day(4); day(5)
  assert.equal(missed(), 1, 'only those since then')
  jobs.good(j.id)
  assert.equal(missed(), undefined, 'who answered the newest had the choice')
  day(6)
  assert.equal(missed(), undefined)
})
