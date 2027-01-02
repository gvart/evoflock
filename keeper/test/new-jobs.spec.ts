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
  await page.goto(`${house.base}/${hash}`)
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
const row = (page: Page, name: string | RegExp) => page.locator('.wkr').filter({ hasText: name })

test('a question is answered, the result is looked at, changed and kept', async ({ page }) => {
  const { id } = work.jobs.give({ text: 'Find a present for my sister', who: 1 })
  work.job(1, 'take'); work.job(1, 'ask', { text: 'Does she like plants?', options: ['Yes', 'No'] })
  const wrong = await enter(page, `#/jobs/${id}`)
  await expect(page.getByRole('heading', { name: 'Does she like plants?' })).toBeVisible()
  const card = page.getByRole('region', { name: 'The job' }).locator('.k-who')
  await expect(card).toContainText(/Alba.*asks you.*Needs you/s)
  await page.getByRole('button', { name: 'Yes', exact: true }).click()
  await expect(page.getByText('You answered: “Yes”')).toBeVisible()
  work.job(1, 'take')
  work.job(1, 'hand_in', { title: 'A small lemon tree', about: 'It grows on a balcony.', items: [{ title: 'Lemon tree', about: 'In a pot', note: '$34' }], how: ['Looked at three shops.'] })
  await expect(page.getByRole('heading', { name: 'A small lemon tree' })).toBeVisible({ timeout: 12_000 })
  await expect(card).toContainText(/Alba.*handed in/s)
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

test('a job whose answer got lost is given once when it is pressed again, and a page left open does not take what it never showed', async ({ page }) => {
  await enter(page, '#/work')
  let lost = 1
  await page.route('**/api/jobs', async (x) => { if (x.request().method() === 'POST' && lost-- > 0) { await x.fetch(); return x.abort() } return x.continue() })
  await page.getByLabel('What should be done?').fill('Count the gulls once')
  await choose(page, 'Who does it', 'Pip')
  await page.getByRole('button', { name: 'Give it' }).click()
  await expect(page.getByText('Evoflock can’t be reached.')).toBeVisible()
  await expect(page.getByLabel('What should be done?')).toHaveValue('Count the gulls once')
  await page.getByRole('button', { name: 'Give it' }).click()
  await expect(page.getByLabel('What should be done?')).toHaveValue('')
  const mine = work.jobs.list().filter((j) => j.text === 'Count the gulls once')
  expect(mine.length).toBe(1)
  const { id, who } = mine[0]!
  work.job(who.id, 'take'); work.job(who.id, 'hand_in', { text: 'Nine gulls' })
  await page.evaluate((n) => { location.hash = `#/jobs/${n}` }, id)
  await expect(page.getByRole('button', { name: 'Good, thanks' })).toBeVisible()
  // in another window it is done again meanwhile, and this one has not heard of it
  await page.route(`**/api/jobs/${id}`, (x) => x.abort())
  work.jobs.again(id, { text: 'Count again' }); work.job(who.id, 'take'); work.job(who.id, 'hand_in', { text: 'No gull at all' })
  await page.unroute(`**/api/jobs/${id}`)
  await page.getByRole('button', { name: 'Good, thanks' }).click()
  await expect(page.getByText('It has changed since you looked. Look at it as it is now', { exact: false })).toBeVisible()
  await expect(page.getByText('No gull at all')).toBeVisible()
  expect(work.jobs.get(id).state).toBe('ready')
})

test('a job that comes again has its days and its time, and can be paused and stopped', async ({ page }) => {
  await enter(page, '#/work')
  await page.getByLabel('What should be done?').fill('What is new about tides?')
  await choose(page, 'Who does it', 'Pip')
  await choose(page, 'When', 'Again and again')
  await choose(page, 'On which days', 'On workdays')
  await page.getByLabel('At what time').first().fill('06:45')
  await page.getByRole('button', { name: 'Give it' }).click()
  await page.getByRole('button', { name: /^By themselves/ }).click()
  await expect(row(page, /new about tides/)).toContainText('On workdays')
  await row(page, /new about tides/).click()
  await expect(page.getByLabel('At what time')).toHaveValue('06:45')
  await page.getByRole('button', { name: 'Do it once now' }).click()
  await expect(page.getByRole('button', { name: 'Do it once now' })).toHaveCount(0)
  await expect(page.getByText(/^Comes again/)).toBeVisible()
  await page.getByRole('button', { name: 'Take it back' }).click()
  await expect(page.getByRole('button', { name: 'Do it once now' })).toBeVisible()
  await page.getByRole('button', { name: 'Pause' }).click()
  await expect(page.getByText('On pause')).toBeVisible()
  await page.getByRole('button', { name: 'Go on' }).click()
  await page.getByRole('button', { name: 'Stop it' }).click()
  await expect(page.getByText('It doesn’t come any more.')).toBeVisible()
  await page.getByRole('button', { name: 'Take it off the list' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Take it off' }).click()
  await expect(page).toHaveURL(/#\/work$/)
  await expect(page.getByRole('heading', { name: 'Work', level: 1 })).toBeVisible()
  await expect(page.getByRole('button', { name: /^By themselves/ })).toHaveCount(0)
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
  for (const [usd, counted, says, week] of [[0.0042, true, 'Used less than a cent.'], [0, false, 'Used 3% of your plan’s week.', 0.031], [0.12, false, 'Used $0.12 and under 1% of your plan’s week.', 0.004], [0.12, true, 'Used $0.12.'], [0.12, false, 'Used $0.12, and a part ran on a plan or a free model, which has no price here.'], [0, false, 'It ran on a plan or a free model, which has no price here.']] as [number, boolean, string, number?][]) {
    work.cost(id, usd, counted, week)
    await page.reload()
    await expect(page.getByText(says, { exact: true })).toBeVisible()
  }
})

test('nothing is made up when a job is gone, and the way back leads to all work', async ({ page }) => {
  const { id } = work.jobs.give({ text: 'Count the boats', who: 3 })
  await enter(page, `#/jobs/${id}`, { width: 390, height: 844 })
  await page.locator('#page').getByRole('link', { name: 'Work', exact: true }).click()
  await expect(page.locator('.wjl').filter({ hasText: /Count the boats/ })).toBeVisible()
  await page.evaluate(() => { location.hash = '#/jobs/99999' })
  await expect(page.getByRole('heading', { name: 'This job is not there any more' })).toBeVisible()
})

for (const theme of ['dark', 'light']) test(`everything fits and can be read at each width, ${theme}`, async ({ page }) => {
  if (!work.jobs.list().some((j) => /quiet hotels/.test(j.text))) {
    work.jobs.give({ text: 'Find five quiet hotels in Porto for the second week of May', who: 2 }); work.job(2, 'take'); work.job(2, 'ask', { text: 'Near the river, or near the sea?', options: ['The river', 'The sea'] })
    work.jobs.give({ text: 'Compare the tide tables', who: 1 }); work.job(1, 'take'); work.job(1, 'hand_in', { text: 'They agree.', files: [work.file(1, 'a-rather-long-name-of-a-table-of-tides-for-the-whole-year.csv')] })
  }
  const done = work.jobs.list().find((j) => /tide tables/.test(j.text))!.id
  const asks = work.jobs.list().find((j) => /quiet hotels/.test(j.text))!.id
  await enter(page, `#/jobs/${done}`, { theme })
  for (const [width, height] of [[1440, 900], [1000, 760], [959, 640], [390, 844], [320, 640]] as const) {
    await page.setViewportSize({ width, height })
    for (const hash of [`#/jobs/${done}`, `#/jobs/${asks}`]) {
      await page.evaluate((h) => { location.hash = h }, hash)
      await expect(page.locator('.jbp')).toBeVisible()
      await page.waitForTimeout(350)
      expect(await cramped(page, width < 960), `${hash} at ${width}`).toEqual([])
      expect(await pale(page), `${hash} at ${width}`).toEqual([])
    }
  }
})

test('back after days away: a job that comes again shows each result that nobody saw, until it was looked at', async ({ page }) => {
  const id = work.jobs.give({ text: 'Look at the tides', who: 2, repeat: { days: ['mon'], time: '07:00', zone: 'UTC' } }).id
  for (const title of ['Low tide at six', 'High tide at noon', 'A calm sea']) { work.jobs.once(id); const { job } = (work.jobs.seenBy({ creature: 2, life: 1 })!.jobs as { job: number; text: string }[]).find((j) => j.text === 'Look at the tides')!; work.job(2, 'take', { job }); work.job(2, 'hand_in', { job, title, text: `${title}.` }) }
  const wrong = await enter(page, '#/work', { width: 390, height: 780 })
  const card = page.locator('.wyc').filter({ hasText: 'Look at the tides' })
  await expect(card).toContainText('Look at 3 results')
  await card.click()
  const more = page.getByRole('region', { name: '2 more came since you last looked' })
  await expect(more.getByRole('button')).toHaveText(['High tide at noon', 'Low tide at six'])
  // it was looked at, and the list stays while the page is open
  await expect.poll(() => work.jobs.get(id).missed).toBe(undefined)
  await more.getByRole('button', { name: /^Low tide/ }).click()
  await expect(page.getByRole('heading', { name: 'Low tide at six' })).toBeVisible()
  await expect(more.getByRole('button', { name: /^Low tide/ })).toHaveAttribute('aria-pressed', 'true')
  expect(await cramped(page, true)).toEqual([]); expect(await pale(page)).toEqual([])
  await page.getByRole('link', { name: 'Work', exact: true }).first().click()
  await expect(page.locator('.wyc').filter({ hasText: 'Look at the tides' })).toHaveCount(0)
  expect(wrong).toEqual([])
})
