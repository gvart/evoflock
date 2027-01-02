import { expect, test } from '@playwright/test'
import { demo, type Demo } from './fixtures/demo.ts'
import { change, enter, fits, unreadable } from './fixtures/new-house.ts'

let house: Demo
test.beforeAll(async () => { house = await demo() })
test.afterAll(async () => { await house.close() })
const DAY = 86_400_000

test('a life of 30 days says which day is its last, and what stays', async ({ page }) => {
  const wrong = await enter(page, house.base, '#/c/2/life')
  await expect(page.getByRole('heading', { name: 'What happens on day 30' })).toBeVisible()
  await expect(page.getByText(/^That is \d+ \w+.*, 30 days from now\.$/)).toBeVisible()
  await expect(page.getByRole('img', { name: 'Day 1 of 30' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Grow someone new from it' })).toHaveAttribute('href', '#/mix/2')
  expect(wrong).toEqual([])
})
test('one without a set end isn’t given one', async ({ page }) => {
  await enter(page, house.base, '#/c/1/life')
  await expect(page.getByRole('heading', { name: 'Alba has no set end' })).toBeVisible()
  await expect(page.getByText('Only when you end it.', { exact: false })).toBeVisible()
})
for (const theme of ['dark', 'light']) test(`half way through it stands in the middle, at every width, ${theme}`, async ({ page }) => {
  const bornAt = Date.now() - 14.5 * DAY
  await change(page, '/c/2/lives', (b) => ({ lives: b.lives.map((l: object) => ({ ...l, bornAt, diesAt: bornAt + 30 * DAY })) }))
  await change(page, '/c/2/now', (b) => ({ ...b, creature: { ...b.creature, bornAt, day: 15 } }))
  await enter(page, house.base, '#/c/2/life', { theme })
  await expect(page.getByText('Today, day 15')).toBeVisible()
  await expect(page.getByText('Born', { exact: true })).toBeVisible()
  expect(await unreadable(page)).toEqual([])
  await fits(page)
})
test('when its life is over its mind and days don’t fail: they lead to the look back at it', async ({ page }) => {
  const wrong = await enter(page, house.base, '#/c/3/life')
  const ok = await page.evaluate(async () => (await fetch('/api/c/3/creature/end', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'Pip' }) })).json())
  expect(ok).toMatchObject({ ok: true })
  await page.reload()
  for (const at of ['mind', 'memories', 'beliefs', 'wake']) {
    await page.goto(`${house.base}/#/c/3/${at}`)
    await expect(page.getByRole('heading', { level: 1, name: 'Pip’s life is over' })).toHaveCount(1)
    await page.goto(`${house.base}/#/c/3/story`)
    await expect(page.getByText('It made no folder for anything.')).toHaveCount(1)
    await expect(page.getByText('This page didn’t load')).toHaveCount(0)
  }
  await page.locator('#page').getByRole('link', { name: 'Look back at its life' }).click()
  await expect(page.getByRole('heading', { name: /^Pip lived for 1 day/ })).toBeVisible()
  expect(wrong).toEqual([])
})
