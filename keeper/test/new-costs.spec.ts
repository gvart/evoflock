// The costs of the last days and weeks. The amounts are made up: the demo house has no model with a price.
import { expect, test, type Page } from '@playwright/test'
import { demo, DEMO_PASSWORD, type Demo } from './fixtures/demo.ts'
import { sideways, small, weak } from './fixtures/look-checks.ts'

let house: Demo
test.beforeEach(async () => { house = await demo({ size: 3 }) })
test.afterEach(async () => { await house.close() })

const DAY = 86_400_000
/** What the house would say of so many days, today last. */
function spent(n: number, o: { nothing?: boolean } = {}) {
  const midnight = new Date().setHours(0, 0, 0, 0), wave = (k: number) => Array.from({ length: n }, (_, i) => (o.nothing ? 0 : Math.round((1 + Math.sin(i * 1.7 + k)) * 40) / 100))
  const of = (days: number[]) => ({ usd: days.reduce((a, b) => a + b, 0), days }), a = wave(0), b = wave(1), old = wave(2).map((x, i) => (i === 0 ? x : 0)), lab = wave(3), tests = a.map((_, i) => (i === n - 1 && !o.nothing ? 0.004 : 0))
  const all = a.map((x, i) => x + b[i]! + old[i]! + lab[i]! + tests[i]!)
  return {
    since: midnight - 5 * DAY + 3_600_000,
    days: all.map((usd, i) => ({ start: midnight - (n - 1 - i) * DAY, end: midnight - (n - 2 - i) * DAY, usd })),
    creatures: o.nothing ? [] : [{ creature: 2, life: 1, name: 'Moss', alive: true, ...of(a) }, { creature: 1, life: 1, name: 'Alba', alive: true, ...of(b) }, { creature: 3, life: 1, name: 'Wilhelmina of the long name', alive: false, ...of(old) }],
    models: o.nothing ? [] : [{ id: 'deep', name: 'GLM 5.2', ...of(all.map((x, i) => x - old[i]!)) }, { id: 'gone', name: null, ...of(old) }],
    lab: of(lab), tests: of(tests),
  }
}
async function enter(page: Page, o: { width?: number; theme?: string; nothing?: boolean; real?: boolean } = {}): Promise<string[]> {
  const wrong: string[] = []
  await page.setViewportSize({ width: o.width ?? 1440, height: 900 })
  await page.addInitScript((t) => localStorage.setItem('theme', t), o.theme ?? 'dark')
  if (!o.real) {
    await page.route('**/api/costs/days?*', (r) => r.fulfill({ json: spent(Number(new URL(r.request().url()).searchParams.get('days')), o) }))
    await page.route('**/api/jobs/costs?*', (r) => r.fulfill({ json: { jobs: o.nothing ? [] : Array.from({ length: 7 }, (_, i) => ({ id: i + 1, text: `Read what is new about Kotlin, part ${i + 1}, and write down what matters to a team that builds things for the web`, usd: 0.7 - i / 10, runs: i ? 1 : 4, repeats: !i })) } }))
    await page.route('**/api/team-projects/costs?*', (r) => r.fulfill({ json: { projects: o.nothing ? [] : [{ id: 5, name: 'A small game', usd: 1.2 }] } }))
  }
  await page.goto(`${house.base}/#/costs`)
  await page.getByLabel('Password').fill(DEMO_PASSWORD)
  page.on('pageerror', (e) => wrong.push(String(e)))
  await page.keyboard.press('Enter')
  await page.locator('#page h1').waitFor()
  return wrong
}
const bars = (page: Page) => page.locator('#page .coc')
const height = (page: Page, i: number) => bars(page).nth(i).locator('i').evaluate((e) => e.getBoundingClientRect().height)

test('seven days, four weeks and eight weeks, and the numbers beside them', async ({ page }) => {
  const wrong = await enter(page), at = page.locator('#page'), sum = (n: number) => `$${spent(n).days.reduce((a, d) => a + d.usd, 0).toFixed(2)}`
  await expect(bars(page)).toHaveCount(7)
  await expect(at.locator('.cos')).toHaveText(sum(7))
  await expect(at).toContainText('Counted since')
  const usd = spent(7).days.map((d) => d.usd), top = usd.indexOf(Math.max(...usd)), low = usd.indexOf(Math.min(...usd))
  expect(await height(page, low) / await height(page, top)).toBeCloseTo(usd[low]! / usd[top]!, 1)
  await at.getByText('Show the numbers').click()
  await expect(at.locator('tbody tr')).toHaveCount(7)
  await expect(at.locator('tbody tr').first()).toContainText(`Today$${usd[6]!.toFixed(2)}`)
  await at.getByRole('button', { name: '4 weeks' }).click()
  await expect(bars(page)).toHaveCount(28)
  await expect(at.locator('.cos')).toHaveText(sum(28))
  await at.getByRole('button', { name: '8 weeks' }).click()
  await expect(bars(page)).toHaveCount(8)
  await expect(at.locator('.cos')).toHaveText(sum(56))
  await expect(at.locator('figcaption')).toContainText('by week')
  expect(wrong).toEqual([])
})

test('one of them alone, and back to everything', async ({ page }) => {
  const wrong = await enter(page), at = page.locator('#page'), moss = at.getByRole('button', { name: /^Moss/ })
  await expect(at.getByRole('button', { name: /A model you removed/ })).toBeVisible()
  await expect(at.getByRole('button', { name: /of the long name, ended/ })).toBeVisible()
  await expect(at.getByRole('button', { name: /^Testing models/ })).toContainText('under $0.01')
  await moss.click()
  await expect(moss).toHaveAttribute('aria-pressed', 'true')
  await expect(at.locator('.cos')).toHaveText(`$${spent(7).creatures[0]!.usd.toFixed(2)}`)
  await at.getByRole('button', { name: 'Show everything' }).click()
  await expect(moss).toHaveAttribute('aria-pressed', 'false')
  expect(wrong).toEqual([])
})

test('jobs and projects, the dearest first, lead to their pages', async ({ page }) => {
  const wrong = await enter(page), list = page.locator('#page .coj')
  await expect(list.getByRole('link')).toHaveCount(6)
  await expect(list.getByRole('link').first()).toContainText('A small game')
  await list.getByRole('button', { name: 'See all 8' }).click()
  await expect(list.getByRole('link')).toHaveCount(8)
  await expect(list.getByRole('link').nth(1)).toContainText('Done 4 times')
  await expect(list.getByRole('link').first()).toHaveAttribute('href', /projects\/5$/)
  expect(wrong).toEqual([])
})

test('nothing was spent, and the costs can’t be read', async ({ page, browser }) => {
  const wrong = await enter(page, { nothing: true })
  await expect(page.locator('#page')).toContainText('Nothing was spent in this time')
  await expect(page.locator('#page .cos')).toHaveCount(0)
  // the demo house keeps no count
  const other = await (await browser.newContext()).newPage()
  await enter(other, { real: true })
  await expect(other.locator('#page')).toContainText('The costs can’t be read now')
  await other.context().close()
  expect(wrong).toEqual([])
})

for (const [width, theme] of [[1440, 'dark'], [1000, 'light'], [390, 'dark'], [320, 'light']] as const) test(`${width} px, ${theme}: nothing sideways, everything can be read and pressed`, async ({ page }) => {
  const wrong = await enter(page, { width, theme }), at = page.locator('#page')
  for (const span of ['7 days', '4 weeks', '8 weeks']) {
    await at.getByRole('button', { name: span }).click()
    await expect(bars(page)).toHaveCount(span === '7 days' ? 7 : span === '4 weeks' ? 28 : 8)
    if (span === '8 weeks') { await at.getByText('Show the numbers').click(); await at.getByRole('button', { name: /^Moss/ }).click() }
    await page.waitForTimeout(400)
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${width}-${span[0]}.png`, fullPage: true })
    expect(await sideways(page), span).toBe(false)
    expect(await weak(page), span).toEqual([])
    if (width < 960) expect(await small(page), span).toEqual([])
  }
  // the names under the bars do not touch each other
  const names = await at.locator('.cox b').evaluateAll((l) => l.map((e) => { const r = e.getBoundingClientRect(); return [r.left, r.right] as const }))
  for (let i = 1; i < names.length; i++) expect(names[i]![0]).toBeGreaterThan(names[i - 1]![1])
  expect(wrong).toEqual([])
})
