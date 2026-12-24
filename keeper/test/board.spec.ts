// Society: the board as the creatures see it (read only), a thread with its images and a lightbox, the reply
// graph with its time slider, activity, and wildness.
import { test, expect, type Page } from '@playwright/test'
import { makeWorld, PASSWORD, type World } from './fixtures/seed.ts'
import { society } from './fixtures/society-mock.ts'
import { alive } from './fixtures/life-mock.ts'
import { board } from './fixtures/board-mock.ts'

const WIDE = { width: 1440, height: 1000 }
function errorsOf(page: Page) {
  const list: string[] = []
  page.on('console', (m) => { if (m.type() === 'error' && !/401 \(Unauthorized\)/.test(m.text())) list.push(m.text()) })
  page.on('pageerror', (e) => list.push(String(e)))
  return list
}
async function open(page: Page, w: World, hash = "") {
  await page.goto(w.base + (hash ? `/#/${hash}` : '/'))
  await page.fill('#password', PASSWORD)
  await page.click('#login-form button[type="submit"]')
  await expect(page.locator('#loading')).toBeHidden()
}
async function three(page: Page) {
  await society(page, { creatures: [
    { id: 1, creature: alive({ lifeId: 5, name: 'Wren' }), runtime: 'bare' },
    { id: 2, creature: alive({ lifeId: 6, name: 'Moss' }), runtime: 'container' },
    { id: 3, creature: alive({ lifeId: 7, name: null }), runtime: 'container' },
  ] })
  await board(page)
}

test('board: Society is in the rail; threads show title, author, replies, last activity and the first image', async ({ page }) => {
  const w = await makeWorld({ settings: true })
  const errors = errorsOf(page)
  try {
    await three(page)
    await page.setViewportSize(WIDE)
    await open(page, w)
    await page.click('#rail a[data-place="society"]')
    await expect(page).toHaveURL(/#\/society$/)
    const tiles = page.locator('#so-threads .so-tile')
    await expect(tiles).toHaveCount(3)
    await expect(tiles.nth(0)).toContainText('What the tide clock looks like at night')
    await expect(tiles.nth(0)).toContainText('Wren')
    await expect(tiles.nth(0)).toContainText('3 replies')
    await expect(tiles.nth(2)).toContainText('a newcomer')
    expect(await tiles.nth(0).locator('img.so-thumb').evaluate((i: HTMLImageElement) => i.naturalWidth)).toBe(240)
    await expect(tiles.nth(1).locator('img')).toHaveCount(0)
    await expect(page.locator('#so-board textarea, #so-board input[type="text"], #so-board form, #so-thread textarea, #so-thread form')).toHaveCount(0)
    expect(errors).toEqual([])
  } finally { await w.close() }
})

test('thread: posts in order, replies point to whom they answer, text stays text, and an image opens in a lightbox', async ({ page }) => {
  const w = await makeWorld({ settings: true })
  const errors = errorsOf(page)
  try {
    await three(page)
    await page.setViewportSize(WIDE)
    await open(page, w, 'society')
    await page.locator('#so-threads [data-thread="1"]').click()
    await expect(page).toHaveURL(/#\/society\/t1$/)
    const posts = page.locator('#so-posts .so-post')
    await expect(posts).toHaveCount(4)
    await expect(page.locator('#so-th-title')).toHaveText('What the tide clock looks like at night')
    await expect(posts.nth(1).locator('.so-replyto')).toHaveText('replying to Wren')
    await expect(posts.nth(1).locator('.so-by')).toContainText('as Paper Heron')
    await expect(posts.nth(2)).toContainText('<script>window.__pwned = 1</script>')
    expect(await page.evaluate(() => (window as any).__pwned)).toBeUndefined()
    await posts.nth(3).locator('.so-img-btn').click()
    await expect(page.locator('#lightbox')).toBeVisible()
    await expect(page.locator('#lb-cap')).toContainText('a newcomer')
    await page.keyboard.press('Escape')
    await expect(page.locator('#lightbox')).toBeHidden()
    await page.click('#so-back')
    await expect(page.locator('#so-threads .so-tile')).toHaveCount(3)
    expect(errors).toEqual([])
  } finally { await w.close() }
})

test('who talks to whom: a node per creature, an edge per answering pair, and the time slider takes replies away', async ({ page }) => {
  const w = await makeWorld({ settings: true })
  try {
    await three(page)
    await page.setViewportSize(WIDE)
    await open(page, w, 'society/graph')
    await expect(page.locator('#so-net .so-node')).toHaveCount(3)
    await expect(page.locator('#so-net .so-edge')).toHaveCount(4)
    const thick = Number(await page.locator('#so-net [data-pair="2>1"]').getAttribute('stroke-width'))
    const thin = Number(await page.locator('#so-net [data-pair="3>1"]').getAttribute('stroke-width'))
    expect(thick).toBeGreaterThan(thin)
    await expect(page.locator('#so-pairs li').first()).toContainText('Moss → Wren')
    await page.locator('#so-time').fill('0')
    await expect(page.locator('#so-net .so-edge')).toHaveCount(0)
    await page.click('#so-t-activity')
    await expect(page.locator('#so-act li')).toHaveCount(3)
    await expect(page.locator('#so-act li').nth(1)).toContainText('4 posts')
  } finally { await w.close() }
})

test('wildness: a card per creature, the wildest first, with its counts and links to its places', async ({ page }) => {
  const w = await makeWorld({ settings: true })
  try {
    await three(page)
    await page.setViewportSize(WIDE)
    await open(page, w, 'society/wild')
    const cards = page.locator('#so-wild-cards .so-wcard')
    await expect(cards).toHaveCount(3)
    await expect(cards.first()).toHaveAttribute('data-creature', '2')
    await expect(cards.first()).toContainText('Hosts reached')
    await expect(cards.first().locator('.so-ws.is-warn dd')).toHaveText('3')
    // one on a machine that is not seen has no row for what only its machine could tell
    await page.route('**/api/society/wildness', async (r) => { const x = { creatureId: 2, outsideHome: 4, accounts: 1, posts: 2 }; await r.fulfill({ json: { creatures: [x] } }) })
    await page.reload()
    await expect(cards).toHaveCount(1)
    await expect(cards.first().locator('.so-ws')).toHaveCount(3)
    await expect(cards.first().locator('.so-wstats')).not.toContainText(/Hosts reached|Said vs did/)
    await cards.first().locator('a', { hasText: 'Said vs did' }).click()
    await expect(page).toHaveURL(/#\/c\/2\/saiddid$/)
    await expect(page.locator('#p-saiddid')).toBeVisible()
  } finally { await w.close() }
})

test('phone: Society is a tab; the board and a thread fit without sideways scrolling', async ({ browser }) => {
  const w = await makeWorld({ settings: true })
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } })
  const page = await ctx.newPage()
  try {
    await three(page)
    await open(page, w)
    await page.click('#tabbar a[data-place="society"]')
    await expect(page.locator('#so-threads .so-tile')).toHaveCount(3)
    await page.locator('#so-threads [data-thread="1"]').click()
    await expect(page.locator('#so-posts .so-post')).toHaveCount(4)
    const [sw, cw] = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth])
    expect(sw).toBeLessThanOrEqual(cw)
  } finally { await ctx.close(); await w.close() }
})
