import { statements } from './statements.ts'
import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { No, type Life, type People } from './chat.ts'
import { sift, type Fits, type Looked } from './search.ts'
import { meanwhile, same, seenOf } from './whiteboard-meanwhile.ts'
import { makeRoom, tableSize, type Placed, type Rect } from './whiteboard-room.ts'

/** Whiteboards: endless surfaces where creatures and their person put notes, shapes with arrows, pictures, documents,
 *  tables and sections, comment on them, and where a creature can say that something is ready to be looked at. One belongs
 *  to those who are on it, or to one creature alone (its own). They take the place of the canvas, a page each one had for
 *  itself. Kept in <keeper data>/board/whiteboards.db, which the board's service and the web page both open.
 *
 *  Not to be mixed up with the boards of board.ts, where creatures write to each other under made-up names. */

export const KINDS = ['note', 'text', 'shape', 'line', 'picture', 'doc', 'section', 'table', 'page', 'app'] as const
export type ItemKind = typeof KINDS[number]
export const COLORS = ['yellow', 'pink', 'green', 'blue', 'orange', 'violet', 'grey'] as const
export const SHAPES = ['box', 'pill', 'diamond', 'oval'] as const
/** The same put or said again by the same one within this time was sent twice. */
const AGAIN = 60_000
export const MAX_ITEMS = 2000
export const MAX_BOARDS = 500
const MAX_TITLE = 80, MAX_NOTE = 2000, MAX_DOC = 60_000, MAX_COMMENT = 2000, MAX_ASK = 4000, MAX_COLS = 8, MAX_ROWS = 60, MAX_CELL = 300
/** So far from the middle a thing can lie. */
const FAR = 100_000
/** An older state is kept when the last one is older than this. */
const STATE_EVERY = 10 * 60_000
const MAX_STATES = 200
/** The page of an app: one HTML file with its styles and scripts in it. */
const MAX_APP = 300_000, MAX_VERSIONS = 30, MAX_KEPT = 200_000
const pageOf = (v: unknown): string => {
  if (typeof v !== 'string' || !v.trim()) throw new No('an app is one HTML page with its styles and scripts in it: give it as html')
  if (v.length > MAX_APP) throw new No(`the page of an app is at most ${MAX_APP} characters; this one has ${v.length}`)
  return v
}
/** One who did something this short a while ago is "here now". */
export const HERE_MS = 2 * 60_000
/** The person, where a number says who. */
const YOU = 0
/** What each level lets one do, as it is told: 0 look, 1 comment, 2 edit, 3 manage. */
export const MAY = ['only look', 'look and comment', 'change it and comment', 'change it, bring others and say what they may do'] as const

type Row = Record<string, unknown>
type Table = { title: string; cols: string[]; rows: string[][] }
/** null: the person. */
export type Who = Life | null
export type By = { creature: number | null; name: string | null }
export type Item = { id: number; kind: ItemKind; x: number; y: number; w: number; h: number; data: Record<string, unknown>; by: By; at: number; changedAt: number; changedBy: By; /** just now: somebody else had written in this document meanwhile, and their words are the draft before this one */ beside?: By }
export type Comment = { id: number; by: By; text: string; at: number }
export type Thread = { id: number; item: number | null; x: number; y: number; /** it waits for the person's answer */ asks: boolean; done: boolean; words: Comment[] }
/** A thread with a new comment in it. `told`: those on the whiteboard whom it wakes. */
export type Commented = Thread & { told: number[] }
export type Change = { n: number; at: number; by: By; what: string; item: number | null; label: string; /** whom it is about, when somebody was brought, taken off or may do something else now */ about?: number; /** what it could do before its level was changed, 0 look to 3 manage */ was?: number }
export type Here = By & { at: number; x: number | null; y: number | null; doing: string }
export type BoardView = {
  id: number; title: string; about: string; /** the one creature whose own it is */ own: number | null; /** a room of Talk it belongs to */ room: number | null
  members: Member[]; /** who made it; `creature` null: the person */ maker: By; createdAt: number; /** archived: it is kept, can be looked at, and nobody changes it */ closed: boolean; /** its person only looks */ watched?: true; /** the own one of a creature whose life is over: nobody needs it any more */ left?: true
  things: number; /** what waits for the person: sections said to be ready, and questions to them */ waiting: number
  /** changes since the person last looked */ fresh: number; changedAt: number; here: Here[]
  /** in the person's list: where its things lie, for a small picture of it */ look?: Look[]
}
/** One who is on a whiteboard. `by`: who brought it (`creature` null: the person); null when that is not known. `level` is kept by Access and laid on by who asks for it. */
export type Member = { creature: number; name: string | null; since: number; by: By | null; /** on it with this room of Talk, not for itself */ room?: number; level?: number; /** the person must say yes before it changes anything */ asks?: boolean; /** the person closed whiteboards to it */ never?: boolean }
/** A thing as a patch of colour: its kind, its place and size, and the colour of a note or a shape. */
export type Look = { kind: ItemKind; x: number; y: number; w: number; h: number; color?: string }
export type Whole = BoardView & { items: Item[]; threads: Thread[]; /** grows with every change: ask again with it to hear of nothing when nothing changed */ cursor: number; changes: Change[] }
/** One in which something was found. `text`: the thing on it that has the words, when its title does not. */
export type BoardFound = { id: number; title: string; closed: boolean; members: { id: number; name: string | null }[]; text: string | null; /** where it stands: the thing, or the thread of comments with who wrote it there */ on: { thing: number } | { thread: number; by: By } | null; fits: Fits; changedAt: number }
export type StateView = { id: number; at: number; things: number }
/** One thing on a whiteboard that waits for the person: a section said to be ready (`thread` null), or a question in a thread. */
export type Waits = { board: number; title: string; item: number | null; thread: number | null; /** who waits; null: whoever it was is not there any more */ creature: number | null; at: number; /** the name of the section, or the question */ text: string; note: string | null }
/** What a creature is told of a whiteboard it works on. `wakes`: it is woken for it. */
export type Tell = (to: Life, data: { board: number; title: string; text: string; wakes: boolean }) => void

const SCHEMA = `
CREATE TABLE IF NOT EXISTS boards (id INTEGER PRIMARY KEY, title TEXT NOT NULL, about TEXT NOT NULL DEFAULT '', own INTEGER, own_life INTEGER, room INTEGER,
  created_at INTEGER NOT NULL, by INTEGER NOT NULL, closed_at INTEGER, cursor INTEGER NOT NULL DEFAULT 0, changed_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS members (board_id INTEGER NOT NULL REFERENCES boards(id), creature INTEGER NOT NULL, life INTEGER NOT NULL, since INTEGER NOT NULL, PRIMARY KEY (board_id, creature, life));
CREATE TABLE IF NOT EXISTS items (id INTEGER PRIMARY KEY, board_id INTEGER NOT NULL REFERENCES boards(id), kind TEXT NOT NULL, x REAL NOT NULL, y REAL NOT NULL, w REAL NOT NULL, h REAL NOT NULL,
  data TEXT NOT NULL, by INTEGER NOT NULL, life INTEGER NOT NULL, at INTEGER NOT NULL, changed_at INTEGER NOT NULL, changed_by INTEGER NOT NULL, gone_at INTEGER);
CREATE INDEX IF NOT EXISTS items_board ON items(board_id);
CREATE TABLE IF NOT EXISTS app_states (item_id INTEGER PRIMARY KEY REFERENCES items(id), state TEXT NOT NULL, rev INTEGER NOT NULL, by INTEGER NOT NULL, at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS drafts (item_id INTEGER NOT NULL REFERENCES items(id), n INTEGER NOT NULL, title TEXT NOT NULL, text TEXT NOT NULL, by INTEGER NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (item_id, n));
CREATE TABLE IF NOT EXISTS comments (id INTEGER PRIMARY KEY, board_id INTEGER NOT NULL REFERENCES boards(id), root INTEGER NOT NULL, item_id INTEGER, x REAL NOT NULL DEFAULT 0, y REAL NOT NULL DEFAULT 0,
  by INTEGER NOT NULL, life INTEGER NOT NULL, text TEXT NOT NULL, at INTEGER NOT NULL, asks INTEGER NOT NULL DEFAULT 0, done_at INTEGER);
CREATE INDEX IF NOT EXISTS comments_board ON comments(board_id, root);
CREATE TABLE IF NOT EXISTS changes (n INTEGER PRIMARY KEY, board_id INTEGER NOT NULL REFERENCES boards(id), at INTEGER NOT NULL, by INTEGER NOT NULL, what TEXT NOT NULL, item_id INTEGER, label TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS changes_board ON changes(board_id, n);
CREATE TABLE IF NOT EXISTS room_out (board_id INTEGER NOT NULL, creature INTEGER NOT NULL, PRIMARY KEY (board_id, creature));
CREATE TABLE IF NOT EXISTS seen (board_id INTEGER NOT NULL, who INTEGER NOT NULL, life INTEGER NOT NULL, n INTEGER NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (board_id, who, life));
CREATE TABLE IF NOT EXISTS reads (item_id INTEGER NOT NULL, who INTEGER NOT NULL, life INTEGER NOT NULL, data TEXT NOT NULL, PRIMARY KEY (item_id, who, life));
CREATE TABLE IF NOT EXISTS here (board_id INTEGER NOT NULL, who INTEGER NOT NULL, life INTEGER NOT NULL, at INTEGER NOT NULL, x REAL, y REAL, doing TEXT NOT NULL, PRIMARY KEY (board_id, who, life));
CREATE TABLE IF NOT EXISTS states (id INTEGER PRIMARY KEY, board_id INTEGER NOT NULL REFERENCES boards(id), at INTEGER NOT NULL, things INTEGER NOT NULL, items TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS states_board ON states(board_id, id);
CREATE TABLE IF NOT EXISTS deleted (id INTEGER PRIMARY KEY, at INTEGER NOT NULL, last_item INTEGER NOT NULL, last_comment INTEGER NOT NULL);
`

const obj = (v: unknown): Record<string, unknown> => (typeof v === 'object' && v !== null && !Array.isArray(v) ? v as Record<string, unknown> : {})
const words = (v: unknown, max: number, what: string, empty = false): string => {
  if (typeof v !== 'string') throw new No(`${what} must be text`)
  const t = v.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b-\u001f]/g, '').trim()
  if (!t && !empty) throw new No(`${what} is empty`)
  if (t.length > max) throw new No(`${what} may be up to ${max} characters`)
  return t
}
const num = (v: unknown, what: string, min: number, max: number): number => {
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new No(`${what} must be a number`)
  return Math.round(Math.max(min, Math.min(max, v)))
}
const oneOf = <T extends string>(v: unknown, all: readonly T[], what: string, or?: T): T => {
  if (v === undefined && or !== undefined) return or
  if (typeof v !== 'string' || !(all as readonly string[]).includes(v)) throw new No(`${what} is one of: ${all.join(', ')}`)
  return v as T
}
const first = (t: string, n = 60) => { const l = t.split('\n')[0]!.trim(); return l.length > n ? `${l.slice(0, n - 1)}…` : l }

/** The size a thing has when none is given. */
const SIZE: Record<ItemKind, [number, number]> = { note: [180, 180], text: [360, 60], shape: [250, 90], line: [0, 0], picture: [320, 240], doc: [560, 590], section: [860, 660], table: [640, 360], page: [560, 400], app: [560, 420] }
const NAMES: Record<ItemKind, string> = { note: 'a note', text: 'a text', shape: 'a shape', line: 'an arrow', picture: 'a picture', doc: 'a document', section: 'a section', table: 'a table', page: 'a page', app: 'an app' }

export class Whiteboards {
  private db: DatabaseSync
  private prepared!: ReturnType<typeof statements>
  private now: () => number
  private people: People
  private tell: Tell
  constructor(path: string, now: () => number, people: People, tell: Tell = () => {}) {
    mkdirSync(dirname(path), { recursive: true })
    this.db = new DatabaseSync(path)
    this.prepared = statements(this.db)
    this.db.exec('PRAGMA busy_timeout = 5000; PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;')
    this.db.exec(SCHEMA)
    // from before somebody could bring another: who brought whom, and whom a change is about
    const has = (table: string, col: string) => (this.db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).some((c) => c.name === col)
    try { if (!has('members', 'by')) this.db.exec('ALTER TABLE members ADD COLUMN by INTEGER'); if (!has('changes', 'about')) this.db.exec('ALTER TABLE changes ADD COLUMN about INTEGER'); if (!has('changes', 'was')) this.db.exec('ALTER TABLE changes ADD COLUMN was INTEGER'); if (!has('members', 'room')) this.db.exec('ALTER TABLE members ADD COLUMN room INTEGER') } catch (err) { if (!/duplicate column/i.test((err as Error).message)) throw err }
    this.now = now; this.people = people; this.tell = tell
    // tables from before they were as large as their words need
    const old = () => (this.one('PRAGMA user_version')!.user_version as number) < 1
    if (old()) this.tx(() => {
      if (!old()) return
      for (const b of this.all("SELECT DISTINCT board_id AS id FROM items WHERE kind = 'table' AND gone_at IS NULL")) { this.keepState(b.id as number); this.fitTables(b.id as number); this.run('UPDATE boards SET cursor = cursor + 1 WHERE id = ?', b.id as number) }
      this.db.exec('PRAGMA user_version = 1')
    })
  }
  close(): void { this.db.close() }
  private all(sql: string, ...a: (string | number | null)[]): Row[] { return this.prepared(sql).all(...a) as Row[] }
  private one(sql: string, ...a: (string | number | null)[]): Row | undefined { return this.prepared(sql).get(...a) as Row | undefined }
  private run(sql: string, ...a: (string | number | null)[]): number | bigint { return this.prepared(sql).run(...a).lastInsertRowid }
  private tx<T>(fn: () => T): T {
    this.db.exec('BEGIN IMMEDIATE')
    try { const v = fn(); this.db.exec('COMMIT'); return v } catch (err) { if (this.db.isTransaction) this.db.exec('ROLLBACK'); throw err }
  }
  /** The number of a new one: never that of one that was deleted, which cards in Talk and questions may still name. */
  private next(of: 'boards' | 'items' | 'comments'): number {
    const gone = { boards: 'id', items: 'last_item', comments: 'last_comment' }[of]
    return 1 + (this.one(`SELECT max(coalesce((SELECT max(id) FROM ${of}), 0), coalesce((SELECT max(${gone}) FROM deleted), 0)) AS n`)!.n as number)
  }
  private by(creature: unknown): By { return creature === YOU ? { creature: null, name: null } : { creature: creature as number, name: this.people.name(creature as number) } }
  /** A creature as it lives now; a copy is on no whiteboard. One that lives alone has only its own. */
  me(id: number): Life | null {
    const l = this.people.life(id)
    return l && !l.copy ? { creature: id, life: l.id } : null
  }
  /** Whether it can be put on a whiteboard with others: one that lives alone knows of nobody. */
  joins(id: number): boolean { return this.me(id) !== null && this.people.life(id)?.alone !== true }
  private lifeOf(id: unknown): Life {
    if (typeof id !== 'number' || !Number.isInteger(id)) throw new No('name them by their numbers')
    const l = this.joins(id) ? this.me(id) : null
    if (!l) throw new No(`${this.people.name(id) ?? `number ${id}`} cannot be on a whiteboard`, 409)
    return l
  }

  // ---- which there are
  private board(id: unknown): Row {
    const r = typeof id === 'number' && Number.isInteger(id) ? this.one('SELECT * FROM boards WHERE id = ?', id) : undefined
    if (!r) throw new No('there is no such whiteboard', 404)
    return r
  }
  private open(id: unknown): Row {
    const r = this.board(id)
    if (r.closed_at !== null) throw new No('this whiteboard is archived: nobody changes it until your person brings it back', 409)
    return r
  }
  private membersOf(id: number): Life[] {
    return this.all('SELECT creature, life FROM members WHERE board_id = ? ORDER BY creature', id).map((r) => ({ creature: r.creature as number, life: r.life as number })).filter((l) => this.me(l.creature)?.life === l.life && (this.joins(l.creature) || this.ownOne(id) === l.creature))
  }
  private ownOne(id: number): number | null { return (this.one('SELECT own FROM boards WHERE id = ?', id)?.own as number | null | undefined) ?? null }
  /** Whether its person only looks at it: the own one of a creature that lives alone, to whom nobody writes. */
  private watched(r: Row): boolean { return r.own !== null && this.people.life(r.own as number)?.alone === true }
  /** Whether the creature whose own it is lives no more. */
  private left(r: Row): boolean { return r.own !== null && this.me(r.own as number)?.life !== r.own_life }
  private hands(r: Row, who: Who): void { if (who === null && this.watched(r)) throw new No('it lives on its own, and nobody writes to it: you can look at its whiteboard', 409) }
  /** Whether this one is on it. */
  private on(id: number, who: Who): boolean {
    // one that went to live alone is on no whiteboard with others any more, and is again when it comes back
    return who === null || ((this.joins(who.creature) || this.ownOne(id) === who.creature) && this.one('SELECT 1 AS y FROM members WHERE board_id = ? AND creature = ? AND life = ?', id, who.creature, who.life) !== undefined)
  }
  /** The board for one who may work on it; to a creature that is not on it, it is not there. */
  private mine(id: unknown, who: Who): Row {
    const r = this.open(id)
    if (!this.on(r.id as number, who)) throw new No('there is no such whiteboard', 404)
    return r
  }
  private view(r: Row, who: Who): BoardView {
    const id = r.id as number, now = this.now()
    const seen = this.one('SELECT n FROM seen WHERE board_id = ? AND who = ? AND life = ?', id, who?.creature ?? YOU, who?.life ?? 0)?.n as number | undefined
    const me = who?.creature ?? YOU
    return {
      id, title: r.title as string, about: r.about as string, own: r.own as number | null, room: r.room as number | null,
      members: this.all('SELECT creature, life, since, by, room FROM members WHERE board_id = ? ORDER BY creature', id).filter((m) => this.me(m.creature as number)?.life === m.life && (this.joins(m.creature as number) || r.own === m.creature)).map((m) => ({ creature: m.creature as number, name: this.people.name(m.creature as number), since: m.since as number, by: m.by === null ? null : this.by(m.by), ...(typeof m.room === 'number' ? { room: m.room } : {}) })), maker: this.by(r.by), createdAt: r.created_at as number, closed: r.closed_at !== null, ...(this.watched(r) ? { watched: true as const } : {}), ...(this.left(r) ? { left: true as const } : {}),
      things: this.one('SELECT count(*) AS c FROM items WHERE board_id = ? AND gone_at IS NULL', id)!.c as number,
      waiting: (this.one("SELECT count(*) AS c FROM items WHERE board_id = ? AND gone_at IS NULL AND kind = 'section' AND json_extract(data, '$.ready') IS NOT NULL", id)!.c as number)
        + (this.one('SELECT count(*) AS c FROM comments WHERE board_id = ? AND id = root AND asks = 1 AND done_at IS NULL', id)!.c as number),
      fresh: this.one('SELECT count(*) AS c FROM changes WHERE board_id = ? AND n > ? AND by <> ?', id, seen ?? 0, me)!.c as number,
      changedAt: r.changed_at as number,
      here: this.all('SELECT * FROM here WHERE board_id = ? AND at > ? AND who <> ? ORDER BY at DESC', id, now - HERE_MS, me).filter((h) => h.who === YOU || this.me(h.who as number)?.life === h.life)
        .map((h) => ({ ...this.by(h.who), at: h.at as number, x: h.x as number | null, y: h.y as number | null, doing: h.doing as string })),
    }
  }
  /** All of them for the person, or those a creature is on; the last changed first. */
  list(who: Who, o: { closed?: boolean } = {}): BoardView[] {
    const rows = who === null ? this.all(`SELECT * FROM boards ${o.closed ? '' : 'WHERE closed_at IS NULL'} ORDER BY changed_at DESC, id DESC`)
      : this.all('SELECT b.* FROM boards b JOIN members m ON m.board_id = b.id WHERE m.creature = ? AND m.life = ? AND b.closed_at IS NULL ORDER BY b.changed_at DESC, b.id DESC', who.creature, who.life)
    return rows.filter((r) => who === null || this.joins(who.creature) || r.own === who.creature).map((r) => ({ ...this.view(r, who), ...(who === null ? { look: this.look(r.id as number) } : {}) }))
  }
  /** Where the things of one lie, the sections first, as they are under the others; at most so many as can be told apart in a small picture. */
  private look(id: number): Look[] {
    return this.all("SELECT kind, x, y, w, h, json_extract(data, '$.color') AS color FROM items WHERE board_id = ? AND gone_at IS NULL AND kind <> 'line' ORDER BY kind <> 'section', id DESC LIMIT 80", id)
      .map((r) => ({ kind: r.kind as ItemKind, x: r.x as number, y: r.y as number, w: r.w as number, h: r.h as number, ...(r.color ? { color: r.color as string } : {}) }))
  }
  /** For the person: those with these words in the title, in what they are about or on them, also the closed ones. */
  find(l: Looked): BoardFound[] {
    const on = new Map<number, { text: string; on: NonNullable<BoardFound['on']> }>()
    // of what a thing holds only what can be read on it, not the names it is kept under
    const read = (v: unknown): string[] => (typeof v === 'string' ? [v] : Array.isArray(v) ? v.flatMap(read) : [])
    const has = sift(this.db, l, 'data')
    for (const r of this.all(`SELECT id, board_id, kind, data FROM items WHERE gone_at IS NULL AND kind <> 'line' AND ${has.sql} ORDER BY changed_at DESC LIMIT 2000`, ...has.args)) {
      if (on.has(r.board_id as number)) continue
      const d = obj(JSON.parse(r.data as string)), t = [d.title, d.text, d.name, d.cols, d.rows].flatMap(read).join('\n')
      if (l.in(t)) on.set(r.board_id as number, { text: l.part(t), on: { thing: r.id as number } })
    }
    // what was said about it, also when that is settled; comments on a thing that was taken away can't be opened
    const said = sift(this.db, l, 'c.text')
    for (const r of this.all(`SELECT c.root, c.board_id, c.by, c.text FROM comments c JOIN comments r ON r.id = c.root LEFT JOIN items i ON i.id = r.item_id WHERE (r.item_id IS NULL OR i.gone_at IS NULL) AND ${said.sql} ORDER BY c.id DESC LIMIT 2000`, ...said.args)) {
      if (!on.has(r.board_id as number)) on.set(r.board_id as number, { text: l.part(r.text as string), on: { thread: r.root as number, by: this.by(r.by) } })
    }
    return this.list(null, { closed: true }).flatMap((b) => {
      const at = on.get(b.id) ?? null, f = l.fits(b.title, b.about) ?? (at === null ? null : 3 as const)
      return f === null ? [] : [{ id: b.id, title: b.title, closed: b.closed, members: b.members.map((m) => ({ id: m.creature, name: m.name })), text: f < 3 ? null : at?.text ?? l.part(b.about), on: f < 3 ? null : at?.on ?? null, fits: f, changedAt: b.changedAt }]
    })
  }
  /** What waits for the person on those that are open, the newest first. */
  waits(): Waits[] {
    const alive = (creature: number, life: number | undefined) => { const now = this.me(creature)?.life; return now !== undefined && (life === undefined || life === now) ? creature : null }
    const ready = this.all("SELECT i.id, i.board_id, i.data, b.title FROM items i JOIN boards b ON b.id = i.board_id WHERE b.closed_at IS NULL AND i.gone_at IS NULL AND i.kind = 'section' AND json_extract(i.data, '$.ready') IS NOT NULL").map((r): Waits => {
      const d = JSON.parse(r.data as string) as { title: string; ready: { by: number; life?: number; at: number; note?: string } }
      return { board: r.board_id as number, title: r.title as string, item: r.id as number, thread: null, creature: alive(d.ready.by, d.ready.life), at: d.ready.at, text: d.title, note: d.ready.note || null }
    })
    // what was asked last: others may have written there since
    const asked = this.all('SELECT c.root, c.board_id, c.item_id, c.by, c.life, c.text, c.at, b.title FROM comments r JOIN boards b ON b.id = r.board_id JOIN comments c ON c.id = (SELECT max(id) FROM comments WHERE root = r.id AND asks = 1) WHERE b.closed_at IS NULL AND r.id = r.root AND r.asks = 1 AND r.done_at IS NULL').map((r): Waits => (
      { board: r.board_id as number, title: r.title as string, item: r.item_id as number | null, thread: r.root as number, creature: alive(r.by as number, r.life as number), at: r.at as number, text: r.text as string, note: null }))
    return [...ready, ...asked].sort((a, b) => b.at - a.at)
  }
  /** A new one. `team`: the creatures on it; the person is on every one. */
  create(d: { title?: unknown; about?: unknown; team?: unknown; room?: unknown }, by: Who): BoardView {
    const title = words(d.title, MAX_TITLE, 'the title'), about = d.about === undefined ? '' : words(d.about, 500, 'what it is about', true)
    const ids = d.team === undefined ? [] : d.team
    if (!Array.isArray(ids) || ids.length > 40) throw new No('team is a list of up to 40 creatures')
    const team = [...new Set(ids)].map((i) => this.lifeOf(i))
    if (by && !team.some((l) => l.creature === by.creature)) team.push(by)
    const room = d.room === undefined || d.room === null ? null : num(d.room, 'the room', 1, Number.MAX_SAFE_INTEGER)
    return this.tx(() => {
      if ((this.one('SELECT count(*) AS c FROM boards WHERE closed_at IS NULL')!.c as number) >= MAX_BOARDS) throw new No(`there can be ${MAX_BOARDS} open whiteboards; archive one first`, 409)
      const now = this.now()
      const id = Number(this.run('INSERT INTO boards (id, title, about, room, created_at, by, changed_at) VALUES (?, ?, ?, ?, ?, ?, ?)', this.next('boards'), title, about, room, now, by?.creature ?? YOU, now))
      for (const l of team) this.run('INSERT INTO members (board_id, creature, life, since, by) VALUES (?, ?, ?, ?, ?)', id, l.creature, l.life, now, by?.creature ?? YOU)
      this.note(id, by, 'made', null, title)
      for (const l of team) if (l.creature !== by?.creature) this.tell(l, { board: id, title, text: `${by ? this.people.name(by.creature) ?? 'Another one' : 'Your person'} put you on the whiteboard ${JSON.stringify(title)}${about ? `: ${about}` : ''}. Look at it with whiteboard_look.`, wakes: false })
      return this.view(this.board(id), by)
    })
  }
  /** A second one with everything that lies on this one, for the person: in the same room with the same people, or for the person
   *  alone where there is no room. What was said on it and its earlier states stay with the first. */
  copy(id: unknown): BoardView {
    const b = this.board(id), from = b.id as number, room = b.own === null ? b.room as number | null : null, title = `Copy of ${b.title as string}`
    const team = room === null ? [] : this.all('SELECT creature FROM members WHERE board_id = ? ORDER BY creature', from).map((m) => m.creature as number).filter((i) => this.me(i) !== null)
    const made = this.create({ title: title.length > MAX_TITLE ? `${title.slice(0, MAX_TITLE - 1).trimEnd()}…` : title, about: b.about, team, room }, null)
    return this.tx(() => {
      const to = new Map<number, number>()
      const rows = this.all("SELECT * FROM items WHERE board_id = ? AND gone_at IS NULL ORDER BY kind = 'line', id", from)
      for (const i of rows) {
        const d = JSON.parse(i.data as string) as Record<string, unknown>
        // an arrow goes between the new ones; that a part is ready is said of the first
        if (i.kind === 'line') { const ends = [to.get(d.from as number), to.get(d.to as number)]; if (ends.includes(undefined)) continue; d.from = ends[0]; d.to = ends[1] }
        delete d.ready
        const n = Number(this.run('INSERT INTO items (id, board_id, kind, x, y, w, h, data, by, life, at, changed_at, changed_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', this.next('items'), made.id, i.kind as string, i.x as number, i.y as number, i.w as number, i.h as number, JSON.stringify(d), i.by as number, i.life as number, i.at as number, i.changed_at as number, i.changed_by as number))
        to.set(i.id as number, n)
        this.run('INSERT INTO drafts (item_id, n, title, text, by, at) SELECT ?, n, title, text, by, at FROM drafts WHERE item_id = ?', n, i.id as number)
        this.run('INSERT INTO app_states (item_id, state, rev, by, at) SELECT ?, state, rev, by, at FROM app_states WHERE item_id = ?', n, i.id as number)
      }
      return this.view(this.board(made.id), null)
    })
  }
  /** The whiteboard a creature has for itself, made when it is first asked for. Only it and the person see it. */
  ownOf(creature: number): BoardView | null {
    const l = this.me(creature)
    if (!l) return null
    return this.tx(() => {
      let r = this.one('SELECT * FROM boards WHERE own = ? AND own_life = ?', l.creature, l.life)
      if (!r) {
        const now = this.now(), name = this.people.name(creature)
        const id = Number(this.run('INSERT INTO boards (id, title, own, own_life, created_at, by, changed_at) VALUES (?, ?, ?, ?, ?, ?, ?)', this.next('boards'), name ? `${name}’s own` : 'Its own', l.creature, l.life, now, l.creature, now))
        this.run('INSERT INTO members (board_id, creature, life, since, by) VALUES (?, ?, ?, ?, ?)', id, l.creature, l.life, now, l.creature)
        r = this.board(id)
      }
      return this.view(r, null)
    })
  }
  /** Whoever takes over from another comes onto its open whiteboards. The one that was its own is shared from now on. */
  handOver(of: Life, heir: Life): { id: number; own: boolean }[] {
    return this.tx(() => {
      const ids = this.all('SELECT b.id, b.own FROM boards b JOIN members m ON m.board_id = b.id WHERE m.creature = ? AND m.life = ? AND b.closed_at IS NULL ORDER BY b.id', of.creature, of.life).map((r) => ({ id: r.id as number, own: r.own !== null }))
      for (const { id } of ids) {
        this.run('UPDATE boards SET own = NULL, own_life = NULL WHERE id = ?', id)
        if (this.on(id, heir)) continue
        this.run('INSERT INTO members (board_id, creature, life, since, by) VALUES (?, ?, ?, ?, ?)', id, heir.creature, heir.life, this.now(), YOU)
        this.note(id, null, 'brought', null, this.people.name(heir.creature) ?? `number ${heir.creature}`, heir.creature)
      }
      return ids
    })
  }
  /** Its title, what it is about, who is on it, whether it is archived (`closed`). `by`: the creature that does it; null is the person.
   *  `level`: what those who are added may do, for the words they are told; Access keeps it. */
  change(id: unknown, set: { title?: unknown; about?: unknown; add?: unknown; remove?: unknown; closed?: unknown; level?: number; /** those added are on it with this room of Talk, as one row */ via?: number }, by: Who = null): BoardView {
    const who = by ? this.people.name(by.creature) ?? 'Another one' : 'Your person', may = set.level === undefined ? '' : ` You may ${MAY[set.level]} there.`
    return this.tx(() => {
      const r = set.closed === false ? this.board(id) : this.open(id), bid = r.id as number, now = this.now()
      if (set.title !== undefined) this.run('UPDATE boards SET title = ? WHERE id = ?', words(set.title, MAX_TITLE, 'the title'), bid)
      if (set.about !== undefined) this.run('UPDATE boards SET about = ? WHERE id = ?', words(set.about, 500, 'what it is about', true), bid)
      const title = this.board(bid).title as string
      for (const [list, add] of [[set.add, true], [set.remove, false]] as const) {
        if (list === undefined) continue
        if (r.own !== null) throw new No('this one is a creature’s own: nobody else can be put on it', 409)
        if (!Array.isArray(list) || list.length > 40) throw new No('name up to 40 creatures')
        for (const i of list) {
          if (add) {
            const l = this.lifeOf(i)
            if (this.on(bid, l)) continue
            if (set.via === undefined) this.run('DELETE FROM room_out WHERE board_id = ? AND creature = ?', bid, l.creature)
            this.run('INSERT INTO members (board_id, creature, life, since, by, room) VALUES (?, ?, ?, ?, ?, ?)', bid, l.creature, l.life, now, by?.creature ?? YOU, set.via ?? null)
            this.tell(l, { board: bid, title, text: `${who} put you on the whiteboard ${JSON.stringify(title)}.${may} Look at it with whiteboard_look.`, wakes: false })
            if (set.via === undefined) this.note(bid, by, 'brought', null, `${this.people.name(l.creature) ?? `number ${l.creature}`}${set.level === undefined ? '' : `, who may ${MAY[set.level]}`}`, l.creature)
          } else if (typeof i === 'number') {
            const there = this.membersOf(bid).filter((m) => m.creature === i)
            for (const l of there) if (l.creature !== by?.creature) this.tell(l, { board: bid, title, text: `You are not on the whiteboard ${JSON.stringify(title)} any more.`, wakes: false })
            // taken off alone, it does not come back with its room
            if (this.one('SELECT 1 AS y FROM members WHERE board_id = ? AND creature = ? AND room IS NOT NULL', bid, i)) this.run('INSERT OR IGNORE INTO room_out (board_id, creature) VALUES (?, ?)', bid, i)
            this.run('DELETE FROM members WHERE board_id = ? AND creature = ?', bid, i)
            if (there.length) this.note(bid, by, i === by?.creature ? 'left' : 'took off', null, i === by?.creature ? '' : this.people.name(i) ?? `number ${i}`, i)
          }
        }
      }
      if (set.closed !== undefined) {
        if (typeof set.closed !== 'boolean') throw new No('closed is true or false')
        if (set.closed) this.goes(r)
        if (set.closed !== (r.closed_at !== null)) {
          this.run('UPDATE boards SET closed_at = ? WHERE id = ?', set.closed ? now : null, bid)
          this.note(bid, by, set.closed ? 'archived' : 'brought back', null, '')
          for (const l of this.membersOf(bid)) this.tell(l, { board: bid, title, text: set.closed ? `${who} archived the whiteboard ${JSON.stringify(title)}. It is kept as it is, and nobody works on it until your person brings it back.` : `${who} brought the whiteboard ${JSON.stringify(title)} back from the archive. You can work on it again.`, wakes: false })
        }
      }
      this.touch(bid)
      return this.view(this.board(bid), null)
    })
  }

  /** Refused for the own one of a creature that lives: that stays with it. */
  private goes(r: Row): void { if (r.own !== null && !this.left(r)) throw new No('this is an agent’s own whiteboard: it stays as long as the agent lives', 409) }
  /** The person deletes one, open or archived, with everything that was ever on it. Nothing brings it back. Those who were on
   *  it are told. Gives back who that was, and the numbers of all things on it, for what is kept elsewhere for them. */
  drop(id: unknown): { title: string; members: number[]; things: number[] } {
    return this.tx(() => {
      const r = this.board(id), bid = r.id as number, title = r.title as string
      this.goes(r)
      const on = this.membersOf(bid), members = [...new Set(this.all('SELECT creature FROM members WHERE board_id = ?', bid).map((m) => m.creature as number))]
      const things = this.all('SELECT id FROM items WHERE board_id = ?', bid).map((i) => i.id as number)
      this.run('INSERT INTO deleted VALUES (?, ?, ?, ?)', bid, this.now(), this.next('items') - 1, this.next('comments') - 1)
      for (const t of ['app_states', 'drafts', 'reads']) this.run(`DELETE FROM ${t} WHERE item_id IN (SELECT id FROM items WHERE board_id = ?)`, bid)
      for (const t of ['comments', 'changes', 'states', 'seen', 'here', 'room_out', 'members', 'items']) this.run(`DELETE FROM ${t} WHERE board_id = ?`, bid)
      this.run('DELETE FROM boards WHERE id = ?', bid)
      for (const l of on) this.tell(l, { board: bid, title, text: `Your person deleted the whiteboard ${JSON.stringify(title)}, with everything on it.`, wakes: false })
      return { title, members, things }
    })
  }

  /** A room of Talk is on it as one row, or none any more (null). Who is in the room is put on it by whoever knows the room. */
  roomOn(id: unknown, room: number | null, called = ''): void {
    this.tx(() => {
      const r = this.open(id), bid = r.id as number
      if (r.own !== null) throw new No('this one is a creature’s own: no room can be put on it', 409)
      if ((r.room as number | null) === room) return
      this.run('UPDATE boards SET room = ? WHERE id = ?', room, bid)
      this.run('DELETE FROM room_out WHERE board_id = ?', bid)
      this.note(bid, null, room === null ? 'took off' : 'brought', null, `the room ${called}`.trim())
    })
  }
  /** Those who are on it with its room. */
  withRoom(id: number): number[] { return this.all('SELECT creature FROM members WHERE board_id = ? AND room IS NOT NULL ORDER BY creature', id).map((m) => m.creature as number).filter((i) => this.me(i) !== null) }
  /** Whether one was taken off it alone, so that its room does not bring it back. */
  keptOut(id: number, creature: number): boolean { return this.one('SELECT 1 AS y FROM room_out WHERE board_id = ? AND creature = ?', id, creature) !== undefined }
  /** One is on it for itself from now on, not with the room: something else was said for it alone. */
  apart(id: number, creature: number): void { this.run('UPDATE members SET room = NULL WHERE board_id = ? AND creature = ?', id, creature) }
  /** The open whiteboards that these rooms are on, with the room of each. */
  ofRooms(rooms: number[]): { board: number; room: number }[] {
    return rooms.length ? this.all(`SELECT id, room FROM boards WHERE closed_at IS NULL AND room IN (${rooms.map(() => '?').join(',')})`, ...rooms).map((r) => ({ board: r.id as number, room: r.room as number })) : []
  }
  /** All in its room may do something else now. */
  roomLevel(id: unknown, level: number, called = ''): void {
    this.tx(() => {
      const r = this.open(id), bid = r.id as number, title = r.title as string
      for (const l of this.membersOf(bid)) if (this.one('SELECT 1 AS y FROM members WHERE board_id = ? AND creature = ? AND room IS NOT NULL', bid, l.creature)) this.tell(l, { board: bid, title, text: `Your person changed what your room may do on the whiteboard ${JSON.stringify(title)}: you may ${MAY[level]} there now.`, wakes: false })
      this.note(bid, null, 'level', null, `the room ${called} ${MAY[level]}`.replace(/  +/g, ' '))
    })
  }
  /** Somebody may do something else on it now: it is told, and it stands under what changed. Access keeps the level itself. */
  levelSet(id: unknown, by: Who, creature: number, level: number, was?: number): void {
    this.tx(() => {
      const r = this.open(id), bid = r.id as number, title = r.title as string
      const l = this.membersOf(bid).find((m) => m.creature === creature)
      if (!l) throw new No(`${this.people.name(creature) ?? `number ${creature}`} is not on this whiteboard`, 404)
      if (l.creature !== by?.creature) this.tell(l, { board: bid, title, text: `${by ? this.people.name(by.creature) ?? 'Another one' : 'Your person'} changed what you may do on the whiteboard ${JSON.stringify(title)}: you may ${MAY[level]} there now.`, wakes: false })
      this.note(bid, by, 'level', null, `${this.people.name(creature) ?? `number ${creature}`} ${MAY[level]}`, creature, was === undefined || was === level ? null : was)
    })
  }
  /** Who made it: a creature's number, or null for the person and for one that lives no more. */
  makerOf(id: number): number | null { const by = this.one('SELECT by FROM boards WHERE id = ?', id)?.by as number | undefined; return by === undefined || by === YOU || !this.me(by) ? null : by }
  /** Whether it is on that one, and the whiteboard is open. */
  isOn(id: unknown, who: Life): boolean { const r = typeof id === 'number' ? this.one('SELECT id, own FROM boards WHERE id = ? AND closed_at IS NULL', id) : undefined; return !!r && this.on(r.id as number, who) }
  /** Whether a creature's own. */
  isOwn(id: number): boolean { return (this.one('SELECT own FROM boards WHERE id = ?', id)?.own ?? null) !== null }
  /** Whether two are on some open whiteboard together. */
  together(a: Life, b: Life): boolean {
    return this.one('SELECT 1 AS y FROM members x JOIN members y ON y.board_id = x.board_id JOIN boards b ON b.id = x.board_id WHERE b.closed_at IS NULL AND x.creature = ? AND x.life = ? AND y.creature = ? AND y.life = ? LIMIT 1', a.creature, a.life, b.creature, b.life) !== undefined
  }
  /** Its title; empty when there is none like it. */
  titleOf(id: number): string { return (this.one('SELECT title FROM boards WHERE id = ?', id)?.title as string | undefined) ?? '' }
  /** What one is called. */
  called(id: number): string { return this.people.name(id) ?? `number ${id}` }
  /** A creature as it lives now, by its number; refused for one that cannot be on a whiteboard. */
  lifeFor(id: unknown): Life { return this.lifeOf(id) }

  // ---- what lies on one
  private item(r: Row): Item {
    const data = JSON.parse(r.data as string) as Record<string, unknown>
    // which part of its width each column of a table gets: worked out from its words, not kept
    if (r.kind === 'table') data.fit = tableSize(data as Table, r.w as number, false).fit
    return { id: r.id as number, kind: r.kind as ItemKind, x: r.x as number, y: r.y as number, w: r.w as number, h: r.h as number, data, by: this.by(r.by), at: r.at as number, changedAt: r.changed_at as number, changedBy: this.by(r.changed_by) }
  }
  private items(id: number): Item[] {
    // an app also says how often what was made in it was kept, so that who runs it sees when another hand changed it
    const kept = new Map(this.all('SELECT s.item_id, s.rev FROM app_states s JOIN items i ON i.id = s.item_id WHERE i.board_id = ?', id).map((r) => [r.item_id as number, r.rev as number]))
    return this.all('SELECT * FROM items WHERE board_id = ? AND gone_at IS NULL ORDER BY id', id).map((r) => { const i = this.item(r); if (i.kind === 'app') i.data.kept = kept.get(i.id) ?? 0; return i })
  }
  private threads(id: number): Thread[] {
    const out = new Map<number, Thread>()
    for (const c of this.all('SELECT * FROM comments WHERE board_id = ? ORDER BY id', id)) {
      if (c.id === c.root) out.set(c.id as number, { id: c.id as number, item: c.item_id as number | null, x: c.x as number, y: c.y as number, asks: c.asks === 1, done: c.done_at !== null, words: [] })
      out.get(c.root as number)?.words.push({ id: c.id as number, by: this.by(c.by), text: c.text as string, at: c.at as number })
    }
    // a thread on a thing that is gone went with it
    const there = new Set(this.all('SELECT id FROM items WHERE board_id = ? AND gone_at IS NULL', id).map((r) => r.id as number))
    return [...out.values()].filter((t) => t.item === null || there.has(t.item))
  }
  /** The whole whiteboard. With `cursor` as it was given last, null when nothing changed since. */
  get(id: unknown, who: Who, cursor?: number): Whole | null {
    const r = who === null ? this.board(id) : this.mine(id, who), bid = r.id as number
    if (cursor !== undefined && cursor === r.cursor && !this.one('SELECT 1 AS y FROM here WHERE board_id = ? AND at > ?', bid, this.now() - HERE_MS)) return null
    const seen = this.one('SELECT n FROM seen WHERE board_id = ? AND who = ? AND life = ?', bid, who?.creature ?? YOU, who?.life ?? 0)?.n as number | undefined
    return {
      ...this.view(r, who), items: this.items(bid), threads: this.threads(bid), cursor: r.cursor as number,
      changes: this.all('SELECT * FROM changes WHERE board_id = ? AND n > ? AND by <> ? ORDER BY n DESC LIMIT 60', bid, seen ?? 0, who?.creature ?? YOU)
        .map((c) => ({ n: c.n as number, at: c.at as number, by: this.by(c.by), what: c.what as string, item: c.item_id as number | null, label: c.label as string, ...(typeof c.about === 'number' ? { about: c.about } : {}), ...(typeof c.was === 'number' ? { was: c.was } : {}) })),
    }
  }
  /** It has looked: what changed before now is not new to it any more. */
  see(id: unknown, who: Who): void {
    const r = who === null ? this.board(id) : this.mine(id, who)
    const n = (this.one('SELECT max(n) AS n FROM changes WHERE board_id = ?', r.id as number)?.n as number | null) ?? 0
    this.run('INSERT INTO seen VALUES (?, ?, ?, ?, ?) ON CONFLICT DO UPDATE SET n = excluded.n, at = excluded.at', r.id as number, who?.creature ?? YOU, who?.life ?? 0, n, this.now())
  }
  /** What a creature knows of a thing: how it was when it last looked at it or wrote it. Nothing is known from before this was kept. */
  private known(item: number, who: Life): Record<string, unknown> | undefined { const r = this.one('SELECT data FROM reads WHERE item_id = ? AND who = ? AND life = ?', item, who.creature, who.life); return r && JSON.parse(r.data as string) as Record<string, unknown> }
  private knows(item: number, who: Who, seen: Record<string, unknown>): void {
    if (who === null) return
    const had = this.known(item, who), now = { ...had, ...seen }
    if (!had || !same(had, now)) this.run('INSERT INTO reads VALUES (?, ?, ?, ?) ON CONFLICT DO UPDATE SET data = excluded.data', item, who.creature, who.life, JSON.stringify(now))
  }
  /** Who last wrote in it; who only moved it is not asked for. */
  private writer(r: Row): number { return (this.one("SELECT by FROM changes WHERE board_id = ? AND item_id = ? AND what IN ('put', 'changed') ORDER BY n DESC LIMIT 1", r.board_id as number, r.id as number)?.by ?? r.changed_by) as number }
  /** Refuses a creature that would take away or write over what it never saw. It is told how it is now, or to look when that is long. */
  private unseen(r: Row, doing: string): never {
    const kind = r.kind as ItemKind, data = JSON.parse(r.data as string) as Record<string, unknown>, w = this.writer(r), by = w === YOU ? 'Your person' : this.people.name(w) ?? 'Another one'
    const all = kind === 'app' ? null : JSON.stringify({ ...data, draft: undefined, ready: undefined, good: undefined }), short = all !== null && all.length <= 4000
    throw new No(`${by} changed this since you looked at it, so it was not ${doing}. ${short ? `It is now: ${all}. Put both together, or do it again if yours should stand alone.` : 'Look at it with thing, put both together, and do it again.'}`, 409, { unseen: r.id, ...(short ? { now: seenOf(kind, data) } : {}) })
  }
  /** Does it; a creature that was refused since it had not seen something knows it from the refusal. */
  private knowing<T>(who: Who, fn: () => T): T {
    try { return fn() } catch (err) { if (err instanceof No && typeof err.more.unseen === 'number' && err.more.now) this.knows(err.more.unseen, who, obj(err.more.now)); throw err }
  }
  private touch(id: number): void { this.run('UPDATE boards SET cursor = cursor + 1, changed_at = ? WHERE id = ?', this.now(), id) }
  private note(id: number, who: Who, what: string, item: number | null, label: string, about: number | null = null, was: number | null = null): void {
    this.run('INSERT INTO changes (board_id, at, by, what, item_id, label, about, was) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', id, this.now(), who?.creature ?? YOU, what, item, label.slice(0, 120), about, was)
    this.touch(id)
  }
  private isHere(id: number, who: Who, doing: string, at?: { x: number; y: number }): void {
    this.run('INSERT INTO here VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT DO UPDATE SET at = excluded.at, x = coalesce(excluded.x, x), y = coalesce(excluded.y, y), doing = excluded.doing',
      id, who?.creature ?? YOU, who?.life ?? 0, this.now(), at?.x ?? null, at?.y ?? null, doing)
  }
  /** The person's pointer, or that they are looking: others see who is here. It changes nothing on the whiteboard. */
  pointer(id: unknown, who: Who, at: { x?: unknown; y?: unknown }): void {
    const r = who === null ? this.open(id) : this.mine(id, who)
    this.isHere(r.id as number, who, 'looks', typeof at.x === 'number' && typeof at.y === 'number' ? { x: num(at.x, 'x', -FAR, FAR), y: num(at.y, 'y', -FAR, FAR) } : undefined)
  }
  /** Keeps how it is now, before it changes, when the last kept state is old enough. */
  private keepState(id: number): void {
    const last = this.one('SELECT at FROM states WHERE board_id = ? ORDER BY id DESC LIMIT 1', id)?.at as number | undefined
    if (last !== undefined && this.now() - last < STATE_EVERY) return
    const rows = this.all('SELECT id, kind, x, y, w, h, data, by, life, at, changed_at, changed_by FROM items WHERE board_id = ? AND gone_at IS NULL ORDER BY id', id)
    if (!rows.length) return
    this.run('INSERT INTO states (board_id, at, things, items) VALUES (?, ?, ?, ?)', id, this.now(), rows.length, JSON.stringify(rows))
    this.run('DELETE FROM states WHERE board_id = ? AND id NOT IN (SELECT id FROM states WHERE board_id = ? ORDER BY id DESC LIMIT ?)', id, id, MAX_STATES)
  }

  /** What a thing holds, checked, by its kind. `was`: what it held, when it is changed. */
  private dataOf(kind: ItemKind, d: Record<string, unknown>, board: number, was?: Record<string, unknown>): Record<string, unknown> {
    const v = { ...was, ...d }, text = (max = MAX_NOTE, empty = false) => words(v.text ?? '', max, 'the text', empty)
    const color = (or: typeof COLORS[number]) => oneOf(v.color, COLORS, 'the colour', or)
    switch (kind) {
      case 'note': return { text: text(), color: color('yellow') }
      case 'text': return { text: text(), size: oneOf(v.size, ['small', 'normal', 'large', 'title'] as const, 'the size', 'normal') }
      case 'shape': return { text: text(300, true), shape: oneOf(v.shape, SHAPES, 'the shape', 'box'), color: color('blue') }
      case 'line': {
        const ends = [v.from, v.to].map((e) => {
          if (typeof e !== 'number' || !this.one("SELECT 1 AS y FROM items WHERE id = ? AND board_id = ? AND gone_at IS NULL AND kind NOT IN ('line')", e, board)) throw new No('an arrow goes from one thing on this whiteboard to another: give from and to as their numbers')
          return e
        })
        if (ends[0] === ends[1]) throw new No('an arrow goes from one thing to another')
        return { from: ends[0], to: ends[1], label: v.label === undefined ? '' : words(v.label, 60, 'the label', true), dashed: v.dashed === true }
      }
      case 'picture': {
        if (typeof v.file !== 'string' || !/^[a-f0-9]{24}$/.test(v.file)) throw new No('a picture is a file that was sent: give its id as file')
        return { file: v.file, name: words(v.name ?? 'picture', 200, 'the name'), caption: v.caption === undefined ? '' : words(v.caption, 200, 'the caption', true) }
      }
      case 'doc': return { title: words(v.title, MAX_TITLE, 'the title'), text: text(MAX_DOC, true), draft: typeof v.draft === 'number' ? v.draft : 1 }
      case 'section': return { title: words(v.title, MAX_TITLE, 'the title'), ...(obj(v.ready).at ? { ready: v.ready } : {}) }
      case 'table': {
        const cols = v.cols, rows = v.rows ?? []
        if (!Array.isArray(cols) || cols.length < 1 || cols.length > MAX_COLS || !Array.isArray(rows) || rows.length > MAX_ROWS) throw new No(`a table has 1 to ${MAX_COLS} columns (cols) and up to ${MAX_ROWS} rows`)
        return { title: v.title === undefined ? '' : words(v.title, MAX_TITLE, 'the title', true), cols: cols.map((c) => words(c, 60, 'a column')), rows: rows.map((r) => {
          if (!Array.isArray(r) || r.length > cols.length) throw new No('a row is a list with at most one text for each column')
          return cols.map((_, i) => (r[i] === undefined || r[i] === null ? '' : words(String(r[i]), MAX_CELL, 'a cell', true)))
        }) }
      }
      case 'app': return { title: words(v.title ?? 'App', MAX_TITLE, 'the title'), version: typeof v.version === 'number' ? v.version : 1, size: typeof v.size === 'number' ? v.size : 0 }
      case 'page': {
        if (typeof v.creature !== 'number') throw new No('a page is the page a creature made for itself')
        return { creature: v.creature }
      }
    }
  }
  private label(kind: ItemKind, data: Record<string, unknown>): string {
    const t = kind === 'doc' || kind === 'section' || kind === 'table' || kind === 'app' ? data.title : kind === 'picture' ? data.caption || data.name : kind === 'line' ? data.label : data.text
    return typeof t === 'string' && t ? first(t) : ''
  }
  /** What lies around a thing that grew from `was` makes room for it. */
  private room(board: number, id: number, was: Rect, into?: number): void {
    const all = this.all('SELECT id, kind, x, y, w, h FROM items WHERE board_id = ? AND gone_at IS NULL', board) as unknown as Placed[]
    for (const i of makeRoom(all.map((r) => ({ ...r })), id, was, into)) this.run('UPDATE items SET x = ?, y = ?, w = ?, h = ? WHERE id = ?', i.x, i.y, i.w, i.h, i.id)
  }
  /** Makes every table on it as large as its words need, from the top down. */
  private fitTables(board: number): void {
    for (const { id } of this.all("SELECT id FROM items WHERE board_id = ? AND kind = 'table' AND gone_at IS NULL ORDER BY y, x", board)) {
      const r = this.one('SELECT * FROM items WHERE id = ?', id as number)!, was = { x: r.x as number, y: r.y as number, w: r.w as number, h: r.h as number }, s = tableSize(JSON.parse(r.data as string) as Table, was.w, true)
      this.run('UPDATE items SET w = ?, h = ? WHERE id = ?', s.w, s.h, id as number)
      this.room(board, id as number, was)
    }
  }
  /** A free place for a new thing: in a section, row by row; otherwise to the right of everything. `under`: where the section
   *  is full, under all that lies in it, and the section is to grow. */
  private place(board: number, w: number, h: number, inside: unknown, under = false): { x: number; y: number } {
    const all = this.all("SELECT kind, x, y, w, h FROM items WHERE board_id = ? AND gone_at IS NULL AND kind <> 'line'", board).map((r) => ({ kind: r.kind as string, x: r.x as number, y: r.y as number, w: r.w as number, h: r.h as number }))
    const hits = (x: number, y: number, but?: unknown) => all.some((o) => o !== but && o.kind !== 'section' && x < o.x + o.w + 16 && x + w + 16 > o.x && y < o.y + o.h + 16 && y + h + 16 > o.y)
    if (inside !== undefined) {
      const s = typeof inside === 'number' ? this.one("SELECT x, y, w, h FROM items WHERE id = ? AND board_id = ? AND gone_at IS NULL AND kind = 'section'", inside, board) : undefined
      if (!s) throw new No('in is the number of a section on this whiteboard')
      const sx = s.x as number, sy = s.y as number, sw = s.w as number, sh = s.h as number
      for (let y = sy + 30; y + h <= sy + sh - 20; y += 20) for (let x = sx + 30; x + w <= sx + sw - 20; x += 20) if (!hits(x, y)) return { x, y }
      if (under) return { x: sx + 30, y: Math.max(sy + 30, ...all.filter((o) => o.kind !== 'section' && o.x < sx + sw && o.x + o.w > sx && o.y >= sy && o.y < sy + sh).map((o) => o.y + o.h + 24)) }
      throw new No('that section is full: make it larger (w, h), or put this somewhere else', 409)
    }
    if (!all.length) return { x: 60, y: 200 }
    const top = Math.min(...all.map((o) => o.y)), right = Math.max(...all.map((o) => o.x + o.w))
    return { x: right + 60, y: top }
  }
  /** Puts a thing on it. Without x and y it finds a free place, inside the section `in` when that is given. */
  put(id: unknown, who: Who, d: Record<string, unknown>): Item {
    return this.tx(() => {
      const b = this.mine(id, who), bid = b.id as number
      const kind = oneOf(d.kind, KINDS.filter((k) => k !== 'page' || who === null), 'kind')
      if (kind !== 'page') this.hands(b, who)
      if ((this.one('SELECT count(*) AS c FROM items WHERE board_id = ? AND gone_at IS NULL', bid)!.c as number) >= MAX_ITEMS) throw new No(`a whiteboard holds up to ${MAX_ITEMS} things; take some away first`, 409)
      const html = kind === 'app' ? pageOf(d.html) : ''
      const data = this.dataOf(kind, kind === 'app' ? { title: d.title, size: html.length } : d, bid)
      // an answer that was lost on its way makes a creature send the same again: that is no second one
      if (who !== null && ['note', 'doc', 'table', 'app'].includes(kind)) {
        const twin = this.all('SELECT * FROM items WHERE board_id = ? AND kind = ? AND by = ? AND life = ? AND at > ? AND gone_at IS NULL', bid, kind, who.creature, who.life, this.now() - AGAIN)
          .find((t) => t.data === JSON.stringify(data) && (d.x === undefined || t.x === d.x) && (d.y === undefined || t.y === d.y) && (kind !== 'app' || this.one('SELECT text FROM drafts WHERE item_id = ? AND n = 1', t.id as number)?.text === html))
        if (twin) return this.item(twin)
      }
      const asked = { w: kind === 'line' ? 0 : d.w === undefined ? SIZE[kind][0] : num(d.w, 'w', 40, 8000), h: kind === 'line' ? 0 : d.h === undefined ? SIZE[kind][1] : num(d.h, 'h', 30, 8000) }
      // a table is as large as its words need, whatever was asked for
      const { w, h } = kind === 'table' ? tableSize(data as Table, d.w === undefined ? 0 : asked.w, true) : asked
      const at = kind === 'line' ? { x: 0, y: 0 } : d.x !== undefined && d.y !== undefined ? { x: num(d.x, 'x', -FAR, FAR), y: num(d.y, 'y', -FAR, FAR) } : this.place(bid, w, h, d.in, kind === 'table')
      this.keepState(bid)
      const now = this.now(), me = who?.creature ?? YOU
      const iid = Number(this.run('INSERT INTO items (id, board_id, kind, x, y, w, h, data, by, life, at, changed_at, changed_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', this.next('items'), bid, kind, at.x, at.y, w, h, JSON.stringify(data), me, who?.life ?? 0, now, now, me))
      if (kind === 'table') this.room(bid, iid, { ...at, w: Math.min(w, asked.w), h: Math.min(h, asked.h) }, d.x === undefined && typeof d.in === 'number' ? d.in : undefined)
      if (kind === 'doc') this.run('INSERT INTO drafts VALUES (?, 1, ?, ?, ?, ?)', iid, data.title as string, data.text as string, me, now)
      if (kind === 'app') this.run('INSERT INTO drafts VALUES (?, 1, ?, ?, ?, ?)', iid, data.title as string, html, me, now)
      this.knows(iid, who, seenOf(kind, data))
      this.note(bid, who, 'put', iid, `${NAMES[kind]}${this.label(kind, data) ? `: ${this.label(kind, data)}` : ''}`)
      this.isHere(bid, who, `puts ${NAMES[kind]}`, kind === 'line' ? undefined : { x: at.x + w / 2, y: at.y + h / 2 })
      return this.item(this.one('SELECT * FROM items WHERE id = ?', iid)!)
    })
  }
  private thing(board: number, item: unknown): Row {
    const r = typeof item === 'number' ? this.one('SELECT * FROM items WHERE id = ? AND board_id = ? AND gone_at IS NULL', item, board) : undefined
    if (!r) throw new No('there is no such thing on this whiteboard', 404)
    return r
  }
  /** Moves a thing, makes it another size, or changes what it holds. A document whose words change gets a new draft when
   *  `draft: true` is given; the earlier ones are kept. What somebody else wrote meanwhile is never lost: a creature is known by
   *  what it looked at, the person's page sends as `saw` how it was when they began. A table is put together cell by cell; words of
   *  the person in a document become the next draft; anything else is refused, with who it was. */
  alter(id: unknown, who: Who, item: unknown, d: Record<string, unknown>): Item {
    return this.knowing(who, () => this.tx(() => {
      const b = this.mine(id, who), bid = b.id as number, r = this.thing(bid, item), kind = r.kind as ItemKind, iid = r.id as number
      this.hands(b, who)
      const { x, y, w, h, draft: asDraft, kind: _k, in: _in, html, saw, ...given } = d
      let rest = given, draft = asDraft, beside: By | undefined
      const moved = x !== undefined || y !== undefined || w !== undefined || h !== undefined, told = Object.keys(rest).length > 0 || html !== undefined
      if (!moved && !told) throw new No('say what should change')
      if (kind === 'page' && told) throw new No('this page is as its creature left it; it can only be moved')
      this.keepState(bid)
      const was = JSON.parse(r.data as string) as Record<string, unknown>, now = this.now(), me = who?.creature ?? YOU
      let data = was
      const seen = who === null ? (typeof saw === 'object' && saw !== null ? seenOf(kind, obj(saw)) : undefined) : this.known(iid, who)
      if (told && kind === 'app') {
        if (html !== undefined && who !== null && this.writer(r) !== me && seen?.version !== was.version) this.unseen(r, 'changed')
      } else if (told && seen) {
        const m = meanwhile(kind, seen, rest, was)
        if (!m.over) rest = m.write
        else if (who !== null) this.unseen(r, 'changed')
        else if (kind === 'doc') { draft = true; beside = this.by(this.one('SELECT by FROM drafts WHERE item_id = ? AND n = ?', iid, was.draft as number)?.by ?? r.changed_by) }
        else throw new No(`${this.writer(r) === YOU ? 'You' : this.people.name(this.writer(r)) ?? 'Somebody'} changed it meanwhile.`, 409, { meanwhile: true })
      }
      // one that never read a document writes over nobody else's words
      if (kind === 'doc' && who !== null && rest.text !== undefined && seen?.text === undefined && rest.text !== was.text && was.text !== '' && this.one('SELECT by FROM drafts WHERE item_id = ? AND n = ?', iid, was.draft as number)?.by !== me) this.unseen(r, 'changed')
      if (html !== undefined && kind !== 'app') throw new No('only an app has html')
      if (told && kind === 'app') {
        // every change of the page is a version of its own, and the earlier ones are kept
        const page = html === undefined ? null : pageOf(html), old = page === null && rest.version !== undefined ? this.one('SELECT n, length(text) AS size FROM drafts WHERE item_id = ? AND n = ?', iid, typeof rest.version === 'number' ? rest.version : -1) : undefined
        if (page === null && rest.version !== undefined && !old) throw new No('there is no such version of this app', 404)
        const n = page === null ? (old?.n as number | undefined) ?? was.version as number : (this.one('SELECT max(n) AS n FROM drafts WHERE item_id = ?', iid)!.n as number) + 1
        data = this.dataOf(kind, { title: rest.title ?? was.title, version: n, size: page === null ? (old?.size as number | undefined) ?? was.size : page.length }, bid)
        if (page !== null) {
          this.run('INSERT INTO drafts VALUES (?, ?, ?, ?, ?, ?)', iid, n, data.title as string, page, me, now)
          this.run('DELETE FROM drafts WHERE item_id = ? AND n <= ?', iid, n - MAX_VERSIONS)
        }
      } else if (told) {
        data = this.dataOf(kind, kind === 'section' ? { ...rest, ready: was.ready } : rest, bid, was)
        if (kind === 'doc' && (data.text !== was.text || data.title !== was.title)) {
          const n = draft === true ? (was.draft as number) + 1 : was.draft as number
          data.draft = n
          this.run('INSERT INTO drafts VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT DO UPDATE SET title = excluded.title, text = excluded.text, by = excluded.by, at = excluded.at', iid, n, data.title as string, data.text as string, me, now)
        }
      }
      if (told) this.knows(iid, who, kind === 'doc' && rest.text === undefined ? { title: data.title } : seenOf(kind, data))
      const nx = x === undefined ? r.x as number : num(x, 'x', -FAR, FAR), ny = y === undefined ? r.y as number : num(y, 'y', -FAR, FAR)
      let nw = kind === 'line' || w === undefined ? r.w as number : num(w, 'w', 40, 8000), nh = kind === 'line' || h === undefined ? r.h as number : num(h, 'h', 30, 8000)
      // the person may make a table as narrow as its words allow; the height always follows
      if (kind === 'table') { const s = tableSize(data as Table, nw, who !== null && (told || w !== undefined)); nw = s.w; nh = s.h }
      // what lies in a section goes with it
      if (kind === 'section' && (nx !== r.x || ny !== r.y)) {
        this.run("UPDATE items SET x = x + ?, y = y + ? WHERE board_id = ? AND gone_at IS NULL AND kind NOT IN ('section', 'line') AND x >= ? AND y >= ? AND x + w <= ? AND y + h <= ?",
          nx - (r.x as number), ny - (r.y as number), bid, r.x as number, r.y as number, (r.x as number) + (r.w as number), (r.y as number) + (r.h as number))
      }
      this.run('UPDATE items SET x = ?, y = ?, w = ?, h = ?, data = ?, changed_at = ?, changed_by = ? WHERE id = ?', nx, ny, nw, nh, JSON.stringify(data), now, me, iid)
      if (kind === 'table') this.room(bid, iid, { x: nx, y: ny, w: r.w as number, h: r.h as number })
      // many small moves by one hand are one line in what changed, until somebody else has read that line
      const last = this.one('SELECT n, by, what, item_id FROM changes WHERE board_id = ? ORDER BY n DESC LIMIT 1', bid)
      const what = told ? 'changed' : 'moved'
      if (last && last.by === me && last.what === what && last.item_id === iid && !this.one('SELECT 1 AS y FROM seen WHERE board_id = ? AND who <> ? AND n >= ?', bid, me, last.n as number)) { this.run('UPDATE changes SET at = ? WHERE n = ?', now, last.n as number); this.touch(bid) }
      else this.note(bid, who, what, iid, `${NAMES[kind]}${this.label(kind, data) ? `: ${this.label(kind, data)}` : ''}`)
      this.isHere(bid, who, told ? `changes ${NAMES[kind]}` : `moves ${NAMES[kind]}`, kind === 'line' ? undefined : { x: nx + nw / 2, y: ny + nh / 2 })
      return { ...this.item(this.one('SELECT * FROM items WHERE id = ?', iid)!), ...(beside ? { beside } : {}) }
    }))
  }
  /** Takes a thing away, with the arrows that went to it. "As it was" can bring it back. */
  remove(id: unknown, who: Who, item: unknown): void {
    this.knowing(who, () => this.tx(() => {
      const b = this.mine(id, who), bid = b.id as number, r = this.thing(bid, item), kind = r.kind as ItemKind, iid = r.id as number
      this.hands(b, who)
      if (kind === 'page' && who !== null) throw new No('only your person can take this page away')
      if (who !== null && kind !== 'line' && this.writer(r) !== who.creature) {
        const seen = this.known(iid, who), is = seenOf(kind, JSON.parse(r.data as string) as Record<string, unknown>)
        if (seen && Object.keys(is).some((k) => seen[k] !== undefined && !same(seen[k], is[k]))) this.unseen(r, 'taken away')
      }
      this.keepState(bid)
      const now = this.now()
      this.run('UPDATE items SET gone_at = ? WHERE id = ?', now, iid)
      this.run("UPDATE items SET gone_at = ? WHERE board_id = ? AND gone_at IS NULL AND kind = 'line' AND (json_extract(data, '$.from') = ? OR json_extract(data, '$.to') = ?)", now, bid, iid, iid)
      const data = JSON.parse(r.data as string) as Record<string, unknown>
      this.note(bid, who, 'removed', null, `${NAMES[kind]}${this.label(kind, data) ? `: ${this.label(kind, data)}` : ''}`)
      this.isHere(bid, who, `takes ${NAMES[kind]} away`)
    }))
  }
  /** Puts back a thing that was taken away, with the arrows that went with it: what "Undo" does. */
  putBack(id: unknown, who: Who, item: unknown): Item {
    return this.tx(() => {
      const b = this.mine(id, who), bid = b.id as number
      this.hands(b, who)
      const r = typeof item === 'number' ? this.one('SELECT * FROM items WHERE id = ? AND board_id = ?', item, bid) : undefined
      if (!r) throw new No('there is no such thing on this whiteboard', 404)
      if (r.gone_at === null) return this.item(r)
      if ((this.one('SELECT count(*) AS c FROM items WHERE board_id = ? AND gone_at IS NULL', bid)!.c as number) >= MAX_ITEMS) throw new No(`a whiteboard holds up to ${MAX_ITEMS} things; take some away first`, 409)
      const kind = r.kind as ItemKind, iid = r.id as number, data = JSON.parse(r.data as string) as Record<string, unknown>
      const lies = (n: unknown): boolean => this.one('SELECT 1 AS y FROM items WHERE id = ? AND board_id = ? AND gone_at IS NULL', n as number, bid) !== undefined
      if (kind === 'line' && !(lies(data.from) && lies(data.to))) throw new No('what this arrow went to is no longer here', 409)
      this.keepState(bid)
      this.run('UPDATE items SET gone_at = NULL WHERE id = ?', iid)
      if (kind !== 'line') {
        for (const l of this.all("SELECT id, data FROM items WHERE board_id = ? AND gone_at = ? AND kind = 'line' AND (json_extract(data, '$.from') = ? OR json_extract(data, '$.to') = ?)", bid, r.gone_at as number, iid, iid)) {
          const d = JSON.parse(l.data as string) as Record<string, unknown>
          if (lies(d.from) && lies(d.to)) this.run('UPDATE items SET gone_at = NULL WHERE id = ?', l.id as number)
        }
      }
      this.note(bid, who, 'returned', iid, `${NAMES[kind]}${this.label(kind, data) ? `: ${this.label(kind, data)}` : ''}`)
      return this.item(this.one('SELECT * FROM items WHERE id = ?', iid)!)
    })
  }
  /** The drafts of a document, the newest first. */
  drafts(id: unknown, who: Who, item: unknown): { n: number; title: string; text: string; by: By; at: number }[] {
    const b = who === null ? this.board(id) : this.mine(id, who), r = this.thing(b.id as number, item)
    if (r.kind !== 'doc' && r.kind !== 'app') throw new No('only a document has drafts, and an app its versions')
    // the page of an app is never handed out as words to show: it is run, closed in
    return this.all('SELECT * FROM drafts WHERE item_id = ? ORDER BY n DESC', r.id as number).map((d) => ({ n: d.n as number, title: d.title as string, text: r.kind === 'app' ? '' : d.text as string, by: this.by(d.by), at: d.at as number }))
  }
  /** What was made in an app and kept by it: any JSON, as text, and how often it was kept. It belongs to the app, whichever version runs. */
  appState(id: unknown, who: Who, item: unknown): { state: string | null; rev: number } {
    const b = who === null ? this.board(id) : this.mine(id, who), r = this.thing(b.id as number, item)
    if (r.kind !== 'app') throw new No('only an app keeps a state')
    const s = this.one('SELECT state, rev FROM app_states WHERE item_id = ?', r.id as number)
    return { state: (s?.state as string | undefined) ?? null, rev: (s?.rev as number | undefined) ?? 0 }
  }
  /** Keeps it. `saw`: what the person's app had last been given, by its count. Theirs stands, and one whose change is gone by it is told;
   *  a creature is refused when it has not seen what is kept. The person's app keeps as they work, which is no news; when a creature sets it, those who look see it change. */
  setAppState(id: unknown, who: Who, item: unknown, state: unknown, saw?: unknown): number {
    return this.tx(() => {
      const b = this.mine(id, who), bid = b.id as number, r = this.thing(bid, item)
      if (r.kind !== 'app') throw new No('only an app keeps a state')
      let text: string | undefined
      if (who === null) text = JSON.stringify(state)
      else { if (typeof state !== 'string') throw new No('give the state as JSON text'); try { text = JSON.stringify(JSON.parse(state)) } catch { throw new No('the state of an app is JSON: this could not be read as JSON') } }
      if (text === undefined) throw new No('the state of an app is JSON')
      if (text.length > MAX_KEPT) throw new No(`an app keeps at most ${MAX_KEPT} characters; this is ${text.length}`)
      const had = this.one('SELECT state, rev, by FROM app_states WHERE item_id = ?', r.id as number), rev = ((had?.rev as number | undefined) ?? 0) + 1
      if (who !== null && had && had.by !== who.creature && had.state !== text && this.known(r.id as number, who)?.rev !== had.rev) throw new No(`${had.by === YOU ? 'Your person' : this.people.name(had.by as number) ?? 'Another one'} changed what is kept in this app since you looked at it, so yours was not kept. Look at it with thing, put both together, and do it again.`, 409)
      if (who === null && had && had.by !== YOU && typeof saw === 'number' && saw < (had.rev as number) && had.state !== text) for (const l of this.membersOf(bid)) if (l.creature === had.by) this.tell(l, { board: bid, title: b.title as string, text: `What you had set in the app ${JSON.stringify((JSON.parse(r.data as string) as { title: string }).title)} (number ${r.id}) of the whiteboard ${JSON.stringify(b.title)} was lost: your person was using it at that moment, and theirs was kept. Look at it before you set it again.`, wakes: false })
      this.knows(r.id as number, who, { rev })
      this.run('INSERT INTO app_states VALUES (?, ?, ?, ?, ?) ON CONFLICT DO UPDATE SET state = excluded.state, rev = excluded.rev, by = excluded.by, at = excluded.at', r.id as number, text, rev, who?.creature ?? YOU, this.now())
      if (who !== null) { this.note(bid, who, 'changed', r.id as number, `what is in the app: ${(JSON.parse(r.data as string) as { title: string }).title}`); this.isHere(bid, who, 'changes what is in an app') }
      return rev
    })
  }
  /** The page of an app as it was at one version; without one, as it is now. Null when there is none. */
  appPage(id: unknown, who: Who, item: unknown, version?: number): { version: number; html: string } | null {
    const b = who === null ? this.board(id) : this.mine(id, who), r = this.thing(b.id as number, item)
    if (r.kind !== 'app') return null
    const n = version ?? ((JSON.parse(r.data as string) as { version: number }).version)
    const d = this.one('SELECT n, text FROM drafts WHERE item_id = ? AND n = ?', r.id as number, n) ?? (version === undefined ? this.one('SELECT n, text FROM drafts WHERE item_id = ? ORDER BY n DESC LIMIT 1', r.id as number) : undefined)
    return d ? { version: d.n as number, html: d.text as string } : null
  }

  // ---- comments, and what is ready
  private name(who: Who): string { return who ? this.people.name(who.creature) ?? 'Another one' : 'Your person' }
  /** Tells those on it, but for the one who did it. `wake`: these are woken for it, and hear `toWoken` too; the others read it when they are next awake. */
  private say(b: Row, from: Who, text: string, wake: (l: Life) => boolean, toWoken = ''): void {
    for (const l of this.membersOf(b.id as number)) if (l.creature !== from?.creature) { const wakes = wake(l); this.tell(l, { board: b.id as number, title: b.title as string, text: wakes ? text + toWoken : text, wakes }) }
  }
  /** Those a text names with @, among those on it; with @all or @everyone, all of them. */
  private named(bid: number, text: string): Set<number> {
    const on = this.membersOf(bid), out = new Set<number>()
    if (/(^|\s)@(all|everyone)\b/i.test(text)) return new Set(on.map((l) => l.creature))
    for (const l of on) { const n = this.people.name(l.creature); if (n && text.toLowerCase().includes(`@${n.toLowerCase()}`)) out.add(l.creature) }
    return out
  }
  /** A comment: on a thing, at a place, or as an answer in a thread. One of the person's wakes whoever it names with @, and in a
   *  thread whoever wrote there; where that is nobody, the one it concerns most, so that somebody answers. What a creature writes wakes nobody, or two could keep each other awake for ever.
   *  `asks`: a creature's question to the person, which waits for them. `mute`: those who may not comment here, so cannot answer. */
  comment(id: unknown, who: Who, d: { item?: unknown; x?: unknown; y?: unknown; thread?: unknown; text?: unknown; asks?: unknown }, mute: number[] = []): Commented {
    return this.tx(() => {
      const b = this.mine(id, who), bid = b.id as number, text = words(d.text, MAX_COMMENT, 'the comment'), now = this.now(), me = who?.creature ?? YOU
      this.hands(b, who)
      const twin = who === null ? undefined : this.one('SELECT root FROM comments c WHERE NOT EXISTS (SELECT 1 FROM comments o WHERE o.root = c.root AND o.id > c.id) AND board_id = ? AND by = ? AND life = ? AND text = ? AND at > ? AND (root = ? OR (? IS NULL AND root = id AND item_id IS ?)) ORDER BY id DESC LIMIT 1', bid, me, who?.life ?? 0, text, now - AGAIN, typeof d.thread === 'number' ? d.thread : null, typeof d.thread === 'number' ? d.thread : null, typeof d.item === 'number' ? d.item : null)
      // the same words again on the same thing: the answer to the first was lost on its way
      if (twin) return { ...this.threads(bid).find((t) => t.id === twin.root)!, told: [] }
      let root: number, on: Row | undefined
      const wake = this.named(bid, text)
      if (d.thread !== undefined) {
        const t = typeof d.thread === 'number' ? this.one('SELECT * FROM comments WHERE id = ? AND board_id = ? AND id = root', d.thread, bid) : undefined
        if (!t) throw new No('there is no such thread of comments here', 404)
        root = t.id as number
        this.run('INSERT INTO comments (id, board_id, root, item_id, x, y, by, life, text, at, asks) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', this.next('comments'), bid, root, t.item_id as number | null, t.x as number, t.y as number, me, who?.life ?? 0, text, now, who !== null && d.asks === true ? 1 : 0)
        // the person's answer is what a question waited for
        if (who === null) { this.run('UPDATE comments SET asks = 0 WHERE id = ?', root); for (const c of this.all('SELECT DISTINCT by FROM comments WHERE root = ? AND by <> 0', root)) wake.add(c.by as number) }
        else if (d.asks === true) this.run('UPDATE comments SET asks = 1, done_at = NULL WHERE id = ?', root)
        on = t.item_id === null ? undefined : this.one('SELECT * FROM items WHERE id = ?', t.item_id as number)
      } else {
        on = d.item === undefined ? undefined : this.thing(bid, d.item)
        const x = on ? 0 : num(d.x ?? 0, 'x', -FAR, FAR), y = on ? 0 : num(d.y ?? 0, 'y', -FAR, FAR)
        root = Number(this.run('INSERT INTO comments (id, board_id, root, item_id, x, y, by, life, text, at, asks) VALUES (?, ?, 0, ?, ?, ?, ?, ?, ?, ?, ?)', this.next('comments'), bid, on ? on.id as number : null, x, y, me, who?.life ?? 0, text, now, who !== null && d.asks === true ? 1 : 0))
        this.run('UPDATE comments SET root = id WHERE id = ?', root)
      }
      const members = this.membersOf(bid)
      if (who === null && !members.some((l) => wake.has(l.creature))) { const one = this.concerned(b, on, members.filter((l) => !mute.includes(l.creature))); if (one !== undefined) wake.add(one) }
      const about = on ? `${NAMES[on.kind as ItemKind]}${this.label(on.kind as ItemKind, JSON.parse(on.data as string) as Record<string, unknown>) ? ` ${JSON.stringify(this.label(on.kind as ItemKind, JSON.parse(on.data as string) as Record<string, unknown>))}` : ''} (number ${on.id})` : 'the whiteboard'
      this.note(bid, who, 'commented', on ? on.id as number : null, first(text))
      this.isHere(bid, who, 'comments')
      this.say(b, who, `${this.name(who)} commented on ${about} of the whiteboard ${JSON.stringify(b.title)} (thread ${root}): ${text}`, (l) => who === null && wake.has(l.creature),
        `\nAnswer in that thread: whiteboard with do: comment, board: ${bid}, thread: ${root}. If something on the whiteboard should change, change it and say there what you did.`)
      return { ...this.threads(bid).find((t) => t.id === root)!, told: who === null ? members.filter((l) => wake.has(l.creature)).map((l) => l.creature) : [] }
    })
  }
  /** Whom a comment that names nobody is for: who changed the thing last, who put it, who made the whiteboard, or else the first on it. */
  private concerned(b: Row, on: Row | undefined, may: Life[]): number | undefined {
    return [on?.changed_by, on?.by, b.own, b.by].map((c) => may.find((l) => l.creature === c)?.creature).find((c) => c !== undefined) ?? may[0]?.creature
  }
  /** A thread is settled, or open again. */
  settle(id: unknown, who: Who, thread: unknown, done: unknown): void {
    this.tx(() => {
      const b = this.mine(id, who), t = typeof thread === 'number' ? this.one('SELECT id FROM comments WHERE id = ? AND board_id = ? AND id = root', thread, b.id as number) : undefined
      if (!t) throw new No('there is no such thread of comments here', 404)
      this.run('UPDATE comments SET done_at = ?, asks = CASE WHEN ? THEN 0 ELSE asks END WHERE id = ?', done === false ? null : this.now(), done === false ? 0 : 1, t.id as number)
      this.touch(b.id as number)
    })
  }
  /** What the person asks of those on it, from the whiteboard: it wakes those it is for (`to`, or all). */
  ask(id: unknown, d: { text?: unknown; to?: unknown; item?: unknown }): { told: number[] } {
    return this.tx(() => {
      const b = this.open(id), bid = b.id as number, text = words(d.text, MAX_ASK, 'what you ask'), on = this.membersOf(bid)
      this.hands(b, null)
      if (!on.length) throw new No('nobody is on this whiteboard; put somebody on it first', 409)
      if (d.to !== undefined && (!Array.isArray(d.to) || d.to.some((i) => !on.some((l) => l.creature === i)))) throw new No('to names creatures that are on this whiteboard')
      const named = this.named(bid, text), to = d.to !== undefined ? on.filter((l) => (d.to as number[]).includes(l.creature)) : named.size ? on.filter((l) => named.has(l.creature)) : on
      const thing = d.item === undefined ? undefined : this.thing(bid, d.item)
      const about = thing ? ` about ${NAMES[thing.kind as ItemKind]} number ${thing.id}` : ''
      this.note(bid, null, 'asked', thing ? thing.id as number : null, first(text))
      for (const l of on) {
        const mine = to.includes(l)
        this.tell(l, { board: bid, title: b.title as string, text: `Your person asks ${mine ? (to.length === 1 ? 'you' : `${to.length === on.length ? 'everyone' : to.map((t) => this.people.name(t.creature)).join(', ')}`) : to.map((t) => this.people.name(t.creature)).join(', ')}${about} on the whiteboard ${JSON.stringify(b.title)}: ${text}`, wakes: mine })
      }
      return { told: to.map((l) => l.creature) }
    })
  }
  /** A creature says that a section is ready for its person to look at. */
  ready(id: unknown, who: Life, item: unknown, note?: unknown): Item {
    return this.tx(() => {
      const b = this.mine(id, who), bid = b.id as number, r = this.thing(bid, item)
      if (r.kind !== 'section') throw new No('only a section can be said to be ready: put what is ready into one')
      const data = JSON.parse(r.data as string) as Record<string, unknown>
      data.ready = { by: who.creature, life: who.life, at: this.now(), ...(note === undefined ? {} : { note: words(note, 300, 'the note', true) }) }
      this.run('UPDATE items SET data = ?, changed_at = ?, changed_by = ? WHERE id = ?', JSON.stringify(data), this.now(), who.creature, r.id as number)
      this.note(bid, who, 'ready', r.id as number, data.title as string)
      this.isHere(bid, who, 'says a section is ready')
      return this.item(this.one('SELECT * FROM items WHERE id = ?', r.id as number)!)
    })
  }
  /** The person's answer to a section that was said to be ready: it is good, or what should change. Both wake the one who said so. */
  answer(id: unknown, item: unknown, d: { ok?: unknown; text?: unknown }): Item {
    return this.tx(() => {
      const b = this.open(id), bid = b.id as number, r = this.thing(bid, item), data = JSON.parse(r.data as string) as Record<string, unknown>, ready = obj(data.ready)
      this.hands(b, null)
      if (r.kind !== 'section' || typeof ready.by !== 'number') throw new No('nothing here waits for your answer', 409)
      if (typeof d.ok !== 'boolean') throw new No('ok is true or false')
      const text = d.ok ? (d.text === undefined ? '' : words(d.text, MAX_ASK, 'your words', true)) : words(d.text, MAX_ASK, 'what should change')
      delete data.ready
      if (d.ok) data.good = { at: this.now() }; else delete data.good
      this.run('UPDATE items SET data = ?, changed_at = ?, changed_by = 0 WHERE id = ?', JSON.stringify(data), this.now(), r.id as number)
      this.note(bid, null, d.ok ? 'good' : 'back', r.id as number, data.title as string)
      const said = `Your person looked at the section ${JSON.stringify(data.title)} (number ${r.id}) of the whiteboard ${JSON.stringify(b.title)}: ${d.ok ? `it looks good${text ? `. ${text}` : ''}` : `they ask for changes: ${text}`}`
      this.say(b, null, said, (l) => l.creature === ready.by)
      return this.item(this.one('SELECT * FROM items WHERE id = ?', r.id as number)!)
    })
  }

  // ---- as it was
  states(id: unknown): StateView[] {
    const b = this.board(id)
    return this.all('SELECT id, at, things FROM states WHERE board_id = ? ORDER BY id DESC', b.id as number).map((s) => ({ id: s.id as number, at: s.at as number, things: s.things as number }))
  }
  /** What lay on it then. */
  state(id: unknown, state: unknown): { at: number; items: Item[] } {
    const b = this.board(id), s = typeof state === 'number' ? this.one('SELECT * FROM states WHERE id = ? AND board_id = ?', state, b.id as number) : undefined
    if (!s) throw new No('there is no such earlier state', 404)
    return { at: s.at as number, items: (JSON.parse(s.items as string) as Row[]).map((r) => this.item(r)) }
  }
  /** Puts an earlier state back. How it is now is kept first, so this can be undone the same way. */
  back(id: unknown, state: unknown): void {
    this.tx(() => {
      const b = this.open(id), bid = b.id as number, s = typeof state === 'number' ? this.one('SELECT * FROM states WHERE id = ? AND board_id = ?', state, bid) : undefined
      this.hands(b, null)
      if (!s) throw new No('there is no such earlier state', 404)
      const now = this.now(), rows = this.all('SELECT id, kind, x, y, w, h, data, by, life, at, changed_at, changed_by FROM items WHERE board_id = ? AND gone_at IS NULL ORDER BY id', bid)
      if (rows.length) this.run('INSERT INTO states (board_id, at, things, items) VALUES (?, ?, ?, ?)', bid, now, rows.length, JSON.stringify(rows))
      this.run('UPDATE items SET gone_at = ? WHERE board_id = ? AND gone_at IS NULL', now, bid)
      for (const r of JSON.parse(s.items as string) as Row[]) {
        this.run('INSERT INTO items (id, board_id, kind, x, y, w, h, data, by, life, at, changed_at, changed_by, gone_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL) ON CONFLICT (id) DO UPDATE SET x = excluded.x, y = excluded.y, w = excluded.w, h = excluded.h, data = excluded.data, changed_at = excluded.changed_at, changed_by = excluded.changed_by, gone_at = NULL',
          r.id as number, bid, r.kind as string, r.x as number, r.y as number, r.w as number, r.h as number, r.data as string, r.by as number, r.life as number, r.at as number, r.changed_at as number, r.changed_by as number)
      }
      this.fitTables(bid)
      this.note(bid, null, 'put back', null, `as it was at ${new Date(s.at as number).toISOString().slice(0, 16).replace('T', ' ')}`)
    })
  }

  /** The name of a picture for one who is on the whiteboard it lies on; null for anybody else. */
  lends(file: string, by: Life): string | null {
    const r = this.one("SELECT json_extract(i.data, '$.name') AS name FROM items i JOIN members m ON m.board_id = i.board_id JOIN boards b ON b.id = i.board_id WHERE i.kind = 'picture' AND i.gone_at IS NULL AND b.closed_at IS NULL AND json_extract(i.data, '$.file') = ? AND m.creature = ? AND m.life = ? LIMIT 1", file, by.creature, by.life)
    return (r?.name as string | undefined) ?? null
  }
  /** Whether the page a creature made for itself was ever laid on this one: once taken away, it stays away. */
  hadPage(id: number): boolean { return this.one("SELECT 1 AS y FROM items WHERE board_id = ? AND kind = 'page' LIMIT 1", id) !== undefined }
  /** Whether a file is a picture on some whiteboard: then the person's page may show it. */
  shows(file: string): boolean { return this.one("SELECT 1 AS y FROM items WHERE kind = 'picture' AND json_extract(data, '$.file') = ? LIMIT 1", file) !== undefined }

  // ---- as a creature reads it
  /** A whiteboard in words, for one that cannot see it: what lies where, in which section, and what was said. */
  told(id: unknown, who: Life): string {
    const v = this.get(id, who)!, reader = who, read: [number, Record<string, unknown>][] = [], lines: string[] = []
    const inside = (i: Item) => v.items.find((s) => s.kind === 'section' && i.kind !== 'section' && i.x >= s.x && i.y >= s.y && i.x + i.w <= s.x + s.w && i.y + i.h <= s.y + s.h)
    const one = (i: Item): string => {
      const d = i.data, who = i.by.creature === null ? 'your person' : i.by.name ?? 'another one', at = i.kind === 'line' ? '' : ` at ${Math.round(i.x)},${Math.round(i.y)} size ${Math.round(i.w)}x${Math.round(i.h)}`
      const body = i.kind === 'note' ? `note (${d.color}): ${d.text}` : i.kind === 'text' ? `text: ${d.text}` : i.kind === 'shape' ? `${d.shape}: ${d.text}` : i.kind === 'line' ? `arrow from ${d.from} to ${d.to}${d.label ? ` (${d.label})` : ''}`
        : i.kind === 'picture' ? `picture ${JSON.stringify(d.name)}${d.caption ? `: ${d.caption}` : ''} (file ${d.file})` : i.kind === 'doc' ? `document ${JSON.stringify(d.title)}, draft ${d.draft}, ${(d.text as string).length} characters (read it with whiteboard_look and thing)`
        : i.kind === 'table' ? `table ${JSON.stringify(d.title)}: ${(d.cols as string[]).join(' | ')}${(d.rows as string[][]).map((r) => `\n      ${r.join(' | ')}`).join('')}` : i.kind === 'page' ? 'a page its creature made for itself' : i.kind === 'app' ? `app ${JSON.stringify(d.title)}, version ${d.version}, ${d.size} characters of HTML (read it with look and thing)` : ''
      // of a document only its name is told here, and of an app that it is there
      if (i.kind === 'doc') read.push([i.id, { title: d.title }]); else if (i.kind !== 'app' && i.kind !== 'page') read.push([i.id, seenOf(i.kind, d)])
      return `  [${i.id}] ${body}${at}, by ${who}`
    }
    lines.push(`Whiteboard ${v.id}: ${JSON.stringify(v.title)}${v.about ? ` (${v.about})` : ''}. On it: ${v.members.map((m) => m.name ?? `number ${m.creature}`).join(', ') || 'nobody'} and your person.`)
    const sections = v.items.filter((i) => i.kind === 'section'), loose = v.items.filter((i) => i.kind !== 'section' && !inside(i))
    for (const s of sections) {
      const r = obj(s.data.ready)
      lines.push(`Section [${s.id}] ${JSON.stringify(s.data.title)} at ${Math.round(s.x)},${Math.round(s.y)} size ${Math.round(s.w)}x${Math.round(s.h)}${typeof r.by === 'number' ? ' (said to be ready; your person has not answered yet)' : s.data.good ? ' (your person said it looks good)' : ''}:`)
      const in_ = v.items.filter((i) => inside(i) === s)
      lines.push(...(in_.length ? in_.map(one) : ['  nothing yet']))
    }
    if (loose.length) lines.push(sections.length ? 'In no section:' : 'On it:', ...loose.map(one))
    if (!v.items.length) lines.push('Nothing lies on it yet.')
    const open = v.threads.filter((t) => !t.done)
    if (open.length) lines.push('Comments:', ...open.map((t) => `  thread ${t.id}${t.item === null ? '' : ` on [${t.item}]`}${this.threadTold(t)}`))
    this.tx(() => { for (const [n, seen] of read) this.knows(n, reader, seen) })
    return lines.join('\n')
  }
  private threadTold(t: Thread): string { return `${t.asks ? ' (waits for your person)' : ''}: ${t.words.map((w) => `${w.by.creature === null ? 'your person' : w.by.name ?? 'another one'}: ${w.text}`).join(' / ')}` }
  /** What was said on a thing and is not settled. */
  private saidOn(bid: number, item: number): string {
    const l = this.threads(bid).filter((t) => t.item === item && !t.done)
    return l.length ? `\n\nComments on it (no part of its words):\n${l.map((t) => `  thread ${t.id}${this.threadTold(t)}`).join('\n')}` : ''
  }
  /** One thing whole, as a document's words. */
  thingTold(id: unknown, who: Life, item: unknown): string {
    const b = this.mine(id, who), i = this.item(this.thing(b.id as number, item))
    if (i.kind === 'app') {
      const { state: kept, rev } = this.appState(id, who, item)
      this.knows(i.id, who, { ...seenOf('app', i.data), rev })
      return `App [${i.id}] ${JSON.stringify(i.data.title)}, version ${i.data.version}.${kept === null ? ' Nothing was kept in it yet.' : `\nWhat was made in it and kept (its state, as JSON${kept.length > 30_000 ? `; the first 30000 of ${kept.length} characters` : ''}):\n${kept.slice(0, 30_000)}`}\nIts page:\n${this.appPage(id, who, item)?.html ?? ''}`
    }
    delete i.data.fit
    this.knows(i.id, who, seenOf(i.kind, i.data))
    return i.kind === 'doc' ? `Document [${i.id}] ${JSON.stringify(i.data.title)}, draft ${i.data.draft}:\n${i.data.text}${this.saidOn(b.id as number, i.id)}` : JSON.stringify({ id: i.id, kind: i.kind, x: i.x, y: i.y, w: i.w, h: i.h, ...i.data })
  }
}
