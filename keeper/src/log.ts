import { DatabaseSync } from 'node:sqlite'
import { createHash } from 'node:crypto'

export type Event = {
  seq: number; at: number; wakeId: number | null; source: 'creature' | 'host' | 'keeper'
  type: string; payload: unknown; prev: string; hash: string
}
export type NewEvent = Omit<Event, 'seq' | 'prev' | 'hash'>

const ZERO = '0'.repeat(64)

function canonical(v: unknown): string {
  if (v === undefined) return 'null'
  if (v === null || typeof v !== 'object') return JSON.stringify(v)
  if (Array.isArray(v)) return '[' + v.map(canonical).join(',') + ']'
  const o = v as Record<string, unknown>
  const keys = Object.keys(o).filter((k) => o[k] !== undefined).sort()
  return '{' + keys.map((k) => JSON.stringify(k) + ':' + canonical(o[k])).join(',') + '}'
}

function hashOf(prev: string, e: NewEvent): string {
  const body = canonical({ at: e.at, wakeId: e.wakeId, source: e.source, type: e.type, payload: e.payload })
  return createHash('sha256').update(prev + body).digest('hex')
}

type Row = { seq: number; at: number; wake_id: number | null; source: Event['source']; type: string; payload: string; prev: string; hash: string }
const toEvent = (r: Row): Event => ({
  seq: r.seq, at: r.at, wakeId: r.wake_id, source: r.source, type: r.type,
  payload: JSON.parse(r.payload), prev: r.prev, hash: r.hash,
})

export class EventLog {
  readonly db: DatabaseSync
  private lastHash: string
  private listeners = new Set<(e: Event) => void>()

  constructor(path: string) {
    this.db = new DatabaseSync(path)
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS events (
        seq INTEGER PRIMARY KEY, at INTEGER NOT NULL, wake_id INTEGER, source TEXT NOT NULL,
        type TEXT NOT NULL, payload TEXT NOT NULL, prev TEXT NOT NULL, hash TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS events_wake ON events (wake_id);
      CREATE TABLE IF NOT EXISTS positions (file TEXT PRIMARY KEY, offset INTEGER NOT NULL, size INTEGER NOT NULL);`)
    const last = this.db.prepare('SELECT hash FROM events ORDER BY seq DESC LIMIT 1').get() as { hash: string } | undefined
    this.lastHash = last?.hash ?? ZERO
  }

  append(e: NewEvent): Event {
    const out = this.insert(e)
    this.emit([out])
    return out
  }

  /** Stores events and the journal position in one transaction. */
  appendWithPosition(events: NewEvent[], pos: { file: string; offset: number; size: number } | { file: string; remove: true }): Event[] {
    const saved = this.lastHash
    this.db.exec('BEGIN')
    try {
      const out = events.map((e) => this.insert(e))
      if ('remove' in pos) this.db.prepare('DELETE FROM positions WHERE file = ?').run(pos.file)
      else this.db.prepare('INSERT OR REPLACE INTO positions (file, offset, size) VALUES (?, ?, ?)').run(pos.file, pos.offset, pos.size)
      this.db.exec('COMMIT')
      this.emit(out)
      return out
    } catch (err) {
      this.lastHash = saved
      this.db.exec('ROLLBACK')
      throw err
    }
  }

  positions(): Map<string, { offset: number; size: number }> {
    const rows = this.db.prepare('SELECT file, offset, size FROM positions').all() as { file: string; offset: number; size: number }[]
    return new Map(rows.map((r) => [r.file, { offset: r.offset, size: r.size }]))
  }

  since(seq: number, limit: number): Event[] {
    return (this.db.prepare('SELECT * FROM events WHERE seq > ? ORDER BY seq LIMIT ?').all(seq, limit) as Row[]).map(toEvent)
  }

  byWake(id: number): Event[] {
    return (this.db.prepare('SELECT * FROM events WHERE wake_id = ? ORDER BY seq').all(id) as Row[]).map(toEvent)
  }

  verify(): { ok: true } | { ok: false; seq: number } {
    let prev = ZERO
    let expected = 1
    for (const r of this.db.prepare('SELECT * FROM events ORDER BY seq').iterate() as Iterable<Row>) {
      if (r.seq !== expected) return { ok: false, seq: expected }
      const e = toEvent(r)
      if (e.prev !== prev || e.hash !== hashOf(prev, e)) return { ok: false, seq: r.seq }
      prev = e.hash
      expected++
    }
    return { ok: true }
  }

  subscribe(fn: (e: Event) => void): () => void {
    this.listeners.add(fn)
    return () => { this.listeners.delete(fn) }
  }

  close(): void { this.db.close() }

  private insert(e: NewEvent): Event {
    const prev = this.lastHash
    const hash = hashOf(prev, e)
    const payload = JSON.stringify(e.payload === undefined ? null : e.payload)
    const r = this.db.prepare('INSERT INTO events (at, wake_id, source, type, payload, prev, hash) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(e.at, e.wakeId, e.source, e.type, payload, prev, hash)
    this.lastHash = hash
    return { seq: Number(r.lastInsertRowid), at: e.at, wakeId: e.wakeId, source: e.source, type: e.type, payload: JSON.parse(payload), prev, hash }
  }

  private emit(events: Event[]): void {
    for (const e of events) for (const fn of this.listeners) { try { fn(e) } catch { /* listener errors never break recording */ } }
  }
}
