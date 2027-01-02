// Shared packages from an agent's ask to the person's yes: the real rights service, steward and pages; npm and PyPI pretended.
import assert from 'node:assert/strict'
import { existsSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'
import { startBoardServer } from '../src/board-server.ts'
import { creatureOfToken, ensureToken } from '../src/board-tokens.ts'
import { Board } from '../src/board.ts'
import { peopleHere } from '../src/chat-serve.ts'
import { Chat } from '../src/chat.ts'
import { Projects } from '../src/projects.ts'
import { rightsForCreature } from '../src/rights-serve.ts'
import { demo, DEMO_PASSWORD } from './fixtures/demo.ts'
import { fakePacks } from './fixtures/packs.ts'

async function world(t: { after(f: () => Promise<void>): void }) {
  const packs = fakePacks(), d = await demo({ size: 3, packs: packs.fetch }), dir = join(d.keeperData, 'packs-test')
  mkdirSync(dir)
  const people = peopleHere(d.places.roots, d.places.one.data, true, Date.now), board = new Board(join(dir, 'board.db'), Date.now), chat = new Chat(join(dir, 'chat.db'), Date.now, people), projects = new Projects(join(dir, 'projects.db'), Date.now, people, () => chat)
  const rights = rightsForCreature({ people, chat, projects, ask: (x) => d.steward().handle(x as never) })
  const s = await startBoardServer({ board, port: 0, host: '127.0.0.1', creatureOf: creatureOfToken(d.keeperData), nameOf: people.name, also: (id, req, res) => rights(id, req, res) })
  t.after(async () => { await s.close(); await d.close() })
  const cookie = (await fetch(`${d.base}/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: DEMO_PASSWORD }) })).headers.get('set-cookie')!.split(';')[0]!
  const answer = async (r: Response) => ({ status: r.status, ...(await r.json() as any) })
  const use = async (id: number, body: object) => answer(await fetch(`http://127.0.0.1:${s.port}/rights/packages`, { method: 'POST', headers: { authorization: `Bearer ${ensureToken(d.keeperData, id)}`, 'content-type': 'application/json' }, body: JSON.stringify({ why: 'For the clips.', ...body }) }))
  const call = async (method: string, path: string, body?: object) => answer(await fetch(`${d.base}/api${path}`, { method, headers: { cookie, origin: d.base, ...(body ? { 'content-type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) }))
  const card = async () => (await call('GET', '/needs')).creatures.flatMap((c: any) => c.reasons.flatMap((x: any) => x.waits ?? [])).find((x: any) => x.permit)
  const without = async (id: number, what: object) => { const r = await d.steward().handle({ do: 'bounds-set', creature: id, ...what } as never); assert.equal(r.ok, true, r.error) }
  const until = async (f: () => Promise<any>) => { for (let i = 0; i < 100; i++) { const r = await f(); if (r) return r; await new Promise((ok) => setTimeout(ok, 50)) } throw new Error('it did not come') }
  return { d, packs, use, call, card, without, until }
}

test('with the internet they come at once; without it the person says yes first; what is here needs no yes', async (t) => {
  const w = await world(t), first = await w.use(1, { npm: ['a'] })
  assert.equal(first.state, 'ready'); assert.deepEqual(first.sets.map((s: any) => [s.kind, s.packages, s.more]), [['npm', ['a 2.0.0'], 1]]); assert.ok(existsSync(join(first.sets[0].path, 'node_modules/a')), 'one that lives without a container is led to the folder itself')
  await w.without(2, { internet: false })
  const same = await w.use(2, { npm: ['a'] })
  assert.equal(same.state, 'ready', 'no question for what is here'); assert.match(same.sets[0].path, /^\/opt\/packages\/npm\/[0-9a-f]{16}$/)
  const n = w.packs.ran.length, ask = await w.use(2, { npm: ['b'], python: ['numpy'] })
  assert.equal(ask.state, 'waiting', JSON.stringify(ask)); assert.equal(w.packs.ran.length, n, 'nothing was fetched before the yes')
  const card = await w.card()
  assert.equal(card.permit.title, 'use the packages b, numpy'); assert.equal(card.why, 'For the clips.'); assert.match(card.permit.not, /no internet/); assert.equal(card.permit.always, true)
  assert.equal((await w.call('POST', `/needs/${card.id}`, { yes: true })).status, 200)
  const here = await w.until(async () => { const r = await w.use(2, { npm: ['b'], python: ['numpy'] }); return r.state === 'ready' ? r : null })
  assert.deepEqual(here.sets.map((s: any) => s.kind), ['npm', 'python']); assert.equal(await w.card(), undefined)
  // one yes is for these; "always" for all that come
  assert.equal((await w.use(2, { npm: ['c'] })).state, 'waiting')
  assert.equal((await w.call('POST', `/needs/${(await w.card()).id}`, { yes: true, for: 'always' })).status, 200)
  assert.equal((await w.use(2, { npm: ['built'] })).state, 'ready')
  const l = await w.call('GET', '/packages')
  assert.deepEqual(l.sets.find((s: any) => s.top[0].name === 'a').by.sort(), [1, 2]); assert.deepEqual(l.sets.find((s: any) => s.top[0].name === 'built').scripts, ['built'])
  const a = l.sets.find((s: any) => s.top[0].name === 'a')
  assert.equal((await w.call('DELETE', `/packages/${a.id}`)).sets.length, l.sets.length - 1); assert.equal((await w.call('DELETE', `/packages/${a.id}`)).status, 404)
  assert.equal((await w.call('DELETE', '/packages/..%2f')).status, 404)
})

test('a browser is asked for with its size, also by one with the internet, and is then there for all', async (t) => {
  const w = await world(t)
  assert.match((await w.use(1, { browser: true })).error, /live on this computer/)
  await w.without(2, { internet: true }); await w.without(3, { internet: false })
  assert.equal((await w.use(2, { browser: true })).state, 'waiting'); assert.equal(w.packs.ran.length, 0)
  const card = await w.card()
  assert.equal(card.permit.title, 'use a browser, 160 MB to download'); assert.equal(card.permit.always, false); assert.match(card.permit.can[0], /160 MB to download, 440 MB on this computer/); assert.match(card.permit.not, /without it can only open pages of its own/)
  assert.equal((await w.call('POST', `/needs/${card.id}`, { yes: true })).status, 200)
  const r = await w.until(async () => { const x = await w.use(2, { browser: true }); return x.state === 'ready' ? x : null })
  assert.match(r.sets[0].path, /^\/opt\/packages\/browser\/[0-9a-f]{16}$/)
  assert.equal((await w.use(3, { browser: true })).state, 'ready', 'it is here'); assert.equal(w.packs.ran.length, 1)
})

test('a free voice is asked for once: the person chooses which, and then it is there for all', async (t) => {
  const w = await world(t)
  assert.match((await w.use(1, { voice: 'en' })).error, /live on this computer/)
  await w.without(2, { internet: true }); await w.without(3, { internet: false })
  assert.match((await w.use(2, { voice: 'fr' })).error, /English \(en\), German \(de\), Russian \(ru\)/); assert.match((await w.use(2, { voice: 'en', npm: ['a'] })).error, /the voice alone/)
  assert.equal((await w.use(2, { voice: 'en' })).state, 'waiting'); assert.equal(w.packs.ran.length, 0, 'also one with the internet waits for the yes')
  const card = await w.card()
  assert.equal(card.permit.title, 'use a free voice'); assert.equal(card.permit.voices.first, 'joe'); assert.deepEqual(card.permit.voices.list.map((v: any) => [v.id, !!v.fits]), [['joe', true], ['linda', true], ['cori', true], ['thorsten', false], ['kerstin', false], ['denis', false]])
  assert.match(card.permit.voices.list[0].card, /^https:\/\/huggingface\.co\/rhasspy\/piper-voices\/blob\/[0-9a-f]{40}\/en\/en_US\/joe\/medium\/MODEL_CARD$/)
  assert.equal((await w.call('POST', `/needs/${card.id}`, { yes: true, choice: 'lessac' })).status, 400); assert.ok(await w.card(), 'it still waits')
  assert.equal((await w.call('POST', `/needs/${card.id}`, { yes: true, choice: 'cori' })).status, 200)
  const r = await w.until(async () => { const x = await w.use(2, { voice: 'en' }); return x.state === 'ready' ? x : null })
  assert.match(r.sets[0].path, /^\/opt\/packages\/voice\/[0-9a-f]{16}$/); assert.deepEqual(r.sets[0].voice, { id: 'cori', name: 'Cori', language: 'English' })
  const n = w.packs.ran.length
  assert.equal((await w.use(3, { voice: 'en' })).state, 'ready', 'it is here'); assert.equal(w.packs.ran.length, n)
  // another language is another question; its program is here already
  assert.equal((await w.use(3, { voice: 'de' })).state, 'waiting')
  assert.equal((await w.call('POST', `/needs/${(await w.card()).id}`, { yes: true })).status, 200)
  const de = await w.until(async () => { const x = await w.use(3, { voice: 'de' }); return x.state === 'ready' ? x : null })
  assert.deepEqual(de.sets[0].voice, { id: 'thorsten', name: 'Thorsten', language: 'German', speaker: 4 }); assert.equal(w.packs.ran.filter((x) => x.includes('--dry-run')).length, 1)
  // what comes with other bytes is not kept
  w.packs.voice.model = 'another'
  assert.equal((await w.use(3, { voice: 'ru' })).state, 'waiting')
  await w.call('POST', `/needs/${(await w.card()).id}`, { yes: true })
  assert.match((await w.until(async () => { const x = await w.use(3, { voice: 'ru' }); return x.error ? x : null })).error, /not the voice that was asked for/)
})

test('a no is a no, one that can’t start programs gets none, and what fails says why', async (t) => {
  const w = await world(t)
  await w.without(2, { internet: false })
  assert.equal((await w.use(2, { npm: ['b'] })).state, 'waiting')
  assert.equal((await w.call('POST', `/needs/${(await w.card()).id}`, { yes: false })).status, 200)
  assert.equal((await w.use(2, { npm: ['b'] })).status, 403); assert.equal((await w.use(2, { npm: ['c'] })).state, 'waiting', 'a no to one is none to another')
  await w.without(2, { commands: false })
  assert.match((await w.use(2, { npm: ['c'] })).error, /can’t start programs/)
  assert.match((await w.use(1, { npm: ['https://evil.example/x.tgz'] })).error, /Only names and versions/)
  w.packs.npm.fail = 'npm error 404 Not Found - GET https://registry.npmjs.org/nothere'
  assert.match((await w.use(1, { npm: ['nothere'] })).error, /no such package/)
  // the pages have no way around the yes
  assert.equal((await w.call('POST', '/packages', { npm: ['x'] })).status, 404)
})
