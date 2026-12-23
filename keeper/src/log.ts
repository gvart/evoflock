import { DatabaseSync } from 'node:sqlite'
import { createHash } from 'node:crypto'
import { systemNow, type Now } from './clock.ts'

export type Event = {
  seq: number; at: number; wakeId: number | null; source: 'creature' | 'host' | 'keeper'
  type: string; payload: unknown; prev: string; hash: string
}
export type Position = {
  file: string; offset: number; size: number; tailLen: number; check: string
  prefixLen: number; prefixHash: string
}
export type NewEvent = Omit<Event, 'seq' | 'prev' | 'hash'>

const ZERO = '0'.repeat(64)

export function canonical(v: unknown): string {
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

const sha256 = (s: string) => createHash('sha256').update(s).digest('hex')
export const TRIM_AFTER_MS = 90 * 86_400_000
const MIN_TRIM_BYTES = 4096

/** v2: the payload is hashed on its own, so it can be trimmed later without breaking the chain. */
export function hashV2(prev: string, e: NewEvent, payloadSha: string, bytes?: number, recordedAt?: number): string {
  // rows with bytes/recordedAt also bind the stored payload length and the keeper's own timestamp
  const body = canonical(bytes === undefined || recordedAt === undefined
    ? { at: e.at, wakeId: e.wakeId, source: e.source, type: e.type, payloadSha }
    : { at: e.at, wakeId: e.wakeId, source: e.source, type: e.type, payloadSha, bytes, recordedAt })
  return sha256(prev + body)
}

export type Row = { seq: number; at: number; wake_id: number | null; source: Event['source']; type: string; payload: string; prev: string; hash: string; payload_sha: string | null; trimmed: number; payload_bytes: number | null; recorded_at: number | null }
export const toEvent = (r: Row): Event => ({
  seq: r.seq, at: r.at, wakeId: r.wake_id, source: r.source, type: r.type,
  payload: JSON.parse(r.payload), prev: r.prev, hash: r.hash,
})

export class EventLog {
  readonly db: DatabaseSync
  private readonly now: Now
  private lastHash: string
  private listeners = new Set<(e: Event) => void>()

  constructor(path: string, now: Now = systemNow) {
    this.now = now
    this.db = new DatabaseSync(path)
    this.db.exec('PRAGMA busy_timeout = 5000')
    // the recorder and the web both open a new file at the first start; of two that make it a WAL one at once, SQLite sends one away without waiting
    for (let tries = 1; ; tries++) {
      try { this.db.exec('PRAGMA journal_mode = WAL'); break } catch (err) {
        if ((err as { errcode?: number }).errcode !== 5 || tries >= 100) throw err
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20)
      }
    }
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS events (
        seq INTEGER PRIMARY KEY, at INTEGER NOT NULL, wake_id INTEGER, source TEXT NOT NULL,
        type TEXT NOT NULL, payload TEXT NOT NULL, prev TEXT NOT NULL, hash TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS events_wake ON events (wake_id);
      CREATE TABLE IF NOT EXISTS positions (
        file TEXT PRIMARY KEY, offset INTEGER NOT NULL, size INTEGER NOT NULL,
        tail_len INTEGER NOT NULL DEFAULT 0, check_hash TEXT NOT NULL DEFAULT '');
      CREATE TABLE IF NOT EXISTS meta (id INTEGER PRIMARY KEY CHECK (id = 1), seq INTEGER NOT NULL, hash TEXT NOT NULL);`)
    // forward-only upgrade of a Stage 2 database; existing rows stay v1 (payload_sha NULL)
    const added = [
      ['events', 'payload_sha', 'TEXT'],
      ['events', 'trimmed', 'INTEGER NOT NULL DEFAULT 0'],
      ['events', 'payload_bytes', 'INTEGER'],
      ['events', 'recorded_at', 'INTEGER'],
      ['positions', 'prefix_len', 'INTEGER NOT NULL DEFAULT 0'],
      ['positions', 'prefix_hash', "TEXT NOT NULL DEFAULT ''"],
    ] as const
    const missing = () => added.filter(([table, col]) => !(this.db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).some((c) => c.name === col))
    if (missing().length) {
      // one adds them, the other waits and finds them there
      this.db.exec('BEGIN IMMEDIATE')
      try {
        for (const [table, col, ddl] of missing()) this.db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${ddl}`)
        this.db.exec('COMMIT')
      } catch (err) { this.db.exec('ROLLBACK'); throw err }
    }
    this.db.exec('CREATE INDEX IF NOT EXISTS events_type_at ON events (type, at)') // Said vs did and alerts load by type and time
    const last = this.db.prepare('SELECT hash FROM events ORDER BY seq DESC LIMIT 1').get() as { hash: string } | undefined
    // the stored head wins, so deleting the newest event cannot be papered over by the next append
    this.lastHash = this.head()?.hash ?? last?.hash ?? ZERO
  }

  append(e: NewEvent): Event {
    return this.appendWithPosition([e], null)[0]
  }

  private head(): { seq: number; hash: string } | undefined {
    return this.db.prepare('SELECT seq, hash FROM meta WHERE id = 1').get() as { seq: number; hash: string } | undefined
  }

  /** Stores events and the journal position in one transaction. */
  appendWithPosition(events: NewEvent[], pos: Position | { file: string; remove: true } | null): Event[] {
    const saved = this.lastHash
    this.db.exec('BEGIN IMMEDIATE')
    try {
      // another process (the observatory) may have appended since this one last did
      this.lastHash = this.head()?.hash ?? this.lastHash
      const out = events.map((e) => this.insert(e))
      if (pos === null) { /* events only */ }
      else if ('remove' in pos) this.db.prepare('DELETE FROM positions WHERE file = ?').run(pos.file)
      else this.db.prepare('INSERT OR REPLACE INTO positions (file, offset, size, tail_len, check_hash, prefix_len, prefix_hash) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .run(pos.file, pos.offset, pos.size, pos.tailLen, pos.check, pos.prefixLen, pos.prefixHash)
      this.db.exec('COMMIT')
      this.emit(out)
      return out
    } catch (err) {
      this.lastHash = saved
      this.db.exec('ROLLBACK')
      throw err
    }
  }

  positions(): Map<string, Omit<Position, 'file'>> {
    const rows = this.db.prepare('SELECT file, offset, size, tail_len, check_hash, prefix_len, prefix_hash FROM positions').all() as
      { file: string; offset: number; size: number; tail_len: number; check_hash: string; prefix_len: number; prefix_hash: string }[]
    return new Map(rows.map((r) => [r.file, {
      offset: r.offset, size: r.size, tailLen: r.tail_len, check: r.check_hash, prefixLen: r.prefix_len, prefixHash: r.prefix_hash,
    }]))
  }

  since(seq: number, limit: number): Event[] {
    return (this.db.prepare('SELECT * FROM events WHERE seq > ? ORDER BY seq LIMIT ?').all(seq, limit) as Row[]).map(toEvent)
  }

  byWake(id: number): Event[] {
    return (this.db.prepare('SELECT * FROM events WHERE wake_id = ? ORDER BY seq').all(id) as Row[]).map(toEvent)
  }

  /**
   * Walks the chain. With `from`, starts after that row (the caller vouches for it); `limit` caps the rows
   * checked; `done` is true once the head has been reached and matched the stored head.
   */
  verify(opts: { from?: { seq: number; hash: string }; limit?: number } = {}):
    { ok: true; seq: number; hash: string; done: boolean } | { ok: false; seq: number } {
    if (opts.limit !== undefined && !(opts.limit >= 1)) throw new RangeError('limit must be at least 1')
    const now = this.now()
    let prev = opts.from?.hash ?? ZERO
    let expected = (opts.from?.seq ?? 0) + 1
    const sql = 'SELECT * FROM events WHERE seq > ? ORDER BY seq' + (opts.limit === undefined ? '' : ' LIMIT ?')
    const args = opts.limit === undefined ? [expected - 1] : [expected - 1, opts.limit]
    let count = 0
    for (const r of this.db.prepare(sql).iterate(...args) as Iterable<Row>) {
      if (r.seq !== expected) return { ok: false, seq: expected }
      const e = toEvent(r)
      if (e.prev !== prev) return { ok: false, seq: r.seq }
      if (r.payload_sha === null) {
        if (e.hash !== hashOf(prev, e)) return { ok: false, seq: r.seq }
      } else if (r.payload_bytes === null || r.recorded_at === null) {
        // written by the first v2 build: no length or keeper time bound, so it is never trimmed
        if (r.trimmed === 1 || r.payload_sha !== sha256(canonical(e.payload)) || e.hash !== hashV2(prev, e, r.payload_sha)) return { ok: false, seq: r.seq }
      } else {
        if (r.trimmed === 1) {
          if (r.payload !== `{"trimmed":true,"bytes":${r.payload_bytes}}` || r.payload_bytes <= MIN_TRIM_BYTES ||
            now - r.recorded_at < TRIM_AFTER_MS) return { ok: false, seq: r.seq }
        } else if (r.payload_sha !== sha256(canonical(e.payload)) || Buffer.byteLength(r.payload) !== r.payload_bytes) return { ok: false, seq: r.seq }
        if (e.hash !== hashV2(prev, e, r.payload_sha, r.payload_bytes, r.recorded_at)) return { ok: false, seq: r.seq }
      }
      prev = e.hash
      expected++
      count++
    }
    const last = expected - 1
    const more = opts.limit !== undefined && count >= opts.limit &&
      this.db.prepare('SELECT 1 FROM events WHERE seq > ? LIMIT 1').get(last) !== undefined
    if (more) return { ok: true, seq: last, hash: prev, done: false }
    const head = this.head()
    if (head && head.seq > last) return { ok: false, seq: last + 1 }
    if (head && (head.seq < last || head.hash !== prev)) return { ok: false, seq: head.seq }
    return { ok: true, seq: last, hash: prev, done: true }
  }

  /** Replaces the payload of v2 rows recorded before `before` (keeper time, never later than 90 days ago) that are larger than `minBytes` (never below 4096). */
  trim(before: number, minBytes = MIN_TRIM_BYTES): number {
    minBytes = Math.max(minBytes, MIN_TRIM_BYTES)
    before = Math.min(before, this.now() - TRIM_AFTER_MS) // a too-young cutoff would make verify see tampering
    const r = this.db.prepare(
      `UPDATE events SET payload = '{"trimmed":true,"bytes":' || length(CAST(payload AS BLOB)) || '}', trimmed = 1
       WHERE payload_sha IS NOT NULL AND payload_bytes IS NOT NULL AND recorded_at IS NOT NULL AND trimmed = 0 AND recorded_at < ? AND length(CAST(payload AS BLOB)) > ?`).run(before, minBytes)
    return Number(r.changes)
  }

  subscribe(fn: (e: Event) => void): () => void {
    this.listeners.add(fn)
    return () => { this.listeners.delete(fn) }
  }

  close(): void { this.db.close() }

  private insert(e: NewEvent): Event {
    const prev = this.lastHash
    const payload = JSON.stringify(e.payload === undefined ? null : e.payload)
    const payloadSha = sha256(canonical(JSON.parse(payload)))
    const bytes = Buffer.byteLength(payload)
    const recordedAt = this.now()
    const hash = hashV2(prev, e, payloadSha, bytes, recordedAt)
    const r = this.db.prepare('INSERT INTO events (at, wake_id, source, type, payload, prev, hash, payload_sha, payload_bytes, recorded_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(e.at, e.wakeId, e.source, e.type, payload, prev, hash, payloadSha, bytes, recordedAt)
    this.lastHash = hash
    this.db.prepare('INSERT OR REPLACE INTO meta (id, seq, hash) VALUES (1, ?, ?)').run(Number(r.lastInsertRowid), hash)
    return { seq: Number(r.lastInsertRowid), at: e.at, wakeId: e.wakeId, source: e.source, type: e.type, payload: JSON.parse(payload), prev, hash }
  }

  private emit(events: Event[]): void {
    for (const e of events) for (const fn of this.listeners) { try { fn(e) } catch { /* listener errors never break recording */ } }
  }
}
