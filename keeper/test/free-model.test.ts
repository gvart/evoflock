import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { freeModel, OFFERS, PROGRAM, type FreeOptions } from '../src/free-model.ts'
import { keyOf, readModels } from '../src/models.ts'
import { startRelay } from '../src/relay.ts'
import { keyReader } from '../src/models.ts'
import { freeSide } from './fixtures/free.ts'
import { mindWorld } from './fixtures/minds.ts'
import { fakePi, good } from './fixtures/probe.ts'
import { untouched } from './fixtures/spend.ts'

async function world(t: TestContext, over: Partial<FreeOptions> = {}) {
  const side = await freeSide()
  t.after(side.close)
  t.mock.method(console, 'error', () => {})
  const saved: { id: string; at: { baseUrl: string; key: string; contextWindow: number } }[] = [], tested: string[] = []
  const make = () => freeModel({ ...side.options, save: (x, at) => { saved.push({ id: x.id, at }); return 'm1' }, test: async (e) => { tested.push(e) }, ...over })
  return { ...side, side, make, saved, tested }
}
const until = async (what: () => boolean) => { for (let i = 0; i < 300 && !what(); i++) await sleep(10); assert.ok(what()) }

test('what is offered: small, free to use, and asked for by checksum', () => {
  for (const x of OFFERS) {
    assert.match(x.sha256, /^[0-9a-f]{64}$/)
    assert.ok(x.bytes < 3e9 && x.memory > x.bytes, x.id)
    assert.equal(x.licence, 'Apache 2.0')
  }
  assert.match(PROGRAM.image, /^ghcr\.io\/ggml-org\/llama\.cpp@sha256:[0-9a-f]{64}$/)
})

test('it is downloaded, checked, started for this machine alone, saved with a key of its own, and tested', async (t) => {
  const w = await world(t), f = w.make()
  assert.equal(f.view().phase, 'none')
  assert.deepEqual(f.view().offers.map((x) => [x.no, x.best]), [[null, true], [null, false]])
  f.begin('qwen4b')
  f.begin('qwen4b') // pressed twice: the same download
  await f.done
  const v = f.view()
  assert.deepEqual([v.phase, v.error, v.model, v.have], ['ready', null, 'm1', w.body.length])
  assert.equal(w.net.ranges.length, 1)
  assert.deepEqual(readFileSync(join(w.dir, 'qwen4b.gguf')), w.body)
  assert.equal(statSync(join(w.dir, 'wanted.json')).mode & 0o777, 0o600)
  assert.deepEqual(w.saved.map((s) => [s.id, s.at.baseUrl, s.at.contextWindow]), [['qwen4b', `http://127.0.0.1:${w.port}`, 32_768]])
  assert.deepEqual(w.tested, ['m1'])
  const run = w.calls.find((c) => c.args[0] === 'run')!
  assert.equal(run.args[run.args.indexOf('-p') + 1], `127.0.0.1:${w.port}:8080`)
  for (const a of ['--cap-drop=ALL', '--read-only', '65534:65534']) assert.ok(run.args.includes(a), a)
  // the key is in the environment only: a command line can be read by everyone here
  const { key } = w.saved[0]!.at
  assert.equal(run.env?.LLAMA_API_KEY, key)
  assert.ok(!w.calls.some((c) => c.args.join(' ').includes(key)))
  assert.ok(!JSON.stringify(v).includes(key))
  assert.throws(() => f.begin('qwen2b'), /already/)
})

test('a line that breaks is taken up where it broke; so is a download that a restart cut off', async (t) => {
  const w = await world(t), f = w.make()
  w.net.cut = 100_000
  f.begin('qwen4b')
  await f.done
  assert.equal(f.view().phase, 'ready')
  assert.deepEqual(w.net.ranges, [undefined, 'bytes=100000-', 'bytes=200000-'])

  const w2 = await world(t, { silentMs: 60_000 }), one = w2.make()
  w2.net.hold = 50_000
  one.begin('qwen4b')
  await until(() => one.view().have === 50_000)
  w2.net.hold = 0
  const two = w2.make() // the helper starts again
  assert.equal(two.view().phase, 'model')
  await two.keep()
  await two.done
  assert.equal(two.view().phase, 'ready')
  assert.equal(w2.net.ranges.at(-1), 'bytes=50000-')
})

test('a server that says nothing more is left and asked again', async (t) => {
  const w = await world(t), f = w.make()
  w.net.hold = 120_000
  f.begin('qwen4b')
  await f.done
  assert.equal(f.view().phase, 'ready')
})

test('without the internet it waits, and goes on by itself where it was', async (t) => {
  const w = await world(t), f = w.make(), now = Date.now
  w.net.cut = 100_000
  f.begin('qwen4b')
  await until(() => f.view().have >= 100_000)
  w.net.cut = 0; w.net.status = 503
  await f.done
  assert.deepEqual([f.view().phase, f.view().goes], ['failed', true])
  w.net.status = 0
  await f.keep()
  assert.equal(f.view().phase, 'failed', 'not at once')
  t.mock.method(Date, 'now', () => now() + 61_000)
  await f.keep()
  await f.done
  assert.deepEqual([f.view().phase, f.view().goes, f.view().error], ['ready', false, null])
  assert.match(w.net.ranges.at(-1)!, /^bytes=[12]00000-$/)
})

test('other bytes than those are deleted, and never started', async (t) => {
  const w = await world(t), f = w.make()
  w.net.wrong = true
  f.begin('qwen4b')
  await f.done
  assert.equal(f.view().phase, 'failed')
  assert.match(f.view().error!, /not the right file/)
  assert.deepEqual(readdirSync(w.dir), ['wanted.json'])
  assert.ok(!w.calls.some((c) => c.args[0] === 'run'))
  // nothing goes on by itself: someone has to say so
  assert.equal(f.view().goes, false)
  await f.keep()
  assert.equal(f.view().phase, 'failed')
  w.net.wrong = false
  f.begin('qwen4b')
  await f.done
  assert.equal(f.view().phase, 'ready')
})

test('each trouble says what to do', async (t) => {
  const w = await world(t), f = w.make()
  const fails = async (what: RegExp) => { f.begin('qwen4b'); await f.done; assert.equal(f.view().phase, 'failed'); assert.match(f.view().error!, what); assert.equal(w.saved.length, 0) }
  w.net.status = 503
  await fails(/internet connection/)
  w.net.status = 429
  await fails(/in a few hours/)
  w.net.status = 0; w.box.noPull = true
  await fails(/program that runs the model/)
  w.box.noPull = false; w.box.dies = true
  await fails(/does not start/)
  const full = (await world(t, { room: () => 1e9 })).make()
  full.begin('qwen4b')
  await full.done
  assert.match(full.view().error!, /too little room on the disk: it needs about 1\.4 GB/)
})

test('one that does not fit is not offered, and cannot be begun', async (t) => {
  const small = (await world(t, { memory: 4e9 })).make()
  assert.deepEqual(small.view().offers.map((x) => [x.id, !!x.no, x.best]), [['qwen4b', true, false], ['qwen2b', false, true]])
  assert.throws(() => small.begin('qwen4b'), /too little memory/)
  assert.throws(() => small.begin('../x'), /no such free model/)
  const odd = (await world(t, { arch: 'riscv64' })).make()
  assert.throws(() => odd.begin('qwen2b'), /kind of processor/)
  const large = await world(t, { memory: 32e9 }), f = large.make()
  f.begin('qwen4b')
  await f.done
  assert.equal(large.saved[0]!.at.contextWindow, 65_536)
})

test('stopped in the middle, all of it is gone, and another can be begun', async (t) => {
  const w = await world(t, { silentMs: 60_000 }), f = w.make()
  w.net.hold = 1000
  f.begin('qwen4b')
  await until(() => f.view().have === 1000)
  assert.throws(() => f.begin('qwen2b'), /stop that one first/)
  await f.remove()
  assert.equal(f.view().phase, 'none')
  assert.ok(!existsSync(w.dir))
  w.net.hold = 0
  f.begin('qwen4b')
  await f.done
  assert.equal(f.view().phase, 'ready')
})

test('one that is down is started again with the same key, and not saved twice; one that runs is left alone', async (t) => {
  const w = await world(t)
  const f = w.make()
  f.begin('qwen4b')
  await f.done
  const runs = () => w.calls.filter((c) => c.args[0] === 'run')
  await f.keep(); await f.done
  assert.equal(runs().length, 1)
  await w.side.down()
  const later = w.make()
  assert.equal(later.view().phase, 'ready')
  await later.keep(); await later.done
  assert.equal(runs().length, 2)
  assert.equal(runs()[0]!.env!.LLAMA_API_KEY, runs()[1]!.env!.LLAMA_API_KEY)
  assert.deepEqual([w.saved.length, w.tested.length], [1, 1])
  // made for an earlier program: it gets the one of today
  const newer = freeModel({ ...w.side.options, image: 'reg/server@sha256:2', save: () => 'x', test: async () => {} })
  await newer.keep(); await newer.done
  assert.equal(runs().length, 3)
  assert.ok(runs()[2]!.args.includes('reg/server@sha256:2'))
})

test('over the real steward and relay: it ends in the list, tested, and a creature can have it; deleting it deletes the file', async (t) => {
  const side = await freeSide(good)
  const at = { dir: '' }
  const relay = await startRelay({ get dir() { return at.dir }, port: 0, spend: untouched, host: '127.0.0.1', keyOf: (id, url) => keyReader(at.dir)(id, url) })
  t.after(async () => { await side.close(); await relay.close() })
  const m = mindWorld({ relayPort: relay.port, test: () => ({ bin: fakePi(), timeoutMs: 20_000 }), free: side.options })
  at.dir = m.models
  const r = await m.s.handle({ do: 'model-free-start', id: 'qwen4b' })
  assert.equal(r.ok, true, r.error)
  let v = r.free!
  for (let i = 0; i < 500 && v.phase !== 'ready' && v.phase !== 'failed'; i++) { await sleep(20); v = (await m.s.handle({ do: 'model-free' })).free! }
  assert.equal(v.phase, 'ready', v.error ?? '')
  const [e] = readModels(m.models)
  assert.deepEqual([e!.id, e!.name, e!.modelId, e!.provider, e!.test?.tools, e!.contextWindow], [v.model, 'Qwen3.5 4B', 'qwen3.5-4b', 'local', true, 32_768])
  assert.ok(keyOf(m.models, e!.id)!.key)
  assert.equal((await m.s.handle({ do: 'model-list' })).models!.find((x) => x.id === e!.id)!.free, true)
  assert.match((await m.s.handle({ do: 'model-free-stop' })).error!, /in the list/)
  assert.equal((await m.s.handle({ do: 'creature-model', model: e!.id, limit: { kind: 'time', minutesPerDay: 60 } })).ok, true)
  assert.match((await m.s.handle({ do: 'model-remove', id: e!.id })).error!, /in use/)
  assert.ok(existsSync(side.dir))
  assert.equal((await m.s.handle({ do: 'creature-model', model: 'claude' })).ok, true)
  // the wake that may still have it is over
  await m.s.settleMinds()
  const gone = await m.s.handle({ do: 'model-remove', id: e!.id })
  assert.equal(gone.ok, true, gone.error)
  assert.ok(!existsSync(side.dir) && !side.up)
  assert.equal((await m.s.handle({ do: 'model-free' })).free!.phase, 'none')
})

test('a host without it says so', async () => {
  const m = mindWorld()
  assert.deepEqual(await m.s.handle({ do: 'model-free' }), { ok: false, status: 409, error: 'no free model can be put on this computer' })
})
