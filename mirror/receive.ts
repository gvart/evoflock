/** The mirror: pulls the Pi's events over ssh, checks every row against the chain it already holds,
 *  and keeps its own copy. It trusts nothing the Pi says about itself; the Pi only learns the verdict. */
import { DatabaseSync } from 'node:sqlite'
import { spawn, spawnSync } from 'node:child_process'
import { appendFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { parseArgs } from 'node:util'
import { checkRow, cutPayload, cutter, REMOVED, rowSha, ZERO, type Row, type Words } from './chain.ts'

export type Status = 'ok' | 'gap' | 'broken' | 'rewritten' | 'new'
export type Fetch = (after: number, status: Status, verified: number) => Promise<string[]>

function open(path: string): DatabaseSync {
  const db = new DatabaseSync(path)
  db.exec(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS events (
      seq INTEGER PRIMARY KEY, at INTEGER NOT NULL, wake_id INTEGER, source TEXT NOT NULL,
      type TEXT NOT NULL, payload TEXT NOT NULL, prev TEXT NOT NULL, hash TEXT NOT NULL,
      payload_sha TEXT, trimmed INTEGER NOT NULL DEFAULT 0, payload_bytes INTEGER, recorded_at INTEGER);
    CREATE TABLE IF NOT EXISTS meta (id INTEGER PRIMARY KEY CHECK (id = 1), status TEXT NOT NULL, at INTEGER NOT NULL,
      last_error TEXT, last_error_at INTEGER);
    PRAGMA secure_delete = ON;`)
  if (!(db.prepare('PRAGMA table_info(meta)').all() as { name: string }[]).some((c) => c.name === 'removed_to')) db.exec('ALTER TABLE meta ADD COLUMN removed_to INTEGER NOT NULL DEFAULT 0')
  return db
}

/** One line, no control characters, at most 300 characters. */
export const clean = (s: string) => s.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g, ' ').slice(0, 300)

/** Runs MIRROR_ALERT_CMD; a failure is written to alerts.log, since there is no one else to tell. */
export function runAlertCmd(cmd: string, msg: string, alertsLog: string, now: () => number): void {
  const r = spawnSync(cmd, [clean(msg)], { stdio: 'inherit', timeout: 60_000 })
  if (r.error || r.status !== 0) {
    appendFileSync(alertsLog, clean(`${new Date(now()).toISOString()} alert-cmd-failed ${r.error ? r.error.message : `exit ${r.status ?? r.signal}`}`) + '\n')
  }
}

const STICKY: Status[] = ['broken', 'rewritten']
const int = (v: unknown) => Number.isSafeInteger(v)
const str = (v: unknown) => typeof v === 'string'
const intOrNull = (v: unknown) => v === null || int(v)
const strOrNull = (v: unknown) => v === null || str(v)

/** Rejects anything that is not exactly a row of the expected shape; the Pi's claims are not trusted. */
function asRow(v: Record<string, unknown>): Row {
  if (!int(v.seq) || !int(v.at) || !intOrNull(v.wakeId) || !str(v.source) || !str(v.type) || !str(v.payload) ||
    !strOrNull(v.payloadSha) || !intOrNull(v.payloadBytes) || !intOrNull(v.recordedAt) || !(v.trimmed === 0 || v.trimmed === 1 || v.trimmed === 2) ||
    !str(v.prev) || !str(v.hash)) throw new Error('bad row from the Pi')
  return v as unknown as Row
}

/** The owner's reset after looking into a broken or rewritten verdict. Words that were to be taken out until then stay. */
export function clear(path: string): void {
  const db = open(path)
  try { db.exec(`UPDATE meta SET status = 'ok', last_error = NULL, last_error_at = NULL,
    removed_to = (SELECT coalesce(max(seq), 0) FROM events) WHERE id = 1`) } finally { db.close() }
}

const isWords = (v: unknown): v is Words => { const w = v as Words | null; return typeof w === 'object' && w !== null && int(w.len) && w.len > 0 && int(w.roll) && str(w.sha) }

/** Does what the REMOVED events since the last time say: takes the words of deleted memories out of this copy too. The Pi
 *  sends only fingerprints of them and what each row hashes to without them, so it can have words taken out here, but never
 *  put any in. Returns the first row that is not what was said of it, or how many lost words. */
function remove(db: DatabaseSync, head: number): { fault: number } | { fault: null; rows: number } {
  const done = (db.prepare('SELECT removed_to AS n FROM meta WHERE id = 1').get() as { n: number } | undefined)?.n ?? 0
  const get = db.prepare('SELECT seq, at, wake_id AS wakeId, source, type, payload, trimmed FROM events WHERE seq = ?')
  const put = db.prepare('UPDATE events SET payload = ?, trimmed = ? WHERE seq = ?')
  const orders = db.prepare(`SELECT seq, payload FROM events WHERE type = ? AND source = 'keeper' AND trimmed = 0 AND seq > ? ORDER BY seq`).all(REMOVED, done) as { seq: number; payload: string }[]
  const last = new Map<number, string>(), changed = new Set<number>()
  let words: Words[] = []
  for (const o of orders) {
    const p = JSON.parse(o.payload) as { words?: unknown; rows?: unknown }
    if (!Array.isArray(p?.words) || !p.words.every(isWords) || !Array.isArray(p.rows) || !p.rows.every((r) => Array.isArray(r) && int(r[0]) && r[0] > 0 && r[0] < o.seq && str(r[1]))) return { fault: o.seq }
    const cut = cutter(p.words)
    words = [...words, ...p.words]
    for (const [seq, sha] of p.rows as [number, string][]) {
      last.set(seq, sha)
      const r = get.get(seq) as Row
      if (r.trimmed === 1 || rowSha(r) === sha) continue
      // one that came without the words of a later order too is looked at below
      const payload = cutPayload(r.payload, cut)
      if (payload !== null && rowSha({ ...r, payload }) === sha) { put.run(payload, 2, seq); changed.add(seq) }
    }
  }
  for (const [seq, sha] of last) { const r = get.get(seq) as Row; if (r.trimmed !== 1 && rowSha(r) !== sha) return { fault: seq } }
  // one without words that no order speaks of
  for (const { seq } of db.prepare('SELECT seq FROM events WHERE trimmed = 2 AND seq > ? ORDER BY seq').iterate(done) as Iterable<{ seq: number }>) if (!last.has(seq)) return { fault: seq }
  if (words.length) {
    // the Pi trims what is old, and cannot say what was in there: here it still is (3: lost words only here)
    const cut = cutter(words), next = db.prepare('SELECT seq, payload FROM events WHERE seq > ? AND seq < ? AND trimmed <> 1 AND type <> ? ORDER BY seq LIMIT 500')
    for (let from = 0; ;) {
      const rows = next.all(from, orders.at(-1)!.seq, REMOVED) as { seq: number; payload: string }[]
      for (const r of rows) { const payload = cutPayload(r.payload, cut); if (payload !== null) { put.run(payload, 3, r.seq); changed.add(r.seq) } }
      if (!rows.length) break
      from = rows.at(-1)!.seq
    }
  }
  db.prepare(`INSERT INTO meta (id, status, at, removed_to) VALUES (1, 'new', 0, ?) ON CONFLICT (id) DO UPDATE SET removed_to = excluded.removed_to`).run(head)
  return { fault: null, rows: changed.size }
}

export async function pull(o: { db: string; fetch: Fetch; now: () => number; alert: (msg: string) => void }): Promise<{ status: Status; head: number; added: number; error?: string }> {
  const db = open(o.db)
  const insert = db.prepare(`INSERT INTO events (seq, at, wake_id, source, type, payload, prev, hash, payload_sha, trimmed, payload_bytes, recorded_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
  const headOf = () => (db.prepare('SELECT seq, hash FROM events ORDER BY seq DESC LIMIT 1').get() as { seq: number; hash: string } | undefined) ?? { seq: 0, hash: ZERO }
  const last = (db.prepare('SELECT status FROM meta WHERE id = 1').get() as { status: Status } | undefined)?.status
  const sticky = last !== undefined && STICKY.includes(last) ? last : null
  let reported: Status = last ?? 'new'
  let status: Status = 'ok'
  let faultSeq = 0
  let added = 0
  let error: string | undefined
  const raise = (msg: string) => {
    const line = clean(`${new Date(o.now()).toISOString()} ${msg}`)
    appendFileSync(join(dirname(o.db), 'alerts.log'), line + '\n')
    o.alert(line)
  }
  try {
    for (;;) {
      const head = headOf()
      const lines = await o.fetch(head.seq, reported, head.seq)
      // only the first request of a run carries the previous verdict, unless it is sticky
      reported = sticky ?? 'ok'
      const rows: Row[] = []
      let end: { head: number; more: boolean } | null = null
      for (const l of lines) {
        let v: Record<string, unknown>
        // fixed messages only: nothing the Pi sent is ever put into an alert
        try { v = JSON.parse(l) as Record<string, unknown> } catch { throw new Error('a line from the Pi is not JSON') }
        if (v === null || typeof v !== 'object') throw new Error('a line from the Pi is not an object')
        if (v.end === true) {
          if (!int(v.head) || typeof v.more !== 'boolean') throw new Error('bad end line from the Pi')
          end = { head: v.head as number, more: v.more }
          break
        }
        rows.push(asRow(v))
      }
      if (end === null) throw new Error('no end line from the Pi')
      let i = 0
      if (head.seq > 0) {
        // the anchor: the Pi must still hold the mirror's newest event, unchanged
        if (rows[0]?.seq !== head.seq || rows[0].hash !== head.hash) { status = 'rewritten'; faultSeq = head.seq; break }
        i = 1
      }
      let prev = head.hash
      let expected = head.seq + 1
      const good: Row[] = []
      for (; i < rows.length; i++) {
        const r = rows[i]
        if (r.seq !== expected) { status = 'gap'; faultSeq = expected; break }
        if (!checkRow(prev, r, o.now())) { status = 'broken'; faultSeq = r.seq; break }
        good.push(r)
        prev = r.hash
        expected++
      }
      db.exec('BEGIN')
      try {
        for (const r of good) insert.run(r.seq, r.at, r.wakeId, r.source, r.type, r.payload, r.prev, r.hash, r.payloadSha, r.trimmed, r.payloadBytes, r.recordedAt)
        db.exec('COMMIT')
      } catch { db.exec('ROLLBACK'); throw new Error('the database refused a row') }
      added += good.length
      if (status !== 'ok') break
      if (end.head < expected - 1) { status = 'rewritten'; faultSeq = expected - 1; break } // the Pi's history is shorter than the mirror's
      if (!end.more || good.length === 0) break
    }
    // a copy that found the record broken obeys no more orders to take words out, until the owner has looked into it
    if (status === 'ok' && sticky === null) {
      db.exec('BEGIN')
      let r: ReturnType<typeof remove>
      try { r = remove(db, headOf().seq); db.exec(r.fault === null ? 'COMMIT' : 'ROLLBACK') } catch { db.exec('ROLLBACK'); throw new Error('the words of a deleted memory could not be taken out') }
      if (r.fault !== null) { status = 'broken'; faultSeq = r.fault }
      else if (r.rows > 0) {
        db.exec('PRAGMA wal_checkpoint(TRUNCATE)')
        // said each time: whoever controls the Pi could have words taken out here, but not in silence
        raise(`note: a memory was deleted for good, and its words were taken out of ${r.rows} events here`)
      }
    }
  } catch (err) {
    error = err instanceof Error ? err.message : String(err)
  }
  try {
    if (error !== undefined) {
      // no verdict this run: the stored status stays, so the next pull reports it again
      db.prepare(`INSERT INTO meta (id, status, at, last_error, last_error_at) VALUES (1, ?, ?, ?, ?)
        ON CONFLICT (id) DO UPDATE SET last_error = excluded.last_error, last_error_at = excluded.last_error_at`)
        .run(last ?? 'new', o.now(), error, o.now())
      raise(`fault ${error}`)
      return { status: last ?? 'new', head: headOf().seq, added, error }
    }
    // a stored broken/rewritten outlives every later status but a newer broken/rewritten
    const verdict = STICKY.includes(status) ? status : sticky ?? status
    if (status !== 'ok') raise(`${status} at seq ${faultSeq}`)
    if (verdict !== status) raise(`${verdict} still stands; clear it with --clear`)
    db.prepare(`INSERT INTO meta (id, status, at) VALUES (1, ?, ?)
      ON CONFLICT (id) DO UPDATE SET status = excluded.status, at = excluded.at`).run(verdict, o.now())
    return { status: verdict, head: headOf().seq, added }
  } finally {
    db.close()
  }
}

const MAX_BYTES = 64 * 1024 * 1024

export function sshFetch(host: string, key: string, t: { bin?: string; maxBytes?: number } = {}): Fetch {
  const max = t.maxBytes ?? MAX_BYTES
  return (after, status, verified) => new Promise((resolve, reject) => {
    const p = spawn(t.bin ?? 'ssh', ['-i', key, '-o', 'BatchMode=yes', '-o', 'IdentitiesOnly=yes', host, `pull ${after} ${status} ${verified}`], { stdio: ['ignore', 'pipe', 'inherit'] })
    const chunks: Buffer[] = []
    let bytes = 0
    let over = false
    p.stdout.on('data', (d: Buffer) => {
      bytes += d.length
      if (bytes > max) { if (!over) { over = true; p.kill('SIGKILL') } return }
      chunks.push(d)
    })
    const timer = setTimeout(() => { p.kill('SIGKILL') }, 120_000)
    p.on('error', (e) => { clearTimeout(timer); reject(e) })
    p.on('close', (code, signal) => {
      clearTimeout(timer)
      if (over) reject(new Error(`ssh output over ${max} bytes`))
      else if (code === 0) resolve(Buffer.concat(chunks).toString('utf8').split('\n').filter((l) => l !== ''))
      else reject(new Error(`ssh exited with ${code ?? signal}`))
    })
  })
}

if (import.meta.main) {
  const { values } = parseArgs({ options: { host: { type: 'string' }, key: { type: 'string' }, db: { type: 'string' }, clear: { type: 'boolean' } } })
  if (values.clear && values.db) {
    clear(values.db)
    process.stdout.write('cleared\n')
    process.exit(0)
  }
  if (!values.host || !values.key || !values.db) {
    process.stderr.write('usage: node receive.ts --host <user@pi> --key <path> --db <path>  |  node receive.ts --db <path> --clear\n')
    process.exit(2)
  }
  const db = values.db
  const now = () => Date.now()
  let r: Awaited<ReturnType<typeof pull>>
  try {
    r = await pull({
      db, fetch: sshFetch(values.host, values.key), now,
      alert: (msg) => {
        process.stderr.write(clean(msg) + '\n')
        const cmd = process.env.MIRROR_ALERT_CMD
        if (cmd) runAlertCmd(cmd, msg, join(dirname(db), 'alerts.log'), now)
      },
    })
  } catch (err) {
    // the mirror could not record its state or its alert: say so and fail loudly
    process.stderr.write(clean(`mirror failed: ${err instanceof Error ? err.message : String(err)}`) + '\n')
    process.exit(3)
  }
  process.stdout.write(`${r.error ? 'fault' : r.status} head ${r.head} added ${r.added}\n`)
  process.exit(r.error === undefined && r.status === 'ok' ? 0 : 3)
}
