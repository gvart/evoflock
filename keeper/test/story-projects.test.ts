import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { makeWorld, PASSWORD, T0 } from './fixtures/seed.ts'
import { handle, type Command, type HelperEnv } from '../src/helper.ts'
import { FRESH_MS, stateOf, type StoryGoal } from '../src/story-projects.ts'

const MIN = 60_000, DAY = 24 * 60 * MIN
const goal = (o: Partial<StoryGoal>): StoryGoal => ({ id: 1, text: 'Learn about flamingos', status: 'active', at: T0, steps: [], ...o })

test('a folder has the state of the goal that names it, else that its files are new, else none', () => {
  const p = { name: 'flamingos', title: 'flamingos', lastAt: T0 }
  assert.deepEqual(stateOf(p, [goal({ status: 'done' })], T0), { state: 'done', goal: { id: 1, text: 'Learn about flamingos' } })
  assert.equal(stateOf(p, [goal({ status: 'dropped' })], T0).state, 'dropped')
  assert.equal(stateOf(p, [goal({ text: 'Birds', steps: ['Fill the Flamingos folder'], status: 'done' })], T0).state, 'done', 'a step may name it')
  assert.equal(stateOf({ ...p, name: 'f1', title: 'Pink Birds' }, [goal({ text: 'write "pink birds"', status: 'done' })], T0).state, 'done', 'or its title is named')
  assert.equal(stateOf(p, [goal({ id: 1, status: 'active' }), goal({ id: 2, status: 'done', at: T0 + 1 })], T0).goal!.id, 1, 'one it works on counts first')
  assert.deepEqual(stateOf(p, [goal({ text: 'Learn the piano' })], T0), { state: 'working', goal: null })
  assert.deepEqual(stateOf(p, [], T0 + FRESH_MS + 1), { state: null, goal: null }, 'nobody said it is done, so nor does this')
  assert.equal(stateOf({ ...p, lastAt: T0 + DAY }, [goal({ status: 'done' })], T0 + DAY).state, 'working', 'it went on after it was done')
  assert.equal(stateOf({ ...p, name: 'notes', title: 'notes' }, [goal({ text: 'Keep notes', status: 'done' })], T0).goal, null, 'a word that says nothing')
  assert.equal(stateOf({ ...p, name: 'art', title: 'art' }, [goal({ text: 'Start a party', status: 'done' })], T0).goal, null, 'part of a word is not the word')
})

async function world() {
  const h = join(mkdtempSync(join(tmpdir(), 'sp-')), 'creature')
  const f = (p: string, data: string, at: number) => { mkdirSync(join(h, p, '..'), { recursive: true }); writeFileSync(join(h, p), data); utimesSync(join(h, p), at / 1000, at / 1000) }
  f('home/poems/README.md', '# Night Poems\n\n[![x](y)](z)\n\n- a list\n\nShort *poems* about the [night](n.md),\none a day. More of it here.\n', T0 - 170 * MIN)
  // made with a command, so nothing tells of them but the folders themselves
  f('home/birds/a.txt', 'a', T0 - 299 * MIN)
  f('home/birds/deep/b.txt', 'b', T0 - 115 * MIN)
  f('shop/README', 'x', T0 - 3 * DAY - MIN)
  f('home/.cache/a', 'x', T0)
  f('engine/a', 'x', T0)
  f('home/my-tokens/a', 'x', T0)
  mkdirSync(join(h, 'home/empty'))
  symlinkSync('/etc', join(h, 'home/etc'))
  const env = { dataDir: h, backupDir: h, creatureHome: h, clock: () => 0, service() {}, isEnabled: () => false, owner: { uid: process.getuid!(), gid: process.getgid!() } } as HelperEnv
  const w = await makeWorld({ web: () => ({ send: async (c) => handle(c as Command, env) }) })
  w.log.append({ at: T0 - 170 * MIN, wakeId: 1, source: 'creature', type: 'model-tool_call', payload: { name: 'Write', input: { file_path: '/home/creature/home/poems/README.md', content: 'x' } } })
  const cookie = (await fetch(w.base + '/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: PASSWORD }) })).headers.get('set-cookie')!.split(';')[0]!
  return { w, f, projects: async () => (await (await fetch(w.base + '/api/projects', { headers: { cookie } })).json() as any).projects as any[] }
}

test('Story has the folders made with a command too, with a sentence of its own about each', async () => {
  const { w, f, projects } = await world()
  try {
    const db = w.brain()
    db.prepare("INSERT INTO goals (text, status, created_at, updated_at) VALUES ('Collect birds', 'done', ?, ?)").run(T0 - DAY, T0 - 110 * MIN)
    db.close()
    const all = await projects(), by = Object.fromEntries(all.map((p) => [p.id, p]))
    assert.deepEqual(all.map((p) => p.id), ['home/birds', 'home/poems', 'shop'])
    assert.deepEqual([by['home/birds'].firstAt, by['home/birds'].lastAt, by['home/birds'].files, by['home/birds'].wakes.map((x: any) => x.id)], [T0 - 299 * MIN, T0 - 115 * MIN, 2, [1, 2]])
    assert.deepEqual([by['home/birds'].state, by['home/birds'].goal.text, by['home/birds'].about], ['done', 'Collect birds', null])
    assert.deepEqual([by['home/poems'].title, by['home/poems'].about, by['home/poems'].state, by['home/poems'].goal], ['Night Poems', 'Short poems about the night, one a day.', 'working', null])
    assert.equal(by.shop.state, null)
    // a file of a known one changed by a command, while it was awake
    f('home/poems/two.txt', 'x', T0 - 110 * MIN)
    assert.equal((await projects()).find((p) => p.id === 'home/poems').lastAt, T0 - 110 * MIN)
  } finally { await w.close() }
})
