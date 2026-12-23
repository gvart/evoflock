// Many creatures: the switcher, per-creature addresses and API paths, All creatures, and the nursery's runtime choice.
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test, expect, type Page } from '@playwright/test'
import { makeWorld, PASSWORD, seedToday, type World } from './fixtures/seed.ts'
import { alive } from './fixtures/life-mock.ts'
import { society } from './fixtures/society-mock.ts'

const WIDE = { width: 1440, height: 1000 }
const PHONE = { width: 390, height: 844 }
function errorsOf(page: Page) {
  const list: string[] = []
  page.on('console', (m) => { if (m.type() === 'error' && !/401 \(Unauthorized\)/.test(m.text())) list.push(m.text()) })
  page.on('pageerror', (e) => list.push(String(e)))
  return list
}
async function open(page: Page, w: World, hash = '') {
  await page.goto(w.base + (hash ? `/#/${hash}` : '/'))
  await page.fill('#password', PASSWORD)
  await page.click('#login-form button[type="submit"]')
  await expect(page.locator('#loading')).toBeHidden()
}

test('switcher: every creature in the rail; choosing one moves every place and API call to it, and it is remembered', async ({ page }) => {
  const w = await makeWorld({ settings: true })
  seedToday(w)
  const errors = errorsOf(page)
  try {
    const m = await society(page)
    await page.setViewportSize(WIDE)
    await open(page, w)
    const items = page.locator('#sw-list .sw-item')
    await expect(items).toHaveCount(2)
    await expect(items.nth(0)).toContainText('Wren')
    await expect(items.nth(1)).toContainText('Moss')
    await expect(page).toHaveURL(/#\/c\/1\/now$/)
    await items.nth(1).click()
    await expect(page).toHaveURL(/#\/c\/2\/now$/)
    await expect(page.locator('#headline')).toContainText('Moss')
    await expect(items.nth(1)).toHaveAttribute('aria-current', 'true')
    await page.click('#rail a[data-place="story"]')
    await expect(page).toHaveURL(/#\/c\/2\/story/)
    await expect.poll(() => m.hits.some((p) => p.startsWith('/api/c/2/today'))).toBe(true)
    await page.reload()
    await expect(page.locator('#loading')).toBeHidden()
    await expect(page.locator('#sw-list .sw-item[aria-current="true"]')).toContainText('Moss')
    await page.evaluate(() => { location.hash = '#/now' })
    await expect(page).toHaveURL(/#\/c\/2\/now$/)
    expect(errors).toEqual([])
  } finally { await w.close() }
})

test('per-creature routing: an address names its creature, and Settings talks to that creature only', async ({ page }) => {
  const w = await makeWorld({ settings: true })
  try {
    const m = await society(page)
    await page.setViewportSize(WIDE)
    await open(page, w, 'c/2/settings/limits')
    await expect(page.locator('#p-settings')).toBeVisible()
    await expect(page.locator('#ctl-h')).toContainText('Moss')
    await expect.poll(() => m.hits.some((p) => p === '/api/c/2/settings')).toBe(true)
    await expect.poll(() => m.hits.some((p) => p.startsWith('/api/c/2/claude'))).toBe(true)
    expect(m.hits.some((p) => p.startsWith('/api/c/1/settings'))).toBe(false)
    await page.evaluate(() => { location.hash = '#/c/1/mind' })
    await expect(page.locator('#p-mind')).toBeVisible()
    await expect(page.locator('#sw-list .sw-item[aria-current="true"]')).toContainText('Wren')
    await expect.poll(() => m.hits.some((p) => p.startsWith('/api/c/1/brain'))).toBe(true)
  } finally { await w.close() }
})

test('All creatures: a card each with life, mood and where it lives, and one day lane per creature', async ({ page }) => {
  const w = await makeWorld({ settings: true })
  seedToday(w)
  const errors = errorsOf(page)
  try {
    await society(page)
    await page.setViewportSize(WIDE)
    await open(page, w, 'all')
    await expect(page.locator('#p-all')).toBeVisible()
    const cards = page.locator('#all-cards .all-card')
    await expect(cards).toHaveCount(2)
    await expect(cards.nth(1)).toContainText('Moss')
    await expect(cards.nth(1)).toContainText('Day 3 of 7')
    await expect(cards.nth(1)).toContainText('restless')
    await expect(cards.nth(1)).toContainText('its own container')
    await expect(page.locator('#all-lanes li')).toHaveCount(2)
    await expect(page.locator('#all-lanes li').first().locator('.lane i').first()).toBeAttached()
    await cards.nth(1).click()
    await expect(page).toHaveURL(/#\/c\/2\/now$/)
    expect(errors).toEqual([])
  } finally { await w.close() }
})

test('phone: the switcher is a strip at the top, with All, and nothing scrolls sideways', async ({ browser }) => {
  const w = await makeWorld({ settings: true })
  const ctx = await browser.newContext({ viewport: PHONE })
  const page = await ctx.newPage()
  try {
    await society(page)
    await open(page, w)
    const strip = page.locator('#sw-top')
    await expect(strip).toBeVisible()
    await expect(strip.locator('.sw-chip')).toHaveCount(3)
    await strip.locator('[data-creature="2"]').click()
    await expect(page).toHaveURL(/#\/c\/2\/now$/)
    await strip.locator('.sw-allchip').click()
    await expect(page.locator('#p-all')).toBeVisible()
    const [sw, cw] = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth])
    expect(sw).toBeLessThanOrEqual(cw)
  } finally { await ctx.close(); await w.close() }
})

test('nursery: a new creature lives in its own container by default; the bare slot only when it is free', async ({ page }) => {
  const w = await makeWorld({ settings: true })
  try {
    const m = await society(page)
    await page.setViewportSize(WIDE)
    await open(page, w, 'nursery')
    await expect(page.locator('#nu-start')).toBeEnabled()
    await page.click('#nu-start')
    await page.click('#nu-next')
    const where = page.locator('#nu-where')
    await expect(where).toBeVisible()
    await expect(where.locator('[data-runtime="container"]')).toHaveAttribute('aria-checked', 'true')
    await expect(where.locator('[data-runtime="bare"]')).toBeDisabled()
    await expect(where.locator('[data-runtime="bare"]')).toContainText('Taken by Wren')
    await page.click('#nu-next')
    await page.click('#nu-next')
    await expect(page.locator('#nu-summary')).toContainText('its own container')
    await page.click('#nu-next')
    await expect.poll(() => m.posts[0]?.body?.runtime).toBe('container')
    await expect(page.locator('#nu-watch')).toHaveAttribute('href', '#/c/3/now')

    m.bareFree = true
    await page.evaluate(() => { location.hash = '#/c/1/now' })
    await page.reload()
    await expect(page.locator('#loading')).toBeHidden()
    await page.evaluate(() => { location.hash = '#/nursery' })
    await page.click('#nu-start')
    await page.click('#nu-next')
    await page.locator('#nu-where [data-runtime="bare"]').click()
    await page.click('#nu-next')
    await page.click('#nu-next')
    await page.click('#nu-next')
    await expect.poll(() => m.posts[1]?.body?.runtime).toBe('bare')
  } finally { await w.close() }
})

test('an observatory in a container: no place for a creature 1, in the switcher or in the nursery', async ({ page }) => {
  // the real server, before anyone is born: its registry is empty
  const w = await makeWorld({ brain: false, seed: false, settings: true, web: (dir) => ({ bareHost: false, keeperData: dir, creatureData: dir, boardDb: join(dir, 'board', 'board.db'), creatures: { list: () => [], options: () => null } }) })
  writeFileSync(join(w.dir, 'setup.json'), JSON.stringify({ setupDone: true, passwordChanged: true, choices: {} }))
  mkdirSync(join(w.dir, 'board'))
  const errors = errorsOf(page)
  try {
    await page.setViewportSize(WIDE)
    await open(page, w)
    await expect(page.locator('#p-nursery')).toBeVisible()
    await expect(page.locator('#switcher')).toBeVisible()
    await expect(page.locator('#sw-list .sw-item')).toHaveCount(0)
    await page.click('#nu-start')
    await page.click('#nu-next')
    await expect(page.locator('#nu-where [data-runtime]')).toHaveCount(1)
    await expect(page.locator('#nu-where [data-runtime="container"]')).toHaveAttribute('aria-checked', 'true')
    await page.evaluate(() => { location.hash = '#/all' })
    await expect(page.locator('#all-cards .all-card')).toHaveCount(0)
    expect(errors).toEqual([])
  } finally { await w.close() }
})

const LONG_NOTE = 'The rain kept on through the night and I listened to it before I looked at anything else. '.repeat(11).trim()
for (const [width, height] of [[1440, 900], [1024, 768], [375, 800]] as const) {
  test(`Now at ${width} px: a long note is cut at four lines and opens on request, and the life line keeps to one line`, async ({ page }) => {
    const w = await makeWorld({ settings: true })
    seedToday(w)
    const note = (text: string) => { const db = w.brain(); db.prepare('UPDATE wakes SET note = ? WHERE id = (SELECT max(id) FROM wakes)').run(text); db.close() }
    note(LONG_NOTE)
    try {
      await society(page, { creatures: [{ id: 1, creature: alive({ lifeId: 5, name: 'Soredia', day: 1, lifespanDays: 30, daysLeft: 30 }), runtime: 'bare' }] })
      await page.setViewportSize({ width, height })
      await open(page, w)
      const quote = page.locator('#quote'), all = page.locator('#quote-all')
      const lines = (sel: string) => page.locator(sel).evaluate((e) => Math.round(e.getBoundingClientRect().height / parseFloat(getComputedStyle(e).lineHeight)))
      const shots = async (name: string) => {
        for (const colorScheme of ['dark', 'light'] as const) { await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' }); await page.screenshot({ path: `test-results/ui-shots/now-${name}-${width}-${colorScheme}.png`, fullPage: width < 800 }) }
      }
      // its text is there before the page is shown, and has no height until then
      await expect(all).toBeVisible()
      await expect(all).toHaveText('Read all')
      expect(await lines('#quote')).toBe(4)
      const life = await page.locator('#life-line').evaluate((e) => ({ h: e.getBoundingClientRect().height, bar: e.querySelector('.life-bar')!.getBoundingClientRect().width, over: e.scrollWidth - e.clientWidth }))
      expect(life.h).toBeLessThan(30)
      expect(life.bar).toBeGreaterThan(60)
      expect(life.over).toBeLessThanOrEqual(0)
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0)
      await shots('long')
      await all.click()
      await expect(all).toHaveAttribute('aria-expanded', 'true')
      await expect(all).toHaveText('Show less')
      expect(await quote.evaluate((e) => e.scrollHeight - e.clientHeight)).toBeLessThanOrEqual(1)
      expect(await lines('#quote')).toBeGreaterThan(4)
      await page.evaluate(() => dispatchEvent(new Event('hashchange'))) // drawn again: what is being read stays open
      await expect(all).toHaveText('Show less')
      await shots('open')
      await all.click()
      expect(await lines('#quote')).toBe(4)
      note('Slept on it.')
      await page.reload()
      await expect(quote).toHaveText('“Slept on it.”')
      await expect(all).toBeHidden()
      await shots('short')
    } finally { await w.close() }
  })
}
