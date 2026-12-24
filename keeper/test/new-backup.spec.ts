// Saving a whole house in Settings, and starting a new one from the file: two real houses, and one file between them.
import { expect, test, type Page } from '@playwright/test'
import { existsSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { demo, DEMO_PASSWORD, type Demo } from './fixtures/demo.ts'
import { sideways, small, weak } from './fixtures/look-checks.ts'

const SECRET = 'four words are enough'
let open: Demo[] = []
test.afterEach(async () => { for (const d of open.splice(0)) await d.close() })
async function house(size: number): Promise<Demo> { const d = await demo({ size }); open.push(d); return d }

async function enter(page: Page, d: Demo, hash: string, o: { width?: number; theme?: string } = {}): Promise<string[]> {
  const wrong: string[] = []
  await page.setViewportSize({ width: o.width ?? 1440, height: 900 })
  await page.addInitScript((t) => { if (!localStorage.getItem('theme')) localStorage.setItem('theme', t) }, o.theme ?? 'dark')
  page.on('pageerror', (e) => wrong.push(String(e)))
  await page.goto(`${d.base}/${hash}`)
  await signIn(page)
  return wrong
}
async function signIn(page: Page): Promise<void> {
  await page.getByLabel('Password').fill(DEMO_PASSWORD)
  await page.keyboard.press('Enter')
  await page.locator('#page h1').waitFor()
}
const button = (page: Page, name: string | RegExp) => page.locator('#page').getByRole('button', { name })
const heading = (page: Page, name: string | RegExp) => expect(page.getByRole('heading', { level: 1, name })).toBeVisible({ timeout: 15_000 })
/** Everything that has to be right about how a step looks, at this width. */
async function looks(page: Page, what: string): Promise<void> {
  await page.waitForTimeout(500)
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${what}-${page.viewportSize()!.width}.png` })
  expect(await sideways(page), what).toBe(false)
  expect(await weak(page), what).toEqual([])
  if (page.viewportSize()!.width < 960) expect(await small(page), what).toEqual([])
}
async function save(page: Page, why: RegExp): Promise<string> {
  await page.getByRole('radio', { name: why }).check()
  await page.getByLabel('A password for the file').fill(SECRET)
  await page.getByLabel('The same again').fill(SECRET)
  await button(page, /save everyone/i).click()
  if (String(why).includes('move')) await page.getByRole('dialog').getByRole('button', { name: 'Pause and save' }).click()
  await expect(page.getByText('Your file is ready')).toBeVisible({ timeout: 15_000 })
  const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('link', { name: 'Download it' }).click()])
  expect(file.suggestedFilename()).toMatch(/^evoflock-house-\d{4}-\d\d-\d\d\.evoflock$/)
  return file.path()
}

for (const [width, theme] of [[1440, 'dark'], [390, 'light']] as const) test(`${width} px, ${theme}: a house is saved, and another one starts from it`, async ({ page }) => {
  test.setTimeout(90_000)
  const old = await house(3), wrong = await enter(page, old, '#/app', { width, theme })
  await page.getByRole('navigation', { name: 'Settings' }).getByRole('link', { name: 'Backup' }).click()
  await heading(page, 'Backup')
  await looks(page, 'save')
  await page.getByLabel('A password for the file').fill('short')
  await button(page, 'Save everyone').click()
  await expect(page.getByText('At least 12 characters.')).toBeVisible()
  const file = await save(page, /move/)
  await looks(page, 'ready')
  expect(statSync(file).size).toBeGreaterThan(10_000)
  expect([1, 2, 3].map((id) => existsSync(join(old.dataOf(id), 'control', 'pause')))).toEqual([true, true, true])

  const young = await house(0)
  // without the film: on a slow computer it is over just when "Skip" is pressed
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto(`${young.base}/`)
  await signIn(page)
  await page.getByRole('link', { name: 'I have a backup' }).click()
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await heading(page, 'Start from a backup')
  await looks(page, 'choose')
  await page.locator('input[type=file]').setInputFiles(file)
  await heading(page, 'What is its password?')
  await page.getByLabel('Password of the file').fill('this is not it')
  await button(page, 'Open it').click()
  await expect(page.getByText('This is not the password of this file.')).toBeVisible({ timeout: 15_000 })
  await looks(page, 'password')
  await page.getByLabel('Password of the file').fill(SECRET)
  await button(page, 'Open it').click()
  await heading(page, '3 are in it')
  for (const name of ['Alba', 'Moss', 'Pip']) await expect(page.getByText(name, { exact: true })).toBeVisible()
  await looks(page, 'who')
  await button(page, 'Let them move in').click()
  await heading(page, 'They are moving in')
  // the house starts again, and nobody is signed in there any more
  await page.getByLabel('Password', { exact: true }).waitFor({ timeout: 20_000 })
  await signIn(page)
  await heading(page, 'They are here')
  await young.steward().settleMove()
  await expect(page.getByText('Ready', { exact: true })).toHaveCount(3)
  await looks(page, 'here')
  await button(page, 'Let them go on').click()
  await young.steward().settleMove()
  await heading(page, 'Everyone is at home')
  await page.locator('#page').getByRole('link', { name: 'Go home' }).click()
  await heading(page, /Alba/)
  expect(wrong).toEqual([])
})

test('after a memory is deleted for good, its person hears that the file still has it', async ({ page }) => {
  const d = await house(2), wrong = await enter(page, d, '#/backup')
  await save(page, /keep/)
  await page.goto(`${d.base}/#/c/1/memories/one/1`)
  await button(page, /^Delete/).first().click()
  await page.getByRole('dialog').getByRole('button', { name: 'Delete it' }).click()
  await expect(page.getByText(/The backup file you saved .* still has it/)).toBeVisible()
  await page.locator('#page').getByRole('link', { name: 'Save a new one' }).click()
  await heading(page, 'Backup')
  await button(page, 'Remove it from here').click()
  await expect(page.getByText('Your file is ready')).toHaveCount(0)
  expect(wrong).toEqual([])
})
