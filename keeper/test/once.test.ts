import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { test } from 'node:test'
import { jsonAnswer } from '../src/json-answer.ts'
import { Once, ONCE } from '../src/once.ts'

async function house(t: { after(fn: () => void): void }) {
  let at = 1_000, made = 0, fails = false, wait: Promise<void> | null = null
  const once = new Once(() => at)
  const s = createServer((req, res) => void (async () => {
    if (await once.again(req, res, req.url!)) return
    for await (const _ of req) { /* read */ }
    await wait
    if (fails) return jsonAnswer(res, 502, { ok: false })
    jsonAnswer(res, 200, { ok: true, made: ++made })
  })())
  await new Promise<void>((go) => s.listen(0, '127.0.0.1', go))
  t.after(() => { s.closeAllConnections(); s.close() })
  const send = async (mark: string | null, path = '/jobs', signal?: AbortSignal) => { const r = await fetch(`http://127.0.0.1:${(s.address() as AddressInfo).port}${path}`, { method: 'POST', body: '{}', ...(signal ? { signal } : {}), headers: mark ? { [ONCE]: mark } : {} }); return { status: r.status, ...await r.json() as { made?: number } } }
  return { send, made: () => made, later: (ms: number) => { at += ms }, fail: (v: boolean) => { fails = v }, hold: (p: Promise<void> | null) => { wait = p } }
}

test('a change that is asked for again with the same mark is made once, also while the first is still at it or its answer got lost', async (t) => {
  const h = await house(t)
  assert.deepEqual([await h.send('mark-one-1'), await h.send('mark-one-1')], [{ status: 200, ok: true, made: 1 }, { status: 200, ok: true, made: 1 }])
  // another press, another address, or none that says so
  assert.equal((await h.send('mark-two-2')).made, 2)
  assert.equal((await h.send('mark-two-2', '/other')).made, 3)
  assert.deepEqual([(await h.send(null)).made, (await h.send(null)).made], [4, 5])
  // whoever asked went away before it was done
  let go = () => {}
  h.hold(new Promise((r) => { go = r }))
  const gone = new AbortController(), first = h.send('mark-three', '/jobs', gone.signal).catch(() => 'lost')
  await new Promise((r) => setTimeout(r, 50)); gone.abort()
  assert.equal(await first, 'lost')
  const again = h.send('mark-three')
  go()
  assert.equal((await again).made, 6)
  assert.equal(h.made(), 6)
  h.hold(null)
  h.later(2 * 3_600_000)
  assert.equal((await h.send('mark-one-1')).made, 7)
})

test('what failed is not remembered: it can be tried again with the same mark', async (t) => {
  const h = await house(t)
  h.fail(true)
  assert.equal((await h.send('mark-one-1')).status, 502)
  h.fail(false)
  assert.equal((await h.send('mark-one-1')).made, 1)
})
