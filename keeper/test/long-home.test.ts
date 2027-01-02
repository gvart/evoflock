import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { type AddressInfo } from 'node:net'
import { test } from 'node:test'
import { gunzipSync } from 'node:zlib'
import { request } from 'node:http'
import { jsonAnswer } from '../src/json-answer.ts'

const ask = (port: number, path: string, accept?: string) => new Promise<{ packed: boolean; body: Buffer }>((ok, no) => {
  request({ port, path, headers: accept ? { 'accept-encoding': accept } : {} }, async (r) => { const l: Buffer[] = []; for await (const c of r) l.push(c as Buffer); ok({ packed: r.headers['content-encoding'] === 'gzip', body: Buffer.concat(l) }) }).on('error', no).end()
})

test('a long answer comes packed to who can unpack it, a short one and one to anybody else as it is', async () => {
  const long = { l: Array.from({ length: 500 }, (_, i) => ({ id: i, name: 'Überall' })) }
  const s = createServer((req, res) => jsonAnswer(res, 200, req.url === '/long' ? long : { ok: true })).listen(0, '127.0.0.1')
  await new Promise((r) => s.once('listening', r))
  try {
    const port = (s.address() as AddressInfo).port, a = await ask(port, '/long', 'gzip, br'), b = await ask(port, '/long'), c = await ask(port, '/short', 'gzip')
    assert.deepEqual([a.packed, b.packed, c.packed], [true, false, false])
    assert.deepEqual([JSON.parse(gunzipSync(a.body).toString()), JSON.parse(b.body.toString()), JSON.parse(c.body.toString())], [long, long, { ok: true }])
    assert.ok(a.body.length * 4 < b.body.length)
  } finally { s.close() }
})
