// Screenshots of every screen added since the Night window handoff, at 1440 and 390, dark and light.
// Runs only with DESIGN_SHOTS=<folder>; it is a review aid, not a test of behaviour.
import { test, expect, type Page } from '@playwright/test'
import { makeWorld, PASSWORD, T0, type World } from './fixtures/seed.ts'
import { society, type Host } from './fixtures/society-mock.ts'
import { alive } from './fixtures/life-mock.ts'
import { board } from './fixtures/board-mock.ts'
import { limits } from './fixtures/limits-mock.ts'

const DIR = process.env.DESIGN_SHOTS
test.skip(!DIR, 'set DESIGN_SHOTS to a folder to take the design screenshots')
test.setTimeout(240_000)

const hosts: Host[] = [
  { id: 'h1', name: 'attic', url: 'http://attic.local:8081', status: 'online', lastSeen: T0 - 60_000, pairedAt: T0 - 86_400_000 },
  { id: 'h2', name: 'garden', url: 'http://garden.local:8081', status: 'unreachable', lastSeen: T0 - 3 * 3_600_000, pairedAt: T0 - 2 * 86_400_000 },
]
async function world(page: Page) {
  await society(page, { hosts, creatures: [
    { id: 1, creature: alive({ lifeId: 5, name: 'Wren' }), runtime: 'bare' },
    { id: 2, creature: alive({ lifeId: 6, name: 'Moss', day: 3, lifespanDays: 7, daysLeft: 4, lastWords: null }), runtime: 'container', mood: { at: T0, label: 'restless', valence: -0.4, arousal: 0.6 } },
    { id: 'h1:1', host: 'h1', creature: alive({ lifeId: 2, name: 'Fern', day: 2 }), runtime: 'bare' },
    { id: 'h2:1', host: 'h2', creature: alive({ lifeId: 3, name: 'Sorrel', day: 5 }), runtime: 'container' },
  ] })
  await board(page)
  await limits(page)
}
const SHOTS: [string, string, ((p: Page) => Promise<void>)?][] = [
  ['switcher', 'c/1/now'],
  ['all', 'all'],
  ['nursery-where', 'nursery', async (p) => { await p.click('#nu-start'); await p.click('#nu-next'); await p.locator('#nu-where').scrollIntoViewIfNeeded() }],
  ['society-board', 'society/board'],
  ['society-thread', 'society/t1'],
  ['society-graph', 'society/graph'],
  ['society-activity', 'society/activity'],
  ['society-wild', 'society/wild'],
  ['hosts', 'c/1/settings/hosts', async (p) => { await p.click('#ho-add') }],
  ['limits', 'c/1/settings/schedule'],
  ['limits-editor', 'c/1/settings/schedule', async (p) => { await p.click('#pf-new'); await p.locator('#pf-form').scrollIntoViewIfNeeded() }],
  ['controls', 'c/1/settings/limits'],
]

for (const [vw, size] of [['desk', { width: 1440, height: 1000 }], ['phone', { width: 390, height: 844 }]] as const) {
  for (const theme of ['dark', 'light']) {
    test(`design shots: ${vw} ${theme}`, async ({ browser }) => {
      const w: World = await makeWorld({ settings: true })
      const ctx = await browser.newContext({ viewport: size })
      const page = await ctx.newPage()
      page.setDefaultTimeout(8000)
      try {
        await page.addInitScript((t) => localStorage.setItem('theme', t), theme)
        await world(page)
        await page.goto(`${w.base}/#/c/1/now`)
        await page.fill('#password', PASSWORD)
        await page.click('#login-form button[type="submit"]')
        await expect(page.locator('#loading')).toBeHidden()
        for (const [name, hash, then] of SHOTS) {
          await page.evaluate((h) => { location.hash = h }, `#/${hash}`)
          await page.waitForTimeout(700)
          if (then) await then(page).catch((e) => console.log(name, vw, theme, String(e).split('\n')[0]))
          await page.waitForTimeout(300)
          await page.screenshot({ path: `${DIR}/${name}-${vw}-${theme}.png`, fullPage: true })
        }
      } finally { await ctx.close(); await w.close() }
    })
  }
}
