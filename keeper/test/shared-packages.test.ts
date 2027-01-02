import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { speak } from '../../engine/src/speak.ts'
import { fakePacks, trueVoices } from './fixtures/packs.ts'
import { checkDebs, checkNpmLock, checkReport, makePackages, readWant } from '../src/shared-packages.ts'

const DAY = 86_400_000
/** A home whose container is a pretended npm and pip: it does what the scripts say with files from here. */
function home(o: { on?: string; dir?: string } = {}) {
  const root = o.dir ?? mkdtempSync(join(tmpdir(), 'packs-')), lives = new Map([[1, 1], [2, 1], [3, 1]]), t = { now: 1e12 }
  const { fetch, ran, npm, debian } = fakePacks(o)
  const p = makePackages({ dir: join(root, 'data'), at: join(root, 'packages'), now: () => t.now, on: o.on ?? 'x64', life: (id) => lives.get(id) ?? null, fetch })
  return { root, p, ran, lives, t, npm, debian, at: (k: string, id: string, f = '') => join(root, 'packages', k, id, f) }
}

test('only names and versions can be asked for', () => {
  assert.deepEqual(readWant({ npm: ['sharp@0.33.5', '@scope/a', 'sharp@0.33.5'], python: ['numpy >= 2, <3'] }), { npm: ['@scope/a', 'sharp@0.33.5'], python: ['numpy>=2,<3'] })
  for (const x of ['https://evil.example/x.tgz', 'git+ssh://a/b', '../x', 'x@npm:evil', 'x@file:/etc', 'a b', '-g', "x';rm -rf /", 'x@$(id)', 'x@beta']) assert.throws(() => readWant({ npm: [x] }), /no package of npm/, x)
  for (const x of ['--index-url=https://evil.example', 'x @ https://evil.example/x.whl', './x', '-r/etc/passwd', "x';id;'", 'x==$(id)']) assert.throws(() => readWant({ python: [x] }), /no package of PyPI/, x)
  assert.throws(() => readWant({}), /say which/); assert.throws(() => readWant({ npm: ['a@1.0.0', 'a@2.0.0'] }), /only once/)
})
test('the browser is asked for alone, and only what Debian has is kept', () => {
  assert.deepEqual(readWant({ browser: true }), { browser: ['chromium'] }); assert.deepEqual(readWant({ browser: ['chromium'] }), { browser: ['chromium'] })
  for (const x of ['firefox', ['firefox'], ['chromium', 'x'], 1]) assert.throws(() => readWant({ browser: x }), /true or left out/)
  assert.throws(() => readWant({ browser: true, npm: ['a'] }), /alone/); assert.throws(() => readWant({ browser: false }), /say which/)
  assert.throws(() => checkDebs('libnss3 1 ' + 'a'.repeat(64)), /can’t be read/); assert.throws(() => checkDebs(`chromium 1 ${'a'.repeat(64)}\nx $(id) y`), /can’t be read/)
})
test('the browser is fetched once, and a newer one takes its place after a month, while the old one still works', async () => {
  const h = home(), w = readWant({ browser: true }), old = (await h.p.fetch(1, w)).ready![0]!
  assert.deepEqual([old.kind, old.top, old.more], ['browser', [{ name: 'chromium', version: '156.0.1-1~deb12u1' }], 1]); assert.ok(existsSync(h.at('browser', old.id, 'browser/chromium/chromium')))
  assert.equal((await h.p.fetch(2, w)).ready![0]!.id, old.id); assert.equal(h.ran.length, 1)
  const settled = async () => { for (let i = 0; i < 200 && h.p.list().busy.length; i++) await new Promise((ok) => setTimeout(ok, 5)) }
  h.t.now += 31 * DAY
  const same = h.p.look(1, w); assert.deepEqual([same.whole, same.busy, same.ready![0]!.id], [true, false, old.id]); await settled()
  assert.equal(h.ran.length, 2); assert.equal(h.p.look(1, w).ready![0]!.id, old.id, 'there was no newer one'); await settled(); assert.equal(h.ran.length, 2)
  h.t.now += 31 * DAY; h.debian.version = '157.0.1-1'; h.p.look(1, w); await settled()
  assert.equal(h.p.look(1, w).ready![0]!.top[0]!.version, '157.0.1-1')
  assert.deepEqual(h.p.list().sets.map((s) => [s.top[0]!.version, s.by.map((b) => b.creature)]).sort(), [['156.0.1-1~deb12u1', [2]], ['157.0.1-1', [1]]]); assert.ok(existsSync(h.at('browser', old.id)), 'the other one still has it')
  // one that can't be reached is tried again the next day, and nobody hears of it
  h.t.now += 31 * DAY; h.npm.fail = 'Could not resolve'; h.p.look(1, w); await settled(); const n = h.ran.length
  assert.equal(h.p.look(1, w).whole, true); await settled(); assert.equal(h.ran.length, n)
  h.p.look(2, w); h.p.tidy(); h.t.now += 31 * DAY; h.p.tidy(); assert.equal(existsSync(h.at('browser', old.id)), false)
})
test('what comes from another place, has no checksum or would be built is refused', () => {
  const lock = (p: object) => JSON.stringify({ packages: { '': {}, 'node_modules/a': p } })
  assert.throws(() => checkNpmLock(lock({ resolved: 'git+ssh://git@github.com/a/b.git', integrity: 'sha512-x' })), /a would come from another place/)
  assert.throws(() => checkNpmLock(lock({ resolved: 'https://registry.npmjs.org.evil.example/a', integrity: 'sha512-x' })), /another place/)
  assert.throws(() => checkNpmLock(lock({ resolved: 'https://registry.npmjs.org/a/-/a.tgz' })), /no checksum/)
  const wheel = (url: string, sha = 'a'.repeat(64)) => JSON.stringify({ install: [{ requested: true, metadata: { name: 'a', version: '1' }, download_info: { url, archive_info: { hashes: { sha256: sha } } } }] })
  assert.throws(() => checkReport(wheel('https://files.pythonhosted.org/a.tar.gz')), /built here/); assert.throws(() => checkReport(wheel('https://evil.example/a.whl')), /another place/); assert.throws(() => checkReport(wheel('https://files.pythonhosted.org/a.whl', '')), /no checksum/)
  assert.equal(checkReport(wheel('https://files.pythonhosted.org/a.whl')).lines, `a==1 --hash=sha256:${'a'.repeat(64)}\n`)
})
test('it is fetched once, for all, without its scripts, and nobody can write in it', async () => {
  const h = home(), w = readWant({ npm: ['built'], python: ['numpy'] })
  assert.deepEqual([h.p.look(1, w).whole, h.p.look(1, w).ready], [false, []])
  const [a, b] = await Promise.all([h.p.fetch(1, w), h.p.fetch(2, w)])
  assert.deepEqual(a.ready!.map((x) => x.id).sort(), b.ready!.map((x) => x.id).sort()); assert.equal(h.ran.length, 4, 'two steps for each kind, once')
  for (const s of h.ran) assert.match(s, /--ignore-scripts|--only-binary=:all:/)
  assert.match(h.ran[0]!, /--before=2001-09-06T/); assert.match(h.ran.at(-1)!, /--require-hashes/)
  const npm = a.ready!.find((x) => x.kind === 'npm')!
  assert.deepEqual([npm.top, npm.more, npm.scripts], [[{ name: 'built', version: '2.0.0' }], 1, ['built']])
  assert.equal(lstatSync(h.at('npm', npm.id, 'node_modules/built/index.js')).mode & 0o022, 0)
  assert.equal(h.p.look(3, w).whole, true); assert.equal(h.ran.length, 4)
  assert.deepEqual(h.p.list().sets.find((s) => s.kind === 'npm')!.by.map((x) => x.creature), [1, 2, 3])
})
test('two sets keep the same file once, and a name alone takes the version that is here', async () => {
  const h = home(), one = (await h.p.fetch(1, { npm: ['a@1.5.0'] })).ready![0]!, two = (await h.p.fetch(2, { npm: ['a', 'b'] })).ready![0]!
  assert.notEqual(one.id, two.id); assert.equal(two.top[0]!.version, '1.5.0')
  const ino = (id: string, f: string) => lstatSync(h.at('npm', id, `node_modules/${f}/index.js`)).ino
  assert.equal(ino(one.id, 'common'), ino(two.id, 'common')); assert.equal(ino(one.id, 'a'), ino(two.id, 'a'))
  const before = h.p.list().bytes
  h.p.remove(one.id); assert.equal(h.p.list().bytes, before, 'all of it is in the other one too'); assert.ok(existsSync(h.at('npm', two.id, 'node_modules/a/index.js')))
  h.p.remove(two.id); assert.equal(h.p.list().sets.length, 0); assert.equal(h.p.list().bytes, 0)
})
test('a home that moved to another processor gets the same versions again, built for that one', async () => {
  const h = home(); await h.p.fetch(1, { npm: ['a'], python: ['numpy'] })
  rmSync(join(h.root, 'packages'), { recursive: true })
  const m = home({ dir: h.root, on: 'arm' }); assert.equal(m.p.look(1, { python: ['numpy'] }).whole, false); assert.equal(m.p.list().sets.length, 0)
  const r = await m.p.fetch(1, { npm: ['a'], python: ['numpy'] })
  assert.deepEqual(r.ready!.map((x) => x.top[0]!.version).sort(), ['2.0.0', '3.0'])
  assert.ok(!m.ran.some((s) => s.includes('--package-lock-only')), 'npm goes by the list from before'); assert.ok(m.ran.some((s) => s.includes("'numpy==3.0'")))
  assert.equal(m.p.list().sets.length, 2)
})
test('a link that leads out, or a failure, leaves nothing behind, and says why', async () => {
  const h = home(); h.npm.resolved = 'https://evil.example/'
  await assert.rejects(h.p.fetch(1, { npm: ['a'] }), /another place than npm/); assert.equal(h.ran.length, 1, 'nothing was fetched')
  assert.throws(() => h.p.look(1, { npm: ['a'] }), /another place/); assert.equal(h.p.look(1, { npm: ['a'] }).whole, false, 'said once')
  h.npm.resolved = 'https://registry.npmjs.org/'; h.npm.fail = 'npm error 404 Not Found - GET https://registry.npmjs.org/nothere'
  await assert.rejects(h.p.fetch(1, { npm: ['nothere'] }), /no such package or version: nothere/)
  assert.equal(h.p.list().sets.length, 0)
  const none = makePackages({ dir: join(h.root, 'd2'), at: join(h.root, 'p2'), now: () => 1, on: 'x', life: () => 1, fetch: null })
  await assert.rejects(none.fetch(1, { npm: ['a'] }), /can’t fetch packages/)
})
test('what nobody uses any more goes after a month', async () => {
  const h = home(); await h.p.fetch(1, { npm: ['a'] }); await h.p.fetch(2, { npm: ['a'] })
  h.lives.set(1, 2); h.p.tidy(); assert.equal(h.p.list().sets[0]!.free, undefined)
  h.lives.delete(2); h.p.tidy(); assert.equal(h.p.list().sets[0]!.free, h.t.now)
  h.t.now += 29 * DAY; h.p.tidy(); assert.equal(h.p.list().sets.length, 1)
  h.t.now += 2 * DAY; h.p.tidy(); assert.equal(h.p.list().sets.length, 0)
})
test('real npm and PyPI, when asked for', { skip: !process.env.PACKS }, async () => {
  trueVoices()
  const root = mkdtempSync(join(tmpdir(), 'packs-')), sh = (dir: string, s: string) => new Promise<void>((ok, no) => execFile('sh', ['-c', s.replaceAll('/out', dir).replace('export HOME=/tmp', 'true')], (e) => (e ? no(e) : ok())))
  const p = makePackages({ dir: join(root, 'data'), at: join(root, 'packages'), now: Date.now, on: `linux-${process.arch}`, life: () => 1, fetch: sh })
  const r = await p.fetch(1, { npm: ['sharp', 'esbuild@0.24.0'], python: ['numpy', 'requests'] })
  console.log(JSON.stringify(r)); console.log(JSON.stringify(p.list()))
  const at = (k: string) => join(root, 'packages', k, r.ready!.find((x) => x.kind === k)!.id)
  const say = (cmd: string, args: string[], env = {}) => new Promise<string>((ok, no) => execFile(cmd, args, { env: { ...process.env, ...env } }, (e, o) => (e ? no(e) : ok(o))))
  assert.match(await say('node', ['-e', `const s=require('${at('npm')}/node_modules/sharp');console.log(s.versions.sharp)`]), /^0\./)
  assert.match(await say('python3', ['-c', 'import numpy, requests; print(numpy.arange(3).sum())'], { PYTHONPATH: join(at('python'), 'site') }), /^3/)
  const v = (await p.fetch(1, { voice: ['joe'] })).ready![0]!, out = join(root, 'said.wav'), said = await speak(join(root, 'packages', 'voice', v.id), { text: 'In 2026 it works.', out })
  console.log(JSON.stringify(v), JSON.stringify(said)); assert.ok(said.exact && said.seconds > 1); assert.deepEqual(said.words.map((w) => w.text), ['In', '2026', 'it', 'works.'])
  await assert.rejects(p.fetch(1, { npm: ['this-is-no-package-of-anybody-1234'] }), /no such package/)
  await assert.rejects(p.fetch(1, { python: ['numpy==99.1'] }), /no finished package/)
})
