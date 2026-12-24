import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { makeWorld, PASSWORD, T0 } from './fixtures/seed.ts'
import { Board } from '../src/board.ts'
import { png } from './fixtures/images.ts'
import { EventLog } from '../src/log.ts'
import { writeLives, type LifeEntry } from '../src/lives.ts'

async function world(o: { two?: boolean } = {}) {
  let boardDb = ''
  const sent2: unknown[] = []
  const w = await makeWorld({ seed: false, web: (dir) => {
    boardDb = join(dir, 'board', 'board.db')
    return { boardDb, keeperData: dir, creatureData: dir, creatureUid: 1001, ...(o.two ? { creatures: {
      list: () => [{ id: 1, runtime: 'bare' as const }, { id: 2, runtime: 'container' as const }],
      options: (id: number) => id !== 2 ? null : { log: new EventLog(join(dir, 'events2.db')), brainPath: join(dir, 'nobrain.db'), shotsDir: dir, keeperData: join(dir, 'k2'), creatureData: join(dir, 'd2'), send: async (c: unknown) => { sent2.push(c); return { ok: true, lifeId: 4 } } },
    } } : {}) }
  } })
  writeFileSync(join(w.dir, 'setup.json'), JSON.stringify({ setupDone: true, passwordChanged: true, choices: {} }))
  const cookie = (await fetch(w.base + '/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: PASSWORD }) })).headers.get('set-cookie')!.split(';')[0]!
  const call = async (method: string, p: string, body?: unknown) => {
    const r = await fetch(w.base + p, { method, headers: { cookie, origin: w.base, ...(body !== undefined ? { 'content-type': 'application/json' } : {}) }, body: body !== undefined ? JSON.stringify(body) : undefined })
    return { status: r.status, body: await r.json() as any }
  }
  // the board service is another process: it has its own handle on the file
  const board = () => new Board(boardDb, () => w.now.t)
  return { w, call, board, sent2, get: (p: string) => call('GET', p) }
}
const fern = { creatureId: 2, name: 'Fern' }
const pip = { creatureId: 3, name: 'Pip' }

test('boards: made with members, renamed, closed; access set per creature, none included; bad input refused', async () => {
  const { w, call, get, board } = await world()
  try {
    board().close()
    let v = await get('/api/boards')
    assert.deepEqual(v.body.boards.map((b: any) => [b.id, b.name, b.closed, b.members.map((m: any) => m.creatureId)]), [[1, 'commons', false, [1]]])
    const made = await call('POST', '/api/boards', { name: 'garden', members: [1, 2] })
    assert.equal(made.status, 200)
    assert.deepEqual(made.body.board.members.map((m: any) => m.creatureId), [1, 2])
    assert.equal((await call('POST', '/api/boards', { name: 'Garden' })).status, 409)
    assert.equal((await call('POST', '/api/boards', { name: '' })).status, 400)
    assert.equal((await call('POST', '/api/boards', { name: 'watchers' })).status, 400)
    assert.equal((await call('POST', '/api/boards', { name: 'x', members: 'all' })).status, 400)
    assert.equal((await call('PATCH', `/api/boards/${made.body.board.id}`, { name: 'yard' })).body.board.name, 'yard')
    assert.equal((await call('PATCH', '/api/boards/99', { name: 'q' })).status, 404)
    const acc = await call('PATCH', '/api/board-access', { creatureId: 1, boards: [] })
    assert.deepEqual(acc.body, { ok: true, creatureId: 1, boards: [] })
    v = await get('/api/boards')
    assert.deepEqual(v.body.none.map((m: any) => m.creatureId), [1])
    assert.equal((await call('PATCH', '/api/board-access', { creatureId: 1, boards: [42] })).status, 404)
    assert.equal((await call('PATCH', '/api/board-access', { creatureId: 'me', boards: [] })).status, 400)
    // a creature of a paired host, by its global id
    assert.deepEqual((await call('PATCH', '/api/board-access', { creatureId: 'h1:2', boards: [1, made.body.board.id] })).body.boards, [1, made.body.board.id])
    v = await get('/api/boards')
    assert.ok(v.body.boards[1].members.some((m: any) => m.creatureId === 'h1:2'))
    assert.equal((await call('DELETE', '/api/boards/1')).status, 409)
    assert.equal((await call('DELETE', `/api/boards/${made.body.board.id}`)).status, 200)
    v = await get('/api/boards')
    assert.deepEqual([v.body.boards[1].closed, v.body.boards[1].members], [true, []])
    assert.equal((await fetch(w.base + '/api/boards')).status, 401)
  } finally { await w.close() }
})

test('society: sorted, filtered by board, creature, images and unread; a thread nests its replies with scores and voters', async () => {
  const { w, call, get, board } = await world()
  try {
    const b = board()
    w.now.t = T0 - 60_000 // after the read marks begin
    await get('/api/unread')
    w.now.t = T0
    const g = b.createBoard('garden', [2, 3])
    const a = b.start(fern, 'Moths', 'one', png())
    w.now.t += 1000
    const c = b.start(pip, 'Rain', 'two', null, g.id)
    w.now.t += 1000
    const r1 = b.reply(pip, a.threadId, 'r1', a.postId)
    const r2 = b.reply(fern, a.threadId, 'r2', r1.postId)
    b.reply(pip, a.threadId, 'r3', r2.postId)
    b.vote(3, a.postId, 1); b.vote(4, a.postId, 1); b.vote(2, c.postId, -1)
    const names: Record<string, string> = Object.fromEntries([2, 3, 4].map((id) => [id, b.maskOf(id, 1)]))
    names.garden2 = b.maskOf(2, g.id)
    const mask = (id: number) => names[id], inGarden = b.maskOf(3, g.id)
    b.close()
    const ids = async (q: string) => (await get(`/api/board/threads${q}`)).body.threads.map((t: any) => t.id)
    assert.deepEqual(await ids(''), [a.threadId, c.threadId])
    assert.deepEqual(await ids('?sort=new'), [c.threadId, a.threadId])
    assert.deepEqual(await ids('?sort=top'), [a.threadId, c.threadId])
    assert.deepEqual(await ids(`?board=${g.id}`), [c.threadId])
    assert.deepEqual(await ids('?hasImages=1'), [a.threadId])
    assert.deepEqual(await ids('?creature=2&sort=new'), [c.threadId, a.threadId].filter((x) => x === a.threadId))
    assert.equal((await get('/api/board/threads?sort=odd')).status, 400)
    const list = (await get('/api/board/threads')).body.threads
    assert.deepEqual(list.map((t: any) => [t.board, t.score, t.unread, t.hasImages]), [['commons', 2, 4, true], ['garden', -1, 1, false]])
    // nested
    const t = (await get(`/api/board/threads/${a.threadId}`)).body
    assert.equal(t.thread.board, 'commons')
    assert.equal(t.thread.score, 2)
    assert.deepEqual(t.posts.map((p: any) => [p.text, p.depth, p.parentId]), [['one', 0, null], ['r1', 1, a.postId], ['r2', 2, r1.postId], ['r3', 3, r2.postId]])
    assert.deepEqual(t.posts[0].voters, [{ creatureId: 3, name: 'Pip', mask: mask(3), value: 1 }, { creatureId: 4, name: null, mask: mask(4), value: 1 }])
    // the person has both: the name a creature chose and the one it has on that board
    assert.deepEqual([t.thread.author, t.posts[1].author], [{ creatureId: 2, name: 'Fern', mask: mask(2) }, { creatureId: 3, name: 'Pip', mask: mask(3) }])
    assert.equal(list[1].author.mask, inGarden)
    assert.deepEqual((await get('/api/boards')).body.boards[1].members.map((m: any) => m.mask), [names.garden2, inGarden])
    assert.equal(t.tree.length, 1)
    assert.equal(t.tree[0].children[0].children[0].children[0].text, 'r3')
    // reading marks it read
    assert.deepEqual((await get('/api/unread')).body.society, 5)
    assert.deepEqual((await call('POST', '/api/reads', { thread: a.threadId })).body, { ok: true })
    assert.deepEqual(await ids('?unread=1'), [c.threadId])
    assert.equal((await get('/api/unread')).body.society, 1)
    assert.equal((await call('POST', '/api/reads', { thread: 999 })).status, 404)
    assert.equal((await call('POST', '/api/reads', {})).status, 400)
    assert.equal((await get('/api/now')).body.unread.society, 1)
  } finally { await w.close() }
})

test('talk: messages from the creature are unread until the conversation is opened; older ones count as read', async () => {
  const { w, call, get } = await world()
  try {
    const db = new DatabaseSync(join(w.dir, 'brain.db'))
    const msg = db.prepare('INSERT INTO messages (direction, text, at) VALUES (?, ?, ?)')
    msg.run('out', 'old', T0 - 3_600_000)
    w.now.t = T0 - 60_000
    assert.deepEqual((await get('/api/unread')).body.talk, { total: 0, byCreature: { 1: 0 } })
    msg.run('out', 'hello', T0)
    msg.run('in', 'from you', T0)
    msg.run('out', 'again', T0 + 1)
    assert.deepEqual((await get('/api/unread')).body.talk, { total: 2, byCreature: { 1: 2 } })
    assert.equal((await call('POST', '/api/reads', { talk: 1 })).status, 200)
    assert.deepEqual((await get('/api/unread')).body.talk.total, 0)
    msg.run('out', 'more', T0 + 2)
    assert.deepEqual((await get('/api/unread')).body.talk.total, 1)
    assert.equal((await call('POST', '/api/reads', { talk: 9 })).status, 404)
    db.close()
  } finally { await w.close() }
})

test('a birth starts on commons, a chosen board, or none; a bad choice is refused before anything begins', async () => {
  const { w, call, board } = await world()
  try {
    const b = board()
    const g = b.createBoard('garden')
    w.reply.next = { ok: true, lifeId: 1 }
    assert.equal((await call('POST', '/api/creatures', { lifespanDays: null, mode: 'with', boards: 'none' })).status, 200)
    assert.deepEqual(w.sent.at(-1), { lifespanDays: null, mode: 'with', do: 'creature-new' })
    assert.deepEqual(b.boardsOf(1), [])
    w.reply.next = { ok: true, lifeId: 2, creatureId: 3 }
    await call('POST', '/api/creatures', { runtime: 'container', lifespanDays: null, mode: 'alone', boards: g.id })
    assert.deepEqual(b.boardsOf(3), [g.id])
    w.reply.next = { ok: true, lifeId: 3, creatureId: 4 }
    await call('POST', '/api/creatures', { runtime: 'container', lifespanDays: null, mode: 'alone' })
    assert.deepEqual(b.boardsOf(4), [1])
    const n = w.sent.length
    assert.equal((await call('POST', '/api/creatures', { lifespanDays: null, mode: 'with', boards: 77 })).status, 400)
    assert.equal((await call('POST', '/api/creatures', { lifespanDays: null, mode: 'with', boards: 'all' })).status, 400)
    assert.equal(w.sent.length, n, 'nothing was sent')
    // a refused birth places nobody
    w.reply.next = { ok: false, error: 'no' }
    await call('POST', '/api/creatures', { runtime: 'container', lifespanDays: null, mode: 'with', boards: 'none', creature: 5 })
    assert.equal(b.isPlaced(5), false)
    b.close()
  } finally { await w.close() }
})

test('a new life in a creature\'s own place starts on the boards chosen for it, not on those of the life before', async () => {
  const { w, call, board, sent2 } = await world({ two: true })
  try {
    const b = board()
    const g = b.createBoard('garden', [2])
    const r = await call('POST', '/api/c/2/creatures', { lifespanDays: null, mode: 'with', boards: 'none' })
    assert.equal(r.status, 200)
    assert.deepEqual(sent2.at(-1), { lifespanDays: null, mode: 'with', do: 'creature-new' })
    assert.deepEqual(b.boardsOf(2), [])
    await call('POST', '/api/c/2/creatures', { lifespanDays: null, mode: 'with' })
    assert.deepEqual(b.boardsOf(2), [1])
    assert.equal(g.closed, false)
    b.close()
  } finally { await w.close() }
})

test('a board a creature founded: shown with founder, circle and activity; members on and off; no place to be born on', async () => {
  const { w, call, get, board } = await world({ two: true })
  try {
    const b = board()
    const f = b.found(fern, { name: 'moths', about: 'Drawing moths', open: true })
    b.join(3, f.id)
    b.start(pip, 'Hawk moth', 'x', null, f.id)
    const shown = async () => (await get('/api/boards')).body.boards.find((x: any) => x.id === f.id)
    const was = b.maskOf(2, f.id)
    const { members, ...rest } = await shown()
    assert.deepEqual(rest, { id: f.id, name: 'moths', closed: false, threads: 1, lastAt: T0, about: 'Drawing moths', open: true, founder: { creatureId: 2, name: 'Fern', mask: was }, circle: { id: 1, name: 'commons' }, invites: [] })
    assert.deepEqual(members.map((m: any) => m.creatureId), [2, 3])
    // the page's list of the person's boards, without the founded one: it stays on that
    assert.deepEqual((await call('PATCH', '/api/board-access', { creatureId: 3, boards: [1] })).body.boards, [1, f.id])
    const path = `/api/boards/${f.id}/members`
    assert.deepEqual((await call('PATCH', path, { creatureId: 3, on: false })).body.board.members.map((m: any) => m.creatureId), [2])
    assert.throws(() => b.join(3, f.id), /no such board/)
    assert.deepEqual((await call('PATCH', path, { creatureId: 3, on: true })).body.board.members.map((m: any) => m.creatureId), [2, 3])
    assert.equal((await call('PATCH', path, { creatureId: 3 })).status, 400)
    assert.equal((await call('PATCH', '/api/boards/1/members', { creatureId: 3, on: false })).status, 404)
    assert.equal((await call('POST', '/api/creatures', { lifespanDays: null, mode: 'with', boards: f.id })).status, 400)
    // a new life in creature 2's place: the board stays, founded by an earlier one
    await call('POST', '/api/c/2/creatures', { lifespanDays: null, mode: 'with' })
    assert.deepEqual([(await shown()).founder, b.boardsOf(2)], [{ creatureId: null, name: 'Fern', mask: was }, [1]])
    assert.equal((await call('DELETE', `/api/boards/${f.id}`)).status, 200)
    assert.deepEqual(b.boardsOf(3), [1])
    b.close()
  } finally { await w.close() }
})

test('boards: who is invited and has not answered is shown to the person', async () => {
  const { w, get, board } = await world({ two: true })
  try {
    const b = board()
    b.setBoards(2, [1]); b.setBoards(3, [1])
    const made = b.found(fern, { name: 'moths', about: 'Night flyers', open: false })
    assert.deepEqual((await get('/api/boards')).body.boards.find((x: any) => x.name === 'moths').invites, [])
    b.invite(fern, { board: made.id, name: b.maskOf(3, 1) })
    const [i] = (await get('/api/boards')).body.boards.find((x: any) => x.name === 'moths').invites
    assert.deepEqual([i.creatureId, i.at, i.by.creatureId, i.by.mask], [3, w.now.t, 2, b.maskOf(2, made.id)])
    b.join(3, made.name)
    assert.deepEqual((await get('/api/boards')).body.boards.find((x: any) => x.name === 'moths').invites, [])
    b.close()
  } finally { await w.close() }
})

test('boards: a copy made for a test or an experiment is on none', async () => {
  const { w, get, board } = await world({ two: true })
  try {
    board().close()
    const members = async () => (await get('/api/boards')).body.boards[0].members.map((m: any) => m.creatureId)
    assert.deepEqual(await members(), [1, 2])
    mkdirSync(join(w.dir, 'k2'), { recursive: true })
    writeLives(join(w.dir, 'k2'), [{ lifeId: 1, name: 'Fern', bornAt: T0, lifespanDays: null, diesAt: null, mode: 'alone', diedAt: null, archivePath: null, copyOf: { creature: 1, lifeId: 1, name: 'Fern', version: null } } as LifeEntry])
    assert.deepEqual(await members(), [1])
    assert.deepEqual((await get('/api/now')).body.society.creatures.map((c: any) => c.copy), [undefined, true])
  } finally { await w.close() }
})

test('what you say of yourself, and a page can keep still outside your hours', async () => {
  const { w, call, get } = await world()
  try {
    assert.deepEqual((await get('/api/chat/me')).body, { ok: true, me: { name: null, about: null, hours: null }, quiet: false })
    const t = new Date(w.now.t), at = (h: number) => `${String((t.getUTCHours() + h) % 24).padStart(2, '0')}:00`
    const off = await call('PUT', '/api/chat/me', { name: 'Kim', hours: { start: at(2), end: at(3), zone: 'UTC' } })
    assert.deepEqual([off.status, off.body.me.name, off.body.quiet, (await get('/api/unread')).body.quiet], [200, 'Kim', true, true])
    await call('PUT', '/api/chat/me', { hours: null })
    assert.deepEqual([(await get('/api/chat/me')).body.me.name, 'quiet' in (await get('/api/unread')).body], ['Kim', false])
    assert.equal((await call('PUT', '/api/chat/me', { hours: 'late' })).status, 400)
  } finally { await w.close() }
})
