import { closeSync, existsSync, fstatSync, openSync, readSync, readdirSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { join } from 'node:path'
import type { EventLog, NewEvent } from './log.ts'
import { systemNow, type Now } from './clock.ts'
import { makeReporter } from './errors.ts'

const FILE = /^\d{4}-\d{2}-\d{2}\.jsonl$/
const WINDOW = 256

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

export function tailJournal(dir: string, log: EventLog, now: Now = systemNow): { poll(): void } {
  const report = makeReporter(log, now)
  const tampered = (file: string, payload: object): NewEvent =>
    ({ at: now(), wakeId: null, source: 'keeper', type: 'journal-tampered', payload: { file, ...payload } })

  function pollFile(file: string, known: { offset: number; size: number; tailLen: number; check: string } | undefined): void {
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
      let end = offset
      if (size > offset) {
        const data = readAt(fd, offset, size)
        const last = data.lastIndexOf(0x0a)
        if (last >= 0) {
          end = offset + last + 1
          for (const l of data.subarray(0, last).toString('utf8').split('\n')) {
            if (l.trim() !== '') events.push(toEvent(l, now))
          }
        }
      }
      const tailLen = Math.min(end, WINDOW)
      const check = tailLen > 0 ? sha(readAt(fd, end - tailLen, end)) : ''
      if (events.length > 0 || end !== known?.offset || size !== known?.size || check !== known?.check) {
        log.appendWithPosition(events, { file, offset: end, size, tailLen, check })
      }
    } finally { closeSync(fd) }
  }

  return {
    poll() {
      let present: string[] = []
      let known: ReturnType<EventLog['positions']>
      try {
        known = log.positions()
        present = existsSync(dir) ? readdirSync(dir).filter((f) => FILE.test(f)).sort() : []
      } catch (err) { report('journal', err); return }
      for (const file of known.keys()) {
        if (present.includes(file)) continue
        try { log.appendWithPosition([tampered(file, { reason: 'vanished' })], { file, remove: true }) } catch (err) { report(file, err) }
      }
      for (const file of present) {
        try { pollFile(file, known.get(file)) } catch (err) {
          if ((err as NodeJS.ErrnoException).code !== 'ENOENT') report(file, err)
        }
      }
    },
  }
}
