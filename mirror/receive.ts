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
    CREATE TABLE IF NOT EXISTS meta (id INTEGER PRIMARY KEY CHECK (id = 1), status TEXT NOT NULL, at INTEGER NOT NULL);`)
  return db
}

export async function pull(o: { db: string; fetch: Fetch; now: () => number; alert: (msg: string) => void }): Promise<{ status: Status; head: number; added: number }> {
  const db = open(o.db)
  const insert = db.prepare(`INSERT INTO events (seq, at, wake_id, source, type, payload, prev, hash, payload_sha, trimmed, payload_bytes, recorded_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
  const headOf = () => (db.prepare('SELECT seq, hash FROM events ORDER BY seq DESC LIMIT 1').get() as { seq: number; hash: string } | undefined) ?? { seq: 0, hash: ZERO }
  const last = db.prepare('SELECT status FROM meta WHERE id = 1').get() as { status: Status } | undefined
  let reported: Status = last?.status ?? 'new'
  let status: Status = 'ok'
  let faultSeq = 0
  let added = 0
  let final = 0
  try {
    for (;;) {
      const head = headOf()
      const lines = await o.fetch(head.seq, reported, head.seq)
      reported = 'ok' // only the first request of a run carries the previous run's verdict
      const rows: Row[] = []
      let end: { head: number; more: boolean } | null = null
      for (const l of lines) {
        const v = JSON.parse(l) as Row & { end?: true; head?: number; more?: boolean }
        if (v.end === true) { end = { head: Number(v.head), more: v.more === true }; break }
        rows.push(v)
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
      } catch (err) { db.exec('ROLLBACK'); throw err }
      added += good.length
      if (status !== 'ok') break
      if (end.head < expected - 1) { status = 'rewritten'; faultSeq = expected - 1; break } // the Pi's history is shorter than the mirror's
      if (!end.more || good.length === 0) break
    }
    // only a finished run records a verdict, so a failed fetch never turns a fault back into ok
    db.prepare('INSERT OR REPLACE INTO meta (id, status, at) VALUES (1, ?, ?)').run(status, o.now())
    final = headOf().seq
  } finally {
    db.close()
  }
  if (status !== 'ok') {
    const msg = `${new Date(o.now()).toISOString()} ${status} at seq ${faultSeq}`
    appendFileSync(join(dirname(o.db), 'alerts.log'), msg + '\n')
    o.alert(msg)
  }
  return { status, head: final, added }
}

export function sshFetch(host: string, key: string): Fetch {
  return (after, status, verified) => new Promise((resolve, reject) => {
    const p = spawn('ssh', ['-i', key, '-o', 'BatchMode=yes', '-o', 'IdentitiesOnly=yes', host, `pull ${after} ${status} ${verified}`], { stdio: ['ignore', 'pipe', 'inherit'] })
    let out = ''
    p.stdout.setEncoding('utf8').on('data', (d: string) => { out += d })
    const timer = setTimeout(() => { p.kill('SIGKILL') }, 120_000)
    p.on('error', (e) => { clearTimeout(timer); reject(e) })
    p.on('close', (code) => {
      clearTimeout(timer)
      if (code === 0) resolve(out.split('\n').filter((l) => l !== ''))
      else reject(new Error(`ssh exited with ${code}`))
    })
  })
}

if (import.meta.main) {
  const { values } = parseArgs({ options: { host: { type: 'string' }, key: { type: 'string' }, db: { type: 'string' } } })
  if (!values.host || !values.key || !values.db) {
    process.stderr.write('usage: node receive.ts --host <user@pi> --key <path> --db <path>\n')
    process.exit(2)
  }
  const r = await pull({
    db: values.db, fetch: sshFetch(values.host, values.key), now: () => Date.now(),
    alert: (msg) => {
      process.stderr.write(msg + '\n')
      const cmd = process.env.MIRROR_ALERT_CMD
      if (cmd) spawnSync(cmd, [msg], { stdio: 'inherit' })
    },
  })
  process.stdout.write(`${r.status} head ${r.head} added ${r.added}\n`)
  process.exit(r.status === 'ok' ? 0 : 3)
}
