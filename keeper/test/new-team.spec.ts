import { expect, test } from '@playwright/test'
import { demo, type Demo } from './fixtures/demo.ts'
import { api, enter, open, sound } from './fixtures/team-pages.ts'

let house: Demo
test.beforeAll(async () => { house = await demo() })
test.afterAll(async () => { await house.close() })

test('everybody is there with what they work on, and breeding two is one press away', async ({ page }) => {
  const wrong = await enter(house, page, '#/team')
  await expect(page.getByRole('article')).toHaveCount(3)
  await expect(page.getByRole('article').filter({ hasText: 'Moss' })).toContainText('Sort the garden notes')
  await expect(page.getByText('One of them needs you.')).toBeVisible()
  await expect(page.getByRole('link', { name: 'Give Pip a job' })).toHaveAttribute('href', '#/jobs/new/3')
  await expect(page.getByRole('link', { name: 'Breed two' })).toHaveAttribute('href', '#/mix')
  await expect(page.getByRole('link', { name: 'Wake a new creature' })).toHaveAttribute('href', '#/birth')
  // who wrote is answered in the chat
  await page.getByRole('button', { name: 'May I ask you something later?' }).click()
  await expect(page.getByLabel('Your words')).toBeFocused()
  expect(wrong).toEqual([])
})

test('the days of all stand together, and one hour is given to everyone', async ({ page }) => {
  const wrong = await enter(house, page, '#/team')
  await page.getByRole('link', { name: 'Day', exact: true }).click()
  await expect(page.locator('.dcl')).toHaveCount(72)
  await page.getByRole('button', { name: 'Alba, 02:00, Sleep' }).click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'This hour for everyone' }).click()
  await expect(page.getByText('Everyone: 02:00 is sleep now.')).toBeVisible()
  const kinds = (id: number) => api(page, `/c/${id}/settings`).then((r) => r.settings.schedule.map((p: any) => p.kind ?? '-'))
  await expect.poll(() => kinds(3)).toEqual(['sleep', '-'])
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect.poll(() => kinds(3)).toEqual(['-'])
  await page.getByLabel('On call, Pip').check()
  await expect(page.locator('.dcl')).toHaveCount(48)
  await page.getByLabel('On call, Pip').uncheck()
  await expect(page.locator('.dcl')).toHaveCount(72)
  await expect(page.getByRole('link', { name: 'Give one day to many' })).toHaveAttribute('href', '#/daymany')
  expect(wrong).toEqual([])
})

test('when it can’t be loaded the page says so', async ({ page }) => {
  await enter(house, page, '#/c/1')
  await page.route('**/api/c/*/settings', (r) => r.abort())
  await page.evaluate(() => { location.hash = '#/team/day' })
  await expect(page.getByRole('heading', { name: 'No days to plan' })).toBeVisible()
})

test('all and the days fit every window, and can be read', async ({ page }) => {
  await enter(house, page, '#/team')
  await sound(page)
  await open(page, '#/team/day')
  await sound(page)
})
