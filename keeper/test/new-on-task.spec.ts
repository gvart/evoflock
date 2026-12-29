import { expect, test, type Page } from '@playwright/test'
import { writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { demo, type Demo } from './fixtures/demo.ts'
import { api, enter, sound } from './fixtures/team-pages.ts'

let house: Demo
/** As the helper keeps it: one that is gone, or whatever is said otherwise. */
const comes = (id: number, more: object = {}) => writeFileSync(join(dirname(dirname(dirname(house.dataOf(id)))), 'keeper', 'creatures', String(id), 'on-task.json'), JSON.stringify({ lifeId: 1, at: 1, minutes: 15, was: { onCall: false, how: null, home: false }, ready: true, gone: true, ...more }))
test.beforeAll(async () => { house = await demo(); comes(2) })
test.afterAll(async () => { await house.close() })
const go = (page: Page, hash: string) => page.evaluate((h) => { location.hash = h }, hash)

test('who comes for a task stands apart on the page of all, and gets a task on its own page', async ({ page }) => {
  const wrong = await enter(house, page, '#/agents')
  await expect(page.getByText('2 live here')).toBeVisible()
  await expect(page.getByRole('list', { name: 'Agents' }).getByText('Moss')).toHaveCount(0)
  const card = page.getByRole('list', { name: 'Come for a task' }).getByRole('listitem')
  await expect(card).toContainText('Ready')
  await expect(card).toContainText('No task yet')
  await expect(page.locator('#menu a[data-cx=creature]').filter({ hasText: 'Moss' })).toHaveCount(0)
  await card.getByRole('link', { name: 'Give Moss a task' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Moss comes when you call it' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Call Moss' })).toBeDisabled()
  await page.getByLabel('What should Moss do?').fill('Check <b>the invoices</b>.')
  await page.getByRole('button', { name: 'Call Moss' }).click()
  await expect(page.getByRole('heading', { name: '1 task so far' })).toBeVisible()
  await expect(page.getByLabel('What should Moss do?')).toHaveValue('')
  await expect(page.getByRole('link', { name: /Check <b>the invoices<\/b>/ })).toBeVisible()
  const job = (await api(page, '/jobs')).jobs[0]
  expect([job.who.id, job.text]).toEqual([2, 'Check <b>the invoices</b>.'])
  await page.getByRole('combobox', { name: /^Who may call it/ }).click()
  await page.getByRole('option', { name: 'You and your agents' }).click()
  await expect.poll(async () => (await api(page, '/creatures')).creatures.find((c: any) => c.id === 2).onTask.agents).toBe(true)
  await page.getByRole('combobox', { name: /^Stops at the latest after/ }).click()
  await page.getByRole('option', { name: '1 hour' }).click()
  await expect.poll(async () => (await api(page, '/creatures')).creatures.find((c: any) => c.id === 2).onTask.minutes).toBe(60)
  expect(wrong).toEqual([])
})

test('it says what it does now: at a task, on pause, and what becomes of your words', async ({ page }) => {
  await enter(house, page, '#/c/2')
  await expect(page.getByRole('heading', { level: 1, name: 'Moss comes when you call it' })).toBeVisible()
  comes(2, { held: true })
  await go(page, '#/c/2/controls')
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Moss is on pause' })).toBeVisible()
  await expect(page.getByRole('radiogroup', { name: 'Your part in it' })).toHaveCount(0)
  comes(2, { gone: false })
  await go(page, '#/c/2')
  await page.reload()
  await expect(page.getByRole('heading', { level: 1, name: 'Moss is here for a task' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Let it live here' })).toBeDisabled()
  comes(2)
})

test('one that lives here comes for a task from now on, and the other way round', async ({ page }) => {
  const wrong = await enter(house, page, '#/c/3/controls')
  await page.getByRole('button', { name: 'Let it come for a task' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Let it come for tasks' }).click()
  await expect(page.getByRole('heading', { name: 'Pip comes for a task' })).toBeVisible()
  expect((await api(page, '/creatures')).creatures.find((c: any) => c.id === 3).onTask).toEqual({ minutes: 15, ready: false, here: true, agents: true })
  await go(page, '#/c/3')
  await expect(page.getByRole('heading', { level: 1, name: 'Pip gets ready' })).toBeVisible()
  await page.locator('.ota').getByRole('button', { name: 'Let it live here' }).click()
  await expect(page.getByRole('heading', { level: 1, name: /^Pip is/ })).toBeVisible()
  expect((await api(page, '/creatures')).creatures.find((c: any) => c.id === 3).onTask).toBeUndefined()
  // the one directly on this computer can't come and go
  await go(page, '#/c/1/controls')
  await expect(page.getByRole('heading', { level: 2, name: /^Alba is/ })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Let it come for a task' })).toHaveCount(0)
  expect(wrong).toEqual([])
})

test('its pages fit every window, and can be read', async ({ page }) => {
  test.slow()
  await enter(house, page, '#/c/2')
  await expect(page.locator('.ott')).toBeVisible()
  await sound(page)
  await go(page, '#/agents')
  await expect(page.locator('.otc')).toBeVisible()
  await sound(page)
})

test('a new one can come for tasks: it has no end, and one question less', async ({ page }) => {
  // which question is the second depends on evoflock.com: here it answers, and has no official agents
  await page.route(/\/api\/evoflock\/agents/, (r) => r.fulfill({ json: { agents: [] } }))
  await enter(house, page, '#/birth/2')
  await page.getByRole('radio', { name: /^It comes for a task/ }).check()
  await expect(page.getByRole('slider', { name: 'How long it lives' })).toHaveCount(0)
  await page.getByRole('combobox', { name: /^It stops at the latest after/ }).click()
  await page.getByRole('option', { name: '5 minutes', exact: true }).click()
  for (const t of ['What will it think with?', 'Where does it live, and with whom?', 'Anything to tell it first?']) { await page.getByRole('button', { name: 'Next' }).click(); await expect(page.getByRole('heading', { level: 1, name: t })).toBeVisible() }
  const born = page.waitForRequest((r) => r.method() === 'POST' && r.url().endsWith('/api/creatures')), set = page.waitForRequest((r) => r.method() === 'PUT' && r.url().endsWith('/creature/on-task'))
  await page.getByRole('button', { name: 'Wake it' }).click()
  expect((await born).postDataJSON()).toMatchObject({ lifespanDays: null, mode: 'with', runtime: 'container' })
  expect((await set).postDataJSON()).toEqual({ minutes: 5, agents: true })
  expect((await (await set).response())!.status()).toBe(200)
  await expect(page.getByRole('heading', { level: 1, name: 'It is waking up' })).toBeVisible()
  await expect(page.getByRole('alert')).toHaveCount(0)
})

test('what one agent called another for stands under Work, and asks nothing of you', async ({ page }) => {
  await enter(house, page, '#/c/2')
  const job = (await api(page, '/jobs')).jobs[0]
  const by = { ...job, id: 900, text: 'Check the website.', by: { id: 3, name: 'Pip' }, state: 'ready', group: 'done', run: { ...job.run, id: 900, state: 'ready', fresh: false, endedAt: Date.now(), result: { title: 'Two links are dead', about: '', text: 'Both on the first page.', items: [], files: [], how: [] } } }
  await page.route(/\/api\/jobs$/, async (r) => { const a = await (await r.fetch()).json(); await r.fulfill({ json: { ...a, jobs: [by, ...a.jobs] } }) })
  await page.route(/\/api\/jobs\/900$/, (r) => r.fulfill({ json: { job: by, runs: [{ ...by.run, turns: [] }] } }))
  await page.reload()
  await expect(page.locator('.otl')).toContainText('Called by Pip')
  await page.getByRole('link', { name: /Check the website/ }).click()
  await expect(page.getByRole('heading', { name: 'Two links are dead' })).toBeVisible()
  await expect(page.getByText('What comes of it goes back to it.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Good, thanks' })).toHaveCount(0)
})
