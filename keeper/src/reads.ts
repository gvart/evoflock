import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

/** The owner's read marks, kept by the observatory (KEEPER_DATA/reads.db): the last post read in each thread, and
 *  the last message read from each creature. Whatever came before the store was first made counts as read. */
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
      CREATE TABLE IF NOT EXISTS talk (creature TEXT PRIMARY KEY, message_id INTEGER NOT NULL);`)
    this.db.prepare("INSERT OR IGNORE INTO meta (key, value) VALUES ('floorAt', ?)").run(String(now()))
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
  close(): void { this.db.close() }
}
