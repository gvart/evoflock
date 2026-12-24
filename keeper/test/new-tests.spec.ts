import { expect, test } from '@playwright/test'
import { demo, type Demo } from './fixtures/demo.ts'
import { base, cell, enter, estimate, flaws, lab, looksRight, testRun } from './fixtures/lab-page.ts'

let house: Demo
test.beforeAll(async () => { house = await demo() })
test.afterAll(async () => { await house.close() })

test('a ring for everybody in each test; pressed, it shows what was asked, said, and why it is right', async ({ page }) => {
  const wrong = await enterWith(page)
  await expect(page.getByRole('heading', { name: 'Who can do what?' })).toBeVisible()
  const alba = page.getByRole('group', { name: 'Alba, now' })
  await expect(alba.getByRole('button')).toHaveCount(6)
  await expect(alba).toContainText('3 of 6')
  await expect(page.getByRole('group', { name: 'Alba, as on 20 Dec' })).toBeVisible()
  // one that never took a test is there too, and nothing is made up for it
  await page.getByRole('button', { name: /^Pip, now, Names its source: not asked yet/ }).click()
  await expect(page.getByText('Pip has not taken this test yet.')).toBeVisible()
  await page.getByRole('button', { name: 'Moss, now, Names its source: 69 of 100' }).click()
  const side = page.getByRole('region', { name: 'The result' })
  await expect(side).toContainText('7 of 10 tasks are right')
  await expect(side).toContainText('“Answer 1.”')
  await side.getByRole('button', { name: 'Task 9, wrong' }).click()
  await expect(side).toContainText('It made something up.')
  await expect(side.getByRole('link', { name: 'Practise this' })).toHaveAttribute('href', '#/train/new/2/source-1')
  expect(wrong).toEqual([])
  await looksRight(page, 'tests')
})
const enterWith = async (page: import('@playwright/test').Page) => { await lab(page, { runs: [testRun(1)] }); return enter(page, house, '#/tests') }

test('only a clear difference is called better', async ({ page }) => {
  await enterWith(page)
  await page.getByRole('button', { name: 'Compare two' }).click()
  const box = page.getByRole('dialog', { name: 'Compare two' })
  await expect(box).toContainText('Alba is better')
  await expect(box).toContainText('About the same')
  await page.waitForTimeout(300)
  expect(await flaws(page, false)).toEqual([])
  await page.keyboard.press('Escape')
  await expect(page.getByRole('button', { name: 'Compare two' })).toBeFocused()
})

test('a test is started for those who are chosen, and what it is doing is said', async ({ page }) => {
  const l = await lab(page, { answer: (_m, path, b) => { if (path || !b.start) return null; l.runs = [testRun(2, { ...base(2, { state: 'running', step: { done: 12, total: 60, say: 'The tests.' } }), cells: [[cell(4), null, null, null, null, null], [null, null, null, null, null, null], [null, null, null, null, null, null]] } as never)]; return { ok: true, run: l.runs[0], estimate: l.estimate } } })
  await enter(page, house, '#/tests')
  await page.getByRole('button', { name: 'Test them', exact: true }).click()
  const box = page.getByRole('dialog', { name: 'Who takes which tests?' })
  await box.getByRole('button', { name: 'Pip' }).click()
  await expect(box).toContainText('120 small tasks')
  await box.getByRole('button', { name: 'Start the tests' }).click()
  await expect(box).toBeHidden()
  expect(l.sent.map((x) => x.body)).toEqual([{ kind: 'test', model: 'm1', who: [{ creature: 1 }, { creature: 2 }], tests: expect.any(Array) }, expect.objectContaining({ start: true })])
  await expect(page.getByText('12 of 60 tasks are done.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'They take the tests' })).toBeDisabled()
  await page.getByRole('button', { name: 'Stop it' }).click()
  await expect.poll(() => l.sent.at(-1)!.path).toMatch(/\/stop$/)
})

test('who has no mind yet is named, and the others can go on without it', async ({ page }) => {
  const l = await lab(page, { answer: (method, path, b) => (method === 'POST' && !path && !b.leaveOut ? { status: 409, ok: false, error: 'Pip has no mind yet; it gets one when it first wakes', needs: 'mind', creatures: [{ creature: 3, name: 'Pip' }], leaveOut: true } : b.start ? { ok: true, run: testRun(2), leftOut: [{ creature: 3, name: 'Pip' }] } : null) })
  await enter(page, house, '#/tests')
  await page.getByRole('button', { name: 'Test them', exact: true }).click()
  const box = page.getByRole('dialog', { name: 'Who takes which tests?' }), asks = page.getByRole('dialog', { name: 'Pip has no mind yet' })
  await box.getByRole('button', { name: 'Start the tests' }).click()
  await expect(asks).toContainText('It gets one when it first wakes.')
  await asks.getByRole('button', { name: 'Not now' }).click()
  await expect(box).toBeVisible()
  expect(l.sent).toHaveLength(1)
  await box.getByRole('button', { name: 'Start the tests' }).click()
  await asks.getByRole('button', { name: 'Go on without it' }).click()
  await expect(box).toBeHidden()
  expect(l.sent.slice(2).map((x) => x.body)).toEqual([expect.objectContaining({ leaveOut: true }), expect.objectContaining({ leaveOut: true, start: true })])
})

test('when nobody would be left, it only says who has no mind yet', async ({ page }) => {
  const l = await lab(page, { answer: (method, path) => (method === 'POST' && !path ? { status: 409, ok: false, error: 'Pip has no mind yet; it gets one when it first wakes', needs: 'mind', creatures: [{ creature: 3, name: 'Pip' }], leaveOut: false } : null) })
  await enter(page, house, '#/tests')
  await page.getByRole('button', { name: 'Test them', exact: true }).click()
  await page.getByRole('button', { name: 'Start the tests' }).click()
  await expect(page.getByRole('alert').getByText('Pip has no mind yet; it gets one when it first wakes')).toBeVisible()
  expect(l.sent).toHaveLength(1)
})

test('something big opens the jar first, and no means no', async ({ page }) => {
  const l = await lab(page, { estimate: estimate({ about: 1.5, big: true }) })
  await enter(page, house, '#/tests')
  await page.getByRole('button', { name: 'New test' }).click()
  await page.getByLabel('The new test').fill('Plans a week')
  await page.getByRole('button', { name: 'Write the test' }).click()
  await page.locator('.jrp').getByRole('button', { name: 'Not now' }).click()
  expect(l.sent).toHaveLength(1)
  await page.getByRole('dialog', { name: 'What should they be able to do?' }).getByRole('button', { name: 'Write the test' }).click()
  await page.locator('.jrp').getByRole('button', { name: 'Write the test' }).click()
  await expect.poll(() => l.sent.at(-1)!.body).toEqual({ kind: 'write', model: 'm1', wish: 'Plans a week', start: true })
})

test('without a model of its own the page says so, and a failed run says why', async ({ page }) => {
  await lab(page, { models: [], runs: [testRun(3, { ...base(3, { state: 'failed', why: 'the model did not answer' }) } as never)] })
  await enter(page, house, '#/tests')
  await expect(page.getByText('A Claude plan can’t be used here. A Max, Ultra or Team plan has monthly credits for a key, though.')).toBeVisible()
  await expect(page.getByText('the model did not answer')).toBeVisible()
  await expect(page.getByRole('button', { name: 'New test' })).toBeDisabled()
})
