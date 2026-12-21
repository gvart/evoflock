/** The mirror: pulls the Pi's events over ssh, checks every row against the chain it already holds,
 *  and keeps its own copy. It trusts nothing the Pi says about itself; the Pi only learns the verdict. */
import { DatabaseSync } from 'node:sqlite'
import { spawn, spawnSync } from 'node:child_process'
import { appendFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { parseArgs } from 'node:util'
import { checkRow, ZERO, type Row } from './chain.ts'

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
      last_error TEXT, last_error_at INTEGER);`)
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
    !strOrNull(v.payloadSha) || !intOrNull(v.payloadBytes) || !intOrNull(v.recordedAt) || !(v.trimmed === 0 || v.trimmed === 1) ||
    !str(v.prev) || !str(v.hash)) throw new Error('bad row from the Pi')
  return v as unknown as Row
}

/** The owner's reset after looking into a broken or rewritten verdict. */
export function clear(path: string): void {
  const db = open(path)
  try { db.exec(`UPDATE meta SET status = 'ok', last_error = NULL, last_error_at = NULL WHERE id = 1`) } finally { db.close() }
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
