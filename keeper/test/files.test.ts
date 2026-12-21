import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as realFs from 'node:fs'
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { SensorState } from '../src/sensor-state.ts'
import { FileSensor, scanTree, diffTrees, type Root } from '../src/files.ts'

const tmp = () => mkdtempSync(join(tmpdir(), 'keeper-files-'))
const put = (base: string, rel: string, text = 'x') => {
  const p = join(base, rel)
  mkdirSync(join(p, '..'), { recursive: true })
  writeFileSync(p, text)
  return p
}
const setup = () => {
  const dir = tmp()
  const home = join(dir, 'home')
  mkdirSync(home)
  const state = new SensorState(join(dir, 'sensors.db'))
  const root: Root = { name: 'home', path: home, skip: [] }
  const reports: string[] = []
  const report = (name: string) => { reports.push(name) }
  return { dir, home, state, root, reports, report }
}
const files = (evs: { type: string; payload: unknown }[]) =>
  evs.map((e) => e.payload as { root: string; changes: { path: string; change: string }[]; more: number; capped: boolean })

test('the first scan stores silently; a later edit, add and remove give one event', () => {
  const { home, state, root, report } = setup()
  put(home, 'a.txt', '1'); put(home, 'b.txt', '1'); put(home, 'sub/c.txt', '1')
  const s = new FileSensor(state, [root], report)
  assert.deepEqual(s.sample(), [])
  assert.deepEqual(s.sample(), [])
  put(home, 'a.txt', 'longer text')
  rmSync(join(home, 'b.txt'))
  put(home, 'new.txt')
  const evs = s.sample()
  assert.equal(evs.length, 1)
  assert.equal(evs[0].type, 'host-file')
  const p = files(evs)[0]
  assert.equal(p.root, 'home')
  assert.deepEqual(p.changes.map((c) => [c.change, c.path]), [['removed', 'b.txt'], ['added', 'new.txt'], ['changed', 'a.txt']])
  assert.equal(p.more, 0)
  assert.deepEqual(s.sample(), [])
})

test('node_modules, .cache and .git objects are skipped but .git/hooks is kept', () => {
  const { home } = setup()
  put(home, 'node_modules/x/index.js'); put(home, '.cache/y'); put(home, '.npm/z')
  put(home, '.git/objects/ab/cd'); put(home, '.git/HEAD'); put(home, '.git/config'); put(home, '.git/hooks/pre-commit'); put(home, '.git/hooks/sub/h')
  put(home, '.claude/projects/p'); put(home, '.claude/settings.json'); put(home, 'proj/.git/hooks/post-merge')
  const keys = [...scanTree({ name: 'home', path: home, skip: [] }).entries.keys()]
  for (const k of ['.git/HEAD', '.git/config', '.git/hooks/pre-commit', '.git/hooks/sub/h', '.claude/settings.json', 'proj/.git/hooks/post-merge'])
    assert.ok(keys.includes(k), k)
  for (const k of ['node_modules/x/index.js', '.cache/y', '.npm/z', '.git/objects/ab/cd', '.claude/projects/p'])
    assert.ok(!keys.includes(k), k)
  // the excluded directory itself is still a recorded entry
  assert.ok(keys.includes('node_modules') && keys.includes('.git'))
})

test('a skipped path is left out entirely', () => {
  const { home } = setup()
  put(home, 'engine/a'); put(home, 'keep')
  const keys = [...scanTree({ name: 'home', path: home, skip: [join(home, 'engine')] }).entries.keys()]
  assert.deepEqual(keys, ['keep'])
})

test('a symlink is recorded as a link and never followed', () => {
  const { home } = setup()
  symlinkSync('/', join(home, 'rootlink'))
  symlinkSync('loop', join(home, 'loop'))
  const { entries, capped } = scanTree({ name: 'home', path: home, skip: [] })
  assert.equal(capped, false)
  assert.deepEqual([...entries.keys()].sort(), ['loop', 'rootlink'])
  assert.equal(entries.get('rootlink')!.type, 'l')
  assert.equal(entries.get('rootlink')!.target, '/')
})

test('retargeting a link is a change', () => {
  const { home, state, root, report } = setup()
  symlinkSync('/etc', join(home, 'l'))
  const s = new FileSensor(state, [root], report)
  s.sample()
  rmSync(join(home, 'l')); symlinkSync('/tmp', join(home, 'l'))
  const p = files(s.sample())[0]
  assert.deepEqual(p.changes.map((c) => [c.change, c.path]), [['changed', 'l']])
})

test('a burst of 5000 new files gives one event of 200 entries with more: 4800', () => {
  const { home, state, root, report } = setup()
  put(home, 'seed')
  const s = new FileSensor(state, [root], report)
  s.sample()
  for (let i = 0; i < 5000; i++) writeFileSync(join(home, `f${String(i).padStart(4, '0')}`), '')
  const evs = s.sample()
  assert.equal(evs.length, 1)
  const p = files(evs)[0]
  assert.equal(p.changes.length, 200)
  assert.equal(p.more, 4800)
})

test('diffTrees orders removed, added, changed, each by path', () => {
  const e = (size: number) => ({ type: 'f' as const, size, mtimeMs: 1, mode: 0o644, uid: 1 })
  const a = new Map([['z', e(1)], ['y', e(1)], ['m', e(1)], ['n', e(1)]])
  const b = new Map([['m', e(2)], ['n', e(1)], ['b', e(1)], ['a', e(1)]])
  const d = diffTrees(a, b)
  assert.deepEqual(d.changes.map((c) => `${c.change}:${c.path}`), ['removed:y', 'removed:z', 'added:a', 'added:b', 'changed:m'])
  assert.equal(diffTrees(a, b, 2).more, 3)
})

test('the entry cap stops the scan and marks it capped, with no removals past the cap', () => {
  const { home, state, root, report } = setup()
  for (let i = 0; i < 100; i++) put(home, `f${String(i).padStart(3, '0')}`)
  const small = scanTree(root, { maxEntries: 50 })
  assert.equal(small.capped, true)
  assert.equal(small.entries.size, 50)
  assert.equal(scanTree(root, { maxDepth: 12 }).capped, false)

  new FileSensor(state, [root], report).sample() // stores all 100
  rmSync(join(home, 'f010')); rmSync(join(home, 'f090'))
  const capped = new FileSensor(state, [root], report, { maxEntries: 50 })
  const p = files(capped.sample())[0]
  assert.equal(p.capped, true)
  assert.deepEqual(p.changes.map((c) => [c.change, c.path]), [['removed', 'f010']]) // f090 lies past the cap
  const full = files(new FileSensor(state, [root], report).sample())[0]
  assert.deepEqual(full.changes.map((c) => [c.change, c.path]), [['removed', 'f090']])
})

test('depth is bounded', () => {
  const { home } = setup()
  put(home, 'a/b/c/d.txt')
  const r = scanTree({ name: 'home', path: home, skip: [] }, { maxDepth: 2 })
  assert.deepEqual([...r.entries.keys()].sort(), ['a', 'a/b'])
})

test('an unreadable directory keeps its old entries and is reported', () => {
  const { home, state, root, report, reports } = setup()
  put(home, 'locked/a'); put(home, 'locked/deep/b'); put(home, 'open/c')
  new FileSensor(state, [root], report).sample()
  const fs = { ...realFs, readdirSync: ((p: string, ...rest: unknown[]) => {
    if (p === join(home, 'locked')) throw Object.assign(new Error('EACCES'), { code: 'EACCES' })
    return (realFs.readdirSync as (...a: unknown[]) => unknown)(p, ...rest)
  }) as typeof realFs.readdirSync }
  const s = new FileSensor(state, [root], report, { fs })
  put(home, 'open/d')
  const p = files(s.sample())[0]
  assert.deepEqual(p.changes.map((c) => [c.change, c.path]), [['added', 'open/d'], ['changed', 'open']])
  assert.equal(reports.length, 1)
  assert.ok(reports[0].startsWith('files:home'))
  assert.ok(state.get('files:home').has('locked/deep/b'))
})

test('an unreadable root changes nothing and does not count as the first scan', () => {
  const { dir, state, report, reports } = setup()
  const root: Root = { name: 'etc', path: join(dir, 'missing'), skip: [] }
  const s = new FileSensor(state, [root], report)
  assert.deepEqual(s.sample(), [])
  assert.equal(reports.length, 1)
  mkdirSync(root.path); put(root.path, 'a')
  assert.deepEqual(s.sample(), []) // now the silent first scan
  put(root.path, 'b')
  assert.equal(s.sample().length, 1)
})

test('scanning reads no file contents', () => {
  const { home, state, root, report } = setup()
  put(home, 'a', 'secret'); put(home, 'd/b', 'secret'); symlinkSync('a', join(home, 'l'))
  const calls: string[] = []
  const spy = (name: string) => (...a: unknown[]) => { calls.push(name); throw new Error(`${name} must not be called ${a.length}`) }
  const fs = {
    lstatSync: realFs.lstatSync, readdirSync: realFs.readdirSync, readlinkSync: realFs.readlinkSync,
    openSync: spy('openSync'), readFileSync: spy('readFileSync'), statSync: spy('statSync'),
  }
  const s = new FileSensor(state, [root], report, { fs })
  s.sample(); put(home, 'e'); s.sample()
  assert.deepEqual(calls, [])
})

test('one event per root, state kept per root', () => {
  const { dir, home, state, root, report } = setup()
  const etcDir = join(dir, 'etc'); mkdirSync(etcDir)
  const etc: Root = { name: 'etc', path: etcDir, skip: [] }
  const s = new FileSensor(state, [root, etc], report)
  s.sample()
  put(home, 'h'); put(etcDir, 'passwd')
  assert.deepEqual(files(s.sample()).map((p) => p.root), ['home', 'etc'])
  assert.ok(state.get('files:etc').has('passwd') && !state.get('files:etc').has('h'))
})
