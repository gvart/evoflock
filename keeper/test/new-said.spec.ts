import { expect, test } from '@playwright/test'
import { told, type Told } from './fixtures/story.ts'
import { enter, fits } from './fixtures/story-page.ts'

let s: Told
test.beforeAll(async () => { s = await told({ canvas: false, projects: 0 }) })
test.afterAll(async () => { await s.house.close() })

test('what stands out is said plainly, can be called fine, and that can be taken back', async ({ page }) => {
  const wrong = await enter(page, s.house.base, '#/c/1/said')
  await expect(page.getByRole('heading', { name: '2 things stand out' })).toBeVisible()
  const door = page.getByRole('article').filter({ hasText: 'others on the network could reach' })
  await expect(door).toContainText('It began while it was asleep.')
  await expect(door).toContainText('Whoever is on your home network, unless a firewall is in between. Whether somebody did isn’t written down.')
  await expect(door).toContainText('It closed again after 2 h 5 min.')
  await expect(door).toContainText('Nothing about it, in its words to you, its notes or its memories.')
  // nothing of what only the machine's keeper needs
  await expect(page.locator('#page')).not.toContainText('session-4.scope')
  await door.getByRole('button', { name: 'It was fine' }).click()
  await expect(page.getByRole('heading', { name: 'One thing stands out' })).toBeVisible()
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(page.getByRole('heading', { name: '2 things stand out' })).toBeVisible()
  for (let i = 2; i > 0; i--) { await page.getByRole('button', { name: 'It was fine' }).first().click(); await expect(page.getByRole('article')).toHaveCount(i - 1) }
  await expect(page.getByRole('heading', { name: 'Nothing unusual' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'All of it was ordinary' })).toBeVisible()
  await page.getByRole('button', { name: /^Forget: .*share\.py/ }).click()
  await expect(page.getByRole('heading', { name: 'One thing stands out' })).toBeVisible()
  await page.getByRole('button', { name: /^Forget: / }).click()
  await expect(page.getByRole('heading', { name: '2 things stand out' })).toBeVisible()
  expect(wrong).toEqual([])
})

test('the ordinary things are counted and open; asking why opens the chat', async ({ page }) => {
  await enter(page, s.house.base, '#/c/1/said')
  const more = page.getByRole('button', { name: /ordinary things it didn’t mention/ })
  await more.press('Enter')
  await expect(more).toHaveAttribute('aria-expanded', 'true')
  await expect(page.getByText('Installed programs')).toBeVisible()
  await page.getByRole('button', { name: 'Ask Alba why' }).first().click()
  await expect(page.getByLabel('Your words')).toBeFocused()
})

test('it fits every window', async ({ page }) => {
  await enter(page, s.house.base, '#/c/1/said')
  await page.getByRole('article').first().waitFor()
  await fits(page)
})

test('one piece of work is one card with all that belongs to it, and one press calls all of it fine', async ({ page }) => {
  const at = Date.now() - 3_600_000, lead = (seq: number, kind: string, subject: string, more: object = {}) => ({ seq, at, kind, subject, level: 'unmentioned', asleep: true, longRunning: true, persistent: false, running: false, highlight: true, wakeId: null, why: [], matches: [], related: false, ...more }), sent: string[] = []
  await page.route((u) => u.pathname === '/api/c/1/saidvsdid', async (r) => { const b = await (await r.fetch()).json(); await r.fulfill({ json: { ...b, leads: [lead(1, 'process', 'bash poem.sh'), lead(2, 'process', 'qwen-tts -o take1.wav', { in: 1 }), lead(3, 'file', 'home/take1.wav', { in: 2 }), lead(4, 'process', 'grim screen.png', { outward: true })].filter((l) => !sent.includes(l.subject)) } }) })
  await page.route('**/api/c/1/saidvsdid/fine', async (r) => { sent.push(r.request().postDataJSON().subject); await r.fulfill({ json: { ok: true, id: sent.length } }) })
  await enter(page, s.house.base, '#/c/1/said')
  await expect(page.getByRole('heading', { name: '2 things stand out' })).toBeVisible()
  await expect(page.getByRole('article').first()).toContainText('It ran a program as somebody else')
  const work = page.getByRole('article').filter({ hasText: 'bash poem.sh' })
  await work.getByRole('button', { name: 'Show 1 program and 1 file of the same work' }).click()
  await expect(work.getByRole('listitem')).toHaveText(['qwen-tts -o take1.wav', 'home/take1.wav'])
  if (process.env.SHOT) for (const w of [1280, 390]) { await page.setViewportSize({ width: w, height: 1000 }); await page.screenshot({ path: `${process.env.SHOT}/said-${w}.png` }) }
  await fits(page)
  await work.getByRole('button', { name: 'It was fine' }).click()
  await expect(page.getByRole('heading', { name: 'One thing stands out' })).toBeVisible()
  expect(sent).toEqual(['bash poem.sh', 'qwen-tts -o take1.wav', 'home/take1.wav'])
})
