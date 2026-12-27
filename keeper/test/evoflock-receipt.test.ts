// The receipt of evoflock.com: a version is taken only when the site signed whose it is and what its file must be.
import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { SITE_KEYS } from '../src/evoflock.ts'
import { demo, DEMO_PASSWORD, type Demo } from './fixtures/demo.ts'
import { evoflock } from './fixtures/evoflock.ts'

let hub: Awaited<ReturnType<typeof evoflock>>, house: Demo, cookie = ''
before(async () => {
  hub = await evoflock()
  house = await demo({ evoflock: { base: hub.base, every: 20, keys: [hub.key] } })
  cookie = (await fetch(`${house.base}/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: DEMO_PASSWORD }) })).headers.get('set-cookie')!.split(';')[0]!
})
after(async () => { await house.close(); await hub.close() })
const api = async (method: string, path: string, body?: unknown) => {
  const r = await fetch(`${house.base}/api${path}`, { method, headers: { cookie, origin: house.base, ...(body === undefined ? {} : { 'content-type': 'application/json' }) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) })
  return { status: r.status, ...(await r.json() as any) }
}
const bring = () => api('POST', '/evoflock/bring', { at: '@ada-l/marlow' })
const none = async () => { for (const g of (await api('GET', '/genomes')).genomes) await api('DELETE', `/genomes/${g.id}`) }

test('the app knows the key of the real site', () => {
  assert.equal(SITE_KEYS.length, 1); assert.match(SITE_KEYS[0]!, /^[\w-]{43}$/)
})
test('a version with the receipt of the site is looked at and taken', async () => {
  assert.equal((await api('GET', '/evoflock/agent?at=@ada-l/marlow')).agent.version, 2)
  const r = await bring()
  assert.equal(r.status, 200, r.error); assert.deepEqual(r.genome.from, { maker: 'ada-l', agent: 'marlow', version: 2 })
  await none()
})
test('without a receipt, or with one that says something else, nothing is shown or taken', async () => {
  hub.how.receipts = false
  const no = await bring()
  assert.equal(no.status, 502); assert.match(no.error, /did not show that this version is its own/)
  assert.equal((await api('GET', '/evoflock/agent?at=@ada-l/marlow')).status, 502)
  hub.how.receipts = true
  // a receipt for another maker, agent, version, file, time or house fits none of what the answer says
  for (const lie of [{ maker: 'eve' }, { agent: 'marlow-two' }, { version: 7 }, { sha256: '0'.repeat(64) }, { made: 1 }, { house: true }]) {
    hub.how.lie = lie
    assert.equal((await bring()).status, 502, JSON.stringify(lie))
  }
  hub.how.lie = {}
  assert.deepEqual((await api('GET', '/genomes')).genomes, [])
  assert.equal((await bring()).status, 200)
})
test('an older version is not taken as the newest; asked for by its number it still is', async () => {
  assert.equal((await bring()).status, 200)
  hub.how.marlow = 1
  const r = await bring()
  assert.equal(r.status, 502); assert.match(r.error, /Version 1 was offered as the newest of this agent, but version 2 is here already/)
  assert.equal((await api('POST', '/evoflock/bring', { at: '@ada-l/marlow/v/1' })).status, 200)
  hub.how.marlow = 2
  await none()
})
