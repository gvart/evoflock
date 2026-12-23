import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, statSync, symlinkSync, truncateSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { request } from 'node:http'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { CANVAS_DIR, canvases, copyCanvas, drawnBy, drawScript, drawUnit, isPicture, MAX_COPIES, MAX_COPIES_BYTES, MAX_COPY_FILES, prune, readCanvas, readCopy, wakeEnded, type Version } from '../src/canvas.ts'
import { canvasPath, canvasType } from '../src/canvas-serve.ts'
import { homeOp, quietCommand } from '../src/home-files.ts'
import { birth, checkDeath, startBirth } from '../src/lifecycle.ts'
import { readLives } from '../src/lives.ts'
import { EventLog } from '../src/log.ts'
import { Federation } from '../src/federation.ts'
import { Hosts } from '../src/pairing.ts'
import { agent } from './fixtures/agents.ts'
import { lifeWorld, T } from './fixtures/life.ts'
import { createBrain, makeWorld, PASSWORD, T0 } from './fixtures/seed.ts'
import { containerWorld } from './fixtures/container.ts'
import { addCreature, pathsOf } from '../src/creatures.ts'
import type { HelperEnv } from '../src/helper.ts'
import { localWeb } from '../src/local-web.ts'
import { hashPassword, startWeb } from '../src/web.ts'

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
  w.put('notes.txt')
  assert.equal(await w.copy(), null, 'no page yet')
  assert.equal(existsSync(w.dir), false)
  w.put('index.html', '<h1>hi</h1>'); w.put('a/b.js', 'let x')
  const v = (await w.copy())!
  assert.deepEqual(names(join(w.dir, v.id)), ['a/b.js', 'index.html', 'notes.txt'])
  assert.equal(readFileSync(join(w.dir, v.id, 'index.html'), 'utf8'), '<h1>hi</h1>')
  assert.equal(await w.copy(), null, 'nothing changed')
  w.put('index.html', '<h1>hello</h1>')
  const v2 = (await w.copy())!
  assert.deepEqual(w.index()!.versions.map((x) => x.id), [v.id, v2.id])
  // readable without rights inside, and closed around it
  assert.equal(statSync(join(w.dir, v2.id)).mode & 0o777, 0o755)
  assert.equal(statSync(join(w.dir, v2.id, 'a/b.js')).mode & 0o777, 0o644)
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
  assert.deepEqual(v.left, ['api_token.txt', 'big.bin'])
  // the canvas itself a link: nothing
  const x = world()
  mkdirSync(join(x.root, 'other')); writeFileSync(join(x.root, 'other', 'index.html'), 'x')
  symlinkSync(join(x.root, 'other'), join(x.c.home, 'canvas'))
  assert.equal(await x.copy(), null)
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

test('what runs as the creature says nothing about why, and reading leaves the times as they were', () => {
  const [cmd, args] = quietCommand({ uid: 60002, gid: 60002 }, { op: 'copy', home: '/h', project: 'canvas', first: 'index.html', maxBytes: 1, maxFiles: 1 })
  assert.equal(cmd, 'unshare')
  assert.ok(args.includes('--reuid=60002') && args.includes('--regid=60002') && args.includes('--clear-groups'))
  assert.match(args.join(' '), /mount -o remount,bind,noatime/)
  for (const s of [args.join(' '), homeOp.toString()]) assert.doesNotMatch(s, /owner|keeper|observ|monitor|watch|recorder|sensor|mirror|seen/i)
  assert.match(homeOp.toString(), /O_NOATIME/)
})

test('the picture is made by a passing unit without a network or rights, which reads the one copy; the browser keeps its own walls', () => {
  const a = drawUnit('/var/lib/keeper/canvas/7')
  const props = a.filter((x) => x.startsWith('--property=')).map((x) => x.slice(11))
  for (const p of ['DynamicUser=yes', 'PrivateNetwork=yes', 'ProtectHome=yes', 'ProtectSystem=strict', 'PrivateTmp=yes', 'NoNewPrivileges=yes', 'CapabilityBoundingSet=', 'BindReadOnlyPaths=/var/lib/keeper/canvas/7:/var/page', 'MemorySwapMax=0']) assert.ok(props.includes(p), p)
  for (const p of ['RuntimeMaxSec=', 'MemoryMax=', 'TasksMax=', 'TemporaryFileSystem=/var:ro']) assert.ok(props.some((x) => x.startsWith(p)), p)
  const script = drawScript({ dir: '/var/page', tmp: '/tmp', browser: '/usr/bin/chromium', ms: 1, width: 1280, height: 800 })
  assert.doesNotMatch(a.join(' ') + script, /RestrictNamespaces|no-sandbox|SystemCallFilter|MemoryDenyWriteExecute/)
  // the name is one the sensors take for a passing unit, and nothing in the unit's own words says what it is for
  assert.match(a.find((x) => x.startsWith('--unit='))!, /^--unit=run-u\d+$/)
  assert.doesNotMatch(a.find((x) => x.startsWith('--description='))!, /canvas|picture|keeper|observ/i)
})

const png = (w = 1280, h = 800) => { const b = Buffer.alloc(40); Buffer.from('89504e470d0a1a0a', 'hex').copy(b); b.writeUInt32BE(w, 16); b.writeUInt32BE(h, 20); return b }

test('after a wake has ended: a copy, then its picture; none while it is awake; a picture that fails holds nothing up', async () => {
  const a = world(), b = world()
  const log = new EventLog(join(a.c.keeperData, 'events.db')), logB = new EventLog(join(b.c.keeperData, 'events.db'))
  const ev = (l: EventLog, type: string, wakeId: number) => l.append({ at: T, wakeId, source: 'creature', type, payload: {} })
  const drawn: string[] = []
  let running = 0
  const tick = canvases({ all: () => [{ ...a.c, id: 1 }, { ...b.c, id: 2 }], now: () => T, draw: async (copy) => {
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
  await Promise.all([tick(), tick()])
  assert.deepEqual([a.index()!.versions[0]!.picture, b.index()!.versions[0]!.picture], [false, true])
  assert.ok(existsSync(join(b.dir, `${b.index()!.versions[0]!.id}.png`)))
  await tick()
  assert.equal(drawn.length, 2, 'no second try')
  // changed while asleep: not before the next wake has ended
  a.put('index.html', 'again')
  await tick()
  assert.equal(a.index()!.versions.length, 1)
  ev(log, 'wake-start', 2); ev(log, 'wake-end', 2)
  await tick()
  assert.equal(a.index()!.versions.length, 2)
})

test('without a browser there is a copy, no picture, and that is said', async () => {
  const w = world()
  new EventLog(join(w.c.keeperData, 'events.db')).append({ at: T, wakeId: 1, source: 'creature', type: 'wake-end', payload: {} })
  w.put('index.html')
  await canvases({ all: () => [{ ...w.c, id: 1 }], now: () => T, draw: null })()
  assert.equal(w.index()!.noBrowser, true)
  assert.equal(w.index()!.versions[0]!.picture, undefined)
})

test('it goes with the life: into the archive at its death, and a new life starts without', async () => {
  const { e, now } = lifeWorld()
  await birth(e, { lifespanDays: 1, mode: 'with' }, startBirth(e, { lifespanDays: 1, mode: 'with' }))
  mkdirSync(join(e.creatureHome, 'canvas'), { recursive: true })
  writeFileSync(join(e.creatureHome, 'canvas', 'index.html'), 'mine')
  await copyCanvas({ home: e.creatureHome, owner: me, keeperData: e.keeperData }, () => T)
  now.t = T + 86_400_000 + 1
  writeFileSync(join(e.dataDir, 'ended.json'), JSON.stringify({ at: now.t, wakeId: 7, lastWords: 'bye' }))
  assert.equal(checkDeath(e), 'died')
  const dest = readLives(e.keeperData)[0]!.archivePath!
  assert.equal(readFileSync(join(dest, 'canvas', 'index.html'), 'utf8'), 'mine')
  assert.equal(readCanvas(join(dest, 'canvas-copies'))!.versions.length, 1)
  assert.equal(existsSync(join(e.creatureHome, 'canvas')) || existsSync(join(e.keeperData, 'canvas')), false)
  // whatever is left of a canvas is not the next one's
  for (const d of [e.creatureHome, e.keeperData]) { mkdirSync(join(d, 'canvas')); writeFileSync(join(d, 'canvas', 'index.html'), 'old') }
  await birth(e, { lifespanDays: 1, mode: 'with' }, startBirth(e, { lifespanDays: 1, mode: 'with' }))
  assert.equal(existsSync(join(e.creatureHome, 'canvas')) || existsSync(join(e.keeperData, 'canvas')), false)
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
    const p = await get(`/api/canvas/picture?version=${s.v.id}`)
    assert.deepEqual([p.status, p.headers['content-type']], [200, 'image/png'])
    for (const bad of ['', '../events', '..%2f1', '1']) assert.equal((await get(`/api/canvas/picture?version=${bad}`)).status, 404)
    assert.equal((await get(`/api/canvas/file?version=${s.v.id}&path=index.html`)).status, 404, 'only between machines')
    const dest = join(s.k, 'lives', '1-moss')
    mkdirSync(dest, { recursive: true })
    renameSync(dir, join(dest, 'canvas-copies'))
    writeFileSync(join(s.k, 'lives.json'), JSON.stringify([{ ...LIFE, diedAt: T0, archivePath: dest }]))
    assert.equal((await body('/api/canvas')).versions.length, 1)
    assert.equal((await raw(s.w.base, await s.url())).status, 200)
  } finally { await s.w.close() }
})

test('a creature in a container here: its own canvas, and only what is complete is looked after', async () => {
  const c = containerWorld()
  const e = addCreature(c.roots.keeperData, T)
  c.host.prepare(e.id)
  const p = pathsOf(c.roots, e.id)
  writeFileSync(join(p.keeper, 'lives.json'), JSON.stringify([LIFE]))
  mkdirSync(join(p.home, 'canvas'), { recursive: true }); writeFileSync(join(p.home, 'canvas', 'index.html'), 'the second')
  const env = { creatureHome: p.home, owner: me, life: { keeperData: p.keeper } } as unknown as HelperEnv
  const all = drawnBy({ ids: () => [1, e.id, 9], envFor: (id) => (id === e.id ? env : id === 1 ? { ...env, life: undefined } as HelperEnv : null) })
  assert.deepEqual(all, [{ id: e.id, home: p.home, owner: me, keeperData: p.keeper }])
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
const draw = (html: string | null, ms = 15_000) => {
  const dir = mkdtempSync(join(tmpdir(), 'cv-page-')), tmp = mkdtempSync(join(tmpdir(), 'cv-tmp-'))
  if (html !== null) writeFileSync(join(dir, 'index.html'), html)
  writeFileSync(join(dir, 'm.js'), "document.body.style.background = 'rgb(10, 20, 30)'")
  try { return execFileSync(process.execPath, ['-'], { input: drawScript({ dir, tmp, browser: chromium, ms, width: 1280, height: 800 }), maxBuffer: 1e8 }) } finally { rmSync(tmp, { recursive: true, force: true }) }
}
test('a page becomes a picture of 1280 by 800, its modules running; an empty, missing or endless one becomes none', { skip: !existsSync(chromium) && 'no Chromium here', timeout: 120_000 }, () => {
  const good = draw('<script type="module" src="m.js"></script>')
  assert.ok(isPicture(good))
  assert.ok(draw('<script>if (innerWidth === 1280 && innerHeight === 800) document.write("<h1>of that size from the first line</h1>")</script>').length > 0)
  assert.equal(draw('').length, 0)
  assert.equal(draw(null).length, 0)
  const t = Date.now()
  assert.equal(draw('<h1>x</h1><script>for (;;);</script>', 4000).length, 0)
  assert.ok(Date.now() - t < 30_000)
})
