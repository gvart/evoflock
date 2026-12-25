import { expect, test } from '@playwright/test'
import { demo, type Demo } from './fixtures/demo.ts'
import { enter, fits, unreadable } from './fixtures/new-house.ts'
import { lab } from './fixtures/lab-page.ts'

let house: Demo
test.beforeAll(async () => { house = await demo() })
test.afterAll(async () => { await house.close() })
const at = Date.now()
const progress = [{ creature: 2, tests: [
  { test: 'source-1', name: 'Says where it knows it from', about: 'Sources', now: { right: 9, of: 10, at }, before: { right: 6, of: 10, at: at - 7 * 86_400_000 }, change: null },
  { test: 'gone-1', name: 'An old test', about: '', now: { right: 7, of: 10, at }, before: null, change: null },
  { test: 'files-1', name: 'Finds the right file', about: 'Files', now: { right: 4, of: 10, at }, before: null, change: null },
] }]

test('one agent: what it is worst at comes first, with a way to practise it', async ({ page }) => {
  await lab(page, { progress })
  const wrong = await enter(page, house.base, '#/c/2/practice', { size: 'team' }), rows = page.locator('.pcr')
  await expect(page.getByRole('heading', { name: 'Moss’s practice' })).toBeVisible()
  await expect(rows).toHaveCount(3)
  await expect(rows.first()).toContainText('4 of 10')
  await expect(rows.last()).toContainText('6 of 10 on')
  await expect(page.getByRole('link', { name: 'Practise Finds the right file' })).toHaveAttribute('href', '#/train/new/2/files-1')
  // a test that is gone can't be practised
  await expect(page.getByRole('link', { name: 'Practise An old test' })).toHaveCount(0)
  await expect(page.getByRole('navigation', { name: 'Pages of Moss' }).getByRole('link', { name: 'Practice' })).toHaveAttribute('aria-current', 'page')
  await fits(page)
  expect(await unreadable(page)).toEqual([])
  expect(wrong).toEqual([])
})

test('nothing tested yet says what a test is for', async ({ page }) => {
  await lab(page)
  await enter(page, house.base, '#/c/1/practice', { size: 'team' })
  await expect(page.getByRole('heading', { name: 'Nothing tested yet' })).toBeVisible()
  await expect(page.locator('#page').getByRole('link', { name: 'Practise something' })).toHaveAttribute('href', '#/train/new/1')
})
