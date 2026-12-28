import { expect, test } from '@playwright/test'
import { demo, type Demo } from './fixtures/demo.ts'
import { api, enter } from './fixtures/team-pages.ts'

let house: Demo
test.beforeAll(async () => { house = await demo() })
test.afterAll(async () => { await house.close() })

test('an agent in a container can be given more memory on its page, and one on the computer itself has no such choice', async ({ page }) => {
  const wrong = await enter(house, page, '#/agents')
  const room = async (id: number) => (await api(page, '/creatures')).creatures.find((c: { id: number }) => c.id === id).room
  expect(await room(2)).toEqual({ memoryGb: 2, larger: true })
  expect(await room(1)).toBeUndefined()
  await page.evaluate(() => { location.hash = '#/c/2/controls' })
  await expect(page.getByRole('heading', { name: 'Memory' })).toBeVisible()
  await page.getByRole('combobox', { name: 'Memory' }).click()
  await page.getByRole('option', { name: '4 GB' }).click()
  await expect(page.getByText(/has 4 GB from its next start/)).toBeVisible()
  await expect.poll(async () => (await room(2)).memoryGb).toBe(4)
  await expect(page.getByRole('combobox', { name: 'Memory' })).toContainText('4 GB')
  await page.evaluate(() => { location.hash = '#/c/1/controls' })
  await expect(page.getByRole('heading', { name: 'Memory' })).toHaveCount(0)
  await expect(page.getByRole('heading', { name: 'Versions' }).first()).toBeVisible()
  expect(wrong).toEqual([])
})
