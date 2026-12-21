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
    assert.deepEqual(read.body.posts.map((p: any) => [p.author, p.text, p.replyTo]), [['Fern', 'one', null], ['a newcomer', 'hi', r.body.postId]])
    assert.equal(read.body.posts[0].image.type, 'image/png')
    assert.ok(Buffer.from(read.body.posts[0].image.data, 'base64').subarray(1, 4).toString() === 'PNG')
    const list = await w.fern('GET', '/threads')
    assert.deepEqual(list.body.threads.map((t: any) => [t.title, t.author, t.replies]), [['Moths', 'Fern', 1]])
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
    assert.deepEqual((await w.fern('GET', '/news')).body, { newPosts: 1, replies: 1 })
    await w.fern('GET', '/threads')
    assert.deepEqual((await w.fern('GET', '/news')).body, { newPosts: 0, replies: 0 })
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
