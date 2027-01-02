// The real app when things around it go wrong: the line to the house drops and comes back, the app is started twice, and
// the house is newer than the app.
//   xvfb-run -a node --test test/conditions.it.ts
import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import { once } from 'node:events'
import { createServer as createHttp } from 'node:http'
import { createServer, connect, type Server, type Socket } from 'node:net'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { _electron, type ElectronApplication, type Page } from 'playwright-core'
import { makeWorld, PASSWORD, type World } from '../../keeper/test/fixtures/seed.ts'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const data = mkdtempSync(join(tmpdir(), 'desk-cond-'))
let w: World, app: ElectronApplication, line: Server, second: Server, base = '', base2 = ''
const open = new Set<Socket>()
/** while this is open, what the app sends waits on the line: a slow line, or a house that is busy */
let slow: Promise<void> = Promise.resolve()
/** what went through to the house */
const passed: string[] = []
/** what was asked of the house over the line, in order */
const asked: string[] = []
let port = 0
/** The line between the app and its house: up, or cut with everything on it. */
async function up() {
  const to = Number(new URL(w.base).port)
  line = createServer((s) => { const t = connect(to, '127.0.0.1'); s.on('data', (d: Buffer) => { const m = /^(?:GET|POST) (\S+)/.exec(d.subarray(0, 200).toString('latin1')); if (m) asked.push(m[1]!) }); open.add(s); open.add(t); s.on('data', (d: Buffer) => { void slow.then(() => { if (!t.destroyed) { t.write(d); const m = /^(?:GET|POST) (\S+)/.exec(d.subarray(0, 200).toString('latin1')); if (m) passed.push(m[1]!) } }) }); s.on('end', () => { void slow.then(() => t.end()) }); t.pipe(s); const end = () => { s.destroy(); t.destroy(); open.delete(s); open.delete(t) }; s.on('error', end); t.on('error', end); s.on('close', end); t.on('close', end) })
  line.listen(port, '127.0.0.1'); await once(line, 'listening'); port = (line.address() as { port: number }).port
}
async function cut() { for (const s of open) s.destroy(); await new Promise((r) => line.close(r)) }
async function page(part: string): Promise<Page> {
  for (let i = 0; i < 100; i++) { const p = app.windows().find((x) => x.url().includes(part)); if (p) return p; await new Promise((r) => setTimeout(r, 100)) }
  throw new Error(`no window with ${part}: ${app.windows().map((x) => x.url()).join(', ')}`)
}
const shot = async (p: Page, name: string) => { if (process.env.SHOTS) { mkdirSync(process.env.SHOTS, { recursive: true }); await p.screenshot({ path: join(process.env.SHOTS, `${name}.png`) }).catch(() => {}) } }

before(async () => {
  w = await makeWorld({ settings: true })
  writeFileSync(join(w.dir, 'setup.json'), JSON.stringify({ setupDone: true, passwordChanged: true, choices: {} }))
  await up(); base = `http://127.0.0.1:${port}`
  writeFileSync(join(data, 'app.json'), JSON.stringify({ lookForUpdates: false, origin: base }))
  // a second way to the same house that is never cut, and a third house that is nowhere: the app set up both, as far as it knows
  const to = Number(new URL(w.base).port)
  second = createServer((c) => { const t = connect(to, '127.0.0.1'); c.pipe(t); t.pipe(c); c.on('error', () => t.destroy()); t.on('error', () => c.destroy()) }).listen(0, '127.0.0.1')
  await once(second, 'listening'); base2 = `http://127.0.0.1:${(second.address() as { port: number }).port}`
  writeFileSync(join(data, 'houses.json'), JSON.stringify({ here: null, place: null, keys: { [base2]: 'not-its-key', 'http://pi.local:8080': 'nor-this' }, prints: {} }))
  const packed = process.env.ELECTRON
  app = await _electron.launch({ ...(packed ? { executablePath: packed } : {}), args: ['--no-sandbox', `--user-data-dir=${data}`, ...(packed ? [] : [ROOT])] })
})
after(async () => { await app?.close().catch(() => {}); await cut().catch(() => {}); second?.close(); await w?.close() })

const OFF = 'Evoflock doesn’t answer. This is how it was.'
const bar = (p: Page) => p.evaluate(() => [...document.querySelectorAll('[role=status],[role=alert]')].map((e) => (e as HTMLElement).innerText.trim()).filter(Boolean).join(' | '))

test('the line to the house drops while the window is open: the page says so and stays, and when the line is back the notice goes by itself', async () => {
  const p = await page(base)
  await p.waitForSelector('#in:not([hidden]) #pw'); await p.fill('#pw', PASSWORD); await p.click('#in button[type="submit"]'); await p.waitForSelector('#page h1')
  const title = await p.textContent('#page h1')
  await cut()
  await p.waitForFunction((off) => [...document.querySelectorAll('[role=status],[role=alert]')].some((e) => (e as HTMLElement).innerText.includes(off)), OFF, { timeout: 30_000 })
  await shot(p, 'line-cut')
  // the window stays where it was, with what it showed: it is not sent to the page that asks for an address
  await new Promise((r) => setTimeout(r, 3000))
  assert.deepEqual(app.windows().map((x) => x.url().split('#')[0]), [`${base}/`])
  assert.equal(await p.textContent('#page h1'), title)
  await up()
  await p.waitForFunction((off) => ![...document.querySelectorAll('[role=status],[role=alert]')].some((e) => (e as HTMLElement).innerText.includes(off)), OFF, { timeout: 40_000 })
  assert.doesNotMatch(await bar(p), /doesn’t answer/)
  // still signed in: the house answers the page's questions as before
  assert.equal(await p.evaluate(() => fetch('/api/creatures').then((r) => r.status)), 200)
})

test('when the computer wakes up the app looks at its house at once, not at the next turn of its clock', async () => {
  // between two looks of its own: the last one was just now, the next is 20 seconds away
  for (let i = 0; i < 300 && !asked.some((a) => a.startsWith('/api/')); i++) await new Promise((r) => setTimeout(r, 100))
  await new Promise((r) => setTimeout(r, 1500))
  const p = await page(base)
  await app.evaluate(({ BrowserWindow }) => { for (const b of BrowserWindow.getAllWindows()) b.hide() }) // a hidden page asks nothing by itself
  await new Promise((r) => setTimeout(r, 1000))
  const before = asked.length
  await new Promise((r) => setTimeout(r, 2000))
  const quiet = asked.length - before
  await app.evaluate(({ powerMonitor }) => { powerMonitor.emit('resume') })
  await new Promise((r) => setTimeout(r, 2000))
  assert.ok(asked.length - before - quiet >= 1, `asked after waking: ${asked.slice(before).join(', ')} (in the two quiet seconds before: ${quiet})`)
  await app.evaluate(({ BrowserWindow }) => { for (const b of BrowserWindow.getAllWindows()) b.show() })
  await p.waitForSelector('#page h1')
})

test('the window is closed while something is on its way to the house: it still arrives, and the answer is there when the window is opened again', async () => {
  const p = await page(base)
  let go = () => {}
  slow = new Promise((r) => { go = r })
  // something the page sends, held on the line
  await p.evaluate(() => { (window as unknown as { sent: Promise<number> }).sent = fetch('/api/creatures?sent-while-closing', { cache: 'no-store' }).then((r) => r.status) })
  await new Promise((r) => setTimeout(r, 300))
  const before = asked.filter((a) => a.includes('sent-while-closing')).length
  // the person closes the window, as with the cross in its corner
  await app.evaluate(({ BrowserWindow }) => { BrowserWindow.getAllWindows().find((b) => b.isVisible())?.close() })
  await new Promise((r) => setTimeout(r, 1500))
  assert.equal(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().some((b) => b.isVisible())), false)
  go(); slow = Promise.resolve()
  assert.equal(await p.evaluate(() => (window as unknown as { sent: Promise<number> }).sent), 200, 'it arrived and was answered, with the window closed')
  assert.equal(asked.filter((a) => a.includes('sent-while-closing')).length, before, 'and it was sent once')
  assert.equal(before, 1)
  await app.evaluate(({ app: a }) => { a.emit('second-instance', {}, ['evoflock']) })
  for (let i = 0; i < 50 && !(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().some((b) => b.isVisible()))); i++) await new Promise((r) => setTimeout(r, 100))
  assert.equal(await p.textContent('#page h1') !== null, true)
})

test('started a second time, the app does not run twice: the second one ends and the first shows its window', async () => {
  await app.evaluate(({ BrowserWindow }) => { for (const b of BrowserWindow.getAllWindows()) b.hide() })
  // the program itself, as the system starts it: the packed one, or Electron with the source
  const packed = process.env.ELECTRON, program = packed ?? (createRequire(import.meta.url)('electron') as unknown as string)
  const second = spawn(program, ['--no-sandbox', `--user-data-dir=${data}`, ...(packed ? [] : [ROOT])], { stdio: 'ignore' })
  const code = await Promise.race([once(second, 'exit').then(([c]) => c), new Promise((r) => setTimeout(r, 20_000, 'still running'))])
  if (code === 'still running') second.kill('SIGKILL')
  assert.equal(code, 0)
  for (let i = 0; i < 50 && !(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().some((b) => b.isVisible()))); i++) await new Promise((r) => setTimeout(r, 100))
  assert.deepEqual(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().filter((b) => b.isVisible()).map((b) => b.webContents.getURL().split('#')[0])), [`${base}/`])
})

test('a house that was brought to a newer version than the app while the app was open: the app notes it once, and goes on working', async () => {
  const kept = () => JSON.parse(readFileSync(join(data, 'app.json'), 'utf8')) as { toldAhead?: string | null }
  assert.equal(kept().toldAhead ?? null, null)
  await cut()
  // the same address now answers as a newer house would
  const newer = createHttp((q, r) => { r.setHeader('content-type', q.url === '/' ? 'text/html' : 'application/json'); r.setHeader('x-evoflock-version', '99.1.0'); r.statusCode = q.url === '/' ? 200 : 401; r.end(q.url === '/' ? '<title>Observatory</title>' : '{}') }).listen(port, '127.0.0.1')
  await once(newer, 'listening')
  try {
    // the window is asked for again, as a press on the icon does
    await app.evaluate(({ app: a }) => { a.emit('second-instance', {}, ['evoflock', 'evoflock://agents/@ada-l/marlow/v/3']) })
    const want = `${base} 99.1.0 ${await app.evaluate(({ app: a }) => a.getVersion())}`
    for (let i = 0; i < 100 && kept().toldAhead !== want; i++) await new Promise((r) => setTimeout(r, 100))
    assert.equal(kept().toldAhead, want)
    // the window still shows the house, not a page of the app that stops the person
    await new Promise((r) => setTimeout(r, 1500))
    assert.deepEqual(app.windows().map((x) => x.url().split('#')[0]), [`${base}/`])
  } finally { newer.closeAllConnections(); await new Promise((r) => newer.close(r)); await up() }
})

// the last one: the app is gone after it
test('quit right after something was sent: the app waits a moment until it has arrived, and then ends', async () => {
  const p = await page(base)
  let go = () => {}
  slow = new Promise((r) => { go = r })
  await p.evaluate(() => { void fetch('/api/creatures?sent-before-quit', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' }).catch(() => {}) })
  await new Promise((r) => setTimeout(r, 400))
  assert.equal(passed.some((a) => a.includes('sent-before-quit')), false, 'it is held on the line')
  const closed = new Promise<void>((r) => app.once('close', () => r()))
  void app.evaluate(({ app: a }) => { a.quit() }).catch(() => {})
  await new Promise((r) => setTimeout(r, 1200))
  // still there, waiting for it
  assert.equal(app.windows().length > 0, true, 'the app has not ended while it is on its way')
  go(); slow = Promise.resolve()
  await Promise.race([closed, new Promise((_, no) => setTimeout(no, 15_000, new Error('the app did not end')))])
  assert.equal(passed.filter((a) => a.includes('sent-before-quit')).length, 1, 'it arrived at the house, once')
})

test('the house that is shown does not answer: the page offers the other houses the app knows, and one press opens one', async () => {
  await cut()
  const packed = process.env.ELECTRON
  app = await _electron.launch({ ...(packed ? { executablePath: packed } : {}), args: ['--no-sandbox', `--user-data-dir=${data}`, ...(packed ? [] : [ROOT])] })
  const p = await page('connect.html#gone')
  await p.waitForFunction(() => document.getElementById('title')!.textContent === 'It does not answer')
  await p.waitForSelector('#others:not([hidden]) li')
  assert.equal(await p.textContent('#others-title'), 'Your other homes')
  assert.deepEqual(await p.$$eval('#others-list li', (l) => l.map((x) => [x.querySelector('b')!.textContent, x.querySelector('.small')!.textContent, x.querySelector('button')!.getAttribute('aria-label')])), [
    [ '127.0.0.1', base2.slice(7), `Open 127.0.0.1, ${base2.slice(7)}` ], ['pi.local', 'pi.local:8080', 'Open pi.local, pi.local:8080']])
  await shot(p, 'gone-other-homes')
  // nothing is wider than the window, and each row can be pressed by keyboard
  assert.equal(await p.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), true)
  // one that is away too says so in words, and the page stays
  await p.click('#others-list li:nth-child(2) button')
  await p.waitForFunction(() => /^pi\.local: /.test(document.getElementById('said')!.textContent!), undefined, { timeout: 30_000 })
  await shot(p, 'gone-other-home-away-too')
  // the one that is there opens, by the keyboard
  await p.focus('#others-list li:nth-child(1) button')
  await p.keyboard.press('Enter')
  await page(`${base2}/`)
  assert.equal(JSON.parse(readFileSync(join(data, 'app.json'), 'utf8')).origin, base2)
})
