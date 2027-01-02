import { expect, test } from '@playwright/test'
import { demo, DEMO_PASSWORD, type Demo } from './fixtures/demo.ts'

let house: Demo
test.beforeAll(async () => { house = await demo() })
test.afterAll(async () => { await house.close() })

for (const width of [1440, 960, 390, 320]) test(`the lab leads to its eight parts, ${width} px wide`, async ({ page }) => {
  await page.setViewportSize({ width, height: 844 })
  await page.goto(`${house.base}/#/lab`)
  await page.getByLabel('Password').fill(DEMO_PASSWORD)
  await page.keyboard.press('Enter')
  await page.locator('#page h1').waitFor()
  await page.evaluate(async () => {
    const at = (p: string) => import(`/${p}` as string)
    const [{ labPage, glass }, { draw, html }, { house }] = await Promise.all([at('pages/lab-parts.js'), at('lib/view.js'), at('lib/house.js')])
    const css = document.createElement('link'); css.rel = 'stylesheet'; css.href = 'pages/lab-parts.css'
    await new Promise((r) => { css.onload = r; document.head.append(css) })
    house.labWaits = 2
    const el = document.createElement('div'); el.className = 'body'; document.getElementById('page')!.replaceChildren(el)
    draw(el, labPage({ state: {}, el }, 'family', [html`<h2>Who comes from whom</h2>`, glass(html`<p>Glass</p>`, { height: 300, label: 'The family' })], html`<h2>Beside it</h2>`))
  })
  await expect(page.locator('#page h1')).toHaveText('Lab: Family')
  const nav = page.getByRole('navigation', { name: 'The lab' })
  await expect(nav.getByRole('link')).toHaveCount(8)
  await expect(nav.locator('[aria-current=page]')).toContainText('Family')
  // one row, and the open part is in sight also where the row is wider than the window
  await expect(nav.locator('[aria-current=page]')).toBeInViewport({ ratio: 0.95 })
  expect((await nav.boundingBox())!.height).toBeLessThan(70)
  await expect(nav.getByRole('link', { name: /^Train/ })).toContainText('2 to decide')
  await expect(page.getByRole('group', { name: 'The family' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Beside it' })).toBeVisible()
  expect(await page.evaluate(() => [document.documentElement, document.querySelector('#page > .body')!].some((e) => e.scrollWidth > e.clientWidth))).toBe(false)
  for (const b of await nav.getByRole('link').all()) expect((await b.boundingBox())!.height).toBeGreaterThanOrEqual(width < 960 ? 44 : 34)
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/parts-${width}.png` })
})
