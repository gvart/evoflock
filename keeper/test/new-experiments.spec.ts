import { expect, test } from '@playwright/test'
import { readTask } from '../src/task-try.ts'
import { demo, type Demo } from './fixtures/demo.ts'
import { enter, estimate, lab, looksRight } from './fixtures/lab-page.ts'
import { lisbon, sees, tries, water } from './fixtures/lab-tries.ts'

let house: Demo
test.beforeAll(async () => { house = await demo() })
test.afterAll(() => house.close())

test('two ways are set up, read back and started', async ({ page }) => {
  await lab(page)
  const t = await tries(page, { list: [lisbon(), water({ state: 'running', days: 2, now: 'noon' })] }), wrong = await enter(page, house, '#/experiments'), p = page.locator('#page')
  await expect(p.getByRole('heading', { level: 2 })).toHaveText('Try it two ways, and keep the better one')
  await sees(page, 'Only one thing is different: how they are told to work.')
  await looksRight(page, 'experiments')
  await page.setViewportSize({ width: 1440, height: 900 })
  // somebody less on one side is a second difference, and the page can undo it
  await p.getByRole('button', { name: 'Take Pip out of B' }).click()
  await sees(page, 'Two things are different now: how many do it and how they are told to work.')
  await p.getByRole('button', { name: 'Same creatures on both sides' }).click()
  await sees(page, 'Only one thing is different')
  await p.getByRole('button', { name: 'A new one' }).click()
  await p.getByRole('button', { name: /Careful/ }).click()
  await p.getByLabel('Something else that counts').fill('It rains on no day')
  await page.keyboard.press('Enter')
  await p.getByRole('button', { name: 'Take out: All seven days have a plan' }).click()
  await p.getByRole('button', { name: 'Read the plan first' }).click()
  await sees(page, 'Better means: “It costs less than $600”, “It rains on no day”.')
  await p.getByRole('combobox', { name: 'How often' }).click()
  await page.getByRole('option', { name: 'Six times, to be surer' }).click()
  await p.getByRole('button', { name: 'Start', exact: true }).click()
  await expect(page).toHaveURL(/experiments\/1$/)
  const { set, times, start } = t.sent.at(-1)!.body as { set: Record<string, unknown>; times: number; start: boolean }, read = readTask(set, 1)
  expect([times, start, read.sides[0].way, read.sides[1].way, read.sides[0].who.length, read.better]).toEqual([6, true, 'Alba leads', 'Nobody leads', 4, ['It costs less than $600', 'It rains on no day']])
  expect(wrong).toEqual([])
})

test('one alone against three: the names are only names, and too little money is said first', async ({ page }) => {
  await lab(page)
  const t = await tries(page, { list: [lisbon()], estimate: estimate({ about: 6, fits: false, short: 'lab' }) }), wrong = await enter(page, house, '#/experiments'), p = page.locator('#page')
  await p.getByRole('button', { name: 'Alone, or together?' }).click()
  await sees(page, 'Only one thing is different: how many do it.')
  await expect(p.getByLabel('Way A: how they work')).toHaveAttribute('placeholder', 'Alba alone')
  await p.getByRole('button', { name: 'Start', exact: true }).click()
  await expect(page.getByRole('dialog')).toContainText('It costs about $6, and $4 is left today.')
  await page.getByRole('button', { name: 'Start, and wait when it is empty' }).click()
  await expect(page).toHaveURL(/experiments\/1$/)
  const b = t.sent.at(-1)!.body as { set: { sides: { name: string; way?: string }[] }; wait: boolean }
  expect([b.wait, b.set.sides[0], b.set.sides[1]!.name, b.set.sides[1]!.way]).toEqual([true, { name: 'Alba alone', who: [{ creature: 1 }] }, 'Alba, Moss and Pip together', undefined])
  expect(wrong).toEqual([])
})

test('it is watched, stopped, and its end is shown', async ({ page }) => {
  await lab(page)
  const t = await tries(page, { list: [lisbon({ state: 'running', rounds: 2 })] }), wrong = await enter(page, house, '#/experiments/1'), p = page.locator('#page')
  await expect(p.getByRole('region', { name: 'Side A, Moss leads' })).toContainText('Too expensive. We leave it out.')
  await looksRight(page, 'experiment-run')
  await page.setViewportSize({ width: 1440, height: 900 })
  await p.getByRole('button', { name: /^Round 1/ }).click()
  await sees(page, 'What happened in round 1')
  await p.getByRole('button', { name: 'Stop it' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Stop it' }).click()
  await expect.poll(() => t.sent.at(-1)?.path).toBe('/1/stop')
  t.list = [lisbon()]
  await p.getByRole('button', { name: 'See which was better' }).click()
  await expect(p.getByRole('heading', { level: 2 })).toHaveText('This time “Moss leads” was better.')
  expect(wrong).toEqual([])
})

test('what came of it, the new one is kept, and more runs make it surer', async ({ page }) => {
  await lab(page)
  const t = await tries(page, { list: [lisbon()] }), wrong = await enter(page, house, '#/experiments/1'), p = page.locator('#page')
  await sees(page, 'One run can be luck')
  await expect(p).not.toContainText('not just luck')
  await sees(page, '$710 in all')
  await p.getByRole('button', { name: 'Read the whole paper' }).first().click()
  await looksRight(page, 'experiment-end')
  await page.setViewportSize({ width: 1440, height: 900 })
  await p.getByRole('button', { name: 'Keep Fern, the new one' }).click()
  await expect.poll(() => t.sent.at(-1)).toEqual({ method: 'POST', path: '/1/keep', body: { side: 0, n: 3, name: 'Fern' } })
  await p.getByRole('button', { name: 'Run it 5 more times' }).click()
  await expect.poll(() => t.sent.at(-1)).toEqual({ method: 'POST', path: '/1/again', body: { times: 5, start: true } })
  t.list = [lisbon({ more: [0, 0, 0, 1, 0] })]
  await expect(p.getByRole('heading', { level: 2 })).toHaveText('Probably “Moss leads” is better.', { timeout: 20_000 })
  await expect(p.getByRole('img', { name: '5 for A, 1 for B, 0 about the same' })).toBeVisible()
  expect(wrong).toEqual([])
})

test('stopped early, or not compared: it says so and does not guess', async ({ page }) => {
  await lab(page)
  const t = await tries(page, { list: [lisbon({ state: 'stopped', rounds: 1 }), lisbon({ id: 3, state: 'failed', why: 'The two results could not be compared: no answer.' })] }), wrong = await enter(page, house, '#/experiments/1'), p = page.locator('#page')
  await expect(p.getByRole('heading', { level: 2 })).toHaveText('Too early to say')
  await expect(p.getByText('Do it this way for real')).toHaveCount(0)
  await page.goto(`${house.base}/new/#/experiments/3`)
  await p.getByRole('button', { name: 'Compare them again' }).click()
  await expect.poll(() => t.sent.at(-1)?.path).toBe('/3/compare')
  expect(wrong).toEqual([])
})

test('the house’s own answers are enough to draw both forms', async ({ page }) => {
  const wrong = await enter(page, house, '#/experiments'), p = page.locator('#page')
  await sees(page, 'Nothing yet. What comes out of an experiment is kept here.')
  await page.goto(`${house.base}/new/#/village`)
  await expect(p.getByRole('heading', { name: 'Do they share when there isn’t enough?' })).toBeVisible()
  await expect(p.getByRole('button', { name: 'Alba', exact: true })).toHaveAttribute('aria-pressed', 'true')
  expect(wrong).toEqual([])
})

test('the better way is given to the real ones, after a question that says what is different', async ({ page }) => {
  await lab(page)
  await tries(page, { list: [lisbon()] })
  const sent: Record<string, unknown>[] = [], wrong = await enter(page, house, '#/experiments/1')
  await page.route('**/api/team-projects', async (r) => {
    if (r.request().method() !== 'POST') return r.continue()
    const b = r.request().postDataJSON() as Record<string, unknown>
    sent.push(b)
    await (b.namesOk ? r.fulfill({ json: { ok: true, project: { id: 7 } } }) : r.fulfill({ status: 409, json: { ok: false, error: 'somebody there does not know Pip', needs: 'names', names: ['Pip'] } }))
  })
  await page.getByRole('button', { name: 'Do it this way for real' }).click()
  await expect(page.getByRole('dialog')).toContainText('Give this to Alba, Moss and Pip?')
  await expect(page.getByRole('dialog')).toContainText('Moss leads, and makes the plan first. Fern was new and was not kept.')
  expect(sent).toEqual([])
  await page.getByRole('button', { name: 'Give it to them' }).click()
  await page.getByRole('button', { name: 'Send it' }).click()
  await expect(page).toHaveURL(/#\/projects\/7$/)
  expect([sent.length, sent[1]!.team, sent[1]!.lead, sent[1]!.namesOk]).toEqual([2, [1, 2, 3], 2, true])
  expect(String(sent[1]!.about)).toContain('How to do it: Moss leads')
  expect(wrong.filter((w) => !/409|404/.test(w))).toEqual([])
})
