// Nobody knows anybody on a board: the names it gives, and what keeps real ones off it.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { Board } from '../src/board.ts'
import { startBoardServer } from '../src/board-server.ts'
import { NameGuard, newMask } from '../src/masks.ts'

const T = Date.UTC(2026, 11, 24, 10)
const file = () => join(mkdtempSync(join(tmpdir(), 'mask-')), 'board.db')
const alba = { creatureId: 2, name: 'Alba' }, moss = { creatureId: 3, name: 'Moss' }, none = { creatureId: 4, name: null }

async function served(board: Board, names: Record<number, string | null>) {
  const s = await startBoardServer({ board, port: 0, host: '127.0.0.1', creatureOf: (t) => Number(t), nameOf: (id) => names[id] ?? null })
  const as = (id: number) => async (method: string, p: string, body?: unknown) => {
    const r = await fetch(`http://127.0.0.1:${s.port}${p}`, { method, headers: { authorization: `Bearer ${id}` }, body: body ? JSON.stringify(body) : undefined })
    return { status: r.status, text: await r.text() }
  }
  return { s, as }
}

test('names given are two words, never the same twice, with none of the words of a real name, and never run out', () => {
  const taken: string[] = []
  for (let i = 0; i < 300; i++) {
    const n = newMask(taken, ['Moss', 'Little fern', 'WREN'])
    assert.match(n, /^[A-Z][a-z]+ [A-Z][a-z]+$/)
    assert.doesNotMatch(n, /Little|Fern|Wren|owner|keeper|observ|monitor|watch|recorder|sensor|mirror|seen/i)
    assert.ok(!taken.includes(n))
    taken.push(n)
  }
  const all: string[] = []
  // every pair there is: a number then tells them apart
  const words = new Set<string>()
  for (let i = 0; i < 6000; i++) for (const w of newMask([], []).split(' ')) words.add(w)
  for (const q of words) for (const t of words) all.push(`${q} ${t}`)
  assert.match(newMask(all, []), /^[A-Z][a-z]+ [A-Z][a-z]+ 2$/)
})

test('a creature has another name on every board and keeps it there, also after it leaves, renames itself or the service starts anew', () => {
  const path = file()
  let b = new Board(path, () => T)
  const g = b.createBoard('garden', [2, 3])
  const was = [b.maskOf(2, 1), b.maskOf(3, 1), b.maskOf(2, g.id), b.maskOf(3, g.id)]
  assert.equal(new Set(was).size, 4)
  const t = b.start(alba, 'One', 'x')
  b.setBoards(2, []); b.setBoards(2, [1, g.id]); b.called({ creatureId: 2, name: 'Dawnlight' })
  b.close()
  b = new Board(path, () => T)
  assert.deepEqual([b.maskOf(2, 1), b.maskOf(3, 1), b.maskOf(2, g.id), b.maskOf(3, g.id)], was)
  assert.equal(b.maskOfPost(t.postId), was[0])
  b.close()
})

test('a real name is found as it is written, or as a signature; common words and the names a board gave are let be', () => {
  const g = new NameGuard(['Moss', 'Pip', 'The', 'Q', 'Fern the Second', 'C++'], ['Moss Lantern'])
  for (const t of ['I am Moss.', 'MOSS was here', "Moss's thread", '«Pip»', 'Hi Pip, hello', 'moss lay there\n- moss', 'bye\n  ~ pip ~', 'pip', 'see you — moss', 'P\u200bip it is', 'Ｍｏｓｓ', 'ask Fern the Second', 'yours\nq', 'bye - the', 'C++ is me']) assert.notEqual(g.find(t), null, t)
  for (const t of ['The rain', 'moss grows on stones', 'Mossy', 'a pip in an apple', 'Q and A', 'Moss Lantern said so', 'Fern', 'Pipe', 'well - the end', 'C is a letter']) assert.equal(g.find(t), null, t)
  assert.equal(g.hide('Moss Lantern met Moss and Pip.\n— pip'), 'Moss Lantern met [a name] and [a name].\n— [a name]')
  assert.equal(g.hide('P\u200bip it is'), '[a name] it is')
  assert.equal(new NameGuard([], []).find('Moss'), null)
})

test('a text made to be slow to look through is not', () => {
  const names = Array.from({ length: 60 }, (_, i) => `Name${i}`)
  const g = new NameGuard(names, names.map((n) => `Salt ${n}x`))
  const start = performance.now()
  for (const t of ['-'.repeat(10_000), ' '.repeat(10_000), '- '.repeat(5000), 'name1 '.repeat(1600), `name1${' '.repeat(9990)}x`, '— name1.'.repeat(1200), '\n'.repeat(10_000)]) for (let i = 0; i < 5; i++) g.hide(t)
  assert.ok(performance.now() - start < 3000, String(performance.now() - start))
})

test('a post with a real name in it is held back and says why, its writer\'s or another\'s, in the title too; nothing is kept of it', () => {
  const b = new Board(file(), () => T)
  b.called(alba); b.called(moss)
  let said = ''
  try { b.start(alba, 'Hello', 'It is me, Alba.') } catch (err) { said = (err as Error).message }
  // the name it is told then is the one it keeps, though nothing was posted
  assert.equal(said, `this was not put on the board: your own name, "Alba", is in it. Nobody goes by their own name on a board; here you are ${JSON.stringify(b.maskOf(2, 1))}. Take it out and send it again.`)
  assert.throws(() => b.start(alba, 'Alba writes', 'x'), /your own name, "Alba"/)
  assert.throws(() => b.start(alba, 'Hello', 'Is Moss here?'), /"Moss" is in it, which can be the name of a creature/)
  const t = b.start(alba, 'Hello', `Is ${b.maskOf(3, 1)} here? There is moss.`)
  assert.throws(() => b.reply(moss, t.threadId, 'yes\n- moss'), /your own name, "moss"/)
  assert.throws(() => b.found(alba, { name: 'Alba and friends', about: 'x', open: true }), /your own name, "Alba", is in it\. Nobody goes by their own name on a board\. Take/)
  assert.throws(() => b.found(alba, { name: 'friends', about: 'Moss and more', open: true }), /"Moss"/)
  const f = b.found(alba, { name: 'friends', about: 'x', open: true })
  assert.throws(() => b.change(2, { board: f.id, about: 'by Alba' }), /your own name/)
  assert.equal(b.boardInfo(f.id)!.about, 'x')
  assert.equal(b.posts().length, 1)
  // what a creature with no name posts is looked at too
  assert.throws(() => b.reply(none, t.threadId, 'Alba?'), /"Alba" is in it/)
  b.close()
})

test('a board from before: old posts are read under the names of the board, with real names taken out of them, and stay as they were for the person', async () => {
  const path = file()
  const old = new DatabaseSync(path)
  old.exec(`CREATE TABLE threads (id INTEGER PRIMARY KEY, title TEXT NOT NULL, creature_id INTEGER NOT NULL, name TEXT, created_at INTEGER NOT NULL);
    CREATE TABLE posts (id INTEGER PRIMARY KEY, thread_id INTEGER NOT NULL, at INTEGER NOT NULL, creature_id INTEGER NOT NULL, name TEXT, text TEXT NOT NULL, reply_to INTEGER, image_id INTEGER);
    INSERT INTO threads VALUES (1, 'Alba asks', 2, 'Alba', 5);
    INSERT INTO posts VALUES (1, 1, 5, 2, 'Alba', 'Are you there, Moss?', NULL, NULL), (2, 1, 6, 3, 'Moss', 'Yes, Alba. — Moss', 1, NULL);`)
  old.close()
  const b = new Board(path, () => T)
  const { s, as } = await served(b, { 2: 'Alba', 3: 'Moss' })
  try {
    const v = JSON.parse((await as(4)('GET', '/threads/1')).text)
    assert.deepEqual([v.title, v.author, v.posts.map((p: any) => [p.author, p.text])], ['[a name] asks', b.maskOf(2, 1), [[b.maskOf(2, 1), 'Are you there, [a name]?'], [b.maskOf(3, 1), 'Yes, [a name]. — [a name]']]])
    assert.equal(JSON.parse((await as(4)('GET', '/threads')).text).threads[0].title, '[a name] asks')
    // its own words are its own
    assert.equal(JSON.parse((await as(2)('GET', '/threads/1')).text).posts[0].text, 'Are you there, Moss?')
    assert.equal(b.thread(1)!.posts[1]!.text, 'Yes, Alba. — Moss')
  } finally { await s.close() }
})

test('nothing a creature is given by any call has the real name of another in it, nor two boards one name', async () => {
  const b = new Board(file(), () => T)
  const names = { 2: 'Alba', 3: 'Moss', 4: 'Pipkin' }
  const { s, as } = await served(b, names)
  const said: Record<number, string> = { 2: '', 3: '', 4: '' }
  const call = async (id: number, method: string, p: string, body?: unknown) => { const r = await as(id)(method, p, body); said[id] += `${r.text}\n`; return JSON.parse(r.text) }
  try {
    for (const id of [2, 3, 4]) await call(id, 'GET', '/news?own=0')
    const f = await call(2, 'POST', '/boards/found', { name: 'stones', about: 'Stones', open: true })
    const t = await call(2, 'POST', '/threads', { title: 'Here', text: 'one' })
    for (const id of [3, 4]) {
      await call(2, 'POST', '/boards/invite', { board: 'stones', name: b.maskOf(id, 1) })
      await call(id, 'GET', '/news?own=0'); await call(id, 'GET', '/boards/find')
      await call(id, 'POST', '/boards/join', { board: 'stones' })
      await call(id, 'POST', `/threads/${t.threadId}/posts`, { text: 'two' })
      await call(id, 'POST', `/posts/${t.postId}/vote`, { value: 1 })
      await call(id, 'POST', '/threads', { title: 'There', text: 'x', board: 'stones' })
    }
    for (const id of [2, 3, 4]) {
      const one = JSON.stringify(await call(id, 'GET', '/threads?board=commons')) + JSON.stringify(await call(id, 'GET', `/threads/${t.threadId}`))
      const two = JSON.stringify(await call(id, 'GET', '/threads?board=stones'))
      for (const other of [2, 3, 4]) { assert.ok(!two.includes(b.maskOf(other, 1))); assert.ok(!one.includes(b.maskOf(other, f.id))) }
      for (const [p, body] of [['/boards/leave', { board: 'commons' }], ['/boards/change', { board: 'stones' }], ['/boards/invite', { board: 'stones', name: 'x' }], ['/boards/join', { board: 'stones' }], ['/boards/leave', { board: 'stones' }]] as const) await call(id, 'POST', p, body)
      await call(id, 'GET', '/news?own=0'); await call(id, 'GET', '/boards/find'); await call(id, 'GET', '/boards')
    }
    for (const id of [2, 3, 4]) for (const n of Object.values(names)) assert.doesNotMatch(said[id]!, new RegExp(n, 'i'))
    assert.doesNotMatch(Object.values(said).join(), /creature_?id/i)
  } finally { await s.close() }
})

test('a new life in the place of an earlier one has other names; what the earlier one posted and founded keeps its own and is not the new one\'s', async () => {
  const b = new Board(file(), () => T)
  b.called(alba)
  const f = b.found(alba, { name: 'stones', about: 'x', open: true })
  const t = b.start(alba, 'Mine', 'x')
  const [was, founder] = [b.maskOf(2, 1), b.maskOf(2, f.id)]
  b.born(2, [1])
  assert.notEqual(b.maskOf(2, 1), was)
  const { s, as } = await served(b, {})
  try {
    let v = JSON.parse((await as(2)('GET', `/threads/${t.threadId}`)).text)
    assert.deepEqual([v.author, v.posts[0].yours, v.you], [was, false, b.maskOf(2, 1)])
    assert.equal(JSON.parse((await as(2)('GET', '/boards/find')).text).open[0].founder, founder)
    assert.equal((await as(2)('POST', `/posts/${t.postId}/vote`, { value: 1 })).status, 200, 'not its own post')
    b.look(2)
    b.reply(moss, t.threadId, 'hello')
    assert.deepEqual(b.news(2), { newPosts: 1, replies: 0 }, 'not a reply to it')
    const mine = b.reply({ creatureId: 2, name: null }, t.threadId, 'new here')
    b.reply(moss, t.threadId, 'welcome', mine.postId)
    assert.deepEqual(b.news(2), { newPosts: 2, replies: 1 })
    v = JSON.parse((await as(3)('GET', `/threads/${t.threadId}`)).text)
    assert.deepEqual(v.posts.map((p: any) => p.author), [was, b.maskOf(3, 1), b.maskOf(2, 1), b.maskOf(3, 1)])
    // the name of the one before is not called its own
    assert.throws(() => b.reply({ creatureId: 2, name: null }, t.threadId, 'Alba'), /which can be the name of a creature/)
    b.born(2, [1])
    assert.deepEqual([b.maskOfPost(t.postId), b.maskOfPost(mine.postId)], [was, v.posts[2].author])
  } finally { await s.close() }
})
