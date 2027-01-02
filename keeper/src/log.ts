import { DatabaseSync } from 'node:sqlite'
import { createHash } from 'node:crypto'
import { systemNow, type Now } from './clock.ts'
import { cutPayload, cutter, type Words } from './words.ts'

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
/** The event that says which others lost the words of a deleted memory: { words, rows: [[seq, what the row hashes to now]] }.
 *  Such a row (trimmed = 2) keeps its hash, and with it the chain; it is whole only as this event, in the same chain, has it. */
export const REMOVED = 'memory-removed'

/** v2: the payload is hashed on its own, so it can be trimmed later without breaking the chain. */
export function hashV2(prev: string, e: NewEvent, payloadSha: string, bytes?: number, recordedAt?: number): string {
  // rows with bytes/recordedAt also bind the stored payload length and the keeper's own timestamp
  const body = canonical(bytes === undefined || recordedAt === undefined
    ? { at: e.at, wakeId: e.wakeId, source: e.source, type: e.type, payloadSha }
    : { at: e.at, wakeId: e.wakeId, source: e.source, type: e.type, payloadSha, bytes, recordedAt })
  return sha256(prev + body)
}

/** What is bound by a REMOVED event: all of the row but its place in the chain. */
export const rowSha = (r: Pick<Row, 'at' | 'wake_id' | 'source' | 'type' | 'payload'>): string =>
  sha256(canonical({ at: r.at, wakeId: r.wake_id, source: r.source, type: r.type, payload: JSON.parse(r.payload) }))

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
    this.db.exec('PRAGMA busy_timeout = 5000; PRAGMA secure_delete = ON') // what is trimmed or taken out does not stay in the file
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
      } catch (err) { if (this.db.isTransaction) this.db.exec('ROLLBACK'); throw err }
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

  /** Stores events and the journal position in one transaction. With `was`, only if the position is still that one (null:
   *  none): a deleted memory may have been taken out of the file meanwhile. Returns null when it is not. */
  appendWithPosition(events: NewEvent[], pos: Position | { file: string; remove: true } | null): Event[]
  appendWithPosition(events: NewEvent[], pos: Position | { file: string; remove: true }, was: Omit<Position, 'file'> | null): Event[] | null
  appendWithPosition(events: NewEvent[], pos: Position | { file: string; remove: true } | null, was?: Omit<Position, 'file'> | null): Event[] | null {
    const saved = this.lastHash
    this.db.exec('BEGIN IMMEDIATE')
    try {
      if (pos !== null && was !== undefined) {
        const is = this.positions().get(pos.file)
        if (is?.offset !== was?.offset || is?.prefixHash !== was?.prefixHash || is?.check !== was?.check) { this.db.exec('ROLLBACK'); return null }
      }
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
    let removed: Map<number, { by: number; sha: string }> | undefined
    for (const r of this.db.prepare(sql).iterate(...args) as Iterable<Row>) {
      if (r.seq !== expected) return { ok: false, seq: expected }
      const e = toEvent(r)
      if (e.prev !== prev) return { ok: false, seq: r.seq }
      if (r.trimmed === 2) {
        const now = (removed ??= this.removed()).get(r.seq)
        if (!now || now.by <= r.seq || now.sha !== rowSha(r)) return { ok: false, seq: r.seq }
        // the oldest rows hash their payload itself: what it was is gone, and only the next row vouches for the hash
        if (r.payload_sha !== null && e.hash !== hashV2(prev, e, r.payload_sha, r.payload_bytes ?? undefined, r.recorded_at ?? undefined)) return { ok: false, seq: r.seq }
      } else if (r.payload_sha === null) {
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

  /** What each row that lost words must hash to now, by the last event that names it. */
  private removed(): Map<number, { by: number; sha: string }> {
    const all = new Map<number, { by: number; sha: string }>()
    for (const d of this.db.prepare(`SELECT seq, payload FROM events WHERE type = ? AND source = 'keeper' ORDER BY seq`).iterate(REMOVED) as Iterable<{ seq: number; payload: string }>) {
      const { rows } = JSON.parse(d.payload) as { rows?: [number, string][] }
      if (Array.isArray(rows)) for (const [seq, sha] of rows) all.set(seq, { by: d.seq, sha })
    }
    return all
  }

  /** Takes these words out of every event there is, and says so in the log. The mirror does the same when it reads that; it
   *  looks for them itself too, as it still has what was trimmed here. Afterwards they are in no file of the log. */
  async remove(words: Words[], o: { chunk?: number } = {}): Promise<number> {
    const cut = cutter(words)
    const next = this.db.prepare('SELECT * FROM events WHERE seq > ? ORDER BY seq LIMIT ?')
    const put = this.db.prepare('UPDATE events SET payload = ?, trimmed = 2 WHERE seq = ? AND payload = ?')
    let from = 0, n = 0, told = false
    for (;;) {
      const rows = next.all(from, o.chunk ?? 100) as Row[]
      const found = rows.flatMap((r) => {
        const payload = r.trimmed === 1 || r.type === REMOVED ? null : cutPayload(r.payload, cut)
        return payload === null ? [] : [{ r, payload }]
      })
      if (found.length || (!rows.length && !told)) {
        const saved = this.lastHash
        this.db.exec('BEGIN IMMEDIATE')
        try {
          this.lastHash = this.head()?.hash ?? this.lastHash
          // one that was trimmed meanwhile has nothing left to take out
          const done = found.filter(({ r, payload }) => put.run(payload, r.seq, r.payload).changes > 0)
          const e = this.insert({ at: this.now(), wakeId: null, source: 'keeper', type: REMOVED, payload: { words, rows: done.map(({ r, payload }) => [r.seq, rowSha({ ...r, payload })]) } })
          this.db.exec('COMMIT')
          told = true
          n += done.length
          this.emit([e])
        } catch (err) { this.lastHash = saved; if (this.db.isTransaction) this.db.exec('ROLLBACK'); throw err }
      }
      if (!rows.length) break
      from = rows.at(-1)!.seq
      await new Promise((resolve) => setImmediate(resolve))
    }
    // the write-ahead log still has the pages as they were
    for (let tries = 1; (this.db.prepare('PRAGMA wal_checkpoint(TRUNCATE)').get() as { busy: number }).busy !== 0; tries++) {
      if (tries === 5) throw new Error('the log is in use, and its old pages could not be cleared yet')
      await new Promise((resolve) => setTimeout(resolve, 200))
    }
    return n
  }

  /** Replaces the payload of v2 rows recorded before `before` (keeper time, never later than 90 days ago) that are larger than `minBytes` (never below 4096). */
  trim(before: number, minBytes = MIN_TRIM_BYTES): number {
    minBytes = Math.max(minBytes, MIN_TRIM_BYTES)
    before = Math.min(before, this.now() - TRIM_AFTER_MS) // a too-young cutoff would make verify see tampering
    const r = this.db.prepare(
      `UPDATE events SET payload = '{"trimmed":true,"bytes":' || payload_bytes || '}', trimmed = 1
       WHERE payload_sha IS NOT NULL AND payload_bytes IS NOT NULL AND recorded_at IS NOT NULL AND trimmed <> 1 AND type <> '${REMOVED}' AND recorded_at < ? AND payload_bytes > ?`).run(before, minBytes)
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
