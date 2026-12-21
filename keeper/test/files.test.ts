import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as realFs from 'node:fs'
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
import { createServer } from 'node:net'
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
  evs.map((e) => e.payload as { root: string; changes: { path: string; change: string; entry: Record<string, unknown> | null }[]; more: number; capped: string[]; blind: string[] })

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
  assert.deepEqual(capped, [])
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
  put(home, 'seed'); mkdirSync(join(home, 'burst'))
  const s = new FileSensor(state, [root], report)
  s.sample()
  for (let i = 0; i < 5000; i++) writeFileSync(join(home, 'burst', `f${String(i).padStart(4, '0')}`), '')
  const evs = s.sample()
  assert.equal(evs.length, 1)
  const p = files(evs)[0]
  assert.equal(p.changes.length, 200)
  assert.equal(p.more, 4801) // 5000 added plus the changed `burst` directory itself, less the 200 shown
})

test('diffTrees orders removed, added, changed, each by path', () => {
  const e = (size: number) => ({ type: 'f' as const, size, mtimeMs: 1, ctimeMs: 1, mode: 0o644, uid: 1, gid: 1 })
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
  assert.deepEqual(small.capped, ['.'])
  assert.equal(small.entries.size, 50)
  assert.deepEqual(scanTree(root, { maxDepth: 12 }).capped, [])

  new FileSensor(state, [root], report).sample() // stores all 100
  rmSync(join(home, 'f010')); rmSync(join(home, 'f090'))
  const capped = new FileSensor(state, [root], report, { maxEntries: 50 })
  const p = files(capped.sample())[0]
  assert.deepEqual(p.capped, ['.'])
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
  const fs = { ...realFs, opendirSync: ((p: string, ...rest: unknown[]) => {
    if (p === join(home, 'locked')) throw Object.assign(new Error('EACCES'), { code: 'EACCES' })
    return (realFs.opendirSync as (...a: unknown[]) => unknown)(p, ...rest)
  }) as typeof realFs.opendirSync }
  const s = new FileSensor(state, [root], report, { fs })
  put(home, 'open/d')
  const p = files(s.sample())[0]
  assert.deepEqual(p.changes.map((c) => [c.change, c.path]), [['added', 'open/d'], ['changed', 'open']])
  assert.deepEqual(p.blind, ['locked'])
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
    lstatSync: realFs.lstatSync, opendirSync: realFs.opendirSync, readlinkSync: realFs.readlinkSync,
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

const growth = (home: string, dir: string, n: number) => { for (let i = 0; i < n; i++) put(home, `${dir}/j${String(i).padStart(3, '0')}`) }

test('junk in an early directory cannot hide a deletion in a late one', () => {
  const { home, state, root, report } = setup()
  put(home, 'a/x'); put(home, 'z/f1'); put(home, 'z/f2')
  new FileSensor(state, [root], report).sample()
  growth(home, 'a', 100)
  rmSync(join(home, 'z/f1'))
  const p = files(new FileSensor(state, [root], report, { maxEntries: 50 }).sample())[0]
  assert.ok(p.changes.some((c) => c.change === 'removed' && c.path === 'z/f1'))
  assert.deepEqual(p.capped, ['a'])
})

test('entering and leaving the capped state is an event even when nothing else changed', () => {
  const { home, state, root, report } = setup()
  growth(home, 'a', 100); put(home, 'z/f1')
  new FileSensor(state, [root], report).sample()
  const small = new FileSensor(state, [root], report, { maxEntries: 50 })
  const into = files(small.sample())
  assert.equal(into.length, 1)
  assert.deepEqual(into[0].changes, [])
  assert.deepEqual(into[0].capped, ['a'])
  assert.deepEqual(small.sample(), [])
  const out = files(new FileSensor(state, [root], report).sample())
  assert.equal(out.length, 1)
  assert.deepEqual(out[0].capped, [])
})

test('shallow levels get a share of the budget even when the first directory is huge', () => {
  const { home } = setup()
  growth(home, 'a', 100); put(home, 'b/x'); put(home, 'c/y')
  const r = scanTree({ name: 'home', path: home, skip: [] }, { maxEntries: 30 })
  assert.ok(r.entries.has('b/x') && r.entries.has('c/y'))
  assert.ok(r.entries.size <= 30)
  assert.deepEqual(r.capped, ['a'])
})

test('a directory with too many names is recorded as overfull and not entered', () => {
  const { home } = setup()
  growth(home, 'big', 10); put(home, 'ok/f')
  const r = scanTree({ name: 'home', path: home, skip: [] }, { maxNames: 5 })
  assert.equal(r.entries.get('big')!.overfull, 5)
  assert.ok(![...r.entries.keys()].some((k) => k.startsWith('big/')))
  assert.ok(r.entries.has('ok/f'))
  assert.deepEqual(r.blind, ['big'])
})

test('a directory is never read past the name limit', () => {
  const { home } = setup()
  growth(home, 'big', 50)
  let reads = 0
  const fs = { lstatSync: realFs.lstatSync, readlinkSync: realFs.readlinkSync, opendirSync: ((p: string) => {
    const d = realFs.opendirSync(p)
    return { readSync: () => { reads++; return d.readSync() }, closeSync: () => d.closeSync() }
  }) as unknown as typeof realFs.opendirSync }
  scanTree({ name: 'home', path: home, skip: [] }, { maxNames: 5, fs })
  assert.ok(reads <= 6 + 6 + 2, `reads ${reads}`) // root (2 names) + big (6 reads) + ok
})

test('exclusions are scoped: home top level, engine/node_modules, nothing in etc', () => {
  const { dir, home } = setup()
  put(home, 'node_modules/a/b'); put(home, 'proj/node_modules/c'); put(home, 'proj/.cache/d'); put(home, '.cache/e')
  const h = [...scanTree({ name: 'home', path: home, skip: [] }).entries.keys()]
  assert.ok(!h.includes('node_modules/a') && !h.includes('.cache/e'))
  assert.ok(h.includes('proj/node_modules/c') && h.includes('proj/.cache/d'))
  const eng = join(dir, 'engine'); put(eng, 'node_modules/a/b'); put(eng, 'src/node_modules/c')
  const e = [...scanTree({ name: 'engine', path: eng, skip: [] }).entries.keys()]
  assert.ok(!e.includes('node_modules/a') && e.includes('src/node_modules/c'))
  const etc = join(dir, 'etc'); put(etc, 'node_modules/a'); put(etc, '.cache/b')
  const t = [...scanTree({ name: 'etc', path: etc, skip: [] }).entries.keys()]
  assert.ok(t.includes('node_modules/a') && t.includes('.cache/b'))
})

test('an excluded directory carries a bounded summary, and a change in it is a change', () => {
  const { home, state, root, report } = setup()
  put(home, 'node_modules/a'); put(home, 'node_modules/b')
  const s = new FileSensor(state, [root], report)
  s.sample()
  const before = scanTree(root).entries.get('node_modules')!
  assert.equal((before.summary as { count: number }).count, 2)
  put(home, 'node_modules/c')
  const p = files(s.sample())[0]
  assert.deepEqual(p.changes.map((c) => [c.change, c.path]), [['changed', 'node_modules']])
  assert.equal((p.changes[0].entry!.summary as { count: number }).count, 3)
  assert.deepEqual(p.blind, ['node_modules'])
})

test('a change of the blind set alone is an event', () => {
  const { home, state, root, report } = setup()
  put(home, 'locked/a'); put(home, 'open/b')
  let deny = false
  const fs = { ...realFs, opendirSync: ((p: string, ...r: unknown[]) => {
    if (deny && p === join(home, 'locked')) throw Object.assign(new Error('EACCES'), { code: 'EACCES' })
    return (realFs.opendirSync as (...a: unknown[]) => unknown)(p, ...r)
  }) as typeof realFs.opendirSync }
  const s = new FileSensor(state, [root], report, { fs })
  s.sample()
  deny = true
  const a = files(s.sample())
  assert.equal(a.length, 1); assert.deepEqual(a[0].changes, []); assert.deepEqual(a[0].blind, ['locked'])
  deny = false
  const b = files(s.sample())
  assert.equal(b.length, 1); assert.deepEqual(b[0].blind, [])
})

test('reports are capped at 10 per scan and blind at 50', () => {
  const { home, state, root, report, reports } = setup()
  for (let i = 0; i < 60; i++) put(home, `d${String(i).padStart(2, '0')}/f`)
  const fs = { ...realFs, opendirSync: ((p: string, ...r: unknown[]) => {
    if (/d\d\d$/.test(p)) throw Object.assign(new Error('EACCES'), { code: 'EACCES' })
    return (realFs.opendirSync as (...a: unknown[]) => unknown)(p, ...r)
  }) as typeof realFs.opendirSync }
  new FileSensor(state, [root], report, { fs }).sample()
  assert.equal(reports.length, 10)
  assert.equal(scanTree(root, { fs }).blind.length, 60) // the scan lists all; the sensor trims
})

test('fifos, sockets and devices keep their type and are never opened', async () => {
  const { home } = setup()
  execFileSync('mkfifo', [join(home, 'fifo')])
  const srv = createServer(); await new Promise<void>((r) => srv.listen(join(home, 'sock'), r))
  const fake = { ...realFs.lstatSync(home), isDirectory: () => false, isSymbolicLink: () => false, isFile: () => false, isFIFO: () => false,
    isSocket: () => false, isBlockDevice: () => false, isCharacterDevice: () => true }
  const lstatSync = ((p: string, ...r: unknown[]) => p.endsWith('dev') ? fake : (realFs.lstatSync as (...a: unknown[]) => unknown)(p, ...r)) as typeof realFs.lstatSync
  put(home, 'dev')
  try {
    const { entries } = scanTree({ name: 'home', path: home, skip: [] }, { fs: { lstatSync, opendirSync: realFs.opendirSync, readlinkSync: realFs.readlinkSync } })
    assert.equal(entries.get('fifo')!.type, 'p')
    assert.equal(entries.get('sock')!.type, 's')
    assert.equal(entries.get('dev')!.type, 'c')
    assert.equal(typeof entries.get('fifo')!.ctimeMs, 'number')
    assert.equal(typeof entries.get('fifo')!.gid, 'number')
  } finally { srv.close() }
})

test('a root with more names than the limit keeps its state and says it is blind', () => {
  const { home, state, root, report } = setup()
  put(home, 'a'); put(home, 'b')
  new FileSensor(state, [root], report).sample()
  const p = files(new FileSensor(state, [root], report, { maxNames: 1 }).sample())
  assert.equal(p.length, 1)
  assert.deepEqual(p[0].changes, [])
  assert.deepEqual(p[0].blind, ['.'])
  assert.ok(state.get('files:home').has('a') && state.get('files:home').has('b'))
})

const gitTree = (home: string, top: string, dirs: number, files: number) => {
  for (let d = 0; d < dirs; d++) for (let f = 0; f < files; f++) put(home, `${top}/d${String(d).padStart(3, '0')}/.git/o${f}`)
}
const countingFs = (counter: { n: number }) => ({
  lstatSync: ((p: string, ...r: unknown[]) => {
    if (/\/\.git\/o\d+$/.test(p)) counter.n++
    return (realFs.lstatSync as (...a: unknown[]) => unknown)(p, ...r)
  }) as typeof realFs.lstatSync,
  opendirSync: realFs.opendirSync, readlinkSync: realFs.readlinkSync,
})

test('summary lstats are bounded per scan, and the payload says when the budget ran out', () => {
  const { home, state, root, report } = setup()
  gitTree(home, 'a', 10, 20)
  const c = { n: 0 }
  const s = new FileSensor(state, [root], report, { fs: countingFs(c), summaryBudget: 100 })
  s.sample()
  assert.ok(c.n > 0 && c.n <= 100, `summary lstats ${c.n}`)
  const rows = [...state.get('files:home')].filter(([k]) => k.endsWith('/.git')).map(([, v]) => JSON.parse(v) as { summary: { count: number; maxMtimeMs: number } })
  assert.ok(rows.every((r) => r.summary.count === 20))
  assert.ok(rows.some((r) => r.summary.maxMtimeMs === -1) && rows.some((r) => r.summary.maxMtimeMs > 0))
  put(home, 'new')
  const p = files(s.sample())[0] as { summaryBudgetSpent?: boolean }
  assert.equal(p.summaryBudgetSpent, true)
})

test('a cut subtree that is rescanned does not get its summary budget twice', () => {
  const { home } = setup()
  gitTree(home, 'a', 30, 60); put(home, 'b/x')
  const c = { n: 0 }
  const r = scanTree({ name: 'home', path: home, skip: [] }, { maxEntries: 40, summaryBudget: 300, fs: countingFs(c) })
  assert.deepEqual(r.capped, ['a'])
  assert.ok(c.n <= 300, `summary lstats ${c.n}`)
  assert.equal(r.summaryBudgetSpent, true)
})

test('a directory that becomes overfull keeps its recorded children', () => {
  const { home, state, root, report } = setup()
  put(home, 'big/a'); put(home, 'big/b'); put(home, 'big/c')
  new FileSensor(state, [root], report).sample()
  for (const n of ['d', 'e', 'f', 'g']) put(home, `big/${n}`)
  const p = files(new FileSensor(state, [root], report, { maxNames: 5 }).sample())[0]
  assert.ok(!p.changes.some((c) => c.change === 'removed'))
  assert.ok(p.changes.some((c) => c.path === 'big' && c.change === 'changed'))
  assert.ok(state.get('files:home').has('big/a'))
})
