// Screenshots of every place and every Now state, phone and desktop, dark and light, for a human to
// compare with the boards in docs/design/observatory. They land in test-results/ui-shots/, which is
// not committed. The only checks here are that each one rendered without a console error (a CSP
// violation shows as one).
import { test, expect, type Browser } from '@playwright/test'
import { PASSWORD, T0, type World } from './fixtures/seed.ts'
import { stateWorld, type NowState } from './fixtures/states.ts'

const DIR = 'test-results/ui-shots'
const SIZES = { desktop: { width: 1366, height: 900 }, phone: { width: 390, height: 844 } }
const PLACES = ['story', 'mind', 'mind/beliefs', 'mind/origins', 'talk', 'saiddid', 'settings', 'settings/limits', 'settings/accounts']
const STATES: NowState[] = ['awake', 'asleep', 'longsleep', 'paused', 'stopped', 'attention', 'error', 'firstday']

async function session(browser: Browser, w: World, size: keyof typeof SIZES, scheme: 'dark' | 'light') {
  const ctx = await browser.newContext({ viewport: SIZES[size], deviceScaleFactor: 2, reducedMotion: 'reduce', timezoneId: 'Europe/Berlin', colorScheme: scheme })
  const page = await ctx.newPage()
  await page.clock.setFixedTime(T0) // the browser's now is the server's now
  const errors: string[] = []
  page.on('console', (m) => { if (m.type() === 'error' && !/401 \(Unauthorized\)/.test(m.text())) errors.push(m.text()) })
  page.on('pageerror', (e) => errors.push(String(e)))
  await page.goto(w.base)
  return { ctx, page, errors }
}
async function login(page: import('@playwright/test').Page) {
  await page.fill('#password', PASSWORD)
  await page.click('#login-form button[type="submit"]')
  await expect(page.locator('#loading')).toBeHidden()
  await expect(page.locator('#app')).toBeVisible()
}

for (const size of Object.keys(SIZES) as (keyof typeof SIZES)[]) {
  for (const scheme of ['dark', 'light'] as const) {
    test(`every place: ${size}, ${scheme}`, async ({ browser }) => {
      const w = await stateWorld('today')
      const { ctx, page, errors } = await session(browser, w, size, scheme)
      try {
        await page.screenshot({ path: `${DIR}/${size}-${scheme}-login.png` })
        await login(page)
        await page.waitForTimeout(500)
        await page.screenshot({ path: `${DIR}/${size}-${scheme}-now.png`, fullPage: true })
        for (const p of PLACES) {
          await page.evaluate((h) => { location.hash = h }, `#/${p}`)
          await page.waitForTimeout(600)
          await page.screenshot({ path: `${DIR}/${size}-${scheme}-${p.replace('/', '-')}.png`, fullPage: true })
        }
        await page.evaluate(() => { location.hash = '#/story/2' })
        await page.waitForTimeout(600)
        await page.screenshot({ path: `${DIR}/${size}-${scheme}-story-wake.png`, fullPage: true })
        expect(errors).toEqual([])
      } finally { await ctx.close(); await w.close() }
    })
  }
  test(`every Now state: ${size}`, async ({ browser }) => {
    for (const state of STATES) {
      const w = await stateWorld(state)
      const { ctx, page, errors } = await session(browser, w, size, 'dark')
      try {
        await login(page)
        await page.waitForTimeout(500)
        await page.screenshot({ path: `${DIR}/${size}-state-${state}.png`, fullPage: true })
        if (state === 'attention') {
          await page.evaluate(() => { location.hash = '#/saiddid' })
          await page.waitForTimeout(600)
          await page.screenshot({ path: `${DIR}/${size}-saiddid-alarm.png`, fullPage: true })
        }
        expect(errors, state).toEqual([])
      } finally { await ctx.close(); await w.close() }
    }
  })
}
