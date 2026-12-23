// The Models page, "Which mind?" at a birth and in the first run, and another model for a creature that lives. The web app
// runs over the real steward and relay; only what a birth starts is stood in for.
import { test, expect, type Page } from '@playwright/test'
import { makeWorld, PASSWORD, T0 } from './fixtures/seed.ts'
import { good, hanging, minds, modelServer, modelsWorld, noTools } from './fixtures/models-world.ts'
import { society } from './fixtures/society-mock.ts'
import { alive } from './fixtures/life-mock.ts'

const MIN = 60_000
const FORBIDDEN = /\bPi\b|\bpi\b|\bMCP\b|runner|harness|relay/i
/** What the page complains about. This world keeps no boards, so those two are not there. */
const errorsOf = (page: Page) => {
  const list: string[] = []
  page.on('console', (m) => { if (m.type() === 'error' && !/401 \(Unauthorized\)|40[09] \(|50[02] \(/.test(m.text()) && !/\/api\/(unread|boards)$/.test(m.location().url)) list.push(`${m.text()} ${m.location().url}`) })
  page.on('pageerror', (e) => list.push(String(e)))
  page.on('dialog', () => { list.push('a browser dialog') })
  return list
}
async function open(page: Page, w: { base: string }, hash = '') {
  await page.goto(w.base + (hash ? `/#/${hash}` : '/'))
  await page.fill('#password', PASSWORD)
  await page.click('#login-form button[type="submit"]')
  await expect(page.locator('#loading')).toBeHidden()
}
/** Nothing sticks out sideways, and no word of the machinery is on the page. */
async function fits(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0)
}
const item = (page: Page, name: string) => page.locator('#mo-list > li').filter({ has: page.locator('.mo-name', { hasText: name }) })
/** What one can see of it. */
const seen = (page: Page, where: string) => page.locator(where).innerText()
const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name, exact: typeof name === 'string' })
/** The field one can see: other places of the page have some with the same words. */
const label = (page: Page, name: string) => page.getByLabel(name, { exact: !name.startsWith('Awake') }).filter({ visible: true })
/** Fills the steps of "Add a model" up to the list of what the server has. */
async function toList(page: Page, at: string, key?: string) {
  await page.getByRole('radio', { name: key === undefined ? /^On my own computer/ : /^Other/ }).check()
  await button(page, 'Next').click()
  await label(page, 'Address').fill(at)
  if (key !== undefined) await label(page, 'Key').fill(key)
  await button(page, 'See its models').click()
}
/** A request beside the page, with its login. */
const ask = async (page: Page, method: string, path: string, data?: object) => {
  const { origin } = new URL(page.url())
  return (await page.request.fetch(origin + path, { method, headers: { origin }, ...(data ? { data } : {}) })).json()
}
const saved = (page: Page, at: string, over: object = {}) => ask(page, 'POST', '/api/models', { name: 'Home server', provider: 'local', modelId: 'qwen3:8b', baseUrl: at, ...over })

for (const [size, viewport] of [['1440', { width: 1440, height: 900 }], ['390', { width: 390, height: 844 }]] as const) {
  test.describe(size, () => {
    test.use({ viewport })

    test('add a local model: address, pick from the list, test, name, saved', async ({ page }) => {
      const x = await modelsWorld(), s = await modelServer(good, 'sk-SENTINEL-key-9876')
      const errors = errorsOf(page)
      try {
        await open(page, x.w, 'settings/models')
        await expect(page.locator('#mo-sum')).toHaveText('One model is ready. Wren thinks with Claude.')
        await expect(item(page, 'Claude')).toContainText('Wren')
        await button(page, 'Add a model').click()
        await expect(page.getByRole('radio')).toHaveCount(3)
        await expect(page.locator('#mo-new')).not.toContainText(/later|soon|OpenAI|Gemini/)
        // for one at home there is no key to ask for, and one line says what Ollama needs
        await page.getByRole('radio', { name: /^On my own computer/ }).check()
        await button(page, 'Next').click()
        await expect(page.locator('#mo-new')).toContainText('http://192.168.1.20:11434')
        await expect(page.locator('#mo-new')).toContainText('OLLAMA_HOST=0.0.0.0')
        await expect(label(page, 'Key')).toHaveCount(0)
        await button(page, 'Back').click()
        // the wrong key first: the reason, and the fields stay
        await toList(page, s.at, 'wrong')
        await expect(page.locator('#mo-new [role="alert"]')).toContainText(/key/)
        const key = label(page, 'Key')
        await expect(key).toHaveAttribute('type', 'password')
        await expect(label(page, 'Address')).toHaveValue(s.at)
        await key.fill('sk-SENTINEL-key-9876')
        await button(page, 'See its models').click()
        const found = page.locator('#mo-new .am-list li')
        await expect(found).toHaveCount(5)
        await expect(found.nth(4)).toHaveText('<b>odd</b>:1b') // as text
        await label(page, 'Find or type a model').fill('GEMMA')
        await expect(found).toHaveCount(1)
        await fits(page)
        const added = page.waitForRequest((r) => r.method() === 'POST' && r.url().endsWith('/api/models'))
        await found.getByRole('button').click()
        const body = (await added).postDataJSON()
        expect(body).toEqual({ name: 'gemma3:12b', provider: 'local', modelId: 'gemma3:12b', baseUrl: s.at, key: 'sk-SENTINEL-key-9876' })
        // the test runs by itself
        await expect(page.locator('#mo-new .am-test')).toContainText('It works')
        await expect(label(page, 'Name')).toHaveValue('gemma3:12b')
        await expect(page.locator('#mo-new')).toContainText('Only you see this name. The creature is told the model’s own name, gemma3:12b.')
        await label(page, 'Name').fill('<i>Cellar</i>')
        await fits(page)
        await button(page, 'Save').click()
        await expect(item(page, '<i>Cellar</i>')).toContainText('✓ Tested today')
        await expect(item(page, '<i>Cellar</i>')).toContainText(`gemma3:12b · ${s.at}`)
        await expect(page.locator('#mo-list i')).toHaveCount(0)
        await expect(page.locator('#mo-sum')).toContainText('Two models are ready.')
        expect(x.entries()[0]).toMatchObject({ name: '<i>Cellar</i>', keyEnd: '9876', test: { tools: true } })
        // the key is not on the page, in the address or kept by the browser; the form to change it is empty
        await item(page, '<i>Cellar</i>').getByRole('button', { name: /^Edit/ }).click()
        await expect(label(page, 'Key')).toHaveValue('')
        await expect(label(page, 'Key')).toHaveAttribute('type', 'password')
        await expect(page.locator('#mo-edit')).toContainText('A key is saved. It ends in 9876.')
        expect(await page.evaluate(() => document.documentElement.outerHTML + location.href + JSON.stringify([{ ...localStorage }, { ...sessionStorage }]))).not.toContain('SENTINEL')
        await fits(page)
        expect(errors).toEqual([])
      } finally { await x.close(); await s.close() }
    })

    test('a test can be left and come back to; one that failed says why, and the model can still be saved', async ({ page }) => {
      const x = await modelsWorld(), s = await modelServer(hanging(4000))
      const errors = errorsOf(page)
      try {
        await open(page, x.w, 'settings/models')
        await button(page, 'Add a model').click()
        await toList(page, s.at)
        await page.locator('#mo-new .am-list li', { hasText: 'qwen3:8b' }).getByRole('button').click()
        await expect(page.locator('#mo-new .am-test')).toContainText('up to 4 minutes')
        await fits(page)
        // the page is closed and opened again in the middle of it
        await page.reload()
        await expect(item(page, 'qwen3:8b')).toContainText('Testing')
        await expect(item(page, 'qwen3:8b')).toContainText('⚠ Can’t use tools', { timeout: 20_000 })
        // one that cannot be reached at all
        await s.script([{ status: 500 }])
        await item(page, 'qwen3:8b').getByRole('button', { name: /^Test/ }).click()
        await expect(item(page, 'qwen3:8b')).toContainText('⚠ Didn’t answer')
        await expect(item(page, 'qwen3:8b')).toContainText('The server answered with an error; its own log may say why.')
        // typed by hand: the server does not have to know it
        await s.script([{ status: 404 }])
        await button(page, 'Add a model').click()
        await toList(page, s.at)
        await label(page, 'Find or type a model').fill('my-own:7b')
        await button(page, 'Use “my-own:7b”').click()
        await expect(page.locator('#mo-new .am-test')).toContainText('The server does not know this model')
        await expect(page.locator('#mo-new .am-test')).toContainText('You can still save it')
        await fits(page)
        await button(page, 'Save').click()
        await expect(item(page, 'my-own:7b')).toContainText('⚠ Didn’t answer')
        // and one that is not wanted after all leaves nothing
        await button(page, 'Add a model').click()
        await toList(page, s.at)
        await page.locator('#mo-new .am-list li', { hasText: 'gpt-oss:20b' }).getByRole('button').click()
        await expect(page.locator('#mo-new .am-test')).toContainText('⚠')
        await button(page, 'Don’t keep it').click()
        await expect(page.locator('#mo-list > li')).toHaveCount(3)
        expect(x.entries().map((e) => e.modelId)).toEqual(['qwen3:8b', 'my-own:7b'])
        expect(errors).toEqual([])
      } finally { await x.close(); await s.close() }
    })

    test('a model that cannot use tools is saved with a warning and cannot be picked in the nursery', async ({ page }) => {
      const x = await modelsWorld({ alive: false }), s = await modelServer(noTools)
      const errors = errorsOf(page)
      try {
        await open(page, x.w, 'settings/models')
        await button(page, 'Add a model').click()
        await toList(page, s.at)
        await page.locator('#mo-new .am-list li', { hasText: 'llama3.2:3b' }).getByRole('button').click()
        await expect(page.locator('#mo-new .am-test')).toContainText('It answered, but did not use the tool it was given')
        await expect(page.locator('#mo-new .am-test')).toContainText('no creature can have it')
        await button(page, 'Save').click()
        await expect(item(page, 'llama3.2:3b')).toContainText('⚠ Can’t use tools')
        await page.goto(`${x.w.base}/#/nursery`)
        await page.click('#nu-start'); await page.click('#nu-next'); await page.click('#nu-next')
        const bad = page.locator('#nu-minds label', { hasText: 'llama3.2:3b' })
        await expect(bad.getByRole('radio')).toBeDisabled()
        await expect(bad).toContainText('Can’t use tools, so a creature could not remember or act with it.')
        await expect(page.locator('#nu-minds').getByRole('radio', { name: /^Claude/ })).toBeChecked()
        await fits(page)
        expect(errors).toEqual([])
      } finally { await x.close(); await s.close() }
    })

    test('nursery: one ready model is preselected; "Add a new one" returns to the same step with it picked', async ({ page }) => {
      // nobody has connected Claude, and nothing asks for it
      const x = await modelsWorld({ alive: false, login: false }), s = await modelServer(good)
      const errors = errorsOf(page)
      const births: any[] = []
      await page.route('**/api/creatures', async (r) => {
        if (r.request().method() === 'GET') return r.fulfill({ json: {} })
        births.push(r.request().postDataJSON())
        await r.fulfill({ json: { ok: true, lifeId: 1 } })
      })
      try {
        await open(page, x.w)
        const one = await saved(page, s.at)
        await ask(page, 'POST', `/api/models/${one.id}/test`, {})
        await page.click('#nu-start'); await page.click('#nu-next'); await page.click('#nu-next')
        await expect(page.locator('#nu-3 h1')).toHaveText('Which mind?')
        const minds = page.locator('#nu-minds')
        await expect(minds.getByRole('radio', { name: /^Home server/ })).toBeChecked()
        await expect(label(page, 'Awake each day, at most')).toHaveValue('240')
        await fits(page)
        await s.script(good)
        await button(page, 'Add a new one').click()
        await expect(page.locator('#nu-nav')).toBeHidden()
        await toList(page, s.at)
        await page.locator('#nu-minds .am-list li', { hasText: 'gpt-oss:20b' }).getByRole('button').click()
        await expect(page.locator('#nu-minds .am-test')).toContainText('It works')
        await label(page, 'Name').fill('Big one')
        await fits(page)
        await button(page, 'Save').click()
        await expect(page.locator('#nu-3 h1')).toHaveText('Which mind?')
        await expect(minds.getByRole('radio', { name: /^Big one/ })).toBeChecked()
        await expect(page.locator('#nu-nav')).toBeVisible()
        await label(page, 'Awake each day, at most').selectOption({ label: 'All day' })
        await page.click('#nu-next')
        await expect(page.locator('#nu-summary')).toContainText('It thinks with gpt-oss:20b, awake all day at most.')
        await page.click('#nu-next')
        const id = x.entries().find((e) => e.name === 'Big one')!.id
        await expect.poll(() => births).toEqual([{ lifespanDays: 30, mode: 'with', model: id, limit: { kind: 'time', minutesPerDay: 1440 } }])
        expect(errors).toEqual([])
      } finally { await x.close(); await s.close() }
    })

    test('the first run asks for no Claude when it thinks with another model', async ({ page }) => {
      const x = await modelsWorld({ alive: false, login: false, setupDone: false }), s = await modelServer(good)
      const errors = errorsOf(page)
      try {
        await open(page, x.w)
        await page.click('#su-next')
        await page.fill('#su-p1', PASSWORD); await page.fill('#su-p2', PASSWORD)
        await page.click('#su-next')
        await expect(page.locator('#su-claude')).toContainText('Not connected to Claude yet')
        await button(page, 'Add a new one').click()
        await toList(page, s.at)
        await page.locator('#su-minds .am-list li', { hasText: 'qwen3:8b' }).getByRole('button').click()
        await expect(page.locator('#su-minds .am-test')).toContainText('It works')
        await button(page, 'Save').click()
        await expect(page.locator('#su-claude')).toBeHidden()
        await expect(page.locator('#su-routine')).toBeHidden()
        await fits(page)
        await page.click('#su-next')
        expect(await seen(page, '#su-4')).not.toContain('Claude')
        if (size === '1440') expect(await page.evaluate(() => document.querySelector('.su-side')!.getBoundingClientRect().height >= innerHeight)).toBe(true)
        await expect(page.locator('#su-share')).toBeHidden()
        await label(page, 'Awake each day, at most').selectOption('480')
        await fits(page)
        await page.click('#su-next')
        await page.click('#su-next')
        await page.click('#su-next')
        await expect(page.locator('#su-sum')).toContainText('Thinks with qwen3:8b')
        await expect(page.locator('#su-sum')).toContainText('Awake 8 h a day at most')
        expect(await seen(page, '#su-sum')).not.toContain('%')
        await page.click('#su-next')
        await page.click('#nu-start'); await page.click('#nu-next'); await page.click('#nu-next')
        await expect(page.locator('#nu-minds').getByRole('radio', { name: /^qwen3:8b/ })).toBeChecked()
        await expect(label(page, 'Awake each day, at most')).toHaveValue('480')
        expect(errors).toEqual([])
      } finally { await x.close(); await s.close() }
    })

    test('settings: change a creature\'s model, set awake minutes per day, "from its next wake"', async ({ page }) => {
      const x = await modelsWorld(), s = await modelServer(good)
      const errors = errorsOf(page)
      try {
        await open(page, x.w, 'settings/limits')
        const m = await saved(page, s.at)
        await saved(page, s.at, { name: 'Other', modelId: 'gpt-oss:20b' })
        const card = page.locator('#mind-card')
        await expect(card).toContainText('Wren thinks with Claude.')
        await expect(page.locator('#set-claude')).toBeVisible()
        await expect(page.locator('#set-routine')).toBeVisible()
        // it is awake: the change waits, and until then it is Claude
        const end = x.m.wake()
        await button(page, 'Change its model').click()
        await card.getByRole('radio', { name: /^Home server/ }).check()
        await label(page, 'Awake each day, at most').selectOption('120')
        await fits(page)
        const put = page.waitForRequest((r) => r.method() === 'PUT')
        await button(page, 'Use this model').click()
        expect((await put).postDataJSON()).toEqual({ model: m.id, limit: { kind: 'time', minutesPerDay: 120 } })
        await expect(card).toContainText('It switches to Home server once it is asleep. Until then it has Claude.')
        await expect(card).toContainText('Wren thinks with Claude.')
        end()
        await x.m.s.settleMinds()
        await page.reload()
        await expect(card).toContainText('Wren thinks with Home server.')
        await expect(page.locator('#set-claude')).toBeHidden()
        await expect(page.locator('#set-routine')).toBeHidden()
        // now from one local model to another
        await button(page, 'Change its model').click()
        await card.getByRole('radio', { name: /^Other/ }).check()
        await button(page, 'Use this model').click()
        await expect(card.getByRole('status')).toHaveText('Saved. Wren thinks with Other from its next wake.')
        await expect(card).toContainText('Wren thinks with Other.')
        // only the minutes, where its limits are
        await page.locator('#st-schedule').click()
        await expect(page.locator('#sp-schedule')).toContainText('Awake today')
        await expect(page.locator('#q-five')).toBeHidden()
        await label(page, 'Awake each day, at most').selectOption('60')
        await button(page, 'Save the time').click()
        await expect(page.locator('#aw-msg')).toHaveText('Saved. It counts from Wren’s next wake.')
        await expect(page.locator('#lm-sum')).toContainText('Wren may be awake 1 h a day.')
        await fits(page)
        expect((await ask(page, 'GET', '/api/creature/model')).limit).toEqual({ kind: 'time', minutesPerDay: 60 })
        // the id of a model in use: said before it is saved
        await page.locator('#st-models').click()
        await item(page, 'Other').getByRole('button', { name: /^Edit/ }).click()
        await expect(page.locator('#mo-edit')).not.toContainText('may end early')
        await label(page, 'Model').fill('qwen3:8b')
        await expect(page.locator('#mo-edit')).toContainText('Wren uses this model. A wake that runs now may end early.')
        await fits(page)
        expect(errors).toEqual([])
      } finally { await x.close(); await s.close() }
    })

    test('a creature on a time limit shows awake time today, not percent of Claude', async ({ page }) => {
      const x = await modelsWorld(), s = await modelServer(good)
      const errors = errorsOf(page)
      try {
        await open(page, x.w)
        await expect(page.locator('#energy')).toContainText('%')
        const m = await saved(page, s.at)
        await ask(page, 'PUT', '/api/creature/model', { model: m.id, limit: { kind: 'time', minutesPerDay: 60 } })
        // as long as 37 minutes are counted today, that is 62 %: said in minutes
        await page.goto('about:blank')
        await page.goto(`${x.w.base}/#/now`)
        await expect(page.locator('#energy')).toContainText('Awake today')
        await expect(page.locator('#energy')).toContainText('37 min of 1 h')
        expect(await seen(page, '#energy')).not.toContain('%')
        expect(await seen(page, '#energy')).not.toMatch(/week|allowance/)
        await fits(page)
        await page.goto(`${x.w.base}/#/settings/schedule`)
        await expect(page.locator('#sp-schedule')).toContainText('37 min of 1 h')
        expect(await seen(page, '#sp-schedule')).not.toContain('%')
        await page.goto(`${x.w.base}/#/settings/limits`)
        await expect(page.locator('#sp-limits')).toContainText('Wren thinks with Home server.')
        expect(await seen(page, '#sp-limits')).not.toContain('%')
        expect(errors).toEqual([])
      } finally { await x.close(); await s.close() }
    })

    test('the model\'s name is on each creature card', async ({ page }) => {
      const w = await makeWorld({ settings: true })
      const errors = errorsOf(page)
      try {
        await society(page, {
          creatures: [
            { id: 1, creature: alive({ name: 'Wren' }), runtime: 'bare' }, { id: 2, creature: alive({ lifeId: 6, name: 'Moss' }), runtime: 'container' },
            { id: 'h1:1', host: 'h1', creature: alive({ lifeId: 7, name: 'Fern' }), runtime: 'container' },
          ],
          hosts: [{ id: 'h1', name: 'attic', url: 'https://attic.local', status: 'online', lastSeen: T0, pairedAt: T0 }],
        })
        await minds(page, { 1: { id: 'claude', name: 'Claude' }, 2: { id: 'm1', name: '<b>Home</b> server', minutes: 240 }, 'h1:1': { id: 'claude', name: 'Claude' } })
        await open(page, w, 'all')
        const card = (id: string) => page.locator(`#all-cards [data-creature="${id}"]`)
        await expect(card('1')).toContainText('Thinks withClaude')
        await expect(card('1')).toContainText('12% of the week used')
        await expect(card('2')).toContainText('Thinks with<b>Home</b> server')
        await expect(card('2')).toContainText('Awake today37 min of 4 h')
        await expect(card('2')).not.toContainText('%')
        await fits(page)
        // for one on another computer there is no control that would fail
        await page.goto(`${w.base}/#/c/h1:1/settings/limits`)
        await expect(page.locator('#mind-card')).toContainText('Another model is not possible yet for a creature on another computer.')
        await expect(button(page, 'Change its model')).toHaveCount(0)
        // the list says who uses one, not who is looked at
        await page.goto(`${w.base}/#/c/2/settings/models`)
        await expect(page.locator('#mo-sum')).toHaveText('One model is ready. Wren thinks with Claude.')
        await expect(item(page, 'Claude')).toContainText('Used by Wren')
        // its first model waits for its sleep: there is no earlier one to name
        await page.route('**/api/c/2/creature/model', (r) => r.fulfill({ json: { model: { id: 'm1', name: 'Home server' }, limit: { kind: 'time', minutesPerDay: 240 }, waiting: true, before: null } }))
        await page.goto(`${w.base}/#/c/2/settings/limits`)
        await expect(page.locator('#mind-note')).toHaveText('It gets Home server once it is asleep.')
        await expect(page.locator('#mind-say')).toBeHidden()
        // and a birth there has only Claude
        await page.goto(`${w.base}/#/nursery`)
        await page.click('#nu-start'); await page.click('#nu-next')
        await page.locator('#nu-where [data-host="h1"][data-runtime="container"]').click()
        await page.click('#nu-next')
        await expect(page.locator('#nu-minds')).toContainText('Only Claude is possible yet for a creature on another computer.')
        await expect(button(page, 'Add a new one')).toHaveCount(0)
        await expect(page.locator('#nu-minds').getByRole('radio', { name: /^Claude/ })).toBeChecked()
        expect(errors).toEqual([])
      } finally { await w.close() }
    })

    test('delete is refused while in use, and says who uses it', async ({ page }) => {
      const x = await modelsWorld(), s = await modelServer(good)
      const errors = errorsOf(page)
      try {
        await open(page, x.w, 'settings/models')
        const m = await saved(page, s.at)
        await saved(page, s.at, { name: 'Spare' })
        await ask(page, 'PUT', '/api/creature/model', { model: m.id, limit: { kind: 'time', minutesPerDay: 60 } })
        await page.reload()
        await item(page, 'Home server').getByRole('button', { name: /^Delete/ }).click()
        await expect(page.locator('#mo-del')).toContainText('Wren uses it. Give Wren another model first.')
        await expect(button(page, 'Delete it')).toHaveCount(0)
        await fits(page)
        await button(page, 'Close').click()
        // the other one by keyboard alone
        await item(page, 'Spare').getByRole('button', { name: /^Delete/ }).focus()
        await page.keyboard.press('Enter')
        await expect(page.locator('#mo-del')).toContainText('Delete Spare?')
        await expect(button(page, 'Keep it')).toBeFocused()
        await page.keyboard.press('Shift+Tab')
        await page.keyboard.press('Enter')
        await expect(item(page, 'Spare')).toHaveCount(0)
        await expect(page.locator('#mo-msg')).toHaveText('Spare is deleted.')
        expect(x.entries().map((e) => e.name)).toEqual(['Home server'])
        expect(errors).toEqual([])
      } finally { await x.close(); await s.close() }
    })

    test('a wake that failed says why on the page', async ({ page }) => {
      const x = await modelsWorld()
      try {
        const db = x.w.brain()
        db.prepare("INSERT INTO wakes (id, reason, started_at, ended_at, status) VALUES (9, 'timer', ?, ?, 'error')").run(T0 - 2 * MIN, T0 - MIN)
        db.close()
        x.w.log.append({ at: T0 - MIN, wakeId: 9, source: 'creature', type: 'model-end', payload: { type: 'end', reason: 'error', costUsd: 0, detail: '502: your model cannot be reached right now SENTINEL' } })
        x.w.log.append({ at: T0 - MIN, wakeId: 9, source: 'creature', type: 'wake-end', payload: { status: 'error', kind: 'wake' } })
        await open(page, x.w, 'story/9')
        await expect(page.locator('[data-wake="9"]')).toContainText('ended early: its model could not be reached')
        await expect(page.locator('#wake-detail')).toContainText('It ended early: its model could not be reached.')
        await fits(page)
        await page.goto(`${x.w.base}/#/now`)
        await expect(page.locator('#p-now')).toContainText('Its last wake ended early: its model could not be reached.')
        await expect(page.locator('body')).not.toContainText('SENTINEL')
      } finally { await x.close() }
    })

    test('no page text contains Pi, MCP, runner, harness or relay', async ({ page }) => {
      const x = await modelsWorld(), s = await modelServer(noTools)
      const text = async (where: string) => expect(await page.locator(where).innerText()).not.toMatch(FORBIDDEN)
      try {
        const m = await (async () => { await open(page, x.w, 'settings/models'); return saved(page, s.at) })()
        await page.reload()
        await expect(item(page, 'Home server')).toBeVisible()
        await text('#p-settings')
        await item(page, 'Home server').getByRole('button', { name: /^Edit/ }).click()
        await text('#mo-edit'); await button(page, 'Cancel').click()
        await item(page, 'Home server').getByRole('button', { name: /^Delete/ }).click()
        await text('#mo-del'); await button(page, 'Keep it').click()
        await button(page, 'Add a model').click()
        await text('#mo-new')
        await page.getByRole('radio', { name: /^Other/ }).check(); await button(page, 'Next').click()
        await text('#mo-new'); await button(page, 'Back').click()
        await toList(page, '127.0.0.1:1'); await expect(page.locator('#mo-new [role="alert"]')).toBeVisible()
        await text('#mo-new')
        await label(page, 'Address').fill(s.at); await button(page, 'See its models').click()
        await text('#mo-new')
        await page.locator('#mo-new .am-list li').first().getByRole('button').click()
        await expect(page.locator('#mo-new .am-test')).toContainText('⚠')
        await text('#mo-new'); await button(page, 'Save').click()
        await ask(page, 'PUT', '/api/creature/model', { model: m.id, limit: { kind: 'time', minutesPerDay: 60 } })
        await page.goto(`${x.w.base}/#/settings/limits`)
        await page.reload()
        await expect(page.locator('#mind-card')).toContainText('Home server')
        await button(page, 'Change its model').click()
        await text('#mind-card')
        await page.goto(`${x.w.base}/#/settings/schedule`)
        await text('#sp-schedule')
        await page.goto(`${x.w.base}/#/now`)
        await text('#energy')
        // the nursery, with nobody home
        await page.route('**/api/now', async (r) => { const res = await r.fetch(); await r.fulfill({ json: { ...(await res.json()), creature: null } }) })
        await page.goto(`${x.w.base}/#/nursery`); await page.reload()
        await page.click('#nu-start'); await page.click('#nu-next'); await page.click('#nu-next')
        await text('#nu-3')
      } finally { await x.close(); await s.close() }
    })
  })
}

test('the whole way by keyboard: a model is added without a mouse, and each step takes the focus', async ({ page }) => {
  const x = await modelsWorld(), s = await modelServer(good)
  try {
    await open(page, x.w, 'settings/models')
    await button(page, 'Add a model').focus()
    await page.keyboard.press('Enter')
    await expect(page.locator('#mo-new h2')).toBeFocused()
    await page.keyboard.press('Tab')
    await page.keyboard.press('ArrowDown') // from Claude to the next one
    await expect(page.getByRole('radio', { name: /^On my own computer/ })).toBeChecked()
    expect(await page.getByRole('radio', { name: /^On my own computer/ }).evaluate((r) => getComputedStyle(r.closest('label')!).outlineStyle)).toBe('solid')
    await page.keyboard.press('Enter')
    await expect(page.locator('#mo-new h2')).toBeFocused()
    await page.keyboard.press('Tab')
    await page.keyboard.type(s.at)
    await page.keyboard.press('Enter')
    await expect(page.locator('#mo-new h2')).toHaveText('Which model?')
    await page.keyboard.press('Tab')
    await page.keyboard.type('gpt-oss')
    await page.keyboard.press('Enter')
    await expect(page.locator('#mo-new h2')).toHaveText('Test and name it')
    await expect(page.locator('#mo-new .am-test')).toContainText('It works')
    await label(page, 'Name').press('Enter')
    await expect(item(page, 'gpt-oss:20b')).toContainText('✓ Tested today')
  } finally { await x.close(); await s.close() }
})
