// Tickets of evoflock.com: when the owner is signed in there, the site chooses the tasks of a benchmark and counts the try.
import { after, before, test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { parseGenome, TICKET } from '../src/genes.ts'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { makeWorld, PASSWORD } from './fixtures/seed.ts'
import { lab } from './fixtures/trials-lab.ts'
import { evoflock, FILE } from './fixtures/evoflock.ts'

let hub: Awaited<ReturnType<typeof evoflock>>
before(async () => { hub = await evoflock() })
after(() => hub.close())
/** A house with a lab, whose owner can sign in to the stand-in for the site. */
async function world(t: TestContext) {
  const m = await lab(t), w = await makeWorld({ web: (dir) => ({ keeperData: dir, creatureData: dir, send: (c) => m.s.handle(c), evoflock: { base: hub.base, every: 20, keys: [hub.key] } }) })
  t.after(() => w.close())
  writeFileSync(join(w.dir, 'setup.json'), JSON.stringify({ setupDone: true, passwordChanged: true, choices: {} }))
  const cookie = (await fetch(w.base + '/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: PASSWORD }) })).headers.get('set-cookie')!.split(';')[0]!
  const api = async (method: string, path: string, body?: unknown) => { const r = await fetch(`${w.base}/api${path}`, { method, headers: { cookie, origin: w.base, 'content-type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }); return { status: r.status, ...(await r.json() as any) } }
  const signIn = async () => { const s = await api('POST', '/evoflock/login', {}); hub.answer(s.code, 'yes'); for (let i = 0; i < 300; i++) { if ((await api('GET', '/evoflock')).state === 'in') return; await new Promise((r) => setTimeout(r, 15)) } assert.fail('never in') }
  const bench = async (more: object = {}) => { const r = await api('POST', '/trials', { kind: 'bench', model: 'openrouter', bench: 'core-1', who: [{ creature: 1 }], times: 1, bare: false, start: true, ...more }); assert.equal(r.status, 200, r.error); if (r.run) await m.end(r.run.id); return r.run as { id: string; seed: string; ticket?: string } | undefined }
  return { m, api, signIn, bench }
}

test('signed out, a benchmark takes tasks that this house chose, and the site is not asked', async (t) => {
  const { bench } = await world(t), r = await bench()
  assert.match(r!.seed, /^[0-9a-f]{8}$/); assert.equal(r!.ticket, undefined); assert.equal(hub.how.tries, 0)
})
test('signed in, the site chooses the tasks and its ticket stays with the run; only a run that begins is a try', async (t) => {
  const { m, api, bench, signIn } = await world(t)
  await signIn()
  assert.equal(await bench({ start: false }), undefined)
  assert.equal(hub.how.tries, 0, 'asking what it would cost is no try')
  const r = await bench()
  assert.equal(r!.seed, '5eed0001'); assert.match(r!.ticket!, TICKET); assert.equal(hub.how.tries, 1)
  assert.equal(JSON.parse(Buffer.from(r!.ticket!.split('.')[0]!, 'base64url').toString()).b, 'core-1')
  // tasks that somebody named are taken as named, without a ticket
  const again = await bench({ seed: '00c0ffee' })
  assert.deepEqual([again!.seed, again!.ticket, hub.how.tries], ['00c0ffee', undefined, 1])
  // the file of its genes names the newest result, here the one without; the one of the site's tasks carries its ticket
  assert.equal((await m.ok({ do: 'genes-give' })).genome!.benchmarks![0]!.ticket, undefined)
  await m.ok({ do: 'trial-drop', id: again!.id })
  const file = (await m.ok({ do: 'genes-give' })).genome!
  assert.deepEqual([file.benchmarks![0]!.seed, file.benchmarks![0]!.ticket], ['5eed0001', r!.ticket])
  // and nobody gives a ticket of their own making to tasks they chose
  for (const bad of [{ ticket: r!.ticket }, { ticket: 'nope', seed: '00c0ffee' }]) assert.equal((await api('POST', '/trials', { kind: 'bench', model: 'openrouter', bench: 'core-1', who: [{ creature: 1 }], start: true, ...bad })).status, 400)
})
test('a site that gives none, or an answer that cannot be read, and the benchmark is taken as ever', async (t) => {
  const { bench, signIn } = await world(t)
  await signIn()
  hub.how.old = true
  const a = await bench()
  hub.how.old = false; hub.how.broken = true
  const b = await bench()
  hub.how.broken = false; hub.how.away = true
  const c = await bench()
  hub.how.away = false
  for (const r of [a, b, c]) { assert.match(r!.seed, /^[0-9a-f]{8}$/); assert.notEqual(r!.seed, '5eed0001'); assert.equal(r!.ticket, undefined) }
})
test('a file keeps the ticket of a result, and takes only what looks like one', () => {
  const ticket = `${'a'.repeat(120)}.${'b'.repeat(86)}`, entry = { id: 'core-1', name: 'Core', seed: '5eed0001', times: 3, right: 14, sometimes: 3, of: 20, points: 78, give: 7, steady: 85, bare: 61, word: 'better', model: 'x/y', at: 1000 }
  assert.equal(parseGenome({ ...FILE, benchmarks: [{ ...entry, ticket }] }).benchmarks![0]!.ticket, ticket)
  for (const bad of ['nope', `${'a'.repeat(211)}.${'b'.repeat(86)}`, `a.${'b'.repeat(85)}`, 7]) assert.throws(() => parseGenome({ ...FILE, benchmarks: [{ ...entry, ticket: bad }] }), /benchmarks/)
})
