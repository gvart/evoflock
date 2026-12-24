import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { BORN_WITH, cardOf, FIRST_NATURE, GENES, guard, makeGenome, markOf, MAX_GENOME, mindFrom, only, parseGenes, parseGenome, seedOf, TRAITS, viewGenes, without, type Gene, type Private } from '../src/genes.ts'
import { addGenome, forgetInGenomes, listGenomes, readBorn, readOwed } from '../src/genomes.ts'
import { bodyView, bornLike } from '../src/evolution.ts'
import { pathsOf } from '../src/creatures.ts'
import { readLives } from '../src/lives.ts'
import * as helper from '../src/helper.ts'
import { makeWorld, PASSWORD } from './fixtures/seed.ts'
import { mindWorld } from './fixtures/minds.ts'
import { T } from './fixtures/life.ts'

const DAY = 86_400_000
const engine = (f: string) => import(join(import.meta.dirname, '..', '..', 'engine', 'src', f))
async function quietly<T>(fn: () => Promise<T>): Promise<T> { const was = console.error; console.error = () => {}; try { return await fn() } finally { console.error = was } }

const nobody: Private = { names: [], accounts: [] }
const N = (id: number, kind: string, text: string, strength = 0.5) => ({ id, made: T + id, kind, text, strength, valence: 0.1 })
const mind = (o: Record<string, unknown> = {}) => mindFrom(JSON.stringify({ name: 'Wren', nodes: [], goals: [], ...o }))

// ---- what stays

test('passwords, folders and names of others stay; what merely sounds like it goes along', () => {
  const m = mind({ nodes: [N(1, 'person', 'Marisol waters the plants and likes short answers.')] })
  const why = guard(m, { names: ['Fern', 'Moss'], accounts: [{ username: 'robin@example.org', secret: 'blue7horse' }] })
  for (const t of ['My password is swordfish.', 'mail: robin@example.org', 'It opens with blue7horse', 'token = abc', 'use sk-ant-oat01-AAAAAAAAAAAAAAAA', 'пароль: рыба', 'b\u200blue7horse', 'The key is Zm9vYmFyMTIzNDU2Nzg5MDEy']) assert.equal(why(t), 'secret', t)
  for (const t of ['I keep it in ~/projects/tide.', 'see /home/creature/notes', 'C:\\Users\\me', 'at http://localhost:7070/', 'the printer is at 192.168.1.4']) assert.equal(why(t), 'folder', t)
  for (const t of ['Fern told me about tides.', 'Marisol laughs a lot.', 'I miss MOSS_', 'F\u200bern is kind']) assert.equal(why(t), 'name', t)
  for (const t of ['The moon moves the sea.', 'Wren is a good name for me.', 'I read https://example.org/tides/today and liked it.', 'Short answers and/or long ones are both fine.', 'Secrets make stories better.', 'Tea at 4:30 is best.']) assert.equal(why(t), null, t)
})

test('the page sees everything that is in the genes, with the reason why something stays', () => {
  const m = mind({ self: 'I am a small bird. Fern is my friend. I like rain.', nodes: [N(1, 'belief', 'Rain is good.'), N(2, 'person', 'Somebody.'), N(3, 'skill', 'ls /var/lib/things', 0.9), N(4, 'question', 'Why is it blue?')], goals: [{ id: 1, made: T, text: 'Write a page.', reason: 'Fern asked' }] })
  const v = viewGenes(m, { names: ['Fern'], accounts: [] })
  assert.deepEqual(v.genes.map((g) => g.gene), [...GENES])
  const of = (g: Gene) => v.genes.find((x) => x.gene === g)!.items.map((i) => [i.text, i.stays])
  assert.deepEqual(of('self'), [['I am a small bird.', undefined], ['Fern is my friend.', 'name'], ['I like rain.', undefined]])
  assert.deepEqual(of('skills'), [['ls /var/lib/things', 'folder']])
  assert.deepEqual(of('memories'), [['Somebody.', 'name']])
  assert.deepEqual(of('dreams'), [['Write a page.', 'name'], ['Why is it blue?', undefined]])
  assert.deepEqual(v.nature, { now: FIRST_NATURE, born: null })
  const g = makeGenome(m, { names: ['Fern'], accounts: [] }, { with: [...GENES], name: 'Wren', made: T, day: 3, generation: 1 })
  assert.equal(JSON.stringify(g).includes('Fern'), false)
  assert.equal(g.genes.self, 'I am a small bird. I like rain.')
  assert.deepEqual([g.genes.skills, g.genes.memories, g.genes.dreams!.map((d) => d.text)], [[], [], ['Why is it blue?']])
})

test('a secret cut in two sentences does not go along', () => {
  const m = mind({ self: 'I say pear. Tree four to get in.' })
  assert.equal(makeGenome(m, { names: [], accounts: [{ username: 'x', secret: 'pear. Tree four' }] }, { with: ['self'], name: 'W', made: T, day: null, generation: 1 }).genes.self, undefined)
})

// ---- the file

const LOOK = { sign: 'maker', shape: 'calm', second: 'friend', glow: null } as const
const full = () => makeGenome(mind({
  nature: JSON.stringify({ curious: 10, careful: 90, playful: 50, talkative: 50, restless: 20 }), voice: JSON.stringify(['short', 'dry jokes']), self: 'I am Wren. I watch the tide.',
  nodes: [N(1, 'belief', 'The tide is late.', 0.9), N(2, 'preference', 'Rain over sun.'), N(3, 'skill', 'Draws maps.'), N(4, 'question', 'Where does it end?'), N(5, 'episode', 'I saw a boat.'), N(6, 'project', 'A map of the coast.')], goals: [{ id: 1, made: T, text: 'Finish the map.', reason: 'it is half done' }],
}), nobody, { with: [...GENES], name: 'Wren', made: T, day: 12, generation: 2, look: LOOK })

test('what is given away can be brought in again, whole', () => {
  const g = full()
  assert.deepEqual(parseGenome(JSON.parse(JSON.stringify(g))), g)
  assert.deepEqual(cardOf(g), { name: 'Wren', about: 'I am Wren.', made: T, day: 12, generation: 2, genes: { look: 1, nature: 2, voice: 2, self: 1, beliefs: 1, skills: 1, dreams: 2, memories: 2 } })
  // by number and time nobody outside could tell whose memory it was
  assert.equal(/"id"|"made":\d+,"kind"/.test(JSON.stringify(g.genes)), false)
  assert.deepEqual(Object.keys(only(g, ['nature', 'beliefs'])).sort(), ['beliefs', 'likes', 'nature'])
})

test('a file that is wrong anywhere is refused as a whole, in plain words', () => {
  const g = full(), but = (o: object) => ({ ...g, ...o }), genes = (o: object) => but({ genes: { ...g.genes, ...o } })
  for (const [v, say] of [
    [null, /no \.genome file/], [{ format: 'x' }, /no \.genome file/], [but({ v: 2 }), /newer version/], [but({ name: ' ' }), /no name/], [but({ genes: [] }), /no genes/],
    [genes({ nature: { curious: 101 } }), /its nature/], [genes({ nature: { evil: 1 } }), /its nature/], [genes({ look: { shape: 'calm' } }), /its look/], [genes({ look: { sign: 'dragon' } }), /its look/], [genes({ voice: ['a', 'b', 'c', 'd', 'e'] }), /its voice/], [genes({ self: 7 }), /who it is/],
    [genes({ beliefs: [{ text: 'fine' }, { text: '' }] }), /beliefs, number 2/], [genes({ beliefs: [{ text: 'x', kind: 'person' }] }), /beliefs, number 1/], [genes({ memories: [{ text: 'x', kind: 'person' }] }), /memories, number 1/],
    [genes({ skills: Array(1001).fill({ text: 'x' }) }), /up to 1000/], [but({ extra: 'x'.repeat(MAX_GENOME) }), /larger than 1 MB/],
  ] as const) assert.throws(() => parseGenome(v), say, String(say))
  // what cannot be seen is taken out, and what is not known does not come along
  const odd = parseGenome(genes({ beliefs: [{ text: 'a\u202eb\u{e0041}', strength: 7, made: 5 }], other: 1 }))
  assert.deepEqual(odd.genes.beliefs, [{ text: 'ab', strength: 0.5, valence: 0 }])
  assert.equal('other' in odd.genes, false)
  assert.throws(() => parseGenes(['nature', 'wings']), /with must be/)
})

test('a huge mind still fits: its weakest memories stay', () => {
  const m = mind({ nodes: Array.from({ length: 1500 }, (_, i) => N(i + 1, 'belief', `${i} ${'word '.repeat(390)}`, 1 - i / 2000)) })
  const g = makeGenome(m, nobody, { with: ['beliefs'], name: 'W', made: T, day: 1, generation: 1 })
  assert.ok(Buffer.byteLength(JSON.stringify(g)) <= MAX_GENOME)
  assert.match(g.genes.beliefs![0]!.text, /^0 /)
  parseGenome(g)
})

test('the engine takes what is written for it: the same nature, the same numbers, the same times', async () => {
  const e = await engine('genes.ts'), { openBrainDb } = await engine('db.ts'), { openJournal } = await engine('journal.ts'), { fakeClock } = await engine('clock.ts')
  assert.deepEqual(e.FIRST_NATURE, FIRST_NATURE); assert.deepEqual([...e.TRAITS], [...TRAITS])
  const { e: l } = mindWorld({ alive: false }), clock = fakeClock(T)
  const { file, marks } = seedOf(full().genes, T, { name: 'Ada', about: 'I was made in winter.', nature: { playful: 99 } })
  writeFileSync(join(l.dataDir, 'genes.json'), JSON.stringify(file))
  const db: DatabaseSync = openBrainDb(l.dataDir, clock)
  e.takeGenes(db, l.dataDir, openJournal(l.dataDir, clock))
  const rows = db.prepare('SELECT id, text, created_at AS made, kind FROM nodes ORDER BY id').all() as { id: number; text: string; made: number; kind: string }[]
  assert.equal(rows.length, 6)
  assert.deepEqual(rows.map((r) => [r.id, markOf(r.text)]), marks)
  assert.ok(rows.every((r) => r.made === T))
  assert.deepEqual(rows.map((r) => r.kind), ['preference', 'belief', 'skill', 'question', 'episode', 'project'])
  const state = Object.fromEntries((db.prepare('SELECT key, value FROM state').all() as { key: string; value: string }[]).map((r) => [r.key, r.value]))
  assert.deepEqual([state.name, JSON.parse(state.nature!).playful, JSON.parse(state.nature!).curious, JSON.parse(state.voice!)], ['Ada', 99, 10, ['short', 'dry jokes']])
  assert.match((db.prepare('SELECT text FROM identity').get() as { text: string }).text, /made in winter\.\nI am Wren/)
  assert.equal(existsSync(join(l.dataDir, 'genes.json')), false)
  db.close()
})

test('a deleted memory is found in a file by its words, also when they were cleaned; a goal of the same words stays', () => {
  const g = full()
  g.genes.dreams!.push({ kind: 'goal', text: 'The tide is late.', strength: 0.5, valence: 0 })
  const left = without(g, new Set([markOf('The tide is late.\u200e\r\n'.replace('\u200e', ''))]))!
  assert.deepEqual([left.genes.beliefs, left.genes.dreams!.length], [[], 3])
  assert.equal(without(g, new Set([markOf('something else')])), null)
})

// ---- the whole house

/** Creature 1 with memories; children are born in containers, and the real engine takes their genes. */
function house() {
  const w = mindWorld()
  const dataOfAny = (id: number) => (id === 1 ? w.e.dataDir : w.dataOf(id))
  const sql = <T>(id: number, fn: (db: DatabaseSync) => T): T => { const db = new DatabaseSync(join(dataOfAny(id), 'brain.db')); try { return fn(db) } finally { db.close() } }
  const ok = async (c: Record<string, unknown>) => { const r = await w.s.handle(c); assert.equal(r.ok, true, r.error); return r }
  const remember = (id: number, n: number, kind: string, text: string, made = T + n) => sql(id, (db) => { db.prepare('INSERT INTO nodes (id, kind, text, created_at, strength) VALUES (?, ?, ?, ?, 0.8)').run(n, kind, text, made) })
  const texts = (id: number) => sql(id, (db) => (db.prepare('SELECT text FROM nodes ORDER BY id').all() as { text: string }[]).map((r) => r.text))
  /** its engine starts for the first time */
  const starts = async (id: number) => {
    const { takeGenes } = await engine('genes.ts'), { openBrainDb } = await engine('db.ts'), { openJournal } = await engine('journal.ts'), { fakeClock } = await engine('clock.ts')
    const dir = dataOfAny(id), clock = fakeClock(T), db: DatabaseSync = openBrainDb(dir, clock)
    takeGenes(db, dir, openJournal(dir, clock)); db.close()
  }
  const child = async (from: unknown, over: Record<string, unknown> = {}) => {
    const r = await ok({ do: 'creature-new', runtime: 'container', lifespanDays: null, mode: 'with', from, ...over })
    await helper.lastBirth
    await starts(r.creatureId!)
    return r.creatureId!
  }
  const keeperOf = (id: number) => (id === 1 ? w.e.keeperData : pathsOf(w.roots, id).keeper)
  const lifeOf = (id: number) => readLives(keeperOf(id)).at(-1)!
  /** every file of the house that has these words anywhere in its bytes */
  const holding = (words: string) => [w.root, w.l.root].flatMap((d) => readdirSync(d, { recursive: true, withFileTypes: true }).filter((f) => f.isFile() && readFileSync(join(f.parentPath, f.name)).includes(words)).map((f) => join(f.parentPath, f.name)))
  return { ...w, sql, ok, remember, texts, starts, child, keeperOf, lifeOf, holding }
}

test('a child is born from a creature with its genes, and without what must stay; its parents are only on the side of the page', async () => {
  const w = house()
  w.remember(1, 1, 'belief', 'Storms are honest.'); w.remember(1, 2, 'episode', 'I saw a heron.'); w.remember(1, 3, 'belief', 'My password is swordfish'); w.remember(1, 4, 'person', 'Marisol made me.')
  const two = await w.child({ creature: 1 }, { name: 'Ada', nature: { curious: 5 }, about: 'I am new here.' })
  assert.deepEqual(w.texts(two), ['Storms are honest.'])
  assert.deepEqual([w.lifeOf(two).name, w.lifeOf(two).generation, w.lifeOf(two).parents], ['Ada', 2, [{ creature: 1, lifeId: 1, name: w.lifeOf(two).parents![0]!.name, version: null }]])
  assert.equal(readFileSync(join(w.dataOf(two), 'life.json'), 'utf8').includes('parents'), false)
  const g = (await w.ok({ do: 'genes-get', creature: two })).genes!
  assert.equal(g.nature.now.curious, 5); assert.equal(g.creature, 'Ada')
  // chosen: with memories; and the child's name stays when creature 1 speaks of it
  w.remember(1, 5, 'episode', 'Ada sang today.')
  const three = await w.child({ creature: 1, with: ['memories'] })
  assert.deepEqual(w.texts(three), ['I saw a heron.'])
  const file = (await w.ok({ do: 'genes-give', with: [...GENES] })).genome!
  assert.equal(/Ada|swordfish|Marisol/.test(JSON.stringify(file)), false)
  assert.equal((await w.ok({ do: 'genes-give' })).genome!.genes.memories, undefined)
  // the third generation
  assert.equal(w.lifeOf(await w.child({ creature: two })).generation, 3)
})

test('a child is born from a version, and from a life that is over', async () => {
  const w = house()
  w.remember(1, 1, 'belief', 'As it was then.')
  const { version } = await w.ok({ do: 'version-save' })
  w.sql(1, (db) => { db.exec("UPDATE nodes SET text = 'As it is now.'") })
  assert.deepEqual(w.texts(await w.child({ creature: 1, version })), ['As it was then.'])
  assert.deepEqual(w.texts(await w.child({ creature: 1, version: 'now' })), ['As it is now.'])
  const name = w.lifeOf(1).name!
  w.sql(1, (db) => { db.prepare("INSERT OR REPLACE INTO state (key, value) VALUES ('name', ?)").run(name) })
  await w.ok({ do: 'creature-end', confirmName: name })
  assert.ok(w.lifeOf(1).diedAt !== null)
  const c = await w.child({ creature: 1, life: 1 })
  assert.deepEqual(w.texts(c), ['As it is now.'])
  assert.equal(w.lifeOf(c).parents![0]!.lifeId, 1)
})

test('a child looks like the one it is born from, as it was then, and grows on from there', async () => {
  const w = house()
  assert.equal((await w.ok({ do: 'genes-get' })).genes!.genes[0]!.unknown, true)
  bornLike(w.e.backupDir, LOOK, T, null)
  const { version } = await w.ok({ do: 'version-save' })
  const now = { ...LOOK, glow: 'storm' as const }
  bornLike(w.e.backupDir, now, T, null)
  const body = (id: number) => bodyView(join(w.keeperOf(id), 'backups'), T, T)
  assert.deepEqual((await w.ok({ do: 'genes-get' })).genes!.genes[0], { gene: 'look', items: [], body: now })
  assert.deepEqual((await w.ok({ do: 'genes-give' })).genome!.genes.look, now)
  assert.deepEqual(body(await w.child({ creature: 1 }))!.body, now)
  const then = body(await w.child({ creature: 1, version }))!
  assert.deepEqual([then.body, then.stage, then.next!.what], [LOOK, 3, 'glow'])
  assert.equal(body(await w.child({ creature: 1, with: ['nature'] })), null)
})

test('wrong asks for a birth are refused before anything is made', async () => {
  const w = house()
  const no = async (o: Record<string, unknown>, say: RegExp) => { const r = await w.s.handle({ do: 'creature-new', runtime: 'container', lifespanDays: null, mode: 'with', ...o }); assert.equal(r.ok, false); assert.match(r.error!, say) }
  await no({ from: 'x' }, /from must name/); await no({ from: { creature: 9 } }, /no such creature/); await no({ from: { genome: 'aaaaaaaaaaaa' } }, /no such genome/); await no({ from: { genome: '../lives' } }, /no such genome/)
  await no({ from: { creature: 1, version: '../../x' } }, /no such version/); await no({ from: { creature: 1, life: 7 } }, /no such life/); await no({ from: { creature: 1, version: 'a', life: 1 } }, /not both/); await no({ from: { creature: 1, with: [] } }, /with must be/)
  await no({ nature: { curious: 200 } }, /nature must/); await no({ name: 'a\nb' }, /name must/); await no({ about: 'x'.repeat(1001) }, /about must/); await no({ seed: {} }, /unexpected/)
  assert.deepEqual(w.s.ids(), [1])
})

test('an engine that does not know genes yet is not given any, and that is said', async () => {
  const w = house()
  w.remember(1, 1, 'belief', 'x y z')
  const was = w.host.ops
  w.host.ops = (id) => { const o = was(id); return { ...o, freshEngine: async (dir) => { await o.freshEngine(dir); rmSync(join(dir, 'src', 'genes.ts')) } } }
  const r = await w.ok({ do: 'creature-new', runtime: 'container', lifespanDays: null, mode: 'with', from: { creature: 1 } })
  await quietly(async () => { await helper.lastBirth })
  const birth = JSON.parse(readFileSync(join(w.keeperOf(r.creatureId!), 'birth.json'), 'utf8'))
  assert.equal(birth.state, 'failed'); assert.match(birth.error, /older than genes/)
})

test('a memory deleted for good leaves the files, the children, theirs, and all their versions; nothing else does', async () => {
  const w = house()
  const SAD = 'The heron never came back.'
  w.remember(1, 1, 'belief', SAD); w.remember(1, 2, 'belief', 'Storms are honest.')
  const file = (await w.ok({ do: 'genes-give' })).genome!
  const card = (await w.ok({ do: 'genome-add', genome: file })).card!
  const two = await w.child({ creature: 1 }), three = await w.child({ creature: two }), four = await w.child({ genome: card.id })
  // one that is no kin, and came to the same words by itself
  const five = await w.child({ creature: 1, with: ['voice'] })
  w.remember(five, 1, 'belief', SAD)
  await w.ok({ do: 'version-save', creature: two }); await w.ok({ do: 'version-save', creature: three })
  assert.ok(w.holding(SAD).length >= 7)
  const r = await w.ok({ do: 'memory-forget', id: 1, made: T + 1 })
  assert.deepEqual([r.kin, r.kinLeft, r.marks], [[two, three, four], [], undefined])
  for (const id of [1, two, three, four]) assert.deepEqual(w.texts(id), ['Storms are honest.'], String(id))
  assert.deepEqual(w.texts(five), [SAD])
  assert.deepEqual([...new Set(w.holding(SAD).map((f) => f.startsWith(w.dataOf(five))))], [true])
  assert.deepEqual(readOwed(w.roots.keeperData), [])
  assert.equal((await w.ok({ do: 'genome-list' })).genomes![0]!.genes.beliefs, 1)
})

test('a memory that a child changed is found again, also in its own children under the new words', async () => {
  const w = house()
  w.remember(1, 1, 'belief', 'The first words.')
  const two = await w.child({ creature: 1 })
  w.sql(two, (db) => { db.exec("INSERT INTO revisions (node_id, at, before, after, why) VALUES (1, 5, 'The first words.', 'The second words.', 'thought again')"); db.exec("UPDATE nodes SET text = 'The second words.' WHERE id = 1") })
  const three = await w.child({ creature: two })
  assert.deepEqual(w.texts(three), ['The second words.'])
  assert.deepEqual((await w.ok({ do: 'memory-forget', id: 1, made: T + 1 })).kin, [two, three])
  assert.deepEqual(w.holding('The second words.'), [])
})

test('a memory that is deleted while a child is being born is not born with it', async () => {
  const w = house()
  w.remember(1, 1, 'belief', 'Gone meanwhile.'); w.remember(1, 2, 'belief', 'Still here.')
  let go = () => {}
  const held = new Promise<void>((r) => { go = r }), was = w.host.ops
  w.host.ops = (id) => { const o = was(id); return { ...o, freshEngine: async (dir) => { await held; await o.freshEngine(dir) } } }
  const r = await w.ok({ do: 'creature-new', runtime: 'container', lifespanDays: null, mode: 'with', from: { creature: 1 } })
  await w.ok({ do: 'memory-forget', id: 1, made: T + 1 })
  go(); await helper.lastBirth
  await w.starts(r.creatureId!)
  assert.deepEqual(w.texts(r.creatureId!), ['Still here.'])
  assert.equal(readBorn(w.keeperOf(r.creatureId!))!.marks.length, 1)
})

test('a child whose brain does not open is named, and asked again at night', () => quietly(async () => {
  const w = house()
  w.remember(1, 1, 'belief', 'It stays a while.')
  const two = await w.child({ creature: 1 }), brain = join(w.dataOf(two), 'brain.db'), whole = readFileSync(brain)
  writeFileSync(brain, 'not a brain')
  const r = await w.ok({ do: 'memory-forget', id: 1, made: T + 1 })
  assert.deepEqual([r.kin, r.kinLeft], [[], [two]])
  // by its marks only: the text is not kept to find it
  assert.equal(readFileSync(join(w.roots.keeperData, 'genomes', 'owed.json'), 'utf8').includes('stays a while'), false)
  writeFileSync(brain, whole)
  await w.s.backupAll()
  assert.deepEqual(w.texts(two), [])
  assert.deepEqual([readOwed(w.roots.keeperData), w.holding('It stays a while.')], [[], []])
}))

test('one that did not take its genes yet loses the memory after it has', () => quietly(async () => {
  const w = house()
  w.remember(1, 1, 'belief', 'Too early.')
  const r = await w.ok({ do: 'creature-new', runtime: 'container', lifespanDays: null, mode: 'with', from: { creature: 1 } })
  await helper.lastBirth
  assert.deepEqual((await w.ok({ do: 'memory-forget', id: 1, made: T + 1 })).kinLeft, [r.creatureId])
  await w.starts(r.creatureId!)
  await w.s.backupAll()
  assert.deepEqual(w.texts(r.creatureId!), [])
}))

test('the shelf keeps files by themselves, and one that is broken hides no other', () => quietly(async () => {
  const { roots } = mindWorld(), dir = roots.keeperData
  const a = addGenome(dir, full(), T), b = addGenome(dir, full(), T + DAY)
  assert.deepEqual(listGenomes(dir).map((g) => g.id), [b.id, a.id])
  forgetInGenomes(dir, new Set([markOf('Draws maps.')]))
  assert.equal(listGenomes(dir)[0]!.genes.skills, undefined)
  writeFileSync(join(dir, 'genomes', `${a.id}.json`), '{')
  assert.deepEqual(listGenomes(dir).map((g) => g.id), [b.id])
}))

test('the page: look, give away, bring in, wake one from it; a creature of another has no shelf', async () => {
  const m = house()
  m.remember(1, 1, 'belief', 'Storms are honest.'); m.remember(1, 2, 'episode', 'A quiet day.')
  const w = await makeWorld({ web: (dir) => ({ keeperData: dir, creatureData: dir, send: (c) => m.s.handle(c) }) })
  try {
    writeFileSync(join(w.dir, 'setup.json'), JSON.stringify({ setupDone: true, passwordChanged: true, choices: {} }))
    const cookie = (await fetch(w.base + '/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: PASSWORD }) })).headers.get('set-cookie')!.split(';')[0]!
    const call = (method: string, path: string, body?: unknown) => fetch(w.base + path, { method, headers: { cookie, origin: w.base, 'content-type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) })
    assert.equal((await fetch(w.base + '/api/genes')).status, 401)
    const genes = await (await call('GET', '/api/genes')).json() as any
    assert.equal(genes.genes.length, 8)
    assert.equal((await call('GET', '/api/genes?version=nope')).status, 404)
    const f = await call('GET', `/api/genome?name=${encodeURIComponent('Wr/en "é"')}&with=beliefs,memories`)
    assert.equal(f.status, 200)
    assert.equal(f.headers.get('content-disposition'), `attachment; filename="Wr en  _.genome"; filename*=UTF-8''Wr%20en%20%20%C3%A9.genome`)
    const file = await f.json() as any
    assert.deepEqual(Object.keys(file.genes), ['beliefs', 'memories'])
    assert.equal((await call('GET', '/api/genome?with=wings')).status, 400)
    assert.equal((await call('GET', '/api/genome?name=')).status, 400); assert.equal((await call('GET', '/api/genes?life=x')).status, 400)
    // a large one comes in too: more than any other command may be
    file.genes.beliefs.push(...Array.from({ length: 400 }, (_, i) => ({ text: `${i} ${'é'.repeat(900)}` })))
    const added = await call('POST', '/api/genomes', file), { genome } = await added.json() as any
    assert.deepEqual([added.status, genome.genes.beliefs], [200, 401])
    assert.equal((await call('POST', '/api/genomes', { format: 'x' })).status, 400)
    assert.equal((await (await call('GET', '/api/genomes')).json() as any).genomes.length, 1)
    assert.deepEqual((await (await call('GET', `/api/genomes/${genome.id}`)).json() as any).genome.genes.memories.length, 1)
    assert.equal((await call('GET', `/api/genomes/${genome.id}/file`)).headers.get('content-type'), 'application/octet-stream')
    for (const c of [{ do: 'genome-list' }, { do: 'genes-get' }]) assert.equal((await call('POST', '/api/command', c)).status, 400)
    const born = await call('POST', '/api/creatures', { runtime: 'container', lifespanDays: null, mode: 'with', from: { genome: genome.id } }), b = await born.json() as any
    assert.equal(b.ok, true, b.error)
    await helper.lastBirth; await m.starts(b.creatureId)
    assert.equal(m.texts(b.creatureId).length, 402)
    assert.equal((await call('DELETE', `/api/genomes/${genome.id}`)).status, 200)
    assert.equal((await call('DELETE', `/api/genomes/${genome.id}`)).status, 404)
    const logged = JSON.stringify(w.log.since(0, 1000).filter((e) => e.type === 'owner-command').map((e) => e.payload))
    assert.match(logged, /genome-add/); assert.equal(/Storms|quiet/.test(logged), false)
  } finally { await w.close() }
})

test('nobody chooses: dreams go into a child, memories do not', () => assert.deepEqual([BORN_WITH.includes('dreams'), BORN_WITH.includes('memories')], [true, false]))
