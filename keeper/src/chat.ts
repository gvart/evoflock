import { statements } from './statements.ts'
import type { Wants } from './wants.ts'
import { changeMe, NOBODY, type AboutMe } from './about-me.ts'
import { randomBytes } from 'node:crypto'
import { chmodSync, existsSync, linkSync, mkdirSync, readFileSync, renameSync, rmSync, statfsSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { oneLine } from './board.ts'
import { whoAnswers } from '../public/lib/who-answers.js'
import { lookFor, ODD, sift, type Looked } from './search.ts'
import { TEAM_ABOUT, TEAM_YES, type TeamYes } from './team-news.ts'

/** The one chat of the house (KEEPER_DATA/board/chat.db): a room with each creature alone, and rooms with several, which
 *  only the owner makes. The web app and the board service each hold it open.
 *
 *  What a creature is given is in `feed` and nowhere else: one line for each thing it may know, numbered for it alone. So it
 *  sees nothing of a room it is not in, not even a gap in the numbers, and nothing from before it came. */

export const MAX_WORDS = 4000
export const MAX_FILES = 20
export const MAX_FILE = 1024 * 1024 * 1024
/** One up to this size is taken also where the disk is nearly full. */
const SMALL_FILE = 100 * 1024 * 1024
/** what the files of one creature may take together */
export const MAX_KEPT = 5 * 1024 * 1024 * 1024
export const HOUR_WORDS = 60
/** What must stay free on the disk when somebody is given more room. */
const SPARE = 5 * 1024 * 1024 * 1024
const MAX_NAME = 60
const MAX_FILE_NAME = 120
const MAX_ABOUT = 200
const MAX_OPTIONS = 6
const FEED_PAGE = 100
export const MISSED = 300
const HOUR = 3_600_000
/** How often agents may ask each other or hand on because of one message of the person: then it ends, whatever they do. */
export const MAX_CALLS = 12
/** So long one waits for those it asked before it answers with what it has. */
/** The same words of an agent again within this time were sent twice. */
const SAID_TWICE = 60_000
export const CALL_WAITS = 15 * 60_000
/** `told` of a call that was called off, and of one whose answer never comes, as that agent left. */
const OFF = 2, LEFT = 3
const DAY = 24 * HOUR
export const PERSON = 0
const NEWCOMER = 'a newcomer'
const SOMEONE = 'someone'

/** Who lives where. `life` is null when nobody does, and undefined when that cannot be told now. */
export type People = {
  ids(): number[]
  name(id: number): string | null
  /** what one without a name goes by: its role (role-names.ts) */ role?(id: number): string | null
  /** the name in the file it was woken from, which its person may have changed; null for one that came from no file */ bornAs?(id: number): string | null
  life(id: number): { id: number; /** null when that is not known here */ bornAt: number | null; alone: boolean; /** a copy of another one: it hears of no room */ copy?: true } | null | undefined
  /** it begins nothing now: on pause, or its program does not run */ off?(id: number): boolean
  /** null for one that lives here all the time; `agents`: others here may call it, too (on-task.ts) */ comes?(id: number): { agents: boolean } | null
  /** what its file said it has to have for its work (wants.ts); null for nothing */ wants?(id: number): Wants | null
  /** GB of memory its container may use; null for one that lives on the computer itself */ room?(id: number): number | null
}
export type Life = { creature: number; life: number }
/** What the files of one take: of the person, `null`, and of an agent with the most they may. `at`: when the newest came. */
export type FilesOf = { creature: number | null; files: number; at: number; size: number; most: number | null }
export type FileRef = { id: string; name: string; type: string; size: number; /** when its person erased it: only the name is left */ erased?: number }
/** A file as the page Files lists it: with the message it came in first. */
export type FileRow = FileRef & { at: number; word: number; room: number; creature: number | null; by: string | null; /** what else has it */ used: ('whiteboard' | 'work')[] }
export type FileAsk = { kind?: 'pictures' | 'sounds' | 'films' | 'other'; /** 0: the person */ from?: number; largest?: boolean; skip?: number; limit?: number }
export type RoomView = {
  id: number; kind: 'one' | 'room'; name: string | null; creature: number | null; closed: boolean; head: string | null; createdAt: number; /** the last message the owner has seen */ readTo: number
  /** a talk between agents: one of them made it, and the owner has said nothing in it */ among: boolean
  members: { creature: number; name: string | null; since: number; /** its engine knows of rooms */ hears: boolean; /** and of words for one alone in a room */ takesOnly: boolean }[]; unread: number; /** how many since the one the owner marked as new again; 0: none is marked */ again: number; last: WordView | null
  /** whom agents asked for what the person wrote last: `open` have not answered yet, `late`: whoever asked goes on without them, `answered`: when the last of them did */
  asked?: { word: number; by: number; who: number[]; open: number[]; hands: boolean; at: number; late: boolean; answered: number | null }[]
  /** in a room: who answers words that name nobody, and whether its project says so; null for a room with one alone */ lead: number | null; ledBy: 'project' | 'person' | null
}
export type WordView = {
  id: number; room: number; kind: 'said' | 'came' | 'went' | 'named' | 'closed' | 'did'; creature: number | null; name: string | null; text: string; at: number
  editedAt: number | null; gone: boolean; answers: { id: number; name: string | null; text: string; /** the names of what came with it */ files?: string[] } | null; aside: boolean; about: string | null; passed: boolean
  files: FileRef[]; faces: { face: string; who: number[] }[]; /** of a creature's words that are no question: one of their files is a page that stays over the writing field while it works */ shows?: { view: string; tall: number }; ask: { text: string; who: number[]; /** of a creature's question: the file that goes with this answer */ file?: string; /** one of several questions asked at once, see Choice */ part?: true; suggest?: string; choices?: string[]; many?: true; wants?: 'file'; by?: string; connect?: string }[] | null; /** of a creature's question to the owner: whether it still waits, and which answer was chosen, null for other words */ asks?: { open: boolean; chose: string | null } & Brief; pinned: boolean; /** to one alone: its place has not taken it yet, or never will */ sending?: 'waits' | 'lost'; readBy: number[]
  /** in a room: between the owner and this one alone; the others there know nothing of it */ only: { creature: number; name: string | null } | null
  /** in a room of more, whom the words are for: of the owner, those who answer; of a creature, another one. null: everyone, or the owner */ to: number[] | null
  /** of a command that the owner typed there: what the house answered */ did: Record<string, unknown> | null
}
/** What a message can be looked for by, besides its words. */
export const KINDS = { pictures: 'image/%', sounds: 'audio/%', films: 'video/%', files: '%', kept: null, aside: null, only: null } as const
export type Kind = keyof typeof KINDS
/** A row of `messages` in a creature's own brain. */
export type BrainWord = { id: number; direction: 'in' | 'out'; text: string; at: number; readAt: number | null; n?: number | null; files?: string | null; answers?: number | null; /** a question of the creature: what to choose from, as [{text, file}] */ ask?: string | null; /** what a question is about and what stands still until the answer, as {about, stops}; or {settles}: these words take that question back */ brief?: string | null }
type Choice = { text: string; file: string | null; /** one of several questions that a creature asks its owner at once: what it would take, what can be pressed, whether the answer is a file, and who needs it */ part?: true; suggest?: string; choices?: string[]; many?: true; wants?: 'file'; by?: string; /** the kind of a connection that the question asks for */ connect?: string }
/** What a creature says of its question: the subject, and what cannot go on until it is answered. */
export type Brief = { about?: string; stops?: string; /** controls of its own for this question: the id of the page among the message's files, and how tall it stands in the chat */ panel?: string; tall?: number; /** not a question: a page of its own that stays over the writing field while it works, fed by it (feedAs) */ view?: string; /** two works of a draft that is trained: by this the lab knows whose is which (trainings.ts) */ which?: string; /** the lab made them, never a creature: which pair of how many, and what both had alike */ pair?: { n: number; of: number; minutes: number; programs: string[]; /** where A and B are not in the form that was asked for */ off?: [string | null, string | null] } }
function briefOf(v: unknown): Brief & { settles?: number } {
  let b: Record<string, unknown> | null
  try { b = typeof v === 'string' ? JSON.parse(v) : null } catch { return {} }
  if (typeof b !== 'object' || b === null) return {}
  const about = line(b.about)?.slice(0, 60), stops = line(b.stops)?.slice(0, 200)
  return { ...(about ? { about } : {}), ...(stops ? { stops } : {}), ...(typeof b.which === 'string' && /^[0-9a-f]{8}$/.test(b.which) ? { which: b.which } : {}), ...(b.pair ? { pair: b.pair as NonNullable<Brief['pair']> } : {}), ...(Number.isSafeInteger(b.settles) ? { settles: b.settles as number } : {}),
    ...(typeof b.panel === 'string' && /^[0-9a-f]{24}$/.test(b.panel) ? { panel: b.panel, tall: tallOf(b.tall, 320) } : typeof b.view === 'string' && /^[0-9a-f]{24}$/.test(b.view) ? { view: b.view, tall: tallOf(b.tall, 220) } : {}) }
}
/** How tall an agent's own controls may stand in the chat, in px. */
export const PANEL_TALL = [160, 420] as const
const tallOf = (v: unknown, usual: number) => Math.min(PANEL_TALL[1], Math.max(PANEL_TALL[0], Number.isFinite(v) ? Math.round(v as number) : usual))
/** The most an agent may feed its live view at once, as JSON. */
export const VIEW_FEED = 4000
/** What an agent fed its live view last: n counts the feeds since the view was shown, done says that it took the view down. */
export type Fed = { life: number; data: unknown; n: number; at: number; done: boolean }
const MAX_PARTS = 8
/** What a creature gives to choose from; null when that is no list of answers. */
function choicesOf(v: unknown): Choice[] | null {
  let l: unknown
  try { l = typeof v === 'string' ? JSON.parse(v) : null } catch { return null }
  if (!Array.isArray(l)) return null
  // several questions at once: each with what the creature would take, and nothing of it is believed unlooked at
  if (l.length && l.every((c) => c?.part === true)) {
    if (l.length < 2 || l.length > MAX_PARTS) return null
    const short = (v: unknown, max: number) => (typeof v === 'string' ? line(v)?.slice(0, max) || undefined : undefined)
    const parts = l.map((c): Choice => {
      const choices = Array.isArray(c.choices) ? (c.choices as unknown[]).map((x) => short(x, 100)).filter((x): x is string => !!x).slice(0, MAX_OPTIONS) : []
      const suggest = short(c.suggest, 200), by = short(c.by, 60), file = c.wants === 'file'
      return { text: short(c.text, 200) ?? '', file: null, part: true, ...(file ? { wants: 'file' } : { ...(suggest ? { suggest } : {}), ...(choices.length > 1 ? { choices, ...(c.many === true ? { many: true as const } : {}) } : {}) }), ...(by ? { by } : {}), ...(typeof c.connect === 'string' && /^[a-z0-9][a-z0-9_-]{0,39}$/.test(c.connect) ? { connect: c.connect } : {}) }
    })
    return parts.some((c) => !c.text) ? null : parts
  }
  if (l.length > MAX_OPTIONS) return null
  const out = l.map((c) => ({ text: line(c?.text)?.slice(0, 100) ?? '', file: typeof c?.file === 'string' ? c.file as string : null }))
  return out.some((c) => !c.text) ? null : out
}
export type Draft = { text?: unknown; files?: unknown; about?: unknown; answers?: unknown; aside?: unknown; ask?: unknown
  /** in a room: the one creature that hears it. Left out, an answer to words for one alone is for that one too; null: for all */ only?: unknown
  /** the owner was asked about the names in it, and said yes */
  namesOk?: unknown
  /** made by the page for these words: sent again with it, as the answer was lost, they are said once */ key?: unknown }

/** Something that cannot be done, in words for whoever asked. */
export class No extends Error {
  readonly status: number
  readonly more: Record<string, unknown>
  constructor(message: string, status = 400, more: Record<string, unknown> = {}) { super(message); this.status = status; this.more = more }
}
type Row = Record<string, unknown>
type Came = { creature: number; life: number; name: string }
/** What stands behind the names of the two in the name of a room that one of them made (remindAs); null when it is called otherwise. */
const suffixOf = (room: string, [a, b]: [Came, Came]): string | null => { const both = `${a.name} and ${b.name}`, rest = room.startsWith(both) ? room.slice(both.length) : null; return rest !== null && /^( \d+)?$/.test(rest) ? rest : null }

const SCHEMA = `
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS rooms (id INTEGER PRIMARY KEY, kind TEXT NOT NULL CHECK (kind IN ('one','room')), name TEXT, creature INTEGER, life INTEGER,
  created_at INTEGER NOT NULL, closed_at INTEGER, head TEXT, read_id INTEGER NOT NULL DEFAULT 0);
CREATE UNIQUE INDEX IF NOT EXISTS rooms_one ON rooms(creature, life) WHERE kind = 'one';
CREATE TABLE IF NOT EXISTS members (room_id INTEGER NOT NULL REFERENCES rooms(id), creature INTEGER NOT NULL, life INTEGER NOT NULL, name TEXT,
  /* the number of the room for this creature */ n INTEGER NOT NULL, joined_at INTEGER NOT NULL, left_at INTEGER, PRIMARY KEY (room_id, creature, life));
CREATE TABLE IF NOT EXISTS words (id INTEGER PRIMARY KEY, room_id INTEGER NOT NULL REFERENCES rooms(id), kind TEXT NOT NULL DEFAULT 'said',
  /* 0 is the owner */ creature INTEGER NOT NULL, life INTEGER NOT NULL, name TEXT, text TEXT NOT NULL, at INTEGER NOT NULL, edited_at INTEGER, gone_at INTEGER,
  answers INTEGER REFERENCES words(id), aside INTEGER NOT NULL DEFAULT 0, about TEXT, passed INTEGER NOT NULL DEFAULT 0, ask TEXT, pinned_at INTEGER,
  /* the same words in a creature's own brain, for a room with it alone */ brain_id INTEGER, brain_at INTEGER, read_at INTEGER);
CREATE INDEX IF NOT EXISTS words_room ON words(room_id, id);
CREATE INDEX IF NOT EXISTS words_gone ON words(gone_at) WHERE gone_at IS NOT NULL;
/* words for one alone that its place has not taken yet; lost: why it never will */
CREATE TABLE IF NOT EXISTS posts (word_id INTEGER PRIMARY KEY REFERENCES words(id), lost TEXT);
CREATE TABLE IF NOT EXISTS words_was (word_id INTEGER NOT NULL REFERENCES words(id), text TEXT NOT NULL, at INTEGER NOT NULL);
CREATE VIRTUAL TABLE IF NOT EXISTS words_fts USING fts5(text, content='words', content_rowid='id');
CREATE TRIGGER IF NOT EXISTS words_ai AFTER INSERT ON words BEGIN INSERT INTO words_fts(rowid, text) VALUES (new.id, new.text); END;
CREATE TRIGGER IF NOT EXISTS words_ad AFTER DELETE ON words BEGIN INSERT INTO words_fts(words_fts, rowid, text) VALUES ('delete', old.id, old.text); END;
CREATE TRIGGER IF NOT EXISTS words_au AFTER UPDATE OF text ON words BEGIN
  INSERT INTO words_fts(words_fts, rowid, text) VALUES ('delete', old.id, old.text); INSERT INTO words_fts(rowid, text) VALUES (new.id, new.text); END;
CREATE TABLE IF NOT EXISTS files (id TEXT PRIMARY KEY, creature INTEGER NOT NULL, life INTEGER NOT NULL, name TEXT NOT NULL, type TEXT NOT NULL, size INTEGER NOT NULL, at INTEGER NOT NULL);
/* what is in a large file, so that the same one is on the disk once */
CREATE TABLE IF NOT EXISTS file_sums (id TEXT PRIMARY KEY, sum TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS file_sums_sum ON file_sums(sum);
CREATE TABLE IF NOT EXISTS word_files (word_id INTEGER NOT NULL REFERENCES words(id), pos INTEGER NOT NULL, file_id TEXT NOT NULL REFERENCES files(id), name TEXT NOT NULL, PRIMARY KEY (word_id, pos));
CREATE INDEX IF NOT EXISTS word_files_file ON word_files(file_id);
CREATE TABLE IF NOT EXISTS faces (word_id INTEGER NOT NULL REFERENCES words(id), creature INTEGER NOT NULL, face TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (word_id, creature, face));
CREATE TABLE IF NOT EXISTS stands (word_id INTEGER NOT NULL REFERENCES words(id), creature INTEGER NOT NULL, option INTEGER NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (word_id, creature));
CREATE TABLE IF NOT EXISTS feed (creature INTEGER NOT NULL, life INTEGER NOT NULL, n INTEGER NOT NULL, kind TEXT NOT NULL, room_id INTEGER NOT NULL, word_id INTEGER, data TEXT, at INTEGER NOT NULL,
  PRIMARY KEY (creature, life, n)) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS feed_word ON feed(word_id, kind);
CREATE TABLE IF NOT EXISTS heard (creature INTEGER NOT NULL, life INTEGER NOT NULL, read_n INTEGER NOT NULL DEFAULT 0, called_at INTEGER NOT NULL, PRIMARY KEY (creature, life));
/* what its engine says it can do besides rooms, as words in order */
CREATE TABLE IF NOT EXISTS can (creature INTEGER NOT NULL, life INTEGER NOT NULL, what TEXT NOT NULL, PRIMARY KEY (creature, life));
/* files that something outside the messages needs, by its own mark */
CREATE TABLE IF NOT EXISTS held (file_id TEXT NOT NULL REFERENCES files(id), by TEXT NOT NULL, PRIMARY KEY (file_id, by));
/* files that the person erased: only their names are left */
CREATE TABLE IF NOT EXISTS erased (file_id TEXT PRIMARY KEY REFERENCES files(id), at INTEGER NOT NULL);
/* more room for its files than everyone has */
CREATE TABLE IF NOT EXISTS more_room (creature INTEGER PRIMARY KEY, life INTEGER NOT NULL, bytes INTEGER NOT NULL);
/* teams that were said yes to, and what their agent heard of who is missing (team-news.ts); done: all of it */
CREATE TABLE IF NOT EXISTS teams (word_id INTEGER PRIMARY KEY REFERENCES words(id), done INTEGER NOT NULL);
/* one asked another in a room, or handed the person's words on; root: those words. told: the one who asks heard that no answer came */
CREATE TABLE IF NOT EXISTS calls (id INTEGER PRIMARY KEY, root INTEGER NOT NULL, room_id INTEGER NOT NULL, word_id INTEGER NOT NULL, by INTEGER NOT NULL, by_life INTEGER NOT NULL, creature INTEGER NOT NULL, life INTEGER NOT NULL,
  hands INTEGER NOT NULL, at INTEGER NOT NULL, answered_at INTEGER, told INTEGER NOT NULL DEFAULT 0);
CREATE INDEX IF NOT EXISTS calls_open ON calls(answered_at, by);
CREATE INDEX IF NOT EXISTS calls_to ON calls(room_id, creature);
CREATE TABLE IF NOT EXISTS met (a INTEGER NOT NULL, a_life INTEGER NOT NULL, b INTEGER NOT NULL, b_life INTEGER NOT NULL, how TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (a, a_life, b, b_life));
`

/** On one line, without what cannot be seen; null when nothing is left. */
const line = (v: unknown): string | null => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069]+/g, ' ').replace(/\s+/g, ' ').trim() || null : null)
const someFiles = (l: FileRef[]) => (l.length ? { files: l.map((f) => f.name) } : {})
const excerpt = (t: string, n = 120) => { const s = t.replace(/\s+/g, ' ').trim(); return s.length > n ? `${s.slice(0, n - 1)}…` : s }
/** So long after the yes to a team it is looked whether all of it are here. */
const TEAM_WAITS = 14 * 86_400_000
const FILE_ID = /^[a-f0-9]{24}$/
/** A file's own name, without its folders or anything that is not to be seen. */
export function fileName(v: unknown): string {
  const s = (typeof v === 'string' ? v : '').split(/[/\\]/).pop()!.replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069]/g, '').trim().replace(/^\.+/, '')
  if (s.length <= MAX_FILE_NAME) return s || 'file'
  const end = /\.[\w-]{1,12}$/.exec(s)?.[0] ?? ''
  return s.slice(0, MAX_FILE_NAME - end.length) + end
}
const TYPES: Record<string, string> = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', mp3: 'audio/mpeg', ogg: 'audio/ogg', weba: 'audio/webm', oga: 'audio/ogg', opus: 'audio/ogg', wav: 'audio/wav', m4a: 'audio/mp4', flac: 'audio/flac',
  mp4: 'video/mp4', m4v: 'video/mp4', webm: 'video/webm', ogv: 'video/ogg', mov: 'video/quicktime',
}
/** By its name alone, and only what a page can show without running anything of it. */
export const typeOf = (name: string): string => TYPES[/\.([^.]+)$/.exec(name.toLowerCase())?.[1] ?? ''] ?? 'application/octet-stream'

/** Finds a name as a whole word. */
export const nameRe = (name: string) => new RegExp(`(?<![\\p{L}\\p{N}])${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{N}])`, 'gu')

/** A file that nobody erased. */
const STANDS = 'f.id NOT IN (SELECT file_id FROM erased)'
/** What the owner said and did not take back. */
const OWNERS = "w.creature = 0 AND w.kind = 'said' AND w.gone_at IS NULL"

export class Chat {
  readonly db: DatabaseSync
  private prepared!: ReturnType<typeof statements>
  readonly folder: string
  private readonly now: () => number
  private readonly people: People
  constructor(path: string, now: () => number, people: People) {
    mkdirSync(dirname(path), { recursive: true })
    this.folder = join(dirname(path), 'chat-files')
    mkdirSync(this.folder, { recursive: true, mode: 0o750 })
    this.now = now
    this.people = people
    this.db = new DatabaseSync(path)
    this.prepared = statements(this.db)
    this.db.exec('PRAGMA busy_timeout = 5000; PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;')
    this.db.exec(SCHEMA)
    // the other service may open it at the same moment
    this.tx(() => {
      const has = this.all("SELECT name FROM pragma_table_info('words')").map((r) => r.name)
      // up to where the owner put aside what one wrote; what was read before there was this is not asked about anew
      if (!this.one("SELECT 1 AS y FROM pragma_table_info('rooms') WHERE name = 'aside_id'")) this.db.exec('ALTER TABLE rooms ADD COLUMN aside_id INTEGER NOT NULL DEFAULT 0; UPDATE rooms SET aside_id = read_id')
      // the message from which on the owner wants to read again
      if (!this.one("SELECT 1 AS y FROM pragma_table_info('rooms') WHERE name = 'again_id'")) this.db.exec('ALTER TABLE rooms ADD COLUMN again_id INTEGER')
      // which agent made it; null for the owner and for a project
      if (!this.one("SELECT 1 AS y FROM pragma_table_info('rooms') WHERE name = 'made_by'")) {
        this.db.exec('ALTER TABLE rooms ADD COLUMN made_by INTEGER')
        // those from before this are known by the name that such a room got from the two in it
        for (const r of this.all("SELECT id, name FROM rooms WHERE kind = 'room'")) { const two = this.firstTwo(r.id as number); if (two && suffixOf(r.name as string, two) !== null) this.run('UPDATE rooms SET made_by = ? WHERE id = ?', two[0].creature, r.id as number) }
      }
      for (const c of ['only_to INTEGER', 'only_life INTEGER', 'did TEXT', 'brief TEXT', 'for_ids TEXT', 'sent_key TEXT']) if (!has.includes(c.split(' ')[0]!)) this.db.exec(`ALTER TABLE words ADD COLUMN ${c}`)
      if (!this.one("SELECT 1 AS y FROM pragma_table_info('rooms') WHERE name = 'lead'")) this.db.exec('ALTER TABLE rooms ADD COLUMN lead INTEGER')
    })
    try { chmodSync(path, 0o640) } catch { /* the other service made it */ }
  }
  close(): void { this.db.close() }

  private one(sql: string, ...a: (string | number | null)[]): Row | undefined { return this.prepared(sql).get(...a) as Row | undefined }
  private all(sql: string, ...a: (string | number | null)[]): Row[] { return this.prepared(sql).all(...a) as Row[] }
  private run(sql: string, ...a: (string | number | null)[]) { return this.prepared(sql).run(...a) }
  private tx<T>(fn: () => T): T {
    if (this.db.isTransaction) return fn()
    this.db.exec('BEGIN IMMEDIATE')
    try { const v = fn(); this.db.exec('COMMIT'); return v } catch (err) { if (this.db.isTransaction) this.db.exec('ROLLBACK'); throw err }
  }

  // ---- who is who
  private nameFor(id: number): string { return oneLine(this.people.name(id)) ?? oneLine(this.people.role?.(id) ?? null) ?? NEWCOMER }
  /** For the person: one that had no name then goes by its name or role of now, or its number, as on every page. */
  private toPerson(name: unknown, creature: unknown, life: unknown): string | null {
    if (name !== NEWCOMER) return name as string | null
    const now = this.people.life(creature as number)?.id === life ? this.nameFor(creature as number) : NEWCOMER
    return now === NEWCOMER ? `Agent ${creature}` : now
  }
  /** The life of whoever lives there and can be written to. */
  private living(id: unknown): Life {
    if (typeof id !== 'number' || !this.people.ids().includes(id)) throw new No('no such creature', 404)
    const l = this.people.life(id)
    if (!l) throw new No('nobody lives there', 409)
    if (l.alone) throw new No(`${this.nameFor(id)} is living on its own; Talk is closed`, 409)
    return { creature: id, life: l.id }
  }
  private met(x: Life, y: Life): boolean {
    const [a, b] = x.creature < y.creature ? [x, y] : [y, x]
    return this.one('SELECT 1 AS y FROM met WHERE a = ? AND a_life = ? AND b = ? AND b_life = ?', a.creature, a.life, b.creature, b.life) !== undefined
  }
  /** From now on each of these knows every other one. */
  meet(all: Life[], how: string): void {
    for (const a of all) for (const b of all) if (a.creature < b.creature) this.run('INSERT OR IGNORE INTO met VALUES (?, ?, ?, ?, ?, ?)', a.creature, a.life, b.creature, b.life, how, this.now())
  }
  /** Those living now who know each other, and how they met. */
  known(): { a: number; b: number; how: string; at: number }[] {
    const life = new Map(this.people.ids().map((id) => [id, this.people.life(id)?.id]))
    return this.all('SELECT * FROM met ORDER BY at, a, b').filter((r) => life.get(r.a as number) === r.a_life && life.get(r.b as number) === r.b_life)
      .map((r) => ({ a: r.a as number, b: r.b as number, how: r.how as string, at: r.at as number }))
  }
  /** Which of these have never met. */
  strangers(ids: unknown): [number, number][] {
    const l = this.several(ids)
    return l.flatMap((a, i) => l.slice(i + 1).filter((b) => !this.met(a, b)).map((b): [number, number] => [a.creature, b.creature]))
  }
  private several(ids: unknown): Life[] {
    if (!Array.isArray(ids) || ids.length > 250) throw new No('members must be a list of creature ids')
    return [...new Set(ids)].map((id) => this.living(id))
  }
  /** Runs once, when this chat is new: whom creatures already met by name before there were rooms. */
  before(fn: () => [Life, Life][]): void {
    if (this.one("SELECT 1 AS y FROM meta WHERE key = 'before'")) return
    const pairs = fn()
    this.tx(() => {
      for (const p of pairs) this.meet(p, 'board')
      this.run("INSERT OR IGNORE INTO meta VALUES ('before', ?)", String(this.now()))
    })
  }
  /** Names in these texts of creatures that one of the readers does not know. By a creature, only those it knows itself count:
   *  for any other it is just a word, and to say more would tell it that somebody has that name. */
  private unknownNames(texts: string[] | null, readers: Life[], by: Life | null): string[] {
    const here = new Set([...readers, ...(by ? [by] : [])].map((r) => r.creature))
    const own = new Set([...here].map((id) => this.people.name(id)))
    return this.people.ids().flatMap((id) => {
      const name = oneLine(this.people.name(id)), l = this.people.life(id)
      if (here.has(id) || !name || !l || own.has(name)) return []
      const it = { creature: id, life: l.id }
      // one that comes for a task is known to everyone who may call it
      const knows = (r: Life) => this.met(r, it) || (this.people.comes?.(id)?.agents === true && !this.people.comes(r.creature))
      if ((by && !knows(by)) || readers.every(knows)) return []
      return texts === null || texts.some((t) => nameRe(name).test(t)) ? [name] : []
    })
  }

  /** The same, for texts about to be shown outside a room; `by`: a creature that wrote them, or null for the owner. */
  strange(texts: string[], readers: Life[], by: Life | null): string[] { return this.unknownNames(texts, readers, by) }
  /** A text of another creature, without the names of those this one does not know. */
  readableFor(me: Life, text: string): string {
    return this.unknownNames([text], [me], null).reduce((t, n) => t.replace(nameRe(n), SOMEONE), text)
  }
  /** The same for many texts read at one moment, such as every ticket of a board: whom it does not know is looked up once. */
  readerFor(me: Life): (text: string) => string {
    let names: RegExp[] | null = null
    return (text) => (names ??= this.unknownNames(null, [me], null).map((n) => nameRe(n))).reduce((t, n) => t.replace(n, SOMEONE), text)
  }

  // ---- for a project (projects.ts), which has a room of its own
  /** A room of this name, or of one like it while that is taken. */
  openRoomLike(name: string, ids: number[]): number {
    const taken = (n: string) => this.one("SELECT 1 AS y FROM rooms WHERE kind = 'room' AND closed_at IS NULL AND name = ? COLLATE NOCASE", n) !== undefined
    // a long name ends after a whole word, with a sign that there was more; " 12" still fits behind it
    const most = MAX_NAME - 5, cut = name.slice(0, most - 1).replace(/[\ud800-\udbff]$/, ''), base = name.trim().length <= most ? name.trim() : `${(/^(.{20,})\s\S*$/su.exec(cut)?.[1] ?? cut).trimEnd()}…`
    let free = base
    for (let i = 2; taken(free); i++) free = `${base} ${i}`
    return this.openRoom(free, ids)
  }
  // ---- what is still being tried and switched on (setup.ts): kept here too, as the chat tells every engine
  tries(): string[] {
    const v = this.one("SELECT value FROM meta WHERE key = 'tries'")?.value
    try { const l = typeof v === 'string' ? JSON.parse(v) as unknown : []; return Array.isArray(l) ? l.filter((x): x is string => typeof x === 'string') : [] } catch { return [] }
  }
  /** A creature feeds its live view, or takes it down. Only the newest stands. */
  feedAs(me: Life, d: { data?: unknown; done?: unknown }): { n: number } {
    if (!this.tries().includes('panels')) throw new No('your person has switched live views off', 409)
    const text = JSON.stringify(d.data ?? null)
    if (text.length > VIEW_FEED) throw new No(`that is over ${VIEW_FEED} letters as JSON: feed the view only what it shows now`, 413)
    const had = this.fed(me.creature), n = (had?.life === me.life ? had.n : 0) + 1
    this.run('INSERT INTO meta VALUES (?, ?) ON CONFLICT DO UPDATE SET value = excluded.value', `view:${me.creature}`, JSON.stringify({ life: me.life, data: d.data ?? null, n, at: this.now(), done: d.done === true } satisfies Fed))
    return { n }
  }
  /** What a creature fed its live view last, or null. */
  fed(creature: number): Fed | null {
    const v = this.one('SELECT value FROM meta WHERE key = ?', `view:${creature}`)?.value
    try { return typeof v === 'string' ? JSON.parse(v) as Fed : null } catch { return null }
  }
  setTries(l: readonly string[]): void { this.run("INSERT INTO meta VALUES ('tries', ?) ON CONFLICT DO UPDATE SET value = excluded.value", JSON.stringify(l)) }
  // ---- what the owner says of themselves
  aboutMe(): AboutMe {
    const v = this.one("SELECT value FROM meta WHERE key = 'me'")?.value
    return typeof v === 'string' ? { ...NOBODY, ...JSON.parse(v) as Partial<AboutMe> } : NOBODY
  }
  setAboutMe(v: Record<string, unknown>): AboutMe {
    return this.tx(() => {
      let me: AboutMe
      try { me = changeMe(this.aboutMe(), v) } catch (err) { throw new No((err as Error).message) }
      this.run("INSERT INTO meta VALUES ('me', ?) ON CONFLICT DO UPDATE SET value = excluded.value", JSON.stringify(me))
      return me
    })
  }

  /** Whether this is the talk of one creature and the owner, and no room. */
  isBetweenTwo(roomId: number): boolean { return this.one("SELECT 1 AS y FROM rooms WHERE id = ? AND kind = 'one'", roomId) !== undefined }
  /** Whether the owner said something since then to this one alone, or in a room it is in. */
  askedLately(me: Life, since: number): boolean {
    return this.one(`SELECT 1 AS y FROM words w JOIN rooms r ON r.id = w.room_id WHERE w.kind = 'said' AND w.creature = ? AND w.at > ? AND w.gone_at IS NULL
      AND ((r.kind = 'one' AND r.creature = ? AND r.life = ?) OR EXISTS (SELECT 1 FROM members m WHERE m.room_id = r.id AND m.creature = ? AND m.life = ? AND m.left_at IS NULL)) LIMIT 1`, PERSON, since, me.creature, me.life, me.creature, me.life) !== undefined
  }
  /** What a project has to tell one of its team, in order with everything else it hears. */
  tellWork(to: Life, roomId: number, data: Record<string, unknown>): void {
    // of what one does alone it hears as of a job
    if (this.isBetweenTwo(roomId)) { if (this.me(to.creature)?.life === to.life) this.tx(() => this.tell([to], 'work', roomId, null, data)); return }
    this.tx(() => { if (this.one('SELECT 1 AS y FROM members WHERE room_id = ? AND creature = ? AND life = ?', roomId, to.creature, to.life)) this.tell([to], 'work', roomId, null, data) })
  }
  /** As sayAs, by the room's own id. Gives back the files that went with it. */
  sayIn(me: Life, roomId: number, text: string, files: unknown): FileRef[] {
    return this.tx(() => {
      const m = this.one('SELECT n FROM members WHERE room_id = ? AND creature = ? AND life = ? AND left_at IS NULL', roomId, me.creature, me.life)
      if (!m) throw new No('you are not in the room of this project', 409)
      this.sayAs(me, { room: m.n, text, files })
      return this.filesOf(files, me)
    })
  }
  /** A report about a project, in its room or in the talk of the two. `did` says which, so that the way there stands below it. */
  reportIn(me: Life, roomId: number, text: string, files: unknown, did: Row): FileRef[] {
    return this.tx(() => {
      const room = this.open(roomId), l = this.filesOf(files, me)
      let id: number
      if (room.kind === 'one') {
        if (room.creature !== me.creature || room.life !== me.life) throw new No('this is not your talk', 409)
        id = this.put(room, me, { text: this.textOf(text, false), files: l })
      } else { this.sayIn(me, roomId, text, files); id = (this.one('SELECT max(id) AS id FROM words WHERE room_id = ? AND creature = ? AND life = ?', roomId, me.creature, me.life) as { id: number }).id }
      this.run('UPDATE words SET did = ? WHERE id = ?', JSON.stringify(did), id)
      return l
    })
  }
  /** The name of a file that a creature may have although it was not there when it was sent: a result it works with. */
  lent: ((id: string, by: Life) => string | null) | null = null

  // ---- for a job (jobs.ts), which is between one creature and the owner and in no room
  /** What a job has to tell the one who does it, in order with everything else it hears. */
  tellJob(to: Life, data: Record<string, unknown>): void {
    const l = this.me(to.creature)
    if (l?.life === to.life) this.tx(() => this.tell([to], 'job', this.roomWith(to.creature), null, data))
  }
  /** What a whiteboard (whiteboards.ts) has to tell one who is on it: it is in no room either. */
  tellBoard(to: Life, data: Record<string, unknown>): void {
    const l = this.me(to.creature)
    if (l?.life === to.life) this.tx(() => this.tell([to], 'whiteboard', this.roomWith(to.creature), null, data))
  }
  /** What the person said to something it had asked for, or changed in what it may do. `wakes`: it goes on with that now. */
  tellAnswer(creature: number, text: string, wakes: boolean): void {
    const l = this.me(creature)
    if (l) this.tx(() => this.tell([l], 'answer', this.roomWith(creature), null, { text, wakes }))
  }
  /** A yes whose end its agent is still to be told, by the id of the question. */
  /** True: it was not noted, or was, before this. */
  owesAnswer(id: string, yes: boolean): boolean { return (yes ? this.run('INSERT OR IGNORE INTO meta VALUES (?, ?)', `yes:${id}`, String(this.now())) : this.run('DELETE FROM meta WHERE key = ?', `yes:${id}`)).changes === 1 }
  /** What came of a question later on, such as that nobody answered it, is told once. True: it was not told before. */
  tellsOnce(id: string): boolean {
    this.run("DELETE FROM meta WHERE key LIKE 'late:%' AND CAST(value AS INTEGER) < ?", this.now() - 90 * 86_400_000)
    return this.run('INSERT OR IGNORE INTO meta VALUES (?, ?)', `late:${id}`, String(this.now())).changes === 1
  }
  owedAnswers(): string[] { return this.all("SELECT key FROM meta WHERE key LIKE 'yes:%' ORDER BY value").map((r) => (r.key as string).slice(4)) }
  /** Those who live now and whom it has met. */
  knownBy(id: number): number[] { return this.known().flatMap((k) => (k.a === id ? [k.b] : k.b === id ? [k.a] : [])) }
  /** Files as they were sent, by whoever may give them: a creature only its own. */
  filesBy(ids: unknown, by: Life | null): FileRef[] { return this.filesOf(ids, by) }
  /** From now on these are kept, in a message or not, until what is marked so lets them go. */
  hold(files: FileRef[], by: string): void { for (const f of files) this.run('INSERT OR IGNORE INTO held VALUES (?, ?)', f.id, by) }
  letGo(by: string): void { this.run('DELETE FROM held WHERE by = ?', by) }
  /** Its engine says with each call what it can do; one that was set back to an older one says less. */
  knows(me: Life, what: string): void {
    const had = this.one('SELECT what FROM can WHERE creature = ? AND life = ?', me.creature, me.life)?.what
    if ((had ?? '') !== what) this.run('INSERT INTO can VALUES (?, ?, ?) ON CONFLICT DO UPDATE SET what = excluded.what', me.creature, me.life, what)
  }
  /** False for one whose engine was heard and does not know this. One that was never heard may just be waking for the first time. */
  mayKnow(id: number, what: string): boolean {
    const l = this.people.life(id)
    return !!l && (!this.hears(id) || String(this.one('SELECT what FROM can WHERE creature = ? AND life = ?', id, l.id)?.what ?? '').split(' ').includes(what))
  }

  // ---- who answers in a room of more (who-answers.js)
  /** Who leads the project that a room is of; null: it is of none, or the owner leads it. */
  leads: ((roomId: number) => number | null) | null = null
  private leadOf(room: Row): { lead: number | null; ledBy: RoomView['ledBy'] } {
    if (room.kind !== 'room') return { lead: null, ledBy: null }
    const here = this.all('SELECT creature FROM members WHERE room_id = ? AND left_at IS NULL ORDER BY joined_at, rowid', room.id as number).map((r) => r.creature as number), by = this.leads?.(room.id as number)
    if (by != null && here.includes(by)) return { lead: by, ledBy: 'project' }
    return here.includes(room.lead as number) ? { lead: room.lead as number, ledBy: 'person' } : { lead: here[0] ?? null, ledBy: null }
  }
  private forOf(w: Row): number[] | null { return typeof w.for_ids === 'string' ? JSON.parse(w.for_ids) as number[] : null }
  /** Whom the owner's words are for; null for everyone there. */
  private answering(room: Row, text: string, answers: Row | null, poll: boolean): number[] | null {
    const all = room.kind === 'room' ? this.inRoom(room.id as number) : []
    if (all.length < 2) return null
    const before = (w: Row | null | undefined) => (w ? { creature: w.creature === PERSON ? null : w.creature as number, to: this.forOf(w), at: w.at as number } : null)
    const last = this.one("SELECT * FROM words WHERE room_id = ? AND kind = 'said' AND gone_at IS NULL AND only_to IS NULL ORDER BY id DESC LIMIT 1", room.id as number)
    const { ids, why } = whoAnswers({ text, members: all.map((l) => ({ id: l.creature, name: this.toPerson(this.nameFor(l.creature), l.creature, l.life) })), lead: this.leadOf(room).lead, last: before(last), answers: before(answers), poll, off: all.map((l) => l.creature).filter((i) => this.people.off?.(i)), now: this.now() })
    return why === 'all' ? null : ids
  }
  /** The owner's words because of which this one may ask others there: the newest that were for it, or that one was asked about. */
  private rootFor(me: Life, roomId: number): number | null {
    const own = this.all(`SELECT w.id, w.for_ids FROM words w JOIN feed f ON f.word_id = w.id AND f.kind = 'said' AND f.creature = ? AND f.life = ?
      WHERE w.room_id = ? AND w.creature = 0 AND w.kind = 'said' AND w.only_to IS NULL AND w.gone_at IS NULL AND w.at > ? ORDER BY w.id DESC LIMIT 50`, me.creature, me.life, roomId, this.now() - DAY).find((w) => this.forOf(w)?.includes(me.creature) ?? true)?.id as number | undefined
    const asked = this.one('SELECT max(root) AS id FROM calls WHERE room_id = ? AND creature = ? AND life = ? AND at > ?', roomId, me.creature, me.life, this.now() - DAY)?.id as number | null
    return Math.max(own ?? 0, asked ?? 0) || null
  }
  /** Those of a room that a creature names, to ask them or to hand on to them. */
  private askedBy(me: Life, v: unknown, all: Life[]): Life[] {
    if (!Array.isArray(v) || !v.length || v.length > 10) throw new No('ask must be 1 to 10 names of those in this room')
    const others = all.filter((l) => l.creature !== me.creature), list = others.map((l) => JSON.stringify(this.nameFor(l.creature))).join(', ') || 'nobody'
    return [...new Set(v.map((n) => {
      const key = line(n)?.replace(/^@/, '').toLowerCase(), found = others.filter((l) => this.nameFor(l.creature).toLowerCase() === key)
      if (found.length !== 1) throw new No(found.length ? 'several there have no name yet, so none of them can be asked' : `not said: ${JSON.stringify(line(n) ?? '')} is not in this room. There are: ${list}`, 409)
      if (this.people.off?.(found[0]!.creature)) throw new No(`not said: ${this.nameFor(found[0]!.creature)} is on pause or does not run now, so no answer would come. Ask somebody else, or answer with what you have`, 409)
      if (!this.mayKnow(found[0]!.creature, 'calls')) throw new No(`not said: the engine of ${this.nameFor(found[0]!.creature)} is too old to be asked by others`, 409)
      return found[0]!
    }))]
  }
  /** What one said answers those who asked it: who is told now, as all that they asked have answered. */
  private settleCalls(me: Life, roomId: number, answers: number | null): { back: Life[]; all: number[] } {
    const open = this.all('SELECT * FROM calls WHERE room_id = ? AND creature = ? AND life = ? AND answered_at IS NULL AND at > ?', roomId, me.creature, me.life, this.now() - DAY)
    const these = answers !== null && open.some((c) => c.word_id === answers) ? open.filter((c) => c.word_id === answers) : answers === null ? open : []
    for (const c of these) this.run('UPDATE calls SET answered_at = ? WHERE id = ?', this.now(), c.id as number)
    const asked = these.filter((c) => !c.hands)
    const whole = asked.filter((c) => !this.one('SELECT 1 AS y FROM calls WHERE word_id = ? AND answered_at IS NULL LIMIT 1', c.word_id as number))
    const here = this.inRoom(roomId)
    return { back: here.filter((l) => whole.some((c) => c.by === l.creature && c.by_life === l.life)), all: [...new Set(asked.map((c) => c.by as number))].filter((id) => here.some((l) => l.creature === id)) }
  }
  /** Whom agents asked there for what the person wrote last, each time they did. */
  private askedIn(roomId: number): Pick<RoomView, 'asked'> {
    const l = this.all("SELECT * FROM calls WHERE root = (SELECT max(id) FROM words WHERE room_id = ? AND creature = 0 AND kind = 'said' AND gone_at IS NULL) AND at > ? AND told <> ? ORDER BY id", roomId, this.now() - DAY, LEFT)
    return l.length ? { asked: [...new Set(l.map((c) => c.word_id as number))].map((word) => {
      const of = l.filter((c) => c.word_id === word), open = of.filter((c) => c.answered_at === null)
      return { word, by: of[0]!.by as number, who: of.map((c) => c.creature as number), open: open.map((c) => c.creature as number), hands: of[0]!.hands === 1, at: of[0]!.at as number, late: open.some((c) => c.told === 1), answered: open.length ? null : Math.max(...of.map((c) => c.answered_at as number)) }
    }) } : {}
  }
  /** What was asked of others because of words that are taken back needs no answer any more; once they are back, it does again. */
  private callOff(w: Row, room: Row, back: boolean): void {
    const l = back ? this.all('SELECT * FROM calls WHERE root = ? AND told = ?', w.id as number, OFF) : this.all('SELECT * FROM calls WHERE root = ? AND answered_at IS NULL', w.id as number)
    if (!l.length) return
    for (const c of l) this.run('UPDATE calls SET answered_at = ?, told = ? WHERE id = ?', back ? null : this.now(), back ? 0 : OFF, c.id as number)
    for (const x of this.inRoom(room.id as number)) for (const by of new Set(l.filter((c) => c.creature === x.creature && c.life === x.life).map((c) => c.by as number))) this.tell([x], 'answer', room.id as number, null, {
      text: `In ${JSON.stringify(this.roomNow(room))}: your person ${back ? 'wants an answer after all to' : 'took back'} what ${JSON.stringify(this.nameFor(by))} asked you about. ${back ? 'Answer it there.' : 'It needs no answer any more.'}`, wakes: back })
  }
  /** One that waits in vain for others is told, once for each. */
  private tellLate(me: Life): void {
    const late = this.all('SELECT * FROM calls WHERE answered_at IS NULL AND by = ? AND by_life = ? AND told = 0 AND at < ?', me.creature, me.life, this.now() - CALL_WAITS)
    if (!late.length) return
    this.tx(() => {
      for (const roomId of new Set(late.map((c) => c.room_id as number))) {
        const l = late.filter((c) => c.room_id === roomId)
        for (const c of l) this.run('UPDATE calls SET told = 1 WHERE id = ?', c.id as number)
        if (this.room(roomId).closed_at !== null || !this.inRoom(roomId).some((x) => x.creature === me.creature && x.life === me.life) || l.every((c) => (c.at as number) < this.now() - DAY)) continue
        const names = [...new Set(l.map((c) => JSON.stringify(this.nameFor(c.creature as number))))].join(' and ')
        this.tell([me], 'answer', roomId, null, { text: `In ${JSON.stringify(this.roomNow(this.room(roomId)))}: ${names} gave no answer in ${CALL_WAITS / 60_000} minutes. Answer your person there now with what you have, and say what is missing.`, wakes: true })
      }
    })
  }

  // ---- rooms
  private room(id: unknown): Row {
    const r = typeof id === 'number' && Number.isInteger(id) ? this.one('SELECT * FROM rooms WHERE id = ?', id) : undefined
    if (!r) throw new No('no such room', 404)
    return r
  }
  private open(id: unknown): Row {
    const r = this.room(id)
    if (r.closed_at !== null) throw new No('this room is closed', 409)
    return r
  }
  private inRoom(roomId: number): Life[] {
    return this.all('SELECT creature, life FROM members WHERE room_id = ? AND left_at IS NULL ORDER BY creature', roomId).map((r) => ({ creature: r.creature as number, life: r.life as number }))
  }
  /** What it says of the room is how things are now: read later, by one who has left since, it must not tell more. */
  private tell(to: Life[], kind: string, roomId: number, wordId: number | null, data: Row = {}): void {
    const name = this.roomNow(this.room(roomId))
    for (const l of to) this.run(`INSERT INTO feed SELECT ?, ?, coalesce(max(n), 0) + 1, ?, ?, ?, ?, ? FROM feed WHERE creature = ? AND life = ?`,
      l.creature, l.life, kind, roomId, wordId, JSON.stringify({ ...(name === null ? {} : { roomName: name }), ...data }), this.now(), l.creature, l.life)
  }
  /** The two who came into a room first, with the names they had then. */
  private firstTwo(roomId: number): [Came, Came] | null {
    const l = this.all("SELECT creature, life, name FROM words WHERE room_id = ? AND kind = 'came' ORDER BY id LIMIT 2", roomId).map((r) => ({ creature: r.creature as number, life: r.life as number, name: r.name as string }))
    return l.length === 2 ? l as [Came, Came] : null
  }
  /** What a room is called now. One that was named after two agents, when one had no name yet, goes by what that one is called now. */
  private roomNow(r: Row): string | null {
    const name = r.name as string | null
    if (r.made_by === null || !name?.includes(NEWCOMER)) return name
    const two = this.firstTwo(r.id as number), rest = two && suffixOf(name, two)
    return rest === null || !two ? name : `${two.map((x) => (this.toPerson(x.name, x.creature, x.life))).join(' and ')}${rest}`
  }
  private roomName(name: unknown, not?: number): string {
    const n = line(name)
    if (!n || n.length > MAX_NAME) throw new No(`a name must be 1 to ${MAX_NAME} characters`)
    if (this.one("SELECT 1 AS y FROM rooms WHERE kind = 'room' AND closed_at IS NULL AND name = ? COLLATE NOCASE AND id IS NOT ?", n, not ?? null)) throw new No('an open room has that name already', 409)
    return n
  }
  private mark(roomId: number, kind: WordView['kind'], l: Life | null, text = ''): void {
    this.run('INSERT INTO words (room_id, kind, creature, life, name, text, at) VALUES (?, ?, ?, ?, ?, ?, ?)', roomId, kind, l?.creature ?? PERSON, l?.life ?? 0, l ? this.nameFor(l.creature) : null, text, this.now())
  }

  openRoom(name: unknown, ids: unknown, lead?: unknown): number {
    const who = this.several(ids)
    if (who.length === 0) throw new No('a room needs somebody in it')
    return this.tx(() => {
      const id = Number(this.run("INSERT INTO rooms (kind, name, created_at) VALUES ('room', ?, ?)", this.roomName(name), this.now()).lastInsertRowid)
      this.let(id, who)
      if (lead != null) this.setLead(id, lead)
      return id
    })
  }
  private setLead(roomId: number, lead: unknown): void {
    if (lead !== null && !this.inRoom(roomId).some((l) => l.creature === lead)) throw new No('the one who leads must be in the room')
    if (this.leadOf(this.room(roomId)).ledBy === 'project') throw new No('the project says who leads here', 409)
    this.run('UPDATE rooms SET lead = ? WHERE id = ?', lead as number | null, roomId)
  }
  private let(roomId: number, who: Life[]): void {
    const before = this.inRoom(roomId)
    const fresh = who.filter((w) => !before.some((b) => b.creature === w.creature && b.life === w.life))
    for (const w of fresh) {
      const n = (this.one('SELECT coalesce(max(n), 0) + 1 AS n FROM members WHERE creature = ? AND life = ?', w.creature, w.life) as { n: number }).n
      this.run('INSERT INTO members (room_id, creature, life, name, n, joined_at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT DO UPDATE SET left_at = NULL, joined_at = excluded.joined_at, name = excluded.name',
        roomId, w.creature, w.life, this.nameFor(w.creature), n, this.now())
      this.mark(roomId, 'came', w)
    }
    this.meet([...before, ...fresh], 'room')
    for (const w of fresh) {
      this.tell([w], 'in', roomId, null, { with: this.inRoom(roomId).filter((l) => l.creature !== w.creature).map((l) => this.nameFor(l.creature)) })
      this.tell(before, 'came', roomId, null, { who: this.nameFor(w.creature) })
    }
  }
  changeRoom(id: unknown, set: { name?: unknown; add?: unknown; remove?: unknown; head?: unknown; /** who answers words that name nobody; null: whoever is there the longest */ lead?: unknown }): void {
    this.tx(() => {
      const r = this.open(id), roomId = r.id as number
      if (set.head !== undefined) {
        if (set.head !== null && !['pinned', 'closed', 'away'].includes(set.head as string)) throw new No('head must be pinned, closed, away or null')
        this.run('UPDATE rooms SET head = ? WHERE id = ?', set.head as string | null, roomId)
      }
      if (set.name === undefined && set.add === undefined && set.remove === undefined && set.lead === undefined) return
      if (r.kind !== 'room') throw new No('this room is for the two of you', 409)
      if (set.name !== undefined) {
        const name = this.roomName(set.name, roomId)
        if (name !== r.name) {
          this.run('UPDATE rooms SET name = ? WHERE id = ?', name, roomId)
          this.mark(roomId, 'named', null, name)
          this.tell(this.inRoom(roomId), 'named', roomId, null, { was: r.name })
        }
      }
      if (set.remove !== undefined) {
        if (!Array.isArray(set.remove)) throw new No('remove must be a list of creature ids')
        for (const l of this.inRoom(roomId).filter((m) => (set.remove as unknown[]).includes(m.creature))) this.out(roomId, l)
      }
      if (set.add !== undefined) this.let(roomId, this.several(set.add))
      if (set.lead !== undefined) this.setLead(roomId, set.lead)
    })
  }
  private out(roomId: number, l: Life, name = this.nameFor(l.creature)): void {
    this.run('UPDATE members SET left_at = ?, name = ? WHERE room_id = ? AND creature = ? AND life = ?', this.now(), name, roomId, l.creature, l.life)
    this.run("INSERT INTO words (room_id, kind, creature, life, name, text, at) VALUES (?, 'went', ?, ?, ?, '', ?)", roomId, l.creature, l.life, name, this.now())
    this.tell([l], 'out', roomId, null)
    this.tell(this.inRoom(roomId), 'went', roomId, null, { who: name })
    // whoever waits for its answer hears at once that none will come, unless others are still to answer
    const open = this.all('SELECT * FROM calls WHERE room_id = ? AND creature = ? AND life = ? AND answered_at IS NULL AND at > ?', roomId, l.creature, l.life, this.now() - DAY)
    for (const c of open) this.run('UPDATE calls SET answered_at = ?, told = ? WHERE id = ?', this.now(), LEFT, c.id as number)
    for (const by of this.inRoom(roomId)) {
      const mine = open.filter((c) => c.by === by.creature && c.by_life === by.life && !c.told)
      if (mine.some((c) => c.hands || !this.one('SELECT 1 AS y FROM calls WHERE word_id = ? AND answered_at IS NULL LIMIT 1', c.word_id as number))) this.tell([by], 'answer', roomId, null, { text: `In ${JSON.stringify(this.roomNow(this.room(roomId)))}: ${JSON.stringify(name)} left before it answered. Answer your person there now with what you have, and say what is missing.`, wakes: true })
    }
  }
  closeRoom(id: unknown): void {
    this.tx(() => {
      const r = this.open(id), roomId = r.id as number
      if (r.kind !== 'room') throw new No('this room is for the two of you', 409)
      this.mark(roomId, 'closed', null)
      this.tell(this.inRoom(roomId), 'closed', roomId, null)
      this.run('UPDATE members SET left_at = ? WHERE room_id = ? AND left_at IS NULL', this.now(), roomId)
      this.run('UPDATE rooms SET closed_at = ? WHERE id = ?', this.now(), roomId)
    })
  }
  /** Whoever has died since is in no room any more. A new life in the same place knows nobody and is in none. */
  settle(): void {
    const over = (id: number, life: number) => { const l = this.people.life(id); return l !== undefined && l?.id !== life }
    const gone = this.all('SELECT room_id, creature, life, name FROM members WHERE left_at IS NULL').filter((m) => over(m.creature as number, m.life as number))
    const ones = this.all("SELECT id, creature, life FROM rooms WHERE kind = 'one' AND closed_at IS NULL").filter((r) => over(r.creature as number, r.life as number))
    if (gone.length + ones.length === 0) return
    this.tx(() => {
      for (const m of gone) this.out(m.room_id as number, { creature: m.creature as number, life: m.life as number }, m.name as string)
      for (const r of ones) this.run('UPDATE rooms SET closed_at = ? WHERE id = ?', this.now(), r.id as number)
    })
  }
  /** The room with one creature alone, made the first time. */
  roomWith(id: unknown): number {
    const l = typeof id === 'number' && this.people.ids().includes(id) ? this.people.life(id) : null
    if (!l) throw new No('nobody lives there', 404)
    const have = () => this.one("SELECT id FROM rooms WHERE kind = 'one' AND creature = ? AND life = ?", id as number, l.id) as { id: number } | undefined
    // only looked at where it is there already: the chat can be read with a full disk
    const there = have()
    if (there) return there.id
    this.run("INSERT OR IGNORE INTO rooms (kind, creature, life, created_at) VALUES ('one', ?, ?, ?)", id as number, l.id, this.now())
    return have()!.id
  }

  // ---- words
  private word(id: unknown): Row {
    const w = typeof id === 'number' && Number.isInteger(id) ? this.one("SELECT * FROM words WHERE id = ? AND kind = 'said'", id) : undefined
    if (!w) throw new No('no such message', 404)
    return w
  }
  private readers(room: Row): Life[] {
    return room.kind === 'one' ? [{ creature: room.creature as number, life: room.life as number }] : this.inRoom(room.id as number)
  }
  private readersOf(w: Row, room: Row): Life[] {
    return this.readers(room).filter((l) => w.only_to === null || (l.creature === w.only_to && l.life === w.only_life))
  }
  /** The one in the room for whom words are, or null for all: as the owner said, or else as what they answer was. */
  private onlyFor(room: Row, only: unknown, answers: Row | null): Life | null {
    if (only === null || (only === undefined && answers?.only_to == null)) return null
    const id = only === undefined ? answers!.only_to : only
    const to = this.readers(room).find((l) => l.creature === id && (only !== undefined || l.life === answers!.only_life))
    if (!to) throw new No('that one is not in this room', 409)
    if (room.kind === 'one') return null
    if (!this.mayKnow(to.creature, 'only')) throw new No(`the engine of ${this.nameFor(to.creature)} is from before words for one alone in a room; update it first, or write to it in the room you have with it`, 409)
    return to
  }
  private textOf(v: unknown, mayBeEmpty: boolean): string {
    if (v === undefined && mayBeEmpty) return ''
    if (typeof v !== 'string' || v.length > MAX_WORDS || (!mayBeEmpty && !v.trim())) throw new No(`text must be 1 to ${MAX_WORDS} characters`)
    return v
  }
  /** The files of a message, by whoever may put them there: a creature only its own. */
  private filesOf(v: unknown, by: Life | null): FileRef[] {
    if (v === undefined) return []
    if (!Array.isArray(v) || v.length > MAX_FILES || new Set(v).size !== v.length) throw new No(`files must be a list of up to ${MAX_FILES} files`)
    return v.map((id) => {
      const f = typeof id === 'string' ? this.one(`SELECT f.* FROM files f WHERE f.id = ? AND ${STANDS}`, id) : undefined
      if (!f || (by && (f.creature !== by.creature || f.life !== by.life))) throw new No('no such file', 404)
      return { id: f.id as string, name: f.name as string, type: f.type as string, size: f.size as number }
    })
  }
  private put(room: Row, by: Life | null, w: { text: string; files: FileRef[]; answers?: number | null; aside?: boolean; about?: string | null; passed?: boolean; ask?: (string | Choice)[] | null; at?: number; only?: Life | null; brief?: Brief | null; to?: number[] | null }): number {
    const id = Number(this.run('INSERT INTO words (room_id, creature, life, name, text, at, answers, aside, about, passed, ask, only_to, only_life, brief, for_ids) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      room.id as number, by?.creature ?? PERSON, by?.life ?? 0, by ? this.nameFor(by.creature) : null, w.text, w.at ?? this.now(), w.answers ?? null, w.aside ? 1 : 0, w.about ?? null, w.passed ? 1 : 0, w.ask ? JSON.stringify(w.ask) : null, w.only?.creature ?? null, w.only?.life ?? null, w.brief && Object.keys(w.brief).length ? JSON.stringify(w.brief) : null, w.to ? JSON.stringify(w.to) : null).lastInsertRowid)
    w.files.forEach((f, i) => this.run('INSERT INTO word_files VALUES (?, ?, ?, ?)', id, i, f.id, f.name))
    return id
  }

  /** The owner says something in a room. */
  say(roomId: unknown, d: Draft): { id: number; /** it was said already, with this key */ before?: true; /** what it was about was left out, as it named somebody unknown there */ aboutLeft?: true } {
    return this.tx(() => {
      const room = this.open(roomId), all = this.readers(room), key = typeof d.key === 'string' && /^[\w-]{8,64}$/.test(d.key) ? d.key : null
      const same = key && this.one('SELECT id FROM words WHERE room_id = ? AND creature = 0 AND sent_key = ? ORDER BY id DESC LIMIT 1', room.id as number, key)
      if (same) return { id: same.id as number, before: true as const }
      if (all.length === 0) throw new No('nobody is in this room', 409)
      if (room.kind === 'one') this.living(room.creature)
      const files = this.filesOf(d.files, null)
      if (files.length && room.kind === 'one') this.takesFiles(room)
      const text = this.textOf(d.text, files.length > 0)
      let ask: string[] | null = null
      if (d.ask !== undefined) {
        const l = Array.isArray(d.ask) ? d.ask.map(line) : []
        if (l.length < 2 || l.length > MAX_OPTIONS || l.some((x) => !x || x.length > 100) || new Set(l).size !== l.length) throw new No(`ask must be 2 to ${MAX_OPTIONS} different answers of up to 100 characters`)
        if (room.kind !== 'room') throw new No('a question for everyone needs a room', 409)
        ask = l as string[]
      }
      let old: Row | null = null
      if (d.answers !== undefined) {
        old = this.word(d.answers)
        if (old.room_id !== room.id || old.gone_at !== null) throw new No('no such message', 404)
      }
      const answers = old && old.id as number, only = this.onlyFor(room, d.only, old), to = only ? [only] : all
      if (only && ask) throw new No('a question for everyone is for all of them', 409)
      if (d.aside === true && answers === null) throw new No('say which message it is about')
      const about = line(d.about)?.slice(0, MAX_ABOUT) ?? null
      const names = this.unknownNames([text, ...(ask ?? []), ...files.map((f) => f.name)], to, null)
      if (names.length && d.namesOk !== true) throw new No(`somebody there does not know ${names.join(' or ')}. Send it anyway?`, 409, { needs: 'names', names })
      const left = about !== null && this.unknownNames([about], to, null).length > 0
      const id = this.put(room, null, { text, files, answers, aside: d.aside === true, about: left ? null : about, ask, only, to: only ? null : this.answering(room, text, old, ask !== null) })
      if (key) this.run('UPDATE words SET sent_key = ? WHERE id = ?', key, id)
      this.tell(to, 'said', room.id as number, id)
      return { id, ...(left ? { aboutLeft: true as const } : {}) }
    })
  }
  private takesFiles(room: Row): void {
    if (!this.hears(room.creature as number)) throw new No('it can’t take files yet. Was it just made? Then try again in a minute. If not, update it first', 409)
  }
  /** What goes into the inbox of a creature written to alone. */
  parcel(id: number): { text: string; n: number; files: FileRef[]; about?: string; answers?: string } {
    const w = this.word(id)
    const f = this.one("SELECT n FROM feed WHERE word_id = ? AND kind = 'said'", id) as { n: number }
    const a = w.answers === null ? undefined : this.word(w.answers)
    return { text: w.text as string, n: f.n, files: this.filesIn(id), ...(w.about ? { about: w.about as string } : {}), ...(a && a.gone_at === null ? { answers: this.answered(a) } : {}) }
  }
  /** What tells a creature which message is answered: how it begins, and its files. A helper takes up to 300 characters. */
  private answered(a: Row): string {
    const files = this.filesIn(a.id as number).map((f) => f.name), text = excerpt(a.text as string, 200)
    return excerpt([text, files.length ? `[with ${excerpt(files.join(', '), text ? 80 : 200)}]` : '', a.creature === PERSON ? '[words of their own]' : ''].filter(Boolean).join(' '), 300)
  }
  /** Kept until the creature's place has taken it, also when this program or its computer starts again. */
  post(id: number): void { this.run('INSERT OR IGNORE INTO posts (word_id) VALUES (?)', id) }
  posted(id: number): void { this.run('DELETE FROM posts WHERE word_id = ?', id) }
  lost(id: number, why: string): void { this.run('UPDATE posts SET lost = ? WHERE word_id = ?', why, id) }
  /** The oldest words that this one has still to get, or null. */
  nextPost(creature: number): number | null {
    return (this.one("SELECT p.word_id AS id FROM posts p JOIN words w ON w.id = p.word_id JOIN rooms r ON r.id = w.room_id WHERE p.lost IS NULL AND w.gone_at IS NULL AND r.closed_at IS NULL AND r.creature = ? ORDER BY p.word_id LIMIT 1", creature) as { id: number } | undefined)?.id ?? null
  }
  /** Whom words are kept for. */
  postsFor(): number[] { return this.all('SELECT DISTINCT r.creature FROM posts p JOIN words w ON w.id = p.word_id JOIN rooms r ON r.id = w.room_id WHERE p.lost IS NULL AND r.closed_at IS NULL').map((r) => r.creature as number) }
  /** It never reached the creature: as if it had not been said. */
  unsay(id: number): void {
    this.tx(() => { for (const s of ['DELETE FROM teams WHERE word_id = ?', 'DELETE FROM posts WHERE word_id = ?', 'DELETE FROM feed WHERE word_id = ?', 'DELETE FROM word_files WHERE word_id = ?', 'DELETE FROM words WHERE id = ?']) this.run(s, id) })
  }

  /** The owner's own words, said better. What was there before is kept. */
  edit(id: unknown, text: unknown, namesOk: unknown): void {
    this.tx(() => {
      const w = this.own(id), room = this.open(w.room_id)
      const t = this.textOf(text, this.filesIn(w.id as number).length > 0)
      if (t === w.text) return
      const names = this.unknownNames([t], this.readersOf(w, room), null)
      if (names.length && namesOk !== true) throw new No(`somebody there does not know ${names.join(' or ')}. Send it anyway?`, 409, { needs: 'names', names })
      this.run('INSERT INTO words_was VALUES (?, ?, ?)', w.id as number, w.text as string, this.now())
      this.run('UPDATE words SET text = ?, edited_at = ? WHERE id = ?', t, this.now(), w.id as number)
      this.tellHeard(w, room, 'changed', { was: excerpt(w.text as string) })
    })
  }
  private own(id: unknown): Row {
    const w = this.word(id)
    if (w.creature !== PERSON) throw new No('only your own words can be changed or taken back', 409)
    if (w.gone_at !== null) throw new No('it was taken back', 409)
    const room = this.room(w.room_id)
    if (room.kind === 'one' && !this.hears(room.creature as number)) throw new No('its engine is from before messages could be changed; update it first', 409)
    return w
  }
  takeBack(id: unknown): void {
    this.tx(() => {
      const w = this.own(id)
      this.run('UPDATE words SET gone_at = ? WHERE id = ?', this.now(), w.id as number)
      const room = this.open(w.room_id)
      this.tellHeard(w, room, 'gone', { was: excerpt(w.text as string) })
      this.callOff(w, room, false)
    })
  }
  /** Undo of takeBack. */
  bringBack(id: unknown): void {
    this.tx(() => {
      const w = this.word(id)
      if (w.gone_at === null) return
      const room = this.open(w.room_id)
      this.run('UPDATE words SET gone_at = NULL WHERE id = ?', w.id as number)
      this.tellHeard(w, room, 'back')
      this.callOff(w, room, true)
    })
  }
  /** Tells of a change those who were given these words and are still there. */
  private tellHeard(w: Row, room: Row, kind: string, data: Row = {}): void {
    const had = new Set(this.all("SELECT creature, life FROM feed WHERE word_id = ? AND kind = 'said'", w.id as number).map((r) => `${r.creature}@${r.life}`))
    this.tell(this.readers(room).filter((l) => room.kind === 'one' || had.has(`${l.creature}@${l.life}`)), kind, room.id as number, w.id as number, data)
  }
  pin(id: unknown, on: unknown): void {
    this.run('UPDATE words SET pinned_at = ? WHERE id = ?', on === true ? this.now() : null, this.word(id).id as number)
  }
  private putFace(w: Row, who: number, face: unknown, on: boolean): string {
    const f = line(face)
    if (!f || f.length > 24) throw new No('a face must be 1 to 24 characters')
    if (w.gone_at !== null) throw new No('it was taken back', 409)
    if (on) this.run('INSERT OR IGNORE INTO faces VALUES (?, ?, ?, ?)', w.id as number, who, f, this.now())
    else this.run('DELETE FROM faces WHERE word_id = ? AND creature = ? AND face = ?', w.id as number, who, f)
    return f
  }
  /** Whoever said it is told of a face, once, while it is still there. */
  private tellFace(w: Row, room: Row, by: Row, face: string): void {
    const to = this.readers(room).filter((l) => l.creature === w.creature && l.life === w.life)
    if (this.one("SELECT 1 AS y FROM feed WHERE word_id = ? AND kind = 'face' AND data ->> 'face' = ? AND data ->> 'who' IS ?", w.id as number, face, (by.who as string | undefined) ?? null)) return
    this.tell(to, 'face', room.id as number, w.id as number, { face, ...by })
  }
  face(id: unknown, face: unknown, on: boolean): void {
    this.tx(() => {
      const w = this.word(id), room = this.open(w.room_id)
      const f = this.putFace(w, PERSON, face, on)
      if (on && w.creature !== PERSON) this.tellFace(w, room, { person: true }, f)
    })
  }
  private putStand(w: Row, who: number, option: unknown): void {
    const ask = w.ask ? JSON.parse(w.ask as string) as string[] : null
    if (!ask || w.gone_at !== null || w.creature !== PERSON) throw new No('that is not a question', 409)
    const i = typeof option === 'string' ? ask.findIndex((o) => o.toLowerCase() === option.trim().toLowerCase()) : typeof option === 'number' ? option : -1
    if (option !== null && !(Number.isInteger(i) && i >= 0 && i < ask.length)) throw new No(`the answers are: ${ask.map((a) => JSON.stringify(a)).join(', ')}`)
    if (option === null) this.run('DELETE FROM stands WHERE word_id = ? AND creature = ?', w.id as number, who)
    else this.run('INSERT INTO stands VALUES (?, ?, ?, ?) ON CONFLICT DO UPDATE SET option = excluded.option, at = excluded.at', w.id as number, who, i, this.now())
  }
  stand(id: unknown, option: unknown): void {
    this.tx(() => { const w = this.word(id); this.open(w.room_id); this.putStand(w, PERSON, option) })
  }
  /** Passes a message on to another room, without who said it, and without the names of those unknown there. */
  pass(id: unknown, to: unknown): number {
    return this.tx(() => {
      const w = this.word(id)
      if (w.gone_at !== null) throw new No('it was taken back', 409)
      const room = this.open(to), readers = this.readers(room)
      if (readers.length === 0) throw new No('nobody is in this room', 409)
      if (room.kind === 'one') this.living(room.creature)
      const files = this.filesIn(w.id as number)
      if (files.length && room.kind === 'one') this.takesFiles(room)
      let text = w.text as string
      for (const n of this.unknownNames([text, ...files.map((f) => f.name)], readers, null)) {
        text = text.replace(nameRe(n), SOMEONE)
        for (const f of files) f.name = f.name.replace(nameRe(n), SOMEONE)
      }
      const made = this.put(room, null, { text: text.slice(0, MAX_WORDS), files, passed: true, to: this.answering(room, text, null, false) })
      this.tell(readers, 'said', room.id as number, made)
      return made
    })
  }

  // ---- files
  fileAt(id: string): string { return join(this.folder, id) }
  /** The largest file that this creature, or the person, may send now, in bytes, and why a larger one is not taken. */
  roomFor(by: Life | null): { most: number; why: string } {
    const mb = (n: number) => `${Math.floor(n / 1024 / 1024)} MB`
    const disk = statfsSync(this.folder), fits = Math.max(SMALL_FILE, disk.bavail * disk.bsize - SPARE)
    const left = by ? MAX_KEPT + this.moreFor(by) - this.keptOf(by.creature) : MAX_FILE
    if (left < Math.min(fits, MAX_FILE)) return { most: left, why: `there is no room for more of your files here: ${left < 1024 * 1024 ? 'nothing' : mb(left)} is left of ${Math.round((MAX_KEPT + this.moreFor(by!)) / 1024 ** 3 * 10) / 10} GB` }
    return fits < MAX_FILE ? { most: fits, why: `the disk of this home is nearly full: a file may be up to ${mb(fits)} now` } : { most: MAX_FILE, why: 'a file may be up to 1 GB' }
  }
  /** What its files take here: the same content, sent again, lies on the disk once and counts once. */
  private keptOf(creature: number): number { return (this.one(`SELECT coalesce(sum(size), 0) AS n FROM (SELECT max(f.size) AS size FROM files f LEFT JOIN file_sums s ON s.id = f.id WHERE f.creature = ? AND ${STANDS} GROUP BY coalesce(s.sum, f.id))`, creature) as { n: number }).n }
  private moreFor(l: Life): number { return (this.one('SELECT bytes FROM more_room WHERE creature = ? AND life = ?', l.creature, l.life)?.bytes as number | undefined) ?? 0 }
  /** More room for its files here, for good: so many percent of what everyone has, and never more than `most` percent in all. */
  giveRoom(id: number, percent: number, most: number): void {
    this.tx(() => {
      const l = this.living(id), add = Math.round(MAX_KEPT * percent / 100), bytes = this.moreFor(l) + add
      if (bytes > MAX_KEPT * most / 100 + 1) throw new No(`with that it would have more than ${most}% above what everyone has`, 409)
      const disk = statfsSync(this.folder)
      if (disk.bavail * disk.bsize < add + SPARE) throw new No('there is not enough free on the disk of this computer', 409)
      this.run('INSERT INTO more_room VALUES (?, ?, ?) ON CONFLICT DO UPDATE SET life = excluded.life, bytes = excluded.bytes', l.creature, l.life, bytes)
    })
  }
  newFileId(): string { return randomBytes(12).toString('hex') }
  keep(id: string, by: Life | null, name: unknown, size: number): FileRef {
    const n = fileName(name), type = typeOf(n)
    this.run('INSERT INTO files VALUES (?, ?, ?, ?, ?, ?, ?)', id, by?.creature ?? PERSON, by?.life ?? 0, n, type, size, this.now())
    this.sweep()
    return { id, name: n, type, size }
  }
  /** A film goes through several hands, and each hands it on as a file of its own: the same content takes the room on the disk
   *  once. Each name goes by itself, and the last one takes the content along. Nothing writes into a file that is kept. */
  once(id: string, sum: string): void {
    const twin = this.all('SELECT id FROM file_sums WHERE sum = ? AND id <> ?', sum, id).map((r) => this.fileAt(r.id as string)).find((f) => existsSync(f)), at = this.fileAt(id)
    this.run('INSERT OR REPLACE INTO file_sums VALUES (?, ?)', id, sum)
    if (twin) try { linkSync(twin, `${at}.part`); renameSync(`${at}.part`, at) } catch { rmSync(`${at}.part`, { force: true }) /* a disk that can't: then it is there twice */ }
  }
  /** Files in no message a day after they came. Those of a creature wait longer: what it said to its owner alone is read from its brain, whenever that is.
   *  What was taken back can come again for a moment; a day later its files are gone for good, as whoever took them back expects. */
  private sweep(): void {
    const day = this.now() - DAY
    this.run('DELETE FROM word_files WHERE word_id IN (SELECT id FROM words WHERE gone_at < ?)', day)
    for (const f of this.all('SELECT id FROM files WHERE at < CASE creature WHEN 0 THEN ? ELSE ? END AND id NOT IN (SELECT file_id FROM word_files) AND id NOT IN (SELECT file_id FROM held)', this.now() - DAY, this.now() - 30 * DAY)) {
      this.run('DELETE FROM erased WHERE file_id = ?', f.id as string)
      this.run('DELETE FROM files WHERE id = ?', f.id as string)
      this.run('DELETE FROM file_sums WHERE id = ?', f.id as string)
      rmSync(this.fileAt(f.id as string), { force: true })
    }
  }
  private filesIn(wordId: number): FileRef[] {
    return this.all('SELECT f.id, w.name, f.type, f.size, e.at AS erased FROM word_files w JOIN files f ON f.id = w.file_id LEFT JOIN erased e ON e.file_id = f.id WHERE w.word_id = ? ORDER BY w.pos', wordId).map(({ erased, ...f }) => (erased === null ? f : { ...f, erased })) as unknown as FileRef[]
  }
  /** What was kept with files in it, such as a job, with what is true of them now: whether one was erased meanwhile. */
  asNow<T>(v: T): T {
    const gone = new Map(this.all('SELECT file_id, at FROM erased').map((r) => [r.file_id as string, r.at as number]))
    if (!gone.size) return v
    const walk = (x: unknown): unknown => {
      if (Array.isArray(x)) return x.map(walk)
      if (!x || typeof x !== 'object') return x
      const o = Object.fromEntries(Object.entries(x).map(([k, y]) => [k, walk(y)])), at = 'size' in o && typeof o.id === 'string' ? gone.get(o.id) : undefined
      return at === undefined ? o : { ...o, erased: at }
    }
    return walk(v) as T
  }

  wasErased(id: string): boolean { return this.one('SELECT 1 AS y FROM erased WHERE file_id = ?', id) !== undefined }

  /** All files that stand in a message, each once. */
  allFiles(q: string, o: FileAsk = {}): { files: FileRow[]; more: boolean } {
    const where = [STANDS], args: (string | number)[] = [], words = q.trim() ? lookFor(q) : null, limit = Math.min(1000, o.limit || 60)
    if (q.trim() && !words) return { files: [], more: false }
    if (words) { const n = sift(this.db, words, 'n.name'); where.push(n.sql); args.push(...n.args) }
    if (o.kind === 'other') where.push(...(['pictures', 'sounds', 'films'] as const).map((k) => `f.type NOT LIKE '${KINDS[k]}'`))
    else if (o.kind) { where.push('f.type LIKE ?'); args.push(KINDS[o.kind]) }
    if (o.from !== undefined) { where.push('f.creature = ?'); args.push(o.from) }
    const l = this.all(`SELECT f.id, n.name, f.type, f.size, f.creature, f.life, min(w.id) AS word, w.at, w.room_id, w.name AS by FROM files f JOIN word_files n ON n.file_id = f.id JOIN words w ON w.id = n.word_id AND w.gone_at IS NULL
      WHERE ${where.join(' AND ')} GROUP BY f.id ORDER BY ${o.largest ? 'f.size DESC, ' : ''}word DESC, n.pos LIMIT ? OFFSET ?`, ...args, limit + 1, o.skip ?? 0)
    return { more: l.length > limit, files: l.slice(0, limit).map((r) => ({
      id: r.id as string, name: r.name as string, type: r.type as string, size: r.size as number, at: r.at as number, word: r.word as number, room: r.room_id as number,
      creature: r.creature === PERSON ? null : r.creature as number, by: r.creature === PERSON ? null : this.toPerson(r.by, r.creature, r.life), used: this.usesOf(r.id as string),
    })) }
  }
  private usesOf(id: string): ('whiteboard' | 'work')[] { return [...new Set(this.all('SELECT by FROM held WHERE file_id = ?', id).map((h) => ((h.by as string).startsWith('whiteboard:') ? 'whiteboard' as const : 'work' as const)))] }
  /** What all files take on the disk, and whose they are. `most`: what one may have in all; null for the person. */
  filesRoom(): { files: number; free: number; of: FilesOf[] } {
    const disk = statfsSync(this.folder), many = this.all(`SELECT f.creature, count(*) AS n, max(f.at) AS at FROM files f WHERE ${STANDS} GROUP BY f.creature`).map((r) => [r.creature as number, r.n as number, r.at as number] as const)
    const of = many.map(([id, files, at]) => { const life = id === PERSON ? null : this.people.life(id); return { creature: id === PERSON ? null : id, files, at, size: this.keptOf(id), most: life ? MAX_KEPT + this.moreFor({ creature: id, life: life.id }) : null } }).sort((a, b) => b.size - a.size)
    return { files: of.reduce((n, x) => n + x.files, 0), free: disk.bavail * disk.bsize, of }
  }
  /** Erases files for good, at the word of the person. Their names stay where they were sent. One on a whiteboard is a part of it, and stays. */
  eraseFiles(ids: unknown): { erased: number; freed: number } {
    if (!Array.isArray(ids) || !ids.length || ids.length > 200 || ids.some((x) => typeof x !== 'string' || !FILE_ID.test(x))) throw new No('ids must be a list of 1 to 200 files')
    const gone = this.tx(() => {
      const l = [...new Set(ids as string[])].map((id) => this.one(`SELECT f.id, f.name, f.size FROM files f WHERE f.id = ? AND ${STANDS}`, id)).filter((f) => f !== undefined)
      for (const f of l) if (this.usesOf(f.id as string).includes('whiteboard')) throw new No(`${f.name} stands on a whiteboard; take it off there first`, 409)
      for (const f of l) { this.run('INSERT INTO erased VALUES (?, ?)', f.id as string, this.now()); this.run('DELETE FROM file_sums WHERE id = ?', f.id as string) }
      return l
    })
    // the last name of a content takes it along: only then is there more room
    let freed = 0
    for (const f of gone) { const at = this.fileAt(f.id as string); if ((statSync(at, { throwIfNoEntry: false })?.nlink ?? 0) === 1) freed += f.size as number; rmSync(at, { force: true }) }
    return { erased: gone.length, freed }
  }
  /** A file, for the owner, or for a creature that was given it or sent it. */
  /** Which creature gave a file to the chat; null: the person, or no such file. */
  fileFrom(id: string): number | null { const c = FILE_ID.test(id) ? this.one('SELECT creature FROM files WHERE id = ?', id)?.creature as number | undefined : undefined; return c === undefined || c === PERSON ? null : c }
  file(id: string, by: Life | null): FileRef | null {
    if (!FILE_ID.test(id) || !existsSync(this.fileAt(id))) return null
    const f = this.one('SELECT id, name, type, size, creature, life FROM files WHERE id = ?', id)
    if (!f) return null
    let { name } = f as { name: string }
    if (by && !(f.creature === by.creature && f.life === by.life)) {
      const given = this.one(`SELECT wf.name FROM word_files wf JOIN words w ON w.id = wf.word_id JOIN feed e ON e.word_id = w.id AND e.kind IN ('said', 'back')
        WHERE wf.file_id = ? AND w.gone_at IS NULL AND e.creature = ? AND e.life = ? LIMIT 1`, id, by.creature, by.life)
      const known = (given?.name as string | undefined) ?? this.lent?.(id, by)
      if (!known) return null
      name = known
    }
    return { id, name, type: f.type as string, size: f.size as number }
  }

  // ---- the words between a creature and the owner alone: its brain has them too, and says what was read
  /** When the newest of these was said that is here already; 0 for none. */
  syncedTo(creature: number): number {
    return (this.one('SELECT coalesce(max(brain_at), 0) AS at FROM words WHERE room_id = ?', this.roomWith(creature)) as { at: number }).at
  }
  sync(creature: number, rows: BrainWord[]): void {
    const roomId = this.roomWith(creature), room = this.room(roomId), l: Life = { creature, life: room.life as number }
    this.tx(() => {
      const linked = new Map(this.all('SELECT id, brain_id, brain_at, read_at FROM words WHERE room_id = ? AND brain_id IS NOT NULL', roomId).map((r) => [`${r.brain_id}@${r.brain_at}`, r]))
      const link = (id: number, b: BrainWord) => this.run('UPDATE words SET brain_id = ?, brain_at = ?, read_at = ? WHERE id = ?', b.id, b.at, b.readAt, id)
      for (const b of rows) {
        const has = linked.get(`${b.id}@${b.at}`)
        if (has) { if (b.direction === 'in' && b.readAt !== null && has.read_at === null) link(has.id as number, b); continue }
        if (b.direction === 'in') {
          const sent = b.n ? this.one("SELECT w.id FROM feed f JOIN words w ON w.id = f.word_id WHERE f.creature = ? AND f.life = ? AND f.n = ? AND f.kind = 'said' AND w.room_id = ?", creature, l.life, b.n, roomId)
            // an engine that knows no numbers: the first one with these words that it had not taken yet
            : this.one("SELECT id FROM words WHERE room_id = ? AND kind = 'said' AND creature = 0 AND brain_id IS NULL AND text = ? ORDER BY id LIMIT 1", roomId, b.text)
          if (sent) { link(sent.id as number, b); this.posted(sent.id as number); continue }
          link(this.put(room, null, { text: b.text, files: [], at: b.at }), b)
          continue
        }
        let files: FileRef[] = []
        try { files = this.filesOf((JSON.parse(b.files ?? '[]') as { id: string }[]).map((f) => f.id), l) } catch { /* not its own, or gone: the words stand alone */ }
        const answers = b.answers ? this.one("SELECT word_id FROM feed WHERE creature = ? AND life = ? AND n = ? AND kind = 'said'", creature, l.life, b.answers)?.word_id as number | undefined : undefined
        // words that take a question back answer it: it waits no more
        const { settles, pair: _, ...brief } = briefOf(b.brief), settled = settles === undefined ? undefined : this.one('SELECT id FROM words WHERE room_id = ? AND brain_id = ? AND creature = ? AND life = ? AND ask IS NOT NULL ORDER BY id DESC LIMIT 1', roomId, settles, creature, l.life)?.id as number | undefined
        const ask = choicesOf(b.ask)
        // a new live view begins unfed
        if (!ask && brief.view) this.run('DELETE FROM meta WHERE key = ?', `view:${creature}`)
        link(this.put(room, l, { text: b.text, files, at: b.at, answers: settled ?? answers ?? null, ask, brief: ask ? brief : brief.view ? { view: brief.view, tall: brief.tall } : null }), b)
      }
    })
  }

  // ---- what the owner sees
  private view(w: Row): WordView {
    const id = w.id as number, gone = w.gone_at !== null, room = this.room(w.room_id)
    const group = <K extends string | number>(rows: Row[], key: string) => { const m = new Map<K, number[]>(); for (const r of rows) m.set(r[key] as K, [...(m.get(r[key] as K) ?? []), r.creature as number]); return m }
    const a = w.answers === null ? null : this.word(w.answers)
    const stands = w.ask ? group<number>(this.all('SELECT creature, option FROM stands WHERE word_id = ? ORDER BY at', id), 'option') : null
    const only = w.only_to as number | null, post = w.creature === PERSON && room.kind === 'one' ? this.one('SELECT lost FROM posts WHERE word_id = ?', id) : undefined
    return {
      id, room: w.room_id as number, kind: w.kind as WordView['kind'], creature: w.creature === PERSON ? null : w.creature as number, name: w.creature === PERSON ? w.name as string | null : this.toPerson(w.name, w.creature, w.life), text: gone ? '' : w.text as string, at: w.at as number,
      editedAt: w.edited_at as number | null, gone, answers: a && { id: a.id as number, name: this.toPerson(a.name, a.creature, a.life), text: a.gone_at === null ? excerpt(a.text as string) : '', ...(a.gone_at === null ? someFiles(this.filesIn(a.id as number)) : {}) }, aside: w.aside === 1, about: w.about as string | null, passed: w.passed === 1,
      files: gone ? [] : this.filesIn(id), faces: [...group<string>(this.all('SELECT creature, face FROM faces WHERE word_id = ? ORDER BY at', id), 'face')].map(([face, who]) => ({ face, who })),
      ask: stands && (JSON.parse(w.ask as string) as (string | Choice)[]).map((o, i) => (typeof o === 'string' ? { text: o, who: stands.get(i) ?? [] } : { text: o.text, who: [], ...(o.file ? { file: o.file } : {}), ...(o.part ? { part: true as const, ...(o.suggest ? { suggest: o.suggest } : {}), ...(o.choices ? { choices: o.choices } : {}), ...(o.many ? { many: true as const } : {}), ...(o.wants ? { wants: o.wants } : {}), ...(o.by ? { by: o.by } : {}), ...(o.connect ? { connect: o.connect } : {}) } : {}) })),
      ...(w.ask && w.creature !== PERSON ? { asks: { ...this.asksOf(w), ...briefOf(w.brief) } } : {}), ...(!w.ask && w.creature !== PERSON && w.brief && !gone ? (({ view, tall }) => (view ? { shows: { view, tall: tall! } } : {}))(briefOf(w.brief)) : {}), pinned: w.pinned_at !== null,
      only: only === null ? null : { creature: only, name: (this.one('SELECT name FROM members WHERE room_id = ? AND creature = ? AND life = ? AND left_at IS NOT NULL', w.room_id as number, only, w.only_life as number)?.name as string | null | undefined) ?? this.people.name(only) ?? this.people.role?.(only) ?? null },
      to: this.forOf(w),
      did: w.did ? JSON.parse(w.did as string) as Record<string, unknown> : null,
      ...(post ? { sending: post.lost === null ? 'waits' as const : 'lost' as const } : {}),
      readBy: w.kind !== 'said' ? [] : room.kind === 'one' ? (w.creature === PERSON && w.read_at !== null ? [room.creature as number] : [])
        : this.all("SELECT f.creature FROM feed f JOIN heard h ON h.creature = f.creature AND h.life = f.life WHERE f.word_id = ? AND f.kind = 'said' AND h.read_n >= f.n AND f.creature <> ? ORDER BY f.creature", id, w.creature as number).map((r) => r.creature as number),
    }
  }
  rooms(): RoomView[] {
    return this.all('SELECT * FROM rooms ORDER BY id').map((r) => {
      const last = this.one('SELECT * FROM words WHERE room_id = ? ORDER BY id DESC LIMIT 1', r.id as number)
      return {
        id: r.id as number, kind: r.kind as 'one' | 'room', name: this.roomNow(r), among: r.made_by !== null && this.one("SELECT 1 AS y FROM words WHERE room_id = ? AND creature = ? AND kind = 'said' LIMIT 1", r.id as number, PERSON) === undefined, creature: r.creature as number | null, closed: r.closed_at !== null, head: r.head as string | null, createdAt: r.created_at as number, readTo: r.read_id as number,
        members: this.all('SELECT creature, joined_at FROM members WHERE room_id = ? AND left_at IS NULL ORDER BY creature', r.id as number).map((m) => ({ creature: m.creature as number, name: this.people.name(m.creature as number) ?? this.people.role?.(m.creature as number) ?? null, since: m.joined_at as number, hears: this.hears(m.creature as number), takesOnly: this.mayKnow(m.creature as number, 'only') })),
        unread: (this.one("SELECT count(*) AS n FROM words WHERE room_id = ? AND id > ? AND creature <> 0 AND kind = 'said'", r.id as number, r.read_id as number) as { n: number }).n,
        again: r.again_id === null ? 0 : (this.one("SELECT count(*) AS n FROM words WHERE room_id = ? AND id >= ? AND creature <> 0 AND kind = 'said'", r.id as number, r.again_id as number) as { n: number }).n,
        last: last ? this.view(last) : null, ...this.leadOf(r), ...(r.kind === 'room' && r.closed_at === null ? this.askedIn(r.id as number) : {}),
      }
    })
  }
  /** Up to `limit` messages of a room in order: the newest, or those before or after one. */
  words(roomId: unknown, o: { before?: number; after?: number; limit?: number; pinned?: boolean } = {}): WordView[] {
    const id = this.room(roomId).id as number, limit = Math.min(200, Math.max(1, o.limit ?? 50)), up = o.after !== undefined
    const rows = this.all(`SELECT * FROM words WHERE room_id = ? AND id > ? AND id < ? ${o.pinned ? 'AND pinned_at IS NOT NULL' : ''} ORDER BY id ${up ? 'ASC' : 'DESC'} LIMIT ?`, id, o.after ?? 0, o.before ?? Number.MAX_SAFE_INTEGER, limit)
    return (up ? rows : rows.reverse()).map((w) => this.view(w))
  }
  see(roomId: unknown, wordId?: unknown): Row {
    const r = this.room(roomId)
    const last = (this.one('SELECT coalesce(max(id), 0) AS n FROM words WHERE room_id = ?', r.id as number) as { n: number }).n
    this.run('UPDATE rooms SET again_id = NULL, read_id = max(read_id, ?) WHERE id = ?', typeof wordId === 'number' ? Math.min(wordId, last) : last, r.id as number)
    return r
  }
  /** New again from this message on, until the owner opens the room the next time. What was read before stays read for everybody else who asks. */
  seeAgain(roomId: unknown, wordId: unknown): void {
    const r = this.room(roomId)
    if (typeof wordId !== 'number' || !this.one("SELECT 1 AS y FROM words WHERE id = ? AND room_id = ? AND kind = 'said' AND creature <> ?", wordId, r.id as number, PERSON)) throw new No('there is no such message of an agent here', 404)
    this.run('UPDATE rooms SET again_id = ? WHERE id = ?', wordId, r.id as number)
  }
  /** Counts as read what was said up to then, in a room whose words came from elsewhere just now. */
  seeUntil(roomId: number, at: number): void {
    this.run("UPDATE rooms SET read_id = max(read_id, (SELECT coalesce(max(id), 0) FROM words WHERE room_id = ? AND at <= ?)) WHERE id = ?", roomId, at, roomId)
    this.run('UPDATE rooms SET aside_id = max(aside_id, read_id) WHERE id = ?', roomId)
  }
  /** When the owner last said something to a creature alone; 0 for never. */
  lastSaidTo(creature: number): number {
    const l = this.people.life(creature)
    return l ? (this.one(`SELECT coalesce(max(w.at), 0) AS at FROM words w JOIN rooms r ON r.id = w.room_id WHERE r.kind = 'one' AND r.creature = ? AND r.life = ? AND ${OWNERS}`, creature, l.id) as { at: number }).at : 0
  }
  /** The same, also in the rooms it is in. */
  lastSaidNear(me: Life): number {
    return (this.one(`SELECT coalesce(max(w.at), 0) AS at FROM words w JOIN rooms r ON r.id = w.room_id WHERE w.kind = 'said' AND w.creature = ? AND w.gone_at IS NULL
      AND ((r.kind = 'one' AND r.creature = ? AND r.life = ?) OR EXISTS (SELECT 1 FROM members m WHERE m.room_id = r.id AND m.creature = ? AND m.life = ? AND m.left_at IS NULL))`, PERSON, me.creature, me.life, me.creature, me.life) as { at: number }).at
  }
  /** What the owner wrote last to it alone, the newest first. */
  saidTo(me: Life, many: number): string[] {
    return (this.all("SELECT w.text FROM words w JOIN rooms r ON r.id = w.room_id WHERE r.kind = 'one' AND r.creature = ? AND r.life = ? AND w.kind = 'said' AND w.creature = ? AND w.gone_at IS NULL ORDER BY w.id DESC LIMIT ?", me.creature, me.life, PERSON, many) as { text: string }[]).map((w) => w.text)
  }
  /** How much a creature wrote to the owner alone that was neither answered nor put aside, read or not. */
  unansweredFrom(creature: number): number {
    const l = this.people.life(creature)
    return l ? (this.one(`SELECT count(*) AS n FROM words x JOIN rooms r ON r.id = x.room_id WHERE r.kind = 'one' AND r.creature = ? AND r.life = ? AND x.creature <> 0 AND x.kind = 'said' AND x.ask IS NULL
      AND NOT EXISTS (SELECT 1 FROM words q WHERE q.id = x.answers AND q.creature <> 0 AND q.ask IS NOT NULL)
      AND x.id > max(r.aside_id, (SELECT coalesce(max(w.id), 0) FROM words w WHERE w.room_id = r.id AND ${OWNERS}))`, creature, l.id) as { n: number }).n : 0
  }
  // ---- a creature's question to the owner alone: answered by the owner's words to it, put aside, or taken back by itself
  private asksOf(w: Row): { open: boolean; chose: string | null } {
    const a = this.one('SELECT text, kind FROM words WHERE answers = ? AND (creature = 0 OR creature = ?) AND gone_at IS NULL ORDER BY id DESC LIMIT 1', w.id as number, w.creature as number)
    const chose = a?.kind === 'said' ? (JSON.parse(w.ask as string) as Choice[]).find((c) => c.text === a.text || (w.brief && briefOf(w.brief).which && String(a.text).startsWith(`${c.text}, `)))?.text ?? null : null
    return { open: !a && w.gone_at === null, chose }
  }
  /** Every one that still waits, of those who live, the newest first. */
  questions(): WordView[] {
    return this.all(`SELECT w.*, r.creature AS of, r.life AS its FROM words w JOIN rooms r ON r.id = w.room_id WHERE r.kind = 'one' AND r.closed_at IS NULL AND w.kind = 'said' AND w.creature <> 0 AND w.ask IS NOT NULL AND w.gone_at IS NULL
      AND NOT EXISTS (SELECT 1 FROM words a WHERE a.answers = w.id AND a.creature IN (0, w.creature) AND a.gone_at IS NULL) ORDER BY w.id DESC`).filter((w) => this.people.life(w.of as number)?.id === w.its).map((w) => this.view(w))
  }
  /** What the owner answered to a question about two works of a draft, by its id; null while it waits or was put aside. */
  whichOf(which: string): string | null {
    const w = this.one("SELECT a.text FROM words w JOIN words a ON a.answers = w.id AND a.creature = 0 AND a.kind = 'said' AND a.gone_at IS NULL WHERE w.ask IS NOT NULL AND json_extract(w.brief, '$.which') = ? ORDER BY a.id DESC LIMIT 1", which)
    return w ? String(w.text) : null
  }
  /** Two works that the lab made for a draft, asked in the room with the one that trains it. That one is not told: it could look at the
   *  files, and hears of them when its person has chosen. */
  askPair(creature: number, q: { text: string; answers: string[]; files: { name: string; data: Buffer }[]; brief: Brief }): void {
    const l = this.me(creature)
    if (!l) return
    const files = q.files.map((f) => { const id = this.newFileId(); writeFileSync(this.fileAt(id), f.data, { mode: 0o640 }); return this.keep(id, null, f.name, f.data.length) })
    this.tx(() => { this.put(this.room(this.roomWith(creature)), l, { text: q.text, files, ask: q.answers.map((text, i) => ({ text, file: files[i]?.id ?? null })), brief: q.brief }) })
  }
  /** Both files of such a question, as A and B; null when nobody was asked, or one of them is gone. */
  pairOf(which: string): [FileRef, FileRef] | null {
    const w = this.one("SELECT * FROM words WHERE ask IS NOT NULL AND gone_at IS NULL AND json_extract(brief, '$.which') = ? LIMIT 1", which), v = w && this.view(w), [a, b] = v?.ask?.map((o) => v.files.find((f) => f.id === o.file)) ?? []
    return a && b ? [a, b] : null
  }
  teams(): TeamYes[] {
    return this.all(`SELECT w.id, w.creature, w.life, f.file_id, t.done FROM words w JOIN words a ON a.answers = w.id AND a.creature = 0 AND a.kind = 'said' AND a.gone_at IS NULL AND a.text = ?
      JOIN word_files f ON f.word_id = w.id AND f.name LIKE '%.team' LEFT JOIN teams t ON t.word_id = w.id
      WHERE w.ask IS NOT NULL AND w.gone_at IS NULL AND json_extract(w.brief, '$.about') = ? AND a.at > ? AND coalesce(t.done, 0) = 0 GROUP BY w.id ORDER BY w.id`, TEAM_YES, TEAM_ABOUT, this.now() - TEAM_WAITS)
      .filter((r) => this.people.life(r.creature as number)?.id === r.life).map((r) => ({ id: r.id as number, creature: r.creature as number, file: r.file_id as string, told: r.done !== null }))
  }
  teamText(file: string): string | null { try { return statSync(this.fileAt(file)).size > 64 * 1024 ? null : readFileSync(this.fileAt(file), 'utf8') } catch { return null } }
  teamTold(id: number, done: boolean): void { this.run('INSERT INTO teams VALUES (?, ?) ON CONFLICT DO UPDATE SET done = excluded.done', id, done ? 1 : 0) }
  asksPair(which: string): boolean { return this.one("SELECT 1 FROM words WHERE ask IS NOT NULL AND json_extract(brief, '$.which') = ? LIMIT 1", which) !== undefined }
  /** One of them; null when it doesn't wait any more. */
  question(id: number): WordView | null {
    const w = this.one("SELECT * FROM words WHERE id = ? AND kind = 'said' AND creature <> 0 AND ask IS NOT NULL", id)
    return w && this.asksOf(w).open ? this.view(w) : null
  }
  /** Puts aside what a creature wrote up to one message, by its number in its own brain; 0: all of it. */
  putAside(creature: number, brainId: number): void {
    const room = this.roomWith(creature)
    this.run(`UPDATE rooms SET aside_id = max(aside_id, (SELECT coalesce(max(id), 0) FROM words WHERE room_id = ? AND creature <> 0 ${brainId ? 'AND brain_id <= ?' : ''})) WHERE id = ?`, room, ...(brainId ? [brainId] : []), room)
  }
  /** What the owner has not read of a creature alone, by the marks of this chat. */
  unreadFrom(creature: number): number {
    const l = this.people.life(creature)
    return l ? (this.one("SELECT count(*) AS n FROM words w JOIN rooms r ON r.id = w.room_id WHERE r.kind = 'one' AND r.creature = ? AND r.life = ? AND w.id > r.read_id AND w.creature <> 0 AND w.kind = 'said'", creature, l.id) as { n: number }).n : 0
  }
  /** What was said in a room after one message and up to another, the newest `MISSED` of it. Without `after`: since the owner last
   *  read, or, where the read marks are kept elsewhere, the last `unread` messages of the creature. */
  missed(roomId: unknown, o: { after?: number; upTo?: number; unread?: number } = {}): { after: number; upTo: number; words: WordView[]; /** how much of it creatures said, also what did not fit into `words` */ theirs: number } {
    const r = this.room(roomId), id = r.id as number
    const upTo = Math.min(o.upTo ?? Number.MAX_SAFE_INTEGER, (this.one('SELECT coalesce(max(id), 0) AS n FROM words WHERE room_id = ?', id) as { n: number }).n)
    const back = () => (o.unread === undefined ? r.read_id as number : o.unread === 0 ? upTo
      : ((this.one("SELECT min(id) AS n FROM (SELECT id FROM words WHERE room_id = ? AND creature <> 0 AND kind = 'said' ORDER BY id DESC LIMIT ?)", id, o.unread) as { n: number | null }).n ?? upTo + 1) - 1)
    const after = o.after ?? back()
    const where = "room_id = ? AND id > ? AND id <= ? AND kind = 'said' AND gone_at IS NULL"
    const rows = this.all(`SELECT * FROM words WHERE ${where} ORDER BY id DESC LIMIT ?`, id, after, upTo, MISSED).reverse()
    return { after, upTo, words: rows.map((w) => this.view(w)), theirs: (this.one(`SELECT count(*) AS n FROM words WHERE ${where} AND creature <> 0`, id, after, upTo) as { n: number }).n }
  }
  /** Whether a message is there and was not taken back. */
  still(id: number): boolean { return this.one("SELECT 1 AS y FROM words WHERE id = ? AND kind = 'said' AND gone_at IS NULL", id) !== undefined }
  /** By words, by what it is, or by both; the newest first. */
  find(q: string | Looked, o: { kind?: Kind; room?: number; before?: number; limit?: number; /** also by the names of what came with it */ names?: boolean } = {}): WordView[] {
    const words = typeof q === 'string' ? lookFor(q) : q
    if (!words && (!o.kind || (q as string).trim())) return []
    const where = ["w.gone_at IS NULL AND w.kind = 'said'"], args: (string | number)[] = []
    if (words) {
      const f = this.having(words), n = o.names ? sift(this.db, words, 'n.name') : null
      where.push(n ? `(${f.sql} OR w.id IN (SELECT n.word_id FROM word_files n WHERE ${n.sql}))` : f.sql); args.push(...f.args, ...n?.args ?? [])
    }
    if (o.kind === 'kept') where.push('w.pinned_at IS NOT NULL')
    else if (o.kind === 'aside') where.push('w.aside = 1')
    else if (o.kind === 'only') where.push('w.only_to IS NOT NULL')
    else if (o.kind) { where.push('w.id IN (SELECT x.word_id FROM word_files x JOIN files f ON f.id = x.file_id WHERE f.type LIKE ?)'); args.push(KINDS[o.kind]) }
    if (o.room !== undefined) { where.push('w.room_id = ?'); args.push(o.room) }
    if (o.before !== undefined) { where.push('w.id < ?'); args.push(o.before) }
    return this.all(`SELECT w.* FROM words w WHERE ${where.join(' AND ')} ORDER BY w.id DESC LIMIT ?`, ...args, o.limit ?? 50).map((w) => this.view(w))
  }

  /** The index has most of it at once. What it does not know is how a letter can be written (Straße and strasse), and words
   *  that stand without spaces; those messages are read themselves. In quotes each is only a word, whatever it means to the index. */
  private having(l: Looked): { sql: string; args: string[] } {
    const all = sift(this.db, l, 'text')
    if (l.close) return { sql: `w.id IN (SELECT id FROM words WHERE ${all.sql})`, args: all.args }
    return { sql: `w.id IN (SELECT rowid FROM words_fts WHERE words_fts MATCH ? UNION ALL SELECT id FROM words WHERE ${ODD('text')} AND has_words(text))`, args: [l.words.split(' ').map((w) => `"${w}"*`).join(' ')] }
  }

  /** Files that were sent, by name, the newest first. */
  findFiles(l: Looked, most: number): { word: number; room: number; name: string; at: number; creature: number | null; by: string | null }[] {
    const has = sift(this.db, l, 'f.name')
    return this.all(`SELECT f.name, w.id, w.room_id, w.at, w.creature, w.life, w.name AS by FROM word_files f JOIN words w ON w.id = f.word_id JOIN files x ON x.id = f.file_id WHERE w.gone_at IS NULL AND x.id NOT IN (SELECT file_id FROM erased) AND ${has.sql} ORDER BY w.id DESC LIMIT ?`, ...has.args, most)
      .map((r) => ({ word: r.id as number, room: r.room_id as number, name: r.name as string, at: r.at as number, creature: r.creature === PERSON ? null : r.creature as number, by: this.toPerson(r.by, r.creature, r.life) }))
  }

  /** The files of agents that an agent sent, the newest first: `file` is where one lies. */
  sentAgents(maxBytes: number, most: number): { file: string; name: string; at: number; creature: number; life: number; /** the name it had then; null: it had none */ by: string | null }[] {
    return this.all(`SELECT f.file_id, f.name, w.at, w.creature, w.life, w.name AS by FROM word_files f JOIN words w ON w.id = f.word_id JOIN files x ON x.id = f.file_id
      WHERE w.gone_at IS NULL AND w.creature <> ? AND x.id NOT IN (SELECT file_id FROM erased) AND f.name LIKE '%.genome' AND x.size <= ? ORDER BY w.at DESC LIMIT ?`, PERSON, maxBytes, most)
      .map((r) => ({ file: r.file_id as string, name: r.name as string, at: r.at as number, creature: r.creature as number, life: r.life as number, by: r.by === NEWCOMER ? null : r.by as string | null }))
  }

  // ---- commands to the house that the owner types in a room: no creature hears of them
  /** Whether one can be kept there; throws when not. */
  mayCommand(roomId: unknown): void { this.open(roomId) }
  keepCommand(roomId: unknown, text: string, did: Record<string, unknown>, answers: number | null = null): number {
    return Number(this.run("INSERT INTO words (room_id, kind, creature, life, text, at, did, answers) VALUES (?, 'did', ?, 0, ?, ?, ?, ?)", this.room(roomId).id as number, PERSON, text, this.now(), JSON.stringify(did), answers).lastInsertRowid)
  }
  /** The owner took back what a command did, by its number in the log of the roles. */
  commandUndone(log: number): void {
    this.tx(() => {
      for (const w of this.all("SELECT id, did FROM words WHERE kind = 'did' AND EXISTS (SELECT 1 FROM json_each(did, '$.results') WHERE value ->> 'log' = ?)", log)) {
        const did = JSON.parse(w.did as string) as { results: Row[] }
        for (const r of did.results) if (r.log === log) { r.canUndo = false; r.undoneAt = this.now() }
        this.run('UPDATE words SET did = ? WHERE id = ?', JSON.stringify(did), w.id as number)
      }
    })
  }

  /** A permission that the person gave with an answer was taken back: the line about it says so. */
  grantGone(grant: string): void {
    this.run("UPDATE words SET did = json_set(did, '$.undoneAt', ?) WHERE kind = 'did' AND did ->> '$.grant' = ?", this.now(), grant)
  }

  // ---- what a creature sees and does. `me` is told by its token
  me(id: number): Life | null {
    const l = this.people.life(id)
    return l && !l.alone ? { creature: id, life: l.id } : null
  }
  /** Whether its engine knows of rooms: it has asked for them in this life. */
  hears(id: number): boolean {
    const l = this.people.life(id)
    return !!l && this.one('SELECT 1 AS y FROM heard WHERE creature = ? AND life = ?', id, l.id) !== undefined
  }
  /** What is new for it after `after`, in order. */
  next(me: Life, after: number, read: number): { events: Row[]; seen: number; more: boolean; rooms: { room: number; name: string; with: string[] }[]; person: AboutMe; tries: string[] } {
    this.run('INSERT INTO heard VALUES (?, ?, ?, ?) ON CONFLICT DO UPDATE SET read_n = max(read_n, excluded.read_n), called_at = excluded.called_at', me.creature, me.life, read, this.now())
    this.tellLate(me)
    const rows = this.all('SELECT * FROM feed WHERE creature = ? AND life = ? AND n > ? ORDER BY n LIMIT ?', me.creature, me.life, after, FEED_PAGE)
    const events = rows.flatMap((f) => { const e = this.event(me, f); return e ? [e] : [] })
    return { events, seen: (rows.at(-1)?.n as number | undefined) ?? after, more: rows.length === FEED_PAGE, rooms: this.roomsOf(me), person: this.aboutMe(), tries: this.tries() }
  }
  /** The open rooms it is in, by their own numbers: for what goes by a room and not by its place in one's list. */
  roomIdsOf(me: Life): number[] { return this.all('SELECT m.room_id FROM members m JOIN rooms r ON r.id = m.room_id WHERE m.creature = ? AND m.life = ? AND m.left_at IS NULL AND r.closed_at IS NULL', me.creature, me.life).map((r) => r.room_id as number) }
  roomsOf(me: Life): { room: number; name: string; with: string[] }[] {
    return this.all('SELECT m.room_id, m.n, r.id, r.name, r.made_by FROM members m JOIN rooms r ON r.id = m.room_id WHERE m.creature = ? AND m.life = ? AND m.left_at IS NULL ORDER BY m.n', me.creature, me.life)
      .map((r) => ({ room: r.n as number, name: this.roomNow(r)!, with: this.inRoom(r.room_id as number).filter((l) => l.creature !== me.creature).map((l) => this.nameFor(l.creature)) }))
  }
  private event(me: Life, f: Row): Row | null {
    const room = this.room(f.room_id), one = room.kind === 'one', kind = f.kind as string
    const m = one ? null : this.one('SELECT n, left_at FROM members WHERE room_id = ? AND creature = ? AND life = ?', room.id as number, me.creature, me.life)
    const base = { n: f.n, kind, at: f.at, ...(one ? { alone: true } : { room: m!.n }), ...JSON.parse(f.data as string) as Row }
    if (f.word_id === null) return base
    const w = this.word(f.word_id)
    if (kind === 'said' && (one || w.gone_at !== null)) return null // alone, it comes through its inbox
    const of = this.numberOf(me, w.id as number)
    if (kind === 'face') return { ...base, of, brain: w.brain_id, was: excerpt(w.text as string) }
    // changed twice, or changed and taken back: only how it is now
    if (kind === 'gone' ? w.gone_at === null : w.gone_at !== null) return null
    const a = w.answers === null ? undefined : this.word(w.answers)
    // what it answers may be from before this creature came
    const heardA = a && a.gone_at === null && (a.creature === me.creature || this.numberOf(me, a.id as number) !== null)
    // said better after this creature left: it gets what was said while it was there
    const then = m?.left_at == null ? undefined : this.one('SELECT text FROM words_was WHERE word_id = ? AND at >= ? ORDER BY at LIMIT 1', w.id as number, m.left_at as number)
    const to = w.creature === PERSON ? this.forOf(w) : null
    return { ...base, of, brain: w.brain_id, ...(to && !to.includes(me.creature) ? { calls: 'other', to: to.map((id) => this.nameFor(id)) } : {}), ...(kind === 'gone' ? {} : {
      by: w.creature === PERSON ? 'person' : w.creature === me.creature ? 'me' : 'creature', who: w.name, text: then?.text ?? w.text, saidAt: w.at, files: this.filesIn(w.id as number), about: w.about, aside: w.aside === 1, passed: w.passed === 1, ...(w.only_to === null ? {} : { only: true }),
      ask: w.ask ? JSON.parse(w.ask as string) : null, answers: heardA ? this.answered(a) : null,
    }) }
  }
  private numberOf(me: Life, wordId: number): number | null {
    return (this.one("SELECT n FROM feed WHERE word_id = ? AND kind = 'said' AND creature = ? AND life = ?", wordId, me.creature, me.life)?.n as number | undefined) ?? null
  }
  /** A message by the number it has for this creature, and its room. */
  private given(me: Life, n: unknown): { w: Row; room: Row } {
    const f = typeof n === 'number' && Number.isInteger(n) ? this.one("SELECT word_id, room_id FROM feed WHERE creature = ? AND life = ? AND n = ? AND kind = 'said'", me.creature, me.life, n) : undefined
    const w = f && this.word(f.word_id)
    if (!w || w.gone_at !== null) throw new No('no such message', 404)
    const room = this.room(w.room_id)
    if (room.closed_at !== null || (room.kind === 'room' && !this.inRoom(room.id as number).some((l) => l.creature === me.creature && l.life === me.life))) throw new No('you are not in that room any more', 409)
    return { w, room }
  }
  /** The room a creature knows by its own number for it; null when it is in none like that. */
  roomOfN(me: Life, n: unknown): { id: number; name: string } | null {
    const m = typeof n === 'number' && Number.isInteger(n) ? this.one('SELECT r.id, r.name, r.made_by FROM members m JOIN rooms r ON r.id = m.room_id WHERE m.creature = ? AND m.life = ? AND m.n = ? AND m.left_at IS NULL', me.creature, me.life, n) : undefined
    return m ? { id: m.id as number, name: this.roomNow(m) ?? '' } : null
  }
  sayAs(me: Life, d: { room?: unknown; text?: unknown; files?: unknown; answers?: unknown; /** names of those in the room who are woken for these words: to answer whoever asks, or with `hands` the person */ ask?: unknown; hands?: unknown }): { n: number; /** only the owner hears it, as it answers words that only this one heard */ only?: true } {
    return this.tx(() => {
      const m = typeof d.room === 'number' && Number.isInteger(d.room) ? this.one('SELECT room_id FROM members WHERE creature = ? AND life = ? AND n = ? AND left_at IS NULL', me.creature, me.life, d.room) : undefined
      if (!m) throw new No('no such room', 404)
      const room = this.open(m.room_id), all = this.inRoom(room.id as number)
      const files = this.filesOf(d.files, me), text = this.textOf(d.text, false)
      // the same once more, before anybody said something else: the answer to the first was lost on its way
      const last = this.one("SELECT id, creature, life, text, at, answers FROM words WHERE room_id = ? AND kind = 'said' ORDER BY id DESC LIMIT 1", room.id as number)
      if (last && last.creature === me.creature && last.life === me.life && last.text === text && last.answers === (d.answers === undefined ? null : this.given(me, d.answers).w.id) && (last.at as number) > this.now() - SAID_TWICE && this.filesIn(last.id as number).map((f) => `${f.name} ${f.size}`).join('/') === files.map((f) => `${f.name} ${f.size}`).join('/')) return { n: this.numberOf(me, last.id as number)! }
      const { n } = this.one("SELECT count(*) AS n FROM words WHERE room_id = ? AND creature = ? AND life = ? AND kind = 'said' AND at > ?", room.id as number, me.creature, me.life, this.now() - HOUR) as { n: number }
      if (n >= HOUR_WORDS) throw new No(`you said ${HOUR_WORDS} things here within an hour; say more later`, 429)
      let answers: number | null = null, only = false
      if (d.answers !== undefined) {
        const g = this.given(me, d.answers)
        if (g.room.id !== room.id) throw new No('that message is not in this room')
        answers = g.w.id as number
        only = g.w.only_to !== null
      }
      const names = only ? [] : this.unknownNames([text, ...files.map((f) => f.name)], all.filter((l) => l.creature !== me.creature), me)
      if (names.length) throw new No(`not said: it names ${names.map((x) => JSON.stringify(x)).join(' and ')}, who is not in this room. Say it without the name`, 409)
      const asks = d.ask === undefined ? [] : this.askedBy(me, d.ask, all), hands = d.hands === true
      if (hands && !asks.length) throw new No('say in ask whom you hand it to')
      if (asks.length && only) throw new No('these words are only between your person and you: answer them yourself', 409)
      const root = asks.length ? this.rootFor(me, room.id as number) : null
      if (asks.length && root === null) throw new No('not said: you can ask others here only for something that your person wrote here within a day', 409)
      if (root !== null && (this.one('SELECT count(*) AS n FROM calls WHERE root = ?', root) as { n: number }).n + asks.length > MAX_CALLS) throw new No(`not said: others were asked ${MAX_CALLS} times already for this. Answer your person with what you have`, 429)
      // who asks on has not answered yet, but who hands on is done with it
      const done = only || (asks.length && !hands) ? { back: [], all: [] } : this.settleCalls(me, room.id as number, answers)
      const to = asks.length ? asks.map((l) => l.creature) : done.all
      const id = this.put(room, me, { text, files, answers, only: only ? me : null, to: to.length ? to : null })
      for (const l of asks) this.run('INSERT INTO calls (root, room_id, word_id, by, by_life, creature, life, hands, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)', root!, room.id as number, id, me.creature, me.life, l.creature, l.life, hands ? 1 : 0, this.now())
      for (const l of only ? [me] : all) this.tell([l], 'said', room.id as number, id, asks.includes(l) ? { calls: hands ? 'hand' : 'ask' } : done.back.some((b) => b.creature === l.creature) ? { calls: 'back' } : {})
      return { n: this.numberOf(me, id)!, ...(only ? { only: true as const } : {}) }
    })
  }
  /** Words from one creature to another, in the room the two of them have for that. Only for a role that may do it: this
   *  makes the room, which otherwise only the owner does. */
  remindAs(me: Life, to: unknown, text: string): void {
    this.tx(() => {
      const other = this.living(to)
      const two = (id: number) => { const l = this.inRoom(id); return l.length === 2 && [me, other].every((x) => l.some((y) => y.creature === x.creature && y.life === x.life)) }
      let id = this.all("SELECT m.room_id AS id FROM members m JOIN rooms r ON r.id = m.room_id WHERE m.creature = ? AND m.life = ? AND m.left_at IS NULL AND r.closed_at IS NULL ORDER BY r.id", me.creature, me.life).map((r) => r.id as number).find(two)
      if (id === undefined) {
        id = this.openRoomLike(`${this.nameFor(me.creature)} and ${this.nameFor(other.creature)}`, [me.creature, other.creature])
        this.run('UPDATE rooms SET made_by = ? WHERE id = ?', me.creature, id)
      }
      const { n } = this.one('SELECT n FROM members WHERE room_id = ? AND creature = ? AND life = ?', id, me.creature, me.life) as { n: number }
      this.sayAs(me, { room: n, text })
    })
  }
  faceAs(me: Life, n: unknown, face: unknown): void {
    this.tx(() => {
      const { w, room } = this.given(me, n)
      const f = this.putFace(w, me.creature, face, true)
      if (w.creature !== PERSON && w.creature !== me.creature) this.tellFace(w, room, { person: false, who: this.nameFor(me.creature) }, f)
    })
  }
  /** Where it stands now, and where everybody else does. */
  standAs(me: Life, n: unknown, option: unknown): { answer: string; from: string[] }[] {
    return this.tx(() => {
      const { w, room } = this.given(me, n)
      if (option === null || option === undefined) throw new No('give the answer you choose')
      this.putStand(w, me.creature, option)
      const here = new Set(this.inRoom(room.id as number).map((l) => l.creature))
      return this.view(w).ask!.map((o) => ({ answer: o.text, from: o.who.flatMap((id) => (id === PERSON ? ['your person'] : id === me.creature ? ['you'] : here.has(id) ? [this.nameFor(id)] : [])) }))
    })
  }
}
