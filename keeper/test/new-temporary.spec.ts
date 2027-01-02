// Those that are here only for some work: starting one, keeping it or letting it go, Past agents, and when they are erased.
import { expect, test, type Page } from '@playwright/test'
import { pathsOf } from '../src/creatures.ts'
import { lastBirth } from '../src/helper.ts'
import { readLives, writeLives } from '../src/lives.ts'
import { demo, type Demo } from './fixtures/demo.ts'
import { api, enter, open, sound } from './fixtures/team-pages.ts'

const DAY = 86_400_000
let house: Demo
test.beforeEach(async () => { house = await demo({ size: 2 }) })
test.afterEach(async () => { await house.close() })
const keeperOf = (id: number) => pathsOf(house.places.roots, id).keeper
const ok = async (cmd: Record<string, unknown>) => { const r = await house.steward().handle(cmd); expect(r.error ?? '').toBe(''); return r }
/** One that is here for some work, without anything it did yet. */
async function born(work: string, name: string): Promise<number> {
  const id = (await ok({ do: 'creature-new', runtime: 'container', mode: 'with', lifespanDays: null, temp: work, name })).creatureId!
  await lastBirth
  return id
}

test('one starts at once with its work, and is kept from its page', async ({ page }) => {
  const wrong = await enter(house, page, '#/agents')
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'New agent' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'New agent' })).toBeVisible()
  await page.route('**/api/models', async (r) => { const v = await (await r.fetch()).json(); await r.fulfill({ json: { ...v, models: v.models.map((m: any) => (m.id === 'claude' ? { ...m, shared: true } : m)) } }) })
  await page.reload()
  await expect(page.getByRole('radio', { name: /^Just for some work/ })).toBeChecked()
  await expect(page.getByText('is erased 30 days later')).toBeVisible()
  await page.getByRole('button', { name: 'Start' }).click()
  await expect(page.getByRole('alert')).toHaveText('Say in a few words what the work is.')
  await page.getByLabel('What is the work?').fill('Sort <b>the invoices</b> of March\nand tell me the sum')
  const sent = page.waitForRequest((r) => r.method() === 'POST' && r.url().endsWith('/api/creatures'))
  await page.keyboard.press('Enter')
  expect((await sent).postDataJSON()).toEqual({ runtime: 'container', mode: 'with', lifespanDays: null, boards: 'none', temp: 'Sort <b>the invoices</b> of March', firstMessage: 'Sort <b>the invoices</b> of March\nand tell me the sum' })
  await expect(page).toHaveURL(/#\/c\/3$/)
  await expect(page.getByText('Here for: Sort <b>the invoices</b> of March')).toBeVisible()
  await expect(page.getByText('It leaves a day after its work is done.')).toBeVisible()
  const menu = page.getByRole('navigation', { name: 'Main' })
  await expect(menu.getByText('Here for Sort <b>the invoices</b> of March')).toBeVisible()
  await open(page, '#/agents')
  await expect(page.getByRole('list', { name: 'Here for some work' }).getByRole('listitem')).toHaveCount(1)
  await open(page, '#/c/3')
  await page.getByRole('button', { name: /^Keep/ }).click()
  await expect(menu.getByText(/^Here for/)).toHaveCount(0)
  expect((await api(page, '/creatures')).creatures.find((c: any) => c.id === 3).temp).toBeUndefined()
  expect(wrong).toEqual([])
})

test('the other two kinds go on to the questions', async ({ page }) => {
  await enter(house, page, '#/new')
  await page.getByText('It comes for a task', { exact: true }).click()
  await page.getByRole('button', { name: 'Go on' }).click()
  await expect(page).toHaveURL(/#\/birth$/)
  await open(page, '#/birth/2')
  await open(page, '#/new')
  // the questions offer the same words, and their page is still there while it slides away
  await page.getByRole('radiogroup', { name: 'What kind of agent' }).getByText('It lives here', { exact: true }).click()
  await page.getByRole('button', { name: 'Go on' }).click()
  await expect(page).toHaveURL(/#\/birth$/)
})

test('one that is let go stands in Past agents until it is erased, and can be kept there or brought back', async ({ page }) => {
  const a = await born('Trip to Portugal', 'Nib'), b = await born('Invoices of March', 'Tuck'), c = await born('Old news', 'Rill')
  const wrong = await enter(house, page, `#/c/${a}`)
  await page.getByRole('button', { name: 'Let it go now' }).click()
  await expect(page.getByRole('dialog')).toContainText('bring it back for 30 days')
  await page.getByRole('dialog').getByRole('button', { name: 'Let it go' }).click()
  await expect.poll(() => readLives(keeperOf(a))[0]!.diedAt).not.toBeNull()
  for (const id of [b, c]) await ok({ do: 'temp-end', creature: id })
  // one is near its end, and one is over it
  const was = (id: number, days: number, told: number) => writeLives(keeperOf(id), readLives(keeperOf(id)).map(({ lost: _, ...l }) => ({ ...l, diedAt: Date.now() - days * DAY, temp: { ...l.temp!, told: Date.now() - told * DAY } })))
  was(a, 0, 0); was(b, 26, 3); was(c, 40, 8)
  await ok({ do: 'temp-sweep' })
  await open(page, '#/agents/past')
  const rows = page.getByRole('list', { name: 'Past agents' }).getByRole('listitem')
  await expect(rows).toHaveCount(3)
  await expect(page.getByText('Tuck is erased within a week')).toBeVisible()
  const nib = rows.filter({ hasText: 'Nib' }), tuck = rows.filter({ hasText: 'Tuck' }), rill = rows.filter({ hasText: 'Rill' })
  await expect(nib).toContainText('Was here for “Trip to Portugal”')
  await expect(rill).toContainText(/Erased on/)
  await expect(rill.getByRole('button')).toHaveCount(0)
  await tuck.getByRole('button', { name: /^Keep it/ }).click()
  await expect(page.getByText('Tuck is erased within a week')).toHaveCount(0)
  await nib.getByRole('button', { name: /^Bring back/ }).click()
  await expect(page.getByRole('dialog')).toContainText('It is here for its work again')
  await expect(page.getByRole('dialog').getByText('How long it lives')).toHaveCount(0)
  expect(wrong).toEqual([])
})

test('the rule says when they are erased, and can be read at any width', async ({ page }) => {
  test.setTimeout(60_000)
  const wrong = await enter(house, page, '#/app')
  await page.getByRole('link', { name: 'Change: Temporary agents' }).click()
  await expect(page.getByRole('button', { name: '30 days' })).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('button', { name: '7 days', exact: true }).click()
  await expect(page.getByText('7 days later')).toBeVisible()
  expect((await api(page, '/temporary')).days).toBe(7)
  await page.getByRole('button', { name: 'Never' }).click()
  await expect(page.getByText('Erased for good')).toHaveCount(0)
  await sound(page)
  await page.setViewportSize({ width: 1440, height: 900 })
  await open(page, '#/new')
  await sound(page)
  expect(wrong).toEqual([])
})
