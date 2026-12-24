import { expect, test, type Locator, type Page } from '@playwright/test'
import { demo, DEMO_PASSWORD, type Demo } from './fixtures/demo.ts'
import { workIn } from './fixtures/work.ts'

let house: Demo, work: ReturnType<typeof workIn>
test.beforeAll(async () => { house = await demo(); work = workIn(house) })
test.afterAll(async () => { await house.close() })

/** Signs in and opens an address. What the browser complains about later is in the list it returns. */
async function enter(page: Page, hash: string, o: { theme?: string; width?: number; height?: number } = {}): Promise<string[]> {
  const wrong: string[] = []
  await page.setViewportSize({ width: o.width ?? 1440, height: o.height ?? 900 })
  await page.addInitScript((theme) => { if (theme) localStorage.setItem('theme', theme) }, o.theme)
  await page.goto(`${house.base}/new/${hash}`)
  await page.getByLabel('Password').waitFor()
  page.on('pageerror', (e) => wrong.push(String(e)))
  page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) wrong.push(m.text()) })
  await page.getByLabel('Password').fill(DEMO_PASSWORD)
  await page.keyboard.press('Enter')
  await page.locator('#page h1').waitFor()
  return wrong
}
/** Picks from one of our own lists. */
async function choose(at: Page | Locator, name: string, option: string): Promise<void> {
  const box = at.getByRole('combobox', { name: new RegExp(`^${name}`) })
  await box.click()
  await box.page().getByRole('option', { name: option, exact: true }).click()
}
/** What does not fit, is too small to press or too small to read. */
const cramped = (page: Page, phone: boolean) => page.evaluate((touch) => {
  const b = document.querySelector('#page > .body')!, out: string[] = []
  if ([document.documentElement, b].some((e) => e.scrollWidth > e.clientWidth)) out.push('scrolls sideways')
  for (const e of b.querySelectorAll<HTMLElement>('*')) {
    if (!e.offsetParent || e.closest('.vh, svg')) continue
    if ([...e.childNodes].some((c) => c.nodeType === 3 && c.textContent!.trim()) && parseFloat(getComputedStyle(e).fontSize) < 14) out.push(`small text: ${e.textContent}`)
    if (!touch || !e.matches('button, a, input, select, textarea')) continue
    const r = (e.closest('.cs, label') ?? e).getBoundingClientRect()
    if (r.width < 44 || r.height < 44) out.push(`small to press: ${e.textContent || e.id}, ${Math.round(r.width)} by ${Math.round(r.height)}`)
  }
  return out
}, phone)
/** Words that are hard to read on what is behind them. */
const pale = (page: Page) => page.evaluate(() => {
  const c = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!
  const rgb = (s: string) => { c.clearRect(0, 0, 1, 1); c.fillStyle = s; c.fillRect(0, 0, 1, 1); return [...c.getImageData(0, 0, 1, 1).data] }
  const lum = (v: number[]) => { const [r, g, b] = v.map((x) => { const y = x / 255; return y <= 0.03928 ? y / 12.92 : ((y + 0.055) / 1.055) ** 2.4 }); return 0.2126 * r! + 0.7152 * g! + 0.0722 * b! }
  const out: string[] = []
  for (const e of document.querySelectorAll<HTMLElement>('#page > .body *')) {
    if (!e.offsetParent || e.closest('.vh, [disabled], .bok, .old, svg') || ![...e.childNodes].some((n) => n.nodeType === 3 && n.textContent!.trim())) continue
    let at: HTMLElement | null = e, back = [0, 0, 0, 0]
    while (at && back[3]! < 255) { back = rgb(getComputedStyle(at).backgroundColor); at = at.parentElement }
    const [a, b] = [lum(rgb(getComputedStyle(e).color).slice(0, 3)), lum(back.slice(0, 3))], x = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)
    if (x < 4.5) out.push(`${e.textContent!.trim().slice(0, 40)}: ${x.toFixed(2)}`)
  }
  return out
})
const card = (page: Page, name: string | RegExp) => page.getByRole('region', { name: 'All jobs' }).getByRole('link', { name })

test('without a job the page says what it is for, and an example is given by keyboard', async ({ page }) => {
  const wrong = await enter(page, '#/jobs')
  await expect(page.getByRole('heading', { name: 'Jobs', level: 1 })).toBeVisible()
  await page.getByRole('button', { name: 'Find a train to Hamburg on Friday' }).press('Enter')
  await page.getByRole('group', { name: 'Who does it' }).getByRole('button', { name: 'Moss' }).press('Space')
  await page.getByLabel('What should be done?').press('Control+Enter')
  await expect(page).toHaveURL(/#\/jobs\/\d+$/)
  await expect(card(page, /train to Hamburg/)).toHaveAttribute('aria-current', 'true')
  await expect(card(page, /train to Hamburg/)).toBeFocused()
  await expect(page.getByText('Moss has it on its list.')).toBeVisible()
  await expect(page.getByLabel('What should be done?')).toHaveValue('')
  expect(work.jobs.list().find((j) => /Hamburg/.test(j.text))!.who.id).toBe(2)
  expect(wrong).toEqual([])
})

test('whoever fits best is named before the job is given', async ({ page }) => {
  await enter(page, '#/jobs')
  await page.getByLabel('What should be done?').fill('Sort the garden notes')
  await expect(page.getByText(/^\w+ would take it\./)).toBeVisible()
})

test('a question is answered, the result is looked at, changed and kept', async ({ page }) => {
  const { id } = work.jobs.give({ text: 'Find a present for my sister', who: 1 })
  work.job(1, 'take'); work.job(1, 'ask', { text: 'Does she like plants?', options: ['Yes', 'No'] })
  const wrong = await enter(page, `#/jobs/${id}`)
  await expect(page.getByRole('heading', { name: 'Does she like plants?' })).toBeVisible()
  await expect(card(page, /present for my sister/)).toContainText('Asks you')
  await page.getByRole('button', { name: 'Yes', exact: true }).click()
  await expect(page.getByText('You answered: “Yes”')).toBeVisible()
  work.job(1, 'take')
  work.job(1, 'hand_in', { title: 'A small lemon tree', about: 'It grows on a balcony.', items: [{ title: 'Lemon tree', about: 'In a pot', note: '$34' }], how: ['Looked at three shops.'] })
  await expect(page.getByRole('heading', { name: 'A small lemon tree' })).toBeVisible({ timeout: 12_000 })
  await expect(page.getByText('You asked: “Find a present for my sister”')).toBeVisible()
  const saved = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  expect((await saved).suggestedFilename()).toMatch(/lemon tree/i)
  await page.getByRole('button', { name: 'How it did it' }).click()
  await expect(page.getByRole('region', { name: 'How it did it' })).toContainText('Looked at three shops.')
  await page.getByRole('button', { name: 'Change something' }).click()
  await page.getByLabel('What should be different?').fill('Something smaller')
  await page.getByRole('button', { name: 'Do it again' }).click()
  await expect(page.getByText('You asked: “Something smaller”')).toBeVisible()
  await page.getByRole('button', { name: 'Undo' }).first().click()
  await page.getByRole('button', { name: 'Good, thanks' }).click()
  await expect(page.getByText('Alba knows that you liked it.')).toBeVisible()
  expect(work.jobs.get(id).state).toBe('good')
  expect(wrong).toEqual([])
})

test('a job that comes again has its days and its time, and can be paused and stopped', async ({ page }) => {
  await enter(page, '#/jobs')
  await page.getByLabel('What should be done?').fill('What is new about tides?')
  await page.getByRole('group', { name: 'Who does it' }).getByRole('button', { name: 'Pip' }).click()
  await choose(page, 'When', 'Again and again')
  await choose(page, 'On which days', 'On workdays')
  await page.getByLabel('At what time').first().fill('06:45')
  await page.getByRole('button', { name: 'Give it' }).click()
  await expect(card(page, /new about tides/)).toContainText('On workdays at 06:45')
  await page.getByRole('button', { name: 'Pause' }).click()
  await expect(card(page, /new about tides/)).toContainText('Paused')
  await page.getByRole('button', { name: 'Go on' }).click()
  await page.getByRole('button', { name: 'Stop it' }).click()
  await expect(page.getByText('It doesn’t come any more.')).toBeVisible()
  await page.getByRole('button', { name: 'Take it off the list' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Take it off' }).click()
  await expect(card(page, /new about tides/)).toHaveCount(0)
})

test('who can’t do it gets help, or somebody else does it', async ({ page }) => {
  const { id } = work.jobs.give({ text: 'Book a table for two', who: 1 })
  work.job(1, 'take'); work.job(1, 'cannot', { text: 'The phone is not mine to use.' })
  await enter(page, `#/jobs/${id}`)
  await expect(page.getByText('Alba can’t do it: The phone is not mine to use.')).toBeVisible()
  await choose(page, 'Who does it', 'Moss')
  await expect(page.getByText('Moss has it on its list.')).toBeVisible()
  await page.getByRole('button', { name: 'Take it back' }).click()
  await expect(page.getByText('You took it back.')).toBeVisible()
})

test('what a job cost is said as far as there is a price', async ({ page }) => {
  const { id } = work.jobs.give({ text: 'Name the new boat', who: 3 })
  work.job(3, 'take'); work.job(3, 'hand_in', { text: 'Tern.' })
  await enter(page, `#/jobs/${id}`)
  await expect(page.getByRole('heading', { name: 'Name the new boat' })).toBeVisible()
  await expect(page.getByText(/^Used /)).toHaveCount(0)
  for (const [usd, counted, says] of [[0.0042, true, 'Used less than a cent.'], [0.12, true, 'Used $0.12.'], [0.12, false, 'Used $0.12, and a part ran on a Claude plan or a free model, which has no price here.'], [0, false, 'It ran on a Claude plan or a free model, which has no price here.']] as const) {
    work.cost(id, usd, counted)
    await page.reload()
    await expect(page.getByText(says, { exact: true })).toBeVisible()
  }
})

test('on a phone a job has the page for itself, and nothing is made up when it is gone', async ({ page }) => {
  const { id } = work.jobs.give({ text: 'Count the boats', who: 3 })
  await enter(page, '#/jobs', { width: 390, height: 844 })
  await card(page, /Count the boats/).click()
  await expect(page).toHaveURL(new RegExp(`#/jobs/${id}$`))
  await expect(page.getByRole('region', { name: 'All jobs' })).toHaveCount(0)
  await page.getByRole('link', { name: 'All jobs' }).click()
  await expect(card(page, /Count the boats/)).toBeVisible()
  await page.evaluate(() => { location.hash = '#/jobs/99999' })
  await expect(page.getByRole('heading', { name: 'This job is not there any more' })).toBeVisible()
})

for (const theme of ['dark', 'light']) test(`everything fits and can be read at each width, ${theme}`, async ({ page }) => {
  if (!work.jobs.list().some((j) => /quiet hotels/.test(j.text))) {
    work.jobs.give({ text: 'Find five quiet hotels in Porto for the second week of May', who: 2 })
    work.jobs.give({ text: 'Compare the tide tables', who: 1 }); work.job(1, 'take'); work.job(1, 'hand_in', { text: 'They agree.', files: [work.file(1, 'a-rather-long-name-of-a-table-of-tides-for-the-whole-year.csv')] })
  }
  const done = work.jobs.list().find((j) => /tide tables/.test(j.text))!.id
  await enter(page, `#/jobs/${done}`, { theme })
  for (const [width, height] of [[1440, 900], [1000, 760], [959, 640], [390, 844], [320, 640]] as const) {
    await page.setViewportSize({ width, height })
    for (const hash of [`#/jobs/${done}`, '#/jobs', '#/jobs/new/team']) {
      await page.evaluate((h) => { location.hash = h }, hash)
      await expect(page.locator('.jbp')).toBeVisible()
      await page.waitForTimeout(350)
      expect(await cramped(page, width < 960), `${hash} at ${width}`).toEqual([])
      expect(await pale(page), `${hash} at ${width}`).toEqual([])
    }
  }
})
