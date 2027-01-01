// Looks that extensions give the app: adding one from a file, trying it for half a minute, keeping it, and the app without extensions.
import { expect, test, type Page } from '@playwright/test'
import { demo, DEMO_PASSWORD, type Demo } from './fixtures/demo.ts'
import { sideways, small, weak } from './fixtures/look-checks.ts'
import { voices } from './fixtures/voices.ts'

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
  await expect(page.getByRole('button', { name: 'Add a look from a file' })).toBeVisible()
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
