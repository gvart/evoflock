// Signing in with ChatGPT, over the real web app, steward and relay. OpenAI is a stand-in.
import { mock, test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { request } from 'node:http'
import { mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chatGPT } from '../src/chatgpt.ts'
import { BASE, keyReader, PLAN, readModels, saveModel, tempToken, type ModelEntry } from '../src/models.ts'
import { startRelay } from '../src/relay.ts'
import { mindWorld } from './fixtures/minds.ts'
import { EMAIL, openAI } from './fixtures/openai.ts'
import { fakePi } from './fixtures/probe.ts'
import { makeWorld, PASSWORD } from './fixtures/seed.ts'
import { untouched } from './fixtures/spend.ts'

const HOUR = 3_600_000
type AI = Awaited<ReturnType<typeof openAI>>
const refused = (status: number, words: RegExp) => (err: { status?: number; message: string }) => { assert.equal(err.status, status, err.message); assert.match(err.message, words); return true }
function hear(t: TestContext): string[] {
  const said: string[] = []
  for (const k of ['log', 'error'] as const) { const m = mock.method(console, k, (...a: unknown[]) => { said.push(a.join(' ')) }); t.after(() => m.mock.restore()) }
  return said
}

/** The sign-in alone, with a clock that can be moved. */
async function alone(t: TestContext) {
  const ai = await openAI(), dir = mkdtempSync(join(tmpdir(), 'plan-')), now = { at: Date.now() }, said = hear(t)
  t.after(() => ai.close())
  const make = () => chatGPT({ dir, clock: () => now.at, at: ai.at })
  const kept = () => JSON.parse(readFileSync(join(dir, 'chatgpt.json'), 'utf8'))
  const p = make()
  return { ai, dir, now, said, p, make, kept, key: () => keyReader(dir)(PLAN, BASE.openai), enter: () => p.finish(ai.yes(p.begin(4321))) }
}

test('the page to sign in on is asked for as OpenAI wants it, and again under the same registration', async (t) => {
  const w = await alone(t)
  const u = new URL(w.p.begin(4321)), q = Object.fromEntries(u.searchParams)
  assert.equal(u.origin + u.pathname, 'https://auth.openai.com/api/accounts/authorize')
  const { state, nonce, code_challenge, ext_agent_host_id, ...rest } = q
  assert.deepEqual(rest, { client_id: 'dynamic_agent_client', agent_name_hint: 'evoflock', response_type: 'code', redirect_uri: 'http://127.0.0.1:4321/auth/callback', scope: 'openid profile email offline_access resource.invoke chatgpt.tokens.use.direct', resource: 'https://api.openai.com/v1', code_challenge_method: 'S256' })
  assert.ok([state, nonce, code_challenge].every((x) => x!.length === 43) && new Set([state, nonce, code_challenge]).size === 3)
  assert.match(ext_agent_host_id!, /^urn:uuid:[0-9a-f-]{36}$/)
  assert.equal(w.p.view().state, 'waiting')
  assert.equal(new URL(w.p.begin(null)).searchParams.get('redirect_uri'), 'http://127.0.0.1:1455/auth/callback')
  await w.enter()
  const again = new URL(w.p.begin(1)).searchParams
  assert.deepEqual([again.get('client_id'), again.get('agent_name_hint'), again.get('ext_agent_host_id')], ['app_made_for_evoflock', null, ext_agent_host_id])
})

test('a sign-in is kept: what renews it in a file of its own, for its owner alone; the relay gets the other one until it ends', async (t) => {
  const w = await alone(t)
  const v = await w.enter()
  assert.deepEqual({ ...v, since: 0 }, { state: 'in', email: EMAIL, since: 0, trouble: null })
  assert.equal(w.key(), 'access-SENTINEL-1')
  assert.equal(w.kept().refresh, 'refresh-SENTINEL-1')
  assert.deepEqual(readdirSync(w.dir).filter((f) => readFileSync(join(w.dir, f), 'utf8').includes('refresh-SENTINEL')), ['chatgpt.json'])
  assert.equal(statSync(join(w.dir, 'chatgpt.json')).mode & 0o777, 0o600)
  assert.doesNotMatch(w.said.join('\n'), /SENTINEL/)
  // the same after a start
  assert.equal(w.make().view().state, 'in')
})

test('an address that is not from this sign-in changes nothing, and each reason is said in words', async (t) => {
  const w = await alone(t)
  await assert.rejects(w.p.finish('http://127.0.0.1:1/auth/callback?state=x&code=y'), refused(409, /over/))
  const url = w.p.begin(4321)
  for (const bad of ['', 'hello', 'http://127.0.0.1/other?state=x', 7, null]) await assert.rejects(w.p.finish(bad), refused(400, /whole address/))
  await assert.rejects(w.p.finish('http://127.0.0.1:4321/auth/callback?state=wrong&code=y'), refused(400, /another sign-in/))
  assert.equal(w.p.view().state, 'waiting', 'whoever opens that address ends nothing')
  const to = w.ai.yes(url)
  assert.equal((await w.p.finish(` ${to}\n`)).state, 'in')
  await assert.rejects(w.p.finish(to), refused(409, /over/))

  const no = async (change: () => void, words: RegExp, status = 409) => {
    const u = w.p.begin(4321), back = w.ai.yes(u)
    change()
    await assert.rejects(w.p.finish(back), refused(status, words))
    assert.match(w.p.view().trouble!, words)
    assert.equal(w.key(), 'access-SENTINEL-1', 'the one before stays')
    Object.assign(w.ai.how, { no: null, scope: null, nonce: null })
  }
  await no(() => { w.ai.how.no = 'invalid_grant' }, /did not accept this sign-in/)
  await no(() => { w.ai.how.scope = 'openid email' }, /did not allow the use of your plan/)
  await no(() => { w.ai.how.nonce = 'other' }, /another sign-in/)
  const denied = new URL(w.p.begin(1)).searchParams.get('state')
  await assert.rejects(w.p.finish(`http://127.0.0.1:1/auth/callback?error=access_denied&state=${denied}`), refused(409, /You said no/))
  w.p.begin(1)
  w.now.at += 16 * 60_000
  assert.notEqual(w.p.view().state, 'waiting')
  assert.doesNotMatch(w.said.join('\n'), /SENTINEL/)
})

test('it is renewed before it ends, once at a time, and what renews it changes each time', async (t) => {
  const w = await alone(t)
  await w.enter()
  await w.p.hold()
  assert.equal(w.ai.asked.length, 1, 'not before it is time')
  w.now.at += HOUR - 5 * 60_000
  await Promise.all([w.p.hold(), w.p.hold(), w.p.hold()])
  assert.equal(w.ai.asked.length, 2)
  assert.deepEqual([w.ai.asked[1]!.grant_type, w.ai.asked[1]!.refresh_token, w.ai.asked[1]!.client_id], ['refresh_token', 'refresh-SENTINEL-1', 'app_made_for_evoflock'])
  assert.deepEqual([w.kept().refresh, w.key()], ['refresh-SENTINEL-2', 'access-SENTINEL-2'])
  assert.equal(w.kept().email, EMAIL)
})

test('trouble on the way is tried again later; a sign-in that is over is said to be, and leaves no key', async (t) => {
  const w = await alone(t)
  await w.enter()
  w.now.at += HOUR
  Object.assign(w.ai.how, { no: 'server_error', status: 503 })
  await w.p.hold(); await w.p.hold()
  assert.equal(w.ai.asked.length, 2, 'not at once')
  assert.equal(w.p.view().state, 'in')
  w.now.at += 31_000
  await w.p.hold()
  assert.equal(w.ai.asked.length, 3)
  w.now.at += 31_000
  await w.p.hold()
  assert.equal(w.ai.asked.length, 3, 'each time a little later')
  w.now.at += 60_000
  Object.assign(w.ai.how, { no: 'refresh_token_expired', status: 400 })
  await w.p.hold()
  assert.deepEqual([w.p.view().state, w.p.view().email, w.key(), w.kept().refresh], ['ended', EMAIL, null, undefined])
  w.now.at += HOUR
  await w.p.hold()
  assert.equal(w.ai.asked.length, 4, 'it does not ask any more')
  assert.doesNotMatch(w.said.join('\n'), /SENTINEL/)
  w.ai.how.no = null
  assert.equal((await w.enter()).state, 'in')
})

test('whoever signs out while it is being renewed stays signed out', async (t) => {
  const w = await alone(t)
  await w.enter()
  w.now.at += HOUR
  let go = () => {}
  w.ai.how.hold = new Promise((r) => { go = r })
  const renewing = w.p.hold()
  w.p.out()
  go()
  await renewing
  assert.deepEqual([w.p.view().state, w.p.view().email, w.key()], ['out', null, null])
  assert.deepEqual(Object.keys(w.kept()), ['hostId'], 'only its own name for this house')
})

// ---- with the web app and the relay
async function world(t: TestContext, script?: Parameters<typeof openAI>[0], bin = fakePi()) {
  const ai = await openAI(script), at = { dir: '' }, said = hear(t)
  const relay = await startRelay({ get dir() { return at.dir }, port: 0, spend: untouched, host: '127.0.0.1', reach: ai.reach, keyOf: (id, url) => keyReader(at.dir)(id, url) })
  const m = mindWorld({ relayPort: relay.port, plan: ai.at, test: () => ({ bin, timeoutMs: 40_000 }) })
  at.dir = m.models
  const w = await makeWorld({ web: (dir) => ({ keeperData: dir, creatureData: dir, send: (c) => m.s.handle(c) }) })
  writeFileSync(join(w.dir, 'setup.json'), JSON.stringify({ setupDone: true, passwordChanged: true, choices: {} }))
  t.after(async () => { await w.close(); await relay.close(); await ai.close() })
  const cookie = (await fetch(w.base + '/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: PASSWORD }) })).headers.get('set-cookie')!.split(';')[0]!
  const seen: string[] = []
  const call = async (method: string, path: string, body?: unknown, headers: Record<string, string> = {}) => {
    const r = await fetch(w.base + path, { method, headers: { cookie, origin: w.base, 'content-type': 'application/json', ...headers }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }), text = await r.text()
    seen.push(text)
    return { status: r.status, body: JSON.parse(text) as any }
  }
  /** Signs in as a browser on the same computer does. */
  const enter = async () => { const r = await call('POST', '/api/plans/chatgpt/login'); return fetch(ai.yes(r.body.url)) }
  const add = async (over: object = {}) => call('POST', '/api/models', { name: 'Terra', provider: 'chatgpt', modelId: 'gpt-6.1-terra', ...over })
  /** A call as a creature makes it. */
  const think = async (token: string, body: object = {}) => {
    const r = await fetch(`http://127.0.0.1:${relay.port}/v1/responses`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` }, body: JSON.stringify({ model: 'gpt-6.1-terra', input: [{ role: 'user', content: 'Hello' }], stream: true, ...body }) })
    return { status: r.status, text: await r.text() }
  }
  return { ai, m, w, cookie, call, enter, add, think, said, seen, relay }
}

test('in a browser on the same computer the sign-in ends by itself, without a login there', async (t) => {
  const x = await world(t)
  assert.deepEqual((await x.call('GET', '/api/plans/chatgpt')).body, { state: 'out', email: null, since: null, trouble: null })
  assert.equal((await x.call('GET', '/api/plans/chatgpt/models')).status, 409)
  const r = await x.call('POST', '/api/plans/chatgpt/login')
  assert.equal(r.body.direct, true)
  assert.equal(new URL(new URL(r.body.url).searchParams.get('redirect_uri')!).port, new URL(x.w.base).port)
  const wrong = await fetch(`${x.w.base}/auth/callback?state=%3Cb%3E&code=1`)
  assert.equal(wrong.status, 400)
  assert.equal((await fetch(`${x.w.base}/auth/callback`)).status, 400)
  const back = await fetch(x.ai.yes(r.body.url)), page = await back.text()
  assert.equal(back.status, 200)
  assert.match(page, /You are signed in/)
  assert.doesNotMatch(page, /SENTINEL|<script/)
  assert.equal(back.headers.get('referrer-policy'), 'no-referrer')
  assert.deepEqual((await x.call('GET', '/api/plans/chatgpt')).body.email, EMAIL)
  assert.deepEqual((await x.call('GET', '/api/plans/chatgpt/models')).body.models.map((m: { id: string }) => m.id), ['gpt-6.1-terra', 'gpt-6.1-luna'])
  assert.equal((await x.call('DELETE', '/api/plans/chatgpt')).body.state, 'out')
  const all = x.seen.join('\n') + x.said.join('\n') + JSON.stringify(x.w.log.since(0, 1000))
  assert.doesNotMatch(all, /access-SENTINEL|refresh-SENTINEL|code-SENTINEL/)
  assert.doesNotMatch(JSON.stringify(x.w.log.since(0, 1000)), /example\.com/)
})

test('from another computer the address is pasted; nobody without a login or from another page can do anything', async (t) => {
  const x = await world(t)
  for (const [method, path] of [['GET', ''], ['POST', '/login'], ['POST', '/address'], ['DELETE', ''], ['GET', '/models']]) assert.equal((await fetch(`${x.w.base}/api/plans/chatgpt${path}`, { method, headers: { origin: x.w.base, 'content-type': 'application/json' } })).status, 401, path)
  assert.equal((await x.call('POST', '/api/plans/chatgpt/login', undefined, { origin: 'http://evil.example' })).status, 403)
  // the name under which another computer knows this one
  const far = await new Promise<{ url: string; direct: boolean }>((yes, no) => {
    const q = request(`${x.w.base}/api/plans/chatgpt/login`, { method: 'POST', headers: { host: 'evoflock.home:8080', origin: 'http://evoflock.home:8080', 'content-type': 'application/json', cookie: x.cookie } }, async (r) => { let s = ''; for await (const c of r) s += c; yes(JSON.parse(s)) })
    q.on('error', no).end()
  })
  assert.equal(far.direct, false)
  assert.equal(new URL(far.url).searchParams.get('redirect_uri'), 'http://127.0.0.1:1455/auth/callback')
  const { url } = far
  assert.equal((await x.call('POST', '/api/plans/chatgpt/address', { address: 'nothing' })).status, 400)
  const done = await x.call('POST', '/api/plans/chatgpt/address', { address: x.ai.yes(url) })
  assert.deepEqual([done.status, done.body.state], [200, 'in'])
})

test('a model of the plan has no key, no address and no money, and a creature gets it for hours', async (t) => {
  const x = await world(t)
  await x.enter()
  for (const over of [{ key: 'sk-one-of-mine-12345' }, { baseUrl: 'http://elsewhere' }, { money: { price: { input: 1, cached: 1, write: 1, output: 1 }, day: 1, week: 1 } }]) assert.equal((await x.add(over)).status, 400, JSON.stringify(over))
  const m = (await x.add()).body
  assert.deepEqual([m.provider, m.baseUrl, m.keyEnd, m.money, m.contextWindow], ['chatgpt', BASE.openai, null, null, 128_000])
  assert.equal((await x.call('PATCH', `/api/models/${m.id}`, { key: 'sk-one-of-mine-12345' })).status, 400)
  assert.equal((await x.call('PUT', '/api/creature/model', { model: m.id, limit: { kind: 'money', day: null, week: null } })).status, 400)
  const test = await x.call('POST', `/api/models/${m.id}/test`)
  assert.deepEqual([test.status, test.body.test.answered, test.body.test.tools, test.body.test.error], [200, true, true, null])
  assert.equal((await x.call('PUT', '/api/creature/model', { model: m.id, limit: { kind: 'time', minutesPerDay: 60 } })).status, 200)
  // what the creature is given knows nothing of the account
  assert.doesNotMatch(x.m.env() + JSON.stringify(x.m.mindOf(1)), /(access|refresh)-SENTINEL|example\.com|chatgpt/i)
})

test('a call leaves with what OpenAI takes for a plan, and without what it does not', async (t) => {
  const x = await world(t, [{ text: 'one' }, { text: 'two' }] as never)
  await x.enter()
  const m = (await x.add()).body, { token } = tempToken(x.m.models, m.id)
  const tools = [{ type: 'function', name: 'say', description: 'Says it', parameters: { type: 'object', properties: {} } }]
  const input = [{ role: 'system', content: 'You are Wren.' }, { role: 'user', content: 'Hello' }]
  const ask = { input, tools, temperature: 0.5, max_output_tokens: 4000, stream: false }
  assert.equal((await x.think(token, ask)).status, 200)
  const b = x.ai.calls[0]!.body as Record<string, any>
  assert.deepEqual([b.store, b.stream, 'tools' in b, 'temperature' in b, 'max_output_tokens' in b, 'service_tier' in b], [false, true, false, false, false, false])
  assert.deepEqual(b.input.map((i: { role: string; type?: string }) => [i.type ?? '', i.role]), [['additional_tools', 'developer'], ['', 'developer'], ['', 'user']])
  assert.equal(b.input[0].tools[0].name, 'say')
  // one that is too old for that gets its tools where they always were
  saveModel(x.m.models, { ...readModels(x.m.models).find((e: ModelEntry) => e.id === m.id)!, plainTools: true })
  assert.equal((await x.think(token, ask)).status, 200)
  const old = x.ai.calls[1]!.body as Record<string, any>
  assert.deepEqual([old.tools[0].name, old.input.map((i: { role: string }) => i.role)], ['say', ['developer', 'user']])
})

test('a plan that is used up or not allowed, and a sign-in that ended, are said in plain words without the account', async (t) => {
  const no = (code: string, status: number) => ({ status, body: { error: { code, message: `${EMAIL} of org-SENTINEL` } } })
  const x = await world(t, [no('subscription_sharing_usage_limit_exceeded', 429), no('subscription_sharing_user_not_eligible', 403)] as never)
  await x.enter()
  const m = (await x.add()).body, { token } = tempToken(x.m.models, m.id)
  const says = async (words: RegExp) => { const r = await x.think(token); assert.ok(r.status >= 400); assert.match(r.text, words); assert.doesNotMatch(r.text, /SENTINEL|example/); return r.status }
  await says(/used up for now/)
  await says(/cannot be used for this/)
  x.ai.forget()
  assert.equal(await says(/new sign-in/), 503)
  await x.call('DELETE', '/api/plans/chatgpt')
  assert.equal(await says(/new sign-in/), 503)
  const test = await x.call('POST', `/api/models/${m.id}/test`)
  assert.equal(test.body.test.answered, false)
  assert.match(test.body.test.error, /sign/i)
  assert.doesNotMatch(x.said.join('\n'), /SENTINEL|example\.com/)
})

test('the real program thinks and uses a tool with it', { skip: process.env.PI_BIN ? false : 'needs the real program: set PI_BIN to pi 1.11.0' }, async (t) => {
  const x = await world(t, undefined, process.env.PI_BIN!)
  await x.enter()
  const r = await x.call('POST', `/api/models/${(await x.add()).body.id}/test`)
  assert.deepEqual([r.body.test.answered, r.body.test.tools, r.body.test.error], [true, true, null])
})
