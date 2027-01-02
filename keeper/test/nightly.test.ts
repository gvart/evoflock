// The home saved every night: how the storage is spoken to, what is sent and what stays there, and a home that comes back from it.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { demo, DEMO_PASSWORD, type Demo } from './fixtures/demo.ts'
import { checkPlace, makeNightly, nightlyTrouble, readNightly, type NightlyState, type NightlyView, type Copy } from '../src/nightly.ts'
import { cut, daysIn, keysOf, newOwner, openStore, readBack, saveDay, stays, Taken, tidy, type Keys } from '../src/nightly-store.ts'
import { s3, signature, sha, StoreTrouble, type Bucket, type Store } from '../src/s3.ts'
import { addressHere, codeOf, fromCode, keepFor } from '../src/s3-serve.ts'
import type { Head } from '../src/house-file.ts'
import { placesHere } from '../src/moving.ts'

const SECRET = 'a password for the copies', DAY = 86_400_000
const tmp = () => mkdtempSync(join(tmpdir(), 'nightly-'))
/** A store in memory, which counts what it is asked. */
function memory(): Store & { all: Map<string, Buffer>; puts: string[] } {
  const all = new Map<string, Buffer>(), puts: string[] = []
  return { all, puts, async put(n, d) { puts.push(n); all.set(n, Buffer.from(d)) }, async get(n) { return all.get(n) ?? null }, async remove(n) { all.delete(n) }, async list(p) { return [...all].filter(([n]) => n.startsWith(p)).map(([name, d]) => ({ name, size: d.length })) } }
}
async function* from(b: Buffer, step = 65_536) { for (let i = 0; i < b.length; i += step) yield b.subarray(i, i + step) }
const all = async (g: AsyncIterable<Buffer>) => { const out: Buffer[] = []; for await (const b of g) out.push(b); return out }
const tree: Head = { kind: 'tree', of: 'home', creature: 2 } as Head
async function save(store: Store, k: Keys, at: number, parts: Buffer[], mine = 'me') {
  const w = await saveDay(store, k, { at, version: '1.0.0', creatures: [], gone: 0 }, { mine })
  for (const p of parts) await w.part(tree, from(p))
  await w.end()
  return w.saved()
}
async function opened(store: Store, password = SECRET) { await store.put('owner', Buffer.from('me')); return (await openStore(store, password, true))! }

// ---- speaking S3
test('a request is signed as Amazon shows it', () => {
  // the example "GET Object" and "GET Bucket (List Objects)" of the documentation of Signature Version 4
  const key = { region: 'us-east-1', secret: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY' }, hash = sha('')
  const headers = { host: 'examplebucket.s3.amazonaws.com', 'x-amz-content-sha256': hash, 'x-amz-date': '20130524T000000Z' }
  assert.equal(signature({ method: 'GET', path: '/test.txt', query: '', headers: { ...headers, range: 'bytes=0-9' }, hash, ...key }), 'f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41')
  assert.equal(signature({ method: 'GET', path: '/', query: 'max-keys=2&prefix=J', headers, hash, ...key }), '34b48302e7b5fa45bde8084f4b7868a86f0a534bc59db6670ed5711ef69dc6f7')
})

const served: Server[] = []
test.after(() => { for (const s of served) { s.close(); s.closeAllConnections() } })
async function serve(fn: Parameters<typeof createServer>[1]): Promise<string> { const s = createServer(fn!); served.push(s); await new Promise<void>((r) => { s.listen(0, '127.0.0.1', r) }); return `http://127.0.0.1:${(s.address() as AddressInfo).port}` }
async function keeper(o: { spare?: number; now?: () => number } = {}) {
  const dir = join(tmp(), 'kept'), keep = keepFor(dir, o.now ?? Date.now, { spare: o.spare ?? 0 })
  const base = await serve((req, res) => { const u = new URL(req.url!, 'http://x'); void keep.route(req, res, decodeURIComponent(u.pathname), u.searchParams).then((d) => { if (!d) res.writeHead(404).end() }) })
  return { dir, keep, base, place: fromCode(keep.code(`${base}/keep`))! }
}
const trouble = (re: RegExp, passing = false) => (e: unknown) => e instanceof StoreTrouble && re.test(e.message) && e.passing === passing

test('a home keeps the copies of another one, for whoever has its code and for nobody else', async () => {
  const k = await keeper(), store = s3(k.place, { waitMs: 1 }), data = randomBytes(70_000)
  assert.deepEqual(await store.list('days/'), [])
  assert.equal(await store.get('pieces/ab/abcd'), null)
  await store.put('pieces/ab/abcd', data); await store.put('days/1-ab', Buffer.alloc(0))
  assert.equal((await store.get('pieces/ab/abcd'))!.equals(data), true)
  assert.deepEqual(await store.list('pieces/'), [{ name: 'pieces/ab/abcd', size: 70_000 }])
  assert.equal(k.keep.view()!.size, 70_000)
  await store.remove('pieces/ab/abcd'); await store.remove('pieces/ab/abcd')
  assert.equal(await store.get('pieces/ab/abcd'), null)
  assert.equal(statSync(join(k.dir, 'keys.json')).mode & 0o777, 0o600)

  await assert.rejects(s3({ ...k.place, secret: 'x' }).list(''), trouble(/no longer keeps copies for this one/))
  await assert.rejects(s3({ ...k.place, key: 'home-other' }).list(''), trouble(/no longer keeps copies for this one/))
  await assert.rejects(s3(k.place, { now: () => Date.now() - 3_600_000 }).list(''), trouble(/clocks of the two homes/))
  assert.equal((await fetch(`${k.base}/keep/copies/keys.json`)).status, 403)
  // no name leads out of its folder
  for (const n of ['../keys.json', 'days/../../keys.json', '.hidden', 'a//b', 'A']) await assert.rejects(store.get(n), StoreTrouble, n)
  k.keep.end()
  assert.equal(existsSync(k.dir), false)
  await assert.rejects(store.put('days/2-ab', data), trouble(/no longer keeps copies for this one/))
  assert.equal(existsSync(k.dir), false, 'what comes after the end is not kept')
})
test('what was changed on its way is refused, and a full disk is said', async () => {
  const k = await keeper({ spare: 2 ** 60 })
  await assert.rejects(s3(k.place, { waitMs: 1 }).put('days/1', Buffer.from('x')), trouble(/disk of the other home is full/))
  const seen: { headers: Record<string, string>; url: string }[] = [], base = await serve((req, res) => { seen.push({ headers: req.headers as Record<string, string>, url: req.url! }); req.resume(); res.writeHead(200).end() })
  const other = await keeper(), via = s3({ ...other.place, address: `${base}/keep` })
  await via.put('days/1', Buffer.from('what was meant'))
  const again = (body: string, url = seen[0]!.url) => fetch(other.base + url, { method: 'PUT', body, headers: { ...seen[0]!.headers, connection: 'close' } as Record<string, string> }).then((r) => r.status, () => 0)
  assert.notEqual(await again('something else'), 200)
  assert.notEqual(await again('what was meant', '/keep/copies/days/2'), 200)
  assert.deepEqual(other.keep.view(), { last: null, size: 0 })
})
test('a list longer than a page is read to its end', async () => {
  const k = await keeper()
  mkdirSync(join(k.dir, 'files', 'pieces', 'aa'), { recursive: true })
  for (let i = 0; i < 5100; i++) writeFileSync(join(k.dir, 'files', 'pieces', 'aa', `p${String(i).padStart(5, '0')}`), '')
  assert.equal(new Set((await s3(k.place).list('pieces/')).map((f) => f.name)).size, 5100)
})
test('storage of another region, with a bad moment, or that is no storage at all', async () => {
  const b: Bucket = { address: '', bucket: 'b', folder: 'my home', key: 'k', secret: 's' }
  let n = 0
  const picky = await serve((req, res) => { n++
    if (n === 1) return void res.writeHead(503).end()
    if (!String(req.headers.authorization).includes('/eu-home-1/')) return void res.writeHead(400).end('<Error><Code>AuthorizationHeaderMalformed</Code><Region>eu-home-1</Region></Error>')
    res.writeHead(200).end(`<ListBucketResult><IsTruncated>false</IsTruncated><Contents><Key>my home/days/1&amp;2</Key><Size>5</Size></Contents></ListBucketResult>`) })
  assert.deepEqual(await s3({ ...b, address: picky }, { waitMs: 1 }).list('days/'), [{ name: 'days/1&2', size: 5 }])
  assert.equal(n, 3)
  const web = await serve((_q, res) => void res.writeHead(200, { 'content-type': 'text/html' }).end('<html>Console</html>'))
  await assert.rejects(s3({ ...b, address: web }).list(''), trouble(/not the one of its web page/))
  const say = (status: number, code: string) => serve((_q, res) => void res.writeHead(status).end(`<Error><Code>${code}</Code></Error>`))
  await assert.rejects(s3({ ...b, address: await say(404, 'NoSuchBucket') }).get('config'), trouble(/no bucket of this name/))
  await assert.rejects(s3({ ...b, address: await say(403, 'AccessDenied') }).put('x', Buffer.alloc(1)), trouble(/must be allowed to list, read, write and delete/))
  const mixed = await serve((_q, res) => void res.writeHead(400).end('Client sent an HTTP request to an HTTPS server.\n'))
  await assert.rejects(s3({ ...b, address: mixed }).list(''), trouble(/Begin it with https/))
  await assert.rejects(s3({ ...b, address: 'http://127.0.0.1:1' }, { waitMs: 1 }).list(''), trouble(/does not answer/, true))
})
test('the code of a home, and what is no code', () => {
  const b = { address: 'http://192.168.1.5:8080/keep', key: 'home-1', secret: 'abc' }, code = codeOf(b)
  assert.deepEqual(fromCode(` ${code.slice(0, 30)}\n${code.slice(30)} `), { ...b, bucket: 'copies', folder: '' })
  for (const x of ['', 'evoflock-copies:', 'evoflock-copies:xx', `x${code}`]) assert.equal(fromCode(x), null)
  assert.equal(addressHere('https://home.example'), 'https://home.example/keep')
  assert.doesNotMatch(addressHere('http://localhost:8080'), /localhost/)
})
test('a place is checked before it is used', () => {
  const p = { kind: 's3', address: 'minio.home:9000/', bucket: 'copies', key: 'k', secret: 's', folder: '/a/b/' }
  assert.deepEqual(checkPlace(p).bucket, { address: 'https://minio.home:9000', bucket: 'copies', folder: 'a/b', key: 'k', secret: 's' })
  for (const [o, re] of [[{ address: 'ftp://x' }, /address/], [{ address: 'http://a:b@x' }, /address/], [{ bucket: 'a/b' }, /bucket/], [{ folder: 'a/../b' }, /folder/], [{ folder: '..' }, /folder/], [{ key: '' }, /keys/], [{ region: 'EU 1' }, /region/], [{ ca: 'x' }, /certificate/], [{ kind: 'ftp' }, /kind/]] as const) assert.throws(() => checkPlace({ ...p, ...o }), re, JSON.stringify(o))
  assert.throws(() => checkPlace({ kind: 'home', code: 'x' }), /not a code/)
})

// ---- what is sent, and what stays
test('only what changed is sent again, wherever it changed', async () => {
  const store = memory(), k = await opened(store), a = randomBytes(12_000_000)
  const first = await save(store, k, 1 * DAY, [a])
  assert.ok(first.day.sent > 11_900_000)
  assert.equal((await save(store, k, 2 * DAY, [a])).day.sent, 0)
  // some bytes in the middle, and all after them has moved
  const b = Buffer.concat([a.subarray(0, 5_000_000), Buffer.from('a new thought'), a.subarray(5_000_000)]), second = await save(store, k, 3 * DAY, [b, Buffer.alloc(0)])
  assert.ok(second.day.sent > 0 && second.day.sent < 5_000_000, `${second.day.sent}`)
  assert.equal(second.stored, first.stored + second.day.sent)
  const days = await daysIn(store, k)
  assert.deepEqual(days.map((d) => [d.at, d.size]), [[3 * DAY, b.length], [2 * DAY, a.length], [1 * DAY, a.length]])
  const back: Buffer[] = []
  for await (const p of readBack(store, k, days[0]!.id)) back.push(Buffer.concat(await all(p.data)))
  assert.equal(back[0]!.equals(b), true); assert.equal(back[1]!.length, 0)
})
test('what is easy to pack takes little, and nothing readable or its name gets there', async () => {
  const store = memory(), k = await opened(store), text = Buffer.from('Moss likes the sea. '.repeat(100_000))
  const { day } = await save(store, k, DAY, [text])
  assert.ok(day.sent < text.length / 20)
  for (const [n, d] of store.all) { assert.match(n, /^(config|owner|pieces\/[0-9a-f]{2}\/[0-9a-f]{64}|days\/\d{13}-[0-9a-f]{8})$/); for (const s of ['Moss', sha(text), 'home']) assert.equal(d.includes(s), false) }
})
test('where it is cut does not depend on how the bytes arrive', async () => {
  const { gear } = keysOf(Buffer.alloc(32, 7)), a = Buffer.concat([randomBytes(3_000_000), Buffer.alloc(9_000_000)])
  const one = (await all(cut(from(a), gear))).map((b) => b.length), two = (await all(cut(from(a, 7919), gear))).map((b) => b.length), whole = (await all(cut(from(a, a.length), gear))).map((b) => b.length)
  assert.deepEqual(one, two); assert.deepEqual(one, whole)
  assert.ok(one.every((n) => n <= 4 * 1024 * 1024) && one.slice(0, -1).every((n) => n >= 256 * 1024))
  assert.equal(one.reduce((x, y) => x + y, 0), a.length)
})
test('a wrong password, a piece that is damaged, missing or another one', async () => {
  const store = memory(), k = await opened(store), a = randomBytes(3_000_000)
  await assert.rejects(openStore(store, 'something else', false), /not the password/)
  assert.deepEqual((await openStore(store, SECRET, false))!.master, k.master)
  assert.equal(await openStore(memory(), SECRET, false), null)
  const { day } = await save(store, k, DAY, [a]), read = async () => { for await (const p of readBack(store, k, day.id)) await all(p.data) }
  await read()
  const [x, y] = [...store.all.keys()].filter((n) => n.startsWith('pieces/')), px = store.all.get(x!)!, bad = Buffer.from(px)
  bad[bad.length >> 1]! ^= 1
  for (const put of [bad, store.all.get(y!)!, Buffer.alloc(3)]) { store.all.set(x!, put); await assert.rejects(read(), /damaged or missing/) }
  store.all.delete(x!); await assert.rejects(read(), /damaged or missing/)
  // it is sent again the next night, since it is not in the list
  assert.ok((await save(store, k, 2 * DAY, [a])).day.sent > 0); await read()
  store.all.delete('config')
  await assert.rejects(openStore(store, SECRET, true), /file that opens them is missing/)
})
test('seven days and four weeks stay, and only what they need', async () => {
  const id = (d: number, h = 4) => `${String(d * DAY + h * 3_600_000).padStart(13, '0')}-aaaaaaaa`, start = 20_000
  let have: string[] = []
  for (let d = 0; d < 100; d++) have = [...stays([...have, id(start + d), id(start + d, 9)])]
  assert.equal(have.length, 11)
  const ages = have.map((x) => start + 99 - Math.floor(Number(x.slice(0, 13)) / DAY)).sort((a, b) => a - b)
  assert.deepEqual(ages.slice(0, 7), [0, 1, 2, 3, 4, 5, 6])
  assert.ok(ages[10]! >= 25 && ages[10]! <= 36, String(ages))
  assert.ok(have.every((x) => Number(x.slice(0, 13)) % DAY === 9 * 3_600_000), 'the last of its day')

  const store = memory(), k = await opened(store), same = randomBytes(2_000_000), empty = new Map(store.all), pieces = (s: typeof store) => [...s.all.keys()].filter((x) => x.startsWith('pieces/')).sort()
  const nights = [...Array(9).keys()].map((i) => ({ at: (start + i) * DAY, data: [same, randomBytes(300_000)] })).concat({ at: (start + 8) * DAY + 1, data: [same, randomBytes(300_000)] })
  for (const x of nights) await save(store, k, x.at, x.data)
  const left = (await tidy(store, k, { mine: 'me' }))!, only = memory()
  for (const [name, b] of empty) only.all.set(name, b)
  // as if there had never been another night: how many pieces one night is cut into differs with what is in it
  for (const x of nights) if (left.ids.some((i) => Number(i.slice(0, 13)) === x.at)) await save(only, k, x.at, x.data)
  assert.ok(left.ids.length < nights.length); assert.deepEqual(pieces(store), pieces(only))
  assert.equal(left.stored, (await store.list('pieces/')).reduce((s, f) => s + f.size, 0))
  for (const d of await daysIn(store, k)) for await (const p of readBack(store, k, d.id)) await all(p.data)
  assert.equal(await tidy(store, k, { mine: 'me' }), null)
})
test('when another home saves there, nothing is added and nothing is taken away', async () => {
  const store = memory(), k = await opened(store)
  for (let i = 0; i < 12; i++) await save(store, k, (100 + i) * DAY, [Buffer.from(`${i}`)])
  await store.put('owner', Buffer.from('someone else'))
  const before = [...store.all.keys()].filter((n) => !n.startsWith('pieces/')).sort()
  await assert.rejects(save(store, k, 200 * DAY, [Buffer.from('x')]), Taken)
  await assert.rejects(tidy(store, k, { mine: 'me' }), Taken)
  assert.deepEqual([...store.all.keys()].filter((n) => !n.startsWith('pieces/')).sort(), before)
  assert.match(newOwner(), /^[0-9a-f]{32}$/)
  // a place that was emptied is no other home, and is tried again
  store.all.clear()
  await assert.rejects(save(store, k, 200 * DAY, [Buffer.from('x')]), (err) => err instanceof StoreTrouble && !(err instanceof Taken) && /gone from this place/.test(err.message))
})

test('a break is waited out once the storage has answered, and a stop is heard while waiting', async () => {
  let broken = 0, asked = 0
  const srv = createServer((_q, r) => { asked++; if (broken > 0) { broken--; r.socket!.destroy() } else r.end('there') })
  await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r))
  try {
    const b = { address: `http://127.0.0.1:${(srv.address() as AddressInfo).port}`, bucket: 'b', folder: '', key: 'k', secret: 's' }, stop = new AbortController(), store = s3(b, { waitMs: 1, patient: true, signal: stop.signal })
    broken = 99; await assert.rejects(store.get('x'), /does not answer/); assert.equal(asked, 4, 'one that never answered is given up soon')
    broken = 0; await store.get('x')
    broken = 9; assert.equal((await store.get('x'))!.toString(), 'there')
    // without the patience it is as before
    const short = s3(b, { waitMs: 1 }); await short.get('x'); broken = 9; await assert.rejects(short.get('x'), /does not answer/)
    const slow = s3(b, { waitMs: 60_000, patient: true, signal: stop.signal }); broken = 99
    const waits = assert.rejects(slow.get('x')); setTimeout(() => stop.abort(), 30); await waits
  } finally { srv.close() }
})

// ---- night after night
test('it is saved at its hour, later when it was off, and an hour after a failure; its person hears of it', async () => {
  const root = tmp(), store = memory(), noon = new Date(2026, 5, 10, 12).getTime()
  for (const d of ['data', 'accounts', 'keys']) mkdirSync(join(root, d))
  let now = noon, down = false, busy = false, runs = 0
  const shaky = new Proxy(store, { get: (t, p) => (down && typeof (t as never)[p] === 'function' ? async () => { throw new StoreTrouble('The storage does not answer.', true) } : (t as never)[p]) })
  const n = makeNightly({ places: { roots: { keeperData: join(root, 'data') }, accounts: join(root, 'accounts'), keys: join(root, 'keys') } as never, clock: () => now, rest: () => 0, store: () => shaky, empty: () => false, used: () => true, busy: () => busy, came: () => {},
    async save(open) { runs++; const w = await open({ at: now, creatures: [], gone: 0 }); await w.part(tree, from(randomBytes(1000))); await w.end() } })
  const state = () => readNightly(join(root, 'data'))!, still = async () => { while (n.running()) await new Promise((r) => setTimeout(r, 5)) }, place = { kind: 's3', address: 'http://x', bucket: 'copies', key: 'k', secret: 'verysecretkey' }
  await assert.rejects(n.handle({ do: 'nightly-now' }), /not saved every night/)
  await assert.rejects(n.handle({ do: 'nightly-start', place, password: 'short' }), /12 to 200/)
  await n.handle({ do: 'nightly-start', place, password: SECRET }); await still()
  assert.equal(state().last!.at, noon); assert.equal(state().copies.length, 1)
  // what opens it is nowhere to be read
  for (const f of [readFileSync(join(root, 'data', 'nightly.json')), readFileSync(join(root, 'accounts', 'nightly.enc'))]) for (const s of ['verysecretkey', SECRET]) assert.equal(f.includes(s), false)
  const at = async (d: number, h: number, m = 0) => { now = new Date(2026, 5, d, h, m).getTime(); const was = runs; await n.tick(); return runs - was }
  assert.equal(await at(11, 3, 59), 0)
  busy = true; assert.equal(await at(11, 4), 0); busy = false
  assert.equal(await at(11, 4, 1), 1); assert.equal(await at(11, 4, 2), 0); assert.equal(await at(11, 23), 0)
  assert.equal(await at(12, 15), 1, 'it was off at four')
  await n.handle({ do: 'nightly-hour', hour: 22 }); assert.equal(await at(12, 21), 0); assert.equal(await at(12, 22), 1)
  down = true
  assert.equal(await at(13, 22), 0); assert.equal(state().failed!.error, 'The storage does not answer.')
  assert.equal(nightlyTrouble(state(), now), null, 'one bad night is not worth a word')
  await at(13, 22, 30); assert.equal(state().failed!.at, new Date(2026, 5, 13, 22).getTime(), 'not before an hour')
  await at(13, 23); assert.equal(state().failed!.at, now)
  now += 30 * 3_600_000
  assert.match(nightlyTrouble(state(), now)!.text, /was not saved for 2 days\. The storage does not answer\. See Backup/)
  down = false; assert.equal(await at(15, 9), 1); assert.equal(state().failed, null); assert.equal(nightlyTrouble(state(), now), null)

  // another home takes the place: heard at once, and not tried again
  await store.put('owner', Buffer.from('other')); await at(15, 22)
  assert.equal(state().failed!.taken, true); assert.match(nightlyTrouble(state(), now)!.text, /another one saves/)
  assert.equal(await at(16, 22), 0)
  await assert.rejects(n.handle({ do: 'nightly-start', place, password: SECRET }), /there already/)
  await assert.rejects(n.handle({ do: 'nightly-start', place, password: 'something else than that', over: true }), /not the password/)
  await n.handle({ do: 'nightly-start', place, password: SECRET, over: true }); await still()
  assert.equal(state().failed, null); assert.ok(state().copies.length > 4, 'the older ones are still there')
  await n.handle({ do: 'nightly-off' })
  assert.deepEqual([readdirSync(join(root, 'data')), readdirSync(join(root, 'accounts')), readdirSync(join(root, 'keys'))], [[], [], []])
  assert.equal(nightlyTrouble(null, now), null)
  assert.ok((await store.list('days/')).length > 4, 'the copies stay')
})
test('a night that is stopped by its person goes on the next night', async () => {
  const s: NightlyState = { place: { kind: 'home', address: 'http://x', bucket: 'copies', folder: '' }, hour: 4, last: null, failed: null, copies: [], stored: 0, since: 0, tried: 0 }
  assert.match(nightlyTrouble(s, 29 * 3_600_000 + 2 * 3_600_000)!.text, /more than a day\. See Backup/)
})

test('a copy that was on its way when the computer went off is said to be lost, once', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'way-')), places = placesHere(dir), left = join(dir, 'moving'), none = async () => { throw new Error('not here') }
  const make = () => makeNightly({ places, clock: Date.now, save: none, empty: () => true, used: () => false, busy: () => false, came: () => {} })
  mkdirSync(left)
  for (const f of ['fetching', 'coming.evoflock.part']) writeFileSync(join(left, f), 'half')
  assert.match((await make().handle({ do: 'nightly-state' })).nightly.lost!, /^It was cut off.*Get it once more\.$/)
  assert.deepEqual(readdirSync(left), [])
  // a file that is being brought by hand is no such thing, and stays
  writeFileSync(join(left, 'coming.evoflock.part'), 'half')
  assert.equal((await make().handle({ do: 'nightly-state' })).nightly.lost, null)
  assert.deepEqual(readdirSync(left), ['coming.evoflock.part'])
})

// ---- two whole homes
type Seen = NightlyView & { keeps: { last: number | null; size: number } | null; code?: string; copies: Copy[]; error?: string }
export async function entered(d: Demo) {
  const cookie = async () => (await fetch(`${d.base}/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: DEMO_PASSWORD }) })).headers.get('set-cookie')!.split(';')[0]!
  let c = await cookie()
  const call = async <T = Seen>(method: string, path: string, body?: unknown) => { const r = await fetch(`${d.base}/api${path}`, { method, headers: { cookie: c, origin: d.base, 'content-type': 'application/json' }, ...(method === 'GET' || method === 'DELETE' ? {} : { body: JSON.stringify(body ?? {}) }) }); return { status: r.status, body: await r.json() as T } }
  const until = async (fine: (n: Seen) => boolean) => { for (let i = 0; i < 600; i++) { const n = (await call('GET', '/nightly')).body; if (fine(n)) return n; await new Promise((r) => setTimeout(r, 50)) } throw new Error(JSON.stringify((await call('GET', '/nightly')).body)) }
  return { call, until, again: async () => { c = await cookie() } }
}
const texts = (d: Demo, id: number) => { const db = new DatabaseSync(join(d.dataOf(id), 'brain.db')); try { return db.prepare('SELECT text FROM nodes ORDER BY id').all().map((r) => r.text) } finally { db.close() } }

/** Saved from one home to `place`, changed, saved again, and then the older of the two in a new home. */
export async function thereAndBack(place: (keeper: () => Promise<Demo>) => Promise<unknown>): Promise<{ first: number; second: number }> {
  const open: Demo[] = [], home = async (size: number) => { const d = await demo({ size }); open.push(d); return d }
  try {
    const where = await place(() => home(1)), a = await home(3), w = await entered(a), files = (d: Demo) => join(d.homeOf(2), 'film.bin'), film = randomBytes(9_000_000)
    writeFileSync(files(a), film); writeFileSync(join(a.homeOf(2), 'run.sh'), '#!/bin/sh\n', { mode: 0o755 })
    const said = texts(a, 2)
    assert.equal((await w.call('POST', '/nightly/look', { place: where, password: SECRET })).status, 409, 'somebody lives here')
    const s = await w.call('POST', '/nightly', { place: where, password: SECRET })
    assert.equal(s.status, 200, s.body.error)
    const one = await w.until((n) => !n.running && (!!n.last || !!n.failed))
    assert.equal(one.failed, null); assert.equal(one.copies.length, 1); assert.deepEqual(one.copies[0]!.names, ['Alba', 'Moss', 'Pip'])
    assert.ok(one.last!.sent > film.length)
    assert.equal(JSON.stringify(s.body).includes((where as { secret?: string }).secret ?? 'nothing'), false)
    a.brain(2, (db) => db.exec("UPDATE nodes SET text = 'changed since' WHERE id = 1"))
    await w.call('POST', '/nightly/now')
    const two = await w.until((n) => !n.running && n.copies.length + (n.failed ? 1 : 0) > 0 && n.last!.at !== one.last!.at)
    assert.equal(two.failed, null)
    assert.ok(two.last!.sent < 1_500_000, `sent ${two.last!.sent}`)

    const b = await home(0), n = await entered(b)
    assert.match((await n.call('POST', '/nightly/look', { place: where, password: 'something else' })).body.error!, /not the password/)
    const l = await n.call('POST', '/nightly/look', { place: where, password: SECRET })
    assert.equal(l.status, 200, l.body.error)
    // both are of one day, and only the last one of a day stays
    assert.deepEqual(l.body.copies.map((c) => c.at), [two.last!.at])
    assert.equal((await n.call('POST', '/nightly/fetch', { id: l.body.copies[0]!.id })).status, 200)
    const gone = await n.until((x) => !x.getting); assert.equal(gone.lost, null)
    type H = { coming: { reading: boolean; error: string | null; holds: { creatures: { name: string }[] } | null } | null }
    let h: H; for (let i = 0; ; i++) { h = (await n.call<H>('GET', '/house-file')).body; if (h.coming && !h.coming.reading) break; if (i > 300) throw new Error(JSON.stringify(h)); await new Promise((r) => setTimeout(r, 50)) }
    assert.equal(h.coming!.error, null); assert.deepEqual(h.coming!.holds!.creatures.map((c) => c.name), ['Alba', 'Moss', 'Pip'])
    assert.equal((await n.call('POST', '/house-file/in')).status, 200)
    for (let i = 0; i < 200 && !existsSync(join(b.keeperData, 'moving', 'arrived.json')); i++) await new Promise((r) => setTimeout(r, 50))
    await new Promise((r) => setTimeout(r, 300))
    assert.deepEqual(texts(b, 2), said.map((t, i) => (i === 0 ? 'changed since' : t))); assert.deepEqual(texts(b, 1), texts(a, 1))
    assert.equal(readFileSync(files(b)).equals(film), true); assert.equal(statSync(join(b.homeOf(2), 'run.sh')).mode & 0o777, 0o755)
    // the new one does not go on saving over the old one's copies
    await n.again(); assert.equal((await n.call('GET', '/nightly')).body.place, null)
    for (const f of ['nightly.json', 'kept']) assert.equal(existsSync(join(b.keeperData, f)), false)
    assert.equal(existsSync(join(b.places.accounts, 'nightly.enc')), false)
    return { first: one.last!.sent, second: two.last!.sent }
  } finally { for (const d of open) await d.close() }
}
test('a home is saved in another home, and starts again in a third', async () => {
  let k: Demo
  const sizes = await thereAndBack(async (keeper) => { k = await keeper(); const c = await (await entered(k)).call('POST', '/nightly/keep'); assert.equal(c.status, 200); assert.equal(c.body.keeps!.last, null); return { kind: 'home', code: c.body.code!.replace(/.*/, (x) => { const b = fromCode(x)!; return codeOf({ ...b, address: `${k.base}/keep` }) }) } })
  console.log(`first ${sizes.first}, second ${sizes.second}`)
})
test('whoever is not signed in gets nothing of it, and another page can start nothing', async () => {
  const d = await demo({ size: 1 })
  try {
    for (const [m, p] of [['GET', ''], ['POST', '/keep'], ['POST', '/look'], ['DELETE', '']]) assert.equal((await fetch(`${d.base}/api/nightly${p}`, { method: m!, headers: { 'content-type': 'application/json' } })).status, 401)
    assert.equal((await fetch(`${d.base}/keep/copies/config`)).status, 403)
    const w = await entered(d)
    assert.equal((await w.call('POST', '/command', { do: 'nightly-off' })).status, 400)
    assert.equal((await w.call('POST', '/nightly/else')).status, 404)
    assert.equal((await w.call('DELETE', '/nightly/keep')).body.keeps, null)
  } finally { await d.close() }
})
// a real one: MINIO='{"address":…,"bucket":…,"key":…,"secret":…,"ca":…}'
test('a home is saved in a real S3 storage, and starts again from there', { skip: !process.env.MINIO }, async () => {
  const sizes = await thereAndBack(async () => ({ kind: 's3', folder: `test/${randomBytes(4).toString('hex')}`, ...JSON.parse(process.env.MINIO!) as object }))
  console.log(`first ${sizes.first}, second ${sizes.second}`)
})
