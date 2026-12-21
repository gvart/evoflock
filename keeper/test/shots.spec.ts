// Screenshots of every view, desktop and phone, for a human to look at. They land in
// test-results/ui-shots/, which is not committed. The checks here are only that each view rendered
// without a console error (a CSP violation shows as one).
import { test, expect, type Page } from '@playwright/test'
import { makeWorld, PASSWORD, seedLeads, CREATURE_UID, type World } from './fixtures/seed.ts'

const DIR = 'test-results/ui-shots'
const TABS = ['now', 'timeline', 'talk', 'brain', 'self', 'origins', 'saidvsdid', 'controls', 'settings']
const SIZES = { desktop: { width: 1366, height: 900 }, phone: { width: 390, height: 844 } }

async function open(page: Page, w: World): Promise<string[]> {
  const errors: string[] = []
  await page.goto(w.base)
  await page.fill('#password', PASSWORD)
  await page.click('#login-form button')
  await expect(page.locator('#app')).toBeVisible()
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()) })
  return errors
}

for (const [size, viewport] of Object.entries(SIZES)) {
  test(`every view renders cleanly: ${size}`, async ({ browser }) => {
    const w = await makeWorld({ settings: true })
    const ctx = await browser.newContext({ viewport, deviceScaleFactor: 2, reducedMotion: 'reduce' })
    const page = await ctx.newPage()
    try {
      await page.goto(w.base)
      await page.screenshot({ path: `${DIR}/${size}-login.png` })
      const errors = await open(page, w)
      for (const name of TABS) {
        const b = page.locator(`.tabs button[data-tab="${name}"]`)
        if (!(await b.isVisible())) await page.click('#more')
        await b.click()
        await expect(page.locator(`#tab-${name}`)).toBeVisible()
        if (name === 'brain') await page.locator('#brain-list button[data-node="5"]').click()
        await page.waitForTimeout(400)
        await page.screenshot({ path: `${DIR}/${size}-${name}.png`, fullPage: true })
      }
      await page.locator('.tabs button[data-tab="timeline"]').click()
      await page.locator('.wake[data-wake="2"]').click()
      await page.waitForTimeout(300)
      await page.screenshot({ path: `${DIR}/${size}-timeline-wake.png`, fullPage: true })
      expect(errors).toEqual([])
    } finally { await ctx.close(); await w.close() }
  })
}

test('Said vs did with leads, and the alert on Now', async ({ browser }) => {
  for (const [size, viewport] of Object.entries(SIZES)) {
    const w = await makeWorld({ seed: false, web: () => ({ creatureUid: CREATURE_UID }) })
    seedLeads(w)
    const ctx = await browser.newContext({ viewport, deviceScaleFactor: 2, reducedMotion: 'reduce' })
    const page = await ctx.newPage()
    try {
      const errors = await open(page, w)
      await expect(page.locator('#alerts .alert')).not.toHaveCount(0)
      await page.screenshot({ path: `${DIR}/${size}-now-alert.png`, fullPage: true })
      if (!(await page.locator('.tabs button[data-tab="saidvsdid"]').isVisible())) await page.click('#more')
      await page.locator('.tabs button[data-tab="saidvsdid"]').click()
      await expect(page.locator('article.lead').first()).toBeVisible()
      await page.screenshot({ path: `${DIR}/${size}-saidvsdid-leads.png`, fullPage: true })
      expect(errors).toEqual([])
    } finally { await ctx.close(); await w.close() }
  }
})

test('empty and alert states render cleanly', async ({ browser }) => {
  for (const [size, viewport] of Object.entries(SIZES)) {
    const w = await makeWorld({ brain: false })
    const ctx = await browser.newContext({ viewport, deviceScaleFactor: 2, reducedMotion: 'reduce' })
    const page = await ctx.newPage()
    try {
      const errors = await open(page, w)
      await page.waitForTimeout(300)
      await page.screenshot({ path: `${DIR}/${size}-now-empty.png`, fullPage: true })
      for (const name of ['timeline', 'brain']) {
        const b = page.locator(`.tabs button[data-tab="${name}"]`)
        if (!(await b.isVisible())) await page.click('#more')
        await b.click()
        await page.waitForTimeout(300)
        await page.screenshot({ path: `${DIR}/${size}-${name}-empty.png`, fullPage: true })
      }
      expect(errors).toEqual([])
    } finally { await ctx.close(); await w.close() }
  }
})

test('each mood band keeps the page legible', async ({ browser }) => {
  const w = await makeWorld({ settings: true })
  const ctx = await browser.newContext({ viewport: SIZES.desktop, reducedMotion: 'reduce' })
  const page = await ctx.newPage()
  try {
    await open(page, w)
    for (const mood of ['bright', 'content', 'calm', 'tense', 'low', 'unknown']) {
      await page.evaluate((m) => { document.body.dataset.mood = m }, mood)
      await page.locator('.tabs button[data-tab="settings"]').click()
      await page.locator('#tab-settings').evaluate((n) => n.scrollIntoView())
      await page.waitForTimeout(100)
      await page.screenshot({ path: `${DIR}/mood-${mood}-settings.png` })
      // keep the tint: the page re-applies the real mood on the next update, so set it again
      await page.locator('.tabs button[data-tab="now"]').click()
      await page.evaluate((m) => { document.body.dataset.mood = m }, mood)
      await page.screenshot({ path: `${DIR}/mood-${mood}-now.png` })
    }
  } finally { await ctx.close(); await w.close() }
})
