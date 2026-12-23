import { mock, test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { mkdtempSync, readdirSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { probe } from '../src/model-probe.ts'
import { tempToken } from '../src/models.ts'
import { call, fakePi, good, probeWorld, wordIn } from './fixtures/probe.ts'

const KEY = 'sk-local-SENTINEL-key-9876'
// what may stand on no page, and what would be a raw error
const RAW = /\bPi\b|\bMCP\b|relay|runner|harness|SENTINEL|\d{3}: |ECONN|scripted|127\.0\.0\.1|\//
const alive = (pid: number) => { try { process.kill(pid, 0); return true } catch { return false } }
const quiet = (t: TestContext) => {
  const said: string[] = []
  for (const k of ['log', 'error'] as const) { const m = mock.method(console, k, (...a: unknown[]) => { said.push(a.join(' ')) }); t.after(() => m.mock.restore()) }
  return said
}
const fake = () => fakePi()

for (const [kind, bin, skip] of [['stand-in', fake, false], ['real program', () => process.env.PI_BIN!, process.env.PI_BIN ? false : 'needs the real program: set PI_BIN to pi 1.11.0']] as const) {
  const run = async (t: TestContext, w: Awaited<ReturnType<typeof probeWorld>>, timeoutMs = 30_000) => {
    const { token, end } = tempToken(w.dir, w.m.id)
    try { return await probe(w.m, { bin: bin(), relayUrl: w.relayUrl, token, timeoutMs }) } finally { end() }
  }

  test(`${kind}: calls the tool and returns its word: answered and tools are true`, { skip }, async (t) => {
    quiet(t)
    const w = await probeWorld(t, good, {}, KEY)
    const r = await run(t, w)
    assert.deepEqual({ ...r, at: 0 }, { at: 0, answered: true, tools: true, error: null })
    assert.ok(Math.abs(r.at - Date.now()) < 60_000)
    for (const q of w.server.requests) {
      assert.deepEqual(q.body.tools.map((x: any) => x.function.name), ['random_word'], 'the only tool')
      assert.equal(q.headers.authorization, `Bearer ${KEY}`)
    }
    assert.doesNotMatch(JSON.stringify(w.server.requests[0]!.body), new RegExp(wordIn(w.server.requests[1]!.body)), 'the word comes from nowhere else')
  })

  test(`${kind}: writes the tool call as text: tools is false`, { skip }, async (t) => {
    quiet(t)
    const w = await probeWorld(t, [{ text: '{"name": "random_word", "arguments": {}}' }])
    const r = await run(t, w)
    assert.deepEqual([r.answered, r.tools], [true, false])
    assert.match(r.error!, /did not use the tool.*choose/)
    assert.doesNotMatch(r.error!, RAW)
  })

  test(`${kind}: guesses a word without calling the tool, or calls it and says another: tools is false`, { skip }, async (t) => {
    quiet(t)
    const guess = await run(t, await probeWorld(t, [{ text: 'The word is banana.' }]))
    assert.deepEqual([guess.answered, guess.tools], [true, false])
    const other = await run(t, await probeWorld(t, [call, { text: 'The word is banana.' }]))
    assert.deepEqual([other.answered, other.tools], [true, false])
    assert.match(other.error!, /did not give back/)
    const wrong = await run(t, await probeWorld(t, [{ tool: { name: 'word_random', args: {} } }, { text: 'I could not.' }]))
    assert.deepEqual([wrong.answered, wrong.tools], [true, false])
  })

  test(`${kind}: wrong key, unknown model, unreachable, too slow: each has its own plain sentence`, { skip }, async (t) => {
    const said = quiet(t)
    const why = async (w: Awaited<ReturnType<typeof probeWorld>>, ms?: number) => {
      const r = await run(t, w, ms)
      assert.deepEqual([r.answered, r.tools], [false, false])
      assert.doesNotMatch(r.error!, RAW)
      return r.error!
    }
    const all = [
      await why(await probeWorld(t, [{ status: 401 }], {}, KEY)),
      await why(await probeWorld(t, [{ status: 404 }])),
      await why(await probeWorld(t, [{ text: 'hm', hangMs: 20_000 }]), 1500),
      await why(await probeWorld(t, [{ status: 402 }])),
      await why(await probeWorld(t, [{ status: 400 }])),
      await why(await probeWorld(t, [{ text: '' }])),
    ]
    const gone = await probeWorld(t, [])
    await gone.server.close()
    all.push(await why(gone))
    for (const [i, re] of [/enter the right key/, /does not know this model.*check its id/, /too slow.*smaller model/, /credit/, /answered with an error/, /empty/, /cannot be reached.*running/].entries()) assert.match(all[i]!, re)
    assert.equal(new Set(all).size, all.length)
    assert.doesNotMatch(said.join('\n'), /SENTINEL/)
  })
}

test('a server that says the model has no tools, or lacks it, is understood by its words', async (t) => {
  quiet(t)
  let message = ''
  const s = createServer((_q, res) => { res.writeHead(400, { 'content-type': 'application/json' }); res.end(JSON.stringify({ error: { message } })) })
  await new Promise<void>((r) => s.listen(0, '127.0.0.1', r))
  t.after(() => { s.closeAllConnections(); s.close() })
  const w = await probeWorld(t, [], { baseUrl: `http://127.0.0.1:${(s.address() as AddressInfo).port}/v1` })
  const why = async (m: string) => { message = m; const { token } = tempToken(w.dir, w.m.id); return (await probe(w.m, { bin: fake(), relayUrl: w.relayUrl, token, timeoutMs: 20_000 })).error! }
  assert.match(await why('registry.ollama.ai/library/gemma:2b does not support tools'), /cannot use tools; choose/)
  assert.match(await why('The model `x` does not exist'), /does not know this model/)
})

test('it gets only what it needs: an empty home, its token in no argument, no key anywhere; nothing is left', async (t) => {
  quiet(t)
  process.env.SECRET_OF_THE_HELPER = 'x'
  t.after(() => { delete process.env.SECRET_OF_THE_HELPER })
  const under = mkdtempSync(join(tmpdir(), 'under-'))
  const dump = join(mkdtempSync(join(tmpdir(), 'dump-')), 'd.json')
  const w = await probeWorld(t, good, {}, KEY)
  const { token } = tempToken(w.dir, w.m.id)
  const r = await probe(w.m, { bin: fakePi({ dump }), relayUrl: w.relayUrl, token, timeoutMs: 20_000, under, user: { uid: process.getuid!(), gid: process.getgid!() } })
  assert.equal(r.tools, true)
  const d = JSON.parse(readFileSync(dump, 'utf8'))
  assert.deepEqual(Object.keys(d.env).filter((k) => k !== '__CF_USER_TEXT_ENCODING').sort(), ['HOME', 'MIND_TOKEN', 'PATH', 'TMPDIR'])
  assert.equal(d.env.MIND_TOKEN, token)
  assert.deepEqual(d.inHome, [])
  for (const p of [d.env.HOME, d.env.TMPDIR, d.dir]) assert.ok(p.startsWith(under), p)
  assert.ok(d.cwd.endsWith(d.env.HOME))
  assert.doesNotMatch(d.args.join(' '), new RegExp(token))
  assert.doesNotMatch(JSON.stringify(d), /SENTINEL/)
  for (const f of ['--no-session', '--offline', '--no-builtin-tools', '--no-mcp', '-nc', '-ns', '-np', '-na', '-ne']) assert.ok(d.args.includes(f), f)
  assert.deepEqual(readdirSync(under), [])
})

for (const [when, script, ms] of [['at the time limit', [{ text: 'hm', hangMs: 20_000 }], 1500], ['after its answer', good, 20_000]] as const) {
  test(`all it started is ended ${when}, and its folder is gone`, async (t) => {
    quiet(t)
    const under = mkdtempSync(join(tmpdir(), 'under-'))
    const at = mkdtempSync(join(tmpdir(), 'dump-'))
    const w = await probeWorld(t, [...script])
    const { token } = tempToken(w.dir, w.m.id)
    const from = Date.now()
    await probe(w.m, { bin: fakePi({ dump: join(at, 'd'), child: join(at, 'c') }), relayUrl: w.relayUrl, token, timeoutMs: ms, under })
    assert.ok(Date.now() - from < 10_000)
    await sleep(100)
    for (const pid of [JSON.parse(readFileSync(join(at, 'd'), 'utf8')).pid, Number(readFileSync(join(at, 'c'), 'utf8'))]) assert.equal(alive(pid), false)
    assert.deepEqual(readdirSync(under), [])
  })
}

test('trouble on this machine is no result of the model', async (t) => {
  const said = quiet(t)
  const w = await probeWorld(t, good)
  const { token } = tempToken(w.dir, w.m.id)
  const under = mkdtempSync(join(tmpdir(), 'under-'))
  const o = { bin: fake(), relayUrl: w.relayUrl, token, timeoutMs: 10_000, under }
  const is = (over: object, why: RegExp) => assert.rejects(probe(w.m, { ...o, ...over }), (e: Error) => { assert.match(e.message, why); assert.doesNotMatch(e.message, RAW); return true })
  await is({ bin: fakePi({ crash: true }) }, /this machine/)
  await is({ bin: '/nonexistent/pi' }, /this machine/)
  await w.relay.close()
  await is({}, /this machine/)
  assert.match(said.join('\n'), /it broke/, 'the log has the details')
  assert.doesNotMatch(said.join('\n'), new RegExp(token))
  assert.deepEqual(readdirSync(under), [])
})
