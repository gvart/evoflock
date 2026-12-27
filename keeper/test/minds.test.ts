import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, chmodSync, readdirSync, readFileSync, renameSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { checkMind } from '../../engine/src/mind.ts'
import { mindWorld, LOGIN } from './fixtures/minds.ts'
import { assignmentOf, givenTo, keyReader, putGiven, readModels, removeModel, saveModel } from '../src/models.ts'
import { mindEnv, readSecret, writeSecret } from '../src/minds.ts'
import { boardEnv } from '../src/board-tokens.ts'
import { NoAnswer } from '../src/creature-fs.ts'
import * as helper from '../src/helper.ts'

const time = (minutesPerDay = 60) => ({ kind: 'time', minutesPerDay })
const KEY = 'sk-local-SENTINEL-key-9876'
const files = (dir: string): string[] => readdirSync(dir, { recursive: true, withFileTypes: true }).filter((d) => d.isFile()).map((d) => join(d.parentPath, d.name))

test('a model is given: the engine reads the mind.json that was written, and the token is in the env file', async () => {
  const w = mindWorld()
  const m = await w.add({ deepId: 'qwen3:70b', contextWindow: 32768 })
  assert.deepEqual(await w.s.handle({ do: 'creature-model', creature: 1, model: m.id, limit: time(90) }), { ok: true })
  assert.deepEqual(checkMind(w.e.dataDir), { problem: null, mind: { via: 'relay', name: 'qwen3:8b', model: 'qwen3:8b', deep: 'qwen3:70b', contextWindow: 32768, limit: time(90) } })
  assert.equal(w.env(), `MIND_URL=http://127.0.0.1:8091/v1\nMIND_TOKEN=${givenTo(w.models, 1)!.token}\nPI_BIN=/opt/pi/node_modules/.bin/pi\n${LOGIN}`)
  assert.equal(statSync(w.envFile).mode & 0o777, 0o600)
})

test('a running creature without a token is started again with it; one that has it is not', async () => {
  const w = mindWorld()
  const a = await w.add(), b = await w.add({ modelId: 'gemma:12b' })
  await w.s.handle({ do: 'creature-model', model: a.id, limit: time() })
  assert.deepEqual(w.services, ['stop', 'start'])
  await w.s.handle({ do: 'creature-model', model: b.id, limit: time() })
  assert.deepEqual(w.services, ['stop', 'start'])
  assert.equal(w.mindOf(1).model, 'gemma:12b')
})

for (const kind of ['wake', 'sleep']) test(`a creature without a token is not disturbed during a ${kind}: it gets the token and the model after it`, async () => {
  const w = mindWorld()
  const m = await w.add()
  const end = w.wake(kind)
  assert.deepEqual(await w.s.handle({ do: 'creature-model', model: m.id, limit: time() }), { ok: true, waiting: true })
  await w.s.settleMinds()
  assert.deepEqual([w.services, w.env(), w.mindOf(1), assignmentOf(w.models, 1)], [[], LOGIN, null, m.id])
  end()
  await w.s.settleMinds()
  assert.deepEqual(w.services, ['stop', 'start'])
  assert.match(w.env(), /^MIND_TOKEN=/m)
  assert.equal(w.mindOf(1).model, 'qwen3:8b')
  await w.s.settleMinds()
  assert.equal(w.services.length, 2)
})

test('changed back to Claude before it got the model: nothing of it is left', async () => {
  const w = mindWorld()
  const m = await w.add()
  w.wake()
  await w.s.handle({ do: 'creature-model', model: m.id, limit: time() })
  assert.equal((await w.s.handle({ do: 'creature-model', model: 'claude', limit: { kind: 'usage' } })).ok, true)
  assert.deepEqual([w.env(), w.mindOf(1), givenTo(w.models, 1)], [LOGIN, null, null])
})

test('what cannot be given is refused with a plain reason, and nothing is written', async () => {
  const w = mindWorld({ login: false })
  const m = await w.add()
  const failed = (o: object) => { const id = `m${readModels(w.models).length}`; saveModel(w.models, { ...m, id, ...o }); return id }
  const t = { at: 1, answered: true, tools: true, error: null }
  const cases: [unknown, unknown, number, RegExp][] = [
    [failed({ test: { ...t, tools: false } }), time(), 409, /cannot use tools/],
    [failed({ test: { ...t, answered: false, error: 'wrong key' } }), time(), 409, /did not answer: wrong key/],
    [failed({ contextWindow: 15_999 }), time(), 409, /16,000/],
    ['gone', time(), 404, /no such model/],
    [m.id, { kind: 'usage' }, 400, /minutes/], [m.id, undefined, 400, /minutes/], [m.id, time(0), 400, /1 to 1440/], [m.id, time(1441), 400, /1 to 1440/], [m.id, time(1.5), 400, /1 to 1440/],
    ['claude', time(), 400, /usage/],
    ['claude', { kind: 'usage' }, 409, /not connected/],
    [5, time(), 400, /model/],
  ]
  for (const [model, limit, status, why] of cases) {
    const r = await w.s.handle({ do: 'creature-model', model, limit })
    assert.deepEqual([r.ok, r.status], [false, status], JSON.stringify([model, limit]))
    assert.match(r.error!, why)
  }
  assert.deepEqual([w.env(), w.mindOf(1), givenTo(w.models, 1), w.services], ['', null, null, []])
  assert.equal((await w.s.handle({ do: 'creature-model', model: failed({ contextWindow: 16_000, test: t }), limit: time() })).ok, true)
})

test('when mind.json cannot be written, the model it had stays, also in its env file', async () => {
  const w = mindWorld()
  const a = await w.add(), b = await w.add({ modelId: 'gemma:12b' })
  const control = join(w.e.dataDir, 'control')
  const block = () => { renameSync(control, `${control}-real`); symlinkSync(`${control}-real`, control) }
  const free = () => { rmSync(control); renameSync(`${control}-real`, control) }
  block()
  assert.equal((await w.s.handle({ do: 'creature-model', model: a.id, limit: time() })).ok, false)
  assert.deepEqual([givenTo(w.models, 1), w.env(), w.services], [null, LOGIN, []])
  free()
  await w.s.handle({ do: 'creature-model', model: a.id, limit: time(30) })
  block()
  assert.equal((await w.s.handle({ do: 'creature-model', model: b.id, limit: time() })).ok, false)
  free()
  assert.deepEqual([assignmentOf(w.models, 1), givenTo(w.models, 1)!.limit, w.mindOf(1).model], [a.id, time(30), 'qwen3:8b'])
})

test('back to Claude: it is told so with its own model settings, keeps its token, and follows a later change of them', async () => {
  const w = mindWorld()
  const m = await w.add()
  const claude = { do: 'creature-model', model: 'claude', limit: { kind: 'usage' } }
  assert.equal((await w.s.handle(claude)).ok, true)
  assert.deepEqual([w.mindOf(1), givenTo(w.models, 1), w.env()], [null, null, LOGIN], 'one that never had another keeps having no mind.json')
  await w.s.handle({ do: 'settings', set: { models: { routine: 'sonnet' } } })
  assert.equal(w.mindOf(1), null)
  await w.s.handle({ do: 'creature-model', model: m.id, limit: time() })
  const { token } = givenTo(w.models, 1)!
  assert.equal((await w.s.handle(claude)).ok, true)
  assert.deepEqual(checkMind(w.e.dataDir).mind, { via: 'claude', name: 'Claude Sonnet', model: 'sonnet', deep: 'opus', contextWindow: null, limit: { kind: 'usage' } })
  await w.s.handle({ do: 'settings', set: { models: { routine: 'opus' } } })
  assert.equal(w.mindOf(1).name, 'Claude Opus')
  await w.s.handle({ do: 'creature-model', model: m.id, limit: time() })
  assert.deepEqual([givenTo(w.models, 1)!.token, w.services.length], [token, 2])
  writeFileSync(join(w.e.dataDir, 'config.json'), '{"models":{"routine":"some-model"}}')
  rmSync(join(w.e.dataDir, 'control', 'limits.json'))
  await w.s.handle(claude)
  assert.equal(w.mindOf(1).name, 'Claude')
})

test('a changed entry reaches the creatures that use it; a new name alone does not touch their file', async () => {
  const w = mindWorld()
  const a = await w.add(), b = await w.add()
  await w.s.handle({ do: 'creature-model', model: a.id, limit: time(45) })
  const file = join(w.e.dataDir, 'control', 'mind.json')
  const ino = statSync(file).ino
  await w.s.handle({ do: 'model-change', id: a.id, set: { name: 'Another name' } })
  await w.s.handle({ do: 'model-change', id: b.id, set: { modelId: 'other' } })
  assert.equal(statSync(file).ino, ino)
  await w.s.handle({ do: 'model-change', id: a.id, set: { modelId: 'gemma:12b', contextWindow: 65536 } })
  assert.deepEqual([w.mindOf(1).name, w.mindOf(1).model, w.mindOf(1).contextWindow, w.mindOf(1).limit], ['gemma:12b', 'gemma:12b', 65536, time(45)])
})

test('a key goes only to the address it was saved for', async () => {
  const w = mindWorld()
  const m = await w.add({ key: KEY })
  const keyOf = (id: string) => keyReader(w.models)(id, readModels(w.models).find((x) => x.id === id)!.baseUrl!)
  assert.deepEqual([m.keyEnd, keyOf(m.id)], ['9876', KEY])
  const change = (set: object) => w.s.handle({ do: 'model-change', id: m.id, set })
  let r = await change({ baseUrl: 'other:11434' })
  assert.deepEqual([r.status, /key/.test(r.error!)], [400, true])
  assert.equal(readModels(w.models)[0]!.baseUrl, 'http://host:11434/v1')
  assert.equal((await change({ baseUrl: 'http://host:11434/' })).ok, true, 'the same address, written another way')
  assert.equal((await change({ baseUrl: 'other:11434', key: 'short' })).model!.keyEnd, null, 'a short key shows nothing')
  assert.equal(keyOf(m.id), 'short')
  r = await change({ baseUrl: 'third:1' })
  assert.equal(r.status, 400, 'a short key is a key, though it is not shown')
  assert.equal((await change({ baseUrl: 'third:1', key: '' })).ok, true)
  assert.equal(keyOf(m.id), null)
  for (const key of ['with space', 'line\nbreak', 'é'.repeat(12), 5]) assert.equal((await change({ key })).status, 400)
})

test('a change of the model id, address or key clears the test; another does not', async () => {
  const w = mindWorld()
  const m = await w.add({ contextWindow: 32768 })
  const t = { at: 1, answered: true, tools: true, error: null }
  for (const [set, cleared] of [[{ name: 'N' }, false], [{ contextWindow: 20_000 }, false], [{ baseUrl: 'host:11434/v1' }, false], [{ modelId: 'x' }, true], [{ baseUrl: 'h2' }, true], [{ key: KEY }, true]] as const) {
    saveModel(w.models, { ...readModels(w.models)[0]!, test: t })
    const r = await w.s.handle({ do: 'model-change', id: m.id, set })
    assert.deepEqual(r.model!.test, cleared ? null : t, JSON.stringify(set))
  }
})

test('an entry is held to what an engine would take', async () => {
  const w = mindWorld()
  const ok = { name: 'N', provider: 'local', modelId: 'm', baseUrl: 'h' }
  for (const over of [{ name: '' }, { name: '“”' }, { name: 'a\nb' }, { name: 'x'.repeat(81) }, { modelId: '-rf' }, { modelId: '' }, { modelId: 'a\u2028b' }, { deepId: '--x' }, { contextWindow: 0 }, { contextWindow: 1.5 }, { baseUrl: undefined },
    { baseUrl: 'ftp://h' }, { baseUrl: 'http://me:pw@h' }, { baseUrl: 'http://h/?a=1' }, { baseUrl: 'http://h/#a' }, { provider: 'claude' }, { provider: 'x' }, { id: 'mine' }, { test: {} }]) {
    const r = await w.s.handle({ do: 'model-add', set: { ...ok, ...over } })
    assert.deepEqual([r.ok, r.status], [false, 400], JSON.stringify(over))
  }
  assert.deepEqual(readModels(w.models), [])
  assert.equal((await w.s.handle({ do: 'model-change', id: 'claude', set: { name: 'x' } })).status, 400)
  assert.equal((await w.s.handle({ do: 'model-change', id: 'gone', set: { name: 'x' } })).status, 404)
})

test('the list says who uses what; Claude is used by who is connected and has no other', async () => {
  const w = mindWorld()
  const m = await w.add({ key: KEY })
  const list = async () => (await w.s.handle({ do: 'model-list' })).models!.map((x) => [x.id, x.usedBy])
  assert.deepEqual(await list(), [['claude', [1]], [m.id, []]])
  assert.equal(w.mindOf(1), null)
  await w.s.handle({ do: 'creature-model', model: m.id, limit: time() })
  assert.deepEqual(await list(), [['claude', []], [m.id, [1]]])
  assert.equal((await w.s.handle({ do: 'model-remove', id: m.id })).status, 409)
  await w.s.handle({ do: 'creature-model', model: 'claude', limit: { kind: 'usage' } })
  assert.equal((await w.s.handle({ do: 'model-remove', id: m.id })).ok, true)
  assert.equal(keyReader(w.models)(m.id, m.baseUrl!), null)
  assert.equal((await w.s.handle({ do: 'model-remove', id: m.id })).status, 404)
})

test('a birth with a model needs no Claude: its first start has the token and mind.json; its death takes them away', async () => {
  const w = mindWorld()
  const m = await w.add()
  const r = await w.s.handle({ do: 'creature-new', runtime: 'container', lifespanDays: null, mode: 'with', model: m.id, limit: time(120) })
  assert.deepEqual(r, { ok: true, lifeId: 1, creatureId: 2 })
  await helper.lastBirth
  assert.match(w.envOf(2), /^MIND_URL=http:\/\/10\.90\.2\.1:8091\/v1$/m)
  assert.match(w.envOf(2), new RegExp(`^MIND_TOKEN=${givenTo(w.models, 2)!.token}$`, 'm'))
  assert.deepEqual([w.mindOf(2).via, w.mindOf(2).limit], ['relay', time(120)])
  assert.equal(w.calls.filter((c) => c.args[0] === 'run' && c.args.includes('-d')).length, 1, 'started once, with it')
  assert.deepEqual((await w.s.handle({ do: 'model-list' })).models!.map((x) => x.usedBy), [[1], [2]])
  assert.equal((await w.s.handle({ do: 'creature-end', confirmName: 'life 1', creature: 2 })).ok, true)
  assert.equal(givenTo(w.models, 2), null)
  assert.doesNotMatch(w.envOf(2), /MIND_|PI_BIN/)
  assert.equal((await w.s.handle({ do: 'model-remove', id: m.id })).ok, true)
  assert.equal((await w.s.handle({ do: 'creature-model', creature: 2, model: 'claude', limit: { kind: 'usage' } })).status, 409, 'nobody lives there')
})

test('a model is in use from the moment a birth with it begins: it cannot be removed under it', async () => {
  const w = mindWorld()
  const m = await w.add()
  await w.s.handle({ do: 'creature-new', runtime: 'container', lifespanDays: null, mode: 'with', model: m.id, limit: time(120) })
  // the birth goes on after this answer
  assert.equal(givenTo(w.models, 2), null)
  assert.deepEqual((await w.s.handle({ do: 'model-list' })).models!.map((x) => x.usedBy), [[1], [2]])
  const r = await w.s.handle({ do: 'model-remove', id: m.id })
  assert.deepEqual([r.ok, r.status], [false, 409])
  assert.equal((await w.s.handle({ do: 'model-remove' })).status, 404)
  await helper.lastBirth
  assert.equal(givenTo(w.models, 2)?.model, m.id)
})

test('a birth with a model that cannot be given leaves no creature; one without a model is as before', async () => {
  const w = mindWorld()
  const m = await w.add({ contextWindow: 8000 })
  const born = { do: 'creature-new', runtime: 'container', lifespanDays: null, mode: 'with' }
  assert.equal((await w.s.handle({ ...born, model: m.id, limit: time() })).status, 409)
  assert.equal((await w.s.handle({ ...born, limit: time() })).ok, false, 'a limit without a model')
  assert.deepEqual(w.s.ids(), [1])
  await w.s.handle(born)
  await helper.lastBirth
  assert.match(w.envOf(2), /^BOARD_URL=.*\nBOARD_TOKEN=[0-9a-f]{64}\nCLAUDE_CODE_OAUTH_TOKEN=\S+\n$/, 'only the sign-in that all have')
  assert.deepEqual([w.mindOf(2), givenTo(w.models, 2)], [null, null])
})

test('a creature in a container is given a model later: the address on its own network, and one new container with it', async () => {
  const w = mindWorld()
  const m = await w.add()
  await w.s.handle({ do: 'creature-new', runtime: 'container', lifespanDays: null, mode: 'with', model: 'claude', limit: { kind: 'usage' } })
  await helper.lastBirth
  assert.equal(givenTo(w.models, 2), null)
  const made = () => w.calls.filter((c) => c.args[0] === 'run' && c.args.includes('-d')).length
  assert.equal(made(), 1)
  for (const minutes of [60, 90]) assert.deepEqual(await w.s.handle({ do: 'creature-model', creature: 2, model: m.id, limit: time(minutes) }), { ok: true })
  assert.match(w.envOf(2), /^MIND_URL=http:\/\/10\.90\.2\.1:8091\/v1$/m)
  assert.deepEqual([made(), w.state.running.has('creature-2'), w.mindOf(2).limit], [2, true, time(90)])
})

test('without the program for it no model is given, at birth or later; Claude still is', async () => {
  const w = mindWorld()
  const m = await w.add()
  const born = { do: 'creature-new', runtime: 'container', lifespanDays: null, mode: 'with' }
  await w.s.handle({ ...born, model: 'claude', limit: { kind: 'usage' } })
  await helper.lastBirth
  w.program.there = false
  w.state.oldImage = true
  for (const c of [{ do: 'creature-model', creature: 1 }, { do: 'creature-model', creature: 2 }, born]) {
    const r = await w.s.handle({ ...c, model: m.id, limit: time() })
    assert.deepEqual([r.ok, r.status], [false, 409])
    assert.match(r.error!, /this machine lacks the program .* update it again/)
    assert.doesNotMatch(r.error!, /\bPi\b|\//)
  }
  assert.deepEqual([w.s.ids(), w.env(), givenTo(w.models, 1), givenTo(w.models, 2)], [[1, 2], LOGIN, null, null])
  assert.equal((await w.s.handle({ do: 'creature-model', model: 'claude', limit: { kind: 'usage' } })).ok, true)
  w.state.oldImage = false
  const made = () => w.calls.filter((c) => c.args[0] === 'run' && c.args.includes('-d')).length
  const n = made()
  assert.equal((await w.s.handle({ do: 'creature-model', creature: 2, model: m.id, limit: time() })).ok, true)
  assert.equal(made(), n + 1, 'its container was made anew, from the image as it is now')
  assert.match(w.envOf(2), /^PI_BIN=\/opt\/pi\/node_modules\/\.bin\/pi$/m)
  const asked = w.calls.filter((c) => c.args.includes('test')).at(-1)!.args
  assert.deepEqual(asked.slice(asked.indexOf('--network')), ['--network', 'none', 'localhost/creature', 'test', '-x', '/opt/pi/node_modules/.bin/pi'])
})

test('a refusal comes at once: the image is not asked first', async () => {
  const w = mindWorld()
  const m = await w.add()
  const born = { do: 'creature-new', runtime: 'container', lifespanDays: null, mode: 'with' }
  await w.s.handle(born)
  await helper.lastBirth
  let asked = 0
  w.one.mind!.ready = () => { asked++; return true }
  const run = w.runner.runAsync
  w.runner.runAsync = async (args, o) => { if (args.includes('test')) asked++; return run(args, o) }
  for (const c of [{ do: 'creature-model', creature: 1 }, { do: 'creature-model', creature: 2 }, { ...born, creature: 1, runtime: 'bare' }, born]) {
    for (const [model, limit, status] of [['nosuch', time(), 404], [m.id, { kind: 'usage' }, 400], [m.id, time(0), 400]] as const) {
      const r = await w.s.handle({ ...c, model, limit })
      assert.deepEqual([r.ok, r.status, asked], [false, status, 0], `${c.do} ${model}`)
    }
  }
  assert.equal((await w.s.handle({ do: 'creature-model', creature: 2, model: m.id, limit: time() })).ok, true)
  assert.equal(asked, 1, 'one that is allowed is still asked about')
})

test('asking the image for the program holds up nobody', async () => {
  const w = mindWorld()
  const m = await w.add()
  await w.s.handle({ do: 'creature-new', runtime: 'container', lifespanDays: null, mode: 'with' })
  await helper.lastBirth
  let answer = () => {}, asked = false
  const run = w.runner.runAsync
  w.runner.runAsync = async (args, o) => { if (args.includes('test')) asked = true, await new Promise<void>((r) => { answer = r }); return run(args, o) }
  const slow = w.s.handle({ do: 'creature-model', creature: 2, model: m.id, limit: time() })
  assert.equal((await w.s.handle({ do: 'model-list' })).ok, true)
  assert.equal(givenTo(w.models, 2), null)
  assert.ok(asked)
  answer()
  assert.equal((await slow).ok, true)
})

test('a models folder that cannot be read does not stop a birth without a model', async () => {
  const w = mindWorld()
  mkdirSync(w.models)
  writeFileSync(join(w.models, 'minds.json'), '[')
  const said: string[] = []
  const orig = console.error
  console.error = (...a: unknown[]) => { said.push(a.map(String).join(' ')) }
  try {
    await w.s.handle({ do: 'creature-new', runtime: 'container', lifespanDays: null, mode: 'with' })
    await helper.lastBirth
    assert.ok(w.state.running.has('creature-2'))
    assert.equal(said.length, 1)
  } finally { console.error = orig }
})

test('a waiting creature whose mind.json cannot be written is logged once, not at every try', async () => {
  const w = mindWorld()
  const m = await w.add()
  const end = w.wake()
  await w.s.handle({ do: 'creature-model', model: m.id, limit: time() })
  end()
  const control = join(w.e.dataDir, 'control')
  renameSync(control, `${control}-real`); symlinkSync(`${control}-real`, control)
  const said: string[] = []
  const orig = console.error
  console.error = (...a: unknown[]) => { said.push(a.map(String).join(' ')) }
  try { await w.s.settleMinds(); await w.s.settleMinds() } finally { console.error = orig }
  assert.equal(said.length, 1)
  rmSync(control); renameSync(`${control}-real`, control)
  await w.s.settleMinds()
  assert.equal(w.mindOf(1).model, 'qwen3:8b')
})

test('a birth whose model was removed meanwhile fails, and holds on to nothing', async () => {
  const w = mindWorld()
  const m = await w.add()
  await w.s.handle({ do: 'creature-new', runtime: 'container', lifespanDays: null, mode: 'with', model: m.id, limit: time() })
  removeModel(w.models, m.id) // not through the page, which refuses it now
  await helper.lastBirth
  assert.match(readFileSync(join(w.roots.keeperData, 'creatures', '2', 'birth.json'), 'utf8'), /failed.*no such model/)
  assert.equal(givenTo(w.models, 2), null)
})

test('a restored backup comes back with the mind it has now', async () => {
  const w = mindWorld()
  const m = await w.add()
  await w.s.handle({ do: 'creature-model', model: m.id, limit: time() })
  assert.equal((await w.s.handle({ do: 'backup' })).ok, true)
  writeFileSync(join(w.e.dataDir, 'control', 'mind.json'), '{"via":"old"}')
  const name = helper.listBackups(w.e.backupDir)[0]!
  assert.equal((await w.s.handle({ do: 'restore', name })).ok, true)
  assert.equal(w.mindOf(1).model, 'qwen3:8b')
})

test("at the helper's start: who lives gets its mind again, who died while it was away loses it", async () => {
  const w = mindWorld()
  const m = await w.add()
  await w.s.handle({ do: 'creature-model', model: m.id, limit: time() })
  const before = w.env()
  rmSync(join(w.e.dataDir, 'control', 'mind.json'))
  await w.s.settleMinds(true)
  assert.equal(w.mindOf(1).model, 'qwen3:8b')
  assert.deepEqual([w.env(), w.services.length], [before, 2], 'its env file and its process are left alone')
  const lives = join(w.e.keeperData, 'lives.json')
  writeFileSync(lives, readFileSync(lives, 'utf8').replace('"diedAt":null', '"diedAt":5'))
  await w.s.settleMinds(true)
  assert.deepEqual([givenTo(w.models, 1), w.env()], [null, LOGIN])
})

test('neither the key nor the name the owner typed is in a file the creature can read, and no answer holds the key', async () => {
  const w = mindWorld()
  const said: string[] = []
  const orig = { log: console.log, error: console.error }
  console.log = console.error = (...a: unknown[]) => { said.push(a.map(String).join(' ')) }
  try {
    const all: unknown[] = []
    const m = await w.add({ name: "Owner's PC", key: KEY })
    all.push(m)
    all.push(await w.s.handle({ do: 'creature-model', model: m.id, limit: time() }))
    all.push(await w.s.handle({ do: 'creature-new', runtime: 'container', lifespanDays: null, mode: 'with', model: m.id, limit: time() }))
    await helper.lastBirth
    all.push(await w.s.handle({ do: 'model-list' }))
    all.push(await w.s.handle({ do: 'model-change', id: m.id, set: { key: `${KEY} bad` } }))
    writeFileSync(join(w.models, 'keys.json'), '[')
    all.push(await w.s.handle({ do: 'model-change', id: m.id, set: { key: `${KEY}2` } }))
    assert.doesNotMatch(JSON.stringify(all) + said.join('\n'), /SENTINEL/)
    const readable = [...files(w.e.dataDir), ...files(w.e.creatureHome), ...files(w.roots.creaturesDir), ...files(w.roots.envDir), w.envFile]
    assert.ok(readable.some((f) => f.endsWith('mind.json')))
    for (const f of readable) assert.doesNotMatch(readFileSync(f, 'latin1'), /Owner's PC|SENTINEL-key/, f)
  } finally { Object.assign(console, orig) }
})

test('a secret file is never readable by others, whatever an earlier write left', () => {
  const w = mindWorld()
  writeFileSync(`${w.envFile}.tmp`, 'old', { mode: 0o644 })
  const old = process.umask(0)
  try { writeSecret(w.envFile, 'A=1\n') } finally { process.umask(old) }
  assert.equal(statSync(w.envFile).mode & 0o777, 0o600)
  assert.equal(existsSync(`${w.envFile}.tmp`), false)
  const env = mindEnv('A=1\n', 'http://x/v1', 't')
  assert.equal(mindEnv(boardEnv(env, 'u', 'b'), 'http://x/v1', 't'), boardEnv(env, 'u', 'b'), 'neither moves the lines of the other')
  assert.equal(boardEnv(mindEnv('BOARD_URL=u\nBOARD_TOKEN=b\n', 'x', 't'), 'u', 'b'), mindEnv('BOARD_URL=u\nBOARD_TOKEN=b\n', 'x', 't'))
})

const quietly = async (fn: (said: string[]) => Promise<void>) => {
  const said: string[] = []
  const orig = console.error
  console.error = (...a: unknown[]) => { said.push(a.map(String).join(' ')) }
  try { await fn(said) } finally { console.error = orig }
}

for (const how of ['a view that never ends', 'a pipe in its place']) test(`a brain that never answers (${how}) holds up nobody, and its creature waits`, async () => {
  const w = mindWorld()
  const m = await w.add()
  await w.s.handle({ do: 'creature-new', runtime: 'container', lifespanDays: null, mode: 'with' })
  await helper.lastBirth
  rmSync(w.brain); rmSync(`${w.brain}-wal`, { force: true }); rmSync(`${w.brain}-shm`, { force: true })
  if (how.includes('pipe')) execFileSync('mkfifo', [w.brain])
  else {
    const db = new DatabaseSync(w.brain)
    db.exec('CREATE VIEW wakes AS WITH RECURSIVE n(ended_at) AS (SELECT 1 UNION ALL SELECT ended_at + 1 FROM n) SELECT ended_at FROM n')
    db.close()
  }
  const slow = w.s.handle({ do: 'creature-model', model: m.id, limit: time() })
  const from = Date.now()
  assert.equal((await w.s.handle({ do: 'creature-model', creature: 2, model: m.id, limit: time() })).ok, true)
  assert.ok(Date.now() - from < 2500, 'another creature is answered meanwhile')
  assert.deepEqual(await slow, { ok: true, waiting: true })
  assert.ok(Date.now() - from < 6000)
  assert.deepEqual([w.services, w.env()], [[], LOGIN])
  const again = Date.now()
  await w.s.settleMinds()
  assert.ok(Date.now() - again < 1000, 'it is left alone for a while')
})

for (const how of ['stop', 'start'] as const) test(`a restart whose ${how} fails is owed, said so, and tried again`, () => quietly(async (said) => {
  const w = mindWorld()
  const m = await w.add()
  w.broken[how] = true
  assert.deepEqual(await w.s.handle({ do: 'creature-model', model: m.id, limit: time() }), { ok: true, waiting: true })
  assert.deepEqual(w.services, ['stop', 'start'], 'a start is tried whatever the stop did')
  await w.s.settleMinds(); await w.s.settleMinds()
  assert.equal(givenTo(w.models, 1)!.restart, true)
  assert.ok(said.length <= 2, said.join('\n'))
  w.broken[how] = false
  await w.s.settleMinds()
  assert.equal(givenTo(w.models, 1)!.restart, undefined)
  assert.equal(w.one.life!.ops.active(), true)
  const n = w.services.length
  await w.s.settleMinds()
  assert.equal(w.services.length, n)
}))

test('what a creature waits for is not done in the middle of its restore, and holds up no other', async () => {
  const w = mindWorld()
  const m = await w.add()
  await w.s.handle({ do: 'backup' })
  await w.s.handle({ do: 'creature-model', model: m.id, limit: time() })
  putGiven(w.models, 1, { ...givenTo(w.models, 1)!, restart: true })
  { const db = new DatabaseSync(w.brain); db.exec("INSERT INTO state VALUES ('later', 'yes')"); db.close() }
  const restored = () => { const db = new DatabaseSync(w.brain); try { return db.prepare("SELECT value FROM state WHERE key = 'later'").get() === undefined } finally { db.close() } }
  const settled: Promise<void>[] = [], starts: boolean[] = [], service = w.one.service
  w.one.service = (a) => { if (a === 'start') starts.push(restored()); service(a); if (a === 'stop' && !settled.length) { settled.push(w.s.settleMinds()); settled.push(w.s.handle({ do: 'creature-model', model: m.id, limit: time(30) }).then((r) => assert.equal(r.ok, true))) } }
  assert.equal((await w.s.handle({ do: 'restore', name: helper.listBackups(w.e.backupDir)[0]! })).ok, true)
  await Promise.all(settled)
  assert.ok(starts.length > 0 && starts.every(Boolean), 'started only with the brain that was restored')
  assert.equal(givenTo(w.models, 1)!.restart, undefined)
})

test('a creature whose files do not answer is tried again after pauses that grow to 5 minutes', () => quietly(async () => {
  const w = mindWorld()
  const m = await w.add()
  await w.s.handle({ do: 'creature-model', model: m.id, limit: time() })
  putGiven(w.models, 1, { ...givenTo(w.models, 1)!, restart: true })
  const tries: number[] = [], from = w.l.now.t, service = w.one.service
  w.one.service = (a) => { if (a === 'stop') return; tries.push((w.l.now.t - from) / 1000); throw new NoAnswer('its files did not answer') }
  for (; w.l.now.t < from + 1_200_000; w.l.now.t += 10_000) await w.s.settleMinds()
  assert.deepEqual(tries, [0, 30, 90, 210, 450, 750, 1050])
  w.one.service = service
  w.l.now.t += 300_000
  await w.s.settleMinds()
  assert.equal(givenTo(w.models, 1)!.restart, undefined)
}))

test('a helper that stopped between the env file and the restart does it at its next start, once the creature is asleep', async () => {
  const w = mindWorld()
  const m = await w.add()
  const end = w.wake()
  await w.s.handle({ do: 'creature-model', model: m.id, limit: time() })
  putGiven(w.models, 1, { ...givenTo(w.models, 1)!, restart: true })
  writeSecret(w.envFile, mindEnv(LOGIN, 'http://127.0.0.1:8091/v1', givenTo(w.models, 1)!.token))
  await w.s.settleMinds(true)
  assert.deepEqual(w.services, [])
  end()
  await w.s.settleMinds()
  assert.deepEqual([w.services, givenTo(w.models, 1)!.restart, w.mindOf(1).model], [['stop', 'start'], undefined, 'qwen3:8b'])
})

test('a container that does not stop is not taken for started again', () => quietly(async () => {
  const w = mindWorld()
  const m = await w.add()
  await w.s.handle({ do: 'creature-new', runtime: 'container', lifespanDays: null, mode: 'with' })
  await helper.lastBirth
  const run = w.runner.run
  w.runner.run = (args, o) => { if (args[0] === 'stop') throw new Error('podman stop failed'); return run(args, o) }
  assert.deepEqual(await w.s.handle({ do: 'creature-model', creature: 2, model: m.id, limit: time() }), { ok: true, waiting: true })
  assert.throws(() => w.host.service(2, 'stop'), /stop failed/)
  w.runner.run = run
  const made = () => w.calls.filter((c) => c.args[0] === 'run' && c.args.includes('-d')).length
  const n = made()
  await w.s.settleMinds()
  assert.deepEqual([made(), givenTo(w.models, 2)!.restart], [n + 1, undefined])
  w.runner.run(['rm', '-f', 'creature-2'])
  w.host.service(2, 'stop')
}))

test('while the runtime does not answer, a creature counts as running: its restart is not forgotten', () => quietly(async () => {
  const w = mindWorld()
  const m = await w.add()
  await w.s.handle({ do: 'creature-new', runtime: 'container', lifespanDays: null, mode: 'with' })
  await helper.lastBirth
  const run = w.runner.run
  w.runner.run = () => { throw new Error('podman failed') }
  const later = w.runner.runAsync
  w.runner.runAsync = async () => { throw Object.assign(new Error('podman failed'), { status: 125 }) }
  assert.deepEqual(await w.s.handle({ do: 'creature-model', creature: 2, model: m.id, limit: time() }), { ok: true, waiting: true })
  w.runner.run = run
  w.runner.runAsync = later
  const made = () => w.calls.filter((c) => c.args[0] === 'run' && c.args.includes('-d')).length
  const n = made()
  await w.s.settleMinds()
  assert.deepEqual([made(), givenTo(w.models, 2)!.restart], [n + 1, undefined])
}))

test('the earlier model is dropped once the creature is asleep, not before', async () => {
  const w = mindWorld()
  const a = await w.add(), b = await w.add()
  await w.s.handle({ do: 'creature-model', model: a.id, limit: time() })
  const end = w.wake()
  await w.s.handle({ do: 'creature-model', model: b.id, limit: time() })
  await w.s.settleMinds()
  assert.deepEqual(givenTo(w.models, 1)!.before!.map((x) => x.model), [a.id])
  end()
  await w.s.settleMinds()
  assert.equal(givenTo(w.models, 1)!.before, undefined)
  assert.equal((await w.s.handle({ do: 'model-remove', id: a.id })).ok, true)
})

test('the earlier model ends after a day, also for a creature that never says it is asleep', async () => {
  const w = mindWorld()
  const a = await w.add(), b = await w.add()
  await w.s.handle({ do: 'creature-model', model: a.id, limit: time() })
  w.wake()
  await w.s.handle({ do: 'creature-model', model: b.id, limit: time() })
  const g = givenTo(w.models, 1)!
  assert.ok(g.before![0]!.until > Date.now() && g.before![0]!.until <= Date.now() + 24 * 3_600_000)
  putGiven(w.models, 1, { ...g, before: [{ model: a.id, until: Date.now() - 1 }] })
  assert.equal((await w.s.handle({ do: 'creature-model-get' })).mind!.before, null)
  assert.equal((await w.s.handle({ do: 'model-remove', id: a.id })).ok, true)
  await w.s.settleMinds()
  assert.equal(givenTo(w.models, 1)!.before, undefined)
})

test('the same key entered again is saved for the new address, when the helper stopped before it was', async () => {
  const w = mindWorld()
  const m = await w.add({ key: KEY })
  // the entry has its new address, the key is still the old one's
  saveModel(w.models, { ...m, baseUrl: 'http://new:11434/v1', test: { at: 1, answered: true, tools: true, error: null } })
  const key = () => keyReader(w.models)(m.id, 'http://new:11434/v1')
  assert.equal((await w.s.handle({ do: 'model-change', id: m.id, set: { name: 'New name' } })).ok, true)
  assert.equal(key(), null, 'a key follows to another address only when it is entered')
  const r = await w.s.handle({ do: 'model-change', id: m.id, set: { key: KEY } })
  assert.deepEqual([r.ok, r.model!.test, key()], [true, null, KEY])
})

test('an env file that cannot be read stops the change: its login and tokens stay', () => quietly(async (said) => {
  const w = mindWorld()
  const m = await w.add()
  assert.equal(readSecret(join(w.root, 'none')), '')
  chmodSync(w.envFile, 0)
  const r = await w.s.handle({ do: 'creature-model', model: m.id, limit: time() })
  chmodSync(w.envFile, 0o600)
  assert.equal(r.ok, false)
  assert.doesNotMatch(r.error!, /EACCES|\//, 'the browser gets a plain reason')
  assert.match(said.join('\n'), /EACCES/)
  assert.deepEqual([w.env(), givenTo(w.models, 1)], [LOGIN, null])
}))

test('a birth that fails on its model says so plainly', () => quietly(async (said) => {
  const w = mindWorld()
  const m = await w.add()
  await w.s.handle({ do: 'creature-new', runtime: 'container', lifespanDays: null, mode: 'with', model: m.id, limit: time() })
  const env = join(w.roots.envDir, '2.env')
  rmSync(env); mkdirSync(env)
  await helper.lastBirth
  const { state, error } = JSON.parse(readFileSync(join(w.roots.keeperData, 'creatures', '2', 'birth.json'), 'utf8'))
  assert.equal(state, 'failed')
  assert.doesNotMatch(error, /EISDIR|\//)
  assert.match(said.join('\n'), /EISDIR/)
}))

test('a model whose entry cannot be removed keeps its key; one that is removed leaves none', () => quietly(async () => {
  const w = mindWorld()
  const m = await w.add({ key: KEY })
  const file = join(w.models, 'models.json')
  const good = readFileSync(file, 'utf8')
  chmodSync(w.models, 0o500)
  try { assert.equal((await w.s.handle({ do: 'model-remove', id: m.id })).ok, false) } finally { chmodSync(w.models, 0o700) }
  assert.equal(readFileSync(file, 'utf8'), good)
  assert.equal(keyReader(w.models)(m.id, m.baseUrl!), KEY)
}))

test('lives.json that cannot be read: nobody loses a model', () => quietly(async () => {
  const w = mindWorld()
  const m = await w.add()
  await w.s.handle({ do: 'creature-model', model: m.id, limit: time() })
  writeFileSync(join(w.e.keeperData, 'lives.json'), '[{"half')
  await w.s.settleMinds(true)
  assert.equal(assignmentOf(w.models, 1), m.id)
}))

test('less chance: only for a model on a server of one’s own, and whoever asks which model a creature has is told', async () => {
  const w = mindWorld()
  const m = await w.add()
  const change = (id: string, set: object) => w.s.handle({ do: 'model-change', id, set })
  assert.equal((await change(m.id, { calm: 'yes' })).ok, false)
  assert.equal((await change(m.id, { calm: true })).model!.calm, true)
  assert.equal(readModels(w.models)[0]!.calm, true)
  // a new name leaves it as it is
  assert.equal((await change(m.id, { name: 'Other' })).model!.calm, true)
  await w.s.handle({ do: 'creature-model', creature: 1, model: m.id, limit: time() })
  assert.equal((await w.s.handle({ do: 'creature-model-get', creature: 1 })).mind!.model!.calm, true)
  assert.equal('calm' in (await change(m.id, { calm: false })).model!, false)
  assert.equal('calm' in (await w.s.handle({ do: 'creature-model-get', creature: 1 })).mind!.model!, false)
  // another maker sets it itself, and some refuse a call that names it
  const no = await w.addPaid({ calm: true })
  assert.deepEqual([no.ok, no.status, /server of your own/.test(no.error ?? '')], [false, 400, true])
  const paid = (await w.addPaid()).model!
  assert.equal((await change(paid.id, { calm: true })).ok, false)
  assert.equal('calm' in readModels(w.models).find((x) => x.id === paid.id)!, false)
})
