import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { changed, factsOf, moves, readStamp, stampOf, steady, type Facts } from '../src/steady.ts'
import { writeIndex } from '../src/version-list.ts'
import { createBrain, makeWorld, PASSWORD } from './fixtures/seed.ts'

const free: Facts = { who: ['I am Alba.', '', '', 'Alba', 'belief: tests come first'], lock: null, onCall: false, model: { via: 'relay', name: 'Qwen 3', model: 'qwen3:8b', deep: null }, reach: { internet: true, commands: true } }
const kept: Facts = { ...free, lock: { how: 'all', version: 'brain-1.db' }, onCall: true, reach: { internet: false, commands: false } }
const fixedOf = (f: Facts) => steady(f, 5).parts.filter((p) => p.fixed).map((p) => p.key)

test('one that lives freely has only its model fixed, and one that is kept whole, on call and without the internet has all', () => {
  assert.deepEqual(fixedOf(free), ['model'])
  assert.deepEqual(fixedOf(kept), ['who', 'memory', 'model', 'reach', 'code'])
  const s = steady(kept, 5)
  assert.equal(s.fixed, 5)
  assert.match(s.mark!, /^[0-9a-f]{4}-[0-9a-f]{4}$/)
  // what no setting fixes is said all the same
  assert.equal(s.open.length, 3)
  assert.match(s.open[0]!, /model can answer the same question in other words/)
  // its home can be kept too only when its whole mind is, on call; then other files are said to stay
  assert.deepEqual([s.home, steady(free, 5).home, steady({ ...kept, lock: { ...kept.lock!, home: true } }, 5).home], [false, null, true])
  assert.match(s.open[1]!, /^Files in its home/)
  const withHome = steady({ ...kept, lock: { ...kept.lock!, home: true } }, 5)
  assert.match(withHome.open[1]!, /outside its home folder/)
  assert.match(withHome.parts[1]!.line, /the same files in its home folder/)
  assert.notEqual(withHome.mark, s.mark)
  // every part that is not fixed says what would fix it, and where
  for (const p of steady(free, 5).parts) assert.equal(p.fixed, p.fix === undefined, p.key)
})

test('who it is can be kept while it still remembers, and a whole mind is the same for every job only on call', () => {
  assert.deepEqual(fixedOf({ ...free, lock: { how: 'self', version: 'v' } }), ['who', 'model'])
  assert.deepEqual(fixedOf({ ...free, lock: { how: 'all', version: 'v' } }), ['who', 'model'])
  assert.match(steady({ ...free, lock: { how: 'all', version: 'v' } }, 5).parts[1]!.line, /second job on the same day/)
  assert.deepEqual(fixedOf({ ...free, lock: { how: 'all', version: 'v' }, onCall: true }), ['who', 'memory', 'model'])
})

test('a name that its maker moves is not a fixed model, nor is a second, stronger one', () => {
  for (const m of ['opus', 'Sonnet', 'gpt-5-latest', 'openrouter/auto', 'llama3:latest']) assert.equal(moves(m), true, m)
  for (const m of ['claude-opus-4-1-20250805', 'qwen3:8b', 'gpt-4o-2024-08-06', 'automaton-1']) assert.equal(moves(m), false, m)
  assert.deepEqual(fixedOf({ ...kept, model: { via: 'claude', name: 'Its model', model: 'opus', deep: null } }), ['who', 'memory', 'reach', 'code'])
  const two = steady({ ...kept, model: { via: 'relay', name: 'Small', model: 'small-1', deep: 'big-1' } }, 5).parts[2]!
  assert.equal(two.fixed, false)
  assert.match(two.line, /decides by itself when to take the stronger model/)
  // the same one named twice is one
  assert.equal(steady({ ...kept, model: { via: 'relay', name: 'Small', model: 'small-1', deep: 'small-1' } }, 5).parts[2]!.fixed, true)
})

test('the mark stays while nothing changes, and says which part did when one does', () => {
  const a = steady(kept, 5), b = steady(kept, 9_000)
  assert.equal(a.mark, b.mark)
  const other = steady({ ...kept, model: { ...kept.model!, model: 'qwen3:14b' } }, 5)
  assert.notEqual(other.mark, a.mark)
  assert.deepEqual(changed(stampOf(a), stampOf(other)), ['model'])
  assert.deepEqual(changed(stampOf(a), stampOf(steady({ ...kept, lock: { how: 'all', version: 'brain-2.db' } }, 5))), ['who', 'memory'])
  assert.deepEqual(changed(stampOf(a), stampOf(b)), [])
  // one that is not kept is another one as soon as it believes something else
  assert.deepEqual(changed(stampOf(steady(free, 5)), stampOf(steady({ ...free, who: [...free.who!, 'belief: ship on Fridays'] }, 5))), ['who'])
  assert.equal(changed(null, stampOf(a)), null)
  // a stamp survives being written down, and what is no stamp is none
  assert.deepEqual(readStamp(JSON.stringify(stampOf(a))), stampOf(a))
  for (const bad of [null, '', '{', '{"mark":1}', '{"mark":"x","parts":{"who":"a"}}']) assert.equal(readStamp(bad), null)
})

test('without what cannot be read there is no mark', () => {
  assert.equal(steady({ ...kept, reach: null }, 5).mark, null)
  assert.equal(steady({ ...kept, model: null }, 5).mark, null)
  assert.equal(steady({ ...free, who: null }, 5).mark, null)
  // kept as a version, its mind need not be read
  assert.notEqual(steady({ ...kept, who: null }, 5).mark, null)
})

function house(): { dir: string; brain: string; backups: string } {
  const dir = mkdtempSync(join(tmpdir(), 'steady-')), brain = join(dir, 'brain.db'), backups = join(dir, 'backups')
  mkdirSync(backups); mkdirSync(join(dir, 'control'))
  const db = createBrain(brain)
  db.exec(`INSERT INTO wakes (id, reason, started_at, status) VALUES (1, 'timer', 1, 'done');
    INSERT INTO identity (version, text, created_at) VALUES (1, 'I was.', 1), (2, 'I am Alba.', 2);
    INSERT INTO nodes (kind, text, created_at) VALUES ('belief', 'tests come first', 1), ('skill', 'reads contracts', 1), ('episode', 'a walk', 1);
    INSERT INTO nodes (kind, text, created_at, archived) VALUES ('belief', 'long ago', 1, 1);
    INSERT INTO state (key, value) VALUES ('name', 'Alba')`)
  db.close()
  return { dir, brain, backups }
}

test('what it is is read from its brain, its versions and its settings', () => {
  const h = house(), reach = { internet: true, commands: true }
  const f = factsOf({ brain: h.brain, data: h.dir, backups: h.backups, reach })
  // the newest description, what it believes and can do; not what it did, nor what has faded
  assert.deepEqual(f.who, ['I am Alba.', '', '', 'Alba', 'belief: tests come first', 'skill: reads contracts'])
  // it woke, and nobody gave it a model: the short names of its settings
  assert.deepEqual(f.model, { via: 'claude', name: 'Its model', model: 'opus', deep: null })
  assert.deepEqual([f.lock, f.onCall], [null, false])
  writeFileSync(join(h.dir, 'control', 'limits.json'), JSON.stringify({ onCall: true, models: { routine: 'claude-x-20260101', deep: 'opus' } }))
  writeIndex(h.backups, { head: null, versions: {}, forgotten: [], locked: { id: 'brain-7.db', how: 'all', at: 3 } })
  const g = factsOf({ brain: h.brain, data: h.dir, backups: h.backups, reach })
  assert.deepEqual([g.lock, g.onCall, g.model], [{ how: 'all', version: 'brain-7.db' }, true, { via: 'claude', name: 'Its model', model: 'claude-x-20260101', deep: 'opus' }])
  // on its own nobody writes to it
  writeFileSync(join(h.dir, 'life.json'), JSON.stringify({ mode: 'alone' }))
  assert.equal(factsOf({ brain: h.brain, data: h.dir, reach }).onCall, false)
})

test('the model its engine holds counts before its settings, and a file that is a link says nothing', () => {
  const h = house()
  const db = createBrain(join(h.dir, 'other.db'))
  db.exec(`INSERT INTO state (key, value) VALUES ('mind', '${JSON.stringify({ via: 'relay', name: 'Qwen 3', model: 'qwen3:8b', deep: null })}')`)
  db.close()
  assert.deepEqual(factsOf({ brain: join(h.dir, 'other.db'), data: h.dir, reach: null }).model, { via: 'relay', name: 'Qwen 3', model: 'qwen3:8b', deep: null })
  writeFileSync(join(h.dir, 'elsewhere.json'), JSON.stringify({ onCall: true }))
  symlinkSync(join(h.dir, 'elsewhere.json'), join(h.dir, 'control', 'limits.json'))
  assert.equal(factsOf({ brain: h.brain, data: h.dir, reach: null }).onCall, false)
  // no brain: nothing is known, and nothing is thrown
  const none = factsOf({ brain: join(h.dir, 'none.db'), data: h.dir, reach: null })
  assert.deepEqual([none.who, none.model], [null, null])
  assert.equal(steady(none, 1).mark, null)
})

test('the page is told how steady its creature is', async () => {
  const w = await makeWorld()
  try {
    assert.equal((await fetch(w.base + '/api/steady')).status, 401)
    const login = await fetch(w.base + '/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: PASSWORD }) })
    const cookie = login.headers.get('set-cookie')!.split(';')[0]!
    const ask = async () => await (await fetch(w.base + '/api/steady', { headers: { cookie } })).json() as { mark: string | null; fixed: number; parts: { key: string; fixed: boolean }[]; open: string[] }
    w.reply.next = { ok: true, bounds: { internet: false, commands: true, bare: true, unable: {}, doubts: [] } } as any
    const s = await ask()
    assert.deepEqual(w.sent, [{ do: 'bounds-get' }])
    assert.deepEqual(s.parts.map((p) => [p.key, p.fixed]), [['who', false], ['memory', false], ['model', false], ['reach', true], ['code', false]])
    assert.match(s.mark!, /^[0-9a-f]{4}-[0-9a-f]{4}$/)
    assert.equal((await ask()).mark, s.mark)
    // where nothing can be switched off it has everything; when the helper is away, nobody can say
    w.reply.next = { ok: false, status: 409, error: 'nothing can be switched off for creatures on this host' } as any
    assert.deepEqual((await ask()).parts.slice(3).map((p) => p.fixed), [false, false])
    w.reply.next = { ok: false, error: 'helper down' } as any
    assert.equal((await ask()).mark, null)
  } finally { await w.close() }
})

test('a model asked with little chance: the mark and the lines say so, and nothing promises the same answer', () => {
  const plain: Facts = { who: ['I am Alba.'], lock: null, onCall: false, model: { via: 'relay', name: 'Qwen 3', model: 'qwen3:8b', deep: null }, reach: { internet: false, commands: false } }
  const a = steady(plain, 5), b = steady({ ...plain, model: { ...plain.model!, calm: true } }, 5)
  assert.notEqual(a.mark, b.mark)
  assert.match(b.parts[2]!.line, /as little chance as its server takes/)
  assert.match(b.open[0]!, /likely, not certain/)
  assert.doesNotMatch(a.open[0]!, /little chance/)
})
