import { expect, test, type Page } from '@playwright/test'
import { demo, type Demo } from './fixtures/demo.ts'
import { change, enter, fits, NEEDS, unreadable } from './fixtures/new-house.ts'

let house: Demo
test.beforeAll(async () => { house = await demo({ size: 12 }) })
test.afterAll(async () => { await house.close() })
const needs = () => ({ ...NEEDS(), total: 12 })
/** Presses the one of this id in the picture: it is found with the mouse, as anybody would. */
async function press(page: Page, id: number): Promise<void> {
  const box = (await page.locator('canvas.ewk').boundingBox())!
  for (let y = box.y + box.height - 60; y > box.y + 120; y -= 24) for (let x = box.x + 24; x < box.x + box.width - 160; x += 30) {
    await page.mouse.move(x, y)
    if (await page.locator('canvas.ewk').getAttribute('data-id') === String(id)) return page.mouse.click(x, y)
  }
  throw new Error(`${id} is not in the picture`)
}

test('the crowd says who needs you, and a press opens a card with its question', async ({ page }) => {
  await change(page, '/needs', needs)
  const sent: unknown[] = []
  await page.route('**/api/needs/p7', async (r) => { sent.push(r.request().postDataJSON()); const n = needs(); n.creatures = n.creatures.slice(1); n.count = 2; await r.fulfill({ json: { ok: true, needs: n } }) })
  const wrong = await enter(page, house.base, '#/everyone', { size: 'lab' })
  await expect(page.getByRole('heading', { name: '3 need you' })).toBeVisible()
  await expect(page.getByText('The other 9 are fine.')).toBeVisible()
  await expect(page.getByRole('link', { name: 'Go through them' })).toHaveAttribute('href', '#/morning')
  await press(page, 2)
  const card = page.getByRole('region', { name: 'Moss' })
  await expect(card.getByText('May I pause Pip for the night?')).toBeVisible()
  await expect(card.getByRole('link', { name: 'Give Moss a job' })).toHaveAttribute('href', '#/jobs/new/2')
  await card.getByRole('button', { name: 'Yes, Moss' }).click()
  await expect(card.getByText('You said yes to Moss.')).toBeVisible()
  await expect(page.getByRole('heading', { name: '2 need you' })).toBeVisible()
  expect(sent).toEqual([{ yes: true }])
  await page.keyboard.press('Escape')
  await expect(card).toBeHidden()
  expect(wrong).toEqual([])
})

test('Find opens the card of whoever is meant; one who needs nothing says what it works on', async ({ page }) => {
  await enter(page, house.base, '#/everyone', { size: 'lab' })
  await page.getByLabel('Find one').fill('ju')
  const card = page.getByRole('region', { name: 'Juno' })
  await expect(card.getByText('Works on: Sort the garden notes')).toBeVisible()
  await expect(page.getByLabel('Find one')).toBeFocused()
  await card.getByRole('button', { name: 'Close' }).click()
  await expect(page.getByLabel('Find one')).toBeFocused()
})

test('the list says the same as text, works with the keyboard alone, and gives the focus back', async ({ page }) => {
  await change(page, '/needs', needs)
  await enter(page, house.base, '#/everyone', { size: 'lab' })
  await page.getByRole('link', { name: 'List' }).press('Enter')
  await expect(page).toHaveURL(/#\/everyone\/list$/)
  const rows = page.locator('.ewr')
  await expect(rows).toHaveCount(12)
  await expect(rows.first()).toContainText('Moss')
  await expect(rows.first()).toContainText('Needs you.')
  await rows.nth(3).focus()
  await page.keyboard.press('Enter')
  await expect(page.locator('.ewc')).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(rows.nth(3)).toBeFocused()
  await page.getByRole('button', { name: 'Awake 3' }).click()
  await expect(rows).toHaveCount(3)
})

test('with nobody here it says what this place is for', async ({ page }) => {
  await change(page, '/creatures', (b) => ({ ...b, creatures: b.creatures.map((c: object) => ({ ...c, alive: false, awake: false })) }))
  await enter(page, house.base, '#/everyone', { size: 'lab' })
  await expect(page.getByRole('heading', { name: 'Nobody lives here yet' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Wake the first one' })).toHaveAttribute('href', '#/birth')
  await fits(page)
})

for (const theme of ['dark', 'light']) test(`picture and list fit every width, ${theme}`, async ({ page }) => {
  await change(page, '/needs', needs)
  await enter(page, house.base, '#/everyone', { size: 'lab', theme })
  await fits(page)
  await page.getByLabel('Find one').fill('moss')
  await expect(page.locator('.ewc')).toBeVisible()
  expect(await unreadable(page, '.ewc')).toEqual([])
  await fits(page)
  await page.getByRole('link', { name: 'List' }).click()
  await expect(page.locator('.ewr')).toHaveCount(1)
  expect(await unreadable(page, '.ewl')).toEqual([])
  await fits(page)
})

test('several are ticked in the list, and something is done with all of them', async ({ page }) => {
  await change(page, '/needs', needs)
  const sent: any[] = []
  await page.route('**/api/many', async (r) => { sent.push(r.request().postDataJSON()); await r.fulfill({ json: { ok: true, results: r.request().postDataJSON().steps.map((s: any) => ({ creature: s.creature, ok: true })), undo: [] } }) })
  const wrong = await enter(page, house.base, '#/everyone/list', { size: 'lab' })
  await page.getByRole('checkbox', { name: 'Tick Moss' }).check()
  await page.getByRole('checkbox', { name: 'Tick Pip' }).check()
  const all = page.getByRole('group', { name: 'All that are ticked' })
  await expect(all).toContainText('2 ticked')
  await expect(all.getByRole('link', { name: 'Plan their day' })).toHaveAttribute('href', '#/daymany/2%2C3')
  await all.getByRole('button', { name: 'Pause' }).click()
  await expect(all).toHaveCount(0)
  expect(sent).toEqual([{ steps: [{ creature: 2, do: 'pause' }, { creature: 3, do: 'pause' }] }])
  await page.getByRole('searchbox').or(page.getByPlaceholder('Name or skill')).first().fill('zzz')
  await expect(page.getByText('Nobody has that name, did that lately or is good at it.')).toBeVisible()
  expect(wrong).toEqual([])
})

test('Find looks for a skill in all of them: the best first, each with what speaks for it', async ({ page }) => {
  const wrong = await enter(page, house.base, '#/everyone', { size: 'lab' })
  await page.getByLabel('Find one').fill('who is best at drawings?')
  await page.getByRole('link', { name: 'Look for who is good at it' }).click()
  const rows = page.locator('.ewr')
  await expect(page.getByText('Best first, by their jobs, tests and what they know.')).toBeVisible()
  await expect(rows.first()).toContainText('On its mind: “A drawing explains more than a paragraph.”')
  await rows.first().click()
  await expect(page.getByRole('heading', { name: 'Why it is found' })).toBeVisible()
  await expect(page.locator('.ewc')).toContainText('You can reach it')
  expect(await unreadable(page, '.ewc')).toEqual([])
  await page.keyboard.press('Escape')
  await fits(page)
  await page.getByLabel('Find one').fill('chess')
  await expect(page.getByText('Nobody has that name, did that lately or is good at it.')).toBeVisible()
  expect(wrong).toEqual([])
})

test('the order is the server’s, and who could not be looked at is said', async ({ page }) => {
  await change(page, '/skills', () => ({ found: [{ id: 3, name: 'Pip', job: true, why: [{ kind: 'did', text: 'It did one like this before.' }, { kind: 'tested', text: '8 of 10 were right.' }] }, { id: 1, name: 'Alba', job: true, why: [{ kind: 'knows', text: 'On its mind: “Contracts bore me”.' }] }], looked: 11, unread: [{ id: 'h1:2', name: 'Fern' }] }))
  await enter(page, house.base, '#/everyone/list', { size: 'lab' })
  await page.getByLabel('Find one').fill('contracts')
  await expect(page.locator('.ewr')).toHaveCount(2)
  await expect(page.locator('.ewr').first()).toContainText('Pip')
  await expect(page.getByText('Fern could not be looked at: its computer doesn’t say what it knows.')).toBeVisible()
})

test.describe('on a clock of another place', () => {
  test.use({ timezoneId: 'Asia/Tokyo' })
  test('the hours in which one can be reached are the person’s own', async ({ page }) => {
    const at = (h: number) => Date.UTC(2027, 0, 5, h), H = 3_600_000
    await page.clock.setFixedTime(at(12)) // 21:00 in Tokyo
    await change(page, '/creatures', (b) => ({ ...b, creatures: b.creatures.map((c: any) => (c.id === 2 ? { ...c, awake: false, reach: { now: false, why: 'sleep', until: at(22), onCall: false, times: [{ from: at(22), to: at(22) + 5 * H }] } } : c)) }))
    await enter(page, house.base, '#/everyone', { size: 'lab' })
    await page.getByLabel('Find one').fill('moss')
    await expect(page.locator('.ewc')).toContainText('You can reach it from 07:00 to 12:00, your time.')
    await page.locator('.ewc').getByRole('button', { name: 'Write' }).click()
    await expect(page.getByText('asleep, reads it tomorrow at 07:00 your time')).toBeVisible()
  })
})
