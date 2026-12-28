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

test('an agent that is still a file stands among the drafts by itself, and its card in Talk opens it there', async ({ page }) => {
  const room = work.says(2, 'Here is somebody who checks results.', [{ name: 'Juno.genome', text: JUNO }, { name: 'odd.genome', text: 'nothing of the kind' }])
  const wrong = await enter(page, `#/talk/${room}`)
  const card = page.locator('#page .dfc')
  await expect(card).toHaveCount(1)
  await expect(card).toContainText('Draft')
  await expect(card).toContainText('You check the results of others.')
  await expect(card).toContainText('in the side menu, under Agents and in the Lab')
  await expect(page.locator('#page .mcd').filter({ hasText: 'odd.genome' })).toBeVisible()
  await card.scrollIntoViewIfNeeded()
  if (process.env.PICS) await page.screenshot({ path: `${process.env.PICS}/draft.png` })
  await card.getByRole('link', { name: 'Open Juno' }).click()
  await expect(page).toHaveURL(/#\/draft\/[0-9a-f]{16}$/)
  await expect(page.locator('#page')).toContainText('Read the whole result first.')
  await expect(page.locator('#page .dr-wake')).toContainText('This draft doesn’t say what it needs.')
  if (process.env.PICS) await page.screenshot({ path: `${process.env.PICS}/draft-silent.png` })
  // the file is still to be had, and is laid in the lab only once
  for (let i = 0; i < 2; i++) { const saved = page.waitForEvent('download'); await page.getByRole('button', { name: 'Save it as a file' }).click(); expect((await saved).suggestedFilename()).toBe('Juno.genome') }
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

test('a team that an agent proposes is one card: who lives here, who is on evoflock.com, and who is a draft', async ({ page }) => {
  const team = JSON.stringify({ format: 'evoflock-team', v: 1, members: [{ name: 'Alba', does: 'Leads it and checks every part', from: 'here' }, { name: 'Vesper', does: 'Reads the script aloud', from: 'site', ref: '@ada/vesper' }, { name: 'Juno', does: 'Checks the result', from: 'draft', file: 'Juno.genome' }, { name: 'Ghost', does: 'Nothing', from: 'here' }, { name: '', does: 'x', from: 'here' }] })
  const room = work.says(2, 'For the video I would take these.', [{ name: 'team.team', text: team }, { name: 'Juno.genome', text: JUNO }, { name: 'odd.team', text: '{}' }])
  const wrong = await enter(page, `#/talk/${room}`)
  const card = page.locator('#page .tmc')
  await expect(card).toHaveCount(1)
  await expect(card.getByRole('listitem')).toHaveText([/Alba\s*Lives here\s*Leads it and checks every part/, /Vesper\s*On evoflock\.com\s*Reads the script aloud/, /Juno\s*Draft\s*Checks the result\s*Open it on its card here\./, /Ghost\s*Not here/])
  await expect(card.getByRole('link', { name: 'Look at it' })).toHaveAttribute('href', '#/agent/%40ada/vesper')
  await expect(page.locator('#page .dfc').filter({ hasText: 'Open Juno' }).last()).toBeVisible()
  await expect(page.locator('#page .mcd').filter({ hasText: 'odd.team' })).toBeVisible()
  expect(wrong).toEqual([])
})

test('what it is for stands under every name, and is changed on the page of a draft and in the settings of an agent', async ({ page }) => {
  const room = work.says(2, 'Once more.', [{ name: 'Juno.genome', text: JUNO }]), wrong = await enter(page, `#/talk/${room}`), menu = page.getByRole('navigation', { name: 'Main' }), here = page.locator('#page')
  await expect(here.locator('.dfc').last()).toBeVisible()
  // the menu asks for drafts now and then
  await page.goto(`${house.base}/#/agents`)
  await page.reload()
  await expect(menu.getByRole('link', { name: /^Moss\W.*Other$/ })).toBeVisible()
  await menu.getByRole('link', { name: /^Juno\s*, a draft\.\s*Other$/ }).click()
  await here.getByRole('combobox', { name: 'What Juno is for: Other' }).click()
  await page.getByRole('option', { name: 'Reading and research' }).click()
  await expect(menu.getByRole('link', { name: /^Juno\s*, a draft\.\s*Reading and research$/ })).toBeVisible()
  await expect(here.getByRole('combobox', { name: 'What Juno is for: Reading and research' })).toBeVisible()
  await page.goto(`${house.base}/#/c/2`)
  await here.getByRole('link', { name: 'Moss is for: Other. Change it' }).click()
  await here.getByRole('combobox', { name: 'What Moss is for: Other' }).click()
  await page.getByRole('option', { name: 'Home and family' }).click()
  await expect(menu.getByRole('link', { name: /^Moss\W.*Home and family$/ })).toBeVisible()
  await page.goto(`${house.base}/#/agents`)
  await expect(here.locator('.agr .ppz', { hasText: 'Home and family' })).toHaveCount(1)
  // on a phone nothing is wider than the window
  await page.setViewportSize({ width: 390, height: 844 })
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  expect(wrong).toEqual([])
})
