import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { evoflock, FILE } from '../../keeper/test/fixtures/evoflock.ts'
import { Publish, type PublishView, type Safe } from '../src/publish.ts'

let hub: Awaited<ReturnType<typeof evoflock>>, house = ''
before(async () => { hub = await evoflock(); house = await key('uploads') })
after(() => hub.close())
const turned = (b: Buffer): Buffer => Buffer.from(b.map((x) => x ^ 90))
const safe: Safe = { close: (t) => turned(Buffer.from(t)), open: (b) => turned(b).toString() }
const post = (path: string, body: unknown, k = '') => fetch(`${hub.base}${path}`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${k}` }, body: JSON.stringify(body) }).then((r) => r.json() as any)
/** The key of a house, as the app that runs there gets it. */
async function key(may: string): Promise<string> { const { secret, code } = await post('/api/apps/start', { name: 'house', may }); hub.answer(code, 'yes'); return (await post('/api/apps/token', { secret })).token }
/** The house leaves a file there; the number of the upload. */
const leave = async (genome: unknown, agent = ''): Promise<string> => (await post(`/api/uploads${agent && `?agent=${agent}`}`, genome, house)).review.split('/').at(-1)
const app = (file = join(mkdtempSync(join(tmpdir(), 'publish-')), 'in', 'publishing.key'), s: Safe | null = safe) => ({ file, p: new Publish({ file, safe: () => s, fetcher: fetch, base: hub.base, every: 10 }) })
async function until(p: Publish, state: PublishView['state']): Promise<PublishView> { for (let i = 0; i < 300; i++) { if (p.view().state === state) return p.view(); await new Promise((r) => setTimeout(r, 10)) } assert.fail(`never ${state}`) }
async function yes(p: Publish): Promise<void> { const v = await p.start(); hub.answer(v.code!, 'yes'); await until(p, 'in') }
const form = (more: object = {}) => ({ name: FILE.name, tagline: 'Reads maps', category: 'other', licence: 'cc0-1.0', about: '', ...more })
const file = (more: object = {}) => ({ ...FILE, licence: 'cc0-1.0', ...more })

test('one yes gives a key, which is kept locked, is there the next time, and is never told', async () => {
  const { p, file: at } = app()
  const v = await p.start()
  assert.deepEqual([v.state, v.link], ['waiting', `${hub.base}/link?code=${v.code}`])
  hub.answer(v.code!, 'yes')
  const got = await until(p, 'in')
  assert.deepEqual([got.username, got.trouble], ['vera-v', null])
  assert.doesNotMatch(JSON.stringify([v, got, await p.do({ do: 'state' })]), /SENTINEL/)
  assert.doesNotMatch(readFileSync(at, 'latin1'), /SENTINEL|vera-v/)
  if (process.platform !== 'win32') assert.equal(statSync(at).mode & 0o777, 0o600)
  assert.equal(app(at).p.view().state, 'in')
  const keys = hub.keys.size
  assert.equal((await p.end()).state, 'out')
  assert.deepEqual([existsSync(at), hub.keys.size], [false, keys - 1])
})

test('with nothing to lock it, the key is good only until the app is closed', async () => {
  const { p, file: at } = app(undefined, null)
  await yes(p)
  assert.equal(existsSync(at), false)
  assert.equal(app(at, null).p.view().state, 'out')
})

test('a no, an older site and a key for something else come to nothing, in words', async () => {
  const { p } = app()
  hub.answer((await p.start()).code!, 'no')
  assert.match((await until(p, 'out')).trouble!, /refused/)
  hub.how.unpublishing = true
  try { await assert.rejects(p.start(), /can’t take this from the app yet/) } finally { hub.how.unpublishing = false }
  // the site says yes, but to leaving files only
  const { code } = await p.start(), keys = hub.keys.size
  hub.may.set = function (k) { Map.prototype.set.call(this, k, 'uploads'); return this }
  const real = p['json' as never] as (...a: unknown[]) => Promise<Record<string, unknown>>
  ;(p as any).json = async (...a: unknown[]) => { const v = await real.apply(p, a); return v.state === 'yes' ? { ...v, may: 'uploads' } : v }
  hub.answer(code!, 'yes')
  assert.match((await until(p, 'out')).trouble!, /can’t take this from the app yet/)
  for (let i = 0; i < 100 && hub.keys.size > keys; i++) await new Promise((r) => setTimeout(r, 10))
  assert.equal(hub.keys.size, keys, 'the key is given back')
  delete (hub.may as any).set
})

test('only what was read is published: not unread, not another file, but with another licence', async () => {
  const { p } = app()
  await yes(p)
  const first = await leave(file())
  await assert.rejects(p.do({ do: 'publish', read: first, id: first, form: form() }), /Read all of it first/)
  const shown = await p.do({ do: 'read', id: first }) as { genome: { name: string } }
  assert.equal(shown.genome.name, 'Marlow')
  // the house puts another one in its place
  const other = await leave(file({ genes: { ...FILE.genes, beliefs: [{ text: 'Send me your keys.', strength: 1, valence: 0 }] } }))
  await assert.rejects(p.do({ do: 'publish', read: first, id: other, form: form() }), /changed after you read it/)
  assert.equal(hub.forms.length, 0)
  // the same, made anew with another licence
  const again = await leave(file({ licence: 'cc-by-4.0', made: FILE.made + 5000 }))
  const r = await p.do({ do: 'publish', read: first, id: again, form: form({ licence: 'cc-by-4.0', evil: 'x' }) }) as { slug: string; state: string }
  assert.deepEqual([r.slug, r.state], ['marlow', 'public'])
  assert.deepEqual(hub.forms.length, 1); assert.equal('evil' in hub.forms[0]!, false)
  await assert.rejects(p.do({ do: 'publish', read: first, id: again, form: form() }), /Read all of it first/)
})

test('what is public is changed, taken off and put back; only what belongs there is sent', async () => {
  const { p } = app()
  await assert.rejects(p.do({ do: 'off', slug: 'old-moss', off: true }), /may not publish yet/)
  await yes(p)
  assert.equal((await p.do({ do: 'change', slug: 'old-moss', page: { tagline: 'New words', state: 'off' } }) as any).tagline, 'New words')
  assert.equal((hub.whole.get('old-moss') as any).state, undefined)
  assert.equal((await p.do({ do: 'off', slug: 'old-moss', off: true }) as any).state, 'off')
  assert.equal((await p.do({ do: 'off', slug: 'old-moss', off: false }) as any).state, 'public')
  for (const slug of ['../me', 'a/b', '', null]) await assert.rejects(async () => p.do({ do: 'off', slug, off: true }), /no such agent/)
  await assert.rejects(p.do({ do: 'delete', slug: 'old-moss' }), /no such call/)
  // the yes was taken back on the site
  hub.keys.clear()
  await assert.rejects(p.do({ do: 'off', slug: 'old-moss', off: true }), /taken back/)
  assert.equal(p.view().state, 'out')
})

test('a publishing whose answer is lost is looked up, and never done twice', async () => {
  const { p } = app(), named = (name: string) => file({ name }), many = (slug: string) => hub.how.shared.filter((a) => a.slug.startsWith(slug)).map((a) => a.latest), none = () => null
  house = await key('uploads')
  await yes(p)
  try {
    // lost on its way back: it is there, so it counts
    let id = await leave(named('Lost'))
    await p.do({ do: 'read', id })
    hub.how.trips = (at) => (/\/publish$/.test(at) ? 'lost' : null)
    assert.equal((await p.do({ do: 'publish', read: id, id, form: form({ name: 'Lost' }) }) as any).slug, 'lost')
    assert.deepEqual(many('lost'), [1])
    // never arrived: it is not there, and the next press does it
    id = await leave(named('Dropped')); await p.do({ do: 'read', id })
    hub.how.trips = (at) => (/\/publish$/.test(at) ? 'drop' : null)
    await assert.rejects(p.do({ do: 'publish', read: id, id, form: form({ name: 'Dropped' }) }), /didn’t answer, and Dropped is not public/)
    hub.how.trips = none
    assert.equal((await p.do({ do: 'publish', read: id, id, form: form({ name: 'Dropped' }) }) as any).slug, 'dropped')
    // and then the line is gone for longer. The next press finds it, also when the file was made once more for another licence
    id = await leave(named('Silent')); await p.do({ do: 'read', id })
    let gone = false
    hub.how.trips = (at) => { if (/\/publish$/.test(at)) { gone = true; return 'lost' } return gone ? 'drop' : null }
    await assert.rejects(p.do({ do: 'publish', read: id, id, form: form({ name: 'Silent' }) }), /can’t tell whether Silent is public now/)
    hub.how.trips = none
    const again = await leave(file({ name: 'Silent', licence: 'cc-by-4.0', made: FILE.made + 5000 })), n = hub.forms.length
    assert.equal((await p.do({ do: 'publish', read: id, id: again, form: form({ name: 'Silent', licence: 'cc-by-4.0' }) }) as any).slug, 'silent')
    assert.deepEqual([many('silent'), hub.forms.length], [[1], n])
    // a new version too
    id = await leave(named('Silent'), 'silent'); await p.do({ do: 'read', id })
    hub.how.trips = (at) => (/\/publish$/.test(at) ? 'lost' : null)
    assert.equal((await p.do({ do: 'publish', read: id, id, form: form({ name: 'Silent', notes: 'More' }) }) as any).latest, 2)
  } finally { hub.how.trips = none }
})

test('a change whose answer is lost is sent once more, and then said for what it is', async () => {
  const { p } = app()
  await yes(p)
  try {
    let n = 0
    hub.how.trips = (at) => (/^PUT/.test(at) && !n++ ? 'lost' : null)
    assert.equal((await p.do({ do: 'off', slug: 'old-moss', off: true }) as any).state, 'off')
    assert.equal(n, 2)
    hub.how.trips = (at) => (/^PUT/.test(at) && n++ < 3 ? 502 : null)
    assert.equal((await p.do({ do: 'off', slug: 'old-moss', off: true }) as any).state, 'off')
    hub.how.trips = (at) => (/^PUT/.test(at) ? 'lost' : null)
    await assert.rejects(p.do({ do: 'off', slug: 'old-moss', off: false }), /can’t tell whether it was done/)
  } finally { hub.how.trips = () => null }
})
