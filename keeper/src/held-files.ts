import { createHash, type Hash } from 'node:crypto'
import { createWriteStream, mkdirSync, openSync, closeSync, readSync, readdirSync, readFileSync, renameSync, rmSync, statfsSync, writeFileSync } from 'node:fs'
import type { IncomingMessage } from 'node:http'
import { join } from 'node:path'
import { Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { Refused } from './formats.ts'

/** Files too large to travel inside a call, such as a video. A creature hands one over first, and names it in the call. It
 *  is kept here until the call was made or refused, so that what goes out is the very file the person looked at. */
export type Held = { id: string; name: string; size: number; path: string }
type Note = { creature: number; name: string; size: number; at: number }

const MB = 1024 * 1024, GB = 1024 * MB, DAY = 86_400_000
export const MAX_HELD = GB
const MAX_OWN = 2 * GB, MAX_ALL = 6 * GB, STAYS_FREE = GB
const ID = /^f[0-9a-f]{24}$/
export const heldId = (v: unknown): boolean => typeof v === 'string' && ID.test(v)
export const nameOfFile = (v: string): string => v.replace(/[\p{C}/\\]+/gu, '_').trim().slice(0, 150) || 'file'

/** `dir`: a folder of its own; what lies in it otherwise is taken away. `used`: the files that something waiting needs. */
export function heldFiles(dir: string, used: () => Set<string>, now: () => number = Date.now, limits: { one: number; own: number; all: number } = { one: MAX_HELD, own: MAX_OWN, all: MAX_ALL }) {
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  const at = (id: string) => join(dir, id)
  const drop = (id: string) => { for (const f of [`${id}.json`, id]) rmSync(at(f), { force: true }) }
  const noteOf = (id: string): Note | null => { try { return JSON.parse(readFileSync(at(`${id}.json`), 'utf8')) as Note } catch { return null } }
  const all = () => readdirSync(dir).filter(heldId).flatMap((id) => { const n = noteOf(id); return n ? [{ id, ...n }] : [] })
  // what was only half handed over when this stopped
  for (const f of readdirSync(dir)) if (!heldId(f) && !(f.endsWith('.json') && heldId(f.slice(0, -5)))) rmSync(at(f), { force: true })
  const coming = new Map<number, number>()
  /** Takes away what nothing waits for, once it is older than that. */
  function sweep(older = DAY): void {
    const kept = used()
    for (const id of readdirSync(dir).filter(heldId)) { const n = noteOf(id); if (!n || (!kept.has(id) && n.at < now() - older)) drop(id) }
  }
  return {
    sweep,
    /** Takes in a file of a creature. The same file with the same name has the same id, so the same call stays the same. */
    async take(req: IncomingMessage, who: { creature: number; mark: string }, name: string, size: number): Promise<Held> {
      const no = (status: number, why: string) => { req.resume(); return new Refused(status, why) }
      if (!Number.isSafeInteger(size) || size < 1) throw no(400, 'say how large the file is')
      if (size > limits.one) throw no(413, `a file may be up to ${Math.floor(limits.one / MB)} MB`)
      if (coming.has(who.creature)) throw no(429, 'another file of yours is on its way; send one after the other')
      const others = [...coming.values()].reduce((a, b) => a + b, 0)
      const room = () => { const l = all(); return l.filter((f) => f.creature === who.creature).reduce((a, f) => a + f.size, size) <= limits.own && l.reduce((a, f) => a + f.size, size + others) <= limits.all }
      sweep()
      if (!room()) { sweep(10 * 60_000); if (!room()) throw no(429, 'too many large files wait for a yes from your person already') }
      const disk = statfsSync(dir)
      if (disk.bavail * disk.bsize - others - size < STAYS_FREE) throw no(507, 'there is no room for a file of that size here')
      coming.set(who.creature, size)
      const part = at(`part-${who.creature}`), hash: Hash = createHash('sha256').update(JSON.stringify([who.creature, who.mark, nameOfFile(name)]))
      let got = 0
      try {
        await pipeline(req, new Transform({ transform(c: Buffer, _e, next) { got += c.length; if (got > size) return next(new Refused(400, 'the file is longer than was said')); hash.update(c); next(null, c) } }), createWriteStream(part, { mode: 0o600 }))
        if (got !== size) throw new Refused(400, 'the file did not come whole')
        const id = `f${hash.digest('hex').slice(0, 24)}`
        writeFileSync(at(`${id}.json`), JSON.stringify({ creature: who.creature, name: nameOfFile(name), size, at: now() } satisfies Note), { mode: 0o600 })
        renameSync(part, at(id))
        return { id, name: nameOfFile(name), size, path: at(id) }
      } finally { rmSync(part, { force: true }); coming.delete(who.creature) }
    },
    /** One that this creature handed over; null when there is none any more. */
    find(creature: number, id: string): Held | null { const n = heldId(id) ? noteOf(id) : null; return n && n.creature === creature ? { id, name: n.name, size: n.size, path: at(id) } : null },
    /** Takes these away, but for those that something else still waits for. */
    done(ids: string[]): void { const kept = used(); for (const id of ids) if (heldId(id) && !kept.has(id)) drop(id) },
  }
}
export type HeldFiles = ReturnType<typeof heldFiles>

/** A piece of a file; shorter at its end. */
export function pieceOf(path: string, from: number, length: number): Buffer {
  const fd = openSync(path, 'r')
  try { const b = Buffer.allocUnsafe(length); let n = 0; for (;;) { const r = readSync(fd, b, n, length - n, from + n); n += r; if (!r || n === length) return b.subarray(0, n) } } finally { closeSync(fd) }
}
