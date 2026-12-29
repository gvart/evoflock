import { test } from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, statSync, symlinkSync, truncateSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { request } from 'node:http'
import { tmpdir } from 'node:os'
import { DatabaseSync } from 'node:sqlite'
import { dirname, join } from 'node:path'
import { CANVAS_DIR, canvases, copyCanvas, drawnBy, drawScript, drawUnit, isPicture, MAX_COPIES, MAX_COPIES_BYTES, MAX_COPY_FILES, prune, readCanvas, readCopy, wakeEnded, type Version } from '../src/canvas.ts'
import { canvasPath, canvasType, LiveCanvases } from '../src/canvas-serve.ts'
import { checkRel, excludedName, homeOp, homeScript, MAX_TREE, quietCommand } from '../src/home-files.ts'
import { birth, checkDeath, startBirth } from '../src/lifecycle.ts'
import { readLives } from '../src/lives.ts'
import { EventLog } from '../src/log.ts'
import { Federation } from '../src/federation.ts'
import { Hosts } from '../src/pairing.ts'
import { agent } from './fixtures/agents.ts'
import { badBrain, holdOpen } from './fixtures/brain.ts'
import { lifeWorld, T } from './fixtures/life.ts'
import { createBrain, makeWorld, PASSWORD, T0 } from './fixtures/seed.ts'
import { containerWorld } from './fixtures/container.ts'
import { addCreature, pathsOf } from '../src/creatures.ts'
import { handle, type HelperEnv } from '../src/helper.ts'
import { localWeb } from '../src/local-web.ts'
import { hashPassword, startWeb } from '../src/web.ts'

const MIN = 60_000
const me = { uid: process.getuid!(), gid: process.getgid!() }
const LIFE = { lifeId: 1, name: 'Moss', bornAt: T, lifespanDays: null, diesAt: null, mode: 'with', diedAt: null, lastWords: null, archivePath: null }

function world() {
  const root = mkdtempSync(join(tmpdir(), 'cv-'))
  const home = join(root, 'creature'), keeperData = join(root, 'data')
  mkdirSync(home); mkdirSync(keeperData)
  writeFileSync(join(keeperData, 'lives.json'), JSON.stringify([LIFE]))
  const put = (p: string, data: string | Buffer = 'x') => { mkdirSync(dirname(join(home, 'canvas', p)), { recursive: true }); writeFileSync(join(home, 'canvas', p), data) }
  const c = { home, owner: me, keeperData }
  const dir = join(keeperData, CANVAS_DIR)
  let t = T
  return { root, c, dir, put, copy: () => copyCanvas(c, () => (t += 1000)), index: () => readCanvas(dir) }
}
const names = (dir: string) => (readdirSync(dir, { recursive: true, withFileTypes: true })).filter((e) => e.isFile()).map((e) => join(e.parentPath, e.name).slice(dir.length + 1)).sort()

test('a copy is made when the folder changed, and only then', async () => {
  const w = world()
  assert.equal(await w.copy(), null, 'no folder')
  mkdirSync(join(w.c.home, 'canvas'))
  assert.equal(await w.copy(), null, 'an empty one')
  assert.equal(existsSync(w.dir), false)
  w.put('notes.txt'); w.put('index.html', '<h1>hi</h1>'); w.put('a/b.js', 'let x')
  const v = (await w.copy())!
  assert.deepEqual(names(join(w.dir, v.id)), ['a/b.js', 'index.html', 'notes.txt'])
  assert.equal(readFileSync(join(w.dir, v.id, 'index.html'), 'utf8'), '<h1>hi</h1>')
  assert.equal(await w.copy(), null, 'nothing changed')
  w.put('index.html', '<h1>hello</h1>')
  const v2 = (await w.copy())!
  assert.deepEqual(w.index()!.versions.map((x) => x.id), [v.id, v2.id])
  assert.equal(statSync(w.dir).mode & 0o007, 0)
})

test('its page taken away: the copies stay, and it is known that there is none now', async () => {
  const w = world()
  w.put('index.html')
  await w.copy()
  rmSync(join(w.c.home, 'canvas'), { recursive: true })
  assert.equal(await w.copy(), null)
  assert.deepEqual([w.index()!.none, w.index()!.versions.length], [true, 1])
  w.put('index.html', 'back')
  await w.copy()
  assert.deepEqual([w.index()!.none, w.index()!.versions.length], [undefined, 2])
})

test('no link is followed, and secrets, hidden names and what is too much stay out and are named', async () => {
  const w = world()
  writeFileSync(join(w.root, 'outside.txt'), 'outside')
  w.put('index.html'); w.put('.env', 'A=1'); w.put('api_token.txt'); w.put('big.bin'); w.put('z.txt')
  truncateSync(join(w.c.home, 'canvas', 'big.bin'), 21 * 1024 * 1024)
  symlinkSync(join(w.root, 'outside.txt'), join(w.c.home, 'canvas', 'link.txt'))
  symlinkSync(w.root, join(w.c.home, 'canvas', 'up'))
  const v = (await w.copy())!
  assert.deepEqual(names(join(w.dir, v.id)), ['index.html', 'z.txt'])
  assert.deepEqual(v.left, ['api_token.txt', 'link.txt', 'up', 'big.bin'])
})

test('at most 500 files, the page itself always among them', async () => {
  const w = world()
  for (let i = 0; i < 510; i++) w.put(`a${i}.txt`)
  w.put('index.html')
  const v = (await w.copy())!
  assert.equal(v.files, MAX_COPY_FILES)
  assert.ok(existsSync(join(w.dir, v.id, 'index.html')))
  assert.ok(v.left!.length > 0)
})

test('an answer from its own user is checked again: names that go up, sizes that do not fit', () => {
  const pack = (files: unknown[], data = '') => Buffer.from(JSON.stringify({ files, left: [] }) + '\n' + data)
  assert.equal(readCopy(pack([{ path: 'a/b', size: 2 }], 'hi')).files[0]!.data.toString(), 'hi')
  for (const bad of [pack([{ path: '../x', size: 1 }], 'x'), pack([{ path: '/etc/x', size: 1 }], 'x'), pack([{ path: '.ssh/x', size: 1 }], 'x'), pack([{ path: 'a', size: 5 }], 'x'), pack([{ path: 'a', size: -1 }]), pack([{ path: 'a', size: 0 }], 'more'), Buffer.from('no line'), pack(Array(501).fill({ path: 'a', size: 0 }))]) assert.throws(() => readCopy(bad))
})

test('200 copies and 200 MB: the oldest go first, the newest always stays', () => {
  const v = (n: number, size: number): Version => ({ id: String(n), at: n, size, files: 1 })
  const many = prune({ sig: '', versions: Array.from({ length: MAX_COPIES + 3 }, (_, i) => v(i, 1)) })
  assert.deepEqual([many.kept.versions.length, many.gone.map((x) => x.id)], [MAX_COPIES, ['0', '1', '2']])
  const large = prune({ sig: '', versions: [v(1, 1), v(2, MAX_COPIES_BYTES), v(3, 1)] })
  assert.deepEqual(large.kept.versions.map((x) => x.id), ['3'])
  assert.deepEqual(prune({ sig: '', versions: [v(1, MAX_COPIES_BYTES * 2)] }).gone, [])
})

test('a page that cannot be shown is not "nothing": a link, too large, or files without a page', async () => {
  const link = world(), top = world(), large = world(), other = world(), mine = world()
  writeFileSync(join(link.root, 'p.html'), 'x'); link.put('a.css'); symlinkSync(join(link.root, 'p.html'), join(link.c.home, 'canvas', 'index.html'))
  mkdirSync(join(top.root, 'other')); writeFileSync(join(top.root, 'other', 'index.html'), 'x'); symlinkSync(join(top.root, 'other'), join(top.c.home, 'canvas'))
  large.put('index.html'); truncateSync(join(large.c.home, 'canvas', 'index.html'), 21 * 1024 * 1024)
  other.put('notes.txt')
  for (const w of [link, top, large, other]) {
    assert.equal(await w.copy(), null)
    assert.deepEqual([w.index()!.none, w.index()!.versions], [true, []])
  }
  other.put('index.html')
  assert.ok(await other.copy())
  assert.equal(other.index()!.none, undefined)
  mkdirSync(join(mine.c.home, 'canvas'))
  assert.equal(await mine.copy(), null)
  assert.equal(mine.index(), null, 'an empty folder is nothing')
})

test('one odd name does not stop the rest: a backslash, a very deep path, and thousands of files before the page', async () => {
  const w = world()
  w.put('index.html'); w.put('a\\b.png'); w.put('z.css')
  let deep = 'd'.repeat(200)
  for (let i = 0; i < 3; i++) deep += '/' + 'd'.repeat(200)
  w.put(`${deep}/x.txt`); w.put(`${'e/'.repeat(25)}x.txt`)
  const v = (await w.copy())!
  assert.deepEqual(names(join(w.dir, v.id)).filter((n) => !n.startsWith('d')), ['index.html', 'z.css'])
  assert.ok(v.left!.includes('a\\b.png') && v.left!.some((x) => x.startsWith('e/')), String(v.left))
  const many = world()
  for (let i = 0; i < 5100; i++) many.put(`a${i}.txt`, '')
  many.put('index.html')
  const m = (await many.copy())!
  assert.equal(m.files, MAX_COPY_FILES)
  assert.ok(existsSync(join(many.dir, m.id, 'index.html')))
})

test('thousands of long names full of control characters do not stop a copy', async () => {
  const w = world()
  w.put('index.html')
  const deep = join(w.c.home, 'canvas', ...'abc'.split('').map((x) => x + '\u0001'.repeat(199)))
  mkdirSync(deep, { recursive: true })
  for (let i = 0; i < 4800; i++) writeFileSync(join(deep, String(i).padStart(200, '\u0001')), '')
  assert.equal((await w.copy())?.files, MAX_COPY_FILES)
})

test('a folder with more names than anyone needs is not read to its end', () => {
  const read = { n: 0 }
  const plain = { isDirectory: () => true, isFile: () => false, isSymbolicLink: () => false, size: 0, mtimeMs: 0 }
  const fs = { lstatSync: () => plain, opendirSync: () => ({ readSync: () => (read.n++, { name: `.x${read.n}` }), closeSync() {} }) }
  assert.deepEqual(homeOp(fs as never, path, { op: 'tree', home: '/h', project: 'canvas' }), [])
  assert.ok(read.n <= 2 * MAX_TREE + 1, String(read.n))
})

test('of a canvas what a web page is made of always passes, anything else not when it may be a secret; folders as before', async () => {
  for (const n of ['monkey.png', 'keyframes.css', 'tokens.js', 'Keyboard.MP3', 'secret.svg', 'id_card.webp', 'key.woff2']) { assert.equal(excludedName(n, true), false, n); assert.deepEqual(checkRel(`a/${n}`, true), ['a', n]) }
  for (const n of ['api_token.txt', 'secret.txt', 'credentials.json', 'id_rsa', 'server.pem', 'accounts.json', 'key.json', '.env', '.a.css', 'prod.env']) { assert.equal(excludedName(n, true), true, n); assert.throws(() => checkRel(n, true)) }
  assert.throws(() => checkRel('monkeys.png/a.css', true))
  assert.throws(() => checkRel('monkey.png'), 'a project has the old rule')
  const w = world()
  for (const n of ['index.html', 'monkey.png', 'secret.txt', 'secrets/a.css', 'keys/b.css']) w.put(n)
  const v = (await w.copy())!
  assert.deepEqual([names(join(w.dir, v.id)), v.left], [['index.html', 'monkey.png', 'secrets/a.css'], ['keys', 'secret.txt']])
})

test('the list of processes tells nothing: what is read and why goes in on stdin, and reading leaves the times as they were', () => {
  const [cmd, args] = quietCommand({ uid: 60002, gid: 60002 })
  assert.equal(cmd, 'unshare')
  assert.ok(args.includes('--reuid=60002') && args.includes('--regid=60002') && args.includes('--clear-groups'))
  assert.match(args.join(' '), /mount -o remount,bind,noatime/)
  assert.deepEqual(args.slice(-2), ['--max-old-space-size=256', '-'])
  assert.doesNotMatch([...args, ...drawUnit()].join(' '), /canvas|creature|keeper|observ|picture|page|home\//i)
  const script = homeScript({ op: 'copy', home: '/h', project: 'canvas', first: 'index.html', maxBytes: 1, maxFiles: 1 })
  assert.doesNotMatch(script, /owner|keeper|observ|monitor|watch|recorder|sensor|mirror|seen/i)
  assert.match(script, /O_NOATIME/)
})

test('the picture is made by a passing unit without a network or rights, slowly, with little room; the browser keeps its own walls', () => {
  const a = drawUnit()
  const props = a.filter((x) => x.startsWith('--property=')).map((x) => x.slice(11))
  for (const p of ['DynamicUser=yes', 'PrivateNetwork=yes', 'ProtectHome=yes', 'ProtectSystem=strict', 'NoNewPrivileges=yes', 'CapabilityBoundingSet=', 'MemorySwapMax=0', 'CPUQuota=50%', 'InaccessiblePaths=/tmp -/run/dbus']) assert.ok(props.includes(p), p)
  for (const p of ['RuntimeMaxSec=', 'MemoryMax=', 'TasksMax=']) assert.ok(props.some((x) => x.startsWith(p)), p)
  assert.match(props.find((x) => x.startsWith('TemporaryFileSystem='))!, /^TemporaryFileSystem=\/var:ro .*\/mnt:size=256M,mode=1777$/)
  assert.match(a.find((x) => x.startsWith('--unit='))!, /^--unit=run-u\d+$/)
  assert.deepEqual(a.slice(-2), ['/usr/bin/node', '-'])
  const script = drawScript({ files: {}, tmp: '/mnt', browser: '/usr/bin/chromium', ms: 1, width: 1280, height: 800, window: 1000 })
  assert.doesNotMatch(a.join(' ') + script, /RestrictNamespaces|no-sandbox|SystemCallFilter|MemoryDenyWriteExecute/)
})

const png = (w = 1280, h = 1000) => { const b = Buffer.alloc(40); Buffer.from('89504e470d0a1a0a', 'hex').copy(b); b.writeUInt32BE(w, 16); b.writeUInt32BE(h, 20); return b }

test('after a wake has ended: a copy, then its picture; none while it is awake; a picture that fails holds nothing up', async () => {
  const a = world(), b = world()
  const log = new EventLog(join(a.c.keeperData, 'events.db')), logB = new EventLog(join(b.c.keeperData, 'events.db'))
  const ev = (l: EventLog, type: string, wakeId: number) => l.append({ at: T, wakeId, source: 'creature', type, payload: {} })
  const drawn: string[] = []
  let running = 0
  const clock = { t: T }
  const tick = canvases({ all: () => [{ ...a.c, id: 1 }, { ...b.c, id: 2 }], now: () => clock.t, wait: () => 5 * MIN, draw: async (copy) => {
    assert.equal(++running, 1, 'one at a time')
    await new Promise((r) => setTimeout(r, 5)); running--
    drawn.push(copy)
    return drawn.length === 1 ? null : png()
  } })
  a.put('index.html'); b.put('index.html')
  await tick()
  assert.equal(a.index(), null, 'no wake yet')
  ev(log, 'wake-start', 1)
  assert.equal(wakeEnded(a.c.keeperData), null)
  await tick()
  assert.equal(a.index(), null, 'awake')
  ev(log, 'wake-end', 1); ev(logB, 'wake-end', 1)
  await tick()
  assert.equal(a.index(), null, 'not at once')
  // short sleeps do not start the wait again; one that runs out in a wake gives the copy when that wake has ended
  clock.t += 2 * MIN
  ev(log, 'wake-start', 2)
  await tick()
  ev(log, 'wake-end', 2)
  await tick()
  clock.t += 2 * MIN
  ev(log, 'wake-start', 3)
  await tick()
  clock.t += 2 * MIN
  await tick()
  assert.deepEqual([a.index(), b.index()!.versions.length], [null, 1], 'never during a wake')
  ev(log, 'wake-end', 3)
  await Promise.all([tick(), tick()])
  assert.ok(a.index(), 'the wait went on through two wakes')
  assert.deepEqual([a.index()!.versions[0]!.picture, b.index()!.versions[0]!.picture], [true, false])
  assert.ok(existsSync(join(a.dir, `${a.index()!.versions[0]!.id}.png`)))
  await tick()
  assert.equal(drawn.length, 2, 'no second try')
  // changed while asleep: not before the next wake has ended
  a.put('index.html', 'again')
  await tick()
  assert.equal(a.index()!.versions.length, 1)
  ev(log, 'wake-start', 4); ev(log, 'wake-end', 4)
  await tick()
  clock.t += 4 * MIN
  await tick()
  assert.equal(a.index()!.versions.length, 1, 'after a copy the next wake has a wait of its own')
  clock.t += 1 * MIN
  await tick()
  assert.equal(a.index()!.versions.length, 2)
})

test('without a browser there is a copy, no picture, and that is said', async () => {
  const w = world()
  new EventLog(join(w.c.keeperData, 'events.db')).append({ at: T, wakeId: 1, source: 'creature', type: 'wake-end', payload: {} })
  w.put('index.html')
  await canvases({ all: () => [{ ...w.c, id: 1 }], now: () => T, wait: () => 0, draw: null })()
  assert.equal(w.index()!.noBrowser, true)
  assert.equal(w.index()!.versions[0]!.picture, undefined)
})

test('it goes with the life: into the archive at its death, and a new life starts without', async () => {
  const { e, now } = lifeWorld()
  await birth(e, { lifespanDays: 1, mode: 'with' }, await startBirth(e, { lifespanDays: 1, mode: 'with' }))
  mkdirSync(join(e.creatureHome, 'canvas'), { recursive: true })
  writeFileSync(join(e.creatureHome, 'canvas', 'index.html'), 'mine')
  const c = { id: 1, home: e.creatureHome, owner: me, keeperData: e.keeperData }
  await copyCanvas(c, () => T)
  writeFileSync(join(e.creatureHome, 'canvas', 'index.html'), 'the last one')
  now.t = T + 86_400_000 + 1
  writeFileSync(join(e.dataDir, 'ended.json'), JSON.stringify({ at: now.t, wakeId: 7, lastWords: 'bye' }))
  assert.equal(await checkDeath(e), 'died')
  const dest = readLives(e.keeperData)[0]!.archivePath!
  assert.equal(readFileSync(join(dest, 'canvas', 'index.html'), 'utf8'), 'the last one')
  // what its last wake changed is copied at once, from the archive; root may write there
  for (const d of [dest, join(dest, 'canvas-copies')]) chmodSync(d, 0o750)
  chmodSync(join(dest, 'canvas-copies', 'index.json'), 0o640)
  const tick = canvases({ all: () => [c], now: () => now.t, draw: async () => png() })
  await tick(); await tick()
  const copies = join(dest, 'canvas-copies'), last = readCanvas(copies)!.versions
  assert.deepEqual([last.length, last[1]!.picture], [2, true])
  assert.equal(readFileSync(join(copies, last[1]!.id, 'index.html'), 'utf8'), 'the last one')
  assert.equal(existsSync(join(e.creatureHome, 'canvas')) || existsSync(join(e.keeperData, 'canvas')), false)
  // whatever is left of a canvas is not the next one's
  for (const d of [e.creatureHome, e.keeperData]) { mkdirSync(join(d, 'canvas')); writeFileSync(join(d, 'canvas', 'index.html'), 'old') }
  await birth(e, { lifespanDays: 1, mode: 'with' }, await startBirth(e, { lifespanDays: 1, mode: 'with' }))
  assert.equal(existsSync(join(e.creatureHome, 'canvas')) || existsSync(join(e.keeperData, 'canvas')), false)
})

test('a copy that runs when the life ends leaves nothing behind for the next one, and the archive still gets the last page', async () => {
  const { e, now } = lifeWorld()
  await birth(e, { lifespanDays: 1, mode: 'with' }, await startBirth(e, { lifespanDays: 1, mode: 'with' }))
  const c = { id: 1, home: e.creatureHome, owner: me, keeperData: e.keeperData }
  mkdirSync(join(e.creatureHome, 'canvas'), { recursive: true })
  writeFileSync(join(e.creatureHome, 'canvas', 'index.html'), 'first')
  await copyCanvas(c, () => T)
  writeFileSync(join(e.creatureHome, 'canvas', 'index.html'), 'the last one')
  now.t = T + 86_400_000 + 1
  writeFileSync(join(e.dataDir, 'ended.json'), JSON.stringify({ at: now.t, wakeId: 7, lastWords: 'bye' }))
  // the copy has begun to read, and the whole end comes before it has its answer
  const running = copyCanvas(c, () => now.t).catch(() => null)
  assert.equal(await checkDeath(e), 'died')
  const dest = readLives(e.keeperData)[0]!.archivePath!, copies = join(dest, 'canvas-copies')
  for (const d of [dest, copies]) chmodSync(d, 0o750)
  chmodSync(join(copies, 'index.json'), 0o640)
  await running
  assert.equal(existsSync(join(e.keeperData, 'canvas')), false)
  await canvases({ all: () => [c], now: () => now.t, draw: null })()
  const last = readCanvas(copies)!.versions.at(-1)!
  assert.equal(readFileSync(join(copies, last.id, 'index.html'), 'utf8'), 'the last one')
  assert.equal(readCanvas(copies)!.versions.length, 2)
})

test('an end that waits for the brain and is tried again: no copy as if it lived, and its canvas is there once', async () => {
  await Promise.all([true, false].map(async (changed) => {
    const { e, now } = lifeWorld()
    await birth(e, { lifespanDays: 1, mode: 'with' }, await startBirth(e, { lifespanDays: 1, mode: 'with' }))
    badBrain(e.dataDir, 'a brain')
    const db = new DatabaseSync(join(e.dataDir, 'brain.db'))
    db.exec('PRAGMA journal_mode = WAL')
    new EventLog(join(e.keeperData, 'events.db')).append({ at: T, wakeId: 1, source: 'creature', type: 'wake-end', payload: {} })
    const page = join(e.creatureHome, 'canvas', 'index.html'), live = join(e.keeperData, 'canvas')
    mkdirSync(dirname(page)); writeFileSync(page, 'first')
    const env = { ...e, life: { keeperData: e.keeperData, livesDir: e.livesDir, ops: e.ops } } as unknown as HelperEnv
    const all = () => drawnBy({ ids: () => [1], envFor: () => env })
    const newTick = () => canvases({ all, now: () => now.t, wait: () => 0, draw: async () => png() })
    const tick = newTick()
    await tick()
    const ids = () => readCanvas(live)!.versions.map((v) => v.id)
    const first = ids()
    assert.equal(first.length, 1)
    if (changed) writeFileSync(page, 'the last one')
    const done = await holdOpen(join(e.dataDir, 'brain.db'))
    db.close()
    try {
      // one copy has begun to read before the end, and is done while the end waits
      const running = copyCanvas(all()[0]!, () => now.t)
      now.t += 86_400_000
      writeFileSync(join(e.dataDir, 'ended.json'), JSON.stringify({ at: now.t, wakeId: 1, lastWords: 'bye' }))
      const no = assert.rejects(checkDeath(e), /still has its memories open/)
      assert.equal(await running, null)
      await no
      for (let i = 0; i < 2; i++) {
        now.t += MIN
        // also by a helper that was started again meanwhile
        await tick(); await newTick()()
        assert.equal(await copyCanvas(all()[0]!, () => now.t), null)
        assert.deepEqual(ids(), first)
        assert.ok(existsSync(page), 'it stays where it was')
        assert.match((await handle({ do: 'backup' }, env)).error!, /its life is over/)
        if (i === 0) await assert.rejects(checkDeath(e), /still has its memories open/)
      }
    } finally { done() }
    // and cut short once more, after everything was moved
    const { creatureDir } = e.ops
    e.ops.creatureDir = () => { throw new Error('cut short') }
    await assert.rejects(checkDeath(e), /cut short/)
    await tick()
    assert.equal(existsSync(live), false)
    e.ops.creatureDir = creatureDir
    assert.equal(await checkDeath(e), 'died')
    const dest = readLives(e.keeperData)[0]!.archivePath!, copies = join(dest, 'canvas-copies')
    for (const d of [dest, copies]) chmodSync(d, 0o750)
    chmodSync(join(copies, 'index.json'), 0o640)
    for (let i = 0; i < 3; i++) await tick()
    const pages = readCanvas(copies)!.versions.map((v) => readFileSync(join(copies, v.id, 'index.html'), 'utf8'))
    assert.deepEqual(pages, changed ? ['first', 'the last one'] : ['first'])
    assert.equal(readFileSync(join(dest, 'canvas', 'index.html'), 'utf8'), changed ? 'the last one' : 'first')
    assert.equal(existsSync(live) || existsSync(dirname(page)), false)
  }))
})

// ---- the server
test('an address of a file only goes down', () => {
  assert.equal(canvasPath(''), 'index.html')
  assert.equal(canvasPath('a/b%20c.js'), 'a/b c.js')
  assert.equal(canvasPath('a/'), 'a/index.html')
  for (const bad of ['../x', 'a/../../x', '%2e%2e/x', '%2E%2E%2Fx', 'a%2fb', 'a%5cb', 'a\\b', '.env', 'a/.git/x', '/etc/passwd', 'a//b', './a', 'a%00', '%', '%c0%ae/x']) assert.equal(canvasPath(bad), null, bad)
  assert.equal(canvasType('x.MJS'), 'text/javascript; charset=utf-8')
  assert.equal(canvasType('x.exe'), 'application/octet-stream')
})

/** A request as it is written, without anyone tidying its path. */
const raw = (base: string, path: string, headers: Record<string, string> = {}, method = 'GET') => new Promise<{ status: number; headers: Record<string, unknown>; body: Buffer }>((resolve, reject) => {
  const u = new URL(base)
  const r = request({ host: u.hostname, port: u.port, path, method, headers }, (res) => { const b: Buffer[] = []; res.on('data', (c) => b.push(c)); res.on('end', () => resolve({ status: res.statusCode!, headers: res.headers, body: Buffer.concat(b) })) })
  r.on('error', reject); r.end()
})
async function served(o: Parameters<typeof makeWorld>[0] = {}) {
  let k = ''
  const w = await makeWorld({ ...o, web: (dir) => ({ keeperData: (k = dir), ...o?.web?.(dir) }) })
  writeFileSync(join(k, 'lives.json'), JSON.stringify([LIFE]))
  const home = join(k, 'home1')
  mkdirSync(join(home, 'canvas', 'a'), { recursive: true })
  writeFileSync(join(home, 'canvas', 'index.html'), '<h1>hi</h1>'); writeFileSync(join(home, 'canvas', 'a', 'x.js'), 'let x')
  const v = (await copyCanvas({ home, owner: me, keeperData: k }, () => T0))!
  const cookie = (await fetch(w.base + '/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: PASSWORD }) })).headers.get('set-cookie')!.split(';')[0]!
  const give = (path = `/api/canvas/live?version=${v.id}`, headers: Record<string, string> = { cookie, origin: w.base }) => raw(w.base, path, headers, 'POST')
  return { w, k, v, cookie, give, url: async () => JSON.parse((await give()).body.toString()).url as string }
}

test('a canvas is served only from the address given out after login, with headers that leave it no way out', async () => {
  const s = await served()
  try {
    assert.equal((await s.give(undefined, { origin: s.w.base })).status, 401)
    assert.equal((await s.give(undefined, { cookie: s.cookie })).status, 403)
    assert.equal((await s.give(undefined, { cookie: s.cookie, origin: 'https://evil.example' })).status, 403)
    assert.equal((await s.give(undefined, { cookie: s.cookie, origin: 'null' })).status, 403)
    for (const bad of ['1', '../1', '']) assert.equal((await s.give(`/api/canvas/live?version=${bad}`)).status, 404)
    const url = await s.url()
    assert.match(url, new RegExp(`^/canvas/[0-9a-f]{32}/${s.v.id}/index\\.html$`))
    assert.notEqual(await s.url(), url)
    const base = url.replace('index.html', '')
    const page = await raw(s.w.base, url, { 'sec-fetch-dest': 'iframe' })
    assert.deepEqual([page.status, page.body.toString(), page.headers['content-type']], [200, '<h1>hi</h1>', 'text/html; charset=utf-8'])
    const js = await raw(s.w.base, `${base}a/x.js`, { 'sec-fetch-dest': 'script' })
    assert.equal(js.status, 200)
    for (const r of [page, js]) {
      const csp = String(r.headers['content-security-policy'])
      assert.ok(csp.includes(`script-src ${s.w.base}${base} 'unsafe-inline'`))
      for (const d of ["default-src 'none'", "connect-src 'none'", "form-action 'none'", "webrtc 'block'", "frame-ancestors 'self'", "worker-src 'none'"]) assert.ok(csp.includes(d), d)
      assert.match(csp, /; sandbox allow-scripts$/)
      assert.doesNotMatch(csp.replace("frame-ancestors 'self'", ''), /'self'/)
      assert.equal(r.headers['connection-allowlist'], `("${s.w.base}${base}*")`)
      assert.equal(r.headers['access-control-allow-origin'], '*')
      assert.equal(r.headers['referrer-policy'], 'no-referrer')
      assert.equal(r.headers['cache-control'], 'no-store')
    }
    // the page for a frame, and nothing for a tab; over plain http a browser does not say which
    assert.equal((await raw(s.w.base, url)).status, 200)
    for (const d of ['document', 'empty', 'object', 'embed', 'frame', 'image', '']) assert.equal((await raw(s.w.base, url, { 'sec-fetch-dest': d })).status, 404, d)
    assert.equal((await raw(s.w.base, `${base}a/x.js`, { 'sec-fetch-dest': 'document' })).status, 404)
    // no way up, never a redirect
    for (const p of ['../../../api/now', '..%2f..%2fevents.db', '%2e%2e/index.json', 'a/../../index.json', '..\\index.json', '.env', 'a', 'none.js', '//evil.example/']) {
      const r = await raw(s.w.base, base + p)
      assert.equal(r.status, 404, p)
      assert.equal(r.headers.location, undefined)
    }
    for (const p of ['/canvas', '/canvas/', `/canvas/${'0'.repeat(32)}/${s.v.id}/index.html`, url.replace(s.v.id, '1')]) assert.equal((await raw(s.w.base, p)).status, 404, p)
    assert.equal((await raw(s.w.base, url, {}, 'POST')).status, 404)
    // and not for long
    s.w.now.t += 31 * 60_000
    assert.equal((await raw(s.w.base, url)).status, 404)
  } finally { await s.w.close() }
})

test('one address reads one file at a time, and none that nobody waits for any more', async () => {
  const live = new LiveCanvases(() => 0)
  let now = 0, most = 0, reads = 0
  const url = live.give('http://a', '1', async () => { reads++; most = Math.max(most, ++now); await new Promise((r) => setTimeout(r, 5)); now--; return Buffer.from('x') })
  const ask = (destroyed: boolean) => { const res = { destroyed, writeHead() {}, end() {} }; return live.answer({ url, method: 'GET', headers: {} } as never, res as never) }
  await Promise.all([ask(false), ...Array.from({ length: 20 }, () => ask(true)), ask(false)])
  assert.deepEqual([most, reads], [1, 2])
  // a read that fails holds up none after it
  let n = 0
  const u2 = live.give('http://a', '1', async () => { if (n++ === 0) throw new Error('away'); return Buffer.from('x') })
  const get = async () => { let status = 0; await live.answer({ url: u2, method: 'GET', headers: {} } as never, { destroyed: false, writeHead: (s: number) => { status = s }, end() {} } as never).catch(() => { status = 500 }); return status }
  assert.deepEqual([await get(), await get()], [500, 200])
})

test('the page around it may frame canvases and nothing else, and /api gives nothing to one', async () => {
  const s = await served()
  try {
    const host = new URL(s.w.base).host
    assert.match(String((await raw(s.w.base, '/')).headers['content-security-policy']), new RegExp(`frame-ancestors 'none'; frame-src ${host}/canvas/$`))
    assert.match(String((await raw(s.w.base, '/', { host: "x; script-src *" })).headers['content-security-policy']), /frame-src 'none'$/)
    const api = await raw(s.w.base, '/api/now', { origin: 'null' })
    assert.equal(api.status, 401)
    assert.equal(api.headers['access-control-allow-origin'], undefined)
    // the two frames that tell what the browser can do
    const on = await raw(s.w.base, '/canvas/probe/on'), off = await raw(s.w.base, '/canvas/probe/off')
    assert.deepEqual([on.headers['connection-allowlist'], off.headers['connection-allowlist']], ['()', undefined])
    assert.equal(on.headers['content-security-policy'], off.headers['content-security-policy'])
    assert.equal((await raw(s.w.base, '/canvas/probe/on', { 'sec-fetch-dest': 'document' })).status, 404)
  } finally { await s.w.close() }
})

test('the versions, their pictures, and the small one on Now; an ended life shows what went with it', async () => {
  const s = await served()
  const get = async (p: string) => raw(s.w.base, p, { cookie: s.cookie })
  const body = async (p: string) => JSON.parse((await get(p)).body.toString())
  try {
    assert.equal((await raw(s.w.base, '/api/canvas')).status, 401)
    assert.deepEqual((await body('/api/canvas')).versions.map((v: any) => [v.id, v.picture]), [[s.v.id, undefined]])
    assert.equal((await body('/api/now')).canvas, null)
    const dir = join(s.k, CANVAS_DIR)
    const i = readCanvas(dir)!
    i.versions[0]!.picture = true
    writeFileSync(join(dir, 'index.json'), JSON.stringify(i)); writeFileSync(join(dir, `${s.v.id}.png`), png())
    assert.deepEqual((await body('/api/now')).canvas, { id: s.v.id, at: s.v.at })
    i.none = true
    writeFileSync(join(dir, 'index.json'), JSON.stringify(i))
    assert.equal((await body('/api/now')).canvas, null, 'taken away: not on Now')
    assert.equal((await body('/api/canvas')).ended, false)
    const p = await get(`/api/canvas/picture?version=${s.v.id}`)
    assert.deepEqual([p.status, p.headers['content-type']], [200, 'image/png'])
    for (const bad of ['', '../events', '..%2f1', '1']) assert.equal((await get(`/api/canvas/picture?version=${bad}`)).status, 404)
    assert.equal((await get(`/api/canvas/file?version=${s.v.id}&path=index.html`)).status, 404, 'only between machines')
    const dest = join(s.k, 'lives', '1-moss')
    mkdirSync(dest, { recursive: true })
    renameSync(dir, join(dest, 'canvas-copies'))
    writeFileSync(join(s.k, 'lives.json'), JSON.stringify([{ ...LIFE, diedAt: T0, archivePath: dest }]))
    assert.deepEqual([(await body('/api/canvas')).versions.length, (await body('/api/canvas')).ended], [1, true])
    assert.equal((await raw(s.w.base, await s.url())).status, 200)
    // what a life left has addresses of its own, whoever lives here now
    mkdirSync(join(dest, 'home')); writeFileSync(join(dest, 'home', 'owl.png'), 'owl')
    writeFileSync(join(s.k, 'lives.json'), JSON.stringify([{ ...LIFE, diedAt: T0, archivePath: dest }, { ...LIFE, lifeId: 2 }]))
    assert.deepEqual([(await body('/api/lives/1/canvas')).versions[0].id, (await body('/api/lives/1/canvas')).ended, (await get(`/api/lives/1/canvas/picture?version=${s.v.id}`)).status], [s.v.id, true, 200])
    assert.deepEqual([(await get(`/api/canvas/picture?version=${s.v.id}`)).status, (await get('/api/canvas/picture?version=1')).status], [200, 404], 'the page of one that just came back asks for the last one of the life before')
    assert.deepEqual((await body('/api/lives/1/pictures')).pictures.map((x: any) => x.path), ['home/owl.png'])
    const owl = await get('/api/lives/1/picture?path=home/owl.png')
    assert.deepEqual([owl.status, owl.headers['content-type'], owl.body.toString()], [200, 'image/png', 'owl'])
    for (const p of ['1/picture?path=../../events.db', '1/canvas/picture?version=../1', '2/pictures', '2/canvas', '9/pictures']) assert.equal((await get(`/api/lives/${p}`)).status, 404, p)
  } finally { await s.w.close() }
})

test('a creature in a container here: its own canvas, and only what is complete is looked after', async () => {
  const c = containerWorld()
  const e = addCreature(c.roots.keeperData, T)
  c.host.prepare(e.id)
  const p = pathsOf(c.roots, e.id)
  writeFileSync(join(p.keeper, 'lives.json'), JSON.stringify([LIFE]))
  mkdirSync(join(p.home, 'canvas'), { recursive: true }); writeFileSync(join(p.home, 'canvas', 'index.html'), 'the second')
  const env = { dataDir: p.data, creatureHome: p.home, owner: me, clock: () => T, life: { keeperData: p.keeper, livesDir: c.roots.livesDir } } as unknown as HelperEnv
  const all = drawnBy({ ids: () => [1, e.id, 9], envFor: (id) => (id === e.id ? env : id === 1 ? { ...env, life: undefined } as HelperEnv : null) })
  assert.deepEqual(all.map(({ over: _o, ...x }) => x), [{ id: e.id, home: p.home, owner: me, keeperData: p.keeper }])
  const v = (await copyCanvas(all[0]!, () => T))!
  const creatureData = join(c.roots.keeperData, '..', 'one')
  mkdirSync(creatureData, { recursive: true }); createBrain(join(creatureData, 'brain.db')).close()
  const web = await startWeb({ port: 0, host: '127.0.0.1', passwordHash: hashPassword(PASSWORD), ...localWeb({ keeperData: c.roots.keeperData, creatureData, socketPath: '/nonexistent', creatureUid: 1001, roots: c.roots, send: async () => ({ ok: true }) }) })
  const base = `http://127.0.0.1:${web.port}`
  try {
    const cookie = (await fetch(base + '/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: PASSWORD }) })).headers.get('set-cookie')!.split(';')[0]!
    assert.deepEqual(JSON.parse((await raw(base, `/api/c/${e.id}/canvas`, { cookie })).body.toString()).versions.map((x: Version) => x.id), [v.id])
    assert.deepEqual(JSON.parse((await raw(base, '/api/canvas', { cookie })).body.toString()).versions, [], "and not the first one's")
    const r = await raw(base, `/api/c/${e.id}/canvas/live?version=${v.id}`, { cookie, origin: base }, 'POST')
    assert.equal((await raw(base, JSON.parse(r.body.toString()).url)).body.toString(), 'the second')
    assert.equal((await raw(base, `/api/canvas/live?version=${v.id}`, { cookie, origin: base }, 'POST')).status, 404)
  } finally { await web.close() }
})

test("a creature on another computer: its files come through its host, with this one's headers; an older host says it has none", async () => {
  let hosts!: Hosts
  const s = await served({ web: (dir) => ({ federation: { hosts: (hosts = new Hosts(dir, () => T0, { boardPort: 8443 })), fed: new Federation(hosts, () => T0) } }) })
  const a = await agent(hosts, 'attic')
  try {
    assert.equal((await s.give('/api/c/h1:2/canvas/live?version=5', { origin: s.w.base })).status, 401)
    const r = await s.give('/api/c/h1:2/canvas/live?version=5')
    assert.equal(r.status, 200)
    const url = JSON.parse(r.body.toString()).url as string
    const page = await raw(s.w.base, url)
    assert.deepEqual([page.status, page.body.toString()], [200, 'far away'])
    assert.ok(String(page.headers['content-security-policy']).includes('sandbox allow-scripts'))
    assert.ok(a.seen.includes('GET /api/c/2/canvas/file?version=5&path=index.html'))
    assert.equal((await s.give('/api/c/h1:2/canvas/live?version=6')).status, 404)
    assert.equal((await s.give('/api/c/h9:2/canvas/live?version=5')).status, 404)
  } finally { await a.close(); await s.w.close() }
})

// ---- the picture itself, with whatever Chromium Playwright has here
const chromium = await import('@playwright/test').then((p) => p.chromium.executablePath()).catch(() => '')
const draw = (files: Record<string, string>, ms = 15_000) => {
  const tmp = mkdtempSync(join(tmpdir(), 'cv-tmp-'))
  const b64 = Object.fromEntries(Object.entries(files).map(([k, v]) => [k, Buffer.from(v).toString('base64')]))
  try { return execFileSync(process.execPath, ['-'], { input: drawScript({ files: b64, tmp, browser: chromium, ms, width: 1280, height: 800, window: 1000 }), maxBuffer: 1e8 }) } finally { rmSync(tmp, { recursive: true, force: true }) }
}
test('a page becomes a picture, its modules running, painted to the last of its 800 lines; an endless one holds nothing up', { skip: !existsSync(chromium) && 'no Chromium here', timeout: 120_000 }, () => {
  const at = (files: Record<string, string>) => { const p = draw(files); assert.ok(isPicture(p)); return p }
  // the page paints itself only when all is right: seen from outside by a picture that differs from an empty one
  const empty = at({ 'index.html': '' })
  const size = "innerWidth === 1280 && innerHeight === 800"
  const good = at({ 'index.html': '<script type="module" src="m.js"></script>', 'm.js': `if (${size}) document.body.style.background = 'rgb(10, 20, 30)'` })
  assert.notDeepEqual(good, empty)
  // the last line of the page is there, and nothing below it
  assert.notDeepEqual(at({ 'index.html': '<div style="position:absolute;top:799px;left:0;width:9px;height:1px;background:red">' }), empty)
  assert.deepEqual(at({ 'index.html': '<style>body{overflow:hidden}</style><div style="position:absolute;top:800px;left:0;width:9px;height:9px;background:red">' }), empty)
  const t = Date.now()
  draw({ 'index.html': '<h1>x</h1><script>for (;;);</script>' }, 4000)
  assert.ok(Date.now() - t < 30_000)
})
