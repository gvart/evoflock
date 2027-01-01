// The closed box with a real container: BOX_RUNTIME=docker|podman BOX_IMAGE=<an image with node> node --test test/extension-box-real.test.ts
// Without them it is skipped: the other tests stand in for the runtime.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { chmodSync, copyFileSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Boxes } from '../src/extension-box.ts'

const runtime = process.env.BOX_RUNTIME, image = process.env.BOX_IMAGE
test('in a real container a program is nobody, writes only /tmp, has no network and no capability, and leaves no container behind', { skip: !runtime || !image ? 'set BOX_RUNTIME and BOX_IMAGE to run it' : false }, async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'box-real-')), from = join(import.meta.dirname, 'fixtures', 'box', 'probe.js')
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  chmodSync(dir, 0o755); copyFileSync(from, join(dir, 'probe.js')); chmodSync(join(dir, 'probe.js'), 0o444)
  const program = { run: ['node', 'probe.js'], files: { 'probe.js': createHash('sha256').update(readFileSync(from)).digest('hex') } }
  const boxes = new Boxes({ runtime: runtime!, image: image!, memoryLimit: true, env: { PATH: process.env.PATH ?? '/usr/bin:/bin' } })
  t.after(() => boxes.end())
  assert.deepEqual(await boxes.tools('probe', dir, program), [{ name: 'probe', reads: true }])
  const got = (await boxes.use('probe', dir, program, 'probe', {}) as { structuredContent: Record<string, unknown> }).structuredContent
  assert.deepEqual([got.uid, got.cwd, got.ifaces, got.own, got.root, got.tmp, got.caps], [65534, '/extension', ['lo'], 'EROFS', 'EROFS', 'wrote', '0000000000000000'])
  // /tmp is the one place it writes, and no file can be started in any place: podman's own /var/tmp, /run and /dev/shm are not there
  const places = got.places as Record<string, string>
  assert.equal(places['/tmp'], 'wrote, not run')
  assert.deepEqual(Object.entries(places).filter(([d, v]) => v.includes('ran') || (v.startsWith('wrote') && d !== '/tmp' && !(runtime === 'docker' && d === '/dev/shm'))), [])
  assert.ok(got.dns !== 'found' && got.tcp !== 'connected', `it reached out: ${got.dns}, ${got.tcp}`)
  assert.ok((got.env as string[]).every((k) => !/KEY|TOKEN|SECRET|ANTHROPIC|CLAUDE/i.test(k)), 'nothing secret is in its environment')
  boxes.end()
  await new Promise((r) => setTimeout(r, 3000))
  assert.equal(execFileSync(runtime!, ['ps', '-a', '--filter', 'name=extension-box-', '--format', '{{.Names}}'], { encoding: 'utf8' }).trim(), '')
})
