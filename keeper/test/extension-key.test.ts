// An extension from a repository at a service that only has a key (Vladlen, 2 January 2027: "Yes, reading only"): its person
// types the key, the home reads with it, and nothing else ever gets or uses it.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { AddressInfo } from 'node:net'
import { useLooseKeys } from '../src/connections.ts'
import { problems } from '../src/extension.ts'
import { keyFor, keyLike, placeOfRead, type KeyWay } from '../src/extension-key.ts'
import { check } from '../src/extension-check.ts'
import { plain, world } from './fixtures/tools-world.ts'

const KEY = 'wk_live_4f9a2c7e11d0b6a3'
const weather = { extension: 1, id: 'harbour-weather', name: 'Harbour weather', version: '1.0.0', maker: 'mira-k', about: 'Wind and waves where you sail.',
  connect: { sign: 'key', base: 'https://api.weather.example/v1', how: 'header', header: 'X-Api-Key', hint: 'Under Account, API keys, at weather.example.' }, reaches: ['api.weather.example'], guide: 'Weather of a harbour.',
  mentions: [{ name: 'Harbour', search: 'find', card: 0 }],
  reads: { find: { get: '/harbours/find/{q}', items: 'harbours', pick: { title: 'name', link: 'link' } }, now: { get: '/harbours/now', items: 'harbours', pick: { title: 'name', value: 'wind', link: 'link' }, every: '5m' }, one: { get: '/harbours/{id}', pick: { title: 'name', value: 'wind' } } },
  widget: { name: 'Wind now', read: 'now', show: 'list', empty: 'No harbour yet.' },
  cards: [{ link: 'https://weather.example/h/{id}', read: 'one', show: [{ title: '{title}' }], buttons: [{ name: 'Explain it to me', job: 'Explain the weather at {title}.' }] }] }
const from = { owner: 'mira-k', repo: 'harbour-weather', commit: 'a'.repeat(40), path: '' }

test('a read goes only below the address that was named, and a key is typed for one address and one way', () => {
  const c = weather.connect as KeyWay
  assert.equal(placeOfRead(c, '/harbours/now?x=1')!.href, 'https://api.weather.example/v1/harbours/now?x=1')
  for (const bad of ['harbours', '//evil.example/x', '/../admin', '/a/../../admin', '/a/./b', '/a\\b', '/a b', '/..']) assert.equal(placeOfRead(c, bad), null, bad)
  assert.equal(placeOfRead({ ...c, base: 'https://api.weather.example' }, '/@evil.example/x')!.host, 'api.weather.example')
  assert.notEqual(keyFor(c), keyFor({ ...c, base: 'https://api.other.example/v1' })); assert.notEqual(keyFor(c), keyFor({ ...c, how: 'bearer' })); assert.notEqual(keyFor(c), keyFor({ ...c, header: 'X-Other' }))
  assert.equal(keyFor(c), keyFor({ ...c, base: 'https://api.weather.example/v1/', header: 'x-api-key' }))
  for (const bad of ['short', 'with blank in it', 'line\nbreak-in-it', 'x'.repeat(401), 7, null]) assert.equal(keyLike(bad), false)
  assert.equal(keyLike(KEY), true)
})

test('the whole way in a home: nothing shows without the key, then tile and card read with it, nothing can be changed, and the key goes with an update to another address and with the extension', async (t) => {
  // the service: answers only to the right key, and notes every question
  const asked: { method: string; url: string; key: string | undefined; host: string | undefined }[] = []
  const service = createServer((req, res) => {
    asked.push({ method: req.method!, url: req.url!, key: req.headers['x-api-key'] as string | undefined, host: req.headers.host })
    if (req.headers['x-api-key'] !== KEY) { res.writeHead(401).end('{}'); return }
    if (req.url === '/v1/harbours/now') { res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ harbours: [{ id: 'kiel', name: 'Kiel', wind: 14, link: 'https://weather.example/h/kiel' }, { id: 'oslo', name: 'Oslo', wind: 6, link: 'https://weather.example/h/oslo' }] })); return }
    if (req.url!.startsWith('/v1/harbours/find/')) { const q = decodeURIComponent(req.url!.slice('/v1/harbours/find/'.length)).toLowerCase(); res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ harbours: [{ name: 'Kiel', link: 'https://weather.example/h/kiel' }, { name: 'Kirkwall', link: 'https://weather.example/h/kirkwall' }, { name: 'Oslo', link: 'https://weather.example/h/oslo' }, { name: 'No link' }, { name: 'Sly', link: 'http://evil.example/x' }].filter((h) => h.name.toLowerCase().startsWith(q)) })); return }
    if (req.url === '/v1/harbours/kiel') { res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ id: 'kiel', name: 'Kiel', wind: 14 })); return }
    if (req.url === '/v1/harbours/away') { res.writeHead(302, { location: 'https://evil.example/take' }).end(); return }
    res.writeHead(404).end('{}')
  })
  await once(service.listen(0, '127.0.0.1'), 'listening')
  useLooseKeys({ self: true, plain: true, to: `http://127.0.0.1:${(service.address() as AddressInfo).port}` })
  t.after(() => { useLooseKeys({}); service.close() })
  assert.deepEqual(problems(weather, 'repository'), [])
  const x = await world(t, 'mcpapp', { address: 'https://tools.example/mcp' })
  const add = (e: unknown) => x.send({ do: 'connection-extension-add', from, file: JSON.stringify(e) } as any)
  const mine = async () => { const r = await x.send({ do: 'connection-extensions' }); assert.ok(r.ok, r.error); plain(r); return r.connect!.extensions!.find((e) => e.id === 'harbour-weather')! }
  const tiles = async () => { const r = await x.send({ do: 'connection-tiles' }); assert.ok(r.ok, r.error); plain(r); return r.connect!.tiles!.filter((v) => v.extension === 'harbour-weather') }
  const card = async (link: string) => { const r = await x.send({ do: 'connection-card', link, fresh: true } as any); assert.ok(r.ok, r.error); plain(r); return r.connect!.card }
  const setKey = (key: unknown, id: unknown = 'harbour-weather') => x.send({ do: 'connection-extension-key', id, key } as any)
  assert.ok((await add(weather)).ok)

  // without a key: it says that it needs one, shows nothing, and the service is not asked
  assert.deepEqual([(await mine()).key, (await mine()).connected], [{ at: 'api.weather.example', set: false, end: null, hint: 'Under Account, API keys, at weather.example.' }, 0])
  assert.equal((await tiles()).length, 0); assert.equal(await card('https://weather.example/h/kiel'), null)
  assert.equal(asked.length, 0)
  // what is no key is refused, and one for an extension that takes none
  for (const bad of ['short', 'with blank in it', 7, undefined]) assert.equal((await setKey(bad)).status, 400)
  assert.equal((await setKey(KEY, 'nothing-here')).status, 404)

  // with the key: the tile and the card of a link, read by GET below the address, with the key in the header the extension names
  const kept = await setKey(KEY); assert.ok(kept.ok, kept.error); plain(kept)
  assert.ok(!JSON.stringify(kept).includes(KEY), 'the key never comes back')
  const view = await mine()
  assert.deepEqual([view.key, view.connected], [{ at: 'api.weather.example', set: true, end: '6a3'.padStart(4, 'b'), hint: 'Under Account, API keys, at weather.example.' }, 1])
  assert.ok(!JSON.stringify(view).includes(KEY))
  assert.deepEqual((await tiles()).map((v) => v.items.map((i) => [i.title, i.value])), [[['Kiel', 14], ['Oslo', 6]]])
  const got = (await card('https://weather.example/h/kiel'))!
  assert.deepEqual([got.extension, got.connection.id, got.item.title, got.stranger], ['harbour-weather', 'k-harbour-weather', 'Kiel', true])
  assert.ok(asked.length >= 2 && asked.every((a) => a.method === 'GET' && a.key === KEY && a.url.startsWith('/v1/harbours/')), JSON.stringify(asked))

  // @ in the chat box: what the service finds for the letters, each with the link that becomes its card; only https links with a title
  const at = async (q: unknown) => { const r = await x.send({ do: 'connection-mentions', q } as any); plain(r); return r }
  assert.deepEqual((await at('ki')).connect!.mentions, [{ extension: 'harbour-weather', name: 'Harbour weather', kind: 'Harbour', connection: { id: 'k-harbour-weather', name: 'Harbour weather', icon: 'spark' }, title: 'Kiel', link: 'https://weather.example/h/kiel' },
    { extension: 'harbour-weather', name: 'Harbour weather', kind: 'Harbour', connection: { id: 'k-harbour-weather', name: 'Harbour weather', icon: 'spark' }, title: 'Kirkwall', link: 'https://weather.example/h/kirkwall' }])
  assert.deepEqual((await at('s')).connect!.mentions, [], 'a link that is not https is not offered')
  assert.deepEqual((await at('n')).connect!.mentions, [], 'nor a thing without a link')
  assert.deepEqual((await at('zz')).connect!.mentions, [])
  // letters that cannot stand in a path offer nothing and ask nothing; empty or endless is refused
  { const n = asked.length; assert.deepEqual((await at('../admin')).connect!.mentions, []); assert.deepEqual((await at('a{b}')).connect!.mentions, []); assert.ok(asked.slice(n).every((a) => a.url.startsWith('/v1/harbours/find/'))) }
  assert.equal((await at('')).status, 400); assert.equal((await at('x'.repeat(61))).status, 400); assert.equal((await at(7)).status, 400)
  // reading only: the format gives such an extension no button with a tool, and a press is refused without a word to the service
  assert.match(problems({ ...weather, cards: [{ ...weather.cards[0]!, buttons: [{ name: 'Sound the horn', tool: 'horn', input: { id: '{id}' } }] }] }, 'repository').map((p) => p.says).join(), /only a tool server or a program has tools/)
  const before = asked.length
  const pressed = await x.send({ do: 'connection-press', link: 'https://weather.example/h/kiel', button: 0, seen: {} } as any)
  assert.equal(pressed.ok, false)
  assert.ok(asked.slice(before).every((a) => a.method === 'GET'))
  // an answer that sends on elsewhere is an error: the key is not carried along
  assert.equal(await card('https://weather.example/h/away'), null)
  assert.ok(asked.every((a) => a.url.startsWith('/v1/')))

  // the service refuses the key: nothing new is shown as if it were fresh
  assert.ok((await setKey('wk_live_wrong-key-0000')).ok)
  assert.equal(await card('https://weather.example/h/kiel'), null)
  // the tile says why it is silent, with nothing of what the other key showed
  assert.deepEqual((await tiles()).map((v) => [v.why, v.items.length]), [['refused', 0]])
  assert.equal((await mine()).key!.refused, true, 'its row says that the service refused the key')
  assert.ok((await setKey(KEY)).ok)
  assert.equal((await card('https://weather.example/h/kiel'))!.item.title, 'Kiel')
  assert.equal((await mine()).key!.refused, undefined)

  // an update that sends the key to the same address keeps it; one that names another address, or another way, does not get it
  assert.ok((await add({ ...weather, version: '1.0.1' })).ok)
  assert.equal((await mine()).key!.set, true)
  const n = asked.length
  assert.ok((await add({ ...weather, version: '1.1.0', connect: { ...weather.connect, base: 'https://api.elsewhere.example/v1' }, reaches: ['api.elsewhere.example'] })).ok)
  assert.deepEqual([(await mine()).key!.set, (await mine()).key!.at, (await mine()).connected], [false, 'api.elsewhere.example', 0])
  assert.equal((await tiles()).length, 0); assert.equal(await card('https://weather.example/h/kiel'), null)
  assert.equal(asked.length, n, 'nothing was asked with the old key')
  // taken away, and gone with the extension
  assert.ok((await add(weather)).ok); assert.ok((await setKey(KEY)).ok); assert.equal((await tiles()).length, 1)
  assert.ok((await setKey(null)).ok); assert.equal((await mine()).key!.set, false); assert.equal((await tiles()).length, 0)
  assert.ok((await setKey(KEY)).ok)
  assert.ok((await x.send({ do: 'connection-extension-remove', id: 'harbour-weather' } as any)).ok)
  assert.ok((await add(weather)).ok)
  assert.equal((await mine()).key!.set, false, 'one that is added again begins without a key')
})

test('the writer’s check says what a home does with a key', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ext-key-')); writeFileSync(join(dir, 'evoflock-extension.json'), JSON.stringify(weather))
  const said = check(dir).lines.join('\n')
  assert.match(said, /asks its person for the key and uses it only to read from https:\/\/api\.weather\.example\/v1/)
  assert.doesNotMatch(said, /can’t connect it yet/)
})
