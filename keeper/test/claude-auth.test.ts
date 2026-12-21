import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ClaudeConnect, envSecret, envWith, envWithout, parseLoginUrl, parseToken } from '../src/claude-auth.ts'
import { deps, fakeLogin, KEY, SCREEN, TOKEN, URL } from './fixtures/claude.ts'

test('the env file keeps its other lines and holds one Claude secret', () => {
  let e = envWith('A=1\nANTHROPIC_API_KEY=old\n', 'subscription', TOKEN)
  assert.equal(e, `A=1\nCLAUDE_CODE_OAUTH_TOKEN=${TOKEN}\n`)
  assert.deepEqual(envSecret(e), { kind: 'subscription', secret: TOKEN })
  e = envWith(e, 'api-key', KEY)
  assert.equal(e, `A=1\nANTHROPIC_API_KEY=${KEY}\n`)
  assert.equal(envWithout(e), 'A=1\n')
  assert.equal(envSecret('A=1\n'), null)
})

test('the sign-in link is read whole from the terminal link, and the token across wrapped lines', () => {
  assert.equal(parseLoginUrl(SCREEN), URL)
  assert.equal(parseLoginUrl(`Visit: ${URL}\r\n`), URL)
  assert.equal(parseToken(`\x1b[1m${TOKEN}\x1b[0m\r\n`), TOKEN)
  assert.equal(parseToken(`${TOKEN}\r\nStore this token safely`), TOKEN, 'the next line is not part of it')
  assert.equal(parseToken(`token: ${TOKEN.slice(0, 30)}`), null, 'a token still arriving is not taken')
  assert.equal(parseToken('no token here'), null)
})

test('a pasted token is kept only when a call with it works; a failed one keeps the old connection', async () => {
  const d = deps()
  const c = new ClaudeConnect(d)
  assert.deepEqual(await c.status(), { state: 'not-connected', kind: null, checkedAt: 1_000_000 })
  assert.equal((await c.use('subscription', ` ${TOKEN} `)).state, 'connected')
  assert.match(d.env(), new RegExp(`CLAUDE_CODE_OAUTH_TOKEN=${TOKEN}`))
  d.works = false
  assert.deepEqual(await c.use('api-key', KEY), { state: 'failed', kind: 'api-key', checkedAt: 1_000_000 })
  assert.ok(d.env().includes(TOKEN) && !d.env().includes(KEY))
})

test('a secret of the wrong shape is refused without a call, and the error never repeats it', async () => {
  const d = deps()
  const c = new ClaudeConnect(d)
  for (const [kind, secret] of [['subscription', KEY], ['api-key', TOKEN], ['subscription', 'x'], ['other', TOKEN]] as const) {
    await assert.rejects(c.use(kind, secret), (e: Error) => !e.message.includes(secret))
  }
  assert.equal(d.tested.length, 0)
})

test('status is checked with one call at most every ten minutes, or at once when asked', async () => {
  const d = deps()
  const c = new ClaudeConnect(d)
  await c.use('api-key', KEY)
  d.tick(60_000)
  assert.equal((await c.status()).checkedAt, 1_000_000)
  assert.equal(d.tested.length, 1)
  d.works = false
  assert.deepEqual(await c.status(true), { state: 'failed', kind: 'api-key', checkedAt: 1_060_000 })
  d.tick(600_000)
  await c.status()
  assert.equal(d.tested.length, 3, 'a failed status is re-checked each time')
})

test('disconnect removes the secret', async () => {
  const d = deps()
  const c = new ClaudeConnect(d)
  await c.use('subscription', TOKEN)
  assert.equal(c.disconnect().state, 'not-connected')
  assert.equal(d.env(), 'OTHER=1\n')
})

test('the guided sign-in shows the link, gives the code and its own enter, and keeps the token it makes', async () => {
  const procs: ReturnType<typeof fakeLogin>[] = []
  const d = deps()
  const spawn = d.spawnLogin
  d.spawnLogin = () => { const p = spawn() as ReturnType<typeof fakeLogin>; procs.push(p); return p }
  const c = new ClaudeConnect(d)
  const { loginId, url } = await c.startLogin()
  assert.equal(url, URL)
  assert.deepEqual(await c.finishLogin(loginId, ' code#state '), { state: 'connected', kind: 'subscription', checkedAt: 1_000_000 })
  assert.deepEqual(procs[0]!.got, ['code#state', '\r'])
  assert.ok(procs[0]!.exited())
  assert.deepEqual(d.tested, [['subscription', TOKEN]])
  await assert.rejects(c.finishLogin(loginId, 'again'), /expired/)
})

test('an unexpected failure is not passed on as it is', async () => {
  const d = deps({ test: async () => { throw new Error(`spawn failed with ${KEY}`) } })
  await assert.rejects(new ClaudeConnect(d).use('api-key', KEY), (e: Error) => !e.message.includes('SENTINEL') && /could not check/.test(e.message))
})

test('a sign-in left unfinished is stopped after fifteen minutes', async () => {
  const procs: ReturnType<typeof fakeLogin>[] = []
  const d = deps({ loginMaxMs: 50 })
  d.spawnLogin = () => { const p = fakeLogin(() => ''); procs.push(p); return p }
  await new ClaudeConnect(d).startLogin()
  await new Promise((r) => setTimeout(r, 120))
  assert.ok(procs[0]!.exited())
})

test('a sign-in that shows no link, gives no token or has expired fails plainly', async () => {
  const quiet = deps({ spawnLogin: () => ({ output: () => 'loading', write() {}, kill() {}, exited: () => false }) })
  await assert.rejects(new ClaudeConnect(quiet).startLogin(), /paste a token instead/)
  const d = deps({ spawnLogin: () => fakeLogin(() => '\r\n OAuth error: invalid code') })
  const c = new ClaudeConnect(d)
  const a = await c.startLogin()
  await assert.rejects(c.finishLogin(a.loginId, 'bad-code'), /did not give a token/)
  assert.equal(d.env(), 'OTHER=1\n')
  const b = await c.startLogin()
  d.tick(16 * 60_000)
  await assert.rejects(c.finishLogin(b.loginId, 'late'), /expired/)
  await assert.rejects(c.finishLogin('other', 'x'), /expired/)
})
