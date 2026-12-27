// The packed app, as a person installs it, starts here and shows an observatory. Its fuses shut out Playwright's own way
// in, so it is looked at through Chromium's port. The observatory is a few lines: test/app.it.ts has the real one.
//   APP=dist/linux-unpacked/evoflock-desktop npm run test:packed
// HOUSE=1 also presses "On this computer". That makes a house here, or an unfinished one its own, so only on a machine for tests:
// on Linux with Docker the real one is built and somebody is born there; elsewhere the app has to say what is missing.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { createServer } from 'node:http'
import { connect, createServer as tcp, type AddressInfo } from 'node:net'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { chromium, type Browser, type Page } from 'playwright-core'

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
async function until<T>(what: string, fn: () => T | undefined | Promise<T | undefined>, tries = 300): Promise<T> {
  for (let i = 0; i < tries; i++) { const v = await fn(); if (v) return v; await wait(200) }
  throw new Error(`never: ${what}`)
}

type Started = { data: string; page: (part: string) => Promise<Page>; ended: () => boolean }
/** Starts the packed app, with nothing kept unless `data` has it, and ends it after `work`. */
async function withApp(work: (a: Started) => Promise<void>, data = mkdtempSync(join(tmpdir(), 'desk-packed-'))): Promise<void> {
  assert.ok(process.env.APP, 'APP names the packed program')
  rmSync(join(data, 'DevToolsActivePort'), { force: true }) // of the start before
  const said: string[] = []
  const app = spawn(resolve(process.env.APP), [`--user-data-dir=${data}`, '--remote-debugging-port=0', ...(process.platform === 'linux' ? ['--no-sandbox'] : [])], { stdio: 'pipe' })
  app.stdout.on('data', (d) => said.push(String(d)))
  app.stderr.on('data', (d) => said.push(String(d)))
  let ended = false
  app.on('exit', () => { ended = true })
  let browser: Browser | undefined
  try {
    const debug = await until('its debugging port', () => {
      assert.ok(!ended, 'the app ended by itself')
      try { return readFileSync(join(data, 'DevToolsActivePort'), 'utf8').split('\n')[0] } catch { return undefined }
    })
    browser = await chromium.connectOverCDP(`http://127.0.0.1:${debug}`)
    await work({ data, ended: () => ended, page: (part) => until(`a window with ${part}`, () => browser!.contexts().flatMap((c) => c.pages()).find((p) => p.url().includes(part))) })
  } catch (err) { console.error(said.join('')); console.error('what failed:', err); throw err } finally {
    await browser?.close().catch(() => {})
    app.kill()
    for (let i = 0; i < 100 && !ended; i++) await wait(100)
    if (!ended) app.kill('SIGKILL')
  }
}
type Api = (method: string, path: string, body?: unknown) => Promise<{ status: number; body: Record<string, any> }>
/** This computer becomes a place of the house on it, as it would of one elsewhere. */
async function joins({ data, page }: Pick<Started, 'data' | 'page'>, main: Page, api: Api, kind: string): Promise<void> {
  await main.evaluate(() => (window as unknown as { wrenApp: { addComputer(): Promise<void> } }).wrenApp.addComputer())
  const own = await page('#join'), from = Date.now()
  type Desk = { desk: { call(what: string): Promise<{ ok: boolean; error?: string }> } }
  const placed = await own.evaluate(() => (window as unknown as Desk).desk.call('placeHere'))
  if (!placed.ok) console.error((await own.evaluate(() => (window as unknown as Desk).desk.call('state')) as { value?: { place?: { trouble?: { log?: string } } } }).value?.place?.trouble?.log)
  assert.ok(placed.ok, placed.error)
  console.log(`a place of the house after ${Math.round((Date.now() - from) / 1000)} s`)
  const { here, place } = JSON.parse(readFileSync(join(data, 'houses.json'), 'utf8'))
  assert.deepEqual([here.shared, place.joined.endsWith(`:${here.port}`), typeof place.hash], [true, true, 'string'])
  const quiet: Api = (...a) => api(...a).catch((e: Error) => ({ status: 0, body: { error: e.message } })) // its page is loaded again meanwhile
  // what kind of place it is comes with a question of its own, a moment after it is seen
  const there = await until('the house sees it, and what it is', async () => (await quiet('GET', '/api/environments')).body.environments?.find((e: { here: boolean; status: string; kind: string | null }) => !e.here && e.status === 'online' && e.kind !== null), 300)
  assert.equal(there.kind, kind)
}
async function shot(p: Page, name: string) {
  if (!process.env.SHOTS) return
  mkdirSync(process.env.SHOTS, { recursive: true })
  await p.screenshot({ path: join(process.env.SHOTS, `${name}-${process.platform}.png`) }).catch((err: Error) => console.error('no picture:', err.message))
}

test('the packed app starts, finds the observatory, and shows who lives there', { timeout: 150_000 }, async () => {
  const written: string[] = []
  const now = { at: 10, timeZone: 'Europe/Berlin', paused: false, alerts: [], goals: [{ status: 'active', text: 'Draws a bird' }], message: null }
  const obs = createServer((q, r) => {
    const json = (v: unknown) => { r.setHeader('content-type', 'application/json'); r.end(JSON.stringify(v)) }
    if (q.url === '/') { r.setHeader('content-type', 'text/html'); r.setHeader('x-evoflock-version', '99.0.0'); r.end('<title>Observatory</title><h1>Here</h1>') }
    else if (q.url === '/api/creatures') json({ creatures: [{ id: 1, name: 'Alba', alive: true, awake: true, mode: 'with' }] })
    else if (q.url === '/api/unread') json({ talk: { byCreature: {} } })
    else if (q.url === '/api/c/1/now') json(now)
    else if (q.url === '/api/c/1/messages') json({ messages: [] })
    else if (q.url === '/api/c/1/command') { written.push(q.headers.origin ?? 'no origin'); json({ ok: true }) }
    else { r.statusCode = 404; r.end('{}') }
  }).listen(0, '127.0.0.1')
  const port = await until('a port', () => (obs.address() as AddressInfo | null)?.port)
  try {
    await withApp(async ({ data, page }) => {
      const first = await page('connect.html')
      await first.click('#to-address')
      await first.fill('#address', `127.0.0.1:${port}`)
      await first.click('#go')
      const main = await page(`127.0.0.1:${port}`)
      // the page is the one that was packed, not that of the observatory; the few lines above know nothing of a setup, and it says so
      await main.waitForSelector('#in:not([hidden])')
      assert.equal(await main.locator('script[src="app.js"]').count(), 1)
      assert.equal(await main.getByText('Here', { exact: true }).count(), 0)
      await shot(main, 'packed')
      // what the app was told is on the disk, so the next start knows it
      assert.equal(JSON.parse(readFileSync(join(data, 'app.json'), 'utf8')).origin, `http://127.0.0.1:${port}`)
      assert.deepEqual(written, []) // looking changes nothing
    })
  } finally { obs.closeAllConnections(); obs.close() }
})

test('"On this computer" makes a house here and opens it, or says what is missing', { skip: process.env.HOUSE !== '1' && 'HOUSE=1 on a machine for tests', timeout: 25 * 60_000 }, async () => {
  await withApp(async ({ data, page, ended }) => {
    const first = await page('connect.html')
    await first.click('#to-here')
    if (process.platform !== 'linux') {
      await first.waitForSelector('#here-trouble:not([hidden])', { timeout: 200_000 })
      console.log(await first.textContent('#here-what'), '|', await first.textContent('#here-words'))
      await shot(first, 'house')
      return
    }
    // a line now and then for who waits for it
    let line = ''
    const main = await (async () => {
      for (const from = Date.now(); Date.now() - from < 20 * 60_000; await wait(2000)) {
        assert.ok(!ended(), 'the app ended by itself')
        if (first.url().startsWith('http://127.0.0.1:')) return first
        const now = await first.evaluate(() => ({ at: document.querySelector('#here-steps [aria-current]')?.textContent, bad: document.querySelector<HTMLElement>('#here-trouble')?.hidden ? '' : document.querySelector('#here-trouble')?.textContent })).catch(() => null)
        assert.ok(!now?.bad, now?.bad ?? '')
        if (now?.at && now.at !== line) { line = now.at; console.log(`${Math.round((Date.now() - from) / 1000)} s: ${line}`) }
      }
      throw new Error(`no house after 20 minutes, at: ${line}`)
    })()
    const api = (method: string, path: string, body?: unknown) => main.evaluate(async ([m, p, b]) => {
      const r = await fetch(p!, { method: m!, ...(b ? { headers: { 'content-type': 'application/json' }, body: b } : {}) })
      return { status: r.status, body: await r.json() as Record<string, any> }
    }, [method, path, body === undefined ? undefined : JSON.stringify(body)] as const)
    await until('the app comes in by itself', async () => (await api('GET', '/api/creatures').catch(() => null))?.status === 200)
    await shot(main, 'house')

    // somebody is born there, thinks with a model on this computer, and is kept in
    const fixture = '../../engine/test/fixtures/fake-openai.mjs' // by name: it has no types
    const { startFakeOpenai } = await import(fixture) as { startFakeOpenai(replies: object[]): Promise<{ url: string; close(): Promise<void> }> }
    const model = await startFakeOpenai(Array.from({ length: 500 }, () => ({ text: 'I look around.' }))), at = new URL(model.url)
    let asked = 0
    const open = tcp((c) => { asked++; const s = connect(Number(at.port), at.hostname); c.pipe(s).pipe(c); s.on('error', () => c.destroy()); c.on('error', () => s.destroy()) }).listen(0, '0.0.0.0')
    try {
      const { port } = await until('a port', () => open.address() as AddressInfo | null ?? undefined)
      const url = `http://localhost:${port}`
      const added = await api('POST', '/api/models', { name: 'Local', provider: 'local', baseUrl: url, modelId: 'qwen3:8b', contextWindow: 65536 })
      assert.equal(added.status, 200, JSON.stringify(added.body))
      assert.equal((await api('POST', '/api/setup', { step: 'done', data: {} })).status, 200)
      asked = 0
      const born = await api('POST', '/api/creatures', { runtime: 'container', lifespanDays: null, mode: 'with', firstMessage: 'Hello.', model: added.body.id, limit: { kind: 'time', minutesPerDay: 60 } })
      assert.equal(born.body.ok, true, JSON.stringify(born.body))
      const name = `creature-${born.body.creatureId}`
      const inside = (...a: string[]) => { try { return execFileSync('docker', ['exec', 'evoflock', 'docker', ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim() } catch (err) { return `failed: ${(err as Error).message}` } }
      await until('it runs', () => inside('ps', '--format', '{{.Names}}').split('\n').includes(name) || undefined)
      await until('it thinks', () => asked > 0 || undefined)
      const opens = (to: string, p: number) => inside('exec', name, 'node', '-e', `const s=require('net').connect({host:'${to}',port:${p},timeout:4000});const say=(x)=>{console.log(x);process.exit()};s.on('connect',()=>say('open')).on('timeout',()=>say('shut')).on('error',()=>say('shut'))`)
      const gate = inside('inspect', '-f', '{{range .NetworkSettings.Networks}}{{.Gateway}}{{end}}', name)
      const outer = execFileSync('docker', ['inspect', '-f', '{{range .NetworkSettings.Networks}}{{.Gateway}}{{end}}', 'evoflock'], { encoding: 'utf8' }).trim()
      assert.deepEqual({ relay: opens(gate, 8091), observatory: opens(gate, 8080), computer: opens(outer, port), internet: opens('registry.npmjs.org', 443) }, { relay: 'open', observatory: 'shut', computer: 'shut', internet: 'open' })
      const most = inside('exec', name, 'cat', '/sys/fs/cgroup/memory.max')
      assert.match(most, /^\d+$/, 'its memory has a limit')

      // all of it goes into one file, everything here is taken away, and the house starts again from that file
      const base = new URL(main.url()).origin, secret = 'a password for the file', body = JSON.stringify
      assert.equal((await api('POST', '/api/setup', { step: 'password', data: { password: 'of this house' } })).status, 200)
      const enter = async () => (await fetch(`${base}/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: body({ password: 'of this house' }) }).catch(() => null))?.headers.get('set-cookie')?.split(';')[0]
      let cookie = await until('a way in', enter)
      const file = async (method: string, path: string, data?: object | Uint8Array<ArrayBuffer>) => {
        const raw = data instanceof Uint8Array, r = await fetch(`${base}/api/house-file${path}`, { method, headers: { cookie, 'content-type': raw ? 'application/octet-stream' : 'application/json' }, ...(method === 'POST' ? { body: raw ? data : body(data ?? {}) } : {}) })
        const said = await r.json() as Record<string, any>
        assert.equal(r.status, 200, body(said))
        return said
      }
      await file('POST', '', { password: secret, moving: true })
      const saved = await until('it is saved', async () => { const h = await file('GET', ''); assert.equal(h.error, null); return h.made as { size: number } | undefined })
      const all = new Uint8Array(await (await fetch(`${base}/api/house-file/download`, { headers: { cookie } })).arrayBuffer())
      assert.equal(all.length, saved.size)
      console.log(`the house is in a file of ${all.length} bytes`)
      const docker = (...a: string[]) => execFileSync('docker', a, { encoding: 'utf8' }).trim()
      docker('stop', '-t', '60', 'evoflock')
      // only the images inside are kept, which take minutes to build, and the password
      docker('run', '--rm', '-v', 'evoflock-house:/h', '--entrypoint', 'bash', docker('inspect', '-f', '{{.Image}}', 'evoflock'), '-c',
        'cp -p /h/var/lib/keeper/password.json /h/kept && rm -rf /h/etc /h/engine-export /h/var/lib/keeper /h/var/lib/keeper-relay /h/var/lib/creature* && mkdir -p /h/var/lib/keeper && mv /h/kept /h/var/lib/keeper/password.json')
      docker('start', 'evoflock')
      cookie = await until('an empty house', enter)
      assert.equal((await file('GET', '')).empty, true)
      await file('POST', '/bring?at=0&last=1', all)
      await file('POST', '/open', { password: secret })
      await until('it is read', async () => { const c = (await file('GET', '')).coming; assert.equal(c.error, null); return c.holds as object | undefined })
      await file('POST', '/in')
      await wait(3000)
      cookie = await until('the house with everybody', enter)
      await until('it is at home', async () => { const a = (await file('GET', '')).arrived; return a?.waiting.every((w: { ready: boolean }) => w.ready) || undefined })
      assert.equal(execFileSync('docker', ['exec', 'evoflock', 'git', '-C', '/house/engine-export/engine', 'rev-parse', 'HEAD'], { encoding: 'utf8' }), execFileSync('docker', ['exec', 'evoflock', 'git', '-C', `/var/lib/creatures/${born.body.creatureId}/home/engine`, '-c', 'safe.directory=*', 'rev-parse', 'HEAD'], { encoding: 'utf8' }), 'the next engine follows its own')
      asked = 0
      await file('POST', '/go')
      await until('nobody waits', async () => (await file('GET', '')).arrived === null || undefined)
      await fetch(`${base}/api/c/${born.body.creatureId}/command`, { method: 'POST', headers: { cookie, 'content-type': 'application/json' }, body: body({ do: 'wake-now' }) })
      await until('it thinks again', () => asked > 0 || undefined)

      await joins({ data, page }, main, api, 'docker')
    } finally { open.close(); await model.close() }
  }).catch((err) => {
    if (process.platform === 'linux') for (const n of ['evoflock', 'evoflock-place']) try { console.error(execFileSync('docker', ['logs', '--tail', '60', n], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] })) } catch { /* there is none */ }
    throw err
  })
})

// HOUSE=linux: on a Mac, in a Linux of the app's own. It makes ~/.evoflock, so only on a machine for tests.
test('"On this computer" needs no Docker on a Mac', { skip: process.env.HOUSE !== 'linux' && 'HOUSE=linux on a Mac for tests', timeout: 80 * 60_000 }, async () => {
  const at = join(homedir(), '.evoflock')
  assert.ok(!existsSync(at), 'a house is here already')
  const bin = () => join(at, readdirSync(at).find((n) => n.startsWith('lima-'))!, 'bin', 'limactl')
  const lima = (...a: string[]) => execFileSync(bin(), ['--tty=false', ...a], { encoding: 'utf8', env: { ...process.env, LIMA_HOME: join(at, 'linux') }, stdio: ['ignore', 'pipe', 'pipe'] }).trim()
  let kept = ''
  try {
    await withApp(async ({ data, page, ended }) => {
      kept = data
      const main = await page('connect.html')
      await main.waitForFunction(() => /No Docker is needed/.test(document.getElementById('here-needs')!.textContent!))
      await main.click('#to-here')
      let line = ''
      for (const from = Date.now(); !main.url().startsWith('http://127.0.0.1:'); await wait(1000)) {
        assert.ok(!ended(), 'the app ended by itself'); assert.ok(Date.now() - from < 40 * 60_000, `no house after 40 minutes, at: ${line}`)
        const now = await main.evaluate(() => ({ at: document.querySelector('#here-steps [aria-current]')?.textContent, bad: document.querySelector<HTMLElement>('#here-trouble')?.hidden ? '' : document.querySelector('#here-trouble')?.textContent })).catch(() => null)
        assert.ok(!now?.bad, now?.bad ?? '')
        if (now?.at && now.at !== line) { line = now.at; console.log(`${Math.round((Date.now() - from) / 1000)} s: ${line}`); await shot(main, `linux-${line.split(' ')[0]!.toLowerCase()}`) }
      }
      const api = (method: string, path: string, body?: unknown) => main.evaluate(async ([m, p, b]) => {
        const r = await fetch(p!, { method: m!, ...(b ? { headers: { 'content-type': 'application/json' }, body: b } : {}) })
        return { status: r.status, body: await r.json() as Record<string, any> }
      }, [method, path, body === undefined ? undefined : JSON.stringify(body)] as const)
      await until('the app comes in by itself', async () => (await api('GET', '/api/creatures').catch(() => null))?.status === 200)
      await shot(main, 'linux-house')
      const { here } = JSON.parse(readFileSync(join(data, 'houses.json'), 'utf8'))
      assert.deepEqual([here.way, here.shared], ['linux', false])

      // somebody is born there and thinks with a model on the Mac itself
      const fixture = '../../engine/test/fixtures/fake-openai.mjs'
      const { startFakeOpenai } = await import(fixture) as { startFakeOpenai(replies: object[]): Promise<{ url: string; close(): Promise<void> }> }
      const model = await startFakeOpenai(Array.from({ length: 500 }, () => ({ text: 'I look around.' }))), to = new URL(model.url)
      let asked = 0
      const open = tcp((c) => { asked++; const s = connect(Number(to.port), to.hostname); c.pipe(s).pipe(c); s.on('error', () => c.destroy()); c.on('error', () => s.destroy()) }).listen(0, '127.0.0.1')
      try {
        const { port } = await until('a port', () => open.address() as AddressInfo | null ?? undefined)
        const added = await api('POST', '/api/models', { name: 'Local', provider: 'local', baseUrl: `http://localhost:${port}`, modelId: 'qwen3:8b', contextWindow: 65536 })
        assert.equal(added.status, 200, JSON.stringify(added.body))
        assert.equal((await api('POST', '/api/setup', { step: 'done', data: {} })).status, 200)
        asked = 0
        const born = await api('POST', '/api/creatures', { runtime: 'container', lifespanDays: null, mode: 'with', firstMessage: 'Hello.', model: added.body.id, limit: { kind: 'time', minutesPerDay: 60 } })
        if (!born.body.ok) console.error(lima('shell', '--workdir', '/', 'house', 'sudo', 'sh', '-c', 'tail -n 40 /root/.npm/_logs/*debug-0.log | cut -c1-200'))
        assert.equal(born.body.ok, true, JSON.stringify(born.body))
        const name = `creature-${born.body.creatureId}`
        const inside = (...a: string[]) => { try { return lima('shell', '--workdir', '/', 'house', 'sudo', 'podman', ...a) } catch (err) { return `failed: ${(err as Error).message}` } }
        // this machine is a Mac inside a computer, with a Linux inside: all of it is slow
        const from = Date.now()
        // its engine is installed first, in the background, and with a slow line the app gives that 15 minutes
        try { await until('it runs', async () => { await wait(1800); return inside('ps', '--format', '{{.Names}}').split('\n').includes(name) || undefined }, 400) } catch (err) {
          console.error(inside('ps', '-a'), lima('shell', '--workdir', '/', 'house', 'sudo', 'journalctl', '--no-pager', '-n', '40', '-u', 'keeper-helper'))
          throw err
        }
        console.log(`it runs after ${Math.round((Date.now() - from) / 1000)} s`)
        try { await until('it thinks', () => asked > 0 || undefined, 2000) } catch (err) {
          // not with execFileSync: the model answers from this very process
          const { promisify } = await import('node:util')
          const { execFile } = await import('node:child_process')
          const look = `cat /etc/keeper.env; grep baseUrl /etc/creature-models/models.json; getent ahosts host.lima.internal; runuser -u keeper-relay -- node -e 'fetch("http://host.lima.internal:${port}/v1/models").then(async (r) => console.log(r.status, (await r.text()).slice(0, 200)), (e) => console.log(e.message, e.cause))'; podman logs --tail 40 ${name}; journalctl --no-pager -n 20 -u keeper-relay`
          const r = await promisify(execFile)(bin(), ['--tty=false', 'shell', '--workdir', '/', 'house', 'sudo', 'sh', '-c', `(${look}) 2>&1`], { env: { ...process.env, LIMA_HOME: join(at, 'linux') } }).catch((e: Error) => ({ stdout: e.message }))
          console.error(r.stdout)
          throw err
        }
        console.log(`it thinks after ${Math.round((Date.now() - from) / 1000)} s`)
        // it reaches the internet, but nothing on the Mac
        const opens = (host: string, p: number) => inside('exec', name, 'node', '-e', `const s=require("net").connect({host:"${host}",port:${p},timeout:4000});const say=(x)=>{console.log(x);process.exit()};s.on("connect",()=>say("open")).on("timeout",()=>say("shut")).on("error",()=>say("shut"))`)
        const mac = /^(\S+)/.exec(lima('shell', '--workdir', '/', 'house', 'getent', 'ahostsv4', 'host.lima.internal'))![1]!
        assert.deepEqual({ mac: opens(mac, port), internet: opens('registry.npmjs.org', 443) }, { mac: 'shut', internet: 'open' })
      } finally { open.close(); await model.close() }
      // by the kind of each mount: the names of containers' folders hold any letters
      const mounts = lima('shell', '--workdir', '/', 'house', 'cat', '/proc/mounts').split('\n')
      console.log(mounts.filter((l) => /virtiofs|9p|sshfs/.test(l)).join('\n'))
      assert.deepEqual(mounts.filter((l) => /^(virtiofs|9p|fuse\.sshfs)$/.test(l.split(' ')[2] ?? '')), [], 'no folder of the Mac is in it')

      // the Mac was switched off and on
      const again = Date.now()
      lima('stop', 'house')
      lima('start', '--timeout', '4m', 'house')
      await until('its page answers again', async () => (await fetch(`http://127.0.0.1:${here.port}/`).catch(() => null))?.ok || undefined)
      console.log(`it is back after ${Math.round((Date.now() - again) / 1000)} s`)

      // the same Mac as a place of a house: a second small Linux joins it, as it would join one on another computer. GitHub
      // loses most of its Macs that run two, so this is tried only when somebody asks for it
      if (process.env.PLACE !== '1') return
      await joins({ data, page }, main, api, 'linux-vm')
      assert.equal(lima('list', '--format', '{{.Name}} {{.Status}}').split('\n').sort().join(), 'house Running,place Running')
    })
    if (process.env.PLACE === '1') return

    // the app is a newer one than the house: 0.9.1 had no Claude plan in the first setup, and its page stayed after the update
    const START = '/opt/keeper/public/pages/start.js', file = join(kept, 'houses.json')
    lima('shell', '--workdir', '/', 'house', 'sudo', 'sed', '-i', 's/later: name/plan: false/', START)
    const houses = JSON.parse(readFileSync(file, 'utf8'))
    writeFileSync(file, JSON.stringify({ ...houses, here: { ...houses.here, hash: 'of an older one' } }))
    await withApp(async ({ page, ended }) => {
      const from = Date.now(), main = await page('connect.html#here')
      await main.waitForFunction(() => document.getElementById('here-old')?.checkVisibility())
      await shot(main, 'linux-update')
      await main.click('#here-old')
      await until('the old version', () => main.url().startsWith(`http://127.0.0.1:${houses.here.port}`) || undefined)
      // the page is the app's own by now; what the house itself has, for a browser, tells its version
      const plan = async () => {
        const [same, theirs] = await Promise.all([main.evaluate(() => 'stayed' in window).catch(() => null), fetch(`http://127.0.0.1:${houses.here.port}/pages/start.js`).then((r) => r.text(), () => null)])
        return same === null || !theirs ? null : { same, offers: theirs.includes('later: name') }
      }
      assert.equal((await until('its pages', async () => await plan() ?? undefined)).offers, false)
      assert.match(await main.evaluate(async () => (await fetch('/pages/start.js')).text()), /later: name/)
      await main.evaluate(() => { Object.assign(window, { stayed: true }) })
      await until('the new pages, loaded by themselves', async () => {
        assert.ok(!ended(), 'the app ended by itself')
        await wait(1800)
        const now = await plan()
        return (now?.offers && !now.same) || undefined
      }, 900)
      console.log(`the house is up to date after ${Math.round((Date.now() - from) / 1000)} s`)
      await shot(main, 'linux-updated')
    }, kept)
  } catch (err) {
    try { console.error(lima('shell', '--workdir', '/', 'house', 'sudo', 'journalctl', '--no-pager', '-n', '80')) } catch { /* it is not there */ }
    throw err
  } finally { for (const n of ['place', 'house']) try { lima('delete', '--force', n) } catch { /* it is not there */ } }
})

// HOUSE=system: without Docker. Installs it on this very machine for real, so only on one for tests, and with a polkit that says yes.
test('"On this computer" needs no Docker on a Linux it can be installed on', { skip: process.env.HOUSE !== 'system' && 'HOUSE=system on a machine for tests', timeout: 25 * 60_000 }, async () => {
  await withApp(async ({ data, page, ended }) => {
    const first = await page('connect.html')
    await first.click('#to-here')
    let line = ''
    for (const from = Date.now(); !first.url().startsWith('http://127.0.0.1:8080'); await wait(1000)) {
      assert.ok(!ended(), 'the app ended by itself'); assert.ok(Date.now() - from < 20 * 60_000, `no house after 20 minutes, at: ${line}`)
      const now = await first.evaluate(() => ({ at: document.querySelector('#here-steps [aria-current]')?.textContent, bad: document.querySelector<HTMLElement>('#here-trouble')?.hidden ? '' : document.querySelector('#here-trouble')?.textContent })).catch(() => null)
      assert.ok(!now?.bad, now?.bad ?? '')
      if (now?.at && now.at !== line) { line = now.at; console.log(`${Math.round((Date.now() - from) / 1000)} s: ${line}`); await shot(first, `system-${line.split(' ')[0]!.toLowerCase()}`) }
    }
    await until('the app comes in by itself', () => first.evaluate(async () => (await fetch('/api/creatures')).status === 200).catch(() => undefined))
    await shot(first, 'system-house')
    const here = JSON.parse(readFileSync(join(data, 'houses.json'), 'utf8')).here
    assert.equal(here.way, 'system'); assert.equal(here.shared, false)
    assert.match(execFileSync('ss', ['-Hltn', 'sport = :8080'], { encoding: 'utf8' }), /127\.0\.0\.1:8080/, 'only this computer opens it')
    assert.equal(execFileSync('systemctl', ['is-active', 'keeper-web'], { encoding: 'utf8' }).trim(), 'active')
  })
})
