// Screenshots of every place and every Now state, phone and desktop, dark and light, for a human to
// compare with the boards in docs/design/observatory. They land in test-results/ui-shots/, which is
// not committed. The only checks here are that each one rendered without a console error (a CSP
// violation shows as one).
import { test, expect, type Browser } from '@playwright/test'
import { PASSWORD, T0, type World } from './fixtures/seed.ts'
import { stateWorld, type NowState } from './fixtures/states.ts'
import { mock, alive, DAY } from './fixtures/life-mock.ts'

const DIR = 'test-results/ui-shots'
const SIZES = { desktop: { width: 1440, height: 900 }, phone: { width: 390, height: 844 } }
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

for (const size of Object.keys(SIZES) as (keyof typeof SIZES)[]) {
  test(`the life cycle: ${size}`, async ({ browser }) => {
    const shots: [string, Parameters<typeof mock>[1], string, (p: import('@playwright/test').Page) => Promise<void>][] = [
      ['setup-1', { setupDone: false, creature: null }, '', async () => {}],
      ['setup-3', { setupDone: false, claude: 'not-connected', claudeKind: null, creature: null }, '', async (p) => { await p.click('#su-steps li:nth-child(1) button'); await p.evaluate(() => { for (let i = 0; i < 2; i++) (document.getElementById('su-next') as HTMLButtonElement).click() }); await p.fill('#su-p1', 'a long password').catch(() => {}); await p.fill('#su-p2', 'a long password').catch(() => {}); await p.click('#su-next'); await p.waitForTimeout(300) }],
      ['nursery', { creature: null }, '', async () => {}],
      ['nursery-1', { creature: null }, '', async (p) => { await p.click('#nu-start') }],
      ['nursery-3', { creature: null }, '', async (p) => { await p.click('#nu-start'); for (let i = 0; i < 3; i++) await p.click('#nu-next') }],
      ['now-life', {}, '', async () => {}],
      ['dead', { creature: alive({ lifeId: 1, state: 'dead', day: 30, daysLeft: 0, bornAt: T0 - 30 * DAY, diesAt: T0 - 60_000, lastWords: 'Leave the feeder full for whoever comes next.' }) }, '', async () => {}],
      ['review', { creature: null }, 'review/1', async () => {}],
      ['lives', { creature: null }, 'lives', async () => {}],
    ]
    for (const [name, m, hash, act] of shots) {
      const w = await stateWorld('today')
      const ctx = await browser.newContext({ viewport: SIZES[size], deviceScaleFactor: 2, reducedMotion: 'reduce', timezoneId: 'Europe/Berlin', colorScheme: 'dark' })
      const page = await ctx.newPage()
      await page.clock.setFixedTime(T0)
      const errors: string[] = []
      page.on('console', (x) => { if (x.type() === 'error' && !/401 \(Unauthorized\)/.test(x.text())) errors.push(x.text()) })
      page.on('pageerror', (e) => errors.push(String(e)))
      try {
        await mock(page, m)
        await page.goto(w.base + (hash ? `/#/${hash}` : '/'))
        await login(page)
        await page.waitForTimeout(600)
        await act(page)
        await page.waitForTimeout(300)
        await page.screenshot({ path: `${DIR}/${size}-life-${name}.png`, fullPage: true })
        expect(errors, name).toEqual([])
      } finally { await ctx.close(); await w.close() }
    }
  })
}
