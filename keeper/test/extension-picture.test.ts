import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { LIMITS, named, pictureAt } from '../src/extension-picture.ts'

test('only an address the extension named: https, its host, no name and password', () => {
  const hosts = ['i.ytimg.com']
  assert.equal(named('https://i.ytimg.com/vi/x/hq.jpg', hosts)?.hostname, 'i.ytimg.com')
  for (const no of ['http://i.ytimg.com/a.jpg', 'https://evil.example/a.jpg', 'https://i.ytimg.com.evil.example/a.jpg', 'https://user:pw@i.ytimg.com/a.jpg', 'https://127.0.0.1/a.jpg', 'file:///etc/passwd', 'nonsense', '']) assert.equal(named(no, hosts), null, no)
})

test('a picture comes through the home: its kind and size are checked, and it is not followed to a host that was not named', async (t) => {
  const PNG = Buffer.from('89504e470d0a1a0a', 'hex'), asked: string[] = []
  const s = createServer((req, res) => {
    asked.push(`${req.url} ${req.headers.cookie ?? ''}${req.headers.authorization ?? ''}`)
    if (req.url === '/ok.png') { res.writeHead(200, { 'content-type': 'image/png; charset=binary' }); return void res.end(PNG) }
    if (req.url === '/on') { res.writeHead(302, { location: '/ok.png' }); return void res.end() }
    if (req.url === '/away') { res.writeHead(302, { location: 'http://other.example/ok.png' }); return void res.end() }
    if (req.url === '/round') { res.writeHead(302, { location: '/round' }); return void res.end() }
    if (req.url === '/page') { res.writeHead(200, { 'content-type': 'text/html' }); return void res.end('<script>1</script>') }
    if (req.url === '/drawn.svg') { res.writeHead(200, { 'content-type': 'image/svg+xml' }); return void res.end('<svg onload="x"/>') }
    if (req.url === '/huge') { res.writeHead(200, { 'content-type': 'image/png' }); return void res.end(Buffer.alloc(LIMITS.bytes + 1)) }
    res.writeHead(404); res.end()
  }).listen(0, '127.0.0.1')
  await once(s, 'listening'); t.after(() => s.close())
  const at = (p: string) => `http://localhost:${(s.address() as { port: number }).port}${p}`, loose = { self: true, plain: true }
  assert.deepEqual(await pictureAt(at('/ok.png'), ['localhost'], loose), { type: 'image/png', data: PNG })
  assert.deepEqual(await pictureAt(at('/on'), ['localhost'], loose), { type: 'image/png', data: PNG }, 'sent on within the same host')
  for (const p of ['/away', '/round', '/page', '/drawn.svg', '/huge', '/none']) assert.equal(await pictureAt(at(p), ['localhost'], loose), null, p)
  assert.equal(await pictureAt(at('/ok.png'), ['other.example'], loose), null)
  assert.equal(await pictureAt(at('/ok.png'), ['localhost'], { plain: true }), null, 'this computer itself is never asked outside a test')
  assert.ok(asked.every((a) => / $/.test(a)), 'nothing of a sign-in is sent')
})

test('the page asks the home for a picture by the extension it belongs to: another host or an unknown extension gets nothing', async (t) => {
  const { connectionPages, usePictureExtensions } = await import('../src/web-connections.ts')
  const s = createServer((req, res) => { res.writeHead(200, { 'content-type': 'image/jpeg' }); res.end('jpg') }).listen(0, '127.0.0.1')
  await once(s, 'listening'); t.after(() => { s.close(); usePictureExtensions(null) })
  usePictureExtensions([{ id: 'films', reaches: ['localhost'] } as any], { self: true, plain: true })
  const said: [number, unknown][] = [], route = connectionPages({ ask: async () => ({ ok: false }), json: (_r: unknown, status: number, body: unknown) => void said.push([status, body]) } as any)
  const get = async (query: string, method = 'GET') => {
    const out: { status?: number; head?: Record<string, string>; body?: Buffer } = {}
    const res = { writeHead: (status: number, head: Record<string, string>) => { out.status = status; out.head = head }, end: (b: Buffer) => { out.body = b } }
    assert.equal(await route({ method, headers: {} } as any, res as any, '/api/extension-picture', new URLSearchParams(query)), true)
    return out
  }
  const at = encodeURIComponent(`http://localhost:${(s.address() as { port: number }).port}/a.jpg`)
  const ok = await get(`extension=films&at=${at}`)
  assert.equal(ok.status, 200); assert.equal(String(ok.body), 'jpg'); assert.equal(ok.head!['content-type'], 'image/jpeg'); assert.equal(ok.head!['x-content-type-options'], 'nosniff'); assert.match(ok.head!['content-security-policy']!, /sandbox/)
  for (const q of [`extension=other&at=${at}`, `extension=films&at=${encodeURIComponent('http://127.0.0.1:1/a.jpg')}`, 'extension=films', '']) assert.equal((await get(q)).status, undefined, q)
  await get(`extension=films&at=${at}`, 'POST')
  assert.deepEqual(said.map(([status]) => status), [404, 404, 404, 404, 405])
})
