/** The hash rules of keeper/src/log.ts (v1, v2 and v2 with bytes/recordedAt, plus the trim rule), copied
 *  so the mirror needs nothing from the Pi's code. keeper/test/mirror-compat.test.ts keeps the two in step. */
import { createHash } from 'node:crypto'

export const ZERO = '0'.repeat(64)
const TRIM_AFTER_MS = 90 * 86_400_000
const MIN_TRIM_BYTES = 4096

/** One event as keeper/src/mirror-send.ts streams it; payload is the stored JSON text. */
export type Row = {
  seq: number; at: number; wakeId: number | null; source: string; type: string; payload: string
  payloadSha: string | null; payloadBytes: number | null; recordedAt: number | null; trimmed: number; prev: string; hash: string
}

const sha256 = (s: string) => createHash('sha256').update(s).digest('hex')

export function canonical(v: unknown): string {
  if (v === undefined) return 'null'
  if (v === null || typeof v !== 'object') return JSON.stringify(v)
  if (Array.isArray(v)) return '[' + v.map(canonical).join(',') + ']'
  const o = v as Record<string, unknown>
  const keys = Object.keys(o).filter((k) => o[k] !== undefined).sort()
  return '{' + keys.map((k) => JSON.stringify(k) + ':' + canonical(o[k])).join(',') + '}'
}

/** True when row links to prevHash and its hash follows from its own fields. `now` is used only for
 *  the trim rule (a trimmed row must be at least 90 days old by the keeper's own timestamp). */
export function checkRow(prevHash: string, row: Row, now: number = Number.MAX_SAFE_INTEGER): boolean {
  try {
    if (row.prev !== prevHash || typeof row.hash !== 'string') return false
    const base = { at: row.at, wakeId: row.wakeId, source: row.source, type: row.type }
    const payload: unknown = JSON.parse(row.payload)
    if (row.payloadSha === null) {
      return row.trimmed === 0 && row.hash === sha256(prevHash + canonical({ ...base, payload }))
    }
    if (row.payloadBytes === null || row.recordedAt === null) {
      return row.trimmed === 0 && row.payloadSha === sha256(canonical(payload)) &&
        row.hash === sha256(prevHash + canonical({ ...base, payloadSha: row.payloadSha }))
    }
    if (row.trimmed === 1) {
      if (row.payload !== `{"trimmed":true,"bytes":${row.payloadBytes}}` || row.payloadBytes <= MIN_TRIM_BYTES ||
        now - row.recordedAt < TRIM_AFTER_MS) return false
    } else if (row.trimmed !== 0 || row.payloadSha !== sha256(canonical(payload)) || Buffer.byteLength(row.payload) !== row.payloadBytes) return false
    return row.hash === sha256(prevHash + canonical({ ...base, payloadSha: row.payloadSha, bytes: row.payloadBytes, recordedAt: row.recordedAt }))
  } catch {
    return false
  }
}
