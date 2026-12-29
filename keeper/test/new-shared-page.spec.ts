import { expect, test, type Page } from '@playwright/test'
import { demo, DEMO_PASSWORD, type Demo } from './fixtures/demo.ts'
import { voices } from './fixtures/voices.ts'

let house: Demo, v: ReturnType<typeof voices>, rooms = 0
test.beforeAll(async () => { house = await demo(); v = voices(house, () => Date.now()) })
test.afterAll(async () => { await house.close() })

const REPORT = `<!doctype html><title>Week</title><link rel="stylesheet" href="look.css"><script src="https://cdn.example/chart.js"></script>
<h1>The week in numbers</h1><button onclick="this.textContent = 'Pressed ' + (window.n = (window.n || 0) + 1)">Press me</button>
<p><a href="https://example.com/more?x=1" target="_blank">Read more</a> <a href="#end">To the end</a> <a href="notes.html" target="_blank">Notes</a></p><p id="end">End</p>
<script>let r = []; try { localStorage.x = 1; r.push('store') } catch {} try { parent.document.title = 'taken'; r.push('parent') } catch {} document.body.dataset.got = r.join(); fetch('/api/chat').then(() => { document.body.dataset.net = 'open' }, () => { document.body.dataset.net = 'shut' }); parent.postMessage({ evoflock: 'open', url: 'https://evil.example' }, '*')</script>`
const FILES = [{ name: 'week.html', data: REPORT }, { name: 'look.css', data: 'h1 { color: rgb(200, 30, 60) }' }, { name: 'notes.html', data: '<h1>My notes</h1>' }]

async function talk(page: Page, o: { width?: number; files?: typeof FILES } = {}): Promise<void> {
  await page.setViewportSize({ width: o.width ?? 1440, height: 900 })
  await page.goto(`${house.base}/#/talk`)
  await page.getByLabel('Password').fill(DEMO_PASSWORD)
  await page.keyboard.press('Enter')
  await page.locator('#page h1').waitFor()
  const id = await page.evaluate(async (name) => (await (await fetch('/api/chat/rooms', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name, members: [1, 2] }) })).json()).room.id as number, `Pages ${++rooms}`)
  v.send(1, id, 'Here is the week.', o.files ?? FILES)
  await page.evaluate(() => import('/lib/chat.js' as string).then((m) => m.loadChat()))
  await page.evaluate((n) => { location.hash = `#/talk/${n}` }, id)
  await expect(page.getByRole('button', { name: 'Open week.html' })).toBeVisible()
}
const box = (page: Page) => page.getByRole('region', { name: 'week.html' }), inside = (page: Page) => page.frameLocator('.avl iframe')

test('a web page an agent sent opens beside the chat as it looks, and reaches nothing', async ({ page }) => {
  await talk(page)
  await expect(page.locator('iframe:not(.probe)')).toHaveCount(0)
  await page.getByRole('button', { name: 'Open week.html' }).click()
  await expect(inside(page).getByRole('heading', { name: 'The week in numbers' })).toHaveCSS('color', 'rgb(200, 30, 60)')
  await expect(inside(page).locator('body')).toHaveAttribute('data-got', '')
  await expect(inside(page).locator('body')).toHaveAttribute('data-net', 'shut')
  await expect(page.locator('.avl iframe')).toHaveAttribute('sandbox', 'allow-scripts')
  await expect(box(page)).toContainText('Left out, because it would come from the internet: cdn.example.')
  // what it says by itself opens nothing
  await expect(page.getByRole('dialog')).toHaveCount(0)
  // it stays as it is while the chat goes on beside it
  await inside(page).getByRole('button', { name: 'Press me' }).click()
  await page.locator('.body:not([inert]) #tw').fill('Thank you')
  await page.keyboard.press('Enter')
  await expect(page.locator('.tks')).toContainText('Thank you')
  await expect(inside(page).getByRole('button')).toHaveText('Pressed 1')
  await box(page).getByRole('button', { name: 'Start it anew' }).click()
  await expect(inside(page).getByRole('button')).toHaveText('Press me')
  await box(page).getByRole('button', { name: 'Code' }).click()
  await expect(page.locator('.fln').first()).toContainText('<!doctype html>')
  await expect(page.locator('.avl')).toHaveCount(0)
  await box(page).getByRole('button', { name: 'Page' }).click()
  await expect(inside(page).getByRole('button')).toHaveText('Press me')
  await box(page).getByRole('button', { name: 'Close' }).click()
  await expect(page.locator('.avl')).toHaveCount(0)
})

test('a link out of it asks first with the whole address; one to a file sent along stays inside', async ({ page }) => {
  await talk(page)
  await page.getByRole('button', { name: 'Open week.html' }).click()
  await inside(page).getByRole('link', { name: 'Read more' }).click()
  const d = page.getByRole('dialog', { name: 'Open this link?' })
  await expect(d).toContainText('https://example.com/more?x=1')
  await expect(d.getByRole('link', { name: 'Open it' })).toHaveAttribute('rel', 'noopener noreferrer')
  await d.getByRole('button', { name: 'Not now' }).click()
  await inside(page).getByRole('link', { name: 'To the end' }).click()
  await expect(d).toHaveCount(0)
  await expect(inside(page).getByRole('heading')).toHaveText('The week in numbers')
  await inside(page).getByRole('link', { name: 'Notes' }).click()
  await expect(inside(page).getByRole('heading')).toHaveText('My notes')
})

test('on a phone it is a box over the page', async ({ page }) => {
  await talk(page, { width: 390 })
  await page.getByRole('button', { name: 'Open week.html' }).click()
  await expect(inside(page).getByRole('heading')).toHaveText('The week in numbers')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  const b = (await box(page).getByRole('button', { name: 'Close' }).boundingBox())!
  expect(b.x + b.width).toBeLessThanOrEqual(390)
  await box(page).getByRole('button', { name: 'Close' }).click()
  await expect(page.locator('.avl')).toHaveCount(0)
})

test('a browser that can’t close it in shows the code and says why', async ({ browser }) => {
  const page = await browser.newPage({ userAgent: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36' })
  await talk(page)
  await page.getByRole('button', { name: 'Open week.html' }).click()
  await expect(box(page)).toContainText('This browser can’t close a web page in')
  await expect(page.locator('.fln').first()).toContainText('<!doctype html>')
  await expect(page.locator('.avl')).toHaveCount(0)
  await page.close()
})
