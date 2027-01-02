// Automatic jobs for what happens on GitHub, and for a website: made on the page, gone and seen so, on a desk and on a phone.
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { expect, test } from '@playwright/test'
import { demo, DEMO_PASSWORD } from './fixtures/demo.ts'
import { sideways, small, weak } from './fixtures/look-checks.ts'

for (const [width, theme] of [[1440, 'dark'], [390, 'light']] as const) test(`GitHub and a website start jobs, ${width} wide, ${theme}`, async ({ page }) => {
  test.setTimeout(60_000)
  let up = true
  const github = createServer((req, res) => { const p = new URL(req.url!, 'http://x').pathname; res.setHeader('content-type', 'application/json'); if (/labels\/nope$/.test(p)) res.statusCode = 404; res.end(JSON.stringify(/\/(pulls|issues|events)$/.test(p) ? [] : /\/runs$/.test(p) ? { workflow_runs: [] } : { default_branch: 'main' })) })
  const site = createServer((_req, res) => { res.statusCode = up ? 200 : 502; res.end() })
  for (const s of [github, site]) await new Promise<void>((r) => s.listen(0, '127.0.0.1', r))
  const at = (s: typeof site) => `http://127.0.0.1:${(s.address() as AddressInfo).port}`
  const house = await demo({ outside: { every: 50, askEvery: 0, self: true } }), wrong: string[] = []
  const looks = async (name: string) => {
    if (process.env.SHOTS) { await page.waitForTimeout(500); await page.screenshot({ path: `${process.env.SHOTS}/${name}-${width}.png` }) }
    for (const w of width === 1440 ? [1440, 960] : [390, 320]) { await page.setViewportSize({ width: w, height: 900 }); await page.waitForTimeout(60); expect(await sideways(page), `${name} ${w}`).toBe(false) }
    await page.setViewportSize({ width, height: 900 })
    if (width === 390) await expect.poll(() => small(page), name).toEqual([])
    await expect.poll(() => weak(page), name).toEqual([])
  }
  const button = (name: string) => page.locator('#page').getByRole('button', { name, exact: true }), radio = (name: string) => page.getByRole('radio', { name, exact: true })
  const choose = async (name: string, option: string) => { await page.locator('#page').getByRole('combobox', { name: new RegExp(`^${name}`) }).click(); await page.getByRole('option', { name: option, exact: true }).click() }
  const fresh = async () => { await page.goto(`${house.base}/#/work`); await expect(page.locator('#st')).toHaveCount(0); await page.goto(`${house.base}/#/starts/new`); await page.locator('#st').fill('Look at it.') }
  try {
    await page.setViewportSize({ width, height: 900 })
    await page.addInitScript((t) => localStorage.setItem('theme', t), theme)
    await page.goto(`${house.base}/#/starts/new`)
    await page.getByLabel('Password').fill(DEMO_PASSWORD)
    page.on('pageerror', (e) => wrong.push(String(e)))
    await page.keyboard.press('Enter')
    await expect(page.getByRole('heading', { level: 1, name: 'New automatic job' })).toBeVisible()
    await page.evaluate(async (address) => { const r = await fetch('/api/connections', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ kind: 'github', name: 'My GitHub', values: { address, user: 'vera', secret: 'long-enough' } }) }); if (!r.ok) throw new Error(await r.text()) }, at(github))
    await page.reload()
    // a pull request
    await radio('GitHub').click()
    await expect(page.getByRole('heading', { name: 'When an issue is opened' })).toBeVisible()
    await radio('Pull request opened').click()
    await expect(page.getByRole('heading', { name: 'When a pull request is opened' })).toBeVisible()
    await page.getByLabel('The project').fill('gvart/tide-clock')
    await looks('pull')
    // a label that is not there is told
    await radio('Label put on').click()
    await expect(page.getByLabel('The project')).toHaveValue('gvart/tide-clock')
    await page.locator('#st').fill('Look at it.')
    await button('Switch it on').click()
    await expect(page.getByRole('alert')).toHaveText('Say which label.')
    await page.getByLabel('Which label').fill('nope')
    await looks('label')
    await button('Switch it on').click()
    await expect(page.getByText(/There is no label "nope" in gvart\/tide-clock/i)).toBeVisible()
    // builds of a branch that is typed
    await radio('Build failed').click()
    await looks('build')
    await choose('Which branch', 'Another one')
    await page.getByLabel('Its name').fill('release')
    await button('Switch it on').click()
    await expect(page.getByRole('heading', { level: 1, name: 'Failed builds in tide-clock' })).toBeVisible()
    await expect(page.getByText('When a build fails in gvart/tide-clock on release')).toBeVisible()
    await expect(page.getByLabel('Its name')).toHaveValue('release')
    // a website
    await fresh()
    await radio('A website').click()
    await page.getByLabel('Its address').fill('example.com')
    await button('Switch it on').click()
    await expect(page.getByRole('alert')).toHaveText('It begins with https:// or http://.')
    await page.getByLabel('Its address').fill(at(site))
    await choose('Only when it is gone for', '2 minutes')
    await looks('site')
    await button('Switch it on').click()
    const name = at(site).slice(7)
    await expect(page.getByRole('heading', { level: 1, name })).toBeVisible()
    await expect(page.getByText(`When ${name} stops answering`)).toBeVisible()
    up = false
    await expect(page.getByText(/^It has not answered since .*: error 502\. The next job starts only after it was back for 2 minutes\.$/)).toBeVisible({ timeout: 20_000 })
    await expect(page.locator('#page').getByRole('link', { name: `${name} does not answer` })).toBeVisible()
    await looks('down')
    await page.goto(`${house.base}/#/work`)
    await page.getByRole('button', { name: /^By themselves/ }).click()
    await expect(page.locator('.wkr').filter({ hasText: name }).filter({ hasText: 'It does not answer' })).toHaveCount(1)
    await looks('work')
    expect(wrong).toEqual([])
  } finally { await house.close(); for (const s of [github, site]) { s.closeAllConnections(); s.close() } }
})
