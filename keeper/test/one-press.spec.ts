// Connecting other services with one press: YouTube, Notion, a tool server that is known only by its address. The services and
// evoflock.com are stand-ins; what is asked of them and what they may answer is in service-sign.test.ts.
import { expect, test, type Page } from '@playwright/test'
import { demo, DEMO_PASSWORD, type Demo } from './fixtures/demo.ts'
import { sideways, small, weak } from './fixtures/look-checks.ts'
import { signIns } from './fixtures/sign-ins.ts'

let house: Demo, s: Awaited<ReturnType<typeof signIns>>
test.beforeEach(async () => { s = await signIns(); house = await demo({ size: 3 }) })
test.afterEach(async () => { await s.close(); await house.close() })

async function enter(page: Page, hash: string, o: { width?: number; theme?: string } = {}): Promise<string[]> {
  const wrong: string[] = []
  await page.setViewportSize({ width: o.width ?? 1440, height: 900 })
  await page.addInitScript((t) => { localStorage.setItem('theme', t); localStorage.setItem('size', 'team') }, o.theme ?? 'dark')
  await page.goto(`${house.base}/${hash}`)
  page.on('pageerror', (e) => wrong.push(String(e)))
  await page.getByLabel('Password').fill(DEMO_PASSWORD)
  await page.keyboard.press('Enter')
  await page.locator('#page h1').waitFor()
  return wrong
}
const title = (page: Page, name: string) => expect(page.getByRole('heading', { level: 1, name, exact: true })).toBeVisible()
const list = (page: Page) => page.evaluate(async () => (await (await fetch('/api/connections')).json()).connections as { id: string; name: string; kind: string; may: string; values: Record<string, unknown> }[])
async function press(page: Page, name: string, role: 'link' | 'button' = 'link') {
  const [there] = await Promise.all([page.waitForEvent('popup'), page.getByRole(role, { name, exact: true }).click()])
  await there.waitForURL(/auth\/in/)
  const said = await there.locator('body').innerText()
  // it looks like the app: its own picture and letters came along
  expect(await there.locator('img').evaluate((i: HTMLImageElement) => i.complete && i.naturalWidth > 0)).toBe(true)
  expect(await there.locator('h1').evaluate((h) => getComputedStyle(h).fontFamily)).toContain('Bricolage')
  if (process.env.SHOTS) for (const [w, n] of [[1280, ''], [390, '-phone']] as const) { await there.setViewportSize({ width: w, height: 800 }); await there.waitForTimeout(700); await there.screenshot({ path: `${process.env.SHOTS}/signed${said.includes('did not work') ? '-no' : ''}${n}.png` }) }
  await there.close()
  return said
}

test('YouTube: one press, its own page, and it stands there; the way with a key of one’s own is one step further', async ({ page }) => {
  const wrong = await enter(page, '#/connections/new')
  const first = page.locator('.cnpt', { hasText: 'Just sign in' })
  await expect(first.locator('.cnk')).toHaveCount(14)
  await expect(first.locator('h3')).toHaveText(['Videos and posts', 'Plans and notes', 'Code and websites', 'Anything else'])
  await first.getByRole('link', { name: /YouTube/ }).click()
  await title(page, 'YouTube')
  await expect(page.locator('#page input')).toHaveCount(0)
  await expect(page.getByRole('link', { name: 'YouTube Terms of Service' })).toBeVisible()
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/tube-new.png`, scale: 'css' })
  expect(await press(page, 'Connect YouTube')).toMatch(/You are signed in[^]*Evoflock can reach YouTube now/)
  await title(page, 'Tide and Clock')
  await expect(page.getByRole('radio', { name: /Ask me before each post/ })).toBeChecked()
  // who may use it is asked first, and the question stays until one leaves, so that more than one can be ticked
  const ask = page.locator('.cnfw')
  await expect(ask).toContainText('None can yet')
  if (process.env.SHOTS) for (const [w, n] of [[1440, 'who-first'], [390, 'who-first-phone']] as const) { await page.setViewportSize({ width: w, height: 900 }); await page.screenshot({ path: `${process.env.SHOTS}/${n}.png`, scale: 'css' }) }
  await page.setViewportSize({ width: 1440, height: 900 })
  await ask.locator('input').first().check()
  await expect(ask).toContainText('You can change that here')
  await expect(page.locator('.cnw')).toHaveCount(1)
  const [c] = await list(page)
  expect([c!.kind, c!.values.grant, c!.values.user]).toEqual(['youtubeapp', { set: true, end: null }, 'UC1'])
  // no at Google changes nothing, and says so
  s.no = true
  await page.getByRole('button', { name: 'Sign in again' }).click()
  expect(await press(page, 'Sign in at Google')).toContain('You said no')
  await expect(page.getByRole('alert')).toContainText('You said no on the page of Google')
  s.no = false
  await press(page, 'Sign in at Google')
  await expect(page.getByRole('button', { name: 'Sign in again' })).toBeVisible()
  expect(await list(page)).toHaveLength(1)
  // removing it says what ends, and Google is told
  await page.getByRole('button', { name: 'More for Tide and Clock' }).click()
  await page.getByRole('menuitem', { name: 'Remove it' }).click()
  await expect(page.getByRole('dialog')).toContainText('access at Google ends too')
  await page.getByRole('dialog').getByRole('button', { name: 'Remove it' }).click()
  await expect.poll(async () => (await list(page)).length).toBe(0)
  expect(s.revoked).toHaveLength(1)
  // an agent asks for "youtube"
  await page.goto(`${house.base}/#/connections/new/youtube`)
  await page.getByRole('link', { name: 'Use your own key' }).click()
  await expect(page.getByLabel('Client ID', { exact: true })).toBeVisible()
  expect(JSON.stringify(await list(page))).not.toContain('SENTINEL')
  expect(wrong).toEqual([])
})

test('a tool server: its address is typed, its page opens by itself, and what it says of its tools is believed only when ticked', async ({ page }) => {
  const wrong = await enter(page, '#/connections/new/mcp')
  await title(page, 'Tool server (MCP)')
  await page.getByRole('button', { name: 'Connect', exact: true }).click()
  await expect(page.getByRole('alert')).toHaveText('Type its address. It begins with https://.')
  await page.getByLabel('Address', { exact: true }).fill(`${s.at}/nothing`)
  await page.getByRole('button', { name: 'Connect', exact: true }).click()
  await expect(page.getByRole('alert')).toContainText('There is no tool server at this address')
  await page.getByLabel('Address', { exact: true }).fill(`${s.at}/mcp`)
  await press(page, 'Connect', 'button')
  await title(page, '127.0.0.1')
  const trust = page.getByRole('checkbox', { name: /Believe it/ })
  await expect(trust).not.toBeChecked()
  await trust.check()
  await expect.poll(async () => (await list(page))[0]!.values.trust).toBe(true)
  expect((await list(page))[0]!.values.grant).toBeTruthy()
  await page.getByRole('radio', { name: /Only look/ }).check()
  await expect.poll(async () => (await list(page))[0]!.may).toBe('look')
  // one without a sign-in needs no page at all
  await page.goto(`${house.base}/#/connections/new/mcp`)
  await page.getByLabel('Address', { exact: true }).fill(`${s.at}/plain`)
  await page.getByRole('button', { name: 'Connect', exact: true }).click()
  await title(page, '127.0.0.1 2')
  expect((await list(page)).map((c) => c.kind)).toEqual(['mcpapp', 'mcp'])
  expect(wrong).toEqual([])
})

test('where a service is not registered yet, the key is still there, and what is missing is said', async ({ page }) => {
  s.apps = {}
  await enter(page, '#/connections/new/buffer')
  await expect(page.getByRole('alert')).toContainText('Evoflock is not registered at Buffer yet')
  s.apps = { buffer: { id: 'buffer-app' } }
  await page.getByRole('button', { name: 'Try again' }).click()
  await press(page, 'Connect with Buffer')
  await title(page, 'robin@example.org')
})

for (const [theme, width] of [['dark', 1440], ['light', 390]] as const) test(`the pages in ${theme} at ${width}`, async ({ page }, info) => {
  await enter(page, '#/connections/new', { theme, width })
  const look = async (name: string) => {
    expect(await sideways(page)).toBeFalsy(); if (width < 500) expect(await small(page)).toEqual([]); expect(await weak(page)).toEqual([])
    await page.screenshot({ path: `${process.env.SHOTS ?? info.outputDir}/${name}-${theme}.png`, fullPage: true })
  }
  await page.locator('.cnpt').first().waitFor(); await look('list')
  for (const k of ['youtubeapp', 'supabase', 'mcpapp']) { await page.goto(`${house.base}/#/connections/new/${k}`); await page.locator('.ghs').waitFor(); await look(k) }
  await page.goto(`${house.base}/#/connections/new/fal`)
  await press(page, 'Connect fal')
  await expect(page.getByRole('radio', { name: /Ask me before each run/ })).toBeChecked(); await look('fal')
  await page.goto(`${house.base}/#/connections/new/notionapp`)
  await press(page, 'Connect Notion')
  await expect(page.getByRole('radio', { name: /Ask me before each change/ })).toBeChecked(); await look('notion')
})
