// The guide of the new look: ten toys, by hand and by keyboard, that never touch a creature that lives.
import { expect, test, type Page } from '@playwright/test'
import { demo, DEMO_PASSWORD, type Demo } from './fixtures/demo.ts'
import { sideways, small, weak } from './fixtures/look-checks.ts'

let house: Demo
test.beforeAll(async () => { house = await demo({ size: 1 }) })
test.afterAll(async () => { await house.close() })

/** Signs in on a page. What the browser complains about, and what is sent to the server, is kept. */
async function enter(page: Page, hash: string, o: { theme?: string; width?: number; height?: number } = {}) {
  const wrong: string[] = [], sent: string[] = []
  await page.setViewportSize({ width: o.width ?? 1440, height: o.height ?? 900 })
  await page.addInitScript((t) => { localStorage.setItem('size', 'team'); localStorage.setItem('theme', t) }, o.theme ?? 'dark')
  await page.goto(`${house.base}/${hash}`)
  await page.getByLabel('Password').waitFor()
  page.on('pageerror', (e) => wrong.push(String(e)))
  await page.getByLabel('Password').fill(DEMO_PASSWORD)
  await page.keyboard.press('Enter')
  await page.locator('#page h1').waitFor()
  page.on('request', (r) => { if (r.method() !== 'GET') sent.push(r.url()) })
  return { wrong, sent }
}
const title = (page: Page, name: string) => expect(page.getByRole('heading', { level: 1, name })).toBeFocused()
const says = (page: Page) => page.locator('#page [role=status]')
const press = (page: Page, name: string | RegExp) => page.locator('#page').getByRole('button', { name }).click()
const CHAPTERS = ['Give it a job', 'A team shares the big ones', 'What it is fits in one file', 'You can always go back', 'Two can become a third', 'Good ones have better children', 'What it sees becomes what it believes', 'It has days, like you', 'It grows into what it does', 'It can stop changing']

test('it begins with a job and a team, then genomes and breeding, and lives come last', async ({ page }) => {
  const { wrong, sent } = await enter(page, '#/guide')
  for (const [i, name] of CHAPTERS.entries()) {
    await title(page, name)
    await expect(page.getByText(`${i + 1} of 10`)).toBeVisible()
    if (i < 9) await page.getByRole('link', { name: 'Next' }).click()
  }
  await page.goBack()
  await title(page, 'It grows into what it does')
  await page.getByRole('navigation', { name: 'Chapters' }).getByRole('link', { name: 'Mixing' }).click()
  await expect(page).toHaveURL(/#\/guide\/mixing$/)
  await title(page, 'Two can become a third')
  expect({ wrong, sent }).toEqual({ wrong: [], sent: [] })
})

test('a job goes to one of them, pulled or pressed, and the best one is quicker', async ({ page }) => {
  const { wrong } = await enter(page, '#/guide/job')
  const job = await page.getByRole('button', { name: 'A letter' }).boundingBox(), pip = await page.getByRole('button', { name: /^Pip/ }).boundingBox()
  await page.mouse.move(job!.x + 40, job!.y + 30); await page.mouse.down()
  await page.mouse.move(pip!.x + 90, pip!.y + 120, { steps: 6 }); await page.mouse.up()
  await expect(says(page)).toHaveText('Pip writes the letter. It takes a little longer.')
  await expect(says(page)).toHaveText('Done. Moss would have been quicker, but you decide.')
  // by keyboard
  await page.getByRole('button', { name: 'A picture' }).focus()
  await page.keyboard.press('Enter')
  await page.getByRole('button', { name: 'Give a picture to Pip' }).focus()
  await page.keyboard.press('Enter')
  await expect(says(page)).toHaveText(/^Done, and quickly: Pip/)
  await press(page, 'A map'); await press(page, 'Let the best one do it')
  await expect(says(page)).toHaveText(/^Robin looks for the map/)
  expect(wrong).toEqual([])
})

test('a team shares the parts: one waits for another, and two at once are quicker than one', async ({ page }) => {
  await enter(page, '#/guide/team')
  await press(page, 'Share it out for me'); await press(page, 'Let them begin')
  await expect(says(page)).toHaveText('Robin finds the facts. The other two parts wait for them.')
  await expect(says(page)).toHaveText('Now Pip draws and Moss writes, both at once.')
  await expect(says(page)).toContainText('done in two steps')
  await press(page, 'Share it out again')
  for (const part of [/^Find facts/, /^Draw it/, /^Write it/]) { await press(page, part); await press(page, /^Give it to Moss/) }
  await press(page, 'Let them begin')
  await expect(says(page)).toContainText('Done, in three steps', { timeout: 9000 })
})

test('genome, versions, mixing and breeding do what they say', async ({ page }) => {
  const { wrong, sent } = await enter(page, '#/guide/genome')
  await press(page, 'Look'); await press(page, 'Voice')
  await expect(says(page)).toHaveText('It looks like Robin and speaks like Robin.')
  for (const g of ['Nature', 'Beliefs', 'Skills']) await press(page, g)
  await expect(says(page)).toContainText('it has no memories yet')
  await page.goto(`${house.base}/#/guide/versions`)
  await press(page, 'Day 9')
  await expect(says(page)).toHaveText('Robin is as it was on day 9. Today is kept.')
  await press(page, 'Come back to today')
  await expect(says(page)).toHaveText('This is Robin today.')
  await page.goto(`${house.base}/#/guide/mixing`)
  await press(page, 'Shape from Robin'); await press(page, 'Nature from Robin')
  await expect(says(page)).toHaveText('This one has everything from Moss.')
  const bead = await page.getByRole('button', { name: 'Voice from Moss' }).boundingBox()
  await page.mouse.move(bead!.x + 20, bead!.y + 20); await page.mouse.down(); await page.mouse.move(bead!.x - 200, bead!.y + 20, { steps: 5 }); await page.mouse.up()
  await expect(says(page)).toHaveText('Somebody new. One thing from Robin, three from Moss.')
  await page.goto(`${house.base}/#/guide/breeding`)
  for (let round = 0; round < 9 && !(await page.getByRole('button', { name: 'Hide it again' }).isVisible()); round++) {
    const lights = (await page.getByRole('button', { name: /^Light/ }).evaluateAll((l) => l.map((b) => Number(b.getAttribute('aria-label')!.match(/\d+/)![0])))).sort((a, b) => b - a)
    await press(page, `Light ${lights[0]} of`); await page.locator('#page').getByRole('button', { name: `Light ${lights[1]} of`, pressed: false }).first().click()
    await expect(page.getByRole('button', { name: /^Light/, pressed: true })).toHaveCount(0)
  }
  await expect(says(page)).toContainText('There it is!')
  expect({ wrong, sent }).toEqual({ wrong: [], sent: [] })
})

test('memory, days, growing and staying the same do what they say', async ({ page }) => {
  await enter(page, '#/guide/memory')
  await expect(page.getByRole('button', { name: 'Make it night' })).toBeDisabled()
  for (const i of [1, 2, 3]) await press(page, `Give it bird ${i}`)
  await press(page, 'Make it night')
  await expect(page.getByText('60 of 100 sure')).toBeVisible()
  await expect(says(page)).toContainText('Three memories became one belief', { timeout: 6000 })
  await page.goto(`${house.base}/#/guide/day`)
  await page.getByRole('slider', { name: 'Hour of the day' }).focus()
  await page.keyboard.press('Home')
  await expect(says(page)).toHaveText('00:00. It sleeps, and sorts its day.')
  await page.goto(`${house.base}/#/guide/growing`)
  await press(page, 'Paint'); await press(page, 'Paint')
  await expect(says(page)).toHaveText('It got busy hands, because it paints.')
  await page.goto(`${house.base}/#/guide/same`)
  await press(page, 'A map')
  await expect(says(page)).toHaveText('The same job for both. Only the one without glass changed.')
  await press(page, 'Glass over the right one')
  await expect(says(page)).toHaveText('Both are under glass now. Nothing changes them.')
})

for (const [width, height, theme] of [[1440, 900, 'light'], [1000, 760, 'dark'], [390, 844, 'light'], [320, 640, 'dark']] as const) {
  test(`fits and can be read at ${width}, ${theme}`, async ({ page }) => {
    const { wrong } = await enter(page, '#/guide', { width, height, theme })
    for (const id of ['job', 'team', 'genome', 'versions', 'mixing', 'breeding', 'memory', 'day', 'growing', 'same']) {
      await page.evaluate((h) => { location.hash = h }, `#/guide/${id}`)
      await expect(page.locator('#page a[aria-current=step]')).toHaveAttribute('href', `#/guide/${id}`)
      expect(await sideways(page), id).toBe(false)
      if (width < 960) expect((await small(page)).filter((t) => !/^\d|^[A-Z][\w ]+(, tried)?$/.test(t) || t.startsWith('Next')), id).toEqual([])
      expect(await weak(page), id).toEqual([])
      if (width === 1440) await expect.poll(() => page.locator('#page > .body').evaluate((e) => e.scrollHeight - e.clientHeight), id).toBeLessThanOrEqual(0)
    }
    expect(wrong).toEqual([])
  })
}

test('the menu leads to it and marks it, and its way out is never covered', async ({ page }) => {
  await enter(page, '#/')
  const link = page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'How it works' })
  await link.click()
  await title(page, CHAPTERS[0]!)
  await expect(link).toHaveAttribute('aria-current', 'page')
  for (const width of [1024, 1280, 1440, 1690, 1710, 1900]) {
    await page.setViewportSize({ width, height: 900 })
    // both in one look: the page slides in, and two looks one after the other see it in two places
    const at = await page.evaluate(() => ({ last: [...document.querySelectorAll('.gdt a')].at(-1)!.getBoundingClientRect().right, close: [...document.querySelectorAll('a')].find((a) => a.textContent!.trim() === 'Close')!.getBoundingClientRect().left }))
    expect(at.last, `at ${width}`).toBeLessThanOrEqual(at.close)
  }
})
