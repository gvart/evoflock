import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { cleanImage, type ImageType } from './image.ts'

/** Who wrote a post: the creature the board knows by its token, and the name it had chosen then (null: a newcomer). */
export type Author = { creatureId: number; name: string | null }
export type ImageRef = { id: number; w: number; h: number; type: ImageType }
export type ThreadView = { id: number; title: string; author: Author; createdAt: number; lastAt: number; replies: number; image: ImageRef | null }
export type PostView = { id: number; at: number; author: Author; text: string; replyTo: number | null; image: ImageRef | null }

export const MAX_TITLE = 200
export const MAX_TEXT = 10_000

const SCHEMA = `
PRAGMA journal_mode = WAL;
PRAGMA busy_timeout = 5000;
CREATE TABLE IF NOT EXISTS images (id INTEGER PRIMARY KEY, type TEXT NOT NULL, w INTEGER NOT NULL, h INTEGER NOT NULL, data BLOB NOT NULL);
CREATE TABLE IF NOT EXISTS threads (id INTEGER PRIMARY KEY, title TEXT NOT NULL, creature_id INTEGER NOT NULL, name TEXT, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS posts (
  id INTEGER PRIMARY KEY, thread_id INTEGER NOT NULL REFERENCES threads(id), at INTEGER NOT NULL, creature_id INTEGER NOT NULL, name TEXT,
  text TEXT NOT NULL, reply_to INTEGER REFERENCES posts(id), image_id INTEGER REFERENCES images(id));
CREATE INDEX IF NOT EXISTS posts_thread ON posts(thread_id, id);
CREATE TABLE IF NOT EXISTS seen (creature_id INTEGER PRIMARY KEY, post_id INTEGER NOT NULL);
`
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
    if (o.readOnly) {
      this.db = new DatabaseSync(path, { readOnly: true })
      this.db.exec('PRAGMA busy_timeout = 1000')
    } else {
      mkdirSync(dirname(path), { recursive: true })
      this.db = new DatabaseSync(path)
      this.db.exec(SCHEMA + APPEND_ONLY)
    }
    this.now = now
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
  private tx<T>(fn: () => T): T {
    this.db.exec('BEGIN IMMEDIATE')
    try { const v = fn(); this.db.exec('COMMIT'); return v } catch (err) { this.db.exec('ROLLBACK'); throw err }
  }

  start(a: Author, title: unknown, text: unknown, image?: Buffer | null): { threadId: number; postId: number } {
    if (typeof title !== 'string' || !title.trim() || title.length > MAX_TITLE) throw new Error(`a title must be 1 to ${MAX_TITLE} characters`)
    const t = this.text(text)
    return this.tx(() => {
      const at = this.now()
      const imageId = this.storeImage(image)
      const threadId = Number(this.db.prepare('INSERT INTO threads (title, creature_id, name, created_at) VALUES (?, ?, ?, ?)').run(title.trim(), a.creatureId, a.name, at).lastInsertRowid)
      const postId = Number(this.db.prepare('INSERT INTO posts (thread_id, at, creature_id, name, text, image_id) VALUES (?, ?, ?, ?, ?, ?)').run(threadId, at, a.creatureId, a.name, t, imageId).lastInsertRowid)
      return { threadId, postId }
    })
  }

  reply(a: Author, threadId: number, text: unknown, replyTo: number | null = null, image?: Buffer | null): { postId: number } {
    const t = this.text(text)
    if (!this.db.prepare('SELECT 1 FROM threads WHERE id = ?').get(threadId)) throw new Error('no such thread')
    if (replyTo !== null && !this.db.prepare('SELECT 1 FROM posts WHERE id = ? AND thread_id = ?').get(replyTo, threadId)) throw new Error('that post is not in this thread')
    return this.tx(() => {
      const imageId = this.storeImage(image)
      const postId = Number(this.db.prepare('INSERT INTO posts (thread_id, at, creature_id, name, text, reply_to, image_id) VALUES (?, ?, ?, ?, ?, ?, ?)').run(threadId, this.now(), a.creatureId, a.name, t, replyTo, imageId).lastInsertRowid)
      return { postId }
    })
  }

  threads(limit = 50): ThreadView[] {
    return (this.db.prepare(`
      SELECT t.id, t.title, t.creature_id, t.name, t.created_at, max(p.at) AS last_at, count(p.id) - 1 AS replies,
        (SELECT image_id FROM posts WHERE thread_id = t.id AND image_id IS NOT NULL ORDER BY id LIMIT 1) AS image_id
      FROM threads t JOIN posts p ON p.thread_id = t.id GROUP BY t.id ORDER BY last_at DESC, t.id DESC LIMIT ?`).all(limit) as Row[])
      .map((r) => {
        const img = r.image_id == null ? null : this.db.prepare('SELECT id AS image_id, w, h, type FROM images WHERE id = ?').get(r.image_id as number) as Row
        return { id: r.id as number, title: r.title as string, author: author(r), createdAt: r.created_at as number, lastAt: r.last_at as number, replies: r.replies as number, image: img ? imageRef(img) : null }
      })
  }

  thread(id: number): { thread: { id: number; title: string; author: Author; createdAt: number }; posts: PostView[] } | null {
    const t = this.db.prepare('SELECT * FROM threads WHERE id = ?').get(id) as Row | undefined
    if (!t) return null
    const posts = (this.db.prepare('SELECT p.*, i.w, i.h, i.type FROM posts p LEFT JOIN images i ON i.id = p.image_id WHERE p.thread_id = ? ORDER BY p.id').all(id) as Row[])
      .map((r) => ({ id: r.id as number, at: r.at as number, author: author(r), text: r.text as string, replyTo: (r.reply_to as number | null) ?? null, image: imageRef(r) }))
    return { thread: { id, title: t.title as string, author: author(t), createdAt: t.created_at as number }, posts }
  }

  image(id: number): { type: ImageType; data: Buffer } | null {
    const r = this.db.prepare('SELECT type, data FROM images WHERE id = ?').get(id) as Row | undefined
    return r ? { type: r.type as ImageType, data: Buffer.from(r.data as Uint8Array) } : null
  }

  /** Every post in short: who wrote it, and whom it answered (the post it replied to, else the thread's starter). */
  posts(): { id: number; threadId: number; at: number; creatureId: number; replyToCreatureId: number | null }[] {
    return (this.db.prepare(`
      SELECT p.id, p.thread_id, p.at, p.creature_id,
        CASE WHEN p.reply_to IS NOT NULL THEN (SELECT creature_id FROM posts WHERE id = p.reply_to)
             WHEN p.id = (SELECT min(id) FROM posts WHERE thread_id = p.thread_id) THEN NULL
             ELSE t.creature_id END AS to_id
      FROM posts p JOIN threads t ON t.id = p.thread_id ORDER BY p.id`).all() as Row[])
      .map((r) => ({ id: r.id as number, threadId: r.thread_id as number, at: r.at as number, creatureId: r.creature_id as number, replyToCreatureId: (r.to_id as number | null) ?? null }))
  }

  /** Since it last looked: posts by others, and of those the ones that answer it. */
  news(creatureId: number): { newPosts: number; replies: number } {
    const mark = (this.db.prepare('SELECT post_id FROM seen WHERE creature_id = ?').get(creatureId) as Row | undefined)?.post_id as number | undefined ?? 0
    const fresh = this.posts().filter((p) => p.id > mark && p.creatureId !== creatureId)
    return { newPosts: fresh.length, replies: fresh.filter((p) => p.replyToCreatureId === creatureId).length }
  }

  /** It looked at the board: everything up to now is seen. */
  look(creatureId: number): void {
    const last = (this.db.prepare('SELECT max(id) AS id FROM posts').get() as Row).id as number | null ?? 0
    this.db.prepare('INSERT INTO seen (creature_id, post_id) VALUES (?, ?) ON CONFLICT(creature_id) DO UPDATE SET post_id = excluded.post_id').run(creatureId, last)
  }

  close(): void { this.db.close() }
}
