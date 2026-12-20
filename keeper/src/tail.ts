import { closeSync, existsSync, fstatSync, openSync, readSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import type { EventLog, NewEvent } from './log.ts'
import { systemNow, type Now } from './clock.ts'

const FILE = /^\d{4}-\d{2}-\d{2}\.jsonl$/

function toEvent(raw: string, now: Now): NewEvent {
  try {
    const o = JSON.parse(raw)
    if (o && typeof o === 'object' && typeof o.at === 'number' && typeof o.type === 'string') {
      return { at: o.at, wakeId: typeof o.wakeId === 'number' ? o.wakeId : null, source: 'creature', type: o.type, payload: o.payload ?? null }
    }
  } catch { /* falls through to unparsed */ }
  return { at: now(), wakeId: null, source: 'creature', type: 'unparsed', payload: { line: raw } }
}

export function tailJournal(dir: string, log: EventLog, now: Now = systemNow): { poll(): void } {
  const tampered = (file: string, reason: string, detail: object): NewEvent =>
    ({ at: now(), wakeId: null, source: 'keeper', type: 'journal-tampered', payload: { file, reason, ...detail } })

  function pollFile(file: string, known: { offset: number; size: number } | undefined): void {
    const path = join(dir, file)
    const fd = openSync(path, 'r')
    try {
      const size = fstatSync(fd).size
      let offset = known?.offset ?? 0
      const events: NewEvent[] = []
      if (size < offset) {
        events.push(tampered(file, 'shrunk', { expectedAtLeast: offset, size }))
        offset = 0
      }
      let end = offset
      if (size > offset) {
        const buf = Buffer.alloc(size - offset)
        const n = readSync(fd, buf, 0, buf.length, offset)
        const data = buf.subarray(0, n)
        const last = data.lastIndexOf(0x0a)
        if (last >= 0) {
          end = offset + last + 1
          for (const l of data.subarray(0, last).toString('utf8').split('\n')) {
            if (l.trim() !== '') events.push(toEvent(l, now))
          }
        }
      }
      if (events.length > 0 || end !== known?.offset || size !== known?.size) {
        log.appendWithPosition(events, { file, offset: end, size })
      }
    } finally { closeSync(fd) }
  }

  return {
    poll() {
      const known = log.positions()
      const present = existsSync(dir) ? readdirSync(dir).filter((f) => FILE.test(f)).sort() : []
      for (const file of known.keys()) {
        if (!present.includes(file)) {
          log.appendWithPosition([tampered(file, 'vanished', {})], { file, remove: true })
        }
      }
      for (const file of present) pollFile(file, known.get(file))
    },
  }
}
