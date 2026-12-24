import { expect, test } from '@playwright/test'
import { demo, type Demo } from './fixtures/demo.ts'
import { api, enter, sound } from './fixtures/team-pages.ts'

let house: Demo
test.beforeAll(async () => { house = await demo() })
test.afterAll(async () => { await house.close() })

test('those ticked elsewhere are ticked, get the day, and get their own one back', async ({ page }) => {
  const wrong = await enter(house, page, '#/daymany/2,3'), day = (id: number) => api(page, `/c/${id}/settings`).then((r) => r.settings.schedule.map((p: any) => `${p.start} ${p.kind ?? '-'}`))
  const was = [await day(2), await day(3)]
  await expect(page.getByRole('button', { name: 'Moss', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByRole('button', { name: 'Alba', exact: true })).toHaveAttribute('aria-pressed', 'false')
  await page.getByRole('button', { name: /^Alba’s day: / }).click()
  await page.getByRole('button', { name: 'Give both this day' }).click()
  await expect(page.getByText('Moss and Pip have this day from the next wake on.')).toBeVisible()
  expect(await day(2)).toEqual(['07:00 rest', '09:00 work', '17:00 rest', '21:00 anything', '23:00 sleep'])
  expect(await day(3)).toEqual(await day(2))
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(page.getByText('Taken back.')).toBeVisible()
  expect([await day(2), await day(3)]).toEqual(was)
  expect(wrong).toEqual([])
})

test('everyone can be put on call, and nobody means nothing to do', async ({ page }) => {
  await enter(house, page, '#/daymany')
  await expect(page.getByRole('button', { name: 'Give them this day' })).toBeDisabled()
  await page.getByRole('button', { name: 'Everyone', exact: true }).click()
  await page.getByRole('button', { name: /^Only on call/ }).click()
  await page.getByRole('button', { name: 'Give all 3 this day' }).click()
  await expect(page.getByText('sleep until somebody writes.')).toBeVisible()
  expect((await api(page, '/c/3/settings')).settings.onCall).toBe(true)
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(page.getByText('Taken back.')).toBeVisible()
  expect((await api(page, '/c/3/settings')).settings.onCall).toBe(false)
})

test('it fits every window, and can be read', async ({ page }) => {
  await enter(house, page, '#/daymany/2')
  await sound(page)
})
