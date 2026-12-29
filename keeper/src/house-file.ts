import { createCipheriv, createDecipheriv, createHmac, hkdfSync, randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import { once } from 'node:events'
import { createReadStream, createWriteStream } from 'node:fs'
import { open } from 'node:fs/promises'
import { Transform, type TransformCallback } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { createGunzip, createGzip } from 'node:zlib'

/** The file a whole house is kept in. Only its password opens it, and nobody can make another.
 *
 *  It begins with MAGIC, the length of a header, the header (JSON: how the key is made of the password) and a check of the
 *  password. What follows is packed (gzip) and then sealed in pieces (AES-256-GCM). The number of a piece and whether it is
 *  the last one are its nonce, so none can be left out, moved, changed or cut off at the end without a word. No key is used
 *  for two files. Unpacked it is a list of parts, each with a head in JSON and any number of bytes. */
const MAGIC = Buffer.from('EVOFLOCKHOUSE1\n')
const PIECE = 1024 * 1024, TAG = 16
// what making the key costs: 128 MB and about a second on a small computer. A file may ask for no more
const COST = { N: 2 ** 17, r: 8, p: 1 }
const MAX_HEAD = 1024 * 1024

/** What is wrong with a file, in words for its person. */
export class BadFile extends Error {}
export const WRONG_PASSWORD = 'This is not the password of this file.'
export const DAMAGED = 'The file is damaged, or a part of it is missing. Copy it here again, or use another one.'
export const NOT_ONE = 'This is not a file that a house was saved in.'

export type Head = Record<string, unknown> & { kind: string }

const derive = (password: string, salt: Buffer, c: typeof COST) => new Promise<Buffer>((resolve, reject) => {
  scrypt(password.normalize('NFC'), salt, 32, { ...c, maxmem: 256 * c.N * c.r }, (err, key) => (err ? reject(err) : resolve(key)))
})
const checkOf = (key: Buffer, header: Buffer) => createHmac('sha256', key).update('check').update(header).digest()
const contentKey = (key: Buffer, header: Buffer) => Buffer.from(hkdfSync('sha256', key, checkOf(key, header), 'content', 32))
const nonce = (n: number, last: boolean) => { const b = Buffer.alloc(12); b.writeBigUInt64BE(BigInt(n), 0); b[11] = last ? 1 : 0; return b }

/** Cuts what comes in into pieces of one size, the last one apart. */
class Pieces extends Transform {
  private have: Buffer[] = []
  private size = 0
  private n = 0
  private piece: number
  private make: (data: Buffer, n: number, last: boolean) => Buffer
  constructor(piece: number, make: (data: Buffer, n: number, last: boolean) => Buffer) { super(); this.piece = piece; this.make = make }
  override _transform(b: Buffer, _: BufferEncoding, done: TransformCallback): void {
    this.have.push(b); this.size += b.length
    // one more byte than a piece has says that it is not the last
    try {
      if (this.size > this.piece) {
        let all = Buffer.concat(this.have)
        while (all.length > this.piece) { this.push(this.make(all.subarray(0, this.piece), this.n++, false)); all = all.subarray(this.piece) }
        this.have = [all]; this.size = all.length
      }
      done()
    } catch (err) { done(err as Error) }
  }
  override _flush(done: TransformCallback): void {
    try { this.push(this.make(Buffer.concat(this.have), this.n, true)); done() } catch (err) { done(err as Error) }
  }
}
const sealer = (key: Buffer) => new Pieces(PIECE, (data, n, last) => {
  const c = createCipheriv('aes-256-gcm', key, nonce(n, last))
  return Buffer.concat([c.update(data), c.final(), c.getAuthTag()])
})
const opener = (key: Buffer) => new Pieces(PIECE + TAG, (data, n, last) => {
  if (data.length < TAG) throw new BadFile(DAMAGED)
  const d = createDecipheriv('aes-256-gcm', key, nonce(n, last))
  d.setAuthTag(data.subarray(data.length - TAG))
  try { return Buffer.concat([d.update(data.subarray(0, data.length - TAG)), d.final()]) } catch { throw new BadFile(DAMAGED) }
})

const u32 = (n: number) => { const b = Buffer.alloc(4); b.writeUInt32BE(n); return b }

export type Writer = {
  /** One part: its head, and then all that comes out of `from`. Gives how many bytes that were. */
  part(head: Head, from?: AsyncIterable<Buffer> | Buffer): Promise<number>
  /** Ends the file. Without it, it cannot be read. */
  end(): Promise<void>
  /** Gives up; what is there of the file is for the caller to remove. */
  drop(): void
}

const partsBy = (put: (b: Buffer) => Promise<void>): Writer['part'] => async (head, from) => {
  const h = Buffer.from(JSON.stringify(head))
  let n = 0
  await put(Buffer.concat([u32(h.length), h]))
  for await (const b of Buffer.isBuffer(from) ? [from] : from ?? []) { if (!b.length) continue; n += b.length; await put(u32(b.length)); await put(b) }
  await put(u32(0))
  return n
}
/** One long row of bytes, as a file has it inside, of parts that somebody else kept. */
export async function* rowOf(parts: AsyncIterable<{ head: Head; data: AsyncIterable<Buffer> }>): AsyncGenerator<Buffer> {
  for await (const { head, data } of parts) {
    const h = Buffer.from(JSON.stringify(head))
    yield Buffer.concat([u32(h.length), h])
    for await (const b of data) if (b.length) { yield u32(b.length); yield b }
    yield u32(0)
  }
  yield u32(0)
}

async function sealedInto(file: string, password: string) {
  const salt = randomBytes(32), key = await derive(password, salt, COST)
  const header = Buffer.from(JSON.stringify({ kdf: 'scrypt', ...COST, salt: salt.toString('base64') }))
  const out = createWriteStream(file, { flags: 'wx', mode: 0o640, flush: true })
  out.write(Buffer.concat([MAGIC, u32(header.length), header, checkOf(key, header)]))
  // quick rather than small: on a small computer this is what takes the time
  return { zip: createGzip({ level: 3 }), sealing: sealer(contentKey(key, header)), out }
}
/** A file of such a row, as if the home had been saved in it. */
export async function fileOfRow(file: string, password: string, row: AsyncIterable<Buffer>): Promise<void> {
  const { zip, sealing, out } = await sealedInto(file, password)
  await pipeline(row, zip, sealing, out)
}

export async function writeHouse(file: string, password: string): Promise<Writer> {
  const { zip, sealing, out } = await sealedInto(file, password)
  const done = pipeline(zip, sealing, out)
  let trouble: Error | null = null
  done.catch((err: Error) => { trouble = err })
  const put = async (b: Buffer) => {
    if (trouble) throw trouble
    // when the disk is full nothing drains any more
    if (!zip.write(b)) await Promise.race([once(zip, 'drain'), done])
  }
  return { part: partsBy(put), async end() { zip.end(u32(0)); await done }, drop() { zip.destroy(new Error('given up')) } }
}

/** The key of a file, from its password. With it the file can be read again later without the password. */
export async function openKey(file: string, password: string): Promise<Buffer> {
  const { header, check, kdf } = await start(file)
  const key = await derive(password, kdf.salt, kdf.cost)
  if (!timingSafeEqual(checkOf(key, header), check)) throw new BadFile(WRONG_PASSWORD)
  return key
}

async function start(file: string): Promise<{ header: Buffer; check: Buffer; at: number; kdf: { salt: Buffer; cost: typeof COST } }> {
  const f = await open(file)
  try {
    const first = Buffer.alloc(MAGIC.length + 4)
    await f.read(first, 0, first.length, 0)
    if (!first.subarray(0, MAGIC.length).equals(MAGIC)) throw new BadFile(first.subarray(0, 13).toString() === 'EVOFLOCKHOUSE' ? 'This file was made by a newer version. Bring this one up to date first.' : NOT_ONE)
    const size = first.readUInt32BE(MAGIC.length)
    if (size > 4096) throw new BadFile(DAMAGED)
    const rest = Buffer.alloc(size + 32)
    if ((await f.read(rest, 0, rest.length, first.length)).bytesRead < rest.length) throw new BadFile(DAMAGED)
    const header = rest.subarray(0, size)
    let h: Record<string, unknown>
    try { h = JSON.parse(header.toString()) as Record<string, unknown> } catch { throw new BadFile(DAMAGED) }
    const cost = { N: h.N, r: h.r, p: h.p } as typeof COST
    // a file from elsewhere must not take all the memory there is
    if (h.kdf !== 'scrypt' || typeof h.salt !== 'string' || (['N', 'r', 'p'] as const).some((k) => !Number.isInteger(cost[k]) || cost[k] < 1 || cost[k] > COST[k])) throw new BadFile(DAMAGED)
    return { header, check: rest.subarray(size), at: first.length + rest.length, kdf: { salt: Buffer.from(h.salt, 'base64'), cost } }
  } finally { await f.close() }
}

export type Part = { head: Head; /** must be read to its end before the next part comes; what is left is passed over */ data: AsyncGenerator<Buffer> }

/** The parts of a file, one after the other. It throws a BadFile as soon as something is not as it was written, and also when
 *  the end is missing: only after the last part is all of it known to be whole. `seen` hears how far it is, in bytes of the file. */
export async function* readHouse(file: string, key: Buffer, seen?: (bytes: number) => void): AsyncGenerator<Part> {
  const { header, at } = await start(file)
  const raw = createReadStream(file, { start: at, highWaterMark: 256 * 1024 })
  raw.on('data', () => seen?.(at + raw.bytesRead))
  const zip = createGunzip()
  const over = pipeline(raw, opener(contentKey(key, header)), zip)
  over.catch(() => { /* what reads it hears of it */ })
  const src = zip[Symbol.asyncIterator]() as AsyncIterator<Buffer>
  let buf: Buffer = Buffer.alloc(0)
  /** up to `n` bytes, at least one */
  async function some(n: number): Promise<Buffer> {
    while (!buf.length) {
      const r = await src.next()
      if (r.done) throw new BadFile(DAMAGED)
      buf = r.value
    }
    const b = buf.subarray(0, n)
    buf = buf.subarray(b.length)
    return b
  }
  async function exactly(n: number): Promise<Buffer> {
    const all: Buffer[] = []
    for (let left = n; left > 0;) { const b = await some(left); all.push(b); left -= b.length }
    return Buffer.concat(all)
  }
  const size = async () => (await exactly(4)).readUInt32BE(0)
  try {
    for (let n = await size(); n !== 0; n = await size()) {
      if (n > MAX_HEAD) throw new BadFile(DAMAGED)
      let head: Head
      try { head = JSON.parse((await exactly(n)).toString()) as Head } catch (err) { throw err instanceof BadFile ? err : new BadFile(DAMAGED) }
      const data = (async function* () { for (let left = await size(); left !== 0; left = await size()) while (left > 0) { const b = await some(left); left -= b.length; yield b } })()
      let read = false
      const whole = (async function* () { yield* data; read = true })()
      yield { head, data: whole }
      // passed over, also when it was only begun
      if (!read) for await (const _ of data) { /* not wanted */ }
    }
    if (buf.length || !(await src.next()).done) throw new BadFile(DAMAGED)
    await over
  } catch (err) {
    // broken pieces come out of the unpacking as an error of their own
    throw err instanceof BadFile || !/^(Z_|ERR_STREAM_PREMATURE)/.test((err as NodeJS.ErrnoException).code ?? '') ? err : new BadFile(DAMAGED)
  } finally { raw.destroy(); zip.destroy() }
}
