// Jobs that begin by themselves: one is made for a program, called as that program, and its job is found on the page Work.
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import { demo, DEMO_PASSWORD } from './fixtures/demo.ts'
import { sideways, small, weak } from './fixtures/look-checks.ts'

for (const [width, theme] of [[1440, 'dark'], [390, 'light']] as const) test(`from nothing to a job that a program began, ${width} wide, ${theme}`, async ({ page }) => {
  test.setTimeout(60_000)
  const watch = mkdtempSync(join(tmpdir(), 'watch-'))
  mkdirSync(join(watch, 'invoices'))
  const house = await demo({ outside: { watch, every: 50 } }), wrong: string[] = []
  const looks = async (name: string) => {
    if (process.env.SHOTS) { await page.waitForTimeout(500); await page.screenshot({ path: `${process.env.SHOTS}/${name}-${width}.png` }) }
    for (const w of width === 1440 ? [1440, 960] : [390, 320]) { await page.setViewportSize({ width: w, height: 900 }); await page.waitForTimeout(60); expect(await sideways(page), `${name} ${w}`).toBe(false) }
    await page.setViewportSize({ width, height: 900 })
    if (width === 390) await expect.poll(() => small(page), name).toEqual([])
    await expect.poll(() => weak(page), name).toEqual([])
  }
  const button = (name: string) => page.locator('#page').getByRole('button', { name, exact: true })
  const choose = async (name: string, option: string) => { await page.locator('#page').getByRole('combobox', { name: new RegExp(`^${name}`) }).click(); await page.getByRole('option', { name: option, exact: true }).click() }
  try {
    await page.setViewportSize({ width, height: 900 })
    await page.addInitScript((t) => localStorage.setItem('theme', t), theme)
    await page.goto(`${house.base}/#/starts`)
    await page.getByLabel('Password').fill(DEMO_PASSWORD)
    page.on('pageerror', (e) => wrong.push(String(e)))
    await page.keyboard.press('Enter')
    // the old address leads to all work; from there, with what was typed
    await expect(page).toHaveURL(/#\/work$/)
    await looks('none')
    await page.getByLabel('What should be done?').fill('Check this order.')
    await choose('When', 'When something happens')
    await expect(page.getByRole('heading', { level: 1, name: 'New automatic job' })).toBeVisible()
    const what = page.locator('#st')
    await expect(what).toHaveValue('Check this order.')
    await looks('new')
    await page.getByRole('radio', { name: /GitHub/ }).click()
    await expect(page.getByText('Connect GitHub first')).toBeVisible()
    await expect(button('Switch it on')).toBeDisabled()
    await page.getByRole('radio', { name: 'An e-mail' }).click()
    await expect(page.getByText('Connect a mailbox first')).toBeVisible()
    const values = { email: 'robin@example.org', secret: 'long enough', server: 'localhost:9', out: 'localhost:9' }
    await page.evaluate(async (v) => { const r = await fetch('/api/connections', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ kind: 'mail', name: 'My mail', values: v }) }); if (!r.ok) throw new Error(await r.text()) }, values)
    await expect(page.getByLabel('From whom')).toBeVisible({ timeout: 15_000 })
    await page.getByLabel('From whom').fill('ann')
    await button('Switch it on').click()
    await expect(page.getByRole('alert')).toHaveText('“ann” is not an address.')
    await looks('mail')
    await page.getByRole('switch', { name: 'E-mails from everybody' }).click()
    await expect(page.getByLabel('From whom')).toHaveCount(0)
    await page.getByRole('radio', { name: 'A file' }).click()
    await choose('Which folder', 'invoices')
    await looks('folder')
    await page.getByRole('radio', { name: 'A program' }).click()
    await what.fill('')
    await button('Switch it on').click()
    await expect(page.getByRole('alert')).toHaveText('Say what should be done.')
    await what.fill('Check this order.')
    await choose('Who does it', 'Moss')
    await button('More').click()
    await page.getByLabel('What you call it').fill('My shop')
    await button('Switch it on').click()
    await expect(page.getByRole('heading', { level: 1, name: 'My shop' })).toBeVisible()
    const key = (await page.locator('.stk code').first().textContent())!, id = page.url().split('/').at(-1)!
    expect(key).toMatch(/^evoflock_/)
    await looks('key')
    const call = (text: string, k = key) => fetch(`${house.base}/api/call/${id}`, { method: 'POST', headers: { authorization: `Bearer ${k}`, 'content-type': 'application/json' }, body: JSON.stringify({ title: 'Order 17', text }) })
    const { job } = await (await call('Two <b>lamps</b>')).json() as { job: number }
    // the key is there once
    await page.reload()
    await expect(page.getByRole('heading', { name: 'How a program calls it' })).toBeVisible()
    expect(await page.content()).not.toContain(key)
    await page.locator('#page').getByRole('link', { name: 'Order 17' }).click()
    await expect(page).toHaveURL(new RegExp(`#/jobs/${job}$`))
    await expect(page.getByRole('heading', { level: 2, name: 'Order 17' })).toBeVisible()
    await expect(page.getByText('You asked: “Check this order.”')).toBeVisible()
    await page.getByText('What came from outside').click()
    await expect(page.getByRole('region', { name: 'What came from outside' })).toHaveText('Two <b>lamps</b>')
    await looks('job')
    await page.locator('#page').getByRole('link', { name: 'My shop' }).click()
    await expect(page.getByRole('heading', { level: 1, name: 'My shop' })).toBeVisible()
    await page.getByRole('switch', { name: 'My shop is on' }).click()
    await expect(page.getByRole('switch', { name: 'My shop is on' })).toHaveAttribute('aria-checked', 'false')
    expect((await call('off')).status).toBe(409)
    await page.goto(`${house.base}/#/starts`)
    await page.getByRole('button', { name: /^By themselves/ }).click()
    await expect(page.locator('.wkr').filter({ hasText: 'My shop' })).toContainText('Switched off')
    await looks('list')
    await page.locator('.wkr').filter({ hasText: 'My shop' }).click()
    await page.getByRole('switch', { name: 'My shop is on' }).click()
    await expect(page.getByText('Moss does it. 1 of 10 today')).toBeVisible()
    await button('Make a new key').click()
    await page.getByRole('dialog').getByRole('button', { name: 'Make a new key' }).click()
    await expect(page.getByRole('heading', { name: 'Its key' })).toBeVisible()
    expect((await call('old key')).status).toBe(401)
    await button('Delete it').click()
    await page.getByRole('dialog').getByRole('button', { name: 'Delete it' }).click()
    await expect(page).toHaveURL(/#\/work$/)
    await expect(page.locator('.wkr').filter({ hasText: 'My shop' })).toHaveCount(0)
    expect(wrong).toEqual([])
  } finally { await house.close(); rmSync(watch, { recursive: true }) }
})
