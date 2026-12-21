import { test } from 'node:test'
import assert from 'node:assert/strict'
import { makeWorld, PASSWORD } from './fixtures/seed.ts'

async function world() {
  const w = await makeWorld()
  const cookie = (await fetch(w.base + '/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: PASSWORD }) })).headers.get('set-cookie')!.split(';')[0]!
  w.onSend.fn = (c: any) => {
    w.reply.next = c.do !== 'creature-end' ? { ok: true }
      : c.confirmName === 'Moss' ? { ok: true, lifeId: 3 }
      : c.confirmName === 'nobody' ? { ok: false, error: 'nobody lives here' }
      : { ok: false, error: 'type its name exactly to end its life' }
  }
  const post = (body: unknown, headers: Record<string, string> = {}) =>
    fetch(w.base + '/api/creature/end', { method: 'POST', headers: { 'content-type': 'application/json', cookie, origin: w.base, ...headers }, body: JSON.stringify(body) })
  return { w, post }
}

test('ending a life goes to the helper with the name; a wrong name is 400, nobody living is 409', async () => {
  const { w, post } = await world()
  try {
    let r = await post({ confirmName: 'Moss' })
    assert.equal(r.status, 200)
    assert.deepEqual(await r.json(), { ok: true, lifeId: 3 })
    assert.deepEqual(w.sent.at(-1), { do: 'creature-end', confirmName: 'Moss' })
    r = await post({ confirmName: 'moss' })
    assert.equal(r.status, 400)
    assert.equal(((await r.json()) as any).error, 'type its name exactly to end its life')
    assert.equal((await post({ confirmName: 'nobody' })).status, 409)
    const logged = w.log.since(0, 10_000).filter((e) => e.type === 'owner-command' && (e.payload as any).do === 'creature-end')
    assert.equal(logged.length, 3)
  } finally { await w.close() }
})

test('ending a life needs the same origin, is rate-limited, and is refused through the general command route', async () => {
  const { w, post } = await world()
  try {
    assert.equal((await post({ confirmName: 'Moss' }, { origin: 'http://evil.example' })).status, 403)
    assert.equal((await post({ confirmName: 'Moss' }, { origin: '' })).status, 403)
    const codes: number[] = []
    for (let i = 0; i < 6; i++) codes.push((await post({ confirmName: 'x' })).status)
    assert.deepEqual(codes, [400, 400, 400, 400, 400, 429])
    w.now.t += 16 * 60_000
    assert.equal((await post({ confirmName: 'Moss' })).status, 200)
    const cookie = (await fetch(w.base + '/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: PASSWORD }) })).headers.get('set-cookie')!.split(';')[0]!
    const viaCommand = await fetch(w.base + '/api/command', { method: 'POST', headers: { 'content-type': 'application/json', cookie, origin: w.base }, body: JSON.stringify({ do: 'creature-end', confirmName: 'Moss' }) })
    assert.equal(viaCommand.status, 400)
  } finally { await w.close() }
})
