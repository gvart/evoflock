import { expect, test, type Page } from '@playwright/test'
import { demo, type Demo } from './fixtures/demo.ts'
import { api, enter, sound } from './fixtures/team-pages.ts'

let house: Demo
test.beforeAll(async () => { house = await demo() })
test.afterAll(async () => { await house.close() })

const slot = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const day = async (page: Page, id: number) => (await api(page, `/c/${id}/settings`)).settings.schedule.map((p: any) => `${p.start} ${p.kind ?? '-'}`)

test('one stroke over the hours is saved as one change, and taken back as one', async ({ page }) => {
  const wrong = await enter(house, page, '#/c/1/day'), was = await day(page, 1)
  await page.getByRole('button', { name: 'Sleep', exact: true }).click()
  // a fast hand: the hours between are filled
  const [from, to] = [await slot(page, 'Alba, 10:00, Work').boundingBox(), await slot(page, 'Alba, 14:00, Work').boundingBox()]
  await page.mouse.move(from!.x + 9, from!.y + 20); await page.mouse.down(); await page.mouse.move(to!.x + 9, to!.y + 20); await page.mouse.up()
  await expect(slot(page, 'Alba, 12:00, Sleep')).toBeVisible()
  await expect(page.getByText('Alba’s day is changed.')).toBeVisible()
  await expect.poll(() => day(page, 1)).toEqual(['07:00 rest', '09:00 work', '10:00 sleep', '15:00 work', '17:00 rest', '21:00 anything', '23:00 sleep'])
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(page.getByText('Taken back.')).toBeVisible()
  await expect.poll(() => day(page, 1)).toEqual(was)
  await expect(slot(page, 'Alba, 12:00, Work')).toBeVisible()
  expect(wrong).toEqual([])
})

test('the keyboard and the right-click menu do the same', async ({ page }) => {
  await enter(house, page, '#/c/1/day')
  await page.getByRole('button', { name: 'Rest', exact: true }).click()
  await page.locator('.dcl[tabindex="0"]').focus()
  await page.keyboard.press('End'); await page.keyboard.press('ArrowLeft')
  await expect(slot(page, 'Alba, 22:00, Anything')).toBeFocused()
  await page.keyboard.press('Space')
  await expect(slot(page, 'Alba, 22:00, Rest')).toBeFocused()
  await expect.poll(() => day(page, 1)).toContain('22:00 rest')
  await slot(page, 'Alba, 00:00, Sleep').click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'The whole day like this' }).click()
  await expect.poll(() => day(page, 1)).toEqual(['00:00 sleep'])
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect.poll(() => day(page, 1)).toContain('09:00 work')
})

test('a quarter of an hour that was planned elsewhere stays, and little sleep is said', async ({ page }) => {
  await enter(house, page, '#/c/2')
  await api(page, '/c/2/command', { do: 'settings', set: { schedule: [{ start: '00:00', end: '02:15', kind: 'sleep' }, { start: '02:15', end: '00:00', kind: 'work' }] } })
  await page.evaluate(() => { location.hash = '#/c/2/day' })
  await expect(slot(page, 'Moss, 02:00, Sleep, then Work')).toBeVisible()
  await expect(page.getByText('Moss has only 2.25 h of sleep.')).toBeVisible()
  await page.getByRole('button', { name: 'Rest', exact: true }).click()
  await slot(page, 'Moss, 12:00, Work').click()
  await expect.poll(() => day(page, 2)).toEqual(['00:00 sleep', '02:15 work', '12:00 rest', '13:00 work'])
})

test('an hour that another window changed meanwhile is kept', async ({ page }) => {
  await enter(house, page, '#/c/1/day')
  await expect(slot(page, 'Alba, 12:00, Work')).toBeVisible()
  const { schedule } = (await api(page, '/c/1/settings')).settings
  await api(page, '/many', { steps: [{ creature: 1, do: 'day', schedule: [{ start: '00:00', end: '20:00', kind: 'work' }, { start: '20:00', end: '00:00', kind: 'sleep' }], onCall: null }] })
  await page.getByRole('button', { name: 'Rest', exact: true }).click()
  await slot(page, 'Alba, 12:00, Work').click()
  await expect.poll(() => day(page, 1)).toEqual(['00:00 work', '12:00 rest', '13:00 work', '20:00 sleep'])
  await expect(slot(page, 'Alba, 21:00, Sleep')).toBeVisible()
  await api(page, '/c/1/command', { do: 'settings', set: { schedule } })
})

test('on call keeps its hours, and may never change', async ({ page }) => {
  await enter(house, page, '#/c/2/day')
  const was = await day(page, 2)
  await page.getByLabel('On call: it sleeps until somebody writes to it').check()
  await expect(page.getByText('Moss is on call. Its hours are kept.')).toBeVisible()
  await expect(page.locator('.dcl')).toHaveCount(0)
  await expect.poll(async () => (await api(page, '/c/2/settings')).settings.onCall).toBe(true)
  await page.getByLabel('Never changes').check()
  await expect.poll(async () => (await api(page, '/c/2/now')).lock?.how).toBe('all')
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect.poll(async () => (await api(page, '/c/2/now')).lock).toBe(null)
  await expect(page.getByLabel('Never changes')).not.toBeChecked()
  await page.getByLabel('On call: it sleeps until somebody writes to it').uncheck()
  await expect(page.locator('.dcl')).toHaveCount(24)
  expect(await day(page, 2)).toEqual(was)
})

test('what the house refuses is said, and the day is as before', async ({ page }) => {
  await enter(house, page, '#/c/1/day')
  await page.route('**/api/many', (r) => r.fulfill({ json: { ok: true, results: [{ creature: 1, ok: false, error: 'it is too old for this' }], undo: [] } }))
  await page.getByRole('button', { name: 'Sleep', exact: true }).click()
  await slot(page, 'Alba, 12:00, Work').click()
  await expect(page.getByRole('alert')).toContainText('Alba: it is too old for this')
  await expect(slot(page, 'Alba, 12:00, Work')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Undo' })).toHaveCount(0)
})

test('it fits every window, and can be read', async ({ page }) => {
  await enter(house, page, '#/c/1/day')
  await sound(page)
})
