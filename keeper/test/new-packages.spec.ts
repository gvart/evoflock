// The packages that all agents share: the question an agent without the internet leads to, and the page in Settings.
import { expect, test, type Page } from '@playwright/test'
import { demo, DEMO_PASSWORD, type Demo } from './fixtures/demo.ts'
import { sideways, small, weak } from './fixtures/look-checks.ts'
import { fakePacks } from './fixtures/packs.ts'

let house: Demo
const packs = fakePacks()
test.beforeAll(async () => { house = await demo({ size: 3, packs: packs.fetch }) })
test.afterAll(async () => { await house.close() })

async function enter(page: Page, hash: string, width = 1440, theme = 'dark') {
  await page.setViewportSize({ width, height: width < 960 ? 844 : 900 })
  await page.addInitScript((t) => { if (!localStorage.getItem('theme')) localStorage.setItem('theme', t) }, theme)
  await page.goto(`${house.base}/${hash}`)
  await page.getByLabel('Password').fill(DEMO_PASSWORD)
  await page.keyboard.press('Enter')
  await page.locator('#page h1').waitFor()
}
async function looks(page: Page, what: string) {
  await page.waitForTimeout(400)
  if (process.env.PICS) await page.screenshot({ path: `${process.env.PICS}/${what}-${page.viewportSize()!.width}.png` })
  expect(await sideways(page), what).toBe(false); expect(await weak(page), what).toEqual([])
  if (page.viewportSize()!.width < 960) expect(await small(page), what).toEqual([])
}
const say = (c: object) => house.steward().handle(c as never)

test('an agent without the internet asks for packages, and the card says what a yes does', async ({ page }) => {
  await say({ do: 'bounds-set', creature: 2, internet: false })
  await say({ do: 'access-right-ask', creature: 2, act: 'home:packages', on: ['home:packages'], named: 'the packages sharp, numpy', why: 'To cut pictures for the film.', packages: { npm: ['sharp'], python: ['numpy'] } })
  await enter(page, '#/agents')
  const room = await page.evaluate(async () => (await (await fetch('/api/chat')).json()).rooms.find((r: { kind: string; creature: unknown }) => r.kind === 'one' && r.creature === 2).id)
  await page.goto(`${house.base}/#/talk/${room}`)
  await page.locator('.tnc').filter({ hasText: 'wants to use the packages' }).getByRole('button').click()
  const card = page.getByRole('region', { name: 'What waits here' }).getByRole('article')
  await expect(card.getByRole('heading', { name: 'Moss wants to use the packages sharp, numpy' })).toBeVisible()
  await expect(card).toContainText('To cut pictures for the film.'); await expect(card).toContainText('No script of theirs runs'); await expect(card).toContainText('It gets no internet with this')
  await looks(page, 'ask')
  await card.getByRole('button', { name: 'Allow', exact: true }).click()
  await expect.poll(async () => (await say({ do: 'packages-list' }) as any).packs.list.sets.length).toBe(2)
})

test('a free voice: three to listen to, the others with a press, and the yes carries the one that was chosen', async ({ page }) => {
  await say({ do: 'bounds-set', creature: 2, internet: false })
  await say({ do: 'access-right-ask', creature: 2, act: 'home:packages', on: ['home:packages'], named: 'a free voice', why: 'I want to read the text of the film aloud. No paid voice is connected here.', packages: { voice: ['en'], each: true } })
  await enter(page, '#/agents')
  const room = await page.evaluate(async () => (await (await fetch('/api/chat')).json()).rooms.find((r: { kind: string; creature: unknown }) => r.kind === 'one' && r.creature === 2).id)
  await page.goto(`${house.base}/#/talk/${room}`)
  await page.locator('.tnc').filter({ hasText: 'free voice' }).getByRole('button').click()
  const card = page.getByRole('region', { name: 'What waits here' }).getByRole('article')
  await expect(card.getByRole('heading', { name: 'Let your agents speak with a free voice?' })).toBeVisible()
  await expect(card.getByRole('radio')).toHaveCount(3); await expect(card.getByRole('radio', { name: /Joe/ })).toBeChecked(); await expect(card).toContainText('about 268 MB')
  await looks(page, 'voice')
  // it is heard, and another one takes its place
  const heard = page.waitForResponse((r) => r.url().endsWith('/voices/joe.mp3'))
  await card.getByRole('button', { name: 'Listen to Joe' }).click(); expect((await heard).headers()['content-type']).toBe('audio/mpeg')
  await expect(card.getByRole('button', { name: 'Stop Joe' })).toBeVisible()
  await card.getByRole('button', { name: 'Listen to Cori' }).click()
  await expect(card.getByRole('button', { name: 'Stop Cori' })).toBeVisible(); await expect(card.getByRole('button', { name: 'Listen to Joe' })).toBeVisible()
  await card.getByRole('button', { name: 'Another language' }).click()
  await expect(card.getByRole('radio')).toHaveCount(6)
  await card.getByText('German, woman').click()
  await expect(card.getByRole('button', { name: 'Download Kerstin' })).toBeVisible(); await expect(card).toContainText('a line that names the source')
  await page.setViewportSize({ width: 390, height: 844 }); await looks(page, 'voice'); await page.setViewportSize({ width: 1440, height: 900 })
  await page.evaluate(() => { document.documentElement.dataset.theme = 'light' }); await looks(page, 'voice-light')
  await card.getByRole('button', { name: 'Download Kerstin' }).click()
  await expect(page.getByRole('region', { name: 'What was said' }).getByText('You chose the voice Kerstin')).toBeVisible()
  await expect.poll(async () => (await say({ do: 'packages-list' }) as any).packs.list.sets.map((x: any) => x.top[0].name)).toContain('Kerstin')
  await say({ do: 'packages-remove', id: (await say({ do: 'packages-list' }) as any).packs.list.sets.find((x: any) => x.kind === 'voice').id })
})

test('the page says which there are, who uses them, and what did not run; one can be removed', async ({ page }) => {
  for (const [by, want] of [[1, { npm: ['sharp'] }], [2, { npm: ['sharp'] }], [2, { npm: ['built'] }], [3, { python: ['numpy'] }]] as const) expect((await say({ do: 'packages-fetch', by, ...want }) as any).ok).toBe(true)
  await enter(page, '#/computers')
  await page.getByRole('link', { name: 'Open: Shared packages' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Shared packages' })).toBeVisible()
  const row = (name: string) => page.locator('.pkl li').filter({ has: page.locator('b', { hasText: new RegExp(`^${name}$`) }) })
  await expect(row('sharp')).toContainText('And 1 that it needs'); await expect(row('sharp').locator('.pkf a')).toHaveCount(2)
  await expect(row('built')).toContainText('Has a script for the installation, which was not run'); await expect(row('numpy')).toContainText('PyPI')
  await looks(page, 'packages'); await page.setViewportSize({ width: 390, height: 844 }); await looks(page, 'packages'); await page.setViewportSize({ width: 1440, height: 900 })
  await row('sharp').getByRole('button').click()
  await expect(page.getByRole('dialog')).toContainText('Programs that need it stop working')
  await page.getByRole('dialog').getByRole('button', { name: 'Remove it' }).click()
  await expect(row('sharp')).toHaveCount(0); await expect(row('numpy')).toHaveCount(1)
  // whoever used it is gone
  await page.evaluate(() => { document.documentElement.dataset.theme = 'light' }); await looks(page, 'light')
})

test('with none yet the page says how they come', async ({ page }) => {
  const list = (await say({ do: 'packages-list' }) as any).packs.list.sets
  for (const s of list) await say({ do: 'packages-remove', id: s.id })
  await enter(page, '#/packages', 390)
  await expect(page.locator('#page')).toContainText('None yet. When an agent needs a package'); await looks(page, 'none')
})
