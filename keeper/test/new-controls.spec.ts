import { expect, test } from '@playwright/test'
import { demo, type Demo } from './fixtures/demo.ts'
import { api, enter, sound } from './fixtures/team-pages.ts'

let house: Demo
test.beforeAll(async () => { house = await demo() })
test.afterAll(async () => { await house.close() })

test('it is paused until a day, and goes on', async ({ page }) => {
  const wrong = await enter(house, page, '#/c/2/controls')
  await page.getByRole('button', { name: 'Pause', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Moss is on pause' })).toBeVisible()
  await page.getByRole('combobox', { name: /^Until/ }).click()
  await page.getByRole('option', { name: 'in a week' }).click()
  await expect(page.getByRole('combobox', { name: 'Until: in a week' })).toBeVisible()
  const until = (await api(page, '/c/2/now')).pause.until
  expect(until - Date.now()).toBeGreaterThan(6 * 86_400_000)
  expect(until % 3_600_000).toBe(0)
  await page.getByRole('button', { name: 'End the pause' }).click()
  await expect(page.getByRole('button', { name: 'Pause', exact: true })).toBeVisible()
  expect((await api(page, '/c/2/now')).paused).toBeFalsy()
  expect(wrong).toEqual([])
})

test('when its long sleep starts and your part in it are kept', async ({ page }) => {
  await enter(house, page, '#/c/3/controls')
  await page.getByRole('combobox', { name: /^Long sleep starts/ }).click()
  await page.getByRole('option', { name: '01:00' }).click()
  await expect(page.getByRole('combobox', { name: 'Long sleep starts: 01:00' })).toBeEnabled()
  expect((await api(page, '/c/3/settings')).settings).toMatchObject({ nightStartHour: 1 })
  await page.getByRole('button', { name: 'You only watch' }).click()
  await expect(page.getByText('It lives on its own')).toBeVisible()
  await page.getByRole('button', { name: 'You can talk to it' }).click()
  await expect(page.getByText('Your messages wake it early')).toBeVisible()
})

test('which of its plan’s models it uses is chosen on its page Model, and said on its first page', async ({ page }) => {
  await page.route(/\/api\/c\/3\/creature\/model$/, (r) => r.fulfill({ json: { model: { id: 'claude', name: 'Claude' }, limit: { kind: 'usage' }, waiting: false, before: null } }))
  const wrong = await enter(house, page, '#/c/3')
  await page.getByRole('link', { name: /^Thinks with Claude, .*, change it$/ }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'What Pip thinks with' })).toBeVisible()
  const every = page.getByRole('group', { name: 'Everyday wakes' })
  for (const name of ['Haiku', 'Sonnet']) { await every.getByRole('button', { name }).click(); await expect(every.getByRole('button', { name })).toHaveAttribute('aria-pressed', 'true'); await expect(every.getByRole('button', { name })).toBeEnabled() }
  expect((await api(page, '/c/3/settings')).settings.models).toMatchObject({ routine: 'sonnet', deep: 'opus' })
  expect(wrong).toEqual([])
})

test('it fits every window, and can be read', async ({ page }) => {
  await enter(house, page, '#/c/2/controls')
  await sound(page)
})

test('a life ends only with its name typed, and a second yes', async ({ page }) => {
  await enter(house, page, '#/c/3/controls')
  const end = page.locator('.cte').getByRole('button', { name: 'End this life' })
  await page.getByLabel('Type Pip to confirm').fill('pi')
  await expect(end).toBeDisabled()
  await page.getByLabel('Type Pip to confirm').fill('Pip')
  // what counts on it is said first
  expect(await page.evaluate(async () => (await fetch('/api/jobs', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: 'What is new', who: 3, repeat: { days: ['mon'], time: '08:00' } }) })).status)).toBe(200)
  await page.reload()
  await page.getByLabel('Type Pip to confirm').fill('Pip')
  await end.click()
  await expect(page.getByRole('dialog')).toContainText(/Pip .*1 job that repeats.*That waits for somebody else then\./)
  await page.getByRole('dialog').getByRole('button', { name: 'Keep it' }).click()
  expect((await api(page, '/creatures')).creatures.find((c: any) => c.id === 3).alive).toBe(true)
  await end.click()
  await page.getByRole('dialog').getByRole('button', { name: 'End this life' }).click()
  await expect(page).toHaveURL(/#\/c\/3$/)
  await expect.poll(async () => (await api(page, '/creatures')).creatures.find((c: any) => c.id === 3).alive).toBe(false)
})

test('a new agent takes over, after a yes that says what changes', async ({ page }) => {
  const wrong = await enter(house, page, '#/c/1/controls'), part = page.locator('.cth')
  await part.getByLabel('Its name, if you like').fill('Fern')
  await part.getByRole('switch', { name: 'Copy its files too' }).click()
  await part.getByRole('button', { name: 'Hand over' }).click()
  const box = page.getByRole('dialog')
  await expect(box).toContainText('It lives in a room of its own, so it may not manage')
  let sent: unknown = null
  await page.route('**/api/hand-over', (r) => { sent = r.request().postDataJSON(); return r.fulfill({ json: { ok: true, creatureId: 2 } }) })
  await box.getByRole('button', { name: 'Hand over' }).click()
  await expect(page).toHaveURL(/#\/c\/2$/)
  expect(sent).toEqual({ creature: 1, files: false, name: 'Fern' })
  expect(wrong).toEqual([])
})
