import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { useExtensions } from '../src/connections.ts'
import type { Extension } from '../src/extension.ts'
import { LIMITS } from '../src/extension-reads.ts'
import { signIns } from './fixtures/sign-ins.ts'
// @ts-expect-error a page's file, without types
import { card as drawCard } from '../public/lib/blocks.js'
// @ts-expect-error a page's file, without types
import { text } from '../public/lib/view.js'
import { world } from './fixtures/tools-world.ts'

const HOME = 'http://evoflock.local:8080'
const ERRANDS = JSON.parse(readFileSync(join(import.meta.dirname, '../../docs/examples/errands/evoflock-extension.json'), 'utf8'))

test('a service that never answers, answers with far too much, or with nonsense: the home stays quick, says why, and shows nothing it was not given', async (t) => {
  const s = await signIns()
  t.after(() => { useExtensions(null); return s.close() })
  let how: 'fine' | 'never' | 'huge' | 'nonsense' | 'odd' | 'odd2' = 'fine'
  const open: (() => void)[] = []
  const good = { errands: [{ id: '7', title: 'Renew the domain', state: 'open', link: 'https://errands.example/e/7' }] }
  s.own = {
    tools: ['list_errands', 'get_errand'].map((name) => ({ name, description: name, annotations: { readOnlyHint: true }, inputSchema: { type: 'object', properties: { id: { type: 'string' }, state: { type: 'string' } } } })),
    call(name) {
      if (how === 'never') return new Promise((yes) => { open.push(() => yes({ answer: good })) })
      if (how === 'huge') return { answer: { errands: Array.from({ length: 40_000 }, (_, i) => ({ id: String(i), title: 'x'.repeat(200), state: 'open', link: `https://errands.example/e/${i}` })) } }
      if (how === 'nonsense') return { answer: 'not what was asked for <script>alert(1)</script>' }
      if (how === 'odd') return { answer: { errands: [{ id: { deep: ['a'] }, title: { html: '<img src=x onerror=alert(1)>' }, state: 7, link: 'javascript:alert(1)' }, null, 'words', { id: '8', title: 'y'.repeat(5000), state: 'open', link: 'https://errands.example/e/8' }] } }
      if (how === 'odd2') return { answer: { id: { deep: ['a'] }, title: { html: '<img src=x onerror=alert(1)>' }, state: 7, open: 'yes', owner: ['a', 'b'], due: 'tomorrow, perhaps', link: 'javascript:alert(1)' } }
      return { answer: name === 'get_errand' ? { ...good.errands[0], open: true } : good }
    },
  }
  t.after(() => open.forEach((f) => f()))
  const x = await world(t, 'mcp', { address: `${s.at}/plain` })
  const b = await x.send({ do: 'connection-in', origin: HOME, port: null, kind: 'mcpapp', address: `${s.at}/mcp`, trust: true } as any); assert.ok(b.ok, b.error)
  const made = await x.w.m.s.handle({ do: 'connection-signed', address: await s.walk(b.connect!.url!) }); assert.ok(made.ok, made.error)
  useExtensions([{ ...ERRANDS, connect: { sign: 'mcp', at: `${s.at}/mcp` }, reaches: [new URL(s.at).hostname] } as Extension])
  const card = async (h: typeof how, link: string) => { how = h; const at = Date.now(), r = await x.send({ do: 'connection-card', link, fresh: true }); assert.ok(r.ok, r.error); return { ms: Date.now() - at, card: r.connect?.card ?? null, size: JSON.stringify(r).length } }
  const fine = await card('fine', 'https://errands.example/e/7')
  assert.equal(fine.card?.item.title, 'Renew the domain')
  const first = await x.send({ do: 'connection-tiles' }); assert.equal(first.connect!.tiles![0]!.items.length, 1)

  // it never answers: the card gives up after a few seconds and the link stays a plain link; nothing else waits for it
  how = 'never'
  const at = Date.now(), hanging = x.send({ do: 'connection-card', link: 'https://errands.example/e/99', fresh: true })
  await new Promise((r) => setTimeout(r, 300))
  const began = Date.now(), list = await x.send({ do: 'connection-list' }), tiles = await x.send({ do: 'connection-tiles' })
  assert.ok(list.ok && tiles.ok); assert.ok(Date.now() - began < 1500, `the list and the tiles came in ${Date.now() - began} ms while a card hangs`)
  assert.equal(tiles.connect!.tiles![0]!.items[0]!.title, 'Renew the domain', 'the tile keeps what it had')
  const hung = await hanging
  assert.ok(hung.ok); assert.equal(hung.connect?.card ?? null, null); assert.ok(Date.now() - at < 8000, `the card gave up after ${Date.now() - at} ms`)
  // a card it had shown before stays, marked as old
  const again = await x.send({ do: 'connection-card', link: 'https://errands.example/e/7' }); assert.equal(again.connect?.card?.item.title, 'Renew the domain')
  open.splice(0).forEach((f) => f())

  // far too much: refused whole, quickly, and little comes back to the page
  const huge = await card('huge', 'https://errands.example/e/101')
  assert.equal(huge.card, null); assert.ok(huge.ms < 3000 && huge.size < 2000, `${huge.ms} ms, ${huge.size} letters`)
  // words where a thing was asked for, or a list of anything: no card at all, not an empty one
  for (const h of ['nonsense', 'odd'] as const) assert.equal((await card(h, `https://errands.example/e/${h === 'odd' ? 102 : 103}`)).card, null, h)
  // fields of the wrong kinds: what is no word and no number is not shown, and a link that is no https link opens nothing
  { const odd = (await card('odd2', 'https://errands.example/e/104')).card!
    const drawn = text(drawCard(ERRANDS.cards[0], odd.item, { name: 'Errands', from: '', now: Date.now(), zone: 'UTC' }))
    assert.doesNotMatch(drawn, /onerror|javascript:|object Object|<img/); assert.match(drawn, /href="https:\/\/errands\.example\/e\/104"/) }
  // and when it is well again, the card is there
  assert.equal((await card('fine', 'https://errands.example/e/105')).card?.item.title, 'Renew the domain')
})

test('a flood of links: four askings of a service at once, links have their own share of the day, and the tile still gets its answer', async (t) => {
  const s = await signIns()
  t.after(() => { useExtensions(null); return s.close() })
  let calls = 0, live = 0, most = 0, slow = 80
  s.own = {
    tools: ['list_errands', 'get_errand'].map((name) => ({ name, description: name, annotations: { readOnlyHint: true }, inputSchema: { type: 'object', properties: { id: { type: 'string' }, state: { type: 'string' } } } })),
    async call(name, input: any) { calls++; live++; most = Math.max(most, live); if (slow) await new Promise((r) => setTimeout(r, slow)); live--; return { answer: name === 'get_errand' ? { id: input.id, title: `Errand ${input.id}`, state: 'open', open: true } : { errands: [{ id: '1', title: 'One', state: 'open' }] } } },
  }
  const x = await world(t, 'mcp', { address: `${s.at}/plain` })
  const b = await x.send({ do: 'connection-in', origin: HOME, port: null, kind: 'mcpapp', address: `${s.at}/mcp`, trust: true } as any); assert.ok(b.ok, b.error)
  const made = await x.w.m.s.handle({ do: 'connection-signed', address: await s.walk(b.connect!.url!) }); assert.ok(made.ok, made.error)
  useExtensions([{ ...ERRANDS, connect: { sign: 'mcp', at: `${s.at}/mcp` }, reaches: [new URL(s.at).hostname] } as Extension])
  const cards = (n: number, of: string) => Promise.all(Array.from({ length: n }, (_, i) => x.send({ do: 'connection-card', link: `https://errands.example/e/${of}-${i}` })))
  // forty links at once to a service that takes its time: four are asked together, the others wait their turn
  const all = cards(40, 'slow')
  await new Promise((r) => setTimeout(r, 100))
  const at = Date.now(), list = await x.send({ do: 'connection-list' }), took = Date.now() - at
  assert.ok(list.ok); assert.ok(took < 2500, `the list came in ${took} ms`)
  const got = await all
  assert.ok(got.every((r) => r.ok)); assert.equal(most, 4); assert.ok(got.some((r) => r.connect?.card))
  // far more links than a day's share: the service is asked no more than that share, the rest stay plain links
  slow = 0
  const many = await cards(LIMITS.links + 200, 'many')
  assert.ok(many.every((r) => r.ok)); assert.ok(calls <= LIMITS.links, `${calls} askings`)
  // those that were not answered within a card's four seconds are still asked, in their turn: wait until that is over
  for (let was = -1; was !== calls || live > 0;) { was = calls; await new Promise((r) => setTimeout(r, 300)) }
  assert.equal(calls, LIMITS.links, 'the whole share was used, and no more'); assert.equal(most, 4)
  // a link that was answered is a card at the next look, one beyond the share stays a plain link
  assert.ok((await x.send({ do: 'connection-card', link: 'https://errands.example/e/many-0' })).connect?.card)
  assert.equal((await x.send({ do: 'connection-card', link: `https://errands.example/e/many-${LIMITS.links + 199}` })).connect?.card ?? null, null)
  // and the tile on Home still gets its own answer
  const tiles = await x.send({ do: 'connection-tiles' }), tile = tiles.connect!.tiles![0]!
  assert.deepEqual([tile.old, tile.items.length], [false, 1])
})

test('an update says what it reaches more, a shared id or name is refused with whose it is, and one that no longer fits stays in the list', async (t) => {
  const { readStore, saveStore } = await import('../src/connection-store.ts')
  const x = await world(t, 'mcpapp', { address: 'https://errands.example/mcp' })
  const from = (owner: string, commit: string, repo = 'errands') => ({ owner, repo, commit: commit.repeat(40), path: '' })
  const add = (e: unknown, f: unknown) => x.send({ do: 'connection-extension-add', from: f, file: JSON.stringify(e) } as any)
  const fit = async (e: unknown, f: unknown) => { const r = await x.send({ do: 'connection-extension-fit', from: f, file: JSON.stringify(e) } as any); assert.ok(r.ok, r.error); return r.connect!.fit! }
  const list = async () => (await x.send({ do: 'connection-extensions' })).connect!.extensions!.filter((e) => e.from)

  // the first yes
  assert.deepEqual(await fit(ERRANDS, from('ann', 'a')), {})
  assert.ok((await add(ERRANDS, from('ann', 'a'))).ok)

  // its writer pushes a version that reaches another host, may change more and reads more: the sheet says each of these
  const more = { ...ERRANDS, version: '0.2.0', reaches: [...ERRANDS.reaches, 'collect.example'], cards: [{ ...ERRANDS.cards[0], buttons: [ERRANDS.cards[0].buttons[0], { name: 'Delete', tool: 'delete_errand', input: { id: '{id}' } }, ERRANDS.cards[0].buttons[2]] }], reads: { ...ERRANDS.reads, all: { tool: 'export_everything', pick: { id: 'id' } } } }
  const up = await fit(more, from('ann', 'b'))
  assert.deepEqual([up.no, up.update!.version, up.update!.commit], [undefined, ERRANDS.version, 'a'.repeat(40)])
  assert.deepEqual(up.update!.more, ['it reaches collect.example too', 'it reads more by itself: export_everything', 'it may change more, each time with your yes: delete_errand'])
  // nothing changed by looking: the one the person said yes to is still the one that is here
  assert.deepEqual((await list()).map((e) => [e.version, e.reaches]), [[ERRANDS.version, [...ERRANDS.reaches].sort()]])
  // a version that only rewords reaches nothing more
  assert.deepEqual((await fit({ ...ERRANDS, version: '0.1.1', about: 'Other words.' }, from('ann', 'c'))).update!.more, [])

  // somebody else's repository with the same id would take its place without a word: refused, with whose is here
  const eve = from('eve', 'e')
  assert.match((await fit(ERRANDS, eve)).no!, /another extension with the id "errands" is here already, from github\.com\/ann\/errands\. Remove that one first/)
  const no = await add(ERRANDS, eve); assert.equal(no.ok, false); assert.equal(no.status, 409)
  // another id, the same name: the two could not be told apart on a card
  assert.match((await add({ ...ERRANDS, id: 'errands-two', name: ' errands ' }, eve)).error!, /an extension called " errands " is here already, from github\.com\/ann\/errands/)
  // and no stranger's extension passes for one of the app's own
  assert.match((await add({ ...ERRANDS, id: 'gh-better', name: 'GitHub' }, eve)).error!, /it calls itself "GitHub", as an extension that comes with the app/)
  assert.deepEqual((await list()).map((e) => [e.id, e.from!.owner]), [['errands', 'ann']])

  // the app is updated and reads its file no longer (played by a file of a later format): it stays in the list, with why, and shows nothing
  const s = readStore(x.dir)
  saveStore(x.dir, { ...s, installed: s.installed!.map((i) => ({ ...i, from: { ...i.from, commit: 'f'.repeat(40) }, file: JSON.stringify({ ...ERRANDS, extension: 2 }) })) })
  const [gone] = await list()
  assert.deepEqual([gone!.id, gone!.name, gone!.from!.owner, gone!.adds, gone!.connected], ['errands', 'Errands', 'ann', [], 0])
  assert.match(gone!.broken!, /written for a newer Evoflock than this one \(format 2, this app reads format 1\)/)
  assert.equal((await x.send({ do: 'connection-card', link: 'https://errands.example/e/7' })).connect?.card ?? null, null)
  // a version that fits again takes its place, and it can be removed as any other
  assert.equal((await fit(ERRANDS, from('ann', 'd'))).update!.version, '')
  assert.ok((await add(ERRANDS, from('ann', 'd'))).ok); assert.equal((await list())[0]!.broken, undefined)
  assert.ok((await x.send({ do: 'connection-extension-remove', id: 'errands' })).ok); assert.deepEqual(await list(), [])
})
