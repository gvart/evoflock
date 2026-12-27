// The welcome of the new look: the film, its questions, connecting an AI, and that the first one wakes with what was answered.
import { expect, test, type Page } from '@playwright/test'
import { DEMO_PASSWORD } from './fixtures/demo.ts'
import { evoflock } from './fixtures/evoflock.ts'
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

  // why there has to be one is said, and it can be shaped, in two more steps
  await title(page, 'What should your first agent do?')
  await expect(page.locator('#page')).toContainText('Agents do the work in Evoflock, so you start with one.')
  await expect(page.locator('#page').getByRole('listitem')).toHaveCount(3)
  await expect(page.getByRole('radio', { name: 'Look things up It reads about code and maps, and writes you a short summary.' })).toBeChecked()
  await expect(page.getByText('Step 3 of 4')).toBeVisible()
  await page.getByLabel('Its name').fill('Fern')
  await page.getByLabel('Or in your words').fill('Plan three days in Lisbon')
  await expect(page.getByRole('radio', { checked: true })).toHaveCount(0)
  await page.getByLabel(/^Shape its character/).check()
  await expect(page.getByText('Step 3 of 6')).toBeVisible()
  await press(page, 'Next')

  await title(page, 'Who is Fern?')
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
  // a plan or a key: both ways are there
  await press(page, /^Claude/)
  await title(page, 'Sign in with your plan')
  await press(page, 'A key')
  await expect(page.locator('#page h1')).toHaveText('What is your key?')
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
  expect(sent).toEqual({ lifespanDays: 90, mode: 'with', runtime: 'container', boards: 'commons', name: 'Fern', nature: { talkative: 60, careful: 5, restless: 85 }, about: 'You love old maps', colour: '#C4A8FF', task: 'Plan three days in Lisbon', limit: { kind: 'time', minutesPerDay: 480 } })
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
  await expect(page.locator('.sbx')).toContainText('Plan three days in Lisbon')
  await expect(page.getByRole('link', { name: /^Give it a job/ })).toHaveCount(0)
  await page.getByRole('link', { name: 'Show me how it works' }).click()
  await expect(page).toHaveURL(/#\/guide$/)
  expect(await page.evaluate(() => JSON.stringify([{ ...localStorage }, { ...sessionStorage }]))).not.toContain('longer one')
  expect(wrong).toEqual([])
})

test('with a Claude plan: the sign-in is made before the first one wakes, which then needs none', async ({ page }) => {
  await page.route('**/api/claude/token', (r) => r.fulfill({ json: { state: 'connected', kind: 'subscription', checkedAt: 1 } }))
  const wrong = await enter(page, '#/start/4')
  await page.route('**/api/connections/creatures/2', (r) => r.fulfill({ json: { ok: true } }))
  await press(page, /^Claude/)
  await title(page, 'Sign in with your plan')
  await expect(page.locator('#page')).toContainText('The next agent you wake gets this sign-in.')
  expect(await sideways(page)).toBe(false)
  expect(await weak(page)).toEqual([])
  await page.route('**/api/claude', (r) => r.fulfill({ json: { state: 'connected', kind: 'subscription', checkedAt: 1 } }))
  await page.getByLabel('Paste the code that Claude shows you').fill('sk-ant-oat01-aaaaaaaaaaaaaaaaaaaaaaaaaaaa')
  await press(page, 'Connect')
  await title(page, 'What does Robin think with?')
  await expect(page.getByRole('radio', { name: /^Claude/ })).toBeChecked()
  await expect(page.locator('#page')).toContainText('You are signed in.')
  await page.route('**/api/creatures', async (r) => { if (r.request().method() !== 'POST') return r.fallback(); const res = await r.fetch(); await r.fulfill({ response: res, json: { ...await res.json(), signedIn: true } }) })
  await press(page, 'Wake Robin')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(/^Robin is (waking up|awake|here)$/)
  // from here on it would be asked for its sign-in
  await expect.poll(async () => (await (await page.request.get(`${house.base}/api/creatures`)).json()).creatures.find((c: { id: number }) => c.id === 2)?.alive, { timeout: 20_000 }).toBe(true)
  await expect(page.locator('#page [role=status]')).toHaveText(/You can already look around|first words/)
  await page.waitForTimeout(3000)
  await expect(page.getByRole('link', { name: 'Sign it in with Claude' })).toHaveCount(0)
  expect(wrong).toEqual([])
})

test('with a Claude plan where nobody can sign in before: the first one wakes without a key, and is then signed in', async ({ page }) => {
  await page.route('**/api/setup', async (r) => { if (r.request().method() !== 'GET') return r.fallback(); const res = await r.fetch(); await r.fulfill({ response: res, json: { ...await res.json(), bareHost: false } }) })
  const wrong = await enter(page, '#/start/4')
  await page.route('**/api/connections/creatures/2', (r) => r.fulfill({ json: { ok: true } }))
  await press(page, /^Claude/)
  await title(page, 'Use your Claude plan')
  await expect(page.locator('#page')).toContainText('Robin wakes first')
  expect(await sideways(page)).toBe(false)
  expect(await weak(page)).toEqual([])
  await press(page, 'Use my Claude plan')
  await title(page, 'What does Robin think with?')
  await expect(page.getByRole('radio', { name: /^Claude/ })).toBeChecked()
  await expect(page.getByRole('combobox', { name: /^How long it may be awake/ })).toHaveCount(0)
  const born = page.waitForRequest((r) => r.method() === 'POST' && r.url().endsWith('/api/creatures'))
  await press(page, 'Wake Robin')
  const sent = (await born).postDataJSON()
  expect(sent.name).toBe('Robin')
  expect(sent).not.toHaveProperty('model')
  expect(sent).not.toHaveProperty('limit')
  await page.getByRole('link', { name: 'Sign it in with Claude' }).click({ timeout: 20_000 })
  await expect(page).toHaveURL(/#\/models\/new\/claude\/2$/)
  await title(page, 'Sign in with your plan')
  await expect(page.locator('#page')).toContainText('Robin signs in for itself.')
  await expect(page.getByRole('button', { name: 'Sign in with Claude' })).toBeVisible()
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
  await to(page, '#/start/4')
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
    for (const n of [0, 1, 2, 3, 4, 5, 6]) {
      await to(page, n ? `#/start/${n}` : '#/start')
      if (n) await expect(page.getByText(`Step ${n} of ${n < 4 ? 4 : 6}`)).toBeVisible()
      if (process.env.SHOTS) { await page.waitForTimeout(600); await page.screenshot({ path: `${process.env.SHOTS}/q${n}-${width}-${theme}.png`, fullPage: true }) }
      await expect.poll(() => sideways(page), String(n)).toBe(false)
      if (width < 960) await expect.poll(() => small(page), String(n)).toEqual([])
      if (n) expect(await weak(page), String(n)).toEqual([])
      if (width === 1440) await expect.poll(() => page.locator('#page > .body').evaluate((e) => e.scrollHeight - e.clientHeight), String(n)).toBeLessThanOrEqual(0)
      if (n === 3) await page.getByLabel(/^Shape its character/).check()
    }
    expect(wrong).toEqual([])
  })
}

test('nothing has to be shaped: in four steps it wakes with a job, or without one', async ({ page }) => {
  await page.route('**/api/models', (r) => r.fulfill({ json: { models: [{ id: 'a1', name: 'Home server', provider: 'local', modelId: 'x', test: { at: 1, answered: true, tools: true }, money: null, usedBy: [] }] } }))
  await page.route('**/api/creatures', (r) => (r.request().method() === 'POST' ? r.fulfill({ status: 409, json: { ok: false, error: 'No.' } }) : r.continue()))
  const wrong = await enter(page, '#/start/3'), sent = async () => { const [r] = await Promise.all([page.waitForRequest((q) => q.method() === 'POST' && q.url().endsWith('/api/creatures')), press(page, 'Wake Robin')]); await expect(page.locator('#page [role=alert]')).toContainText('No.'); return r.postDataJSON() }
  // what was shaped is gone when it is not wanted after all
  await page.getByLabel(/^Shape its character/).check()
  await press(page, 'Next'); await title(page, 'Who is Robin?')
  await press(page, 'Calm'); await press(page, 'Next'); await press(page, 'A month')
  await to(page, '#/start/3')
  await page.getByLabel(/^Shape its character/).uncheck()
  await press(page, 'Next'); await title(page, 'What does Robin think with?')
  await expect(page.getByText('Step 4 of 4')).toBeVisible()
  const plain = { lifespanDays: null, mode: 'with', runtime: 'container', boards: 'commons', name: 'Robin', nature: { talkative: 78, careful: 30, curious: 85 }, model: 'a1', limit: { kind: 'time', minutesPerDay: 240 } }
  expect(await sent()).toEqual({ ...plain, task: 'Find out what is new in the world, and write me a short summary' })
  await press(page, 'Back')
  await page.getByText('I will decide later').click()
  await press(page, 'Next')
  expect(await sent()).toEqual(plain)
  expect(wrong).toEqual([])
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
  await page.route('**/api/models', (r) => r.fulfill({ json: { models: [{ id: 'a1', name: 'Home server', provider: 'local', modelId: 'x', test: { at: 1, answered: true, tools: true }, money: null, usedBy: [] }] } }))
  let born = false
  await page.route('**/api/creatures', async (r) => {
    if (r.request().method() === 'POST') { born = true; return r.fulfill({ json: { ok: true, creatureId: 2 } }) }
    const response = await r.fetch(), list = response.ok() ? await response.json() : null
    await r.fulfill(list && born ? { response, json: { ...list, creatures: [...list.creatures, { id: 2, name: 'Robin', state: 'empty', alive: false, lifeId: null, birth: { state: 'preparing' } }] } } : { response })
  })
  await enter(page, '#/agent/@ada-l/marlow')
  await expect(page).toHaveURL(/#\/start$/)
  await to(page, '#/start/4')
  await press(page, 'Wake Robin')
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
    await title(page, 'What do you want to do?')
    expect(wrong).toEqual([])
  } finally { await hub.close() }
})

test('evoflock.com can be away: it says so, and the welcome goes on without', async ({ page }) => {
  await page.route('**/api/evoflock/login', (r) => r.fulfill({ status: 502, json: { ok: false, error: 'evoflock.com can’t be reached from the computer this runs on.' } }))
  await enter(page, '#/start/account')
  await expect(page.getByText(/can’t be reached from the computer/)).toBeVisible()
  await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible()
  await page.getByRole('link', { name: 'go on without' }).click()
  await title(page, 'What do you want to do?')
})
