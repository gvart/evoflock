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
import { mkdirSync, mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { chromium, type Browser, type Page } from 'playwright-core'

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
async function until<T>(what: string, fn: () => T | undefined | Promise<T | undefined>): Promise<T> {
  for (let i = 0; i < 300; i++) { const v = await fn(); if (v) return v; await wait(200) }
  throw new Error(`never: ${what}`)
}

type Started = { data: string; page: (part: string) => Promise<Page>; ended: () => boolean }
/** Starts the packed app with nothing kept, and ends it after `work`. */
async function withApp(work: (a: Started) => Promise<void>): Promise<void> {
  assert.ok(process.env.APP, 'APP names the packed program')
  const data = mkdtempSync(join(tmpdir(), 'desk-packed-'))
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
  } catch (err) { console.error(said.join('')); throw err } finally {
    await browser?.close().catch(() => {})
    app.kill()
  }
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
    if (q.url === '/') { r.setHeader('content-type', 'text/html'); r.end('<title>Observatory</title><h1>Here</h1>') }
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
      assert.equal(await main.textContent('h1'), 'Here')
      await shot(main, 'packed')
      // what the app was told is on the disk, so the next start knows it
      assert.equal(JSON.parse(readFileSync(join(data, 'app.json'), 'utf8')).origin, `http://127.0.0.1:${port}`)
      assert.deepEqual(written, []) // looking changes nothing
    })
  } finally { obs.closeAllConnections(); obs.close() }
})

test('"On this computer" makes a house here and opens it, or says what is missing', { skip: process.env.HOUSE !== '1' && 'HOUSE=1 on a machine for tests', timeout: 25 * 60_000 }, async () => {
  await withApp(async ({ page, ended }) => {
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
    } finally { open.close(); await model.close() }
  }).catch((err) => {
    if (process.platform === 'linux') try { console.error(execFileSync('docker', ['logs', '--tail', '60', 'evoflock'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] })) } catch { /* there is none */ }
    throw err
  })
})
