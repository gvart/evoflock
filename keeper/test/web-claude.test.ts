import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { makeWorld, PASSWORD, T0, type World } from './fixtures/seed.ts'
import { TOKEN, KEY } from './fixtures/claude.ts'

const status = (state: string, kind: string | null) => ({ state, kind, checkedAt: T0 })
async function world() {
  const w = await makeWorld()
  const r = await fetch(w.base + '/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: PASSWORD }) })
  const cookie = r.headers.get('set-cookie')!.split(';')[0]!
  // a fake helper that answers like the real one, and never with a secret
  w.onSend.fn = (c: any) => {
    w.reply.next =
      c.do === 'claude-status' ? { ok: true, claude: status('connected', 'subscription') } as any
      : c.do === 'claude-use' ? (c.secret === TOKEN || c.secret === KEY ? { ok: true, claude: status('connected', c.kind) } : { ok: false, error: 'that does not look like an Anthropic API key' })
      : c.do === 'claude-login' ? { ok: true, url: 'https://claude.ai/oauth/authorize?state=s', loginId: 'abc' }
      : c.do === 'claude-code' ? { ok: true, claude: status('connected', 'subscription') }
      : c.do === 'claude-disconnect' ? { ok: true, claude: status('not-connected', null) }
      : { ok: true }
  }
  const origin = w.base
  const post = (path: string, body: unknown, headers: Record<string, string> = {}) =>
    fetch(w.base + path, { method: 'POST', headers: { 'content-type': 'application/json', cookie, origin, ...headers }, body: JSON.stringify(body) })
  return { w, cookie, post }
}
const PROVIDERS = { supported: ['claude'], note: 'How one creature signs in to Claude for itself. Every other model is under /api/models.' }

test('claude status, a pasted token or key, a re-check, the guided sign-in and disconnect', async () => {
  const { w, cookie, post } = await world()
  try {
    assert.deepEqual(await (await fetch(w.base + '/api/claude', { headers: { cookie } })).json(), { ...status('connected', 'subscription'), providers: PROVIDERS })
    let r = await post('/api/claude/token', { kind: 'api-key', secret: KEY })
    assert.equal(r.status, 200)
    assert.deepEqual(await r.json(), { ...status('connected', 'api-key'), providers: PROVIDERS })
    assert.deepEqual(w.sent.at(-1), { do: 'claude-use', kind: 'api-key', secret: KEY })
    r = await post('/api/claude/check', {})
    assert.deepEqual(w.sent.at(-1), { do: 'claude-status', force: true })
    r = await post('/api/claude/login', {})
    assert.deepEqual(await r.json(), { ok: true, url: 'https://claude.ai/oauth/authorize?state=s', loginId: 'abc' })
    r = await post('/api/claude/login/code', { loginId: 'abc', code: 'CODE#x' })
    assert.equal((await r.json() as any).state, 'connected')
    r = await post('/api/claude/disconnect', {})
    assert.equal((await r.json() as any).state, 'not-connected')
    r = await post('/api/claude/token', { kind: 'api-key', secret: 'nope' })
    assert.equal(r.status, 400)
    assert.deepEqual(await r.json(), { ok: false, error: 'that does not look like an Anthropic API key' })
  } finally { await w.close() }
})

test('claude endpoints need the session, POST, json and the same origin', async () => {
  const { w, post } = await world()
  try {
    assert.equal((await fetch(w.base + '/api/claude')).status, 401)
    assert.equal((await fetch(w.base + '/api/claude/token', { method: 'POST', headers: { 'content-type': 'application/json', origin: w.base }, body: JSON.stringify({ kind: 'api-key', secret: KEY }) })).status, 401)
    assert.equal((await post('/api/claude/token', { kind: 'api-key', secret: KEY }, { origin: 'http://evil.example' })).status, 403)
    assert.equal((await post('/api/claude/token', { kind: 'api-key', secret: KEY }, { origin: '' })).status, 403, 'an origin must be given')
    assert.equal((await post('/api/claude/token', { kind: 'api-key', secret: KEY }, { 'content-type': 'text/plain' })).status, 415)
    const { cookie } = await (async () => ({ cookie: (await fetch(w.base + '/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: PASSWORD }) })).headers.get('set-cookie')!.split(';')[0]! }))()
    assert.equal((await fetch(w.base + '/api/claude/disconnect', { headers: { cookie } })).status, 404, 'GET does not change anything')
    assert.equal(w.sent.filter((c) => (c.do as string).startsWith('claude-') && c.do !== 'claude-status').length, 0)
  } finally { await w.close() }
})

test('claude changes are rate-limited', async () => {
  const { w, post } = await world()
  try {
    const codes: number[] = []
    for (let i = 0; i < 12; i++) codes.push((await post('/api/claude/token', { kind: 'api-key', secret: KEY })).status)
    assert.deepEqual(codes, [...Array(10).fill(200), 429, 429])
    assert.equal((await post('/api/claude/disconnect', {})).status, 429, 'shared by every claude change')
    w.now.t += 16 * 60_000
    assert.equal((await post('/api/claude/disconnect', {})).status, 200, 'allowed again after a while')
  } finally { await w.close() }
})

test('the secret and the code never appear in a response, the event log or the console', async () => {
  const { w, cookie, post } = await world()
  const said: string[] = []
  const orig = { log: console.log, error: console.error, warn: console.warn }
  console.log = console.error = console.warn = (...a: unknown[]) => { said.push(a.map(String).join(' ')) }
  try {
    const bodies: string[] = []
    const keep = async (r: Response) => { bodies.push(await r.text()) }
    await keep(await post('/api/claude/token', { kind: 'subscription', secret: TOKEN }))
    await keep(await post('/api/claude/token', { kind: 'api-key', secret: KEY }))
    await keep(await post('/api/claude/token', { kind: 'api-key', secret: KEY + 'SENTINEL-broken' }))
    w.onSend.fn = () => { throw new Error('helper down') }
    await keep(await post('/api/claude/token', { kind: 'api-key', secret: KEY }))
    await keep(await post('/api/claude/login/code', { loginId: 'abc', code: 'CODESENTINEL' }))
    await keep(await fetch(w.base + '/api/claude', { headers: { cookie } }))
    await keep(await fetch(w.base + '/api/setup', { headers: { cookie } }))
    await keep(await fetch(w.base + '/api/events?limit=500', { headers: { cookie } }))
    const db = ['events.db', 'events.db-wal'].map((f) => { try { return readFileSync(join(w.dir, f)).toString('latin1') } catch { return '' } }).join('')
    assert.ok(db.includes('claude-use'), 'the changes are in the log, without their secret')
    for (const where of [...bodies, db, ...said]) assert.ok(!where.includes('SENTINEL'), where.slice(0, 200))
  } finally { Object.assign(console, orig); await w.close() }
})

test('claude commands are refused through the general command route', async () => {
  const { w, post } = await world()
  try {
    const r = await post('/api/command', { do: 'claude-use', kind: 'api-key', secret: KEY })
    assert.equal(r.status, 400)
    assert.ok(!(await r.text()).includes('SENTINEL'))
    assert.equal(w.sent.length, 0)
  } finally { await w.close() }
})
