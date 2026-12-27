// Confirmed by others: this house takes the benchmark of somebody else's agent again, on the same tasks and the same model, and
// sends what it got to evoflock.com, signed with its own key.
import { after, before, test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { makeWorld, PASSWORD } from './fixtures/seed.ts'
import { lab } from './fixtures/trials-lab.ts'
import { evoflock, FILE } from './fixtures/evoflock.ts'

let hub: Awaited<ReturnType<typeof evoflock>>
before(async () => { hub = await evoflock() })
after(() => hub.close())
const SEED = '00c0ffee', FROM = { maker: 'ada-l', agent: 'marlow', version: 2 }
/** What its maker measured, as the file from the site says. */
const THEIRS = { id: 'core-1', name: 'Core', seed: SEED, times: 3, right: 30, sometimes: 4, of: 40, points: 78, give: 5, steady: 85, bare: 66, word: 'better', model: 'openrouter/z/plain', at: 1000, method: 2, on: { id: 'z/plain', provider: 'openrouter' }, adds: 12, low: 7, high: 17 }

async function world(t: TestContext) {
  const m = await lab(t), w = await makeWorld({ web: (dir) => ({ keeperData: dir, creatureData: dir, send: (c) => m.s.handle(c), evoflock: { base: hub.base, every: 20, keys: [hub.key] } }) })
  t.after(() => w.close())
  writeFileSync(join(w.dir, 'setup.json'), JSON.stringify({ setupDone: true, passwordChanged: true, choices: {} }))
  const cookie = (await fetch(w.base + '/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: PASSWORD }) })).headers.get('set-cookie')!.split(';')[0]!
  const api = async (method: string, path: string, body?: unknown) => { const r = await fetch(`${w.base}/api${path}`, { method, headers: { cookie, origin: w.base, 'content-type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }); return { status: r.status, ...(await r.json() as any) } }
  const signIn = async () => { const s = await api('POST', '/evoflock/login', {}); hub.answer(s.code, 'yes'); for (let i = 0; i < 300; i++) { if ((await api('GET', '/evoflock')).state === 'in') return; await new Promise((r) => setTimeout(r, 15)) } assert.fail('never in') }
  const brought = (await m.ok({ do: 'genome-add', genome: { ...FILE, benchmarks: [THEIRS] }, from: FROM })).card!.id as string
  const bench = async (more: object = {}) => { const r = await api('POST', '/trials', { kind: 'bench', model: 'openrouter', bench: 'core-1', who: [{ genome: brought }], seed: SEED, times: 3, start: true, ...more }); assert.equal(r.status, 200, r.error); return (await m.end(r.run.id)) as { id: string; on: { id: string }; grades: { who: { adds: { adds: number; low: number; high: number } }[] } } }
  return { m, api, signIn, bench, brought }
}

test('a benchmark of a brought agent, taken again on its maker’s tasks, is sent with what it came to, signed by this house', async (t) => {
  const { api, signIn, bench, brought } = await world(t)
  const r = await bench(), mine = r.grades.who[0]!.adds
  assert.equal((await api('POST', '/evoflock/confirm', { run: r.id, genome: brought })).status, 401, 'not signed in')
  await signIn()
  const said = await api('POST', '/evoflock/confirm', { run: r.id, genome: brought })
  assert.equal(said.status, 200, said.error)
  const fits = mine.low <= 17 && mine.high >= 7
  assert.deepEqual([said.fits, said.confirmed, said.differed, said.theirs], [fits, fits ? 1 : 0, fits ? 0 : 1, { adds: 12, low: 7, high: 17 }])
  assert.deepEqual(hub.confirms, [{ ...FROM, bench: 'core-1', model: 'z/plain', seed: SEED, times: 3, adds: mine.adds, low: mine.low, high: mine.high }])
  // the sign-in tells it as well, and may still be at it: the site keeps the same key once
  assert.equal(new Set(hub.houses).size, 1, 'the site knows this house before it takes its word')
  const sent = (await api('GET', '/evoflock/confirms')).sent
  assert.deepEqual(Object.keys(sent), [r.id]); assert.equal(sent[r.id].fits, fits)
})
test('other tasks, fewer times, no model alone, or nothing from the site: nothing is sent', async (t) => {
  const { m, api, signIn, bench, brought } = await world(t), before = hub.confirms.length
  await signIn()
  for (const more of [{ seed: '0badf00d' }, { times: 1 }, { bare: false }]) { const r = await bench(more); assert.equal((await api('POST', '/evoflock/confirm', { run: r.id, genome: brought })).status, 409, JSON.stringify(more)) }
  const own = (await m.ok({ do: 'genome-add', genome: { ...FILE, name: 'Own', benchmarks: [THEIRS] }, from: { ...FROM, agent: 'own' } })).card!.id as string, r = await bench()
  assert.equal((await api('POST', '/evoflock/confirm', { run: r.id, genome: own })).status, 404, 'that one did not take this run')
  assert.equal((await api('POST', '/evoflock/confirm', { run: 'nope', genome: brought })).status, 404)
  assert.equal(hub.confirms.length, before)
  // a version that is not the newest any more: the site says so, in its words
  hub.how.marlow = 3
  const old = await api('POST', '/evoflock/confirm', { run: r.id, genome: brought })
  hub.how.marlow = 2
  assert.equal(old.status, 409); assert.match(old.error, /newer version/)
})
