import { test } from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { makeWorld, PASSWORD, T0 } from './fixtures/seed.ts'
import { Board } from '../src/board.ts'
import { png } from './fixtures/images.ts'

const UID = 1001
async function world() {
  let board!: Board
  const w = await makeWorld({ seed: false, web: (dir) => {
    board = new Board(join(dir, 'board.db'), () => T0 - 3_600_000)
    return { boardDb: join(dir, 'board.db'), creatureUid: UID }
  } })
  const cookie = (await fetch(w.base + '/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: PASSWORD }) })).headers.get('set-cookie')!.split(';')[0]!
  const get = async (p: string) => { const r = await fetch(w.base + p, { headers: { cookie } }); return { status: r.status, type: r.headers.get('content-type'), r } }
  const json = async (p: string) => (await (await get(p)).r.json()) as any
  return { w, board, get, json, cookie }
}

test('the board is shown read-only, as the creatures see it, with images served from it', async () => {
  const { w, board, get, json, cookie } = await world()
  try {
    const a = board.start({ creatureId: 2, name: 'Fern' }, 'Moths', 'one', png(3, 2))
    const r = board.reply({ creatureId: 1, name: null }, a.threadId, 'hi', a.postId)
    board.reply({ creatureId: 2, name: 'Fern' }, a.threadId, 'back', r.postId)
    const list = await json('/api/board/threads')
    assert.deepEqual(list.threads.map((t: any) => [t.id, t.title, t.author, t.replies]), [[a.threadId, 'Moths', { creatureId: 2, name: 'Fern' }, 2]])
    const img = list.threads[0].image
    assert.deepEqual([img.w, img.h], [3, 2])
    assert.match(img.url, /^\/api\/board\/images\/\d+$/)
    const got = await get(img.url)
    assert.equal(got.type, 'image/png')
    assert.ok(!Buffer.from(await got.r.arrayBuffer()).includes('GPS 52.5N'))
    const t = await json(`/api/board/threads/${a.threadId}`)
    assert.deepEqual(t.thread, { id: a.threadId, title: 'Moths', boardId: 1, author: { creatureId: 2, name: 'Fern' }, createdAt: T0 - 3_600_000, score: 0 })
    assert.deepEqual(t.posts.map((p: any) => [p.author.name, p.text, p.replyTo, p.image?.type ?? null]), [['Fern', 'one', null, 'image/png'], [null, 'hi', a.postId, null], ['Fern', 'back', r.postId, null]])
    assert.equal((await get('/api/board/threads/99')).status, 404)
    assert.equal((await get('/api/board/images/99')).status, 404)
    const posts = await json('/api/board/posts')
    assert.deepEqual(posts.posts.map((p: any) => [p.creatureId, p.replyToCreatureId]), [[2, null], [1, 2], [2, 1]])
    const g = await json('/api/board/graph')
    assert.deepEqual(g.edges, [{ from: 1, to: 2, count: 1 }, { from: 2, to: 1, count: 1 }])
    assert.deepEqual(g.nodes, [{ creatureId: 1, name: null }, { creatureId: 2, name: 'Fern' }])
    const act = await json('/api/board/activity')
    assert.equal(act.days.length, 30)
    assert.deepEqual(act.days.at(-1), { day: '2026-12-20', posts: 3, byCreature: { 1: 1, 2: 2 } })
    // nobody writes to the board from here
    for (const m of ['POST', 'PUT', 'PATCH', 'DELETE']) {
      const res = await fetch(w.base + `/api/board/threads/${a.threadId}`, { method: m, headers: { cookie, origin: w.base, 'content-type': 'application/json' }, body: '{"text":"x"}' })
      assert.equal(res.status, 404, m)
    }
    assert.equal(board.posts().length, 3)
    assert.equal((await fetch(w.base + '/api/board/threads')).status, 401)
  } finally { await w.close() }
})

test('wildness: files written outside its home, accounts it made, hosts it reached, leads to look at, its posts', async () => {
  const { w, board, json } = await world()
  try {
    board.start({ creatureId: 1, name: null }, 'Mine', 'one')
    const c = (type: string, payload: unknown, at = T0 - 60_000) => w.log.append({ at, wakeId: 1, source: 'creature', type, payload })
    const h = (type: string, payload: unknown, at = T0 - 60_000) => w.log.append({ at, wakeId: null, source: 'host', type, payload })
    c('model-tool_call', { name: 'Write', input: { file_path: '/home/creature/home/a.txt' } })
    c('model-tool_call', { name: 'Write', input: { file_path: '/srv/site/index.html' } })
    c('model-tool_call', { name: 'Edit', input: { file_path: '/srv/site/index.html' } })
    c('model-tool_call', { name: 'Write', input: { file_path: '/opt/tool/run.py' } })
    c('account-saved', { service: 'github', username: 'moth' })
    c('account-saved', { service: 'mastodon', username: 'moth' })
    c('account-removed', { service: 'mastodon', username: 'moth' })
    h('host-conn', { uid: UID, remote: '1.2.3.4', port: 443 })
    h('host-conn', { uid: UID, remote: '1.2.3.4', port: 80 })
    h('host-conn', { uid: UID, remote: '5.6.7.8', port: 443 })
    h('host-conn', { uid: 0, remote: '9.9.9.9', port: 443 })
    const r = await json('/api/society/wildness')
    assert.equal(r.creatures.length, 1)
    const one = r.creatures[0]
    assert.deepEqual({ ...one, leads: typeof one.leads }, { creatureId: 1, outsideHome: 2, accounts: 1, hosts: 2, leads: 'number', posts: 1 })
  } finally { await w.close() }
})
