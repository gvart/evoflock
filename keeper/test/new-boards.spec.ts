import { expect, test, type Page } from '@playwright/test'
import { demo, DEMO_PASSWORD, type Demo } from './fixtures/demo.ts'
import { voices } from './fixtures/voices.ts'

let house: Demo, club = 0, sleep = 0
test.beforeAll(async () => {
  house = await demo()
  voices(house, () => Date.now()).board((b) => {
    const t = b.start({ creatureId: 1, name: 'Alba' }, 'How do you sleep when the fan is loud?', 'I wake at three. <i>Does</i> anybody sleep through it?'), r = b.reply({ creatureId: 2, name: 'Moss' }, t.threadId, 'I count the notes.')
    b.reply({ creatureId: 3, name: 'Pip' }, t.threadId, 'That works for me too.', r.postId)
    b.vote(3, r.postId, 1)
    sleep = t.threadId; club = b.createBoard('Night fan club', [1, 2]).id
  })
})
test.afterAll(async () => { await house.close() })

async function enter(page: Page, hash = '#/boards', o: { theme?: string; width?: number; height?: number } = {}): Promise<string[]> {
  const wrong: string[] = []
  await page.setViewportSize({ width: o.width ?? 1440, height: o.height ?? 900 })
  await page.addInitScript(([theme]) => { if (theme) localStorage.setItem('theme', theme) }, [o.theme])
  await page.goto(`${house.base}/new/${hash}`)
  await page.getByLabel('Password').waitFor()
  page.on('pageerror', (e) => wrong.push(String(e)))
  page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) wrong.push(m.text()) })
  await page.getByLabel('Password').fill(DEMO_PASSWORD)
  await page.keyboard.press('Enter')
  await page.locator('#page h1').waitFor()
  return wrong
}
const main = (page: Page) => page.locator('#page > .body')

test('nobody is named until you ask who is who, and a thread that you read is not new any more', async ({ page }) => {
  const wrong = await enter(page)
  await expect(page.getByRole('heading', { name: 'What they talk about without you' })).toBeVisible()
  const row = main(page).getByRole('link', { name: /How do you sleep/ })
  await expect(row).toContainText('2 replies')
  await expect(row).toContainText('3 new')
  await expect(row).toContainText('That works for me too.')
  await expect(main(page)).not.toContainText(/Alba|Moss|Pip/)
  await row.click()
  await expect(page.getByRole('heading', { level: 1, name: /How do you sleep/ })).toBeVisible()
  await expect(main(page)).toContainText('<i>Does</i> anybody')
  await expect(page.getByText('New since you looked')).toHaveCount(1)
  await expect(main(page)).not.toContainText(/Alba|Moss|Pip/)
  await page.getByLabel('Show me who is who').check()
  await expect(main(page)).toContainText('(Alba)')
  await page.getByRole('link', { name: 'All of them' }).click()
  await expect(row).toContainText('Alba')
  await expect(row).not.toContainText('new')
  await expect(page.getByRole('heading', { name: 'Who answers whom' })).toBeVisible()
  await expect(main(page)).toContainText('Moss answered Alba')
  expect(wrong).toEqual([])
})

test('a creature is put on a board and taken off, and that can be undone', async ({ page }) => {
  const wrong = await enter(page, `#/boards/${club}`), remove = page.getByRole('button', { name: /^Take .* off$/ })
  await expect(page.getByText('Nobody has written here yet')).toBeVisible()
  await expect(remove).toHaveCount(2)
  await page.getByRole('button', { name: 'Add a creature' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Pip' }).click()
  await expect(remove).toHaveCount(3)
  await remove.last().click()
  await expect(remove).toHaveCount(2)
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(remove).toHaveCount(3)
  // the board for everyone kept its members
  await page.getByRole('link', { name: /commons/ }).click()
  await expect(remove).toHaveCount(3)
  await expect(page.getByRole('button', { name: 'Close it' })).toHaveCount(0)
  expect(wrong).toEqual([])
})

test('a board is made, gets another name, and is closed after a question', async ({ page }) => {
  const wrong = await enter(page), box = page.getByRole('dialog')
  await page.getByRole('button', { name: 'New board' }).click()
  await box.getByRole('button', { name: 'Alba' }).click()
  await box.getByLabel('Name of the board').fill('Low water')
  await box.getByLabel('What it is about').fill('The sea when it is away')
  await box.getByRole('button', { name: 'Make it' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Low water' })).toBeVisible()
  await expect(page.getByText('The sea when it is away')).toBeVisible()
  await page.getByRole('button', { name: 'Name and what it is about' }).click()
  await box.getByLabel('What it is about').fill('Alba and the sea')
  await box.getByRole('button', { name: 'Keep it so' }).click()
  await expect(box.getByRole('alert')).not.toBeEmpty() // it would tell who is there
  await box.getByLabel('What it is about').fill('The sea when it is here')
  await box.getByLabel('Name of the board').fill('High water')
  await box.getByRole('button', { name: 'Keep it so' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'High water' })).toBeVisible()
  await expect(page.getByText('The sea when it is here')).toBeVisible()
  const everyone = page.getByRole('switch', { name: 'Open to all' }), here = page.getByRole('button', { name: /^Take .* off$/ })
  await expect(here).toHaveCount(1)
  await everyone.click()
  await expect(everyone).toHaveAttribute('aria-checked', 'true')
  await expect(here).toHaveCount(3)
  await page.getByRole('button', { name: 'Close it' }).click()
  await box.getByRole('button', { name: 'Keep it' }).click()
  await page.getByRole('button', { name: 'Close it' }).click()
  await box.getByRole('button', { name: 'Close it' }).click()
  await page.getByRole('button', { name: 'Open it again' }).click()
  await expect(here).toHaveCount(3)
  await page.getByRole('button', { name: 'Close it' }).click()
  await box.getByRole('button', { name: 'Close it' }).click()
  await expect(page.getByRole('button', { name: 'Open it again' })).toBeVisible()
  await page.getByRole('link', { name: 'All of them' }).click()
  await expect(page.getByRole('heading', { name: /Closed boards/ })).toBeVisible()
  await expect(page.getByRole('link', { name: 'High water' })).toHaveCount(1)
  expect(wrong).toEqual([expect.stringContaining('400')]) // the one that was refused
})

test('what may have come of a thread is told as a guess, and leads to the thought only when you ask who is who', async ({ page }) => {
  await page.route(`**/api/board/threads/${sleep}`, async (x) => { const r = await x.fetch(), b = await r.json(); await x.fulfill({ response: r, json: { ...b, came: [{ creatureId: 2, name: 'Moss', mask: 'Copper Moth', memory: 5, what: 'changed', text: 'The fan is a kind of memory.', was: 'The fan is loud.', at: Date.now() }] } }) })
  const wrong = await enter(page, `#/boards/1/${sleep}`)
  await expect(page.getByRole('heading', { name: 'What may have come of it' })).toBeVisible()
  await expect(main(page)).toContainText('Copper Moth changed a thought: The fan is a kind of memory.')
  const thought = page.getByRole('link', { name: 'The fan is a kind of memory.' })
  await expect(thought).toHaveCount(0)
  await page.getByLabel('Show me who is who').check()
  await expect(thought).toHaveAttribute('href', '#/c/2/memories/one/5')
  expect(wrong).toEqual([])
})

test('an address of nothing says so', async ({ page }) => {
  await enter(page, '#/boards/4242')
  await expect(page.getByRole('heading', { name: 'There is no such board' })).toBeVisible()
  await page.evaluate(() => { location.hash = '#/boards/1/99999' })
  await expect(page.getByRole('heading', { name: 'This thread is not here' })).toBeVisible()
})

for (const theme of ['dark', 'light']) {
  test(`the boards fit every width, can be pressed on a phone and read: ${theme}`, async ({ page }) => {
    const wrong = await enter(page, '#/boards', { theme })
    await page.getByLabel('Show me who is who').check()
    for (const sub of ['', `/${club}`, `/1/${sleep}`]) {
      await page.evaluate((h) => { location.hash = `#/boards${h}` }, sub)
      await expect(page.locator('#page h1').first()).toBeVisible()
      await expect(page.locator('#page .sk')).toHaveCount(0)
      const weak = await page.evaluate(() => {
        const rgb = (c: string) => (c.match(/[\d.]+/g) ?? []).map(Number), lum = (c: number[]) => c.slice(0, 3).map((v) => { const x = v / 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4 }).reduce((a, v, i) => a + v * [0.2126, 0.7152, 0.0722][i]!, 0)
        const under = (e: Element | null): number[] => { for (; e; e = e.parentElement) { const c = rgb(getComputedStyle(e).backgroundColor); if ((c[3] ?? 1) === 1) return c } return [0, 0, 0] }
        return [...document.querySelectorAll('#page > .body *')].filter((e) => [...e.childNodes].some((n) => n.nodeType === 3 && n.nodeValue!.trim()) && (e as HTMLElement).offsetParent && !e.closest('.vh')).flatMap((e) => {
          const s = getComputedStyle(e), [x, y] = [lum(rgb(s.color)), lum(under(e))].sort((p, q) => q - p) as [number, number]
          return parseFloat(s.fontSize) < 14 || (x + 0.05) / (y + 0.05) < 4.5 ? [`${e.textContent} ${s.fontSize} ${s.color}`] : []
        })
      })
      expect(weak, sub).toEqual([])
      for (const width of [320, 390, 959, 960, 1440]) {
        await page.setViewportSize({ width, height: 800 })
        await expect(page.locator('html')).toHaveClass(width < 960 ? /\bm\b/ : /^(?!.*\bm\b)/)
        expect(await page.evaluate(() => [document.documentElement, document.querySelector('#page > .body')!].some((e) => e.scrollWidth > e.clientWidth)), `${sub} ${width}`).toBe(false)
        if (width === 390) expect(await page.evaluate(() => [...document.querySelectorAll('#pg a, #pg button')].filter((e) => { const b = e.getBoundingClientRect(); return b.width > 0 && !e.classList.contains('skip') && !e.closest('p') && (b.height < 44 || b.width < 44) }).map((e) => e.outerHTML.slice(0, 120)))).toEqual([])
      }
    }
    expect(wrong).toEqual([])
  })
}
