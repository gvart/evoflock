import { expect, test } from '@playwright/test'
import { told, type Told } from './fixtures/story.ts'
import { enter, fits } from './fixtures/story-page.ts'

let s: Told
test.beforeAll(async () => { s = await told({ projects: 0 }) })
test.afterAll(async () => { await s.house.close() })
// what came of each frame is told when a test fails: on a picture of the page an empty one says nothing
let seen: string[] = []
test.beforeEach(({ page }) => {
  seen = []
  const note = (what: string, url: string) => { if (url.includes('/canvas/') && !url.includes('/picture')) seen.push(`${what} ${new URL(url).pathname}`) }
  page.on('request', (r) => note('asked', r.url())); page.on('response', (r) => note(String(r.status()), r.url()))
  page.on('requestfailed', (r) => note(r.failure()?.errorText ?? 'failed', r.url())); page.on('framenavigated', (f) => note('shown', f.url()))
})
test.afterEach(({ page }, info) => { if (info.status !== info.expectedStatus) console.log([...seen, `now: ${page.frames().map((f) => f.url()).join(' ')}`].join('\n')) })
// what the browser says of the policy that closes the page in, and of what the second probe may not load, is as it should be
const known = /ERR_NETWORK_ACCESS_REVOKED|Permissions-Policy|directive 'webrtc'|origin-keyed/

test('a picture of its page, the ones before it, and live only after a press', async ({ page }) => {
  const wrong = await enter(page, s.house.base, '#/c/1/canvas')
  await expect(page.getByAltText(/^The page Alba made/)).toHaveJSProperty('naturalWidth', 960)
  await expect(page.locator('.cvt')).toHaveCount(3)
  await expect(page.getByRole('button', { name: 'Newer one' })).toBeDisabled()
  await page.getByRole('button', { name: 'Older one' }).click()
  await expect(page.getByText('No picture could be made of this one.')).toBeVisible()
  await page.locator('.cvt').last().click()
  await expect(page.getByRole('button', { name: 'Older one' })).toBeDisabled()
  await expect(page.getByAltText(/^The page Alba made/)).toHaveJSProperty('naturalWidth', 640)
  await page.locator('.cvt').first().click()
  await expect(page.locator('iframe')).toHaveCount(0)

  await page.getByRole('button', { name: 'Run it live' }).focus()
  await page.keyboard.press('Enter')
  const live = page.frameLocator('.lv iframe')
  await expect(live.locator('h1')).toHaveText('Night, with bars')
  await expect(live.locator('#n')).not.toHaveText('0')
  await expect(page.getByRole('button', { name: 'Stop' })).toBeFocused()
  expect(await page.locator('.lv iframe').evaluate((f) => [f.getAttribute('sandbox'), f.getAttribute('allow'), f.getAttribute('referrerpolicy')])).toEqual(['allow-scripts', '', 'no-referrer'])
  // it goes on running while the page around it is drawn again
  const n = Number(await live.locator('#n').textContent())
  await page.waitForTimeout(5500)
  expect(Number(await live.locator('#n').textContent())).toBeGreaterThan(n)
  await page.getByRole('button', { name: 'Stop' }).press('Enter')
  await expect(page.locator('iframe')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Run it live' })).toBeFocused()

  // another picture, and another page, end it too
  await page.getByRole('button', { name: 'Run it live' }).click()
  await expect(live.locator('h1')).toBeVisible()
  await page.locator('.cvt').last().click()
  await expect(page.locator('iframe')).toHaveCount(0)
  await page.getByRole('button', { name: 'Run it live' }).click()
  await expect(live.locator('h1')).toHaveText('A small garden')
  await page.getByRole('link', { name: 'Days' }).click()
  await expect(page.locator('iframe')).toHaveCount(0)
  // the page that was left is there until it has faded
  await expect(page.locator('#page > .body')).toHaveCount(1)
  await page.goBack()
  await expect(page.locator('#page > .body')).toHaveCount(1)
  await expect(page.getByRole('button', { name: 'Run it live' })).toBeVisible()
  await expect(page.locator('iframe')).toHaveCount(0)
  expect(wrong.filter((w) => !known.test(w))).toEqual([])
})

test('a browser that can not close it in shows only the picture', async ({ browser }) => {
  const page = await browser.newPage({ userAgent: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/140.0.0.0 Safari/537.36' })
  await enter(page, s.house.base, '#/c/1/canvas')
  await expect(page.getByText('It can run live in Chrome and Edge 152 or newer. This browser shows the picture.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Run it live' })).toHaveCount(0)
  await page.close()
})

test('nothing there yet; it fits every window', async ({ page }) => {
  await enter(page, s.house.base, '#/c/2/canvas')
  await expect(page.getByRole('heading', { name: 'It hasn’t put anything here yet' })).toBeVisible()
  await fits(page)
  await page.evaluate(() => { location.hash = '#/c/1/canvas' })
  await page.locator('.cvt').first().waitFor()
  await fits(page)
})

test('a press on "Run it live" right after another picture was chosen runs that one, however late the address follows', async ({ page }) => {
  await page.addInitScript(() => {
    if (window !== top) return
    let again = false
    addEventListener('hashchange', (e) => { if (again) return; e.stopImmediatePropagation(); setTimeout(() => { again = true; dispatchEvent(new HashChangeEvent('hashchange')); again = false }, 1000) })
  })
  await enter(page, s.house.base, '#/c/1/canvas')
  await expect(page.getByRole('button', { name: 'Run it live' })).toBeVisible()
  await page.locator('.cvt').last().click()
  await page.getByRole('button', { name: 'Run it live' }).click()
  const live = page.frameLocator('.lv iframe')
  await expect(live.locator('h1')).toHaveText('A small garden')
  await page.waitForTimeout(1300)
  await expect(live.locator('h1')).toHaveText('A small garden')
  await expect(page).toHaveURL(/canvas\/\d+$/)
  await expect(page.locator('.cvt').last()).toHaveAttribute('aria-pressed', 'true')
})
