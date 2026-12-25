// "Your phone": a bot is connected, the person sends it the code, and it is taken away again. Telegram is a stand-in.
import { expect, test } from '@playwright/test'
import { demo, DEMO_PASSWORD } from './fixtures/demo.ts'
import { sideways, small, weak } from './fixtures/look-checks.ts'
import { BOT_KEY, telegram } from './fixtures/telegram.ts'

for (const [width, theme] of [[1440, 'dark'], [390, 'light']] as const) test(`from no bot to messages on the phone, ${width} wide, ${theme}`, async ({ page }) => {
  const tg = await telegram(), house = await demo({ telegram: { api: tg.api, every: 50 } }), wrong: string[] = []
  const looks = async (name: string) => {
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}-${width}.png` })
    for (const w of width === 1440 ? [1440, 960] : [390, 320]) { await page.setViewportSize({ width: w, height: 900 }); await page.waitForTimeout(60); expect(await sideways(page), `${name} ${w}`).toBe(false) }
    await page.setViewportSize({ width, height: 900 })
    if (width === 390) await expect.poll(() => small(page)).toEqual([])
    await expect.poll(() => weak(page)).toEqual([])
  }
  try {
    await page.setViewportSize({ width, height: 900 })
    await page.addInitScript((t) => localStorage.setItem('theme', t), theme)
    await page.goto(`${house.base}/#/app`)
    await page.getByLabel('Password').fill(DEMO_PASSWORD)
    page.on('pageerror', (e) => wrong.push(String(e)))
    await page.keyboard.press('Enter')
    await page.getByRole('link', { name: 'Open: Your phone' }).click()
    await expect(page.getByRole('heading', { level: 1, name: 'Your phone' })).toBeVisible()
    await looks('bot')
    const press = (name: string) => page.locator('#page').getByRole('button', { name, exact: true }).click(), key = page.getByLabel('The key of your bot')
    await press('Connect the bot')
    await expect(page.getByRole('alert')).toHaveText('Paste the key here first.')
    await key.fill('hello'); await key.press('Enter')
    await expect(page.getByRole('alert')).toContainText('That is not the key of a bot')
    await key.fill(BOT_KEY); await key.press('Enter')
    await press('Get a code')
    const shown = page.locator('.phc')
    await expect(shown).toHaveText(/^[A-Z2-9]{4}-[A-Z2-9]{4}$/)
    await expect(page.getByRole('link', { name: 'Open @my_evoflock_bot' })).toHaveAttribute('href', /^https:\/\/t\.me\/my_evoflock_bot\?start=[A-Z2-9]{8}$/)
    await looks('code')
    tg.write((await shown.textContent())!)
    // the page goes on by itself
    await expect(page.getByText('@vera, connected just now')).toBeVisible({ timeout: 8000 })
    expect(await page.content()).not.toContain('SENTINEL')
    await looks('works')
    await press('Send a test')
    await tg.sees('This is a test')
    const jobs = page.getByRole('switch', { name: 'Tell me when a job is done' })
    await jobs.click()
    await expect(jobs).toHaveAttribute('aria-checked', 'false')
    await page.goto(`${house.base}/#/safety`)
    await page.getByRole('button', { name: /read|No company|thinks with a model/ }).click()
    await expect(page.locator('#page').getByText('What needs you and what they write to you, as you get it there.')).toBeVisible()
    // the page that goes is still there for a moment
    await expect(jobs).toHaveCount(0)
    await page.goto(`${house.base}/#/phone`)
    await expect(jobs).toHaveAttribute('aria-checked', 'false')
    tg.how.getUpdates = { status: 409 }
    await expect(page.getByText('Another program uses this bot.')).toBeVisible({ timeout: 10_000 })
    await press('Disconnect')
    await page.getByRole('dialog').getByRole('button', { name: 'Disconnect' }).click()
    await expect(page.getByRole('button', { name: 'Get a code' })).toBeVisible()
    await press('Remove it')
    await page.getByRole('dialog').getByRole('button', { name: 'Remove it' }).click()
    await expect(key).toHaveValue('')
    expect(wrong).toEqual([])
  } finally { await house.close(); await tg.close() }
})
