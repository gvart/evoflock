import { expect, test, type Page } from '@playwright/test'
import { demo, DEMO_PASSWORD, type Demo } from './fixtures/demo.ts'

let house: Demo
test.beforeAll(async () => { house = await demo() })
test.afterAll(async () => { await house.close() })

async function enter(page: Page, hash = '#/', width = 1440): Promise<string[]> {
  const wrong: string[] = []
  await page.setViewportSize({ width, height: 900 })
  await page.goto(`${house.base}/${hash}`)
  await page.getByLabel('Password').waitFor()
  page.on('pageerror', (e) => wrong.push(String(e)))
  page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) wrong.push(m.text()) })
  await page.getByLabel('Password').fill(DEMO_PASSWORD)
  await page.keyboard.press('Enter')
  await page.locator('#page h1').waitFor()
  return wrong
}
const sideways = (page: Page) => page.evaluate(() => [document.documentElement, document.querySelector('#page > .body')!].some((e) => e.scrollWidth > e.clientWidth))

test('the app opens on Home, with a tile for whoever lives here that opens its page', async ({ page }) => {
  const wrong = await enter(page)
  await expect(page).toHaveURL(/#\/front$/)
  await expect(page.locator('#page h1')).toHaveText('Home')
  await expect(page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Home' })).toHaveAttribute('aria-current', 'page')
  const tiles = page.getByRole('list', { name: 'Your home now' }).getByRole('link')
  expect(await tiles.count()).toBeGreaterThan(0)
  expect(await sideways(page)).toBe(false)
  await tiles.first().click()
  await expect(page).not.toHaveURL(/#\/front$/)
  expect(wrong).toEqual([])
})

test('Home fits a phone, one tile under the other', async ({ page }) => {
  const wrong = await enter(page, '#/front', 390)
  await expect(page.locator('#page h1')).toHaveText('Home')
  expect(await sideways(page)).toBe(false)
  const small = await page.evaluate(() => [...document.querySelectorAll('#pg a, #pg button')].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && !e.classList.contains('skip') && (r.height < 43.5 || r.width < 43.5) }).map((e) => e.textContent))
  expect(small).toEqual([])
  expect(wrong).toEqual([])
})

test('with a team, Home says who got better against the score before, and what practice is planned', async ({ page }) => {
  const DAY = 86_400_000, at = Date.now(), mark = (right: number, days: number) => ({ right, of: 10, at: at - days * DAY })
  await page.route('**/api/trials', (r) => r.fulfill({ json: { ok: true, runs: [{ id: 'dddddddddddd', kind: 'train', state: 'planned', when: at + 2 * DAY, test: 'Admits a gap', title: 'Moss: Admits a gap', creature: 2 }] } }))
  await page.route('**/api/trials/progress', (r) => r.fulfill({ json: { ok: true, progress: [{ creature: 1, tests: [{ test: 'source-1', name: 'Names its source', now: mark(8, 0), before: mark(5, 8), change: { by: 30, give: 20, word: 'better' } }] }] } }))
  const wrong = await enter(page)
  const better = page.getByRole('link', { name: 'Alba got better at Names its source' })
  await expect(better).toContainText('8 of 10')
  await expect(better).toContainText(/3 more than on /)
  await expect(page.getByRole('link', { name: /^Moss practises Admits a gap/ })).toHaveAttribute('href', /#\/train\/dddddddddddd$/)
  expect(wrong).toEqual([])
})
