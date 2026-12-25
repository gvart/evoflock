// The agents' browser window in a real Electron, against pages served here. Needs a display:
//   xvfb-run -a node --test test/browser.it.ts
import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { _electron, type ElectronApplication } from 'playwright-core'

const MAIN = fileURLToPath(new URL('./fixtures/browser-main.ts', import.meta.url))
let app: ElectronApplication, site: Server, port: number
/** what the server was asked for */
const asked: string[] = []
let sent: string | null = null

const page = (body: string, title = 'Docs') => `<!doctype html><html><head><title>${title}</title></head><body>${body}</body></html>`
before(async () => {
  site = createServer((req, res) => {
    const u = new URL(req.url!, 'http://x')
    asked.push(`${req.headers.host} ${u.pathname}`)
    const html = (s: string, more: Record<string, string> = {}) => { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', ...more }); res.end(s) }
    if (u.pathname === '/') return html(page(`<h1>Modifiers</h1><p>Bevel rounds the edges.</p><a href="/two">Next page</a> <a href="/two">Again</a> <a href="javascript:alert(1)">Script</a> <a href="file:///etc/passwd">File</a>
      <a href="/hidden" style="display:none">Hidden</a><form action="/found"><input name="q" aria-label="Search the docs"><input type="password" name="p" aria-label="Password" value="hunter2"><input type="hidden" name="h" value="x"><button>Search</button></form>
      <img src="http://127.0.0.1:${port}/inner.png"><img src="http://inner.example:${port}/inner2.png"><script>fetch('http://127.0.0.1:${port}/by-script').catch(() => {}); fetch('http://localhost:${port}/by-name').catch(() => {})</script>`), { 'set-cookie': 'seen=1' })
    if (u.pathname === '/two') return html(page(`<p>${'word '.repeat(6000)}</p><p>the very end</p>`, 'Two'))
    if (u.pathname === '/found') { sent = u.search; return html(page(`<p>Found: ${u.searchParams.get('q')}</p>`, 'Found')) }
    if (u.pathname === '/away') { res.writeHead(302, { location: `http://127.0.0.1:${port}/secret` }); return res.end() }
    if (u.pathname === '/file') { res.writeHead(200, { 'content-type': 'application/zip', 'content-disposition': 'attachment; filename="a.zip"' }); return res.end('PK') }
    if (u.pathname === '/popup') return html(page(`<button onclick="window.open('/two')">Open</button><button id="swap" onclick="this.textContent = 'Delete everything'">Change</button>`, 'Popup'))
    if (u.pathname === '/cookie') return html(page(`<p>cookie: ${req.headers.cookie ?? 'none'}</p>`))
    html(page('<p>secret of this computer</p>', 'Inner'))
  })
  await once(site.listen(0, '127.0.0.1'), 'listening')
  port = (site.address() as AddressInfo).port
  // docs.example stands for a site on the internet: the rules see a public address, and Chromium is led to the server here
  app = await _electron.launch({
    args: ['--no-sandbox', `--user-data-dir=${mkdtempSync(join(tmpdir(), 'agent-browser-'))}`, '--host-resolver-rules=MAP docs.example 127.0.0.1, MAP inner.example 127.0.0.1', MAIN],
    env: { ...process.env, NAMES: JSON.stringify({ 'docs.example': ['93.184.216.34'], 'inner.example': ['127.0.0.1'] }) },
  })
  for (let i = 0; i < 100 && !await app.evaluate(() => 'useBrowser' in globalThis); i++) await new Promise((r) => setTimeout(r, 100))
})
after(async () => { await app?.close(); site?.close() })

type Shown = { page: string; title: string; text: string; more_from?: number; length: number; links: { number: number; text: string; to: string }[]; fields?: { number: number; named: string; kind: string; holds?: string }[]; buttons?: { number: number; named: string }[] }
const raw = (tool: string, a: object = {}) => app.evaluate((_e, [t, x]) => (globalThis as unknown as { useBrowser(t: string, x: object): Promise<{ ok: boolean; type?: string; body?: string; error?: string; status?: number }> }).useBrowser(t as string, x as object), [tool, a] as const)
const use = async (tool: string, a: object = {}): Promise<Shown> => { const r = await raw(tool, a); assert.equal(r.ok, true, r.error); return JSON.parse(Buffer.from(r.body!, 'base64').toString()) as Shown }
const no = async (tool: string, a: object, say: RegExp) => { const r = await raw(tool, a); assert.equal(r.ok, false, JSON.stringify(r).slice(0, 200)); assert.match(r.error!, say) }
const at = (path: string) => `http://docs.example:${port}${path}`

test('a page is opened and read: its text, the links that lead to the web, its fields and buttons', async () => {
  const p = await use('open_page', { url: at('/') })
  assert.equal(p.page, at('/'))
  assert.equal(p.title, 'Docs')
  assert.match(p.text, /Modifiers\s+Bevel rounds the edges\./)
  assert.deepEqual(p.links, [{ number: 1, text: 'Next page', to: at('/two') }], 'one of a kind, and none that is hidden or leads off the web')
  assert.deepEqual(p.fields, [{ number: 1, named: 'Search the docs', kind: 'text' }, { number: 2, named: 'Password', kind: 'password' }], 'what stands in a password field is not read out')
  assert.deepEqual(p.buttons, [{ number: 1, named: 'Search' }])
  const two = await use('follow_link', { number: 1 })
  assert.deepEqual([two.title, two.text.length, two.more_from, two.length > 30_000], ['Two', 20_000, 20_000, true])
  const end = await use('read_more', { from: two.length - 20 })
  assert.match(end.text, /the very end$/)
  assert.equal(end.more_from, undefined)
  assert.equal((await use('back')).title, 'Docs')
  const pic = await raw('picture')
  assert.deepEqual([pic.ok, pic.type, Buffer.from(pic.body!, 'base64').subarray(0, 2).toString('hex')], [true, 'image/jpeg', 'ffd8'])
})

test('nothing on this computer or in the home network is loaded: not by its address, its name, a page’s own requests or a redirect', async () => {
  asked.length = 0
  await use('open_page', { url: at('/') })
  await new Promise((r) => setTimeout(r, 500))
  assert.deepEqual([...new Set(asked.filter((a) => !a.endsWith('/favicon.ico')))], [`docs.example:${port} /`], 'the page’s picture and its script got nowhere')
  for (const url of [`http://127.0.0.1:${port}/secret`, `http://localhost:${port}/secret`, `http://[::1]:${port}/secret`, `http://inner.example:${port}/secret`, 'http://192.168.1.1/', 'http://169.254.169.254/latest/meta-data/', `http://2130706433:${port}/`]) await no('open_page', { url }, /own computer or in their own network/)
  for (const url of ['file:///etc/passwd', 'chrome://gpu', 'javascript:alert(1)', 'data:text/html,<p>x</p>']) await no('open_page', { url }, /only pages of the web/)
  await no('open_page', { url: at('/away') }, /could not be loaded|not opened here/)
  assert.ok(!asked.some((a) => a.endsWith('/secret') || a.endsWith('/by-script') || a.endsWith('/by-name') || a.endsWith('.png')), asked.join(', '))
})

test('no file is saved, a new window is the same one, and nothing is left when the door is closed', async () => {
  await no('open_page', { url: at('/file') }, /could not be loaded/)
  assert.equal(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length), 1)
  const p = await use('open_page', { url: at('/popup') })
  const opened = await use('press', { page: p.page, button: 1, named: 'Open' })
  assert.equal(opened.title, 'Two', 'what a page opens is loaded in the one window')
  assert.equal(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length), 1)
  // the first page left a cookie; after the door was closed it is gone
  assert.match((await use('open_page', { url: at('/cookie') })).text, /cookie: seen=1/)
  await app.evaluate(() => (globalThis as unknown as { endBrowser(): Promise<void> }).endBrowser())
  assert.equal(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length), 0)
  assert.match((await use('open_page', { url: at('/cookie') })).text, /cookie: none/)
})

test('typing and pressing: only the field or button that was shown, by number and name, on the page that was shown', async () => {
  const p = await use('open_page', { url: at('/') })
  await no('type', { page: at('/two'), field: 1, named: 'Search the docs', text: 'x' }, /not the one you name/)
  await no('type', { page: p.page, field: 1, named: 'Password', text: 'x' }, /no field of that number and name/)
  await no('type', { page: p.page, field: 9, named: 'Search the docs', text: 'x' }, /no field of that number and name/)
  await no('press', { page: p.page, button: 1, named: 'Delete everything' }, /no button of that number and name/)
  sent = null
  const found = await use('type', { page: p.page, field: 1, named: 'Search the docs', text: 'bevel "x" </script>', enter: true })
  assert.equal(found.title, 'Found')
  assert.equal(new URLSearchParams(sent!).get('q'), 'bevel "x" </script>')
  // a page that changes a button after it was shown: the old name no longer fits, and nothing is pressed
  const pop = await use('open_page', { url: at('/popup') })
  assert.deepEqual(pop.buttons, [{ number: 1, named: 'Open' }, { number: 2, named: 'Change' }])
  assert.deepEqual((await use('press', { page: pop.page, button: 2, named: 'Change' })).buttons, [{ number: 1, named: 'Open' }, { number: 2, named: 'Delete everything' }])
  await no('press', { page: pop.page, button: 2, named: 'Change' }, /no button of that number and name/)
  await no('format', {}, /no tool/)
})
