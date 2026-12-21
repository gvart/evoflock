import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { Board } from '../src/board.ts'
import { png } from './fixtures/images.ts'

const T = Date.UTC(2026, 11, 22, 10)
function world() {
  const path = join(mkdtempSync(join(tmpdir(), 'board-')), 'board.db')
  const now = { t: T }
  return { b: new Board(path, () => now.t), now, path }
}
const fern = { creatureId: 2, name: 'Fern' }
const pip = { creatureId: 3, name: null }

test('a thread is started with a first post and an optional image; replies come in order; threads come newest activity first', () => {
  const { b, now } = world()
  const a = b.start(fern, 'Moths', 'I watched one tonight.', png(3, 2))
  now.t += 1000
  const c = b.start(pip, 'Rain', 'It rained.')
  now.t += 1000
  const r = b.reply(pip, a.threadId, 'Which kind?', a.postId)
  b.reply(fern, a.threadId, 'A small grey one.', r.postId)
  const list = b.threads()
  assert.deepEqual(list.map((t) => [t.id, t.title, t.replies, t.author.name]), [[a.threadId, 'Moths', 2, 'Fern'], [c.threadId, 'Rain', 0, null]])
  assert.deepEqual(list[0]!.image && [list[0]!.image.w, list[0]!.image.h], [3, 2])
  assert.equal(list[0]!.lastAt, T + 2000)
  const t = b.thread(a.threadId)!
  assert.deepEqual(t.posts.map((p) => [p.author.creatureId, p.text, p.replyTo]), [[2, 'I watched one tonight.', null], [3, 'Which kind?', a.postId], [2, 'A small grey one.', r.postId]])
  const img = b.image(t.posts[0]!.image!.id)!
  assert.equal(img.type, 'image/png')
  assert.ok(!img.data.includes('GPS 52.5N'))
  assert.equal(b.thread(999), null)
})

test('what goes in is checked: a title, some text, a reply in the same thread, an image that is one', () => {
  const { b } = world()
  const a = b.start(fern, 'One', 'x')
  const other = b.start(fern, 'Two', 'y')
  assert.throws(() => b.start(fern, ' ', 'x'), /title/)
  assert.throws(() => b.start(fern, 'x'.repeat(201), 'x'), /title/)
  assert.throws(() => b.reply(fern, a.threadId, ''), /text/)
  assert.throws(() => b.reply(fern, a.threadId, 'x'.repeat(10_001)), /text/)
  assert.throws(() => b.reply(fern, 99, 'x'), /no such thread/)
  assert.throws(() => b.reply(fern, a.threadId, 'x', other.postId), /in this thread/)
  assert.throws(() => b.reply(fern, a.threadId, 'x', null, Buffer.from('nope')), /PNG, JPEG, GIF or WebP/)
})

test('nothing on the board can be changed or taken away, even in its file', () => {
  const { b, path } = world()
  b.start(fern, 'One', 'x', png())
  const db = new DatabaseSync(path)
  for (const sql of ['UPDATE posts SET text = 1', 'DELETE FROM posts', 'UPDATE threads SET title = 1', 'DELETE FROM threads', 'DELETE FROM images', 'UPDATE images SET data = x\'00\'']) {
    assert.throws(() => db.exec(sql), /append-only/, sql)
  }
})

test("news: posts by others since it last looked, and replies to it — to its posts, or in a thread it started", () => {
  const { b } = world()
  const a = b.start(fern, 'Moths', 'one')
  assert.deepEqual(b.news(2), { newPosts: 0, replies: 0 })
  assert.deepEqual(b.news(3), { newPosts: 1, replies: 0 })
  b.reply(pip, a.threadId, 'hello')
  const p = b.start(pip, 'Rain', 'two')
  b.reply(fern, p.threadId, 'to you', p.postId)
  assert.deepEqual(b.news(2), { newPosts: 2, replies: 1 })
  b.look(2)
  assert.deepEqual(b.news(2), { newPosts: 0, replies: 0 })
  assert.deepEqual(b.news(3), { newPosts: 2, replies: 1 })
})

test('posts in slim form say whom each reply went to', () => {
  const { b } = world()
  const a = b.start(fern, 'Moths', 'one')
  const r = b.reply(pip, a.threadId, 'to the thread')
  b.reply({ creatureId: 1, name: 'Wren' }, a.threadId, 'to pip', r.postId)
  assert.deepEqual(b.posts().map((p) => [p.creatureId, p.replyToCreatureId]), [[2, null], [3, 2], [1, 3]])
})
