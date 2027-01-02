// The closed box with a real container: BOX_RUNTIME=docker|podman BOX_IMAGE=<an image with node> node --test test/extension-box-real.test.ts
// Without them it is skipped: the other tests stand in for the runtime.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { chmodSync, copyFileSync, cpSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Boxes, LIMITS } from '../src/extension-box.ts'
import { answerOf, shape } from '../src/extension-read.ts'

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

test('the example to copy (docs/examples/shelf) answers its reads in a real container, passes its own errors on, and leaves no container behind', { skip: !runtime || !image ? 'set BOX_RUNTIME and BOX_IMAGE to run it' : false }, async (t) => {
  const from = join(import.meta.dirname, '..', '..', 'docs', 'examples', 'shelf'), dir = mkdtempSync(join(tmpdir(), 'shelf-')), e = JSON.parse(readFileSync(join(from, 'evoflock-extension.json'), 'utf8'))
  cpSync(from, dir, { recursive: true }); chmodSync(dir, 0o755); for (const f of readdirSync(dir)) chmodSync(join(dir, f), 0o444)
  const boxes = new Boxes({ runtime: runtime!, image: image!, memoryLimit: true, env: { PATH: process.env.PATH ?? '/usr/bin:/bin' } })
  t.after(() => boxes.end())
  assert.deepEqual(await boxes.tools('shelf', dir, e.program), [{ name: 'list_books', reads: true }, { name: 'get_book', reads: true }])
  const all = shape(e.reads.all, answerOf(await boxes.use('shelf', dir, e.program, 'list_books', {})))
  assert.equal(all.items.length, 4)
  const one = shape(e.reads.book, answerOf(await boxes.use('shelf', dir, e.program, 'get_book', { id: 'tides' })))
  assert.deepEqual(one.items[0], { title: 'The Book of Tides', author: 'William Thomson', state: 'reading', share: 0.7 })
  await assert.rejects(boxes.use('shelf', dir, e.program, 'get_book', { id: 'nope' }), /no book nope/)
  boxes.end(); await new Promise((r) => setTimeout(r, 3000))
  assert.equal(execFileSync(runtime!, ['ps', '-aq', '--filter', 'name=extension-box-']).toString().trim(), '')
})

test('in a real container a program that means harm gets nowhere: no secrets, few processes, little memory and disk, and it is removed when it talks on, turns deaf or never answers', { skip: !runtime || !image ? 'set BOX_RUNTIME and BOX_IMAGE to run it' : false }, async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'box-harm-')), from = join(import.meta.dirname, 'fixtures', 'box', 'hostile.js')
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  chmodSync(dir, 0o755); copyFileSync(from, join(dir, 'hostile.js')); chmodSync(join(dir, 'hostile.js'), 0o444)
  const program = { run: ['node', 'hostile.js'], files: { 'hostile.js': createHash('sha256').update(readFileSync(from)).digest('hex') } }
  const boxes = new Boxes({ runtime: runtime!, image: image!, memoryLimit: true, env: { PATH: process.env.PATH ?? '/usr/bin:/bin' } })
  t.after(() => boxes.end())
  const left = () => execFileSync(runtime!, ['ps', '-aq', '--filter', 'name=extension-box-']).toString().trim()
  const gone = async () => { for (let i = 0; i < 40 && (boxes.count || left()); i++) await new Promise((r) => setTimeout(r, 250)); assert.deepEqual([boxes.count, left()], [0, '']) }
  const use = async (tool: string) => (await boxes.use('harm', dir, program, tool, {}) as { structuredContent: Record<string, any> }).structuredContent

  // what it sees: nothing secret in its environment, no way to the runtime, only itself
  const seen = await use('look')
  assert.ok((seen.env as string[]).every((k) => !/KEY|TOKEN|SECRET|ANTHROPIC|CLAUDE|GITHUB/i.test(k)), String(seen.env))
  assert.deepEqual([seen.sock, seen.uid, seen.ifaces, seen.hostname, seen.ext], [false, 65534, ['lo'], 'box', ['hostile.js']])
  assert.ok(seen.procs <= 3, `it sees ${seen.procs} processes`)
  // the disk: its /tmp is full after 64 MB, and nothing else can be written but the runtime's tiny /dev/shm
  const disk = await use('disk')
  assert.deepEqual([disk.mb, disk.why], [64, 'ENOSPC'])
  assert.deepEqual((disk.elsewhere as string[]).filter((x) => x.endsWith(' wrote') && !(runtime === 'docker' && x.startsWith('/dev/shm'))), [])
  boxes.end(); await gone()
  // as many processes as it can start, then all the memory it can take: it dies of it, alone, and its container is gone
  for (const tool of ['forks', 'memory']) { await use(tool).then((r) => assert.ok(tool === 'forks' && r.started < 64, JSON.stringify(r)), (e) => assert.match(String(e), /the program ended/)); boxes.end(); await gone() }
  // it answers, then talks without an end: ended by what it said
  assert.deepEqual(await use('talk'), { ok: true })
  await gone()
  // it stops listening, and does not go when asked: removed when its time for an answer is over
  const quick = Object.assign({}, LIMITS); Object.assign(LIMITS, { callMs: 3000 }); t.after(() => Object.assign(LIMITS, quick))
  for (const tool of ['deaf', 'spin']) { await assert.rejects(use(tool), /did not answer in time/); await gone() }
})
