// Remote hosts: Settings › Hosts (list, pairing, typed-name removal), creatures from other computers in the
// switcher and All creatures, the unreachable state, and the nursery's choice of computer.
import { test, expect, type Page } from '@playwright/test'
import { makeWorld, PASSWORD, T0, type World } from './fixtures/seed.ts'
import { society, type Host } from './fixtures/society-mock.ts'
import { alive } from './fixtures/life-mock.ts'

const WIDE = { width: 1440, height: 1000 }
const PHONE = { width: 390, height: 844 }
const SHOTS = process.env.SHOTS_DIR
function errorsOf(page: Page) {
  const list: string[] = []
  page.on('console', (m) => { if (m.type() === 'error' && !/401 \(Unauthorized\)|502 \(Bad Gateway\)/.test(m.text())) list.push(m.text()) })
  page.on('pageerror', (e) => list.push(String(e)))
  return list
}
async function open(page: Page, w: World, hash = '') {
  await page.goto(w.base + (hash ? `/#/${hash}` : '/'))
  await page.fill('#password', PASSWORD)
  await page.click('#login-form button[type="submit"]')
  await expect(page.locator('#loading')).toBeHidden()
}
const hosts = (garden: Host['status'] = 'online'): Host[] => [
  { id: 'h1', name: 'attic', url: 'http://attic.local:8081', status: 'online', lastSeen: T0 - 60_000, pairedAt: T0 - 86_400_000 },
  { id: 'h2', name: 'garden', url: 'http://garden.local:8081', status: garden, lastSeen: T0 - 3 * 3_600_000, pairedAt: T0 - 2 * 86_400_000 },
]
const creatures = () => [
  { id: 1, creature: alive({ lifeId: 5, name: 'Wren' }), runtime: 'bare' as const },
  { id: 2, creature: alive({ lifeId: 6, name: 'Moss', day: 3, lifespanDays: 7, daysLeft: 4, lastWords: null }), runtime: 'container' as const },
  { id: 'h1:1', host: 'h1', creature: alive({ lifeId: 2, name: 'Fern', day: 2 }), runtime: 'bare' as const },
  { id: 'h2:1', host: 'h2', creature: alive({ lifeId: 3, name: 'Sorrel', day: 5 }), runtime: 'container' as const },
]

test('host list: every paired computer with its address, state, last seen and creatures', async ({ page }) => {
  const w = await makeWorld({ settings: true })
  const errors = errorsOf(page)
  try {
    await society(page, { creatures: creatures(), hosts: hosts('unreachable') })
    await page.setViewportSize(WIDE)
    await open(page, w, 'c/1/settings/hosts')
    await expect(page.locator('#st-hosts')).toBeVisible()
    const attic = page.locator('.ho-item[data-host="h1"]')
    await expect(attic).toContainText('attic')
    await expect(attic).toContainText('http://attic.local:8081')
    await expect(attic).toContainText('online')
    await expect(attic).toContainText('one creature in the bare slot')
    const garden = page.locator('.ho-item[data-host="h2"]')
    await expect(garden).toHaveClass(/is-unreachable/)
    await expect(garden).toContainText('can’t be reached')
    await expect(garden).toContainText('last seen')
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/hosts-desk.png`, fullPage: true })
    expect(errors).toEqual([])
  } finally { await w.close() }
})

test('pairing: a one-time code with a countdown and the exact command; removing a host needs its name typed', async ({ page, context }) => {
  const w = await makeWorld({ settings: true })
  try {
    await context.grantPermissions(['clipboard-read', 'clipboard-write'])
    const m = await society(page, { creatures: creatures(), hosts: hosts() })
    await page.setViewportSize(WIDE)
    await open(page, w, 'c/1/settings/hosts')
    await page.click('#ho-add')
    await expect(page.locator('#ho-pair')).toBeVisible()
    await expect(page.locator('#ho-code')).toHaveText('ABCD-EFGH-K1')
    await expect(page.locator('#ho-cmd')).toHaveText('sudo bash install.sh --host-agent --observatory http://wren.local:8080')
    await expect(page.locator('#ho-left')).toContainText(/expires in (9:5\d|10:00)/)
    await page.click('#ho-copy')
    await expect(page.locator('#ho-copy')).toHaveText('Copied')
    expect(await page.evaluate(() => navigator.clipboard.readText())).toContain('--host-agent')

    await page.locator('.ho-item[data-host="h1"] .link-btn').click()
    await expect(page.locator('#ho-remove')).toBeVisible()
    await expect(page.locator('#ho-rm-go')).toBeDisabled()
    await page.fill('#ho-rm-name', 'atti')
    await expect(page.locator('#ho-rm-go')).toBeDisabled()
    await page.fill('#ho-rm-name', 'attic')
    await page.click('#ho-rm-go')
    await expect.poll(() => m.deleted).toEqual(['h1'])
    await expect(page.locator('.ho-item[data-host="h1"]')).toHaveCount(0)
    await expect(page.locator('#ho-msg')).toContainText('Removed attic')
    await expect(page.locator('#sw-list [data-creature="h1:1"]')).toHaveCount(0)
  } finally { await w.close() }
})

test('a creature on another computer: in the switcher with its host, and every place and call goes to it', async ({ page }) => {
  const w = await makeWorld({ settings: true })
  const errors = errorsOf(page)
  try {
    const m = await society(page, { creatures: creatures(), hosts: hosts() })
    await page.setViewportSize(WIDE)
    await open(page, w, 'c/1/now')
    const fern = page.locator('#sw-list a[data-creature="h1:1"]')
    await expect(fern.locator('.host-badge')).toContainText("attic")
    await fern.click()
    await expect(page).toHaveURL(/#\/c\/h1:1\/now$/)
    await expect(fern).toHaveAttribute('aria-current', 'true')
    await expect.poll(() => m.hits.some((p) => p.startsWith('/api/c/h1:1/now'))).toBe(true)
    await expect(page.locator('#offline')).toBeHidden()
    await page.goto(`${w.base}/#/all`)
    await expect(page.locator('#loading')).toBeHidden()
    const card = page.locator('.all-card[data-creature="h1:1"]')
    await expect(card.locator('.host-badge')).toContainText("attic")
    await expect(card).toContainText('the bare slot on attic')
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/hosts-all-desk.png`, fullPage: true })
    expect(errors).toEqual([])
  } finally { await w.close() }
})

test('unreachable host: its creatures are greyed, and watching one says what you are seeing', async ({ page }) => {
  test.setTimeout(120_000)
  const w = await makeWorld({ settings: true })
  try {
    const m = await society(page, { creatures: creatures(), hosts: hosts() })
    await page.setViewportSize(WIDE)
    await open(page, w, 'c/h2:1/now') // seen once while the host answered
    await expect(page.locator('#offline')).toBeHidden()
    m.hosts = hosts('unreachable')
    await page.evaluate(() => window.dispatchEvent(new Event('focus')))
    await page.waitForTimeout(16_000) // the next poll
    await expect(page.locator('#offline')).toHaveText('Can’t reach garden — showing what it last said.')
    await expect(page.locator('#sw-list a[data-creature="h2:1"]')).toHaveClass(/is-off/)
    await expect(page.locator('#p-now')).toBeVisible()
    await page.goto(`${w.base}/#/all`)
    await expect(page.locator('#loading')).toBeHidden()
    await expect(page.locator('.all-card[data-creature="h2:1"]')).toHaveClass(/is-off/)
    await expect(page.locator('.all-card[data-creature="h2:1"] .ac-state')).toHaveText('⚠ Can’t reach garden — showing what it last said')
    // opened fresh while it can't be reached: the banner, and no broken page
    const errors = errorsOf(page)
    await page.goto(`${w.base}/#/c/h2:1/now`)
    await page.reload()
    await expect(page.locator('#offline')).toHaveText('Can’t reach garden — showing what it last said.')
    await expect(page.locator('#loading')).toBeHidden()
    await expect(page.locator('#p-now')).toBeHidden()
    // the host answers again: the next poll shows the creature
    m.hosts = hosts()
    await expect(page.locator('#p-now')).toBeVisible({ timeout: 20_000 })
    await expect(page.locator('#offline')).toBeHidden()
    expect(errors).toEqual([])
  } finally { await w.close() }
})

test('nursery: the paired computers are places it can live; an unreachable one cannot be chosen', async ({ page }) => {
  const w = await makeWorld({ settings: true })
  try {
    const m = await society(page, { creatures: creatures(), hosts: hosts('unreachable') })
    await page.setViewportSize(WIDE)
    await open(page, w, 'nursery')
    await page.click('#nu-start')
    await page.click('#nu-next')
    const where = page.locator('#nu-where')
    await expect(where.locator('[data-host="h1"][data-runtime="bare"]')).toBeDisabled() // Fern lives there
    await expect(where.locator('[data-host="h2"][data-runtime="container"]')).toBeDisabled()
    await where.locator('[data-host="h1"][data-runtime="container"]').click()
    await page.click('#nu-next')
    await page.click('#nu-next')
    await expect(page.locator('#nu-summary')).toContainText('its own container on attic')
    await page.click('#nu-next')
    await expect.poll(() => m.posts[0]?.body).toMatchObject({ runtime: 'container', host: 'h1' })
  } finally { await w.close() }
})

test('phone: Hosts and a remote creature fit at 390 without sideways scrolling', async ({ browser }) => {
  const w = await makeWorld({ settings: true })
  const page = await browser.newPage({ viewport: PHONE })
  try {
    await society(page, { creatures: creatures(), hosts: hosts('unreachable') })
    await open(page, w, 'c/1/settings/hosts')
    await page.click('#ho-add')
    await expect(page.locator('#ho-pair')).toBeVisible()
    await expect(page.locator('#sw-top a[data-creature="h2:1"]')).toHaveClass(/is-off/)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/hosts-phone.png`, fullPage: true })
    await page.goto(`${w.base}/#/all`)
    await expect(page.locator('#loading')).toBeHidden()
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/hosts-all-phone.png`, fullPage: true })
  } finally { await page.close(); await w.close() }
})
