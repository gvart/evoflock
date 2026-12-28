import { expect, test } from '@playwright/test'
import { told, type Told } from './fixtures/story.ts'
import { enter, fits, go } from './fixtures/story-page.ts'

let s: Told
test.beforeAll(async () => { s = await told({ canvas: false, projects: 0 }) })
test.afterAll(async () => { await s.house.close() })

test('two weeks of days, also those that the first answer does not hold, and one wake told in steps', async ({ page }) => {
  const wrong = await enter(page, s.house.base, `#/c/1/wake/${s.wake}`)
  const bars = page.getByRole('group', { name: 'Days' }).getByRole('button')
  await expect(bars).toHaveCount(14)
  await expect(page.locator('.wdb i.no')).toHaveCount(0)
  const wake = page.getByRole('region', { name: 'The wake that is open' })
  await expect(wake.getByRole('heading', { name: 'A fourth sparrow came' })).toBeVisible()
  await expect(wake.locator('.wst .k')).toHaveText(['Thought', 'Did', 'Thought', 'Decided', 'Made', 'Said'])
  await expect(wake.getByText('A new goal: Find out what the pale one is')).toBeVisible()
  await wake.getByRole('button', { name: 'Show them' }).click()
  await expect(wake.getByText('python3 count.py --day today')).toBeVisible()
  await wake.getByRole('button', { name: 'Read all' }).click()
  await expect(wake.getByRole('button', { name: 'Show less' })).toBeFocused()
  // another day, by keyboard: its last wake opens; then another wake, and Back leaves the page
  await bars.nth(3).focus()
  await page.keyboard.press('Enter')
  await expect(bars.nth(3)).toHaveAttribute('aria-pressed', 'true')
  await expect(page).toHaveURL(/#\/c\/1\/wake$/)
  await expect(page.locator('.wwk[aria-pressed=true]')).toHaveCount(1)
  await page.locator('.wwk').last().click()
  await expect(page).toHaveURL(/wake\/\d+$/)
  await expect(page.locator('.wwk').last()).toHaveAttribute('aria-pressed', 'true')
  await wake.getByRole('link', { name: 'Every step' }).click()
  await expect(page.getByRole('heading', { name: /^Every step of the/ })).toBeVisible()
  await page.goBack()
  await expect(page.locator('.wwk').first()).toBeVisible()
  expect(wrong).toEqual([])
})

test('earlier days can be reached, and a long sleep is told in plain words', async ({ page }) => {
  await enter(page, s.house.base, `#/c/1/wake/${s.sleep}`)
  const wake = page.getByRole('region', { name: 'The wake that is open' })
  await expect(wake.getByText('Joined 4 groups of memories that said the same')).toBeVisible()
  await expect(wake.getByText('Found 1 thing that can’t both be true')).toBeVisible()
  await expect(wake.getByText('Wrote anew who it is')).toBeVisible()
  await page.setViewportSize({ width: 1100, height: 800 })
  await go(page, '#/c/1/wake')
  await expect(page.getByRole('group', { name: 'Days' }).getByRole('button')).toHaveCount(7)
  await page.getByRole('button', { name: 'Earlier days' }).click()
  await expect(page.locator('.wdb i.no')).toHaveCount(0)
  await expect(page.locator('.wwk').first()).toBeVisible()
  await page.getByRole('button', { name: 'Later days' }).click()
  await expect(page.getByRole('button', { name: 'Later days' })).toBeDisabled()
  await go(page, '#/c/1/wake/99999')
  await expect(page.getByText('That wake isn’t known here')).toBeVisible()
})

test('every step, as the app wrote it down, with what it was told, and a file of it', async ({ page }) => {
  const wrong = await enter(page, s.house.base, `#/c/1/wake/${s.wake}/steps`)
  await expect(page.getByText('Written down by the app, not by Alba.')).toBeVisible()
  await expect(page.locator('.wnr b').first()).toHaveText('under 1%')
  await expect(page.locator('.wls > li').first()).toContainText('python3 count.py --day today')
  await page.getByRole('button', { name: 'What it was told and what it answered' }).click()
  await expect(page.getByText('It is afternoon. You are awake.')).toBeVisible()
  const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('link', { name: 'Save as a file' }).click()])
  expect(file.suggestedFilename()).toMatch(/\.txt$/)
  await fits(page)
  expect(wrong).toEqual([])
})

test('it fits every window', async ({ page }) => {
  await enter(page, s.house.base, `#/c/1/wake/${s.wake}`)
  await page.getByText('Its note to itself').waitFor()
  await fits(page)
})

test('the screen of the last wake is shown with it, where there is one', async ({ page }) => {
  let ended = 0, id = 0
  await page.route('**/api/c/1/now', async (r) => { const response = await r.fetch(); await (response.ok() ? r.fulfill({ response, json: { ...await response.json(), shot: { at: ended + 4000 } } }) : r.fulfill({ response })) })
  await page.route('**/api/c/1/week', async (r) => { const response = await r.fetch(); if (response.ok()) { const last = (await response.json()).wakes.filter((w: { endedAt: number | null }) => w.endedAt).sort((a: { endedAt: number }, b: { endedAt: number }) => b.endedAt - a.endedAt)[0]; ended = last.endedAt; id = last.id } await r.fulfill({ response }) })
  await page.route('**/shot/latest?**', (r) => r.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="9"/>' }))
  await enter(page, s.house.base, '#/c/1/wake')
  await expect.poll(() => id).toBeGreaterThan(0)
  await go(page, `#/c/1/wake/${id}`)
  await expect(page.getByRole('img', { name: /^The screen of Alba at/ })).toBeVisible({ timeout: 15_000 })
})
