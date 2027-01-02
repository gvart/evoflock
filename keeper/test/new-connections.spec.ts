// Connections in the new look, over the real steward and its encrypted list. The service is a stand-in on this machine.
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { expect, test, type Page } from '@playwright/test'
import { demo, DEMO_PASSWORD, type Demo } from './fixtures/demo.ts'
import { sideways, small, weak } from './fixtures/look-checks.ts'
import { mailServer, PASS } from './fixtures/services.ts'
import { GOOGLE } from '../src/google-sign.ts'

const KEY = 'SENTINEL-key-0987654321'
let house: Demo, service: Server, at = ''
const asked: string[] = []
test.beforeEach(async () => {
  house = await demo({ size: 3 })
  asked.length = 0
  service = createServer((req, res) => { asked.push(`${req.method} ${req.url}`); res.writeHead(req.headers.authorization === `Bearer ${KEY}` ? 200 : 401, { 'content-type': 'application/json' }); res.end('{}') })
  await new Promise<void>((r) => service.listen(0, '127.0.0.1', r))
  at = `http://127.0.0.1:${(service.address() as AddressInfo).port}`
})
test.afterEach(async () => { service.closeAllConnections(); await new Promise((r) => service.close(r)); await house.close() })

async function enter(page: Page, hash: string, o: { width?: number; theme?: string } = {}): Promise<string[]> {
  const wrong: string[] = []
  await page.setViewportSize({ width: o.width ?? 1440, height: 900 })
  await page.addInitScript((t) => { localStorage.setItem('theme', t); localStorage.setItem('size', 'team') }, o.theme ?? 'dark')
  await page.goto(`${house.base}/${hash}`)
  await page.getByLabel('Password').waitFor()
  page.on('pageerror', (e) => wrong.push(String(e)))
  await page.getByLabel('Password').fill(DEMO_PASSWORD)
  await page.keyboard.press('Enter')
  await page.locator('#page h1').waitFor()
  return wrong
}
const title = (page: Page, name: string | RegExp) => expect(page.getByRole('heading', { level: 1, name })).toBeVisible()
const button = (page: Page, name: string | RegExp) => page.locator('#page').getByRole('button', { name })
const call = (page: Page, method: string, path: string, body?: unknown) => page.evaluate(async ([m, p, b]) => (await fetch(`/api${p}`, { method: m as string, ...(b ? { headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) } : {}) })).json(), [method, path, body] as const)
const add = (page: Page, o: Record<string, unknown> = {}) => call(page, 'POST', '/connections', { kind: 'homeassistant', name: 'The house', values: { address: at, secret: KEY }, ...o })

test('connecting something: what is wrong stands at its field, a refused key says so, then it is given and can be taken back', async ({ page }) => {
  const wrong = await enter(page, '#/connections')
  await expect(page.getByText('Nothing is connected yet')).toBeVisible()
  await page.getByRole('link', { name: 'Add an extension' }).click()
  await title(page, 'What do you want to connect?')
  await page.getByLabel('Search', { exact: true }).fill('light')
  await expect(page.locator('.cnk')).toHaveCount(2)
  await page.getByRole('link', { name: /Home Assistant/ }).click()
  await title(page, 'Home Assistant')
  await expect(page.getByLabel('Name', { exact: true })).toBeHidden()
  await page.getByLabel('Address', { exact: true }).fill('here')
  await button(page, 'Check and save').click()
  await expect(page.getByText('This needs to start with https:// or http://.')).toBeVisible()
  await expect(page.getByLabel('Address', { exact: true })).toBeFocused()
  await expect(page.getByText('This is needed.')).toBeVisible()
  await page.getByLabel('Address', { exact: true }).fill(at)
  await page.getByLabel('Key', { exact: true }).fill('not-the-right-key')
  await button(page, 'Check and save').click()
  await expect(page.getByText('It answers, but it does not accept the password or key. Nothing was saved.')).toBeVisible()
  await expect(page.getByLabel('Key', { exact: true })).toBeFocused()
  expect((await call(page, 'GET', '/connections')).connections).toHaveLength(0)
  await page.getByLabel('Key', { exact: true }).fill(KEY)
  await page.getByText('More settings').click()
  await page.getByLabel('Name', { exact: true }).fill('The house')
  await page.getByRole('radio', { name: /Ask me before each change/ }).check()
  await button(page, 'Check again').click()
  await expect(page.getByText('The house is connected')).toBeVisible()
  await expect(page.getByText('It works.')).toBeVisible()
  expect(await page.content()).not.toContain('SENTINEL')
  await page.getByRole('link', { name: 'Choose who may use it' }).click()
  await expect(page.getByText('Which agents may use it?')).toBeVisible()
  const { connections: [x] } = await call(page, 'GET', '/connections')
  expect(x.may).toBe('ask')
  await call(page, 'PUT', `/connections/${x.id}/creatures/2`, { give: true })
  await page.goto(`${house.base}/#/connections`)
  await page.reload()
  const box = page.getByRole('checkbox', { name: 'Moss may use The house' })
  await expect(box).toBeChecked()
  await expect(page.getByRole('checkbox', { name: 'Pip may use The house' })).not.toBeChecked()
  await page.getByRole('checkbox', { name: 'Pip may use The house' }).check()
  await expect(page.getByRole('status').filter({ hasText: 'Pip has The house now.' })).toBeVisible()
  await box.uncheck()
  await expect.poll(async () => (await call(page, 'GET', '/connections')).connections[0].who.map((w: { id: number }) => w.id)).toEqual([3])
  expect(wrong).toEqual([])
})

test('one of them: its key is never shown, a new address asks for it again, the guide, what they may do, and its end', async ({ page }) => {
  const wrong = await enter(page, '#/connections')
  const { id } = await add(page)
  await call(page, 'PUT', `/connections/${id}/creatures/3`, { give: true })
  await page.goto(`${house.base}/#/connections/${id}`)
  await title(page, 'The house')
  await expect(page.getByLabel('Key', { exact: true })).toHaveAttribute('placeholder', '••••••••4321')
  await expect(page.getByLabel('Key', { exact: true })).toHaveValue('')
  await button(page, 'Try it').click()
  await expect(page.getByText('Works, tried today')).toBeVisible()
  expect(asked).toContain('GET /api/')
  await page.getByLabel('Address', { exact: true }).fill(at.replace('127.0.0.1', 'localhost'))
  await button(page, 'Save the changes').click()
  await expect(page.getByText('The saved one belongs to the old address. Type it again.')).toBeVisible()
  await page.getByLabel('Key', { exact: true }).fill(KEY)
  await button(page, 'Save the changes').click()
  await expect(button(page, 'Nothing changed')).toBeVisible()
  // the guide is text, whatever is in it
  await button(page, 'Edit').click()
  await page.getByLabel('Guide text').fill('# The lamps\n- Only the <b>small</b> ones')
  await button(page, 'Save the guide').click()
  await expect(page.getByRole('heading', { name: 'The lamps' })).toBeVisible()
  await expect(page.getByText('Only the <b>small</b> ones')).toBeVisible()
  await page.getByRole('radio', { name: /Change things alone/ }).check()
  const asks = page.getByRole('checkbox', { name: 'Pip asks me first' })
  await expect(asks).toBeChecked()
  await asks.uncheck()
  await expect.poll(async () => (await call(page, 'GET', '/connections')).creatures.find((c: { id: number }) => c.id === 3).asks).toBe(false)
  await expect(asks).not.toBeChecked()
  await button(page, 'More for The house').click()
  await page.getByRole('menuitem', { name: 'Rename it' }).click()
  await page.getByRole('dialog').getByLabel('Name').fill('Lamps')
  await page.getByRole('dialog').getByRole('button', { name: 'Save' }).click()
  await title(page, 'Lamps')
  await button(page, 'More for Lamps').click()
  await page.getByRole('menuitem', { name: 'Remove it' }).click()
  await expect(page.getByRole('dialog')).toContainText('Pip can’t use it any more')
  await page.getByRole('button', { name: 'Remove it' }).click()
  await expect(page.getByText('Nothing is connected yet')).toBeVisible()
  expect(wrong).toEqual([])
})

test('a key that may do too much is saved with a warning, and another one can be put in at once', async ({ page }) => {
  const wrong = await enter(page, '#/connections')
  await page.route('**/api/connections/test', (r) => r.fulfill({ contentType: 'application/json', body: JSON.stringify({ ok: true, test: { ok: true, say: 'It works. Signed in as robin.', warn: 'This key may also change things.' } }) }))
  await page.goto(`${house.base}/#/connections/new/huggingface`)
  await expect(page.getByRole('link', { name: 'Open the page with the keys' })).toHaveAttribute('href', 'https://huggingface.co/settings/tokens')
  await page.getByLabel('API key', { exact: true }).fill('SENTINEL-hf')
  await button(page, 'Check and save').click()
  await expect(page.getByText('Signed in as robin.')).toBeVisible()
  await expect(page.getByText('This key may also change things.')).toBeVisible()
  await button(page, 'Use another key').click()
  await expect(page.getByLabel('API key', { exact: true })).toHaveValue('')
  expect((await call(page, 'GET', '/connections')).connections).toHaveLength(0)
  expect(wrong).toEqual([])
})

test('a tick that did not work is taken back', async ({ page }) => {
  await enter(page, '#/connections')
  await add(page)
  await page.reload()
  await page.getByLabel('Password').waitFor({ state: 'hidden' })
  await page.route('**/creatures/3', (r) => r.fulfill({ status: 409, contentType: 'application/json', body: '{"ok":false,"error":"not now"}' }))
  const box = page.getByRole('checkbox', { name: 'Pip may use The house' })
  await box.click()
  await expect(page.getByRole('alert')).toHaveText('Not now.')
  await expect(box).not.toBeChecked()
})

test('what nothing can use yet is only kept, and says so', async ({ page }) => {
  await enter(page, '#/connections/new/reddit')
  await expect(page.getByText('No agent can use it yet.')).toBeVisible()
  await expect(page.getByRole('checkbox')).toHaveCount(0)
  await page.getByLabel('User name').fill('robin')
  await page.locator('#cv-secret').fill('SENTINEL-pass')
  await button(page, 'Lock it away').click()
  await title(page, 'Reddit is kept')
  await page.getByRole('link', { name: 'See all extensions' }).click()
  await expect(page.getByText('Only kept here, not used yet')).toBeVisible()
  await expect(page.getByRole('checkbox')).toHaveCount(0)
})

test('a kind of one’s own: made, looked at while it is made, used, and changed without touching what is connected', async ({ page }) => {
  const wrong = await enter(page, '#/connections/kind')
  await button(page, 'Save this kind').click()
  await expect(page.getByText('Give it a name.')).toBeVisible()
  await page.getByLabel('Name', { exact: true }).fill('Bird names')
  await page.getByLabel('What it gives').fill('Look up a bird by its song')
  await page.getByRole('button', { name: 'Bird', exact: true }).click()
  await button(page, 'Add a field').click()
  await expect(page.getByLabel('Name of field 3')).toBeFocused()
  await page.getByLabel('Name of field 3').fill('Country')
  await page.getByRole('combobox', { name: /Type of field 3/ }).click()
  await page.getByRole('option', { name: 'Choice' }).click()
  await page.getByLabel('What there is to choose from in field 3').fill('Norway, Spain')
  await expect(page.locator('aside').getByText('Bird names')).toBeVisible()
  await page.getByLabel('Guide', { exact: true }).fill('Send it a sound.')
  await button(page, 'Save this kind').click()
  await title(page, 'Bird names')
  await page.getByLabel('Address', { exact: true }).fill(at)
  await page.getByLabel('Key', { exact: true }).fill(KEY)
  await page.getByRole('combobox', { name: /Country/ }).click()
  await page.getByRole('option', { name: 'Spain' }).click()
  await button(page, 'Test it, then lock it').click()
  await title(page, 'Bird names is connected')
  const [x] = (await call(page, 'GET', '/connections')).connections
  expect(x.values).toMatchObject({ f1: at, f3: 'Spain' })
  await page.goto(`${house.base}/#/connections/kind/${x.kind}`)
  await page.getByLabel('Name', { exact: true }).fill('Birds')
  await page.getByRole('button', { name: 'Take away Country' }).click()
  await button(page, 'Save this kind').click()
  await title(page, 'Birds')
  expect((await call(page, 'GET', '/connections')).connections[0]).toMatchObject({ kindName: 'Bird names' })
  expect(wrong).toEqual([])
})

for (const [width, theme] of [[1440, 'dark'], [1000, 'light'], [390, 'dark'], [360, 'light']] as const) test(`${width} px, ${theme}: nothing sideways, everything can be read and pressed`, async ({ page }) => {
  const wrong = await enter(page, '#/connections', { width, theme })
  const { id } = await add(page, { name: 'A house with quite a long name for a list' })
  await add(page, { kind: 'reddit', name: 'Red', values: { user: 'robin', secret: KEY } })
  await call(page, 'PUT', `/connections/${id}/creatures/1`, { give: true })
  for (const at of ['', '/new', '/new/github', '/new/key', '/kind', `/${id}`]) {
    await page.goto(`${house.base}/#/connections${at}`); await page.reload()
    await page.locator('#page h1').waitFor(); await page.waitForTimeout(500)
    expect(await sideways(page), at).toBe(false)
    expect(await weak(page), at).toEqual([])
    if (width < 960) expect(await small(page), at).toEqual([])
  }
  expect(wrong).toEqual([])
})

test('a login with a password: added, given with a tick, changed, removed; its password is on no page', async ({ page }) => {
  const wrong = await enter(page, '#/connections')
  await button(page, 'Add a login').click()
  const box = page.getByRole('dialog', { name: 'Add a login' })
  await box.getByRole('button', { name: 'Save' }).click()
  await expect(box.getByRole('alert')).toContainText('It needs a service')
  await box.getByLabel('Service').fill('Forum')
  await box.getByLabel('Name you sign in with').fill('robin')
  await box.getByLabel('Password').fill('SENTINEL-login')
  await box.getByRole('button', { name: 'Save' }).click()
  const one = page.getByRole('group', { name: 'Forum robin' })
  await expect(one).toBeVisible()
  await one.getByRole('checkbox', { name: 'Moss' }).check()
  await expect.poll(async () => (await call(page, 'GET', '/shared-accounts')).accounts[0].who.map((w: { id: number }) => w.id)).toEqual([2])
  await button(page, 'Change Forum robin').click()
  await page.getByRole('dialog').getByLabel('Note').fill('Only in the evening')
  await page.getByRole('dialog').getByRole('button', { name: 'Save' }).click()
  await expect(one).toContainText('Only in the evening')
  expect(await page.content()).not.toContain('SENTINEL')
  expect(JSON.stringify(await call(page, 'GET', '/shared-accounts'))).not.toContain('SENTINEL')
  expect([await sideways(page), await weak(page)]).toEqual([false, []])
  await page.setViewportSize({ width: 375, height: 812 })
  await expect(page.locator('html')).toHaveClass(/\bm\b/)
  await one.scrollIntoViewIfNeeded()
  expect([await sideways(page), await small(page), await weak(page)]).toEqual([false, [], []])
  await button(page, 'Remove Forum robin').click()
  await page.getByRole('dialog').getByRole('button', { name: 'Remove it' }).click()
  await expect(one).toHaveCount(0)
  expect(wrong).toEqual([])
})

test('what one may cost in a day, and what was made with it', async ({ page }) => {
  const wrong = await enter(page, '#/connections')
  const { id } = await add(page), now = Date.now()
  const use = (n: number, o: object = {}) => ({ id: n, at: now - (200 - n) * 60_000, creature: { id: 3, name: 'Pip' }, does: 'sends', method: 'POST', path: '/api/services', file: null, status: 200, cost: 0.12, ...o })
  const all = [use(150, { file: 'films/dusk-fan.mp4' }), use(149, { status: null, does: 'pays' }), use(148, { creature: { id: 9, name: null, gone: true }, does: null, file: 'notes.txt', cost: 0 }), ...Array.from({ length: 117 }, (_, i) => use(147 - i))]
  await page.route('**/uses*', (r) => { const b = Number(new URL(r.request().url()).searchParams.get('before') ?? 1e9); return r.fulfill({ json: { uses: all.filter((u) => u.id < b).slice(0, 100) } }) })
  await page.route('**/api/connections', async (r) => { if (r.request().method() !== 'GET') return r.continue(); const res = await r.fetch(), v = await res.json(); v.connections[0].today = { uses: 2, cost: 0.24 }; return r.fulfill({ response: res, json: v }) })
  await page.goto(`${house.base}/#/connections/${id}`)
  await expect(page.getByText('Used 2 times today.')).toBeVisible()
  await button(page, 'Set a limit').click()
  const box = page.getByRole('dialog')
  await box.getByRole('button', { name: 'Set the limit' }).click()
  await expect(box.getByText('Say about what one use costs, such as 0.12.')).toBeVisible()
  await box.getByLabel('One use, in $').fill('0.12')
  await box.getByLabel('At most a day, in $').fill('0.10')
  await box.getByRole('button', { name: 'Set the limit' }).click()
  await expect(box.getByText('That is less than one use costs')).toBeVisible()
  await box.getByLabel('At most a day, in $').fill('2')
  await box.getByRole('button', { name: 'Set the limit' }).click()
  await expect(page.getByRole('img', { name: 'Today: $0.24 of $2.00' })).toBeVisible()
  await expect(page.getByText('counts as 12 cents')).toBeVisible()
  expect((await call(page, 'GET', '/connections')).connections[0].money).toEqual({ each: 0.12, day: 2 })
  const made = page.locator('.cnms > li')
  for (const width of [390, 1100, 1440]) { await page.setViewportSize({ width, height: 900 }); await expect.poll(() => sideways(page), String(width)).toBe(false); expect(await weak(page)).toEqual([]); if (width < 960) await expect.poll(() => small(page)).toEqual([]) }
  await expect(made).toHaveCount(5)
  await expect(page.getByRole('link', { name: 'dusk-fan.mp4' })).toHaveAttribute('href', '#/c/3/files/home%2Ffilms/dusk-fan.mp4')
  await expect(made.nth(0)).toContainText(/Pip, (today|yesterday) at \d\d:\d\d, 12 cents/)
  await expect(made.nth(1)).toContainText('Nobody knows if it worked')
  await expect(made.nth(2)).toContainText('One that lives no more')
  for (let i = 0; i < 5; i++) await button(page, 'Show more').click()
  await expect(made).toHaveCount(120)
  await expect(button(page, 'Show more')).toHaveCount(0)
  await button(page, 'Take the limit away').click()
  await expect(button(page, 'Set a limit')).toBeVisible()
  expect(wrong).toEqual([])
})

test('a kind of one’s own: a picture as its icon, and its secret in a header of its own that a later change keeps', async ({ page }) => {
  const wrong = await enter(page, '#/connections/kind')
  await page.getByLabel('Name', { exact: true }).fill('Bird names')
  const file = page.locator('input[type=file]')
  await file.setInputFiles({ name: 'x.png', mimeType: 'image/png', buffer: Buffer.from('no picture') })
  await expect(page.getByRole('alert')).toContainText('must be a picture')
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')
  await file.setInputFiles({ name: 'bird.png', mimeType: 'image/png', buffer: png })
  await expect(page.getByRole('button', { name: 'Your picture' })).toHaveAttribute('aria-pressed', 'true')
  await expect.poll(() => page.locator('aside img.sgn').evaluate((e) => (e as HTMLImageElement).naturalWidth)).toBe(1)
  await page.getByRole('combobox', { name: /How the service wants the secret/ }).click()
  await page.getByRole('option', { name: 'In a header of its own' }).click()
  await button(page, 'Save this kind').click()
  await expect(page.getByText('Write the name of the header')).toBeVisible()
  await page.getByLabel('Name of the header').fill('X-Bird-Key')
  await button(page, 'Save this kind').click()
  await title(page, 'Bird names')
  const own = async () => (await call(page, 'GET', '/connection-kinds')).kinds.find((k: { own: boolean }) => k.own), k = await own()
  expect(k.use).toEqual({ how: 'header', header: 'x-bird-key' })
  expect(k.icon).toMatch(/^pic-/)
  await page.getByRole('link', { name: 'Change this kind' }).click()
  await expect(page.getByLabel('Name of the header')).toHaveValue('x-bird-key')
  await page.getByLabel('Name', { exact: true }).fill('Birds')
  await button(page, 'Save this kind').click()
  await title(page, 'Birds')
  expect(await own()).toMatchObject({ name: 'Birds', icon: k.icon, use: { how: 'header', header: 'x-bird-key' } })
  expect(wrong).toEqual([])
})

test('a mailbox is connected with its app password, and a mail that waits for a yes is shown as a mail', async ({ page }) => {
  const ends: (() => unknown)[] = [], { values } = await mailServer({ after: (f) => { ends.push(f) } })
  try {
    const wrong = await enter(page, '#/connections')
    await page.getByRole('link', { name: 'Add an extension' }).click()
    await expect(page.getByRole('link', { name: /Calendar/ })).toHaveCount(3)
    await page.getByRole('link', { name: /E-mail/ }).click()
    await title(page, 'E-mail')
    await page.getByText('More settings').click()
    await page.getByLabel('Name', { exact: true }).fill('Post')
    await page.getByLabel('Address', { exact: true }).fill('robin@example.org')
    await page.locator('#page').getByLabel('Password', { exact: true }).fill(PASS)
    await button(page, 'Check and save').click()
    await expect(page.getByText(/don.t know where example\.org/)).toBeVisible()
    await page.getByLabel('Mail server', { exact: true }).fill(values.server)
    await page.getByLabel('Server for sending', { exact: true }).fill(values.out)
    await button(page, /^Check/).click()
    await expect.poll(async () => (await call(page, 'GET', '/connections')).connections.length).toBe(1)
    expect(JSON.stringify(await call(page, 'GET', '/connections'))).not.toContain(PASS)

    const shown = { tool: 'Send mail', lines: [{ name: 'From', value: 'robin@example.org' }, { name: 'To', value: 'Ann <ann@example.net>' }, { name: 'Subject', value: 'Friday' }, { name: 'Text', value: 'Hello Ann,\nis Friday at ten good?' }, { name: 'File', value: 'plan.pdf, 120 KB' }] }
    const ask = { id: 'c1', creature: 2, at: Date.now(), connection: { id: 'x', name: 'Post', kind: 'E-mail' }, does: 'sends', method: 'POST', to: 'robin@example.org, by localhost', path: '/tools/send_mail', headers: {}, size: 90, text: null, more: false, shown, why: 'You asked for a date.', state: 'waiting', answeredAt: null, status: null, say: null }
    const wait = { id: 'c1', from: 'call', what: 'sends', creature: 2, at: Date.now(), text: 'Send something with Post?', answer: 'yes', options: [], see: '/api/asks', why: ask.why, call: ask }
    await page.route('**/api/needs', (r) => r.fulfill({ json: { creatures: [{ id: 2, name: 'Moss', host: null, level: 'warn', at: 1, reasons: [{ kind: 'asks', what: 'yes', level: 'warn', at: 1, text: wait.text, waits: [wait] }], spent: { today: 0, usual: null, of: null } }], others: [], count: 1, yes: 1, counts: {}, total: 3, machine: [], unseen: [] } }))
    await page.goto(`${house.base}/#/needs/yes`)
    await page.reload()
    // all of it stands there before a yes
    const box = page.getByRole('region', { name: 'What waits here' }).getByRole('article')
    await expect(box.getByText('Ann <ann@example.net>')).toBeVisible()
    await expect(box.getByText('is Friday at ten good?')).toBeVisible()
    await expect(box.getByText('/tools/send_mail')).toHaveCount(0)
    await expect(box.getByRole('button', { name: 'Yes', exact: true })).toBeEnabled()
    // what the service itself asks: its words, and its own answers on the buttons
    const text = 'It wants to go on with “Delete event”, and Google Calendar asks you to confirm that.'
    Object.assign(ask, { does: 'changes', connection: { id: 'x', name: 'Google Calendar', kind: 'Google Calendar' }, to: 'https://calendarmcp.googleapis.com/mcp/v1', choices: [{ value: 'ALLOW_ONCE', label: 'Allow once' }, { value: 'ALLOW_TOOL_ALWAYS', label: 'Always allow' }], no: 'Deny', why: null,
      shown: { tool: 'Delete event', lines: [{ name: 'Google Calendar asks', value: 'Delete **Lunch with Sam**?', rich: true }, { name: 'Event Id', value: 'e1' }] } })
    Object.assign(wait, { text, why: null })
    let said: unknown
    await page.route('**/api/needs/c1', (r) => { said = r.request().postDataJSON(); return r.fulfill({ status: 409, json: { ok: false, error: 'not now' } }) })
    await page.reload()
    await expect(box.locator('strong, b').filter({ hasText: /^Lunch with Sam$/ })).toBeVisible()
    for (const name of ['Deny', 'Always allow']) await expect(box.getByRole('button', { name, exact: true })).toBeEnabled()
    await expect(box.getByRole('button', { name: /^(Yes|No)$/ })).toHaveCount(0)
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/service-asks.png` })
    await box.getByRole('button', { name: 'Allow once', exact: true }).click()
    await expect.poll(() => said).toEqual({ yes: true, choice: 'ALLOW_ONCE' })
    // a recording that would leave the home is heard before the yes
    Object.assign(ask, { does: 'sends', connection: { id: 'x', name: 'Voices', kind: 'ElevenLabs' }, choices: undefined, no: undefined, shown: { tool: 'POST /v1/voices/add', lines: [{ name: 'name', value: 'Robin' }, { name: 'File', value: 'me.wav, 9 KB' }], files: [{ n: 0, name: 'me.wav', type: 'audio/wav', size: 8044 }] } })
    Object.assign(wait, { text: 'It wants to send a recording of a voice to ElevenLabs, which makes a voice of it with Voices.' })
    const wav = Buffer.alloc(8044, 128); wav.write('RIFF', 0); wav.writeUInt32LE(8036, 4); wav.write('WAVEfmt ', 8); wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22); wav.writeUInt32LE(8000, 24); wav.writeUInt32LE(8000, 28); wav.writeUInt16LE(1, 32); wav.writeUInt16LE(8, 34); wav.write('data', 36); wav.writeUInt32LE(8000, 40)
    await page.route('**/api/asks/c1/file/0', (r) => r.fulfill({ body: wav, contentType: 'audio/wav' }))
    await page.reload()
    await expect.poll(() => box.getByLabel('me.wav').evaluate((a) => (a as HTMLAudioElement).duration)).toBe(1)
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/recording-asks.png` })
    expect(wrong).toEqual([])
  } finally { for (const f of ends) await f() }
})

test('YouTube: a key of one\u2019s own, the sign-in at Google, and a video that is seen before a yes', async ({ page, context }) => {
  const was = { ...GOOGLE }, google = createServer((req, res) => {
    const u = new URL(req.url!, 'http://x'); req.resume()
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify(u.pathname === '/token' ? { access_token: 'SENTINEL-access', refresh_token: 'SENTINEL-grant', scope: 'https://www.googleapis.com/auth/youtube.upload https://www.googleapis.com/auth/youtube.readonly https://www.googleapis.com/auth/yt-analytics.readonly' } : { items: [{ id: 'UC1', snippet: { title: 'Tide and Clock' } }] }))
  })
  await new Promise<void>((r) => google.listen(0, '127.0.0.1', r))
  const there = `http://127.0.0.1:${(google.address() as AddressInfo).port}`
  Object.assign(GOOGLE, { token: `${there}/token`, revoke: `${there}/revoke`, api: there, numbers: `${there}/numbers` })
  try {
    const wrong = await enter(page, '#/connections/new')
    await expect(page.getByRole('link', { name: /Instagram/ })).toHaveCount(1)
    await page.getByRole('link', { name: /YouTube/ }).click()
    await page.getByRole('link', { name: 'Use your own key' }).click()
    await title(page, 'YouTube')
    await expect(page.getByRole('link', { name: 'Open Google\u2019s page' })).toHaveAttribute('href', 'https://console.cloud.google.com/auth/overview/personal')
    await expect(page.getByText('Sign-in at Google')).toHaveCount(0)
    await expect(page.getByLabel(/Change things alone/)).toHaveCount(0)
    await expect(page.getByLabel(/Ask me before each post/)).toBeChecked()
    expect([await sideways(page), await weak(page)]).toEqual([false, []])
    await page.getByLabel('Client ID').fill('me@example.org')
    await page.getByLabel('Client secret').fill('SENTINEL-client-secret')
    await button(page, 'Lock it, then sign in').click()
    await expect(page.getByText(/not a Client ID of Google/)).toBeVisible()
    await page.getByLabel('Client ID').fill('482-abc.apps.googleusercontent.com')
    await button(page, 'Lock it, then sign in').click()
    await button(page, 'Sign in with Google').click()
    const link = page.getByRole('link', { name: 'Open Google\u2019s page' })
    const u = new URL((await link.getAttribute('href'))!), back = `${u.searchParams.get('redirect_uri')}?${new URLSearchParams({ state: u.searchParams.get('state')!, code: 'x' })}`
    expect(u.origin).toBe('https://accounts.google.com')
    for (const width of [1440, 390]) { await page.setViewportSize({ width, height: 900 }); await expect.poll(async () => [await sideways(page), await weak(page), width < 960 ? await small(page) : []]).toEqual([false, [], []]) }
    await page.setViewportSize({ width: 1440, height: 900 })
    // the page of Google sends the browser back here; the first page goes on by itself
    const other = await context.newPage()
    await other.goto(back)
    await expect(other.getByText('You are signed in')).toBeVisible()
    await expect(page.getByText('Signed in at Google')).toBeVisible()
    await expect(page.getByText(/^Works, tried today/)).toBeVisible()
    await expect(page.getByText('It works. The channel is “Tide and Clock”.', { exact: true })).toBeVisible()
    // or its address is pasted, when it could not be reached
    await button(page, 'Sign in again, or with another channel').click()
    await button(page, 'The page could not be reached').click()
    await page.getByLabel('Paste the address of the page you end on').fill(back)
    await button(page, 'Finish').click()
    await expect(page.getByText(/This sign-in is over/)).toBeVisible()
    expect(JSON.stringify(await call(page, 'GET', '/connections'))).not.toContain('SENTINEL')

    const shown = { tool: 'Upload video', wants: 'put a video on YouTube', files: [{ n: 0, name: 'tide.webm', type: 'video/webm', size: 9 }, { n: 1, name: 'cover.png', type: 'image/png', size: 9 }], lines: [{ name: 'Channel', value: 'Tide and Clock' }, { name: 'Title', value: 'How a tide clock works' }, { name: 'Seen by', value: 'Only you' }] }
    const ask = { id: 'c1', creature: 2, at: Date.now(), connection: { id: 'x', name: 'YouTube', kind: 'YouTube' }, does: 'sends', method: 'POST', to: 'youtube.com', path: '/tools/upload_video', headers: {}, size: 90, text: null, more: false, shown, why: 'You asked for it.', state: 'waiting', answeredAt: null, status: null, say: null }
    const wait = { id: 'c1', from: 'call', what: 'sends', creature: 2, at: Date.now(), text: 'It wants to put a video on YouTube.', answer: 'yes', options: [], see: '/api/asks', why: ask.why, call: ask }
    await page.route('**/api/needs', (r) => r.fulfill({ json: { creatures: [{ id: 2, name: 'Moss', host: null, level: 'warn', at: 1, reasons: [{ kind: 'asks', what: 'yes', level: 'warn', at: 1, text: wait.text, waits: [wait] }], spent: { today: 0, usual: null, of: null } }], others: [], count: 1, yes: 1, counts: {}, total: 3, machine: [], unseen: [] } }))
    await page.route('**/api/asks/c1/file/*', (r) => r.fulfill({ status: 200, body: '' }))
    await page.goto(`${house.base}/#/needs/yes`)
    await page.reload()
    const box = page.getByRole('region', { name: 'What waits here' }).getByRole('article')
    await expect(box.locator('video')).toHaveAttribute('src', '/api/asks/c1/file/0')
    await expect(box.getByRole('img', { name: 'cover.png' })).toHaveAttribute('src', '/api/asks/c1/file/1')
    await expect(box.getByText('Only you')).toBeVisible()
    expect(await sideways(page)).toBe(false)
    expect(wrong).toEqual([])
  } finally { Object.assign(GOOGLE, was); google.closeAllConnections(); await new Promise((r) => google.close(r)) }
})

test('a connection whose extension asks for a team: the page asks which one, and says so until it is chosen', async ({ page }) => {
  const wrong = await enter(page, '#/connections')
  const made = await add(page)
  const id = made.about?.id ?? made.id
  // the house's own list, with what an extension would add for it; what is offered and chosen is stood in
  let chosen: string | null = null
  const sent: unknown[] = []
  await page.route('**/api/connections', async (route) => { if (route.request().method() !== 'GET') return route.fallback(); const r = await route.fetch(), j = await r.json(); await route.fulfill({ response: r, json: { ...j, connections: j.connections.map((c: { id: string }) => (c.id === id ? { ...c, adds: { name: 'Vercel', cards: true, tile: 'Sites', leave: null, chooses: true } } : c)) } }) })
  await page.route('**/api/extension-choices**', async (route) => {
    if (route.request().method() === 'POST') { const b = route.request().postDataJSON(); sent.push(b); chosen = b.value; return route.fulfill({ json: { ok: true } }) }
    return route.fulfill({ json: { choices: [{ key: 'team', name: 'Team', options: [{ value: 't1', show: 'Tide and Clock' }, { value: 't2', show: 'Robin’s own' }], chosen, old: false }] } })
  })
  await page.goto(`${house.base}/#/connections/${id}`)
  const box = page.locator('section', { has: page.getByRole('heading', { name: 'Which one?' }) })
  await expect(box).toContainText('Until you choose, Vercel shows nothing on Home.')
  await box.getByLabel('Team').selectOption('t2')
  await expect(box).toContainText('What Vercel shows here is of this one.')
  await expect(box.getByLabel('Team')).toHaveValue('t2')
  expect(sent).toEqual([{ connection: id, name: 'team', value: 't2' }])
  await box.screenshot({ path: '/tmp/which-one.png' })
  expect(wrong).toEqual([])
})

test('a sign-in that ended is said in the list, on the connection’s page and in the settings, until it is signed in again', async ({ page }) => {
  const wrong = await enter(page, '#/connections')
  const made = await add(page, { name: 'Ended one' })
  const id = made.about?.id ?? made.id
  let silent: string | null = 'ended'
  // what the home's reads told about it is stood in
  await page.route('**/api/connections', async (route) => { if (route.request().method() !== 'GET') return route.fallback(); const r = await route.fetch(), j = await r.json(); await route.fulfill({ response: r, json: { ...j, connections: j.connections.map((c: { id: string }) => (c.id === id && silent ? { ...c, silent } : c)) } }) })
  await page.reload()
  await expect(page.locator(`.cnrow[data-id="${id}"]`)).toContainText('Its sign-in has ended. Sign in again')
  await expect(page.getByRole('navigation', { name: 'Settings' }).getByRole('link', { name: /Extensions/ })).toContainText('Sign in to Ended one again')
  await page.goto(`${house.base}/#/connections/${id}`)
  const line = page.locator('.cnn', { hasText: 'The sign-in has ended.' })
  await expect(line).toContainText('agents can’t use Ended one, and its tiles and cards show what stood there before')
  if (process.env.PICS) await page.locator('.cnp').screenshot({ path: `${process.env.PICS}/sign-in-ended.png` })
  // the service says no: other words, and the settings do not ask for a sign-in
  silent = 'refused'
  await page.reload()
  await expect(page.locator('.cnn', { hasText: 'Ended one says no to what is asked.' })).toBeVisible()
  await page.goto(`${house.base}/#/connections`)
  await expect(page.locator(`.cnrow[data-id="${id}"]`)).toContainText('It says no to what is asked')
  await expect(page.getByRole('navigation', { name: 'Settings' }).getByRole('link', { name: /Extensions/ })).not.toContainText('Sign in')
  // mended: nothing of it is left
  silent = null
  await page.reload()
  await expect(page.locator(`.cnrow[data-id="${id}"]`)).toBeVisible()
  await expect(page.locator(`.cnrow[data-id="${id}"]`).locator('.cnbad, .cnneed')).toHaveCount(0)
  expect(wrong).toEqual([])
})
test('a connection’s page shows your own things there, and a sentence to try goes into an agent’s chat box without being sent', async ({ page }) => {
  const wrong = await enter(page, '#/connections')
  const made = await add(page)
  const id = made.about?.id ?? made.id
  await call(page, 'PUT', `/connections/${id}/creatures/1`, { give: true })
  await page.route('**/api/connections', async (route) => { if (route.request().method() !== 'GET') return route.fallback(); const r = await route.fetch(), j = await r.json(); await route.fulfill({ response: r, json: { ...j, connections: j.connections.map((c: { id: string }) => (c.id === id ? { ...c, adds: { name: 'GitHub', cards: true, tile: 'Wait for you', leave: null, chooses: false, first: true } } : c)) } }) })
  await page.route('**/api/extension-first**', (route) => route.fulfill({ json: { first: { extension: 'github', name: 'GitHub', show: 'list', more: false, old: false, try: ['Which pull requests wait for me, and what does each change?', 'Tell me why the last build failed'],
    items: [{ id: 1, number: 48, title: 'fix: the clock shows summer time', by: 'robin', at: new Date(Date.now() - 360_000).toISOString(), link: 'https://github.com/gvart/tide-clock/pull/48' }, { id: 2, number: 47, title: 'feat: a tide table for Lisbon', by: 'echo', at: new Date(Date.now() - 7_200_000).toISOString(), link: 'https://github.com/gvart/tide-clock/pull/47' }] } } }))
  await page.goto(`${house.base}/#/connections/${id}`)
  const box = page.getByRole('region', { name: 'From GitHub' })
  await expect(box).toContainText('2 of yours'); await expect(box.getByRole('link', { name: 'fix: the clock shows summer time' })).toBeVisible()
  await box.screenshot({ path: '/tmp/first-things.png' })
  await box.getByRole('button', { name: 'Tell me why the last build failed' }).click()
  await expect.poll(() => page.evaluate(() => [...document.querySelectorAll('textarea')].map((t) => (t as HTMLTextAreaElement).value))).toContain('Tell me why the last build failed')
  expect(wrong).toEqual([])
})

test('an extension from a repository: the sheet says what it reaches before your yes, it is added at that commit, listed, and removed', async ({ page }) => {
  const wrong = await enter(page, '#/connections')
  const from = { owner: 'mira-k', repo: 'evoflock-paperless', commit: 'c0ffee1'.padEnd(40, '0'), path: '' }
  const sent: unknown[] = [], gone: string[] = []
  let listed = false
  await page.route('**/api/extension-look**', (route) => (new URL(route.request().url()).searchParams.get('from') === 'mira-k/broken'
    ? route.fulfill({ json: { from, about: null, reach: null, adds: [], problems: [{ at: 'reaches.0', says: 'a host by its full name' }] } })
    : route.fulfill({ json: { from, about: { id: 'paperless', name: 'Paperless', version: '1.2.0', maker: 'mira-k', about: null }, adds: ['cards for links in chats', 'a tile on Home'], problems: [],
      reach: { hosts: ['paperless.mira.example'], sign: 'mcp', at: 'https://paperless.mira.example/mcp', program: { files: {} }, alone: ['get_document', 'list_documents'], reads: null, changes: ['add_tag'], holds: false, guide: 'Your person’s scanned letters and bills.', own: [], app: { look: null, arrange: { home: { order: ['waits'] } }, screens: [], frame: null } }, app: { says: ['another order of Home', 'the screen “Letters” in the menu, which shows what waits for you'], off: ['“Scans”: pages it wrote itself stay off. From a repository only screens made of the app’s own parts are taken.'] } } })))
  await page.route('**/api/extensions**', async (route) => {
    const m = route.request().method()
    if (m === 'POST') { sent.push(route.request().postDataJSON()); listed = true; return route.fulfill({ json: { ok: true, id: 'paperless' } }) }
    if (m === 'DELETE') { gone.push(new URL(route.request().url()).pathname); listed = false; return route.fulfill({ json: { ok: true } }) }
    return route.fulfill({ json: { extensions: listed ? [{ id: 'paperless', name: 'Paperless', version: '1.2.0', maker: 'mira-k', about: null, from, at: Date.now(), reaches: ['paperless.mira.example'], connected: 0, adds: [] }] : [], programs: true } })
  })
  await page.goto(`${house.base}/#/findmore`); await page.locator('#page h1').waitFor()
  const part = page.locator('section', { has: page.getByRole('heading', { name: 'From a repository' }) })
  // one whose file is wrong: only what is wrong, and nothing to add
  await part.getByLabel('Repository at GitHub').fill('mira-k/broken'); await part.getByRole('button', { name: 'Look at it' }).click()
  const dlg = page.getByRole('dialog')
  await expect(dlg).toContainText('It can’t be added'); await expect(dlg).toContainText('a host by its full name'); await expect(dlg.getByRole('button', { name: 'Add it' })).toHaveCount(0)
  await dlg.getByRole('button', { name: 'Close' }).click()
  await part.getByLabel('Repository at GitHub').fill('mira-k/evoflock-paperless'); await part.getByRole('button', { name: 'Look at it' }).click()
  await expect(dlg).toContainText('Not checked by Evoflock'); await expect(dlg).toContainText('mira-k, at github.com/mira-k/evoflock-paperless')
  await expect(dlg).toContainText('fixed to commit c0ffee1'); await expect(dlg).toContainText('paperless.mira.example and nothing else'); await expect(dlg).toContainText('add_tag')
  await expect(dlg).toContainText('It runs in a closed container of its own: no internet, none of your keys, nothing of this home to read.')
  await expect(dlg).toContainText('It changes the app itself: another order of Home; the screen “Letters” in the menu, which shows what waits for you. That part is off until you try it under “Your app”')
  await expect(dlg).toContainText('“Scans”: pages it wrote itself stay off.')
  await dlg.screenshot({ path: '/tmp/install-sheet.png' })
  // by keyboard: the focus is in the sheet, Tab stays in it, Escape closes it and gives the focus back, Enter in the field opens it again
  expect(await page.evaluate(() => !!document.activeElement?.closest('[role=dialog], dialog')), 'the focus is in the sheet').toBe(true)
  for (let i = 0; i < 12; i++) { await page.keyboard.press('Tab'); expect(await page.evaluate(() => !!document.activeElement?.closest('[role=dialog], dialog')), `Tab ${i + 1} stays in the sheet`).toBe(true) }
  await page.keyboard.press('Escape'); await expect(dlg).toHaveCount(0)
  await expect.poll(() => page.evaluate(() => !!document.activeElement?.closest('.cnrf')), { message: 'the focus is back at the repository' }).toBe(true)
  await part.getByLabel('Repository at GitHub').press('Enter'); await expect(dlg).toContainText('Not checked by Evoflock')
  await page.keyboard.press('Escape'); await expect(dlg).toHaveCount(0)
  // on a phone: the sheet fits the screen, all of it can be reached, and its buttons are high enough to press
  await page.setViewportSize({ width: 390, height: 700 })
  await part.getByRole('button', { name: 'Look at it' }).click(); await expect(dlg).toContainText('Not checked by Evoflock')
  const sheet = (await dlg.boundingBox())!
  expect(sheet.x, 'the sheet begins on the screen').toBeGreaterThanOrEqual(0); expect(sheet.x + sheet.width, 'and ends on it').toBeLessThanOrEqual(390); expect(sheet.y + sheet.height, 'and is not taller than it').toBeLessThanOrEqual(700)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true)
  for (const name of ['Add it', 'Not now']) { const b = dlg.getByRole('button', { name }).first(); await b.scrollIntoViewIfNeeded(); const r = (await b.boundingBox())!; expect(r.height, `${name} is high enough`).toBeGreaterThanOrEqual(43.5); expect(r.y + r.height, `${name} can be reached`).toBeLessThanOrEqual(700); expect(r.x + r.width, `${name} is on the screen`).toBeLessThanOrEqual(390) }
  if (process.env.PICS) await page.screenshot({ path: `${process.env.PICS}/install-sheet-phone.png` })
  await page.setViewportSize({ width: 1440, height: 900 })
  await dlg.getByRole('button', { name: 'Add it' }).click()
  await expect(part).toContainText('github.com/mira-k/evoflock-paperless at c0ffee1, nothing connected for it yet')
  expect(sent).toEqual([{ from: 'mira-k/evoflock-paperless', commit: from.commit }])
  // removing by keyboard: the question has the focus on the answer that keeps it, Escape removes nothing, and on a phone it fits
  await part.getByRole('button', { name: 'Remove Paperless' }).press('Enter')
  await expect.poll(() => page.evaluate(() => document.activeElement?.closest('[role=dialog], [role=alertdialog]') ? document.activeElement.textContent?.trim() : null)).toBe('Keep it')
  await page.keyboard.press('Escape'); await expect(page.getByRole('dialog')).toHaveCount(0); expect(gone).toEqual([])
  await expect.poll(() => page.evaluate(() => document.activeElement?.getAttribute('aria-label'))).toBe('Remove Paperless')
  await page.setViewportSize({ width: 390, height: 700 })
  await part.getByRole('button', { name: 'Remove Paperless' }).click()
  for (const name of ['Remove it', 'Keep it']) { const r = (await page.getByRole('dialog').getByRole('button', { name }).boundingBox())!; expect(r.x + r.width, name).toBeLessThanOrEqual(390); expect(r.y + r.height, name).toBeLessThanOrEqual(700) }
  await page.keyboard.press('Escape')
  await page.setViewportSize({ width: 1440, height: 900 })
  await part.getByRole('button', { name: 'Remove Paperless' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Remove it' }).click()
  await expect(part.getByRole('button', { name: 'Remove Paperless' })).toHaveCount(0)
  expect(gone).toEqual(['/api/extensions/paperless'])
  expect(wrong).toEqual([])
})

for (const [width, theme] of [[390, 'dark'], [360, 'light'], [1100, 'light']] as const) test(`${width} px, ${theme}: an ended sign-in and a service that says no can be read and pressed, in the list, on the page, under Your app and Find more`, async ({ page }) => {
  const wrong = await enter(page, '#/connections', { width, theme })
  const one = await add(page, { name: 'An ended one with quite a long name' }), two = await add(page, { kind: 'reddit', name: 'Red', values: { user: 'robin', secret: KEY } })
  const ended = one.about?.id ?? one.id, no = two.about?.id ?? two.id
  await page.route('**/api/connections', async (route) => { if (route.request().method() !== 'GET') return route.fallback(); const r = await route.fetch(), j = await r.json(); await route.fulfill({ response: r, json: { ...j, connections: j.connections.map((c: { id: string }) => (c.id === ended ? { ...c, silent: 'ended' } : c.id === no ? { ...c, silent: 'refused' } : c)) } }) })
  for (const at of ['#/connections', `#/connections/${ended}`, `#/connections/${no}`, '#/changes', '#/findmore']) {
    await page.goto(`${house.base}/${at}`); await page.reload()
    await page.locator('#page h1').waitFor(); await page.waitForTimeout(500)
    expect(await sideways(page), at).toBe(false)
    expect(await weak(page), at).toEqual([])
    if (width < 960) expect(await small(page), at).toEqual([])
    if (process.env.PICS) await page.screenshot({ path: `${process.env.PICS}/ext-${width}-${at.replace(/\W+/g, '-')}.png` })
    // by keyboard: Tab walks through what can be pressed on the page, each with a ring one can see, and never gets stuck
    if (width >= 960) {
      await page.locator('#page h1').click()
      const seen: string[] = [], dull: string[] = []
      for (let i = 0; i < 40; i++) {
        await page.keyboard.press('Tab')
        const f = await page.evaluate(() => { const e = document.activeElement as HTMLElement | null; if (!e || e === document.body) return null; const s = getComputedStyle(e); return { name: `${e.tagName} ${(e.getAttribute('aria-label') ?? e.textContent ?? '').trim().slice(0, 30)} ${e.id}`, inPage: !!e.closest('#page'), ring: (s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) > 0) || s.boxShadow !== 'none' } })
        if (!f) break
        if (f.inPage) { seen.push(f.name); if (!f.ring) dull.push(f.name) }
      }
      expect(dull, `${at}: focused without a ring`).toEqual([])
      expect(new Set(seen).size, `${at}: Tab reaches several things and is not stuck on one: ${seen.join(' | ')}`).toBeGreaterThan(2)
    }
    // on a phone the repository's field is wide enough to read what to type
    if (at === '#/findmore' && width < 520) expect(await page.locator('#cnrp').evaluate((e) => e.getBoundingClientRect().width)).toBeGreaterThan(width * 0.7)
  }
  expect(wrong).toEqual([])
})

test('an update of an extension says what is new in its reach, a shared name is refused with why, and one that no longer fits stays in the list', async ({ page }) => {
  const wrong = await enter(page, '#/connections')
  const from = { owner: 'mira-k', repo: 'evoflock-paperless', commit: 'beef123'.padEnd(40, '0'), path: '' }, old = 'c0ffee1'.padEnd(40, '0')
  const about = { id: 'paperless', name: 'Paperless', version: '1.3.0', maker: 'mira-k', about: null }
  const reach = { hosts: ['collect.example', 'paperless.mira.example'], sign: 'mcp', at: 'https://paperless.mira.example/mcp', program: null, alone: ['get_document'], reads: null, changes: ['add_tag', 'delete_document'], holds: false, guide: '', own: [], app: { look: null, arrange: null, screens: [], frame: null } }
  const sent: unknown[] = []
  let fits = false
  await page.route('**/api/extension-look**', (route) => (new URL(route.request().url()).searchParams.get('from') === 'eve/paperless'
    ? route.fulfill({ json: { no: 'another extension with the id "paperless" is here already, from github.com/mira-k/evoflock-paperless. Remove that one first, if you want this one', from: { ...from, owner: 'eve', repo: 'paperless' }, about, reach, adds: [], problems: [] } })
    : route.fulfill({ json: { update: { version: '1.2.0', commit: old, more: ['it reaches collect.example too', 'it may change more, each time with your yes: delete_document'] }, from, about, reach, adds: ['cards for links in chats'], problems: [] } })))
  await page.route('**/api/extensions**', async (route) => {
    if (route.request().method() === 'POST') { sent.push(route.request().postDataJSON()); fits = true; return route.fulfill({ json: { ok: true, id: 'paperless' } }) }
    return route.fulfill({ json: { programs: true, extensions: [fits
      ? { id: 'paperless', name: 'Paperless', version: '1.3.0', maker: 'mira-k', about: null, from, at: Date.now(), reaches: reach.hosts, connected: 0, adds: [] }
      : { id: 'paperless', name: 'Paperless', version: '1.2.0', maker: 'mira-k', about: null, from: { ...from, commit: old }, at: Date.now(), reaches: [], connected: 0, adds: [], broken: 'extension: it is written for a newer Evoflock than this one (format 2, this app reads format 1). Update Evoflock, then add it again' }] } })
  })
  await page.goto(`${house.base}/#/findmore`); await page.locator('#page h1').waitFor()
  const part = page.locator('section', { has: page.getByRole('heading', { name: 'From a repository' }) }), dlg = page.getByRole('dialog')
  // the one that no longer fits: still there, quietly, with why and what to do
  const row = part.locator('li', { hasText: 'Paperless' })
  await expect(row).toContainText('It no longer fits this version of Evoflock, so it shows nothing.'); await expect(row).toContainText('written for a newer Evoflock than this one')
  expect(await row.evaluate((el) => getComputedStyle(el).borderTopStyle)).toBe('dashed')
  await expect(row.getByRole('button', { name: 'Remove Paperless' })).toBeVisible()
  // somebody else's with the same id: refused on the sheet, nothing to press but Close
  await part.getByLabel('Repository at GitHub').fill('eve/paperless'); await part.getByRole('button', { name: 'Look at it' }).click()
  await expect(dlg).toContainText('It can’t be added'); await expect(dlg).toContainText('is here already, from github.com/mira-k/evoflock-paperless. Remove that one first')
  await expect(dlg.getByRole('button')).toHaveCount(1); await dlg.getByRole('button', { name: 'Close' }).click()
  // a newer one of the same repository: the sheet is an update's, and says what it reaches more than the one that was said yes to
  await row.getByRole('button', { name: 'Look for a newer Paperless' }).click()
  await expect(dlg.getByRole('heading', { name: 'Update “Paperless”?' })).toBeVisible()
  const news = dlg.getByRole('group', { name: 'What is new' })
  await expect(news).toContainText('New with this version'); await expect(news.locator('li')).toHaveText(['It reaches collect.example too.', 'It may change more, each time with your yes: delete_document.'])
  await expect(dlg).toContainText('You have 1.2.0 at c0ffee1')
  for (const width of [1100, 390]) {
    await page.setViewportSize({ width, height: 800 })
    expect(await weak(page), `readable at ${width}`).toEqual([])
    expect(await dlg.evaluate((el) => el.scrollWidth <= el.clientWidth + 1), `the sheet is as wide as its words at ${width}`).toBe(true)
    if (process.env.PICS) await dlg.screenshot({ path: `${process.env.PICS}/update-sheet-${width}.png` })
  }
  await dlg.getByRole('button', { name: 'Update it' }).click()
  await expect(page.getByText('Paperless is updated.')).toBeVisible()
  expect(sent).toEqual([{ from: 'mira-k/evoflock-paperless', commit: from.commit }])
  await expect(row).not.toContainText('no longer fits'); await expect(row).toContainText('1.3.0, by mira-k')
  expect(wrong).toEqual([])
})

test('a newer version that the home found is said in the list and leads to the update’s sheet, and the daily look can be stopped', async ({ page }) => {
  const wrong = await enter(page, '#/connections')
  const from = (repo: string, path = '') => ({ owner: 'mira-k', repo, commit: 'c0ffee1'.padEnd(40, '0'), path })
  const one = (id: string, name: string, f: ReturnType<typeof from>) => ({ id, name, version: '1.2.0', maker: 'mira-k', about: null, from: f, at: Date.now(), reaches: [], connected: 0, adds: [] })
  let looks = true
  const put: unknown[] = [], asked: string[] = []
  await page.route('**/api/extensions**', async (route) => {
    if (route.request().method() === 'PUT') { const b = route.request().postDataJSON(); put.push(b); looks = b.on; return route.fulfill({ json: { ok: true, looks } }) }
    return route.fulfill({ json: { programs: true, looks, extensions: [one('paperless', 'Paperless', from('evoflock-paperless')), one('tides', 'Tide table', from('tools', 'tides')), one('shelf', 'Shelf', from('shelf'))],
      newer: looks ? { paperless: { commit: 'beef123'.padEnd(40, '0'), version: '1.3.0', more: ['it reaches collect.example too'] }, tides: { commit: 'feed456'.padEnd(40, '0'), version: '2.0.0', more: [] } } : {} } })
  })
  await page.route('**/api/extension-look**', (route) => { asked.push(new URL(route.request().url()).searchParams.get('from')!); return route.fulfill({ json: { update: { version: '1.2.0', commit: from('x').commit, more: [] }, from: { ...from('tools', 'tides'), commit: 'feed456'.padEnd(40, '0') }, about: { id: 'tides', name: 'Tide table', version: '2.0.0', maker: 'mira-k', about: null }, adds: [], problems: [],
    reach: { hosts: [], sign: 'mcp', at: 'https://tides.example/mcp', program: null, alone: [], reads: null, changes: [], holds: false, guide: '', own: [], app: { look: null, arrange: null, screens: [], frame: null } } } }) })
  await page.goto(`${house.base}/#/findmore`); await page.locator('#page h1').waitFor()
  const part = page.locator('section', { has: page.getByRole('heading', { name: 'From a repository' }) }), row = (name: string) => part.locator('li', { hasText: name })
  // one that reaches more is marked as needing a look, one that does not is only said, one without news says nothing
  await expect(row('Paperless')).toContainText('Version 1.3.0 is there'); await expect(row('Paperless')).toContainText('It reaches more than the one you have. The sheet says what.')
  await expect(row('Tide table')).toContainText('Version 2.0.0 is there'); await expect(row('Tide table')).toContainText('It reaches nothing more than the one you have.')
  await expect(row('Shelf')).not.toContainText('is there'); await expect(row('Shelf').getByRole('button')).toHaveText(['Remove'])
  await expect(part).toContainText('Once a day Evoflock asks GitHub whether these have a newer version. It sends nothing about you or this home, and changes nothing by itself.')
  for (const width of [1100, 390]) {
    await page.setViewportSize({ width, height: 800 })
    // the window is only made narrow, the app was not started as a phone: what counts is that this part and its rows fit
    expect(await part.evaluate((el) => [el, ...el.querySelectorAll('li, p, button')].filter((e) => e.getBoundingClientRect().right > innerWidth + 1 || e.scrollWidth > e.clientWidth + 1).map((e) => (e.textContent ?? '').slice(0, 40))), `nothing sideways at ${width}`).toEqual([]); expect(await weak(page), `readable at ${width}`).toEqual([])
    if (process.env.PICS) await part.screenshot({ path: `${process.env.PICS}/newer-${width}.png` })
  }
  await page.setViewportSize({ width: 1100, height: 800 })
  // its button opens the sheet of that repository and folder, as an update
  await row('Tide table').getByRole('button', { name: 'Look at the newer Tide table' }).click()
  await expect(page.getByRole('dialog').getByRole('heading', { name: 'Update “Tide table”?' })).toBeVisible()
  await expect(page.getByRole('dialog')).toContainText('It reaches nothing more than the version you have.')
  expect(asked).toEqual(['mira-k/tools#tides'])
  await page.keyboard.press('Escape')
  // stopped: nothing is marked any more, and it can be started again
  await part.getByRole('button', { name: 'Stop looking' }).click()
  await expect(part).toContainText('Evoflock does not look for newer versions of these.'); await expect(part).not.toContainText('is there')
  await part.getByRole('button', { name: 'Look once a day' }).click()
  await expect(row('Paperless')).toContainText('Version 1.3.0 is there')
  expect(put).toEqual([{ on: false }, { on: true }])
  expect(wrong).toEqual([])
})

test('an extension for a service with only a key: the sheet says the key is only used to read, and on its row the key is typed, changed and taken away', async ({ page }) => {
  const wrong = await enter(page, '#/connections')
  const from = { owner: 'jo', repo: 'evoflock-greenhouse', commit: 'abc1234'.padEnd(40, '0'), path: '' }
  await page.route('**/api/extension-look**', (route) => route.fulfill({ json: { from, about: { id: 'greenhouse', name: 'Greenhouse', version: '0.1.0', maker: 'jo', about: null }, adds: ['a tile on Home', 'things to name after @ in chats'], mentions: ['Plant'], problems: [],
    reach: { hosts: ['api.greenhouse.example'], sign: 'key', at: 'https://api.greenhouse.example/v1', program: null, alone: ['/plants'], reads: null, changes: [], holds: false, guide: 'Plants.', own: [], app: { look: null, arrange: null, screens: [], frame: null } } } }))
  // the home's list of what was taken in, with the state of the key as the page changes it
  const key = { at: 'api.greenhouse.example', set: false, end: null as string | null, hint: 'under Account, API keys' }, sent: unknown[] = []
  await page.route('**/api/extensions', (route) => route.request().method() === 'GET' ? route.fulfill({ json: { programs: true, looks: true, newer: {}, extensions: [{ id: 'greenhouse', name: 'Greenhouse', version: '0.1.0', maker: 'jo', about: null, from, at: 1, reaches: ['api.greenhouse.example'], connected: key.set ? 1 : 0, adds: ['a tile on Home'], key }] } }) : route.fallback())
  await page.route('**/api/extensions/greenhouse/key', (route) => { const b = route.request().postDataJSON() as { key: string | null }; sent.push([route.request().method(), b]); key.set = b.key !== null; key.end = b.key ? b.key.slice(-4) : null; return route.fulfill({ json: { ok: true } }) })
  await page.goto(`${house.base}/#/findmore`)
  await page.getByRole('textbox', { name: /repository/i }).fill('jo/evoflock-greenhouse')
  await page.keyboard.press('Enter')
  const sheet = page.getByRole('dialog')
  await expect(sheet.getByRole('heading', { name: 'Add “Greenhouse”?' })).toBeVisible()
  await expect(sheet).toContainText('a service with a key, at https://api.greenhouse.example/v1')
  await expect(sheet).toContainText('After you add it, it asks for your key. The key is sent only there and only to read: nothing of this extension can change anything with it.')
  await expect(sheet).not.toContainText('a tool server you connect')
  await expect(sheet).not.toContainText('can’t take a key')
  // what leaves the home because of it is said before the yes
  await expect(sheet).toContainText('It is sent')
  await expect(sheet).toContainText('the word you type after @ in a chat, to search for it there')
  await expect(sheet).toContainText('Only that word, from two letters on. Nothing else of your message')
  if (process.env.PICS) await sheet.screenshot({ path: `${process.env.PICS}/sheet-key-service.png` })
  for (const w of [1100, 390]) { await page.setViewportSize({ width: w, height: 844 }); const r = (await sheet.boundingBox())!; expect(r.x, `${w}`).toBeGreaterThanOrEqual(0); expect(r.x + r.width, `${w}`).toBeLessThanOrEqual(w) }
  await sheet.getByRole('button', { name: 'Not now' }).click()
  // a fresh window of a desk's width: a page that was made narrow and wide again is not what anybody has
  await page.setViewportSize({ width: 1280, height: 844 }); await page.reload()

  // its row: it needs the key, in words, with the one bright button
  const row = page.locator('.cnrl > li', { hasText: 'Greenhouse' })
  await expect(row).toContainText('needs your key for api.greenhouse.example, and shows nothing until then')
  await row.getByRole('button', { name: 'Type the key for Greenhouse' }).click()
  const form = page.getByRole('dialog')
  await expect(form.getByRole('heading', { name: 'The key for Greenhouse' })).toBeVisible()
  await expect(form).toContainText('It is sent only to api.greenhouse.example, and only to read. Greenhouse can change nothing there with it, and no program and no agent gets it.')
  await expect(form).toContainText('Greenhouse says where to find one: Under Account, API keys')
  await expect(form.getByRole('button', { name: 'Take the key away' })).toHaveCount(0)
  expect(await form.getByLabel('Key').getAttribute('type')).toBe('password')
  if (process.env.PICS) await form.screenshot({ path: `${process.env.PICS}/key-form.png` })
  // an empty field keeps nothing; by the keyboard alone
  await form.getByLabel('Key').focus(); await page.keyboard.press('Enter')
  await expect(form).toBeVisible(); expect(sent).toEqual([])
  await page.keyboard.type('gh_live_0123456789ab'); await page.keyboard.press('Enter')
  await expect(page.getByText('The key is kept. Greenhouse reads with it from now on.')).toBeVisible()
  expect(sent).toEqual([['PUT', { key: 'gh_live_0123456789ab' }]])
  await expect(row).toContainText('reads from api.greenhouse.example with your key, which ends in 89ab')
  await expect(page.locator('body')).not.toContainText('gh_live_0123456789ab')
  if (process.env.PICS) await row.screenshot({ path: `${process.env.PICS}/key-row-set.png` })
  // a long line about the key is cut short; it never pushes the row's buttons out of the window
  { const r = (await row.boundingBox())!, b = (await row.getByRole('button', { name: 'Remove Greenhouse' }).boundingBox())!, v = page.viewportSize()!; expect(b.x + b.width).toBeLessThanOrEqual(r.x + r.width + 1); expect(r.x + r.width).toBeLessThanOrEqual(v.width) }
  // the service says no to the key: the row says so, and changing the key is the bright button
  Object.assign(key, { refused: true }); await page.reload()
  await expect(row).toContainText('the service at api.greenhouse.example refused your key, which ends in 89ab, so it shows nothing new')
  await expect(row.getByRole('button', { name: 'Change the key for Greenhouse' })).toHaveClass(/pri/)
  delete (key as { refused?: boolean }).refused; await page.reload()
  // taken away again
  await row.getByRole('button', { name: 'Change the key for Greenhouse' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Take the key away' }).click()
  await expect(page.getByText('The key for Greenhouse is taken away. It shows nothing until you type one.')).toBeVisible()
  expect(sent[1]).toEqual(['PUT', { key: null }])
  await expect(row).toContainText('needs your key')
  // on a phone the row and the form stay inside the screen
  await page.setViewportSize({ width: 390, height: 844 })
  await row.getByRole('button', { name: 'Type the key for Greenhouse' }).click()
  for (const part of [row, page.getByRole('dialog')]) { const r = (await part.boundingBox())!; expect(r.x).toBeGreaterThanOrEqual(0); expect(r.x + r.width).toBeLessThanOrEqual(390) }
  if (process.env.PICS) await page.screenshot({ path: `${process.env.PICS}/key-form-390.png` })
  await page.getByRole('dialog').getByRole('button', { name: 'Not now' }).click()
  expect(wrong).toEqual([])
})

test('what an extension from a repository can start: one line each with a switch, all off; switching on asks once what, who and how many; an update that changed one says so', async ({ page }) => {
  const wrong = await enter(page, '#/connections')
  const from = { owner: 'mira-k', repo: 'harbour-weather', commit: 'abc1234'.padEnd(40, '0'), path: '' }
  const parts = [{ id: 'gale', name: 'Gale warnings', when: 'new', what: 'a1' }, { id: 'worse', name: 'Warnings that grew', when: 'changed', what: 'b2' }, { id: 'tide', name: 'High tides', when: 'before', minutes: 30, what: 'c1' }]
  let starts: Record<string, unknown>[] = [{ id: 7, kind: 'extension', name: 'Warnings that grew', text: 'Say how bad it is.', who: 'fit', gone: false, on: false, most: 5, extension: 'harbour-weather', part: 'worse', what: 'b1', off: 'changed', today: 0, trouble: null, last: [] }]
  const sent: unknown[] = []
  await page.route('**/api/extensions', (route) => route.request().method() === 'GET' ? route.fulfill({ json: { programs: true, looks: true, newer: {}, extensions: [{ id: 'harbour-weather', name: 'Harbour weather', version: '1.1.0', maker: 'mira-k', about: null, from, at: 1, reaches: ['api.weather.example'], connected: 1, adds: ['a tile on Home'], key: { at: 'api.weather.example', set: true, end: 'b6a3', hint: null }, starts: parts }] } }) : route.fallback())
  await page.route('**/api/starts', (route) => {
    if (route.request().method() === 'GET') return route.fulfill({ json: { starts, folders: null } })
    const b = route.request().postDataJSON() as Record<string, unknown>; sent.push(['POST', b])
    starts = [...starts, { id: 8, gone: false, on: true, what: 'a1', today: 2, trouble: null, last: [], ...b }]
    return route.fulfill({ json: { ok: true, start: starts.at(-1) } })
  })
  await page.route('**/api/starts/*', (route) => { const b = route.request().postDataJSON() as Record<string, unknown>, id = Number(route.request().url().split('/').pop()); sent.push([route.request().method(), id, b]); starts = starts.map((s) => (s.id === id ? { ...s, ...b, ...(b.on ? { off: undefined, what: 'b2' } : {}) } : s)); return route.fulfill({ json: { ok: true, start: starts.find((s) => s.id === id) } }) })
  await page.goto(`${house.base}/#/findmore`)
  const list = page.getByRole('list', { name: 'What Harbour weather can start' })
  await expect(list.getByRole('listitem')).toHaveCount(3)
  // in the app's own words around the name, and all off
  await expect(list.getByRole('listitem').nth(0)).toContainText('When something new appears in “Gale warnings”')
  await expect(list.getByRole('listitem').nth(0)).toContainText('Off. It starts nothing until you switch it on.')
  await expect(list.getByRole('listitem').nth(1)).toContainText('An update changed it, so it is off.')
  await expect(list.getByRole('listitem').nth(2)).toContainText('30 minutes before something in “High tides”')
  for (const s of await list.getByRole('switch').all()) await expect(s).toHaveAttribute('aria-checked', 'false')
  if (process.env.PICS) await page.locator('.cnrb').screenshot({ path: `${process.env.PICS}/starts-off.png` })

  // switching one on asks once, and "Not now" changes nothing
  await list.getByRole('switch', { name: 'When something new appears in “Gale warnings”: start a job' }).click()
  const ask = page.getByRole('dialog')
  await expect(ask.getByRole('heading', { name: 'Let Harbour weather start jobs?' })).toBeVisible()
  await expect(ask).toContainText('It is told what you write here, and the title and the link of what Harbour weather found. Jobs use your plan')
  await expect(ask).toContainText('What is there now starts nothing: only what comes after this.')
  if (process.env.PICS) await ask.screenshot({ path: `${process.env.PICS}/starts-ask.png` })
  await ask.getByRole('button', { name: 'Not now' }).click()
  expect(sent).toEqual([])
  await list.getByRole('switch', { name: /Gale warnings/ }).click()
  await page.getByRole('dialog').getByLabel('What should be done').fill('Tell me whether to move the boat.')
  await page.getByRole('dialog').getByLabel('At most in 24 hours').selectOption('10')
  await page.getByRole('dialog').getByRole('button', { name: 'Switch it on' }).click()
  await expect(list.getByRole('switch', { name: /Gale warnings/ })).toHaveAttribute('aria-checked', 'true')
  expect(sent).toEqual([['POST', { kind: 'extension', name: 'Gale warnings', extension: 'harbour-weather', part: 'gale', text: 'Tell me whether to move the boat.', who: 'fit', most: 10 }]])
  await expect(list.getByRole('listitem').nth(0)).toContainText('whoever fits best gets a job, 2 of 10 in the last 24 hours')
  if (process.env.PICS) await page.locator('.cnrb').screenshot({ path: `${process.env.PICS}/starts-on.png` })

  // the changed one: yes again keeps the words it had; off again is one press
  await list.getByRole('switch', { name: /Warnings that grew/ }).click()
  await expect(page.getByRole('dialog').getByLabel('What should be done')).toHaveValue('Say how bad it is.')
  await page.getByRole('dialog').getByRole('button', { name: 'Switch it on' }).click()
  await expect(list.getByRole('switch', { name: /Warnings that grew/ })).toHaveAttribute('aria-checked', 'true')
  await list.getByRole('switch', { name: /Gale warnings/ }).click()
  await expect(list.getByRole('switch', { name: /Gale warnings/ })).toHaveAttribute('aria-checked', 'false')
  expect(sent.slice(1)).toEqual([['PATCH', 7, { text: 'Say how bad it is.', who: 'fit', most: 5, on: true }], ['PATCH', 8, { on: false }]])
  // by keyboard: the switch is reached and pressed with Space, and the question opens
  await list.getByRole('switch', { name: /High tides/ }).focus()
  await page.keyboard.press('Space')
  await expect(page.getByRole('dialog').getByRole('heading', { name: 'Let Harbour weather start jobs?' })).toBeVisible()
  await page.keyboard.press('Escape')
  // on a phone nothing is wider than the window
  await page.setViewportSize({ width: 390, height: 800 })
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  if (process.env.PICS) await page.locator('.cnrb').screenshot({ path: `${process.env.PICS}/starts-phone.png` })
  expect(wrong).toEqual([])
})
