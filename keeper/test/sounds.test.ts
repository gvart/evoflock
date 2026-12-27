import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { test } from 'node:test'
// @ts-expect-error: a file of the page, without types
import { had, whole } from '../public/lib/sounds.js'

test('a sound comes whole over a line that breaks, goes on where it broke, and is asked for only once', async () => {
  const data = Buffer.from(Array.from({ length: 300_000 }, (_, i) => i % 251)), asked: (string | undefined)[] = []
  const s = createServer((req, res) => {
    const range = req.headers.range, from = Number(/^bytes=(\d+)-$/.exec(range ?? '')?.[1] ?? 0)
    asked.push(range)
    if (req.url === '/gone') { res.writeHead(404); return void res.end('{}') }
    if (req.url === '/busy' && asked.length === 1) { res.writeHead(503); return void res.end() }
    res.writeHead(from ? 206 : 200, { 'content-type': 'audio/wav', 'content-length': data.length - from })
    // the first two times the line breaks in the middle
    if (req.url === '/cut' && asked.length < 3) return void res.write(data.subarray(from, from + 100_000), () => setTimeout(() => res.destroy(), 50))
    res.end(data.subarray(from))
  })
  await new Promise<void>((r) => { s.listen(0, '127.0.0.1', r) })
  const base = `http://127.0.0.1:${(s.address() as AddressInfo).port}`
  try {
    const got = await whole(`${base}/cut`).done
    assert.equal(got.state, 'ready')
    assert.deepEqual(Buffer.from(await got.bytes.arrayBuffer()), data)
    assert.equal(asked.length, 3)
    assert.equal(asked[0], undefined)
    assert.ok(asked.slice(1).every((r) => /^bytes=[1-9]\d*-$/.test(r!)), String(asked))
    assert.equal(whole(`${base}/cut`), got)
    assert.equal(asked.length, 3, 'it is kept')
    asked.length = 0
    assert.equal((await whole(`${base}/busy`).done).state, 'ready')
    const gone = await whole(`${base}/gone`).done
    assert.deepEqual([gone.state, gone.why], ['failed', 'This sound isn’t there any more.'])
    assert.equal(had(`${base}/gone`), gone)
  } finally { s.closeAllConnections(); s.close() }
})
