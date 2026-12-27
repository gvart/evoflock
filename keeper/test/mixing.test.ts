import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { startFakeProvider } from '../../engine/test/fixtures/fake-providers.mjs'
import { bodyNow, bornLike } from '../src/evolution.ts'
import { COLOURS, PATTERNS, patternFrom, patternOfNumber } from '../src/colours.ts'
import { readBorn } from '../src/genomes.ts'
import * as helper from '../src/helper.ts'
import { estimate, moneyOf, spentDays } from '../src/lab.ts'
import type { MixAnswer } from '../src/mixing.ts'
import { BASE, keyReader, saveDesk, saveKey, tempToken, type ModelEntry } from '../src/models.ts'
import { startRelay } from '../src/relay.ts'
import { openSpend } from '../src/spend.ts'
import { listVersions } from '../src/version-list.ts'
import { house } from './fixtures/house.ts'
import { T } from './fixtures/life.ts'
import { PRICE } from './fixtures/minds.ts'
import { makeWorld, PASSWORD } from './fixtures/seed.ts'
import { NOON, until } from './fixtures/till.ts'

async function quietly<T>(fn: () => Promise<T>): Promise<T> { const was = console.error; console.error = () => {}; try { return await fn() } finally { console.error = was } }
const LATE = 'The tide is always late.', NEVER = 'The tide is never late.', STORMS = 'Storms are honest.'

/** Creature 1, and creature 2 that does not think the same. */
async function two(o: Parameters<typeof house>[0] = {}) {
  const w = house(o)
  const other = await w.child({ creature: 1, with: ['look', 'nature'] }, { name: 'Moss', nature: { curious: 10 } })
  w.remember(1, 1, 'belief', LATE); w.remember(1, 2, 'episode', 'I saw a heron.'); w.remember(1, 3, 'belief', STORMS)
  w.remember(other, 1, 'belief', NEVER, T + 501); w.remember(other, 2, 'skill', 'Sings low.', T + 502)
  const start = async (a: unknown = { creature: 1 }, b: unknown = { creature: other }) => (await w.ok({ do: 'mix-start', a, ...(b === null ? {} : { b }) })).mix as MixAnswer
  const no = async (c: Record<string, unknown>, status: number, say: RegExp) => { const r = await w.s.handle(c); assert.equal(r.ok, false); assert.match(r.error!, say); assert.equal(r.status, status, r.error) }
  const alive = (id: number) => w.sql(id, (db) => (db.prepare('SELECT text FROM nodes WHERE archived = 0 ORDER BY id').all() as { text: string }[]).map((r) => r.text))
  return { ...w, other, start, no, alive }
}

test('a child of two has both as parents, and both of what does not go together', async () => {
  const w = await two()
  const m = await w.start()
  assert.deepEqual([m.a.name !== '', m.b!.name, m.into, m.clashes.map((c) => [c.texts.a, c.texts.b, c.answer])], [true, 'Moss', ['a', 'b'], [[LATE, NEVER, 'both']]])
  const ada = await w.child({ mix: m.id }, { name: 'Ada' })
  assert.deepEqual(w.texts(ada).slice(0, 4), [LATE, STORMS, NEVER, 'Sings low.'])
  assert.match(w.texts(ada)[4]!, /do not go together/)
  const life = w.lifeOf(ada)
  assert.deepEqual([life.generation, life.parents!.map((p) => [p.creature, p.gave!.includes('skills')])], [3, [[1, false], [w.other, true]]])
  // it is not told
  assert.equal(readFileSync(join(w.dataOf(ada), 'life.json'), 'utf8').includes('Moss'), false)
  const { people } = (await w.ok({ do: 'family-get' })).family!
  assert.deepEqual(people.map((p) => [p.creature, p.children]), [[1, [`${w.other}-1`, `${ada}-1`]], [w.other, [`${ada}-1`]], [ada, []]])
  // chosen otherwise, the same mix gives another one
  await w.ok({ do: 'mix-set', id: m.id, genes: { skills: 'none' }, clashes: { c1: 'b' } })
  assert.deepEqual(w.texts(await w.child({ mix: m.id })), [STORMS, NEVER])
})

test('a child has the colours of whoever it takes after, in its life and after it', async () => {
  const w = await two()
  const colours = async (id: number) => [w.lifeOf(id).colours, (await w.ok({ do: 'family-get' })).family!.people.find((p) => p.creature === id)!.colours]
  // the other one was born from creature 1, with its look
  assert.deepEqual([await colours(1), await colours(w.other)], [[undefined, null], [[COLOURS[0]], [COLOURS[0]]]])
  // those two look the same, so it takes one of another colour
  const plain = await w.child({ creature: 1, with: ['nature'] }, { name: 'Pip' }), own = COLOURS[plain - 1]!
  assert.deepEqual(await colours(plain), [undefined, null])
  const mix = await w.start({ creature: 1 }, { creature: plain }), child = async (look?: unknown) => { if (look) await w.ok({ do: 'mix-set', id: mix.id, genes: { look } }); return w.child({ mix: mix.id }) }
  const both = await child()
  assert.deepEqual(await colours(both), [[COLOURS[0], own], [COLOURS[0], own]])
  assert.deepEqual((await colours(await child('b')))[0], [own])
  assert.deepEqual((await colours(await child('none')))[0], undefined)
  // the one its person chose goes before those
  assert.deepEqual((await colours(await w.child({ creature: w.other, with: ['look'] }, { name: 'Blue', colour: COLOURS[7] })))[0], [COLOURS[7]])
  const odd = await w.s.handle({ do: 'creature-new', runtime: 'container', lifespanDays: null, mode: 'with', colour: '#000000' })
  assert.match(odd.error!, /colour must be one of/)
  // a child of a child: the first colour, and another one where that is the same
  assert.deepEqual((await colours(await w.child({ mix: (await w.start({ creature: 1 }, { creature: both })).id })))[0], [COLOURS[0], own])
})

test('the genes of a child say from which parent each thing came', async () => {
  const w = await two(), m = await w.start(), ada = await w.child({ mix: m.id }, { name: 'Ada' })
  // it learns something of its own
  w.sql(ada, (db) => { db.prepare("INSERT INTO nodes (kind, text, created_at, strength) VALUES ('belief', 'I came to this myself.', ?, 0.9)").run(T + 9e6) })
  const of = async (id: number) => { const g = (await w.ok({ do: 'genes-get', creature: id })).genes!; return [g.sources, Object.fromEntries(g.genes.flatMap((x) => x.items.map((i) => [i.text, i.from])))] as const }
  const [sources, from] = await of(ada)
  assert.deepEqual(sources!.map((s) => [s.creature, s.life]), [[1, 1], [w.other, 1]])
  assert.deepEqual([from[LATE], from[STORMS], from[NEVER], from['Sings low.'], from['I came to this myself.']], [[0], [0], [1], [1], undefined])
  // the question made of what does not go together is from both
  assert.deepEqual(Object.entries(from).find(([t]) => /do not go together/.test(t))![1], [0, 1])
  assert.equal(JSON.stringify(w.lifeOf(ada)).includes('had'), false)
  // one that was changed later, and one from nobody
  await w.ok({ do: 'mix-into', id: m.id, side: 'a' })
  const [now, was] = await of(1)
  assert.deepEqual([now!.map((s) => s.creature), was[NEVER], was[LATE]], [[w.other], [0], undefined])
})

test('a child has the pattern of whoever it takes after, and one without parents that of its number', async () => {
  const w = await two()
  const pattern = async (id: number) => [w.lifeOf(id).pattern, (await w.ok({ do: 'family-get' })).family!.people.find((p) => p.creature === id)!.pattern]
  // the other one was born from creature 1, with its look
  assert.deepEqual([await pattern(1), await pattern(w.other)], [[undefined, null], [patternOfNumber(1, 1), patternOfNumber(1, 1)]])
  // one that got no look has the pattern of its number, as it has its colour
  const plain = await w.child({ creature: 1, with: ['nature'] }, { name: 'Pip' })
  assert.deepEqual(await pattern(plain), [undefined, null])
  // of two, the first one gives it, or the second where the first is plain
  const life = (p: string | undefined) => () => ({ pattern: p }) as never, kin = [{ creature: 1, lifeId: 1, name: null, version: null }, { creature: 2, lifeId: 1, name: null, version: null }]
  assert.equal(patternFrom(kin, (c) => life(c === 1 ? 'spots' : 'cap')()), 'spots')
  assert.equal(patternFrom(kin, (c) => life(c === 1 ? 'plain' : 'cap')()), 'cap')
  assert.equal(patternFrom(kin, life('plain')), 'plain')
  assert.equal(patternFrom([], life('spots')), undefined)
  assert.equal(patternFrom([{ creature: null, lifeId: null, name: null, version: null }], life('spots')), undefined)
})

test('the colours and the patterns are those of the pages, by the same numbers', async () => {
  const page = readFileSync(join(import.meta.dirname, '..', 'public', 'lib', 'creature.js'), 'utf8')
  assert.deepEqual(/const PATTERNS = \[(.+)\]/.exec(page)![1]!.match(/[a-z]+/g), PATTERNS)
  const { patternOf } = await import('../public/lib/creature.js' as string) as { patternOf: (c: object) => string }
  for (let n = 1; n < 200; n++) assert.equal(patternOf({ id: n, lifeId: 1 + (n % 3) }), patternOfNumber(n, 1 + (n % 3)))
  assert.equal(new Set(Array.from({ length: 200 }, (_, i) => patternOfNumber(i + 1, 1))).size, PATTERNS.length)
  assert.deepEqual(/const COLOURS = \[(.+)\]/.exec(page)![1]!.match(/#[0-9A-F]{6}/g), COLOURS)
})

test('a memory deleted from one parent leaves the child of two, with the question that was made from it', async () => {
  const w = await two(), m = await w.start(), ada = await w.child({ mix: m.id })
  await w.ok({ do: 'version-save', creature: ada })
  assert.deepEqual((await w.ok({ do: 'memory-forget', creature: w.other, id: 1, made: T + 501 })).kin, [ada])
  assert.deepEqual(w.texts(ada), [LATE, STORMS, 'Sings low.'])
  assert.deepEqual(w.holding(NEVER), [])
  // the mix that is still open does not have it either
  assert.equal(JSON.stringify((await w.ok({ do: 'mix-get', id: m.id })).mix).includes('never late'), false)
})

test('one of the two is changed: what it was is a version, it keeps its life, and going back is whole', async () => {
  const w = await two()
  mkdirSync(join(w.keeperOf(w.other), 'backups'), { recursive: true })
  bornLike(join(w.keeperOf(w.other), 'backups'), { sign: 'maker', shape: 'calm', second: null, glow: null }, T, null)
  w.remember(1, 4, 'person', 'Alba laughs a lot.')
  const was = w.texts(1), m = await w.start()
  w.remember(1, 5, 'belief', 'Learned since.')
  await w.ok({ do: 'mix-set', id: m.id, clashes: { c1: 'b' } })
  w.services.length = 0
  const r = await w.ok({ do: 'mix-into', id: m.id, side: 'a' })
  assert.deepEqual(w.services, ['stop', 'start'])
  assert.deepEqual(w.alive(1), ['I saw a heron.', STORMS, 'Alba laughs a lot.', 'Learned since.', NEVER, 'Sings low.'])
  assert.equal(bodyNow(w.e.backupDir)!.body.sign, 'maker')
  const { versions, head } = listVersions(w.e.backupDir)
  assert.deepEqual([head, versions.find((v) => v.id === r.version)!.why, versions.find((v) => v.id === r.version)!.name, versions.find((v) => v.id === r.kept)!.why], [r.version, 'mixed', 'Mixed with Moss', 'before'])
  assert.deepEqual(w.lifeOf(1).mixed!.map((x) => x.parents[0]!.creature), [w.other])
  assert.deepEqual((await w.ok({ do: 'family-get' })).family!.people.find((p) => p.creature === w.other)!.mixedInto, ['1-1'])
  await w.no({ do: 'mix-get', id: m.id }, 404, /start it again/)
  // it goes back; a version still has the memory of the other one, and loses it when that is deleted
  await w.ok({ do: 'version-back', id: r.kept })
  // and its journal tells of the days when it had it
  mkdirSync(join(w.e.dataDir, 'journal'))
  writeFileSync(join(w.e.dataDir, 'journal', '2026-12-20.jsonl'), JSON.stringify({ at: T, wakeId: 1, type: 'prompt', payload: { prompt: `- [9, belief] ${NEVER}` } }) + '\n')
  assert.deepEqual(w.texts(1), [...was, 'Learned since.'])
  await w.ok({ do: 'memory-forget', creature: w.other, id: 1, made: T + 501 })
  assert.deepEqual(w.holding(NEVER), [])
  assert.deepEqual(w.texts(1), [...was, 'Learned since.'])
})

test('two that were mixed into each other lose a memory together, and it comes to an end', async () => {
  const w = await two()
  await w.ok({ do: 'mix-into', id: (await w.start()).id, side: 'a' })
  await w.ok({ do: 'mix-into', id: (await w.start()).id, side: 'b' })
  assert.ok(w.alive(w.other).includes(STORMS))
  await w.ok({ do: 'memory-forget', id: 3, made: T + 3 })
  assert.deepEqual(w.holding(STORMS), [])
  // the same one, older and now
  const { version } = await w.ok({ do: 'version-save' })
  w.sql(1, (db) => { db.exec('DELETE FROM nodes WHERE id = 1') })
  const m = await w.start({ creature: 1, version }, { creature: 1 })
  assert.deepEqual(m.into, ['b'])
  await w.ok({ do: 'mix-into', id: m.id, side: 'b' })
  assert.ok(w.alive(1).includes(LATE))
})

test('a change that fails leaves everything as it was', () => quietly(async () => {
  const w = await two(), m = await w.start(), was = w.alive(1)
  w.sql(1, (db) => { db.exec("CREATE TRIGGER odd BEFORE INSERT ON nodes BEGIN SELECT RAISE(ABORT, 'no'); END") })
  assert.equal((await w.s.handle({ do: 'mix-into', id: m.id, side: 'a' })).ok, false)
  assert.deepEqual([w.alive(1), w.services.at(-1), listVersions(w.e.backupDir).versions, readBorn(w.e.keeperData), w.lifeOf(1).mixed], [was, 'start', [], null, undefined])
  // the mix is still there for another try
  w.sql(1, (db) => { db.exec('DROP TRIGGER odd') })
  await w.ok({ do: 'mix-into', id: m.id, side: 'a' })
}))

test('wrong asks are refused in plain words', async () => {
  const w = await two(), m = await w.start(), id = m.id
  await w.no({ do: 'mix-start', a: { creature: 1 }, b: { creature: 1 } }, 409, /same creature at the same time/)
  await w.no({ do: 'mix-start', a: { creature: 9 } }, 404, /no such creature/); await w.no({ do: 'mix-start', a: 'x' }, 400, /must each name/); await w.no({ do: 'mix-start', a: { genome: 'aaaaaaaaaaaa' } }, 404, /no such genome/)
  await w.no({ do: 'mix-set', id, genes: { wings: 'a' } }, 400, /no gene wings/); await w.no({ do: 'mix-set', id, clashes: { c9: 'a' } }, 404, /no such question/); await w.no({ do: 'mix-set', id, clashes: { c1: 'new' } }, 400, /one of: a, b, both, none$/)
  await w.no({ do: 'mix-into', id, side: 'c' }, 400, /a or b/); await w.no({ do: 'mix-get', id, x: 1 }, 400, /unexpected/); await w.no({ do: 'mix-eat', id }, 400, /unknown/)
  const alone = await w.start({ creature: 1 }, null)
  assert.deepEqual([alone.into, alone.clashes], [[], []])
  await w.no({ do: 'mix-into', id: alone.id, side: 'a' }, 409, /takes two/)
  await w.ok({ do: 'mix-set', id: alone.id, genes: Object.fromEntries(['look', 'nature', 'voice', 'self', 'beliefs', 'skills', 'dreams', 'memories'].map((g) => [g, 'none'])) })
  const r = await w.s.handle({ do: 'creature-new', runtime: 'container', lifespanDays: null, mode: 'with', from: { mix: alone.id } })
  assert.match(r.error!, /nothing would go along/)
  await w.ok({ do: 'mix-drop', id }); await w.no({ do: 'mix-get', id }, 404, /not there any more/)
})

// ---- the lab's money

type Sold = { kind: 'chat' | 'responses' | 'gemini' | 'messages'; provider: 'openrouter' | 'openai' | 'gemini' | 'anthropic'; under: string }
const SOLD: Sold[] = [{ kind: 'chat', provider: 'openrouter', under: '/v1' }, { kind: 'responses', provider: 'openai', under: '/v1' }, { kind: 'gemini', provider: 'gemini', under: '/v1beta' }, { kind: 'messages', provider: 'anthropic', under: '' }]
/** The two over a real relay with a real count, and a paid model behind it that says this. */
async function withLab(t: TestContext, said: string, sold = SOLD[0]!) {
  const at = { dir: '' }, fake = await startFakeProvider(sold.kind, [{ text: said }], PRICE)
  const dirs = { get dir() { return at.dir } }
  const spend = openSpend(':memory:', { zone: () => NOON })
  const relay = await startRelay({ get dir() { return dirs.dir }, port: 0, host: '127.0.0.1', spend, keyOf: (id, url) => keyReader(at.dir)(id, url), reach: (url) => (url === BASE[sold.provider] ? `${fake.url}${sold.under}` : url) })
  t.after(async () => { await relay.close(); await fake.close(); spend.close() })
  const w = await two({ relayPort: relay.port })
  at.dir = w.models
  const model = w.saved(sold.provider)
  saveDesk(w.models, { timeZone: NOON, ask: 'the-word' })
  return { ...w, fake, relay, spend, model }
}
const ADVICE = JSON.stringify({ pairs: [{ a: 1, b: 1, same: false, answer: 'new', text: 'The tide keeps its own time.', why: 'Both wait for it.' }] })

for (const sold of SOLD) test(`help from an AI, asked in the way of ${sold.provider}: first what it costs, then its advice; it counts as the lab's`, async (t) => {
  const w = await withLab(t, ADVICE, sold), m = await w.start()
  const { estimate: e } = await w.ok({ do: 'mix-help', id: m.id, model: w.model.id })
  assert.ok(e!.about > 0 && e!.about < 0.1 && e!.most > e!.about && e!.fits && !e!.big, JSON.stringify(e))
  assert.equal(w.fake.requests.length, 0)
  assert.equal((await w.ok({ do: 'mix-help', id: m.id, model: w.model.id, start: true })).mix!.help!.state, 'running')
  let now!: MixAnswer
  for (let i = 0; i < 300 && (now = (await w.ok({ do: 'mix-get', id: m.id })).mix!).help!.state === 'running'; i++) await new Promise((r) => setTimeout(r, 10))
  assert.deepEqual([now.help, now.clashes[0]!.advice, now.clashes[0]!.answer], [{ state: 'done', model: w.model.id, found: 1 }, { answer: 'new', why: 'Both wait for it.' }, 'both'])
  assert.equal(JSON.stringify(w.fake.requests).includes('heron'), false)
  await w.ok({ do: 'mix-set', id: m.id, advice: true })
  assert.ok(w.texts(await w.child({ mix: m.id })).includes('The tide keeps its own time.'))
  await until(() => w.spend.lab().open === 0)
  const c = (await w.ok({ do: 'costs-get' })).costs!
  assert.ok(c.lab.today > 0 && c.today === c.lab.today && c.lab.left < 5, JSON.stringify(c))
  assert.deepEqual([c.tests, c.models.map((x) => [x.id, x.today]), c.creatures], [0, [[w.model.id, c.today]], [{ creature: 1, today: 0, plan: true }, { creature: 3, today: 0, plan: true }]], 'the child has the Claude sign-in that all have')
  assert.ok(c.midnight! > Date.now())
  const d = (await w.ok({ do: 'costs-days', days: 7 })).spentDays!
  assert.deepEqual([d.days.length, d.days.map((x) => x.usd), d.lab, d.creatures, d.tests.usd], [7, [0, 0, 0, 0, 0, 0, c.today], { usd: c.today, days: [0, 0, 0, 0, 0, 0, c.today] }, [], 0])
  assert.deepEqual(d.models, [{ id: w.model.id, name: w.model.name, ...d.lab }])
  for (const days of [0, 57, 1.5, '7', undefined]) await w.no({ do: 'costs-days', days }, 400, /days must be/)
})

test('the lab stops at its own limit, whatever is left of the model; creatures go on', async (t) => {
  const w = await withLab(t, ADVICE), m = await w.start()
  await w.no({ do: 'lab-set', day: -1 }, 400, /amount in dollars/); await w.no({ do: 'lab-set', day: 0.001 }, 400, /whole cents/)
  await w.ok({ do: 'lab-set', day: 0.5 })
  const much = { day: 1e12, week: 1e12 }, spent = w.spend.reserve({ model: w.model.id, creature: 0, need: 0.49e9, total: much, share: null, held: { day: 0, week: 0 }, lab: 0.5e9 })
  assert.ok(spent.ok); w.spend.settle(spent.id, 0.49e9)
  const { estimate: e } = await w.ok({ do: 'mix-help', id: m.id, model: w.model.id })
  assert.deepEqual([e!.fits, e!.short, Math.round(e!.lab.left * 100)], [false, 'lab', 1])
  await w.no({ do: 'mix-help', id: m.id, model: w.model.id, start: true }, 409, /too little money left for today/)
  // and the relay says so itself, to whoever asks as the lab
  const ask = async (lab: boolean) => { const { token, end } = tempToken(w.models, w.model.id, lab); try { const r = await fetch(`http://127.0.0.1:${w.relay.port}/v1/chat/completions`, { method: 'POST', headers: { authorization: `Bearer ${token}` }, body: JSON.stringify({ model: 'z/plain', messages: [{ role: 'user', content: 'x'.repeat(20_000) }] }) }); return [r.status, (await r.json() as { error?: { message: string } }).error?.message] } finally { end() } }
  assert.deepEqual(await quietly(() => ask(true)), [402, 'The lab has used its money for today. More comes at midnight.'])
  assert.equal((await ask(false))[0], 200)
  await until(() => w.spend.room({ model: w.model.id, creature: 0, total: { day: 1, week: 1 }, share: null, held: { day: 0, week: 0 } }).open === 0)
  const c = (await w.ok({ do: 'costs-get' })).costs!
  assert.deepEqual([c.lab.today, c.lab.limit, c.tests > 0, Math.abs(c.today - c.lab.today - c.tests) < 1e-5], [0.49, 0.5, true, true])
  // a limit that cannot be read allows nothing
  writeFileSync(join(w.models, 'lab.json'), '{')
  assert.equal((await quietly(() => ask(true)))[0], 503)
})

test('help that fails says why, can be stopped, and a Claude plan is not asked', (t) => quietly(async () => {
  const w = await withLab(t, 'I would rather talk about boats.'), m = await w.start(), id = m.id
  await w.no({ do: 'mix-help', id, model: 'claude' }, 409, /Claude cannot be asked for the lab/); await w.no({ do: 'mix-help', id, model: 'nope' }, 404, /no such model/)
  const end = async () => { let h; for (let i = 0; i < 300 && (h = (await w.ok({ do: 'mix-get', id })).mix!.help!).state === 'running'; i++) await new Promise((r) => setTimeout(r, 10)); return h! }
  await w.ok({ do: 'mix-help', id, model: w.model.id, start: true })
  assert.match((await end()).error!, /did not answer in the way/)
  await w.ok({ do: 'mix-help', id, model: w.model.id, start: true })
  await w.ok({ do: 'mix-help-stop', id })
  assert.equal((await end()).error, 'you stopped it')
  assert.equal((await w.ok({ do: 'mix-get', id })).mix!.clashes[0]!.advice, undefined)
}))

test('what the last days cost, added up for each life, the lab, the tests and each model', () => {
  const day = (start: number, of: [string, number, boolean, number][]) => ({ start, end: start + 10, of: of.map(([model, creature, lab, usd]) => ({ model, creature, lab, usd })) })
  // number 1 is somebody else from the second day on; number 9 is not known any more
  const life = (n: number, d: { end: number }) => (n === 9 ? null : n === 1 && d.end <= 10 ? { life: 4, name: 'Old', alive: false } : { life: n === 1 ? 5 : 1, name: n === 1 ? 'New' : 'Moss', alive: true })
  const s = spentDays({ since: 3, days: [day(0, [['a', 1, false, 0.1], ['a', 2, false, 0.2], ['gone', 9, false, 0.05]]), day(10, [['a', 1, false, 0.3], ['a', 2, true, 1], ['b', 0, true, 0.5], ['b', 0, false, 0.01], ['b', 2, false, 0.2]])] }, (id) => (id === 'gone' ? null : id.toUpperCase()), life)
  assert.deepEqual(s.days.map((d) => d.usd), [0.35, 2.01])
  assert.deepEqual(s.creatures.map((c) => [c.name, c.life, c.alive, c.usd, c.days]), [['Moss', 1, true, 0.4, [0.2, 0.2]], ['New', 5, true, 0.3, [0, 0.3]], ['Old', 4, false, 0.1, [0.1, 0]], [null, null, false, 0.05, [0.05, 0]]])
  assert.deepEqual(s.models.map((m) => [m.id, m.name, m.usd]), [['a', 'A', 1.6], ['b', 'B', 0.71], ['gone', null, 0.05]])
  assert.deepEqual([s.lab, s.tests, s.since], [{ usd: 1.5, days: [0, 1.5] }, { usd: 0.01, days: [0, 0.01] }, 3], 'a copy made for the lab is the lab’s')
})

test('an estimate: a guess, the most it can be, and whether it can start', () => {
  const m: ModelEntry = { id: 'm', name: 'M', provider: 'openrouter', modelId: 'm', deepId: null, baseUrl: BASE.openrouter, keyEnd: null, contextWindow: null, test: null, money: { price: PRICE, deepPrice: null, day: 100, week: 100, checkedAt: 1 } }
  const lab = moneyOf(20, { day: 3, open: 0, broken: 0, ends: 99, all: 4 })
  const e = estimate(m, [{ calls: 100, bytes: 40_000, answer: 1000 }, { calls: 2, bytes: 4000, answer: 100, atMost: 500 }], lab, 50)
  assert.equal(Math.round(e.about * 1000) / 1000, 3.006)
  assert.ok(e.most > 3 * e.about)
  assert.deepEqual([e.big, e.fits, e.lab], [true, true, { limit: 20, today: 3, left: 17, fills: 99 }])
  assert.equal(estimate(m, [{ calls: 1000, bytes: 40_000, answer: 1000 }], lab, 50).short, 'lab')
  assert.equal(estimate(m, [{ calls: 100, bytes: 40_000, answer: 1000 }], lab, 1).short, 'model')
  assert.deepEqual(estimate({ ...m, money: undefined }, [{ calls: 9, bytes: 9, answer: 9 }], moneyOf(0, null), 0), { free: true, about: 0, most: 0, big: false, fits: true, lab: { limit: 0, today: 0, left: 0, fills: null } })
})

test('the page: a mix from beginning to end, the family and the costs', async () => {
  const m = await two()
  const w = await makeWorld({ web: (dir) => ({ keeperData: dir, creatureData: dir, send: (c) => m.s.handle(c) }) })
  try {
    writeFileSync(join(w.dir, 'setup.json'), JSON.stringify({ setupDone: true, passwordChanged: true, choices: {} }))
    const cookie = (await fetch(w.base + '/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: PASSWORD }) })).headers.get('set-cookie')!.split(';')[0]!
    const call = async (method: string, path: string, body?: unknown) => { const r = await fetch(w.base + path, { method, headers: { cookie, origin: w.base, 'content-type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }); return { status: r.status, v: await r.json() as any } }
    assert.equal((await fetch(w.base + '/api/family')).status, 401)
    const { v: { mix } } = await call('POST', '/api/mix', { a: { creature: 1 }, b: { creature: m.other } })
    assert.equal(mix.questions.length, 8)
    assert.equal((await call('PUT', `/api/mix/${mix.id}`, { genes: { beliefs: { a: ['beliefs-0'], b: [] } } })).v.mix.child.counts.beliefs, 1)
    assert.equal((await call('GET', `/api/mix/${mix.id}`)).v.mix.id, mix.id)
    assert.equal((await call('POST', `/api/mix/${mix.id}/help`, { model: 'claude' })).status, 409)
    const born = await call('POST', '/api/creatures', { runtime: 'container', lifespanDays: null, mode: 'with', name: 'Ada', from: { mix: mix.id } })
    assert.equal(born.status, 200, JSON.stringify(born.v)); await helper.lastBirth
    assert.equal((await call('POST', `/api/mix/${mix.id}/into`, { side: 'a' })).v.creature, 1)
    assert.equal((await call('GET', `/api/mix/${mix.id}`)).status, 404)
    assert.equal((await call('GET', '/api/family')).v.people.length, 3)
    assert.equal((await call('PUT', '/api/lab', { day: 7 })).status, 200)
    const costs = (await call('GET', '/api/costs')).v
    assert.deepEqual([costs.lab.limit, costs.today, costs.creatures[0].plan], [7, 0, true])
    assert.equal((await call('GET', '/api/costs/days?days=57')).status, 400)
    assert.equal((await call('POST', '/api/command', { do: 'costs-days', days: 7 })).status, 400)
    for (const c of ['mix-start', 'family-get', 'lab-set']) assert.equal((await call('POST', '/api/command', { do: c })).status, 400)
    assert.equal((await call('DELETE', '/api/family')).status, 404)
  } finally { await w.close() }
})
