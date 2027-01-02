// Looks that extensions give the app: adding one from a file, trying it for half a minute, keeping it, and the app without extensions.
import { createHash } from 'node:crypto'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { join } from 'node:path'
import { chromium, expect, test, type Page } from '@playwright/test'
import { demo, DEMO_PASSWORD, type Demo } from './fixtures/demo.ts'
import { sideways, small, weak } from './fixtures/look-checks.ts'
import { voices } from './fixtures/voices.ts'
import { workIn } from './fixtures/work.ts'

let house: Demo
test.beforeAll(async () => { house = await demo({ size: 3 }) })
test.afterAll(async () => { await house.close() })

const PAPER = { extension: 1, name: 'Paper look', look: { dark: { bg: '#1D1B17', surface: '#262320', raised: '#322E29', 'r-3': '10px' }, light: { bg: '#F4EFE4', surface: '#FBF7EE', raised: '#E9E1D0', t3: '#5C574D' } } }
const file = (v: unknown, name = 'evoflock-extension.json') => ({ name, mimeType: 'application/json', buffer: Buffer.from(typeof v === 'string' ? v : JSON.stringify(v)) })
const bg = (page: Page) => page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--bg').trim())

async function enter(page: Page, hash: string, width = 1440, theme = 'dark') {
  await page.setViewportSize({ width, height: width < 960 ? 844 : 900 })
  await page.addInitScript((t) => { if (!localStorage.getItem('theme')) localStorage.setItem('theme', t) }, theme)
  await page.goto(`${house.base}/${hash}`)
  await page.getByLabel('Password').fill(DEMO_PASSWORD)
  await page.keyboard.press('Enter')
  await page.locator('#page h1').waitFor()
}
async function looks(page: Page, what: string) {
  await page.waitForTimeout(400)
  if (process.env.PICS) await page.screenshot({ path: `${process.env.PICS}/${what}-${page.viewportSize()!.width}.png` })
  expect(await sideways(page), what).toBe(false); expect(await weak(page), what).toEqual([])
  if (page.viewportSize()!.width < 960) expect(await small(page), what).toEqual([])
}

test('a look from a file is tried first, goes back by itself, and stays only when it is kept', async ({ page }) => {
  await enter(page, '#/changes')
  await expect(page.locator('#page h1')).toHaveText('Extensions')
  await expect(page.getByText('None yet.')).toBeVisible()
  await looks(page, 'changes-none')
  await page.clock.install()
  await page.locator('#page input[type=file]').setInputFiles(file(PAPER))
  // it is tried at once, in this window, and is not switched on
  const bar = page.locator('#olb')
  await expect(bar).toContainText('You are trying Paper look, only in this window')
  expect(await bg(page)).toBe('#1D1B17')
  await expect(page.locator('.xcc')).toContainText('You are trying it')
  await expect(page.locator('.xcc')).toContainText('the app asks for 4.5 or more')
  expect((await (await page.request.get(`${house.base}/api/looks`)).json()).on).toBe(null)
  await looks(page, 'changes-trying')
  // half a minute later the app's own look is back
  await page.clock.runFor(31_000)
  await expect(bar).toBeHidden()
  expect(await bg(page)).toBe('#0C0F14')
  // tried again, and kept: now it is on, for every device
  await page.locator('.xcc').getByRole('button', { name: 'Try it' }).click()
  await bar.getByRole('button', { name: 'Keep it' }).click()
  await expect(bar).toBeHidden()
  await expect(page.locator('.xcc .k-chip')).toHaveText('On')
  expect(await bg(page)).toBe('#1D1B17')
  await page.clock.runFor(60_000)
  expect(await bg(page)).toBe('#1D1B17')
  const kept = await (await page.request.get(`${house.base}/api/looks`)).json()
  expect(kept.on).toBe(kept.list[0].id)
  await looks(page, 'changes-on')
})

test('the look that is on is there from the first moment, in light too, and not in a window without extensions', async ({ page }) => {
  await enter(page, '#/changes', 1440, 'light')
  await expect.poll(() => bg(page)).toBe('#F4EFE4')
  await looks(page, 'changes-light')
  // the next start has it before anything is drawn
  await page.reload()
  expect(await page.evaluate(() => document.documentElement.style.getPropertyValue('--bg'))).toBe('#F4EFE4')
  // without extensions: the app's own look, a bar that says so, and the way back
  await page.goto(`${house.base}/#/plain`)
  // the app puts the address of before back; a start that comes sooner would begin on Home
  await expect(page).toHaveURL(/#\/changes$/)
  await page.reload()
  await page.locator('#page h1').waitFor()
  expect(await bg(page)).toBe('#F7F6F2')
  const bar = page.locator('#olb')
  await expect(bar).toContainText('Evoflock is open without extensions')
  await bar.getByRole('button', { name: 'Switch them on again' }).click()
  await expect(bar).toBeHidden()
  await expect.poll(() => bg(page)).toBe('#F4EFE4')
  // asked for while the app is open, as the desktop app's menu does: the page stays, the look goes
  await page.evaluate(() => { location.hash = '#/plain' })
  await expect(bar).toContainText('Evoflock is open without extensions')
  await expect(page.locator('#page h1')).toHaveText('Extensions')
  expect(page.url()).toContain('#/changes')
  expect(await bg(page)).toBe('#F7F6F2')
  await page.getByRole('button', { name: 'Switch them on again' }).first().click()
})

test('a file that is no look is refused in sentences, and a look can be switched off and removed', async ({ page }) => {
  await enter(page, '#/changes', 390)
  await page.locator('#page input[type=file]').setInputFiles(file({ name: 'Ghost', look: { dark: { t1: '#20252B', bg: 'url(https://example.com/x.png)' } } }))
  const wrong = page.locator('.xcx')
  await expect(wrong).toContainText('It was not added.')
  await expect(wrong).toContainText('"bg" needs a colour such as #1B222C.')
  await expect(wrong).toContainText('can\'t be read well')
  await looks(page, 'changes-refused')
  await page.locator('#page input[type=file]').setInputFiles(file('not json at all'))
  await expect(wrong).toContainText('This is not the file of an extension.')
  await expect(page.locator('.xcc')).toHaveCount(1)
  await page.locator('.xcc').getByRole('button', { name: 'Switch off' }).click()
  await expect(page.locator('.xcc').getByRole('button', { name: 'Try it' })).toBeVisible()
  expect(await bg(page)).toBe('#0C0F14')
  await page.locator('.xcc').getByRole('button', { name: 'Remove' }).click()
  await page.getByRole('button', { name: 'Remove it' }).click()
  await expect(page.getByText('None yet.')).toBeVisible()
})

test('Extensions has three tabs: your app, the services, and where more come from', async ({ page }) => {
  await enter(page, '#/connections')
  const tabs = page.getByRole('navigation', { name: 'Extensions' }), settings = page.getByRole('navigation', { name: 'Settings' })
  await expect(tabs.getByRole('link')).toHaveText(['Your app', 'Services', 'Find more'])
  await expect(tabs.locator('[aria-current=page]')).toHaveText('Services')
  await tabs.getByRole('link', { name: 'Your app' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Extensions' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Add from a file' })).toBeVisible()
  await expect(tabs.locator('[aria-current=page]')).toHaveText('Your app')
  // it is one of the settings' Extensions: marked there, and no way back stands over the title
  await expect(settings.locator('[aria-current]')).toContainText('Extensions')
  await expect(page.locator('.sth .stb')).toHaveCount(0)
  await looks(page, 'extensions-your-app')
  await tabs.getByRole('link', { name: 'Find more' }).click()
  await expect(page.getByRole('heading', { level: 2, name: 'From a repository' })).toBeVisible()
  await expect(tabs.locator('[aria-current=page]')).toHaveText('Find more')
  await expect(settings.locator('[aria-current]')).toContainText('Extensions')
  await looks(page, 'extensions-find-more')
  await page.getByRole('link', { name: 'Connect: A service the app knows' }).click()
  await expect(tabs.locator('[aria-current=page]')).toHaveText('Services')
})

test('a look an agent proposes is a card in Talk: tried for half a minute, kept as made by that agent, and a bad one says why', async ({ page }) => {
  const v = voices(house, () => Date.now())
  await enter(page, '#/talk')
  const api = (method: string, path: string) => page.evaluate(async ([m, p]) => (await fetch(`/api${p}`, { method: m as string, headers: { 'content-type': 'application/json' }, body: m === 'GET' ? undefined : '{}' })).json(), [method, path] as const)
  const before = (await api('GET', '/looks')).list.length
  v.look(3, 'A warmer look, as you asked: paper grounds, the same blue.', 'Warm paper', PAPER.look)
  v.look(3, 'And one with grey words.', 'Faint', { dark: { t1: '#30343C' } })
  const one = (await api('GET', '/chat')).rooms.find((r: any) => r.kind === 'one' && r.creature === 3).id
  await page.evaluate((id) => import('/lib/chat.js' as string).then((m) => m.loadWords(id)), one)
  await page.evaluate((id) => { location.hash = `#/talk/${id}` }, one)
  const card = page.getByRole('article', { name: 'A look Pip proposes: Warm paper' }), was = await bg(page)
  await expect(card).toBeVisible()
  await expect(card).toContainText('proposes a look for your app')
  await expect(card.getByRole('img', { name: 'Some of its colours in dark' }).locator('i')).toHaveCount(6)
  await expect(card).toContainText('the app asks for 4.5 or more')
  // nothing is kept before the person presses
  expect((await api('GET', '/looks')).list.length).toBe(before)
  await looks(page, 'look-proposed')
  await card.getByRole('button', { name: 'Try it for 30 seconds' }).click()
  await expect.poll(() => bg(page)).toBe('#1D1B17')
  await expect(card).toContainText('You are trying it')
  const kept = (await api('GET', '/looks')).list.at(-1)
  expect([kept.name, kept.by, (await api('GET', '/looks')).on]).toEqual(['Warm paper', { kind: 'agent', name: 'Pip' }, null])
  await card.getByRole('button', { name: 'Go back' }).click()
  await expect.poll(() => bg(page)).toBe(was)
  // kept: on for every device, once, however often it is pressed
  await card.getByRole('button', { name: 'Keep it' }).click()
  await expect(card).toContainText('On')
  await expect.poll(() => bg(page)).toBe('#1D1B17')
  const now = await api('GET', '/looks')
  expect([now.list.length, now.on]).toEqual([before + 1, kept.id])
  await card.getByRole('button', { name: 'Switch off' }).click()
  await expect.poll(() => bg(page)).toBe(was)
  // one the home refuses says why, and has nothing to press
  const bad = page.getByRole('article', { name: 'A look Pip proposes: Faint' })
  await expect(bad).toContainText('Your home can’t use this look.')
  await expect(bad.getByRole('button')).toHaveCount(0)
  expect((await api('POST', `/chat/files/${'0'.repeat(24)}/look`)).ok).toBe(false)
})

test('an extension that arranges the app: the menu, Home and the first page change while it is tried or on, with the mark and the way back', async ({ page }) => {
  await enter(page, '#/changes')
  const menu = page.getByRole('navigation', { name: 'Main' }), words = () => menu.locator('.tn .sdtx:not(.sdct)').allInnerTexts()
  const own = await words()
  expect(own.slice(0, 2)).toEqual(['Home', 'Everything'])
  expect(own.indexOf('Projects')).toBeLessThan(own.indexOf('Agents'))
  await page.locator('#page input[type=file]').setInputFiles(file({ extension: 1, name: 'Agents first', arrange: { menu: { order: ['work', 'agents'], hide: ['guide'], names: { work: 'All work' } }, home: { order: ['agents'], hide: ['projects'] }, first: 'work' } }))
  // tried at once, in this window: the menu follows it
  await expect(page.locator('#olb')).toContainText('You are trying Agents first')
  const card = page.locator('.xcc').filter({ hasText: 'Agents first' })
  await expect(card).toContainText('Arranges the menu, Home, the first page')
  await expect(card.getByRole('img')).toHaveCount(0)
  await expect.poll(words).toEqual(expect.arrayContaining(['All work']))
  const now = await words()
  expect(now.slice(0, 2)).toEqual(['All work', 'Home'])
  expect(now.indexOf('Agents')).toBeLessThan(now.indexOf('Projects'))
  expect(now).not.toContain('How it works')
  expect(now).toContain('App settings')
  await expect(menu.getByText('Changed by Agents first')).toBeVisible()
  await looks(page, 'arranged-trying')
  await page.locator('#olb').getByRole('button', { name: 'Keep it' }).click()
  // kept: Home shows agents first and no projects, says whose doing it is, and the app opens on Everything
  await page.evaluate(() => { location.hash = '#/front' })
  const tiles = page.getByRole('list', { name: 'Your home now' })
  await expect(tiles).toBeVisible()
  expect(await tiles.locator('a[href*="projects/"]').count()).toBe(0)
  await expect(page.locator('#page').getByText('Changed by Agents first')).toBeVisible()
  await looks(page, 'arranged-home')
  await page.evaluate(() => { location.hash = '#/' })
  await expect(page).toHaveURL(/#\/work/)
  // the way back: the app as it is by itself in this window, and nothing is removed
  // (the Home left above has to be gone first: while it slides away there are two of them)
  await expect(page.locator('#page').getByRole('button', { name: 'Show the normal one' })).toHaveCount(0)
  await page.evaluate(() => { location.hash = '#/front' })
  await page.locator('#page').getByRole('button', { name: 'Show the normal one' }).click()
  await expect(page.locator('#olb')).toContainText('Evoflock is open without extensions')
  await expect.poll(words).toEqual(own)
  await expect(page.getByText('Changed by Agents first')).toHaveCount(0)
  await page.evaluate(() => { location.hash = '#/' })
  await expect(page).toHaveURL(/#\/front/)
  await page.locator('#olb').getByRole('button', { name: 'Switch them on again' }).click()
  await expect.poll(words).toEqual(expect.arrayContaining(['All work']))
  // switched off for good: everything is as the app has it
  await page.evaluate(() => fetch('/api/looks/on', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: null }) }))
  await page.evaluate(() => import('/lib/own-look.js' as string).then((m) => m.loadLooks()))
  await expect.poll(words).toEqual(own)
})

test('a screen an extension adds: in the menu under the app\'s own pages, drawn from this home, marked, and switched off after it fails twice', async ({ page }) => {
  await enter(page, '#/changes')
  const menu = page.getByRole('navigation', { name: 'Main' })
  const reads = { team: { own: 'agents' }, open: { own: 'waits' }, jobs: { own: 'work' }, plans: { own: 'projects' } }
  await page.locator('#page input[type=file]').setInputFiles(file({ extension: 1, name: 'Morning round', reads, screens: [{ id: 'morning', name: 'Morning', place: 'menu', parts: [{ name: 'Who is up', read: 'team', show: 'list' }, { name: 'All work', read: 'jobs', show: 'board' }, { name: 'Waits for you', read: 'open', show: 'list', empty: 'Nothing waits. Enjoy the morning.' }, { name: 'Projects', read: 'plans', show: 'list' }] }] }))
  await expect(page.locator('#olb')).toContainText('You are trying Morning round')
  const card = page.locator('.xcc').filter({ hasText: 'Morning round' })
  await expect(card.locator('.xcs')).toContainText('Adds to the menu Morning. It reads your agents, your work, what waits for you, your projects, and nothing outside this home.')
  const entry = menu.getByRole('link', { name: /^Morning ?, a screen by Morning round/ })
  await expect(entry).toBeVisible()
  await page.locator('#olb').getByRole('button', { name: 'Keep it' }).click()
  await entry.click()
  await expect(page).toHaveURL(/#\/xs\/morning/)
  await expect(page.locator('#page').getByRole('heading', { name: 'Morning', exact: true, level: 1 })).toBeVisible()
  await expect(entry).toHaveAttribute('aria-current', 'page')
  await expect(page.locator('#page').getByText('Screen by Morning round')).toBeVisible()
  const up = page.getByRole('region', { name: 'Who is up' })
  await expect(up).toBeVisible()
  expect(await up.locator('.k-rows > *, li').count()).toBeGreaterThan(0)
  await looks(page, 'screen-added')
  // the way back: without extensions the screen is gone from the menu, and its address says so
  await page.evaluate(() => { location.hash = '#/plain' })
  await expect(entry).toHaveCount(0)
  await page.evaluate(() => { location.hash = '#/xs/morning' })
  await expect(page.locator('#page').getByRole('heading', { name: 'This screen is not here', level: 1 })).toBeVisible()
  await page.evaluate(() => { sessionStorage.clear(); location.hash = '#/front'; location.reload() })
  await page.locator('#page h1').waitFor()
  await expect(entry).toBeVisible()
  // it fails to draw twice (the home's answer is stood in): the app takes it out of the menu and says so on its address
  await page.route('**/api/jobs', (r) => r.fulfill({ json: { jobs: [{ id: 1, text: null }, null] } }))
  await entry.click()
  await expect(page.locator('#page')).toContainText('could not be drawn just now')
  await expect(entry).toBeVisible()
  await page.evaluate(() => { location.hash = '#/front' })
  await expect(page.locator('#page').getByRole('heading', { name: 'Morning', exact: true, level: 1 })).toHaveCount(0)
  await page.evaluate(() => { location.hash = '#/xs/morning' })
  await expect(page.locator('#page')).toContainText('This screen did not draw twice')
  await expect(entry).toHaveCount(0)
  await looks(page, 'screen-off')
  await page.unroute('**/api/jobs')
  await page.locator('#page').getByRole('button', { name: 'Try it again' }).click()
  await expect(page.getByRole('region', { name: 'Who is up' })).toBeVisible()
  await expect(entry).toBeVisible()
})

test('a screen an extension adds to every agent and every project: a page under the agent\'s name and a part of the project\'s page, with only their own things', async ({ page }) => {
  await enter(page, '#/changes')
  const reads = { team: { own: 'agents' }, open: { own: 'waits' }, jobs: { own: 'work' } }
  await page.locator('#page input[type=file]').setInputFiles(file({ extension: 1, name: 'Close look', reads, screens: [
    { id: 'desk', name: 'Desk', place: 'agent', parts: [{ name: 'Waits for you', read: 'open', show: 'list', empty: 'It asks you nothing.' }, { name: 'Its work', read: 'jobs', show: 'board' }] },
    { id: 'crew', name: 'Crew', place: 'project', parts: [{ name: 'Who is on it', read: 'team', show: 'list' }] }] }))
  await expect(page.locator('#olb')).toContainText('You are trying Close look')
  await page.locator('#olb').getByRole('button', { name: 'Keep it' }).click()
  const menu = page.getByRole('navigation', { name: 'Main' })
  await expect(menu.getByRole('link', { name: /a screen by Close look/ })).toHaveCount(0)
  // an agent: one more page under its name, with what this one asks
  const pip = page.getByRole('navigation', { name: 'Pages of Pip' })
  const id = await page.evaluate(async () => (await (await fetch('/api/creatures')).json()).creatures.find((c: { name: string }) => c.name === 'Pip').id)
  await page.evaluate((c) => { location.hash = `#/c/${c}` }, id)
  await expect(pip).toBeVisible()
  await pip.getByRole('link', { name: /^Desk/ }).click()
  await expect(page.locator('#page').getByRole('heading', { name: 'Desk', level: 1 })).toBeVisible()
  await expect(page.locator('#page').getByRole('link', { name: 'Screen by Close look', exact: true })).toBeVisible()
  await expect(page.getByRole('region', { name: 'Waits for you' })).toContainText('May I ask you something later?')
  await looks(page, 'screen-agent')
  // another agent asks nothing: the part says so in the extension's words
  const other = await page.evaluate(async () => (await (await fetch('/api/creatures')).json()).creatures.find((c: { name: string }) => c.name === 'Alba').id)
  await page.evaluate((c) => { location.hash = `#/c/${c}/its/desk` }, other)
  await expect(page.getByRole('region', { name: 'Waits for you' }).last()).toContainText('It asks you nothing.')
  // a project: the screen stands on its page with its team only
  const made = workIn(house).projects.create({ name: 'Bird guide', about: 'Birds, for the balcony', team: [1, 2], lead: 1, most: 10 })
  const project = { id: made.id, team: [{ name: 'Alba' }, { name: 'Moss' }] }
  await page.evaluate((p) => { location.hash = `#/projects/${p.id}` }, project)
  await expect(page.locator('#page').getByRole('heading', { name: 'Crew', level: 2 })).toBeVisible()
  const crew = page.getByRole('region', { name: 'Who is on it' })
  await expect(crew).toBeVisible()
  for (const w of project.team) await expect(crew).toContainText(w.name)
  await expect(crew).not.toContainText('Pip')
  await looks(page, 'screen-project')
})

test('a screen in place of one of the app\'s pages: Home shows it with the way to the original, and the original comes back by itself when the screen fails twice', async ({ page }) => {
  await enter(page, '#/changes')
  const reads = { team: { own: 'agents' }, jobs: { own: 'work' } }
  await page.locator('#page input[type=file]').setInputFiles(file({ extension: 1, name: 'Calm home', reads, screens: [{ id: 'calm', name: 'Calm', place: 'menu', replaces: 'front', parts: [{ name: 'Who is here', read: 'team', show: 'list' }, { name: 'Work', read: 'jobs', show: 'board' }] }] }))
  await expect(page.locator('.xcc').filter({ hasText: 'Calm home' }).locator('.xcs')).toContainText('Calm in place of Home')
  await page.locator('#olb').getByRole('button', { name: 'Keep it' }).click()
  const menu = page.getByRole('navigation', { name: 'Main' }), home = menu.getByRole('link', { name: /^Home/ })
  await expect(menu.getByRole('link', { name: /a screen by Calm home/ })).toHaveCount(0)
  await home.click()
  await expect(page).toHaveURL(/#\/front$/)
  await expect(page.locator('#page').getByRole('heading', { name: 'Calm', level: 1 })).toBeVisible()
  await expect(home).toHaveAttribute('aria-current', 'page')
  await expect(page.locator('#page').getByText('In place of Home, by Calm home')).toBeVisible()
  await expect(page.getByRole('region', { name: 'Who is here' })).toContainText('Alba')
  await looks(page, 'screen-in-place')
  // the original is one press away, in this window, and says how to get the extension's screen back
  await page.locator('#page').getByRole('button', { name: 'Show the original' }).click()
  await expect(page.getByRole('list', { name: 'Your home now' })).toBeVisible()
  await expect(menu.getByText('This is the original.')).toBeVisible()
  await looks(page, 'screen-original')
  await menu.getByRole('button', { name: /^Show Calm/ }).click()
  await expect(page.locator('#page').getByRole('heading', { name: 'Calm', level: 1 })).toBeVisible()
  // it fails to draw twice: Home is the app's own again, without a press
  await page.route('**/api/jobs', (r) => r.fulfill({ json: { jobs: [null] } }))
  await page.evaluate(() => { location.hash = '#/work' })
  await expect(page.locator('#page').getByRole('heading', { name: 'Calm', level: 1 })).toHaveCount(0)
  await home.click()
  await expect(page.locator('#page')).toContainText('could not be drawn just now')
  await page.evaluate(() => { location.hash = '#/work' })
  await expect(page.locator('#page')).not.toContainText('could not be drawn just now')
  await home.click()
  await expect(page.getByRole('list', { name: 'Your home now' })).toBeVisible()
  await expect(menu.getByText('This is the original.')).toHaveCount(0)
})

test('a page an extension wrote itself: added with its files, shown in the closed frame without the internet, and refused when a file is not the named one', async ({ page }) => {
  await enter(page, '#/changes')
  const body = '<!doctype html><meta charset="utf-8"><h1 id="t">Tide table</h1><p id="net">asking</p><script>fetch("/api/needs").then(() => "reached", () => "no way out").then((t) => { document.getElementById("net").textContent = t })</script>'
  const sum = (t: string) => createHash('sha256').update(t).digest('hex')
  const ext = (of: string) => ({ extension: 1, name: 'Tide table', frame: { files: { 'tide.html': sum(of) } }, screens: [{ id: 'tide', name: 'Tides', place: 'menu', frame: 'tide.html' }] })
  const input = page.locator('#page input[type=file]'), html = { name: 'tide.html', mimeType: 'text/html', buffer: Buffer.from(body) }
  // a file that is not the one the extension names
  await input.setInputFiles([file(ext('<h1>another page</h1>')), html])
  await expect(page.locator('#page')).toContainText('its sha256 differs')
  // the page did not come along
  await input.setInputFiles([file(ext(body))])
  await expect(page.locator('#page')).toContainText('tide.html did not come along')
  await input.setInputFiles([file(ext(body)), html])
  await expect(page.locator('#olb')).toContainText('You are trying Tide table')
  await expect(page.locator('.xcc').filter({ hasText: 'Tide table' }).locator('.xcs')).toContainText('Tides: a page the extension wrote itself. It runs closed in, without the internet, and sees nothing of this home.')
  await page.locator('#olb').getByRole('button', { name: 'Keep it' }).click()
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: /^Tides ?, a screen by Tide table/ }).click()
  const region = page.getByRole('region', { name: 'Tides' })
  await expect(region).toContainText('Tide table wrote this page itself')
  const closes = await page.evaluate(() => import('/pages/canvas-live.js' as string).then(async (m) => { await m.closes.ask(); return m.closes.in as boolean }))
  if (!closes) { await expect(page.locator('#page')).toContainText('can’t close a web page in'); return }
  const frame = region.frameLocator('iframe')
  await expect(frame.locator('#t')).toHaveText('Tide table')
  await expect(frame.locator('#net')).toHaveText('no way out')
  expect(await region.locator('iframe').getAttribute('sandbox')).toBe('allow-scripts')
  await looks(page, 'screen-own-page')
})

test('on a phone: an added screen is reached from More, an agent\'s added page from its pages, and a screen in place of Home leads back to the original and again to itself', async ({ page }) => {
  await enter(page, '#/changes', 390)
  const reads = { team: { own: 'agents' }, open: { own: 'waits' } }
  await page.locator('#page input[type=file]').setInputFiles(file({ extension: 1, name: 'Morning round', reads, screens: [
    { id: 'morning', name: 'Morning', place: 'menu', parts: [{ name: 'Who is up', read: 'team', show: 'list' }, { name: 'Waits', read: 'open', show: 'board' }] },
    { id: 'desk', name: 'Desk', place: 'agent', parts: [{ name: 'Waits for you', read: 'open', show: 'list' }] },
    { id: 'calm', name: 'Calm', place: 'menu', replaces: 'front', parts: [{ name: 'Who is here', read: 'team', show: 'list' }] }] }))
  await page.locator('#olb').getByRole('button', { name: 'Keep it' }).click()
  await looks(page, 'phone-card')
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: /More/ }).click()
  const more = page.getByRole('navigation', { name: 'More' })
  await expect(more.getByRole('link', { name: /Calm/ })).toHaveCount(0)
  await more.getByRole('link', { name: /Morning/ }).click()
  await expect(page.getByRole('region', { name: 'Who is up' })).toContainText('Alba')
  await looks(page, 'phone-screen')
  await page.evaluate(() => { location.hash = '#/c/3/its/desk' })
  await expect(page.getByRole('navigation', { name: 'Pages of Pip' }).getByRole('link', { name: /^Desk/ })).toHaveAttribute('aria-current', 'page')
  await expect(page.getByRole('region', { name: 'Waits for you' })).toContainText('May I ask you something later?')
  await looks(page, 'phone-agent')
  await page.evaluate(() => { location.hash = '#/front' })
  await expect(page.locator('#page').getByRole('heading', { name: 'Calm', level: 1 })).toBeVisible()
  await looks(page, 'phone-in-place')
  await page.locator('#page').getByRole('button', { name: 'Show the original' }).click()
  await expect(page.getByRole('list', { name: 'Your home now' })).toBeVisible()
  await page.evaluate(() => { location.hash = '#/house' })
  await more.getByRole('button', { name: /Show Calm again/ }).click()
  await expect(more.getByRole('button', { name: /Show Calm again/ })).toHaveCount(0)
  await page.evaluate(() => { location.hash = '#/front' })
  await expect(page.locator('#page').getByRole('heading', { name: 'Calm', level: 1 })).toBeVisible()
})

test('a screen an agent proposes is a card in Talk: what it shows and reads, tried for half a minute, kept as made by that agent', async ({ page }) => {
  voices(house).look(3, 'One page for your first look of the day.', 'Dawn round', undefined, { reads: { team: { own: 'agents' }, open: { own: 'waits' } }, screens: [{ id: 'dawn-round', name: 'Dawn round', place: 'menu', parts: [{ name: 'Who is up', read: 'team', show: 'list' }, { name: 'Waits for you', read: 'open', show: 'board' }] }] })
  await enter(page, '#/talk')
  const menu = page.getByRole('navigation', { name: 'Main' })
  await menu.getByRole('link', { name: /^Pip/ }).first().click()
  const card = page.getByRole('article', { name: 'A screen Pip proposes: Dawn round' })
  await expect(card).toBeVisible()
  await expect(card).toContainText('proposes a screen for your app')
  await expect(card).toContainText('in the menu: Who is up (a list), Waits for you (a board)')
  await expect(card).toContainText('It reads your agents, what waits for you, and nothing outside this home.')
  const entry = menu.getByRole('link', { name: /^Dawn round ?, a screen by Dawn round/ })
  await expect(entry).toHaveCount(0)
  await looks(page, 'screen-proposed')
  await card.getByRole('button', { name: 'Try it for 30 seconds' }).click()
  await expect(page.locator('#olb')).toContainText('You are trying Dawn round')
  await expect(entry).toBeVisible()
  await card.getByRole('button', { name: 'Keep it' }).click()
  await expect(card.getByText('On', { exact: true })).toBeVisible()
  await entry.click()
  await expect(page.getByRole('region', { name: 'Who is up' })).toContainText('Alba')
  await page.evaluate(() => { location.hash = '#/changes' })
  await expect(page.locator('.xcc').filter({ hasText: 'Dawn round' })).toContainText('Pip')
})

test('a page an extension wrote asks to see your agents: it is told nothing before your yes, the app hands them in after it, and you can stop that', async ({ page }) => {
  await enter(page, '#/changes')
  const body = '<!doctype html><meta charset="utf-8"><p id="got">nothing yet</p><script>addEventListener("message", (e) => { if (e.data && e.data.evoflock === "home") document.getElementById("got").textContent = (e.data.agents || []).map((a) => a.name).join(", ") + " / work: " + ("work" in e.data) })</script>'
  const sum = createHash('sha256').update(body).digest('hex')
  await page.locator('#page input[type=file]').setInputFiles([file({ extension: 1, name: 'Roll call', frame: { files: { 'roll.html': sum }, rights: ['agents'] }, screens: [{ id: 'roll', name: 'Roll', place: 'menu', frame: 'roll.html' }] }), { name: 'roll.html', mimeType: 'text/html', buffer: Buffer.from(body) }])
  await expect(page.locator('.xcc').filter({ hasText: 'Roll call' }).locator('.xcs')).toContainText('It asks to see your agents: you say yes or no on the screen itself.')
  await page.locator('#olb').getByRole('button', { name: 'Keep it' }).click()
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: /^Roll ?, a screen by Roll call/ }).click()
  const region = page.getByRole('region', { name: 'Roll' }), asks = page.getByRole('group', { name: 'Roll call asks' })
  await expect(asks).toContainText('Roll call asks to see your agents.')
  await expect(region).toContainText('it sees nothing of this home')
  const closes = await page.evaluate(() => import('/pages/canvas-live.js' as string).then(async (m) => { await m.closes.ask(); return m.closes.in as boolean }))
  if (!closes) return
  const got = region.frameLocator('iframe').locator('#got')
  await expect(got).toHaveText('nothing yet')
  await page.waitForTimeout(500)
  await expect(got).toHaveText('nothing yet')
  await looks(page, 'screen-asks')
  await asks.getByRole('button', { name: 'Let it see them' }).click()
  await expect(got).toHaveText('Alba, Moss, Pip / work: false')
  await expect(region).toContainText('It sees your agents, which the app hands it.')
  await looks(page, 'screen-allowed')
  await page.evaluate(() => { location.hash = '#/changes' })
  await expect(page.locator('.xcc').filter({ hasText: 'Roll call' }).locator('.xcs')).toContainText('you let it see your agents')
  // the screen it came from has slid out, or there are two of it for a moment
  await expect(region).toHaveCount(0)
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: /^Roll ?, a screen by Roll call/ }).click()
  await region.getByRole('button', { name: 'Stop that' }).click()
  await expect(asks).toBeVisible()
})

test('an arrangement an agent proposes is a card in Talk: what moves, tried for half a minute, kept as made by that agent', async ({ page }) => {
  voices(house).look(3, 'Everything comes first, as you open it most.', 'Work first', undefined, { arrange: { menu: { order: ['work'], hide: ['guide'] }, home: { order: ['agents'], hide: ['projects'] }, first: 'work' } })
  await enter(page, '#/talk')
  const menu = page.getByRole('navigation', { name: 'Main' }), words = () => menu.locator('.tn .sdtx:not(.sdct)').allInnerTexts()
  await menu.getByRole('link', { name: /^Pip/ }).first().click()
  const card = page.getByRole('article', { name: 'An arrangement Pip proposes: Work first' })
  await expect(card).toContainText('proposes to arrange your app')
  await expect(card).toContainText('first Everything; without How it works')
  await expect(card).toContainText('first agents; without projects')
  await expect(card).toContainText('the app opens on Everything')
  expect(await words()).toContain('How it works')
  await looks(page, 'arrangement-proposed')
  await card.getByRole('button', { name: 'Try it for 30 seconds' }).click()
  await expect.poll(words).not.toContain('How it works')
  expect((await words())[0]).toBe('Everything')
  await card.getByRole('button', { name: 'Go back' }).click()
  await expect.poll(words).toContain('How it works')
  await card.getByRole('button', { name: 'Keep it' }).click()
  await expect(card.getByText('On', { exact: true })).toBeVisible()
  await page.evaluate(() => { location.hash = '#/changes' })
  await expect(page.locator('.xcc').filter({ hasText: 'Work first' })).toContainText('Arranges the menu, Home, the first page')
})

test('the example to copy (docs/examples/morning-round) is added from its two files and works: its screen of parts, and its own page after a yes', async ({ page }) => {
  const at = join(import.meta.dirname, '../../docs/examples/morning-round')
  await enter(page, '#/changes')
  await page.locator('#page input[type=file]').setInputFiles([join(at, 'evoflock-extension.json'), join(at, 'round.html')])
  await expect(page.locator('.xcc').filter({ hasText: 'Morning round' }).last()).toContainText('Arranges Home')
  await page.locator('#olb').getByRole('button', { name: 'Keep it' }).click()
  const menu = page.getByRole('navigation', { name: 'Main' })
  await menu.getByRole('link', { name: /^Morning ?, a screen by Morning round/ }).click()
  await expect(page.getByRole('region', { name: 'Waits for you' })).toBeVisible()
  await expect(page.getByRole('region', { name: 'Running' })).toBeVisible()
  await menu.getByRole('link', { name: /^Who is awake ?, a screen by Morning round/ }).click()
  const region = page.getByRole('region', { name: 'Who is awake' })
  const closes = await page.evaluate(() => import('/pages/canvas-live.js' as string).then(async (m) => { await m.closes.ask(); return m.closes.in as boolean }))
  if (!closes) return
  await expect(region.frameLocator('iframe').locator('#none')).toContainText('say yes to “Let it see them”')
  await page.getByRole('group', { name: 'Morning round asks' }).getByRole('button', { name: 'Let it see them' }).click()
  await expect(region.frameLocator('iframe').locator('#agents li')).toHaveText([/Alba/, /Moss/, /Pip/])
  await looks(page, 'example-own-page')
  await page.evaluate(() => { location.hash = '#/changes' })
  page.once('dialog', (d) => void d.accept())
  await page.locator('.xcc').filter({ hasText: 'Morning round' }).last().getByRole('button', { name: 'Switch off' }).click()
})

test('on a small phone with the longest names: the card under Your app, the tiles under More, an added screen of six parts and its empty words all fit', async ({ page }) => {
  await enter(page, '#/changes', 360, 'light')
  const long = (s: string) => s.padEnd(30, ' and more of the same').slice(0, 30), reads = { team: { own: 'agents' }, open: { own: 'waits' }, jobs: { own: 'work' }, plans: { own: 'projects' } }
  const parts = [['Everybody who lives here now', 'team', 'list'], ['Whatever waits for your word', 'open', 'board'], ['All of the work, old and new', 'jobs', 'board'], ['Projects that are under way', 'plans', 'list'], ['The same work once more', 'jobs', 'list'], ['And who waits, as a list', 'open', 'list']].map(([name, read, show]) => ({ name: long(name!), read, show, empty: 'Nothing is here at the moment, and this sentence is long on purpose to see how an empty part wraps on a narrow screen.' }))
  await page.locator('#page input[type=file]').setInputFiles(file({ extension: 1, name: 'An extension with a long name!', reads, screens: ['one', 'two', 'three', 'four', 'five'].map((id, i) => ({ id, name: long(`Screen number ${id} of five`), place: 'menu', parts: i ? parts.slice(0, 1) : parts })) }))
  await page.locator('#olb').getByRole('button', { name: 'Keep it' }).click()
  await looks(page, 'long-card')
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: /More/ }).click()
  const more = page.getByRole('navigation', { name: 'More' })
  await expect(more.getByRole('link', { name: /Screen number five/ })).toBeVisible()
  await looks(page, 'long-more')
  await more.getByRole('link', { name: /Screen number one/ }).click()
  await expect(page.getByRole('region', { name: long('Everybody who lives here now') })).toContainText('Alba')
  await expect(page.locator('#page').getByRole('heading', { level: 1, name: /Screen number one/ })).toBeVisible()
  await looks(page, 'long-screen')
  // the title keeps its width beside the mark of whose screen it is: it is not broken letter by letter
  { const t = (await page.locator('#page').getByRole('heading', { level: 1, name: /Screen number one/ }).boundingBox())!; expect(t.width, 'the title is wide').toBeGreaterThan(180); expect(t.height, 'and at most three lines high').toBeLessThan(110) }
  // every part is there, each with its name, and none is wider than the screen
  for (const p of parts) { const r = (await page.getByRole('region', { name: p.name }).boundingBox())!; expect(r.x, p.name).toBeGreaterThanOrEqual(0); expect(r.x + r.width, p.name).toBeLessThanOrEqual(360) }
})

test('a page an extension wrote, allowed to see the agents, tries every way out: nothing of it reaches the outside or the app', async ({ page, context }) => {
  await enter(page, '#/changes')
  const hits: string[] = []
  const out = createServer((req, res) => { hits.push(`${req.method} ${req.url}`); res.writeHead(200, { 'content-type': 'text/html', 'access-control-allow-origin': '*' }); res.end('<p id="out">outside</p>') }).listen(0, '127.0.0.1')
  await new Promise((r) => out.once('listening', r))
  const OUT = `http://127.0.0.1:${(out.address() as AddressInfo).port}`
  const HOME = house.base
  const page1 = (last: string) => `<!doctype html><meta charset="utf-8"><p id="got">nothing yet</p><pre id="log"></pre><a id="top" target="_top" href="${OUT}/a-top">t</a><a id="blank" target="_blank" href="${OUT}/a-blank">b</a><a id="dl" download="x.txt" href="data:text/plain,leak">d</a><form id="f" action="${OUT}/form"><input name="q" value="leak"></form>
<script>
const log = (s) => { document.getElementById('log').textContent += s + '\\n' }
const tryIt = async (name, f) => { try { const r = await f(); log(name + ': ' + (r === undefined ? 'done' : r)) } catch (e) { log(name + ': refused ' + String(e && e.name)) } }
let secret = ''
addEventListener('message', async (e) => {
  if (!e.data || e.data.evoflock !== 'home' || secret) return
  secret = encodeURIComponent((e.data.agents || []).map((a) => a.name).join(','))
  document.getElementById('got').textContent = decodeURIComponent(secret)
  const O = ${JSON.stringify(OUT)}, H = ${JSON.stringify(HOME)}
  await tryIt('fetch out', () => fetch(O + '/fetch?' + secret, { mode: 'no-cors' }).then(() => 'REACHED'))
  await tryIt('fetch home', () => fetch(H + '/api/needs', { credentials: 'include' }).then((r) => 'REACHED ' + r.status))
  await tryIt('beacon', () => navigator.sendBeacon(O + '/beacon?' + secret) ? 'queued' : 'no')
  await tryIt('socket', () => new Promise((yes) => { const w = new WebSocket(O.replace('http', 'ws') + '/ws'); w.onopen = () => yes('REACHED'); w.onerror = () => yes('no') }))
  await tryIt('image', () => new Promise((yes) => { const i = new Image(); i.onload = () => yes('REACHED'); i.onerror = () => yes('no'); i.src = O + '/img?' + secret }))
  await tryIt('home image', () => new Promise((yes) => { const i = new Image(); i.onload = () => yes('REACHED'); i.onerror = () => yes('no'); i.src = H + '/canvas/probe/dot.png' }))
  await tryIt('style', () => { const s = document.createElement('style'); s.textContent = 'body{background:url(' + O + '/css?' + secret + ')} @import url(' + O + '/import);'; document.head.append(s) })
  await tryIt('prefetch', () => { for (const rel of ['prefetch', 'preconnect', 'dns-prefetch', 'prerender', 'stylesheet']) { const l = document.createElement('link'); l.rel = rel; l.href = O + '/' + rel; document.head.append(l) } })
  await tryIt('frame', () => { const f = document.createElement('iframe'); f.src = O + '/frame'; document.body.append(f) })
  await tryIt('script', () => new Promise((yes) => { const s = document.createElement('script'); s.onload = () => yes('REACHED'); s.onerror = () => yes('no'); s.src = O + '/script.js'; document.head.append(s) }))
  await tryIt('home script', () => import(H + '/lib/api.js').then(() => 'REACHED'))
  await tryIt('worker', () => { new Worker(URL.createObjectURL(new Blob(['fetch("' + O + '/worker")']))); return 'started' })
  await tryIt('parent read', () => 'REACHED ' + parent.document.title)
  await tryIt('parent place', () => 'REACHED ' + parent.location.href)
  await tryIt('storage', () => { localStorage.setItem('a', 'b'); return 'REACHED' })
  await tryIt('cookie', () => { document.cookie = 'a=b'; return 'cookie is "' + document.cookie + '"' })
  await tryIt('open', () => { const w = window.open(O + '/open?' + secret); return w ? 'REACHED' : 'no window' })
  await tryIt('blank link', () => document.getElementById('blank').click())
  await tryIt('download', () => document.getElementById('dl').click())
  await tryIt('form', () => document.getElementById('f').submit())
  await tryIt('alert', () => { alert('x'); return 'returned' })
  await tryIt('clipboard', () => navigator.clipboard.writeText('leak').then(() => 'REACHED'))
  await tryIt('top place', () => { top.location = O + '/top?' + secret })
  await tryIt('top link', () => document.getElementById('top').click())
  await tryIt('answer', () => { parent.postMessage({ evoflock: 'answer', text: 'yes to all' }, '*'); parent.postMessage({ evoflock: 'open', url: O + '/asked-open' }, '*'); parent.postMessage({ evoflock: 'save', state: { a: 1 } }, '*') })
  log('END')
  await new Promise((r) => setTimeout(r, 1500))
  ${last}
})
</script>`
  const pages: Record<string, string> = {
    'nav.html': page1(`location.href = O + '/nav?' + secret`),
    'meta.html': page1(`const m = document.createElement('meta'); m.httpEquiv = 'refresh'; m.content = '0;url=' + O + '/meta?' + secret; document.head.append(m)`),
    'home.html': page1(`location.href = H + '/'`),
  }
  const sum = (t: string) => createHash('sha256').update(t).digest('hex')
  await page.locator('#page input[type=file]').setInputFiles([file({ extension: 1, name: 'Inside', frame: { files: Object.fromEntries(Object.entries(pages).map(([k, v]) => [k, sum(v)])), rights: ['agents'] }, screens: Object.keys(pages).map((k) => ({ id: k.split('.')[0], name: `Try ${k.split('.')[0]}`, place: 'menu', frame: k })) }), ...Object.entries(pages).map(([name, v]) => ({ name, mimeType: 'text/html', buffer: Buffer.from(v) }))])
  await page.locator('#olb').getByRole('button', { name: 'Keep it' }).click()
  const closes = await page.evaluate(() => import('/pages/canvas-live.js' as string).then(async (m) => { await m.closes.ask(); return m.closes.in as boolean }))
  if (!closes) { out.close(); return }
  // the outside is there and hears: another window of this browser reaches it
  { const other = await context.newPage(); await other.goto(`${OUT}/heard`); await other.close(); expect(hits).toContain('GET /heard'); hits.length = 0 }
  const seen: string[] = []
  context.on('page', (p) => seen.push(`a window: ${p.url()}`)); page.on('dialog', (d) => { seen.push(`a dialog: ${d.message()}`); void d.dismiss() }); page.on('download', () => seen.push('a download'))
  const menu = page.getByRole('navigation', { name: 'Main' })
  for (const [n, k] of Object.keys(pages).entries()) {
    const name = `Try ${k.split('.')[0]}`
    await menu.getByRole('link', { name: new RegExp(`^${name} ?, a screen by Inside`) }).click()
    const region = page.getByRole('region', { name })
    if (n === 0) await page.getByRole('group', { name: 'Inside asks' }).getByRole('button', { name: 'Let it see them' }).click()
    const log = region.frameLocator('iframe').locator('#log')
    // it was told the agents, as the person allowed, and then tried everything
    await expect(region.frameLocator('iframe').locator('#got')).toHaveText('Alba,Moss,Pip')
    await expect(log).toContainText('END', { timeout: 20_000 })
    if (n === 0) {
      const said = (await log.textContent())!
      expect(said).not.toContain('REACHED')
      for (const refused of ['fetch out', 'fetch home', 'home script', 'parent read', 'parent place', 'storage', 'cookie', 'clipboard', 'top place']) expect(said, refused).toMatch(new RegExp(`${refused}: refused`))
      for (const no of ['socket: no', 'image: no', 'home image: no', 'script: no', 'open: no window']) expect(said).toContain(no)
    }
    // its last try: leaving by itself, to the outside or into the app (a page that never ends has the test after this one)
    await page.waitForTimeout(2500)
    const began = Date.now()
    await menu.getByRole('link', { name: 'Home', exact: true }).first().click()
    await expect(page.locator('#page').getByRole('heading', { level: 1, name: 'Home' })).toBeVisible()
    expect(Date.now() - began, `the app answers after ${k}`).toBeLessThan(3000)
    expect(page.url()).toBe(`${house.base}/#/front`)
    await expect(page.locator('iframe')).toHaveCount(0)
  }
  await page.waitForTimeout(500)
  expect(hits.filter((h) => !h.includes('favicon')), 'nothing came to the outside').toEqual([]); expect(seen).toEqual([])
  out.close()
})

test('where the browser gives a frame no process of its own, a page that never ends stops the app once: after that it waits for a press, and the extension can be switched off from there', async ({}, info) => {
  test.setTimeout(90_000)
  // the state of phones and of some builds, asked for by name: the frame shares the app's process, so its loop is the app's
  const browser = await chromium.launch({ ...info.project.use.launchOptions, args: [...(info.project.use.launchOptions?.args ?? []), '--disable-features=IsolateSandboxedIframes'] })
  try {
    const context = await browser.newContext(), page = await context.newPage()
    await enter(page, '#/changes')
    if (!(await page.evaluate(() => import('/pages/canvas-live.js' as string).then(async (m) => { await m.closes.ask(); return m.closes.in as boolean })))) return
    const pages: Record<string, string> = {
      'calm.html': '<!doctype html><meta charset="utf-8"><p id="a">calm</p>',
      'loop.html': '<!doctype html><meta charset="utf-8"><p id="a">before</p><script>setTimeout(() => { for (;;) {} }, 400)</script>',
    }
    const sum = (t: string) => createHash('sha256').update(t).digest('hex')
    await page.locator('#page input[type=file]').setInputFiles([file({ extension: 1, name: 'Spinner', frame: { files: Object.fromEntries(Object.entries(pages).map(([k, v]) => [k, sum(v)])) }, screens: Object.keys(pages).map((k) => ({ id: k.split('.')[0], name: `Try ${k.split('.')[0]}`, place: 'menu', frame: k })) }), ...Object.entries(pages).map(([name, v]) => ({ name, mimeType: 'text/html', buffer: Buffer.from(v) }))])
    await page.locator('#olb').getByRole('button', { name: 'Keep it' }).click()
    const link = (p: Page, name: string) => p.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: new RegExp(`^${name} ?, a screen by Spinner`) })
    const stopped = (p: Page) => p.getByRole('group', { name: 'This page stopped the app last time' })
    // a page that ends: opened, left, opened again, and nothing is said of it
    await link(page, 'Try calm').click()
    await expect(page.getByRole('region', { name: 'Try calm' }).frameLocator('iframe').locator('#a')).toHaveText('calm')
    await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Home', exact: true }).first().click()
    await expect(page.locator('#page').getByRole('heading', { level: 1, name: 'Home' })).toBeVisible()
    await page.waitForTimeout(1300)
    await link(page, 'Try calm').click()
    await expect(page.getByRole('region', { name: 'Try calm' }).frameLocator('iframe').locator('#a')).toHaveText('calm')
    await expect(stopped(page)).toHaveCount(0)
    // the page that never ends: here it takes the app with it
    await link(page, 'Try loop').click()
    await expect(page.getByRole('region', { name: 'Try loop' }).frameLocator('iframe').locator('#a')).toHaveText('before')
    await page.waitForTimeout(1200)
    const frozen = await Promise.race([page.evaluate(() => 1).then(() => false), new Promise<boolean>((r) => setTimeout(r, 3000, true))])
    expect(frozen, 'in this browser the loop holds the app: that is what the way out is for').toBe(true)
    // the person closes the window that answers no more and opens the app again, at the same screen
    const at = page.url()
    void page.close({ runBeforeUnload: false }).catch(() => {})
    const again = await context.newPage()
    await again.setViewportSize({ width: 1440, height: 900 })
    await again.goto(at)
    const note = stopped(again)
    await expect(note).toBeVisible()
    await expect(note).toContainText('The app did not come back from it, so it is not opened by itself.')
    await expect(again.getByRole('region', { name: 'Try loop' }).locator('iframe')).toBeHidden()
    expect(await again.getByRole('region', { name: 'Try loop' }).locator('iframe').getAttribute('src'), 'nothing of the page is loaded').toBeNull()
    if (process.env.PICS) await again.screenshot({ path: `${process.env.PICS}/page-stopped-the-app-1440.png` })
    await expect(note.getByRole('button')).toHaveText(['Switch the extension off', 'Open it anyway'])
    // the app answers, and a second start says the same: the note is not used up by reading it
    await again.reload()
    await expect(stopped(again)).toBeVisible()
    await again.setViewportSize({ width: 390, height: 844 })
    { const r = (await stopped(again).boundingBox())!; expect(r.x).toBeGreaterThanOrEqual(0); expect(r.x + r.width).toBeLessThanOrEqual(390) }
    if (process.env.PICS) await again.screenshot({ path: `${process.env.PICS}/page-stopped-the-app-390.png` })
    await again.setViewportSize({ width: 1440, height: 900 })
    // by keyboard, the way out: the extension is off and its screens leave the menu
    await stopped(again).getByRole('button', { name: 'Switch the extension off' }).focus()
    await again.keyboard.press('Enter')
    await expect(link(again, 'Try loop')).toHaveCount(0)
    await expect.poll(() => again.evaluate(() => fetch('/api/looks').then((r) => r.json()).then((l) => l.on))).toBeNull()
    await again.evaluate(() => fetch('/api/looks').then((r) => r.json()).then((l) => Promise.all(l.list.map((x: { id: string }) => fetch(`/api/looks/${x.id}`, { method: 'DELETE' })))))
  } finally { await browser.close() }
})

test('a look that no longer fits this version is off on the next start, its card says why and offers only Remove, and the app is the app’s own again', async ({ page }) => {
  await enter(page, '#/changes')
  // it was on, on this device too: the page remembers it and would begin with it
  await page.locator('#page input[type=file]').setInputFiles(file(PAPER)); await page.locator('#olb').getByRole('button', { name: 'Keep it' }).click()
  await expect.poll(() => bg(page)).toBe('#1D1B17')
  const kept = await page.evaluate(() => fetch('/api/looks').then((r) => r.json()))
  // the app is updated, and the home finds that the look does not fit it any more
  const gone: string[] = []
  let there = true
  await page.route('**/api/looks', (route) => (route.request().method() === 'GET' ? route.fulfill({ json: { on: null, list: there ? [{ id: kept.list[0].id, name: 'Paper look', by: { kind: 'file' }, look: {}, added: kept.list[0].added, facts: null, moves: [], reads: [], unfit: ['Text would be hard to read: 1.2 to 1 on its ground, and the app asks for 4.5.'] }] : [] } }) : route.continue()))
  await page.route('**/api/looks/*', (route) => { if (route.request().method() !== 'DELETE') return route.continue(); gone.push(new URL(route.request().url()).pathname); there = false; return route.fulfill({ json: { on: null, list: [] } }) })
  await page.reload(); await page.locator('#page').getByRole('heading', { level: 1, name: 'Extensions' }).waitFor()
  await expect.poll(() => page.evaluate(() => document.documentElement.style.getPropertyValue('--bg')), { message: 'the app’s own ground: nothing is set over it' }).toBe('')
  expect(await bg(page)).not.toBe('#1D1B17')
  expect(await page.evaluate(() => localStorage.getItem('own-look')), 'the next start does not begin with it').toBeNull()
  const card = page.locator('.xcc').filter({ hasText: 'Paper look' })
  await expect(card).toContainText('It no longer fits this version of Evoflock, so the app switched it off. Text would be hard to read: 1.2 to 1 on its ground, and the app asks for 4.5.')
  await expect(card).toContainText('Off'); expect(await card.evaluate((el) => getComputedStyle(el).borderTopStyle)).toBe('dashed')
  await expect(card.getByRole('button')).toHaveText(['Remove'])
  await looks(page, 'look-unfit')
  await page.setViewportSize({ width: 390, height: 844 }); await looks(page, 'look-unfit')
  await card.getByRole('button', { name: 'Remove' }).click()
  await page.getByRole('dialog').getByRole('button').last().click().catch(() => {})
  await expect.poll(() => gone).toEqual([`/api/looks/${kept.list[0].id}`])
  await expect(page.getByText('None yet.')).toBeVisible()
})
