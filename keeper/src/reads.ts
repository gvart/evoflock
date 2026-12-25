import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

/** The owner's read marks, kept by the observatory (KEEPER_DATA/reads.db): the last post read in each thread, and
 *  the last message read from each creature, and the last one that was put aside without an answer. Whatever came before the store was first made counts as read. */
export class Reads {
  private readonly db: DatabaseSync
  /** when the store was made: anything older with no mark is read */
  readonly floorAt: number
  constructor(path: string, now: () => number) {
    mkdirSync(dirname(path), { recursive: true })
    this.db = new DatabaseSync(path)
    this.db.exec(`PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 2000;
      CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS threads (thread_id INTEGER PRIMARY KEY, post_id INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS talk (creature TEXT PRIMARY KEY, message_id INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS later (need TEXT PRIMARY KEY, until INTEGER NOT NULL);`)
    this.db.prepare("INSERT OR IGNORE INTO meta (key, value) VALUES ('floorAt', ?)").run(String(now()))
    // what was read before anything could be put aside is not asked about anew
    if (!this.db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'aside'").get()) this.db.exec('CREATE TABLE IF NOT EXISTS aside (creature TEXT PRIMARY KEY, message_id INTEGER NOT NULL); INSERT OR IGNORE INTO aside SELECT creature, message_id FROM talk')
    this.floorAt = Number((this.db.prepare("SELECT value FROM meta WHERE key = 'floorAt'").get() as { value: string }).value)
  }
  threadMarks(): Map<number, number> {
    return new Map((this.db.prepare('SELECT thread_id, post_id FROM threads').all() as { thread_id: number; post_id: number }[]).map((r) => [r.thread_id, r.post_id]))
  }
  /** Marks never go back. */
  markThread(threadId: number, postId: number): void {
    this.db.prepare('INSERT INTO threads (thread_id, post_id) VALUES (?, ?) ON CONFLICT(thread_id) DO UPDATE SET post_id = max(post_id, excluded.post_id)').run(threadId, postId)
  }
  talkMark(creature: string | number): number | null {
    return (this.db.prepare('SELECT message_id FROM talk WHERE creature = ?').get(String(creature)) as { message_id: number } | undefined)?.message_id ?? null
  }
  markTalk(creature: string | number, messageId: number): void {
    this.db.prepare('INSERT INTO talk (creature, message_id) VALUES (?, ?) ON CONFLICT(creature) DO UPDATE SET message_id = max(message_id, excluded.message_id)').run(String(creature), messageId)
  }
  asideMark(creature: string): number | null {
    return (this.db.prepare('SELECT message_id FROM aside WHERE creature = ?').get(creature) as { message_id: number } | undefined)?.message_id ?? null
  }
  putAside(creature: string, messageId: number): void {
    this.db.prepare('INSERT INTO aside (creature, message_id) VALUES (?, ?) ON CONFLICT(creature) DO UPDATE SET message_id = max(message_id, excluded.message_id)').run(creature, messageId)
  }
  /** What the person put off, and until when. */
  later(now: number): { id: string; until: number }[] {
    return this.db.prepare('SELECT need AS id, until FROM later WHERE until > ?').all(now) as { id: string; until: number }[]
  }
  /** until null: it is back at once. */
  putOff(need: string, until: number | null, now: number): void {
    this.db.prepare('DELETE FROM later WHERE until <= ? OR need = ?').run(now, need)
    if (until !== null) this.db.prepare('INSERT INTO later (need, until) VALUES (?, ?)').run(need, until)
  }
  close(): void { this.db.close() }
}
