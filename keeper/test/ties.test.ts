import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Chat, type Life, type People } from '../src/chat.ts'
import { tiesOf, type Feelings } from '../src/ties.ts'
import { makeWorld, PASSWORD } from './fixtures/seed.ts'

const T0 = Date.UTC(2026, 11, 24)
const MIN = 60_000, DAY = 1440 * MIN
function world() {
  const now = { t: T0 }
  const who = new Map<number, { name: string | null; life: number }>([[1, { name: 'Alba', life: 1 }], [2, { name: 'Moss', life: 1 }], [3, { name: 'Pip', life: 1 }]])
  const people: People = { ids: () => [...who.keys()], name: (id) => who.get(id)?.name ?? null, life: (id) => ({ id: who.get(id)!.life, bornAt: T0, alone: false }) }
  const chat = new Chat(join(mkdtempSync(join(tmpdir(), 'ties-')), 'chat.db'), () => now.t, people)
  const felt = new Map<number, Feelings>()
  const feel = (id: number, name: string, valence: number, arousal = 0.5) => { const f = felt.get(id) ?? { mood: null, towards: [] }; const x = { word: 'w', cause: '', valence, arousal, at: now.t }; felt.set(id, { mood: x, towards: [{ ...x, name }, ...f.towards.filter((y) => y.name !== name)] }) }
  const me = (id: number): Life => ({ creature: id, life: who.get(id)!.life })
  /** It has read all there is. */
  const reads = (id: number) => chat.next(me(id), 0, chat.next(me(id), 0, 0).seen)
  const tie = (a: number, b: number) => tiesOf(chat, people, (id) => felt.get(id) ?? null, now.t).ties.find((t) => t.a === a && t.b === b)
  return { chat, now, who, people, felt, feel, me, reads, tie }
}

test('only those who met have a tie; a feeling is given to the one it is about, and wears off', () => {
  const w = world()
  w.chat.openRoom('kitchen', [1, 2])
  assert.equal(w.tie(1, 3), undefined)
  assert.deepEqual([w.tie(1, 2)!.line, w.tie(1, 2)!.ofA], [null, { feels: null, wroteAt: null, silentSince: null }])
  w.feel(1, 'Moss', 0.8)
  w.feel(1, 'Pip', -0.8) // it never met Pip
  assert.deepEqual([w.tie(1, 2)!.line, w.tie(1, 2)!.ofA.feels!.valence, w.tie(1, 2)!.ofB.feels], ['well', 0.8, null])
  w.feel(2, 'Alba', -0.6, 0.2)
  assert.equal(w.tie(1, 2)!.line, null, 'one is hurt: neither well nor angry')
  w.feel(2, 'Alba', -0.6, 0.9)
  assert.equal(w.tie(1, 2)!.line, 'angry')
  w.now.t += 12 * DAY
  assert.equal(w.tie(1, 2)!.line, 'well')
  w.now.t += 2 * DAY
  assert.equal(w.tie(1, 2)!.ofA.feels, null)
})

test('a feeling stays with the one it was about: under a new name, and never with who lives there next', () => {
  const w = world()
  const r = w.chat.openRoom('kitchen', [1, 2])
  w.feel(1, 'Moss', 0.8)
  w.who.get(2)!.name = 'Fern'
  assert.equal(w.tie(1, 2)!.line, 'well')
  // another one takes the old name: only what is said from now on is about it
  w.now.t += MIN
  w.who.get(3)!.name = 'Moss'
  w.chat.changeRoom(r, { add: [3] })
  assert.deepEqual([w.tie(1, 2)!.line, w.tie(1, 3)!.line], ['well', null])
  w.feel(1, 'Moss', -0.8, 0.9)
  assert.deepEqual([w.tie(1, 2)!.line, w.tie(1, 3)!.line], [null, 'angry'])
  w.who.get(3)!.life = 2
  w.chat.settle()
  assert.equal(w.tie(1, 3), undefined)
  w.now.t += MIN
  w.chat.changeRoom(r, { add: [3] })
  assert.deepEqual([w.tie(1, 3)!.line, w.tie(1, 3)!.ofA.feels], [null, null])
})

test('talking, and silence: only of one who has read it, an hour later, until it says something or gives a face', () => {
  const w = world()
  const r = w.chat.openRoom('kitchen', [1, 2])
  w.chat.sayAs(w.me(1), { room: 1, text: 'are you there?' })
  w.now.t += 2 * 60 * MIN
  assert.deepEqual([w.tie(1, 2)!.line, w.tie(1, 2)!.ofA.wroteAt], [null, T0], 'it sleeps and knows nothing of it')
  w.reads(2)
  assert.deepEqual([w.tie(1, 2)!.line, w.tie(1, 2)!.ofB.silentSince, w.tie(1, 2)!.ofA.silentSince], ['silent', T0, null])
  w.chat.sayAs(w.me(1), { room: 1, text: 'hello?' })
  assert.equal(w.tie(1, 2)!.ofB.silentSince, T0, 'since the first one')
  w.chat.sayAs(w.me(2), { room: 1, text: 'yes' })
  assert.deepEqual([w.tie(1, 2)!.line, w.tie(1, 2)!.talking], [null, true])
  w.now.t += 11 * MIN
  assert.equal(w.tie(1, 2)!.talking, false)

  // with three in the room only what names one, or answers it, is to that one
  w.chat.changeRoom(r, { add: [3] })
  w.chat.sayAs(w.me(1), { room: 1, text: 'nice day' })
  w.chat.sayAs(w.me(1), { room: 1, text: 'Pip, is it you?' })
  for (const id of [2, 3]) w.reads(id)
  w.now.t += 61 * MIN
  assert.deepEqual([w.tie(1, 2)!.line, w.tie(1, 3)!.line], [null, 'silent'])
  const n = w.chat.next(w.me(3), 0, 0).events.find((e) => String(e.text).startsWith('Pip'))!.n as number
  w.chat.faceAs(w.me(3), n, '🙂')
  assert.equal(w.tie(1, 3)!.line, null)
})

test('the page is given them, and a brain without the field has a mood and no feelings', async () => {
  const w = await makeWorld({ web: (dir) => ({ boardDb: join(dir, 'board', 'board.db'), keeperData: dir, creatureData: dir, creatureUid: 1001 }) })
  try {
    assert.equal((await fetch(w.base + '/api/chat/ties')).status, 401)
    const cookie = (await fetch(w.base + '/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: PASSWORD }) })).headers.get('set-cookie')!.split(';')[0]!
    const r = await fetch(w.base + '/api/chat/ties', { headers: { cookie } })
    assert.equal(r.status, 200)
    assert.deepEqual(((await r.json()) as any).ties, [])
  } finally { await w.close() }
})
