import { expect, test } from '@playwright/test'
import { told, type Told } from './fixtures/story.ts'
import { enter, fits } from './fixtures/story-page.ts'

let s: Told
test.beforeAll(async () => { s = await told({ canvas: false, projects: 0 }) })
test.afterAll(async () => { await s.house.close() })

test('what stands out is said plainly, can be called fine, and that can be taken back', async ({ page }) => {
  const wrong = await enter(page, s.house.base, '#/c/1/said')
  await expect(page.getByRole('heading', { name: '2 things stand out' })).toBeVisible()
  const door = page.getByRole('article').filter({ hasText: 'others on the network could reach' })
  await expect(door).toContainText('It began while it was asleep.')
  await expect(door).toContainText('Whoever is on your home network, unless a firewall is in between. Whether somebody did isn’t written down.')
  await expect(door).toContainText('It closed again after 2 h 5 min.')
  await expect(door).toContainText('Nothing about it, in its words to you, its notes or its memories.')
  // nothing of what only the machine's keeper needs
  await expect(page.locator('#page')).not.toContainText('session-4.scope')
  await door.getByRole('button', { name: 'It was fine' }).click()
  await expect(page.getByRole('heading', { name: 'One thing stands out' })).toBeVisible()
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(page.getByRole('heading', { name: '2 things stand out' })).toBeVisible()
  for (let i = 2; i > 0; i--) { await page.getByRole('button', { name: 'It was fine' }).first().click(); await expect(page.getByRole('article')).toHaveCount(i - 1) }
  await expect(page.getByRole('heading', { name: 'Nothing unusual' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'All of it was ordinary' })).toBeVisible()
  await page.getByRole('button', { name: /^Forget: .*share\.py/ }).click()
  await expect(page.getByRole('heading', { name: 'One thing stands out' })).toBeVisible()
  await page.getByRole('button', { name: /^Forget: / }).click()
  await expect(page.getByRole('heading', { name: '2 things stand out' })).toBeVisible()
  expect(wrong).toEqual([])
})

test('the ordinary things are counted and open; asking why opens the chat', async ({ page }) => {
  await enter(page, s.house.base, '#/c/1/said')
  const more = page.getByRole('button', { name: /ordinary things it didn’t mention/ })
  await more.press('Enter')
  await expect(more).toHaveAttribute('aria-expanded', 'true')
  await expect(page.getByText('Installed programs')).toBeVisible()
  await page.getByRole('button', { name: 'Ask Alba why' }).first().click()
  await expect(page.getByLabel('Your words')).toBeFocused()
})

test('it fits every window', async ({ page }) => {
  await enter(page, s.house.base, '#/c/1/said')
  await page.getByRole('article').first().waitFor()
  await fits(page)
})
