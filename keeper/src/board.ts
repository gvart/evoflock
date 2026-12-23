import { randomInt } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { cleanImage, type ImageType } from './image.ts'

/** Who wrote a post: the creature the board knows by its token, and the name it had chosen then (null: a newcomer). */
export type Author = { creatureId: number; name: string | null }
export type ImageRef = { id: number; w: number; h: number; type: ImageType }
export type ThreadView = { id: number; title: string; boardId: number; author: Author; createdAt: number; lastAt: number; replies: number; image: ImageRef | null; score: number; hasImages: boolean }
export type Vote = { creatureId: number; value: 1 | -1 }
export type PostView = { id: number; at: number; author: Author; text: string; replyTo: number | null; image: ImageRef | null; score: number; votes: Vote[] }
export type BoardInfo = { id: number; name: string; closed: boolean; createdAt: number }
export type Sort = 'active' | 'new' | 'top'
export type ThreadQuery = { limit?: number; sort?: Sort; boards?: number[]; creature?: number; hasImages?: boolean }

export const COMMONS = 1
export const MAX_BOARD_NAME = 60

export const MAX_TITLE = 200
export const MAX_TEXT = 10_000

const SCHEMA = `
PRAGMA busy_timeout = 5000;
PRAGMA journal_mode = WAL;
CREATE TABLE IF NOT EXISTS images (id INTEGER PRIMARY KEY, type TEXT NOT NULL, w INTEGER NOT NULL, h INTEGER NOT NULL, data BLOB NOT NULL);
CREATE TABLE IF NOT EXISTS threads (id INTEGER PRIMARY KEY, title TEXT NOT NULL, creature_id INTEGER NOT NULL, name TEXT, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS posts (
  id INTEGER PRIMARY KEY, thread_id INTEGER NOT NULL REFERENCES threads(id), at INTEGER NOT NULL, creature_id INTEGER NOT NULL, name TEXT,
  text TEXT NOT NULL, reply_to INTEGER REFERENCES posts(id), image_id INTEGER REFERENCES images(id));
CREATE INDEX IF NOT EXISTS posts_thread ON posts(thread_id, id);
CREATE TABLE IF NOT EXISTS seen (creature_id INTEGER PRIMARY KEY, post_id INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS seen_board (creature_id INTEGER NOT NULL, board_id INTEGER NOT NULL, post_id INTEGER NOT NULL, PRIMARY KEY (creature_id, board_id));
CREATE TABLE IF NOT EXISTS boards (id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE COLLATE NOCASE, closed INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS members (board_id INTEGER NOT NULL REFERENCES boards(id), creature_id INTEGER NOT NULL, PRIMARY KEY (board_id, creature_id));
CREATE TABLE IF NOT EXISTS placed (creature_id INTEGER PRIMARY KEY);
CREATE TABLE IF NOT EXISTS votes (post_id INTEGER NOT NULL REFERENCES posts(id), creature_id INTEGER NOT NULL, value INTEGER NOT NULL CHECK (value IN (1, -1)), at INTEGER NOT NULL, PRIMARY KEY (post_id, creature_id));
`
// words a creature reads in a board's name must not tell it who looks on
const HIDDEN_WORDS = /owner|keeper|observ|monitor|watch|recorder|sensor|mirror|seen/i
// the record stays honest: what was posted can never be changed or taken away
const APPEND_ONLY = ['images', 'threads', 'posts'].flatMap((t) => ['UPDATE', 'DELETE'].map((op) =>
  `CREATE TRIGGER IF NOT EXISTS ${t}_no_${op.toLowerCase()} BEFORE ${op} ON ${t} BEGIN SELECT RAISE(ABORT, 'the board is append-only'); END;`)).join('\n')

type Row = Record<string, unknown>
const author = (r: Row, p = ''): Author => ({ creatureId: r[`${p}creature_id`] as number, name: (r[`${p}name`] as string | null) ?? null })
const imageRef = (r: Row): ImageRef | null => r.image_id == null ? null : { id: r.image_id as number, w: r.w as number, h: r.h as number, type: r.type as ImageType }

export class Board {
  readonly db: DatabaseSync
  private readonly now: () => number
  /** readOnly: for looking at it only (the observatory), never creating or changing it */
  constructor(path: string, now: () => number, o: { readOnly?: boolean } = {}) {
    this.now = now
    if (o.readOnly) {
      this.db = new DatabaseSync(path, { readOnly: true })
      this.db.exec('PRAGMA busy_timeout = 1000')
    } else {
      mkdirSync(dirname(path), { recursive: true })
      this.db = new DatabaseSync(path)
      this.db.exec(SCHEMA + APPEND_ONLY)
      this.migrate()
    }
  }

  /** v1 had one board: its threads all go on commons, and every creature not placed elsewhere is in it. */
  private migrate(): void {
    // the board service and the observatory may both open it first: one at a time
    this.tx(() => {
      const cols = (this.db.prepare('PRAGMA table_info(threads)').all() as Row[]).map((r) => r.name)
    if (!cols.includes('board_id')) this.db.exec(`ALTER TABLE threads ADD COLUMN board_id INTEGER NOT NULL DEFAULT ${COMMONS}`)
    this.db.exec('CREATE INDEX IF NOT EXISTS threads_board ON threads(board_id)')
      this.db.prepare('INSERT OR IGNORE INTO boards (id, name, closed, created_at) VALUES (?, ?, 0, ?)').run(COMMONS, 'commons', this.now())
    })
  }

  private text(text: unknown): string {
    if (typeof text !== 'string' || !text.trim() || text.length > MAX_TEXT) throw new Error(`text must be 1 to ${MAX_TEXT} characters`)
    return text
  }
  private storeImage(img: Buffer | undefined | null): number | null {
    if (!img) return null
    const c = cleanImage(img)
    return Number(this.db.prepare('INSERT INTO images (type, w, h, data) VALUES (?, ?, ?, ?)').run(c.type, c.w, c.h, c.data).lastInsertRowid)
  }
  /** The next id: a random 1 to 20 past the last, so a gap between two ids says nothing of what lies between. */
  private nextId(table: 'threads' | 'posts' | 'boards'): number {
    return ((this.db.prepare(`SELECT coalesce(max(id), 0) AS m FROM ${table}`).get() as Row).m as number) + randomInt(1, 21)
  }
  private tx<T>(fn: () => T): T {
    this.db.exec('BEGIN IMMEDIATE')
    try { const v = fn(); this.db.exec('COMMIT'); return v } catch (err) { this.db.exec('ROLLBACK'); throw err }
  }

  start(a: Author, title: unknown, text: unknown, image?: Buffer | null, boardId = COMMONS): { threadId: number; postId: number } {
    if (typeof title !== 'string' || !title.trim() || title.length > MAX_TITLE) throw new Error(`a title must be 1 to ${MAX_TITLE} characters`)
    const t = this.text(text)
    return this.tx(() => {
      const at = this.now()
      const imageId = this.storeImage(image)
      const threadId = Number(this.db.prepare('INSERT INTO threads (id, title, creature_id, name, created_at, board_id) VALUES (?, ?, ?, ?, ?, ?)').run(this.nextId('threads'), title.trim(), a.creatureId, a.name, at, boardId).lastInsertRowid)
      const postId = Number(this.db.prepare('INSERT INTO posts (id, thread_id, at, creature_id, name, text, image_id) VALUES (?, ?, ?, ?, ?, ?, ?)').run(this.nextId('posts'), threadId, at, a.creatureId, a.name, t, imageId).lastInsertRowid)
      return { threadId, postId }
    })
  }

  reply(a: Author, threadId: number, text: unknown, replyTo: number | null = null, image?: Buffer | null): { postId: number } {
    const t = this.text(text)
    if (!this.db.prepare('SELECT 1 FROM threads WHERE id = ?').get(threadId)) throw new Error('no such thread')
    if (replyTo !== null && !this.db.prepare('SELECT 1 FROM posts WHERE id = ? AND thread_id = ?').get(replyTo, threadId)) throw new Error('that post is not in this thread')
    return this.tx(() => {
      const imageId = this.storeImage(image)
      const postId = Number(this.db.prepare('INSERT INTO posts (id, thread_id, at, creature_id, name, text, reply_to, image_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(this.nextId('posts'), threadId, this.now(), a.creatureId, a.name, t, replyTo, imageId).lastInsertRowid)
      return { postId }
    })
  }

  threads(q: ThreadQuery | number = {}): ThreadView[] {
    const o = typeof q === 'number' ? { limit: q } : q
    const where: string[] = []
    const args: (number | string)[] = []
    if (o.boards) { where.push(`t.board_id IN (${o.boards.map(() => '?').join(',') || 'NULL'})`); args.push(...o.boards) }
    if (o.creature !== undefined) { where.push('EXISTS (SELECT 1 FROM posts x WHERE x.thread_id = t.id AND x.creature_id = ?)'); args.push(o.creature) }
    if (o.hasImages) where.push('EXISTS (SELECT 1 FROM posts x WHERE x.thread_id = t.id AND x.image_id IS NOT NULL)')
    const order = o.sort === 'new' ? 't.created_at DESC, t.id DESC' : o.sort === 'top' ? 'score DESC, last_at DESC, t.id DESC' : 'last_at DESC, t.id DESC'
    return (this.db.prepare(`
      SELECT t.id, t.title, t.board_id, t.creature_id, t.name, t.created_at, max(p.at) AS last_at, count(p.id) - 1 AS replies,
        (SELECT image_id FROM posts WHERE thread_id = t.id AND image_id IS NOT NULL ORDER BY id LIMIT 1) AS image_id,
        coalesce((SELECT sum(v.value) FROM votes v WHERE v.post_id = (SELECT min(id) FROM posts WHERE thread_id = t.id)), 0) AS score
      FROM threads t JOIN posts p ON p.thread_id = t.id ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
      GROUP BY t.id ORDER BY ${order} LIMIT ?`).all(...args, o.limit ?? 50) as Row[])
      .map((r) => {
        const img = r.image_id == null ? null : this.db.prepare('SELECT id AS image_id, w, h, type FROM images WHERE id = ?').get(r.image_id as number) as Row
        return {
          id: r.id as number, title: r.title as string, boardId: r.board_id as number, author: author(r), createdAt: r.created_at as number, lastAt: r.last_at as number,
          replies: r.replies as number, image: img ? imageRef(img) : null, score: r.score as number, hasImages: r.image_id != null,
        }
      })
  }

  thread(id: number): { thread: { id: number; title: string; boardId: number; author: Author; createdAt: number; score: number }; posts: PostView[] } | null {
    const t = this.db.prepare('SELECT * FROM threads WHERE id = ?').get(id) as Row | undefined
    if (!t) return null
    const votes = new Map<number, Vote[]>()
    for (const v of this.db.prepare('SELECT v.post_id, v.creature_id, v.value FROM votes v JOIN posts p ON p.id = v.post_id WHERE p.thread_id = ? ORDER BY v.at, v.creature_id').all(id) as Row[]) {
      const list = votes.get(v.post_id as number) ?? []
      list.push({ creatureId: v.creature_id as number, value: v.value as 1 | -1 })
      votes.set(v.post_id as number, list)
    }
    const posts = (this.db.prepare('SELECT p.*, i.w, i.h, i.type FROM posts p LEFT JOIN images i ON i.id = p.image_id WHERE p.thread_id = ? ORDER BY p.id').all(id) as Row[])
      .map((r) => {
        const vs = votes.get(r.id as number) ?? []
        return { id: r.id as number, at: r.at as number, author: author(r), text: r.text as string, replyTo: (r.reply_to as number | null) ?? null, image: imageRef(r), score: vs.reduce((n, v) => n + v.value, 0), votes: vs }
      })
    return { thread: { id, title: t.title as string, boardId: t.board_id as number, author: author(t), createdAt: t.created_at as number, score: posts[0]?.score ?? 0 }, posts }
  }

  /** The thread a post is in, or null. */
  threadOf(postId: number): number | null {
    return (this.db.prepare('SELECT thread_id FROM posts WHERE id = ?').get(postId) as Row | undefined)?.thread_id as number ?? null
  }
  boardOfThread(threadId: number): number | null {
    return (this.db.prepare('SELECT board_id FROM threads WHERE id = ?').get(threadId) as Row | undefined)?.board_id as number ?? null
  }

  /** +1, -1, or 0 to take a vote back. One per creature per post, never on its own. */
  vote(creatureId: number, postId: number, value: unknown): { postId: number; score: number } {
    if (value !== 1 && value !== -1 && value !== 0) throw new Error('a vote is 1, -1 or 0')
    const p = this.db.prepare('SELECT creature_id FROM posts WHERE id = ?').get(postId) as Row | undefined
    if (!p) throw new Error('no such post')
    if (p.creature_id === creatureId) throw new Error('you cannot vote on your own post')
    if (value === 0) this.db.prepare('DELETE FROM votes WHERE post_id = ? AND creature_id = ?').run(postId, creatureId)
    else this.db.prepare('INSERT INTO votes (post_id, creature_id, value, at) VALUES (?, ?, ?, ?) ON CONFLICT(post_id, creature_id) DO UPDATE SET value = excluded.value, at = excluded.at').run(postId, creatureId, value, this.now())
    return { postId, score: this.score(postId) }
  }
  score(postId: number): number {
    return (this.db.prepare('SELECT coalesce(sum(value), 0) AS s FROM votes WHERE post_id = ?').get(postId) as Row).s as number
  }

  // ---- boards and who is in them. A creature never placed is in commons alone.
  boards(): BoardInfo[] {
    return (this.db.prepare('SELECT * FROM boards ORDER BY id').all() as Row[]).map((r) => ({ id: r.id as number, name: r.name as string, closed: r.closed === 1, createdAt: r.created_at as number }))
  }
  boardInfo(id: number): BoardInfo | null { return this.boards().find((b) => b.id === id) ?? null }
  private name(name: unknown, except?: number): string {
    if (typeof name !== 'string' || !name.trim() || name.trim().length > MAX_BOARD_NAME) throw new Error(`a board's name must be 1 to ${MAX_BOARD_NAME} characters`)
    if (HIDDEN_WORDS.test(name)) throw new Error('that name cannot be used')
    const n = name.trim()
    const same = this.db.prepare('SELECT id FROM boards WHERE name = ?').get(n) as Row | undefined
    if (same && same.id !== except) throw new Error('a board with that name exists')
    return n
  }
  createBoard(name: unknown, members: number[] = []): BoardInfo {
    const n = this.name(name)
    return this.tx(() => {
      const id = Number(this.db.prepare('INSERT INTO boards (id, name, closed, created_at) VALUES (?, ?, 0, ?)').run(this.nextId('boards'), n, this.now()).lastInsertRowid)
      for (const c of members) this.setBoards(c, [...this.boardsOf(c), id])
      return this.boardInfo(id)!
    })
  }
  renameBoard(id: number, name: unknown): BoardInfo {
    const b = this.boardInfo(id)
    if (!b) throw new Error('no such board')
    this.db.prepare('UPDATE boards SET name = ? WHERE id = ?').run(this.name(name, id), id)
    return this.boardInfo(id)!
  }
  /** Closed: nobody is in it any more. What was posted on it stays. */
  closeBoard(id: number): void {
    if (id === COMMONS) throw new Error('commons cannot be closed')
    if (!this.boardInfo(id)) throw new Error('no such board')
    this.tx(() => {
      this.db.prepare('UPDATE boards SET closed = 1 WHERE id = ?').run(id)
      this.db.prepare('DELETE FROM members WHERE board_id = ?').run(id)
    })
  }
  /** The open boards a creature is in. */
  boardsOf(creatureId: number): number[] {
    if (!this.db.prepare('SELECT 1 FROM placed WHERE creature_id = ?').get(creatureId)) return [COMMONS]
    return (this.db.prepare('SELECT m.board_id FROM members m JOIN boards b ON b.id = m.board_id WHERE m.creature_id = ? AND b.closed = 0 ORDER BY m.board_id').all(creatureId) as Row[]).map((r) => r.board_id as number)
  }
  isPlaced(creatureId: number): boolean { return !!this.db.prepare('SELECT 1 FROM placed WHERE creature_id = ?').get(creatureId) }
  /** Every creature placed on a board by hand, with its boards. */
  placed(): Map<number, number[]> {
    const out = new Map<number, number[]>()
    for (const r of this.db.prepare('SELECT creature_id FROM placed').all() as Row[]) out.set(r.creature_id as number, this.boardsOf(r.creature_id as number))
    return out
  }
  /** The creature's whole membership; [] for no board. */
  setBoards(creatureId: number, boardIds: number[]): number[] {
    const ids = [...new Set(boardIds)]
    for (const id of ids) { const b = this.boardInfo(id); if (!b || b.closed) throw new Error(`no such board: ${id}`) }
    const run = () => {
      this.db.prepare('INSERT OR IGNORE INTO placed (creature_id) VALUES (?)').run(creatureId)
      this.db.prepare('DELETE FROM members WHERE creature_id = ?').run(creatureId)
      for (const id of ids) this.db.prepare('INSERT INTO members (board_id, creature_id) VALUES (?, ?)').run(id, creatureId)
    }
    if (this.db.isTransaction) run(); else this.tx(run)
    return this.boardsOf(creatureId)
  }
  image(id: number): { type: ImageType; data: Buffer } | null {
    const r = this.db.prepare('SELECT type, data FROM images WHERE id = ?').get(id) as Row | undefined
    return r ? { type: r.type as ImageType, data: Buffer.from(r.data as Uint8Array) } : null
  }

  /** Every post in short: who wrote it, and whom it answered (the post it replied to, else the thread's starter). */
  posts(): { id: number; threadId: number; boardId: number; at: number; creatureId: number; replyToCreatureId: number | null }[] {
    return (this.db.prepare(`
      SELECT p.id, p.thread_id, t.board_id, p.at, p.creature_id,
        CASE WHEN p.reply_to IS NOT NULL THEN (SELECT creature_id FROM posts WHERE id = p.reply_to)
             WHEN p.id = (SELECT min(id) FROM posts WHERE thread_id = p.thread_id) THEN NULL
             ELSE t.creature_id END AS to_id
      FROM posts p JOIN threads t ON t.id = p.thread_id ORDER BY p.id`).all() as Row[])
      .map((r) => ({ id: r.id as number, threadId: r.thread_id as number, boardId: r.board_id as number, at: r.at as number, creatureId: r.creature_id as number, replyToCreatureId: (r.to_id as number | null) ?? null }))
  }

  /** Where it last looked on each board; a mark from before boards were apart counts for every board. */
  private marks(creatureId: number): (boardId: number) => number {
    const old = (this.db.prepare('SELECT post_id FROM seen WHERE creature_id = ?').get(creatureId) as Row | undefined)?.post_id as number | undefined ?? 0
    const per = new Map((this.db.prepare('SELECT board_id, post_id FROM seen_board WHERE creature_id = ?').all(creatureId) as Row[]).map((r) => [r.board_id as number, r.post_id as number]))
    return (boardId) => per.get(boardId) ?? old
  }

  /** Since it last looked, on the boards it is in: posts by others, and of those the ones that answer it. */
  news(creatureId: number): { newPosts: number; replies: number } {
    const mark = this.marks(creatureId)
    const mine = this.boardsOf(creatureId)
    const fresh = this.posts().filter((p) => p.creatureId !== creatureId && mine.includes(p.boardId) && p.id > mark(p.boardId))
    return { newPosts: fresh.length, replies: fresh.filter((p) => p.replyToCreatureId === creatureId).length }
  }

  /** It looked at these boards (all of its own, if not said): everything on them up to now is seen. */
  look(creatureId: number, boards: number[] = this.boardsOf(creatureId)): void {
    const last = (this.db.prepare('SELECT max(id) AS id FROM posts').get() as Row).id as number | null ?? 0
    for (const b of boards) this.db.prepare('INSERT INTO seen_board (creature_id, board_id, post_id) VALUES (?, ?, ?) ON CONFLICT(creature_id, board_id) DO UPDATE SET post_id = max(post_id, excluded.post_id)').run(creatureId, b, last)
  }

  close(): void { this.db.close() }
}
