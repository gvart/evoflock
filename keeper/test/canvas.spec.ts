import { test, expect, chromium, type Page } from '@playwright/test'
import { spawn } from 'node:child_process'
import { createSocket } from 'node:dgram'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { canvasWorld, inFront } from './fixtures/canvas.ts'
import { PASSWORD } from './fixtures/seed.ts'

const SHOTS = process.env.CANVAS_SHOTS
const shot = async (page: Page, name: string) => { if (SHOTS) await page.screenshot({ path: join(SHOTS, `${name}.png`), fullPage: true }) }
async function login(page: Page, base: string, hash = ''): Promise<void> {
  await page.goto(`${base}/${hash}`)
  await page.fill('#password', PASSWORD)
  await page.click('#login-form button[type="submit"]')
  await expect(page.locator('#loading')).toBeHidden()
}
const page1 = (color: string, text: string) => `<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="look.css"><body style="background:${color}"><h1>${text}</h1><canvas id="c" width="300" height="120"></canvas><p id="n">0</p><script>document.body.dataset.size = innerWidth + 'x' + innerHeight</script><script type="module" src="go.js"></script>`
const files = (color: string, text: string) => ({
  'index.html': page1(color, text), 'look.css': 'body { font: 28px Georgia, serif; color: #fff; padding: 60px } #n { opacity: .6 }',
  'go.js': "const g = document.getElementById('c').getContext('2d'); g.fillStyle = '#ffd27a'; for (let i = 0; i < 9; i++) g.fillRect(i * 32, 100 - i * i, 20, i * i + 10)\nlet n = 0; setInterval(() => { document.getElementById('n').textContent = String(++n) }, 100)",
})
const picture = async (page: Page, html: Record<string, string>) => {
  await page.setContent(html['index.html']!.replace(/<link[^>]*>/, `<style>${html['look.css']}</style>`).replace(/<script.*<\/script>/, `<script type="module">${html['go.js']}</script>`))
  return page.screenshot()
}

test('Canvas: empty, then its picture large, earlier ones below, live only after a click, stopped and never begun again by itself', async ({ page, browser }) => {
  test.setTimeout(120_000)
  const s = await canvasWorld()
  // what a browser says of the policy itself, and of the picture that the second frame may not load, is as it should be
  const errors: string[] = []
  page.on('console', (m) => { if (m.type() === 'error' && !/401|404|directive 'webrtc'|ERR_NETWORK_ACCESS_REVOKED/.test(m.text())) errors.push(m.text()) })
  page.on('pageerror', (e) => errors.push(String(e)))
  try {
    await login(page, s.w.base)
    await expect(page.locator('#now-canvas')).toBeHidden()
    await page.click('#rail a[data-place="canvas"]')
    await expect(page.locator('#cv-empty')).toHaveText("It hasn't put anything here yet.")
    await expect(page.locator('#cv-body')).toBeHidden()
    await shot(page, 'empty')

    const small = await browser.newPage({ viewport: { width: 1280, height: 1000 } })
    const [a, b] = [files('#2d4a3e', 'A small garden'), files('#3b2d55', 'Night, with bars')]
    const first = await s.put(a, await picture(small, a))
    await s.put({ 'index.html': '' }, false)
    await s.put(b, await picture(small, b))
    await small.close()
    await page.reload()
    await expect(page.locator('#cv-img')).toBeVisible()
    await expect(page.locator('#cv-row li')).toHaveCount(3)
    await expect(page.locator('#cv-run')).toBeVisible()
    await expect(page.locator('iframe')).toHaveCount(0)
    await shot(page, 'canvas')

    // by keyboard
    await page.locator('#cv-run').focus()
    await page.keyboard.press('Enter')
    const live = page.frameLocator('#cv-frame iframe')
    await expect(live.locator('h1')).toHaveText('Night, with bars')
    await expect(live.locator('#n')).not.toHaveText('0')
    const box = (await page.locator('#cv-frame iframe').boundingBox())!
    expect(await live.locator('body').getAttribute('data-size')).toBe(`${Math.round(box.width)}x${Math.round(box.height)}`)
    await expect(page.locator('#cv-stop')).toBeFocused()
    expect(await page.locator('#cv-frame iframe').evaluate((f) => [f.getAttribute('sandbox'), f.getAttribute('allow'), f.getAttribute('referrerpolicy')])).toEqual(['allow-scripts', '', 'no-referrer'])
    await shot(page, 'live')
    await page.click('#cv-stop')
    await expect(page.locator('iframe')).toHaveCount(0)
    await expect(page.locator('#cv-run')).toBeFocused()

    // left, reloaded, another version: it ends each time
    await page.click('#cv-run')
    await expect(live.locator('h1')).toBeVisible()
    await page.click('#rail a[data-place="mind"]')
    await expect(page.locator('iframe')).toHaveCount(0)
    await page.click('#rail a[data-place="canvas"]')
    await expect(page.locator('#cv-run')).toBeVisible()
    await page.click('#cv-run')
    await expect(live.locator('h1')).toBeVisible()
    await page.reload()
    await expect(page.locator('#cv-run')).toBeVisible()
    await expect(page.locator('iframe')).toHaveCount(0)
    await page.click(`#cv-row button[data-version="${first}"]`)
    await expect(page.locator('#cv-when')).toContainText('An earlier one')
    await page.click('#cv-run')
    await expect(live.locator('h1')).toHaveText('A small garden')
    await page.locator('#cv-row button').nth(1).click()
    await expect(page.locator('iframe')).toHaveCount(0)
    await expect(page.locator('#cv-nopic')).toHaveText('No picture could be made of this one.')
    await shot(page, 'no-picture')

    await page.click('#rail a[data-place="now"]')
    await expect(page.locator('#nc-img')).toBeVisible()
    await page.locator('#now-canvas').scrollIntoViewIfNeeded()
    await shot(page, 'now')

    // the phone: under Settings, and from Now
    const phone = await browser.newPage({ viewport: { width: 390, height: 844 } })
    await login(phone, s.w.base, '#/settings/limits')
    await phone.click('.st-link[href="#/canvas"]')
    await expect(phone.locator('#cv-run')).toBeVisible()
    expect(await phone.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true)
    await shot(phone, 'phone')
    await phone.click('#cv-run')
    await expect(phone.frameLocator('#cv-frame iframe').locator('h1')).toBeVisible()
    await shot(phone, 'phone-live')
    await phone.close()
    expect(errors).toEqual([])
  } finally { await s.w.close() }
})

test('a browser that would not close it in shows only the picture; a machine without a browser says so', async ({ page, browser }) => {
  const s = await canvasWorld()
  try {
    await s.put({ 'index.html': '<h1>hi</h1>' })
    s.set((i) => { i.noBrowser = true })
    // the list of allowed connections is not known to it: its picture loads
    const f = await inFront(s.w.base, { open: false, unknown: true })
    await login(page, `http://127.0.0.1:${f.port}`, '#/canvas')
    await expect(page.locator('#cv-no')).toBeVisible()
    await expect(page.locator('#cv-no')).toHaveText("This browser can't close the page in, so it only shows the picture.")
    await expect(page.locator('#cv-run')).toBeHidden()
    await expect(page.locator('#cv-nopic')).toContainText('has no browser')
    await shot(page, 'cannot-close-in')
    f.close()
    // one that is too old is not even asked
    const old = await browser.newPage({ userAgent: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/151.0.0.0 Safari/537.36' })
    let asked = 0
    old.on('request', (r) => { if (r.url().includes('/canvas/probe/')) asked++ })
    await login(old, s.w.base, '#/canvas')
    await expect(old.locator('#cv-no')).toBeVisible()
    expect(asked).toBe(0)
    await old.close()
  } finally { await s.w.close() }
})

test('something that is no page is not "nothing yet", a page taken away is not on Now, and of an ended life no picture is promised', async ({ page }) => {
  const s = await canvasWorld()
  try {
    await s.put({ 'index.html': '<h1>hi</h1>' })
    await login(page, s.w.base, '#/canvas')
    await expect(page.locator('#cv-nopic')).toHaveText('Its picture is not made yet.')
    const lives = join(s.k, 'lives.json'), dest = join(s.k, 'ended')
    const [life] = JSON.parse(readFileSync(lives, 'utf8'))
    mkdirSync(dest); cpSync(join(s.k, 'canvas'), join(dest, 'canvas-copies'), { recursive: true })
    writeFileSync(lives, JSON.stringify([{ ...life, diedAt: life.bornAt + 1, archivePath: dest }]))
    await page.reload()
    await expect(page.locator('#cv-nopic')).toHaveText('No picture was made of this one.')
    writeFileSync(lives, JSON.stringify([life]))
    s.set((i) => { i.versions = []; i.none = true })
    await page.reload()
    await expect(page.locator('#cv-empty')).toHaveText('There is no page here that can be shown.')
  } finally { await s.w.close() }
})

for (const viewport of [{ width: 1280, height: 720 }, { width: 375, height: 560 }]) {
  test(`a live page that keeps scrolling the page around it cannot take Stop away, ${viewport.width} wide`, async ({ browser }) => {
    const s = await canvasWorld()
    const page = await browser.newPage({ viewport })
    try {
      // earlier ones below it, so that there is somewhere to scroll to
      for (const x of ['a', 'b']) await s.put({ 'index.html': x })
      await s.put({ 'index.html': "<h1>up</h1><script>setInterval(() => document.documentElement.scrollIntoView({ block: 'end' }), 20)</script>" })
      await login(page, s.w.base, '#/canvas')
      await page.click('#cv-run')
      await expect(page.frameLocator('#cv-frame iframe').locator('h1')).toBeVisible()
      await page.waitForTimeout(500)
      const inView = () => page.locator('#cv-stop').evaluate((b) => { const r = b.getBoundingClientRect(); return document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2) === b && r.top >= 0 && r.bottom <= innerHeight })
      expect(await inView()).toBe(true)
      // also with the page scrolled as far as it goes
      await page.evaluate(() => scrollTo(0, document.querySelector('#cv-frame')!.getBoundingClientRect().top + scrollY + 40))
      expect(await inView()).toBe(true)
      // the page pulls it back at once, and the button moves with it: it is clicked where it stays
      await page.waitForTimeout(500)
      const b = (await page.locator('#cv-stop').boundingBox())!
      await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2)
      await expect(page.locator('iframe')).toHaveCount(0)
    } finally { await page.close(); await s.w.close() }
  })
}

// ---------------------------------------------------------------- the ways out

/** Something outside: it hears every request, connection and datagram. */
async function outside() {
  const heard: string[] = []
  const s = createServer((q, r) => { heard.push(`http ${q.url}`); r.writeHead(200, { 'access-control-allow-origin': '*', 'content-type': 'text/html' }); r.end('') })
  s.on('connection', (c) => { heard.push('tcp'); c.on('error', () => {}) })
  await new Promise<void>((r) => s.listen(0, '127.0.0.1', r))
  const port = (s.address() as AddressInfo).port
  const d = createSocket('udp4')
  d.on('message', () => heard.push('udp'))
  await new Promise<void>((r) => d.bind(port, '127.0.0.1', r))
  return { heard, port, close: () => { s.close(); s.closeAllConnections(); d.close() } }
}
const RTC = (ice: string) => `<script>const p = new RTCPeerConnection({ iceServers: [${ice}] }); p.createDataChannel('x'); p.createOffer().then((o) => p.setLocalDescription(o))</script>`
/** T is http://<name>:<port> outside, P its port. */
const OUT: Record<string, (T: string, P: number) => string> = {
  'WebRTC, STUN': (_T, P) => RTC(`{ urls: 'stun:127.0.0.1:${P}' }`),
  'WebRTC, STUN by name': (T) => RTC(`{ urls: 'stun:${T.slice(7).replace('.test', '.localhost')}' }`),
  'WebRTC, TURN over UDP': (_T, P) => RTC(`{ urls: 'turn:127.0.0.1:${P}?transport=udp', username: 'what-it-saw', credential: 'x' }`),
  'WebRTC, TURN over TCP': (_T, P) => RTC(`{ urls: 'turn:127.0.0.1:${P}?transport=tcp', username: 'u', credential: 'x' }`),
  'WebRTC from a frame of its own': (_T, P) => `<script>const f = document.createElement('iframe'); f.srcdoc = ${JSON.stringify(RTC(`{ urls: 'stun:127.0.0.1:${P}' }`)).replaceAll('</', '<\\/')}; document.documentElement.append(f)</script>`,
  'moving the frame': (T) => `<script>location = '${T}/moved?secret'</script>`,
  'moving the frame, replace': (T) => `<script>location.replace('${T}/moved')</script>`,
  'moving the frame, refresh': (T) => `<meta http-equiv="refresh" content="0;url=${T}/refresh">`,
  'moving the frame, a link clicked': (T) => `<a id="a" href="${T}/link">x</a><script>document.getElementById('a').click()</script>`,
  'moving the frame, to a page made here': (T) => `<script>location = URL.createObjectURL(new Blob(['<img src="${T}/blob">'], { type: 'text/html' }))</script>`,
  'a request': (T) => `<script>fetch('${T}/fetch', { mode: 'no-cors' })</script>`,
  'a picture': (T) => `<img src="${T}/img">`,
}

for (const name of ['127.0.0.1', 'home.test']) {
  test(`none of the ways out gets out, though each does without the headers: the observatory at http://${name}`, async () => {
    test.setTimeout(300_000)
    const s = await canvasWorld()
    const fronts = { open: await inFront(s.w.base, { open: true }), closed: await inFront(s.w.base, { open: false }) }
    // the browser as the spike had it: WebRTC may use loopback, so that what is sent can be heard here
    const browser = await chromium.launch({ args: ['--allow-loopback-in-peer-connection', '--disable-features=WebRtcHideLocalIpsWithMdns', '--host-resolver-rules=MAP *.test 127.0.0.1'] })
    const result: Record<string, Record<string, number>> = {}
    // over plain http a browser does not say what a page is for, so there the address also opens in a tab of its own
    const arms = name === '127.0.0.1' ? ['open', 'closed'] : ['open', 'closed', 'tab']
    try {
      for (const [what, html] of Object.entries(OUT)) {
        result[what] = {}
        for (const arm of arms) {
          const o = await outside()
          await s.put({ 'index.html': `<!doctype html><h1>up</h1>${html(`http://out.test:${o.port}`, o.port)}` })
          const page = await browser.newPage()
          await login(page, `http://${name}:${fronts[arm === 'open' ? 'open' : 'closed'].port}`, '#/canvas')
          const served = page.waitForResponse((r) => /\/canvas\/[0-9a-f]{32}\//.test(r.url()))
          await page.click('#cv-run')
          const r = await served
          expect(r.status(), what).toBe(200)
          if (arm === 'tab') {
            o.heard.length = 0
            await page.click('#cv-stop')
            const again = page.waitForResponse(r.url())
            const gone = page.goto(r.url()).catch(() => { /* a page that moves at once ends the visit */ })
            expect((await again).status(), what).toBe(200)
            await gone
          }
          for (let i = 0; i < 25 && !o.heard.length; i++) await page.waitForTimeout(100)
          result[what]![arm] = o.heard.length
          await page.close(); o.close()
        }
      }
      console.log(name, JSON.stringify(result))
      for (const [what, r] of Object.entries(result)) {
        expect(r.open, `${what}: heard when nothing closes it in`).toBeGreaterThan(0)
        for (const arm of arms.slice(1)) expect(r[arm], `${what}: silent as it is served (${arm})`).toBe(0)
      }
    } finally { await browser.close(); fronts.open.close(); fronts.closed.close(); await s.w.close() }
  })

  test(`connections made ahead and names looked up: the observatory at http://${name}`, async () => {
    test.setTimeout(90_000)
    // these only happen in a browser that nothing drives: one of its own, whose own log tells what it looked up
    const s = await canvasWorld()
    try {
      for (const arm of ['open', 'closed'] as const) {
        const o = await outside()
        const v = await s.put({ 'index.html': `<!doctype html><meta http-equiv="x-dns-prefetch-control" content="on"><link rel="preconnect" href="http://ahead.localhost:${o.port}"><link rel="dns-prefetch" href="http://lookup.localhost:${o.port}"><script>
          for (const [rel, name] of [['preconnect', 'aheadjs'], ['dns-prefetch', 'lookupjs']]) { const l = document.createElement('link'); l.rel = rel; l.href = 'http://' + name + '.localhost:${o.port}'; document.head.append(l) }</script><img src="up.png">` })
        let url = '', up = 0
        const f = await inFront(s.w.base, { open: arm === 'open', also: (q, r) => {
          if (q.url!.endsWith('/up.png')) up++
          if (q.url !== '/outer') return false
          r.writeHead(200, { 'content-type': 'text/html' })
          r.end(`<iframe sandbox="allow-scripts" allow="" referrerpolicy="no-referrer" src="${url}"></iframe>`)
          return true
        } })
        const base = `http://${name}:${f.port}`
        const cookie = (await fetch(`${s.w.base}/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: PASSWORD }) })).headers.get('set-cookie')!.split(';')[0]!
        // asked for as the page at that address would
        url = await new Promise<string>((resolve, reject) => {
          import('node:http').then(({ request }) => { const q = request({ host: '127.0.0.1', port: f.port, method: 'POST', path: `/api/canvas/live?version=${v}`, headers: { host: `${name}:${f.port}`, origin: base, cookie } }, (r) => { let b = ''; r.on('data', (c) => (b += c)); r.on('end', () => resolve(JSON.parse(b).url)) }); q.on('error', reject); q.end() })
        })
        const dir = mkdtempSync(join(tmpdir(), 'cv-raw-')), log = join(dir, 'net.json')
        const c = spawn(chromium.executablePath(), ['--headless', `--user-data-dir=${dir}/p`, `--log-net-log=${log}`, '--no-first-run', '--no-default-browser-check', '--use-mock-keychain', '--disable-sync', '--disable-component-update', '--host-resolver-rules=MAP *.test 127.0.0.1 , MAP * ~NOTFOUND , EXCLUDE *.localhost , EXCLUDE 127.0.0.1', `${base}/outer`], { stdio: 'ignore' })
        for (let i = 0; i < 100 && !up; i++) await new Promise((r) => setTimeout(r, 300))
        await new Promise((r) => setTimeout(r, 5000))
        c.kill()
        await new Promise((r) => c.on('exit', r))
        const text = readFileSync(log, 'utf8')
        const looked = ['ahead', 'aheadjs', 'lookup', 'lookupjs'].filter((n) => new RegExp(`"[a-z_]+":\\s*"[^"]*\\b${n}\\.localhost`).test(text))
        console.log(name, arm, 'connections', o.heard.length, 'names', looked, 'its own picture asked for', up)
        rmSync(dir, { recursive: true, force: true }); f.close(); o.close()
        expect(up, 'the page did run').toBeGreaterThan(0)
        if (arm === 'closed') expect([o.heard, looked]).toEqual([[], []])
        else { expect(o.heard.length).toBeGreaterThan(0); expect(looked).toEqual(['ahead', 'aheadjs', 'lookup', 'lookupjs']) }
      }
    } finally { await s.w.close() }
  })

  test(`it cannot reach the observatory around it: /api, the login, the page: at http://${name}`, async () => {
    test.setTimeout(90_000)
    const s = await canvasWorld()
    const f = await inFront(s.w.base, { open: false })
    const A = `http://${name}:${f.port}`
    const browser = await chromium.launch({ args: ['--host-resolver-rules=MAP *.test 127.0.0.1'] })
    try {
      await s.put({ 'own.js': 'self.OWN = 1', 'index.html': `<!doctype html><h1>up</h1><script src="own.js"></script><script>
        const say = (k, v) => parent.postMessage([k, String(v)], '*')
        say('own', self.OWN)
        for (const [k, f] of Object.entries({ cookie: () => document.cookie, storage: () => localStorage.length, session: () => sessionStorage.length, 'the page': () => parent.document.title, 'its storage': () => parent.localStorage, 'its address': () => parent.location.href, 'moving it': () => { top.location = 'about:blank' } })) try { say(k, 'OPEN ' + f()) } catch (e) { say(k, e.name) }
        fetch('${A}/api/now').then((r) => r.text()).then((t) => say('api', 'OPEN ' + t), () => say('api', 'no'))
        fetch('own.js').then(() => say('fetch of its own', 'OPEN'), () => say('fetch of its own', 'no'))
        for (const [k, src] of [['script', '/util.js'], ['up', '../../../util.js']]) { const x = document.createElement('script'); x.type = 'module'; x.src = k === 'up' ? src : '${A}' + src; x.onload = () => say(k, 'OPEN'); x.onerror = () => say(k, 'no'); document.head.append(x) }
        const i = new Image(); i.onload = () => say('picture', 'OPEN'); i.onerror = () => say('picture', 'no'); i.src = '${A}/api/shot/latest'
        const w = window.open('${A}/'); say('window', w ? 'OPEN' : 'no')
      </script>` })
      const page = await browser.newPage()
      const api: string[] = []
      page.on('request', (r) => { if (/\/api\//.test(r.url()) && r.frame() !== page.mainFrame()) api.push(r.url()) })
      await login(page, A, '#/canvas')
      await page.evaluate(() => { (window as any).got = {}; addEventListener('message', (e) => { if (Array.isArray(e.data)) (window as any).got[e.data[0]] = e.data[1] }) })
      await page.click('#cv-run')
      await expect.poll(() => page.evaluate(() => Object.keys((window as any).got).length)).toBe(14)
      const got = await page.evaluate(() => (window as any).got)
      console.log(name, JSON.stringify(got))
      expect(got.own).toBe('1')
      for (const [k, v] of Object.entries(got)) if (k !== 'own') expect(v, k).not.toMatch(/^OPEN/)
      await expect(page.locator('#p-canvas')).toBeVisible()
      // the frame moved to the observatory itself: nothing of it may stand in a frame
      await s.put({ 'index.html': `<h1>up</h1><script>location = '${A}/api/now'</script>` })
      await page.reload()
      await page.click('#cv-run')
      await page.waitForTimeout(1500)
      for (const fr of page.frames().slice(1)) expect(await fr.content().catch(() => '')).not.toContain('"state"')
      // the address on its own, in a tab: refused where the browser says what it is for, and closed in all the same where it does not
      const src = (await page.locator('#cv-frame iframe').getAttribute('src'))!
      const tab = await browser.newPage()
      const r = await tab.goto(A + src).catch(() => null)
      if (name === '127.0.0.1') expect(r!.status()).toBe(404)
      else { expect(r!.status()).toBe(200); expect(r!.headers()['content-security-policy']).toContain('sandbox allow-scripts'); expect(await tab.evaluate(() => self.origin)).toBe('null') }
    } finally { await browser.close(); f.close(); await s.w.close() }
  })
}
