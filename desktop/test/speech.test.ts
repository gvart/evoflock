import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtempSync, readdirSync, readFileSync, truncateSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'
import { bring, isHere, NEEDS, partsFor, pieces, RATE, Trouble, type Part } from '../src/speech-parts.ts'

/** A tar with these files. */
function tar(files: [string, string][]): Buffer {
  return Buffer.concat([...files.flatMap(([name, text]) => {
    const head = Buffer.alloc(512), body = Buffer.from(text)
    head.write(name, 0); head.write('0000644\0', 100); head.write(`${body.length.toString(8).padStart(11, '0')}\0`, 124); head.write('0', 156); head.write('ustar\0', 257)
    return [head, body, Buffer.alloc((512 - body.length % 512) % 512)]
  }), Buffer.alloc(1024)])
}
const long = 'words '.repeat(5000)
const served: Record<string, Buffer> = { '/a.tgz': gzipSync(tar([['package/index.js', 'hello'], ['package/../../out.txt', 'stays inside'], ['package/empty', '']])), '/b.tgz': gzipSync(tar([['m/model.bin', long], ['m/not-wanted.wav', 'x']])) }
const asked: string[] = []
let server: Server, base = ''
before(async () => {
  server = createServer((req, res) => {
    const all = served[req.url!], from = Number(/^bytes=(\d+)-$/.exec(req.headers.range ?? '')?.[1] ?? 0)
    asked.push(`${req.url} ${from}`)
    if (!all) { res.writeHead(404); return res.end() }
    res.writeHead(from ? 206 : 200, { 'content-length': all.length - from }); res.end(all.subarray(from))
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})
after(() => server.close())
const part = (path: string, x: Partial<Part> = {}): Part => ({ url: base + path, hash: `sha256-${createHash('sha256').update(served[path]!).digest('base64')}`, size: served[path]!.length, into: 'model', ...x })
const parts = () => [part('/a.tgz', { into: 'node_modules/a' }), part('/b.tgz', { files: ['model.bin'] })]
const o = (told: number[] = []) => ({ fetch, signal: new AbortController().signal, tell: (n: number) => { told.push(n) }, needs: 1000 })

test('every computer that the app is made for has its parts, one of them the model', () => {
  for (const p of ['linux', 'darwin', 'win32']) for (const a of ['x64', 'arm64']) {
    const l = partsFor(p, a)!
    assert.equal(l.length, 3)
    assert.ok(l.every((x) => x.url.startsWith('https://') && Buffer.from(x.hash.split('-').slice(1).join('-'), 'base64').length === (x.hash.startsWith('sha512') ? 64 : 32)), JSON.stringify(l))
  }
  assert.equal(partsFor('freebsd', 'x64'), null)
})

test('the parts are fetched and unpacked, only what is wanted, and nothing gets out of the folder', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'speech-')), told: number[] = []
  assert.equal(isHere(dir, parts()), false)
  await bring(dir, parts(), o(told))
  assert.equal(isHere(dir, parts()), true)
  assert.deepEqual(readdirSync(dir).sort(), ['here', 'model', 'node_modules'])
  assert.deepEqual(readdirSync(join(dir, 'node_modules', 'a')).sort(), ['empty', 'index.js', 'out.txt'])
  assert.deepEqual(readdirSync(join(dir, 'model')), ['model.bin'])
  assert.equal(readFileSync(join(dir, 'model', 'model.bin'), 'utf8'), long)
  assert.ok(told.at(-1) === 100 && told.every((n, i) => !i || n > told[i - 1]!), told.join())
  // here already, nothing is asked for; another version of the parts is fetched anew
  const n = asked.length
  await bring(dir, parts(), o())
  assert.equal(asked.length, n)
  assert.equal(isHere(dir, [parts()[0]!]), false)
})

test('what broke off goes on where it was; anything else than what was named is thrown away', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'speech-')), gone = new AbortController()
  gone.abort()
  const wrong = [part('/a.tgz', { into: 'node_modules/a' }), part('/b.tgz', { hash: `sha256-${'A'.repeat(43)}=` })]
  await assert.rejects(bring(dir, wrong, o()), (e) => e instanceof Trouble && /not what it should be/.test(e.message))
  assert.equal(isHere(dir, wrong), false)
  const coming = readdirSync(join(dir, 'coming'))
  assert.deepEqual(coming.map((f) => f[0]), ['0'], 'the good one is kept')
  truncateSync(join(dir, 'coming', coming[0]!), 50)
  asked.length = 0
  await bring(dir, parts(), o())
  assert.deepEqual(asked, ['/a.tgz 50', '/b.tgz 0'])
  assert.equal(readFileSync(join(dir, 'node_modules', 'a', 'index.js'), 'utf8'), 'hello')
  await assert.rejects(bring(mkdtempSync(join(tmpdir(), 'speech-')), parts(), { ...o(), needs: 1e18 }), /GB of free space/)
  await assert.rejects(bring(mkdtempSync(join(tmpdir(), 'speech-')), parts(), { ...o(), signal: gone.signal }))
  assert.ok(NEEDS > 1e9)
})

test('what takes long is cut where nobody speaks, and nothing of it is lost', () => {
  const sound = new Float32Array(70 * RATE).map((_x, i) => Math.sin(i / 5) * 0.4)
  const quiet = [25, 48]
  for (const s of quiet) sound.fill(0, s * RATE - 2000, s * RATE + 2000)
  const l = pieces(sound)
  assert.equal(l.reduce((n, p) => n + p.length, 0), sound.length)
  assert.equal(l.length, 3)
  let at = 0
  for (const [i, s] of quiet.entries()) { at += l[i]!.length; assert.ok(Math.abs(at / RATE - s) < 0.2, `${at / RATE}`) }
  assert.deepEqual(pieces(new Float32Array(100)).map((p) => p.length), [100])
})
