import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { test } from 'node:test'
import { Waits, wayBackOf } from '../src/way-back.ts'

const free = async () => { const s = createServer(); await once(s.listen(0, '127.0.0.1'), 'listening'); const { port } = s.address() as AddressInfo; await new Promise((r) => s.close(r)); return port }
const page = (port: number, state = 'word', path = '/auth/in') => `https://accounts.google.com/o/oauth2/v2/auth?${new URLSearchParams({ redirect_uri: `http://127.0.0.1:${port}${path}`, state })}`

test('only a page that ends on this computer, at the place kept for it, is waited for', () => {
  assert.deepEqual(wayBackOf(page(1456)), { path: '/auth/in', state: 'word' })
  assert.deepEqual(wayBackOf(page(1456, 'word', '/auth/google')), { path: '/auth/google', state: 'word' })
  for (const url of [page(8080), page(1456, ''), page(1456, 'word', '/login'), 'https://example.org/', 'nothing', page(1456).replace('127.0.0.1', 'example.org')]) assert.equal(wayBackOf(url), null)
})

test('the browser is sent on to the house once, and nobody else is', async (t) => {
  const port = await free(), w = new Waits(port), home = 'http://evoflock.local:8080', at = `http://127.0.0.1:${port}`
  t.after(() => w.stop())
  const visit = async (to: string) => { const r = await fetch(at + to, { redirect: 'manual' }); await r.body?.cancel(); return [r.status, r.headers.get('location')] }
  assert.equal(await w.for(page(port), null), false)
  assert.equal(await w.for(page(port, 'first'), home), true)
  // another sign-in begun after it takes its place
  assert.equal(await w.for(page(port), home), true)
  assert.deepEqual(await visit('/auth/in?state=first&code=1'), [404, null])
  assert.deepEqual(await visit('/other?state=word'), [404, null])
  assert.deepEqual(await visit('/auth/in?state=word&code=4%2F0a&scope=x'), [302, `${home}/auth/in?state=word&code=4%2F0a&scope=x`])
  await new Promise((r) => setTimeout(r, 50))
  await assert.rejects(visit('/auth/in?state=word&code=1'))
  // the port belongs to another program
  const s = createServer(); await once(s.listen(port, '127.0.0.1'), 'listening')
  assert.equal(await w.for(page(port), home), false)
  await new Promise((r) => s.close(r))
})
