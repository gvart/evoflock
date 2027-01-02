import { expect, test, type Page } from '@playwright/test'
import { DatabaseSync } from 'node:sqlite'
import { readdirSync } from 'node:fs'
import { join } from 'node:path'
import { demo, DEMO_PASSWORD, type Demo } from './fixtures/demo.ts'
import { BIRD, FADING, LONELY, seedMind } from './fixtures/mind.ts'

let house: Demo, backups: string
test.beforeAll(async () => {
  house = await demo()
  backups = join(house.dataOf(2), '../../..', 'keeper/creatures/2/backups')
  seedMind(join(house.dataOf(2), 'brain.db'), backups)
  seedMind(join(house.dataOf(1), 'brain.db'), null, { more: 400 })
})
test.afterAll(async () => { await house.close() })

/** Signs in and waits for the page. Anything the browser complains about later fails the test. */
async function enter(page: Page, hash: string, o: { theme?: string; width?: number; height?: number } = {}): Promise<string[]> {
  const wrong: string[] = []
  await page.setViewportSize({ width: o.width ?? 1440, height: o.height ?? 900 })
  await page.addInitScript((theme) => { if (theme) localStorage.setItem('theme', theme) }, o.theme)
  await page.goto(`${house.base}/${hash}`)
  await page.getByLabel('Password').waitFor()
  page.on('pageerror', (e) => wrong.push(String(e)))
  page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) wrong.push(m.text()) })
  await page.getByLabel('Password').fill(DEMO_PASSWORD)
  await page.keyboard.press('Enter')
  await page.locator('#page .stg').waitFor()
  return wrong
}
const part = (page: Page) => page.getByRole('region', { name: 'The chosen part' })
/** Goes to an address, and waits until the page before it has slid away. */
async function to(page: Page, hash: string): Promise<void> {
  await page.evaluate((h) => { location.hash = h }, hash)
  await page.waitForFunction((h) => document.querySelector('#page [data-at]')?.getAttribute('data-at') === h.split('/')[3] && document.querySelectorAll('#page > .body').length === 1 && document.querySelector('#page .stg'), hash.split('/').slice(0, 4).join('/'))
}
const PAGES = ['#/c/2/mind', '#/c/2/beliefs', '#/c/2/memories', '#/c/2/memories/you']

test('the scan shows the topics, opens one, and goes to an earlier day and back', async ({ page }) => {
  const wrong = await enter(page, '#/c/2/mind')
  await expect(page.getByRole('heading', { name: 'Moss’s mind' })).toBeVisible()
  await expect(part(page).getByRole('heading', { name: 'Birds' })).toBeVisible()
  await expect(page.locator('.cel')).toHaveCount(7)
  await page.getByRole('button', { name: /^Weather, / }).click()
  await expect(part(page).getByRole('heading', { name: 'Weather' })).toBeVisible()
  await expect(part(page).getByText('Fog comes from the north.')).toBeVisible()
  await expect(page.getByText('Came to 2 new beliefs')).toBeVisible()
  const day = page.getByRole('slider', { name: 'The day that is shown' })
  await day.focus()
  await page.keyboard.press('ArrowLeft')
  await expect(part(page).getByText('This is an earlier day.')).toBeVisible()
  await part(page).getByRole('button', { name: 'Back to today' }).click()
  await part(page).getByRole('link', { name: /^See all \d+$/ }).click()
  await expect(page).toHaveURL(/#\/c\/2\/memories\/topic\/5$/)
  await expect(page.getByRole('button', { name: /^Weather \d+$/ })).toHaveAttribute('aria-pressed', 'true')
  expect(wrong).toEqual([])
})

test('beliefs show what moved, why, and what is behind; none can be rewritten', async ({ page }) => {
  const wrong = await enter(page, '#/c/2/beliefs')
  await expect(page.getByText('2 beliefs moved this week. It is less sure about one.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Mornings are for maintenance., less sure' })).toBeVisible()
  await page.getByRole('button', { name: /^The feeder is busiest after four\., sure/ }).click()
  await expect(part(page).getByText('“The feeder is busy in the afternoon.”')).toBeVisible()
  await expect(part(page).getByText('Three evenings in a row were the loudest.')).toBeVisible()
  await expect(part(page).getByRole('link', { name: BIRD })).toBeVisible()
  await expect(page.locator('#page').getByRole('button', { name: /edit|delete/i })).toHaveCount(0)
  await page.getByRole('button', { name: 'List' }).click()
  await expect(page.locator('.lst .rw')).toHaveCount(9)
  await page.getByRole('button', { name: /^Moved \d/ }).click()
  await expect(page.locator('.lst .rw')).toHaveCount(2)
  await page.getByRole('button', { name: /^All \d/ }).click()
  await page.getByLabel('Search its beliefs').fill('fog')
  await expect(page.locator('.lst .rw')).toHaveCount(1)
  await page.locator('.lst .rw').click()
  await part(page).getByRole('button', { name: 'Tell it that’s wrong' }).click()
  await expect(page.getByLabel('Your words')).toBeVisible()
  expect(wrong).toEqual([])
})

test('the words in a circle stay inside it', async ({ page }) => {
  for (const [width, height] of [[1440, 900], [1000, 700], [390, 844], [320, 640]] as const) {
    if (width === 1440) await enter(page, '#/c/2/beliefs')
    else await page.setViewportSize({ width, height })
    await page.waitForTimeout(400)
    const out = await page.evaluate(() => [...document.querySelectorAll('.cel')].flatMap((c) => { const o = c.getBoundingClientRect(), r = o.width / 2; return [...c.querySelectorAll('.l3')].flatMap((l) => { const g = document.createRange(); g.selectNodeContents(l); const b = g.getBoundingClientRect(), dx = Math.max(o.left + r - b.left, b.right - o.left - r), dy = Math.abs((b.top + b.bottom) / 2 - o.top - r); return Math.hypot(dx, dy) > r + 1 ? [l.textContent] : [] }) }))
    expect(out, String(width)).toEqual([])
    expect(await page.locator('.cel .l3').count(), String(width)).toBeGreaterThan(5)
  }
})

test('memories: the picture and the list open one, and say when it goes', async ({ page }) => {
  const wrong = await enter(page, '#/c/2/memories/fading')
  await expect(page.getByRole('button', { name: /^Fading \d+$/ })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByText('One may be gone after tonight.')).toBeVisible()
  await page.locator('.mdu').getByRole('button', { name: FADING }).click()
  await expect(part(page).getByText('Nearly gone')).toBeVisible()
  await expect(part(page).getByText('likely gone after its next long sleep')).toBeVisible()
  // the only one without a topic stands alone, near the middle
  const box = (await page.locator('.bod').boundingBox())!
  await page.mouse.click(box.x + box.width * 0.48, box.y + box.height * 0.49)
  await expect(part(page).getByRole('heading', { name: LONELY })).toBeVisible()
  await page.getByRole('button', { name: /^All \d/ }).click()
  await page.getByRole('button', { name: 'List' }).click()
  await page.getByLabel('Search its memories').fill('sparrows')
  await page.locator('.lst .rw').click()
  await expect(part(page).getByRole('heading', { name: BIRD })).toBeVisible()
  await expect(part(page).getByText('speaks against it')).toBeVisible()
  await expect(part(page).getByText('Stays', { exact: true })).toBeVisible()
  await part(page).getByRole('button', { name: /^The feeder is busiest/ }).click()
  await expect(part(page).getByRole('heading', { name: 'The feeder is busiest after four.' })).toBeVisible()
  expect(wrong).toEqual([])
})

test('a mind with more than one part of the answer is read whole', async ({ page }) => {
  let parts = 0
  page.on('request', (r) => { if (/brain\?live=1/.test(r.url())) parts++ })
  const wrong = await enter(page, '#/c/1/memories')
  await expect(page.locator('.mdv').getByText('520')).toBeVisible()
  expect(parts).toBe(2)
  await page.getByRole('button', { name: 'List' }).click()
  await page.getByLabel('Search its memories').fill('number 400')
  await expect(page.locator('.lst .rw')).toHaveCount(1)
  expect(wrong).toEqual([])
})

test('an empty mind says so on every page', async ({ page }) => {
  const wrong = await enter(page, '#/c/3/mind')
  await expect(page.getByRole('heading', { name: 'Not sorted yet' })).toBeVisible()
  await page.getByRole('link', { name: /believes$/ }).click()
  await expect(page.getByRole('heading', { name: 'No beliefs yet' })).toBeVisible()
  await page.evaluate(() => { location.hash = '#/c/2/memories/one/99999' })
  await expect(page.getByRole('heading', { name: 'This memory isn’t here' })).toBeVisible()
  expect(wrong.filter((w) => !w.includes('404'))).toEqual([])
})

test('nothing scrolls sideways, and on a phone all that can be pressed is large enough', async ({ page }) => {
  await enter(page, PAGES[0]!, { width: 390, height: 844 })
  for (const hash of PAGES) {
    await to(page, hash)
    for (const width of [320, 390, 700, 960, 1100, 1440]) {
      await page.setViewportSize({ width, height: 800 })
      await page.waitForTimeout(100)
      expect(await page.evaluate(() => [document.documentElement, document.querySelector('#page > .body')!].some((e) => e.scrollWidth > e.clientWidth)), `${hash} ${width}`).toBe(false)
      if (width >= 960) continue
      const small = await page.evaluate(() => [...document.querySelectorAll('#page a, #page button')].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && !e.closest('p, h2') && (r.height < 43.5 || r.width < 43.5) }).map((e) => `${e.textContent} ${e.getBoundingClientRect().height}`))
      expect(small, `${hash} ${width}`).toEqual([])
    }
  }
})

for (const theme of ['dark', 'light']) {
  test(`every text can be read: ${theme}`, async ({ page }) => {
    await enter(page, PAGES[0]!, { theme })
    for (const hash of [...PAGES, '#/c/2/memories/fading', '#/c/3/mind']) {
      await to(page, hash)
      await page.waitForTimeout(500)
      const weak = await page.evaluate(() => {
        const rgb = (c: string) => (c.match(/[\d.]+/g) ?? []).map(Number), lum = (c: number[]) => c.slice(0, 3).map((v) => { const x = v / 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4 }).reduce((a, v, i) => a + v * [0.2126, 0.7152, 0.0722][i]!, 0)
        // what lies on the glass stands on one of its own solid colours, or is measured against the body of the creature
        const under = (e: Element | null): number[] => { for (; e; e = e.parentElement) { const c = rgb(getComputedStyle(e).backgroundColor); if (c.length > 2 && (c[3] ?? 1) === 1) return c } return [0, 0, 0] }
        return [...document.querySelectorAll('#page *')].filter((e) => [...e.childNodes].some((n) => n.nodeType === 3 && n.nodeValue!.trim()) && (e as HTMLElement).offsetParent && !e.closest('.vh')).flatMap((e) => {
          const s = getComputedStyle(e)
          if (parseFloat(s.fontSize) < 14) return [`small: ${e.textContent}`]
          const [x, y] = [lum(rgb(s.color)), lum(under(e))].sort((p, q) => q - p) as [number, number]
          return (x + 0.05) / (y + 0.05) < 4.5 ? [`${e.textContent} ${s.color}`] : []
        })
      })
      expect(weak, hash).toEqual([])
    }
  })
}

// last, because it changes the mind
test('a memory is deleted for good only after a yes, and goes from the older version too', async ({ page }) => {
  const file = readdirSync(backups).find((f) => /^brain-.*\.db$/.test(f))!, holds = (path: string) => { const db = new DatabaseSync(path, { readOnly: true }); try { return (db.prepare('SELECT count(*) AS n FROM nodes WHERE text = ?').get('Birds know each other.') as { n: number }).n } finally { db.close() } }
  const wrong = await enter(page, '#/c/2/memories/one/3')
  expect(holds(join(backups, file))).toBe(1)
  await part(page).getByRole('button', { name: 'Delete for good' }).click()
  await page.getByRole('button', { name: 'Keep it' }).click()
  await expect(part(page).getByRole('heading', { name: 'Birds know each other.' })).toBeVisible()
  await part(page).getByRole('button', { name: 'Delete for good' }).click()
  await page.getByRole('button', { name: 'Delete it' }).click()
  await expect(part(page).getByText(/^Deleted/)).toBeVisible()
  await expect(part(page).locator('.gon')).toBeFocused()
  expect(holds(join(house.dataOf(2), 'brain.db'))).toBe(0)
  for (const f of readdirSync(backups).filter((f) => f.endsWith('.db'))) expect(holds(join(backups, f)), f).toBe(0)
  await page.evaluate(() => { location.hash = '#/c/2/beliefs' })
  await expect(page.locator('.cel')).toHaveCount(8)
  expect(wrong).toEqual([])
})

test('a mind that lived long: thousands are read at a glance', async ({ page }) => {
  await page.route('**/api/c/1/brain/topics', async (r) => { const a = await r.fetch(), b = await a.json(); await r.fulfill({ response: a, json: { ...b, remembers: 17780 } }) })
  await enter(page, '#/c/1/memories')
  await expect(page.getByRole('navigation', { name: 'In numbers' })).toContainText('17,780')
  await expect(page.locator('#page')).toContainText('17,780 memories')
})
