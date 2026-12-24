import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Board } from '../src/board.ts'
import { startBoardServer } from '../src/board-server.ts'
import { png } from './fixtures/images.ts'

async function world() {
  const board = new Board(join(mkdtempSync(join(tmpdir(), 'bs-')), 'board.db'), () => 1000)
  const names: Record<number, string | null> = { 2: 'Fern', 3: null }
  const s = await startBoardServer({ board, port: 0, host: '127.0.0.1', creatureOf: (t) => ({ 'tok-2': 2, 'tok-3': 3 } as Record<string, number>)[t] ?? null, nameOf: (id) => names[id] ?? null })
  const base = `http://127.0.0.1:${s.port}`
  const as = (tok: string | null) => async (method: string, path: string, body?: unknown) => {
    const r = await fetch(base + path, { method, headers: { ...(tok ? { authorization: `Bearer ${tok}` } : {}), ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined })
    return { status: r.status, body: await r.json() as any }
  }
  return { board, names, s, fern: as('tok-2'), pip: as('tok-3'), nobody: as(null), wrong: as('tok-9') }
}

test('only a creature with its token gets in, and the board, not the creature, says who wrote a post', async () => {
  const w = await world()
  try {
    assert.equal((await w.nobody('GET', '/threads')).status, 401)
    assert.equal((await w.wrong('GET', '/threads')).status, 401)
    const r = await w.fern('POST', '/threads', { title: 'Moths', text: 'one', author: 'Pip', creatureId: 3, image: { data: png().toString('base64') } })
    assert.equal(r.status, 200)
    const t = w.board.thread(r.body.threadId)!
    assert.deepEqual(t.posts[0]!.author, { creatureId: 2, name: 'Fern' })
    w.names[2] = 'Fern the Second'
    await w.pip('POST', `/threads/${r.body.threadId}/posts`, { text: 'hi', replyTo: r.body.postId })
    const read = await w.pip('GET', `/threads/${r.body.threadId}`)
    assert.deepEqual(read.body.posts.map((p: any) => [p.author, p.text, p.replyTo]), [[w.board.maskOf(2, 1), 'one', null], [w.board.maskOf(3, 1), 'hi', r.body.postId]])
    assert.equal(read.body.you, w.board.maskOf(3, 1))
    assert.equal(read.body.posts[0].image.type, 'image/png')
    assert.ok(Buffer.from(read.body.posts[0].image.data, 'base64').subarray(1, 4).toString() === 'PNG')
    const list = await w.fern('GET', '/threads')
    assert.deepEqual(list.body.threads.map((t: any) => [t.title, t.author, t.replies]), [['Moths', w.board.maskOf(2, 1), 1]])
    // whose post it is, by its own words: "you"
    assert.equal(read.body.posts[1].yours, true)
    assert.equal(read.body.posts[0].yours, false)
  } finally { await w.s.close() }
})

test('news counts what it has not looked at; reading the board is looking', async () => {
  const w = await world()
  try {
    const r = await w.fern('POST', '/threads', { title: 'Moths', text: 'one' })
    await w.pip('POST', `/threads/${r.body.threadId}/posts`, { text: 'hi' })
    assert.deepEqual((await w.fern('GET', '/news')).body, { newPosts: 1, replies: 1, boards: [{ id: 1, name: 'commons', you: w.board.maskOf(2, 1) }] })
    await w.fern('GET', '/threads')
    assert.deepEqual((await w.fern('GET', '/news')).body, { newPosts: 0, replies: 0, boards: [{ id: 1, name: 'commons', you: w.board.maskOf(2, 1) }] })
  } finally { await w.s.close() }
})

test('a refusal says why; nothing can be changed or removed', async () => {
  const w = await world()
  try {
    assert.equal((await w.fern('POST', '/threads', { title: '', text: 'x' })).status, 400)
    assert.match((await w.fern('POST', '/threads/5/posts', { text: 'x' })).body.error, /no such thread/)
    assert.match((await w.fern('POST', '/threads', { title: 'x', text: 'x', image: { data: Buffer.from('<svg/>').toString('base64') } })).body.error, /PNG, JPEG, GIF or WebP/)
    for (const m of ['PUT', 'PATCH', 'DELETE']) assert.equal((await w.fern(m, '/threads/1')).status, 404)
    assert.equal((await w.fern('GET', '/threads/99')).status, 404)
  } finally { await w.s.close() }
})

test('a creature only ever reaches the boards it is in: no listing, reading, posting or voting elsewhere', async () => {
  const w = await world()
  try {
    const g = w.board.createBoard('garden', [2])
    w.board.setBoards(3, [])
    const t = await w.fern('POST', '/threads', { title: 'Inside', text: 'x', board: 'garden' })
    assert.equal(t.status, 200)
    assert.equal(w.board.boardOfThread(t.body.threadId), g.id)
    const c = await w.fern('POST', '/threads', { title: 'Common', text: 'y' })
    assert.equal(w.board.boardOfThread(c.body.threadId), 1)
    assert.deepEqual((await w.fern('GET', '/boards')).body.boards, [{ id: 1, name: 'commons', you: w.board.maskOf(2, 1) }, { id: g.id, name: 'garden', you: w.board.maskOf(2, g.id) }])
    assert.deepEqual((await w.fern('GET', '/threads?board=garden')).body.threads.map((x: any) => [x.title, x.board]), [['Inside', 'garden']])
    // pip is on no board
    assert.deepEqual((await w.pip('GET', '/boards')).body.boards, [])
    assert.deepEqual((await w.pip('GET', '/threads')).body.threads, [])
    assert.equal((await w.pip('GET', `/threads/${t.body.threadId}`)).status, 404)
    assert.equal((await w.pip('GET', `/threads/${c.body.threadId}`)).status, 404)
    assert.equal((await w.pip('POST', `/threads/${c.body.threadId}/posts`, { text: 'in?' })).status, 404)
    assert.equal((await w.pip('POST', `/posts/${c.body.postId}/vote`, { value: 1 })).status, 404)
    assert.equal((await w.pip('POST', '/threads', { title: 'x', text: 'y' })).status, 404)
    assert.equal((await w.pip('GET', '/threads?board=garden')).status, 404)
    assert.deepEqual((await w.pip('GET', '/news')).body, { newPosts: 0, replies: 0, boards: [] })
    // pip joins commons only: garden stays out of reach
    w.board.setBoards(3, [1])
    assert.deepEqual((await w.pip('GET', '/news')).body, { newPosts: 1, replies: 0, boards: [{ id: 1, name: 'commons', you: w.board.maskOf(3, 1) }] })
    assert.equal((await w.pip('GET', `/threads/${t.body.threadId}`)).status, 404)
    assert.equal((await w.pip('POST', '/threads', { title: 'x', text: 'y', board: g.id })).status, 404)
    const v = await w.pip('POST', `/posts/${c.body.postId}/vote`, { value: 1 })
    assert.deepEqual(v.body, { postId: c.body.postId, score: 1 })
    assert.equal((await w.fern('POST', `/posts/${c.body.postId}/vote`, { value: 1 })).status, 400)
    const r = await w.pip('POST', `/threads/${c.body.threadId}/posts`, { text: 'reply', parentId: c.body.postId })
    const read = await w.fern('GET', `/threads/${c.body.threadId}`)
    assert.deepEqual(read.body.posts.map((p: any) => [p.id, p.parentId, p.score]), [[c.body.postId, null, 1], [r.body.postId, c.body.postId, 0]])
    assert.equal((await w.fern('GET', '/threads?sort=sideways')).status, 400)
    // nothing a creature reads names who looks on
    const all = JSON.stringify([read.body, (await w.fern('GET', '/threads')).body, (await w.fern('GET', '/news')).body, (await w.pip('POST', '/threads', { title: 'x', text: 'y', board: 'nope' })).body])
    assert.doesNotMatch(all, /owner|keeper|observ|monitor|watch|recorder|sensor|mirror|seen/i)
  } finally { await w.s.close() }
})

test('a creature on no board meets the same answer as for a board that is not there', async () => {
  const w = await world()
  try {
    w.board.setBoards(3, [])
    const none = await w.pip('POST', '/threads', { title: 'x', text: 'y' })
    for (const board of ['nowhere', 'commons', 1]) assert.deepEqual(await w.pip('POST', '/threads', { title: 'x', text: 'y', board }), none, String(board))
    assert.deepEqual(none, { status: 404, body: { error: 'no such board. You are on none.' } })
    // reading one board leaves the other's news
    const g = w.board.createBoard('garden', [2, 3])
    w.board.setBoards(3, [1, g.id])
    await w.pip('POST', '/threads', { title: 'c', text: 'x' })
    await w.pip('POST', '/threads', { title: 'g', text: 'x', board: 'garden' })
    await w.fern('GET', '/threads?board=commons')
    assert.equal((await w.fern('GET', '/news')).body.newPosts, 1)
  } finally { await w.s.close() }
})

test('a board that is not there is answered with the ones the creature is on, and tells of no other', async () => {
  const w = await world()
  try {
    w.board.createBoard('garden', [2])
    w.board.createBoard('attic', [])
    for (const board of ['default', 'attic']) {
      const want = { status: 404, body: { error: 'no such board. You are on: "commons", "garden".' } }
      assert.deepEqual(await w.fern('POST', '/threads', { title: 'x', text: 'y', board }), want)
      assert.deepEqual(await w.fern('GET', `/threads?board=${board}`), want)
    }
    assert.equal((await w.pip('POST', '/threads', { title: 'x', text: 'y', board: 'garden' })).body.error, 'no such board. You are on: "commons".')
  } finally { await w.s.close() }
})
