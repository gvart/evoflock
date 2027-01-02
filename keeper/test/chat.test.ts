import { NOBODY } from '../src/about-me.ts'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { takeFile } from '../src/chat-serve.ts'
import { Chat, fileName, HOUR_WORDS, No, typeOf, type Life } from '../src/chat.ts'

const T0 = Date.UTC(2026, 11, 24)
function world() {
  const dir = mkdtempSync(join(tmpdir(), 'chat-'))
  const now = { t: T0 }
  const who = new Map<number, { name: string | null; role?: string; life: number; alone?: boolean; dead?: boolean }>([[1, { name: 'Alba', life: 1 }], [2, { name: 'Moss', life: 1 }], [3, { name: 'Pip', life: 1 }]])
  const chat = new Chat(join(dir, 'chat.db'), () => now.t, {
    ids: () => [...who.keys()], name: (id) => who.get(id)?.name ?? null, role: (id) => who.get(id)?.role ?? null,
    life: (id) => { const w = who.get(id); return !w ? undefined : w.dead ? null : { id: w.life, bornAt: T0, alone: w.alone === true } },
  })
  const me = (id: number): Life => ({ creature: id, life: who.get(id)!.life })
  const all = (id: number, after = 0, read = 0) => chat.next(me(id), after, read)
  const upload = (by: Life | null, name: string, data = 'x') => { const id = chat.newFileId(); writeFileSync(chat.fileAt(id), data); return chat.keep(id, by, name, data.length) }
  return { dir, chat, now, who, me, all, upload }
}
const no = (fn: () => unknown, m: RegExp, status?: number) => assert.throws(fn, (e) => e instanceof No && m.test(e.message) && (status === undefined || e.status === status))

test('a creature is given only the rooms it is in, and nothing shows that there are others', () => {
  const { chat, all, me } = world()
  const one = chat.openRoom('kitchen', [1, 2])
  chat.say(one, { text: 'tea?' })
  chat.sayAs(me(1), { room: 1, text: 'yes, tea' })
  assert.deepEqual(all(3), { events: [], seen: 0, more: false, rooms: [], person: NOBODY, tries: [] })
  // what is still being tried and switched on is told with every call
  chat.setTries(['panels']); assert.deepEqual(all(3).tries, ['panels'])
  chat.setTries([]); assert.deepEqual(all(3).tries, [])
  const two = chat.openRoom('attic', [3])
  chat.say(two, { text: 'hello up there' })
  const p = all(3)
  // numbered as if there were nothing before
  assert.deepEqual(p.events.map((e) => [e.n, e.kind, e.room, e.text]), [[1, 'in', 1, undefined], [2, 'said', 1, 'hello up there']])
  assert.deepEqual(p.rooms, [{ room: 1, name: 'attic', with: [] }])
  assert.doesNotMatch(JSON.stringify(p), /kitchen|Alba|Moss|tea/)
  // the same words for a room that is not there and for one it is not in
  for (const room of [2, 99, one + 50]) no(() => chat.sayAs(me(3), { room, text: 'x' }), /^no such room$/, 404)
  for (const n of [3, 99]) no(() => chat.faceAs(me(3), n, '🙂'), /^no such message$/, 404)
})

test('who comes later is told nothing from before; who is put out hears no more, not even a new name', () => {
  const { chat, all, me } = world()
  const r = chat.openRoom('kitchen', [1, 2])
  const old = chat.say(r, { text: 'a secret about tea' }).id
  chat.changeRoom(r, { add: [3] })
  assert.deepEqual(all(3).events.map((e) => [e.kind, e.with]), [['in', ['Alba', 'Moss']]])
  assert.deepEqual(all(1).events.at(-1), { n: 3, kind: 'came', at: T0, room: 1, roomName: 'kitchen', who: 'Pip' })
  chat.say(r, { text: 'about that', answers: old })
  assert.equal(all(3).events.at(-1)!.answers, null, 'what it answers was before its time')
  assert.equal(all(1).events.at(-1)!.answers, 'a secret about tea [words of their own]')
  chat.edit(old, 'a secret about coffee', undefined)
  assert.doesNotMatch(JSON.stringify(all(3)), /coffee|secret/)

  const last = chat.say(r, { text: 'one more' }).id
  chat.changeRoom(r, { remove: [3] })
  chat.changeRoom(r, { name: 'without Pip' })
  chat.edit(last, 'changed after it left', undefined)
  chat.say(r, { text: 'now we are alone' })
  const p = all(3)
  assert.deepEqual(p.events.slice(-2).map((e) => [e.kind, e.roomName, e.text]), [['said', 'kitchen', 'one more'], ['out', 'kitchen', undefined]])
  assert.doesNotMatch(JSON.stringify(p), /without|alone|after it left/)
  assert.deepEqual(p.rooms, [])
  no(() => chat.sayAs(me(3), { room: 1, text: 'x' }), /no such room/)
  no(() => chat.faceAs(me(3), p.events.find((e) => e.text === 'one more')!.n, '🙂'), /not in that room any more/)
})

test('who knows whom: by a room, only for these lives, and a room says first who never met', () => {
  const { chat, who, now } = world()
  assert.deepEqual(chat.strangers([1, 2, 3]), [[1, 2], [1, 3], [2, 3]])
  chat.openRoom('kitchen', [1, 2])
  assert.deepEqual(chat.strangers([3, 2, 1]), [[3, 2], [3, 1]])
  assert.deepEqual(chat.known().map((k) => [k.a, k.b, k.how]), [[1, 2, 'room']])
  // met before there were rooms: asked for once
  let asked = 0
  for (let i = 0; i < 2; i++) chat.before(() => { asked++; return [[{ creature: 3, life: 1 }, { creature: 1, life: 1 }]] })
  assert.equal(asked, 1)
  assert.deepEqual(chat.known().map((k) => [k.a, k.b, k.how]), [[1, 2, 'room'], [1, 3, 'board']])
  // a new life in the same place is somebody else, and in no room
  who.set(2, { name: 'Fern', life: 2 })
  now.t += 1000
  chat.settle()
  assert.deepEqual(chat.known().map((k) => [k.a, k.b]), [[1, 3]])
  assert.deepEqual(chat.rooms().find((r) => r.name === 'kitchen')!.members.map((m) => m.creature), [1])
  assert.deepEqual(chat.next({ creature: 2, life: 2 }, 0, 0).events, [])
  assert.equal(chat.next({ creature: 1, life: 1 }, 0, 0).events.at(-1)!.who, 'Moss', 'told by the name it had')
})

test('a record that cannot be read puts nobody out', () => {
  const { chat, who } = world()
  const r = chat.openRoom('kitchen', [1, 2])
  who.delete(2)
  chat.settle()
  assert.deepEqual(chat.rooms().find((x) => x.id === r)!.members.length, 2)
})

test('names of somebody unknown there: the owner is asked, a creature is held back, a message passed on loses them', () => {
  const { chat, me, all, upload } = world()
  const ab = chat.openRoom('kitchen', [1, 2]), ac = chat.openRoom('attic', [1, 3])
  no(() => chat.say(ac, { text: 'Moss says hi' }), /does not know Moss/, 409)
  assert.ok(chat.say(ac, { text: 'mossy stones, and Mosses' }).id)
  assert.ok(chat.say(ac, { text: 'Moss says hi', namesOk: true }).id)
  // Alba knows both, Pip does not know Moss
  no(() => chat.sayAs(me(1), { room: 2, text: 'I asked Moss.' }), /names "Moss", who is not in this room/)
  assert.ok(chat.sayAs(me(1), { room: 1, text: 'Moss, hello' }).n)
  // for Pip it is only a word: it is told nothing by a refusal
  assert.ok(chat.sayAs(me(3), { room: 1, text: 'Moss grows on stones' }).n)
  const f = upload(me(2), 'Moss and Alba.txt')
  const n = chat.sayAs(me(2), { room: 1, text: 'from Moss, for Alba', files: [f.id] }).n
  const word = chat.words(ab).at(-1)!
  chat.pass(word.id, ac)
  const got = all(3).events.at(-1)!
  assert.deepEqual([got.text, got.by, (got.files as any)[0].name, got.passed], ['from someone, for Alba', 'person', 'someone and Alba.txt', true])
  assert.equal(chat.file(f.id, me(3))!.name, 'someone and Alba.txt')
  assert.ok(n)
  assert.deepEqual(chat.say(ac, { text: 'look', about: 'Moss: its story' }).aboutLeft, true)
  assert.equal(all(3).events.at(-1)!.about, null)
})

test('files: up to 20, only its own from a creature, only to those who were given them', () => {
  const { chat, me, upload, now } = world()
  const r = chat.openRoom('kitchen', [1, 2])
  const mine = upload(null, '../../etc/pass\u202ewd.png')
  assert.deepEqual([mine.name, mine.type], ['passwd.png', 'image/png'])
  assert.equal(chat.file(mine.id, me(1)), null, 'not sent yet')
  no(() => chat.sayAs(me(1), { room: 1, text: 'x', files: [mine.id] }), /no such file/)
  no(() => chat.say(r, { files: Array.from({ length: 21 }, () => upload(null, 'a').id) }), /up to 20/)
  const id = chat.say(r, { files: [mine.id] }).id
  assert.equal(chat.file(mine.id, me(1))!.name, 'passwd.png')
  assert.equal(chat.file(mine.id, me(3)), null)
  assert.equal(chat.file('../../chat.db', null), null)
  chat.takeBack(id)
  assert.equal(chat.file(mine.id, me(1)), null)
  chat.bringBack(id)
  assert.ok(chat.file(mine.id, me(1)))
  const lost = upload(null, 'lost.txt')
  now.t += 25 * 3_600_000
  upload(null, 'new.txt')
  assert.equal(chat.file(lost.id, null), null)
  assert.ok(chat.file(mine.id, null))
  assert.equal(typeOf('a.svg'), 'application/octet-stream')
  assert.equal(typeOf('a.HTML'), 'application/octet-stream')
  assert.equal(fileName(`${'a'.repeat(300)}.png`).length, 120)
})

test('faces, votes, pins, asides, edits with what was there before, and search', () => {
  const { chat, me, all } = world()
  const r = chat.openRoom('kitchen', [1, 2])
  const q = chat.say(r, { text: 'What shall we eat?', ask: ['soup', 'bread'] }).id
  const n = all(1).events.at(-1)!.n
  assert.deepEqual(all(1).events.at(-1)!.ask, ['soup', 'bread'])
  no(() => chat.standAs(me(1), n, 'cake'), /"soup", "bread"/)
  chat.standAs(me(1), n, 'Soup')
  chat.stand(q, 1)
  assert.deepEqual(chat.standAs(me(1), n, 'bread'), [{ answer: 'soup', from: [] }, { answer: 'bread', from: ['your person', 'you'] }])
  chat.faceAs(me(1), n, '🍞')
  const said = chat.sayAs(me(2), { room: 1, text: 'Bread is a fine thing', answers: all(2).events.at(-1)!.n as number }).n
  const word = chat.words(r).at(-1)!
  chat.face(word.id, '❤️', true); chat.face(word.id, '❤️', false); chat.face(word.id, '❤️', true)
  assert.deepEqual(all(2).events.filter((e) => e.kind === 'face').map((e) => [e.of, e.face, e.person]), [[said, '❤️', true]], 'told once')
  assert.equal(all(1).events.filter((e) => e.kind === 'face').length, 0)
  chat.pin(word.id, true)
  assert.deepEqual(chat.words(r, { pinned: true }).map((w) => w.id), [word.id])
  no(() => chat.edit(word.id, 'x', undefined), /only your own/)
  chat.edit(q, 'What shall we cook?', undefined)
  assert.deepEqual([chat.words(r).find((w) => w.id === q)!.editedAt, chat.db.prepare('SELECT text FROM words_was').get()!.text], [T0, 'What shall we eat?'])
  chat.say(r, { text: 'psst', answers: q, aside: true })
  assert.equal(chat.words(r).at(-1)!.aside, true)
  assert.deepEqual(chat.find('cook').map((w) => w.id), [q])
  assert.deepEqual(chat.find('eat'), [])
  assert.deepEqual(chat.find('bre fin').map((w) => w.id), [word.id])
  assert.deepEqual(chat.find('" OR NEAR('), [])
  chat.takeBack(q)
  assert.deepEqual(chat.find('cook'), [])
  assert.equal(chat.words(r).find((w) => w.id === q)!.text, '')
  assert.equal(all(1).events.some((e) => e.text === 'What shall we cook?'), false, 'taken back before it was asked for')
})

test('who has read it, unread for the owner, and pages', () => {
  const { chat, me, all } = world()
  const r = chat.openRoom('kitchen', [1, 2])
  const id = chat.say(r, { text: 'one' }).id
  const n = all(1).events.at(-1)!.n as number
  assert.deepEqual(chat.words(r).at(-1)!.readBy, [])
  all(1, n, n)
  assert.deepEqual(chat.words(r).at(-1)!.readBy, [1])
  chat.sayAs(me(2), { room: 1, text: 'two' }); chat.sayAs(me(2), { room: 1, text: 'three' })
  const room = () => chat.rooms().find((x) => x.id === r)!
  assert.equal(room().unread, 2)
  assert.equal(room().last!.text, 'three')
  chat.see(r)
  assert.equal(room().unread, 0)
  // new again from one of them on, until it is seen the next time; what was read stays read
  const three = chat.words(r).at(-1)!.id, readTo = room().readTo
  chat.seeAgain(r, three)
  assert.deepEqual([room().again, room().unread, room().readTo], [1, 0, readTo])
  no(() => chat.seeAgain(r, id), /no such message/, 404)
  chat.see(r)
  assert.equal(room().again, 0)
  assert.deepEqual(chat.words(r, { after: id }).map((w) => w.text), ['two', 'three'])
  assert.deepEqual(chat.words(r, { limit: 1 }).map((w) => w.text), ['three'])
  for (let i = 2; i < HOUR_WORDS; i++) chat.sayAs(me(2), { room: 1, text: `more ${i}` })
  no(() => chat.sayAs(me(2), { room: 1, text: 'more' }), /within an hour/, 429)
})

test('rooms: names, closing, one that lives alone, and a head kept away', () => {
  const { chat, who, all } = world()
  const r = chat.openRoom('kitchen', [1, 2])
  no(() => chat.openRoom('Kitchen', [1]), /has that name/, 409)
  no(() => chat.openRoom(' ', [1]), /1 to 60/)
  no(() => chat.openRoom('x', []), /somebody/)
  no(() => chat.openRoom('x', [9]), /no such creature/, 404)
  no(() => chat.openRoom('x', ['h1:2']), /no such creature/, 404)
  who.get(3)!.alone = true
  no(() => chat.changeRoom(r, { add: [3] }), /living on its own/, 409)
  assert.equal(chat.me(3), null)
  chat.changeRoom(r, { head: 'away' })
  assert.equal(chat.rooms()[0]!.head, 'away')
  chat.closeRoom(r)
  no(() => chat.say(r, { text: 'x' }), /closed/, 409)
  assert.equal(all(1).events.at(-1)!.kind, 'closed')
  assert.deepEqual(all(1).rooms, [])
  assert.ok(chat.openRoom('kitchen', [1]))
})

test('the words with one alone are those of its brain, once each, whoever sent them', () => {
  const { chat, all, me, upload, now } = world()
  const r = chat.roomWith(1)
  no(() => chat.say(r, { files: [upload(null, 'a.txt').id] }), /take files yet/, 409)
  const old = chat.say(r, { text: 'to an old engine' }).id
  // an old engine: no number comes back
  chat.sync(1, [{ id: 1, direction: 'out', text: 'hello', at: T0 - 5, readAt: null }, { id: 2, direction: 'in', text: 'to an old engine', at: T0 + 5, readAt: null }, { id: 3, direction: 'in', text: 'from the old page', at: T0 + 6, readAt: null }])
  assert.deepEqual(chat.words(r).map((w) => [w.text, w.creature]), [['to an old engine', null], ['hello', 1], ['from the old page', null]])
  no(() => chat.edit(old, 'x', undefined), /update it first/, 409)
  chat.sync(1, [{ id: 2, direction: 'in', text: 'to an old engine', at: T0 + 5, readAt: T0 + 9 }])
  assert.deepEqual(chat.words(r).find((w) => w.id === old)!.readBy, [1])

  all(1)
  const f = upload(null, 'a.txt'), id = chat.say(r, { text: 'with a file', files: [f.id], answers: chat.words(r)[1]!.id }).id
  const p = chat.parcel(id)
  assert.deepEqual([p.text, p.files.map((x) => x.name), p.answers], ['with a file', ['a.txt'], 'hello'])
  assert.deepEqual(all(1).events, [], 'it comes through its inbox')
  const own = upload(me(1), 'mine.png'), other = upload(me(2), 'other.png')
  // which message is answered: how it begins, and what came with it; a helper takes 300 characters
  const w2 = world(), r2 = w2.chat.roomWith(1)
  w2.all(1)
  const own2 = [w2.upload(w2.me(1), 'voice-a.mp3'), w2.upload(w2.me(1), 'voice-b.mp3')]
  w2.chat.sync(1, [{ id: 1, direction: 'out', text: `Here is number 1. ${'word '.repeat(200)}`, at: T0 + 1, readAt: null, files: JSON.stringify(own2) }])
  const long = w2.chat.words(r2)[0]!, back = w2.chat.say(r2, { text: 'the first one', answers: long.id }).id, a2 = w2.chat.parcel(back).answers!
  assert.match(a2, /^Here is number 1\. .*… \[with voice-a\.mp3, voice-b\.mp3\]$/)
  assert.ok(a2.length <= 300)
  assert.deepEqual(w2.chat.words(r2).at(-1)!.answers!.files, ['voice-a.mp3', 'voice-b.mp3'])
  const again = w2.chat.say(r2, { text: 'I mean B', answers: back }).id
  assert.equal(w2.chat.parcel(again).answers, 'the first one [words of their own]')
  // a brain put back to an older one uses its numbers again
  now.t += 100
  chat.sync(1, [{ id: 2, direction: 'in', text: 'with a file', at: T0 + 50, readAt: null, n: p.n }, { id: 3, direction: 'out', text: 'thanks', at: T0 + 60, readAt: null, files: JSON.stringify([own]), answers: p.n },
    { id: 4, direction: 'out', text: 'not mine', at: T0 + 61, readAt: null, files: JSON.stringify([other]) }])
  const w = chat.words(r)
  assert.equal(w.length, 6)
  assert.deepEqual(w.slice(-2).map((x) => [x.text, x.files.map((y) => y.name), x.answers?.text ?? null]), [['thanks', ['mine.png'], 'with a file'], ['not mine', [], null]])
  chat.edit(id, 'with one file', undefined)
  chat.face(w.at(-2)!.id, '❤️', true)
  assert.deepEqual(all(1).events.map((e) => [e.kind, e.alone, e.of, e.brain, e.text ?? e.was]), [['changed', true, p.n, 2, 'with one file'], ['face', true, null, 3, 'thanks']])
})

test('words for one alone in a room: the others get nothing of them, nor of the answer, and no gap in their numbers', () => {
  const { chat, me, all, who } = world()
  const r = chat.openRoom('kitchen', [1, 2])
  for (const id of [1, 2]) { chat.next(me(id), 0, 0); chat.knows(me(id), 'jobs only') }
  const before = JSON.stringify(all(2))
  const said = chat.say(r, { text: 'a present for Moss, shh', only: 1, namesOk: true }).id
  const got = all(1).events.at(-1)!
  assert.deepEqual([got.text, got.only], ['a present for Moss, shh', true])
  // whoever it is about is not told, by nothing that is done with it either
  const n = chat.sayAs(me(1), { room: 1, text: 'a hat?', answers: got.n as number })
  assert.equal(n.only, true)
  chat.edit(said, 'a present for Moss, psst', true); chat.face(chat.words(r).at(-1)!.id, '🎩', true); chat.takeBack(said); chat.bringBack(said)
  assert.equal(JSON.stringify(all(2)), before)
  const [q, a] = chat.words(r).filter((w) => w.kind === 'said')
  assert.deepEqual([q!.only, a!.only, a!.creature, q!.readBy], [{ creature: 1, name: 'Alba' }, { creature: 1, name: 'Alba' }, 1, []])
  // an answer to it stays between the two, unless the owner says it to all: then what it answers is not told
  chat.say(r, { text: 'yes, a hat', answers: a!.id })
  assert.equal(JSON.stringify(all(2)), before)
  chat.say(r, { text: 'who likes hats?', answers: a!.id, only: null })
  assert.deepEqual([all(2).events.at(-1)!.text, all(2).events.at(-1)!.answers, all(1).events.at(-1)!.answers], ['who likes hats?', null, 'a hat?'])
  no(() => chat.faceAs(me(2), 99, '🙂'), /no such message/)
  no(() => chat.say(r, { text: 'x', only: 3 }), /not in this room/)
  no(() => chat.say(r, { text: 'x', only: 1, ask: ['a', 'b'] }), /all of them/)
  chat.changeRoom(r, { remove: [1] })
  no(() => chat.say(r, { text: 'still there?', answers: a!.id }), /not in this room/)
  // one whose engine would tell all of them its answer
  chat.knows(me(2), 'jobs')
  no(() => chat.say(r, { text: 'x', only: 2 }), /update it first/, 409)
  assert.equal(chat.rooms().find((x) => x.id === r)!.members[0]!.takesOnly, false)
  // of a life that is over, its name as it was
  who.set(1, { name: 'Fern', life: 2 })
  assert.equal(chat.words(r).find((w) => w.id === said)!.only!.name, 'Alba')
})

test('found by what it is, without a word: pictures, sounds, what is kept, in one room or all, page by page', () => {
  const { chat, upload } = world()
  const a = chat.openRoom('kitchen', [1, 2]), b = chat.openRoom('attic', [1])
  const send = (r: number, name: string, text = '') => chat.say(r, { text, files: [upload(null, name).id] }).id
  const pic = send(a, 'moon.png', 'the moon'), song = send(b, 'song.mp3'), voice = send(a, 'voice.weba'), more = send(b, 'sun.JPG'), list = send(a, 'list.txt')
  const plain = chat.say(a, { text: 'the moon again' }).id
  chat.pin(plain, true)
  const ids = (q: string, o: Parameters<Chat['find']>[1]) => chat.find(q, o).map((w) => w.id)
  assert.deepEqual(ids('', { kind: 'pictures' }), [more, pic])
  assert.deepEqual(ids('', { kind: 'sounds' }), [voice, song])
  assert.deepEqual(ids('', { kind: 'files', limit: 2 }), [list, more])
  assert.deepEqual(ids('', { kind: 'files', limit: 2, before: more }), [voice, song])
  assert.deepEqual(ids('', { kind: 'kept' }), [plain])
  assert.deepEqual(ids('', { kind: 'pictures', room: a }), [pic])
  assert.deepEqual(ids('moon', { kind: 'pictures' }), [pic])
  assert.deepEqual(ids('moon', {}), [plain, pic])
  assert.deepEqual(ids('', {}), [])
  assert.deepEqual(ids('?!', { kind: 'pictures' }), [])
  chat.takeBack(pic)
  assert.deepEqual(ids('', { kind: 'pictures' }), [more])
})

test('a command typed in a room is kept there for the owner alone, with what came of it', () => {
  const { chat, all } = world()
  const r = chat.openRoom('kitchen', [1])
  const before = JSON.stringify(all(1))
  const id = chat.keepCommand(r, '/pause Moss', { ok: true, do: 'pause', results: [{ creature: { id: 2, name: 'Moss' }, ok: true, log: 7, canUndo: true }] })
  assert.equal(JSON.stringify(all(1)), before)
  const w = chat.words(r).at(-1)!
  assert.deepEqual([w.id, w.kind, w.creature, w.text, (w.did as any).results[0].log], [id, 'did', null, '/pause Moss', 7])
  chat.commandUndone(8)
  assert.equal((chat.words(r).at(-1)!.did as any).results[0].canUndo, true)
  chat.commandUndone(7)
  assert.deepEqual([(chat.words(r).at(-1)!.did as any).results[0].canUndo, (chat.words(r).at(-1)!.did as any).results[0].undoneAt], [false, T0])
  assert.deepEqual([chat.find('pause'), chat.rooms().find((x) => x.id === r)!.unread, chat.missed(r).words], [[], 0, []])
  chat.closeRoom(r)
  no(() => chat.mayCommand(r), /closed/, 409)
})

test('a chat from before opens with all its words', () => {
  const { chat, me } = world()
  const r = chat.openRoom('kitchen', [1])
  chat.say(r, { text: 'old words' })
  for (const c of ['only_to', 'only_life', 'did']) chat.db.exec(`ALTER TABLE words DROP COLUMN ${c}`)
  const path = (chat.db.prepare('PRAGMA database_list').get() as { file: string }).file
  const people = { ids: () => [1], name: () => 'Alba', life: () => ({ id: 1, bornAt: T0, alone: false }) }
  const again = [new Chat(path, () => T0, people), new Chat(path, () => T0, people)]
  assert.deepEqual(again.map((c) => [c.words(r).at(-1)!.text, c.words(r).at(-1)!.only]), [['old words', null], ['old words', null]])
  assert.equal(again[0]!.next(me(1), 0, 0).events.at(-1)!.text, 'old words')
})

test('a talk that an agent opened is told apart from the rooms of the person, until they write in it; nothing of it is lost', () => {
  const { chat, me } = world()
  chat.openRoom('kitchen', [1, 2])
  chat.remindAs(me(1), 2, 'You wanted to water the plants.')
  const at = () => chat.rooms().filter((r) => r.kind === 'room').map((r) => [r.name, r.among])
  // the two have a room already, and it is the person's
  assert.deepEqual(at(), [['kitchen', false]])
  chat.remindAs(me(1), 3, 'The report is due.')
  assert.deepEqual(at(), [['kitchen', false], ['Alba and Pip', true]])
  const id = chat.rooms().at(-1)!.id
  assert.deepEqual(chat.words(id).filter((w) => w.kind === 'said').map((w) => w.text), ['The report is due.'])
  chat.say(id, { text: 'How is it going?' })
  assert.deepEqual(at().at(-1), ['Alba and Pip', false])
  assert.equal(chat.words(id).filter((w) => w.kind === 'said').length, 2)
})

test('an agent without a name goes by its role, also in a talk and in words from before it had one', () => {
  const { chat, me, who, all } = world()
  who.set(1, { name: null, life: 1 })
  chat.remindAs(me(1), 2, 'Hello.')
  const room = () => chat.rooms().at(-1)!, words = () => chat.words(room().id)
  assert.equal(room().name, 'Agent 1 and Moss')
  who.get(1)!.role = 'Housekeeper'
  assert.deepEqual([room().name, room().members.map((m) => m.name)], ['Housekeeper and Moss', ['Housekeeper', 'Moss']])
  assert.deepEqual(words().filter((w) => w.creature === 1).map((w) => w.name), ['Housekeeper', 'Housekeeper'])
  assert.deepEqual(all(2).rooms.map((r) => [r.name, r.with]), [['Housekeeper and Moss', ['Housekeeper']]])
  // the next one tells of it in the same talk
  chat.remindAs(me(1), 2, 'Again.')
  assert.equal(chat.rooms().filter((r) => r.kind === 'room').length, 1)
  who.get(1)!.name = 'Wren'
  assert.equal(room().name, 'Wren and Moss')
  // whoever lives there later is somebody else
  who.set(1, { name: 'Fern', life: 2 })
  assert.equal(words().find((w) => w.text === 'Hello.')!.name, 'Agent 1')
})

test('talks between agents from before it was kept who opened them are found by their name', () => {
  const { dir, chat, now, me } = world()
  chat.openRoom('Alba and Moss, the garden', [1, 2])
  chat.remindAs(me(1), 3, 'The report is due.')
  chat.db.exec('ALTER TABLE rooms DROP COLUMN made_by')
  chat.close()
  const again = new Chat(join(dir, 'chat.db'), () => now.t, { ids: () => [1, 2, 3], name: () => null, life: () => ({ id: 1, bornAt: T0, alone: false }) })
  assert.deepEqual(again.rooms().map((r) => [r.name, r.among]), [['Alba and Moss, the garden', false], ['Alba and Pip', true]])
  again.close()
})

test('a file may be as large as a film; what an agent sent in all has a limit, and it hears what is left', () => {
  const { chat, me } = world(), GB = 1024 ** 3
  const all = chat.roomFor(null)
  assert.ok(all.most >= 100 * 1024 ** 2 && all.most <= GB, String(all.most))
  assert.match(all.why, all.most === GB ? /up to 1 GB/ : /nearly full: a file may be up to \d+ MB now/)
  assert.deepEqual(chat.roomFor(me(1)), all)
  for (let i = 0; i < 5; i++) chat.keep(chat.newFileId(), me(1), `cut-${i}.mp4`, i < 4 ? GB : GB - 50 * 1024 ** 2)
  assert.deepEqual(chat.roomFor(me(1)), { most: 50 * 1024 ** 2, why: 'there is no room for more of your files here: 50 MB is left of 5 GB' })
  chat.keep(chat.newFileId(), me(1), 'last.mp4', 50 * 1024 ** 2)
  assert.match(chat.roomFor(me(1)).why, /nothing is left of 5 GB/)
  assert.deepEqual(chat.roomFor(me(2)), all, 'only its own')
})

test('the same content sent again counts once against what an agent may send', () => {
  const { chat, me } = world(), MB = 1024 ** 2, kept = (sum: string) => { const id = chat.newFileId(); writeFileSync(chat.fileAt(id), 'x'); chat.keep(id, me(1), 'cut.mp4', 1000 * MB); chat.once(id, sum) }
  for (let i = 0; i < 8; i++) kept('the same')
  assert.deepEqual(chat.roomFor(me(1)), chat.roomFor(null))
  for (const s of ['b', 'c', 'd', 'e']) kept(s)
  assert.match(chat.roomFor(me(1)).why, /120 MB is left of 5 GB/)
})

test('the files of a message that was taken back come again with it, and are gone for good a day later', () => {
  const { chat, upload, now } = world(), r = chat.openRoom('kitchen', [1, 2]), f = upload(null, 'passwords.txt'), both = upload(null, 'list.txt')
  const id = chat.say(r, { text: 'here', files: [f.id, both.id] }).id
  chat.pass(id, chat.openRoom('attic', [3]))
  const only = upload(null, 'only.txt'), alone = chat.say(r, { files: [only.id] }).id
  chat.takeBack(id); chat.takeBack(alone)
  chat.bringBack(alone)
  assert.equal(chat.find('', { kind: 'files' })[0]!.files[0]!.name, 'only.txt')
  chat.takeBack(alone)
  now.t += 23 * 3_600_000; upload(null, 'a')
  assert.ok(chat.file(only.id, null))
  now.t += 2 * 3_600_000; upload(null, 'b')
  assert.equal(chat.file(only.id, null), null)
  assert.equal(existsSync(chat.fileAt(only.id)), false)
  assert.ok(chat.file(f.id, null), 'it was passed on, and stands there')
})

test('Find finds a file by its name as well, where it is asked to', () => {
  const { chat, upload } = world(), r = chat.openRoom('kitchen', [1, 2])
  const a = chat.say(r, { text: 'look at this', files: [upload(null, 'Отчёт_heron.jpg').id] }).id, b = chat.say(r, { text: 'a heron came by' }).id
  chat.say(r, { files: [upload(null, 'perch.jpg').id] })
  const ids = (q: string, o: Parameters<typeof chat.find>[1] = {}) => chat.find(q, { names: true, ...o }).map((m) => m.id)
  assert.deepEqual(ids('heron'), [b, a])
  assert.deepEqual(ids('отчет', { kind: 'pictures' }), [a])
  assert.deepEqual(ids('heron', { kind: 'pictures' }), [a])
  assert.deepEqual(ids('heron', { limit: 1 }), [b])
  assert.deepEqual(chat.find('heron').map((m) => m.id), [b])
})

test('all files of all chats: by kind, by whom, by name, the largest first; one is erased and its name stays', () => {
  const { chat, me, upload, now } = world(), r = chat.openRoom('kitchen', [1, 2]), attic = chat.openRoom('attic', [2, 3])
  const film = upload(me(1), 'cut.mp4', 'x'.repeat(900)), pic = upload(null, 'perch.png', 'xx'), zip = upload(null, 'footage.zip', 'x'.repeat(50))
  upload(null, 'never sent.txt')
  chat.sayAs(me(1), { room: 1, text: 'the cut', files: [film.id] })
  const two = chat.say(r, { text: 'both', files: [pic.id, zip.id] }).id
  chat.pass(two, attic)
  const names = (q = '', o: Parameters<typeof chat.allFiles>[1] = {}) => chat.allFiles(q, o).files.map((f) => f.name)
  assert.deepEqual(names(), ['perch.png', 'footage.zip', 'cut.mp4'])
  assert.deepEqual(names('', { largest: true }), ['cut.mp4', 'footage.zip', 'perch.png'])
  assert.deepEqual([names('', { kind: 'films' }), names('', { kind: 'other' }), names('', { from: 1 }), names('', { from: 0 }), names('foot')], [['cut.mp4'], ['footage.zip'], ['cut.mp4'], ['perch.png', 'footage.zip'], ['footage.zip']])
  const first = chat.allFiles('', { limit: 2 }), next = chat.allFiles('', { limit: 2, skip: 2 })
  assert.deepEqual([first.more, next.more, next.files.map((f) => f.name)], [true, false, ['cut.mp4']])
  assert.deepEqual(chat.allFiles('cut').files[0], { ...film, at: T0, word: chat.find('cut')[0]!.id, room: r, creature: 1, by: 'Alba', used: [] })
  chat.hold([film], 'run 7'); chat.hold([pic], 'whiteboard:3')
  assert.deepEqual(chat.allFiles('cut').files[0]!.used, ['work'])
  no(() => chat.eraseFiles([film.id, pic.id]), /perch\.png stands on a whiteboard/, 409)
  assert.ok(chat.file(film.id, null), 'then none of them is erased')
  no(() => chat.eraseFiles([]), /1 to 200/)
  now.t += 1000
  assert.deepEqual(chat.eraseFiles([film.id, film.id]), { erased: 1, freed: 900 })
  assert.deepEqual(chat.eraseFiles([film.id]), { erased: 0, freed: 0 })
  assert.equal(chat.file(film.id, null), null)
  assert.ok(chat.wasErased(film.id))
  assert.deepEqual(names(), ['perch.png', 'footage.zip'])
  assert.deepEqual(chat.find('cut')[0]!.files, [{ ...film, erased: now.t }])
  assert.deepEqual(chat.asNow({ job: 1, files: [film, zip] }), { job: 1, files: [{ ...film, erased: now.t }, zip] })
  no(() => chat.say(r, { files: [film.id] }), /no such file/)
  const room = chat.filesRoom()
  assert.deepEqual([room.files, room.of.map((x) => [x.creature, x.files])], [3, [[null, 3]]])
  assert.ok(room.free > 0)
})

test('a room that is named after something long ends after a whole word, and says that there was more', () => {
  const { chat } = world(), name = (n: string) => { const id = chat.openRoomLike(n, [1, 2]); return chat.rooms().find((r) => r.id === id)!.name }
  assert.equal(name('A rather long name for a book about birds of the balcony'), 'A rather long name for a book about birds of the…')
  assert.equal(name('A rather long name for a book about birds of the balcony'), 'A rather long name for a book about birds of the… 2')
  assert.equal(name('Tide clock'), 'Tide clock')
  assert.equal(name('x'.repeat(60)), `${'x'.repeat(54)}…`)
  assert.equal(name(`${'x'.repeat(53)}🌊🌊🌊`), `${'x'.repeat(53)}…`)
})

test('what is sent again, as the answer to it was lost, is said once', () => {
  const { chat, all, me, now } = world(), room = chat.openRoom('kitchen', [1, 2]), key = 'abcdef0123456789'
  const a = chat.say(room, { text: 'tea?', key }), b = chat.say(room, { text: 'tea?', key })
  assert.deepEqual([b.id, b.before], [a.id, true])
  assert.notEqual(chat.say(room, { text: 'tea?', key: 'abcdef0123456780' }).id, a.id)
  assert.notEqual(chat.say(room, { text: 'tea?' }).id, a.id)
  const heard = () => all(2).events.filter((e) => e.kind === 'said').length, was = heard()
  const n = chat.sayAs(me(1), { room: 1, text: 'yes' }).n
  assert.equal(chat.sayAs(me(1), { room: 1, text: 'yes' }).n, n)
  assert.equal(heard(), was + 1)
  // as the answer to something else, or later, it is meant
  assert.notEqual(chat.sayAs(me(1), { room: 1, text: 'yes', answers: 2 }).n, n)
  now.t += 2 * 60_000
  assert.notEqual(chat.sayAs(me(1), { room: 1, text: 'yes', answers: 2 }).n, n)
})

test('a film that goes through several hands is on the disk once, and stays as long as one of them has it', async () => {
  const { chat, now, me } = world(), film = Buffer.alloc(300_000, 'film'), other = Buffer.alloc(300_000, 'else')
  const give = (by: Life | null, name: string, data: Buffer) => takeFile(chat, Readable.from([data.subarray(0, 100_000), data.subarray(100_000)]) as never, by, name)
  const disk = (id: string) => statSync(chat.fileAt(id)), same = (a: string, b: string) => disk(a).ino === disk(b).ino
  const cut = await give(me(1), 'cut.mp4', film), made = await give(me(2), 'tide.mp4', film), third = await give(me(2), 'tide.mp4', other)
  assert.ok(same(cut.id, made.id)); assert.ok(!same(cut.id, third.id))
  assert.deepEqual([disk(cut.id).nlink, disk(third.id).nlink], [2, 1])
  assert.deepEqual([chat.file(cut.id, me(1))!.name, chat.file(made.id, me(2))!.name], ['cut.mp4', 'tide.mp4'])
  assert.equal(chat.file(cut.id, me(2)), null, 'the same content opens nothing of another one')
  // small ones are not looked at
  const a = await give(me(1), 'a.txt', Buffer.from('x')), b = await give(me(1), 'b.txt', Buffer.from('x'))
  assert.ok(!same(a.id, b.id))
  // the first one was sent to nobody and goes; the second is in a message
  chat.openRoom('films', [2]); chat.sayAs(me(2), { room: 1, text: 'here', files: [made.id] })
  now.t += 31 * 86_400_000
  const late = await give(me(3), 'again.mp4', film)
  assert.equal(chat.file(cut.id, me(1)), null)
  assert.ok(same(made.id, late.id)); assert.equal(disk(made.id).nlink, 2)
  assert.deepEqual(readFileSync(chat.fileAt(made.id)), film)
})
