// "I have none of these": a small free model is downloaded and started from the page, in the first run and under Models. The
// web app runs over the real steward and relay; the files and the container runtime are stood in for.
import { test, expect, type Page } from '@playwright/test'
import { PASSWORD } from './fixtures/seed.ts'
import { freeSide } from './fixtures/free.ts'
import { modelsWorld } from './fixtures/models-world.ts'
import { good } from './fixtures/probe.ts'

const FORBIDDEN = /\bPi\b|\bpi\b|\bMCP\b|runner|harness|relay|container/i
async function open(page: Page, w: { base: string }, hash = '') {
  await page.goto(w.base + (hash ? `/#/${hash}` : '/'))
  await page.fill('#password', PASSWORD)
  await page.click('#login-form button[type="submit"]')
  await expect(page.locator('#loading')).toBeHidden()
}
const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name, exact: typeof name === 'string' }).filter({ visible: true })
const fits = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0)
const errorsOf = (page: Page) => { const list: string[] = []; page.on('pageerror', (e) => list.push(String(e))); page.on('dialog', () => list.push('a browser dialog')); return list }

for (const [size, viewport] of [['1440', { width: 1440, height: 900 }], ['390', { width: 390, height: 844 }]] as const) {
  test.describe(size, () => {
    test.use({ viewport })

    test('first run without any account: what it costs in room is said first, then it comes, and it is the one it thinks with', async ({ page }) => {
      const side = await freeSide(good), errors = errorsOf(page)
      const x = await modelsWorld({ alive: false, login: false, setupDone: false, free: { ...side.options, silentMs: 6000 } })
      try {
        side.net.hold = 150_000
        await open(page, x.w)
        await page.click('#su-next')
        await page.fill('#su-p1', PASSWORD); await page.fill('#su-p2', PASSWORD)
        await page.click('#su-next')
        await button(page, 'I have no AI account').click()
        const box = page.locator('#su-minds')
        await expect(page.getByRole('heading', { name: 'A small free model' })).toBeFocused()
        await expect(box.getByRole('radio', { name: /^Qwen3\.5 4B \(recommended here\)/ })).toBeChecked()
        await expect(box).toContainText('Apache 2.0')
        // nothing is sent before the button that names the size is pressed
        expect(side.net.auth).toEqual([])
        await fits(page)
        expect(await box.innerText()).not.toMatch(FORBIDDEN)
        await button(page, /^Download 0\.\d GB$/).click()
        await expect(page.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '50')
        await fits(page)
        expect(await box.innerText()).not.toMatch(FORBIDDEN)
        // left and come back to: the page says that it is on its way
        await page.reload()
        await page.click('#su-next')
        await page.fill('#su-p1', PASSWORD); await page.fill('#su-p2', PASSWORD)
        await page.click('#su-next')
        await expect(box).toContainText('the free model, is on its way')
        side.net.hold = 0
        await button(page, 'See how far it is').click()
        await expect(box.locator('.am-test')).toContainText('It works', { timeout: 15_000 })
        await button(page, 'Save').click()
        await expect(box.getByRole('radio', { name: /^Qwen3\.5 4B/ })).toBeChecked()
        await expect(page.locator('#su-claude')).toBeHidden()
        await expect(button(page, 'I have no AI account')).toHaveCount(0)
        expect(errors).toEqual([])
      } finally { await x.close(); await side.close() }
    })

    test('under Models: a trouble is said with what to do, tried again, stopped, and deleted with its file', async ({ page }) => {
      const side = await freeSide(good), errors = errorsOf(page)
      const x = await modelsWorld({ free: { ...side.options, silentMs: 6000 } })
      try {
        side.net.status = 429
        await open(page, x.w, 'settings/models')
        await button(page, 'Add a model').click()
        await page.getByRole('radio', { name: /^I have none of these/ }).check()
        await button(page, 'Next').click()
        await page.locator('#mo-new').getByRole('radio', { name: /^Qwen3\.5 2B/ }).check()
        await page.locator('#mo-new').getByRole('radio', { name: /^Qwen3\.5 4B/ }).check()
        await button(page, /^Download/).click()
        await expect(page.locator('#mo-new [role="alert"]')).toContainText('Try again in a few hours')
        await page.reload()
        await expect(page.locator('#mo-coming')).toContainText('Try again in a few hours')
        side.net.status = 0; side.net.hold = 90_000
        await button(page, 'See how far it is').click()
        await button(page, 'Try again').click()
        await expect(page.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '30')
        await expect(page.locator('#mo-new [role="alert"]')).toBeHidden()
        await button(page, 'Stop and delete it').click()
        await expect(page.getByRole('heading', { name: 'A small free model' })).toBeVisible()
        side.net.hold = 0
        await button(page, /^Download/).click()
        await expect(page.locator('#mo-new .am-test')).toContainText('It works', { timeout: 15_000 })
        await button(page, 'Save').click()
        const item = page.locator('#mo-list > li').filter({ has: page.locator('.mo-name', { hasText: 'Qwen3.5 4B' }) })
        await expect(item).toContainText('free, on the observatory’s computer')
        await expect(page.locator('#mo-coming')).toBeEmpty()
        await fits(page)
        await item.getByRole('button', { name: /^Delete/ }).click()
        await expect(page.locator('#mo-del')).toContainText('has to be downloaded again')
        await button(page, 'Delete it').click()
        await expect(item).toHaveCount(0)
        expect(side.up).toBe(false)
        expect(errors).toEqual([])
      } finally { await x.close(); await side.close() }
    })
  })
}
