import { closeSync, existsSync, fstatSync, openSync, readSync, readdirSync } from 'node:fs'
import { createHash, type Hash } from 'node:crypto'
import { join } from 'node:path'
import type { EventLog, NewEvent } from './log.ts'
import { systemNow, type Now } from './clock.ts'
import { makeReporter } from './errors.ts'

export const JOURNAL_FILE = /^\d{4}-\d{2}-\d{2}\.jsonl$/
/** How much before the end of what was read is looked at with every poll. */
export const TAIL_WINDOW = 256
const CHECK_EVERY_MS = 60_000
const CHUNK = 1 << 20

function toEvent(raw: string, now: Now): NewEvent {
  try {
    const o = JSON.parse(raw)
    if (o && typeof o === 'object' && typeof o.at === 'number' && typeof o.type === 'string') {
      return { at: o.at, wakeId: typeof o.wakeId === 'number' ? o.wakeId : null, source: 'creature', type: o.type, payload: o.payload ?? null }
    }
  } catch { /* falls through to unparsed */ }
  return { at: now(), wakeId: null, source: 'creature', type: 'unparsed', payload: { line: raw } }
}

function readAt(fd: number, from: number, to: number): Buffer {
  const buf = Buffer.alloc(Math.max(0, to - from))
  let got = 0
  while (got < buf.length) {
    const n = readSync(fd, buf, got, buf.length - got, from + got)
    if (n === 0) break
    got += n
  }
  return buf.subarray(0, got)
}

const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex')

/** Running digest of [0, to), read in 1 MiB chunks. */
function hashPrefix(fd: number, to: number): Hash {
  const h = createHash('sha256')
  let pos = 0
  while (pos < to) {
    const buf = readAt(fd, pos, Math.min(to, pos + CHUNK))
    if (buf.length === 0) break
    h.update(buf)
    pos += buf.length
  }
  return h
}

type Known = { offset: number; size: number; tailLen: number; check: string; prefixLen: number; prefixHash: string }

export function tailJournal(dir: string, log: EventLog, now: Now = systemNow): { poll(): void } {
  const report = makeReporter(log, now)
  const tampered = (file: string, payload: object): NewEvent =>
    ({ at: now(), wakeId: null, source: 'keeper', type: 'journal-tampered', payload: { file, ...payload } })

  const checkedAt = new Map<string, number>()
  // running digest of [0, len) per file, kept in step with the offset from the bytes each poll reads
  const running = new Map<string, { h: Hash; len: number; hash: string }>()

  function pollFile(file: string, known: Known | undefined): void {
    const fd = openSync(join(dir, file), 'r')
    try {
      const size = fstatSync(fd).size
      let offset = known?.offset ?? 0
      const events: NewEvent[] = []
      if (known && size < known.offset) {
        events.push(tampered(file, { reason: 'shrunk', storedOffset: known.offset, size }))
        offset = readAt(fd, 0, size).lastIndexOf(0x0a) + 1
      } else if (known && known.tailLen > 0 && sha(readAt(fd, known.offset - known.tailLen, known.offset)) !== known.check) {
        events.push(tampered(file, { reason: 'rewritten', storedOffset: known.offset, size }))
        offset = readAt(fd, 0, Math.max(0, known.offset - 1)).lastIndexOf(0x0a) + 1
      }
      // full-prefix rewrite check, at most once a minute per file: [0, offset) from disk must still
      // match the digest stored when those bytes were first read
      const t = now()
      const lastCheck = checkedAt.get(file)
      let state: { h: Hash; len: number } | undefined = running.get(file)
      // the file was written anew by the keeper itself, without a deleted memory
      if (known && running.get(file)?.hash !== known.prefixHash) state = undefined
      if (lastCheck === undefined || t - lastCheck >= CHECK_EVERY_MS) {
        checkedAt.set(file, t)
        const upTo = Math.min(known?.offset ?? 0, size)
        const h = hashPrefix(fd, upTo)
        if (known && known.prefixLen === known.offset && known.prefixLen === upTo && h.copy().digest('hex') !== known.prefixHash &&
          !events.some((e) => (e.payload as { reason?: string }).reason === 'rewritten')) {
          events.push(tampered(file, { reason: 'rewritten', storedOffset: known.offset, size }))
        }
        state = { h, len: upTo }
      }
      if (!state || state.len !== offset) state = { h: hashPrefix(fd, offset), len: offset }
      let end = offset
      const h = state.h.copy()
      if (size > offset) {
        const data = readAt(fd, offset, size)
        const last = data.lastIndexOf(0x0a)
        if (last >= 0) {
          end = offset + last + 1
          h.update(data.subarray(0, last + 1))
          for (const l of data.subarray(0, last).toString('utf8').split('\n')) {
            if (l.trim() !== '') events.push(toEvent(l, now))
          }
        }
      }
      const prefixLen = end
      const prefixHash = end > 0 ? h.copy().digest('hex') : ''
      const tailLen = Math.min(end, TAIL_WINDOW)
      const check = tailLen > 0 ? sha(readAt(fd, end - tailLen, end)) : ''
      if (events.length > 0 || end !== known?.offset || size !== known?.size || check !== known?.check ||
        prefixLen !== known?.prefixLen || prefixHash !== known?.prefixHash) {
        if (log.appendWithPosition(events, { file, offset: end, size, tailLen, check, prefixLen, prefixHash }, known ?? null) === null) {
          // the same happened while it was read: what was found of it does not count, and it is read again
          running.delete(file)
          checkedAt.delete(file)
          return
        }
      }
      running.set(file, { h, len: end, hash: prefixHash })
    } finally { closeSync(fd) }
  }

  return {
    poll() {
      let present: string[] = []
      let known: ReturnType<EventLog['positions']>
      try {
        known = log.positions()
        present = existsSync(dir) ? readdirSync(dir).filter((f) => JOURNAL_FILE.test(f)).sort() : []
      } catch (err) { report('journal', err); return }
      for (const file of known.keys()) {
        if (present.includes(file)) continue
        try { log.appendWithPosition([tampered(file, { reason: 'vanished' })], { file, remove: true }, known.get(file)!) } catch (err) { report(file, err) }
      }
      for (const file of present) {
        try { pollFile(file, known.get(file)) } catch (err) {
          if ((err as NodeJS.ErrnoException).code !== 'ENOENT') report(file, err)
        }
      }
    },
  }
}
