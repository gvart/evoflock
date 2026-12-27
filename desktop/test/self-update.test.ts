import { test } from 'node:test'
import assert from 'node:assert/strict'
import { LoginNeeded, Observatory } from '../src/observatory.ts'
import { AT_MOST_MS, EVERY_MS, SelfUpdate, type Standing } from '../src/self-update.ts'

const origin = 'http://pi.local:8080'
const isOlder = (house: string | null, app: string) => house === null || house.localeCompare(app, 'en', { numeric: true }) < 0
/** A house as the app sees it: what it says of itself, whether the app is signed in, and what it was asked. */
function world(o: { standing?: Standing; signedIn?: boolean; key?: string | null; versions?: (string | null | undefined)[]; refuses?: string } = {}) {
  const asked: string[] = []
  let signedIn = o.signedIn ?? true, clock = 0
  const standing: Standing = o.standing ?? { version: '0.12.0', upgrades: true, upgrade: null }, versions = [...(o.versions ?? [])]
  const door = () => { if (!signedIn) throw new LoginNeeded('login required') }
  const u = new SelfUpdate({
    observatory: () => ({
      standing: async () => { door(); asked.push('standing'); return standing },
      upgrade: async (v: string) => { door(); asked.push(`upgrade ${v}`); if (o.refuses) throw new Error(o.refuses) },
      enter: async (key: string) => { asked.push(`enter ${key}`); signedIn = key === 'right'; return signedIn },
    }),
    key: () => o.key ?? null, versionOf: async () => (versions.length > 1 ? versions.shift() : versions[0]), isOlder,
    wait: async (ms) => { clock += ms }, now: () => clock,
  })
  return { u, asked, standing, clock: () => clock }
}

test('a house says whether it can bring itself up to date; one that can not be asked can not', async () => {
  assert.equal(await world().u.can(origin), true)
  assert.equal(await world({ standing: { version: '0.12.0', upgrades: false, upgrade: null } }).u.can(origin), false)
  // one that tells it only to someone signed in: its own password opens it, and then it says
  const closed = world({ signedIn: false })
  assert.equal(await closed.u.can(origin), 'login')
  assert.equal(await closed.u.signIn(origin, 'wrong'), false)
  assert.equal(await closed.u.signIn(origin, 'right'), true)
  assert.equal(await closed.u.can(origin), true)
  // a house the app set up lets it in by its key
  const w = world({ signedIn: false, key: 'right' })
  assert.equal(await w.u.can(origin), true)
  assert.deepEqual(w.asked, ['enter right', 'standing'])
})

test('the update is asked of the house itself, and what stands in the way is said in plain words', async () => {
  const w = world()
  await w.u.start(origin, '0.14.0')
  assert.deepEqual(w.asked, ['upgrade 0.14.0'])
  await assert.rejects(world({ refuses: 'An upgrade is running there already.' }).u.start(origin, '0.14.0'), /running there already/)
  await assert.rejects(world({ signedIn: false }).u.start(origin, '0.14.0'), /Sign in to your house first/)
  await assert.rejects(world({ signedIn: false, key: 'wrong' }).u.start(origin, '0.14.0'), /Sign in to your house first/)
})

test('the app waits until the house has the version: silence while it starts anew is no failure', async () => {
  const w = world({ versions: ['0.12.0', undefined, undefined, '0.14.0'] }), steps: string[] = []
  assert.equal(await w.u.follow(origin, '0.14.0', (step) => { if (steps.at(-1) !== step) steps.push(step) }), null)
  // what can be seen of it from outside, in its order
  assert.deepEqual(steps, ['install', 'restart', 'open'])
  assert.equal(w.clock(), 4 * EVERY_MS)
  // one that failed says why, and one that never ends is given up
  const failed = world({ versions: ['0.12.0'], standing: { version: '0.12.0', upgrades: true, upgrade: { to: '0.14.0', state: 'failed', error: 'GitHub could not be reached from that computer.' } } })
  assert.equal(await failed.u.follow(origin, '0.14.0'), 'GitHub could not be reached from that computer.')
  const never = world({ versions: ['0.12.0'], standing: { version: '0.12.0', upgrades: true, upgrade: { to: '0.14.0', state: 'running' } } })
  assert.equal(await never.u.follow(origin, '0.14.0'), 'The update did not come to an end.')
  assert.ok(never.clock() >= AT_MOST_MS)
})

test('what the house says of its version is read from /api/machine, and an upgrade is one request to it', async () => {
  const seen: [string, string, string | null][] = []
  const fetch = async (url: string, init?: RequestInit) => {
    seen.push([init?.method ?? 'GET', url.slice(origin.length), typeof init?.body === 'string' ? init.body : null])
    if (url.endsWith('/api/machine')) return Response.json({ model: 'Raspberry Pi 5', version: '0.12.0', upgrades: true, upgrade: { to: '0.14.0', state: 'failed', at: 1, error: 'no room' } })
    return Response.json({ ok: false, error: 'It runs 0.14.0 already.' }, { status: 409 })
  }
  const o = new Observatory(origin, fetch)
  assert.deepEqual(await o.standing(), { version: '0.12.0', upgrades: true, upgrade: { to: '0.14.0', state: 'failed', error: 'no room' } })
  await assert.rejects(o.upgrade('0.14.0'), /It runs 0\.14\.0 already\./)
  assert.deepEqual(seen, [['GET', '/api/machine', null], ['POST', '/api/environments/here/upgrade', '{"version":"0.14.0"}']])
  // an older house knows nothing of it
  assert.deepEqual(await new Observatory(origin, async () => Response.json({ model: 'Raspberry Pi 5' })).standing(), { version: null, upgrades: false, upgrade: null })
})
