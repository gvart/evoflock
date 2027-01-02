// Pages stand at once: with what is known when there is something, with grey shapes when there is nothing.
import { expect, test, type Page } from '@playwright/test'
import { demo } from './fixtures/demo.ts'
import { enter, visit } from './fixtures/look.ts'

let d: Awaited<ReturnType<typeof demo>>
test.beforeAll(async () => { d = await demo({ size: 3 }) })
test.afterAll(() => d.close())

/** Holds back every answer to these addresses until `go()`. */
async function hold(page: Page, what: RegExp) {
  let go = () => {}
  const free = new Promise<void>((r) => { go = r }), asked: string[] = []
  await page.route((u) => u.pathname.startsWith('/api/') && what.test(u.pathname.slice(4)), async (r) => { asked.push(new URL(r.request().url()).pathname); await free; await r.continue().catch(() => {}) })
  return { go, asked }
}
const quietly = (page: Page) => page.addInitScript(() => Object.defineProperty(navigator, 'connection', { value: { saveData: true } }))
const open = (page: Page, hash: string) => page.evaluate((h) => { location.hash = h }, hash)

test('a page that was open before stands while the house is still asked, and is brought up to date', async ({ page }) => {
  await quietly(page)
  const wrong = await enter(page, d.base, '#/boards'), at = page.locator('#page > .body:last-child')
  await expect(at).toContainText('commons')
  await visit(page, '#/guide')
  await page.route('**/api/boards', async (r) => { const a = await r.fetch(), b = await a.json(); await new Promise((x) => setTimeout(x, 1500)); await r.fulfill({ response: a, json: { ...b, boards: b.boards.map((m: object) => ({ ...m, name: 'renamed' })) } }) })
  await open(page, '#/boards')
  await expect(at).toContainText('commons', { timeout: 900 })
  await expect(at.locator('.wt')).toHaveCount(0)
  await expect(page.locator('#page')).toHaveAttribute('data-asks', '')
  await expect(at).toContainText('renamed')
  await expect(page.locator('#page')).not.toHaveAttribute('data-asks')
  expect(wrong).toEqual([])
})

test('a page nobody opened yet has grey shapes in its place, for whoever listens too', async ({ page }) => {
  await quietly(page)
  await enter(page, d.base, '#/guide')
  for (const [hash, path] of [['#/access', /^\/access/], ['#/agents', /^\/society\/works/], ['#/c/2/mind', /brain/]] as const) {
    const held = await hold(page, path)
    await open(page, hash)
    await expect(page.locator('#page .skeleton')).toBeVisible()
    await expect(page.locator('#page .skeleton[role=status]')).toContainText('Loading')
    expect(await page.evaluate(() => { const b = document.querySelector('#page > .body:last-child')!; return b.scrollWidth <= b.clientWidth })).toBe(true)
    held.go()
    await expect(page.locator('#page .wt')).toHaveCount(0)
    await expect(page.locator('#page > .body:last-child h1')).toHaveCount(1)
  }
})

test('after something was changed, no page shows how it was', async ({ page }) => {
  await quietly(page)
  await enter(page, d.base, '#/access')
  await visit(page, '#/guide')
  await page.evaluate(async () => { const { post } = await import('/lib/api.js' as string); await post('/setup', { step: 'nothing-like-this' }).catch(() => {}) })
  const held = await hold(page, /^\/access\/grid/)
  await open(page, '#/access')
  await expect(page.locator('#page .skeleton')).toBeVisible()
  held.go()
  await expect(page.locator('#page > .body:last-child h1')).toHaveText('Access')
})

test('a house that is gone: what was known is shown, and that it is from before', async ({ page }) => {
  await quietly(page)
  await enter(page, d.base, '#/access')
  await visit(page, '#/guide')
  await page.route('**/api/access/grid', (r) => r.abort())
  await open(page, '#/access')
  await expect(page.locator('#page .stale')).toBeVisible()
  await expect(page.locator('#page > .body:last-child h1')).toHaveText('Access')
})

test('at the start all that the first screen needs is asked for at once, each once, and a slow home is no dark window', async ({ page }) => {
  await quietly(page)
  await enter(page, d.base, '#/guide')
  const first = ['/setup', '/creatures', '/needs', '/jobs', '/chat'], held = await hold(page, /./)
  await page.reload()
  await expect.poll(() => first.filter((p) => held.asked.includes(`/api${p}`))).toEqual(first)
  await expect.poll(() => page.evaluate(() => getComputedStyle(document.body, '::after').opacity)).toBe('1')
  held.go()
  await expect(page.locator('#menu')).toBeVisible()
  expect(await page.evaluate(() => getComputedStyle(document.body, '::after').content)).toBe('none')
  expect(held.asked.filter((p) => p === '/api/creatures')).toHaveLength(1)
  // signed out meanwhile: the door, and nothing else is asked for
  await page.context().clearCookies(); await page.reload()
  await expect(page.locator('#in input')).toBeVisible()
  const asked: string[] = []; page.on('request', (r) => { if (r.url().includes('/api/')) asked.push(new URL(r.url()).pathname) })
  await page.reload(); await expect(page.locator('#in input')).toBeVisible()
  expect(asked).toEqual(['/api/setup'])
})

test('the places in the menu are asked for ahead, one address at a time, and open without a wait', async ({ page }) => {
  let now = 0, most = 0
  const ahead = new Set(['/chat/ties', '/team-projects', '/starts', '/telegram', '/whiteboards', '/models', '/connections'])
  await page.route('**/api/**', async (r) => {
    const p = new URL(r.request().url()).pathname.slice(4)
    if (!ahead.has(p)) return r.continue()
    most = Math.max(most, ++now); await new Promise((x) => setTimeout(x, 30)); await r.continue(); now--
  })
  const all = Promise.all([...ahead].map((p) => page.waitForResponse((r) => new URL(r.url()).pathname === `/api${p}`)))
  await enter(page, d.base, '#/guide')
  await all
  expect(most).toBe(1)
  await page.waitForTimeout(500)
  await page.unrouteAll({ behavior: 'wait' })
  await hold(page, /./)
  for (const [hash, title] of [['#/work', 'Work'], ['#/whiteboards', 'Whiteboards'], ['#/lab', /^Lab/]] as const) { await open(page, hash); await expect(page.locator('#page > .body:last-child h1').last()).toHaveText(title); await expect(page.locator('#page .wt')).toHaveCount(0) }
})

test('every address that is asked for ahead is one that the page asks for', async ({ page }) => {
  await quietly(page)
  await enter(page, d.base, '#/guide')
  const all = await page.evaluate(async () => (await import('/lib/ahead-list.js' as string)).ASKS as Record<string, string[]>)
  // the page of a house without Talk
  delete all.needs
  for (const [name, paths] of Object.entries(all)) {
    const asked = new Set<string>(), note = (r: { url(): string }) => { const u = new URL(r.url()); if (u.pathname.startsWith('/api/')) asked.add((u.pathname + u.search).slice(4)) }
    page.on('request', note)
    await open(page, paths.some((p) => p.includes(':c')) ? `#/c/2${name === 'home' ? '' : `/${name}`}` : `#/${name}`)
    await expect.poll(() => paths.map((p) => p.replace(':c', '2')).filter((p) => !asked.has(p)), { message: name }).toEqual([])
    page.off('request', note)
    await expect(page.locator('#page > .body')).toHaveCount(1)
    await page.evaluate(async () => { const { forget } = await import('/lib/api.js' as string); forget() })
  }
})
