// The welcome of the new look: the film, five questions, connecting an AI, and that the first one wakes with what was answered.
import { expect, test, type Page } from '@playwright/test'
import { DEMO_PASSWORD } from './fixtures/demo.ts'
import { firstStart } from './fixtures/first-start.ts'
import { sideways, small, weak } from './fixtures/look-checks.ts'

let house: Awaited<ReturnType<typeof firstStart>>
test.beforeEach(async () => { house = await firstStart() })
test.afterEach(async () => { await house.close() })

async function enter(page: Page, hash = '#/start', o: { theme?: string; width?: number; height?: number; password?: string; site?: boolean } = {}): Promise<string[]> {
  const wrong: string[] = []
  // evoflock.com itself is not asked: it has no official agents here, unless a test says so
  if (!o.site) await page.route('**/api/evoflock/agents?official=1*', (r) => r.fulfill({ json: { ok: true, agents: [], total: 0, more: false, page: 1, tags: [] } }))
  await page.setViewportSize({ width: o.width ?? 1440, height: o.height ?? 900 })
  await page.addInitScript((t) => { localStorage.setItem('theme', t) }, o.theme ?? 'dark')
  await page.goto(`${house.base}/${hash}`)
  await page.getByLabel('Password').waitFor()
  page.on('pageerror', (e) => wrong.push(String(e)))
  await page.getByLabel('Password').fill(o.password ?? DEMO_PASSWORD)
  await page.keyboard.press('Enter')
  await page.locator('#page h1').waitFor()
  return wrong
}
const title = (page: Page, name: string) => expect(page.getByRole('heading', { level: 1, name })).toBeFocused()
const press = (page: Page, name: string | RegExp) => page.locator('#page').getByRole('button', { name, exact: typeof name === 'string' }).click()
const to = (page: Page, hash: string) => page.evaluate((h) => { location.hash = h }, hash)
const begin = (page: Page) => page.getByRole('link', { name: 'Begin' })

test('from the film to the first one: everything that was answered is kept or sent', async ({ page }) => {
  const wrong = await enter(page)
  // it says what it is for, also to who can't see the film; the buttons come with the title
  await expect(page.locator('#page h1')).toHaveText('Evoflock runs your agents as a team, and breeds better ones.')
  await expect(page.getByRole('img', { name: /gets a job.*mixed/ })).toBeVisible()
  await expect(page.locator('.flt')).not.toHaveClass(/on/)
  await page.keyboard.press('Tab')
  await expect(begin(page)).toBeFocused()
  await page.keyboard.press('Enter')

  await title(page, 'What do you want to do?')
  await expect(page.getByRole('radio', { name: /^Get work done/ })).toBeChecked()
  await expect(page.getByText('Your menu: Agents, Inbox, Work, Lab.')).toBeVisible()
  await page.getByText('Breed and test').click()
  await expect(page.getByText('Your menu: Agents, Inbox, Work, Talk, Whiteboards, Lab.')).toBeVisible()
  await page.getByRole('checkbox', { name: /^Whiteboards/ }).uncheck()
  await expect(page.getByText('Your own choice')).toBeVisible()
  await press(page, 'Next')
  await title(page, 'Who are you?')
  expect((await (await page.request.get(`${house.base}/api/setup`)).json()).features).toEqual(['breed', 'auto', 'team', 'talk', 'mind', 'lab'])

  await page.getByLabel('What should they call you?').fill('<b>Ana</b>')
  await press(page, 'Code'); await press(page, 'Maps')
  await page.getByLabel(/^They may write to me only/).check()
  await page.getByRole('combobox', { name: /^They may write until/ }).click()
  await page.getByRole('option', { name: '18:00' }).click()
  await page.getByLabel(/^A password of your own/).fill('short')
  await press(page, 'Next')
  await expect(page.locator('#page [role=alert]')).toContainText('at least 8')
  await page.getByLabel(/^A password of your own/).fill('a much longer one')
  await press(page, 'Next')

  await title(page, 'Who is the first?')
  await press(page, 'Careful')
  await expect(page.getByRole('status')).toHaveText('“I heard it. I wrote down the time.”')
  const daring = page.getByRole('slider', { name: 'From careful to daring' })
  await daring.focus(); await page.keyboard.press('End')
  await expect(page.getByRole('status')).toHaveText('“I went up. It is the fan.”')
  await expect(page.getByRole('button', { name: 'Careful' })).toHaveAttribute('aria-pressed', 'false')
  // it can be pulled around too
  const b = (await page.locator('.sdr').boundingBox())!
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2); await page.mouse.down(); await page.mouse.move(b.x + b.width * 0.7, b.y + b.height * 0.7, { steps: 4 }); await page.mouse.up()
  expect(Number(await daring.inputValue())).toBeLessThan(40)
  expect(Number(await page.getByRole('slider', { name: 'From quiet to talkative' }).inputValue())).toBeGreaterThan(60)
  await press(page, 'Restless')
  await expect(page.getByRole('radio', { name: 'Sand' })).toBeChecked()
  await page.locator('label').filter({ has: page.getByRole('radio', { name: 'Violet' }) }).click()
  await expect(page.locator('.swh')).toHaveCSS('color', 'rgb(196, 168, 255)')
  await page.getByLabel('Its name').fill('Fern')
  await page.getByLabel(/^Something it should know/).fill('You love old maps')
  await press(page, 'Next')

  await title(page, 'How long will Fern live?')
  await press(page, 'A season')
  await expect(page.getByRole('slider', { name: 'How long it lives' })).toHaveAttribute('aria-valuenow', '90')
  await expect(page.locator('.sbx')).toContainText('You will live 90 days, until')
  await page.getByLabel('It asks before it sends, pays or deletes').uncheck()
  await press(page, 'Next')

  await title(page, 'What does Fern think with?')
  await expect(page.getByRole('button', { name: /^Wake/ })).toHaveCount(0)
  // a plan is not offered here
  await press(page, /^Claude/)
  await title(page, 'What is your key?')
  await expect(page.locator('#page')).not.toContainText('plan')
  await press(page, 'Back')
  await press(page, /^I have none of these/)
  await title(page, 'A small one, for nothing')
  await press(page, /^Download/)
  // the page before has models of that name too
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('What does Fern think with?', { timeout: 20_000 })
  await expect(page.getByRole('radio', { name: /^Qwen/ })).toBeChecked()
  await page.getByRole('combobox', { name: /^How long it may be awake/ }).click()
  await page.getByRole('option', { name: '8 hours' }).click()

  // the program that holds the connections is not there in this house
  await page.route('**/api/connections/creatures/2', (r) => r.fulfill({ json: { ok: true } }))
  const setup: unknown[] = [], put = page.waitForRequest((r) => r.method() === 'PUT' && r.url().includes('/connections/')), born = page.waitForRequest((r) => r.method() === 'POST' && r.url().endsWith('/api/creatures'))
  page.on('request', (r) => { if (r.method() === 'POST' && r.url().endsWith('/api/setup')) setup.push(r.postDataJSON()) })
  await press(page, 'Wake Fern')
  const { model, ...sent } = (await born).postDataJSON()
  expect(sent).toEqual({ lifespanDays: 90, mode: 'with', runtime: 'container', boards: 'commons', name: 'Fern', nature: { talkative: 60, careful: 5, restless: 85 }, about: 'You love old maps', colour: '#C4A8FF', limit: { kind: 'time', minutesPerDay: 480 } })
  expect(model).toMatch(/^m/)
  expect(setup).toEqual([{ step: 'password', data: { password: 'a much longer one' } }, { step: 'safety', data: { backups: true, alerts: true, saidVsDid: true } }, { step: 'done', data: {} }])
  expect((await put).postDataJSON()).toEqual({ asks: false })
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(/^Fern is (waking up|awake)$/)
  await expect(page.locator('#page [role=alert]')).toHaveCount(0)
  const { me } = await (await page.request.get(`${house.base}/api/chat/me`)).json()
  expect(me).toEqual({ name: '<b>Ana</b>', about: 'Cares about code and maps.', hours: { start: '08:00', end: '18:00', zone: await page.evaluate(() => Intl.DateTimeFormat().resolvedOptions().timeZone) } })
  // the colour is there on every page
  const list = await (await page.request.get(`${house.base}/api/creatures`)).json()
  expect(list.creatures.find((c: { id: number }) => c.id === 2).colours).toEqual(['#C4A8FF'])
  await expect(page.getByRole('link', { name: /^Look at its genes/ })).toBeVisible()
  await page.getByRole('link', { name: 'Show me how it works' }).click()
  await expect(page).toHaveURL(/#\/guide$/)
  expect(await page.evaluate(() => JSON.stringify([{ ...localStorage }, { ...sessionStorage }]))).not.toContain('longer one')
  expect(wrong).toEqual([])
})

test('the film is shown once: a press ends it, and back from a question it is over', async ({ page }) => {
  await enter(page)
  await page.locator('.flc').click({ position: { x: 1100, y: 300 } })
  await expect(begin(page)).toBeVisible()
  await begin(page).click()
  await title(page, 'What do you want to do?')
  await press(page, 'Back')
  await expect(begin(page)).toBeVisible()
})

test('with less motion there is only the last picture', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await enter(page)
  await expect(begin(page)).toBeVisible({ timeout: 2000 })
  const look = () => page.locator('.flc').evaluate((c) => (c as HTMLCanvasElement).toDataURL().length)
  const was = await look(); await page.waitForTimeout(300); expect(await look()).toBe(was)
})

test('it ends by itself, and the title comes', async ({ page }) => {
  await enter(page)
  await expect(begin(page)).toBeVisible({ timeout: 25_000 })
})

test('a birth that is refused says why, and can be tried again without losing an answer', async ({ page }) => {
  await page.route('**/api/models', (r) => r.fulfill({ json: { models: [{ id: 'claude', name: 'Claude', provider: 'claude', test: null, money: null, usedBy: [] }, { id: 'a1', name: 'Paid one', provider: 'openai', modelId: 'x', test: { at: 1, answered: true, tools: true }, money: { day: 2, week: 10 }, usedBy: [] }] } }))
  await page.route('**/api/creatures', (r) => (r.request().method() === 'POST' ? r.fulfill({ status: 409, json: { ok: false, error: 'There is no room for one more.' } }) : r.continue()))
  await enter(page, '#/start/3')
  await page.getByLabel('Its name').fill('Fern')
  await to(page, '#/start/5')
  await expect(page.getByRole('radio')).toHaveCount(1)
  await expect(page.getByText('at most $2 a day, $10 a week')).toBeVisible()
  const born = page.waitForRequest((r) => r.method() === 'POST' && r.url().endsWith('/api/creatures'))
  await press(page, 'Wake Fern')
  expect((await born).postDataJSON()).toMatchObject({ model: 'a1', limit: { kind: 'money', day: null, week: null } })
  await expect(page.locator('#page [role=alert]')).toContainText('There is no room for one more.')
  await expect(page.getByRole('button', { name: 'Wake Fern' })).toBeEnabled()
})

for (const [width, height, theme] of [[1440, 900, 'light'], [1440, 900, 'dark'], [1000, 760, 'dark'], [390, 844, 'light'], [320, 640, 'dark']] as const) {
  test(`fits and can be read at ${width}, ${theme}`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    const wrong = await enter(page, '#/start', { width, height, theme })
    await expect(begin(page)).toBeVisible()
    for (const n of [0, 1, 2, 3, 4, 5]) {
      await to(page, n ? `#/start/${n}` : '#/start')
      if (n) await expect(page.getByText(`Step ${n} of 5`)).toBeVisible()
      await expect.poll(() => sideways(page), String(n)).toBe(false)
      if (width < 960) await expect.poll(() => small(page), String(n)).toEqual([])
      if (n) expect(await weak(page), String(n)).toEqual([])
      if (width === 1440) await expect.poll(() => page.locator('#page > .body').evaluate((e) => e.scrollHeight - e.clientHeight), String(n)).toBeLessThanOrEqual(0)
    }
    expect(wrong).toEqual([])
  })
}

test('the film can be skipped, and what was answered is there after loading again, but no password', async ({ page }) => {
  await enter(page)
  await press(page, 'Skip')
  await expect(page.locator('.flt')).toHaveClass(/on/)
  await to(page, '#/start/2')
  await page.getByLabel('What should they call you?').fill('Ada')
  await page.reload()
  await expect(page.getByLabel('What should they call you?')).toHaveValue('Ada')
  expect(await page.evaluate(() => sessionStorage.getItem('startAnswers'))).not.toContain('pass')
  await to(page, '#/start')
  await expect(page.getByRole('button', { name: 'Skip' })).toHaveCount(0)
})
