import { expect, test, type Page } from '@playwright/test'
import { demo, DEMO_PASSWORD, type Demo } from './fixtures/demo.ts'
import { workIn } from './fixtures/work.ts'

let house: Demo, work: ReturnType<typeof workIn>
test.beforeAll(async () => { house = await demo(); work = workIn(house) })
test.afterAll(async () => { await house.close() })

const JUNO = JSON.stringify({ format: 'evoflock-genome', v: 1, name: 'Juno', made: 1, day: null, generation: 1, genes: { self: 'You are Juno. You check the results of others.', skills: [{ text: 'Read the whole result first.', strength: 0.7, valence: 0 }] } })
async function enter(page: Page, hash: string, width = 1440, height = 900): Promise<string[]> {
  const wrong: string[] = []
  await page.setViewportSize({ width, height })
  await page.goto(`${house.base}/${hash}`)
  await page.getByLabel('Password').waitFor()
  page.on('pageerror', (e) => wrong.push(String(e)))
  page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) wrong.push(m.text()) })
  await page.getByLabel('Password').fill(DEMO_PASSWORD)
  await page.keyboard.press('Enter')
  await page.locator('#page h1').waitFor()
  return wrong
}

test('an agent that is still a file is a draft with buttons to wake it, to save it and to look inside', async ({ page }) => {
  const room = work.says(2, 'Here is somebody who checks results.', [{ name: 'Juno.genome', text: JUNO }, { name: 'odd.genome', text: 'nothing of the kind' }])
  const wrong = await enter(page, `#/talk/${room}`)
  const card = page.locator('#page .dfc')
  await expect(card).toHaveCount(1)
  await expect(card).toContainText('Draft')
  await expect(card).toContainText('Nobody lives there until you wake it')
  await expect(card).toContainText('You check the results of others.')
  await expect(page.locator('#page .mcd').filter({ hasText: 'odd.genome' })).toBeVisible()
  await expect(card.getByRole('link', { name: 'Save file' })).toHaveAttribute('download', 'Juno.genome')
  await card.scrollIntoViewIfNeeded()
  if (process.env.PICS) await page.screenshot({ path: `${process.env.PICS}/draft.png` })
  await card.getByRole('button', { name: 'Look inside' }).click()
  await expect(page.getByRole('dialog')).toContainText('Read the whole result first.')
  await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click()
  await card.getByRole('button', { name: 'Wake Juno' }).click()
  await expect(page).toHaveURL(/#\/mix\/\w+\/genome%40[a-z0-9]{12}/)
  await expect(page.locator('#page')).toContainText('Juno')
  // pressed twice, it was brought once
  expect((await page.evaluate(() => fetch('/api/genomes').then((r) => r.json()))).genomes.length).toBe(1)
  expect(wrong).toEqual([])
})

test('the card of a draft fits on a phone', async ({ page }) => {
  const room = work.says(3, 'One more.', [{ name: 'Juno.genome', text: JUNO }])
  await enter(page, `#/talk/${room}`, 390, 844)
  const card = page.locator('#page .dfc')
  await expect(card).toBeVisible()
  await expect.poll(() => card.evaluate((e) => [e.scrollWidth <= e.clientWidth, ...[...e.querySelectorAll('.btn')].map((b) => b.getBoundingClientRect().height >= 43.9)].every(Boolean))).toBe(true)
  if (process.env.PICS) await page.screenshot({ path: `${process.env.PICS}/draft-phone.png` })
})
