import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, writeFileSync, utimesSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { SensorState } from '../src/sensor-state.ts'
import { PackageSensor, readDpkg, readNpm, readPip } from '../src/packages.ts'
import { readRegular } from '../src/sensors.ts'

const tmp = () => mkdtempSync(join(tmpdir(), 'keeper-pkg-'))
const put = (base: string, rel: string, text: string) => {
  const p = join(base, rel)
  mkdirSync(join(p, '..'), { recursive: true })
  writeFileSync(p, text)
  return p
}
const stanza = (name: string, version: string, status = 'install ok installed', arch = 'amd64') =>
  `Package: ${name}\nStatus: ${status}\nPriority: optional\nArchitecture: ${arch}\nVersion: ${version}\nDescription: a thing\n with a continuation line\n\n`
const bump = (p: string, s: number) => utimesSync(p, s, s)
const MIN = 60_000
const clock = () => { const c = { t: 1_000_000_000, now: () => c.t }; return c }

test('an installed, removed and upgraded dpkg package give one event', () => {
  const dir = tmp()
  const status = put(dir, 'status', stanza('nano', '8.3-1') + stanza('curl', '8.13.0-1'))
  bump(status, 1000)
  const state = new SensorState(join(dir, 's.db'))
  const c = clock()
  const sensor = new PackageSensor(state, { dpkg: status, npm: [], pip: [] }, () => {}, c.now)
  assert.deepEqual(sensor.sample(), []) // silent baseline
  c.t += 10 * MIN
  writeFileSync(status, stanza('htop', '3.3.0-4') + stanza('curl', '8.14.1-1'))
  bump(status, 2000)
  assert.deepEqual(sensor.sample(), [{ type: 'host-package', payload: { manager: 'dpkg', changes: [
    { name: 'curl', from: '8.13.0-1', to: '8.14.1-1' },
    { name: 'htop', from: null, to: '3.3.0-4' },
    { name: 'nano', from: '8.3-1', to: null },
  ] } }])
  assert.deepEqual(sensor.sample(), [])
})

test('a deinstalled-but-configured dpkg entry counts as not installed', () => {
  const dir = tmp()
  const status = put(dir, 'status', stanza('a', '1') + stanza('gone', '2', 'deinstall ok config-files') + stanza('half', '3', 'install ok half-configured'))
  assert.deepEqual([...readDpkg(status)], [['a', '1']])
})

test('dpkg names a foreign architecture with a suffix and not the native one', () => {
  const dir = tmp()
  const status = put(dir, 'status', stanza('dpkg', '1.22') + stanza('a', '1') + stanza('b', '1') + stanza('libc6', '2', 'install ok installed', 'i386') + stanza('doc', '1', 'install ok installed', 'all'))
  assert.deepEqual([...readDpkg(status)].sort(), [['a', '1'], ['b', '1'], ['doc', '1'], ['dpkg', '1.22'], ['libc6:i386', '2']])
})

test('a scoped global npm package is read', () => {
  const dir = tmp()
  put(dir, 'lib/typescript/package.json', '{"name":"typescript","version":"5.9.2"}')
  put(dir, 'lib/@scope/tool/package.json', '{"name":"@scope/tool","version":"1.2.3"}')
  put(dir, 'lib/broken/package.json', '{nope')
  put(dir, 'lib/noversion/package.json', '{"name":"x"}')
  assert.deepEqual([...readNpm([join(dir, 'lib'), join(dir, 'absent')])].sort(), [['@scope/tool', '1.2.3'], ['typescript', '5.9.2']])
})

test("pip dist-info in the creature's site-packages is read", () => {
  const dir = tmp()
  put(dir, 'lib/python3.12/site-packages/requests-2.32.3.dist-info/METADATA', '')
  put(dir, 'lib/python3.12/site-packages/My_Pkg-0.1.dist-info/METADATA', '')
  put(dir, 'lib/python3.12/site-packages/requests/__init__.py', '')
  put(dir, 'lib/python2.7/site-packages/old-1.0.dist-info/METADATA', '')
  assert.deepEqual([...readPip([join(dir, 'lib/python3*/site-packages'), join(dir, 'none/python3*/x')])].sort(), [['my-pkg', '0.1'], ['requests', '2.32.3']])
})

test('an unchanged mtime does not re-read the files', () => {
  const dir = tmp()
  const status = put(dir, 'status', stanza('a', '1'))
  bump(status, 1000)
  const state = new SensorState(join(dir, 's.db'))
  let calls = 0
  const sensor = new PackageSensor(state, { dpkg: status, npm: [], pip: [] }, () => {}, clock().now, { read: { dpkg: (f) => { calls++; return readDpkg(f) } } })
  sensor.sample(); sensor.sample(); sensor.sample()
  assert.equal(calls, 1)
})

test('a failing read keeps the last state and is retried; the next good read reports the diff', () => {
  const dir = tmp()
  const status = put(dir, 'status', stanza('a', '1'))
  bump(status, 1000)
  const state = new SensorState(join(dir, 's.db'))
  const reports: string[] = []
  const c = clock()
  let fail = false
  const sensor = new PackageSensor(state, { dpkg: status, npm: [], pip: [] }, (n) => { reports.push(n) }, c.now, { read: { dpkg: (f) => { if (fail) throw new Error('boom'); return readDpkg(f) } } })
  sensor.sample()
  c.t += 10 * MIN
  writeFileSync(status, stanza('a', '2')); bump(status, 2000)
  fail = true
  assert.deepEqual(sensor.sample(), [])
  assert.deepEqual(sensor.sample(), [])
  assert.equal(reports.length, 1) // the failure is remembered: no retry on the same signature
  fail = false
  c.t += 31 * MIN
  assert.deepEqual(sensor.sample(), [{ type: 'host-package', payload: { manager: 'dpkg', changes: [{ name: 'a', from: '1', to: '2' }] } }])
})

test('npm and pip changes are seen by directory mtime, one event per manager', () => {
  const dir = tmp()
  const npm = join(dir, 'npm'); mkdirSync(npm)
  put(npm, 'a/package.json', '{"version":"1.0.0"}')
  bump(npm, 1000)
  const site = join(dir, 'lib/python3.12/site-packages')
  put(site, 'x-1.dist-info/METADATA', '')
  bump(site, 1000)
  const state = new SensorState(join(dir, 's.db'))
  const c = clock()
  const sensor = new PackageSensor(state, { dpkg: join(dir, 'nostatus'), npm: [npm], pip: [join(dir, 'lib/python3*/site-packages')] }, () => {}, c.now)
  assert.deepEqual(sensor.sample(), [])
  c.t += 10 * MIN
  put(npm, 'b/package.json', '{"version":"2.0.0"}'); bump(npm, 2000)
  put(site, 'y-3.dist-info/METADATA', ''); bump(site, 2000)
  assert.deepEqual(sensor.sample().map((e) => [e.type, (e.payload as { manager: string }).manager]), [['host-package', 'npm'], ['host-package', 'pip']])
})

const setup = (initial: string, extra: Partial<ConstructorParameters<typeof PackageSensor>[4]> = {}) => {
  const dir = tmp()
  const status = put(dir, 'status', initial)
  bump(status, 1000)
  const c = clock()
  const reports: string[] = []
  const state = new SensorState(join(dir, 's.db'))
  const sensor = new PackageSensor(state, { dpkg: status, npm: [], pip: [] }, (n) => { reports.push(n) }, c.now, { archFile: join(dir, 'arch'), ...extra })
  return { dir, status, c, reports, sensor }
}
const names = (evs: { payload: unknown }[]) => evs.map((e) => (e.payload as { changes: { name: string }[] }).changes.map((x) => x.name))

test('a touch-restore with a changed ctime is detected', () => {
  const t = setup(stanza('a', '1'))
  t.sensor.sample()
  t.c.t += 10 * MIN
  writeFileSync(t.status, stanza('a', '2')) // same size
  bump(t.status, 1000) // mtime restored; ctime moves
  assert.deepEqual(names(t.sensor.sample()), [['a']])
})

test('a change only inside an @scope dir is detected', () => {
  const dir = tmp()
  const npm = join(dir, 'npm')
  put(npm, '@s/tool/package.json', '{"version":"1.0.0"}')
  const state = new SensorState(join(dir, 's.db'))
  const c = clock()
  const sensor = new PackageSensor(state, { dpkg: join(dir, 'none'), npm: [npm], pip: [] }, () => {}, c.now)
  sensor.sample()
  c.t += 10 * MIN
  put(npm, '@s/new/package.json', '{"version":"2.0.0"}')
  assert.deepEqual(names(sensor.sample()), [['@s/new']])
})

test('an unchanged signature is still re-read after 6 hours', () => {
  let calls = 0
  const t = setup(stanza('a', '1'), { read: { dpkg: (f) => { calls++; return readDpkg(f) } } })
  t.sensor.sample()
  t.c.t += 5 * 60 * MIN; t.sensor.sample()
  assert.equal(calls, 1)
  t.c.t += 61 * MIN; t.sensor.sample()
  assert.equal(calls, 2)
})

test('re-reads are at least 5 minutes apart', () => {
  let calls = 0
  const t = setup(stanza('a', '1'), { read: { dpkg: (f) => { calls++; return readDpkg(f) } } })
  t.sensor.sample()
  writeFileSync(t.status, stanza('a', '22'))
  t.c.t += 4 * MIN
  assert.deepEqual(t.sensor.sample(), [])
  assert.equal(calls, 1)
  t.c.t += 2 * MIN
  assert.deepEqual(names(t.sensor.sample()), [['a']])
})

test('a failed signature is skipped for 30 minutes, and retried at once when it changes', () => {
  let calls = 0
  let fail = true
  const t = setup(stanza('a', '1'), { read: { dpkg: (f) => { calls++; if (fail && calls > 1) throw new Error('x'); return readDpkg(f) } } })
  t.sensor.sample()
  writeFileSync(t.status, stanza('a', '22'))
  for (let i = 0; i < 4; i++) { t.c.t += 6 * MIN; t.sensor.sample() }
  assert.equal(calls, 2) // one failed attempt, then skipped (24 minutes)
  t.c.t += 13 * MIN; t.sensor.sample()
  assert.equal(calls, 3) // 30 minutes have passed
  writeFileSync(t.status, stanza('a', '333'))
  t.c.t += 6 * MIN; t.sensor.sample()
  assert.equal(calls, 4) // the signature changed
})

test('the native arch comes from the arch file, else the dpkg package; a flip is one arch change, not a mass diff', () => {
  const t = setup(stanza('dpkg', '1', 'install ok installed', 'arm64') + stanza('a', '1', 'install ok installed', 'arm64') + stanza('b', '1', 'install ok installed', 'armhf'))
  assert.deepEqual([...readDpkg(t.status)].sort(), [['a', '1'], ['b:armhf', '1'], ['dpkg', '1']])
  t.sensor.sample()
  t.c.t += 10 * MIN
  writeFileSync(t.status, stanza('dpkg', '1', 'install ok installed', 'armhf') + stanza('a', '1', 'install ok installed', 'arm64') + stanza('b', '1', 'install ok installed', 'armhf'))
  const evs = t.sensor.sample()
  assert.deepEqual(evs, [{ type: 'host-package', payload: { manager: 'dpkg', changes: [{ name: 'arch', from: 'arm64', to: 'armhf' }] } }])
  t.c.t += 10 * MIN
  writeFileSync(t.status, stanza('dpkg', '1', 'install ok installed', 'armhf') + stanza('a', '2', 'install ok installed', 'arm64') + stanza('b', '1', 'install ok installed', 'armhf'))
  assert.deepEqual(names(t.sensor.sample()), [['a:arm64']]) // the re-baseline took the new names
})

test('the arch file wins over the dpkg package', () => {
  const dir = tmp()
  const status = put(dir, 'status', stanza('dpkg', '1', 'install ok installed', 'arm64') + stanza('x', '1', 'install ok installed', 'amd64'))
  assert.deepEqual([...readDpkg(status, 'amd64')].sort(), [['dpkg:arm64', '1'], ['x', '1']])
})

test('caps: 20000 dpkg entries, 200-char names, control characters skipped; each is flagged', () => {
  const dir = tmp()
  const many = Array.from({ length: 20_001 }, (_, i) => stanza(`p${i}`, '1')).join('')
  const info = { capped: false }
  assert.equal(readDpkg(put(dir, 'many', many), undefined, info).size, 20_000)
  assert.equal(info.capped, true)
  const long = { capped: false }
  const m = readDpkg(put(dir, 'long', stanza('n'.repeat(300), '1')), undefined, long)
  assert.deepEqual([...m.keys()][0].length, 200)
  assert.equal(long.capped, true)
  const bad = { capped: false }
  assert.equal(readDpkg(put(dir, 'bad', stanza('ok', '1') + stanza('ev\u0001il', '1') + stanza('v', '1\u00002')), undefined, bad).size, 1)
})

test('dpkg parsing: whitespace-only lines separate stanzas and field names ignore case', () => {
  const dir = tmp()
  const status = put(dir, 'status', 'package: a\nSTATUS: install ok installed\nversion: 1\n  \nPackage: __proto__\nStatus: install ok installed\nVersion: 2\n')
  assert.deepEqual([...readDpkg(status)].sort(), [['__proto__', '2'], ['a', '1']])
})

test('npm and pip report when a directory has more than 5000 names', () => {
  const dir = tmp()
  for (let i = 0; i < 5001; i++) mkdirSync(join(dir, 'npm', `d${i}`), { recursive: true })
  const info = { capped: false }
  readNpm([join(dir, 'npm')], info)
  assert.equal(info.capped, true)
})

test('an event is cut at about 256 KB and flagged', () => {
  const big = new Map(Array.from({ length: 800 }, (_, i) => [`${String(i).padStart(4, '0')}${'n'.repeat(190)}`, 'v'.repeat(190)] as [string, string]))
  let current = new Map<string, string>()
  const t = setup(stanza('a', '1'), { read: { dpkg: () => current } })
  t.sensor.sample()
  t.c.t += 10 * MIN
  current = big
  writeFileSync(t.status, stanza('a', '2'))
  const ev = t.sensor.sample()[0].payload as { changes: unknown[]; capped?: true }
  assert.equal(ev.capped, true)
  assert.ok(JSON.stringify(ev.changes).length <= 262_144)
  assert.ok(ev.changes.length < 800 && ev.changes.length > 400)
})

test('readRegular with a cap refuses a larger file and reads one exactly at the cap', () => {
  const dir = tmp()
  const f = put(dir, 'f', 'abcd')
  assert.equal(readRegular(f, 4), 'abcd')
  assert.throws(() => readRegular(f, 3))
  assert.equal(readRegular(put(dir, 'empty', ''), 10), '')
})

test('after 6 hours a persistently failing manager is retried at most once every 30 minutes', () => {
  let calls = 0
  let fail = false
  const t = setup(stanza('a', '1'), { read: { dpkg: (f) => { calls++; if (fail) throw new Error('x'); return readDpkg(f) } } })
  t.sensor.sample()
  fail = true
  const start = t.c.t
  const times: number[] = []
  for (let i = 0; i < 100; i++) { // every minute for 100 minutes, 7 hours after the good read
    t.c.t = start + 7 * 60 * MIN + i * MIN
    const before = calls
    t.sensor.sample()
    if (calls > before) times.push(t.c.t)
  }
  assert.ok(times.length >= 1 && times.length <= 4, `reads: ${times.length}`)
  for (let i = 1; i < times.length; i++) assert.ok(times[i] - times[i - 1] >= 30 * MIN)
})

test('an in-place rewrite of a package.json is seen', () => {
  const dir = tmp()
  const npm = join(dir, 'npm')
  const pj = put(npm, 'a/package.json', '{"version":"1.0.0"}')
  const state = new SensorState(join(dir, 's.db'))
  const c = clock()
  const sensor = new PackageSensor(state, { dpkg: join(dir, 'none'), npm: [npm], pip: [] }, () => {}, c.now)
  sensor.sample()
  c.t += 10 * MIN
  writeFileSync(pj, '{"version":"1.0.1"}')
  assert.deepEqual(names(sensor.sample()), [['a']])
})
