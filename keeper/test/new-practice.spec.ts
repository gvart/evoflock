import { expect, test } from '@playwright/test'
import { demo, type Demo } from './fixtures/demo.ts'
import { change, enter, fits, unreadable } from './fixtures/new-house.ts'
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
  await expect(page.getByRole('navigation', { name: 'Pages of Moss' }).getByRole('link', { name: 'Versions' })).toHaveAttribute('aria-current', 'page')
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

test('of one on another computer a copy goes to the Lab, once, and nobody else is trained in its place', async ({ page }) => {
  await change(page, '/creatures', (b) => ({ hosts: [{ id: 'h1', name: 'attic', status: 'online', lastSeen: Date.now() }], creatures: [...b.creatures, { ...b.creatures.find((c: any) => c.id === 2), id: 'h1:2', name: 'Pip', host: 'h1' }] }))
  await page.route('**/api/c/h1:2/**', async (r) => r.fulfill({ response: await r.fetch({ url: r.request().url().replace('/c/h1:2/', '/c/2/') }) }))
  const wrong = await enter(page, house.base, '#/c/h1:2/practice'), lies = async () => (await (await page.request.get(`${house.base}/api/genomes`)).json()).genomes.map((g: any) => g.id)
  for (const _ of [1, 2]) {
    await page.goto('about:blank'); await page.goto(`${house.base}/#/c/h1:2/practice`)
    await page.getByRole('button', { name: 'Take a copy to the Lab' }).click()
    await expect(page.getByText('The practice starts from this file.')).toBeVisible()
  }
  const [id, ...more] = await lies()
  expect(more).toEqual([])
  expect(page.url()).toContain(`#/version/new/g/${id}`)
  // an old address of the training says it, and leads to the copy
  await page.goto('about:blank'); await page.goto(`${house.base}/#/train/new/h1:2`)
  await expect(page.locator('#page').getByRole('status').filter({ hasText: 'Pip lives on another computer' }).getByRole('link', { name: 'Take a copy' })).toHaveAttribute('href', /#\/c\/h1(:|%3A)2\/practice/)
  // and a child can come of it
  await page.goto('about:blank'); await page.goto(`${house.base}/#/c/h1:2/life`)
  await page.getByRole('link', { name: 'Grow someone new from it' }).click()
  await expect(page.getByRole('link', { name: 'Start it', exact: true })).toBeVisible()
  expect(page.url()).toContain(id)
  expect(await lies()).toEqual([id])
  expect(wrong).toEqual([])
})
