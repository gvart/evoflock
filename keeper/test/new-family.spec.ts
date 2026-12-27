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
  expect((await house.api('/family')).people.find((p: any) => p.name === 'Fern').told).toBeNull()
  await box.getByRole('button', { name: 'Not now' }).click()
  await page.getByRole('button', { name: 'Tell it' }).click()
  await box.getByRole('button', { name: 'Tell it' }).click()
  await expect(page.getByText('Fern reads it when it is awake.')).toBeVisible()
  const { rooms } = await house.api('/chat'), room = rooms.find((r: any) => r.kind === 'one' && r.creature === house.fern)
  const said = (await house.api(`/chat/rooms/${room.id}/messages?limit=5`)).messages.at(-1)
  expect(said.text).toContain('You come from Alba and Moss.')
  // it is noted, and still known when the page is opened again
  await expect(page.getByText(/^You told it on /)).toBeVisible()
  await page.reload()
  await expect(page.getByRole('button', { name: 'Tell it again' })).toBeVisible()
})

test('one that was told by its first words is noted as soon as it lives', async ({ page }) => {
  await enter(page, house.base, '#/family/1-1')
  await expect(page.getByText('Only if you told it.')).toBeVisible()
  await page.evaluate(() => localStorage.setItem('told-family', '[1, 4, 99]'))
  await page.reload()
  await expect(page.getByText(/^You told it on /)).toBeVisible()
  // nothing is left over from those who don't live here any more
  expect(await page.evaluate(() => localStorage.getItem('told-family'))).toBeNull()
})

test('a child has the colours of its parents, in the tree and wherever else it is drawn', async ({ page }) => {
  const { people } = await house.api('/family'), [first, second] = people.find((p: any) => p.name === 'Fern').colours
  expect(first && second && first !== second).toBe(true)
  await enter(page, house.base, `#/family/${house.fern}-1`)
  const body = page.getByRole('button', { name: 'Fern', pressed: true }).locator('.cr')
  await expect(body.locator(`path[fill="${first}"]`)).toHaveCount(1)
  await expect(body.locator(`path[fill="${second}"]`)).toHaveCount(1)
  await visit(page, `#/newborn/born/${house.fern}`)
  await expect(page.locator(`.nb-kid path[fill="${second}"]`)).toHaveCount(1)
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
  // the day that moved it most, in its own words
  await slide.fill('20')
  await expect(day).toContainText('“I drew the owl from memory, and it looked back at me.”')
  await expect(day).toContainText('What it felt most about that day')
  const save = page.waitForEvent('download')
  await page.getByRole('link', { name: 'Save everything' }).click()
  expect((await save).suggestedFilename()).toMatch(/\.tar\.gz$/)
  await page.getByRole('link', { name: 'Wake another like it' }).click()
  await expect(page.getByRole('heading', { name: 'Someone new, from Rook' })).toBeVisible()
  expect(wrong).toEqual([])
})

test('the pictures that somebody left can be looked at, the newest first', async ({ page }) => {
  const wrong = await enter(page, house.base, '#/lives/4/1')
  const left = page.locator('.lv-left')
  await expect(left.getByRole('listitem')).toHaveCount(12)
  await expect(left.getByRole('button').nth(0)).toContainText('The page it made')
  await left.getByRole('button', { name: '3 more pictures' }).click()
  await expect(left.getByRole('listitem')).toHaveCount(15)
  await left.getByRole('button', { name: /^the owl that looked back/ }).click()
  const box = page.getByRole('dialog'), seen = () => box.getByRole('img').evaluate((i: HTMLImageElement) => i.complete && i.naturalWidth)
  await expect(box).toContainText('2 of 15')
  await expect.poll(seen).toBe(240)
  await box.getByRole('button', { name: 'Newer one' }).click()
  await expect(box).toContainText('The page it made')
  await expect.poll(seen).toBe(480)
  await expect(box.getByRole('button', { name: 'Newer one' })).toBeDisabled()
  await box.getByRole('button', { name: 'Close' }).click()
  await expect(left.getByRole('button', { name: /^the owl that looked back/ })).toBeFocused()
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

// the last one: Rook is not gone any more after it
test('one that is gone is brought back, and is no past agent any more', async ({ page }) => {
  const wrong = await enter(page, house.base, '#/agents/past')
  const row = page.getByRole('list', { name: 'Past agents' }).getByRole('listitem')
  await expect(row).toHaveCount(1)
  await expect(row).toContainText('Rook')
  await expect(row).toContainText('Lived 30 days')
  for (const width of [320, 390, 640, 960, 1440]) { await page.setViewportSize({ width, height: 844 }); await page.waitForTimeout(180); expect(await flaws(page), String(width)).toEqual([]) }
  await row.getByRole('button', { name: 'Bring back Rook' }).click()
  const box = page.getByRole('dialog', { name: 'Bring Rook back?' })
  await box.getByRole('combobox', { name: /^How long it lives/ }).click()
  await page.getByRole('option', { name: 'No set end' }).click()
  await box.getByRole('button', { name: 'Bring back' }).click()
  await expect(box).toBeHidden()
  await expect(page).toHaveURL(/#\/c\/4/)
  await expect.poll(async () => (await house.api('/family')).people.filter((p: any) => p.creature === 4).map((p: any) => [p.name, p.died === null, p.goesOn])).toEqual([['Rook', false, '4-2'], ['Rook', true, null]])
  await visit(page, '#/lives/4/1')
  await expect(page.getByRole('link', { name: 'It lives on' })).toHaveAttribute('href', /#\/c\/4/)
  // the page before slides away meanwhile, so there are two headings for a moment
  await page.evaluate(() => { location.hash = '#/agents/past' })
  await expect(page.getByText('Nobody is gone.')).toBeVisible()
  expect(wrong).toEqual([])
})
