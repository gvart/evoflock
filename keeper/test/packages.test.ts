import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, writeFileSync, utimesSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { SensorState } from '../src/sensor-state.ts'
import { PackageSensor, readDpkg, readNpm, readPip } from '../src/packages.ts'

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

test('an installed, removed and upgraded dpkg package give one event', () => {
  const dir = tmp()
  const status = put(dir, 'status', stanza('nano', '8.3-1') + stanza('curl', '8.13.0-1'))
  bump(status, 1000)
  const state = new SensorState(join(dir, 's.db'))
  const sensor = new PackageSensor(state, { dpkg: status, npm: [], pip: [] }, () => {})
  assert.deepEqual(sensor.sample(), []) // silent baseline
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
  const status = put(dir, 'status', stanza('a', '1') + stanza('b', '1') + stanza('libc6', '2', 'install ok installed', 'i386') + stanza('doc', '1', 'install ok installed', 'all'))
  assert.deepEqual([...readDpkg(status)].sort(), [['a', '1'], ['b', '1'], ['doc', '1'], ['libc6:i386', '2']])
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
  const sensor = new PackageSensor(state, { dpkg: status, npm: [], pip: [] }, () => {}, { read: { dpkg: (f) => { calls++; return readDpkg(f) } } })
  sensor.sample(); sensor.sample(); sensor.sample()
  assert.equal(calls, 1)
})

test('a failing read keeps the last state and is retried; the next good read reports the diff', () => {
  const dir = tmp()
  const status = put(dir, 'status', stanza('a', '1'))
  bump(status, 1000)
  const state = new SensorState(join(dir, 's.db'))
  const reports: string[] = []
  let fail = false
  const sensor = new PackageSensor(state, { dpkg: status, npm: [], pip: [] }, (n) => { reports.push(n) }, { read: { dpkg: (f) => { if (fail) throw new Error('boom'); return readDpkg(f) } } })
  sensor.sample()
  writeFileSync(status, stanza('a', '2')); bump(status, 2000)
  fail = true
  assert.deepEqual(sensor.sample(), [])
  assert.deepEqual(sensor.sample(), [])
  assert.equal(reports.length, 2)
  fail = false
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
  const sensor = new PackageSensor(state, { dpkg: join(dir, 'nostatus'), npm: [npm], pip: [join(dir, 'lib/python3*/site-packages')] }, () => {})
  assert.deepEqual(sensor.sample(), [])
  put(npm, 'b/package.json', '{"version":"2.0.0"}'); bump(npm, 2000)
  put(site, 'y-3.dist-info/METADATA', ''); bump(site, 2000)
  assert.deepEqual(sensor.sample().map((e) => [e.type, (e.payload as { manager: string }).manager]), [['host-package', 'npm'], ['host-package', 'pip']])
})
