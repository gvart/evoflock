import { expect, test, type Page } from '@playwright/test'
import { demo, DEMO_PASSWORD, type Demo } from './fixtures/demo.ts'

// What could not be read is said as that. It is never told as "nothing", "none" or "all of it", least of all where somebody looks whether they are safe.
let house: Demo
test.beforeAll(async () => { house = await demo() })
test.afterAll(async () => { await house.close() })

const at = (page: Page) => page.locator('#page > .body:not([inert])')
async function enter(page: Page, hash: string, fail: RegExp) {
  await page.route((u) => fail.test(u.pathname), (r) => r.fulfill({ status: 500, json: { ok: false, error: 'it failed; the log has the details' } }))
  await page.goto(`${house.base}/${hash}`)
  await page.getByLabel('Password').fill(DEMO_PASSWORD)
  await page.keyboard.press('Enter')
  await page.locator('#page h1').waitFor()
}

test('costs and safety promises nothing about accounts and words that it could not read', async ({ page }) => {
  await enter(page, '#/safety', /^\/api\/(connections|models|telegram)$/)
  await expect(at(page)).toContainText('Their accounts can’t be read now')
  await expect(at(page)).toContainText('What goes out can’t be read now')
  await expect(at(page)).not.toContainText('No accounts in their hands')
  await expect(at(page)).not.toContainText('All stays on your computers')
  await page.unrouteAll(); await page.reload()
  await expect(at(page)).toContainText('No accounts in their hands')
  await expect(at(page)).toContainText('All stays on your computers')
})

test('Home says that nothing waits only when it was told so', async ({ page }) => {
  await enter(page, '#/front', /^\/api\/needs$/)
  await expect(at(page)).toContainText('What waits for you can’t be read now. 3 agents')
  await expect(at(page)).not.toContainText('Nothing waits for you')
  await page.evaluate(() => { location.hash = '#/work' })
  await expect(at(page).getByRole('status').filter({ hasText: 'The things that wait for you can’t be shown just now.' })).toBeVisible()
  await page.evaluate(() => { location.hash = '#/safety' })
  await at(page).getByRole('button', { name: 'computer itself' }).click()
  await expect(at(page)).toContainText('What waits for your yes can’t be read now')
})

test('an agent whose state could not be read has no rest of a plan, no empty day and no sleep before its first wake', async ({ page }) => {
  await enter(page, '#/c/1/limits', /^\/api\/c\/1\/(now|steady)$/)
  await expect(at(page)).toContainText('How much it has used can’t be read now.')
  await expect(at(page)).not.toContainText('100%')
  await page.evaluate(() => { location.hash = '#/c/1/own' })
  await expect(at(page)).toContainText('What of it is fixed can’t be read now.')
  await page.evaluate(() => { location.hash = '#/c/1' })
  await expect(at(page)).toContainText('Not known right now')
  await expect(at(page)).not.toContainText('Nothing right now')
  await page.unrouteAll(); await page.reload()
  await expect(at(page).getByRole('heading', { name: 'Draw a tide clock' })).toBeVisible()
  await page.evaluate(() => { location.hash = '#/c/1/limits' })
  await expect(at(page)).toContainText('Alba has used 0% of the plan')
})
