// The real app over a real house (the house's own web server as a process of its own, on a folder that stays) while that
// house is restarted, and then replaced by a newer version on the same folder.
//   xvfb-run -a node --test --test-force-exit test/restart.it.ts
import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn, type ChildProcess } from 'node:child_process'
import { once } from 'node:events'
import { createServer } from 'node:net'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { _electron, type ElectronApplication, type Page } from 'playwright-core'
import { hashPassword } from '../../keeper/src/web.ts'

const ROOT = fileURLToPath(new URL('..', import.meta.url)), KEEPER = join(ROOT, '..', 'keeper')
const PASSWORD = 'correct horse 42', hash = hashPassword(PASSWORD)
const tmp = mkdtempSync(join(tmpdir(), 'desk-restart-')), data = join(tmp, 'app')
let app: ElectronApplication, house: ChildProcess[] = [], port = 0, base = ''
const VERSION = (JSON.parse(readFileSync(join(KEEPER, 'package.json'), 'utf8')) as { version: string }).version
const NEWER = VERSION.replace(/^(\d+)\.(\d+)\..*$/, (_, a: string, b: string) => `${a}.${Number(b) + 1}.0`)

/** The house from the tree at `from`, on the folders that stay: its helper and its web server, each a process of its own. */
async function start(from: string): Promise<void> {
  const env = { ...process.env, KEEPER_DATA: join(tmp, 'k'), CREATURE_DATA: join(tmp, 'c'), CREATURES_DIR: join(tmp, 'cs'), CREATURES_ENV_DIR: join(tmp, 'env'), LIVES_DIR: join(tmp, 'lives'), CREATURE_HOME: join(tmp, 'home'), BARE_HOST: 'off',
    WEB_PASSWORD_HASH: hash, WEB_PORT: String(port), WEB_HOST: '127.0.0.1', CREATURE_USER: 'nobody', HELPER_SOCKET: join(tmp, 'helper.sock') }
  house = ['main-helper.ts', 'main-web.ts'].map((f) => spawn(process.execPath, ['--disable-warning=ExperimentalWarning', join(from, 'src', f)], { env, stdio: 'ignore' }))
  for (let i = 0; i < 150; i++) { if (existsSync(env.HELPER_SOCKET) && await fetch(`${base}/`).then((r) => r.ok, () => false)) return; await new Promise((r) => setTimeout(r, 100)) }
  throw new Error('the house did not start')
}
/** Stopped as its services are stopped. */
async function stop(): Promise<void> { const hs = house; house = []; await Promise.all(hs.filter((h) => h.exitCode === null).map((h) => { h.kill('SIGTERM'); return once(h, 'exit') })); rmSync(join(tmp, 'helper.sock'), { force: true }) }
async function page(part: string): Promise<Page> {
  for (let i = 0; i < 100; i++) { const p = app.windows().find((x) => x.url().includes(part)); if (p) return p; await new Promise((r) => setTimeout(r, 100)) }
  throw new Error(`no window with ${part}: ${app.windows().map((x) => x.url()).join(', ')}`)
}
const shot = async (p: Page, name: string) => { if (process.env.SHOTS) { mkdirSync(process.env.SHOTS, { recursive: true }); await p.screenshot({ path: join(process.env.SHOTS, `${name}.png`) }).catch(() => {}) } }
const OFF = 'Evoflock doesn’t answer. This is how it was.'
const says = (p: Page, yes: boolean) => p.waitForFunction(([off, y]) => [...document.querySelectorAll('[role=status],[role=alert]')].some((e) => (e as HTMLElement).innerText.includes(off as string)) === y, [OFF, yes] as const, { timeout: 45_000 })

before(async () => {
  const s = createServer().listen(0, '127.0.0.1'); await once(s, 'listening'); port = (s.address() as { port: number }).port; await new Promise((r) => s.close(r))
  base = `http://127.0.0.1:${port}`
  for (const d of ['k', 'c', 'cs', 'env', 'lives', 'home', 'app']) mkdirSync(join(tmp, d))
  writeFileSync(join(tmp, 'k', 'setup.json'), JSON.stringify({ setupDone: true, passwordChanged: true, choices: {} }))
  await start(KEEPER)
  writeFileSync(join(data, 'app.json'), JSON.stringify({ lookForUpdates: false, origin: base }))
  const packed = process.env.ELECTRON
  app = await _electron.launch({ ...(packed ? { executablePath: packed } : {}), args: ['--no-sandbox', `--user-data-dir=${data}`, ...(packed ? [] : [ROOT])] })
})
after(async () => { await app?.close().catch(() => {}); await stop() })

const signIn = async (p: Page) => { await p.waitForSelector('#in:not([hidden]) #pw'); await p.fill('#pw', PASSWORD); await p.click('#in button[type="submit"]'); await p.waitForSelector('#in', { state: 'hidden' }); await p.waitForSelector('#page h1') }
/** A house keeps who is signed in only while it runs, so after it starts again the page asks for the password: once, with an empty field. */
async function asksAgain(p: Page): Promise<void> {
  await p.waitForSelector('#in:not([hidden]) #pw', { timeout: 45_000 })
  assert.equal(await p.textContent('#pwe'), 'Please sign in again.')
  assert.equal(await p.inputValue('#pw'), '', 'the password typed hours ago is not standing in the field')
  assert.deepEqual(app.windows().map((x) => new URL(x.url()).origin), [base], 'the window stays with its house, it is not sent to the page that asks for an address')
}

test('the house is restarted under the open app: the page says that it is away, and when it is back it asks for the password once and goes on', async () => {
  const p = await page(base)
  await signIn(p)
  await stop()
  await says(p, true)
  await shot(p, 'restart-away')
  await start(KEEPER)
  await asksAgain(p)
  await shot(p, 'restart-back')
  await signIn(p)
  await says(p, false)
  assert.equal(await p.evaluate(() => fetch('/api/creatures').then((r) => r.status)), 200)
})

test('the house comes back as a newer version on the same folder: the app says once that the house is newer as soon as it answers again, and after the one question the page works', async () => {
  const p = await page(base)
  const newer = join(tmp, 'newer')
  for (const part of ['src', 'public', 'extensions']) cpSync(join(KEEPER, part), join(newer, part), { recursive: true })
  writeFileSync(join(newer, 'package.json'), readFileSync(join(KEEPER, 'package.json'), 'utf8').replace(`"version": "${VERSION}"`, `"version": "${NEWER}"`))
  await stop()
  await says(p, true)
  await start(newer)
  assert.equal((await fetch(`${base}/`)).headers.get('x-evoflock-version'), NEWER)
  // the app knows that its house is newer than itself as soon as the house answers the window again: before anybody signs in, and without being started again
  const told = () => (JSON.parse(readFileSync(join(data, 'app.json'), 'utf8')) as { toldAhead?: string }).toldAhead
  for (let i = 0; i < 450 && !told(); i++) await new Promise((r) => setTimeout(r, 100))
  assert.match(String(told()), new RegExp(NEWER.replaceAll('.', '\\.')))
  await asksAgain(p)
  await signIn(p)
  await says(p, false)
  assert.equal(await p.evaluate(() => fetch('/api/creatures').then((r) => r.status)), 200)
  await shot(p, 'upgrade-back')
})
