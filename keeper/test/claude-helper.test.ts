import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { connect, Socket } from 'node:net'
import { handleClaude, startHelper, type HelperEnv } from '../src/helper.ts'
import { ClaudeConnect } from '../src/claude-auth.ts'
import { localWeb } from '../src/local-web.ts'
import { deps, TOKEN, KEY } from './fixtures/claude.ts'

function setup() {
  const root = mkdtempSync(join(tmpdir(), 'claude-helper-'))
  const dataDir = join(root, 'data')
  mkdirSync(dataDir)
  const d = deps()
  const env: HelperEnv = { dataDir, backupDir: join(root, 'b'), creatureHome: root, service: () => {}, isEnabled: () => true, clock: () => 0, claude: new ClaudeConnect(d) }
  return { root, env, d }
}

test('claude commands: status, use, disconnect; the answer never holds the secret', async () => {
  const { env, d } = setup()
  assert.deepEqual(await handleClaude({ do: 'claude-status' }, env), { ok: true, claude: { state: 'not-connected', kind: null, checkedAt: 1_000_000 } })
  const used = await handleClaude({ do: 'claude-use', kind: 'subscription', secret: TOKEN }, env)
  assert.deepEqual(used, { ok: true, claude: { state: 'connected', kind: 'subscription', checkedAt: 1_000_000 } })
  d.works = false
  const failed = await handleClaude({ do: 'claude-use', kind: 'api-key', secret: KEY }, env)
  assert.equal(failed.ok, true)
  assert.equal(failed.claude!.state, 'failed')
  assert.deepEqual(await handleClaude({ do: 'claude-status', force: true }, env), { ok: true, claude: { state: 'failed', kind: 'subscription', checkedAt: 1_000_000 } })
  assert.equal((await handleClaude({ do: 'claude-disconnect' }, env)).claude!.state, 'not-connected')
  const bad = await handleClaude({ do: 'claude-use', kind: 'subscription', secret: KEY }, env)
  assert.equal(bad.ok, false)
  for (const r of [used, failed, bad]) assert.ok(!JSON.stringify(r).includes('SENTINEL'))
})

test('claude commands with wrong fields are refused without echoing them', async () => {
  const { env, d } = setup()
  for (const c of [{ do: 'claude-use', kind: 'subscription' }, { do: 'claude-use', kind: 'subscription', secret: TOKEN, extra: 1 }, { do: 'claude-status', force: 'yes' }, { do: 'claude-code', loginId: 1, code: 'x' }, { do: 'claude-disconnect', secret: TOKEN }]) {
    const r = await handleClaude(c, env)
    assert.equal(r.ok, false, JSON.stringify(c))
    assert.ok(!JSON.stringify(r).includes('SENTINEL'))
  }
  assert.equal(d.tested.length, 0)
})

test('the guided sign-in goes through the helper, and the code never comes back', async () => {
  const { env } = setup()
  const started = await handleClaude({ do: 'claude-login' }, env)
  assert.equal(started.ok, true)
  assert.match(started.url!, /^https:\/\/claude\.ai\/oauth\/authorize\?/)
  const done = await handleClaude({ do: 'claude-code', loginId: started.loginId, code: 'CODESENTINEL#st' }, env)
  assert.equal(done.claude!.state, 'connected')
  assert.ok(!JSON.stringify(done).includes('CODESENTINEL'))
})

test('a helper without the Claude connection says so', async () => {
  const { env } = setup()
  delete env.claude
  assert.equal((await handleClaude({ do: 'claude-status' }, env)).ok, false)
})

test('over the socket a slow claude call is waited for past the usual ten seconds', async () => {
  const { env, d, root } = setup()
  d.test = async () => { await new Promise((r) => setTimeout(r, 50)); return true }
  const socketPath = join(root, 'h.sock')
  const server = await startHelper({ socketPath, env, claudeWaitMs: 1000 })
  try {
    const out = await new Promise<string>((resolve, reject) => {
      const s = connect(socketPath)
      let o = ''
      s.on('data', (x) => { o += x })
      s.on('close', () => resolve(o))
      s.on('error', reject)
      s.write(JSON.stringify({ do: 'claude-use', kind: 'api-key', secret: KEY }) + '\n')
    })
    assert.deepEqual(JSON.parse(out), { ok: true, claude: { state: 'connected', kind: 'api-key', checkedAt: 1_000_000 } })
  } finally { server.close() }
})

test('the test of a model is waited for longer than any other command, by the helper and by the web', async () => {
  const { env, root } = setup()
  const socketPath = join(root, 'h.sock')
  const waits: number[] = []
  const orig = Socket.prototype.setTimeout
  const server = await startHelper({ socketPath, env, claudeWaitMs: 60, dispatch: async () => { await new Promise((r) => setTimeout(r, 300)); return { ok: true } } })
  mkdirSync(join(root, 'k')); mkdirSync(join(root, 'c'))
  const { send } = localWeb({ keeperData: join(root, 'k'), creatureData: join(root, 'c'), socketPath, creatureUid: 1 })
  try {
    assert.equal((await send({ do: 'model-list' })).ok, false, 'cut off')
    Socket.prototype.setTimeout = function (ms: number, ...a: []) { waits.push(ms); return orig.call(this, ms, ...a) }
    assert.deepEqual(await send({ do: 'model-test', id: 'm' }), { ok: true })
    // the web first, then the helper: before it knows the command, and after. Both outlast the 3 minutes and what comes around them
    const long = waits.filter((ms) => ms > 180_000 + 15_000)
    assert.equal(long.length, 2, String(waits))
    assert.ok(Math.max(...waits) === waits[0], 'the web waits longest')
  } finally { Socket.prototype.setTimeout = orig; server.close() }
})

test('a failure from outside the Claude connection is not passed on as it is', async () => {
  const { env, d } = setup()
  d.writeEnv = () => { throw new Error(`EACCES writing ${TOKEN}`) }
  const r = await handleClaude({ do: 'claude-use', kind: 'subscription', secret: TOKEN }, env)
  assert.deepEqual(r, { ok: false, error: 'the helper could not do that' })
})
