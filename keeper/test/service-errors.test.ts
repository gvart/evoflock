// What a service tells of its own errors: how the home asks for them, and what it takes for an answer.
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import test from 'node:test'
import { faultsAt } from '../src/site-visit.ts'

test('only what has the shape of errors is taken, and nothing else that stands at an address is passed on', async (t) => {
  let say: { status: number; body: string; to?: string } = { status: 200, body: '' }, got: Record<string, unknown> = {}
  const s = createServer((req, res) => { got = req.headers; res.writeHead(say.status, say.to ? { location: say.to } : {}); res.end(say.body) }).listen(0, '127.0.0.1')
  await once(s, 'listening'); t.after(() => s.close())
  const at = `http://127.0.0.1:${(s.address() as AddressInfo).port}/errors?after=0`, ask = (status: number, body: unknown, to?: string) => { say = { status, body: typeof body === 'string' ? body : JSON.stringify(body), ...(to ? { to } : {}) }; return faultsAt(at, { 'x-evoflock-at': '5' }, { self: true }) }
  assert.deepEqual(await ask(200, { newest: 3, errors: [{ n: 3, title: 'It broke', more: 'secret' }] }), { ok: true, newest: 3, faults: [{ n: 3, title: 'It broke', text: '' }] })
  assert.equal(got['x-evoflock-at'], '5')
  for (const [status, body, why, to] of [[401, '', /turned the home away/], [302, '', /302/, 'http://127.0.0.1/secret'], [200, 'password: hunter2', /not JSON/], [200, { password: 'hunter2' }, /newest, errors/], [200, { newest: 1, errors: [{ n: '1', title: 'x' }] }, /newest, errors/], [200, 'x'.repeat(600_000), /too much/]] as [number, unknown, RegExp, string?][]) {
    const r = await ask(status, body, to)
    assert.ok(!r.ok && why.test(r.why) && !/hunter2/.test(r.why), JSON.stringify(r))
  }
  // this computer itself is never asked
  assert.equal((await faultsAt(at, {})).ok, false)
})
