// The real app against a real observatory with seeded creatures. Needs a display and an installed keeper/ (npm ci there):
//   xvfb-run -a npm run test:app
// SHOTS=<folder> keeps pictures of every window. ELECTRON=<program> tests a packed app instead of the source.
import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer, request } from 'node:http'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { _electron, type ElectronApplication, type Page } from 'playwright-core'
import { createBrain, makeWorld, PASSWORD, T0, type World } from '../../keeper/test/fixtures/seed.ts'
import { EventLog } from '../../keeper/src/log.ts'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const data = mkdtempSync(join(tmpdir(), 'desk-app-'))
let w: World, app: ElectronApplication, log2: EventLog, brain2: string
const sent2: { do: string; text?: string }[] = []

const life = (dir: string, mode: string) => {
  writeFileSync(join(dir, 'lives.json'), JSON.stringify([{ lifeId: 1, name: null, bornAt: T0 - 3_600_000, lifespanDays: null, diesAt: null, diedAt: null, mode, archivePath: null, lastWords: null }]))
  writeFileSync(join(dir, 'life.json'), JSON.stringify({ lifeId: 1, mode }))
}
async function launch(...args: string[]) {
  const packed = process.env.ELECTRON
  app = await _electron.launch({ ...(packed ? { executablePath: packed } : {}), args: ['--no-sandbox', '--use-fake-device-for-media-stream', `--user-data-dir=${data}`, ...(packed ? [] : [ROOT]), ...args] })
}
/** One of the app's windows, by the file or address it shows. */
async function page(part: string): Promise<Page> {
  for (let i = 0; i < 100; i++) {
    const p = app.windows().find((x) => x.url().includes(part))
    if (p) return p
    await new Promise((r) => setTimeout(r, 100))
  }
  throw new Error(`no window with ${part}: ${app.windows().map((x) => x.url()).join(', ')}`)
}
async function until(what: string, fn: () => unknown | Promise<unknown>, times = 100) {
  for (let i = 0; i < times; i++) { if (await fn()) return; await new Promise((r) => setTimeout(r, 100)) }
  assert.fail(`never: ${what} (sent: ${JSON.stringify(sent2.map((c) => c.do))})`)
}
/** A picture for a person to look at. A window that has drawn nothing yet can't give one: that fails no test. */
async function shot(p: Page, name: string) {
  if (!process.env.SHOTS) return
  mkdirSync(process.env.SHOTS, { recursive: true })
  for (let i = 0; i < 5; i++) {
    try { await p.screenshot({ path: join(process.env.SHOTS, `${name}.png`), omitBackground: true }); return } catch { await new Promise((r) => setTimeout(r, 200)) }
  }
  console.error(`no picture of ${name}`)
}
const visible = (part: string) => app.evaluate(({ BrowserWindow }, x) => BrowserWindow.getAllWindows().some((b) => b.isVisible() && b.webContents.getURL().includes(x)), part)

before(async () => {
  w = await makeWorld({
    settings: true,
    web: (dir) => {
      const d2 = join(dir, 'c2')
      mkdirSync(d2)
      mkdirSync(join(dir, 'board'))
      brain2 = join(d2, 'brain.db')
      const db = createBrain(brain2)
      db.prepare("INSERT INTO wakes (reason, started_at, ended_at, status, cost_usd, note, title) VALUES ('first', ?, NULL, 'running', 0, NULL, 'looking around')").run(T0 - 60_000)
      db.prepare("INSERT INTO state (key, value) VALUES ('name', 'Fern')").run()
      db.close()
      life(dir, 'with'); life(d2, 'with')
      log2 = new EventLog(join(d2, 'events.db'))
      return {
        evoflock: { base: 'http://127.0.0.1:9' }, // the real site is not asked in a test
        keeperData: dir, creatureData: dir, boardDb: join(dir, 'board', 'board.db'),
        creatures: {
          list: () => [{ id: 1, runtime: 'bare' as const }, { id: 2, runtime: 'container' as const }],
          options: (id: number) => (id !== 2 ? null : { log: log2, brainPath: brain2, shotsDir: d2, backupDir: d2, keeperData: d2, creatureData: d2, clock: () => T0, timeZone: 'Europe/Berlin', send: async (c) => { if (['message', 'pause', 'resume'].includes(c.do)) sent2.push(c as { do: string }); return { ok: true } } }),
        },
      }
    },
  })
  writeFileSync(join(w.dir, 'setup.json'), JSON.stringify({ setupDone: true, passwordChanged: true, choices: {} }))
  writeFileSync(join(data, 'app.json'), JSON.stringify({ lookForUpdates: false })) // GitHub is not asked in a test
  await launch()
})
after(async () => { await app?.close().catch(() => {}); await w?.close(); log2?.close() })

test('the first start asks for the address, and says plainly what is wrong with one', async () => {
  const p = await page('connect.html')
  await shot(p, 'connect')
  await p.waitForSelector('#to-here')
  assert.ok(await p.isVisible('#to-other'))
  await p.click('#to-address')
  await p.fill('#address', '127.0.0.1:1')
  await p.click('#go')
  await p.waitForFunction(() => /Nothing answers/.test(document.getElementById('said')!.textContent!))
  const other = createServer((_q, r) => r.end('{"hello":1}')).listen(0, '127.0.0.1')
  await once(other, 'listening')
  await p.fill('#address', `127.0.0.1:${(other.address() as { port: number }).port}`)
  await p.click('#go')
  await p.waitForFunction(() => /not Evoflock/.test(document.getElementById('said')!.textContent!))
  other.close()
  await p.fill('#address', w.base.slice('http://'.length))
  await p.click('#go')
})

test('the window shows the observatory; its page gets none of the app’s own bridge; a login there counts for the app', async () => {
  const p = await page(w.base)
  await p.waitForSelector('#in:not([hidden]) #pw')
  assert.deepEqual(await p.evaluate(() => ['desk', 'require', 'process'].filter((k) => k in window)), [])
  await p.fill('#pw', PASSWORD)
  await p.click('#in button[type="submit"]')
  await p.waitForSelector('#page h1')
  assert.deepEqual(await p.evaluate(() => fetch('/api/creatures').then((r) => r.json()).then((d: { creatures: { name: string }[] }) => d.creatures.map((c) => c.name).slice(1))), ['Fern'])
  assert.ok(Number(/Chrome\/(\d+)/.exec(await p.evaluate(() => navigator.userAgent))?.[1]) >= 152, 'a live canvas needs Chromium 152')
  await shot(p, 'window')
})

test('the window has one size: no zoom in the menu, by keys, wheel or pinch, and a size of an older version is taken back', async () => {
  const p = await page(w.base)
  const roles = await app.evaluate(({ Menu }) => { const all = (m: Electron.Menu): string[] => m.items.flatMap((i) => [String(i.role ?? ''), ...(i.submenu ? all(i.submenu) : [])]); return all(Menu.getApplicationMenu()!) })
  assert.deepEqual(roles.filter((r) => /zoom(in|out)|resetzoom/i.test(r)), [])
  const size = () => p.evaluate(() => [devicePixelRatio, innerWidth, visualViewport!.scale])
  const send = (what: 'keys' | 'wheel' | 'level') => app.evaluate(async ({ BrowserWindow }, [base, how]) => {
    const wc = BrowserWindow.getAllWindows().find((b) => b.webContents.getURL().startsWith(base!))!.webContents
    if (how === 'level') wc.setZoomLevel(2)
    if (how === 'keys') for (const keyCode of ['=', '+', '-']) for (const type of ['keyDown', 'keyUp'] as const) wc.sendInputEvent({ type, keyCode, modifiers: ['control'] })
    if (how === 'wheel') wc.sendInputEvent({ type: 'mouseWheel', x: 300, y: 300, deltaX: 0, deltaY: 120, modifiers: ['control'] })
    await new Promise((r) => setTimeout(r, 300))
  }, [w.base, what])
  const before = await size()
  await send('keys'); await send('wheel')
  const cdp = await p.context().newCDPSession(p)
  await cdp.send('Input.synthesizePinchGesture', { x: 300, y: 300, scaleFactor: 2 })
  assert.deepEqual(await size(), before)
  // the size that an older version kept for this address
  await send('level')
  assert.notDeepEqual(await size(), before)
  await p.reload()
  await p.waitForSelector('#page h1')
  await until('it has its size again', async () => JSON.stringify(await size()) === JSON.stringify(before))
})

test('"select all" in the menu takes the text one is in, never the whole page', async () => {
  const p = await page(w.base)
  const all = async () => { await app.evaluate(({ BrowserWindow }, base) => { const b = BrowserWindow.getAllWindows().find((x) => x.webContents.getURL().startsWith(base))!; b.webContents.selectAll() }, w.base); await new Promise((r) => setTimeout(r, 200)); return p.evaluate(() => String(getSelection()).trim()) }
  assert.equal(await p.evaluate(() => getComputedStyle(document.querySelector('#page h1')!).userSelect), 'none')
  await p.locator('#page h1').first().click()
  assert.equal(await all(), '')
  await p.evaluate(() => { const t = document.createElement('p'); t.id = 'copy-me'; t.className = 'cpy'; t.style.cssText = 'position:fixed;z-index:99;left:300px;top:300px'; t.textContent = 'only this'; document.body.append(t) })
  await p.click('#copy-me')
  assert.equal(await all(), 'only this')
  await p.evaluate(() => document.getElementById('copy-me')!.remove())
})

test('the page may fill the whole screen, for a film, and a frame in it may not', async () => {
  await page(w.base)
  const ask = (of: string) => app.evaluate(async ({ BrowserWindow }, [base, js]) => BrowserWindow.getAllWindows().find((x) => x.webContents.getURL().startsWith(base!))!.webContents.executeJavaScript(js!, true) as Promise<string>, [w.base, `(async () => {
    const f = document.createElement('iframe'); f.allow = 'fullscreen'; document.body.append(f)
    const el = ${of}; const said = await Promise.race([el.requestFullscreen().then(() => 'whole', () => 'refused'), new Promise((r) => setTimeout(r, 4000, 'no answer'))])
    if (document.fullscreenElement) await document.exitFullscreen(); f.remove(); return said })()`])
  assert.equal(await ask('document.body'), 'whole')
  assert.notEqual(await ask('f.contentDocument.documentElement'), 'whole')
})

test('a web page in the chat is shown as it looks, cut off from everything, and may fill the whole screen', async () => {
  const p = await page(w.base)
  const room = await p.evaluate(async () => {
    const send = async (path: string, body: string, type = 'application/json') => (await fetch(`/api/chat${path}`, { method: 'POST', headers: { 'content-type': type }, body })).json()
    const { room } = await send('/rooms', JSON.stringify({ name: 'Pages', members: [1, 2] }))
    const { file } = await send('/files?name=plan.html', `<h1>A plan</h1><script>fetch('/api/chat').then(() => 'open', () => 'shut').then((x) => { document.body.append(x) })</script>`, 'application/octet-stream')
    await send(`/rooms/${room.id}/messages`, JSON.stringify({ text: 'Look', files: [file.id] }))
    await import('/lib/chat.js' as string).then((m) => m.loadChat())
    location.hash = `#/talk/${room.id}`
    return room.id as number
  })
  assert.ok(room)
  await p.getByRole('button', { name: 'Open plan.html' }).click()
  const inside = p.frameLocator('.avl iframe')
  await inside.getByRole('heading', { name: 'A plan' }).waitFor()
  await inside.getByText('shut').waitFor()
  await shot(p, 'shared-page')
  await p.getByRole('button', { name: 'Whole screen' }).click()
  await until('the whole screen', () => p.evaluate(() => document.fullscreenElement?.classList.contains('avw') === true))
  await p.evaluate(() => document.exitFullscreen())
  await p.getByRole('region', { name: 'plan.html' }).getByRole('button', { name: 'Close' }).click()
})

test('the page can’t be led elsewhere: other addresses go to the person’s browser, and only web ones', async () => {
  const p = await page(w.base)
  await app.evaluate(({ shell }) => { const g = globalThis as unknown as { opened: string[] }; g.opened = []; shell.openExternal = async (u) => { g.opened.push(u) } })
  await p.evaluate(() => { window.open('https://example.com/sign-in'); window.open('file:///etc/passwd'); location.href = 'https://example.org/' })
  await until('both opened outside', async () => (await app.evaluate(() => (globalThis as unknown as { opened: string[] }).opened.length)) === 2)
  assert.deepEqual(await app.evaluate(() => (globalThis as unknown as { opened: string[] }).opened), ['https://example.com/sign-in', 'https://example.org/'])
  assert.ok(p.url().startsWith(w.base))
  assert.equal(app.windows().length, 1)
})

test('with the window closed they look over the edge; a press there opens the one chat, and a message arrives', async () => {
  await app.evaluate(({ BrowserWindow }) => { BrowserWindow.getAllWindows()[0]!.close() })
  const p = await page('edge.html')
  await until('the edge shows', () => visible('edge.html'))
  assert.equal(await visible(w.base), false)
  await until('two heads', async () => (await p.locator('.head').count()) === 2)
  await shot(p, 'edge')
  await p.click('.head[aria-label^="Write to Fern"]')
  await p.waitForSelector('#chat:not([hidden])')
  assert.equal(await p.textContent('#name'), 'Fern')
  await p.fill('#text', 'Good morning, Fern')
  await p.press('#text', 'Enter')
  await until('it was sent', () => sent2.some((c) => c.do === 'message'))
  assert.deepEqual(sent2.filter((c) => c.do === 'message'), [{ do: 'message', text: 'Good morning, Fern' }])
  await until('the field is empty', async () => (await p.inputValue('#text')) === '')
  // its answer, as its program would store it
  const db = w.brain.call(null) && new (await import('node:sqlite')).DatabaseSync(brain2)
  db.prepare("INSERT INTO messages (direction, text, at, read_at) VALUES ('in', 'Good morning, Fern', ?, ?), ('out', 'Good morning. I found <b>moss</b>.', ?, NULL)").run(T0 - 3000, T0 - 2000, T0 - 1000)
  db.close()
  await p.waitForSelector('.msg.it', { timeout: 15_000 })
  assert.match((await p.textContent('.msg.it'))!, /<b>moss<\/b>/) // words are words, never a page
  assert.match((await p.textContent('.msg.me'))!, /read$/)
  await shot(p, 'chat')
  await p.press('#text', 'Escape')
  await p.waitForSelector('#chat', { state: 'hidden' })
})

test('a message is told outside the window, once, and the notice goes when it was read elsewhere', async () => {
  await app.evaluate(({ Notification }) => {
    const g = globalThis as unknown as { told: string[] }
    g.told = []
    Object.assign(Notification, { isSupported: () => true })
    const { close } = Notification.prototype
    Notification.prototype.show = function () { g.told.push(this.title) }
    Notification.prototype.close = function () { g.told.push(`gone: ${this.title}`); close.call(this); this.emit('close', {} as never) }
  })
  const told = () => app.evaluate(() => (globalThis as unknown as { told: string[] }).told)
  const db = new (await import('node:sqlite')).DatabaseSync(brain2)
  db.prepare("INSERT INTO messages (direction, text, at, read_at) VALUES ('out', 'The ferns are out.', ?, NULL)").run(Date.now())
  db.close()
  // it looks every twenty seconds
  await until('it is told', async () => (await told()).length > 0, 300)
  assert.deepEqual(await told(), ['Fern wrote to you'])
  const login = await fetch(`${w.base}/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: PASSWORD }) })
  const r = await fetch(`${w.base}/api/reads`, { method: 'POST', headers: { 'content-type': 'application/json', origin: w.base, cookie: login.headers.get('set-cookie')!.split(';')[0]! }, body: JSON.stringify({ talk: 2 }) })
  assert.equal(r.status, 200)
  await until('it goes', async () => (await told()).length > 1, 300)
  assert.deepEqual(await told(), ['Fern wrote to you', 'gone: Fern wrote to you'])
})

test('the app’s settings are kept; a key that would take a letter away is refused; the key is really there', async () => {
  const edge = await page('edge.html')
  await edge.evaluate(() => (window as unknown as { desk: { call(n: string): Promise<unknown> } }).desk.call('prefs'))
  const p = await page('settings.html')
  await p.waitForFunction(() => /\S/.test(document.getElementById('key')!.textContent!))
  await shot(p, 'settings')
  await p.click('#key')
  await p.keyboard.press('k')
  assert.match((await p.textContent('#key-why'))!, /Hold Ctrl/)
  await p.keyboard.press('Control+Alt+k')
  await p.waitForFunction(() => document.getElementById('key')!.textContent === 'Ctrl + Alt + K')
  assert.equal(await app.evaluate(({ globalShortcut }) => globalShortcut.isRegistered('Control+Alt+K')), true)
  assert.equal(await app.evaluate(({ globalShortcut }) => globalShortcut.isRegistered('Alt+Space')), false)
  await p.click('input[name="onClose"][value="sleep"]')
  await p.click('input[name="theme"][value="light"]')
  await p.waitForFunction(() => matchMedia('(prefers-color-scheme: light)').matches)
  await shot(p, 'settings-light')
  const refused = await p.evaluate(() => (window as unknown as { desk: { call(n: string, a: unknown): Promise<{ ok: boolean }> } }).desk.call('set', { origin: 'http://evil' }))
  assert.equal(refused.ok, false)
  await p.click('input[name="theme"][value="dark"]')
})

type Choices = { prefs: Record<string, unknown>; canStart: boolean; keyWorks: boolean; version: string; platform: string; update: { state: string } }
type Bridge = { read(): Promise<Choices>; set(v: unknown): Promise<Choices>; choosingKey(on: boolean): Promise<void>; lookForUpdate(): Promise<{ state: string }>; onChange(fn: (c: Choices) => void): () => void }

test('the observatory’s page can read and change the choices about the app, and nothing else', async () => {
  const p = await page(w.base)
  for (const path of ['/', '/#/app']) {
    await p.goto(w.base + path)
    const r = await p.evaluate(async () => {
      const a = (window as unknown as { wrenApp: Bridge }).wrenApp, heard: unknown[] = []
      const off = a.onChange((c) => heard.push(c.prefs.tellDrew))
      const first = await a.read(), set = await a.set({ tellDrew: true, onClose: 'live' })
      const no = async (v: unknown) => a.set(v).then(() => 'taken', (e: Error) => e.message)
      const refused = [await no({ origin: 'http://evil' }), await no({ tellDrew: 1 }), await no(null)]
      off()
      await a.set({ tellDrew: false, onClose: 'sleep' })
      return { has: Object.keys(a).sort(), first, set, refused, heard }
    })
    assert.deepEqual(r.has, ['addComputer', 'choosingKey', 'getUpdate', 'houseErased', 'lookForUpdate', 'mac', 'onChange', 'onFullScreen', 'publish', 'read', 'record', 'set', 'speech', 'updateHouse'])
    assert.deepEqual([r.first.prefs.onClose, r.first.prefs.key, r.first.prefs.tellDrew, r.first.canStart, r.first.update.state], ['sleep', 'Control+Alt+K', false, Boolean(process.env.ELECTRON), 'never'])
    assert.ok(!JSON.stringify(r.first).includes(w.base))
    assert.deepEqual([r.set.prefs.onClose, r.set.prefs.tellDrew], ['live', true])
    assert.deepEqual(r.refused, ['origin can’t be set to that', 'tellDrew can’t be set to that', 'no such setting'])
    assert.deepEqual(r.heard, [true])
  }
  // the key of every program is let go while a new one is pressed
  const has = () => app.evaluate(({ globalShortcut }) => globalShortcut.isRegistered('Control+Alt+K'))
  await p.evaluate(() => (window as unknown as { wrenApp: Bridge }).wrenApp.choosingKey(true))
  assert.equal(await has(), false)
  await p.evaluate(() => (window as unknown as { wrenApp: Bridge }).wrenApp.choosingKey(false))
  assert.equal(await has(), true)
})

test('what is said aloud is recorded by the app, also for a house without a safe address, and then nothing listens', async () => {
  const p = await page(w.base), windows = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().filter((b) => b.webContents.getURL().endsWith('/record.html')).length)
  const r = await p.evaluate(async () => {
    const { record } = (window as unknown as { wrenApp: { record(what: string): Promise<any> } }).wrenApp
    await record('start')
    let loud = 0
    for (let i = 0; i < 25; i++) { loud = Math.max(loud, await record('level')); await new Promise((done) => setTimeout(done, 100)) }
    const { bytes, type } = await record('stop')
    return { loud, type, size: bytes.length as number, head: [...bytes.slice(0, 4)] as number[], after: await record('stop').then(() => 'more', (e: Error) => e.message), other: await record('open').then(() => 'done', (e: Error) => e.message) }
  })
  assert.ok(r.loud > 0.05 && r.size > 2000, JSON.stringify(r))
  assert.deepEqual([r.type, r.head, r.after, r.other], ['audio/webm', [0x1a, 0x45, 0xdf, 0xa3], 'The recording has ended.', 'no such call'])
  assert.equal(await windows(), 0)
  // a page that goes away takes the microphone along
  await p.evaluate(() => (window as unknown as { wrenApp: { record(what: string): Promise<any> } }).wrenApp.record('start'))
  assert.equal(await windows(), 1)
  await p.reload()
  await until('the microphone is closed', async () => await windows() === 0)
})

test('nothing that writes down speech is there until it is asked for, and the page can only ask for that', async () => {
  const p = await page(w.base), r = await p.evaluate(async () => {
    const { speech } = (window as unknown as { wrenApp: { speech(what: unknown): Promise<any> } }).wrenApp, no = (what: unknown) => speech(what).then(() => 'done', (e: Error) => e.message)
    return { state: await speech('state'), early: await no(new Float32Array(1600)), other: await no('remove') }
  })
  assert.deepEqual([r.state.state, r.state.trouble, r.early, r.other], ['none', null, 'Nothing here writes down speech yet.', 'no such call'])
  assert.ok(r.state.fetches > 400 && r.state.takes > r.state.fetches)
})

test('no frame in the page and no other address of the observatory gets to the app', async () => {
  const p = await page(w.base)
  const frame = await p.evaluate(async () => {
    const f = document.createElement('iframe')
    f.srcdoc = '<p>a frame of the same origin</p>' // any other address is refused by the observatory already
    document.body.append(f)
    await new Promise((r) => { f.onload = r })
    const has = 'wrenApp' in f.contentWindow!
    f.remove()
    return has
  })
  assert.equal(frame, false)
  await p.goto(`${w.base}/api/creatures`)
  assert.equal(await p.evaluate(() => (window as unknown as { wrenApp: Bridge }).wrenApp.read().then(() => 'given', (e: Error) => e.message)), 'refused')
  await p.goto(w.base)
})

test('the panel says who is awake and pauses all', async () => {
  // the system draws the bar and no test can press it: the panel's own page is opened here as the app does it
  await app.evaluate(({ BrowserWindow }, [ui, preload]) => {
    const b = new BrowserWindow({ width: 372, height: 420, show: true, frame: false, webPreferences: { preload, sandbox: true } })
    void b.loadFile(ui!)
  }, process.env.ELECTRON ? [] : [join(ROOT, 'ui', 'panel.html'), join(ROOT, 'src', 'preload.cjs')])
  const p = await page('panel.html')
  await p.waitForFunction(() => /awake/.test(document.getElementById('heading')!.textContent!))
  assert.equal(await p.textContent('#heading'), 'One is awake')
  // the bodies are the pages' own drawings, not the plain stand-ins
  await p.waitForFunction(() => { const rows = [...document.querySelectorAll('.who')]; return rows.length > 1 && rows.every((r) => r.querySelector<HTMLImageElement>('img.pic')?.naturalWidth) })
  await shot(p, 'panel')
  // by keys, as in a system's menu: nothing is lit at first, the arrows go round, a letter finds its line
  const lit = () => p.evaluate(() => { const a = document.activeElement; return a === document.body ? '' : a!.querySelector('.txt')?.textContent ?? a!.textContent })
  assert.equal(await lit(), '')
  // the menu may open under the pointer: it lights a line only once it moves
  assert.deepEqual(await p.evaluate(() => {
    const row = document.getElementById('write')!, is = () => document.activeElement === row
    const move = (screenX: number) => { row.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, screenX, screenY: 9 })); return is() }
    window.dispatchEvent(new Event('blur'))
    const seen = [move(5), move(5), move(6)]
    window.dispatchEvent(new Event('blur'))
    return [...seen, is()]
  }), [false, false, true, false])
  await p.keyboard.press('ArrowUp')
  assert.equal(await lit(), 'Quit Evoflock')
  await p.keyboard.press('ArrowUp')
  assert.equal(await lit(), 'This computer')
  await p.keyboard.press('End')
  await p.keyboard.press('ArrowDown')
  assert.equal(await lit(), await p.evaluate(() => { const b = document.querySelector('button')!; return b.querySelector('.txt')?.textContent ?? b.textContent }))
  await p.keyboard.press('w')
  assert.equal(await lit(), 'Write to someone')
  const before = sent2.length
  await p.click('#pause')
  await until('Fern was paused', () => sent2.slice(before).some((c) => c.do === 'pause'))
  assert.ok(w.sent.some((c) => c.do === 'pause'))
  await p.click('#pause')
  await until('Fern goes on', () => sent2.at(-1)?.do === 'resume')
  await app.evaluate(({ BrowserWindow }) => { BrowserWindow.getAllWindows().find((b) => b.webContents.getURL().includes('panel.html'))!.destroy() })
})

test('"Open in Evoflock" on a site shows that agent, and brings nothing in; a link to anywhere else shows only the window', async () => {
  const press = (link: string) => app.evaluate(({ app: a }, l) => { a.emit('second-instance', {}, ['evoflock', l]) }, link)
  await press('evoflock://agents/@ada-l/marlow')
  const p = await page('#/agent/@ada-l/marlow')
  assert.ok(p.url().startsWith(w.base))
  await until('the window shows', () => visible(w.base))
  await press('evoflock://settings/safety')
  await new Promise((r) => setTimeout(r, 300))
  assert.ok(p.url().endsWith('#/agent/@ada-l/marlow'))
  await p.evaluate(() => { location.hash = '#/' })
})

test('"all pause" on closing: quitting pauses them, and the next start lets them go on, still logged in', async () => {
  const before = sent2.length
  await app.close()
  assert.equal(sent2.at(-1)?.do, 'pause')
  assert.equal(sent2.length, before + 1)
  await launch()
  const p = await page(w.base)
  await p.waitForSelector('#page h1')
  await until('they go on', () => sent2.at(-1)?.do === 'resume')
})

test('a house here that is older than the app: that is said, the old one can be used meanwhile, and the new pages come by themselves', { skip: process.platform !== 'linux' }, async () => {
  await app.close()
  // a pretended Docker: its house is from an older version, and the new one is built once `go` is there. The first time that fails
  const bin = join(data, 'bin'), go = join(data, 'go'), broken = join(data, 'broken'), made = join(data, 'made'), before = readFileSync(join(data, 'app.json'), 'utf8')
  mkdirSync(bin)
  writeFileSync(broken, '')
  writeFileSync(join(bin, 'docker'), `#!/bin/sh
case "$1 $2" in
  info*) echo '{"OSType":"linux","MemTotal":8000000000}';;
  "container inspect") case "$4" in *RestartCount*) echo "true 0 2026-12-24T00:00:00Z";; *) if [ -f ${made} ]; then cat ${made}; else echo "true old.1.alone.k"; fi;; esac;;
  build*) while [ ! -f ${go} ]; do sleep 0.1; done; if [ -f ${broken} ]; then echo boom >&2; exit 1; fi;;
  run*) for a in "$@"; do case "$a" in com.evoflock.house=*) echo "true \${a#*=}" > ${made};; esac; done;;
  "volume inspect") echo "no such volume" >&2; exit 1;;
  "image inspect") exit 1;;
esac
`)
  chmodSync(join(bin, 'docker'), 0o755)
  writeFileSync(join(data, 'houses.json'), JSON.stringify({ here: { key: 'k'.repeat(32), port: Number(new URL(w.base).port), shared: false, boardPort: 8443 }, prints: {}, keys: {} }))
  writeFileSync(join(data, 'app.json'), JSON.stringify({ ...JSON.parse(before), origin: w.base }))
  const was = { ...process.env }
  Object.assign(process.env, { PATH: `${bin}:${process.env.PATH}`, EVOFLOCK_WAY: 'docker' })
  try {
    await launch()
    const p = await page('connect.html#here')
    await p.waitForFunction(() => document.getElementById('here-title')!.textContent === 'Bringing the house up to date')
    assert.equal(await p.locator('#here-back').isVisible(), false)
    await shot(p, 'house-old')
    // it fails: that is said, and can be tried again
    writeFileSync(go, '')
    await p.waitForFunction(() => document.getElementById('here-title')!.textContent === 'The house is still the old version')
    await shot(p, 'house-old-failed')
    rmSync(go); rmSync(broken)
    await p.click('#here-again')
    await p.waitForFunction(() => document.getElementById('here-title')!.textContent === 'Bringing the house up to date')
    await p.click('#here-old')
    const old = await page(w.base)
    await old.waitForLoadState()
    await old.evaluate(() => { (window as unknown as { old: boolean }).old = true })
    writeFileSync(go, '')
    await until('the new house was started', () => existsSync(made))
    await until('the page was loaded again', () => old.evaluate(() => !(window as unknown as { old?: boolean }).old).catch(() => false))
  } finally {
    process.env = was
    await app.close()
    writeFileSync(join(data, 'houses.json'), '{}')
    writeFileSync(join(data, 'app.json'), before)
    await launch()
  }
})

test('an older house elsewhere: the page is the app’s own, its version is said first, and one can go on without the update', async () => {
  await app.close()
  // what stands in for it has the address of another computer, a page of its own that must not be seen, and the rest of the real house
  const real = new URL(w.base)
  let says: Record<string, string> = {}
  const asked: string[] = [], who: Record<string, string | undefined> = {}
  const elsewhere = createServer((q, r) => {
    asked.push(q.url!)
    // a page that an agent made, in its closed frame
    if (q.url === '/canvas/made/') { r.writeHead(200, { 'content-type': 'text/html', 'content-security-policy': 'sandbox allow-scripts' }); return r.end('<script>fetch("/from-frame", { method: "POST", mode: "no-cors", body: "x" })</script>') }
    if (q.url === '/from-page' || q.url === '/from-frame') { who[q.url] = `${q.headers.origin} ${q.headers.cookie ? 'signed in' : 'nobody'}`; return r.end('{}') }
    if (q.url === '/' || q.url === '/app.js') { r.writeHead(200, { 'content-type': 'text/html', ...says }); return r.end('<title>the old page</title>') }
    const on = request({ host: real.hostname, port: real.port, path: q.url, method: q.method, headers: q.headers }, (a) => { r.writeHead(a.statusCode!, a.headers); a.pipe(r) })
    q.pipe(on)
  }).listen(0, '127.0.0.1')
  await once(elsewhere, 'listening')
  const base = `http://127.0.0.1:${(elsewhere.address() as { port: number }).port}`, before = readFileSync(join(data, 'app.json'), 'utf8')
  writeFileSync(join(data, 'app.json'), JSON.stringify({ ...JSON.parse(before), origin: base }))
  try {
    await launch()
    const p = await page('connect.html#old')
    await p.waitForFunction(() => /older than 0\.12\.0/.test(document.getElementById('old-lead')!.textContent!))
    await shot(p, 'house-elsewhere-old')
    await p.click('#old-update')
    assert.equal(await p.inputValue('#host'), '127.0.0.1')
    assert.equal(await p.textContent('#other-title'), 'Update Evoflock there')
    await shot(p, 'house-elsewhere-update')
    await p.click('#other-back')
    await p.click('#old-go')
    const own = await page(base)
    // a cookie counts for every port of an address, so the login of before is one here. A change, a file sent and one fetched are the house’s
    await own.waitForSelector('#page h1')
    assert.notEqual(await own.title(), 'the old page')
    const got = await own.evaluate(async () => {
      const bytes = new Uint8Array(300_000).fill(7), up = await fetch('/api/chat/files?name=a.bin', { method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body: bytes }).then((r) => r.json())
      const id = up.file?.id ?? up.id, whole = await fetch(`/api/chat/files/${id}`).then((r) => r.arrayBuffer()), part = await fetch(`/api/chat/files/${id}`, { headers: { range: 'bytes=10-19' } }), said = await fetch('/api/setup', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"step":"nothing"}' })
      return { up: JSON.stringify(up).slice(0, 200), length: whole.byteLength, part: [part.status, (await part.arrayBuffer()).byteLength], status: said.status }
    })
    assert.equal(got.length, 300_000, got.up)
    assert.deepEqual(got.part, [206, 10])
    assert.equal(got.status, 400)
    assert.equal(asked.includes('/app.js'), false)
    // the letters are the app's own too: the house is not asked for one
    assert.deepEqual(await own.evaluate(async () => { const r = await fetch('/fonts/nunito-latin.woff2'); return [r.status, r.headers.get('content-type')] }), [200, 'font/woff2'])
    assert.deepEqual(asked.filter((u) => u.includes('.woff2')), [])
    // the house can tell its person from a page that an agent made: who asks is as in a browser
    await own.evaluate(async () => { await fetch('/from-page', { method: 'POST' }); const f = document.createElement('iframe'); f.src = '/canvas/made/'; document.body.append(f) })
    await until('the frame asked', () => who['/from-frame'])
    assert.deepEqual(who, { '/from-page': `${base} signed in`, '/from-frame': 'null nobody' })
    // it is not asked again after a start, until one of the two is another version
    await app.close()
    await launch()
    await (await page(base)).waitForSelector('#page h1')
    await app.close()
    says = { 'x-evoflock-version': '0.0.1' }
    await launch()
    const again = await page('connect.html#old')
    await again.waitForFunction(() => /version 0\.0\.1/.test(document.getElementById('old-lead')!.textContent!))
    // the same when its address is typed: the window already shows the app's own page, and must still change to this one
    await app.close()
    writeFileSync(join(data, 'app.json'), JSON.stringify({ ...JSON.parse(before), origin: null }))
    await launch()
    const typed = await page('connect.html')
    await typed.click('#to-address')
    await typed.fill('#address', base.slice('http://'.length))
    await typed.click('#go')
    await typed.waitForFunction(() => !document.getElementById('old')!.hidden && /version 0\.0\.1/.test(document.getElementById('old-lead')!.textContent!))
  } finally {
    await app.close()
    elsewhere.closeAllConnections(); elsewhere.close()
    writeFileSync(join(data, 'app.json'), before)
    await launch()
  }
})

test('started by the computer it shows no window; an observatory that is gone is said, and it comes back by itself', async () => {
  await app.close()
  const port = Number(new URL(w.base).port)
  await w.web.close()
  await launch('--hidden')
  await new Promise((r) => setTimeout(r, 1500))
  assert.equal(await visible(w.base) || await visible('connect.html'), false)
  // a second start asks the first one for its window; a link on a page of evoflock.com does the same
  await app.evaluate(({ app: a }) => { a.emit('second-instance', {}, ['evoflock', 'evoflock://agents/@ada-l/marlow/v/3']) })
  const p = await page('connect.html#gone')
  await p.waitForFunction(() => document.getElementById('title')!.textContent === 'It does not answer')
  await shot(p, 'gone')
  const back = createServer((q, r) => { r.setHeader('content-type', q.url === '/' ? 'text/html' : 'application/json'); r.setHeader('x-evoflock-version', '99.0.0'); r.statusCode = q.url === '/' ? 200 : 401; r.end(q.url === '/' ? '<title>Observatory</title>' : '{}') }).listen(port, '127.0.0.1')
  await p.click('#again')
  // what the link leads to waited for it
  await page(`${w.base}/#/agent/@ada-l/marlow/3`)
  back.closeAllConnections(); back.close()
})
