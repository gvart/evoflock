import { createHash } from 'node:crypto'
import { closeSync, constants, existsSync, fstatSync, lstatSync, openSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { endSignal, timeFor } from './brain-as.ts'
import { writeLongAs, type Owner } from './creature-fs.ts'
import { EventLog } from './log.ts'
import { Invalid } from './settings.ts'
import { JOURNAL_FILE, TAIL_WINDOW } from './tail.ts'
import { cutPayload, cutter, type Words } from './words.ts'

/** Taking the words of a deleted memory out of what was recorded of a creature: its journal, and the keeper's log. */

const MOST = 1024 ** 3
const sha256 = (b: Buffer) => createHash('sha256').update(b).digest('hex')

/** A file of its journal. It lies where the creature may write: never through a link, and never waiting on a pipe. */
function readJournal(path: string): Buffer {
  const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  try {
    const st = fstatSync(fd)
    if (!st.isFile() || st.size > MOST) throw new Invalid('a file of its journal is not a plain one, or too large')
    return readFileSync(fd)
  } finally { closeSync(fd) }
}

/** Its lines without the words; `at` gives the new place of the end of a line. Null when they are in none. */
function cutLines(was: Buffer, cut: (s: string) => string): { now: Buffer; at(offset: number): number } | null {
  const parts: Buffer[] = [], ends = new Map([[0, 0]])
  let from = 0, size = 0, had = false
  while (from < was.length) {
    const nl = was.indexOf(0x0a, from), end = nl < 0 ? was.length : nl
    let line = was.subarray(from, end)
    const text = line.toString('utf8')
    let now: string | null
    try { now = cutPayload(text, cut) } catch { const c = cut(text); now = c === text ? null : c } // half a line, or no JSON
    if (now !== null) { line = Buffer.from(now); had = true }
    from = Math.min(end + 1, was.length)
    parts.push(line, was.subarray(end, from))
    size += line.length + from - end
    ends.set(from, size)
  }
  return had ? { now: Buffer.concat(parts), at: (o) => ends.get(o) ?? 0 } : null
}

/** While its engine is stopped. The recorder must not take this for a change by somebody else: where it is in the file, and
 *  what it knows of it, change in the same step. `spare` is a place on the keeper's side for a file on its way. */
export async function forgetInJournal(owner: Owner, dataDir: string, eventsDb: string | null, words: Words[], spare: string): Promise<void> {
  const dir = join(dataDir, 'journal'), st = lstatSync(dir, { throwIfNoEntry: false })
  if (!st) return
  if (!st.isDirectory()) throw new Invalid('its journal is not a plain folder')
  const cut = cutter(words)
  const log = eventsDb !== null && existsSync(eventsDb) ? new EventLog(eventsDb) : null
  try {
    for (const file of readdirSync(dir).filter((f) => JOURNAL_FILE.test(f)).sort()) {
      const path = join(dir, file), was = readJournal(path), cutOnce = cutLines(was, cut)
      await new Promise((resolve) => setImmediate(resolve))
      if (!cutOnce) continue
      const { now, at } = cutOnce
      writeFileSync(spare, now, { mode: 0o600 })
      const fd = openSync(spare, 'r')
      try {
        // the recorder waits for this
        log?.db.exec('BEGIN IMMEDIATE')
        try {
          const known = log?.positions().get(file)
          // a file that somebody else had changed keeps what is known of it, so that this is still told
          if (known && known.prefixLen === known.offset && known.offset <= was.length && sha256(was.subarray(0, known.offset)) === known.prefixHash) {
            const offset = at(known.offset), tailLen = Math.min(offset, TAIL_WINDOW)
            log!.db.prepare('UPDATE positions SET offset = ?, size = ?, tail_len = ?, check_hash = ?, prefix_len = ?, prefix_hash = ? WHERE file = ?')
              .run(offset, now.length, tailLen, tailLen > 0 ? sha256(now.subarray(offset - tailLen, offset)) : '', offset, offset > 0 ? sha256(now.subarray(0, offset)) : '', file)
          }
          await writeLongAs(owner, dataDir, path, fd, timeFor(now.length, 10_000), endSignal(join(dataDir, 'brain.db')))
          log?.db.exec('COMMIT')
        } catch (err) { if (log?.db.isTransaction) log?.db.exec('ROLLBACK'); throw err }
      } finally { closeSync(fd); rmSync(spare, { force: true }) }
    }
  } finally { log?.close() }
}

/** Out of every event, and out of the mirror's copy the next time it pulls. */
export async function forgetInLog(eventsDb: string, words: Words[]): Promise<void> {
  if (!existsSync(eventsDb)) return
  const log = new EventLog(eventsDb)
  try { await log.remove(words) } finally { log.close() }
}
