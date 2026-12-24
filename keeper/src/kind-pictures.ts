import { createHash, randomBytes } from 'node:crypto'
import { chmodSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { cleanImage, type CleanImage } from './image.ts'

/** Pictures a person gives to their own kinds of connection. Each is named by what it holds, and that name is the `icon` of
 *  the kind; a connection keeps it also when its kind is gone. No secret comes near them. */
const NAME = /^pic-[0-9a-f]{32}$/
const MAX = 1024 * 1024, MAX_SIDE = 2048, MAX_KEPT = 200
const DAY = 86_400_000
export const isPicture = (v: string) => NAME.test(v)

/** `used`: the icons that stand somewhere; the others go a day after they were sent, as their form was never saved. */
export function savePicture(dir: string, b: Buffer, used: Set<string>, now: number): string {
  if (b.length > MAX) throw new Error('a picture may be up to 1 MB')
  let p: CleanImage
  try { p = cleanImage(b) } catch { throw new Error('this must be a picture: PNG, JPEG, GIF or WebP') }
  if (p.w > MAX_SIDE || p.h > MAX_SIDE) throw new Error(`a picture may be up to ${MAX_SIDE} pixels wide and high`)
  mkdirSync(dir, { recursive: true, mode: 0o750 })
  const name = `pic-${createHash('sha256').update(p.data).digest('hex').slice(0, 32)}`
  const others = readdirSync(dir).filter((f) => f !== name && !used.has(f))
  for (const f of others) if (now - (statSync(join(dir, f), { throwIfNoEntry: false })?.mtimeMs ?? now) > DAY) rmSync(join(dir, f), { force: true })
  if (readdirSync(dir).length >= MAX_KEPT) throw new Error('there are too many pictures; try again tomorrow, or take one that is there')
  const tmp = join(dir, `${name}.${randomBytes(6).toString('hex')}.tmp`)
  // also when it is there: it is new again, and stays for a day
  try { writeFileSync(tmp, p.data, { mode: 0o640, flag: 'wx' }); chmodSync(tmp, 0o640); renameSync(tmp, join(dir, name)) } catch (err) { rmSync(tmp, { force: true }); throw err }
  return name
}
export function readPicture(dir: string, name: string): CleanImage | null {
  if (!isPicture(name)) return null
  try { return cleanImage(readFileSync(join(dir, name))) } catch { return null }
}
