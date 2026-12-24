import { test } from 'node:test'
import assert from 'node:assert/strict'
import { makeWorld, PASSWORD, T0 } from './fixtures/seed.ts'

const DAY = 86_400_000

test('all that is on its mind, in parts, with when each was used and when it goes', async () => {
  const w = await makeWorld()
  try {
    const db = w.brain()
    db.exec('PRAGMA foreign_keys = OFF; DELETE FROM links; DELETE FROM derived_from; DELETE FROM wake_uses; DELETE FROM nodes')
    const put = db.prepare("INSERT INTO nodes (id, kind, text, created_at, strength, archived, archived_at, last_used_at) VALUES (?, 'episode', ?, ?, ?, ?, ?, ?)")
    for (let i = 1; i <= 320; i++) put.run(i, `thing ${i}`, T0 - 5 * DAY, i <= 20 ? 0.2 : 0.9, 0, null, i === 1 ? T0 - DAY : null)
    put.run(400, 'thing put away', T0 - 5 * DAY, 0.05, 1, T0 - DAY, null)
    const link = db.prepare("INSERT INTO links (from_node, to_node, kind, weight, created_at) VALUES (?, ?, 'associated', 1, ?)")
    link.run(2, 319, T0); link.run(3, 400, T0)
    db.close()
    const cookie = (await fetch(w.base + '/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: PASSWORD }) })).headers.get('set-cookie')!.split(';')[0]!
    const get = async (q: string) => (await fetch(`${w.base}/api/brain?${q}`, { headers: { cookie } })).json() as Promise<any>

    const strongest = await get('')
    assert.deepEqual([strongest.nodes.length, 'total' in strongest, strongest.nodes.some((n: any) => n.id === 1)], [300, false, false], 'as before: the strongest')
    const one = await get('live=1&limit=300')
    assert.deepEqual([one.nodes.length, one.nodes[0].id, one.total, one.next], [300, 1, 320, 300])
    const two = await get(`live=1&after=${one.next}`)
    assert.deepEqual([two.nodes.map((n: any) => n.id), two.total, two.next], [Array.from({ length: 20 }, (_, i) => 301 + i), 320, null])
    // the other end of a link can be in another part; what was put away is in none
    assert.deepEqual([one.links.map((l: any) => [l.from, l.to]), two.links], [[[2, 319]], []])
    // half as strong after ten days, and put away at a tenth
    assert.deepEqual([one.nodes[0].lastUsedAt, one.nodes[0].goesAt], [T0 - DAY, T0 + 9 * DAY])
    assert.deepEqual([one.nodes[1].lastUsedAt, one.nodes[1].goesAt, 'base' in one.nodes[1]], [null, T0 + 5 * DAY, false])
    assert.equal((await get('q=put away')).nodes.find((n: any) => n.id === 400).goesAt, null)
    const found = await get('live=1&q=thing 31&limit=5')
    // a search brings what is linked to a hit too, as it always did
    assert.deepEqual([found.total, found.nodes.map((n: any) => n.id), found.next], [12, [2, 31, 310, 311, 312], 312])
  } finally { await w.close() }
})
