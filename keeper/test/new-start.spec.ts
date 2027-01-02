// The welcome: the film, its two questions, connecting an AI, and that the first one wakes with what was answered, in its talk.
import { expect, test, type Page } from '@playwright/test'
import { DEMO_PASSWORD } from './fixtures/demo.ts'
import { evoflock } from './fixtures/evoflock.ts'
import { firstStart } from './fixtures/first-start.ts'
import { sideways, small, weak } from './fixtures/look-checks.ts'

let house: Awaited<ReturnType<typeof firstStart>>
test.beforeEach(async () => { house = await firstStart() })
test.afterEach(async () => { await house.close() })

async function enter(page: Page, hash = '#/start', o: { theme?: string; width?: number; height?: number; password?: string } = {}): Promise<string[]> {
  const wrong: string[] = []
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

test('from the film to its talk: everything that was answered is kept or sent', async ({ page }) => {
  test.slow() // the whole first start in one go: 9 seconds on a quiet computer, over 30 on GitHub's
  const wrong = await enter(page)
  // it says what it is for, also to who can't see the film; the buttons come with the title
  await expect(page.locator('#page h1')).toHaveText('Agents you keep.')
  await expect(page.getByRole('img', { name: /gets a job.*mixed/ })).toBeVisible()
  await expect(page.locator('.flt')).not.toHaveClass(/on/)
  await page.keyboard.press('Tab')
  await expect(begin(page)).toBeFocused()
  await page.keyboard.press('Enter')

  await title(page, 'What should Evo think with?')
  await expect(page.getByRole('radio', { name: /^A plan I already pay for/ })).toBeChecked()
  // the strand carries its beads to what is chosen
  await expect(page.locator('.svl .frb')).toHaveCount(1)
  await press(page, 'Next')
  await title(page, 'Which plan?')
  await press(page, 'Back')
  await page.getByText('A key', { exact: true }).click()
  await press(page, 'Next')
  await title(page, 'Who made your key?')
  await press(page, 'Next')
  await expect(page.locator('#page [role=alert]')).toHaveText('Choose one first.')
  await page.getByText('Gemini', { exact: true }).click()
  await press(page, 'Next')
  await title(page, 'What is your key?')
  await press(page, 'Back')
  await title(page, 'Who made your key?')
  await press(page, 'Back')
  await page.getByText('I have none of these').click()
  await press(page, 'Next')
  await title(page, 'A small one, for nothing')
  await press(page, /^Download/)
  // the page before has models of that name too
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('What should Evo think with?', { timeout: 20_000 })
  await expect(page.getByRole('radio', { name: /^Qwen/ })).toBeChecked()
  await page.getByRole('combobox', { name: /^How long it may be awake/ }).click()
  await page.getByRole('option', { name: '8 hours' }).click()
  await press(page, 'Next')

  await title(page, 'Who are you two?')
  await page.getByLabel('What should they call you?').fill('<b>Ana</b>')
  await page.getByLabel('And what do you call it?').fill('Fern')
  await press(page, 'Explain why'); await press(page, 'Short answers')
  await page.getByLabel('Or in your words').fill('no exclamation marks')
  await page.getByLabel(/^A password of your own/).fill('short')
  await press(page, 'Start')
  await expect(page.locator('#page [role=alert]')).toContainText('at least 8')
  await page.getByLabel(/^A password of your own/).fill('a much longer one')

  const setup: unknown[] = [], born = page.waitForRequest((r) => r.method() === 'POST' && r.url().endsWith('/api/creatures'))
  page.on('request', (r) => { if (r.method() === 'POST' && r.url().endsWith('/api/setup')) setup.push(r.postDataJSON()) })
  await press(page, 'Start')
  const { model, ...sent } = (await born).postDataJSON()
  expect(sent).toEqual({ home: true, lifespanDays: null, mode: 'with', runtime: 'container', boards: 'commons', name: 'Fern', limit: { kind: 'time', minutesPerDay: 480 } })
  expect(model).toMatch(/^m/)
  expect(setup).toEqual([{ step: 'password', data: { password: 'a much longer one' } }, { step: 'safety', data: { backups: true, alerts: true, saidVsDid: true } }, { step: 'done', data: {} }])
  // once it is there, its talk opens by itself
  await expect(page).toHaveURL(/#\/talk\/\d+$/, { timeout: 20_000 })
  await expect(page.getByRole('heading', { level: 1, name: 'Fern', exact: true })).toBeVisible()
  const { me } = await (await page.request.get(`${house.base}/api/chat/me`)).json()
  expect(me).toMatchObject({ name: '<b>Ana</b>', about: 'How they like things done: Short answers, explain why, no exclamation marks.' })
  const one = (await (await page.request.get(`${house.base}/api/creatures`)).json()).creatures.find((c: { id: number }) => c.id === 2)
  expect([one.home, one.colours]).toEqual([true, ['#F7D35E']])
  expect(await page.evaluate(() => JSON.stringify([{ ...localStorage }, { ...sessionStorage }]))).not.toContain('longer one')
  expect(wrong).toEqual([])
})

const LOCAL = { json: { models: [{ id: 'a1', name: 'Home server', provider: 'local', modelId: 'x', test: { at: 1, answered: true, tools: true }, money: null, usedBy: [] }] } }
const toClaude = async (page: Page) => { await press(page, 'Next'); await page.getByText('Claude', { exact: true }).click(); await press(page, 'Next') }

test('with a Claude plan: the sign-in is made before it wakes, which then needs none', async ({ page }) => {
  await page.route('**/api/claude/token', (r) => r.fulfill({ json: { state: 'connected', kind: 'subscription', checkedAt: 1 } }))
  const wrong = await enter(page, '#/start/1')
  await toClaude(page)
  await title(page, 'Sign in with your plan')
  await expect(page.locator('#page')).toContainText('The next agent you wake gets this sign-in.')
  expect(await sideways(page)).toBe(false)
  expect(await weak(page)).toEqual([])
  await page.route('**/api/claude', (r) => r.fulfill({ json: { state: 'connected', kind: 'subscription', checkedAt: 1 } }))
  await page.getByLabel('Paste the code that Claude shows you').fill('sk-ant-oat01-aaaaaaaaaaaaaaaaaaaaaaaaaaaa')
  await press(page, 'Connect')
  await title(page, 'What should Evo think with?')
  await expect(page.getByRole('radio', { name: /^Claude/ })).toBeChecked()
  await expect(page.locator('#page')).toContainText('You are signed in.')
  await page.route('**/api/creatures', async (r) => { if (r.request().method() !== 'POST') return r.fallback(); const res = await r.fetch(); await r.fulfill({ response: res, json: { ...await res.json(), signedIn: true } }) })
  await press(page, 'Next')
  await press(page, 'Start')
  await expect(page).toHaveURL(/#\/talk\/\d+$/, { timeout: 20_000 })
  expect(wrong).toEqual([])
})

test('with a Claude plan where nobody can sign in before: it wakes without a key, and is then signed in', async ({ page }) => {
  await page.route('**/api/setup', async (r) => { if (r.request().method() !== 'GET') return r.fallback(); const res = await r.fetch(); await r.fulfill({ response: res, json: { ...await res.json(), bareHost: false } }) })
  const wrong = await enter(page, '#/start/1')
  await toClaude(page)
  await title(page, 'Use your Claude plan')
  await expect(page.locator('#page')).toContainText('Evo wakes first')
  expect(await sideways(page)).toBe(false)
  expect(await weak(page)).toEqual([])
  await press(page, 'Use my Claude plan')
  await title(page, 'What should Evo think with?')
  await expect(page.getByRole('radio', { name: /^Claude/ })).toBeChecked()
  await expect(page.getByRole('combobox', { name: /^How long it may be awake/ })).toHaveCount(0)
  await press(page, 'Next')
  const born = page.waitForRequest((r) => r.method() === 'POST' && r.url().endsWith('/api/creatures'))
  await press(page, 'Start')
  const sent = (await born).postDataJSON()
  expect(sent.name).toBe('Evo')
  expect(sent).not.toHaveProperty('model')
  expect(sent).not.toHaveProperty('limit')
  await page.getByRole('link', { name: 'Sign it in with Claude' }).click({ timeout: 20_000 })
  await expect(page).toHaveURL(/#\/models\/new\/claude\/2$/)
  await title(page, 'Sign in with your plan')
  await expect(page.locator('#page')).toContainText('Evo signs in for itself.')
  await expect(page.getByRole('button', { name: 'Sign in with Claude' })).toBeVisible()
  expect(wrong).toEqual([])
})

test('the film is shown once: a press ends it, and back from a question it is over', async ({ page }) => {
  await enter(page)
  await page.locator('.flc').click({ position: { x: 1100, y: 300 } })
  await expect(begin(page)).toBeVisible()
  await begin(page).click()
  await title(page, 'What should Evo think with?')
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
  await enter(page, '#/start/1')
  await expect(page.getByRole('radio')).toHaveCount(1)
  await expect(page.getByText('at most $2 a day, $10 a week')).toBeVisible()
  await press(page, 'Next')
  await page.getByLabel('And what do you call it?').fill('Fern')
  const born = page.waitForRequest((r) => r.method() === 'POST' && r.url().endsWith('/api/creatures'))
  await press(page, 'Start')
  expect((await born).postDataJSON()).toMatchObject({ model: 'a1', limit: { kind: 'money', day: null, week: null } })
  await expect(page.locator('#page [role=alert]')).toContainText('There is no room for one more.')
  await expect(page.getByRole('button', { name: 'Start' })).toBeEnabled()
  await expect(page.getByLabel('And what do you call it?')).toHaveValue('Fern')
})

for (const [width, height, theme] of [[1440, 900, 'light'], [1440, 900, 'dark'], [1000, 760, 'dark'], [390, 844, 'light'], [320, 640, 'dark']] as const) {
  test(`fits and can be read at ${width}, ${theme}`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    const wrong = await enter(page, '#/start', { width, height, theme })
    await expect(begin(page)).toBeVisible()
    for (const n of [0, 1, 1.4, 1.7, 2]) {
      if (n % 1) { await page.getByText(n < 1.5 ? 'A plan I already pay for' : 'A key', { exact: true }).click(); await press(page, 'Next') } else await to(page, n ? `#/start/${n}` : '#/start')
      if (n) await expect(page.getByText(`Step ${Math.floor(n)} of 2`)).toBeVisible()
      if (process.env.SHOTS) { await page.waitForTimeout(600); await page.screenshot({ path: `${process.env.SHOTS}/q${n}-${width}-${theme}.png`, fullPage: true }) }
      await expect.poll(() => sideways(page), String(n)).toBe(false)
      if (width < 960) await expect.poll(() => small(page), String(n)).toEqual([])
      if (n) expect(await weak(page), String(n)).toEqual([])
      if (width === 1440) await expect.poll(() => page.locator('#page > .body').evaluate((e) => e.scrollHeight - e.clientHeight), String(n)).toBeLessThanOrEqual(0)
      if (n % 1) await press(page, 'Back')
    }
    expect(wrong).toEqual([])
  })
}

test('nothing has to be answered but the model', async ({ page }) => {
  await page.route('**/api/models', (r) => r.fulfill(LOCAL))
  await page.route('**/api/creatures', (r) => (r.request().method() === 'POST' ? r.fulfill({ status: 409, json: { ok: false, error: 'No.' } }) : r.continue()))
  const wrong = await enter(page, '#/start/2'), told: string[] = []
  page.on('request', (r) => { if (r.method() === 'PUT') told.push(r.url()) })
  await page.getByLabel('And what do you call it?').fill(' ')
  const [r] = await Promise.all([page.waitForRequest((q) => q.method() === 'POST' && q.url().endsWith('/api/creatures')), press(page, 'Start')])
  await expect(page.locator('#page [role=alert]')).toContainText('No.')
  expect(r.postDataJSON()).toEqual({ home: true, lifespanDays: null, mode: 'with', runtime: 'container', boards: 'commons', name: 'Evo', model: 'a1', limit: { kind: 'time', minutesPerDay: 240 } })
  expect([told, wrong]).toEqual([[], []])
})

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

test('until it is finished every address leads back to the welcome, and nothing around it leads out', async ({ page }) => {
  const wrong = await enter(page, '#/account')
  for (const hash of ['#/models', '#/birth', '#/c/1', '#/settings', '#/nowhere', '#/agent/@ada-l/marlow']) {
    await to(page, hash)
    await expect(page, hash).toHaveURL(/#\/start$/)
    await expect(page.locator('#menu'), hash).toBeHidden()
  }
  // the guide and a backup are open, without the menu, and lead back
  await to(page, '#/guide')
  await expect(page.getByRole('navigation', { name: 'Chapters' })).toBeVisible()
  await expect(page.locator('#menu')).toBeHidden()
  await page.keyboard.press('Control+k')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await page.getByRole('link', { name: 'Close' }).click()
  await expect(page).toHaveURL(/#\/start$/)
  await to(page, '#/arrive')
  await title(page, 'Start from a backup')
  await expect(page.locator('#menu')).toBeHidden()
  expect(wrong).toEqual([])
})

test('an agent that was opened from evoflock.com before the welcome is offered after it', async ({ page }) => {
  await page.route('**/api/models', (r) => r.fulfill(LOCAL))
  let born = false
  await page.route('**/api/creatures', async (r) => {
    if (r.request().method() === 'POST') { born = true; return r.fulfill({ json: { ok: true, creatureId: 2 } }) }
    const response = await r.fetch(), list = response.ok() ? await response.json() : null
    await r.fulfill(list && born ? { response, json: { ...list, creatures: [...list.creatures, { id: 2, name: 'Evo', state: 'empty', alive: false, lifeId: null, birth: { state: 'preparing' } }] } } : { response })
  })
  await enter(page, '#/agent/@ada-l/marlow')
  await expect(page).toHaveURL(/#\/start$/)
  // it is said at once, and not forgotten when the app starts again on the way
  await expect(page.getByText('@ada-l/marlow from evoflock.com waits at the door.')).toBeAttached()
  await page.reload()
  await expect(page.getByText('@ada-l/marlow from evoflock.com waits at the door.')).toBeAttached()
  await to(page, '#/start/2')
  await press(page, 'Start')
  await expect(page.getByRole('link', { name: /^See what you opened/ })).toHaveAttribute('href', '#/agent/@ada-l/marlow')
  await page.getByRole('link', { name: /^See what you opened/ }).click()
  await expect(page).toHaveURL(/#\/agent\/@ada-l\/marlow$/)
  await expect(page.locator('#menu')).toBeVisible()
})

for (const [width, height, theme] of [[1440, 900, 'dark'], [1440, 900, 'light'], [390, 844, 'light'], [320, 640, 'dark']] as const) test(`with an account: signing in without leaving the welcome, ${width} wide, ${theme}`, async ({ page }) => {
  const hub = await evoflock()
  await house.close()
  house = await firstStart(undefined, hub.base)
  const looks = async (name: string) => {
    await page.waitForTimeout(700)
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}-${width}-${theme}.png` })
    expect(await sideways(page), name).toBe(false)
    if (width < 960) await expect.poll(() => small(page), name).toEqual([])
  }
  try {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    const wrong = await enter(page, '#/start', { width, height, theme })
    await expect(begin(page)).toBeVisible()
    await looks('welcome')
    await page.getByRole('link', { name: 'I have an account' }).click()
    await title(page, 'Welcome back')
    const open = page.getByRole('link', { name: /^Open 127/ })
    await expect(open).toHaveAttribute('href', /\/link\?code=ABCD-EFG\d$/)
    await expect(page.locator('#menu')).toBeHidden()
    await looks('code')
    // no after all: why, and another try
    hub.answer((await page.locator('.fcd').textContent())!, 'no')
    await expect(page.getByText(/^You said no on/)).toBeVisible()
    await looks('no')
    await press(page, 'Get a new code')
    await expect(open).toBeVisible()
    await press(page, 'Make one')
    await expect(page.getByRole('heading', { level: 1, name: 'Make an account' })).toBeVisible()
    await expect(open).toHaveAttribute('href', /&new=1$/)
    // whoever goes back calls the code off
    const off = page.waitForResponse((r) => r.request().method() === 'DELETE' && r.url().endsWith('/api/evoflock/login'))
    await page.getByRole('link', { name: 'Back' }).click()
    await off
    await expect(begin(page)).toBeVisible()
    await page.getByRole('link', { name: 'I have an account' }).click()
    await expect(open).toBeVisible()
    hub.answer((await page.locator('.fcd').textContent())!, 'yes')
    await title(page, 'Hello, @vera-v')
    await looks('hello')
    await page.getByRole('link', { name: 'Go on' }).click()
    await title(page, 'What should Evo think with?')
    expect(wrong).toEqual([])
  } finally { await hub.close() }
})

test('evoflock.com can be away: it says so, and the welcome goes on without', async ({ page }) => {
  await page.route('**/api/evoflock/login', (r) => r.fulfill({ status: 502, json: { ok: false, error: 'evoflock.com can’t be reached from the computer this runs on.' } }))
  await enter(page, '#/start/account')
  await expect(page.getByText(/can’t be reached from the computer/)).toBeVisible()
  await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible()
  await page.getByRole('link', { name: 'go on without' }).click()
  await title(page, 'What should Evo think with?')
})
