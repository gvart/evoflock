import { DatabaseSync } from 'node:sqlite'

/** sensors.db: what each sensor saw last, so a restart or a reboot is not mistaken for a change. */
export class SensorState {
  private readonly db: DatabaseSync

  constructor(path: string) {
    this.db = new DatabaseSync(path)
    this.db.exec(`
      PRAGMA busy_timeout = 5000;
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS state (sensor TEXT NOT NULL, key TEXT NOT NULL, value TEXT NOT NULL, PRIMARY KEY (sensor, key));
      CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);`)
  }

  get(sensor: string): Map<string, string> {
    const rows = this.db.prepare('SELECT key, value FROM state WHERE sensor = ?').all(sensor) as { key: string; value: string }[]
    return new Map(rows.map((r) => [r.key, r.value]))
  }

  /** Makes the stored state equal `next`, touching only the rows that differ, in one transaction.
 *  A caller that has just read the sensor's rows passes them as `cur` to save a second read. */
  replace(sensor: string, next: Map<string, string>, cur: Map<string, string> = this.get(sensor)): void {
    this.db.exec('SAVEPOINT replace_state')
    try {
      const del = this.db.prepare('DELETE FROM state WHERE sensor = ? AND key = ?')
      const put = this.db.prepare('INSERT OR REPLACE INTO state (sensor, key, value) VALUES (?, ?, ?)')
      for (const k of cur.keys()) if (!next.has(k)) del.run(sensor, k)
      for (const [k, v] of next) if (cur.get(k) !== v) put.run(sensor, k, v)
      this.db.exec('RELEASE replace_state')
    } catch (err) {
      this.db.exec('ROLLBACK TO replace_state; RELEASE replace_state')
      throw err
    }
  }

  /** Runs fn in one transaction: everything it writes here is kept only if it returns. */
  atomically<T>(fn: () => T): T {
    this.db.exec('BEGIN IMMEDIATE')
    try {
      const out = fn()
      this.db.exec('COMMIT')
      return out
    } catch (err) {
      this.db.exec('ROLLBACK')
      throw err
    }
  }

  meta(key: string): string | null {
    const r = this.db.prepare('SELECT value FROM meta WHERE key = ?').get(key) as { value: string } | undefined
    return r?.value ?? null
  }

  setMeta(key: string, value: string): void {
    if (this.meta(key) === value) return
    this.db.prepare('INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)').run(key, value)
  }

  close(): void { this.db.close() }
}
