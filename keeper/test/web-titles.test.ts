import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { makeWorld, PASSWORD } from './fixtures/seed.ts'
import { titleOf } from '../src/web.ts'

async function login(base: string) {
  const r = await fetch(base + '/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: PASSWORD }) })
  return r.headers.get('set-cookie')!.split(';')[0]!
}

test('a title is its own, or the first line of the note cut to 60 characters', () => {
  assert.equal(titleOf('  Mended my face ', 'note'), 'Mended my face')
  assert.equal(titleOf(null, 'Read about tides.\nThen slept.'), 'Read about tides.')
  assert.equal(titleOf('', 'x'.repeat(100)), 'x'.repeat(59) + '…')
  assert.equal(titleOf(null, null), null)
  assert.equal(titleOf(null, '  \n  '), null)
})

test('wakes carry a title in today, week, the list and one wake; older brains without the column fall back', async () => {
  const w = await makeWorld()
  try {
    const db = new DatabaseSync(w.brainPath)
    db.prepare("UPDATE wakes SET title = 'Tide tables' WHERE id = 2").run()
    db.close()
    const cookie = await login(w.base)
    const get = async (p: string) => (await (await fetch(w.base + p, { headers: { cookie } })).json()) as any
    const byId = (ws: any[]) => new Map(ws.map((x) => [x.id, x.title]))
    const week = byId((await get('/api/week')).wakes)
    assert.equal(week.get(2), 'Tide tables')
    assert.equal(week.get(3), 'Answered the owner and went back to rest.')
    assert.equal(byId((await get('/api/today')).wakes).get(2), 'Tide tables')
    assert.equal(byId((await get('/api/wakes')).wakes).get(1), 'I looked around the garden and wrote down what I saw.')
    assert.equal((await get('/api/wakes/2')).wake.title, 'Tide tables')
    const old = new DatabaseSync(w.brainPath)
    old.exec('ALTER TABLE wakes DROP COLUMN title')
    old.close()
    assert.equal(byId((await get('/api/week')).wakes).get(2), 'Read about tide tables. Wondering how the moon decides.')
    assert.equal((await get('/api/wakes/2')).wake.title, 'Read about tide tables. Wondering how the moon decides.')
  } finally { await w.close() }
})

test('one wake carries its thread', async () => {
  const w = await makeWorld()
  try {
    const cookie = await login(w.base)
    const r = (await (await fetch(w.base + '/api/wakes/2', { headers: { cookie } })).json()) as any
    assert.deepEqual(r.thread.map((i: any) => i.kind), ['thought', 'tools', 'thought'])
    assert.equal(r.thread[1].summary, '1 memory action')
    assert.ok(Array.isArray(r.events))
  } finally { await w.close() }
})
