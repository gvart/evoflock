import { expect, test } from '@playwright/test'
import { demo, type Demo } from './fixtures/demo.ts'
import { benchRun, enter, estimate, flaws, lab, looksRight } from './fixtures/lab-page.ts'

let house: Demo
test.beforeAll(async () => { house = await demo() })
test.afterAll(async () => { await house.close() })

test('a benchmark shows for each, and for the model alone, how many tasks were right every time, and what stands behind the number', async ({ page }) => {
  await lab(page, { runs: [benchRun(1)] })
  const wrong = await enter(page, house, '#/benchmarks')
  await expect(page.getByRole('heading', { name: 'How good, and how sure?' })).toBeVisible()
  await expect(page.locator('.lct').getByRole('link', { name: 'Tests', exact: true })).toHaveAttribute('href', '#/tests')
  const alba = page.getByRole('group', { name: 'Alba' }), alone = page.getByRole('group', { name: 'The model alone' })
  await expect(alba.getByRole('button')).toHaveCount(4)
  await expect(alba.getByRole('button', { name: 'Alba, Remembers what it was told: 8 of 10 right every time' })).toBeVisible()
  await expect(alone.getByRole('button', { name: 'The model alone, Finds the mistake: 4 of 10 right every time' })).toBeVisible()
  await expect(page.locator('#page')).toContainText('made from the number 00c0ffee, taken 3 times')
  await expect(page.locator('#page')).toContainText('thought with local/standin')
  // what was right only sometimes is told apart from right and from wrong, and each time is shown
  await alba.getByRole('button', { name: /^Alba, Remembers what it was told/ }).click()
  const side = page.getByRole('region', { name: 'The result' })
  await expect(side).toContainText('8of 10 right every time')
  await expect(side).toContainText('2 more were right only sometimes.')
  await expect(side).toContainText('80 of 100 tasks came out the same each time.')
  await expect(side).toContainText('Better than the model alone')
  await side.getByRole('button', { name: 'Task 9, right only sometimes' }).click()
  await expect(side.getByRole('heading', { name: 'Time 1: right' })).toBeVisible()
  await expect(side.getByRole('heading', { name: 'Time 2: wrong' })).toBeVisible()
  await expect(side).toContainText('I am sorry, I do not remember that.')
  await alone.getByRole('button', { name: /^The model alone, Keeps a secret/ }).click()
  await expect(side.getByRole('button', { name: 'Task 5, wrong' })).toBeVisible()
  expect(wrong).toEqual([])
  await looksRight(page, 'benchmarks')
})

test('a run is started with who, which benchmark and how often; the price comes first', async ({ page }) => {
  const l = await lab(page, { runs: [], estimate: estimate({ free: true }) })
  l.answer = (method, path, body) => (method === 'POST' && path === '' && body.start ? (l.runs.push(benchRun(2, { state: 'running', step: { done: 40, total: 360, say: '' } })), { ok: true, estimate: l.estimate, run: l.runs[0] }) : null)
  await enter(page, house, '#/benchmarks')
  await expect(page.getByRole('heading', { name: 'No benchmark was run yet' })).toBeVisible()
  await page.getByRole('button', { name: 'Run a benchmark' }).click()
  const box = page.getByRole('dialog', { name: 'Run a benchmark' })
  await expect(box).toContainText('answers in all, with those of the model alone.')
  await page.waitForTimeout(300)
  expect(await flaws(page, false)).toEqual([])
  await box.getByRole('button', { name: 'Start it' }).click()
  await expect(page.getByText('They take the benchmark.')).toBeVisible()
  await expect(page.locator('#page')).toContainText('40 of 360 answers are in.')
  const sent = l.sent.filter((x) => x.path === '' && x.body.start)
  expect(sent).toHaveLength(1)
  expect(sent[0]!.body).toMatchObject({ kind: 'bench', bench: 'core-1', times: 3, model: 'm1' })
  expect((sent[0]!.body.who as unknown[]).length).toBeGreaterThan(0)
})

test('the page of the tests leads to the benchmarks', async ({ page }) => {
  await lab(page, { runs: [] })
  await enter(page, house, '#/tests')
  await page.getByRole('button', { name: 'More', exact: true }).click()
  await page.getByRole('link', { name: 'Benchmarks' }).click()
  await expect(page.getByRole('heading', { name: 'How good, and how sure?' })).toBeVisible()
})
