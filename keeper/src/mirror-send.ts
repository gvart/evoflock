/** The Pi side of the off-box mirror: sshd's forced command for the keeper-mirror account. It reads
 *  only SSH_ORIGINAL_COMMAND ("pull N [status verified]"), streams events from N on out of a read-only
 *  events.db, and records what the mirror reported. No path or SQL ever comes from the request. */
import { DatabaseSync } from 'node:sqlite'
import { renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { systemNow, type Now } from './clock.ts'
import type { Row } from './log.ts'

export type Status = 'ok' | 'gap' | 'broken' | 'rewritten' | 'new'
export type Request = { after: number; status: Status; verified: number }

const REQUEST = /^pull (\d{1,15})(?: (ok|gap|broken|rewritten|new) (\d{1,15}))?$/
const LIMIT = 5000

export function parseRequest(cmd: string | undefined): Request | null {
  const m = cmd === undefined ? null : REQUEST.exec(cmd)
  if (!m) return null
  const after = Number(m[1])
  return { after, status: (m[2] ?? 'ok') as Status, verified: m[3] === undefined ? after : Number(m[3]) }
}

export function send(o: { eventsDb: string; stateFile: string; req: Request; now: Now; client: string | null; out: (line: string) => void; limit?: number }): void {
  const limit = o.limit ?? LIMIT
  const db = new DatabaseSync(o.eventsDb, { readOnly: true })
  try {
    // one read transaction: the rows and the head come from the same snapshot, through the -wal
    db.exec('BEGIN')
    const rows = db.prepare('SELECT * FROM events WHERE seq >= ? ORDER BY seq LIMIT ?').all(Math.max(1, o.req.after), limit + 1) as Row[]
    const head = (db.prepare('SELECT max(seq) AS head FROM events').get() as { head: number | null }).head ?? 0
    db.exec('COMMIT')
    const more = rows.length > limit
    for (const r of rows.slice(0, limit)) {
      // payload goes as stored text, so its bytes (and so payloadBytes and payloadSha) survive the trip
      o.out(JSON.stringify({
        seq: r.seq, at: r.at, wakeId: r.wake_id, source: r.source, type: r.type, payload: r.payload, payloadSha: r.payload_sha,
        payloadBytes: r.payload_bytes, recordedAt: r.recorded_at, trimmed: r.trimmed, prev: r.prev, hash: r.hash,
      }))
    }
    o.out(JSON.stringify({ end: true, head, more }))
  } finally { db.close() }
  const tmp = `${o.stateFile}.${process.pid}.tmp`
  writeFileSync(tmp, JSON.stringify({ at: o.now(), status: o.req.status, verified: o.req.verified, client: o.client }) + '\n', { mode: 0o640 })
  renameSync(tmp, o.stateFile)
}

if (import.meta.main) {
  const req = parseRequest(process.env.SSH_ORIGINAL_COMMAND)
  if (!req) {
    process.stderr.write('bad request\n')
    process.exit(2)
  }
  const data = process.env.KEEPER_DATA ?? '/var/lib/keeper'
  const client = process.env.SSH_CLIENT?.split(' ')[0] || null
  send({
    eventsDb: join(data, 'events.db'), stateFile: join(data, 'mirror', 'state.json'), req, now: systemNow, client,
    out: (line) => { process.stdout.write(line + '\n') },
  })
}
