import { expect, test } from '@playwright/test'
import { demo, type Demo } from './fixtures/demo.ts'
import { enter, fits, unreadable } from './fixtures/new-house.ts'

let house: Demo
test.beforeAll(async () => { house = await demo() })
test.afterAll(async () => { await house.close() })
const phone = { width: 390, height: 844 }

test('the house has what its size needs, and each row leads somewhere', async ({ page }) => {
  const wrong = await enter(page, house.base, '#/house', { ...phone, size: 'team' })
  const rows = page.getByRole('navigation', { name: 'More' }).getByRole('link')
  const names = () => rows.locator('b').allInnerTexts()
  await expect(page.getByText(/^Three agents on this computer\./)).toBeVisible()
  await expect.poll(names).toEqual(['Whiteboards', 'Lab', 'Train', 'Roles', 'Boards', 'Alba’s day', 'Models', 'Connections', 'Environments', 'Size', 'This app', 'Safety and privacy', 'Costs'])
  await page.evaluate(() => import('/lib/look.js' as string).then((m) => m.setSize('lab')))
  await expect.poll(async () => (await names()).slice(0, 4)).toEqual(['Whiteboards', 'Lab', 'Train', 'Roles'])
  await page.evaluate(() => import('/lib/look.js' as string).then((m) => m.setSize('one')))
  await expect.poll(async () => (await names()).slice(0, 4)).toEqual(['Whiteboards', 'Lab', 'Train', 'Alba’s day'])
  await rows.filter({ hasText: 'Environments' }).click()
  await expect(page).toHaveURL(/#\/computers$/)
  expect(wrong).toEqual([])
})
for (const theme of ['dark', 'light']) test(`it can be read and pressed, ${theme}`, async ({ page }) => {
  await enter(page, house.base, '#/house', { ...phone, theme })
  expect(await unreadable(page)).toEqual([])
  await fits(page)
})
