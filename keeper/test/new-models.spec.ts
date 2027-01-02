// Connecting an AI and the Models page of the new look, over the real steward, relay and list of models. The servers of
// models are stand-ins: no real one is asked.
import { expect, test, type Page } from '@playwright/test'
import { sideways, small, weak } from './fixtures/look-checks.ts'
import { good, modelServer, modelsWorld, noTools, paidWorld } from './fixtures/models-world.ts'
import { PASSWORD } from './fixtures/seed.ts'

async function enter(page: Page, base: string, hash: string, o: { width?: number; theme?: string } = {}): Promise<string[]> {
  const wrong: string[] = []
  await page.setViewportSize({ width: o.width ?? 1440, height: 900 })
  await page.addInitScript((t) => { localStorage.setItem('theme', t); localStorage.setItem('size', 'team') }, o.theme ?? 'dark')
  await page.goto(`${base}/${hash}`)
  await page.getByLabel('Password').waitFor()
  page.on('pageerror', (e) => wrong.push(String(e)))
  await page.getByLabel('Password').fill(PASSWORD)
  await page.keyboard.press('Enter')
  await page.locator('#page h1').waitFor()
  return wrong
}
const press = (page: Page, name: string | RegExp) => page.locator('#page').getByRole('button', { name, exact: typeof name === 'string' }).click()
const card = (page: Page, name: string) => page.locator('article').filter({ has: page.getByRole('heading', { name, exact: true }) })
const title = (page: Page, name: string) => expect(page.getByRole('heading', { level: 1, name })).toBeVisible()

test('one’s own server: a wrong key says so, then the model is chosen, tried, named and given', async ({ page }) => {
  const x = await modelsWorld(), s = await modelServer(good, 'sk-SENTINEL-key-9876')
  try {
    const wrong = await enter(page, x.w.base, '#/models')
    await title(page, 'What they think with')
    await page.getByRole('link', { name: 'Connect a model', exact: true }).first().click()
    await press(page, /^Own server/)
    await press(page, 'Look for it')
    await expect(page.getByRole('alert')).toHaveText('Enter its address first.')
    await page.getByLabel('Its address').fill(s.at)
    await page.getByLabel('Its key, if it has one').fill('not-the-key-at-all')
    await press(page, 'Look for it')
    await expect(page.getByRole('alert')).toContainText(/key/)
    await page.getByLabel('Its key, if it has one').fill('sk-SENTINEL-key-9876')
    await press(page, 'Look for it')
    await title(page, 'Which model?')
    await expect(page.locator('#page h1')).toBeFocused()
    await expect(page.getByRole('radio')).toHaveCount(5)
    await expect(page.getByRole('radio', { name: '<b>odd</b>:1b' })).toBeVisible() // as text
    await page.getByLabel('Search models').fill('GEMMA')
    await expect(page.getByRole('radio')).toHaveCount(1)
    await page.getByRole('radio').click()
    const added = page.waitForRequest((r) => r.method() === 'POST' && r.url().endsWith('/api/models'))
    await press(page, 'Next')
    expect((await added).postDataJSON()).toEqual({ name: 'gemma3:12b', provider: 'local', modelId: 'gemma3:12b', baseUrl: s.at, key: 'sk-SENTINEL-key-9876' })
    await expect(page.getByText('It can use tools')).toBeVisible({ timeout: 20_000 })
    await press(page, 'Next')
    await page.getByLabel('What you call it').fill('<i>Cellar</i>')
    await press(page, 'Give it to an agent')
    await page.getByRole('dialog').getByRole('button', { name: 'Give it' }).click()
    await expect(card(page, '<i>Cellar</i>')).toContainText('Ready, tested today')
    expect(x.entries()[0]).toMatchObject({ name: '<i>Cellar</i>', keyEnd: '9876', test: { tools: true } })
    // less chance in its answers: asked first, said on its card, and taken back the same way
    await card(page, '<i>Cellar</i>').getByRole('button', { name: 'More for <i>Cellar</i>' }).click()
    await page.getByRole('menuitem', { name: 'Less chance in its answers' }).click()
    await expect(page.getByRole('dialog')).toContainText('likely, not certain')
    await page.getByRole('dialog').getByRole('button', { name: 'Less chance' }).click()
    await expect(card(page, '<i>Cellar</i>')).toContainText('Asked with as little chance as it takes.')
    expect(x.entries()[0]).toMatchObject({ calm: true, test: { tools: true } })
    await card(page, '<i>Cellar</i>').getByRole('button', { name: 'More for <i>Cellar</i>' }).click()
    await page.getByRole('menuitem', { name: 'Let it answer freely again' }).click()
    await expect(card(page, '<i>Cellar</i>')).not.toContainText('little chance')
    expect('calm' in x.entries()[0]).toBe(false)
    expect(await page.evaluate(() => document.documentElement.outerHTML + location.href + JSON.stringify([{ ...localStorage }, { ...sessionStorage }]))).not.toContain('SENTINEL')
    expect(wrong).toEqual([])
  } finally { await x.close(); await s.close() }
})

test('one that can’t use tools is refused in words, and is gone when it is not kept', async ({ page }) => {
  const x = await modelsWorld(), s = await modelServer(noTools)
  try {
    await enter(page, x.w.base, '#/models/new/ollama')
    await page.getByLabel('Its address').fill(s.at)
    await press(page, 'Look for it')
    await page.getByRole('radio', { name: /qwen3/ }).click()
    await press(page, 'Next')
    await expect(page.getByText(/can’t use tools/)).toBeVisible({ timeout: 20_000 })
    await press(page, 'Don’t keep it')
    await title(page, 'Who makes it?')
    expect(x.entries()).toEqual([])
  } finally { await x.close(); await s.close() }
})

test('a paid one: its price is shown, the limit is checked, it is asked only when told to, and the limit can be changed', async ({ page }) => {
  const x = await paidWorld()
  try {
    const wrong = await enter(page, x.w.base, '#/models/new/openrouter')
    await page.getByLabel(/^Paste the key/).fill('sk-or-v1-0123456789abcdef')
    await press(page, 'Check the key')
    await page.getByRole('radio', { name: /z\/plain/ }).click()
    await press(page, 'Next')
    await title(page, 'How much may it spend?')
    await expect(page.getByText(/^Reading \$/)).toBeVisible()
    await page.getByLabel('Dollars a day').fill('0.001')
    await press(page, 'Next')
    await expect(page.getByRole('alert').first()).toContainText('Enter an amount in dollars')
    await page.getByLabel('Dollars a day').fill('3')
    await page.getByLabel('Dollars a week').fill('2')
    await press(page, 'Next')
    await expect(page.getByRole('alert')).toContainText('A week can’t be less than a day.')
    await page.getByLabel('Dollars a week').fill('9.50')
    await press(page, 'Next')
    await title(page, 'Does it work?')
    expect(x.entries()[0]).toMatchObject({ provider: 'openrouter', money: { day: 3, week: 9.5 }, test: null })
    await press(page, 'Ask it now')
    await expect(page.getByText('It can use tools')).toBeVisible({ timeout: 20_000 })
    await press(page, 'Next')
    await press(page, 'To the list')
    await expect(card(page, 'plain')).toContainText('of $3.00')
    await card(page, 'plain').getByRole('button', { name: 'Change the limit' }).click()
    await page.getByLabel('A day, in $').fill('4')
    await page.getByRole('button', { name: 'Set the limit' }).click()
    await expect(card(page, 'plain')).toContainText('of $4.00')
    await card(page, 'plain').getByRole('button', { name: 'More for plain' }).click()
    await page.getByRole('menuitem', { name: 'Remove it' }).click()
    await page.getByRole('button', { name: 'Remove it' }).click()
    await expect(card(page, 'plain')).toHaveCount(0)
    expect(x.entries()).toEqual([])
    expect(wrong).toEqual([])
  } finally { await x.close() }
})

test('one without a fixed price gets a limit in hours, and says that nothing is counted', async ({ page }) => {
  const x = await paidWorld()
  try {
    await enter(page, x.w.base, '#/models/new/openrouter')
    await page.getByLabel(/^Paste the key/).fill('sk-or-v1-0123456789abcdef')
    await press(page, 'Check the key')
    await page.getByRole('radio', { name: /z\/auto/ }).click()
    await press(page, 'Next')
    await expect(page.getByText(/^This model has no fixed price/)).toBeVisible()
    await press(page, 'Go on without a price')
    await title(page, 'Does it work?')
    expect(x.entries()[0]!.money).toBeUndefined()
  } finally { await x.close() }
})

test('a key under the wrong maker can be moved, and the token of a plan is no key', async ({ page }) => {
  const x = await modelsWorld()
  try {
    await enter(page, x.w.base, '#/models/new/openai')
    await page.route('**/api/models/look', (r) => r.fulfill({ json: { models: [{ id: 'gemini-x', contextWindow: 1_000_000, price: null }] } }))
    await page.getByLabel(/^Paste the key/).fill('AIzaSyA-0123456789abcdef')
    await press(page, 'Check the key')
    await expect(page.getByRole('alert')).toContainText('This key is from Gemini, not from OpenAI.')
    const looked = page.waitForRequest('**/api/models/look')
    await press(page, 'Use it for Gemini')
    expect((await looked).postDataJSON()).toEqual({ provider: 'gemini', key: 'AIzaSyA-0123456789abcdef' })
    await title(page, 'Which model?')
    await press(page, 'Back')
    await page.getByLabel(/^Paste the key/).fill(`sk-ant-oat01-${'a'.repeat(30)}`)
    await press(page, 'Check the key')
    await press(page, 'Use it for the plan')
    await title(page, 'Sign in with your plan')
    await expect(page.getByLabel('Paste the code that Claude shows you')).toHaveValue(/^sk-ant-oat01/)
  } finally { await x.close() }
})

test('a Claude plan: Claude’s page opens, its code connects, and a refused one asks for a new one', async ({ page }) => {
  const x = await modelsWorld()
  try {
    await enter(page, x.w.base, '#/models/new/claude')
    let state = 'failed'
    await page.route('**/claude/login', (r) => r.fulfill({ json: { url: 'https://claude.ai/oauth/x', loginId: 'l1' } }))
    await page.route('**/claude/login/code', (r) => r.fulfill({ json: { state, kind: 'subscription', checkedAt: 1 } }))
    for (const s of ['failed', 'connected']) {
      state = s
      await press(page, 'Sign in with Claude')
      await expect(page.getByRole('link', { name: 'Open Claude’s page' })).toHaveAttribute('href', 'https://claude.ai/oauth/x')
      await page.getByLabel('Paste the code that Claude shows you').fill('a-code-of-enough-length')
      await press(page, 'Connect')
      if (s === 'failed') await expect(page.getByRole('alert')).toContainText('Claude didn’t accept this')
    }
    await title(page, 'Done')
  } finally { await x.close() }
})

test('a plan signed in to while nobody is awake is shown, and can be signed out of', async ({ page }) => {
  const x = await modelsWorld({ alive: false })
  try {
    let state = 'connected'
    // where nobody ever woke only the welcome opens: here somebody lived before
    await page.route('**/api/creatures', async (r) => { const response = await r.fetch(), b = response.ok() ? await response.json() : null; await r.fulfill(b ? { response, json: { ...b, creatures: b.creatures.map((c: object) => ({ ...c, state: 'dead', lifeId: 1 })) } } : { response }) })
    await page.route('**/api/claude', (r) => r.fulfill({ json: { state, kind: state === 'connected' ? 'subscription' : null, checkedAt: 1 } }))
    await page.route('**/api/claude/disconnect', (r) => { state = 'not-connected'; return r.fulfill({ json: { state, kind: null, checkedAt: 1 } }) })
    const wrong = await enter(page, x.w.base, '#/models')
    await expect(card(page, 'Claude')).toContainText('Your next agent Signed in')
    await expect(card(page, 'Claude')).toContainText('The next agent you wake gets this sign-in.')
    expect(await sideways(page)).toBe(false)
    expect(await weak(page)).toEqual([])
    await card(page, 'Claude').getByRole('button', { name: 'Sign out' }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Sign out' }).click()
    await expect(card(page, 'Claude')).toContainText('Not connected yet')
    expect(wrong).toEqual([])
  } finally { await x.close() }
})

/** Two live here: Robin, who has a sign-in, and Echo. */
async function withEcho(page: Page, claude: object, echo: string) {
  await page.route('**/api/creatures', async (r) => { const response = await r.fetch(), b = response.ok() ? await response.json() : null; await r.fulfill(b ? { response, json: { ...b, creatures: [...b.creatures, { ...b.creatures[0], id: 3, name: 'Echo' }] } } : { response }) })
  await page.route('**/api/models', (r) => r.fulfill({ json: { models: [{ id: 'claude', name: 'Claude', provider: 'claude', test: null, money: null, usedBy: [{ id: 1, name: 'Robin' }], ...claude }] } }))
  await page.route(/\/api\/(c\/1\/)?claude$/, (r) => r.fulfill({ json: { state: 'connected', kind: 'subscription', checkedAt: 1 } }))
  await page.route('**/api/c/3/claude', (r) => r.fulfill({ json: { state: echo, kind: null, checkedAt: 1 } }))
}

test('one that thinks with Claude and is not signed in is listed first, with the way to sign it in', async ({ page }) => {
  const x = await modelsWorld()
  try {
    await withEcho(page, {}, 'not-connected')
    await enter(page, x.w.base, '#/models')
    await expect(card(page, 'Claude')).toContainText('1 of 2 can’t think with it yet')
    await expect(card(page, 'Claude')).toContainText('Echo Not signed in')
    await expect(card(page, 'Claude').getByRole('link', { name: 'Sign in Echo' })).toHaveAttribute('href', /#\/models\/new\/claude\/3$/)
    await expect(card(page, 'Claude').getByRole('button', { name: 'Sign out Robin' })).toBeVisible()
  } finally { await x.close() }
})

test('one sign-in for all is shown once, and signing out says that it is for all', async ({ page }) => {
  const x = await modelsWorld()
  try {
    await withEcho(page, { shared: true, own: [], usedBy: [{ id: 1, name: 'Robin' }, { id: 3, name: 'Echo' }] }, 'connected')
    let out = 0
    await page.route('**/claude/disconnect', (r) => { out++; return r.fulfill({ json: { state: 'not-connected', kind: null, checkedAt: 1 } }) })
    await enter(page, x.w.base, '#/models')
    await expect(card(page, 'Claude')).toContainText('One sign-in for all your agents')
    await expect(card(page, 'Claude')).toContainText('Ready')
    await expect(card(page, 'Claude').getByRole('button', { name: /^Sign out/ })).toHaveCount(1)
    expect(await sideways(page)).toBe(false)
    expect(await weak(page)).toEqual([])
    await page.screenshot({ path: '/tmp/claude-card.png' })
    await card(page, 'Claude').getByRole('button', { name: 'Sign out of Claude' }).click()
    await expect(page.getByRole('dialog')).toContainText('All agents that think with Claude sleep')
    await page.getByRole('dialog').getByRole('button', { name: 'Sign out' }).click()
    await expect.poll(() => out).toBe(1)
  } finally { await x.close() }
})

test('a small free one shows how far it is, and can be stopped', async ({ page }) => {
  const x = await modelsWorld()
  const offers = [{ id: 'a', name: 'Small 4B', maker: 'Someone', licence: 'Apache 2.0', licenceUrl: 'https://example.com/l', bytes: 2.7e9, program: 3e8, needs: 7e9, note: 'The better one.', no: null, best: true }, { id: 'b', name: 'Tiny 2B', maker: 'Someone', licence: 'Apache 2.0', licenceUrl: 'https://example.com/l', bytes: 1.3e9, program: 3e8, needs: 4e9, note: 'Faster.', no: 'It needs more memory.', best: false }]
  let f: Record<string, unknown> = { phase: 'none', id: null, have: 0, error: null, model: null, memory: 8e9, offers }
  try {
    await enter(page, x.w.base, '#/models')
    await page.route('**/api/models/free', (r) => { const m = r.request().method(); if (m === 'POST') f = { ...f, phase: 'model', id: 'a', have: 1.35e9 }; if (m === 'DELETE') f = { ...f, phase: 'none', id: null, have: 0 }; return r.fulfill({ json: f }) })
    await page.evaluate(() => { location.hash = '#/models/new' })
    await press(page, /^I have none of these/)
    await expect(page.getByRole('radio', { name: /Tiny 2B/ })).toBeDisabled()
    await press(page, 'Download 3.0 GB')
    await expect(page.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '50')
    await expect(page.getByText('1.4 GB of 2.7 GB is here.')).toBeVisible()
    // without the internet it waits, and the page sees by itself that it goes on
    f = { ...f, phase: 'failed', goes: true, error: 'The download does not go on.' }
    await expect(page.getByRole('heading', { name: 'Small 4B waits for the internet' })).toBeVisible()
    await expect(page.getByText('It is tried again by itself every few minutes, and goes on where it was.')).toBeVisible()
    f = { ...f, phase: 'model', goes: false, error: null }
    await expect(page.getByRole('heading', { name: 'Small 4B is on its way' })).toBeVisible()
    f = { ...f, phase: 'failed', error: 'There is too little room on the disk.' }
    await expect(page.getByText('What is here already stays, and it goes on from there.')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible()
    await press(page, 'Stop and delete it')
    await expect(page.getByRole('radio', { name: /Small 4B/ })).toBeVisible()
  } finally { await x.close() }
})

test('nothing scrolls sideways and everything can be pressed on a phone', async ({ page }) => {
  const x = await paidWorld()
  // the shapes behind the menu move for a moment after a page has opened
  const pressable = () => expect.poll(() => small(page)).toEqual([])
  try {
    await enter(page, x.w.base, '#/models', { width: 390 })
    await pressable()
    for (const hash of ['#/models', '#/models/new', '#/models/new/openrouter']) {
      await page.evaluate((h) => { location.hash = h }, hash)
      if (hash !== '#/models') await expect(page.getByText('Connect a model', { exact: true })).toBeVisible()
      for (const width of [320, 390, 960, 1440]) { await page.setViewportSize({ width, height: 844 }); await page.waitForTimeout(60); expect(await sideways(page), `${hash} ${width}`).toBe(false) }
      await page.setViewportSize({ width: 390, height: 844 })
    }
    await page.getByLabel(/^Paste the key/).fill('sk-or-v1-0123456789abcdef')
    await press(page, 'Check the key')
    await title(page, 'Which model?')
    expect(await sideways(page)).toBe(false)
    await pressable()
    await page.getByRole('radio', { name: /z\/dear/ }).click()
    await press(page, 'Next')
    await title(page, 'How much may it spend?')
    expect(await sideways(page)).toBe(false)
    await pressable()
  } finally { await x.close() }
})

for (const theme of ['dark', 'light']) {
  test(`every text can be read, from the list to the limits: ${theme}`, async ({ page }) => {
    const x = await paidWorld()
    try {
      await enter(page, x.w.base, '#/models', { theme })
      expect(await weak(page)).toEqual([])
      await page.evaluate(() => { location.hash = '#/models/new' })
      await title(page, 'Who makes it?')
      expect(await weak(page)).toEqual([])
      await press(page, /^OpenRouter/)
      await press(page, 'Check the key')
      await expect(page.getByRole('alert')).toHaveText('Paste the key first.')
      expect(await weak(page)).toEqual([])
      await page.getByLabel(/^Paste the key/).fill('sk-or-v1-0123456789abcdef')
      await press(page, 'Check the key')
      await page.getByRole('radio', { name: /z\/dear/ }).click()
      expect(await weak(page)).toEqual([])
      await press(page, 'Next')
      await title(page, 'How much may it spend?')
      expect(await weak(page)).toEqual([])
    } finally { await x.close() }
  })
}

test('where no plan can be signed in to, Claude asks only for a key', async ({ page }) => {
  const x = await modelsWorld()
  try {
    await enter(page, x.w.base, '#/models')
    await page.evaluate(async () => {
      const { connectAI } = await import('/pages/connections-forms.js' as string), { draw } = await import('/lib/view.js' as string), box = document.createElement('div')
      document.querySelector('#page > .body')!.append(box); box.id = 'try'
      const ai = connectAI({ plan: false, redraw: () => draw(box, ai.view()) }); draw(box, ai.view())
    })
    const box = page.locator('#try')
    // ChatGPT's plan is another matter: it is signed in to for the whole house
    await box.getByRole('button', { name: 'Claude With a key', exact: true }).click()
    await expect(box).toContainText('Make a key at Anthropic')
    await expect(box).not.toContainText(/plan/i)
    await box.getByLabel(/Paste the key/).fill('sk-ant-oat01-' + 'a'.repeat(60))
    await box.getByRole('button', { name: 'Check the key' }).click()
    await expect(box.getByRole('alert')).toHaveText('This is the token of a Claude plan, not a key.')
  } finally { await x.close() }
})

test('the limits of one that thinks with a paid model speak of its money, not of a plan', async ({ page }) => {
  const x = await paidWorld()
  try {
    const wrong = await enter(page, x.w.base, '#/models/new/openrouter')
    await page.getByLabel(/^Paste the key/).fill('sk-or-v1-0123456789abcdef')
    await press(page, 'Check the key')
    await page.getByRole('radio', { name: /z\/plain/ }).click()
    await press(page, 'Next')
    await page.getByLabel('Dollars a day').fill('3')
    await page.getByLabel('Dollars a week').fill('9.50')
    await press(page, 'Next')
    await press(page, 'Ask it now')
    await expect(page.getByText('It can use tools')).toBeVisible({ timeout: 20_000 })
    const id = x.entries()[0]!.id
    expect(await page.evaluate(async (m) => (await fetch('/api/c/1/creature/model', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ model: m, limit: { kind: 'money', day: null, week: null } }) })).status, id)).toBe(200)
    x.spent(id, 0.5)
    await page.goto(`${x.w.base}/#/c/1/limits`)
    await title(page, 'Wren’s day')
    await expect(page.getByRole('heading', { name: 'What it may use of plain' })).toBeVisible()
    await expect(page.getByText('It may spend all that this model may cost.')).toBeVisible()
    await expect(page.locator('#page')).toContainText('$0.50 of $3.00')
    await expect(page.locator('#page')).not.toContainText('Its part of your plan')
    await press(page, 'Change this')
    await page.getByRole('combobox', { name: /How much it may spend/ }).click()
    await page.getByRole('option', { name: 'A part of its own' }).click()
    await page.getByLabel('A day, in $').fill('2.50')
    await page.getByLabel('A week, in $').fill('4')
    await page.getByRole('button', { name: 'Use it' }).click()
    await expect(page.locator('#page')).toContainText('$0.50 of $2.50')
    await expect(page.locator('#page')).toContainText('at most $4.00')
    expect(wrong).toEqual([])
  } finally { await x.close() }
})

test('a model says whether it understands pictures and how fast it answered, and nothing where nobody knows', async ({ page }) => {
  const x = await paidWorld()
  try {
    await page.route('**/api/models/look', async (r) => { const res = await r.fetch(), v = await res.json(); v.models = v.models.map((m: { id: string }) => ({ ...m, ...(m.id === 'z/plain' ? { pictures: true } : m.id === 'z/dear' ? { pictures: false } : {}) })); await r.fulfill({ response: res, json: v }) })
    const wrong = await enter(page, x.w.base, '#/models/new/openrouter')
    await page.getByLabel(/^Paste the key/).fill('sk-or-v1-0123456789abcdef')
    await press(page, 'Check the key')
    await title(page, 'Which model?')
    await expect(page.getByRole('radio', { name: /z\/dear/ })).toBeVisible()
    await page.getByRole('button', { name: 'Understands pictures' }).click()
    await expect(page.getByRole('radio')).toHaveCount(1)
    await page.getByRole('radio', { name: /z\/plain/ }).click()
    await press(page, 'Next')
    await page.getByLabel('Dollars a day').fill('3')
    await page.getByLabel('Dollars a week').fill('9.50')
    await press(page, 'Next')
    await press(page, 'Ask it now')
    await expect(page.getByText('It can use tools')).toBeVisible({ timeout: 20_000 })
    let knows: object = { pictures: true, speed: 'middling' }
    await page.route('**/api/models', async (r) => { const res = await r.fetch(), v = await res.json(); await r.fulfill({ response: res, json: { ...v, models: v.models.map((m: { id: string }) => (m.id === 'claude' ? m : { ...m, ...knows })) } }) })
    await page.goto(`${x.w.base}/#/models`)
    await expect(page.getByText('Understands pictures, takes a moment to answer.')).toBeVisible()
    knows = { pictures: null, speed: null }
    await page.reload()
    await expect(page.getByRole('heading', { name: 'plain' })).toBeVisible()
    await expect(page.getByText(/nderstands pictures|reads only text|o answer\.|answers/i)).toHaveCount(0)
    expect(wrong).toEqual([])
  } finally { await x.close() }
})

test('one agent takes another model on its own page, and goes back to Claude there', async ({ page }) => {
  const x = await modelsWorld({ login: true }), s = await modelServer(good, 'sk-SENTINEL-key-9876')
  try {
    const wrong = await enter(page, x.w.base, '#/models')
    expect(await page.evaluate(async (at) => (await fetch('/api/models', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'Cellar', provider: 'local', modelId: 'gemma3:12b', baseUrl: at, key: 'sk-SENTINEL-key-9876' }) })).status, s.at)).toBe(200)
    const id = x.entries()[0]!.id
    expect(await page.evaluate(async (m) => (await fetch(`/api/models/${m}/test`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })).status, id)).toBe(200)
    await page.goto(`${x.w.base}/#/c/1/model`)
    await title(page, 'What Wren thinks with')
    const list = page.getByRole('radiogroup', { name: 'What Wren thinks with' }), one = (name: RegExp) => list.getByRole('radio', { name })
    await expect(one(/^Claude/)).toHaveAttribute('aria-checked', 'true')
    await expect(one(/^Claude/)).toContainText('In use')
    await expect(page.getByRole('group', { name: 'Everyday wakes' }).getByRole('button')).toHaveText(['Sonnet', 'Opus', 'Haiku'])
    await one(/^Cellar/).click()
    const box = page.getByRole('dialog')
    await expect(box.getByRole('heading')).toHaveText('Wren thinks with Cellar')
    await expect(box.getByRole('combobox', { name: /^Agent/ })).toHaveCount(0)
    await box.getByRole('button', { name: 'Use it' }).click()
    await expect(one(/^Cellar/)).toHaveAttribute('aria-checked', 'true')
    await expect(page.getByRole('heading', { name: 'Which Claude' })).toHaveCount(0)
    // its computer left the home and joined again: the model was taken from it, so none is marked, and a press gives it back
    await page.route('**/api/c/1/creature/model', async (r) => (r.request().method() === 'GET' ? r.fulfill({ json: { ...(await (await r.fetch()).json()), lost: true } }) : r.continue()))
    await page.reload()
    await expect(page.getByText('Wren can’t think just now. Cellar was taken from it when its computer left this home. Choose what it thinks with.')).toBeVisible()
    await expect(one(/^Cellar/)).toHaveAttribute('aria-checked', 'false')
    await one(/^Cellar/).click()
    await expect(box.getByRole('heading')).toHaveText('Wren thinks with Cellar')
    await page.keyboard.press('Escape')
    await expect(box).toHaveCount(0)
    await page.unroute('**/api/c/1/creature/model')
    await page.reload()
    await one(/^Claude/).click()
    await expect(one(/^Claude/)).toHaveAttribute('aria-checked', 'true')
    await expect(page.getByRole('heading', { name: 'Which Claude' })).toBeVisible()
    expect(wrong).toEqual([])
  } finally { await x.close(); await s.close() }
})
