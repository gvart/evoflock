import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { GOES_ON, whoAnswers, type Before } from '../public/lib/who-answers.js'
import { CALL_WAITS, Chat, MAX_CALLS, No, type Life } from '../src/chat.ts'

const T0 = Date.UTC(2027, 0, 2)
const TEAM = [{ id: 1, name: 'Alba' }, { id: 2, name: 'Moss' }, { id: 3, name: 'Moss Two' }, { id: 4, name: 'Agent 4' }]
const ids = (text: string, x: { last?: Before | null; answers?: Before | null; poll?: boolean } = {}) => whoAnswers({ text, members: TEAM, lead: 1, now: T0, ...x }).ids

test('one answers: the one who leads, unless the words name or call another', () => {
  for (const t of ['why is the build red?', 'make a page that everyone can read', 'compare what Moss and Agent 4 did', 'mossy green please', 'all tests are red', 'both tests are red', 'the team page is broken', 'thanks all', 'tell them all about it']) assert.deepEqual(ids(t), [1], t)
  for (const t of ['moss, look at this', 'let Moss do it', '@moss what did Agent 4 say?', 'hey Moss: and Agent 4?', 'Moss what does Alba think']) assert.deepEqual(ids(t), t === 'Moss what does Alba think' ? [1] : [2], t)
  assert.deepEqual(ids('ask Moss Two'), [3], 'a longer name is not the shorter one')
  assert.deepEqual(ids('Moss Two, and?'), [3])
  assert.deepEqual(ids('agent 4, go on'), [4])
  assert.deepEqual(ids('Moss and Agent 4, who is free?'), [2, 4])
  assert.deepEqual(ids('@moss @alba hi'), [1, 2])
})
test('everyone answers only when everyone is called', () => {
  for (const t of ['@all hi', '@everyone: status?', 'everyone: status?', 'hi all', 'hey everybody how is it going', 'Hello both, look at this', 'good morning team', 'folks, status?', 'what do you think, everyone?', 'I want to hear all of you']) assert.deepEqual(ids(t), [1, 2, 3, 4], t)
  assert.deepEqual(ids('tea?', { poll: true }), [1, 2, 3, 4])
})
test('words go on with the one who spoke last, and an answer is for whose words it answers', () => {
  const last = { creature: 2, to: null, at: T0 - 1000 }
  assert.deepEqual(ids('and now?', { last }), [2])
  assert.deepEqual(ids('and now?', { last: { ...last, at: T0 - GOES_ON } }), [1], 'not after a while')
  assert.deepEqual(ids('and now?', { last: { ...last, to: [1] } }), [1], 'what it said to another agent was no talk with the person')
  assert.deepEqual(ids('why?', { last, answers: { creature: 4, to: null, at: 1 } }), [4])
  assert.deepEqual(ids('I mean the other one', { answers: { creature: null, to: [3], at: 1 } }), [3])
  assert.deepEqual(whoAnswers({ text: 'hi', members: TEAM.slice(1), lead: 1, now: T0 }).ids, [2], 'the one who leads is gone')
  // one on pause, or whose program does not run, is nobody's turn while another is there; who is named is asked all the same
  const off = (l: number[], x = {}) => whoAnswers({ text: 'hi', members: TEAM, lead: 1, off: l, now: T0, ...x })
  assert.deepEqual([off([1]), off([1, 2, 3, 4]), off([2])], [{ ids: [2], why: 'for' }, { ids: [1], why: 'lead' }, { ids: [1], why: 'lead' }])
  assert.deepEqual([off([2], { last }).ids, off([2], { text: 'Moss, hi' }).ids, off([2], { text: '@all hi' }).ids.length], [[1], [2], 4])
})

function world() {
  const now = { t: T0 }, names = new Map([[1, 'Alba'], [2, 'Moss'], [3, 'Pip']])
  const chat = new Chat(join(mkdtempSync(join(tmpdir(), 'who-')), 'chat.db'), () => now.t, { ids: () => [1, 2, 3], name: (id) => names.get(id) ?? null, life: () => ({ id: 1, bornAt: T0, alone: false }) })
  const me = (creature: number): Life => ({ creature, life: 1 })
  for (const id of names.keys()) { chat.knows(me(id), 'calls'); chat.next(me(id), 0, 0) }
  const last = (id: number) => { const e = chat.next(me(id), 0, 0).events.at(-1)!; return { n: e.n as number, kind: e.kind, text: e.text, calls: e.calls, to: e.to } }
  return { chat, now, me, last, room: chat.openRoom('kitchen', [2, 1, 3]) }
}
const no = (fn: () => unknown, m: RegExp) => assert.throws(fn, (e) => e instanceof No && m.test(e.message))

test('only the one who answers is called; the others hear it, marked as not to them', () => {
  const { chat, last, room } = world()
  assert.deepEqual([chat.rooms()[0]!.lead, chat.rooms()[0]!.ledBy], [2, null], 'the first one let in')
  chat.say(room, { text: 'why is it red?' })
  assert.equal(last(2).calls, undefined)
  assert.deepEqual([last(1).calls, last(1).to], ['other', ['Moss']])
  assert.deepEqual(chat.words(room).at(-1)!.to, [2])
  chat.changeRoom(room, { lead: 3 })
  chat.say(room, { text: 'and the page?' })
  assert.deepEqual(last(1).to, ['Pip'])
  no(() => chat.changeRoom(room, { lead: 9 }), /must be in the room/)
  chat.leads = () => 1
  assert.deepEqual([chat.rooms()[0]!.lead, chat.rooms()[0]!.ledBy], [1, 'project'])
  no(() => chat.changeRoom(room, { lead: 2 }), /the project says/)
  chat.say(room, { text: '@all tea?' })
  assert.deepEqual([1, 2, 3].map((id) => last(id).calls), [undefined, undefined, undefined])
  assert.equal(chat.words(room).at(-1)!.to, null)
})

test('the one who answers asks others, and is called again when the last of them answered', () => {
  const { chat, me, last, room } = world()
  no(() => chat.sayAs(me(2), { room: 1, text: 'x', ask: ['Alba'] }), /only for something that your person wrote/)
  chat.say(room, { text: 'why is it red?' })
  no(() => chat.sayAs(me(1), { room: 1, text: 'x', ask: ['Pip'] }), /only for something/)
  no(() => chat.sayAs(me(2), { room: 1, text: 'x', ask: ['Fern'] }), /"Fern" is not in this room. There are: "Alba", "Pip"/)
  chat.sayAs(me(2), { room: 1, text: 'do you know?', ask: ['alba', '@Pip'] })
  const q = last(1)
  assert.deepEqual([q.calls, last(3).calls, last(2).calls], ['ask', 'ask', undefined])
  assert.deepEqual(chat.words(room).at(-1)!.to, [1, 3])
  chat.sayAs(me(1), { room: 1, text: 'no', answers: q.n })
  assert.equal(last(2).calls, undefined, 'one answer is still to come')
  chat.sayAs(me(3), { room: 1, text: 'a lost key' })
  assert.deepEqual([last(2).calls, last(1).calls], ['back', undefined])
  chat.sayAs(me(2), { room: 1, text: 'a lost key, says Pip' })
  assert.deepEqual([last(1).calls, last(3).calls, chat.words(room).at(-1)!.to], [undefined, undefined, null])
})

test('handed on, another one answers the person, and nobody is called after that', () => {
  const { chat, me, last, room } = world()
  chat.say(room, { text: 'why is it red?' })
  chat.sayAs(me(2), { room: 1, text: 'yours, Pip', ask: ['Pip'], hands: true })
  assert.equal(last(3).calls, 'hand')
  chat.sayAs(me(3), { room: 1, text: 'a lost key' })
  assert.deepEqual([last(1).calls, last(2).calls, chat.words(room).at(-1)!.to], [undefined, undefined, null])
  chat.say(room, { text: 'fix it' })
  assert.deepEqual(chat.words(room).at(-1)!.to, [3], 'the talk goes on with that one')
})

test('agents cannot keep each other awake, and one that waits in vain is told once', () => {
  const { chat, now, me, last, room } = world()
  chat.say(room, { text: 'why is it red?' })
  let by = 2, n = 0
  assert.throws(() => { for (; n < 50; n++, by = by === 2 ? 1 : 2) chat.sayAs(me(by), { room: 1, text: 'you?', ask: [by === 2 ? 'Alba' : 'Moss'] }) }, /others were asked 12 times already/)
  assert.equal(n, MAX_CALLS)
  const w = world()
  w.chat.say(w.room, { text: 'why is it red?' })
  w.chat.sayAs(w.me(2), { room: 1, text: 'you?', ask: ['Alba'] })
  w.now.t += CALL_WAITS + 1
  assert.deepEqual([w.last(2).kind, w.last(2).kind], ['answer', 'answer'])
  assert.equal(w.chat.next(w.me(2), 0, 0).events.filter((e) => e.kind === 'answer').length, 1)
  w.chat.sayAs(w.me(1), { room: 1, text: 'late, but here' })
  assert.equal(w.last(2).calls, 'back')
  void now; void last
})

test('one that waits hears at once when the last it asked has left', () => {
  const { chat, me, room } = world(), told = () => chat.next(me(2), 0, 0).events.filter((e) => e.kind === 'answer')
  chat.say(room, { text: 'why is it red?' })
  chat.sayAs(me(2), { room: 1, text: 'do you know?', ask: ['Alba', 'Pip'] })
  chat.changeRoom(room, { remove: [1] })
  assert.equal(told().length, 0, 'Pip may still answer')
  chat.changeRoom(room, { remove: [3] })
  assert.match(String(told()[0]?.text), /"Pip" left before it answered/)
  assert.equal(told()[0]?.wakes, true)
})

test('the room says whom they asked and who has not answered yet, for what the person wrote last', () => {
  const { chat, now, me, last, room } = world(), asked = () => chat.rooms()[0]!.asked
  chat.say(room, { text: 'why is it red?' })
  assert.equal(asked(), undefined)
  chat.sayAs(me(2), { room: 1, text: 'do you know?', ask: ['Alba', 'Pip'] })
  const word = chat.words(room).at(-1)!.id, at = now.t
  assert.deepEqual(asked(), [{ word, by: 2, who: [1, 3], open: [1, 3], hands: false, at, late: false, answered: null }])
  now.t += 1000; chat.sayAs(me(1), { room: 1, text: 'no' })
  assert.deepEqual(asked()![0]!.open, [3])
  now.t += CALL_WAITS; last(2)
  assert.equal(asked()![0]!.late, true)
  chat.sayAs(me(3), { room: 1, text: 'a lost key' })
  assert.deepEqual([asked()![0]!.open, asked()![0]!.answered], [[], now.t])
  chat.say(room, { text: 'and now?' })
  assert.equal(asked(), undefined)
  chat.sayAs(me(2), { room: 1, text: 'Pip?', ask: ['Pip'] }); chat.changeRoom(room, { remove: [3] })
  assert.equal(asked(), undefined, 'nobody waits for one who left')
})

test('words that are taken back call off what was asked because of them, and bring it back with them', () => {
  const { chat, me, last, room } = world(), notes = (id: number) => chat.next(me(id), 0, 0).events.filter((e) => e.kind === 'answer').map((e) => [e.text, e.wakes])
  chat.say(room, { text: 'why is it red?' })
  const mine = chat.words(room).at(-1)!.id
  chat.sayAs(me(2), { room: 1, text: 'do you know?', ask: ['Alba', 'Pip'] })
  chat.sayAs(me(1), { room: 1, text: 'no' })
  chat.takeBack(mine)
  assert.deepEqual([notes(1), notes(3)], [[], [['In "kitchen": your person took back what "Moss" asked you about. It needs no answer any more.', false]]])
  chat.sayAs(me(3), { room: 1, text: 'a lost key' })
  assert.equal(last(2).calls, undefined, 'nobody is woken for it')
  chat.bringBack(mine)
  assert.deepEqual(notes(3).at(-1), ['In "kitchen": your person wants an answer after all to what "Moss" asked you about. Answer it there.', true])
  chat.sayAs(me(3), { room: 1, text: 'a lost key, as I said' })
  assert.equal(last(2).calls, 'back')
})
