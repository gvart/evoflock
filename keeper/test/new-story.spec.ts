import { expect, test } from '@playwright/test'
import { told, type Told } from './fixtures/story.ts'
import { enter, fits, go } from './fixtures/story-page.ts'

let s: Told
test.beforeAll(async () => { s = await told({ canvas: false }) })
test.afterAll(async () => { await s.house.close() })
const birds = '#/c/1/story/home%2Fbirds'

test('its projects: the one it works on first, found by a word, by a number, and opened', async ({ page }) => {
  const wrong = await enter(page, s.house.base, '#/c/1/story')
  await expect(page.getByRole('heading', { name: 'Alba’s story' })).toBeVisible()
  const detail = page.getByRole('region', { name: 'Dusk bird log' })
  await expect(detail.getByText('“A fourth sparrow came”')).toBeVisible()
  await expect(page.getByRole('button', { name: /Working on it now.*Dusk bird log/ })).toHaveAttribute('aria-pressed', 'true')
  await page.getByLabel('Search its projects').fill('bread')
  await expect(page.locator('.spj')).toHaveCount(1)
  await expect(page.getByRole('region', { name: 'How bread works' })).toBeVisible()
  await expect(page.getByLabel('Search its projects')).toBeFocused()
  await page.getByLabel('Search its projects').fill('nothing like it')
  await expect(page.getByText('Nothing by that name. Try one word of it.')).toBeVisible()
  await page.getByLabel('Search its projects').fill('')
  await page.getByRole('button', { name: /dropped/ }).press('Enter')
  await expect(page.getByText('None of its projects.')).toBeVisible()
  await page.getByRole('button', { name: /dropped/ }).press('Enter')
  await page.getByRole('button', { name: /^A letter to the moon/ }).click()
  await page.getByRole('region', { name: 'A letter to the moon' }).getByRole('link', { name: /Open it/ }).click()
  await expect(page).toHaveURL(/#\/c\/1\/files\/home%2Fthing-1$/)
  await expect(page.getByRole('heading', { name: 'A letter to the moon' }).first()).toBeVisible()
  expect(wrong).toEqual([])
})

test('on a phone a project is a page of its own, and back leads to the list', async ({ page }) => {
  await enter(page, s.house.base, '#/c/1/story', { width: 390, height: 844 })
  await page.getByRole('link', { name: /Map of the garden/ }).click()
  await expect(page.getByRole('heading', { name: 'Map of the garden' })).toBeFocused()
  await expect(page.locator('.spj')).toHaveCount(0)
  await page.getByRole('link', { name: 'All projects' }).click()
  await expect(page.getByRole('link', { name: /Map of the garden/ })).toBeVisible()
})

test('one that has made nothing says so', async ({ page }) => {
  await enter(page, s.house.base, '#/c/2/story')
  await expect(page.getByRole('heading', { name: 'Nothing of its own yet' })).toBeVisible()
  await page.getByRole('link', { name: 'See its days' }).click()
  await expect(page).toHaveURL(/#\/c\/2\/wake$/)
})

test('it fits every window', async ({ page }) => {
  await enter(page, s.house.base, '#/c/1/story')
  await page.locator('.spj').first().waitFor()
  await fits(page)
  await go(page, birds)
  await page.setViewportSize({ width: 390, height: 800 })
  await expect(page.getByRole('link', { name: 'All projects' })).toBeVisible()
  await fits(page)
})
