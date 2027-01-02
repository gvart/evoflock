import { createCipheriv, createDecipheriv, createHash, createHmac, hkdfSync, randomBytes, scrypt } from 'node:crypto'
import { promisify } from 'node:util'
import { gunzip, gzip } from 'node:zlib'
import { BadFile, type Head, type Writer } from './house-file.ts'
import type { Guest } from './house-parts.ts'
import { StoreTrouble, type Store } from './s3.ts'

/** How a home is kept in a store, night after night. Each part of it (house-save.ts) is cut into pieces of about 1 MB. Where a cut is follows from the bytes around it, so what was inserted or taken out moves only the cuts
 *  near it, and the rest are the same pieces as the night before: those are not sent again.
 *
 *    config          how the key is made of the password, and the key of the store sealed with that
 *    owner           which home saves here
 *    pieces/ab/ab..  a piece, by a name that only the key gives (HMAC of what is in it)
 *    days/<ms>-<id>  one copy: when, who is in it, and its parts with their pieces in order
 *
 *  All but `owner` is sealed (AES-256-GCM) with its own name as part of the seal, so none can stand in for another. Whoever
 *  keeps the store sees how much there is and when it came, and nothing else. */
const COST = { N: 2 ** 17, r: 8, p: 1 }
const MIN = 256 * 1024, MAX = 4 * 1024 * 1024
/** One of 2^19 places is a cut: with the least size, 768 KB from one to the next. */
const RARE = 19
const WRONG = 'This is not the password of these copies.'
export const BROKEN = 'A part of this copy is damaged or missing.'
const zip = promisify(gzip), unzip = promisify(gunzip)

export type Keys = { master: Buffer; names: Buffer; pieces: Buffer; gear: Uint32Array }
export function keysOf(master: Buffer): Keys {
  const of = (what: string, n = 32) => Buffer.from(hkdfSync('sha256', master, '', `evoflock copies ${what}`, n))
  const g = of('gear', 1024)
  return { master, names: of('names'), pieces: of('pieces'), gear: Uint32Array.from({ length: 256 }, (_, i) => g.readUInt32LE(i * 4)) }
}
const derive = (password: string, salt: Buffer, c: typeof COST) => new Promise<Buffer>((resolve, reject) => { scrypt(password.normalize('NFC'), salt, 32, { ...c, maxmem: 256 * c.N * c.r }, (err, key) => (err ? reject(err) : resolve(key))) })

function seal(key: Buffer, name: string, data: Buffer): Buffer {
  const iv = randomBytes(12), c = createCipheriv('aes-256-gcm', key, iv)
  c.setAAD(Buffer.from(name))
  return Buffer.concat([iv, c.update(data), c.final(), c.getAuthTag()])
}
function unseal(key: Buffer, name: string, all: Buffer): Buffer {
  if (all.length < 28) throw new BadFile(BROKEN)
  const d = createDecipheriv('aes-256-gcm', key, all.subarray(0, 12), { authTagLength: 16 })
  d.setAAD(Buffer.from(name)); d.setAuthTag(all.subarray(all.length - 16))
  try { return Buffer.concat([d.update(all.subarray(12, all.length - 16)), d.final()]) } catch { throw new BadFile(BROKEN) }
}
/** Packed when that makes it smaller: films and pictures are already. The first byte says which. */
async function pack(data: Buffer): Promise<Buffer> { const z = await zip(data, { level: 3 }); return z.length < data.length * 0.97 ? Buffer.concat([Buffer.from([1]), z]) : Buffer.concat([Buffer.from([0]), data]) }
async function unpack(b: Buffer, most?: number): Promise<Buffer> { try { return b[0] === 1 ? await unzip(b.subarray(1), most ? { maxOutputLength: most } : {}) : b.subarray(1) } catch { throw new BadFile(BROKEN) } }

/** Cuts a row of bytes into pieces. */
export async function* cut(from: AsyncIterable<Buffer>, gear: Uint32Array): AsyncGenerator<Buffer> {
  let have: Buffer[] = [], size = 0, h = 0
  for await (const b of from) {
    let start = 0
    // before the least size nothing is a cut; the last 32 bytes are all that a place depends on
    for (let i = Math.max(0, Math.min(b.length, MIN - 32 - size)); i < b.length; i++) {
      h = ((h << 1) + gear[b[i]!]!) | 0
      const n = size + i + 1 - start
      if ((n >= MIN && h >>> (32 - RARE) === 0) || n >= MAX) {
        have.push(b.subarray(start, i + 1))
        yield Buffer.concat(have)
        have = []; size = 0; h = 0; start = i + 1
        i = Math.min(b.length, start + MIN - 32) - 1
      }
    }
    if (start < b.length) { have.push(Buffer.from(b.subarray(start))); size += b.length - start }
  }
  if (size) yield Buffer.concat(have)
}

export type Day = { id: string; at: number; /** all that is in it, unpacked */ size: number; /** what was sent for it */ sent: number; version: string | null; creatures: Guest[]; gone: number }
type Whole = Omit<Day, 'id'> & { v: 1; parts: { head: Head; pieces: string[] }[] }
const pieceName = (id: string) => `pieces/${id.slice(0, 2)}/${id}`

/** Makes a store ready, or opens one that is: only its password does. */
export async function openStore(store: Store, password: string, make: boolean): Promise<Keys | null> {
  const old = await store.get('config')
  if (!old) {
    if (!make) return null
    // copies without it cannot be opened by anyone: a new one over them would hide that
    if ((await store.list('days/')).length) throw new StoreTrouble('There are copies, but the file that opens them is missing. Choose another folder.')
    const master = randomBytes(32), salt = randomBytes(32)
    await store.put('config', Buffer.from(JSON.stringify({ v: 1, kdf: 'scrypt', ...COST, salt: salt.toString('base64'), key: seal(await derive(password, salt, COST), 'config', master).toString('base64') })))
    return keysOf(master)
  }
  let c: Record<string, unknown>
  try { c = JSON.parse(old.toString('utf8')) as Record<string, unknown> } catch { throw new BadFile(BROKEN) }
  if (typeof c.v === 'number' && c.v > 1) throw new BadFile('These copies were made by a newer version. Bring this one up to date first.')
  const cost = { N: c.N, r: c.r, p: c.p } as typeof COST
  if (c.v !== 1 || c.kdf !== 'scrypt' || typeof c.salt !== 'string' || typeof c.key !== 'string' || (['N', 'r', 'p'] as const).some((k) => !Number.isInteger(cost[k]) || cost[k] < 1 || cost[k] > COST[k])) throw new BadFile(BROKEN)
  try { return keysOf(unseal(await derive(password, Buffer.from(c.salt, 'base64'), cost), 'config', Buffer.from(c.key, 'base64'))) } catch (err) { throw err instanceof BadFile ? new BadFile(WRONG) : err }
}

export const ownerOf = async (store: Store) => (await store.get('owner'))?.toString('utf8') ?? null

async function readDay(store: Store, k: Keys, name: string): Promise<Whole> {
  const all = await store.get(name)
  if (!all) throw new BadFile(BROKEN)
  const d = JSON.parse((await unpack(unseal(k.pieces, name, all))).toString('utf8')) as Whole
  if (d.v !== 1) throw new BadFile('This copy was made by a newer version. Bring this one up to date first.')
  return d
}
const dayId = (name: string) => name.slice('days/'.length)
const idAt = (id: string) => Number(id.split('-')[0])
const dayNames = async (store: Store) => (await store.list('days/')).map((f) => f.name).filter((n) => /^days\/\d{13}-[0-9a-f]{8}$/.test(n)).sort().reverse()
/** The copies that are there, the newest first. One that cannot be read is left out, unless none can. */
export async function daysIn(store: Store, k: Keys): Promise<Day[]> {
  const out: Day[] = []
  let bad: unknown = null
  for (const n of await dayNames(store)) try { const { parts: _, v: _v, ...d } = await readDay(store, k, n); out.push({ id: dayId(n), ...d }) } catch (err) { if (!(err instanceof BadFile)) throw err; bad = err }
  if (!out.length && bad) throw bad
  return out
}

export type SaveSeen = { read: number; sent: number }
/** Saves one copy, as a writer of the parts of a home. It counts only once `end` is through. `rest`: how long to do nothing
 *  after so many ms of work, for a computer that would get hot. */
export async function saveDay(store: Store, k: Keys, about: Pick<Day, 'at' | 'version' | 'creatures' | 'gone'>, o: { mine: string; seen?(s: SaveSeen): void; stop?: AbortSignal; rest?(ms: number): number }): Promise<Writer & { saved(): { day: Day; stored: number } }> {
  const have = new Map((await store.list('pieces/')).map((f) => [f.name, f.size])), parts: Whole['parts'] = []
  let read = 0, sent = 0, over: { day: Day; stored: number } | null = null
  return {
    async part(head, from) {
      const pieces: string[] = [], before = read
      let began = performance.now()
      for await (const data of cut(Buffer.isBuffer(from) ? one(from) : from ?? one(), k.gear)) {
        o.stop?.throwIfAborted()
        const id = createHmac('sha256', k.names).update(data).digest('hex'), name = pieceName(id)
        if (!have.has(name)) {
          const s = seal(k.pieces, name, await pack(data))
          await store.put(name, s)
          have.set(name, s.length); sent += s.length
        }
        pieces.push(id); read += data.length
        o.seen?.({ read, sent })
        const ms = o.rest?.(performance.now() - began) ?? 0
        if (ms > 0) await new Promise((r) => { setTimeout(r, ms) })
        began = performance.now()
      }
      parts.push({ head, pieces })
      return read - before
    },
    async end() {
      o.stop?.throwIfAborted()
      // some are looked at again: what a store lost or damaged is found while the home still has it
      const all = parts.flatMap((p) => p.pieces)
      for (const id of new Set(all.length ? Array.from({ length: 4 }, () => all[Math.floor(Math.random() * all.length)]!) : [])) {
        try { await piece(store, k, id) } catch (err) {
          if (!(err instanceof BadFile)) throw err
          await store.remove(pieceName(id))
          throw new StoreTrouble('The storage gave back something else than was stored. That part is sent again the next time.', true)
        }
      }
      // nobody else began to save here meanwhile
      await stillOurs(store, o.mine)
      const d: Whole = { v: 1, ...about, size: read, sent, parts }, id = `${String(d.at).padStart(13, '0')}-${randomBytes(4).toString('hex')}`
      await store.put(`days/${id}`, seal(k.pieces, `days/${id}`, await pack(Buffer.from(JSON.stringify(d)))))
      const { parts: _, v: _v, ...day } = d
      over = { day: { id, ...day }, stored: [...have.values()].reduce((a, b) => a + b, 0) }
    },
    drop() { /* what was sent stays for the next time */ },
    saved() { if (!over) throw new Error('it was not saved'); return over },
  }
}
/** Throws when another home saves there now, or when the place was emptied since. */
export async function stillOurs(store: Store, mine: string): Promise<void> {
  const owner = await ownerOf(store)
  if (owner === null) throw new StoreTrouble('The copies are gone from this place: it was emptied, or made anew. Turn this off and choose the place again, then all of it is saved once more.')
  if (owner !== mine) throw new Taken()
}
async function* one(b?: Buffer) { if (b) yield b }
export class Taken extends StoreTrouble { constructor() { super('Another home saves to this place now, so nothing more is saved there from here. Choose another folder, or turn it off here.') } }

async function piece(store: Store, k: Keys, id: string): Promise<Buffer> {
  const all = await store.get(pieceName(id))
  if (!all) throw new BadFile(BROKEN)
  const data = await unpack(unseal(k.pieces, pieceName(id), all), MAX)
  if (createHmac('sha256', k.names).update(data).digest('hex') !== id) throw new BadFile(BROKEN)
  return data
}
/** All that is in a copy, part by part, as it was. */
export async function* readBack(store: Store, k: Keys, id: string, seen?: (have: number) => void): AsyncGenerator<{ head: Head; data: AsyncGenerator<Buffer> }> {
  let have = 0
  for (const { head, pieces } of (await readDay(store, k, `days/${id}`)).parts) {
    yield { head, data: (async function* () { for (const p of pieces) { const b = await piece(store, k, p); have += b.length; yield b; seen?.(have) } })() }
  }
}

const DAY = 86_400_000
/** Which copies stay: the newest of each of the last seven days that have one, then the newest of each of four weeks. */
export function stays(ids: string[]): Set<string> {
  const keep = new Set<string>(), days = new Set<number>(), weeks = new Set<number>()
  for (const id of [...ids].sort().reverse()) {
    const day = Math.floor(idAt(id) / DAY), week = Math.floor((day + 3) / 7)
    if (days.has(day)) continue
    if (days.size < 7) { days.add(day); keep.add(id) } else if (!weeks.has(week) && weeks.size < 4) { weeks.add(week); keep.add(id) }
  }
  return keep
}
/** Takes away the copies that do not stay, and then every piece that no copy needs. Gives how much is stored after that; null when all stay. */
export async function tidy(store: Store, k: Keys, o: { mine: string; stop?: AbortSignal }): Promise<{ stored: number; ids: string[] } | null> {
  const names = await dayNames(store), keep = stays(names.map(dayId))
  if (names.length === keep.size) return null
  await stillOurs(store, o.mine)
  for (const n of names) if (!keep.has(dayId(n))) { o.stop?.throwIfAborted(); await store.remove(n) }
  const needed = new Set<string>()
  // one that cannot be read may need any of them: then none is taken away
  for (const id of keep) for (const part of (await readDay(store, k, `days/${id}`)).parts) for (const p of part.pieces) needed.add(pieceName(p))
  let stored = 0
  for (const f of await store.list('pieces/')) if (needed.has(f.name)) stored += f.size; else { o.stop?.throwIfAborted(); await store.remove(f.name) }
  return { stored, ids: [...keep] }
}
/** By this a home knows itself in a store. */
export const newOwner = () => createHash('sha256').update(randomBytes(32)).digest('hex').slice(0, 32)
