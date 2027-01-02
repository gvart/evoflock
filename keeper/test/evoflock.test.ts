// An account on evoflock.com, and agents from and for there: over the real addresses of the pages, with a stand-in for the site.
import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { refFrom, SITE } from '../src/evoflock.ts'
import { demo, DEMO_PASSWORD, type Demo } from './fixtures/demo.ts'
import { evoflock, FILE } from './fixtures/evoflock.ts'

let hub: Awaited<ReturnType<typeof evoflock>>, house: Demo, cookie = ''
before(async () => {
  hub = await evoflock()
  house = await demo({ evoflock: { base: hub.base, every: 20 } })
  cookie = (await fetch(`${house.base}/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: DEMO_PASSWORD }) })).headers.get('set-cookie')!.split(';')[0]!
})
after(async () => { await house.close(); await hub.close() })
const api = async (method: string, path: string, body?: unknown, more: Record<string, string> = { origin: house.base }) => {
  const r = await fetch(`${house.base}/api${path}`, { method, headers: { cookie, ...more, ...(body === undefined ? {} : { 'content-type': 'application/json' }) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) })
  return { status: r.status, ...(await r.json() as any) }
}
const until = async (state: string) => { for (let i = 0; i < 300; i++) { const v = await api('GET', '/evoflock'); if (v.state === state) return v; await new Promise((r) => setTimeout(r, 15)) } assert.fail(`never ${state}`) }
const signIn = async () => { const w = await api('POST', '/evoflock/login', {}); hub.answer(w.code, 'yes'); return until('in') }
const files = (dir: string): string[] => readdirSync(dir, { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).map((f) => join(f.parentPath, f.name))

test('the link of an agent is taken as somebody has it, and nothing else is', () => {
  const v = { maker: 'ada-l', agent: 'marlow', version: null }
  for (const s of ['https://evoflock.com/@ada-l/marlow', ' evoflock.com/@Ada-L/marlow/ ', 'https://www.evoflock.com/@ada-l/marlow?said=published#x', 'evoflock://agents/@ada-l/marlow', '@ada-l/marlow']) assert.deepEqual(refFrom(s), v, s)
  for (const s of ['https://evoflock.com/@ada-l/marlow/v/3', 'evoflock://agents/@ada-l/marlow/v/3', 'https://evoflock.com/@ada-l/marlow/v/3/file']) assert.deepEqual(refFrom(s), { ...v, version: 3 }, s)
  for (const s of ['', null, 'marlow', 'https://evoflock.com/agents', 'https://evil.example/@ada-l/marlow', 'https://evoflock.com.evil.example/@ada-l/marlow', 'https://evoflock.com@evil.example/@ada-l/marlow', 'evoflock://settings/@a/b', '@ada-l/../x', '@ada-l/marlow/v/0', '@-a/b', `@a/${'b'.repeat(600)}`]) assert.throws(() => refFrom(s), /not the link of an agent/, String(s))
  assert.equal(SITE, 'https://evoflock.com')
})

test('signing in: a code to say yes to, and then the key, which is kept locked and never shown', async () => {
  assert.equal((await fetch(`${house.base}/api/evoflock`)).status, 401)
  assert.equal((await api('POST', '/evoflock/login', {}, {})).status, 403)
  assert.equal((await api('GET', '/evoflock')).state, 'out')
  const w = await api('POST', '/evoflock/login', { fresh: true })
  assert.equal(w.state, 'waiting')
  assert.equal(w.link, `${hub.base}/link?code=${w.code}&new=1`, 'the address is made here, not taken from the answer')
  assert.match(hub.names.at(-1)!, /^Evoflock/)
  hub.answer(w.code, 'yes')
  const v = await until('in')
  assert.deepEqual([v.username, v.page, v.code, v.trouble], ['vera-v', `${hub.base}/@vera-v`, null, null])
  assert.doesNotMatch(JSON.stringify([w, v]), /SENTINEL/)
  assert.deepEqual(files(house.keeperData).filter((f) => readFileSync(f).includes('SENTINEL')), [])
  assert.equal(statSync(join(house.keeperData, 'evoflock', 'account.json')).mode & 0o777, 0o600)
  assert.deepEqual((await api('GET', '/evoflock/mine')).agents, [{ name: 'Old Moss', slug: 'old-moss', latest: 2, downloads: 14, stars: { stars: 4.5, from: 2 }, page: `${hub.base}/@vera-v/old-moss`, state: 'public', tagline: '', category: 'other', licence: 'cc0-1.0', likes: 0, week: 0, month: null, updated: 0 }])
  // and one of them, with all of its page; the key of the house can't change it
  const one = (await api('GET', '/evoflock/one?of=old-moss')).agent
  assert.deepEqual([one.name, one.state, one.versions.map((x: { number: number }) => x.number)], ['Old Moss', 'public', [2]])
  assert.equal((await api('GET', '/evoflock/one?of=nobody')).status, 409)
  assert.equal((await api('GET', '/evoflock/one?of=..%2Fme')).status, 404)
})

test('signing out ends the key on the site too; one that was ended there is said in words', async () => {
  assert.equal(hub.keys.size, 1)
  assert.equal((await api('DELETE', '/evoflock')).state, 'out')
  assert.equal(hub.keys.size, 0)
  await signIn()
  hub.keys.clear()
  const r = await api('GET', '/evoflock/mine')
  assert.equal(r.status, 409, 'a 401 would sign the page out of the house'); assert.match(r.error, /was disconnected on/)
  const v = await api('GET', '/evoflock')
  assert.equal(v.state, 'out'); assert.match(v.trouble, /disconnected/)
})

test('a no, a sign-in that was called off, and a site that is away', async () => {
  let w = await api('POST', '/evoflock/login', {})
  hub.answer(w.code, 'no')
  assert.match((await until('out')).trouble, /You said no/)
  w = await api('POST', '/evoflock/login', {})
  assert.equal((await api('DELETE', '/evoflock/login')).state, 'out')
  hub.answer(w.code, 'yes')
  await new Promise((r) => setTimeout(r, 150))
  assert.equal((await api('GET', '/evoflock')).state, 'out')
  w = await api('POST', '/evoflock/login', {})
  hub.how.away = true
  await new Promise((r) => setTimeout(r, 100))
  assert.equal((await api('POST', '/evoflock/login', {})).status, 502)
  assert.equal((await api('GET', '/evoflock/agent?at=@ada-l/marlow')).status, 502)
  hub.how.away = false
  assert.equal((await signIn()).username, 'vera-v')
})

test('an agent is looked at, then brought in once, and it is known where it came from', async () => {
  const { agent } = await api('GET', `/evoflock/agent?at=${encodeURIComponent(`${hub.base}/@ada-l/marlow`)}`)
  assert.deepEqual([agent.name, agent.maker, agent.version, agent.latest, agent.stars, agent.licence, agent.notes], ['Marlow', 'ada-l', 2, 2, { stars: 4.5, from: 12 }, 'cc-by-4.0', 'Knows the sea too'])
  assert.deepEqual(agent.story, { about: 'Ask it before you book.\n\nWeak at timetables.', example: { job: 'Three days in Lisbon', answer: 'Day 1: the tram.\nDay 2: the river.', model: 'Qwen3.5 4B', changed: Date.UTC(2026, 11, 20, 12) } })
  assert.deepEqual((await api('GET', '/genomes')).genomes, [], 'looking brings nothing in')
  assert.equal((await api('GET', '/evoflock/agent?at=@ada-l/marlow/v/1')).agent.version, 1)
  assert.equal((await api('GET', '/evoflock/agent?at=@ada-l/marlow/v/9')).status, 404)
  assert.equal((await api('GET', '/evoflock/agent?at=@ada-l/nobody')).status, 404)
  const r = await api('POST', '/evoflock/bring', { at: '@ada-l/marlow' })
  assert.equal(r.status, 200, r.error)
  assert.deepEqual(r.genome.from, { maker: 'ada-l', agent: 'marlow', version: 2 })
  const again = await api('POST', '/evoflock/bring', { at: '@ada-l/marlow' })
  assert.deepEqual([again.again, again.genome.id], [true, r.genome.id])
  assert.equal((await api('GET', '/genomes')).genomes.length, 1)
  assert.deepEqual((await api('GET', `/genomes/${r.genome.id}`)).genome.genes.beliefs, FILE.genes.beliefs)
  assert.equal((await api('POST', '/evoflock/bring', { at: '@ada-l/marlow/v/1' })).genome.from.version, 1)
})

test('a file that is not what the site says it is, is not taken', async () => {
  for (const g of (await api('GET', '/genomes')).genomes) await api('DELETE', `/genomes/${g.id}`)
  hub.how.broken = true
  const r = await api('POST', '/evoflock/bring', { at: '@ada-l/marlow' })
  hub.how.broken = false
  assert.equal(r.status, 502); assert.match(r.error, /did not arrive as it should/)
  assert.deepEqual((await api('GET', '/genomes')).genomes, [])
})

test('sharing: the file goes to the site as it is, and the answer is the page to read it on; memories never go', async () => {
  const g = await (await fetch(`${house.base}/api/c/1/genome?name=Alba&with=nature,beliefs`, { headers: { cookie } })).json()
  const r = await api('POST', '/evoflock/share', g)
  assert.equal(r.status, 200, r.error); assert.equal(r.review, `${hub.base}/new/draft1`)
  assert.deepEqual(hub.uploads[0], { genome: g, agent: null })
  assert.equal((await api('POST', '/evoflock/share?agent=old-moss', g)).review, `${hub.base}/new/draft2`)
  // as the next version of an agent there, it names the file of the one before it, and is signed again with that
  const next = hub.uploads[1]!.genome
  assert.equal(next.prev, createHash('sha256').update('old moss 2').digest('hex')); assert.notEqual(next.signed.sig, g.signed.sig); assert.equal(next.signed.key, g.signed.key)
  assert.deepEqual({ ...next, prev: undefined, signed: undefined }, { ...g, prev: undefined, signed: undefined })
  assert.equal((await api('POST', '/genomes', next)).status, 200, 'and it is still a file that can be read')
  assert.equal(hub.uploads[1]!.agent, 'old-moss')
  const m = await (await fetch(`${house.base}/api/c/1/genome?name=Alba&with=nature,memories`, { headers: { cookie } })).json()
  assert.match((await api('POST', '/evoflock/share', m)).error, /never shared/)
  assert.equal((await api('POST', '/evoflock/share', { x: 1 })).status, 400)
  const story = { about: 'For trips.\r\n\r\n\r\nAsk early.', example: { job: 'Plan  it', answer: 'Day 1', model: '', changed: 5 } }
  assert.equal((await api('POST', '/evoflock/share', { genome: g, story, notes: 'More' })).status, 200)
  assert.deepEqual(hub.uploads[2], { genome: g, agent: null, story: { about: 'For trips.\n\nAsk early.', example: { job: 'Plan it', answer: 'Day 1', model: '' } }, notes: 'More' })
  assert.match((await api('POST', '/evoflock/share', { genome: g, story: { about: 'x'.repeat(601) } })).error, /up to 600 letters/)
  assert.match((await api('POST', '/evoflock/share', { genome: g, story: { example: { job: 'x' } } })).error, /needs the job and what it answered/)
  assert.match((await api('POST', '/evoflock/share', { genome: m, story })).error, /never shared/)
  await api('DELETE', '/evoflock')
  assert.equal((await api('POST', '/evoflock/share', g)).status, 409)
  assert.equal(hub.uploads.length, 3)
})

test('the site hears the key of this house once per sign-in, with a proof; a house removed there shares nothing', async () => {
  const g = await (await fetch(`${house.base}/api/c/1/genome?name=Alba&with=nature,beliefs`, { headers: { cookie } })).json() as any
  await api('DELETE', '/evoflock')
  hub.houses.length = 0; hub.how.old = true
  await signIn()
  assert.equal((await api('POST', '/evoflock/share', g)).status, 200, 'a site that knows no houses yet takes files as before')
  assert.deepEqual(hub.houses, [])
  hub.how.old = false
  const before = hub.uploads.length
  assert.equal((await api('POST', '/evoflock/share', g)).status, 200)
  assert.equal(hub.houses.length, 1, 'told before the first file goes there')
  assert.equal(hub.houses[0], g.signed.key, 'the key its files are signed with')
  await api('POST', '/evoflock/share', g)
  assert.equal(hub.houses.length, 1, 'and not again')
  await api('DELETE', '/evoflock'); await signIn()
  for (let i = 0; i < 100 && hub.houses.length < 2; i++) await new Promise((r) => setTimeout(r, 15))
  assert.deepEqual(hub.houses[1], hub.houses[0], 'a new sign-in tells it at once, the same key')
  await api('DELETE', '/evoflock'); hub.how.removed = true; await signIn()
  const r = await api('POST', '/evoflock/share', g)
  assert.match(r.error, /removed from your account/); assert.equal(hub.uploads.length, before + 2)
  hub.how.removed = false
})

test('looking through the shared agents, and hearing of a newer version of one that was taken', async () => {
  const r = await api('GET', '/evoflock/agents?sort=rating&q=%20maps%20&page=0')
  assert.deepEqual(r.agents.map((a: any) => [a.agent, a.stars?.stars, a.downloads]), [['marlow', 4.5, 31]]); assert.deepEqual([r.total, r.more, r.page], [1, false, 1])
  assert.equal(hub.how.asked.at(-1), '?page=1&sort=rating&q=maps')
  hub.how.official = ['oslo']
  assert.deepEqual((await api('GET', '/evoflock/agents?official=1')).agents.map((a: any) => [a.agent, a.official]), [['oslo', true]])
  assert.deepEqual((await api('GET', '/evoflock/agents')).agents.map((a: any) => a.official), [false, true])
  assert.deepEqual((await api('GET', '/evoflock/agents?sort=__proto__')).agents.map((a: any) => a.agent), ['marlow', 'oslo'], 'a name that is no name is left out')
  hub.how.asked.length = 0
  assert.deepEqual((await api('GET', '/evoflock/newer')).agents, []); assert.deepEqual(hub.how.asked, [], 'with nothing from there, the site is not asked')
  await api('POST', '/evoflock/bring', { at: '@ada-l/marlow/v/1' })
  assert.deepEqual((await api('GET', '/evoflock/newer')).agents, [{ maker: 'ada-l', agent: 'marlow', latest: 2 }]); assert.deepEqual(hub.how.asked, ['@ada-l/marlow'])
  await api('POST', '/evoflock/bring', { at: '@ada-l/marlow' })
  assert.deepEqual((await api('GET', '/evoflock/newer')).agents, [], 'the newest that is here counts')
})

test('a name that somebody else has now: their version is no update of what was taken before', async () => {
  const [ada, stranger] = ['a'.repeat(24), 'b'.repeat(24)], newer = async () => (await api('GET', '/evoflock/newer')).agents, clear = async () => { for (const g of (await api('GET', '/genomes')).genomes) await api('DELETE', `/genomes/${g.id}`) }, whose = async () => (await api('GET', '/genomes')).genomes.map((g: any) => [g.from.version, g.from.account])
  await clear()
  try {
    // taken before the site said whose it is: the first answer that says it is written down
    await api('POST', '/evoflock/bring', { at: '@ada-l/marlow/v/1' }); assert.deepEqual(await whose(), [[1, undefined]])
    hub.how.account = ada; assert.deepEqual(await newer(), [{ maker: 'ada-l', agent: 'marlow', account: ada, latest: 2 }]); assert.deepEqual(await whose(), [[1, ada]])
    hub.how.account = stranger; assert.deepEqual(await newer(), []); assert.deepEqual(await whose(), [[1, ada]], 'and it stays')
    hub.how.account = null; assert.deepEqual(await newer(), [], 'an answer that does not say whose it is is no update either')
    // somebody can still take the stranger's for what it is: another agent, beside the first
    hub.how.account = stranger; assert.equal((await api('GET', '/evoflock/agent?at=@ada-l/marlow')).agent.account, stranger)
    const r = await api('POST', '/evoflock/bring', { at: '@ada-l/marlow/v/1' }); assert.deepEqual([r.again, r.genome.from.account], [undefined, stranger])
    assert.deepEqual(await newer(), [{ maker: 'ada-l', agent: 'marlow', account: stranger, latest: 2 }])
    hub.how.account = ada; assert.deepEqual((await newer()).map((a: any) => a.account), [ada]); assert.deepEqual((await whose()).map((x: any) => x[1]).sort(), [ada, stranger])
  } finally { hub.how.account = null; await clear() }
})

test('an agent of somebody else brings its files, each checked; a newer version says what changed; and it is saved as one file', async () => {
  hub.how.away = false
  hub.filmer(1, [['a.mjs', 'one'], ['b.mjs', 'two'], ['c.mjs', 'three']])
  const got = await api('POST', '/evoflock/bring', { at: '@mara/filmer' }), g = got.genome
  assert.equal(got.status, 200, got.error)
  const l = await api('GET', `/genomes/${g.id}/files`)
  assert.deepEqual([l.stranger, l.files.map((f: any) => f.never), l.before], ['@mara/filmer', [undefined, undefined, undefined], undefined])
  hub.filmer(2, [['a.mjs', 'one'], ['b.mjs', 'two, changed'], ['d.mjs', 'four']])
  const two = (await api('POST', '/evoflock/bring', { at: '@mara/filmer' })).genome, m = await api('GET', `/genomes/${two.id}/files`)
  assert.deepEqual([m.before.version, m.before.files.map((f: any) => f.path)], [1, ['a.mjs', 'b.mjs', 'c.mjs']])
  assert.notEqual(m.mark, l.mark, 'a yes to the one before is none to this one')
  // one that the site does not send any more stays out, and one that arrives changed stops all of it
  hub.filmer(3, [['e.mjs', 'five']]); hub.pieces.clear()
  const three = (await api('POST', '/evoflock/bring', { at: '@mara/filmer' })).genome
  assert.equal((await api('GET', `/genomes/${three.id}/files`)).files[0].never, 'gone')
  hub.filmer(4, [['f.mjs', 'six and more']]); hub.how.broken = true
  assert.match((await api('POST', '/evoflock/bring', { at: '@mara/filmer' })).error, /did not arrive as it should/)
  hub.how.broken = false
  // one file with all in it, and back
  const whole = await (await fetch(`${house.base}/api/genomes/${g.id}/file`, { headers: { cookie } })).json() as any
  assert.equal(Object.keys(whole.pieces).length, 3)
  for (const x of (await api('GET', '/genomes')).genomes) await api('DELETE', `/genomes/${x.id}`)
  const back = (await api('POST', '/genomes', { ...whole, pieces: { ...whole.pieces, [createHash('sha256').update('two').digest('hex')]: Buffer.from('owt').toString('base64') } })).genome
  const seen = await api('GET', `/genomes/${back.id}/files`)
  assert.deepEqual([seen.stranger, seen.files.map((f: any) => f.never)], ['somebody else', [undefined, 'gone', undefined]])
})

test('one file that gets lost on the way is asked for again, and a site that is asked too often says so', async () => {
  const body = Array.from({ length: 12 }, (_, i): [string, string] => [`tools/${i}.txt`, `file ${i}`])
  hub.filmer(7, body)
  try {
    const failed = new Set<string>()
    hub.how.trips = (at) => { if (!/\/files\/(3|8)\b/.test(at) || failed.has(at)) return null; failed.add(at); return at.includes('/3') ? 'drop' : 500 }
    const r = await api('POST', '/evoflock/bring', { at: '@mara/filmer' })
    assert.deepEqual([r.status, r.genome?.files ?? r.error, failed.size], [200, 12, 2])
    hub.how.trips = (at) => (/\/v\/\d+\/file$/.test(at) ? 429 : null)
    const no = await api('POST', '/evoflock/bring', { at: '@bo/oslo' })
    assert.equal(no.status, 409); assert.match(no.error, /asked very often in one minute\. Wait a minute/)
  } finally { hub.how.trips = () => null }
})

test('an agent in a form that came after this app asks for an update, in words', async () => {
  hub.how.form = 2
  try {
    const r = await api('POST', '/evoflock/bring', { at: '@bo/oslo' })
    assert.equal(r.status, 409); assert.match(r.error, /needs a newer version of Evoflock\. Update the app/)
  } finally { hub.how.form = 1 }
})
