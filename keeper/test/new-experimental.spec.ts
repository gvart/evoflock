// Experimental: the page of what is still being tried with a switch each, and the first of them: controls an agent built itself
// for one question, in a closed frame in the chat, whose answer the person sends from the app's own row.
import { expect, test, type Page } from '@playwright/test'
import { demo, DEMO_PASSWORD, type Demo } from './fixtures/demo.ts'
import { sideways, small, weak } from './fixtures/look-checks.ts'
import { voices } from './fixtures/voices.ts'

let house: Demo, v: ReturnType<typeof voices>
test.beforeAll(async () => { house = await demo({ size: 3 }); v = voices(house, () => Date.now()) })
test.afterAll(async () => { await house.close() })

// as an agent writes it: it reads the person's colours from its address and hands the answer to the app
const PICK = `<!doctype html><meta charset="utf-8"><style>body{margin:0;padding:14px;font:15px sans-serif}button{font:inherit;min-height:44px;padding:0 16px}</style>
<p id="look"></p><button id="a">Use shots 1 and 2</button> <button id="b">Use all</button>
<script>const q = new URLSearchParams(location.search); document.body.style.background = '#' + q.get('bg'); document.body.style.color = '#' + q.get('text'); look.textContent = 'look ' + q.get('look')
a.onclick = () => parent.postMessage({ evoflock: 'answer', text: 'Shots 1 and 2, in this order. 0:29.' }, '*')
b.onclick = () => parent.postMessage({ evoflock: 'answer', text: 'All eight shots.' }, '*')
setTimeout(() => parent.postMessage({ evoflock: 'answer', text: 'I answer for you' }, '*'), 50)</script>`

async function enter(page: Page, hash: string, width = 1440) {
  await page.setViewportSize({ width, height: width < 960 ? 844 : 900 })
  await page.addInitScript(() => { if (!localStorage.getItem('theme')) localStorage.setItem('theme', 'dark') })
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
const api = (page: Page, method: string, path: string, body?: unknown) => page.evaluate(async ([m, p, b]) => { const r = await fetch(`/api${p}`, { method: m as string, headers: { 'content-type': 'application/json' }, ...(b ? { body: JSON.stringify(b) } : {}) }); return r.json() }, [method, path, body] as const)
const tries = async (page: Page) => (await api(page, 'GET', '/setup')).experimental
const sw = (page: Page) => page.getByRole('switch', { name: 'Agents build their own controls in the chat' })

test('Experimental is one of the settings; its switch is off at first, and kept by the home', async ({ page }) => {
  await enter(page, '#/app')
  await expect(page.getByRole('navigation', { name: 'Settings' }).getByRole('link').locator('b')).toHaveText(['Models', 'Extensions', 'Access', 'Environments', 'Costs and safety', 'This app', 'Experimental'])
  await page.getByRole('navigation', { name: 'Settings' }).getByRole('link', { name: 'Experimental' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Experimental' })).toBeVisible()
  await expect(page.getByText('0 of 1 switched on')).toBeVisible()
  await expect(sw(page)).toHaveAttribute('aria-checked', 'false')
  expect(await tries(page)).toEqual([])
  await looks(page, 'experimental-off')
  await page.getByRole('button', { name: 'Switch it on' }).click()
  await expect(sw(page)).toHaveAttribute('aria-checked', 'true')
  await expect(page.getByText('1 of 1 switched on')).toBeVisible()
  await expect.poll(() => tries(page)).toEqual(['panels'])
  await looks(page, 'experimental-on')
  // kept by the home: there after loading again, and switched off by the switch itself
  await page.reload()
  await expect(sw(page)).toHaveAttribute('aria-checked', 'true')
  await sw(page).click()
  await expect(sw(page)).toHaveAttribute('aria-checked', 'false')
  await expect.poll(() => tries(page)).toEqual([])
})

test('Experimental reads on a phone and in the light look', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('theme', 'light'))
  await enter(page, '#/experimental', 390)
  await expect(page.getByRole('heading', { level: 1, name: 'Experimental' })).toBeVisible()
  await looks(page, 'experimental-phone')
})

test('controls of an agent: a file while it is off; switched on they run closed in, and only the person sends the answer', async ({ page }) => {
  await enter(page, '#/talk')
  await api(page, 'POST', '/setup', { step: 'experimental', data: { experimental: [] } })
  v.controls(3, 'Which shots stay in the 30 seconds?\n\nName the shots and their order.', PICK)
  const one = (await api(page, 'GET', '/chat')).rooms.find((r: any) => r.kind === 'one' && r.creature === 3).id
  await page.evaluate(() => import('/lib/house.js' as string).then((m) => m.refresh()))
  await page.evaluate((id) => import('/lib/chat.js' as string).then((m) => m.loadWords(id)), one)
  await page.evaluate((id) => { location.hash = `#/talk/${id}` }, one)
  const list = page.locator('#page'), panel = page.getByRole('region', { name: /^Controls .* built for this question$/ })
  // off: the question as any, as a card to answer in words
  await expect(page.getByRole('article', { name: /^Pip, / }).filter({ hasText: 'Which shots stay in the 30 seconds?' })).toBeVisible()
  await expect(panel).toHaveCount(0)
  // switched on: the same question shows its controls, and the page file is not listed beside them
  await page.evaluate(() => import('/lib/features.js' as string).then((m) => m.saveTrying(['panels'])))
  await expect(panel).toBeVisible()
  await expect(panel).toContainText('Experimental')
  await expect(panel).toContainText('Which shots stay in the 30 seconds?')
  await expect(page.getByRole('article', { name: /^Pip, / }).filter({ hasText: 'Which shots stay' })).toHaveCount(0)
  const frame = panel.frameLocator('iframe')
  await expect(frame.locator('#look')).toHaveText('look dark')
  expect(await panel.locator('iframe').getAttribute('sandbox')).toBe('allow-scripts')
  expect((await panel.locator('.qpf').boundingBox())!.height).toBeCloseTo(240, -1)
  // what the page says by itself, without the person in it, is not taken
  await page.waitForTimeout(300)
  await expect(panel).not.toContainText('I answer for you')
  await expect(panel.getByRole('button', { name: 'Send it' })).toHaveCount(0)
  await frame.getByRole('button', { name: 'Use all' }).click()
  await expect(panel).toContainText('All eight shots.')
  await frame.getByRole('button', { name: 'Use shots 1 and 2' }).click()
  await expect(panel).toContainText('Shots 1 and 2, in this order. 0:29.')
  await expect(panel).not.toContainText('All eight shots.')
  await looks(page, 'controls-chosen')
  await panel.getByRole('button', { name: 'Send it' }).click()
  // sent as the person's own words, as the answer to the question, which is settled with it
  await expect(panel).toHaveCount(0)
  await expect(list).toContainText('Shots 1 and 2, in this order. 0:29.')
  const said = (await api(page, 'GET', `/chat/rooms/${one}/messages`)).messages
  expect(said.at(-1).text).toBe('Shots 1 and 2, in this order. 0:29.')
  expect(said.find((m: any) => m.text.startsWith('Which shots')).asks.open).toBe(false)
})

// as an agent writes it: it draws from the newest feed alone
const MONITOR = `<!doctype html><meta charset="utf-8"><style>body{margin:0;padding:14px;font:15px sans-serif}</style><p id="now">Nothing cut yet</p>
<script>const q = new URLSearchParams(location.search); document.body.style.background = '#' + q.get('bg'); document.body.style.color = '#' + q.get('text')
addEventListener('message', (e) => { if (e.data?.evoflock === 'feed') now.textContent = 'Shot ' + e.data.data.shot + ' of ' + e.data.data.of })
parent.postMessage({ evoflock: 'answer', text: 'I answer for you' }, '*')</script>`

test('a live view of an agent stays over the writing field, shows what it is fed, folds, and is gone when taken down', async ({ page }) => {
  await enter(page, '#/talk')
  await api(page, 'POST', '/setup', { step: 'experimental', data: { experimental: ['panels'] } })
  v.view(3, 'Cutting the trailer now. The view shows the shot I am on.', MONITOR)
  const one = (await api(page, 'GET', '/chat')).rooms.find((r: any) => r.kind === 'one' && r.creature === 3).id
  await page.evaluate(() => import('/lib/house.js' as string).then((m) => m.refresh()))
  await page.evaluate(() => import('/lib/features.js' as string).then((m) => m.saveTrying(['panels'])))
  await page.evaluate((id) => import('/lib/chat.js' as string).then((m) => m.loadWords(id)), one)
  await page.evaluate((id) => { location.hash = `#/talk/${id}` }, one)
  const view = page.getByRole('region', { name: 'Live view by Pip' }), frame = view.frameLocator('iframe')
  await expect(view).toBeVisible()
  await expect(view).toContainText('Waits for its first news')
  await expect(frame.locator('#now')).toHaveText('Nothing cut yet')
  expect(await view.locator('iframe').getAttribute('sandbox')).toBe('allow-scripts')
  expect((await view.locator('.lvf').boundingBox())!.height).toBeCloseTo(220, -1)
  // over the writing field, and its words stand in the chat as any
  expect((await view.boundingBox())!.y).toBeLessThan((await page.locator('#tw').boundingBox())!.y)
  await expect(page.locator('#page')).toContainText('Cutting the trailer now.')
  // fed: the page hears it within a few seconds; nothing in the view is an answer
  v.feed(3, { shot: 3, of: 7 })
  await expect(frame.locator('#now')).toHaveText('Shot 3 of 7')
  await expect(view).toContainText('Live')
  await expect(page.locator('#page')).not.toContainText('I answer for you')
  await looks(page, 'live-view')
  // folded it keeps its line, and opened again it draws from the newest news
  await view.getByRole('button', { name: 'Fold' }).click()
  await expect(view.locator('iframe')).toHaveCount(0)
  v.feed(3, { shot: 5, of: 7 })
  await view.getByRole('button', { name: 'Show it' }).click()
  await expect(frame.locator('#now')).toHaveText('Shot 5 of 7')
  // taken down by the agent: gone from here, its page stays a file in the chat
  v.feed(3, { shot: 7, of: 7 }, true)
  await expect(view).toHaveCount(0)
  await expect(page.locator('#page')).toContainText('monitor.html')
  // a new view begins unfed; switched off, none is pinned
  v.view(3, 'Rendering the second cut.', MONITOR, 180)
  await page.evaluate((id) => import('/lib/chat.js' as string).then((m) => m.loadWords(id)), one)
  await expect(view).toBeVisible()
  await expect(frame.locator('#now')).toHaveText('Nothing cut yet')
  await page.evaluate(() => import('/lib/features.js' as string).then((m) => m.saveTrying([])))
  await expect(view).toHaveCount(0)
})
