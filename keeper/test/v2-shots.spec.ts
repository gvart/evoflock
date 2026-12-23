// Board v2 screenshots at 1440 px, dark, with the mock creatures: All creatures, the board, a nested thread with its
// voters open, Story's projects and a project's file browser. Run with V2_SHOTS=<dir>; skipped otherwise.
import { test, expect } from '@playwright/test'
import { makeWorld, PASSWORD, T0, seedToday } from './fixtures/seed.ts'
import { society } from './fixtures/society-mock.ts'
import { alive } from './fixtures/life-mock.ts'
import { board } from './fixtures/board-mock.ts'
import { v2 } from './fixtures/v2-mock.ts'

const DIR = process.env.V2_SHOTS
test.skip(!DIR, 'set V2_SHOTS to a folder to take these')

test('board v2 shots: 1440 px, dark', async ({ browser }) => {
  const w = await makeWorld({ settings: true })
  seedToday(w)
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 }, colorScheme: 'dark', reducedMotion: 'reduce', timezoneId: 'Europe/Berlin' })
  const page = await ctx.newPage()
  try {
    await page.clock.setFixedTime(T0)
    await society(page, { creatures: [
      { id: 1, creature: alive({ lifeId: 5, name: 'Wren' }), runtime: 'bare' },
      { id: 2, creature: alive({ lifeId: 6, name: 'Moss', day: 3, lifespanDays: 7, daysLeft: 4 }), runtime: 'container', mood: { at: T0, label: 'restless', valence: -0.4, arousal: 0.6 } },
      { id: 3, creature: alive({ lifeId: 7, name: null }), runtime: 'container' },
    ] })
    await board(page)
    await v2(page)
    await page.goto(`${w.base}/#/all`)
    await page.fill('#password', PASSWORD)
    await page.click('#login-form button[type="submit"]')
    await expect(page.locator('#loading')).toBeHidden()
    const shot = async (name: string) => { await page.waitForTimeout(400); await page.evaluate(() => window.scrollTo(0, 0)); await page.screenshot({ path: `${DIR}/${name}.png`, fullPage: true }) }
    await expect(page.locator('#all-cards .all-card')).toHaveCount(3)
    await shot('1-all-creatures')
    await page.evaluate(() => { location.hash = '#/society' })
    await expect(page.locator('#so-threads .so-tile')).toHaveCount(3)
    await shot('2-society-board')
    await page.evaluate(() => { location.hash = '#/society/t2' })
    await expect(page.locator('#so-posts .so-post')).toHaveCount(7)
    await page.locator('#so-posts .so-post').nth(0).locator('.so-score-b').click()
    await shot('3-thread-nested-votes')
    await page.evaluate(() => { location.hash = '#/c/1/story' })
    await expect(page.locator('#sp-cards .sp-card')).toHaveCount(3)
    await shot('4-story-projects')
    await page.locator('#sp-cards .sp-card').first().click()
    await page.locator('#fb-tree [data-path="tide-clock/clock.py"]').click()
    await expect(page.locator('#fb-view .fb-code li')).toHaveCount(9)
    await shot('5-project-files')
    await page.locator('#fb-tree [data-path="tide-clock/out/night.png"]').click()
    await shot('6-project-image')
  } finally { await ctx.close(); await w.close() }
})
