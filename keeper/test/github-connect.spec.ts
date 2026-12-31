// Connecting GitHub with one press, several accounts side by side, and what may be done in each project. evoflock.com and GitHub
// are stand-ins here; what a project's setting does to a push or a pull request is in github-projects.test.ts.
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { expect, test, type Page } from '@playwright/test'
import { GITHUB } from '../src/github-app.ts'
import { demo, DEMO_PASSWORD, type Demo } from './fixtures/demo.ts'
import { lockedFor } from './fixtures/github.ts'
import { sideways, small, weak } from './fixtures/look-checks.ts'

let house: Demo, site: Server, who = { login: 'gvart', id: 1 }, no = false
const was = GITHUB.site
test.beforeEach(async () => {
  house = await demo({ size: 3 }); who = { login: 'gvart', id: 1 }; no = false
  site = createServer((req, res) => {
    const u = new URL(req.url!, GITHUB.site)
    const home = lockedFor(u, { ...who, choose: 'https://github.com/apps/evoflock/installations/new', grant: { key: `SENTINEL-${who.login}`, next: 'SENTINEL-next', until: Date.now() + 8 * 3_600_000 } })
    res.writeHead(302, { location: no ? `${home.split('&box=')[0]}&error=access_denied` : home }).end()
  })
  await new Promise<void>((r) => site.listen(0, '127.0.0.1', r))
  GITHUB.site = `http://127.0.0.1:${(site.address() as AddressInfo).port}`
})
test.afterEach(async () => { GITHUB.site = was; site.closeAllConnections(); await new Promise((r) => site.close(r)); await house.close() })

const PROJECTS = [
  { id: 100, name: 'gvart/tide-clock', private: true, link: 'https://github.com/gvart/tide-clock', write: true, may: 'alone', by: 'app' },
  { id: 101, name: 'gvart/evoflock', private: false, link: 'https://github.com/gvart/evoflock', write: true, may: 'ask', by: 'me' },
  { id: 102, name: 'gvart/somebody-elses', private: false, link: 'https://github.com/gvart/somebody-elses', write: false, may: 'look', by: 'app' },
]
/** The helper that asks GitHub isn't there in the demo, so its answer is made up. */
async function enter(page: Page, hash: string, o: { width?: number; theme?: string; projects?: () => unknown[] } = {}): Promise<string[]> {
  const wrong: string[] = []
  await page.setViewportSize({ width: o.width ?? 1440, height: 900 })
  await page.route('**/api/connections/*/projects', (r) => r.fulfill({ json: { bot: 'evoflock[bot]', projects: (o.projects ?? (() => PROJECTS))() } }))
  await page.addInitScript((t) => { localStorage.setItem('theme', t); localStorage.setItem('size', 'team') }, o.theme ?? 'dark')
  await page.goto(`${house.base}/${hash}`)
  page.on('pageerror', (e) => wrong.push(String(e)))
  await page.getByLabel('Password').fill(DEMO_PASSWORD)
  await page.keyboard.press('Enter')
  await page.locator('#page h1').waitFor()
  return wrong
}
const title = (page: Page, name: string) => expect(page.getByRole('heading', { level: 1, name, exact: true })).toBeVisible()
const list = (page: Page) => page.evaluate(async () => (await (await fetch('/api/connections')).json()).connections as { id: string; name: string; kind: string; may: string; who: { id: number }[] }[])
/** Presses the button, and gives what the other window ends on. */
async function press(page: Page, name = 'Connect GitHub') {
  const [there] = await Promise.all([page.waitForEvent('popup'), page.getByRole('link', { name }).click()])
  await there.waitForLoadState()
  const said = await there.locator('body').innerText()
  await there.close()
  return said
}

test('one press connects an account, a second one stands beside it, and nothing has to be copied', async ({ page }) => {
  const wrong = await enter(page, '#/connections/new')
  await page.locator('.cnk', { hasText: 'GitHub' }).click()
  await title(page, 'GitHub')
  await expect(page.locator('#page input')).toHaveCount(0)
  await press(page)
  await title(page, 'gvart')
  await expect(page.locator('.ghr > li')).toHaveCount(3)
  // the same account again is no second one
  await page.goto(`${house.base}/#/connections/new/github`)
  await expect(page.getByRole('heading', { name: 'Connect another GitHub account' })).toBeVisible()
  await press(page)
  await title(page, 'gvart')
  expect(await list(page)).toHaveLength(1)
  who = { login: 'northwind', id: 2 }
  await page.goto(`${house.base}/#/connections`)
  await page.getByRole('link', { name: 'Another account of GitHub' }).click()
  await press(page)
  await title(page, 'northwind')
  expect((await list(page)).map((x) => x.name)).toEqual(['gvart', 'northwind'])
  expect(JSON.stringify(await list(page))).not.toContain('SENTINEL')
  await page.getByRole('link', { name: 'All connections' }).click()
  await expect(page.locator('.cnsv')).toContainText('2 accounts')
  await expect(page.locator('.cnrow .cnname')).toHaveCount(2)
  expect(wrong).toEqual([])
})
test('a no at GitHub is said, and pressing again works', async ({ page }) => {
  await enter(page, '#/connections/new/github')
  no = true
  await press(page)
  await expect(page.getByRole('alert')).toHaveText('You said no on GitHub’s page, so nothing was connected.')
  no = false
  await press(page)
  await title(page, 'gvart')
})
test('where the browser cannot come back, the address of the last page is pasted', async ({ page }) => {
  await enter(page, '#/connections/new/github')
  const link = page.getByRole('link', { name: 'Connect GitHub' }), to = await link.getAttribute('href')
  const back = (await fetch(to!, { redirect: 'manual' })).headers.get('location')!
  await page.context().route('**/connect/github?*', (r) => r.fulfill({ body: 'x' }))
  await press(page)
  await page.getByRole('button', { name: 'The last page could not be reached' }).click()
  await page.getByRole('button', { name: 'Finish' }).click()
  await expect(page.getByRole('alert')).toHaveText('Paste the address first.')
  await page.getByLabel('Paste the address of the page you end on').fill(back)
  await page.getByRole('button', { name: 'Finish' }).click()
  await title(page, 'gvart')
})
test('each project has its own setting, who may use it is ticked, and signing in again keeps both', async ({ page }) => {
  const wrong = await enter(page, '#/connections/new/github')
  await press(page)
  await title(page, 'gvart')
  const row = (name: string) => page.locator('.ghr > li', { has: page.getByRole('link', { name, exact: true }) })
  await expect(row('tide-clock').locator('.ghv')).toHaveText('Private'); await expect(row('evoflock').locator('.ghv')).toHaveText('Public')
  const may = (name: string) => row(name).getByRole('combobox', { name: /^gvart\/[\w-]+:/ }), by = (name: string) => row(name).getByRole('combobox', { name: /shown at GitHub as/ })
  await expect(may('tide-clock')).toHaveText('By itself'); await expect(by('tide-clock')).toHaveText('Evoflock')
  await expect(may('evoflock')).toHaveText('Asks you first'); await expect(by('evoflock')).toHaveText('You')
  await expect(row('somebody-elses').getByRole('combobox')).toHaveCount(0)
  const change = async (click: () => Promise<void>) => { const sent = page.waitForRequest((r) => r.method() === 'PATCH'); await click(); return (await sent).postDataJSON() }
  await may('tide-clock').click()
  expect(await change(() => page.getByRole('option', { name: 'Only reads' }).click())).toEqual({ projects: { 100: 'look' } })
  await expect(may('tide-clock')).toHaveText('Only reads')
  await by('tide-clock').click()
  expect(await change(() => page.getByRole('option', { name: 'You', exact: true }).click())).toEqual({ by: { 100: 'me' } })
  await expect(by('tide-clock')).toHaveText('You')
  await page.locator('.cnw input').first().check()
  await expect.poll(async () => (await list(page))[0]!.who.length).toBe(1)
  await expect(page.getByRole('link', { name: 'Choose projects at GitHub' })).toHaveAttribute('href', 'https://github.com/apps/evoflock/installations/new')
  await page.getByRole('button', { name: 'Sign in again' }).click()
  await press(page, 'Sign in as gvart')
  await expect(page.getByRole('button', { name: 'Sign in again' })).toBeVisible()
  const l = await list(page)
  expect(l).toHaveLength(1); expect(l[0]!.who).toHaveLength(1)
  // somebody else signed in there: nothing is mixed up
  who = { login: 'northwind', id: 2 }
  await page.getByRole('button', { name: 'Sign in again' }).click()
  expect(await press(page, 'Sign in as gvart')).toContain('You signed in as northwind')
  expect(wrong).toEqual([])
})
test('without projects the page leads to choosing them, and a mailbox takes the name of its address', async ({ page }) => {
  let projects: unknown[] = []
  await enter(page, '#/connections/new/github', { projects: () => projects })
  await press(page)
  await expect(page.getByText('GitHub shows Evoflock none of your projects yet.')).toBeVisible()
  projects = PROJECTS
  await page.context().route('https://github.com/**', (r) => r.fulfill({ body: 'x' }))
  const [there] = await Promise.all([page.waitForEvent('popup'), page.getByRole('link', { name: 'Choose projects at GitHub' }).click()])
  await there.close()
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect(page.locator('.ghr > li')).toHaveCount(3)
  await page.goto(`${house.base}/#/connections/new/mail`)
  await page.getByLabel('Address', { exact: true }).fill('hello@tideclock.example')
  await expect(page.getByLabel('Name', { exact: true })).toHaveValue('hello@tideclock.example')
  await page.getByText('More settings').click()
  await page.getByLabel('Name', { exact: true }).fill('Shop')
  await page.getByLabel('Address', { exact: true }).fill('orders@tideclock.example')
  await expect(page.getByLabel('Name', { exact: true })).toHaveValue('Shop')
  await page.goto(`${house.base}/#/connections/new/github/key`)
  await expect(page.getByLabel('Key', { exact: true })).toBeVisible()
})
for (const [name, o] of [['dark', {}], ['light', { theme: 'light' }], ['phone', { width: 390 }]] as [string, { width?: number; theme?: string }][]) test(`it reads well: ${name}`, async ({ page }, info) => {
  await enter(page, '#/connections/new/github', o)
  const look = async (what: string) => {
    await page.waitForTimeout(500)
    await page.screenshot({ path: `${process.env.SHOTS ?? info.outputDir}/github-${what}-${name}.png` })
    expect(await sideways(page), what).toBe(false); if (o.width) expect(await small(page), what).toEqual([]); expect(await weak(page), what).toEqual([])
  }
  await look('connect'); await press(page); await expect(page.locator('.ghr > li')).toHaveCount(3); await look('account')
  // a full account: slim lines, and the search finds one
  const many = Array.from({ length: 34 }, (_, i) => ({ id: 200 + i, name: `gvart/${['tide-clock', 'orders', 'config-server-configuration-repository', 'notes'][i % 4]}-${i}`, private: i % 3 === 0, link: 'https://github.com/gvart/x', write: true, may: i % 3 ? 'ask' : 'alone', by: i % 5 ? 'app' : 'me' }))
  await page.unroute('**/api/connections/*/projects'); await page.route('**/api/connections/*/projects', (r) => r.fulfill({ json: { bot: 'evoflock[bot]', projects: many } }))
  await page.reload(); await expect(page.locator('.ghr > li')).toHaveCount(34)
  if (!o.width) expect((await page.locator('.ghr > li').nth(1).boundingBox())!.height).toBeLessThan(40)
  await look('many'); await page.getByLabel('Search projects').fill('orders-1'); await expect(page.locator('.ghr > li')).toHaveCount(3)
  who = { login: 'northwind', id: 2 }
  await page.goto(`${house.base}/#/connections/new/github`); await press(page); await title(page, 'northwind')
  await page.goto(`${house.base}/#/connections`); await expect(page.locator('.cnsv')).toBeVisible(); await look('list')
})
