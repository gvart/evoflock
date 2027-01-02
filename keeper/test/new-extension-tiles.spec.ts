import { expect, test } from '@playwright/test'
import { demo, DEMO_PASSWORD, type Demo } from './fixtures/demo.ts'

let house: Demo
test.beforeAll(async () => { house = await demo() })
test.afterAll(async () => { await house.close() })

const tile = (extension: string, name: string, widget: object, items: object[], old = false) => ({ extension, name, connection: { id: `c-${extension}`, name: 'gvart', icon: extension }, widget, items, more: false, old, at: Date.now() })
const TILES = [
  tile('github', 'GitHub', { name: 'Wait for you', show: 'list', empty: 'Nothing waits for your review' }, [{ title: 'fix: the clock shows summer time' }, { title: 'feat: tides for two harbours' }]),
  tile('sentry', 'Sentry', { name: 'Errors, last 24 hours', show: 'bars', empty: 'Quiet for 24 hours' }, [3, 0, 1, 9, 2, 0, 0, 4].map((value, n) => ({ at: Date.now() - (8 - n) * 3_600_000, value }))),
  tile('linear', 'Linear', { name: 'Your open issues', show: 'count', by: 'state' }, [{ state: 'Todo' }, { state: 'Todo' }, { state: 'In progress' }], true),
]

test('Home shows a tile for the widget of each connected extension: its answer, a line, a small drawing, and it opens Extensions', async ({ page }) => {
  const wrong: string[] = []
  await page.route('**/api/extension-tiles', (route) => route.fulfill({ json: { tiles: TILES } }))
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto(`${house.base}/#/front`)
  await page.getByLabel('Password').waitFor()
  page.on('pageerror', (e) => wrong.push(String(e)))
  page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) wrong.push(m.text()) })
  await page.getByLabel('Password').fill(DEMO_PASSWORD)
  await page.keyboard.press('Enter')
  const github = page.getByRole('link', { name: 'GitHub: 2 wait for you' })
  // its sign stands in the middle of its box, also when no page of Extensions was open before
  const off = await github.locator('.sgn').evaluate((e) => { const b = e.getBoundingClientRect(), p = e.querySelector('svg')!.getBoundingClientRect(); return [p.left + p.width / 2 - b.left - b.width / 2, p.top + p.height / 2 - b.top - b.height / 2] })
  expect(Math.max(...off.map(Math.abs))).toBeLessThan(1)
  await expect(github).toBeVisible()
  await expect(github).toContainText('fix: the clock shows summer time, feat: tides for two harbours')
  await expect(github).toHaveAttribute('href', '#/connections')
  const sentry = page.getByRole('link', { name: 'Sentry: 19 errors, last 24 hours' })
  await expect(sentry.getByRole('img', { name: 'Errors, last 24 hours, one bar each' })).toBeVisible()
  const linear = page.getByRole('link', { name: 'Linear: 3 open issues' })
  await expect(linear).toContainText('2 Todo, 1 In progress'); await expect(linear).toContainText('As it was')
  // the big sentence is text of 14 px or more, and no tile is wider than its column
  for (const t of [github, sentry, linear]) { const box = (await t.boundingBox())!; expect(box.width).toBeLessThanOrEqual(520); expect(await t.locator('.fr-b > span').first().evaluate((e) => parseFloat(getComputedStyle(e).fontSize))).toBeGreaterThanOrEqual(14) }
  await page.locator('.fr-g').screenshot({ path: '/tmp/extension-tiles.png' })
  expect(wrong).toEqual([])
})

test('a tile whose service gave nothing says why and what to do: sign in again leads to the connection, a slow one keeps what it had', async ({ page }) => {
  const wrong: string[] = []
  const tiles = [
    { ...tile('github', 'GitHub', { name: 'Wait for you', show: 'list' }, [{ title: 'fix: the clock shows summer time' }], true), why: 'ended' },
    { ...tile('notion', 'Notion', { name: 'Recent pages', show: 'list' }, [], true), why: 'slow' },
    { ...tile('vercel', 'Vercel', { name: 'Sites', show: 'list' }, [{ title: 'tide-clock' }], true), why: 'busy' },
  ]
  await page.route('**/api/extension-tiles', (route) => route.fulfill({ json: { tiles } }))
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto(`${house.base}/#/front`)
  await page.getByLabel('Password').waitFor()
  page.on('pageerror', (e) => wrong.push(String(e)))
  await page.getByLabel('Password').fill(DEMO_PASSWORD)
  await page.keyboard.press('Enter')
  const github = page.getByRole('link', { name: 'GitHub: Sign in to GitHub again' })
  await expect(github).toContainText('Its sign-in has ended. Open it to sign in'); await expect(github).toContainText('Needs you')
  await expect(github).toHaveAttribute('href', '#/connections/c-github')
  await expect(page.getByRole('link', { name: 'Notion: Notion is slow to answer' })).toContainText('What it says shows here as soon as it comes')
  const vercel = page.getByRole('link', { name: 'Vercel: 1 site' })
  await expect(vercel).toContainText('As it was'); await expect(vercel).toHaveAttribute('href', '#/connections')
  await page.locator('.fr-g').screenshot({ path: '/tmp/pics/tiles-why.png' })
  // on a phone the same tiles fit: nothing sticks out sideways, the words can be read, and a tile is large enough to press
  await page.setViewportSize({ width: 390, height: 844 }); await page.reload()
  await expect(page.getByRole('link', { name: 'GitHub: Sign in to GitHub again' })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth)).toBe(false)
  for (const name of ['GitHub: Sign in to GitHub again', 'Notion: Notion is slow to answer', 'Vercel: 1 site']) { const b = await page.getByRole('link', { name }).boundingBox(); expect(b!.height, name).toBeGreaterThanOrEqual(44); expect(b!.x + b!.width, name).toBeLessThanOrEqual(390) }
  await page.screenshot({ path: '/tmp/pics/tiles-why-phone.png', fullPage: true })
  expect(wrong).toEqual([])
})

test('a tile says how many of its things are new since you last looked at Home; after you went elsewhere it no longer does', async ({ page }) => {
  const wrong: string[] = []
  const pr = (n: number, title: string) => ({ title, link: `https://github.com/gvart/tide-clock/pull/${n}` })
  let items = [pr(1, 'fix: the clock shows summer time')]
  await page.route('**/api/extension-tiles', (route) => route.fulfill({ json: { tiles: [tile('github', 'GitHub', { name: 'Wait for you', show: 'list' }, items)] } }))
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto(`${house.base}/#/front`)
  await page.getByLabel('Password').waitFor()
  page.on('pageerror', (e) => wrong.push(String(e)))
  await page.getByLabel('Password').fill(DEMO_PASSWORD)
  await page.keyboard.press('Enter')
  // the first look: nothing is called new
  const first = page.getByRole('link', { name: /^GitHub: 1 / })
  await expect(first).toBeVisible(); await expect(first).not.toContainText('new')
  // two more came while the person was away
  items = [pr(3, 'feat: moon phases'), pr(2, 'feat: tides for two harbours'), ...items]
  await page.reload()
  const fresh = page.getByRole('link', { name: /^GitHub: 3 .*, 2 new$/ })
  await expect(fresh.locator('.k-chip.on')).toHaveText('2 new')
  if (process.env.PICS) await fresh.screenshot({ path: `${process.env.PICS}/tile-new.png` })
  // looked at, gone elsewhere, back: they are no longer new
  await page.goto(`${house.base}/#/connections`); await page.goto(`${house.base}/#/front`)
  const seen = page.getByRole('link', { name: /^GitHub: 3 / })
  await expect(seen).toBeVisible(); await expect(seen.locator('.k-chip.on')).toHaveCount(0)
  expect(wrong).toEqual([])
})
