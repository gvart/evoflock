import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { findDocker, fingerprint, freePort, Here, LABEL, OLD, runArgs, unfit, VOLUME, type Kept, type Run } from '../src/here.ts'

const source = () => { const d = mkdtempSync(join(tmpdir(), 'house-')); for (const p of ['deploy', 'engine', 'keeper']) { mkdirSync(join(d, p, 'node_modules'), { recursive: true }); writeFileSync(join(d, p, 'a.ts'), p) } return d }

/** A computer with a pretended docker: `is` is what there is, and every command is written down. */
function world(o: { /** KB left on Docker's disk */ free?: () => number; /** what is told to `exec` */ told?: string[]; as?: 'place'; refuses?: boolean; info?: object | string; kept?: Kept; build?: number; ends?: boolean; platform?: NodeJS.Platform; docker?: boolean; /** a house of the app when it was called Wren */ old?: boolean; volume?: string; /** Docker's newer builder is broken or not there */ noBuildx?: boolean; context?: string; says?: string } = {}) {
  const is = { up: false, made: null as string | null, image: new Set<string>(), awake: typeof o.info !== 'string', said: '', old: o.old === true }
  let env: Record<string, string> = {}
  const calls: string[][] = [], steps: string[] = []
  let kept: Kept | null = o.kept ?? null
  const ok = (out = '') => ({ code: 0, out, err: '' }), no = (err = 'no') => ({ code: 1, out: '', err })
  const run: Run = async (cmd, a, x = {}) => {
    if (x.signal?.aborted) return { code: null, out: '', err: 'aborted' }
    if (!/docker(\.exe)?$/.test(cmd)) { calls.push([cmd, ...a]); is.awake = true; return ok() }
    if (a[0] === 'info') return is.awake ? ok(JSON.stringify(typeof o.info === 'object' ? o.info : { OSType: 'linux', MemTotal: 8e9 })) : no(String(o.info))
    if (a[0] === 'buildx') return o.noBuildx ? no('fork/exec docker-buildx: no such file or directory') : ok('v0.30')
    if (a[0] === 'context') return ok(`${o.context ?? 'default'}\n`)
    if (a[0] === 'build') env = x.env ?? {}
    if (a[0] !== 'logs' && !(a[1] === 'inspect')) calls.push(a)
    if (a[0] === 'volume') return o.old ? ok('ok') : no(o.volume ?? 'Error response from daemon: get wren-house: no such volume')
    if (a.at(-1) === OLD.name) {
      if (a[0] === 'rm') { is.old = false; return ok() }
      if (a[0] === 'stop') return ok()
      return is.old && a[3]!.includes(OLD.label) ? ok('true abc.8481.alone.k\n') : no()
    }
    if (a[0] === 'desktop') { is.awake = true; return ok() }
    if (a[0] === 'image' && a[1] === 'inspect') return is.image.has(a.at(-1)!) ? ok('ok') : no()
    if (a[0] === 'build') { x.line?.('#1 fetching'); if (o.build) return no(o.says ?? 'boom'); is.image.add(a[a.indexOf('-t') + 1]!); return ok() }
    if (a[0] === 'run') { is.made = a.find((v) => v.startsWith(LABEL))!.split('=')[1]!; is.up = !o.ends; return ok() }
    if (a[0] === 'start') { is.up = true; return ok() }
    if (a[0] === 'stop') { is.up = false; return ok() }
    if (a[0] === 'rm') { is.made = null; is.up = false; return ok() }
    if (a[0] === 'container') return is.made === null ? no() : a[3]!.includes('RestartCount') ? ok(`${is.up} ${o.ends ? 3 : 0} 2026-12-24T00:00:00Z`) : ok(`${is.up} ${is.made}\n`)
    if (a[0] === 'exec' && a[2] === 'df') return ok(`Filesystem 1024-blocks Used Available Capacity Mounted on\n/dev/vda1 61202244 1 ${o.free?.() ?? 9e6} 60% /house`)
    if (a[0] === 'exec') { o.told?.push(x.send!); return o.refuses ? no('that code is not right') : ok('paired') }
    if (a[0] === 'restart') return ok()
    if (a[0] === 'logs') { x.line?.('it broke'); return ok(o.as ? '== open\n== ready' : is.said) }
    if (a[0] === 'image' && a[1] === 'ls') return ok([...is.image].join('\n'))
    if (a[0] === 'image' && a[1] === 'rm') { is.image.delete(a[2]!); return ok() }
    throw new Error(a.join(' '))
  }
  let looks = 0
  const src = source()
  const here = new Here({
    ...(o.as ? { as: o.as } : {}), run, platform: o.platform ?? 'linux', env: { PATH: '/bin', HOME: '/home/me' }, source: src, timeZone: 'Europe/Berlin', kept: { get: () => kept, set: (k) => { kept = k } },
    changed: () => { const s = here.state.step; if (s && s !== steps.at(-1)) steps.push(s) }, exists: (p) => (o.docker === false ? false : /docker(\.exe)?$|Docker\.app$|homebrew[\\/]bin[\\/]colima$/.test(p)), freePort: async (n) => n + 1, wait: async () => {},
    answers: async () => { if (!is.up) return false; looks++; is.said = ['== folders\n== runtime', '== bodies\n#5 fetching', '== open'][looks - 1] ?? ''; return looks > 3 },
  })
  return { here, is, buildEnv: () => env, calls, steps, src, kept: () => kept, again: () => { looks = 3; calls.length = 0; steps.length = 0 } }
}
const verbs = (calls: string[][]) => calls.map((c) => c.slice(0, c[0] === 'image' ? 2 : 1).join(' '))

test('a house made from other parts than the app has is old, until it was brought up to date', async () => {
  const w = world()
  assert.equal(await w.here.isOld(), false, 'there is none')
  await w.here.up()
  assert.equal(await w.here.isOld(), false)
  writeFileSync(join(w.src, 'keeper', 'a.ts'), 'newer')
  assert.equal(await w.here.isOld(), true)
  w.again()
  await w.here.up()
  assert.equal(await w.here.isOld(), false)
})

test('an update without enough room on Docker’s disk is refused before anything is changed', async () => {
  let free = 9e6
  const w = world({ free: () => free })
  await w.here.up()
  writeFileSync(join(w.src, 'keeper', 'a.ts'), 'newer')
  free = 3_200_000
  w.again()
  assert.equal(await w.here.up(), false)
  assert.match(w.here.state.trouble!.words, /only 3\.2 GB free, and an update needs 5 GB.*Nothing was changed/)
  assert.ok(!verbs(w.calls).some((v) => ['build', 'stop', 'rm', 'run'].includes(v)), 'the house goes on')
  free = 5_000_000
  assert.equal(await w.here.up(), true)
})

test('the first start builds the house, starts it, and follows it until its page answers', async () => {
  const w = world()
  assert.equal(await w.here.up(), true)
  assert.deepEqual(w.steps, ['look', 'parts', 'start', 'runtime', 'bodies', 'open', 'ready'])
  assert.deepEqual(verbs(w.calls).slice(0, 2), ['build', 'run'])
  assert.equal(w.here.origin, 'http://127.0.0.1:8481')
  assert.ok(w.kept()!.key.length >= 32)
  const args = w.calls.find((c) => c[0] === 'run')!
  assert.ok(args.includes('127.0.0.1:8481:8080'), 'only this computer reaches it')
  assert.ok(!args.join(' ').includes(w.kept()!.key), 'the key is on no command line, only its hash')
})

test('the next start leaves alone what runs, starts what was stopped, and makes it anew only when it is another version', async () => {
  const w = world()
  await w.here.up()
  w.again()
  assert.equal(await w.here.up(), true)
  assert.deepEqual(verbs(w.calls).filter((v) => v !== 'image ls'), [])
  await w.here.stop()
  w.again()
  await w.here.up()
  assert.deepEqual(verbs(w.calls).filter((v) => v !== 'image ls'), ['start'])
  const before = w.kept()
  writeFileSync(join(w.src, 'keeper', 'a.ts'), 'newer')
  w.again()
  await w.here.up()
  await new Promise((r) => setTimeout(r, 5))
  assert.deepEqual(verbs(w.calls), ['exec', 'build', 'stop', 'rm', 'run', 'image ls', 'image rm'], 'built while the old one still runs')
  assert.deepEqual(w.kept(), before)
  assert.equal(w.is.image.size, 1)
})

test('a house from when the app was called Wren gets the new names, and everybody in it stays', async () => {
  const w = world({ old: true, kept: { key: 'k', port: 8481, shared: false, boardPort: 8444 } })
  assert.equal(await w.here.up(), true)
  assert.deepEqual(verbs(w.calls).slice(0, 4), ['build', 'stop', 'rm', 'run'], 'built while the old one still runs')
  assert.equal(w.is.old, false)
  const args = w.calls.find((c) => c[0] === 'run')!
  assert.ok(args.includes(`${OLD.volume}:/house`) && args.includes('evoflock') && args.includes('127.0.0.1:8481:8080'))
  const doubt = world({ volume: 'Cannot connect to the Docker daemon' })
  assert.equal(await doubt.here.up(), false, 'no empty house takes its place')
  assert.ok(!verbs(doubt.calls).includes('run'))
})

test('sharing it opens it to the network, and is taken back when that fails', async () => {
  const w = world()
  await w.here.up()
  w.again()
  assert.equal(await w.here.share(true), true)
  const args = w.calls.find((c) => c[0] === 'run')!
  assert.ok(args.includes('0.0.0.0:8481:8080') && args.includes('0.0.0.0:8444:8444') && args.includes('BOARD_FED_PORT=8444'))
  const bad = world({ ends: true, kept: { key: 'k', port: 1, boardPort: 2, shared: false } })
  assert.equal(await bad.here.share(true), false)
  assert.equal(bad.kept()!.shared, false)
})

test('it says plainly what is in the way', async () => {
  const why = async (w: ReturnType<typeof world>) => { assert.equal(await w.here.up(), false); return w.here.state.trouble! }
  assert.equal((await why(world({ docker: false }))).why, 'missing')
  assert.equal((await why(world({ info: 'permission denied while trying to connect' }))).why, 'denied')
  assert.match((await why(world({ info: 'Cannot connect to the Docker daemon' }))).words, /systemctl start docker/)
  assert.match((await why(world({ info: { OSType: 'windows' } }))).words, /Linux containers/)
  assert.match((await why(world({ info: { OSType: 'linux', MemTotal: 1e9 } }))).words, /memory/)
  const built = await why(world({ build: 1 }))
  assert.deepEqual([built.why, built.log], ['failed', '#1 fetching'])
  assert.match((await why(world({ ends: true }))).log!, /it broke/)
  assert.equal(unfit({ OSType: 'linux', MemTotal: 8e9, SecurityOptions: ['name=rootless'] })?.why, 'kind')
})

test('on a Mac and on Windows it starts Docker itself', async () => {
  const mac = world({ platform: 'darwin', info: 'Cannot connect' })
  assert.equal(await mac.here.up(), true)
  assert.deepEqual(mac.calls[0], ['/usr/bin/open', '-g', '-a', 'Docker'])
  const win = world({ platform: 'win32', info: 'Cannot connect' })
  assert.equal(await win.here.up(), true)
  assert.deepEqual(win.calls[0], ['desktop', 'start', '--detach'])
})

test('Colima that is in use is started, not a Docker Desktop that is only installed', async () => {
  for (const [context, args] of [['colima', ['start']], ['colima-work', ['start', 'work']]] as const) {
    const w = world({ platform: 'darwin', info: 'Cannot connect', context })
    assert.equal(await w.here.up(), true)
    assert.deepEqual(w.calls[0], [join('/opt/homebrew/bin', 'colima'), ...args])
  }
})

test('without the newer builder the older one builds the house', async () => {
  const w = world({ noBuildx: true })
  assert.equal(await w.here.up(), true)
  const old = w.calls.find((c) => c[0] === 'build')!
  assert.ok(!old.includes('--load') && !old.some((a) => a.startsWith('--progress')))
  assert.equal(w.buildEnv().DOCKER_BUILDKIT, '0')
  const n = world()
  await n.here.up()
  assert.ok(n.calls.find((c) => c[0] === 'build')!.includes('--load'))
  assert.equal(n.buildEnv().DOCKER_BUILDKIT, undefined)
  // the internet is named only where it is the reason
  const words = async (says: string) => { const b = world({ build: 1, says }); await b.here.up(); return b.here.state.trouble!.words }
  assert.match(await words('dial tcp: lookup registry-1.docker.io: no such host'), /internet/)
  assert.doesNotMatch(await words('unknown flag: --load'), /internet/)
})

test('giving up ends it without a complaint', async () => {
  const w = world()
  const going = w.here.up()
  w.here.cancel()
  assert.equal(await going, false)
  assert.deepEqual([w.here.state.trouble, w.here.state.step], [null, null])
})

test('docker is found where a Mac keeps it, though the app has no PATH of a terminal', () => {
  assert.equal(findDocker('darwin', { PATH: '/usr/bin', HOME: '/Users/me' }, (p) => p === join('/Users/me/.orbstack/bin', 'docker')), join('/Users/me/.orbstack/bin', 'docker'))
  assert.equal(findDocker('linux', {}, () => false), null)
})

test('a house is known by all that it is made from, but not by what is only there for tests', () => {
  const d = source(), a = fingerprint(d)
  writeFileSync(join(d, 'keeper', 'node_modules', 'x'), '1')
  mkdirSync(join(d, 'engine', 'test')); writeFileSync(join(d, 'engine', 'test', 'x'), '1')
  assert.equal(fingerprint(d), a)
  writeFileSync(join(d, 'deploy', 'b'), '1')
  assert.notEqual(fingerprint(d), a)
})

test('a free port is found, and the house is run as its start script needs it', async () => {
  assert.equal(await freePort(10, async (p) => p > 12), 13)
  const args = runArgs({ key: 'k', port: 8480, shared: false, boardPort: 8443 }, { image: 'i', hash: 'h', timeZone: 'UTC', passwordHash: 'p', keyHash: 'q', volume: VOLUME })
  const entry = readFileSync(join(import.meta.dirname, '../../deploy/house/house-entry.sh'), 'utf8')
  assert.match(entry, /\/house\/\$d/)
  for (const a of ['--privileged', 'evoflock-house:/house', 'WEB_APP_KEY_HASH=q', 'AROUND_HOST=host.docker.internal']) assert.ok(args.includes(a), a)
  // programs of extensions: off with its reason only in a home on Windows, where the closed box was never tried
  const on = (platform: NodeJS.Platform) => runArgs({ key: 'k', port: 8480, shared: false, boardPort: 8443 }, { image: 'i', hash: 'h', timeZone: 'UTC', passwordHash: 'p', keyHash: 'q', volume: VOLUME, platform }).includes('EXTENSION_PROGRAMS=untried')
  assert.deepEqual([on('win32'), on('darwin'), on('linux'), args.some((a) => a.startsWith('EXTENSION_PROGRAMS'))], [true, false, false, false])
  assert.ok(!args.some((a) => a.includes('docker.sock')), 'the computer’s own Docker is not given to it')
})

test('a place joins a house elsewhere beside whatever house is here, and starts again without it', async () => {
  const told: string[] = [], w = world({ as: 'place', told }), to = { observatory: 'http://192.168.1.2:8080', url: '192.168.1.5', name: 'My PC', code: async () => 'CODE' }
  assert.equal(await w.here.up(), false)
  assert.equal(w.kept(), null, 'without a house nothing is made')
  assert.equal(await w.here.up(to), true)
  const args = w.calls.find((c) => c[0] === 'run')!
  assert.ok(args.includes('0.0.0.0:8445:8444') && args.includes('evoflock-place:/house') && args.includes('EVOFLOCK_AS=place'))
  assert.equal(args.filter((a) => a === '-p').length, 1, 'only its agent can be reached')
  assert.deepEqual(w.calls.find((c) => c[0] === 'exec'), ['exec', '-i', 'evoflock-place', 'observatory-entry', 'pair', 'http://192.168.1.2:8080', 'https://192.168.1.5:8445', 'My PC'])
  assert.deepEqual(told, ['CODE\n'])
  assert.equal(w.kept()!.joined, 'http://192.168.1.2:8080')
  assert.ok(!w.calls.some((c) => c.includes(OLD.name) || c.at(-1) === 'evoflock'), 'a house here is left alone')
  w.again()
  assert.equal(await w.here.up(), true)
  assert.deepEqual(verbs(w.calls).filter((v) => v !== 'image ls'), [])
})

test('a place that the house refuses is none', async () => {
  const w = world({ as: 'place', refuses: true })
  assert.equal(await w.here.up({ observatory: 'http://192.168.1.2:8080', url: '192.168.1.5', name: 'My PC', code: async () => 'CODE' }), false)
  assert.match(w.here.state.trouble!.words, /did not take/)
  assert.equal(w.kept()!.hash, undefined, 'the next start of the app does not bring it up')
})
