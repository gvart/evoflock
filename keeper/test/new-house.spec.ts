import { expect, test } from '@playwright/test'
import { demo, type Demo } from './fixtures/demo.ts'
import { enter, fits, unreadable } from './fixtures/new-house.ts'

let house: Demo
test.beforeAll(async () => { house = await demo() })
test.afterAll(async () => { await house.close() })
const phone = { width: 390, height: 844 }

test('the house has what its size needs, and each row leads somewhere', async ({ page }) => {
  const wrong = await enter(page, house.base, '#/house', { ...phone, size: 'team' })
  const names = (list: string) => page.getByRole('navigation', { name: list }).getByRole('link').locator('b').allInnerTexts()
  await expect(page.getByText(/^Three agents on this computer\./)).toBeVisible()
  await expect.poll(() => names('More')).toEqual(['Lab', 'How it works'])
  // the same six in every size of the app
  for (const size of ['team', 'lab', 'one']) {
    await page.evaluate((s) => import('/lib/look.js' as string).then((m) => m.setSize(s)), size)
    await expect.poll(() => names('Settings')).toEqual(['Models', 'Extensions', 'Access', 'Environments', 'Costs and safety', 'This app', 'Experimental'])
  }
  await page.getByRole('navigation', { name: 'Settings' }).getByRole('link', { name: 'Environments' }).click()
  await expect(page).toHaveURL(/#\/computers$/)
  // from there to what stands behind it, and back
  await page.getByRole('link', { name: 'Open: Backup' }).click()
  await expect(page.getByRole('heading', { name: 'Backup', level: 1 })).toBeVisible()
  await page.locator('#page').getByRole('link', { name: 'Environments' }).click()
  await page.locator('#page').getByRole('link', { name: 'More' }).click()
  await expect(page).toHaveURL(/#\/house$/)
  // the test house has nowhere to save a backup to, and says so with a 404
  expect(wrong.filter((w) => !/404/.test(w))).toEqual([])
})
for (const theme of ['dark', 'light']) test(`it can be read and pressed, ${theme}`, async ({ page }) => {
  await enter(page, house.base, '#/house', { ...phone, theme })
  expect(await unreadable(page)).toEqual([])
  await fits(page)
})
