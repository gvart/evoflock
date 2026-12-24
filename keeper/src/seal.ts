import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto'
import { chmodSync, chownSync, closeSync, existsSync, fsyncSync, linkSync, openSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { makeDir } from './models.ts'

/** Files with secrets in them, encrypted (AES-256-GCM). Each kind of file has a key of its own, in a folder apart: a copy
 *  of one folder, in a backup for example, gives nothing away without the other. Root on this machine can read both. */
export type Place = { file: string; key: string; /** what is in it: a file of another kind does not open as this one */ what: string; /** the relay may read it, by its group */ relay?: true }
/** Says what is wrong in words that can be shown: never what was in a file. */
export class Sealed extends Error {}

/** Beside the folder of the files, never in it: /etc/creature-accounts has its key in /etc/creature-keys. */
export const keyFor = (dir: string, name: string) => join(dirname(dir), 'creature-keys', `${name}.key`)

type Envelope = { v: 1; key: string; iv: string; tag: string; data: string }
const isEnvelope = (v: unknown): v is Envelope => typeof v === 'object' && v !== null && (v as Envelope).v === 1 && (['key', 'iv', 'tag', 'data'] as const).every((k) => typeof (v as Envelope)[k] === 'string')
/** By this a wrong key is told from a broken file. */
const nameOf = (key: Buffer) => createHash('sha256').update('name of key ').update(key).digest('hex').slice(0, 16)
const missing = (err: unknown) => (err as NodeJS.ErrnoException).code === 'ENOENT'

function syncDir(dir: string): void {
  const fd = openSync(dir, 'r')
  try { fsyncSync(fd) } finally { closeSync(fd) }
}
/** A whole new file under a name of its own, on the disk before `into` puts it in its place. */
function place(file: string, text: string, relay: boolean, into: (tmp: string) => void): void {
  const tmp = `${file}.${randomBytes(6).toString('hex')}.tmp`
  try {
    writeFileSync(tmp, text, { mode: 0o600, flag: 'wx', flush: true })
    if (relay) {
      if (process.getuid?.() === 0) chownSync(tmp, 0, statSync(dirname(file)).gid)
      chmodSync(tmp, 0o640)
    }
    into(tmp)
    syncDir(dirname(file))
  } finally { rmSync(tmp, { force: true }) }
}

function readKey(p: Place): Buffer | null {
  let text: string
  try { text = readFileSync(p.key, 'utf8') } catch (err) { if (missing(err)) return null; throw new Sealed(`the key for the ${p.what} cannot be read`) }
  if (!/^[0-9a-f]{64}\n?$/.test(text)) throw new Sealed(`the key for the ${p.what} is damaged`)
  return Buffer.from(text.trim(), 'hex')
}
/** The key, made the first time. Never a new one while there is a file that needs the old. */
function keyToWrite(p: Place): Buffer {
  const old = readKey(p)
  if (old) return old
  if (existsSync(p.file)) throw new Sealed(`the key for the ${p.what} is missing`)
  makeDir(dirname(p.key))
  // a link fails when there is one by now, where a rename would replace it
  place(p.key, randomBytes(32).toString('hex') + '\n', p.relay === true, (tmp) => linkSync(tmp, p.key))
  return readKey(p)!
}

function unlock(p: Place, text: string, key: Buffer): unknown {
  let e: unknown
  try { e = JSON.parse(text) } catch { /* said below */ }
  if (!isEnvelope(e)) throw new Sealed(`the file of the ${p.what} cannot be read`)
  if (e.key !== nameOf(key)) throw new Sealed(`the file of the ${p.what} was locked with another key`)
  try {
    const d = createDecipheriv('aes-256-gcm', key, Buffer.from(e.iv, 'base64'), { authTagLength: 16 })
    d.setAAD(Buffer.from(p.what))
    d.setAuthTag(Buffer.from(e.tag, 'base64'))
    return JSON.parse(Buffer.concat([d.update(Buffer.from(e.data, 'base64')), d.final()]).toString('utf8'))
  } catch { throw new Sealed(`the file of the ${p.what} cannot be read`) }
}

/** What is in it; undefined when there is no such file. Anything else that is not whole is an error, never an empty one. */
export function readSealed(p: Place): unknown {
  let text: string
  try { text = readFileSync(p.file, 'utf8') } catch (err) { if (missing(err)) return undefined; throw new Sealed(`the file of the ${p.what} cannot be read`) }
  const key = readKey(p)
  if (!key) throw new Sealed(`the key for the ${p.what} is missing`)
  return unlock(p, text, key)
}
/** Writes it whole. What was written is read back and compared before it takes the place of the old one. */
export function writeSealed(p: Place, value: unknown): void {
  const key = keyToWrite(p), iv = randomBytes(12)
  const c = createCipheriv('aes-256-gcm', key, iv, { authTagLength: 16 })
  c.setAAD(Buffer.from(p.what))
  const plain = JSON.stringify(value)
  const data = Buffer.concat([c.update(plain, 'utf8'), c.final()])
  const e: Envelope = { v: 1, key: nameOf(key), iv: iv.toString('base64'), tag: c.getAuthTag().toString('base64'), data: data.toString('base64') }
  place(p.file, JSON.stringify(e) + '\n', p.relay === true, (tmp) => {
    if (!isDeepStrictEqual(unlock(p, readFileSync(tmp, 'utf8'), key), JSON.parse(plain))) throw new Sealed(`the ${p.what} could not be saved`)
    renameSync(tmp, p.file)
  })
}
/** The same without a lock, for its way back: read again before anything else is taken away. */
export function writePlain(file: string, value: unknown): void {
  const text = JSON.stringify(value, null, 2) + '\n'
  place(file, text, false, (tmp) => {
    if (readFileSync(tmp, 'utf8') !== text) throw new Sealed('the file could not be saved')
    renameSync(tmp, file)
  })
}
