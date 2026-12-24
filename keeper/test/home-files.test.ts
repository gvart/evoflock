import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, symlinkSync, writeFileSync, truncateSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { checkProject, checkRel, contentType, excludedName, homeAs, isText, MAX_FILE, projectOf, type ProjectInfo } from '../src/home-files.ts'
import { handle, type HelperEnv } from '../src/helper.ts'

function home() {
  const root = mkdtempSync(join(tmpdir(), 'hf-'))
  const h = join(root, 'creature')
  const outside = join(root, 'secret')
  mkdirSync(outside); writeFileSync(join(outside, 'x.txt'), 'outside')
  const f = (p: string, data: string | Buffer = 'x') => { mkdirSync(join(h, p, '..'), { recursive: true }); writeFileSync(join(h, p), data) }
  f('home/poems/README.md', 'intro\n\n# Night Poems\n\ntext')
  f('home/poems/one.txt', 'one')
  f('home/poems/sub/two.md', 'two')
  f('home/poems/.hidden/x', 'h'); f('home/poems/.env', 'A=1'); f('home/poems/prod.env', 'A=1')
  f('home/poems/venv/lib.py'); f('home/poems/venv2/lib.py'); f('home/poems/node_modules/a.js')
  f('home/poems/accounts.json', '[]'); f('home/poems/api_token.txt'); f('home/poems/MyKey.pem'); f('home/poems/passwords.txt')
  f('home/poems/.ssh/id'); f('home/poems/.config/gh/hosts.yml')
  f('home/plain/a.txt')
  f('face/index.html', '<script>alert(1)</script>')
  f('accounts.json', '[]')
  symlinkSync(outside, join(h, 'home/poems/out'))
  symlinkSync(join(outside, 'x.txt'), join(h, 'home/poems/link.txt'))
  symlinkSync(outside, join(h, 'home/escape'))
  return { h, outside }
}

test('names that are never shown: hidden, venvs, packages, secrets', () => {
  for (const n of ['.ssh', '.config', '.env', 'prod.env', 'venv', 'venv3.11', 'VENV', 'node_modules', 'accounts.json', 'api_token.txt', 'my-key.pem', 'Keyboard.py', 'password', 'PASSWORDS.md']) assert.ok(excludedName(n), n)
  for (const n of ['poems', 'README.md', 'env.md', 'notes.txt', 'venue']) assert.equal(excludedName(n), false, n)
})

test('a project id and a path can only go down, through nothing hidden', () => {
  assert.equal(checkProject('home/poems'), 'home/poems')
  assert.equal(checkProject('face'), 'face')
  for (const bad of ['home', 'engine', 'home/..', '..', '../etc', '/etc', 'home/poems/sub', 'home/.ssh', '.config', 'home/a\0b', '', 'home/', 'a\\b', 'home/api_token', null, 3]) {
    assert.throws(() => checkProject(bad), /no such project|must be/, String(bad))
  }
  assert.deepEqual(checkRel('sub/two.md'), ['sub', 'two.md'])
  for (const bad of ['', '/etc/passwd', '../x', 'sub/../../x', 'a//b', './a', 'a/./b', 'a\0b', 'a\\..\\b', 'x'.repeat(5000)]) assert.throws(() => checkRel(bad), /bad path/, bad)
  for (const bad of ['.env', 'sub/.git/config', 'venv/x', 'accounts.json', 'my_token', 'node_modules/a']) assert.throws(() => checkRel(bad), /no such file/, bad)
  assert.equal(projectOf('/home/creature/home/poems/a.md', '/home/creature'), 'home/poems')
  assert.equal(projectOf('poems/a.md', '/home/creature'), 'home/poems')
  assert.equal(projectOf('/home/creature/face/index.html', '/home/creature'), 'face')
  for (const p of ['/home/creature/home/a.md', '/home/creature/a.md', '/home/creature/.ssh/id', '/home/creature/engine/src/x.ts', '/etc/x/y', '/home/creatureX/a/b', '/home/creature/home/.cache/x', '/home/creature/home/venv/x']) {
    assert.equal(projectOf(p, '/home/creature'), null, p)
  }
})

test('the tree shows a project without hidden names, secrets or links; info gives the title from its README and a count', () => {
  const { h } = home()
  const tree = homeAs(null, { op: 'tree', home: h, project: 'home/poems' }) as any[]
  assert.deepEqual(tree.map((e) => `${e.type} ${e.path}`), ['f README.md', 'f one.txt', 'd sub', 'f sub/two.md'])
  assert.equal(homeAs(null, { op: 'tree', home: h, project: 'home/escape' }), null, 'a linked folder is not walked')
  assert.equal(homeAs(null, { op: 'tree', home: h, project: 'home/none' }), null)
  const info = homeAs(null, { op: 'info', home: h, projects: ['home/poems', 'home/plain', 'home/gone', 'home/escape'] }) as ProjectInfo[]
  assert.ok(info[0]!.from! <= info[0]!.to! && info[0]!.to! > 0)
  assert.deepEqual(info.map(({ from: _f, to: _t, ...x }) => x), [
    { id: 'home/poems', exists: true, title: 'Night Poems', files: 3, about: 'intro' },
    { id: 'home/plain', exists: true, title: null, files: 1, about: null },
    { id: 'home/gone', exists: false, title: null, files: 0 },
    { id: 'home/escape', exists: false, title: null, files: 0 },
  ])
})

test('a file is read only from inside, never through a link, never hidden, and not over 20 MB', () => {
  const { h } = home()
  const read = (project: string, parts: string[]) => homeAs(null, { op: 'read', home: h, project, parts, max: MAX_FILE })
  assert.equal((read('home/poems', ['sub', 'two.md']) as Buffer).toString(), 'two')
  assert.equal(read('home/poems', ['link.txt']), null)
  assert.equal(read('home/poems', ['out', 'x.txt']), null)
  assert.equal(read('home/escape', ['x.txt']), null)
  assert.equal(read('home/poems', ['.env']), null)
  assert.equal(read('home/poems', ['sub']), null, 'a folder is not a file')
  assert.equal(read('home/poems', ['..', '..', '..', 'secret', 'x.txt']), null)
  assert.throws(() => homeAs(null, { op: 'read', home: h, project: '../secret', parts: ['x.txt'], max: MAX_FILE }))
  writeFileSync(join(h, 'home/poems/big.bin'), '')
  truncateSync(join(h, 'home/poems/big.bin'), MAX_FILE + 1)
  assert.deepEqual(read('home/poems', ['big.bin']), { tooBig: true, size: MAX_FILE + 1 })
})

test('the helper reads as the creature and refuses anything out of bounds before it starts', async () => {
  const { h } = home()
  const env = { dataDir: h, backupDir: h, creatureHome: h, clock: () => 0, service() {}, isEnabled: () => false, owner: { uid: process.getuid!(), gid: process.getgid!() } } as HelperEnv
  const r = await handle({ do: 'home-file', project: 'home/poems', path: 'one.txt' }, env)
  assert.deepEqual([r.ok, Buffer.from(r.data!, 'base64').toString(), r.size], [true, 'one', 3])
  assert.deepEqual(await handle({ do: 'home-file', project: 'home/poems', path: 'link.txt' }, env), { ok: true, missing: true })
  for (const bad of [{ project: 'home/poems', path: '../plain/a.txt' }, { project: 'home/poems', path: '/etc/passwd' }, { project: '../x', path: 'a' }, { project: 'home/poems', path: '.env' }, { project: 'home/poems', path: 'x', extra: 1 }]) {
    const x = await handle({ do: 'home-file', ...bad }, env)
    assert.equal(x.ok, false, JSON.stringify(bad))
  }
  assert.deepEqual((await handle({ do: 'home-tree', project: 'home/poems' }, env)).entries!.length, 4)
  assert.equal((await handle({ do: 'home-projects', projects: ['home/poems', '/etc'] }, env)).ok, false)
  assert.equal((await handle({ do: 'home-projects', projects: ['home/poems'] }, env)).projects![0]!.title, 'Night Poems')
})

test('files are served as something that cannot run on the page', () => {
  for (const n of ['a.html', 'a.svg', 'a.js', 'a.htm', 'x']) assert.deepEqual(contentType(n), { type: 'application/octet-stream', inline: false }, n)
  assert.deepEqual(contentType('a.PNG'), { type: 'image/png', inline: true })
  assert.deepEqual(contentType('a.mp3'), { type: 'audio/mpeg', inline: true })
  assert.equal(isText(Buffer.from('héllo')), true)
  assert.equal(isText(Buffer.from([0, 1, 2])), false)
  assert.equal(isText(Buffer.from([0xff, 0xfe])), false)
})

test('one unreadable entry does not hide the rest', () => {
  const { h } = home()
  const { chmodSync } = require('node:fs') as typeof import('node:fs')
  mkdirSync(join(h, 'home/poems/locked'))
  writeFileSync(join(h, 'home/poems/locked/in.txt'), 'x')
  chmodSync(join(h, 'home/poems/locked'), 0o600) // names can be read, but nothing in it looked at
  try {
    const tree = homeAs(null, { op: 'tree', home: h, project: 'home/poems' }) as any[]
    assert.ok(tree.some((e) => e.path === 'one.txt'), 'the rest is shown')
    const info = homeAs(null, { op: 'info', home: h, projects: ['home/poems'] }) as any[]
    assert.equal(info[0].exists, true)
  } finally { chmodSync(join(h, 'home/poems/locked'), 0o755) }
})
