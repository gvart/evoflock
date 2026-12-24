import { expect, test } from '@playwright/test'
import { readSetup } from '../src/village.ts'
import { demo, type Demo } from './fixtures/demo.ts'
import { enter, lab, looksRight } from './fixtures/lab-page.ts'
import { sees, tries, water } from './fixtures/lab-tries.ts'

let house: Demo
test.beforeAll(async () => { house = await demo() })
test.afterAll(() => house.close())

test('two villages are set up and started', async ({ page }) => {
  await lab(page)
  const t = await tries(page, { list: [water()] }), wrong = await enter(page, house, '#/village'), p = page.locator('#page')
  await looksRight(page, 'village-new')
  await page.setViewportSize({ width: 1440, height: 900 })
  await p.getByRole('button', { name: 'Pip', exact: true }).click()
  await p.getByRole('combobox', { name: 'How many' }).click()
  await page.getByRole('option', { name: '4 in each' }).click()
  await p.getByRole('switch', { name: 'Tell them that it is an experiment' }).click()
  await p.getByRole('button', { name: 'Start', exact: true }).click()
  await expect(page).toHaveURL(/village\/2$/)
  const set = readSetup((t.sent.at(-1)!.body as { set: unknown }).set)
  expect([set.of, set.size, set.days, set.told, set.place, set.rules[0].seen, set.rules[1].seen, set.question]).toEqual([[1, 2], 4, 5, false, 'well', true, false, 'Do they share more when everyone sees who gave?'])
  expect(wrong).toEqual([])
})

test('a running one stands at now, is held, and stopped', async ({ page }) => {
  await lab(page)
  const t = await tries(page, { list: [water({ state: 'running', days: 2, now: 'noon' })] }), wrong = await enter(page, house, '#/village/2'), p = page.locator('#page')
  await sees(page, 'Day 3, noon, just now')
  await looksRight(page, 'village-run')
  await page.setViewportSize({ width: 1440, height: 900 })
  await p.getByRole('button', { name: 'Hold on' }).click()
  t.list = [water({ state: 'running', days: 3 })]
  await expect(p.getByRole('button', { name: /^Day 3/ })).toContainText('%')
  await sees(page, 'Day 3, noon')
  await p.getByRole('button', { name: 'Go on' }).click()
  await sees(page, 'Day 3, evening, just now')
  await p.getByRole('button', { name: 'Stop it' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Stop it' }).click()
  await expect.poll(() => t.sent.at(-1)?.path).toBe('/2/stop')
  expect(wrong).toEqual([])
})

test('the end: the answer, a day again, one is kept', async ({ page }) => {
  await lab(page)
  const t = await tries(page, { list: [water()] }), wrong = await enter(page, house, '#/village/2'), p = page.locator('#page')
  await expect(p.getByRole('heading', { level: 2 })).toHaveText('In this run: yes.')
  await looksRight(page, 'village')
  await page.setViewportSize({ width: 1440, height: 900 })
  await p.getByRole('button', { name: /^Day 4/ }).click()
  await sees(page, 'Day 4, morning')
  await expect(p.getByRole('button', { name: 'Alba 1, first village, without water' })).toBeVisible()
  await sees(page, 'Day 4, noon')
  await p.getByRole('button', { name: 'Alba 1, first village' }).click()
  await sees(page, 'A copy of Alba, first village')
  await expect(p.getByRole('group', { name: 'Alba 1' })).toContainText('on day')
  await p.getByLabel('Its name from now on').fill('Brook')
  await p.getByRole('button', { name: 'Keep it' }).click()
  await expect.poll(() => t.sent.at(-1)).toEqual({ method: 'POST', path: '/2/keep', body: { village: 0, n: 0, name: 'Brook' } })
  await p.getByRole('button', { name: 'Same rule in both villages' }).click()
  await expect.poll(() => t.sent.at(-1)).toEqual({ method: 'POST', path: '/2/again', body: { check: true, times: 1, start: true } })
  expect(wrong).toEqual([])
})

test('sixteen in each, and several runs together', async ({ page }) => {
  await lab(page)
  await tries(page, { list: [water({ size: 16, more: true })] })
  const wrong = await enter(page, house, '#/village/2'), p = page.locator('#page')
  await expect(p.getByRole('heading', { level: 2 })).toContainText('In 2 of 2 runs more was shared with “Everyone sees who gave”')
  await sees(page, 'With the same rule in both, they were up to 7 points apart.')
  await looksRight(page, 'village-many')
  expect(wrong).toEqual([])
})
