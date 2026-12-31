import { test } from 'node:test'
import assert from 'node:assert/strict'
import { useExtensions } from '../src/connections.ts'
import { problems, type Extension } from '../src/extension.ts'
import { signIns } from './fixtures/sign-ins.ts'
import { plain, world } from './fixtures/tools-world.ts'

const HOME = 'http://evoflock.local:8080'

test('a link becomes the card of a signed-in service: asked where its key is, only by looking, and gone with the connection', async (t) => {
  const s = await signIns()
  t.after(() => { useExtensions(null); return s.close() })
  const x = await world(t, 'mcp', { address: `${s.at}/plain` })
  const b = await x.send({ do: 'connection-in', origin: HOME, port: null, kind: 'notionapp' }); assert.ok(b.ok, b.error)
  const made = await x.w.m.s.handle({ do: 'connection-signed', address: await s.walk(b.connect!.url!) }); assert.ok(made.ok, made.error)
  const id = made.connect!.about!.id
  const extension = { extension: 1, id: 'pages', name: 'Pages', version: '1.0.0', maker: 'A test', connect: { sign: 'mcp', at: `${s.at}/mcp` }, reaches: [new URL(s.at).hostname], guide: 'Pages of a stand-in.',
    reads: { page: { tool: 'search', input: { q: '{id}' }, pick: { title: 'title' } } }, cards: [{ link: 'https://pages.example/p/{id}', read: 'page', show: [{ title: '{title}' }] }] } as unknown as Extension
  // a stand-in lives at http, which a real extension may not name: everything else of it holds
  assert.deepEqual(problems(extension).map((p) => p.at).filter((at) => !/^connect|^reaches/.test(at)), [])
  useExtensions([extension])
  const card = async (link: string, fresh = false) => { const r = await x.send({ do: 'connection-card', link, ...(fresh ? { fresh } : {}) }); assert.ok(r.ok, r.error); plain(r); return r.connect!.card }
  const got = (await card('https://pages.example/p/tide-clock'))!
  assert.deepEqual([got.extension, got.name, got.card, got.connection.id, got.connection.name, got.item.id, got.item.link, got.old], ['pages', 'Pages', 0, id, 'Notion', 'tide-clock', 'https://pages.example/p/tide-clock', false])
  assert.deepEqual([got.show, got.buttons], [[{ title: '{title}' }], []])
  // a link of nothing that is connected, and one that only looks like it
  assert.equal(await card('https://elsewhere.example/p/tide-clock'), null)
  assert.equal(await card('http://pages.example/p/tide-clock'), null)
  assert.equal((await x.send({ do: 'connection-card', link: 7 })).ok, false)
  // the plain tool server beside it is not Notion's: an address decides, not a kind
  assert.equal(got.connection.id === x.id, false)
  // removed: nothing of it is left, and its links are plain links again
  assert.ok((await x.send({ do: 'connection-remove', id })).ok)
  assert.equal(await card('https://pages.example/p/tide-clock'), null)
})
