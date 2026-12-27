// Official agents: chosen when waking one more and in the welcome, and marked where shared ones are listed. The site is a stand-in.
import { expect, test, type Page } from '@playwright/test'
import { demo, DEMO_PASSWORD, type Demo } from './fixtures/demo.ts'
import { evoflock } from './fixtures/evoflock.ts'
import { firstStart } from './fixtures/first-start.ts'
import { sideways, small, weak } from './fixtures/look-checks.ts'

let hub: Awaited<ReturnType<typeof evoflock>>, house: Demo
test.beforeEach(async () => { hub = await evoflock(); hub.how.official = ['oslo', 'marlow'] })
test.afterEach(async () => { await house.close(); await hub.close() })
const live = async () => { house = await demo({ size: 1, evoflock: { base: hub.base } }) }

async function enter(page: Page, hash: string, o: { theme?: string; width?: number; height?: number } = {}): Promise<string[]> {
  const wrong: string[] = []
  await page.setViewportSize({ width: o.width ?? 1440, height: o.height ?? 900 })
  await page.addInitScript((t) => { localStorage.setItem('theme', t) }, o.theme ?? 'dark')
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto(`${house.base}/${hash}`)
  await page.getByLabel('Password').waitFor()
  page.on('pageerror', (e) => wrong.push(String(e)))
  await page.getByLabel('Password').fill(DEMO_PASSWORD)
  await page.keyboard.press('Enter')
  await page.locator('#page h1').waitFor()
  return wrong
}
const title = (page: Page, name: string) => expect(page.getByRole('heading', { level: 1, name })).toBeFocused()
const next = (page: Page) => page.getByRole('button', { name: 'Next' }).click()
/** The card is pressed, as its radio button can't be seen. */
const choose = (page: Page, name: RegExp) => page.locator('.oc').filter({ has: page.getByRole('radio', { name }) }).click()
const sent = (page: Page) => page.waitForRequest((r) => r.method() === 'POST' && r.url().endsWith('/api/creatures'))
const brought = async (page: Page) => (await (await page.request.get(`${house.base}/api/genomes`)).json()).genomes as { id: string; name: string }[]
async function fits(page: Page, name: string, width: number) {
  await page.waitForTimeout(300)
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}-${width}.png` })
  await expect.poll(() => sideways(page), name).toBe(false)
  if (width < 960) await expect.poll(() => small(page), name).toEqual([])
  await expect.poll(() => weak(page), name).toEqual([])
}

test('an official one is woken in five questions, with what it worked with switched on', async ({ page }) => {
  await live()
  const wrong = await enter(page, '#/birth')
  await expect(page.getByText('Step 1 of 5')).toBeVisible()
  await expect(page.getByRole('radio', { name: /^Marlow Official/ })).toBeChecked()
  await expect(page.locator('.btw')).toContainText('Ask it before you book.')
  await choose(page, /^Oslo Official/)
  await expect(page.locator('.btw')).toContainText('Finishes what others begin')
  expect(await brought(page)).toEqual([])
  // all of it can be read before it wakes, and from here there is only the way back
  await page.getByRole('button', { name: 'Read everything it brings along' }).click()
  await expect(page.getByRole('dialog')).toContainText('A job is done when it is checked.')
  await expect(page.getByRole('dialog')).toContainText('There it could start programs, and had no internet.')
  await expect(page.getByRole('dialog').getByRole('button')).toHaveCount(1)
  await page.keyboard.press('Escape')
  await next(page); await title(page, 'How long will it live?')
  await expect(page.locator('.btw')).toContainText('Your name is Oslo.')
  await next(page); await title(page, 'What will it think with?')
  await next(page); await title(page, 'Where does it live, and what may it use?')
  await expect(page.getByLabel(/^It may start programs/)).toBeChecked()
  await expect(page.getByLabel(/^It may use the internet/)).not.toBeChecked()
  await expect(page.getByText('It also worked with GitHub.')).toBeVisible()
  await next(page); await title(page, 'Anything to tell it first?')
  await expect(page.getByLabel(/^Its name/)).toHaveValue('Oslo')
  const born = sent(page)
  await page.getByRole('button', { name: 'Wake it' }).click()
  const [file, ...more] = await brought(page)
  expect(more).toEqual([])
  expect((await born).postDataJSON()).toEqual({ lifespanDays: 30, mode: 'with', runtime: 'container', boards: 'commons', from: { genome: file!.id }, may: ['commands'], colour: '#F2A07B', name: 'Oslo' })
  await expect(page.getByRole('status')).toBeVisible()
  await expect(page.locator('#page [role=alert]')).toHaveCount(0)
  const list = await (await page.request.get(`${house.base}/api/creatures`)).json()
  expect(list.creatures.find((c: { id: number }) => c.id === 2)).toMatchObject({ colours: ['#F2A07B'] })
  expect(wrong).toEqual([])
})

test('somebody new has one question more, and nothing of the one that was looked at before', async ({ page }) => {
  await live()
  await enter(page, '#/birth')
  await next(page); await title(page, 'How long will it live?')
  await page.goBack(); await title(page, 'Who should wake up?')
  await choose(page, /^Someone new/)
  await expect(page.getByText('Step 1 of 6')).toBeVisible()
  await next(page); await title(page, 'What should it do?')
  for (const t of ['How long will it live?', 'What will it think with?', 'Where does it live, and with whom?', 'Anything to tell it first?']) { await next(page); await title(page, t) }
  await expect(page.getByLabel(/^Its name/)).toHaveValue('')
  const born = sent(page)
  await page.getByRole('button', { name: 'Wake it' }).click()
  expect((await born).postDataJSON()).toEqual({ lifespanDays: 30, mode: 'with', runtime: 'container', boards: 'commons' })
})

test('when the site can’t be reached that is said, and somebody new can be woken', async ({ page }) => {
  await live()
  hub.how.away = true
  await enter(page, '#/birth')
  await expect(page.getByRole('status')).toContainText('The official agents can’t be shown right now')
  await expect(page.getByRole('radio', { name: /^Someone new/ })).toBeChecked()
  await fits(page, 'birth-away', 1440)
  hub.how.away = false
  await page.getByRole('button', { name: 'Try again' }).click()
  await expect(page.getByRole('radio', { name: /^Marlow Official/ })).toBeVisible()
  // one that can't be brought in says so, and the question stays
  await choose(page, /^Marlow Official/)
  hub.how.broken = true
  await next(page)
  await expect(page.locator('#page [role=alert]')).toBeVisible()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Who should wake up?')
})

for (const [width, height, theme] of [[1440, 900, 'dark'], [1000, 760, 'light'], [390, 844, 'light'], [320, 640, 'dark']] as const) test(`the questions about an official one fit and can be read at ${width}, ${theme}`, async ({ page }) => {
  await live()
  const wrong = await enter(page, '#/birth', { width, height, theme })
  for (const n of [1, 2, 3, 4, 5]) {
    await expect(page.getByText(`Step ${n} of 5`)).toBeVisible()
    await fits(page, `birth-${n}`, width)
    if (n < 5) await next(page)
  }
  await page.evaluate(() => { location.hash = '#/shared' })
  await expect(page.getByText('By Evoflock').first()).toBeVisible()
  await fits(page, 'shared', width)
  await page.evaluate(() => { location.hash = '#/agent/@bo/oslo' })
  await expect(page.getByText('Evoflock, an official agent')).toBeVisible()
  await fits(page, 'agent', width)
  expect(wrong).toEqual([])
})

for (const [width, height, theme] of [[1440, 900, 'dark'], [390, 844, 'light'], [320, 640, 'dark']] as const) test(`the first one can be an official one, ${width} wide, ${theme}`, async ({ page }) => {
  const first = await firstStart(undefined, hub.base)
  house = first
  await page.route('**/api/models', (r) => r.fulfill({ json: { models: [{ id: 'a1', name: 'Home server', provider: 'local', modelId: 'x', test: { at: 1, answered: true, tools: true }, money: null, usedBy: [] }] } }))
  await page.route('**/api/creatures', (r) => (r.request().method() === 'POST' ? r.fulfill({ status: 409, json: { ok: false, error: 'No.' } }) : r.continue()))
  const wrong = await enter(page, '#/start/2', { width, height, theme }), go = () => page.locator('.snv .pri').click()
  await go(); await title(page, 'Who is your first agent?')
  await expect(page.getByRole('radio', { name: /^Marlow Official/ })).toBeChecked()
  await fits(page, 'start-3', width)
  await page.getByRole('button', { name: 'Someone new' }).click()
  await expect(page.getByLabel('Its name')).toHaveValue('Robin')
  await fits(page, 'start-3-new', width)
  if (width === 1440) await expect.poll(() => page.locator('#page > .body').evaluate((e) => e.scrollHeight - e.clientHeight)).toBeLessThanOrEqual(0)
  await page.getByRole('button', { name: 'Official agents' }).click()
  await choose(page, /^Oslo Official/)
  await go(); await title(page, 'How long will Oslo live?')
  await expect(page.getByLabel(/^It may start programs/)).toBeChecked()
  await fits(page, 'start-4', width)
  // what was chosen is there after loading again
  await page.reload()
  await go(); await title(page, 'What does Oslo think with?')
  const born = sent(page)
  await page.getByRole('button', { name: 'Wake Oslo' }).click()
  const body = (await born).postDataJSON()
  expect(body).toMatchObject({ name: 'Oslo', from: { genome: (await brought(page))[0]!.id }, may: ['commands'], model: 'a1' })
  expect(Object.keys(body)).not.toContain('nature')
  expect(wrong).toEqual([])
})
