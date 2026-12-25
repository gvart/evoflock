import { expect, test } from '@playwright/test'
import { demo, type Demo } from './fixtures/demo.ts'
import { api, enter, open, sound } from './fixtures/team-pages.ts'

let house: Demo
test.beforeAll(async () => { house = await demo() })
test.afterAll(async () => { await house.close() })

const grown = (o: object) => ({ body: { sign: 'explorer', shape: 'maker', second: null, glow: null }, stage: 2, night: 12, lead: 'friend', marks: [], last: null, kept: 0, next: { what: 'second', nights: 4 }, ...o })

test('each body says how far it is and what comes next', async ({ page }) => {
  await page.route('**/api/society/evolution', (r) => r.fulfill({ json: { rules: { who: 'ask', pace: 'normal' }, creatures: [{ creatureId: 1, evolution: grown({}) }, { creatureId: 2, evolution: grown({ next: null, last: { at: 5, what: 'shape', to: 'maker', why: 'clear', taken: null } }) }, { creatureId: 3, evolution: null }] } }))
  const wrong = await enter(house, page, '#/evolution'), at = (name: string) => page.locator('.evc').filter({ hasText: name })
  await expect(at('Alba')).toContainText('Next: a second sign, in about four nights')
  await expect(at('Alba').getByRole('img', { name: '2 of 4 changes' })).toBeVisible()
  await expect(at('Moss')).toContainText('It wants a shape. Yes or no?')
  await expect(at('Moss')).toHaveAttribute('href', '#/access/log')
  await expect(at('Pip')).toContainText('It grows from its first night on')
  await sound(page)
  await open(page, '#/evolution/rules')
  // eight sides, the second shape of each, four glows, three marks, and the eight patterns it can be born with
  await expect(page.locator('.gal > div')).toHaveCount(31)
  await expect(page.locator('.gal > div').filter({ hasText: 'Tulip' })).toContainText("Daring's other shape")
  await expect(page.getByRole('heading', { name: 'What it is born with' })).toBeVisible()
  await expect(page.locator('.gal > div').filter({ hasText: 'Freckles' })).toBeVisible()
  await sound(page)
  expect(wrong).toEqual([])
})

test('one that keeps its body for good says so', async ({ page }) => {
  await page.route('**/api/society/evolution', (r) => r.fulfill({ json: { rules: { who: 'itself', pace: 'normal' }, creatures: [{ creatureId: 1, evolution: grown({ next: null, stays: true }) }] } }))
  await enter(house, page, '#/evolution')
  await expect(page.locator('.evc').filter({ hasText: 'Alba' })).toContainText('Keeps this body for good')
})

test('the rules are changed for everyone, and kept', async ({ page }) => {
  await enter(house, page, '#/evolution')
  await page.getByRole('link', { name: 'How it decides' }).click()
  await expect(page.getByRole('heading', { name: 'How a body grows' })).toBeVisible()
  await expect(page.getByText('about day 3, 10, 23 and 38.')).toBeVisible()
  await page.getByLabel('Slow').check()
  await expect(page.getByText('about day 6, 17, 43 and 69.')).toBeVisible()
  await expect(page.getByLabel('Ask me each time')).toBeEnabled()
  await page.getByLabel('Ask me each time').check()
  await expect.poll(() => api(page, '/society/evolution').then((r) => r.rules)).toEqual({ who: 'ask', pace: 'slow' })
  await expect(page.getByLabel('Never: each keeps its body')).toBeEnabled()
  await page.getByLabel('Never: each keeps its body').check()
  await expect.poll(() => api(page, '/society/evolution').then((r) => r.rules.who)).toBe('never')
  await open(page, '#/evolution')
  await expect(page.locator('.evc').first()).toContainText(/Keeps its body, as everyone here does|grows from its first night/)
  await open(page, '#/evolution/rules')
  await expect(page.getByLabel('Slow')).toBeChecked()
  await expect(page.getByLabel('Never: each keeps its body')).toBeChecked()
  await sound(page)
})
