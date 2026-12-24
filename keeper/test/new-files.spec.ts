import { expect, test } from '@playwright/test'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { told, type Told } from './fixtures/story.ts'
import { enter, fits, go } from './fixtures/story-page.ts'

let s: Told
test.beforeAll(async () => {
  s = await told({ canvas: false, projects: 1 })
  mkdirSync(join(s.home, 'many'), { recursive: true })
  for (let i = 0; i < 90; i++) { mkdirSync(join(s.home, 'many', `d${i % 3}`), { recursive: true }); writeFileSync(join(s.home, 'many', `d${i % 3}`, `f${i}.txt`), `file ${i}\n`) }
  writeFileSync(join(s.home, 'many', 'long.txt'), Array.from({ length: 6000 }, (_, i) => `line ${i + 1}`).join('\n'))
  writeFileSync(join(s.home, 'many', '<img src=x onerror=alert(1)>.txt'), '<script>window.ran = 1</script>')
})
test.afterAll(async () => { await s.house.close() })
const birds = '#/c/1/files/home%2Fbirds', list = 'Files'

test('a note is read as a note, and nothing in it is markup of the page', async ({ page }) => {
  const wrong = await enter(page, s.house.base, `${birds}/notes%2Ftoday.md`)
  const text = page.locator('.fmd')
  await expect(text.locator('h2')).toHaveText('24 December')
  await expect(text.locator('b')).toHaveText('tree sparrows')
  await expect(text).toContainText('<b>not</b>')
  await expect(text.locator('ul ul li')).toHaveText('Paler, longer tail')
  await expect(text.locator('img')).toHaveJSProperty('naturalWidth', 640)
  // what leads out of the project is only words
  await expect(text.getByRole('link')).toHaveText(['the count', 'the web'])
  await expect(text.getByRole('link', { name: 'the web' })).toHaveAttribute('rel', 'noopener noreferrer')
  await text.getByRole('link', { name: 'the count' }).click()
  await expect(page.locator('.fln').nth(2)).toContainText('def count(day):')
  await expect(page.locator('.hk').first()).toHaveText('import')
  await page.goBack()
  await expect(text).toBeVisible()
  expect(wrong).toEqual([])
})

test('what changed between two versions, and the wake it was in', async ({ page }) => {
  await enter(page, s.house.base, `${birds}/notes%2Ftoday.md`)
  await page.getByRole('button', { name: 'What changed' }).click()
  await expect(page.locator('.fln.r')).toContainText('Two sparrows')
  await expect(page.locator('.fln.a')).toContainText('Three **tree sparrows**')
  await expect(page.getByText('1 line added')).toBeVisible()
  await expect(page.getByRole('link', { name: 'The wake it was in' })).toHaveAttribute('href', `#/c/1/wake/${s.wake}`)
  await page.getByRole('navigation', { name: list }).getByRole('link', { name: /count\.py/ }).click()
  await expect(page.getByText(/New\. Alba wrote it/)).toBeVisible()
  await page.getByRole('navigation', { name: list }).getByRole('link', { name: /sky\.csv/ }).click()
  await expect(page.getByText('A command made it, so there is nothing earlier to compare it with.')).toBeVisible()
})

test('a web page is shown as text and never run; sound, picture and the rest', async ({ page }) => {
  const wrong = await enter(page, s.house.base, `${birds}/page.html`)
  await expect(page.locator('.fln').nth(3)).toContainText('<script>')
  await expect(page).not.toHaveTitle('ran')
  await go(page, `${birds}/wire.png`)
  await expect(page.getByAltText('The picture wire.png')).toHaveJSProperty('naturalWidth', 640)
  await go(page, `${birds}/song.wav`)
  await expect(page.getByRole('button', { name: 'Play' })).toBeVisible()
  await expect(page.getByText(/of 0:00/)).toBeVisible()
  await go(page, `${birds}/data.bin`)
  await expect(page.getByText('This kind of file can’t be shown here. You can download it.')).toBeVisible()
  const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('link', { name: 'Download' }).click()])
  expect(file.suggestedFilename()).toBe('data.bin')
  await go(page, `${birds}/nowhere.md`)
  await expect(page.getByText('nowhere.md isn’t there any more.')).toBeVisible()
  await go(page, '#/c/1/files/home%2Fnowhere')
  await expect(page.getByRole('heading', { name: 'This project isn’t there any more' })).toBeVisible()
  expect(wrong).toEqual([])
})

test('many files: folders open and close, one is found by name, a long one is cut and says so', async ({ page }) => {
  const wrong = await enter(page, s.house.base, '#/c/1/files/home%2Fmany')
  const nav = page.getByRole('navigation', { name: list })
  await expect(nav.getByRole('link')).toHaveCount(2)
  await nav.getByRole('button', { name: 'd1' }).press('Enter')
  await expect(nav.getByRole('link')).toHaveCount(32)
  await page.getByLabel('Find a file').fill('f77')
  await expect(nav.getByRole('link')).toHaveCount(1)
  await nav.getByRole('link').click()
  await expect(page.locator('.fln')).toContainText('file 77')
  await go(page, '#/c/1/files/home%2Fmany/long.txt')
  await expect(page.getByText('Only the first 5000 of 6000 lines are shown.')).toBeVisible()
  await go(page, `#/c/1/files/home%2Fmany/${encodeURIComponent('<img src=x onerror=alert(1)>.txt')}`)
  await expect(page.locator('.fln')).toContainText('<script>window.ran = 1</script>')
  expect(await page.evaluate(() => 'ran' in window)).toBe(false)
  expect(wrong).toEqual([])
})

test('the list is made wider by keyboard and by hand, stays so, and can be put away', async ({ page }) => {
  await enter(page, s.house.base, birds)
  const line = page.getByRole('separator', { name: 'Width of the list of files' })
  await expect(line).toHaveAttribute('aria-valuenow', '290')
  await line.focus()
  await page.keyboard.press('ArrowRight')
  await expect(line).toHaveAttribute('aria-valuenow', '310')
  const b = (await line.boundingBox())!
  await page.mouse.move(b.x + 7, b.y + 100); await page.mouse.down(); await page.mouse.move(b.x + 47, b.y + 100); await page.mouse.up()
  await expect(line).toHaveAttribute('aria-valuenow', '350')
  await page.reload()
  await expect(line).toHaveAttribute('aria-valuenow', '350')
  await page.getByRole('button', { name: 'Hide the list' }).click()
  await expect(line).toHaveCount(0)
  await page.getByRole('button', { name: 'Show the list' }).click()
  await expect(line).toBeVisible()
})

test('on a phone the file is chosen from a list; it fits every window', async ({ page }) => {
  await enter(page, s.house.base, birds, { width: 390, height: 844 })
  await page.getByRole('combobox', { name: /^File/ }).click()
  await page.getByRole('option', { name: 'count.py' }).click()
  await expect(page.locator('.fln').first()).toContainText('import csv')
  await fits(page)
  await page.getByRole('button', { name: 'What changed' }).click()
  await fits(page)
  await go(page, `${birds}/notes%2Ftoday.md`)
  await page.locator('.fln.a').waitFor()
  await fits(page)
})
