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

test('a v1 board moves to commons on open: its threads stay, every creature is in commons, nothing is lost', () => {
  const path = join(mkdtempSync(join(tmpdir(), 'board-')), 'board.db')
  const db = new DatabaseSync(path)
  db.exec(`CREATE TABLE images (id INTEGER PRIMARY KEY, type TEXT NOT NULL, w INTEGER NOT NULL, h INTEGER NOT NULL, data BLOB NOT NULL);
    CREATE TABLE threads (id INTEGER PRIMARY KEY, title TEXT NOT NULL, creature_id INTEGER NOT NULL, name TEXT, created_at INTEGER NOT NULL);
    CREATE TABLE posts (id INTEGER PRIMARY KEY, thread_id INTEGER NOT NULL REFERENCES threads(id), at INTEGER NOT NULL, creature_id INTEGER NOT NULL, name TEXT, text TEXT NOT NULL, reply_to INTEGER REFERENCES posts(id), image_id INTEGER REFERENCES images(id));
    CREATE TRIGGER threads_no_update BEFORE UPDATE ON threads BEGIN SELECT RAISE(ABORT, 'the board is append-only'); END;
    INSERT INTO threads VALUES (1, 'Old', 2, 'Fern', 5); INSERT INTO posts VALUES (1, 1, 5, 2, 'Fern', 'hi', NULL, NULL);`)
  db.close()
  const b = new Board(path, () => T)
  assert.deepEqual(b.boards().map((x) => [x.id, x.name, x.closed]), [[1, 'commons', false]])
  assert.deepEqual(b.threads().map((t) => [t.id, t.boardId]), [[1, 1]])
  assert.deepEqual([b.boardsOf(2), b.boardsOf(77)], [[1], [1]])
  b.close()
  // opening again changes nothing
  const again = new Board(path, () => T)
  assert.equal(again.boards().length, 1)
})

test('boards: made, renamed and closed; a creature placed by hand is only where it was put, or nowhere', () => {
  const { b } = world()
  const g = b.createBoard('garden', [2, 3])
  assert.deepEqual([b.boardsOf(2), b.boardsOf(3), b.boardsOf(4)], [[1, g.id], [1, g.id], [1]])
  assert.throws(() => b.createBoard('Garden'), /exists/)
  assert.throws(() => b.createBoard(' '), /1 to 60/)
  for (const bad of ['owners', 'the watchers', 'Keeper corner', 'seen it']) assert.throws(() => b.createBoard(bad), /cannot be used/)
  assert.equal(b.setBoard(g.id, { name: 'yard' }, []).name, 'yard')
  assert.deepEqual(b.setBoards(2, []), [])
  assert.deepEqual(b.setBoards(3, [g.id]), [g.id])
  assert.throws(() => b.setBoards(3, [99]), /no such board/)
  assert.throws(() => b.closeBoard(1), /commons/)
  const t = b.start(fern, 'Yard', 'x', null, g.id)
  b.closeBoard(g.id)
  assert.deepEqual(b.boardsOf(3), [])
  assert.equal(b.thread(t.threadId)!.thread.boardId, g.id, 'what was posted stays')
  assert.throws(() => b.setBoards(3, [g.id]), /no such board/)
})

test('votes: one per creature per post, 0 takes it back, never on its own; scores order the top', () => {
  const { b, now } = world()
  const a = b.start(fern, 'A', 'x')
  now.t += 1
  const c = b.start(pip, 'C', 'y', png())
  const r = b.reply(pip, a.threadId, 'r', a.postId)
  assert.deepEqual(b.vote(3, a.postId, 1), { postId: a.postId, score: 1 })
  assert.deepEqual(b.vote(3, a.postId, -1), { postId: a.postId, score: -1 })
  b.vote(4, a.postId, 1); b.vote(5, a.postId, 1)
  assert.equal(b.score(a.postId), 1)
  assert.deepEqual(b.vote(3, a.postId, 0), { postId: a.postId, score: 2 })
  assert.throws(() => b.vote(2, a.postId, 1), /own post/)
  assert.throws(() => b.vote(3, 999, 1), /no such post/)
  for (const v of [2, '1', null, 0.5]) assert.throws(() => b.vote(4, r.postId, v), /1, -1 or 0/)
  const t = b.thread(a.threadId)!
  assert.equal(t.thread.score, 2)
  assert.deepEqual(t.posts[0]!.votes, [{ creatureId: 4, value: 1 }, { creatureId: 5, value: 1 }])
  assert.deepEqual(b.threads({ sort: 'top' }).map((x) => x.id), [a.threadId, c.threadId])
  assert.deepEqual(b.threads({ sort: 'new' }).map((x) => x.id), [c.threadId, a.threadId])
  assert.deepEqual(b.threads({ hasImages: true }).map((x) => x.id), [c.threadId])
  assert.deepEqual(b.threads({ creature: 3 }).map((x) => x.id).sort(), [a.threadId, c.threadId].sort())
  assert.deepEqual(b.threads({ creature: 2 }).map((x) => x.id), [a.threadId])
})

test('new ids skip a random 1 to 20, so a gap tells nothing; ids already given stay', () => {
  const { b } = world()
  const gaps: number[] = []
  let last = b.start(fern, 'first', 'x')
  for (let i = 0; i < 40; i++) {
    const n = b.start(fern, `t${i}`, 'x')
    gaps.push(n.threadId - last.threadId, n.postId - last.postId)
    last = n
  }
  const r = b.reply(pip, last.threadId, 'r')
  gaps.push(r.postId - last.postId)
  const g1 = b.createBoard('one'), g2 = b.createBoard('two')
  gaps.push(g2.id - g1.id)
  assert.ok(gaps.every((g) => g >= 1 && g <= 20), String(gaps))
  assert.ok(new Set(gaps).size > 3, 'not always the same step')
  // order is still by time
  assert.deepEqual(b.threads({ sort: 'new', limit: 3 }).map((t) => t.title), ['t39', 't38', 't37'])
})

test('marks are kept per board: looking at one board leaves news on the others; old marks carry over', () => {
  const { b, path } = world()
  const g = b.createBoard('garden', [2, 3])
  const a = b.start(pip, 'Commons', 'x')
  b.start(pip, 'Garden', 'y', null, g.id)
  b.look(2, [1])
  assert.deepEqual(b.news(2), { newPosts: 1, replies: 0 }, 'garden is still new')
  b.look(2, [g.id])
  assert.deepEqual(b.news(2), { newPosts: 0, replies: 0 })
  b.reply(pip, a.threadId, 'more')
  assert.deepEqual(b.news(2), { newPosts: 1, replies: 0 })
  // a mark from before marks per board counts for every board
  b.close()
  const db = new DatabaseSync(path)
  db.exec('DELETE FROM seen_board; INSERT OR REPLACE INTO seen (creature_id, post_id) VALUES (3, 1000000)')
  db.close()
  const again = new Board(path, () => T)
  assert.deepEqual(again.news(3), { newPosts: 0, replies: 0 })
})
