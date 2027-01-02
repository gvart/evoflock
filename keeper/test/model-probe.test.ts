import { mock, test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { chmodSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import type { Reply } from '../../engine/test/fixtures/fake-providers.mjs'
import { endUser, freshDir, probe } from '../src/model-probe.ts'
import { readModels, tempToken } from '../src/models.ts'
import { PAID } from '../src/relay.ts'
import { tillWorld, until } from './fixtures/till.ts'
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
    const { ms, ...rest } = r
    assert.deepEqual({ ...rest, at: 0 }, { at: 0, answered: true, tools: true, error: null })
    // the stand-in does not say when it was asked
    assert.ok(kind === 'stand-in' ? ms === undefined : ms! > 0 && ms! < 30_000)
    assert.ok(Math.abs(r.at - Date.now()) < 60_000)
    for (const q of w.server.requests) {
      assert.deepEqual(q.body.tools.map((x: any) => x.function.name), ['random_word'], 'the only tool')
      assert.equal(q.headers.authorization, `Bearer ${KEY}`)
    }
    assert.doesNotMatch(JSON.stringify(w.server.requests[0]!.body), new RegExp(wordIn(w.server.requests[1]!.body)), 'the word comes from nowhere else')
  })

  test(`${kind}: a paid model is asked for short answers, and the test is counted`, { skip }, async (t) => {
    const w = await tillWorld(t, [call, (r) => ({ text: `The word is ${wordIn(r.body)}.` })])
    const { token } = tempToken(w.dir, 'm1')
    const r = await probe(readModels(w.dir)[0]!, { bin: bin(), relayUrl: `http://127.0.0.1:${w.relay.port}/v1`, token, timeoutMs: 30_000 })
    assert.deepEqual([r.answered, r.tools, r.error], [true, true, null])
    assert.deepEqual(w.calls().map((c) => c.body.max_tokens), [1000, 1000])
    assert.ok(w.day(0) > 0)
    assert.equal(w.day(), w.day(0))
  })

  for (const way of ['responses', 'gemini', 'messages'] as const) test(`${kind}: a model that is spoken to as ${way} says is tested with a tool, asked for short answers, and counted`, { skip: skip || (kind === 'stand-in' && 'it only speaks chat') }, async (t) => {
    const back = (r: { body: any }): Reply => ({ text: `The word is ${/The word is (\w+)\./.exec(JSON.stringify(r.body))![1]}.` })
    const go = async (script: Parameters<typeof tillWorld>[1]) => {
      const w = await tillWorld(t, script, { kind: way, entry: { thinks: true, modelId: 'm-1' } })
      return { w, r: await probe(readModels(w.dir)[0]!, { bin: bin(), relayUrl: `http://127.0.0.1:${w.relay.port}/v1`, token: tempToken(w.dir, 'm1').token, timeoutMs: 30_000 }) }
    }
    const { w, r } = await go([{ thinking: 'hm', ...call }, back])
    assert.deepEqual([r.answered, r.tools, r.error], [true, true, null])
    assert.equal(w.calls().length, 2)
    for (const { body: b } of w.calls()) assert.equal(b.max_tokens ?? b.max_output_tokens ?? b.generationConfig.maxOutputTokens, 1000)
    assert.ok(w.day(0) > 0)
    // what each says when the key is wrong, and when there is no credit
    assert.match((await go([{ status: 403 }])).r.error!, /enter the right key/)
    assert.match((await go(Array(8).fill({ status: 402 }))).r.error!, /no credit left/)
  })

  test(`${kind}: a model that OpenRouter does not offer at the saved price: the person hears both reasons, the creature the plain sentence`, { skip }, async (t) => {
    const none = { status: 404, body: { error: { message: 'No endpoints found matching your data policy, SENTINEL' } } }
    const w = await tillWorld(t, [none, none, none])
    const test = async () => (await probe(readModels(w.dir)[0]!, { bin: bin(), relayUrl: `http://127.0.0.1:${w.relay.port}/v1`, token: tempToken(w.dir, 'm1').token, timeoutMs: 30_000 })).error
    assert.equal(await test(), 'No provider offers it at the saved price and with your settings at OpenRouter. Look at the price again, or at your privacy settings there.')
    const r = await w.call()
    assert.deepEqual([r.status, r.says], [404, 'The model is not offered by its provider at the moment.'])
    assert.doesNotMatch(r.text + w.lines.join(), /SENTINEL|data policy/)
    w.save({}, { provider: 'local', baseUrl: `${w.fake.url}/v1` })
    assert.match((await test())!, /check its id and the address/)
  })

  test(`${kind}: a provider on the internet that is away or has trouble: nobody is sent to start it or to read its log`, { skip }, async (t) => {
    quiet(t)
    const w = await tillWorld(t, Array(8).fill({ status: 503 }))
    const why = () => probe(readModels(w.dir)[0]!, { bin: bin(), relayUrl: `http://127.0.0.1:${w.relay.port}/v1`, token: tempToken(w.dir, 'm1').token, timeoutMs: 30_000 }).then((r) => r.error, (err: Error) => err.message)
    // the real program asks again several times by itself: then the relay lets the provider rest, and says that
    const is = (said: string | null, says: string) => assert.ok([says, ...(kind === 'stand-in' ? [] : [PAID.broken])].includes(said!), String(said))
    is(await why(), 'its provider has trouble right now; try again in a few minutes')
    await w.fake.close()
    is(await why(), 'its provider cannot be reached; check that this computer is on the internet, and try again')
  })

  test(`${kind}: leaves as soon as it has the last piece, and the log does not call that broken off`, { skip }, async (t) => {
    const w = await tillWorld(t, [])
    const piece = (v: object | string) => `data: ${typeof v === 'string' ? v : JSON.stringify(v)}\n\n`
    const s = createServer((req, res) => {
      if (req.method === 'HEAD') return res.end()
      req.resume().on('end', () => {
        res.writeHead(200, { 'content-type': 'text/event-stream' })
        res.write(piece({ choices: [{ index: 0, delta: { content: 'Hi' } }] }) + piece({ choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] }))
        setTimeout(() => res.write(piece({ choices: [], usage: { prompt_tokens: 1000, completion_tokens: 100, total_tokens: 1100 } })), 100)
        setTimeout(() => res.write(piece('[DONE]')), 200)
        setTimeout(() => res.end(), 500)
      })
    })
    await new Promise<void>((r) => s.listen(0, '127.0.0.1', r))
    t.after(() => { s.closeAllConnections(); s.close() })
    w.save({}, { provider: 'local', baseUrl: `http://127.0.0.1:${(s.address() as AddressInfo).port}/v1` })
    assert.equal((await probe(readModels(w.dir)[0]!, { bin: bin(), relayUrl: `http://127.0.0.1:${w.relay.port}/v1`, token: tempToken(w.dir, 'm1').token, timeoutMs: 30_000 })).answered, true)
    const said = () => w.lines.filter((l) => /^test: .* in \d+ ms/.test(l) && !l.includes(' 404 '))
    await until(() => said().length > 0)
    assert.match(said().join(), /^test: 200 in \d+ ms$/)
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
    // port 1, not one that was just closed: a test beside this one may be given that, and answers there
    all.push(await why(await probeWorld(t, [], { baseUrl: 'http://127.0.0.1:1/v1' })))
    for (const [i, re] of [/enter the right key/, /does not know this model.*check its id/, /too slow.*smaller model/, /credit/, /answered with an error/, /empty/, /cannot be reached.*running/].entries()) assert.match(all[i]!, re)
    assert.equal(new Set(all).size, all.length)
    assert.doesNotMatch(said.join('\n'), /SENTINEL/)
  })
}

test('the program is told how to speak to each kind of model, and with which address', async (t) => {
  quiet(t)
  const spoken = async (way: 'chat' | 'responses' | 'gemini' | 'messages') => {
    const w = await tillWorld(t, [], { kind: way, entry: { thinks: true } }), dump = join(mkdtempSync(join(tmpdir(), 'dump-')), 'dump.json')
    await probe(readModels(w.dir)[0]!, { bin: fakePi({ dump }), relayUrl: `http://127.0.0.1:${w.relay.port}/v1`, token: tempToken(w.dir, 'm1').token, timeoutMs: 30_000 }).catch(() => {})
    const { api, baseUrl, models: [{ id: _, contextWindow: __, ...more }] } = JSON.parse(JSON.parse(readFileSync(dump, 'utf8')).files['models.json']).providers.mind
    return [api, baseUrl.replace(/^.*:\d+/, ''), more]
  }
  assert.deepEqual(await spoken('chat'), ['openai-completions', '/v1', {}])
  assert.deepEqual(await spoken('responses'), ['openai-responses', '/v1', { reasoning: true }])
  assert.deepEqual(await spoken('gemini'), ['google-generative-ai', '/v1', { reasoning: true }])
  assert.deepEqual(await spoken('messages'), ['anthropic-messages', '', { maxTokens: 1000 }])
})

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

for (const [when, script, limit] of [['at the time limit', [{ text: 'hm', hangMs: 60_000 }], 1500], ['after its answer', good, 20_000]] as const) {
  test(`all it started is ended ${when}, and its folder is gone`, async (t) => {
    quiet(t)
    // on a busy computer it may be ended before it has written who it is: then once more, with more time
    for (let ms: number = limit; ; ms *= 2) {
      const under = mkdtempSync(join(tmpdir(), 'under-'))
      const at = mkdtempSync(join(tmpdir(), 'dump-'))
      const w = await probeWorld(t, [...script])
      const { token } = tempToken(w.dir, w.m.id)
      const from = Date.now()
      await probe(w.m, { bin: fakePi({ dump: join(at, 'd'), child: join(at, 'c') }), relayUrl: w.relayUrl, token, timeoutMs: ms, under })
      assert.ok(Date.now() - from < (script === good ? 10_000 : ms + 8500))
      assert.deepEqual(readdirSync(under), [])
      const read = (f: string) => { try { return readFileSync(join(at, f), 'utf8') } catch { return '' } }
      if ((!read('d') || !read('c')) && ms * 2 <= 24_000) continue
      const pids = [JSON.parse(read('d')).pid, Number(read('c'))]
      assert.ok(pids.every((pid) => pid > 0))
      await until(() => !pids.some(alive))
      return
    }
  })
}

for (const [when, script, ms] of [['at the time limit', [{ text: 'hm', hangMs: 20_000 }], 1500], ['after its answer', good, 20_000]] as const) {
  test(`one that left the group and holds the output open does not hold up the end ${when}`, async (t) => {
    quiet(t)
    const under = mkdtempSync(join(tmpdir(), 'under-'))
    const file = join(mkdtempSync(join(tmpdir(), 'dump-')), 'pid')
    t.after(() => { process.kill(Number(readFileSync(file, 'utf8')), 'SIGKILL') })
    const w = await probeWorld(t, [...script])
    const { token } = tempToken(w.dir, w.m.id)
    const from = Date.now()
    const r = await probe(w.m, { bin: fakePi({ escape: file }), relayUrl: w.relayUrl, token, timeoutMs: ms, under })
    assert.ok(Date.now() - from < 4000, `${Date.now() - from} ms`)
    assert.equal(r.tools, script === good)
    assert.deepEqual(readdirSync(under), [])
  })
}

test('every process of the test account is ended, as root and for that account only', async () => {
  const proc = mkdtempSync(join(tmpdir(), 'proc-'))
  const ours = '0::/system.slice/helper.service\n'
  const add = (pid: number, uid: string, state = 'S', group: string | null = ours) => { mkdirSync(join(proc, String(pid))); writeFileSync(join(proc, String(pid), 'status'), `Name:\tx\nState:\t${state} (x)\nUid:\t${uid}\nGid:\t1\t1\t1\t1\n`); if (group !== null) writeFileSync(join(proc, String(pid), 'cgroup'), group) }
  mkdirSync(join(proc, 'self')); writeFileSync(join(proc, 'self', 'cgroup'), ours)
  add(10, '991\t991\t991\t991'); add(11, '0\t0\t0\t0'); add(12, '1000\t1000\t1000\t1000'); add(13, '991\t991\t991\t991', 'Z'); add(14, '9910\t9910\t9910\t9910')
  // the same number is another user in another container, or in another service
  add(20, '991\t991\t991\t991', 'S', '0::/machine.slice/libpod-1.scope\n'); add(21, '991\t991\t991\t991', 'S', '0::/system.slice/helper.service.d\n'); add(22, '991\t991\t991\t991', 'S', null)
  mkdirSync(join(proc, 'sys'))
  const killed: number[] = []
  // what it kills may have started another one just before
  const kill = (pid: number) => { killed.push(pid); rmSync(join(proc, String(pid)), { recursive: true }); if (pid === 10) add(15, '991\t991\t991\t991') }
  await endUser(991, { me: 0, proc, kill })
  assert.deepEqual(killed, [10, 15])
  add(16, '991\t991\t991\t991')
  for (const [uid, me] of [[991, 991], [991, 1000], [0, 0], [1000, 1000]] as const) await endUser(uid, { me, proc, kill })
  assert.deepEqual(killed, [10, 15], 'never for the user it runs as, for root, or without being root')
  rmSync(join(proc, 'self'), { recursive: true })
  const blind: string[] = []
  const heard = mock.method(console, 'error', (...a: unknown[]) => { blind.push(a.join(' ')) })
  try { await endUser(991, { me: 0, proc, kill }) } finally { heard.mock.restore() }
  assert.deepEqual(killed, [10, 15], 'nor when its own group of processes cannot be read')
  assert.equal(blind.length, 1)
  assert.match(blind[0]!, /own group of processes cannot be read/)
  mkdirSync(join(proc, 'self')); writeFileSync(join(proc, 'self', 'cgroup'), ours)
  const said: string[] = []
  const log = mock.method(console, 'error', (...a: unknown[]) => { said.push(a.join(' ')) })
  try { await endUser(991, { me: 0, proc, kill: () => {} }) } finally { log.mock.restore() }
  assert.match(said.join(), /still run/, 'one that cannot be ended is not waited for without end')
})

test('an answer without end is stopped, with a sentence of its own', async (t) => {
  const said = quiet(t)
  const s = createServer((q, res) => {
    q.resume()
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    res.write('data: {"choices":[{"index":0,"delta":{"content":"')
    const more = () => { while (!res.destroyed && res.write('x'.repeat(65_536))); if (!res.destroyed) res.once('drain', more) }
    more()
  })
  await new Promise<void>((r) => s.listen(0, '127.0.0.1', r))
  t.after(() => { s.closeAllConnections(); s.close() })
  const w = await probeWorld(t, [], { baseUrl: `http://127.0.0.1:${(s.address() as AddressInfo).port}/v1` })
  for (const bin of [fake(), ...(process.env.PI_BIN ? [process.env.PI_BIN] : [])]) {
    const { token } = tempToken(w.dir, w.m.id)
    const from = Date.now()
    const r = await probe(w.m, { bin, relayUrl: w.relayUrl, token, timeoutMs: 40_000 })
    assert.deepEqual([r.answered, r.tools], [false, false])
    assert.match(r.error!, /did not end.*choose another model/)
    assert.ok(Date.now() - from < 20_000)
  }
  assert.match(said.join('\n'), /longer than 4 MB/)
})

test('its folder cannot be removed: that is logged, and the result stays', async (t) => {
  const said = quiet(t)
  const under = mkdtempSync(join(tmpdir(), 'under-'))
  const w = await probeWorld(t, [(b) => { chmodSync(under, 0o500); return good[0] as any }, good[1]!])
  t.after(() => chmodSync(under, 0o700))
  const { token } = tempToken(w.dir, w.m.id)
  const r = await probe(w.m, { bin: fake(), relayUrl: w.relayUrl, token, timeoutMs: 20_000, under })
  assert.equal(r.tools, true)
  assert.match(said.join('\n'), /could not be removed/)
})

test('the folder for tests is made anew at each start; when it cannot be, that is said and nothing stops', (t) => {
  const said = quiet(t)
  const at = mkdtempSync(join(tmpdir(), 'run-'))
  mkdirSync(join(at, 'p', 'test-old'), { recursive: true })
  assert.equal(freshDir(join(at, 'p')), true)
  assert.deepEqual([readdirSync(join(at, 'p')), statSync(join(at, 'p')).mode & 0o777], [[], 0o711])
  writeFileSync(join(at, 'file'), '')
  assert.equal(freshDir(join(at, 'file', 'p')), false)
  assert.match(said.join(), /ENOTDIR/)
})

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

test('no money, a pause or a wrong clock says nothing about the model: the test is refused with that sentence, and nothing is kept of it', async (t) => {
  const w = await tillWorld(t, [{ status: 402 }], { money: { day: 0.01, week: 0.01 } })
  const run = async () => { const { token, end } = tempToken(w.dir, 'm1'); try { return await probe(readModels(w.dir)[0]!, { bin: fakePi(), relayUrl: `http://127.0.0.1:${w.relay.port}/v1`, token, timeoutMs: 20_000 }) } finally { end() } }
  await assert.rejects(run(), (e: any) => e.status === 409 && e.message === PAID.big)
  w.save({ day: 2, week: 10 })
  assert.match((await run()).error!, /account at the provider has no credit/, 'this one is about the provider')
  w.time.now = 24 * 3_600_000
  await assert.rejects(run(), (e: any) => e.status === 409 && e.message === PAID.clock)
})
