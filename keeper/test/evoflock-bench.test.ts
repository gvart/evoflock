// Official benchmarks of evoflock.com: packs that the site signed. The house fetches one and takes it only when it is, letter
// for letter, what the site signed; then it is offered as official.
import { after, before, beforeEach, test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { makeWorld, PASSWORD } from './fixtures/seed.ts'
import { lab } from './fixtures/trials-lab.ts'
import { evoflock } from './fixtures/evoflock.ts'

const TEXT = readFileSync(new URL('./fixtures/example-1.bench', import.meta.url), 'utf8')
let hub: Awaited<ReturnType<typeof evoflock>>
before(async () => { hub = await evoflock() })
after(() => hub.close())
beforeEach(() => { hub.benches.length = 0 })
async function world(t: TestContext, keys = [hub.key]) {
  const m = await lab(t), w = await makeWorld({ web: (dir) => ({ keeperData: dir, creatureData: dir, send: (c) => m.s.handle(c), evoflock: { base: hub.base, every: 20, keys } }) })
  t.after(() => w.close())
  writeFileSync(join(w.dir, 'setup.json'), JSON.stringify({ setupDone: true, passwordChanged: true, choices: {} }))
  const cookie = (await fetch(w.base + '/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: PASSWORD }) })).headers.get('set-cookie')!.split(';')[0]!
  return async (method: string, path: string, body?: unknown) => { const r = await fetch(`${w.base}/api${path}`, { method, headers: { cookie, origin: w.base, 'content-type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }); return { status: r.status, ...(await r.json() as any) } }
}
const offered = async (api: Awaited<ReturnType<typeof world>>) => (await api('GET', '/trials')).benches.find((b: { id: string }) => b.id === 'example-1')

test('an official benchmark is listed without signing in, fetched, and offered as official', async (t) => {
  hub.benches.push({ text: TEXT })
  const api = await world(t), l = await api('GET', '/trials/official')
  assert.equal(l.status, 200)
  assert.deepEqual(l.packs.map((p: any) => [p.id, p.name, p.category, p.sum.length]), [['example-1', 'Music theory, an example', 'music', 16]])
  const r = await api('POST', '/trials/official', { id: 'example-1' })
  assert.equal(r.status, 200, r.error)
  assert.deepEqual([r.pack.id, r.pack.official, r.pack.pack, r.pack.tasks], ['example-1', true, l.packs[0].sum, 5])
  assert.equal((await offered(api)).official, true)
  // one that is not in the site's list is not fetched
  assert.equal((await api('POST', '/trials/official', { id: 'other-1' })).status, 404)
  assert.equal((await api('POST', '/trials/official', { id: '../x' })).status, 400)
})

test('a file that is not what the site signed is not taken, and one whose signature is for another name is not listed', async (t) => {
  hub.benches.push({ text: TEXT, sends: TEXT.replace('Mira', 'Mara') })
  const api = await world(t), r = await api('POST', '/trials/official', { id: 'example-1' })
  assert.equal(r.status, 502)
  assert.match(r.error, /did not send the benchmark that it signed/)
  assert.equal(await offered(api), undefined)
  hub.benches[0] = { text: TEXT, signedAs: 'music-1' }
  assert.deepEqual((await api('GET', '/trials/official')).packs, [])
  assert.equal((await api('POST', '/trials/official', { id: 'example-1' })).status, 404)
})

test('a list signed with a key that the app does not know is empty', async (t) => {
  hub.benches.push({ text: TEXT })
  const api = await world(t, ['to303GmXdFKhPIXDxUFH1TBo2TtHfxOrvJYc5DzwWy4'])
  assert.deepEqual((await api('GET', '/trials/official')).packs, [])
})

test('the same pack from a file is not official; it becomes official when the site\u2019s signature comes with it, and nobody can say so from the page', async (t) => {
  hub.benches.push({ text: TEXT })
  const api = await world(t)
  const mine = await api('POST', '/trials/packs', { text: TEXT, official: true })
  assert.equal(mine.status, 200, mine.error)
  assert.equal(mine.pack.official, undefined)
  assert.equal((await offered(api)).official, undefined)
  assert.equal((await api('POST', '/trials/official', { id: 'example-1' })).pack.official, true)
  assert.equal((await offered(api)).official, true)
})
