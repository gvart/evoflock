import { execFileSync } from 'node:child_process'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { join } from 'node:path'
import { mindWorld, PRICE } from './fixtures/minds.ts'
import { fakePi, good } from './fixtures/probe.ts'
import { engineAt, T } from './fixtures/life.ts'
import { pathsOf } from '../src/creatures.ts'
import { startFakeOpenai } from '../../engine/test/fixtures/fake-openai.mjs'
import { checkMind } from '../../engine/src/mind.ts'
import { BASE, byToken, givenTo, keyOf, keyReader, limitOf, moneyTrouble, priceMark, readDesk, readModels, saveModel, type Money } from '../src/models.ts'
import { limitWarning, relist } from '../src/minds.ts'
import * as helper from '../src/helper.ts'
import { KeyRefused } from '../src/look.ts'

const KEY = 'sk-or-SENTINEL-key-4321'
const FORBIDDEN = /owner|keeper|observ|monitor|watch|recorder|sensor|mirror|seen/i
const time = { kind: 'time', minutesPerDay: 60 }
const dear = { ...PRICE, output: 20 }
const says = (r: helper.Result) => [r.status, r.error]

test('a paid model is saved with its price and limits; it has 64,000 tokens of memory, or less when it has less', async () => {
  const w = mindWorld()
  const before = Date.now()
  const { model: m } = await w.addPaid()
  assert.deepEqual([m!.provider, m!.baseUrl, m!.contextWindow, m!.keyEnd, m!.money!.price, m!.money!.deepPrice, m!.money!.day, m!.money!.week], ['openrouter', BASE.openrouter, 64_000, '4321', PRICE, null, 2, 10])
  assert.ok(m!.money!.checkedAt >= before)
  w.listed.now = [{ id: 'z/plain', contextWindow: 32_000, price: PRICE, thinks: true }]
  const { model: small } = await w.addPaid()
  assert.deepEqual([small!.contextWindow, small!.thinks, small!.money!.list], [32_000, true, { price: PRICE, deepPrice: null }])
  assert.equal((await w.addPaid({ contextWindow: 100_000 })).model!.contextWindow, 100_000)
  w.listed.now = new Error('no internet')
  const noPrice = (await w.addPaid({ money: null })).model!
  assert.deepEqual([noPrice.money, noPrice.contextWindow], [undefined, 64_000])
})

test('a model of each provider can be added, always at its own address', async () => {
  const w = mindWorld()
  for (const provider of ['openai', 'gemini', 'anthropic'] as const) {
    const { model: m } = await w.addPaid({ provider, money: { price: PRICE, day: 5, week: 10 } })
    assert.deepEqual([m!.provider, m!.baseUrl, m!.contextWindow, m!.keyEnd, m!.money!.day], [provider, BASE[provider], 64_000, '4321', 5])
    assert.deepEqual(says(await w.addPaid({ provider, baseUrl: 'https://example.com' })), [400, 'the address of this provider is fixed and cannot be entered'])
  }
  assert.equal(readModels(w.models).length, 3)
  assert.deepEqual(says(await w.addPaid({ provider: 'x' })), [400, 'provider must be local, chatgpt, openrouter, openai, gemini or anthropic'])
})

test('the engine must be one that can speak to such a model, also the older one that could be put back', async () => {
  const w = mindWorld()
  const { model: m } = await w.addPaid({ provider: 'gemini' })
  const no = [409, 'This creature cannot think with a model of this provider yet. It has to be updated, and to finish one wake with the new version first.']
  const give = async () => says(await w.s.handle({ do: 'creature-model', model: m!.id }))
  const without = () => rmSync(join(w.e.creatureHome, 'engine', 'src', 'adapter', 'gateway.ts'))
  without()
  assert.deepEqual(await give(), no)
  const hours = w.saved('gemini', { money: undefined })
  assert.deepEqual(says(await w.s.handle({ do: 'creature-model', model: hours.id, limit: time })), no, 'also without money')
  assert.equal(w.mindOf(1), null)
  const g = repo(w.e.creatureHome)
  g('init', '-q', '-b', 'main'); g('add', '-A'); g('commit', '-qm', 'old'); g('tag', 'last-good')
  engineAt(w.e.creatureHome)
  assert.deepEqual(await give(), no)
  g('tag', '-d', 'last-good')
  assert.deepEqual(await give(), [undefined, undefined])
})

test('whether it thinks comes from the list, else openai and gemini do', async () => {
  const w = mindWorld()
  const thinks = async (provider: keyof typeof BASE) => {
    const m = w.saved(provider, { modelId: 'old', money: undefined })
    return (await w.s.handle({ do: 'model-change', id: m.id, set: { modelId: 'z/plain' } })).model!.thinks
  }
  assert.deepEqual([await thinks('openai'), await thinks('gemini'), await thinks('openrouter'), await thinks('anthropic')], [true, true, undefined, undefined])
  w.listed.now = [{ id: 'z/plain', contextWindow: null, price: null, thinks: false }]
  assert.equal(await thinks('openai'), false)
})

test('a daily limit under one largest call is refused, with the amount in the sentence', async () => {
  const w = mindWorld()
  // 384,000 tokens at 2.5 and 16,000 at 10
  const low = 'One answer from this model can cost up to $1.12. The daily limit must be at least that.'
  assert.deepEqual(says(await w.addPaid({ money: { price: PRICE, day: 1.11, week: 10 } })), [400, low])
  const { model: m } = await w.addPaid({ money: { price: PRICE, day: 1.12, week: 1.12 } })
  const change = async (set: object) => says(await w.s.handle(fresh(w.models, m!.id, set)))
  assert.deepEqual(await change({ money: { day: 1 } }), [400, low])
  assert.match(String((await change({ money: { price: dear } }))[1]), /up to \$1\.28\./)
  assert.match(String((await change({ contextWindow: 128_000 }))[1]), /up to \$2\.08\./)
  assert.match(String((await change({ deepId: 'z/deep', money: { deepPrice: dear } }))[1]), /up to \$1\.28\./, 'deep thinking too')
  assert.deepEqual(readModels(w.models), [m], 'nothing was changed')
  assert.deepEqual(await change({ name: 'New' }), [undefined, undefined])
  assert.deepEqual(await change({ money: { day: 5, week: 20 } }), [undefined, undefined])
  const now = readModels(w.models)[0]!.money!
  assert.deepEqual([now.day, now.week, now.price, now.checkedAt], [5, 20, PRICE, m!.money!.checkedAt], 'a raised limit does not say that the price was looked at')
})

test('what is no price or no limit is refused, and nothing is saved', async () => {
  const w = mindWorld()
  const money = { price: PRICE, day: 2, week: 10 }
  const cases: [object, RegExp][] = [
    [{ money: { ...money, day: 0 } }, /daily limit/], [{ money: { ...money, day: 2.005 } }, /daily limit/], [{ money: { ...money, day: '2' } }, /daily limit/], [{ money: { ...money, day: null } }, /daily limit/], [{ money: { price: PRICE, week: 5 } }, /daily limit/],
    [{ money: { ...money, week: NaN } }, /weekly limit/], [{ money: { ...money, week: 1.5 } }, /week.* at least .*day/],
    [{ money: { day: 2, week: 10 } }, /price/], [{ money: { ...money, price: { ...PRICE, output: -1 } } }, /price/], [{ money: { ...money, price: { input: 1 } } }, /price/], [{ money: { ...money, spent: 0 } }, /unexpected/], [{ money: 5 }, /money/],
    [{ deepId: 'z/deep' }, /deep thinking needs a price/],
    [{ modelId: 'z/plain:online' }, /online/], [{ deepId: 'z/plain:ONLINE', money: { ...money, deepPrice: PRICE } }, /online/],
    [{ provider: 'claude' }, /connected for each creature/], [{ provider: 'acme' }, /provider/], [{ baseUrl: 'https://evil.example/v1' }, /address/],
  ]
  for (const [over, why] of cases) { const r = await w.addPaid({ ...over }); assert.equal(r.status, 400, JSON.stringify(over)); assert.match(r.error!, why) }
  assert.deepEqual(readModels(w.models), [])
  assert.equal(existsSync(join(w.models, 'keys.json')), false)
})

test('a long price that begins at no whole number of tokens above 0 is refused, when added and when changed', async () => {
  const w = mindWorld()
  const over = (above: unknown) => ({ ...PRICE, over: { ...PRICE, above } })
  const { model: m } = await w.addPaid({ money: { price: over(200_000), day: 2, week: 10 } })
  for (const n of [200_000.5, 0, -1, '200000', null]) {
    for (const r of [await w.addPaid({ money: { price: over(n), day: 2, week: 10 } }), await w.s.handle(fresh(w.models, m!.id, { money: { price: over(n) } }))]) {
      assert.equal(r.status, 400, String(n))
      assert.match(r.error!, /not a price/)
    }
  }
  assert.deepEqual(readModels(w.models), [m])
})

test('an entry keeps its id whatever is changed, and no other one gets it after a delete: its spending is counted by it', async () => {
  const w = mindWorld()
  const { model: m } = await w.addPaid()
  for (const set of [{ name: 'New' }, { key: 'sk-or-another-key-1' }, { modelId: 'z/other', money: { price: PRICE } }, { money: { day: 3 } }, { deepId: 'z/deep', money: { deepPrice: PRICE } }]) {
    assert.equal((await w.s.handle(fresh(w.models, m!.id, set))).model!.id, m!.id, JSON.stringify(set))
  }
  assert.equal((await w.s.handle({ do: 'model-change', id: m!.id, set: { id: 'm1' } })).status, 400)
  assert.equal((await w.addPaid({ id: m!.id })).status, 400, 'and nobody chooses one')
  assert.equal((await w.s.handle({ do: 'model-remove', id: m!.id })).ok, true)
  const ids = new Set([m!.id])
  for (let i = 0; i < 20; i++) {
    const { model: n } = await w.addPaid()
    assert.equal(ids.has(n!.id), false)
    ids.add(n!.id)
    await w.s.handle({ do: 'model-remove', id: n!.id })
  }
})

test('a model with no fixed price cannot be saved with money, only with a limit in hours', async () => {
  const w = mindWorld()
  w.listed.now = [{ id: 'z/auto', contextWindow: null, price: null, varies: true }]
  for (const over of [{ modelId: 'z/auto' }, { deepId: 'z/auto', money: { price: PRICE, deepPrice: PRICE, day: 2, week: 10 } }]) {
    const r = await w.addPaid(over)
    assert.equal(r.status, 400); assert.match(r.error!, /no fixed price/)
  }
  const { model: m } = await w.addPaid({ modelId: 'z/auto', money: null })
  assert.match((await w.s.handle({ do: 'model-change', id: m!.id, set: { money: { price: PRICE, day: 2, week: 10 } } })).error!, /no fixed price/)
})

test('another model needs its own price; what was the old one\'s is dropped', async () => {
  const w = mindWorld()
  const { model: m } = await w.addPaid({ deepId: 'z/deep', contextWindow: 70_000, money: { price: PRICE, deepPrice: PRICE, day: 5, week: 10 } })
  const change = (set: object) => w.s.handle(fresh(w.models, m!.id, set))
  assert.match((await change({ modelId: 'z/other' })).error!, /price/)
  assert.match((await change({ deepId: 'z/other' })).error!, /deep thinking needs a price/)
  assert.equal((await change({ deepId: null })).model!.money!.deepPrice, null)
  const r = (await change({ modelId: 'z/other', money: { price: dear } })).model!
  assert.deepEqual([r.contextWindow, r.money!.price, r.money!.day], [64_000, dear, 5])
})

test('a changed address on openrouter is refused, and its key is only ever returned for that address', async () => {
  const w = mindWorld()
  const { model: m } = await w.addPaid()
  const change = (set: object) => w.s.handle(fresh(w.models, m!.id, set))
  for (const set of [{ baseUrl: 'https://evil.example/v1' }, { baseUrl: 'https://evil.example/v1', key: 'sk-new-key-123456' }, { baseUrl: BASE.openrouter }, { provider: 'local' }, { provider: 'openai' }]) assert.equal((await change(set)).status, 400, JSON.stringify(set))
  const key = keyReader(w.models)
  assert.deepEqual([key(m!.id, BASE.openrouter), key(m!.id, 'https://evil.example/v1'), key(m!.id, BASE.openai)], [KEY, null, null])
  assert.deepEqual(keyOf(w.models, m!.id), { key: KEY, url: BASE.openrouter })
})

test('giving a paid model without a limit works; with minutes it is refused; a share above the total is refused', async () => {
  const w = mindWorld()
  const { model: m } = await w.addPaid()
  const give = (limit?: unknown) => w.s.handle({ do: 'creature-model', model: m!.id, ...(limit ? { limit } : {}) })
  assert.deepEqual(await give(), { ok: true })
  assert.deepEqual(givenTo(w.models, 1)!.limit, { kind: 'money', day: null, week: null })
  for (const [limit, why] of [[time, /money, not in minutes/], [{ kind: 'usage' }, /money/], [{ kind: 'money', day: 2.01 }, /\$2\.00 a day/], [{ kind: 'money', week: 11 }, /\$10\.00 a week/], [{ kind: 'money', day: 1.11 }, /up to \$1\.12/], [{ kind: 'money', week: 1 }, /up to \$1\.12/],
    [{ kind: 'money', day: -1 }, /amount/], [{ kind: 'money', day: 2, week: 1.5 }, /week/], [{ kind: 'money', dayly: 1.5 }, /unexpected.*dayly/]] as const) {
    const r = await give(limit)
    assert.equal(r.status, 400, JSON.stringify(limit)); assert.match(r.error!, why)
  }
  assert.equal((await give({ kind: 'money', day: 1.5, week: 5 })).ok, true)
  assert.deepEqual((await w.s.handle({ do: 'creature-model-get' })).mind!.limit, { kind: 'money', day: 1.5, week: 5 })
  const hours = await w.add()
  assert.match((await w.s.handle({ do: 'creature-model', model: hours.id, limit: { kind: 'money', day: 1, week: 2 } })).error!, /minutes a day/)
})

test('mind.json has no amount, no price, no share and no end of life', async () => {
  const w = mindWorld()
  const lives = join(w.e.keeperData, 'lives.json')
  writeFileSync(lives, JSON.stringify([{ ...JSON.parse(readFileSync(lives, 'utf8'))[0], lifespanDays: 3, diesAt: T + 3 * 86_400_000 }]))
  const { model: m } = await w.addPaid()
  assert.equal((await w.s.handle({ do: 'creature-model', model: m!.id, limit: { kind: 'money', day: 1.5, week: 5 } })).ok, true)
  assert.equal(givenTo(w.models, 1)!.lifeEnds, T + 3 * 86_400_000)
  assert.deepEqual(w.mindOf(1), { via: 'relay', name: 'z/plain', model: 'z/plain', deep: null, contextWindow: 64_000, limit: { kind: 'money' } })
  const o = w.saved('openai', { name: 'gpt-x', modelId: 'gpt-x', thinks: true })
  assert.equal((await w.s.handle({ do: 'creature-model', model: o.id })).ok, true)
  assert.deepEqual(w.mindOf(1), { via: 'relay', name: 'gpt-x', model: 'gpt-x', deep: null, contextWindow: 64_000, format: 'responses', thinks: true, limit: { kind: 'money' } })
  assert.doesNotMatch(JSON.stringify(w.mindOf(1)), FORBIDDEN)
  assert.deepEqual([checkMind(w.e.dataDir).problem, checkMind(w.e.dataDir).mind!.limit], [null, { kind: 'money' }], 'the engine reads it')
})

const OLD = 'This creature cannot keep to a limit in money yet. It has to be updated, and to finish one wake with the new version first.'
const forgets = (home: string) => rmSync(join(home, 'engine', 'src', 'purse.ts'))
test('a model with money is refused for a creature whose engine does not know money', async () => {
  const w = mindWorld()
  const { model: m } = await w.addPaid()
  const hours = await w.add({ key: KEY })
  forgets(w.e.creatureHome)
  assert.deepEqual(says(await w.s.handle({ do: 'creature-model', model: m!.id })), [409, OLD])
  assert.deepEqual([w.mindOf(1), givenTo(w.models, 1), w.services], [null, null, []])
  assert.equal((await w.s.handle({ do: 'creature-model', model: hours.id, limit: time })).ok, true)
  // nor does it come to one by way of the model it has
  const before = w.mindOf(1)
  assert.deepEqual(says(await w.s.handle({ do: 'model-change', id: hours.id, set: { money: { price: PRICE, day: 2, week: 10 } } })), [409, OLD])
  assert.deepEqual([w.mindOf(1), readModels(w.models).find((x) => x.id === hours.id)!.money], [before, undefined])
  assert.equal((await w.s.handle({ do: 'model-change', id: hours.id, set: { name: 'New' } })).ok, true)
  rmSync(join(w.e.creatureHome, 'engine'), { recursive: true })
  assert.deepEqual(says(await w.s.handle({ do: 'creature-model', model: m!.id })), [409, OLD], 'nor one whose engine is not there')
  engineAt(w.e.creatureHome)
  assert.equal((await w.s.handle({ do: 'creature-model', model: m!.id })).ok, true)
})

/** The engine folder as a repo: what the guard puts back is the commit with the tag. */
const repo = (home: string) => (...a: string[]) => execFileSync('git', ['-C', join(home, 'engine'), '-c', 'user.name=c', '-c', 'user.email=c@localhost', '-c', 'commit.gpgsign=false', '-c', 'tag.gpgsign=false', '-c', 'gc.auto=0', ...a],
  { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], env: { PATH: '/usr/bin:/bin', HOME: '/nonexistent', GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' } })
test('a model with money is refused while the guard could put back an engine that does not know money', async () => {
  const w = mindWorld()
  const { model: m } = await w.addPaid()
  const give = async () => says(await w.s.handle({ do: 'creature-model', model: m!.id }))
  const g = repo(w.e.creatureHome)
  forgets(w.e.creatureHome)
  g('init', '-q', '-b', 'main'); g('add', '-A'); g('commit', '-qm', 'old'); g('tag', 'last-good')
  engineAt(w.e.creatureHome)
  g('add', '-A'); g('commit', '-qm', 'updated')
  assert.deepEqual(await give(), [409, OLD])
  assert.deepEqual([w.mindOf(1), givenTo(w.models, 1)], [null, null])
  // a branch of that name says nothing
  g('branch', 'last-good')
  assert.deepEqual(await give(), [409, OLD])
  g('tag', '-f', 'last-good')
  assert.deepEqual(await give(), [undefined, undefined])
  // without the tag nothing is ever put back
  g('tag', '-d', 'last-good')
  assert.deepEqual(await give(), [undefined, undefined])
})

test('git that gives no answer about the older engine is a no', async () => {
  const w = mindWorld()
  const { model: m } = await w.addPaid()
  const g = repo(w.e.creatureHome)
  g('init', '-q', '-b', 'main')
  // a creature can make its own repo hang whoever reads it
  execFileSync('mkfifo', [join(w.e.creatureHome, 'engine', '.git', 'refs', 'tags', 'last-good')])
  const from = Date.now()
  assert.deepEqual(says(await w.s.handle({ do: 'creature-model', model: m!.id })), [409, OLD])
  assert.ok(Date.now() - from < 20_000)
})

test('the same for a creature in a container', async () => {
  const w = mindWorld()
  const { model: m } = await w.addPaid()
  assert.equal((await w.s.handle({ do: 'creature-new', runtime: 'container', lifespanDays: null, mode: 'with' })).ok, true)
  await helper.lastBirth
  const { home } = pathsOf(w.roots, 2)
  forgets(home)
  assert.deepEqual(says(await w.s.handle({ do: 'creature-model', creature: 2, model: m!.id })), [409, OLD])
  engineAt(home)
  assert.equal((await w.s.handle({ do: 'creature-model', creature: 2, model: m!.id })).ok, true)
})

test('the engine reads the format and what thinks without a complaint, when the limit is one it knows', async () => {
  const w = mindWorld()
  const m = w.saved('gemini', { money: undefined, thinks: true })
  assert.equal((await w.s.handle({ do: 'creature-model', model: m.id, limit: time })).ok, true)
  assert.equal(w.mindOf(1).format, 'gemini')
  assert.equal(checkMind(w.e.dataDir).problem, null)
})

test('money that comes to be counted changes the limit of who has the model; it stays counted while someone does', async () => {
  const w = mindWorld()
  const m = await w.add({ key: KEY, baseUrl: 'https://llm.example' })
  await w.s.handle({ do: 'creature-model', model: m.id, limit: time })
  const r = await w.s.handle({ do: 'model-change', id: m.id, set: { money: { price: PRICE, day: 2, week: 10 } } })
  assert.deepEqual([r.ok, r.model!.contextWindow, r.model!.provider], [true, 64_000, 'local'])
  assert.deepEqual(w.mindOf(1).limit, { kind: 'money' })
  assert.deepEqual((await w.s.handle({ do: 'creature-model-get' })).mind!.limit, { kind: 'money', day: null, week: null })
  const no = await w.s.handle({ do: 'model-change', id: m.id, set: { money: null } })
  assert.equal(no.status, 409)
  assert.match(no.error!, /in use/)
})

test('the end of life comes from the life record, not from life.json in the creature\'s folder', async () => {
  const w = mindWorld()
  const lives = join(w.e.keeperData, 'lives.json')
  const ends = (diesAt: number | null) => writeFileSync(lives, JSON.stringify([{ ...JSON.parse(readFileSync(lives, 'utf8'))[0], diesAt }]))
  const { model: m } = await w.addPaid()
  writeFileSync(join(w.e.dataDir, 'life.json'), JSON.stringify({ lifeId: 1, bornAt: T, lifespanDays: 1, diesAt: T + 5, mode: 'with' }))
  await w.s.handle({ do: 'creature-model', model: m!.id })
  assert.equal(givenTo(w.models, 1)!.lifeEnds, undefined)
  ends(T + 7)
  await w.s.settleMinds(true)
  assert.equal(givenTo(w.models, 1)!.lifeEnds, T + 7, 'also when it changed meanwhile')
  const good = readFileSync(lives, 'utf8')
  writeFileSync(lives, '{')
  await w.s.settleMinds(true)
  assert.equal(givenTo(w.models, 1)!.lifeEnds, T + 7, 'a record that cannot be read ends no life')
  writeFileSync(lives, good)
  ends(null)
  await w.s.settleMinds(true)
  assert.equal(givenTo(w.models, 1)!.lifeEnds, undefined)
})

test('a creature born with a paid model has the end of its own life from the start', async () => {
  const w = mindWorld()
  const { model: m } = await w.addPaid()
  assert.equal((await w.s.handle({ do: 'creature-new', runtime: 'container', lifespanDays: 3, mode: 'with', model: m!.id })).ok, true)
  await helper.lastBirth
  assert.equal(givenTo(w.models, 2)!.lifeEnds, T + 3 * 86_400_000)
})

test('a list price that rose counts at once; one that fell waits for the owner', async () => {
  const w = mindWorld()
  const at = (price: object) => [{ id: 'z/plain', contextWindow: 32_000, price: price as typeof PRICE }]
  w.listed.now = at(PRICE)
  const { model: m } = await w.addPaid({ contextWindow: 64_000, money: { price: PRICE, day: 1.12, week: 10 } })
  assert.equal(relist(m!, at(PRICE)).money!.confirm, undefined)
  const up = relist(m!, at({ ...PRICE, output: 20, input: 1 }))
  assert.deepEqual([up.money!.price, up.money!.confirm, up.money!.checkedAt], [dear, true, m!.money!.checkedAt], 'each part by itself')
  assert.match(limitWarning(up)!, /up to \$1\.28.*daily limit/)
  assert.equal(limitWarning(m!), null)
  const down = relist(m!, at({ ...PRICE, output: 5 }))
  assert.deepEqual([down.money!.price, down.money!.confirm], [PRICE, true])
  assert.deepEqual(relist(m!, []), m, 'a list without it says nothing')
  assert.deepEqual(relist(m!, [{ id: 'z/plain', contextWindow: null, price: null }]), m)
  // confirmed: the price that was typed counts, also under the list, until the list rises again
  saveModel(w.models, up)
  w.listed.now = at(dear)
  const ok = (await w.s.handle(fresh(w.models, m!.id, { money: { price: PRICE } }))).model!
  assert.deepEqual([ok.money!.price, ok.money!.confirm], [PRICE, undefined])
  assert.deepEqual(relist(ok, at(dear)).money, ok.money)
  assert.equal(relist(ok, at({ ...dear, output: 21 })).money!.price.output, 21)
})

test('no model is given while its limit is under one call; a dearer list makes it so', async () => {
  const w = mindWorld()
  const { model: m } = await w.addPaid({ money: { price: PRICE, day: 1.12, week: 10 } })
  saveModel(w.models, relist(m!, [{ id: 'z/plain', contextWindow: null, price: dear }]))
  assert.match((await w.s.handle({ do: 'creature-model', model: m!.id })).error!, /up to \$1\.28/)
})

test('a test compares the price with the list again, also when the model does not answer', async () => {
  const fake = await startFakeOpenai(good)
  const w = mindWorld({ relayPort: Number(new URL(fake.url).port), test: () => ({ bin: fakePi(), timeoutMs: 20_000 }) })
  try {
    const { model: m } = await w.addPaid()
    w.listed.now = [{ id: 'z/plain', contextWindow: 9000, price: dear, thinks: true }]
    const r = await w.s.handle({ do: 'model-test', id: m!.id })
    assert.equal(r.ok, true, r.error)
    assert.deepEqual([r.model!.money!.price, r.model!.money!.confirm, r.model!.contextWindow, r.model!.thinks], [dear, true, 64_000, true])
    assert.notEqual(r.model!.test, null)
    assert.deepEqual(readModels(w.models), [r.model])
  } finally { await fake.close() }
})

/** A change from a form that was filled just now. */
const fresh = (dir: string, id: string, set: any) => {
  const m = readModels(dir).find((x) => x.id === id)
  return { do: 'model-change', id, set: m?.money && (set.money?.price || set.money?.deepPrice) ? { ...set, money: { priceMark: priceMark(m), ...set.money } } : set }
}
const at = (price: object | null, more: object = {}) => [{ id: 'z/plain', contextWindow: 64_000, price: price as typeof PRICE | null, ...more }]
const twice = { input: 4, cached: 0.2, write: 5, output: 20 }

test('while the list cannot be read, no money is set at OpenRouter; a lower limit always is', async () => {
  const w = mindWorld()
  const { model: m } = await w.addPaid()
  w.listed.now = new Error('no internet')
  const away = [503, 'The price list could not be read. Try again in a moment.']
  const change = (set: object) => w.s.handle(fresh(w.models, m!.id, set))
  assert.deepEqual(says(await w.addPaid()), away)
  for (const set of [{ money: { day: 3 } }, { money: { price: dear } }, { money: { price: PRICE, day: 2, week: 11 } }, { modelId: 'z/other', money: { price: PRICE } }, { deepId: 'z/deep', money: { deepPrice: PRICE } }]) assert.deepEqual(says(await change(set)), away, JSON.stringify(set))
  assert.deepEqual(readModels(w.models), [m])
  assert.deepEqual((await change({ money: { day: 1.5 } })).model!.money, { ...m!.money, day: 1.5 })
  assert.equal((await change({ money: { price: PRICE, day: 1.4, week: 5 } })).ok, true, 'also when the whole form is sent')
  assert.equal((await change({ name: 'New' })).ok, true)
  assert.equal((await w.addPaid({ money: null })).ok, true)
  assert.equal((await w.s.handle({ do: 'model-change', id: w.saved('openai').id, set: { money: { day: 3 } } })).ok, true, 'its list is on this machine')
})

test('a model whose price is fixed no more is noted, given to nobody and not counted on, until the list has a price again', async () => {
  const w = mindWorld()
  w.listed.now = at(PRICE)
  const { model: m } = await w.addPaid()
  const change = (set: object) => w.s.handle(fresh(w.models, m!.id, set))
  assert.equal(moneyTrouble(m!), null)
  const gone = relist(m!, at(null, { varies: true }))
  assert.deepEqual([gone.money!.varies, gone.money!.price], [true, PRICE])
  assert.match(moneyTrouble(gone)!, /no fixed price/)
  saveModel(w.models, gone)
  assert.deepEqual(readModels(w.models), [gone])
  const no = await w.s.handle({ do: 'creature-model', model: m!.id })
  assert.equal(no.status, 409); assert.match(no.error!, /no fixed price/)
  w.listed.now = at(null, { varies: true })
  assert.match((await change({ money: { day: 3 } })).error!, /no fixed price/)
  const lower = (await change({ money: { day: 1.5 } })).model!
  assert.deepEqual([lower.money!.day, lower.money!.varies], [1.5, true])
  assert.equal(relist(gone, []).money!.varies, true, 'a list without it says nothing')
  assert.equal(relist(gone, at(PRICE)).money!.varies, undefined)
  saveModel(w.models, gone)
  w.listed.now = []
  assert.match((await change({ deepId: 'z/deep', money: { deepPrice: PRICE, day: 5 } })).error!, /no fixed price/, 'another deep model does not change that')
  assert.equal((await change({ money: null })).ok, true)
})

test('a list price that rose is not passed over in a change', async () => {
  const w = mindWorld()
  w.listed.now = at(PRICE)
  const { model: m } = await w.addPaid({ money: { price: PRICE, day: 5, week: 20 } })
  w.listed.now = at(twice)
  const change = async (set: object) => { saveModel(w.models, m!); const r = await w.s.handle(fresh(w.models, m!.id, set)); return (r.model?.money ?? r) as Money & helper.Result }
  const rose = { ...m!.money, price: twice, list: { price: twice, deepPrice: null }, confirm: true }
  assert.deepEqual(await change({ money: { day: 6 } }), { ...rose, day: 6 })
  assert.deepEqual(await change({ money: { price: PRICE, day: 6, week: 20 } }), { ...rose, day: 6 }, 'the old price sent again confirms nothing')
  assert.deepEqual(await change({ money: { price: { ...PRICE, output: 11 } } }), rose, 'nor does another one below it: the rise is news')
  const seen = await change({ money: { price: twice } })
  assert.deepEqual([seen.price, seen.confirm], [twice, undefined])
  assert.match((await change({ contextWindow: 200_000 })).error!, /up to \$6\.32/, 'a larger memory is measured by the new price')
  // a lower limit is taken, also when the new price would ask for more
  assert.deepEqual(await change({ money: { day: 1.5 } }), { ...rose, day: 1.5 })
  // one that fell: the old price sent again keeps it
  w.listed.now = at({ ...PRICE, output: 5 })
  const kept = await change({ money: { price: PRICE } })
  assert.deepEqual([kept.price, kept.confirm], [PRICE, undefined])
})

test('a price from a form that was filled before the price or the list changed is refused, and nothing is stored', async () => {
  const w = mindWorld()
  w.listed.now = at(PRICE)
  const { model: m } = await w.addPaid({ money: { price: PRICE, day: 5, week: 20 } })
  const old = priceMark(m!)
  const send = (money: object) => w.s.handle({ do: 'model-change', id: m!.id, set: { money } })
  const late = [409, 'The price changed in the meantime. Please look at it again.']
  w.listed.now = at(twice)
  await w.s.readPrices()
  const [now] = readModels(w.models)
  for (const money of [{ price: PRICE, priceMark: old }, { price: twice, priceMark: old }, { price: PRICE }, { price: PRICE, priceMark: 5 }, { deepPrice: PRICE, priceMark: old }, { price: PRICE, day: 1.5, priceMark: old }]) assert.deepEqual(says(await send(money)), late, JSON.stringify(money))
  assert.deepEqual(readModels(w.models), [now])
  assert.equal((await send({ day: 6 })).ok, true, 'a limit alone needs no mark')
  assert.equal(priceMark(readModels(w.models)[0]!), priceMark(now!), 'and does not change it')
  assert.equal((await send({ price: twice, priceMark: priceMark(now!) })).model!.money!.confirm, undefined)
  // a list that fell changes it too, though the price stays
  const [then] = readModels(w.models)
  assert.notEqual(priceMark(relist(then!, at(PRICE))), priceMark(then!))
  assert.notEqual(priceMark(relist(then!, at(null, { varies: true }))), priceMark(then!))
  assert.equal(priceMark((await w.addPaid({ money: null })).model!), null)
})

test('a refused change keeps the rise that was found with it', async () => {
  const w = mindWorld()
  w.listed.now = at(PRICE)
  const { model: m } = await w.addPaid()
  w.listed.now = at(twice)
  const set = { money: { price: PRICE, priceMark: priceMark(m!), day: 2.1, week: 10 } }
  assert.match((await w.s.handle({ do: 'model-change', id: m!.id, set })).error!, /up to \$2\.24/)
  assert.deepEqual(readModels(w.models), [{ ...m!, money: { ...m!.money, price: twice, list: { price: twice, deepPrice: null }, confirm: true } }])
  assert.equal((await w.s.handle({ do: 'model-change', id: m!.id, set: { money: { ...set.money, day: 3 } } })).status, 409, 'so the same form cannot confirm the old price')
})

test('a price list that cannot be read is tried again in an hour, else in a day; the first failure of a row is logged, without what was said', async (t) => {
  const w = mindWorld()
  await w.addPaid()
  const said: string[] = []
  t.mock.method(console, 'error', (...a: unknown[]) => { said.push(a.join(' ')) })
  const waits: number[] = []
  let next: () => Promise<void> = async () => {}
  const away = new Error('https://x/?key=sk-SENTINEL')
  w.listed.now = away
  await w.s.keepPrices((fn, ms) => { next = fn; waits.push(ms) })
  await next(); await next()
  assert.equal(said.length, 1)
  assert.match(said[0]!, /price list of openrouter could not be read/)
  assert.doesNotMatch(said[0]!, /SENTINEL|https?:/)
  w.listed.now = at(twice)
  await next()
  assert.deepEqual(readModels(w.models)[0]!.money!.price, twice)
  w.listed.now = away
  await next()
  assert.equal(said.length, 2, 'a new row')
  const h = 3_600_000
  assert.deepEqual(waits, [h, h, h, 24 * h, h])
})

test('a limit that no call fits in any more can still be lowered', async () => {
  const w = mindWorld()
  const { model: m } = await w.addPaid({ money: { price: PRICE, day: 1.2, week: 10 } })
  saveModel(w.models, relist(m!, at(twice)))
  const change = (set: object) => w.s.handle(fresh(w.models, m!.id, set))
  assert.equal((await change({ money: { day: 0.5 } })).ok, true)
  assert.equal((await change({ money: { day: 1.3 } })).status, 400)
})

test('a share is never more than its model may have now', async () => {
  const w = mindWorld()
  const { model: m } = await w.addPaid({ money: { price: PRICE, day: 10, week: 50 } })
  await w.s.handle({ do: 'creature-model', model: m!.id, limit: { kind: 'money', day: 9, week: 40 } })
  const { model: low } = await w.s.handle({ do: 'model-change', id: m!.id, set: { money: { day: 2, week: 3 } } })
  const capped = { kind: 'money', day: 2, week: 3 }
  assert.deepEqual([limitOf(low!, givenTo(w.models, 1)!), (await w.s.handle({ do: 'creature-model-get' })).mind!.limit], [capped, capped])
  assert.deepEqual(limitOf(low!, { limit: { kind: 'money', day: null, week: 2.5 } }), { kind: 'money', day: null, week: 2.5 })
})

test('the prices are read again: OpenRouter\'s each time, the installed ones at the start; a failure changes nothing', async () => {
  const w = mindWorld()
  const { model: a } = await w.addPaid()
  const o = w.saved('openai')
  await w.addPaid({ money: null }); await w.add()
  w.listed.asked.length = 0
  w.listed.now = at(twice)
  await w.s.readPrices()
  const now = () => readModels(w.models).map((m) => m.money?.price)
  assert.deepEqual([w.listed.asked, now()], [[['openrouter', ['z/plain'], KEY]], [twice, PRICE, undefined, undefined]])
  assert.deepEqual([a, o].map((x) => readModels(w.models).find((m) => m.id === x!.id)!.money!.confirm), [true, undefined])
  await w.s.readPrices(true)
  assert.deepEqual(now(), [twice, twice, undefined, undefined])
  const before = readFileSync(join(w.models, 'models.json'), 'utf8')
  w.listed.now = new Error('no internet')
  await w.s.readPrices(true)
  assert.equal(readFileSync(join(w.models, 'models.json'), 'utf8'), before)
})

test('an entry whose money cannot be read stays in the file, is shown, and is given to nobody', async () => {
  const w = mindWorld()
  const { model: m } = await w.addPaid(), { model: other } = await w.addPaid()
  await w.s.handle({ do: 'creature-model', model: m!.id })
  const { token } = givenTo(w.models, 1)!
  const file = join(w.models, 'models.json')
  const broken = { ...m!, money: { ...m!.money, day: 0 } }
  writeFileSync(file, JSON.stringify([broken, other]))
  assert.equal((await w.s.handle({ do: 'model-change', id: other!.id, set: { name: 'New' } })).ok, true)
  assert.equal((await w.addPaid()).ok, true)
  assert.deepEqual(JSON.parse(readFileSync(file, 'utf8'))[0], broken)
  assert.deepEqual([readModels(w.models).length, byToken(w.models, token)], [2, null], 'nobody can call it')
  const shown = (await w.s.handle({ do: 'model-list' })).models!.find((x) => x.id === m!.id)!
  assert.deepEqual([shown.broken, shown.money, shown.name, shown.usedBy], [true, undefined, 'Paid', [1]])
  assert.equal((await w.s.handle({ do: 'creature-model-get' })).mind!.model!.name, 'Paid')
  assert.equal((await w.s.handle({ do: 'creature-model', model: m!.id, limit: time })).ok, false)
  assert.equal((await w.s.handle({ do: 'model-remove', id: m!.id })).status, 409)
  await w.s.handle({ do: 'creature-model', model: other!.id })
  await w.s.settleMinds()
  assert.equal((await w.s.handle({ do: 'model-remove', id: m!.id })).ok, true)
  assert.deepEqual([keyOf(w.models, m!.id), readFileSync(file, 'utf8').includes(m!.id)], [null, false])
})

/** Stands in for GET /spend of Task 4. */
async function spendServer(answer: () => unknown, status = 200) {
  const asked: { url?: string; word?: string }[] = []
  const s = createServer((req, res) => { asked.push({ url: req.url, word: req.headers.authorization }); const v = answer(); if (v === undefined) return; res.writeHead(status); res.end(typeof v === 'string' ? v : JSON.stringify(v)) })
  await new Promise<void>((r) => s.listen(0, '127.0.0.1', r))
  return { port: (s.address() as AddressInfo).port, asked, close: () => { s.closeAllConnections(); return new Promise((r) => s.close(r)) } }
}
const none = { day: 0, week: 0, held: { day: 0, week: 0 }, open: 0, broken: 0, creatures: {} }

test('a zone written into the creature\'s config.json or limits.json does not reach desk.json', async () => {
  const w = mindWorld()
  writeFileSync(join(w.e.dataDir, 'config.json'), '{"timeZone":"Pacific/Kiritimati"}')
  writeFileSync(join(w.e.dataDir, 'control', 'limits.json'), '{"timeZone":"Pacific/Kiritimati"}')
  w.s.openDesk()
  const d = readDesk(w.models)
  assert.equal(d.timeZone, Intl.DateTimeFormat().resolvedOptions().timeZone)
  assert.match(d.ask, /^[0-9a-f]{64}$/)
  assert.equal((await w.s.handle({ do: 'model-list' })).timeZone, d.timeZone)
  w.s.openDesk()
  assert.notEqual(readDesk(w.models).ask, d.ask, 'a new word at each start')
})

test('another clock for the home: its programs, the limits and everybody who lives there go by it, also whoever is born later', async (t) => {
  const was = process.env.TZ
  t.after(() => { if (was === undefined) delete process.env.TZ; else process.env.TZ = was })
  const w = mindWorld()
  w.s.openDesk()
  const { ask } = readDesk(w.models)
  for (const zone of [undefined, 'Mars', 5]) assert.equal((await w.s.handle({ do: 'zone-set', zone })).status, 400)
  assert.equal((await w.s.handle({ do: 'zone-set', zone: 'Asia/Tokyo' })).ok, true)
  assert.deepEqual(readDesk(w.models), { timeZone: 'Asia/Tokyo', ask })
  assert.equal(new Date(0).getHours(), 9)
  assert.equal((await w.s.handle({ do: 'settings-get' })).timeZone, 'Asia/Tokyo')
  assert.equal(JSON.parse(readFileSync(join(w.e.dataDir, 'control', 'limits.json'), 'utf8')).timeZone, 'Asia/Tokyo')
  // a start of the home keeps it
  w.s.openDesk()
  assert.equal(readDesk(w.models).timeZone, 'Asia/Tokyo')
})

test('what work on a project cost is asked of the relay, and only counted for a model with a price', async () => {
  const f = await spendServer(() => ({ usd: 0.25 }))
  const w = mindWorld({ relayPort: f.port })
  try {
    w.s.openDesk()
    const of = [{ id: 7, creature: 1, from: 1000, to: 2000 }, { id: 8, creature: 1, from: 3000, to: null }]
    assert.deepEqual(await w.s.handle({ do: 'project-spent', of }), { ok: true, workCosts: of.map(({ id }) => ({ id, usd: 0, counted: false })) })
    assert.equal(f.asked.length, 0, 'without such a model nobody is asked')
    const { model: m } = await w.addPaid()
    await w.s.handle({ do: 'creature-model', model: m!.id, limit: { kind: 'money', day: 1, week: 5 } })
    assert.deepEqual((await w.s.handle({ do: 'project-spent', of })).workCosts, of.map(({ id }) => ({ id, usd: 0.25, counted: true })))
    assert.deepEqual(f.asked.map((x) => x.url).sort(), ['/spend/of?creature=1&from=1000&to=2000', '/spend/of?creature=1&from=3000'])
    for (const bad of [undefined, [{ id: 1 }], [{ id: 1, creature: 1, from: '1&creature=2', to: null }]]) assert.equal((await w.s.handle({ do: 'project-spent', of: bad } as any)).status, 400)
  } finally { await f.close() }
  assert.equal((await w.s.handle({ do: 'project-spent', of: [{ id: 7, creature: 1, from: 1, to: null }] })).status, 503, 'never taken for nothing')
})

test('wake-now with no money left is 409 and writes no file; with the relay away it is 503 and writes none', async () => {
  let now: Record<string, object> = {}
  const f = await spendServer(() => now)
  const w = mindWorld({ relayPort: f.port })
  try {
    w.s.openDesk()
    const file = join(w.e.dataDir, 'control', 'wake-now')
    const wake = () => w.s.handle({ do: 'wake-now' })
    assert.deepEqual([await wake(), f.asked.length], [{ ok: true }, 0], 'on Claude nobody asks about money')
    const { model: m } = await w.addPaid()
    await w.s.handle({ do: 'creature-model', model: m!.id, limit: { kind: 'money', day: 1.5, week: 5 } })
    const { rmSync } = await import('node:fs')
    // an opening call: 80,000 tokens at 2.5 and 16,000 at 10, $0.36
    const day = 'The money for today is used up.', week = 'The money for this week is used up.'
    const cases: [string, object, string | null][] = [
      ['nothing spent', { ...none }, null],
      ['just enough', { ...none, day: 1.64, week: 1.64 }, null],
      ['the day', { ...none, day: 1.65, week: 1.65 }, day],
      ['the week', { ...none, day: 0, week: 9.65 }, week],
      ['both', { ...none, day: 1.9, week: 9.9 }, week],
      ['its share', { ...none, day: 1.2, week: 1.2, creatures: { 1: { day: 1.2, week: 1.2 } } }, day],
      ['the share of the week', { ...none, day: 0, week: 4.8, creatures: { 1: { day: 0, week: 4.8 } } }, week],
      ['its share, while another one\'s call is open', { ...none, day: 1.5, week: 1.5, open: 1, creatures: { 1: { day: 1.2, week: 1.2 } } }, day],
      ['another one\'s share', { ...none, day: 1.2, week: 1.2, creatures: { 2: { day: 1.2, week: 1.2 } } }, null],
      ['only open calls are in the way', { ...none, day: 1.9, week: 1.9, open: 1 }, null],
      ['held for a last wake later this week', { ...none, day: 1.5, week: 1.5, held: { day: 0, week: 0.4 } }, null],
      ['held, and the week is short', { ...none, day: 0, week: 9.5, held: { day: 0, week: 0.4 } }, week],
    ]
    for (const [name, total, why] of cases) {
      now = { [m!.id]: total }
      rmSync(file, { force: true })
      const r = await wake()
      assert.deepEqual(r, why ? { ok: false, error: why, status: 409 } : { ok: true }, name)
      assert.equal(existsSync(file), !why, name)
    }
    now = {}
    assert.equal((await wake()).ok, true, 'a model that was never called has spent nothing')
    saveModel(w.models, relist(m!, at({ ...PRICE, output: 200 })))
    assert.deepEqual(says(await wake()), [409, 'The limit of its model is too low to begin. Raise it.'], 'and one call can still be too dear: no new day helps')
    saveModel(w.models, relist(m!, at(null, { varies: true })))
    assert.match((await wake()).error!, /no fixed price/)
    saveModel(w.models, m!)
    assert.equal((await wake()).ok, true)
    assert.deepEqual(f.asked.at(-1), { url: '/spend', word: `Bearer ${readDesk(w.models).ask}` })
    rmSync(file)
    now = { [m!.id]: { day: 'x' } }
    assert.equal((await wake()).status, 503)
    await f.close()
    assert.equal((await wake()).status, 503)
    assert.equal(existsSync(file), false)
  } finally { await f.close() }
})

test('money held for a last wake today is not there for another wake today', async () => {
  const f = await spendServer(() => ({ [readModels(w.models)[0]!.id]: { ...none, day: 1.5, week: 1.5, held: { day: 0.4, week: 0.4 } } }))
  const w = mindWorld({ relayPort: f.port })
  try {
    w.s.openDesk()
    const lives = join(w.e.keeperData, 'lives.json')
    writeFileSync(lives, JSON.stringify([{ ...JSON.parse(readFileSync(lives, 'utf8'))[0], diesAt: T + 60_000 }]))
    const { model: m } = await w.addPaid()
    await w.s.handle({ do: 'creature-model', model: m!.id })
    assert.equal((await w.s.handle({ do: 'wake-now' })).status, 409)
  } finally { await f.close() }
})

test('model-spend passes the totals on; without an answer in time it is 503', async () => {
  let answer: unknown = {}
  const f = await spendServer(() => answer)
  const w = mindWorld({ relayPort: f.port })
  try {
    assert.equal((await w.s.handle({ do: 'model-spend' })).status, 503, 'no desk yet')
    w.s.openDesk()
    answer = { m1: { ...none, day: 0.42, creatures: { 1: { day: 0.42, week: 0.42 } } } }
    assert.deepEqual(await w.s.handle({ do: 'model-spend' }), { ok: true, spend: answer })
    for (const bad of ['{', [], 7, { m1: { ...none, week: -1 } }, { m1: { ...none, held: 0 } }, { m1: { ...none, held: { day: 1 } } }, { m1: { ...none, creatures: { 1: { day: 1 } } } }]) { answer = bad; assert.equal((await w.s.handle({ do: 'model-spend' })).status, 503, JSON.stringify(bad)) }
    answer = undefined
    const at = Date.now()
    assert.equal((await w.s.handle({ do: 'model-spend' })).status, 503)
    assert.ok(Date.now() - at < 5000)
  } finally { await f.close() }
})

test('model-prices gives what the list says, nothing for a model it does not have, and says when it cannot be read', async () => {
  const w = mindWorld()
  w.listed.now = [{ id: 'z/plain', contextWindow: 32_000, price: PRICE, thinks: true }]
  const ask = (o: object) => w.s.handle({ do: 'model-prices', provider: 'openrouter', modelId: 'z/plain', ...o })
  assert.deepEqual(await ask({}), { ok: true, listed: w.listed.now[0] })
  assert.deepEqual(await ask({ modelId: 'z/gone' }), { ok: true, listed: { id: 'z/gone', contextWindow: null, price: null, missing: true } })
  for (const o of [{ provider: 'local' }, { provider: 'claude' }, { provider: 'toString' }, { modelId: '-x' }, { modelId: 'z/plain:online' }, { extra: 1 }]) assert.equal((await ask(o)).status, 400, JSON.stringify(o))
  w.listed.now = new Error('no internet')
  assert.deepEqual(await ask({}), { ok: false, error: 'The price list could not be read. Try again in a moment.', status: 503 })
})

test('no command answers with a key, the word of desk.json or a creature\'s token', async () => {
  const f = await spendServer(() => ({}))
  const w = mindWorld({ relayPort: f.port })
  try {
    w.s.openDesk()
    const said: unknown[] = []
    const run = async (c: object) => { said.push(await w.s.handle(c)) }
    await run({ do: 'model-add', set: { name: 'Paid', provider: 'openrouter', modelId: 'z/plain', key: KEY, money: { price: PRICE, day: 2, week: 10 } } })
    const [m] = readModels(w.models)
    for (const c of [{ do: 'model-change', id: m!.id, set: { key: KEY, money: { day: 3 } } }, { do: 'model-change', id: m!.id, set: { baseUrl: KEY } }, { do: 'creature-model', model: m!.id }, { do: 'creature-model-get' }, { do: 'wake-now' }, { do: 'model-list' }, { do: 'model-spend' }, { do: 'model-prices', provider: 'openrouter', modelId: 'z/plain' }, { do: 'model-test', id: m!.id }, { do: 'settings-get' }, { do: 'model-remove', id: m!.id }]) await run(c)
    const secrets = [KEY, readDesk(w.models).ask, givenTo(w.models, 1)!.token]
    for (const s of secrets) assert.equal(JSON.stringify(said).includes(s), false)
  } finally { await f.close() }
})

const OTHER = 'sk-or-SENTINEL-other-8765'
test('the list is read with the key that was typed, else with the saved one; only OpenRouter gets it', async () => {
  const w = mindWorld()
  w.listed.now = at(PRICE)
  const keys = async (c: object) => { w.listed.asked.length = 0; const r = await w.s.handle(c); assert.equal(r.ok, true, r.error); return w.listed.asked.map((a) => a[2]) }
  const money = { price: PRICE, day: 2, week: 10 }
  const add = (over: object) => ({ do: 'model-add', set: { name: 'Paid', provider: 'openrouter', modelId: 'z/plain', money, ...over } })
  assert.deepEqual(await keys(add({ key: ` ${KEY} ` })), [KEY])
  const [m] = readModels(w.models)
  assert.deepEqual(await keys(add({})), [null])
  const openai = w.saved('openai')
  assert.deepEqual(await keys({ do: 'model-change', id: openai.id, set: { key: KEY, money: { day: 3 } } }), [null])
  const change = (set: object) => ({ do: 'model-change', id: m!.id, set })
  assert.deepEqual(await keys(change({ money: { day: 3 } })), [KEY])
  assert.deepEqual(await keys(change({ key: OTHER, money: { day: 2.5 } })), [OTHER])
  assert.deepEqual(await keys(change({ money: { day: 2 } })), [OTHER])
  const prices = (over: object) => ({ do: 'model-prices', provider: 'openrouter', modelId: 'z/plain', ...over })
  assert.deepEqual(await keys(prices({})), [null])
  assert.deepEqual(await keys(prices({ key: KEY })), [KEY])
  assert.deepEqual(await keys(prices({ id: m!.id })), [OTHER])
  assert.deepEqual(await keys(prices({ id: m!.id, key: KEY })), [KEY])
  assert.deepEqual(await keys(prices({ id: openai.id })), [null], 'the key of another provider')
  assert.deepEqual(await keys(prices({ provider: 'openai', key: KEY })), [null])
  assert.equal((await w.s.handle(prices({ key: 'a b' }))).status, 400)
  assert.deepEqual(await keys(change({ key: null, money: { day: 1.5 } })), [null])
})

test('a refused key is said at the step that needs the list; a lower limit is still taken', async (t) => {
  const w = mindWorld()
  const { model: m } = await w.addPaid()
  const said: string[] = []
  t.mock.method(console, 'error', (...a: unknown[]) => { said.push(a.join(' ')) })
  w.listed.now = new KeyRefused('the server did not accept this key')
  const no = [400, 'OpenRouter does not accept this key. Check it, or enter another one.']
  const change = (set: object) => w.s.handle(fresh(w.models, m!.id, set))
  assert.deepEqual(says(await w.addPaid()), no)
  assert.deepEqual(says(await w.addPaid({ money: null })), no)
  assert.deepEqual(says(await w.s.handle({ do: 'model-prices', provider: 'openrouter', modelId: 'z/plain', key: KEY })), no)
  assert.deepEqual(says(await change({ key: OTHER, money: { day: 1.5 } })), no)
  assert.deepEqual(says(await change({ money: { day: 3 } })), no)
  assert.deepEqual(readModels(w.models), [m])
  assert.equal((await change({ money: { day: 1.5 } })).model!.money!.day, 1.5)
  assert.equal(await w.s.readPrices(), false)
  assert.doesNotMatch(said.join(), /SENTINEL/)
})

test('each saved model gets the prices of its own key; one refused key leaves the others their prices', async () => {
  const w = mindWorld()
  w.listed.now = at(PRICE)
  for (const key of [KEY, OTHER, KEY]) assert.equal((await w.addPaid({ key })).ok, true)
  w.listed.asked.length = 0
  w.listed.now = (key) => at(key === OTHER ? twice : PRICE)
  const now = () => readModels(w.models).map((m) => m.money!.price)
  assert.equal(await w.s.readPrices(), true)
  assert.deepEqual([w.listed.asked, now()], [[['openrouter', ['z/plain'], KEY], ['openrouter', ['z/plain'], OTHER]], [PRICE, twice, PRICE]])
  w.listed.now = (key) => (key === KEY ? new KeyRefused('no') : at({ ...twice, output: 30 }))
  assert.equal(await w.s.readPrices(), false)
  assert.deepEqual(now(), [PRICE, { ...twice, output: 30 }, PRICE])
})

test('after a test the list is read with the key of the model', async (t) => {
  const f = await startFakeOpenai(good)
  const w = mindWorld({ relayPort: Number(new URL(f.url).port), test: () => ({ bin: fakePi() }) })
  t.after(() => f.close())
  const { model: m } = await w.addPaid()
  w.listed.asked.length = 0
  w.listed.now = new KeyRefused('no')
  t.mock.method(console, 'error', () => {})
  assert.equal((await w.s.handle({ do: 'model-test', id: m!.id })).ok, true)
  assert.deepEqual(w.listed.asked.map((a) => a[2]), [KEY])
})
