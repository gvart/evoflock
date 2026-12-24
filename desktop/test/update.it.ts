// The packed app finds a newer version on GitHub, gets it, puts it in and is then that version. GitHub is played here:
// the app is told that its addresses are on this computer. A Mac takes only what is signed, so there is no such test for it.
// Also from 0.2.0, the last one that was called Wren.
//   APP=<the .AppImage or the installer of this version> NEW=<folder with the packed newer one> npm run test:update
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawn, type ChildProcess } from 'node:child_process'
import { copyFileSync, createReadStream, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs'
import { createServer } from 'node:https'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { basename, join, resolve } from 'node:path'
import { chromium, type Browser } from 'playwright-core'

type Said = { version: string; update: { state: string; version: string | null; installs: boolean } }
const WINDOWS = process.platform === 'win32'
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
async function until<T>(what: string, fn: () => T | undefined | false | Promise<T | undefined | false>, seconds = 60): Promise<T> {
  for (const end = Date.now() + seconds * 1000; Date.now() < end; await wait(200)) { const v = await fn(); if (v) return v }
  throw new Error(`never: ${what}`)
}

/** What the app asks GitHub for: the list of releases, which is the latest, and its files. `moved`: the repository has its new
 *  name, and GitHub sends on whoever asks for the old one. */
function github(dir: string, version: string, moved: boolean) {
  const at = mkdtempSync(join(tmpdir(), 'desk-cert-')), key = join(at, 'key.pem'), cert = join(at, 'cert.pem'), tag = `v${version}`
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '2', '-subj', '/CN=github.com', '-keyout', key, '-out', cert], { stdio: 'ignore', env: { ...process.env, MSYS_NO_PATHCONV: '1' } })
  const repo = moved ? 'gvart/evoflock' : 'gvart/wren'
  const page = `https://github.com/${repo}/releases/tag/${tag}`, got: string[] = []
  const server = createServer({ key: readFileSync(key), cert: readFileSync(cert) }, (q, r) => {
    const path = new URL(q.url!, 'https://github.com').pathname, file = join(dir, basename(path))
    const json = (v: unknown) => { r.setHeader('content-type', 'application/json'); r.end(JSON.stringify(v)) }
    if (moved && path.includes('/gvart/wren/')) { r.statusCode = 301; r.setHeader('location', `https://${q.headers.host}${q.url!.replace('/gvart/wren/', '/gvart/evoflock/')}`); r.end() }
    else if (path === `/repos/${repo}/releases`) json([{ draft: false, prerelease: false, html_url: page, assets: [...readdirSync(dir), ...['mac', 'win', 'linux'].map((s) => `Wren-${version}-${s}-is-now-Evoflock.txt`)].map((name) => ({ name })) }]) // the last ones: release.yml
    else if (path === `/${repo}/releases.atom`) r.end(`<?xml version="1.0"?><feed><entry><link rel="alternate" href="${page}"/><title>${tag}</title><content>New</content></entry></feed>`)
    else if (path === `/${repo}/releases/latest`) json({ tag_name: tag })
    else if (path.startsWith(`/${repo}/releases/download/${tag}/`) && existsSync(file)) { got.push(basename(file)); r.setHeader('content-length', statSync(file).size); createReadStream(file).pipe(r) }
    else { r.statusCode = 404; r.end() }
  }).listen(0, '127.0.0.1')
  return { server, got }
}

test('it finds the newer version, gets it, puts it in, and is that version', { timeout: 280_000 }, async () => {
  assert.ok(process.env.APP && process.env.NEW, 'APP and NEW say what to start and what is newer')
  const dir = resolve(process.env.NEW), version = /^version: (\S+)$/m.exec(readFileSync(join(dir, WINDOWS ? 'latest.yml' : 'latest-linux.yml'), 'utf8'))![1]!
  const fromWren = basename(process.env.APP).startsWith('Wren-')
  let program: string, isIn: () => boolean
  if (WINDOWS) {
    assert.ok(process.env.CI, 'this installs Evoflock on the computer: only on a build machine')
    rmSync(join(process.env.LOCALAPPDATA!, 'wren-desktop-updater'), { recursive: true, force: true }) // what another test had fetched would be taken
    execFileSync(resolve(process.env.APP), ['/S'])
    program = join(process.env.LOCALAPPDATA!, 'Programs', ...(fromWren ? ['Wren', 'Wren.exe'] : ['Evoflock', 'Evoflock.exe']))
    const asar = join(program, '..', 'resources', 'app.asar')
    isIn = () => { try { return new RegExp(`"version": ?"${version.replaceAll('.', '\\.')}"`).test(readFileSync(asar, 'latin1')) } catch { return false } }
  } else {
    program = join(mkdtempSync(join(tmpdir(), 'desk-old-')), fromWren ? 'Wren.AppImage' : 'Evoflock.AppImage') // the update replaces it
    copyFileSync(resolve(process.env.APP), program)
    const size = statSync(join(dir, readdirSync(dir).find((n) => n.endsWith('.AppImage'))!)).size, old = statSync(program).ino
    isIn = () => { const s = statSync(program, { throwIfNoEntry: false }); return !!s && s.ino !== old && s.size === size }
  }
  const hub = github(dir, version, !fromWren)
  const port = await until('a port', () => (hub.server.address() as AddressInfo | null)?.port)
  const unpacked = mkdtempSync(join(tmpdir(), 'desk-unpacked-'))
  const said: string[] = [], started: ChildProcess[] = [], browsers: Browser[] = []
  const start = async () => {
    const data = mkdtempSync(join(tmpdir(), 'desk-update-'))
    // an .AppImage is unpacked to run: each start in a folder of its own, or one that ends takes the files of the other
    const app = spawn(program, [`--user-data-dir=${data}`, '--remote-debugging-port=0', '--no-proxy-server', '--ignore-certificate-errors', `--host-resolver-rules=MAP api.github.com 127.0.0.1:${port}, MAP github.com 127.0.0.1:${port}`, ...(WINDOWS ? [] : ['--no-sandbox'])], { stdio: 'pipe', env: { ...process.env, APPIMAGE_EXTRACT_AND_RUN: '1', ...(WINDOWS ? {} : { TMPDIR: mkdtempSync(join(unpacked, 'at-')) }) } })
    started.push(app)
    for (const s of [app.stdout, app.stderr]) s.on('data', (d) => said.push(String(d)))
    const debug = await until('its debugging port', () => { assert.equal(app.exitCode, null, 'the app ended by itself'); try { return readFileSync(join(data, 'DevToolsActivePort'), 'utf8').split('\n')[0] } catch { return undefined } })
    const browser = await chromium.connectOverCDP(`http://127.0.0.1:${debug}`)
    browsers.push(browser)
    const page = await until('its window', () => browser.contexts().flatMap((c) => c.pages()).find((p) => p.url().includes('connect.html')))
    const call = (name: string) => page.evaluate(async (n) => { const r = await (window as unknown as { desk: { call(n: string): Promise<{ ok: boolean; value: unknown; error?: string }> } }).desk.call(n); if (!r.ok) throw new Error(r.error); return r.value }, name)
    return { call, state: () => call('state') as Promise<Said> }
  }
  try {
    const before = await start()
    assert.notEqual((await before.state()).version, version)
    await before.call('lookForUpdate')
    const { update } = await until('the newer version is here', async () => { const s = await before.state(); assert.ok(s.update.installs, `it could not be fetched: ${JSON.stringify(s.update)}`); return s.update.state === 'ready' && s })
    assert.equal(update.version, version)
    assert.ok(hub.got.some((n) => n.startsWith('Evoflock-')), hub.got.join())
    await before.call('getUpdate').catch(() => { /* it may be gone before it answers */ })
    await until('the newer version is put in', isIn)
    await wait(WINDOWS ? 8000 : 1000) // the installer ends, and what it starts is up
    // the folder stays where it was, the program in it has the new name
    if (WINDOWS) program = join(program, '..', 'Evoflock.exe')
    assert.equal((await (await start()).state()).version, version)
  } catch (err) { console.error(said.join(''), hub.got.join()); throw err } finally {
    for (const b of browsers) await b.close().catch(() => {})
    for (const p of started) p.kill()
    if (WINDOWS) {
      for (const exe of ['Evoflock.exe', 'Wren.exe']) try { execFileSync('taskkill', ['/F', '/IM', exe]) } catch { /* none is left */ }
      // or the next test would find it
      const at = join(program, '..'), un = existsSync(at) && readdirSync(at).find((n) => /^Uninstall .*\.exe$/.test(n))
      if (un) { execFileSync(join(at, un), ['/S']); await until('it is uninstalled', () => !existsSync(program)) }
    }
    else try { execFileSync('pkill', ['-9', '-f', unpacked]) } catch { /* none is left */ } // the one that the update started
    hub.server.closeAllConnections(); hub.server.close()
  }
})
