// A home with a few agents: each is a card with its day, how it does in tests and what can be done about it.
import { expect, test, type Page } from '@playwright/test'
import { demo, type Demo } from './fixtures/demo.ts'
import { change, enter, fits, NEEDS, unreadable } from './fixtures/new-house.ts'

let house: Demo
test.beforeAll(async () => { house = await demo({ size: 4 }) })
test.afterAll(async () => { await house.close() })
const PLAN = [['00:00', '07:00', 'sleep'], ['07:00', '18:00', 'work'], ['18:00', '00:00', 'rest']].map(([start, end, kind]) => ({ start, end, kind }))
const card = (page: Page, name: string) => page.getByRole('list', { name: 'Agents' }).getByRole('article', { name })
async function full(page: Page): Promise<void> {
  const at = Date.now(), own = (more: object) => () => ({ ok: true, own: { model: null, tests: [], now: null, waits: [], benched: [], tested: [], ...more } })
  await change(page, '/society/works', (b) => ({ ...b, creatures: b.creatures.map((c: any) => ({ ...c, day: { zone: 'Etc/UTC', onCall: c.creatureId === 4, parts: c.creatureId === 3 ? [{ start: '00:00', end: '00:00' }] : PLAN } })) }))
  await change(page, '/trials/of/1', own({ benched: [{ id: 'core-2', name: 'Core, harder', word: 'better', adds: 9, low: 3, high: 15, points: 75, method: 2, model: 'claude/sonnet', at }] }))
  await change(page, '/trials/of/3', own({ tested: [{ test: 'gap-1', name: 'Admits a gap', now: { right: 7, of: 10, at }, before: { right: 4, of: 10, at: at - 9 }, change: { word: 'better' } }] }))
}

test('each is a card: its day, what it adds to its model, and what can be done; no crowd', async ({ page }) => {
  await full(page)
  await change(page, '/needs', () => { const n = NEEDS(); return { ...n, creatures: n.creatures.filter((r) => r.id === 2).map((r) => ({ ...r, reasons: r.reasons.slice(1) })), count: 1 } })
  const sent: unknown[] = []
  await page.route('**/api/needs/p7', async (r) => { sent.push(r.request().postDataJSON()); await r.fulfill({ json: { ok: true, needs: NEEDS() } }) })
  const wrong = await enter(page, house.base, '#/agents')
  await expect(page.getByText('4 agents, 1 awake')).toBeVisible()
  await expect(page.locator('canvas.ewk')).toHaveCount(0)
  await expect(page.getByRole('list', { name: 'Agents' }).getByRole('article')).toHaveCount(4)
  const alba = card(page, 'Alba')
  await expect(alba.locator('.hrs > .sleep')).toHaveCount(7)
  await expect(alba).toContainText('+9 points')
  await expect(alba).toContainText('give or take 6, Core, harder')
  // points alone say nothing
  await expect(alba).not.toContainText('75')
  await expect(alba.getByRole('link', { name: 'Give Alba a job' })).toHaveAttribute('href', '#/jobs/new/1')
  await expect(alba.getByRole('link', { name: 'Open Alba' })).toHaveAttribute('href', '#/c/1')
  await expect(card(page, 'Pip')).toContainText('7 of 10')
  await expect(card(page, 'Pip')).toContainText('4 of 10 before')
  await expect(card(page, 'Pip')).toContainText('Its day has no plan')
  await expect(card(page, 'Rook')).toContainText('it wakes when you write to it')
  await expect(card(page, 'Rook')).toContainText('Not tested yet.')
  // who needs you is the first, and is answered on its card
  const first = page.getByRole('list', { name: 'Agents' }).getByRole('article').first()
  await expect(first).toContainText('May I pause Pip for the night?')
  await first.getByRole('button', { name: 'Yes, Moss' }).click()
  await expect.poll(() => sent).toEqual([{ yes: true }])
  expect(wrong).toEqual([])
})

test('looking for one and choosing several turn the cards into lines, and back', async ({ page }) => {
  const wrong = await enter(page, house.base, '#/agents')
  await page.getByLabel('Find one').fill('mo')
  await expect(page.locator('.agr > li').first()).toContainText('Moss')
  await expect(page.getByLabel('Find one')).toBeFocused()
  await page.getByLabel('Find one').fill('')
  await expect(card(page, 'Moss')).toBeVisible()
  await page.getByRole('button', { name: 'Choose several' }).click()
  await expect(page.getByRole('checkbox')).toHaveCount(4)
  await page.getByRole('button', { name: 'Choose several' }).click()
  await expect(card(page, 'Moss')).toBeVisible()
  expect(wrong).toEqual([])
})

test('the one that looks after the home is a line under the others', async ({ page }) => {
  await change(page, '/creatures', (b) => ({ ...b, creatures: b.creatures.map((c: any) => (c.id === 4 ? { ...c, home: true } : c)) }))
  await enter(page, house.base, '#/agents')
  await expect(page.getByRole('list', { name: 'Agents' }).getByRole('article')).toHaveCount(3)
  await expect(page.getByRole('list', { name: 'Looks after the home' }).getByRole('listitem')).toContainText('Rook')
})

for (const theme of ['dark', 'light']) test(`the cards fit every width and can be read, ${theme}`, async ({ page }) => {
  await full(page)
  await change(page, '/needs', () => { const n = NEEDS(); return { ...n, creatures: n.creatures.filter((r) => r.id === 2), count: 1 } })
  await enter(page, house.base, '#/agents', { theme })
  await expect(card(page, 'Alba')).toContainText('+9 points')
  expect(await unreadable(page, '.ag')).toEqual([])
  await fits(page)
})
