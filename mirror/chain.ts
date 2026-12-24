/** The hash rules of keeper/src/log.ts (v1, v2 and v2 with bytes/recordedAt, plus the trim rule), and how
 *  keeper/src/words.ts takes the words of a deleted memory out of a row, copied so the mirror
 *  needs nothing from the Pi's code. keeper/test/mirror-compat.test.ts keeps the two in step. */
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
    if (row.trimmed === 2) {
      // it lost words: receive.ts holds what is left against the REMOVED event that comes later
      if (row.payloadSha === null) return true
      const bound = row.payloadBytes === null || row.recordedAt === null ? {} : { bytes: row.payloadBytes, recordedAt: row.recordedAt }
      return row.hash === sha256(prevHash + canonical({ ...base, payloadSha: row.payloadSha, ...bound }))
    }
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

/** The event that says which others lost the words of a deleted memory: { words, rows: [[seq, rowSha now]] }. */
export const REMOVED = 'memory-removed'
export const rowSha = (r: Pick<Row, 'at' | 'wakeId' | 'source' | 'type' | 'payload'>): string =>
  sha256(canonical({ at: r.at, wakeId: r.wakeId, source: r.source, type: r.type, payload: JSON.parse(r.payload) }))

/** One wording: its length, a hash that can be rolled along a text, and one that decides. */
export type Words = { len: number; roll: number; sha: string }
export const CUT = '[deleted]'
/** Shorter ones could be a part of anything: they are taken out only where they are all that is said, or a line of a list. */
export const SHORT = 12

const BASE = 0x01000193
const rollOf = (s: string) => { let h = 0; for (let i = 0; i < s.length; i++) h = (Math.imul(h, BASE) + s.charCodeAt(i)) >>> 0; return h }

type Shas = Map<number, Set<string>>
/** The text without what of this length is in it. */
function without(s: string, len: number, rolls: Shas): string {
  if (s.length < len) return s
  let top = 1
  for (let i = 1; i < len; i++) top = Math.imul(top, BASE)
  let out = '', from = 0, h = 0
  for (let i = 0; i < s.length; i++) {
    if (i - from >= len) h = (h - Math.imul(s.charCodeAt(i - len), top)) >>> 0
    h = (Math.imul(h, BASE) + s.charCodeAt(i)) >>> 0
    const at = i + 1 - len
    if (at < from || !rolls.get(h)?.has(sha256(s.slice(at, i + 1)))) continue
    out += s.slice(from, at) + CUT
    from = i + 1
    h = 0
  }
  return out + s.slice(from)
}

/** What takes these wordings out of a text. */
export function cutter(words: Words[]): (s: string) => string {
  const by = new Map<number, Shas>()
  for (const w of words) {
    const rolls: Shas = by.get(w.len) ?? new Map()
    rolls.set(w.roll, (rolls.get(w.roll) ?? new Set()).add(w.sha))
    by.set(w.len, rolls)
  }
  // the longest first: one wording can be a part of another
  const long = [...by].filter(([len]) => len >= SHORT).sort(([a], [b]) => b - a)
  const short = [...by.keys()].some((len) => len < SHORT)
  const line = (l: string) => {
    const [, head, said, end] = /^(\s*(?:- )?(?:\[\d+(?:, [a-z]+)?\] )?)(.*?)(\s*)$/s.exec(l)!
    return said!.length < SHORT && by.get(said!.length)?.get(rollOf(said!))?.has(sha256(said!)) ? head + CUT + end : l
  }
  return (s) => {
    for (const [len, rolls] of long) s = without(s, len, rolls)
    return short ? s.split('\n').map(line).join('\n') : s
  }
}

/** The same JSON text with every text in it cut; null when nothing was in there. */
export function cutPayload(payload: string, cut: (s: string) => string): string | null {
  let had = false
  const walk = (v: unknown): unknown => {
    if (typeof v === 'string') { const c = cut(v); had ||= c !== v; return c }
    if (Array.isArray(v)) return v.map(walk)
    if (v === null || typeof v !== 'object') return v
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x)]))
  }
  const now = walk(JSON.parse(payload))
  return had ? JSON.stringify(now) : null
}
