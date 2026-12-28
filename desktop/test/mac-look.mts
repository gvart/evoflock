import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawn } from 'node:child_process'
import { _electron } from 'playwright-core'
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
const mouse = (...a: (string | number)[]) => execFileSync('/tmp/mouse', a.map(String), { encoding: 'utf8' }).trim()
let n = 0
const pic = (name: string) => { try { execFileSync('screencapture', ['-x', '/tmp/s.png']); execFileSync('sips', ['-Z', '1300', '-s', 'format', 'jpeg', '-s', 'formatOptions', '65', '/tmp/s.png', '--out', '/tmp/s.jpg'], { stdio: 'ignore' }); const s = readFileSync('/tmp/s.jpg').toString('base64'); console.log(`@@PIC ${++n}-${name}`); for (let i = 0; i < s.length; i += 4000) console.log('@@' + s.slice(i, i + 4000)); console.log('@@END') } catch (e) { console.log('no picture', String(e)) } }
const house = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'test/fixtures/demo.ts'], { cwd: '../keeper', env: { ...process.env, PORT: '8099', SIZE: '3' }, stdio: 'ignore' })
const data = mkdtempSync(join(tmpdir(), 'look-'))
writeFileSync(join(data, 'app.json'), JSON.stringify({ lookForUpdates: false, origin: 'http://127.0.0.1:8099' }))
let code = 0
try {
  for (let i = 0; i < 100; i++) { try { if ((await fetch('http://127.0.0.1:8099/')).ok) break } catch { await wait(200) } }
  const app = await _electron.launch({ args: [`--user-data-dir=${data}`, '.'] })
  let p = app.windows().find((x) => x.url().includes('8099')); for (let i = 0; !p && i < 100; i++) { await wait(200); p = app.windows().find((x) => x.url().includes('8099')) }
  const m = p!
  await m.emulateMedia({ colorScheme: null })
  await m.waitForSelector('input[type=password]'); await wait(1000); pic('login'); await wait(3000); pic('login-later')
  await m.fill('input[type=password]', 'pw'); await m.keyboard.press('Enter'); await wait(3000)
  await m.evaluate(() => { location.hash = '#/c/1' }); await wait(1500)
  const W = <T,>(f: string) => app.evaluate(({ BrowserWindow, nativeTheme }, f) => { const w = BrowserWindow.getAllWindows().find((x) => x.webContents.getURL().includes('8099'))!; return new Function('w', 'nativeTheme', f)(w, nativeTheme) }, f) as Promise<T>
  const box = () => W<{ x: number; y: number; width: number; height: number }>('return w.getBounds()')
  const screen = await app.evaluate(({ screen }) => screen.getPrimaryDisplay()); console.log('LOOK screen', JSON.stringify(screen.workArea), process.versions.node)
  const a = screen.workArea, w0 = Math.min(1440, a.width - 120), h0 = Math.min(860, a.height - 120)
  const back = (css: string) => app.evaluate(({ BrowserWindow }, [a, css]) => { let b = BrowserWindow.getAllWindows().find((x) => x.getTitle() === 'BACK' || x.webContents.getURL().startsWith('data:')); b ??= new BrowserWindow({ x: a.x, y: a.y, width: a.width, height: a.height, frame: false, show: false }); void b.loadURL('data:text/html,<body style="background:' + css + '">'); b.showInactive() }, [a, css] as const)
  await W(`w.setBounds({ x: ${a.x + 20}, y: ${a.y + 20}, width: 1300, height: ${a.height - 50} })`); await wait(600); console.log('LOOK wide', JSON.stringify(await box()), await m.evaluate(() => [innerWidth, document.documentElement.className].join(' ')))
  for (const [name, css] of [['white', 'white'], ['colour', 'linear-gradient(teal,orange 60%25,purple)']]) { await back(css!); await wait(900); await W('w.moveTop(); w.focus()'); await wait(700); pic('dark-over-' + name); await W("nativeTheme.themeSource = 'light'"); await wait(1200); pic('light-over-' + name); await W("nativeTheme.themeSource = 'dark'"); await wait(800) }
  // the mouse
  let b = await box(), before = b
  mouse('drag', b.x + b.width / 2, b.y + 10, b.x + b.width / 2 + 40, b.y + 40); await wait(700); b = await box(); console.log('LOOK drag by the page edge moved', b.x - before.x, b.y - before.y)
  before = b; mouse('drag', b.x + 130, b.y + 26, b.x + 100, b.y + 6); await wait(700); b = await box(); console.log('LOOK drag by the menu line moved', b.x - before.x, b.y - before.y)
  const hash = () => m.evaluate(() => location.hash)
  const spot = async (l: ReturnType<typeof m.locator>) => { const r = (await l.boundingBox())!, w = await box(); return [w.x + r.x + r.width / 2, w.y + r.y + r.height / 2] as const }
  mouse('click', ...await spot(m.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Work', exact: true }))); await wait(1200); console.log('LOOK press Work', await hash())
  await wait(300)
  if (await m.evaluate(() => innerWidth) > 1180) { mouse('click', ...await spot(m.getByRole('button', { name: 'Back', exact: true }))); await wait(1200); console.log('LOOK press Back', await hash()) }
  // something scrolled up to the very edge can still be pressed
  await m.evaluate(() => { location.hash = '#/app' }); await wait(1500)
  const got = await m.evaluate(() => { const body = document.querySelector('#page > .body')!; const x = [...body.querySelectorAll('button')].find((e) => e.getBoundingClientRect().top > 300 && e.checkVisibility()); if (!x) return null; body.scrollTop += x.getBoundingClientRect().top - 4; (window as any).hit = 0; x.addEventListener('click', (e) => { e.stopImmediatePropagation(); e.preventDefault(); (window as any).hit++ }, true); x.id ||= 'hitme'; const r = x.getBoundingClientRect(); return { id: x.id, top: r.top, text: x.textContent } })
  if (got) { await wait(600); mouse('click', ...await spot(m.locator('#' + got.id))); await wait(500); console.log('LOOK press at the edge', JSON.stringify(got), 'hits', await m.evaluate(() => (window as any).hit)); pic('scrolled') }
  await m.evaluate(() => { location.hash = '#/c/1' }); await wait(1200)
  before = await box(); mouse('double', before.x + before.width / 2, before.y + 10); await wait(1500); console.log('LOOK double-click', JSON.stringify(before), JSON.stringify(await box())); pic('enlarged')
  mouse('double', (await box()).x + 500, (await box()).y + 10); await wait(1500)
  await W(`w.setBounds({ x: ${a.x + 60}, y: ${a.y + 50}, width: 700, height: ${h0} })`); await wait(1200); pic('small')
  await W(`w.setBounds({ x: ${a.x + 60}, y: ${a.y + 50}, width: ${Math.min(1100, w0)}, height: ${h0} })`); await wait(1200); pic('rail')
  // the menu under the picture in the bar
  await m.evaluate(() => { location.hash = '#/c/1' })
  await wait(1000); const tray = mouse('bar', app.process().pid!); console.log('LOOK bar\n' + tray)
  const at = tray.split('\n').find((l) => l.includes('Item-0'))?.split(' ').slice(1, 5).map(Number)
  const open = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().some((x) => x.isVisible() && x.webContents.getURL().includes('panel.html')))
  if (at) {
    const x = at[0]! + at[2]! / 2, y = at[1]! + at[3]! / 2
    mouse('click', x, y); await wait(1500); console.log('LOOK bar left', await open()); pic('bar-left')
    mouse('click', a.x + 300, a.y + a.height - 200); await wait(900); console.log('LOOK closed by a press elsewhere', !await open())
    mouse('right', x, y); await wait(1500); console.log('LOOK bar right', await open()); pic('bar-right')
    mouse('key', 125); await wait(300); mouse('key', 125); await wait(500); pic('bar-keys'); mouse('key', 53); await wait(700); console.log('LOOK closed by Esc', !await open())
  }
  await W('w.show(); w.focus(); w.setFullScreen(true)'); await wait(3500); pic('full')
  if (at) { mouse('move', at[0]! + 5, 0); await wait(1500); mouse('click', at[0]! + at[2]! / 2, at[1]! + at[3]! / 2); await wait(1500); console.log('LOOK bar over full screen', await open()); pic('bar-over-full'); mouse('key', 53) }
  await W('w.setFullScreen(false)'); await wait(2500); pic('back')
} catch (e) { console.error('LOOK FAILED', e); code = 1; pic('failed') }
house.kill(); process.exit(code)
