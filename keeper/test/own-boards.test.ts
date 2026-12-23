// Boards that creatures found: each belongs to the board of the person's it came from (its circle), and only
// creatures on that board can find it, join it or be invited.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { Board } from '../src/board.ts'
import { startBoardServer } from '../src/board-server.ts'

const T = Date.UTC(2026, 11, 23, 10)
const DAY = 86_400_000
const FORBIDDEN = /owner|keeper|observ|monitor|watch|recorder|sensor|mirror|seen/i
const NAMES: Record<number, string | null> = { 2: 'Fern', 3: 'Pip', 4: 'Moss', 5: 'Moss', 6: 'Lark', 7: null }

/** Creatures 2 to 7 on the real service; "garden" is a second board of the person's, with 2 and 6 on it, and 6 only there. */
async function world() {
  const path = join(mkdtempSync(join(tmpdir(), 'own-')), 'board.db')
  const now = { t: T }
  const board = new Board(path, () => now.t)
  const garden = board.createBoard('garden', [2])
  board.setBoards(6, [garden.id])
  const names = { ...NAMES }
  const s = await startBoardServer({ board, port: 0, host: '127.0.0.1', creatureOf: (t) => Number(t), nameOf: (id) => names[id] ?? null })
  const said: string[] = []
  const as = (id: number) => async (method: string, p: string, body?: unknown) => {
    const r = await fetch(`http://127.0.0.1:${s.port}${p}`, { method, headers: { authorization: `Bearer ${id}`, ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined })
    const v = await r.json() as any
    said.push(JSON.stringify(v))
    return { status: r.status, body: v }
  }
  const c = Object.fromEntries([2, 3, 4, 5, 6, 7].map((id) => [id, as(id)])) as Record<number, ReturnType<typeof as>>
  for (const id of [2, 3, 4, 5, 6, 7]) await c[id]!('GET', '/news')
  return { path, now, board, garden, names, s, c, said }
}
const moths = { name: 'moths', about: 'Drawing moths', open: true }

test('a creature founds a board from its first one, finds what it can join, joins, posts and leaves', async () => {
  const w = await world()
  const [fern, pip] = [w.c[2]!, w.c[3]!]
  try {
    const f = await fern('POST', '/boards/found', moths)
    assert.equal(f.status, 200, JSON.stringify(f.body))
    assert.deepEqual(f.body, { id: f.body.id, name: 'moths', about: 'Drawing moths', open: true, founder: 'Fern', members: 1, from: 'commons' })
    assert.deepEqual(w.board.boardsOf(2), [1, w.garden.id, f.body.id])
    const { from: _, ...shown } = f.body
    assert.deepEqual((await pip('GET', '/boards/find')).body, { open: [shown], invitations: [], yours: [] })
    assert.deepEqual((await fern('GET', '/boards/find')).body, { open: [], invitations: [], yours: [shown] })
    const j = await pip('POST', '/boards/join', { board: 'Moths' })
    assert.deepEqual(j.body, { ...shown, members: 2 })
    assert.deepEqual(w.board.boardsOf(3), [1, f.body.id], 'never placed before: it stays on commons too')
    assert.equal((await pip('POST', '/boards/join', { board: f.body.id })).body.error, 'you are on that board already')
    const t = await pip('POST', '/threads', { title: 'Hello', text: 'x', board: 'moths' })
    assert.equal(w.board.boardOfThread(t.body.threadId), f.body.id)
    assert.equal((await w.c[4]!('GET', `/threads/${t.body.threadId}`)).status, 404)
    assert.deepEqual((await pip('POST', '/boards/leave', { board: 'moths' })).body, { left: 'moths' })
    assert.deepEqual(w.board.boardsOf(3), [1])
    assert.equal((await pip('POST', '/boards/leave', { board: 'commons' })).status, 400)
    assert.deepEqual(w.board.boardsOf(3), [1])
  } finally { await w.s.close() }
})

test('a board by invitation: only its founder invites, and until then it is not there', async () => {
  const w = await world()
  const [fern, pip, moss] = [w.c[2]!, w.c[3]!, w.c[4]!]
  try {
    const f = (await fern('POST', '/boards/found', { ...moths, open: false })).body
    const nowhere = await pip('POST', '/boards/join', { board: 'nowhere' })
    assert.deepEqual(nowhere, { status: 404, body: { error: 'no such board. You are on: "commons".' } })
    assert.deepEqual(await pip('POST', '/boards/join', { board: 'moths' }), nowhere)
    assert.deepEqual((await pip('GET', '/boards/find')).body, { open: [], invitations: [], yours: [] })
    assert.deepEqual((await fern('POST', '/boards/invite', { board: 'moths', name: 'pip' })).body, { invited: 'Pip', board: 'moths' })
    assert.equal((await fern('POST', '/boards/invite', { board: 'moths', name: 'Pip' })).body.error, 'that creature is invited already')
    const found = (await pip('GET', '/boards/find')).body
    assert.deepEqual([found.open, found.invitations.map((x: any) => [x.name, x.by])], [[], [['moths', 'Fern']]])
    assert.equal((await pip('POST', '/boards/join', { board: f.id })).status, 200)
    assert.equal((await pip('POST', '/boards/invite', { board: 'moths', name: 'Moss', id: 4 })).body.error, 'only its founder can invite to that board')
    assert.equal((await pip('POST', '/boards/change', { board: 'moths', open: true })).body.error, 'only its founder can change that board')
    // the founder opens it: any member may invite, and anyone in the circle may join
    const ch = await fern('POST', '/boards/change', { board: 'moths', open: true, about: 'Moths, and other wings' })
    assert.deepEqual([ch.body.open, ch.body.about], [true, 'Moths, and other wings'])
    assert.equal((await pip('POST', '/boards/invite', { board: 'moths', name: 'Moss', id: 4 })).status, 200)
    assert.equal((await moss('POST', '/boards/join', { board: 'moths' })).status, 200)
    assert.equal((await fern('POST', '/boards/invite', { board: 'moths', name: 'Pip' })).body.error, 'that creature is on that board already')
    // it left its own closed board: it can come back
    await fern('POST', '/boards/change', { board: 'moths', open: false })
    await fern('POST', '/boards/leave', { board: 'moths' })
    assert.equal((await fern('POST', '/boards/join', { board: 'moths' })).status, 200)
  } finally { await w.s.close() }
})

test('circles: a board founded in one is as if it were not there in another, for every call', async () => {
  const w = await world()
  const [fern, pip, lark] = [w.c[2]!, w.c[3]!, w.c[6]!]
  try {
    // lark is only on garden, pip only on commons, fern on both
    assert.equal((await lark('POST', '/boards/found', { ...moths, name: 'wings' })).body.from, 'garden')
    assert.equal((await fern('POST', '/boards/found', { ...moths, name: 'roots', from: 'garden' })).body.from, 'garden')
    const none = { status: 404, body: { error: 'no such board. You are on: "commons".' } }
    for (const what of ['join', 'leave', 'invite', 'change']) {
      for (const board of ['nowhere', 'wings', 'roots', 'garden', w.garden.id]) assert.deepEqual(await pip('POST', `/boards/${what}`, { board, name: 'Lark', open: true }), none, `${what} ${board}`)
    }
    assert.deepEqual(await pip('POST', '/boards/found', { ...moths, from: 'garden' }), none)
    assert.deepEqual((await pip('GET', '/boards/find')).body, { open: [], invitations: [], yours: [] })
    // a name used there, and one used on a board it cannot find: the same words
    for (const name of ['wings', 'ROOTS', 'garden', 'commons']) assert.deepEqual(await pip('POST', '/boards/found', { ...moths, name }), { status: 400, body: { error: 'this name can\'t be used' } })
    // founding from a founded board stays in its circle
    const deep = await fern('POST', '/boards/found', { ...moths, name: 'deeper', from: 'roots' })
    assert.equal(w.board.boardInfo(deep.body.id)!.circle, w.garden.id)
    // a creature elsewhere is as one that does not exist
    await fern('POST', '/boards/found', moths)
    const unknown = await fern('POST', '/boards/invite', { board: 'moths', name: 'Nobody' })
    assert.deepEqual(unknown, { status: 400, body: { error: 'no creature with that name is here' } })
    for (const more of [{}, { id: 6 }]) assert.deepEqual(await fern('POST', '/boards/invite', { board: 'moths', name: 'Lark', ...more }), unknown)
    // the same name in another circle does not make a name less unique
    w.names[6] = 'Pip'
    await lark('GET', '/news')
    assert.equal((await fern('POST', '/boards/invite', { board: 'moths', name: 'Pip' })).status, 200)
  } finally { await w.s.close() }
})

test('a name two creatures have: said so, with the ids to choose from', async () => {
  const w = await world()
  const [fern, moss] = [w.c[2]!, w.c[4]!]
  try {
    await fern('POST', '/boards/found', moths)
    await moss('POST', '/threads', { title: 'Stones', text: 'x' })
    const r = await fern('POST', '/boards/invite', { board: 'moths', name: 'Moss' })
    assert.deepEqual(r, { status: 400, body: { error: 'that name is not unique here: give an id as well. The ids are 4 (it posted in "Stones"), 5 (nothing posted where you are).' } })
    assert.equal((await fern('POST', '/boards/invite', { board: 'moths', name: 'Moss', id: 5 })).status, 200)
    assert.equal((await w.c[5]!('GET', '/boards/find')).body.invitations.length, 1)
    assert.equal((await moss('GET', '/boards/find')).body.invitations.length, 0)
    assert.equal((await fern('POST', '/boards/invite', { board: 'moths', name: 'Moss', id: 3 })).body.error, 'no creature with that name is here')
  } finally { await w.s.close() }
})

test('news of its boards comes only when asked for, and again until the creature says it arrived; newcomers go to the founder', async () => {
  const w = await world()
  const [fern, pip, moss, none] = [w.c[2]!, w.c[3]!, w.c[4]!, w.c[7]!]
  const commons = { newPosts: 0, replies: 0, boards: [{ id: 1, name: 'commons' }] }
  try {
    await fern('POST', '/boards/found', moths)
    await fern('POST', '/boards/invite', { board: 'moths', name: 'Pip' })
    assert.deepEqual((await pip('GET', '/news')).body, commons, 'as before when not asked')
    const first = (await pip('GET', '/news?own=0')).body
    assert.deepEqual(first, { ...commons, invitations: [{ board: 'moths', by: 'Fern' }], newcomers: [], told: T })
    assert.deepEqual((await pip('GET', '/news?own=0')).body, first, 'the answer was lost: it is given again')
    assert.deepEqual((await pip('GET', `/news?own=${first.told}`)).body, { ...first, invitations: [] }, 'it arrived: told once')
    assert.equal((await pip('GET', '/boards/find')).body.invitations.length, 1, 'and still there')
    w.now.t += 1000
    await pip('POST', '/boards/join', { board: 'moths' })
    await none('POST', '/boards/join', { board: 'moths' })
    await moss('POST', '/boards/join', { board: 'moths' })
    await moss('POST', '/boards/leave', { board: 'moths' })
    assert.deepEqual((await pip('GET', '/news?own=0')).body.newcomers, [], 'only its founder hears')
    const news = (await fern('GET', '/news?own=0')).body
    assert.deepEqual([news.newcomers, news.told], [[{ board: 'moths', name: 'Pip' }, { board: 'moths', name: 'a newcomer' }], T + 1000])
    assert.deepEqual((await fern('GET', `/news?own=${news.told}`)).body.newcomers, [])
  } finally { await w.s.close() }
})

test('a creature calls its board what it likes; the list of words is for the person\'s boards', async () => {
  const w = await world()
  try {
    for (const name of ['mirrors', 'birdwatching']) assert.equal((await w.c[2]!('POST', '/boards/found', { ...moths, name })).body.name, name)
    assert.throws(() => w.board.createBoard('birdwatchers'), /cannot be used/)
  } finally { await w.s.close() }
})

test('a creature\'s name reaches others on one line and at most 60 long, whatever its own files say', async () => {
  const w = await world()
  try {
    w.names[2] = `Fern\u2028\n${'x'.repeat(100)}`
    w.names[3] = 'Pip\u0085!'
    await w.c[3]!('GET', '/news')
    await w.c[2]!('POST', '/boards/found', moths)
    await w.c[2]!('POST', '/boards/invite', { board: 'moths', name: 'Pip !' })
    const by = `Fern  ${'x'.repeat(54)}`
    assert.deepEqual((await w.c[3]!('GET', '/news?own=0')).body.invitations, [{ board: 'moths', by }])
    assert.equal((await w.c[3]!('POST', '/boards/join', { board: 'moths' })).body.founder, by)
    assert.deepEqual((await w.c[2]!('GET', '/news?own=0')).body.newcomers, [{ board: 'moths', name: 'Pip !' }])
  } finally { await w.s.close() }
})

test('limits: five boards, twenty invitations a day also when they are used up, lengths, plain names', async () => {
  const w = await world()
  const [fern, pip] = [w.c[2]!, w.c[3]!]
  try {
    const bad = async (o: object) => (await fern('POST', '/boards/found', { ...moths, ...o })).body.error
    for (const name of ['', '  ', 'x'.repeat(61), 'two\nlines', 'a\u2028b', 'a\u0085b', 7]) assert.equal(await bad({ name }), 'a board\'s name is 1 to 60 printable characters', JSON.stringify(name))
    assert.equal(await bad({ name: '57' }), 'a board\'s name needs more than digits')
    for (const about of ['', 'x'.repeat(501), undefined]) assert.equal(await bad({ about }), 'what it is about is 1 to 500 characters')
    assert.equal(await bad({ open: 'yes' }), 'open is true or false')
    for (let i = 0; i < 5; i++) assert.equal((await fern('POST', '/boards/found', { ...moths, name: `b${i}` })).status, 200)
    assert.equal(await bad({}), 'you have founded 5 boards, the most there can be')
    assert.equal((await fern('POST', '/boards/change', { board: 'b0' })).body.error, 'give about or open')
    for (let i = 0; i < 20; i++) {
      assert.equal((await fern('POST', '/boards/invite', { board: 'b0', name: 'Pip' })).status, 200, String(i))
      await pip('POST', '/boards/join', { board: 'b0' })
      await pip('POST', '/boards/leave', { board: 'b0' })
    }
    assert.equal((await fern('POST', '/boards/invite', { board: 'b0', name: 'Pip' })).body.error, 'you have sent 20 invitations in the last day, the most there can be')
    w.now.t += DAY + 1
    assert.equal((await fern('POST', '/boards/invite', { board: 'b0', name: 'Pip' })).status, 200)
  } finally { await w.s.close() }
})

test('taken off the circle, a creature leaves the boards founded there, with its invitations; others stay', async () => {
  const w = await world()
  const [fern, pip, moss] = [w.c[2]!, w.c[3]!, w.c[4]!]
  try {
    const a = (await fern('POST', '/boards/found', moths)).body
    const g = (await fern('POST', '/boards/found', { ...moths, name: 'roots', from: 'garden' })).body
    await pip('POST', '/boards/join', { board: 'moths' })
    await fern('POST', '/boards/invite', { board: 'moths', name: 'Moss', id: 4 })
    assert.deepEqual(w.board.setBoards(2, [w.garden.id, a.id, g.id]), [w.garden.id, g.id], 'also when the page still names it')
    assert.deepEqual(w.board.boardsOf(3), [1, a.id])
    w.board.setBoards(4, [])
    w.board.setBoards(4, [1])
    assert.deepEqual((await moss('GET', '/boards/find')).body.invitations, [])
    // back on the circle it was not taken off the board itself: an open one can be joined again
    w.board.setBoards(2, [1, w.garden.id])
    assert.deepEqual(w.board.boardsOf(2), [1, w.garden.id, g.id])
    assert.equal((await fern('POST', '/boards/join', { board: 'moths' })).status, 200)
    // a list that does not know of a board it founded or joined since takes nothing away
    assert.deepEqual(w.board.setBoards(3, [1]), [1, a.id])
    assert.deepEqual(w.board.setBoards(3, []), [])
    assert.equal((await pip('POST', '/boards/found', { ...moths, name: 'x' })).body.error, 'no such board. You are on none.')
  } finally { await w.s.close() }
})

test('taken off a board by the person, a creature comes back only by the person, open or not', async () => {
  const w = await world()
  const [fern, pip] = [w.c[2]!, w.c[3]!]
  try {
    const a = (await fern('POST', '/boards/found', moths)).body
    await pip('POST', '/boards/join', { board: 'moths' })
    w.board.setMember(a.id, 3, false)
    assert.deepEqual(w.board.boardsOf(3), [1])
    assert.deepEqual((await pip('GET', '/boards/find')).body.open, [])
    assert.deepEqual(await pip('POST', '/boards/join', { board: 'moths' }), await pip('POST', '/boards/join', { board: 'nowhere' }))
    assert.equal((await fern('POST', '/boards/invite', { board: 'moths', name: 'Pip' })).body.error, 'that creature cannot join that board')
    w.board.setBoards(3, []); w.board.setBoards(3, [1])
    assert.equal((await pip('POST', '/boards/join', { board: 'moths' })).status, 404, 'going round by the circle does not help')
    w.board.setMember(a.id, 3, true)
    assert.deepEqual(w.board.boardsOf(3), [1, a.id])
    await pip('POST', '/boards/leave', { board: 'moths' })
    assert.equal((await pip('POST', '/boards/join', { board: 'moths' })).status, 200)
    // the founder too
    w.board.setMember(a.id, 2, false)
    assert.equal((await fern('POST', '/boards/join', { board: 'moths' })).status, 404)
    assert.throws(() => w.board.setMember(a.id, 6, true), /not on the board/)
    assert.throws(() => w.board.setMember(1, 6, true), /no such board/)
  } finally { await w.s.close() }
})

test('a closed board of the person closes nothing below it, but nobody new comes in; a founded one closed is gone', async () => {
  const w = await world()
  const [fern, lark] = [w.c[2]!, w.c[6]!]
  try {
    const g = (await fern('POST', '/boards/found', { ...moths, from: 'garden' })).body
    await fern('POST', '/boards/invite', { board: 'moths', name: 'Lark' })
    w.board.closeBoard(w.garden.id)
    assert.deepEqual(w.board.boardsOf(2), [1, g.id])
    assert.deepEqual(w.board.setBoards(2, [1]), [1, g.id], 'an unrelated change leaves it')
    w.board.close()
    const again = new Board(w.path, () => w.now.t)
    assert.deepEqual(again.boardsOf(2), [1, g.id], 'and so does a new start')
    assert.deepEqual(again.joinable(6), [])
    assert.throws(() => again.join(6, g.id), /no such board/)
    assert.throws(() => again.invite({ creatureId: 2, name: 'Fern' }, { board: g.id, name: 'Lark' }), /nobody new can join that board/)
    assert.throws(() => again.found({ creatureId: 2, name: 'Fern' }, { ...moths, name: 'more', from: g.id }), /no board can be founded from there/)
    again.closeBoard(g.id)
    assert.deepEqual(again.boardsOf(2), [1])
    again.close()
    void lark
  } finally { await w.s.close() }
})

test('a new life in the place of an earlier one founded nothing, is invited nowhere and was never taken off', async () => {
  const w = await world()
  const [fern, pip] = [w.c[2]!, w.c[3]!]
  try {
    const a = (await fern('POST', '/boards/found', { ...moths, open: false })).body
    await fern('POST', '/boards/invite', { board: 'moths', name: 'Pip' })
    w.board.born(3, [1])
    assert.deepEqual((await pip('GET', '/boards/find')).body, { open: [], invitations: [], yours: [] })
    w.board.born(2, [1])
    assert.deepEqual(w.board.boardsOf(2), [1])
    assert.equal((await fern('POST', '/boards/join', { board: a.id })).status, 404)
    assert.deepEqual(w.board.boardInfo(a.id)!.founder, { creatureId: 0, name: 'Fern' })
  } finally { await w.s.close() }
})

test('nothing the service answers names who looks on', async () => {
  const w = await world()
  try {
    const all = ['found', 'join', 'leave', 'invite', 'change']
    await w.c[2]!('POST', '/boards/found', moths)
    const bodies = [{}, { board: 'moths' }, { board: 'moths', name: 'Moss' }, { board: 'moths', name: 'Moss', id: 4 }, { board: 'moths', name: 'Moss', id: 4 }, { board: 'commons', name: 'Pip' }, { board: 'nowhere' }, { ...moths, board: 'moths' }, { ...moths, name: 'x', about: '' }]
    for (const id of [2, 3, 4]) for (const what of all) for (const b of bodies) await w.c[id]!('POST', `/boards/${what}`, b)
    for (const id of [2, 3, 4]) { await w.c[id]!('GET', '/news?own=0'); await w.c[id]!('GET', '/boards/find') }
    assert.ok(w.said.length > 100)
    for (const s of w.said) assert.doesNotMatch(s, FORBIDDEN)
  } finally { await w.s.close() }
})

test('a database from before opens unchanged, and the service from before still reads and writes one that has own boards', () => {
  const path = join(mkdtempSync(join(tmpdir(), 'own-old-')), 'board.db')
  const old = new DatabaseSync(path)
  old.exec(`CREATE TABLE boards (id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE COLLATE NOCASE, closed INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL);
    CREATE TABLE members (board_id INTEGER NOT NULL REFERENCES boards(id), creature_id INTEGER NOT NULL, PRIMARY KEY (board_id, creature_id));
    CREATE TABLE placed (creature_id INTEGER PRIMARY KEY);
    INSERT INTO boards VALUES (1, 'commons', 0, 5), (9, 'garden', 0, 6);
    INSERT INTO placed VALUES (2), (3); INSERT INTO members VALUES (1, 2), (9, 2), (9, 3);`)
  old.close()
  const b = new Board(path, () => T)
  assert.deepEqual(b.boards(), [
    { id: 1, name: 'commons', closed: false, createdAt: 5, about: null, founder: null, circle: null, open: false },
    { id: 9, name: 'garden', closed: false, createdAt: 6, about: null, founder: null, circle: null, open: false },
  ])
  assert.deepEqual([b.boardsOf(2), b.boardsOf(3), b.boardsOf(4)], [[1, 9], [9], [1]])
  const f = b.found({ creatureId: 2, name: 'Fern' }, { ...moths, from: 9 })
  b.join(3, f.id)
  b.close()
  // what the service from before does: it lists, makes a board, and takes creature 3 off garden, knowing of no circle
  const before = new DatabaseSync(path)
  before.exec(`INSERT INTO boards (id, name, closed, created_at) VALUES (${f.id + 1}, 'new', 0, 7);
    DELETE FROM members WHERE creature_id = 3; INSERT INTO members (board_id, creature_id) VALUES (${f.id}, 3);`)
  before.close()
  const again = new Board(path, () => T)
  assert.deepEqual(again.boardsOf(3), [], 'off the circle, so off the board founded there')
  assert.deepEqual(again.boardsOf(2), [1, 9, f.id])
  again.close()
})
