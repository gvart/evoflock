// Screenshots of every view, desktop and phone, for a human to look at. They land in
// test-results/ui-shots/, which is not committed. The checks here are only that each view rendered
// without a console error (a CSP violation shows as one).
import { test, expect, type Page } from '@playwright/test'
import { makeWorld, PASSWORD, seedLeads, seedToday, CREATURE_UID, T0, type World } from './fixtures/seed.ts'

const DIR = 'test-results/ui-shots'
const TABS = ['now', 'timeline', 'talk', 'brain', 'self', 'origins', 'saidvsdid', 'controls', 'settings', 'accounts']
const SIZES = { desktop: { width: 1366, height: 900 }, phone: { width: 390, height: 844 } }

async function open(page: Page, w: World): Promise<string[]> {
  const errors: string[] = []
  await page.goto(w.base)
  await page.fill('#password', PASSWORD)
  await page.click('#login-form button[type="submit"]')
  await expect(page.locator('#app')).toBeVisible()
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()) })
  return errors
}

for (const [size, viewport] of Object.entries(SIZES)) {
  test(`every view renders cleanly: ${size}`, async ({ browser }) => {
    const w = await makeWorld({ settings: true })
    seedToday(w)
    const ctx = await browser.newContext({ viewport, deviceScaleFactor: 2, reducedMotion: 'reduce', timezoneId: 'Europe/Berlin' })
    const page = await ctx.newPage(); await page.clock.setFixedTime(T0) // the browser's now is the server's now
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
    const ctx = await browser.newContext({ viewport, deviceScaleFactor: 2, reducedMotion: 'reduce', timezoneId: 'Europe/Berlin' })
    const page = await ctx.newPage(); await page.clock.setFixedTime(T0) // the browser's now is the server's now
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
    const ctx = await browser.newContext({ viewport, deviceScaleFactor: 2, reducedMotion: 'reduce', timezoneId: 'Europe/Berlin' })
    const page = await ctx.newPage(); await page.clock.setFixedTime(T0) // the browser's now is the server's now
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

test('each mood band keeps the page legible, with its word and tint from the same reading', async ({ browser }) => {
  const w = await makeWorld({ settings: true })
  const ctx = await browser.newContext({ viewport: SIZES.desktop, reducedMotion: 'reduce', timezoneId: 'Europe/Berlin' })
  const page = await ctx.newPage(); await page.clock.setFixedTime(T0)
  const BANDS: [string, string, number | null, number | null][] = [
    ['bright', 'delighted', 0.7, 0.8], ['content', 'content', 0.6, 0.2], ['calm', 'calm', 0, 0.3],
    ['tense', 'uneasy', -0.6, 0.7], ['low', 'flat', -0.6, 0.2], ['unknown', 'mood unknown', null, null],
  ]
  const seen = new Set<string>()
  try {
    await open(page, w)
    let t = w.now.t
    for (const [band, label, valence, arousal] of BANDS) {
      const db = w.brain()
      if (valence === null) db.exec('DELETE FROM mood') // no reading at all: the unknown band
      else db.prepare('INSERT INTO mood (at, label, intensity, note, valence, arousal, source_wake) VALUES (?, ?, 0.5, NULL, ?, ?, 3)').run(++t, label, valence, arousal)
      db.close()
      await page.reload()
      await expect(page.locator('#mood')).toHaveText(label)
      await expect(page.locator('body')).toHaveAttribute('data-mood', band)
      await page.waitForTimeout(150)
      const now = await page.screenshot({ path: `${DIR}/mood-${band}-now.png` })
      seen.add(now.toString('base64'))
      await page.locator('.tabs button[data-tab="settings"]').click()
      await page.locator('#tab-settings').evaluate((n) => n.scrollIntoView())
      await page.waitForTimeout(100)
      await page.screenshot({ path: `${DIR}/mood-${band}-settings.png` })
      await page.locator('.tabs button[data-tab="now"]').click()
    }
    expect(seen.size).toBe(6)
  } finally { await ctx.close(); await w.close() }
})
