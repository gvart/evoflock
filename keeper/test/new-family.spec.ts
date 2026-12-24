import { expect, test } from '@playwright/test'
import { kin, type Kin } from './fixtures/kin.ts'
import { enter, flaws, visit } from './fixtures/look.ts'

let house: Kin
test.beforeAll(async () => { house = await kin() })
test.afterAll(async () => { await house.close() })

test('the tree shows who came out of whom, and what each one gave', async ({ page }) => {
  const wrong = await enter(page, house.base, '#/family')
  const tree = page.getByRole('group', { name: /^Family tree/ }), about = page.locator('.fm-who')
  await expect(tree.getByRole('button')).toHaveCount(3)
  await expect(tree.getByRole('button', { name: 'Fern', pressed: true })).toBeVisible()
  await expect(about.getByRole('heading', { name: 'Fern' })).toBeVisible()
  await expect(about.getByText('Look, nature, voice, self, beliefs, skills and dreams')).toBeVisible()
  // parents stand over their child
  const top = async (name: string) => (await tree.getByRole('button', { name }).boundingBox())!.y
  expect(await top('Alba')).toBeLessThan(await top('Fern'))
  await tree.getByRole('button', { name: 'Moss' }).press('Enter')
  await expect(page).toHaveURL(/#\/family\/2-1$/)
  await expect(about.getByText('Nobody came before it.')).toBeVisible()
  await about.getByRole('link', { name: 'Fern' }).click()
  await expect(about.getByRole('heading', { name: 'Fern' })).toBeVisible()
  await page.goBack()
  await expect(about.getByRole('heading', { name: 'Moss' })).toBeVisible()
  await expect(about.getByRole('link', { name: 'Its versions' })).toHaveAttribute('href', '#/c/2/versions')
  await about.getByRole('link', { name: 'Grow someone new from it' }).click()
  await expect(page.getByRole('heading', { name: 'Someone new, from Moss' })).toBeVisible()
  expect(wrong).toEqual([])
})

test('a creature is told of its family only when somebody says so', async ({ page }) => {
  await enter(page, house.base, `#/family/${house.fern}-1`)
  await page.getByRole('button', { name: 'Tell it' }).click()
  const box = page.getByRole('dialog')
  await expect(box).toContainText('You come from Alba and Moss.')
  await box.getByRole('button', { name: 'Not now' }).click()
  await page.getByRole('button', { name: 'Tell it' }).click()
  await box.getByRole('button', { name: 'Tell it' }).click()
  await expect(page.getByText('Fern reads it when it is awake.')).toBeVisible()
  const { rooms } = await house.api('/chat'), room = rooms.find((r: any) => r.kind === 'one' && r.creature === house.fern)
  const said = (await house.api(`/chat/rooms/${room.id}/messages?limit=5`)).messages.at(-1)
  expect(said.text).toContain('You come from Alba and Moss.')
})

test('all lives are listed; one that is over can be looked back at, day by day', async ({ page }) => {
  const wrong = await enter(page, house.base, '#/lives')
  await expect(page.getByText('Five are living, one has ended.')).toBeVisible()
  await expect(page.getByRole('link', { name: /^Moss.*Day 1 of 30/ })).toBeVisible()
  await page.getByRole('link', { name: /^Rook/ }).click()
  await expect(page.getByRole('heading', { name: 'Rook lived for 30 days' })).toBeVisible()
  const slide = page.getByRole('slider', { name: 'Day' }), day = page.locator('.lv-day'), last = await day.innerText()
  await slide.press('Home')
  await expect(page.locator('.lv-head')).toContainText('Day 1')
  await expect(day).not.toHaveText(last)
  await slide.press('ArrowRight')
  await expect(slide).toHaveAttribute('aria-valuetext', /^Day 2, awake/)
  await expect(page.getByText('A drawing explains more than a paragraph.')).toBeVisible()
  const save = page.waitForEvent('download')
  await page.getByRole('link', { name: 'Save everything' }).click()
  expect((await save).suggestedFilename()).toMatch(/\.tar\.gz$/)
  await page.getByRole('link', { name: 'Wake another like it' }).click()
  await expect(page.getByRole('heading', { name: 'Someone new, from Rook' })).toBeVisible()
  expect(wrong).toEqual([])
})

test('a life that goes on, and one that never was, say so', async ({ page }) => {
  await enter(page, house.base, '#/lives/2/1')
  await expect(page.getByRole('heading', { name: 'Moss is living' })).toBeVisible()
  await visit(page, '#/lives/77/1')
  await expect(page.getByRole('heading', { name: 'There was no such life' })).toBeVisible()
})

for (const theme of ['dark', 'light']) test(`the family fits every width, and can be read and pressed: ${theme}`, async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await enter(page, house.base, '#/family', { theme })
  for (const hash of ['#/family', '#/lives', '#/lives/4/1']) {
    await visit(page, hash)
    for (const width of [320, 390, 640, 959, 960, 1100, 1440, 2200]) {
      await page.setViewportSize({ width, height: 844 })
      await page.waitForTimeout(180)
      expect(await flaws(page), `${hash} ${width}`).toEqual([])
    }
  }
})
