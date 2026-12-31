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
