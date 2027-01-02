import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { demo, DEMO_PASSWORD, type Demo } from './fixtures/demo.ts'

// A home that hangs up on a text that is too long takes its answer away too, and the page says "Evoflock can't be reached".
let house: Demo, cookie = ''
before(async () => {
  house = await demo({ size: 1 })
  const r = await fetch(`${house.base}/login`, { method: 'POST', headers: { 'content-type': 'application/json', origin: house.base }, body: JSON.stringify({ password: DEMO_PASSWORD }) })
  cookie = r.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ')
})
after(() => house.close())
const post = async (path: string, body: string) => {
  const r = await fetch(`${house.base}/api${path}`, { method: 'POST', headers: { 'content-type': 'application/json', origin: house.base, cookie }, body })
  return [r.status, (await r.json() as { error?: string }).error]
}

test('a text that is too long is refused in words, however much too long it is', async () => {
  for (const size of [70_000, 400_000, 5_000_000]) for (const path of ['/jobs', '/models', '/whiteboards', '/c/1/command'])
    assert.deepEqual(await post(path, JSON.stringify({ text: 'x'.repeat(size) })), [400, 'That is too long to be sent. Make it shorter.'], `${path}, ${size}`)
  // and the home goes on as before
  assert.equal((await post('/jobs', '{'))[1], 'invalid JSON')
  assert.deepEqual(await post('/whiteboards', '{'), [400, 'invalid JSON'])
})
