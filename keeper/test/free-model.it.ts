// The small free model for real: its file and its program are downloaded, it is started in a container, and the test every
// model gets runs through the real relay and the real program. About 3 GB for the larger one.
//   PI_BIN=<the installed program> npm run test:free
// RUNTIME: docker (default) or podman; FREE: which one; IMAGE: another image with /app/llama-server, where the real one cannot be reached.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { existsSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import type { Runner } from '../src/container.ts'
import { OFFERS } from '../src/free-model.ts'
import { keyReader } from '../src/models.ts'
import { startRelay } from '../src/relay.ts'
import { mindWorld } from './fixtures/minds.ts'
import { untouched } from './fixtures/spend.ts'

const kind = process.env.RUNTIME === 'podman' ? 'podman' : 'docker'
// the observatory runs podman as root, and only then does it work as it does there
const [cmd, before] = kind === 'podman' && process.getuid?.() !== 0 ? ['sudo', ['--preserve-env=LLAMA_API_KEY', 'podman']] : [kind, []]
const id = process.env.FREE ?? OFFERS[0]!.id

test(`${id} is downloaded, started by ${kind}, answers and uses a tool`, { timeout: 30 * 60_000 }, async (t) => {
  assert.ok(process.env.PI_BIN && existsSync(process.env.PI_BIN), 'PI_BIN must name the program')
  const runner: Runner = {
    kind, run: () => { throw new Error('nothing here may hold up the helper') },
    runAsync: (args, o) => new Promise((ok, no) => execFile(cmd as string, [...before as string[], ...args], { encoding: 'utf8', timeout: o?.timeout ?? 120_000, env: { ...process.env, ...o?.env } }, (err, out) => (err ? no(err) : ok(out)))),
  }
  const at = { dir: '' }
  const relay = await startRelay({ get dir() { return at.dir }, port: 0, spend: untouched, host: '127.0.0.1', keyOf: (m, url) => keyReader(at.dir)(m, url) })
  const m = mindWorld({ relayPort: relay.port, test: () => ({ bin: process.env.PI_BIN! }), free: { dir: join(mkdtempSync(join(tmpdir(), 'free-')), 'free-model'), runner, ...(process.env.IMAGE ? { image: process.env.IMAGE } : {}) } })
  at.dir = m.models
  t.after(async () => { await m.s.handle({ do: 'model-free-stop' }); await relay.close() })
  const from = Date.now(), look = async () => (await m.s.handle({ do: 'model-free' })).free!
  const began = await m.s.handle({ do: 'model-free-start', id })
  assert.equal(began.ok, true, began.error)
  let v = began.free!
  for (let was = ''; !['ready', 'failed'].includes(v.phase); v = await look()) {
    if (v.phase !== was) console.log(`${Math.round((Date.now() - from) / 1000)} s: ${was = v.phase}`)
    await sleep(500)
  }
  console.log(`${Math.round((Date.now() - from) / 1000)} s: ${v.phase} ${v.error ?? ''}`)
  assert.equal(v.phase, 'ready', v.error ?? '')
  const entry = (await m.s.handle({ do: 'model-list' })).models!.find((x) => x.id === v.model)!
  assert.deepEqual([entry.test?.answered, entry.test?.tools, entry.test?.error], [true, true, null])
  // nobody without its key gets an answer, and it is on this machine's own address only
  assert.equal((await fetch(`${entry.baseUrl}/chat/completions`, { method: 'POST', body: '{}' })).status, 401)
  // ended from outside, it is started again
  await runner.runAsync(['rm', '-f', 'free-model'])
  await m.s.keepFree()
  for (let i = 0; i < 240 && !(await fetch(`${entry.baseUrl!.replace(/\/v1$/, '')}/health`).then((r) => r.ok, () => false)); i++) await sleep(500)
  const again = await m.s.handle({ do: 'model-test', id: entry.id })
  assert.equal(again.model?.test?.tools, true, again.error ?? again.model?.test?.error ?? '')
  const gone = await m.s.handle({ do: 'model-remove', id: entry.id })
  assert.equal(gone.ok, true, gone.error)
  assert.equal((await runner.runAsync(['ps', '-a', '--filter', 'name=^free-model$', '--format', '{{.Names}}'])).trim(), '')
})
