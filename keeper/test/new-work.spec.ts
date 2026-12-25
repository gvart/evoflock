// The page Work: jobs, the steps of projects and what begins by itself in one list; and a job for one, for several or for a team.
import { expect, test, type Page } from '@playwright/test'
import { demo, DEMO_PASSWORD, type Demo } from './fixtures/demo.ts'
import { sideways, small, weak } from './fixtures/look-checks.ts'
import { workIn } from './fixtures/work.ts'

let house: Demo, work: ReturnType<typeof workIn>
test.beforeEach(async () => { house = await demo({ size: 6 }); work = workIn(house) })
test.afterEach(async () => { await house.close() })

async function enter(page: Page, hash: string, o: { theme?: string; width?: number; height?: number } = {}): Promise<string[]> {
  const wrong: string[] = []
  await page.setViewportSize({ width: o.width ?? 1440, height: o.height ?? 900 })
  await page.addInitScript((t) => { if (t) localStorage.setItem('theme', t) }, o.theme)
  await page.goto(`${house.base}/${hash}`)
  await page.getByLabel('Password').waitFor()
  page.on('pageerror', (e) => wrong.push(String(e)))
  page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) wrong.push(m.text()) })
  await page.getByLabel('Password').fill(DEMO_PASSWORD)
  await page.keyboard.press('Enter')
  await page.locator('#page h1').waitFor()
  return wrong
}
async function choose(page: Page, name: string, option: string): Promise<void> {
  await page.locator('#page').getByRole('combobox', { name: new RegExp(`^${name}`) }).click()
  await page.getByRole('option', { name: option, exact: true }).click()
}
const what = (page: Page) => page.getByLabel('What should be done?')
const row = (page: Page, name: string | RegExp) => page.locator('.wkr').filter({ hasText: name })
const box = (page: Page, name: string) => page.locator('.wkg').filter({ has: page.getByRole('heading', { name: new RegExp(`^${name}`) }) })
/** One of everything: a question, a result, work that goes on, one for later, a plan that waits, a project that runs. */
function busy() {
  const j = (text: string, who: number, more = {}) => work.jobs.give({ text, who, ...more }).id
  const asks = j('Review the data model', 1); work.job(1, 'take'); work.job(1, 'ask', { text: 'Which database?', options: ['Staging', 'Production'] })
  const ready = j('Compare three hotels', 2); work.job(2, 'take'); work.job(2, 'hand_in', { text: 'The second one.' }); work.cost(ready, 0.18, true)
  j('Look for flaky tests', 3); work.job(3, 'take'); work.job(3, 'progress', { done: 4, of: 5, text: 'files' })
  j('Water the plants', 4, { when: Date.now() + 3 * 86_400_000 })
  j('Morning news in five lines', 5, { repeat: { days: ['mon'], time: '07:00', zone: 'UTC' } })
  const steps = [{ title: 'Read how it works', who: 'Moss', after: [], minutes: 20 }, { title: 'Build the flow', who: 'Pip', after: [1], minutes: 40 }]
  const make = (name: string) => { const { id } = work.projects.create({ name, about: name, team: [1, 2, 3], lead: 1, most: 10 }); work.step(1, 'plan', { project: id, gives: 'It runs', steps }); return id }
  const plan = make('Docs in German'), run = make('Checkout rewrite')
  work.projects.start(run); work.step(2, 'take', { project: run, step: 1 })
  return { asks, ready, plan, run, step: work.projects.get(run).steps[1]!.id }
}

test('without any work the page says what it is for, and an example is given by keyboard', async ({ page }) => {
  const wrong = await enter(page, '#/jobs')
  await expect(page).toHaveURL(/#\/work$/)
  await expect(page.getByRole('heading', { name: 'Work', level: 1 })).toBeVisible()
  await expect(page.locator('.wkp')).toHaveCount(0)
  await page.getByRole('button', { name: 'Find a train to Hamburg on Friday' }).press('Enter')
  await expect(page.getByText(/^\w+ would take it\./)).toBeVisible()
  await choose(page, 'Who does it', 'Moss')
  await what(page).press('Control+Enter')
  await expect(row(page, /train to Hamburg/)).toContainText('On its list')
  await expect(what(page)).toHaveValue('')
  await expect(what(page)).toBeFocused()
  expect(work.jobs.list().map((j) => j.who.id)).toEqual([2])
  expect(wrong).toEqual([])
})

test('everything is in one list: by project, by agent or by state, and each leads to its page', async ({ page }) => {
  const { asks, ready, plan, run, step } = busy()
  const wrong = await enter(page, '#/projects')
  await expect(page.getByText('2 going on. 2 wait for you. 1 ready to look at.')).toBeVisible()
  // the menu says the same: what waits is in the Inbox, and only the result is new under Work.
  // the house of this test has one more thing for the Inbox, which is no work
  await page.goto(page.url().replace(/#.*/, '#/inbox'))
  await expect(page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: /^Work/ })).toContainText('1 new')
  await expect(page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: /^Inbox/ })).toHaveText('Inbox, 3 waiting')
  await page.goto(page.url().replace(/#.*/, '#/work'))
  // while one page goes and the other comes, both are there
  await expect(page.locator('#page > .body')).toHaveCount(1)
  await expect(box(page, 'Single jobs').locator('.wkr')).toHaveCount(4)
  await expect(row(page, 'Review the data model')).toContainText('Your answer')
  await expect(row(page, 'Compare three hotels')).toContainText('Look at the result')
  await expect(row(page, 'Compare three hotels')).toContainText('$0.18')
  await expect(row(page, 'flaky tests')).toContainText('80% done')
  await expect(box(page, 'By themselves').locator('.wkr')).toContainText('Every Monday')
  await expect(box(page, 'Docs in German').locator('.wkr')).toContainText('Your yes, 2 steps')
  await expect(row(page, 'Build the flow')).toContainText('After “Read how it works”')
  expect(await page.locator('.wkr').evaluateAll((l) => l.map((e) => e.getAttribute('href')))).toEqual(expect.arrayContaining([`#/jobs/${asks}`, `#/jobs/${ready}`, `#/projects/${plan}`, `#/projects/${run}/${step}`]))
  // which of them
  const show = page.getByRole('group', { name: 'What to show' })
  await show.getByRole('button', { name: /^Waits for you/ }).click()
  await expect(page.locator('.wkr')).toHaveCount(2)
  await show.getByRole('button', { name: /^Ready/ }).click()
  await expect(page.locator('.wkr')).toHaveText([/Compare three hotels/])
  await show.getByRole('button', { name: /^Done/ }).click()
  await expect(page.getByText('Nothing is done yet.')).toBeVisible()
  await show.getByRole('button', { name: /^All/ }).click()
  // sorted another way, and that is kept
  await page.getByRole('button', { name: 'By agent' }).click()
  await expect(box(page, 'Moss').locator('.wkr')).toHaveCount(3)
  await page.getByRole('button', { name: 'By state' }).click()
  await expect(page.locator('.wkg h2 .el')).toHaveText(['Waits for you', 'Ready', 'Going on', 'Planned'])
  const fold = page.getByRole('button', { name: /^Planned \d thing/ })
  await fold.click()
  await expect(fold).toHaveAttribute('aria-expanded', 'false')
  await page.reload()
  await expect(fold).toHaveAttribute('aria-expanded', 'false')
  await page.getByRole('button', { name: 'By project' }).click()
  await row(page, 'Build the flow').click()
  await expect(page.getByRole('region', { name: 'The step you chose' })).toContainText('Build the flow')
  await page.locator('#page').getByRole('link', { name: 'Work', exact: true }).click()
  await row(page, 'Compare three hotels').click()
  await page.getByRole('button', { name: 'Good, thanks' }).click()
  await page.locator('#page').getByRole('link', { name: 'Work', exact: true }).click()
  await expect(row(page, 'Compare three hotels')).toContainText('Done')
  expect(wrong).toEqual([])
})

test('what was done before today does not stand in the way, and is still found', async ({ page }) => {
  busy()
  await page.route('**/api/jobs', async (r) => { const response = await r.fetch(); if (!response.ok()) return r.fulfill({ response }); const b = await response.json(), old = Date.now() - 3 * 86_400_000; b.jobs.push(...Array.from({ length: 70 }, (_, i) => ({ ...b.jobs.at(-1), id: 900 + i, text: `Old job ${i}`, state: 'good', group: 'done', repeat: null, series: null, run: { ...b.jobs.at(-1).run, since: old - i, endedAt: old - i, fresh: false } }))); await r.fulfill({ response, json: b }) })
  await enter(page, '#/work')
  await expect(row(page, 'Review the data model')).toBeVisible()
  await expect(row(page, 'Old job')).toHaveCount(0)
  await page.getByRole('button', { name: '70 things done before today' }).click()
  await expect(row(page, 'Old job')).toHaveCount(60)
  await page.getByRole('button', { name: 'Show all 70' }).click()
  await expect(row(page, 'Old job')).toHaveCount(70)
})

test('several who are ticked each get the job, or none does', async ({ page }) => {
  const wrong = await enter(page, '#/agents')
  for (const n of ['Alba', 'Moss', 'Pip']) await page.getByRole('checkbox', { name: `Tick ${n}` }).check()
  await page.getByRole('group', { name: 'All that are ticked' }).getByRole('link', { name: 'Give a job' }).click()
  const who = page.getByRole('group', { name: 'Who gets it' })
  await expect(who.getByRole('button', { pressed: true })).toHaveText(['Alba', 'Moss', 'Pip'])
  await who.getByRole('button', { name: 'Pip' }).click()
  await expect(page.getByText('so you get 2 results to compare.')).toBeVisible()
  await what(page).fill('Name the new boat')
  await page.getByRole('button', { name: 'Give it to 2' }).click()
  await expect(row(page, 'Name the new boat')).toHaveCount(2)
  await expect(page).toHaveURL(/#\/work$/)
  await expect(who).toHaveCount(0)
  expect(work.jobs.list().map((j) => j.who.id).sort()).toEqual([1, 2])
  // many at once cost much, so that is asked about
  await page.evaluate(() => { location.hash = '#/jobs/new/1,2,3,4,5,6' })
  await what(page).fill('Count the birds')
  await page.getByRole('button', { name: 'Give it to 6' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Not yet' }).click()
  expect(work.jobs.list()).toHaveLength(2)
  await page.getByRole('button', { name: 'Make them a team instead' }).click()
  await expect(page.getByRole('group', { name: 'The team' }).getByRole('button', { pressed: true })).toHaveCount(6)
  expect(wrong).toEqual([])
})

test('words that come with the address are in the form', async ({ page }) => {
  await enter(page, `#/jobs/new/fit/${encodeURIComponent('Is 50% of a/b enough?')}`)
  await expect(what(page)).toHaveValue('Is 50% of a/b enough?')
  await expect(page.getByRole('combobox', { name: /^Who does it/ })).toHaveText('Whoever fits best')
})

for (const theme of ['dark', 'light']) test(`everything fits and can be read at each width, ${theme}`, async ({ page }) => {
  busy()
  work.jobs.give({ text: 'Find five quiet hotels in Porto for the second week of May, not too far from the river', who: 2 })
  await enter(page, '#/work', { theme })
  for (const [width, height] of [[1440, 900], [1000, 760], [959, 640], [390, 844], [320, 640]] as const) {
    await page.setViewportSize({ width, height })
    for (const hash of ['#/work', '#/work/new/1,2,3', '#/work/new/team']) {
      await page.evaluate((h) => { location.hash = h }, hash)
      await expect(row(page, 'quiet hotels')).toBeVisible()
      await page.waitForTimeout(250)
      expect(await sideways(page), `${hash} at ${width}`).toBe(false)
      if (width < 960) expect(await small(page), `${hash} at ${width}`).toEqual([])
      expect(await weak(page), `${hash} at ${width}`).toEqual([])
    }
  }
})
