// The packed app, as a person installs it, starts here and shows an observatory. Its fuses shut out Playwright's own way
// in, so it is looked at through Chromium's port. The observatory is a few lines: test/app.it.ts has the real one.
//   APP=dist/linux-unpacked/wren-desktop npm run test:packed
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { mkdirSync, mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { chromium, type Browser, type Page } from 'playwright-core'

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
async function until<T>(what: string, fn: () => T | undefined | Promise<T | undefined>): Promise<T> {
  for (let i = 0; i < 300; i++) { const v = await fn(); if (v) return v; await wait(200) }
  throw new Error(`never: ${what}`)
}

test('the packed app starts, finds the observatory, and shows who lives there', { timeout: 150_000 }, async () => {
  assert.ok(process.env.APP, 'APP names the packed program')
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
    const page = (part: string): Promise<Page> => until(`a window with ${part}`, () => browser!.contexts().flatMap((c) => c.pages()).find((p) => p.url().includes(part)))
    const first = await page('connect.html')
    await first.fill('#address', `127.0.0.1:${port}`)
    await first.click('#go')
    const main = await page(`127.0.0.1:${port}`)
    assert.equal(await main.textContent('h1'), 'Here')
    if (process.env.SHOTS) { mkdirSync(process.env.SHOTS, { recursive: true }); await main.screenshot({ path: join(process.env.SHOTS, `packed-${process.platform}.png`) }).catch((err: Error) => console.error('no picture:', err.message)) }
    // what the app was told is on the disk, so the next start knows it
    assert.equal(JSON.parse(readFileSync(join(data, 'app.json'), 'utf8')).origin, `http://127.0.0.1:${port}`)
    assert.deepEqual(written, []) // looking changes nothing
  } catch (err) { console.error(said.join('')); throw err } finally {
    await browser?.close().catch(() => {})
    app.kill()
    obs.closeAllConnections(); obs.close()
  }
})
