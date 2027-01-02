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
  let calls = 0, live = 0, most = 0, slow = 300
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
  assert.ok(list.ok); assert.ok(took < 1000, `the list came in ${took} ms`)
  const got = await all
  assert.ok(got.every((r) => r.ok)); assert.equal(most, 4); assert.equal(got.filter((r) => r.connect?.card).length, 40)
  // far more links than a day's share: the service is asked no more than that share, the rest stay plain links
  slow = 0
  const many = await cards(LIMITS.links + 200, 'many')
  assert.ok(many.every((r) => r.ok)); assert.ok(calls <= LIMITS.links, `${calls} askings`)
  assert.equal(many.filter((r) => r.connect?.card).length, LIMITS.links - 40)
  // and the tile on Home still gets its own answer
  const tiles = await x.send({ do: 'connection-tiles' }), tile = tiles.connect!.tiles![0]!
  assert.deepEqual([tile.old, tile.items.length], [false, 1])
})
