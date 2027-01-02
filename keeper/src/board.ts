import { randomInt } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { cleanImage, type ImageType } from './image.ts'
import { NameGuard, newMask } from './masks.ts'

/** Who wrote a post: the creature the board knows by its token, and the name it had chosen then (null: a newcomer). Only
 *  for the person: a creature is given the name the writer has on that board (see maskOf). */
export type Author = { creatureId: number; name: string | null }
export type ImageRef = { id: number; w: number; h: number; type: ImageType }
export type ThreadView = { id: number; title: string; boardId: number; author: Author; createdAt: number; lastAt: number; replies: number; image: ImageRef | null; score: number; hasImages: boolean }
export type Vote = { creatureId: number; value: 1 | -1 }
export type PostView = { id: number; at: number; author: Author; text: string; replyTo: number | null; image: ImageRef | null; score: number; votes: Vote[] }
/** founder and circle are of a board a creature founded; circle is the person's board it came from. open: whoever is on the
 *  circle may join; for a board of the person, everybody who lives here is on it, and whoever is born later. */
export type BoardInfo = { id: number; name: string; closed: boolean; createdAt: number; about: string | null; founder: Author | null; circle: number | null; open: boolean }
export type Sort = 'active' | 'new' | 'top'
export type ThreadQuery = { limit?: number; sort?: Sort; boards?: number[]; creature?: number; hasImages?: boolean }

export const COMMONS = 1
export const MAX_BOARD_NAME = 60
export const MAX_ABOUT = 500
export const MAX_FOUNDED = 5
export const MAX_INVITES = 20
const DAY = 86_400_000
/** Longer than this, no name in a call is looked at: cleaning and comparing take long. */
const MAX_CALLED = 200
/** Boards that creatures found have ids from here on, random ones; the person's boards count on below. */
const FOUNDED_FROM = 100_000_000, FOUNDED_TO = 900_000_000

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
CREATE TABLE IF NOT EXISTS were_on (board_id INTEGER NOT NULL REFERENCES boards(id), creature_id INTEGER NOT NULL, PRIMARY KEY (board_id, creature_id));
CREATE TABLE IF NOT EXISTS votes (post_id INTEGER NOT NULL REFERENCES posts(id), creature_id INTEGER NOT NULL, value INTEGER NOT NULL CHECK (value IN (1, -1)), at INTEGER NOT NULL, PRIMARY KEY (post_id, creature_id));
CREATE TABLE IF NOT EXISTS names (creature_id INTEGER PRIMARY KEY, name TEXT);
CREATE TABLE IF NOT EXISTS invites (id INTEGER PRIMARY KEY, board_id INTEGER NOT NULL REFERENCES boards(id), creature_id INTEGER NOT NULL, by_id INTEGER NOT NULL, by_name TEXT, at INTEGER NOT NULL, done INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS joins (id INTEGER PRIMARY KEY, board_id INTEGER NOT NULL REFERENCES boards(id), creature_id INTEGER NOT NULL, at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS removed (board_id INTEGER NOT NULL REFERENCES boards(id), creature_id INTEGER NOT NULL, PRIMARY KEY (board_id, creature_id));
CREATE TABLE IF NOT EXISTS masks (id INTEGER PRIMARY KEY, board_id INTEGER NOT NULL REFERENCES boards(id), creature_id INTEGER NOT NULL, name TEXT NOT NULL, until_post INTEGER);
CREATE INDEX IF NOT EXISTS masks_who ON masks(board_id, creature_id);
CREATE TABLE IF NOT EXISTS before_birth (creature_id INTEGER PRIMARY KEY, post_id INTEGER NOT NULL);
`
// words a creature reads in a board's name must not tell it who looks on
// the same for what a board is about, where a word such as "seen" is only a word
const HIDDEN_IN_TEXT = /\bowner|keeper|observer|observator|recorder/i
const HIDDEN_WORDS = /owner|keeper|observ|monitor|watch|recorder|sensor|mirror|seen/i
// the record stays honest: what was posted can never be changed or taken away
const APPEND_ONLY = ['images', 'threads', 'posts'].flatMap((t) => ['UPDATE', 'DELETE'].map((op) =>
  `CREATE TRIGGER IF NOT EXISTS ${t}_no_${op.toLowerCase()} BEFORE ${op} ON ${t} BEGIN SELECT RAISE(ABORT, 'the board is append-only'); END;`)).join('\n')

// a name goes into another creature's wake: on one line, and with nothing in it that cannot be seen or turns the text
// round. What joins or colours an emoji stays.
const BREAKS = /[\p{Cc}\p{Zl}\p{Zp}]/gu
const UNSEEN = /(?!\u200d)[\p{Cf}\u034f\u115f\u1160\u2800\u3164\uffa0]|(?<!\p{Extended_Pictographic}[\ufe0f\p{Emoji_Modifier}]?)\u200d|\u200d(?!\p{Extended_Pictographic})|(?<!\p{Extended_Pictographic})[\ufe00-\ufe0f](?!\u20e3)/gu
const plain = (name: string) => name.replace(BREAKS, ' ').replace(UNSEEN, '')
export const oneLine = (name: string | null) => name === null ? null : [...plain(name.slice(0, MAX_CALLED))].slice(0, MAX_BOARD_NAME).join('').trim() || null
/** Two names are the same when these are. */
const fold = (name: string) => name.normalize('NFKC').toLowerCase()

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
      const has = (this.db.prepare('PRAGMA table_info(boards)').all() as Row[]).map((r) => r.name)
      // the first time: whoever has posted is known by the name on its last post, until it calls
      if (!has.includes('circle')) for (const r of this.db.prepare('SELECT creature_id, name FROM posts WHERE id IN (SELECT max(id) FROM posts GROUP BY creature_id)').all() as Row[]) this.called(author(r))
      for (const c of ['about TEXT', 'founder INTEGER', 'founder_name TEXT', 'circle INTEGER', 'open INTEGER']) if (!has.includes(c.split(' ')[0]!)) this.db.exec(`ALTER TABLE boards ADD COLUMN ${c}`)
      // a service from before own boards may have changed who is where
      this.sweep()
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
    return ((this.db.prepare(`SELECT coalesce(max(id), 0) AS m FROM ${table}${table === 'boards' ? ` WHERE id < ${FOUNDED_FROM}` : ''}`).get() as Row).m as number) + randomInt(1, 21)
  }
  private tx<T>(fn: () => T): T {
    this.db.exec('BEGIN IMMEDIATE')
    try { const v = fn(); this.db.exec('COMMIT'); return v } catch (err) { if (this.db.isTransaction) this.db.exec('ROLLBACK'); throw err }
  }
  /** In the transaction that is open, or in one of its own. */
  private within<T>(fn: () => T): T { return this.db.isTransaction ? fn() : this.tx(fn) }

  // ---- names on a board. Nobody knows anybody there: each creature has another name on every board, made up by the board
  // and kept for good, and no creature is told whose it is.
  /** The name a creature has on a board, given the first time it is asked for. Creature 0 is a founder of an earlier life. */
  maskOf(creatureId: number, boardId: number): string {
    const have = () => (this.db.prepare('SELECT name FROM masks WHERE board_id = ? AND creature_id = ? AND until_post IS NULL').get(boardId, creatureId) as Row | undefined)?.name as string | undefined
    return have() ?? this.within(() => {
      const now = have()
      if (now !== undefined) return now
      const name = newMask((this.db.prepare('SELECT name FROM masks').all() as Row[]).map((r) => r.name as string), this.realNames().map((r) => r.name))
      this.db.prepare('INSERT INTO masks (board_id, creature_id, name) VALUES (?, ?, ?)').run(boardId, creatureId, name)
      return name
    })
  }
  /** The name on the board of whoever wrote a post. An earlier life in the writer's place had another. */
  maskOfPost(postId: number): string {
    const p = this.db.prepare('SELECT p.creature_id, t.board_id FROM posts p JOIN threads t ON t.id = p.thread_id WHERE p.id = ?').get(postId) as Row | undefined
    if (!p) throw new Error('no such post')
    const [creature, board] = [p.creature_id as number, p.board_id as number]
    const old = this.db.prepare('SELECT name FROM masks WHERE board_id = ? AND creature_id = ? AND until_post >= ? ORDER BY until_post, id LIMIT 1').get(board, creature, postId) as Row | undefined
    return old ? old.name as string : this.maskOf(creature, board)
  }
  /** The post a thread began with. */
  firstPost(threadId: number): number { return (this.db.prepare('SELECT min(id) AS id FROM posts WHERE thread_id = ?').get(threadId) as Row).id as number }
  /** The last post from before a creature's life began: those of an earlier one in its place are not its own. */
  private birthMark(creatureId: number): number {
    return (this.db.prepare('SELECT post_id FROM before_birth WHERE creature_id = ?').get(creatureId) as Row | undefined)?.post_id as number | undefined ?? 0
  }
  isOwn(creatureId: number, postId: number): boolean {
    return postId > this.birthMark(creatureId) && (this.db.prepare('SELECT creature_id FROM posts WHERE id = ?').get(postId) as Row | undefined)?.creature_id === creatureId
  }
  /** Every real name the board has heard of: those creatures call with, and those they called with when they posted. */
  private realNames(): { creatureId: number; name: string }[] {
    return (this.db.prepare(`SELECT creature_id, name FROM names WHERE name IS NOT NULL UNION SELECT creature_id, name FROM posts WHERE name IS NOT NULL
      UNION SELECT founder, founder_name FROM boards WHERE founder_name IS NOT NULL`).all() as Row[]).map((r) => ({ creatureId: r.creature_id as number, name: r.name as string }))
  }
  /** The names of this life, not of an earlier one in its place. */
  private ownNames(creatureId: number): string[] {
    return (this.db.prepare('SELECT name FROM names WHERE creature_id = ? AND name IS NOT NULL UNION SELECT name FROM posts WHERE creature_id = ? AND id > ? AND name IS NOT NULL').all(creatureId, creatureId, this.birthMark(creatureId)) as Row[]).map((r) => r.name as string)
  }
  private masksOn(boardId: number | null): string[] {
    return boardId === null ? [] : (this.db.prepare('SELECT name FROM masks WHERE board_id = ?').all(boardId) as Row[]).map((r) => r.name as string)
  }
  /** What others wrote on a board, as a creature may read it. Real names can be in it: in posts from before boards had
   *  names of their own, or when a creature told of its name before it took it. */
  readable(boardId: number): (text: string) => string {
    const guard = new NameGuard(this.realNames().map((r) => r.name), this.masksOn(boardId))
    return (text) => guard.hide(text)
  }
  /** Refuses what has a real name in it, its writer's or another's; boardId null: for a board that is not there yet. */
  private noRealNames(a: Author, boardId: number | null, ...texts: string[]): void {
    const real = this.realNames()
    const masks = this.masksOn(boardId)
    const own = new NameGuard([...(a.name ? [a.name] : []), ...this.ownNames(a.creatureId)], masks)
    const all = new NameGuard(real.map((r) => r.name), masks)
    for (const t of texts) {
      const mine = own.find(t)
      if (mine !== null) throw new Error(`this was not put on the board: your own name, ${JSON.stringify(mine)}, is in it. Nobody goes by their own name on a board${boardId === null ? '' : `; here you are ${JSON.stringify(this.maskOf(a.creatureId, boardId))}`}. Take it out and send it again.`)
      const other = all.find(t)
      if (other !== null) throw new Error(`this was not put on the board: ${JSON.stringify(other)} is in it, which can be the name of a creature. Nobody goes by their own name on a board: call others by the names you read there, or use another word, and send it again.`)
    }
  }

  start(a: Author, title: unknown, text: unknown, image?: Buffer | null, boardId = COMMONS): { threadId: number; postId: number } {
    if (typeof title !== 'string' || !title.trim() || title.length > MAX_TITLE) throw new Error(`a title must be 1 to ${MAX_TITLE} characters`)
    const t = this.text(text)
    // before the rest: a refusal tells it its name there, which must not be undone with the post
    this.maskOf(a.creatureId, boardId)
    return this.tx(() => {
      this.noRealNames(a, boardId, title, t)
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
    const boardId = this.boardOfThread(threadId)!
    this.maskOf(a.creatureId, boardId)
    return this.tx(() => {
      this.noRealNames(a, boardId, t)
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
    if (this.threadOf(postId) === null) throw new Error('no such post')
    if (this.isOwn(creatureId, postId)) throw new Error('you cannot vote on your own post')
    if (value === 0) this.db.prepare('DELETE FROM votes WHERE post_id = ? AND creature_id = ?').run(postId, creatureId)
    else this.db.prepare('INSERT INTO votes (post_id, creature_id, value, at) VALUES (?, ?, ?, ?) ON CONFLICT(post_id, creature_id) DO UPDATE SET value = excluded.value, at = excluded.at').run(postId, creatureId, value, this.now())
    return { postId, score: this.score(postId) }
  }
  score(postId: number): number {
    return (this.db.prepare('SELECT coalesce(sum(value), 0) AS s FROM votes WHERE post_id = ?').get(postId) as Row).s as number
  }

  // ---- boards and who is in them. A creature never placed is in commons alone.
  boards(): BoardInfo[] {
    return (this.db.prepare('SELECT * FROM boards ORDER BY id').all() as Row[]).map((r) => ({ id: r.id as number, name: r.name as string, closed: r.closed === 1, createdAt: r.created_at as number,
      about: (r.about as string | null) ?? null, founder: r.founder == null ? null : { creatureId: r.founder as number, name: (r.founder_name as string | null) ?? null }, circle: (r.circle as number | null) ?? null, open: r.open === 1 }))
  }
  boardInfo(id: number): BoardInfo | null { return this.boards().find((b) => b.id === id) ?? null }
  private name(name: unknown, except?: number): string {
    if (typeof name !== 'string' || !name.trim() || name.trim().length > MAX_BOARD_NAME) throw new Error(`a board's name must be 1 to ${MAX_BOARD_NAME} characters`)
    if (HIDDEN_WORDS.test(name)) throw new Error('that name cannot be used')
    const n = name.trim()
    if (this.boards().some((b) => fold(b.name) === fold(n) && b.id !== except)) throw new Error('a board with that name exists')
    return n
  }
  createBoard(name: unknown, members: number[] = [], more?: { set: { about?: unknown; open?: unknown }; here: { creatureId: number; name: string | null }[] }): BoardInfo {
    const n = this.name(name)
    return this.tx(() => {
      const id = Number(this.db.prepare('INSERT INTO boards (id, name, closed, created_at) VALUES (?, ?, 0, ?)').run(this.nextId('boards'), n, this.now()).lastInsertRowid)
      for (const c of members) this.setBoards(c, [...this.boardsOf(c), id])
      return more ? this.setNow(id, more.set, more.here) : this.boardInfo(id)!
    })
  }
  /** The person changes a board, its own or one that a creature founded; all of it or nothing. `here`: who lives in the house. */
  setBoard(id: number, set: { name?: unknown; about?: unknown; open?: unknown; closed?: unknown }, here: { creatureId: number; name: string | null }[]): BoardInfo {
    return this.tx(() => this.setNow(id, set, here))
  }
  private setNow(id: number, set: { name?: unknown; about?: unknown; open?: unknown; closed?: unknown }, here: { creatureId: number; name: string | null }[]): BoardInfo {
    const b = this.boardInfo(id)
    if (!b) throw new Error('no such board')
    if (['name', 'about', 'open', 'closed'].every((k) => set[k as keyof typeof set] === undefined)) throw new Error('give name, about, open or closed')
    if (set.name !== undefined) this.db.prepare('UPDATE boards SET name = ? WHERE id = ?').run(this.name(set.name, id), id)
    if (set.about !== undefined) this.db.prepare('UPDATE boards SET about = ? WHERE id = ?').run(this.aboutByPerson(set.about, id, here), id)
    if (set.closed !== undefined && typeof set.closed !== 'boolean') throw new Error('closed is true or false')
    if (set.closed === true && !b.closed) this.closeNow(id)
    if (set.closed === false && b.closed) this.reopen(b)
    if (set.open !== undefined) {
      const open = this.open(set.open)
      if (open && this.boardInfo(id)!.closed) throw new Error('that board is closed: open it again first')
      this.db.prepare('UPDATE boards SET open = ? WHERE id = ?').run(open, id)
      if (b.circle !== null) { if (b.open && !open) this.db.prepare('UPDATE invites SET done = 1 WHERE board_id = ?').run(id) }
      else if (open) for (const c of here) if (!this.boardsOf(c.creatureId).includes(id)) this.put(c.creatureId, id)
    }
    return this.boardInfo(id)!
  }
  /** What a board is about, by the person; null for nothing. Creatures read it, so it tells neither of them nor of who looks on. */
  private aboutByPerson(v: unknown, id: number, here: { name: string | null }[]): string | null {
    if (v === null || (typeof v === 'string' && !v.trim())) return null
    const t = this.about(v)
    if (HIDDEN_IN_TEXT.test(t)) throw new Error('creatures read this, and it must not tell them who looks on: use other words')
    const named = new NameGuard([...this.realNames(), ...here].flatMap((r) => (r.name ? [r.name] : [])), this.masksOn(id)).find(t)
    if (named !== null) throw new Error(`${JSON.stringify(named)} is the name of a creature, and nobody goes by their own name on a board: use other words`)
    return t
  }
  /** Those who were on it when it was closed are on it again, unless another lives in their place or they are not on its circle now. */
  private reopen(b: BoardInfo): void {
    if (b.circle !== null && this.boardInfo(b.circle)!.closed) throw new Error('the board it was founded from is closed: open that one first')
    this.db.prepare('UPDATE boards SET closed = 0 WHERE id = ?').run(b.id)
    for (const r of this.db.prepare('SELECT creature_id FROM were_on WHERE board_id = ?').all(b.id) as Row[]) {
      const c = r.creature_id as number
      if (b.circle === null || this.boardsOf(c).includes(b.circle)) this.put(c, b.id)
    }
    this.db.prepare('DELETE FROM were_on WHERE board_id = ?').run(b.id)
  }
  /** The person's boards that everybody is on. */
  forAll(): number[] { return this.boards().filter((b) => b.circle === null && b.open && !b.closed).map((b) => b.id) }
  /** Closed: nobody is in it any more, nor in the boards founded from it. What was posted on them stays, and it can be opened again. */
  closeBoard(id: number): void {
    if (!this.boardInfo(id)) throw new Error('no such board')
    this.tx(() => this.closeNow(id))
  }
  private closeNow(id: number): void {
    if (id === COMMONS) throw new Error('commons cannot be closed')
    this.shut(id)
    this.sweep()
  }
  private shut(id: number): void {
    this.db.prepare('UPDATE boards SET closed = 1 WHERE id = ?').run(id)
    this.db.prepare('INSERT OR IGNORE INTO were_on SELECT board_id, creature_id FROM members WHERE board_id = ?').run(id)
    this.db.prepare('DELETE FROM members WHERE board_id = ?').run(id)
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
  /** The person's boards a creature is on; [] for no board at all. Boards founded by creatures go with their circle:
   *  the ones it is on are kept while it stays there, and naming one here changes nothing (see setMember). */
  setBoards(creatureId: number, boardIds: number[]): number[] {
    const ids = [...new Set(boardIds)]
    for (const id of ids) { const b = this.boardInfo(id); if (!b || b.closed) throw new Error(`no such board: ${id}`) }
    const founded = new Set(this.boards().filter((b) => b.circle !== null).map((b) => b.id))
    const run = () => {
      const kept = this.boardsOf(creatureId).filter((id) => founded.has(id))
      this.db.prepare('INSERT OR IGNORE INTO placed (creature_id) VALUES (?)').run(creatureId)
      this.db.prepare('DELETE FROM members WHERE creature_id = ?').run(creatureId)
      for (const id of [...ids.filter((x) => !founded.has(x)), ...kept]) this.db.prepare('INSERT INTO members (board_id, creature_id) VALUES (?, ?)').run(id, creatureId)
      this.sweep()
    }
    if (this.db.isTransaction) run(); else this.tx(run)
    return this.boardsOf(creatureId)
  }

  // ---- boards founded by creatures. Each belongs to the person's board it came from, its circle: only creatures on
  // that one can find it, join it or be invited. A board one may not know of is answered as one that does not exist.
  /** A board goes when its circle is closed, and whoever is not on the circle is not on it. An invitation goes when its
   *  board does, or when the one invited is not on the circle, or its sender not on the board. */
  private sweep(): void {
    const all = this.boards()
    for (const b of all) {
      if (b.circle === null) continue
      if (!b.closed && all.find((x) => x.id === b.circle)?.closed) this.shut(b.id)
      this.db.prepare('DELETE FROM members WHERE board_id = ? AND creature_id NOT IN (SELECT creature_id FROM members WHERE board_id = ?)').run(b.id, b.circle)
      this.db.prepare('UPDATE invites SET done = 1 WHERE done = 0 AND board_id = ? AND creature_id IN (SELECT creature_id FROM placed) AND creature_id NOT IN (SELECT creature_id FROM members WHERE board_id = ?)').run(b.id, b.circle)
      this.db.prepare('UPDATE invites SET done = 1 WHERE done = 0 AND board_id = ? AND by_id NOT IN (SELECT creature_id FROM members WHERE board_id = ?)').run(b.id, b.id)
    }
  }
  /** The name a creature called with last, kept to keep it off the boards. */
  called(a: Author): void {
    const old = this.db.prepare('SELECT name FROM names WHERE creature_id = ?').get(a.creatureId) as Row | undefined
    const name = oneLine(a.name)
    if (!old || old.name !== name) this.db.prepare('INSERT OR REPLACE INTO names (creature_id, name) VALUES (?, ?)').run(a.creatureId, name)
  }
  /** One of these boards by its id or name, the exact name first. */
  ref(ref: unknown, among: BoardInfo[]): BoardInfo {
    const s = String(ref).trim()
    if (s.length > MAX_CALLED) throw new Error('no such board')
    const b = among.find((x) => String(x.id) === s) ?? among.find((x) => x.name === s) ?? among.find((x) => fold(x.name) === fold(s))
    if (!b) throw new Error('no such board')
    return b
  }
  on(creatureId: number): BoardInfo[] { const ids = this.boardsOf(creatureId); return this.boards().filter((b) => ids.includes(b.id)) }
  private about(v: unknown): string {
    if (typeof v !== 'string' || !v.trim() || v.length > MAX_ABOUT) throw new Error(`what it is about is 1 to ${MAX_ABOUT} characters`)
    return v.trim()
  }
  private open(v: unknown): number {
    if (typeof v !== 'boolean') throw new Error('open is true or false')
    return v ? 1 : 0
  }
  /** On one more board, and on the ones it was on. */
  private put(creatureId: number, boardId: number): void {
    const ids = [...this.boardsOf(creatureId), boardId]
    this.db.prepare('INSERT OR IGNORE INTO placed (creature_id) VALUES (?)').run(creatureId)
    for (const id of ids) this.db.prepare('INSERT OR IGNORE INTO members (board_id, creature_id) VALUES (?, ?)').run(id, creatureId)
  }
  private entered(creatureId: number, boardId: number): void {
    this.put(creatureId, boardId)
    this.db.prepare('INSERT INTO joins (board_id, creature_id, at) VALUES (?, ?, ?)').run(boardId, creatureId, this.now())
    this.db.prepare('UPDATE invites SET done = 1 WHERE board_id = ? AND creature_id = ?').run(boardId, creatureId)
  }
  membersOf(boardId: number): number[] {
    return (this.db.prepare('SELECT creature_id FROM members WHERE board_id = ? ORDER BY creature_id').all(boardId) as Row[]).map((r) => r.creature_id as number)
  }

  found(a: Author, o: { name?: unknown; about?: unknown; open?: unknown; from?: unknown }): BoardInfo {
    return this.tx(() => {
      const mine = this.on(a.creatureId)
      if (!mine.length) throw new Error('no such board')
      // on a founded board it is on its circle too, so one of the person's is always there
      const from = o.from == null ? mine.find((b) => b.circle === null)! : this.ref(o.from, mine)
      const circle = from.circle ?? from.id
      const name = typeof o.name === 'string' ? o.name.trim() : ''
      if (!name || name.length > MAX_BOARD_NAME || plain(name) !== name) throw new Error(`a board's name is 1 to ${MAX_BOARD_NAME} printable characters`)
      // a board is also called by its id
      if (/^\d+$/.test(name)) throw new Error('a board\'s name needs more than digits')
      const about = this.about(o.about), open = this.open(o.open)
      const all = this.boards()
      if (all.filter((b) => !b.closed && b.founder?.creatureId === a.creatureId).length >= MAX_FOUNDED) throw new Error(`you have founded ${MAX_FOUNDED} boards, the most there can be`)
      // wherever it is used: the same words, so they tell of no board. What a creature calls its board is its own.
      if (all.some((b) => fold(b.name) === fold(name))) throw new Error('this name can\'t be used')
      this.noRealNames(a, null, name, about)
      let id: number
      do id = randomInt(FOUNDED_FROM, FOUNDED_TO); while (all.some((b) => b.id === id))
      this.db.prepare('INSERT INTO boards (id, name, closed, created_at, about, founder, founder_name, circle, open) VALUES (?, ?, 0, ?, ?, ?, ?, ?, ?)').run(id, name, this.now(), about, a.creatureId, oneLine(a.name), circle, open)
      this.put(a.creatureId, id)
      this.maskOf(a.creatureId, id)
      return this.boardInfo(id)!
    })
  }
  private invitesTo(creatureId: number): Row[] {
    return this.db.prepare('SELECT * FROM invites WHERE creature_id = ? AND done = 0 ORDER BY id').all(creatureId) as Row[]
  }
  /** The invitations to a board that wait for an answer, for the person. Who sent one may be gone since: that one waits no more. */
  invitations(boardId: number): { creatureId: number; by: number; at: number }[] {
    return this.db.prepare('SELECT creature_id AS creatureId, by_id AS "by", at FROM invites WHERE board_id = ? AND done = 0 AND by_id > 0 ORDER BY id').all(boardId) as { creatureId: number; by: number; at: number }[]
  }
  /** The founded boards a creature could join now: open, its own, or with an invitation (who sent it, if there is one). */
  joinable(creatureId: number): (BoardInfo & { invited: Author | null })[] {
    const mine = this.boardsOf(creatureId)
    const by = new Map(this.invitesTo(creatureId).map((r) => [r.board_id as number, { creatureId: r.by_id as number, name: r.by_name as string | null }]))
    const off = new Set((this.db.prepare('SELECT board_id FROM removed WHERE creature_id = ?').all(creatureId) as Row[]).map((r) => r.board_id as number))
    return this.boards()
      .filter((b) => b.circle !== null && !b.closed && mine.includes(b.circle) && !mine.includes(b.id) && !off.has(b.id) && (b.open || by.has(b.id) || b.founder?.creatureId === creatureId))
      .map((b) => ({ ...b, invited: by.get(b.id) ?? null }))
  }
  join(creatureId: number, board: unknown): BoardInfo {
    return this.tx(() => {
      const mine = this.on(creatureId)
      const b = this.ref(board, [...mine, ...this.joinable(creatureId)])
      if (mine.some((x) => x.id === b.id)) throw new Error('you are on that board already')
      this.entered(creatureId, b.id)
      return this.boardInfo(b.id)!
    })
  }
  leave(creatureId: number, board: unknown): BoardInfo {
    return this.tx(() => {
      const b = this.ref(board, this.on(creatureId))
      if (b.circle === null) throw new Error('only a board that a creature founded can be left')
      this.db.prepare('DELETE FROM members WHERE board_id = ? AND creature_id = ?').run(b.id, creatureId)
      this.sweep()
      return b
    })
  }
  change(creatureId: number, o: { board?: unknown; about?: unknown; open?: unknown }): BoardInfo {
    this.maskOf(creatureId, this.ref(o.board, this.on(creatureId)).id)
    return this.tx(() => {
      const b = this.ref(o.board, this.on(creatureId))
      if (b.founder?.creatureId !== creatureId) throw new Error('only its founder can change that board')
      if (o.about == null && o.open == null) throw new Error('give about or open')
      const about = o.about == null ? b.about : this.about(o.about)
      if (o.about != null) this.noRealNames({ creatureId, name: null }, b.id, about!)
      this.db.prepare('UPDATE boards SET about = ?, open = ? WHERE id = ?').run(about, o.open == null ? Number(b.open) : this.open(o.open), b.id)
      if (b.open && o.open === false) this.db.prepare('UPDATE invites SET done = 1 WHERE board_id = ?').run(b.id)
      return this.boardInfo(b.id)!
    })
  }
  /** Invites a creature of the circle by the name it has on a board both are on. Whether it is on this one already, or
   *  invited, is not said: that would tell of a name there whose it is. */
  invite(a: Author, o: { board?: unknown; name?: unknown }): { board: BoardInfo; name: string } {
    return this.tx(() => {
      const mine = this.on(a.creatureId)
      const b = this.ref(o.board, mine)
      if (b.circle === null) throw new Error('only a board that a creature founded takes invitations')
      if (!b.open && b.founder?.creatureId !== a.creatureId) throw new Error('only its founder can invite to that board')
      const asked = String(o.name ?? '')
      const want = asked.length > MAX_CALLED ? '' : fold(oneLine(asked) ?? '')
      const c = mine.filter((x) => x.id === b.circle || x.circle === b.circle).sort((x, y) => Number(y.id === b.circle) - Number(x.id === b.circle))
        .flatMap((x) => (this.db.prepare('SELECT creature_id, name FROM masks WHERE board_id = ? AND until_post IS NULL AND creature_id NOT IN (0, ?)').all(x.id, a.creatureId) as Row[]).map((r) => ({ id: r.creature_id as number, name: r.name as string, on: x.id })))
        .find((r) => fold(r.name) === want && [r.on, b.circle!].every((id) => this.boardsOf(r.id).includes(id)))
      if (!c) throw new Error('no creature with that name is here')
      const sent = (this.db.prepare('SELECT count(*) AS n FROM invites WHERE by_id = ? AND at > ?').get(a.creatureId, this.now() - DAY) as Row).n as number
      if (sent >= MAX_INVITES) throw new Error(`you have sent ${MAX_INVITES} invitations in the last day, the most there can be`)
      // one the person took off is invited like any other, and never hears of it (see joinable). One that needs none is
      // kept as done: it counts for the day like any other.
      const needless = this.boardsOf(c.id).includes(b.id) || this.invitesTo(c.id).some((r) => r.board_id === b.id)
      this.db.prepare('INSERT INTO invites (board_id, creature_id, by_id, by_name, at, done) VALUES (?, ?, ?, ?, ?, ?)').run(b.id, c.id, a.creatureId, oneLine(a.name), this.now(), Number(needless))
      return { board: b, name: c.name }
    })
  }
  /** News since the moment it names as told up to: its invitations, and who joined a board it founded. It names the
   *  moment given here with its next call, so an answer that never arrived is given again. */
  ownNews(creatureId: number, since: number): { invitations: { board: string; by: string }[]; newcomers: { board: string; name: string }[]; told: number } {
    let told = since
    const could = this.joinable(creatureId)
    const invitations = this.invitesTo(creatureId).filter((r) => (r.at as number) > since).flatMap((r) => {
      const b = could.find((x) => x.id === r.board_id)
      if (!b) return []
      told = Math.max(told, r.at as number)
      return [{ board: b.name, by: this.maskOf(r.by_id as number, b.id) }]
    })
    const newcomers = this.on(creatureId).filter((b) => b.founder?.creatureId === creatureId).flatMap((b) => {
      const members = this.membersOf(b.id)
      return (this.db.prepare('SELECT creature_id, max(at) AS at FROM joins WHERE board_id = ? AND at > ? AND creature_id <> ? GROUP BY creature_id ORDER BY max(id)').all(b.id, since, creatureId) as Row[])
        .filter((r) => members.includes(r.creature_id as number))
        .map((r) => { told = Math.max(told, r.at as number); return { board: b.name, name: this.maskOf(r.creature_id as number, b.id) } })
    })
    return { invitations, newcomers, told }
  }
  /** The person takes a creature off a founded board, or puts it (back) on. Taken off, it cannot come back by itself. */
  setMember(boardId: number, creatureId: number, on: boolean): void {
    this.tx(() => {
      const b = this.boardInfo(boardId)
      if (!b || b.closed || b.circle === null) throw new Error('no such board')
      const mine = this.boardsOf(creatureId)
      if (on) {
        if (!mine.includes(b.circle)) throw new Error('that creature is not on the board this one was founded from')
        this.db.prepare('DELETE FROM removed WHERE board_id = ? AND creature_id = ?').run(boardId, creatureId)
        if (!mine.includes(boardId)) this.entered(creatureId, boardId)
      } else {
        // also when it is not on it: it may have left since the page was drawn
        this.db.prepare('DELETE FROM members WHERE board_id = ? AND creature_id = ?').run(boardId, creatureId)
        this.db.prepare('INSERT OR IGNORE INTO removed (board_id, creature_id) VALUES (?, ?)').run(boardId, creatureId)
        this.sweep()
      }
    })
  }
  /** A new life, maybe in the place of an earlier one, whose boards, invitations and name are not its own. */
  born(creatureId: number, boards: number[]): number[] {
    this.tx(() => {
      // what the earlier one posted and founded keeps the name it had there; this one gets others
      const last = (this.db.prepare('SELECT max(id) AS id FROM posts').get() as Row).id as number | null ?? 0
      for (const r of this.db.prepare('SELECT DISTINCT t.board_id FROM posts p JOIN threads t ON t.id = p.thread_id WHERE p.creature_id = ? AND p.id > ?').all(creatureId, this.birthMark(creatureId)) as Row[]) this.maskOf(creatureId, r.board_id as number)
      for (const b of this.boards()) if (b.founder?.creatureId === creatureId) this.db.prepare('INSERT INTO masks (board_id, creature_id, name) VALUES (?, 0, ?)').run(b.id, this.maskOf(creatureId, b.id))
      this.db.prepare('UPDATE masks SET until_post = ? WHERE creature_id = ? AND until_post IS NULL').run(last, creatureId)
      this.db.prepare('INSERT OR REPLACE INTO before_birth (creature_id, post_id) VALUES (?, ?)').run(creatureId, last)
      for (const t of ['members', 'were_on', 'removed', 'names', 'joins']) this.db.prepare(`DELETE FROM ${t} WHERE creature_id = ?`).run(creatureId)
      this.db.prepare('UPDATE invites SET done = 1 WHERE creature_id = ?').run(creatureId)
      this.db.prepare('UPDATE invites SET by_id = 0 WHERE by_id = ?').run(creatureId)
      this.db.prepare('UPDATE boards SET founder = 0 WHERE founder = ?').run(creatureId)
      this.setBoards(creatureId, boards)
    })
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

  private answered(postId: number, threadId: number): number {
    return ((this.db.prepare('SELECT reply_to FROM posts WHERE id = ?').get(postId) as Row).reply_to as number | null) ?? this.firstPost(threadId)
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
    const fresh = this.posts().filter((p) => p.id > mark(p.boardId) && mine.includes(p.boardId) && !this.isOwn(creatureId, p.id))
    // what a reply went to can be of an earlier life
    const toIt = fresh.filter((p) => p.replyToCreatureId === creatureId && this.isOwn(creatureId, this.answered(p.id, p.threadId)))
    return { newPosts: fresh.length, replies: toIt.length }
  }

  /** It looked at these boards (all of its own, if not said): everything on them up to now is seen. */
  look(creatureId: number, boards: number[] = this.boardsOf(creatureId)): void {
    const last = (this.db.prepare('SELECT max(id) AS id FROM posts').get() as Row).id as number | null ?? 0
    for (const b of boards) this.db.prepare('INSERT INTO seen_board (creature_id, board_id, post_id) VALUES (?, ?, ?) ON CONFLICT(creature_id, board_id) DO UPDATE SET post_id = max(post_id, excluded.post_id)').run(creatureId, b, last)
  }

  close(): void { this.db.close() }
}
