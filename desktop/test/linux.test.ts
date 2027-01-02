import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Kept, Run } from '../src/here.ts'
import { fitsLinux, InLinux, LIMA, limaUrl, limaYaml } from '../src/linux.ts'

const GB = 1024 ** 3
/** A Mac with a pretended Lima, whose Linux is `is`. */
function world(o: { kept?: Kept; sha?: string; create?: number; install?: number; as?: 'place'; /** it starts, but does not say so, until what is in it was brought up to date */ mute?: boolean; /** what GitHub answers to each try */ fetch?: (n: number, from: string | null, signal: AbortSignal) => Response; silent?: number; /** its first start ends without a word, though it runs */ quiet?: boolean } = {}) {
  const source = mkdtempSync(join(tmpdir(), 'linux-')), home = mkdtempSync(join(tmpdir(), 'home-'))
  for (const p of ['deploy', 'engine', 'keeper']) { mkdirSync(join(source, p)); writeFileSync(join(source, p, 'a'), p) }
  const is = { linux: null as string | null, up: false, install: o.install ?? 0, fetched: 0, mended: false }
  const calls: string[][] = [], sent: string[] = [], yamls: string[] = [], name = o.as ?? 'house'
  let kept: Kept | null = o.kept ?? null
  const ok = (out = '') => ({ code: 0, out, err: '' }), no = (code = 1) => ({ code, out: '', err: 'no' })
  const run: Run = async (cmd, a, x = {}) => {
    if (cmd === '/usr/bin/tar') {
      if (a[0] === '-xzf') { mkdirSync(join(a[3]!, 'bin')); writeFileSync(join(a[3]!, 'bin', 'limactl'), '') }
      else assert.equal(x.env?.COPYFILE_DISABLE, '1')
      return ok()
    }
    assert.equal(x.env?.LIMA_HOME, join(home, '.evoflock', 'linux'))
    const [verb] = a.slice(1)
    if (verb === 'list') return ok(is.linux ? `house Broken\nplace Broken\n`.replace(`${name} Broken`, `${name} ${is.linux}`) : '')
    calls.push(a.slice(1))
    if (verb === 'create') { yamls.push(readFileSync(a.at(-1)!, 'utf8')); if (o.create) return no(o.create); is.linux = 'Stopped' }
    if (verb === 'start' && o.mute && kept?.hash && !is.mended) { is.linux = 'Running'; return no() }
    if (verb === 'start' && o.quiet && !kept?.hash) { is.linux = 'Running'; return no() }
    if (verb === 'start') { is.linux = 'Running'; is.up = kept?.hash !== undefined }
    if (verb === 'stop') { is.linux = 'Stopped'; is.up = false }
    if (a.includes('is-active')) return is.up ? ok('active') : no(3)
    if (verb === 'shell') { sent.push(x.send ?? await x.later?.text() ?? ''); if (is.install) return no(is.install); is.up = true; is.mended = sent.length > 1 }
    return ok()
  }
  const file = Buffer.from('lima')
  const l = new InLinux({
    ...(o.as ? { as: o.as } : {}), run, source, home, env: {}, arch: 'arm64', cpus: 10, memory: 16 * GB, sha256: o.sha ?? createHash('sha256').update(file).digest('hex'),
    fetch: async (_url, init) => { const n = ++is.fetched; return o.fetch?.(n, new Headers(init?.headers).get('range'), init!.signal!) ?? new Response(file) }, ...(o.silent ? { silent: o.silent } : {}), freePort: async (n) => n + 1,
    kept: { get: () => kept, set: (k) => { kept = k } }, changed: () => {}, answers: async () => is.up, wait: async () => {},
  })
  return { l, is, calls, sent, yamls, source, home, kept: () => kept, verbs: () => calls.splice(0).map((c) => c[0]) }
}

test('it fits a Mac with macOS 13 or later and 8 GB of memory', () => {
  assert.ok(fitsLinux('darwin', 'arm64', '25.1.0', 8 * GB) && fitsLinux('darwin', 'x64', '22.0.0', 16 * GB))
  assert.ok(!fitsLinux('darwin', 'arm64', '21.6.0', 16 * GB) && !fitsLinux('darwin', 'arm64', '25.0.0', 4 * GB) && !fitsLinux('linux', 'x64', '25.0.0', 16 * GB))
  assert.match(limaUrl('x64'), new RegExp(`v${LIMA.version}/lima-${LIMA.version}-Darwin-x86_64`))
})

test('the first start makes the Linux and installs the house in it; the next one only starts it; a newer app brings it up to date', async () => {
  const w = world()
  assert.equal(await w.l.up(), true)
  assert.deepEqual(w.verbs(), ['create', 'start', 'copy', 'shell'])
  const k = w.kept()!
  assert.deepEqual([k.way, k.port, k.boardPort, k.shared], ['linux', 8481, 8444, false])
  assert.equal(w.sent[0]!.split('\n').filter((x) => x.startsWith('scrypt$')).length, 2)
  assert.ok(!w.sent[0]!.includes(k.key), 'only hashes go in')
  assert.equal(await w.l.up(), true)
  assert.deepEqual(w.verbs(), [])
  await w.l.stop()
  assert.equal(await w.l.up(), true)
  assert.deepEqual(w.verbs(), ['stop', 'start'])
  writeFileSync(join(w.source, 'keeper', 'a'), 'newer')
  assert.equal(await w.l.up(), true)
  assert.deepEqual(w.verbs(), ['copy', 'shell'])
  assert.equal(w.is.fetched, 1)
  assert.equal(w.kept()!.key, k.key)
})

test('a download that breaks off, or goes silent, goes on where it was', async () => {
  const asked: (string | null)[] = []
  const some = (text: string, end: (c: ReadableStreamDefaultController<Uint8Array>) => void, status = 200) => new Response(new ReadableStream({ start(c) { c.enqueue(Buffer.from(text)); setTimeout(() => end(c), 5) } }), { status })
  const w = world({ silent: 40, fetch: (n, from, signal) => {
    asked.push(from)
    if (n === 1) return some('li', (c) => c.error(new Error('terminated')))
    if (n === 2) return some('m', (c) => signal.addEventListener('abort', () => c.error(signal.reason)), 206)
    return some('a', (c) => c.close(), 206)
  } })
  assert.equal(await w.l.up(), true)
  assert.deepEqual(asked, [null, 'bytes=2-', 'bytes=3-'])
  // a server that gives all of it again is not added to what was there
  const again = world({ silent: 40, fetch: (n) => (n === 1 ? some('li', (c) => c.error(new Error('terminated'))) : some('lima', (c) => c.close())) })
  assert.equal(await again.l.up(), true)
  const gone = world({ silent: 40, fetch: () => new Response('', { status: 404 }) })
  assert.equal(await gone.l.up(), false)
  assert.equal(gone.is.fetched, 1)
})

test('no folder of the Mac is in it, and only the port of its page leads out', () => {
  const y = JSON.parse(limaYaml({ port: 8480, boardPort: 8443, shared: false }, { cpus: 8, memory: 16 * GB }))
  assert.equal(y.base, 'template:_images/debian-13', 'the whole template mounts the home folder')
  assert.deepEqual([y.mounts, y.ssh.forwardAgent, y.memory, y.cpus], [[], false, '4GiB', 4])
  assert.deepEqual(y.portForwards.map((f: { hostIP?: string; ignore?: boolean }) => f.hostIP ?? f.ignore), ['127.0.0.1', true])
})

test('what broke off goes on, and what is not the right file is never run', async () => {
  const bad = world({ sha: 'x' })
  assert.equal(await bad.l.up(), false)
  assert.ok(!existsSync(join(bad.home, '.evoflock', `lima-${LIMA.version}`)))
  assert.match(bad.l.state.trouble!.log!, /not what it should be/)
  const none = world({ create: 1 })
  assert.equal(await none.l.up(), false)
  assert.equal(none.kept(), null, 'Docker can still be chosen')
  const w = world({ install: 1 })
  assert.equal(await w.l.up(), false)
  w.verbs(); w.is.install = 0
  assert.equal(await w.l.up(), true)
  assert.deepEqual(w.verbs(), ['copy', 'shell'])
})

test('a house that is gone is not replaced by an empty one, unless all of it was taken away', async () => {
  const w = world()
  await w.l.up()
  w.is.linux = null; w.is.up = false
  assert.equal(await w.l.up(), false)
  assert.match(w.l.state.trouble!.words, /gone/)
  rmSync(join(w.home, '.evoflock'), { recursive: true })
  assert.equal(await w.l.up(), true)
})

test('it is opened to other computers, and closed again', async () => {
  const w = world()
  await w.l.up(); w.verbs()
  assert.equal(await w.l.share(true), true)
  const edit = w.calls.find((c) => c[0] === 'edit')!.at(-1)!
  assert.match(edit, /"hostPort":8481,"hostIP":"0\.0\.0\.0"/); assert.match(edit, /"guestPort":8444/)
  assert.deepEqual(w.verbs(), ['stop', 'edit', 'start'])
  assert.equal(await w.l.share(false), true)
  assert.equal(w.kept()!.shared, false)
})

test('a place joins a house elsewhere in a Linux of its own, is brought up to date without it, and can go to another house', async () => {
  const w = world({ as: 'place' }), to = (n: number) => ({ observatory: `http://192.168.1.${n}:8080`, url: '192.168.1.5', name: 'My Mac', code: async () => `CODE-${n}` })
  const install = () => w.calls.filter((c) => c.includes('sudo')).at(-1)!
  assert.equal(await w.l.up(), false)
  assert.deepEqual([w.verbs(), w.kept()], [[], null], 'without a house nothing is made')
  assert.equal(await w.l.up(to(2)), true)
  assert.deepEqual(install().slice(-4), ['join', 'http://192.168.1.2:8080', 'https://192.168.1.5:8445', 'My Mac'])
  assert.equal(w.sent[0], 'CODE-2\n')
  assert.deepEqual(JSON.parse(w.yamls[0]!).portForwards.map((f: { guestPort?: number; hostPort?: number }) => [f.guestPort, f.hostPort]), [[8444, 8445], [undefined, undefined]], 'only its agent can be reached')
  assert.deepEqual([w.kept()!.joined, w.kept()!.port], ['http://192.168.1.2:8080', 8445])
  await assert.rejects(w.l.share(false))
  w.verbs()
  assert.equal(await w.l.up(), true)
  assert.ok(!w.calls.some((c) => c.includes('sudo')))
  writeFileSync(join(w.source, 'keeper', 'a'), 'newer')
  assert.equal(await w.l.up(), true)
  assert.equal(install().at(-1), 'update')
  assert.equal(await w.l.up(to(3)), true)
  assert.deepEqual([install().at(-3), w.kept()!.joined], ['http://192.168.1.3:8080', 'http://192.168.1.3:8080'])
})

test('a Linux from 0.5.0, which does not come up again after a stop, is mended by a newer app', async () => {
  const w = world({ mute: true })
  assert.equal(await w.l.up(), true)
  await w.l.stop(); w.verbs()
  assert.equal(await w.l.up(), false, 'the same app has nothing to mend it with')
  await w.l.stop(); w.verbs()
  writeFileSync(join(w.source, 'keeper', 'a'), 'newer')
  assert.equal(await w.l.up(), true)
  assert.deepEqual(w.verbs(), ['start', 'copy', 'shell', 'stop', 'start'])
})

test('a Mac that slept during the first start goes on where it was: the Linux runs, though its start never said so', async () => {
  const w = world({ quiet: true })
  assert.equal(await w.l.up(), true)
  assert.deepEqual(w.verbs(), ['create', 'start', 'copy', 'shell', 'stop', 'start'])
})
