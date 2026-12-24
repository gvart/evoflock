import { expect, test } from '@playwright/test'
import { demo, type Demo } from './fixtures/demo.ts'
import { change, enter, fits, NEEDS, unreadable } from './fixtures/new-house.ts'

let house: Demo
test.beforeAll(async () => { house = await demo() })
test.afterAll(async () => { await house.close() })

test('each thing that waits has its own line and button; the filter shows one kind', async ({ page }) => {
  await change(page, '/needs', NEEDS)
  const wrong = await enter(page, house.base, '#/morning', { size: 'lab' })
  await expect(page.getByRole('heading', { name: '3 of 3 need you' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Sign in again, Moss' })).toHaveAttribute('href', '#/models')
  await expect(page.getByRole('link', { name: 'Look, Alba' })).toHaveAttribute('href', '#/c/1/said')
  await expect(page.getByRole('button', { name: 'It’s done, A bird house' })).toBeVisible()
  await page.getByRole('link', { name: /^Your answer/ }).click()
  await expect(page).toHaveURL(/#\/morning\/asks$/)
  await expect(page.getByRole('button', { name: 'Yes, Moss' })).toBeVisible()
  await expect(page.getByText('A port stayed open')).toBeHidden()
  expect(wrong).toEqual([])
})

test('a yes goes to the server once, and the numbers fall with its answer', async ({ page }) => {
  let needs: any = NEEDS()
  const sent: unknown[] = []
  await change(page, '/needs', () => needs)
  await page.route('**/api/needs/p7', async (r) => { sent.push(r.request().postDataJSON()); needs = NEEDS(); needs.creatures = needs.creatures.slice(1); needs.count = 2; await r.fulfill({ json: { ok: true, needs } }) })
  await enter(page, house.base, '#/morning', { size: 'lab' })
  await page.getByRole('button', { name: 'Yes, Moss' }).click()
  await expect(page.getByRole('heading', { name: '2 of 3 need you' })).toBeVisible()
  await expect(page.getByRole('status').getByText('You said yes to Moss.')).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Done just now' })).toBeVisible()
  expect(sent).toEqual([{ yes: true }])
})

test('a question is answered with one of its choices or in your own words; a refusal is said and changes nothing', async ({ page }) => {
  const sent: unknown[] = []
  await change(page, '/needs', NEEDS)
  await page.route('**/api/needs/j9', async (r) => { sent.push(r.request().postDataJSON()); await r.fulfill({ status: 409, json: { ok: false, error: 'It was answered already.', needs: NEEDS() } }) })
  await enter(page, house.base, '#/morning', { size: 'lab' })
  await page.locator('li').filter({ hasText: 'A lamp or a book?' }).getByRole('button', { name: 'Answer, Moss' }).click()
  const box = page.getByRole('dialog')
  await expect(box.getByRole('button', { name: 'A lamp' })).toBeVisible()
  await expect(box.getByRole('button', { name: 'Send the answer' })).toBeDisabled()
  await box.getByRole('textbox').fill('A book, please')
  await box.getByRole('button', { name: 'Send the answer' }).click()
  await expect(page.getByRole('alert').getByText('It was answered already.')).toBeVisible()
  await expect(page.getByRole('heading', { name: '3 of 3 need you' })).toBeVisible()
  expect(sent).toEqual([{ text: 'A book, please' }])
})

test('what one wrote can be put aside; from a host that knows no such thing it can only be answered', async ({ page }) => {
  let needs: any = NEEDS()
  const sent: unknown[] = []
  await change(page, '/needs', () => needs)
  await page.route('**/api/needs/w3-7', async (r) => { sent.push(r.request().postDataJSON()); needs = NEEDS(); needs.creatures = needs.creatures.slice(0, 2); needs.count = 2; await r.fulfill({ json: { ok: true, needs } }) })
  await enter(page, house.base, '#/morning', { size: 'lab' })
  await expect(page.getByRole('button', { name: 'Answer, Pip' })).toBeVisible()
  await page.getByRole('button', { name: 'Put aside, Pip' }).click()
  await expect(page.getByText('You put aside what Pip wrote.').first()).toBeVisible()
  await expect(page.getByRole('heading', { name: '2 of 3 need you' })).toBeVisible()
  expect(sent).toEqual([{ aside: true }])
  needs = NEEDS(); delete needs.creatures[2].reasons[0].id
  await page.reload()
  await expect(page.getByRole('button', { name: 'Answer, Pip' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Put aside, Pip' })).toHaveCount(0)
})

test('something real: a step of yours in a project is handed in from here', async ({ page }) => {
  await enter(page, house.base, '#/morning', { size: 'lab' })
  const made = await page.evaluate(async () => {
    const post = (p: string, b: object) => fetch(`/api${p}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) }).then((r) => r.json())
    const p = (await post('/team-projects', { name: 'A bird house', about: 'Build a bird house.', team: [1, 2], steps: [{ title: 'Buy the wood', about: 'Two boards.', who: null }, { title: 'Draw it', about: 'On paper.', who: 1 }] })).project
    return p && post(`/team-projects/${p.id}/start`, { plan: p.plan })
  })
  expect(made?.ok ?? made, JSON.stringify(made)).toBeTruthy()
  await page.reload()
  await page.locator('#page h1').waitFor()
  await page.locator('li').filter({ hasText: 'Buy the wood' }).getByRole('button', { name: /^It’s done/ }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'It’s done' }).click()
  await expect(page.locator('.mli').first().getByText('Buy the wood')).toBeHidden()
  await expect(page.getByRole('heading', { name: 'Done just now' })).toBeVisible()
})

test('ticked ones are paused together, with Undo', async ({ page }) => {
  await change(page, '/needs', NEEDS)
  await enter(page, house.base, '#/morning', { size: 'lab' })
  await page.getByLabel('Tick Alba').check()
  await page.getByLabel('Tick Pip').check()
  await expect(page.getByText('2 ticked')).toBeVisible()
  await page.getByRole('button', { name: 'Pause', exact: true }).click()
  await expect(page.locator('.cxt')).toContainText('2 of them')
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(page.getByText('Taken back.')).toBeVisible()
})

test('nobody is called fine while something could not be looked at', async ({ page }) => {
  await change(page, '/needs', () => ({ ...NEEDS(), creatures: [], others: [], count: 0, unseen: [{ what: 'jobs', why: 'unreadable' }] }))
  await enter(page, house.base, '#/morning', { size: 'lab' })
  await expect(page.getByRole('heading', { name: 'Nobody asked for you' }).first()).toBeVisible()
  await expect(page.getByText('Can’t be asked just now: jobs').first()).toBeVisible()
  await expect(page.getByText(/are fine/)).toHaveCount(0)
})

for (const theme of ['dark', 'light']) test(`it fits every width and can be read, ${theme}`, async ({ page }) => {
  await change(page, '/needs', NEEDS)
  await enter(page, house.base, '#/morning', { size: 'lab', theme })
  expect(await unreadable(page)).toEqual([])
  await fits(page)
})
