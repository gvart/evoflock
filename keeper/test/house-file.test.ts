import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { KEEPER_STAYS, pack, unpack } from '../src/house-parts.ts'
import { BadFile, DAMAGED, NOT_ONE, openKey, readHouse, writeHouse, WRONG_PASSWORD } from '../src/house-file.ts'

const PW = 'a long password'
const dir = mkdtempSync(join(tmpdir(), 'house-file-'))
const big = randomBytes(3 * 1024 * 1024 + 17)
async function* slowly(b: Buffer) { for (let i = 0; i < b.length; i += 70_001) yield b.subarray(i, i + 70_001) }

async function made(name: string): Promise<string> {
  const f = join(dir, name), w = await writeHouse(f, PW)
  await w.part({ kind: 'manifest', v: 1 })
  assert.equal(await w.part({ kind: 'tar', of: 'home' }, slowly(big)), big.length)
  await w.part({ kind: 'file' }, Buffer.from('a secret key'))
  await w.end()
  return f
}
async function all(f: string, pw = PW): Promise<[string, Buffer][]> {
  const out: [string, Buffer][] = []
  for await (const p of readHouse(f, await openKey(f, pw))) {
    const parts: Buffer[] = []
    for await (const b of p.data) parts.push(b)
    out.push([p.head.kind, Buffer.concat(parts)])
  }
  return out
}
const bad = (words: string) => (err: Error) => err instanceof BadFile && err.message === words

test('what goes in comes out, and nothing of it can be read without the password', async () => {
  const f = await made('one')
  assert.deepEqual(await all(f), [['manifest', Buffer.alloc(0)], ['tar', big], ['file', Buffer.from('a secret key')]])
  const raw = readFileSync(f)
  for (const s of ['a secret key', 'manifest', PW]) assert.equal(raw.includes(s), false)
  await assert.rejects(all(f, 'another password'), bad(WRONG_PASSWORD))
})

test('a part that is not wanted is passed over, also one that was only begun', async () => {
  const f = await made('two'), kinds: string[] = []
  for await (const p of readHouse(f, await openKey(f, PW))) { kinds.push(p.head.kind); if (p.head.kind === 'tar') await p.data.next() }
  assert.deepEqual(kinds, ['manifest', 'tar', 'file'])
})

test('a file that was changed, cut off or put together anew is refused', async () => {
  const f = await made('three'), raw = readFileSync(f), g = join(dir, 'broken')
  const tried = async (b: Buffer, words = DAMAGED) => { writeFileSync(g, b); await assert.rejects(all(g), bad(words)) }
  const flip = (at: number) => { const b = Buffer.from(raw); b[at]! ^= 1; return b }
  await tried(flip(raw.length - 1)); await tried(flip(raw.length - 2_000_000))
  const piece = 1024 * 1024 + 16
  // in the header, in the check of the password, or cut off anywhere
  for (const b of [flip(60), flip(180), ...[5, 20, 60, 200, raw.length - 2 * piece, raw.length - 1].map((n) => raw.subarray(0, n))]) {
    writeFileSync(g, b)
    await assert.rejects(all(g), BadFile)
  }
  // a whole last piece less
  const magic = 'EVOFLOCKHOUSE1\n'.length, start = magic + 4 + raw.readUInt32BE(magic) + 32, last = (raw.length - start) % piece
  await tried(raw.subarray(0, raw.length - last))
  // two pieces in the other order
  await tried(Buffer.concat([raw.subarray(0, start), raw.subarray(start + piece, start + 2 * piece), raw.subarray(start, start + piece), raw.subarray(start + 2 * piece)]))
  await tried(Buffer.concat([raw, Buffer.from('x')]))
  await tried(Buffer.from('just some text'), NOT_ONE)
  await tried(Buffer.alloc(0), NOT_ONE)
})

test('one that was never ended is not whole', async () => {
  const f = join(dir, 'open'), w = await writeHouse(f, PW)
  await w.part({ kind: 'file' }, big)
  w.drop()
  await new Promise((r) => setTimeout(r, 50))
  await assert.rejects(all(f), BadFile)
})

test('a file made by hand can bring neither a password nor sign-ins', async () => {
  const from = mkdtempSync(join(tmpdir(), 'made-')), to = mkdtempSync(join(tmpdir(), 'home-'))
  mkdirSync(join(from, 'board'))
  for (const f of ['password.json', 'sign-ins.json', 'setup.json', 'board/sign-ins.json']) writeFileSync(join(from, f), 'theirs')
  writeFileSync(join(to, 'sign-ins.json'), 'mine')
  await unpack(to, pack(from), undefined, KEEPER_STAYS)
  assert.equal(readFileSync(join(to, 'sign-ins.json'), 'utf8'), 'mine')
  assert.equal(existsSync(join(to, 'password.json')), false)
  assert.deepEqual([readFileSync(join(to, 'setup.json'), 'utf8'), readFileSync(join(to, 'board', 'sign-ins.json'), 'utf8')], ['theirs', 'theirs'])
})

test('a version is later than another by its numbers', async () => {
  const { isLater, versionHere } = await import('../src/house-parts.ts')
  assert.deepEqual([isLater('0.10.0', '0.9.3'), isLater('0.2.0', '0.2.0'), isLater('0.2.0', '1.0.0')], [true, false, false])
  assert.match(versionHere()!, /^\d+\.\d+\.\d+$/)
})
