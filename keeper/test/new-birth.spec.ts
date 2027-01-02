// Waking one more in the new look: five questions, what is sent, and what is said when it can't be.
import { expect, test, type Page } from '@playwright/test'
import { demo, DEMO_PASSWORD, type Demo } from './fixtures/demo.ts'
import { sideways, small, weak } from './fixtures/look-checks.ts'

let house: Demo
test.beforeEach(async () => { house = await demo({ size: 1 }) })
test.afterEach(async () => { await house.close() })

async function enter(page: Page, hash = '#/birth', o: { theme?: string; width?: number; height?: number; site?: boolean } = {}): Promise<string[]> {
  const wrong: string[] = []
  // evoflock.com itself is not asked: it has no official agents here, unless a test says so
  if (!o.site) await page.route('**/api/evoflock/agents?official=1*', (r) => r.fulfill({ json: { ok: true, agents: [], total: 0, more: false, page: 1, tags: [] } }))
  await page.setViewportSize({ width: o.width ?? 1440, height: o.height ?? 900 })
  await page.addInitScript((t) => { localStorage.setItem('size', 'team'); localStorage.setItem('theme', t) }, o.theme ?? 'dark')
  await page.goto(`${house.base}/${hash}`)
  await page.getByLabel('Password').waitFor()
  page.on('pageerror', (e) => wrong.push(String(e)))
  await page.getByLabel('Password').fill(DEMO_PASSWORD)
  await page.keyboard.press('Enter')
  await page.locator('#page h1').waitFor()
  return wrong
}
const title = (page: Page, name: string) => expect(page.getByRole('heading', { level: 1, name })).toBeFocused()
const next = (page: Page) => page.getByRole('button', { name: 'Next' }).click()

test('five questions, and it is born with what was answered', async ({ page }) => {
  const wrong = await enter(page), words = page.locator('.btw')
  await expect(page.getByRole('radio', { name: /^Nothing special/ })).toBeChecked()
  await page.getByLabel('Or in your words').fill('Remind me of <b>birthdays</b>.')
  await expect(words).toContainText('Your person has something for you to do: Remind me of <b>birthdays</b>.')
  await next(page)
  await title(page, 'How should it live?')
  const life = page.getByRole('slider', { name: 'How long it lives' })
  await life.focus()
  await page.keyboard.press('ArrowRight'); await expect(life).toHaveAttribute('aria-valuenow', '31')
  await page.keyboard.press('End'); await expect(words).toContainText('Your life has no set end.')
  await page.keyboard.press('Home'); await expect(words).toContainText('You will live 1 day, until')
  await page.getByLabel('Days it lives').fill('99999')
  await expect(words).toContainText('You will live 36500 days')
  await page.getByLabel('Days it lives').fill('90')
  // pulled to the right it gets shorter
  const b = (await life.boundingBox())!
  await page.mouse.move(b.x + 200, b.y + 30); await page.mouse.down(); await page.mouse.move(b.x + 260, b.y + 30, { steps: 3 }); await page.mouse.up()
  expect(Number(await life.getAttribute('aria-valuenow'))).toBeLessThan(90)
  await page.getByLabel('Days it lives').fill('90')
  await next(page)
  await title(page, 'What will it think with?')
  await expect(page.getByRole('radio', { name: /^Claude/ })).toBeChecked()
  await next(page)
  await title(page, 'Where does it live, and with whom?')
  await expect(page.getByLabel(/^Ask me before it sends/)).toBeChecked()
  await page.getByRole('radio', { name: /^You only watch/ }).check()
  await expect(words).toContainText('You live on your own: nobody will write to you.')
  await page.getByRole('combobox', { name: /^Its board/ }).click()
  await page.getByRole('option', { name: 'No board' }).click()
  await page.getByLabel(/^Ask me before it sends/).uncheck()
  // back and forth keeps the answers
  await page.goBack(); await title(page, 'What will it think with?'); await next(page)
  await expect(page.getByRole('radio', { name: /^You only watch/ })).toBeChecked()
  await next(page)
  await title(page, 'Anything to tell it first?')
  await page.getByLabel(/^First message/).fill('Hello. Take your time.')
  await page.getByLabel(/^Its name/).fill('Fern')
  // the program that holds the connections is not there in this house
  await page.route('**/api/connections/creatures/2', (r) => r.fulfill({ json: { ok: true } }))
  const born = page.waitForRequest((r) => r.method() === 'POST' && r.url().endsWith('/api/creatures')), asks = page.waitForRequest((r) => r.method() === 'PUT')
  await page.getByRole('button', { name: 'Wake it' }).click()
  expect((await born).postDataJSON()).toEqual({ lifespanDays: 90, mode: 'alone', runtime: 'container', boards: 'none', task: 'Remind me of <b>birthdays</b>.', firstMessage: 'Hello. Take your time.', name: 'Fern' })
  expect([(await asks).url().split('/api')[1], (await asks).postDataJSON()]).toEqual(['/connections/creatures/2', { asks: false }])
  await expect(page.getByRole('status')).toBeVisible()
  await expect(page.locator('#page [role=alert]')).toHaveCount(0)
  // it thinks with a Claude plan, which it signs in to for itself
  await expect(page.getByRole('link', { name: 'Sign it in with Claude' })).toHaveAttribute('href', /#\/models\/new\/claude\/2$/)
  await page.getByRole('link', { name: /^Go to/ }).click()
  await expect(page).toHaveURL(/#\/c\/2$/)
  expect(wrong).toEqual([])
})

test('one that is refused says why, and nothing that was typed is lost', async ({ page }) => {
  await enter(page, '#/birth/5')
  await page.route('**/api/creatures', (r) => (r.request().method() === 'POST' ? r.fulfill({ status: 409, json: { ok: false, error: 'There is no room for one more.' } }) : r.continue()))
  await page.getByLabel(/^First message/).fill('Hello.')
  await page.getByRole('button', { name: 'Wake it' }).click()
  await expect(page.locator('#page [role=alert]')).toContainText('There is no room for one more.')
  await expect(page.getByLabel(/^First message/)).toHaveValue('Hello.')
  await expect(page.getByRole('button', { name: 'Wake it' })).toBeEnabled()
})

test('a birth that fails later says so, and can be tried again', async ({ page }) => {
  await enter(page, '#/birth/5')
  await page.route('**/api/creatures', async (r) => {
    if (r.request().method() === 'POST') return r.fulfill({ json: { ok: true, creatureId: 9 } })
    const list = await (await r.fetch()).json()
    return r.fulfill({ json: { ...list, creatures: [...list.creatures, { ...list.creatures[0], id: 9, name: null, alive: false, lifeId: null, state: 'empty', birth: { state: 'failed', error: 'The disk is full.' } }] } })
  })
  await page.getByRole('button', { name: 'Wake it' }).click()
  await title(page, 'It could not be born')
  await expect(page.getByText('The disk is full.')).toBeVisible()
  const dropped: unknown[] = []
  await page.route('**/api/c/9/command', (r) => { dropped.push(r.request().postDataJSON()); return r.fulfill({ json: { ok: true } }) })
  await page.getByRole('button', { name: 'Try again' }).click()
  await title(page, 'Anything to tell it first?')
  await expect.poll(() => dropped.length, { message: 'the one that failed does not stay in the list' }).toBe(1)
  // every page of one that stayed says so, and it can be taken off the list
  for (const at of ['#/c/9', '#/c/9/settings', '#/c/9/story']) {
    await page.evaluate((h) => { location.hash = h }, at)
    await expect(page.getByText('The disk is full. Nothing lived yet, so nothing is lost.')).toHaveCount(1)
    // the page that is left stays for a moment as a copy
    await expect(page.getByRole('heading', { level: 1, name: 'Agent 9 could not be born' }).last()).toBeFocused()
    await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1)
  }
  await page.getByRole('button', { name: 'Take it off the list' }).click()
  await title(page, 'Agents'); expect(dropped.at(-1)).toEqual({ do: 'birth-drop' })
})

test('a model that costs money and one that does not have their own limits', async ({ page }) => {
  const m = (o: object) => ({ provider: 'local', modelId: 'x', test: { at: 1, answered: true, tools: true }, money: null, usedBy: [], ...o })
  await page.route('**/api/models', (r) => r.fulfill({ json: { models: [m({ id: 'claude', name: 'Claude', test: null }), m({ id: 'a1', name: 'Paid one', money: { day: 2, week: null } }), m({ id: 'b2', name: 'Home server' }), m({ id: 'c3', name: 'Clumsy', test: { at: 1, answered: true, tools: false } })] } }))
  await page.route('**/api/creatures', (r) => (r.request().method() === 'POST' ? r.fulfill({ status: 409, json: { ok: false, error: 'No.' } }) : r.continue()))
  await enter(page, '#/birth/3')
  await expect(page.getByRole('radio', { name: /^Clumsy/ })).toBeDisabled()
  await page.getByRole('radio', { name: /^Paid one/ }).check()
  await page.getByRole('radio', { name: /^At most a part/ }).check()
  await next(page)
  await expect(page.locator('#page [role=alert]')).toContainText('how many dollars')
  await page.getByLabel('Dollars a day').fill('0,5')
  await next(page); await title(page, 'Where does it live, and with whom?'); await next(page)
  const sent = async () => { const r = page.waitForRequest((q) => q.method() === 'POST' && q.url().endsWith('/api/creatures')); await page.getByRole('button', { name: 'Wake it' }).click(); const b = (await r).postDataJSON(); return [b.model, b.limit] }
  expect(await sent()).toEqual(['a1', { kind: 'money', day: 0.5, week: null }])
  await page.evaluate(() => { location.hash = '#/birth/3' })
  await page.getByRole('radio', { name: /^Home server/ }).check()
  await page.getByRole('combobox', { name: /^How long it may be awake/ }).click()
  await page.getByRole('option', { name: '8 hours' }).click()
  await page.evaluate(() => { location.hash = '#/birth/5' }); await title(page, 'Anything to tell it first?')
  expect(await sent()).toEqual(['b2', { kind: 'time', minutesPerDay: 480 }])
})

for (const [width, height, theme] of [[1440, 900, 'light'], [1000, 760, 'dark'], [390, 844, 'light'], [320, 640, 'dark']] as const) {
  test(`fits and can be read at ${width}, ${theme}`, async ({ page }) => {
    const wrong = await enter(page, '#/birth', { width, height, theme })
    for (const n of [1, 2, 3, 4, 5]) {
      await page.evaluate((h) => { location.hash = h }, `#/birth/${n}`)
      await expect(page.getByText(`Step ${n} of 5`)).toBeVisible()
      expect(await sideways(page), String(n)).toBe(false)
      if (width < 960) await expect.poll(() => small(page), String(n)).toEqual([]) // the page may still be sliding in
      expect(await weak(page), String(n)).toEqual([])
      if (width === 1440) await expect.poll(() => page.locator('#page > .body').evaluate((e) => e.scrollHeight - e.clientHeight), String(n)).toBeLessThanOrEqual(0)
    }
    expect(wrong).toEqual([])
  })
}

test('in a house whose welcome was never finished but where somebody lives, a new one is not refused at the end', async ({ page }) => {
  let done = false
  const steps: unknown[] = []
  await page.route('**/api/setup', async (r) => {
    if (r.request().method() === 'POST') { steps.push(r.request().postDataJSON()); done = true; return r.fulfill({ json: { ok: true } }) }
    const response = await r.fetch()
    await r.fulfill(response.ok() ? { response, json: { ...await response.json(), setupDone: done } } : { response })
  })
  await page.route('**/api/creatures', (r) => (r.request().method() !== 'POST' ? r.continue() : done ? r.fulfill({ json: { ok: true, creatureId: 2 } }) : r.fulfill({ status: 409, json: { ok: false, error: 'finish setting up first' } })))
  await page.route('**/api/connections/creatures/2', (r) => r.fulfill({ json: { ok: true } }))
  await enter(page, '#/birth/5')
  await page.getByRole('button', { name: 'Wake it' }).click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(/waking up|here/)
  expect(steps).toEqual([{ step: 'done', data: {} }])
})

test('one that answers mail is told to lack a mailbox, and gets the one you connect', async ({ page }) => {
  const wrong = await enter(page)
  await page.getByRole('radio', { name: /^Answer my mail/ }).check()
  await next(page); await title(page, 'How should it live?')
  await next(page); await title(page, 'What will it think with?')
  await next(page); await title(page, 'Where does it live, and with whom?')
  await expect(page.getByText('You connect your mailbox right after it wakes.')).toBeVisible()
  await next(page)
  await page.getByLabel(/^Its name/).fill('Fern')
  await page.getByRole('button', { name: 'Wake it' }).click()
  await expect(page.getByText('it has no mailbox')).toBeVisible()
  if (process.env.PICS) await page.screenshot({ path: `${process.env.PICS}/mailbox-born.png` })
  await page.getByRole('link', { name: 'Connect your mailbox' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'E-mail' })).toBeVisible()
  const sent: string[] = []
  await page.route('**/api/connections/**', (r) => { sent.push(`${r.request().method()} ${r.request().url().split('/api')[1]}`); return r.fulfill({ json: r.request().url().endsWith('/new/test') || r.request().url().endsWith('/connections/test') ? { ok: true, test: { ok: true, say: 'It works. 3 letters are in it.' } } : { ok: true } }) })
  await page.route('**/api/connections', (r) => (r.request().method() === 'POST' ? r.fulfill({ json: { ok: true, id: 'mail-1' } }) : r.fallback()))
  await page.getByLabel(/address/i).first().fill('ana@example.com')
  await page.getByLabel(/password/i).first().fill('abcdefgh')
  await page.getByRole('button', { name: 'Check and save' }).click()
  await expect(page.getByRole('status').filter({ hasText: 'is connected' })).toContainText('Fern can use it from the next wake.')
  expect(sent).toContain('PUT /connections/mail-1/creatures/2')
  if (process.env.PICS) await page.screenshot({ path: `${process.env.PICS}/mailbox-done.png` })
  await expect(page.getByRole('link', { name: 'Go to Fern' })).toHaveAttribute('href', /#\/c\/2$|#\/c\/2\//)
  expect(wrong).toEqual([])
})

test('one that has not woken yet has no mind to read: its pages say that, and its life knows its last day', async ({ page }) => {
  const wrong = await enter(page)
  for (const name of ['How should it live?', 'What will it think with?', 'Where does it live, and with whom?', 'Anything to tell it first?']) { await next(page); await title(page, name) }
  await page.getByLabel(/^Its name/).fill('Fern')
  await page.getByRole('button', { name: 'Wake it' }).click()
  await expect(page.getByRole('link', { name: 'Go to its page' }).or(page.getByRole('link', { name: 'Go to Fern' }))).toBeVisible()
  for (const at of ['mind', 'memories', 'wake', 'genome']) {
    await page.goto(`${house.base}/#/c/2/${at}`)
    await expect(page.getByText('Fern has not been awake yet')).toHaveCount(1)
    await page.goto(`${house.base}/#/c/2/life`)
    await expect(page.getByRole('heading', { name: 'What happens on day 30' })).toHaveCount(1)
    await expect(page.getByText('Fern has not been awake yet')).toHaveCount(0)
  }
  expect(wrong).toEqual([])
})

test('a home with eight, one of a very long name: its top stays readable, it can’t be mixed before it woke, and the folded chat shows a face', async ({ page }) => {
  const long = 'Donaudampfschifffahrtsgesellschaftskapit', wrong = await enter(page, '#/agents', { width: 1280, height: 800 })
  const made = await page.evaluate(async (long) => {
    const out: unknown[] = []
    for (const name of [long, 'Bo', 'Cy', 'Di', 'Ed', 'Flo', 'Gus']) out.push((await (await fetch('/api/creatures', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ lifespanDays: 30, mode: 'with', runtime: 'container', boards: 'none', name }) })).json()).ok)
    return out
  }, long)
  expect(made).toEqual(Array(7).fill(true))
  await page.goto(`${house.base}/?again#/c/2`)
  const h1 = page.locator('#page h1').filter({ hasText: long })
  await expect(h1).toBeVisible()
  // not one letter under the other
  expect((await h1.boundingBox())!.height).toBeLessThan(180)
  expect(await sideways(page)).toBe(false)
  await expect(page.getByRole('link', { name: `Give ${long} a job` })).toHaveText('Give it a job')
  await expect(page.getByRole('button', { name: /^Talk to / }).first()).toBeVisible()
  await page.goto(`${house.base}/?again#/mix/2`)
  await expect(page.getByText(`${long} has not been awake yet. It can be mixed`)).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Someone new, from Alba' })).toBeVisible()
  expect(wrong).toEqual([])
})
