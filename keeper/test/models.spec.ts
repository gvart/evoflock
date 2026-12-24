// The Models page, "Which mind?" at a birth and in the first run, and another model for a creature that lives. The web app
// runs over the real steward and relay; only what a birth starts is stood in for.
import { test, expect, type Page } from '@playwright/test'
import { makeWorld, PASSWORD, T0 } from './fixtures/seed.ts'
import { good, hanging, minds, modelServer, modelsWorld, noTools, OFFER, paidWorld } from './fixtures/models-world.ts'
import { PRICE } from './fixtures/minds.ts'
import { KeyRefused } from '../src/look.ts'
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
        await expect(page.getByRole('radio')).toHaveCount(8)
        await expect(page.locator('#mo-new')).not.toContainText(/later|soon/)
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
        await expect(key).toHaveValue('wrong') // to be corrected, not to be typed again
        await expect(page.locator('#mo-new')).toContainText('Its money is not counted, and its limit is in hours. Once it is in the list you can enter its price, and it is counted. Also set a spending limit at that service: a creature that lives outside a container could read this key.')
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
        await expect(page.locator('#nu-3')).not.toContainText('Step 1 of 4') // it counts its own steps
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
        await expect(card).toContainText('From its next wake it thinks with Home server. Until then it has Claude.')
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
        await expect(page.locator('#mind-note')).toHaveText('From its next wake it thinks with Home server.')
        await expect(page.locator('#mind-say')).toBeHidden()
        // its engine may have something else than it was given: a fact, once nothing is on its way any more
        await page.route('**/api/c/2/creature/model', (r) => r.fulfill({ json: { model: { id: 'm1', name: 'Home server' }, limit: { kind: 'time', minutesPerDay: 240 }, waiting: false, before: null } }))
        let thinks: string | null = 'other'
        await page.route('**/api/c/2/now', async (r) => { const x = await r.fetch({ url: `${w.base}/api/now` }); await r.fulfill({ json: { ...await x.json(), setupDone: true, creature: alive({ lifeId: 6, name: 'Moss' }), birth: null, day: [], paused: false, thinks } }) })
        await page.reload()
        await expect(page.locator('#mind-say')).toHaveText('Moss thinks with Home server.')
        await expect(page.locator('#mind-note')).toBeHidden()
        thinks = 'claude'
        await page.reload()
        await expect(page.locator('#mind-note')).toHaveText('By its own account it thinks with Claude now.')
        await page.goto(`${w.base}/#/c/2/settings/schedule`)
        await expect(page.locator('#q-lead')).toContainText('Wake now, a last wake and a long sleep may go over it.')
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
    for (let i = 0; i < 5; i++) await page.keyboard.press('ArrowDown') // from Claude over the four that sell models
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

// ---- what a review found
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
const HOST = { id: 'h1', name: 'attic', url: 'https://attic.local', status: 'online' as const, lastSeen: T0, pairedAt: T0 }
const two = () => [{ id: 1, creature: alive({ name: 'Wren' }), runtime: 'bare' as const }, { id: 2, creature: alive({ lifeId: 6, name: 'Moss' }), runtime: 'container' as const }]
const CLAUDE = { id: 'claude', name: 'Claude', provider: 'claude', modelId: 'claude', usedBy: [{ id: 1, name: 'Wren' }] }
const HOME = { id: 'm1', name: 'Home server', provider: 'local', modelId: 'q', deepId: null, baseUrl: 'http://192.168.1.20/v1', keyEnd: null, contextWindow: 64000, warning: null, test: { at: 1, answered: true, tools: true, error: null }, usedBy: [] }
const go = (page: Page, hash: string) => page.evaluate((h) => { location.hash = h }, hash)

test('first run: going to another step while a model is added leaves nothing stuck', async ({ page }) => {
  const x = await modelsWorld({ alive: false, login: false, setupDone: false })
  try {
    await open(page, x.w)
    await page.click('#su-next')
    await page.fill('#su-p1', PASSWORD); await page.fill('#su-p2', PASSWORD); await page.click('#su-next')
    await button(page, 'Add a new one').click()
    await expect(page.locator('#su-3')).not.toContainText('Step 1 of 4')
    await page.locator('#su-steps button', { hasText: 'Your password' }).click()
    await expect(page.locator('#su-2')).toBeVisible()
    await expect(page.locator('#su-back')).toBeVisible()
    await page.fill('#su-p1', PASSWORD); await page.fill('#su-p2', PASSWORD); await page.click('#su-next')
    await expect(page.locator('#su-minds').getByRole('radio', { name: /^Claude/ })).toBeVisible()
    await expect(page.locator('#su-claude')).toBeVisible()
    await page.locator('#su-steps button', { hasText: 'Welcome' }).click()
    await expect(page.locator('#su-back')).toBeHidden()
  } finally { await x.close() }
})

test('first run: Next pressed twice saves once and goes one step', async ({ page }) => {
  const x = await modelsWorld({ alive: false, setupDone: false })
  try {
    await open(page, x.w)
    await page.route(/\/claude$/, (r) => r.fulfill({ json: { state: 'connected', kind: 'subscription', checkedAt: T0 } }))
    const posts: string[] = []
    await page.route('**/api/setup', async (r) => { if (r.request().method() === 'POST') { posts.push(r.request().postDataJSON().step); await wait(200) } await r.continue() })
    await page.click('#su-next')
    await page.fill('#su-p1', PASSWORD); await page.fill('#su-p2', PASSWORD); await page.click('#su-next')
    await expect(page.locator('#su-minds').getByRole('radio', { name: /^Claude/ })).toBeChecked()
    await expect(page.locator('#su-claude')).toContainText('Connected')
    await page.locator('#su-next').evaluate((b: HTMLElement) => { b.click(); b.click() })
    await expect(page.locator('#su-4')).toBeVisible()
    await wait(600)
    await expect(page.locator('#su-num')).toHaveText('Step 4 of 7')
    expect(posts).toEqual(['password', 'mind'])
  } finally { await x.close() }
})

test('nursery: for another computer there is only Claude, also when a test ends or an older list comes late', async ({ page }) => {
  const w = await makeWorld({ settings: true })
  try {
    await society(page, { creatures: two(), hosts: [HOST] })
    let slow = 0, end = () => {}
    const ended = new Promise<void>((r) => { end = r })
    await page.route('**/api/models', async (r) => { await wait(slow); await r.fulfill({ json: { models: [CLAUDE, HOME] } }) })
    await page.route('**/api/models/m1/test', async (r) => { await ended; await r.fulfill({ json: { ...HOME, test: { ...HOME.test, at: Date.now() } } }) })
    await open(page, w, 'c/2/settings/models')
    await page.getByRole('button', { name: 'Test Home server' }).click()
    await go(page, '#/nursery')
    await page.click('#nu-start'); await page.click('#nu-next')
    // the list for here is still on its way when the other computer is chosen
    slow = 800
    await page.click('#nu-next'); await page.click('#nu-back')
    await page.locator('#nu-where [data-host="h1"][data-runtime="container"]').click()
    await page.click('#nu-next')
    const only = async () => {
      await expect(page.locator('#nu-minds')).toContainText('Only Claude is possible yet for a creature on another computer.')
      await expect(page.locator('#nu-minds').getByRole('radio')).toHaveCount(1)
      await expect(button(page, 'Add a new one')).toHaveCount(0)
    }
    await only(); await wait(1200); await only()
    slow = 0
    await page.locator('#nu-minds').getByRole('radio').focus()
    end()
    await wait(600)
    await only()
    await expect(page.locator('#nu-minds').getByRole('radio')).toBeFocused()
  } finally { await w.close() }
})

test('a model is saved once, however often Enter is pressed', async ({ page }) => {
  const x = await modelsWorld(), s = await modelServer(good)
  try {
    await open(page, x.w, 'settings/models')
    await page.route('**/api/models', async (r) => { if (r.request().method() === 'POST') await wait(300); await r.continue() })
    await button(page, 'Add a model').click()
    await toList(page, s.at)
    const f = label(page, 'Find or type a model')
    await f.fill('qwen3:8b'); await f.press('Enter'); await f.press('Enter')
    await expect(page.locator('#mo-new .am-test')).toContainText('It works')
    expect(x.entries().map((e) => e.modelId)).toEqual(['qwen3:8b'])
  } finally { await x.close(); await s.close() }
})

test('settings: another creature is looked at while a model is added or a change is saved', async ({ page }) => {
  const w = await makeWorld({ settings: true })
  try {
    await society(page, { creatures: two(), hosts: [] })
    await minds(page, { 1: { id: 'claude', name: 'Claude' }, 2: { id: 'claude', name: 'Claude' } })
    await page.route('**/api/models', (r) => r.fulfill({ json: { models: [CLAUDE, HOME] } }))
    await open(page, w, 'c/2/settings/limits')
    await button(page, 'Change its model').click()
    await button(page, 'Add a new one').click()
    await expect(page.locator('#mind-acts')).toBeHidden()
    await go(page, '#/c/1/settings/limits')
    await expect(page.locator('#mind-say')).toHaveText('Wren thinks with Claude.')
    await button(page, 'Change its model').click()
    await expect(button(page, 'Use this model')).toBeVisible()
    await expect(page.locator('#mind-keep')).toBeVisible()
    // Wren gets one; before it is saved, Moss is looked at
    let end = () => {}
    const held = new Promise<void>((r) => { end = r })
    await page.route('**/api/c/1/creature/model', async (r) => {
      if (r.request().method() !== 'PUT') return r.fallback()
      await held
      await r.fulfill({ json: { ok: true } })
    })
    await page.locator('#mind-card').getByRole('radio', { name: /^Home server/ }).check()
    await button(page, 'Use this model').click()
    await go(page, '#/c/2/settings/limits')
    await expect(page.locator('#mind-say')).toHaveText('Moss thinks with Claude.')
    end()
    await expect(page.locator('#mind-msg')).toHaveText('Saved. Wren thinks with Home server from its next wake.')
    await expect(page.locator('#mind-say')).toHaveText('Moss thinks with Claude.')
  } finally { await w.close() }
})

test('nursery: left while a model is added, it comes back with its choices and its buttons', async ({ page }) => {
  const x = await modelsWorld({ alive: false, login: false })
  try {
    await page.route('**/api/models', async (r) => { await wait(600); await r.continue() })
    await open(page, x.w)
    await page.click('#nu-start'); await page.click('#nu-next'); await page.click('#nu-next')
    await button(page, 'Add a new one').click()
    await go(page, '#/settings/models')
    await expect(page.locator('#sp-models')).toBeVisible()
    await go(page, '#/nursery')
    await expect(page.locator('#nu-minds').getByRole('radio', { name: /^Claude/ }).last()).toBeVisible()
    await wait(900)
    await expect(page.locator('#nu-minds .mo-step')).toHaveCount(0)
    await expect(page.locator('#nu-nav')).toBeVisible()
  } finally { await x.close() }
})

test('nursery: steps that were left do not come back over the choices when their answer arrives', async ({ page }) => {
  const x = await modelsWorld({ alive: false, login: false }), s = await modelServer(good)
  try {
    let end = () => {}
    const held = new Promise<void>((r) => { end = r })
    await page.route('**/api/models/look', async (r) => { await held; await r.continue() })
    await open(page, x.w)
    await page.click('#nu-start'); await page.click('#nu-next'); await page.click('#nu-next')
    await button(page, 'Add a new one').click()
    await toList(page, s.at)
    await go(page, '#/settings/models')
    await expect(page.locator('#sp-models')).toBeVisible()
    await go(page, '#/nursery')
    await expect(page.locator('#nu-minds .opts[aria-label="Which mind?"]')).toBeVisible()
    end()
    await wait(600)
    await expect(page.locator('#nu-minds .mo-step')).toHaveCount(0)
    await expect(page.locator('#nu-nav')).toBeVisible()
  } finally { await x.close(); await s.close() }
})

test('a new key is kept in the form until it is saved', async ({ page }) => {
  const x = await modelsWorld(), s = await modelServer(good)
  try {
    await open(page, x.w, 'settings/models')
    await saved(page, s.at, { key: 'old-key-1111' })
    await page.reload()
    await page.getByRole('button', { name: 'Edit Home server' }).click()
    const e = page.locator('#mo-edit'), save = e.getByRole('button', { name: 'Save' })
    await label(page, 'Key').fill('new-key-2222'); await label(page, 'Name').fill('')
    await save.click()
    await expect(e.getByRole('alert')).toContainText('It needs a name')
    await label(page, 'Name').fill('Cellar')
    // and the line breaks once
    await page.route('**/api/models/m*', (r) => r.abort(), { times: 1 })
    await save.click()
    await expect(e.getByRole('alert')).toContainText('did not answer')
    await save.click()
    await expect(page.locator('#mo-msg')).toHaveText('Saved.')
    expect(x.entries().map((m) => [m.name, m.keyEnd])).toEqual([['Cellar', '2222']])
  } finally { await x.close(); await s.close() }
})

test('Test pressed on the keyboard keeps the focus at its model', async ({ page }) => {
  const x = await modelsWorld(), s = await modelServer(hanging(1500))
  try {
    await open(page, x.w, 'settings/models')
    await saved(page, s.at)
    await page.reload()
    await page.getByRole('button', { name: 'Test Home server' }).focus()
    await page.keyboard.press('Enter')
    await expect(item(page, 'Home server')).toContainText('Testing…')
    await expect(page.getByRole('button', { name: 'Edit Home server' })).toBeFocused() // Test waits for its end
    await expect(item(page, 'Home server')).toContainText('⚠', { timeout: 20_000 })
    await expect(page.getByRole('button', { name: 'Edit Home server' })).toBeFocused()
  } finally { await x.close(); await s.close() }
})

test('a list that comes late does not draw over the steps of adding one', async ({ page }) => {
  const x = await modelsWorld({ alive: false, login: false }), s = await modelServer(good)
  const errors = errorsOf(page)
  try {
    let end = () => {}
    const held = new Promise<void>((r) => { end = r })
    await open(page, x.w)
    await page.click('#nu-start'); await page.click('#nu-next'); await page.click('#nu-next')
    await expect(button(page, 'Add a new one')).toBeVisible()
    // the choices are read again while they are shown
    await page.route('**/api/models', async (r) => { await held; await r.continue() }, { times: 1 })
    await page.click('#nu-back'); await page.click('#nu-next')
    await button(page, 'Add a new one').click()
    await expect(page.locator('#nu-minds .mo-step')).toBeVisible()
    end()
    await wait(600)
    await expect(page.locator('#nu-minds .mo-step')).toBeVisible()
    await expect(page.locator('#nu-minds .opts[aria-label="Which mind?"]')).toHaveCount(0)
    // and left again, the choices and the buttons are back
    await button(page, 'Cancel').click()
    await expect(page.locator('#nu-minds .opts[aria-label="Which mind?"]')).toBeVisible()
    await expect(page.locator('#nu-nav')).toBeVisible()
    expect(errors).toEqual([])
  } finally { await x.close(); await s.close() }
})

test('a choice that can no longer be had gives the focus to the next one that can', async ({ page }) => {
  const w = await makeWorld({ settings: true })
  try {
    await society(page, { creatures: two(), hosts: [HOST] })
    let end = () => {}, now: object = HOME
    const ended = new Promise<void>((r) => { end = r })
    await page.route('**/api/models', (r) => r.fulfill({ json: { models: [CLAUDE, now] } }))
    await page.route('**/api/models/m1/test', async (r) => { await ended; now = { ...HOME, test: { at: Date.now(), answered: false, tools: false, error: 'the server is off' } }; await r.fulfill({ json: now }) })
    await open(page, w, 'c/2/settings/models')
    await page.getByRole('button', { name: 'Test Home server' }).click()
    await go(page, '#/nursery')
    await page.click('#nu-start'); await page.click('#nu-next'); await page.click('#nu-next')
    const minds = page.locator('#nu-minds'), home = minds.getByRole('radio', { name: /^Home server/ })
    await home.focus()
    end()
    await expect(home).toBeDisabled()
    await expect(minds.getByRole('radio', { name: /^Claude/ })).toBeFocused()
  } finally { await w.close() }
})

// ---- paid models
const PLAIN = { name: 'Paid', provider: 'openrouter', modelId: 'z/plain', key: 'sk-or-SENTINEL-key-4321', money: { price: PRICE, day: 2, week: 10 } }
const paidOne = (page: Page, over: object = {}) => ask(page, 'POST', '/api/models', { ...PLAIN, ...over })
const share = (day: number | null = null, week: number | null = null) => ({ kind: 'money', day, week })
const give = (page: Page, model: string, limit: object = share()) => ask(page, 'PUT', '/api/creature/model', { model, limit })
/** From the list to the price of the first model. */
async function toPrice(page: Page, model = 'z/plain') {
  await page.getByRole('radio', { name: /^OpenRouter/ }).check()
  await button(page, 'Next').click()
  await label(page, 'API key').fill('sk-or-SENTINEL-key-4321')
  await button(page, 'See its models').click()
  await button(page, model).click()
}
const WORDS = /\brelay\b|\bPi\b|\bpi\b|\bMCP\b|\brunner\b|\bharness\b|\bAPI\b(?! key)|counts money yet/i

for (const [size, viewport] of [['1440', { width: 1440, height: 900 }], ['375', { width: 375, height: 812 }]] as const) {
  test.describe(`paid, ${size}`, () => {
    test.use({ viewport })

    test('add OpenRouter: key, model, price filled in, limits, test, saved; the page never gets the key back', async ({ page }) => {
      const x = await paidWorld()
      const errors = errorsOf(page)
      const answers: string[] = []
      page.on('response', async (r) => { if (/\/api\/models/.test(r.url())) answers.push(await r.text().catch(() => '')) })
      try {
        await open(page, x.w, 'settings/models')
        await button(page, 'Add a model').click()
        const box = page.locator('#mo-new')
        await page.getByRole('radio', { name: /^OpenRouter/ }).check()
        await button(page, 'Next').click()
        await expect(box).toContainText('Step 2 of 6')
        await expect(label(page, 'Address')).toHaveCount(0)
        await expect(label(page, 'API key')).toHaveAttribute('type', 'password')
        await button(page, 'See its models').click()
        await expect(box.getByRole('alert')).toHaveText('Enter the key first.')
        await label(page, 'API key').fill('sk-or-SENTINEL-key-4321')
        await button(page, 'See its models').click()
        await expect(box.locator('.am-list li')).toHaveCount(OFFER.length)
        await button(page, 'z/plain').click()
        await expect(box.locator('h2')).toHaveText('What does it cost?')
        await expect(box).toContainText('Step 4 of 6')
        await expect(box).toContainText('We filled this in from a list. Please compare it with the provider’s page')
        await expect(box.getByRole('link', { name: /provider’s page/ })).toHaveAttribute('href', 'https://openrouter.ai/z/plain')
        await expect(box).toContainText('in dollars per million tokens, as on their page')
        for (const [name, value] of [['Reading', '2.00'], ['Reading again', '0.10'], ['Storing to read again', '2.50'], ['Writing', '10.00']]) await expect(label(page, name!)).toHaveValue(value!)
        await fits(page)
        expect(x.entries()).toEqual([]) // nothing is saved before its limits are known
        await button(page, 'This price is right').click()
        await expect(box.locator('h2')).toHaveText('How much may it spend?')
        await expect(box).toContainText('Step 5 of 6')
        // two answers can cost $2.24
        await expect(label(page, 'A day')).toHaveValue('3.00')
        await expect(label(page, 'A week')).toHaveValue('15.00')
        await expect(box).toContainText('All creatures with this model share this. It stops a little before the limit: one answer can cost up to $1.12, and we never start one that might not fit.')
        await expect(box).toContainText('Also set a limit at OpenRouter')
        await expect(box).toContainText('If a price here is wrong, that one still protects you.')
        await label(page, 'A day').fill('2')
        await label(page, 'A week').fill('10')
        await fits(page)
        const sent = page.waitForRequest((q) => q.method() === 'POST' && q.url().endsWith('/api/models'))
        await button(page, 'Next').click()
        expect((await sent).postDataJSON()).toEqual({ name: 'z/plain', provider: 'openrouter', modelId: 'z/plain', key: 'sk-or-SENTINEL-key-4321', money: { price: PRICE, day: 2, week: 10 } })
        await expect(box.locator('h2')).toHaveText('Test and name it')
        await expect(box).toContainText('Step 6 of 6')
        await expect(box.locator('.am-test')).toContainText('This makes one short paid call.')
        expect(x.paid.fake.requests.filter((q) => q.method === 'POST')).toEqual([]) // it is not made unasked
        await fits(page)
        await button(page, 'Test it').click()
        await expect(box.locator('.am-test')).toContainText('It works')
        await label(page, 'Name').fill('Clever')
        await button(page, 'Save').click()
        const li = item(page, 'Clever')
        await expect(li).toContainText('✓ Tested today')
        await expect(li).toContainText('z/plain · OpenRouter')
        await expect(li).toContainText(/Spent today \$0\.\d\d of \$2\.00 · this week \$0\.\d\d of \$10\.00/)
        await expect(li).not.toContainText('$0.00') // the test was paid for
        await fits(page)
        await li.getByRole('button', { name: /^Edit/ }).click()
        await expect(label(page, 'API key')).toHaveValue('')
        await expect(page.locator('#mo-edit')).toContainText('It ends in 4321.')
        await expect(label(page, 'Address')).toHaveCount(0)
        expect(await page.evaluate(() => document.documentElement.outerHTML + location.href + JSON.stringify([{ ...localStorage }, { ...sessionStorage }]))).not.toContain('SENTINEL')
        expect(answers.join()).not.toContain('SENTINEL')
        expect(errors).toEqual([])
      } finally { await x.close() }
    })

    test('OpenAI, Gemini and Claude with an API key: each with its own page for prices and for limits, and saved', async ({ page }) => {
      const x = await paidWorld()
      const errors = errorsOf(page)
      try {
        await page.route(/\/api\/models\/look$/, (r) => r.fulfill({ json: { models: [{ id: 'z/plain', contextWindow: 128_000 }] } }))
        await open(page, x.w, 'settings/models')
        for (const [who, provider, place, prices, limits] of [
          [/^OpenAI/, 'openai', 'OpenAI', 'https://developers.openai.com/api/docs/pricing', 'https://platform.openai.com/settings/organization/limits'],
          [/^Gemini/, 'gemini', 'Google', 'https://aistudio.google.com/docs/pricing', 'https://aistudio.google.com/spend'],
          [/^Claude with an API key/, 'anthropic', 'Anthropic', 'https://platform.claude.com/docs/en/about-claude/pricing', 'https://platform.claude.com/spending/spend-limits'],
        ] as const) {
          await button(page, 'Add a model').click()
          const box = page.locator('#mo-new')
          await fits(page)
          await page.getByRole('radio', { name: who }).check()
          await button(page, 'Next').click()
          await expect(box).toContainText(`You get it from ${place}.`)
          await label(page, 'API key').fill('sk-or-SENTINEL-key-4321')
          await button(page, 'See its models').click()
          await button(page, 'z/plain').click()
          await expect(box.getByRole('link', { name: /provider’s page/ })).toHaveAttribute('href', prices)
          await button(page, 'This price is right').click()
          await expect(box.getByRole('link', { name: `limit at ${place}` })).toHaveAttribute('href', limits)
          await expect(box.getByText('If your key is on Google’s free plan, less is charged than we count.')).toHaveCount(provider === 'gemini' ? 1 : 0)
          expect(await box.innerText()).not.toMatch(WORDS)
          await fits(page)
          await button(page, 'Next').click()
          await expect(box.locator('h2')).toHaveText('Test and name it')
          await label(page, 'Name').fill(`My ${place}`)
          await button(page, 'Save').click()
          await expect(item(page, `My ${place}`)).toContainText(`z/plain · ${place}`)
          expect(x.entries().at(-1)).toMatchObject({ provider, modelId: 'z/plain', keyEnd: '4321' })
        }
        expect(errors).toEqual([])
      } finally { await x.close() }
    })

    test('without a price it asks for hours, and says that money is not counted', async ({ page }) => {
      const x = await paidWorld()
      const errors = errorsOf(page)
      try {
        await open(page, x.w, 'settings/models')
        await button(page, 'Add a model').click()
        await toPrice(page)
        await button(page, 'I don’t know the price').click()
        const box = page.locator('#mo-new')
        await expect(box).toContainText('This model gets a limit in hours, and its money is not counted.')
        await expect(box.getByRole('link', { name: /OpenRouter/ })).toHaveAttribute('href', 'https://openrouter.ai/settings/keys')
        await fits(page)
        await button(page, 'Back').click()
        await expect(label(page, 'Writing')).toHaveValue('10.00')
        await button(page, 'I don’t know the price').click()
        await button(page, 'Go on without a price').click()
        await button(page, 'Save').click()
        const li = item(page, 'z/plain')
        await expect(li).toContainText('Its money is not counted. The limit is in hours.')
        await expect(li).not.toContainText('$')
        expect(x.entries()[0]!.money).toBeUndefined()
        await page.goto(`${x.w.base}/#/settings/limits`)
        await button(page, 'Change its model').click()
        await page.locator('#mind-card').getByRole('radio', { name: /^z\/plain/ }).check()
        await expect(label(page, 'Awake each day, at most')).toBeVisible()
        // one without a fixed price can have no other limit
        await page.goto(`${x.w.base}/#/settings/models`)
        await button(page, 'Add a model').click()
        await toPrice(page, 'z/auto')
        await expect(box).toContainText('This model has no fixed price, so its money cannot be counted.')
        await expect(label(page, 'Reading')).toHaveCount(0)
        await expect(button(page, 'This price is right')).toHaveCount(0)
        // and [Count its money] opens the price step for the first one
        await button(page, 'Back').click(); await button(page, 'Back').click(); await button(page, 'Back').click(); await button(page, 'Cancel').click()
        await li.getByRole('button', { name: /^Count its money/ }).click()
        await expect(li.locator('h2')).toHaveText('What does it cost?')
        await expect(label(page, 'Reading')).toHaveValue('2.00')
        await button(page, 'This price is right').click()
        await label(page, 'A day').fill('2'); await label(page, 'A week').fill('10')
        await fits(page)
        await button(page, 'Save the limits').click()
        await expect(li).toContainText('Spent today $0.00 of $2.00 · this week $0.00 of $10.00')
        expect(x.entries()[0]!.money).toMatchObject({ price: PRICE, day: 2, week: 10 })
        expect(errors).toEqual([])
      } finally { await x.close() }
    })

    test('a limit under one answer is refused beside the field, with the amount', async ({ page }) => {
      const x = await paidWorld()
      try {
        await open(page, x.w, 'settings/models')
        await button(page, 'Add a model').click()
        await toPrice(page)
        // a price that is none is said where it is typed
        await label(page, 'Writing').fill('10,00')
        await button(page, 'This price is right').click()
        await expect(label(page, 'Writing')).toHaveAttribute('aria-invalid', 'true')
        await expect(page.locator('#mo-new')).toContainText('Enter an amount in dollars, such as 2.50.')
        await label(page, 'Writing').fill('20')
        await button(page, 'This price is right').click()
        await expect(page.locator('#mo-new')).toContainText('one answer can cost up to $1.28')
        await label(page, 'A day').fill('1')
        await button(page, 'Next').click()
        const day = label(page, 'A day')
        await expect(day).toHaveAttribute('aria-invalid', 'true')
        await expect(day).toBeFocused()
        await expect(day).toHaveAccessibleDescription(/One answer from this model can cost up to \$1\.28\. The daily limit must be at least that\./)
        await fits(page)
        expect(x.entries()).toEqual([])
        await day.fill('2'); await label(page, 'A week').fill('1')
        await button(page, 'Next').click()
        await expect(label(page, 'A week')).toHaveAttribute('aria-invalid', 'true')
        await expect(day).not.toHaveAttribute('aria-invalid', 'true')
        await expect(label(page, 'A week')).toHaveAccessibleDescription(/must be at least the one for a day/)
      } finally { await x.close() }
    })

    test('Claude to a paid model and back asks for the right limit in the same step', async ({ page }) => {
      const x = await paidWorld(), s = await modelServer(good)
      const errors = errorsOf(page)
      try {
        await open(page, x.w, 'settings/limits')
        const m = await paidOne(page)
        const home = await saved(page, s.at)
        const card = page.locator('#mind-card')
        const minutes = label(page, 'Awake each day, at most'), all = card.getByRole('radio', { name: /^Up to all of it/ }), most = card.getByRole('radio', { name: /^At most/ })
        const use = async () => { const put = page.waitForRequest((r) => r.method() === 'PUT'); await button(page, 'Use this model').click(); const b = (await put).postDataJSON(); await expect(button(page, 'Change its model')).toBeVisible(); return b }
        await button(page, 'Change its model').click()
        await card.getByRole('radio', { name: /^Home server/ }).check()
        await minutes.selectOption('120')
        expect(await use()).toEqual({ model: home.id, limit: { kind: 'time', minutesPerDay: 120 } })
        // to money: no hours, and all of it unless something else is said
        await button(page, 'Change its model').click()
        await card.getByRole('radio', { name: /^Paid/ }).check()
        await expect(minutes).toHaveCount(0)
        await expect(all).toBeChecked()
        await expect(card).toContainText('$2.00 a day and $10.00 a week, shared by all creatures with this model.')
        await most.check()
        await button(page, 'Use this model').click()
        await expect(page.locator('#mind-msg')).toContainText('Enter an amount in dollars, such as 2.50.')
        // less than one answer: refused in the server's words, with one full stop
        await label(page, 'A day').fill('0.50')
        await button(page, 'Use this model').click()
        await expect(page.locator('#mind-msg')).toHaveText('Not changed: One answer from this model can cost up to $1.12. A limit must be at least that.')
        await label(page, 'A day').fill('1.50')
        await label(page, 'A week').fill('4')
        await fits(page)
        expect(await use()).toEqual({ model: m.id, limit: share(1.5, 4) })
        // the same model again: what it has now
        await button(page, 'Change its model').click()
        await expect(most).toBeChecked()
        await expect(label(page, 'A day')).toHaveValue('1.50')
        // back to hours: neither the amount nor the old hours are taken over
        await card.getByRole('radio', { name: /^Home server/ }).check()
        await expect(minutes).toHaveValue('240')
        expect(await use()).toEqual({ model: home.id, limit: { kind: 'time', minutesPerDay: 240 } })
        await button(page, 'Change its model').click()
        await card.getByRole('radio', { name: /^Paid/ }).check()
        await expect(all).toBeChecked()
        await card.getByRole('radio', { name: /^Claude/ }).check()
        await expect(card.getByText('Up to all of it')).toHaveCount(0)
        expect(await use()).toEqual({ model: 'claude', limit: { kind: 'usage' } })
        await expect(card).toContainText('Wren thinks with Claude')
        expect(errors).toEqual([])
      } finally { await x.close(); await s.close() }
    })

    test('spent, left and held add up to the limit, also while a call runs', async ({ page }) => {
      const x = await paidWorld()
      const errors = errorsOf(page)
      try {
        await open(page, x.w, 'settings/models')
        const m = await paidOne(page)
        await give(page, m.id)
        const li = item(page, 'Paid')
        const look = async () => { await page.reload(); await expect(li).toBeVisible() }
        x.spent(m.id, 0.42)
        await look()
        await expect(li).toContainText('Spent today $0.42 of $2.00 · this week $0.42 of $10.00')
        await expect(li).toContainText('$1.58 is left today.')
        const end = x.spent(m.id, 1, 'open')
        await look()
        await expect(li).toContainText('Spent today $1.42 of $2.00')
        await expect(li).toContainText('$0.58 is left today.')
        await expect(li).not.toContainText('Used up') // the call may cost far less
        end()
        // its life ends in 3 hours, or late today: 0.36 less what a shorter answer costs, at most a quarter of the day
        x.ends(Math.min(Date.now() + 3 * 3_600_000, new Date().setHours(23, 59, 0, 0)))
        await look()
        const text = await li.innerText()
        const [, spent, held, left] = [/x?/, /Spent today \$([\d.]+)/, /\$([\d.]+) is kept for Wren’s last wake/, /\$([\d.]+) is left today/].map((q) => Number(q.exec(text)?.[1]))
        expect(Math.round((spent! + held! + left!) * 100)).toBe(200)
        expect(held).toBeGreaterThan(0)
        await fits(page)
        // a broken answer, and all of it gone
        x.spent(m.id, 0.72, 'broken'); x.spent(m.id, 0.4)
        await look()
        await expect(li).toContainText('$0.72 of this is for answers that broke off; the real cost may be lower.')
        await expect(li).toContainText('Used up for today. More at midnight.')
        await expect(li.getByRole('button', { name: /^Raise the limit/ })).toBeVisible()
        await fits(page)
        // the week has less than the day
        await ask(page, 'PATCH', `/api/models/${m.id}`, { money: { day: 3, week: 3 } })
        x.ends(Date.now() + 60 * 86_400_000)
        await look()
        await expect(li).toContainText('$1.46 is left today.')
        // and when nobody can say, nothing is claimed
        x.paid.away.now = true
        await look()
        await expect(li).toContainText('What was spent is not known right now.')
        expect(await li.innerText()).not.toMatch(/\$0(\.00)?\b|left|Spent today/)
        await page.goto(`${x.w.base}/#/now`)
        await expect(page.locator('#energy')).toContainText('not known right now')
        expect(await seen(page, '#energy')).not.toContain('$')
        expect(errors).toEqual([])
      } finally { await x.close() }
    })

    test('wake now without money offers to raise the limit; after raising, it wakes', async ({ page }) => {
      const x = await paidWorld()
      const errors = errorsOf(page)
      try {
        await open(page, x.w, 'settings/limits')
        const m = await paidOne(page)
        await give(page, m.id, share(1.5, 5))
        await page.reload()
        x.spent(m.id, 1.3)
        const raise = page.locator('#ctl-raise'), msg = page.locator('#ctl-msg')
        await button(page, 'Wake it now').click()
        await expect(msg).toHaveText('The money for today is used up.')
        await fits(page)
        // it is its own share that is gone, and that is what is raised
        await raise.click()
        await expect(page.locator('#sp-schedule')).toContainText('Spent today$1.30 of $1.50')
        await expect(page.locator('#sp-schedule')).toContainText('Used up for today. More at midnight.')
        await page.locator('#aw-box').getByRole('radio', { name: /^Up to all of it/ }).check()
        await button(page, 'Save its limit').click()
        await expect(page.locator('#aw-msg')).toHaveText('Saved. It counts from Wren’s next wake.')
        await fits(page)
        expect((await ask(page, 'GET', '/api/creature/model')).limit).toEqual(share())
        // and now that of the model
        x.spent(m.id, 0.5)
        await page.goto(`${x.w.base}/#/settings/limits`)
        await button(page, 'Wake it now').click()
        await expect(msg).toHaveText('The money for today is used up.')
        await raise.click()
        await expect(label(page, 'A day')).toBeFocused()
        await label(page, 'A day').fill('4')
        await fits(page)
        const patch = page.waitForRequest((r) => r.method() === 'PATCH')
        await button(page, 'Save the limits').click()
        expect((await patch).postDataJSON()).toEqual({ money: { day: 4, week: 10 } }) // never the price
        await expect(item(page, 'Paid')).toContainText('of $4.00')
        await page.goto(`${x.w.base}/#/settings/limits`)
        await button(page, 'Wake it now').click()
        await expect(msg).toHaveText('It wakes within a minute.')
        await expect(raise).toBeHidden()
        // without the count it is not said that it is used up
        x.paid.away.now = true
        await button(page, 'Wake it now').click()
        await expect(msg).toContainText('what was spent cannot be read at the moment')
        await expect(raise).toBeHidden()
        expect(errors.filter((e) => !/503/.test(e))).toEqual([])
      } finally { await x.close() }
    })

    test('"counts money yet" is nowhere; no forbidden word is on any step', async ({ page }) => {
      const x = await paidWorld()
      const clean = async (where: string) => expect((await page.locator(where).innerText()).replace(/in dollars per million tokens|Above how many tokens|above [\d,]+ tokens|in tokens|, in tokens/gi, '')).not.toMatch(new RegExp(`${WORDS.source}|token`, 'i'))
      try {
        await open(page, x.w, 'settings/models')
        await button(page, 'Add a model').click()
        await clean('#mo-new')
        await page.getByRole('radio', { name: /^Other/ }).check(); await button(page, 'Next').click(); await clean('#mo-new'); await button(page, 'Back').click()
        await page.getByRole('radio', { name: /^OpenRouter/ }).check(); await button(page, 'Next').click(); await clean('#mo-new')
        await label(page, 'API key').fill('k'); await button(page, 'See its models').click(); await clean('#mo-new')
        await button(page, 'z/dear').click()
        await page.locator('#mo-new summary').click()
        await clean('#mo-new')
        await expect(page.locator('#mo-new')).toContainText('Long texts cost more: above 272,000 tokens, reading $4.00 and writing $75.00')
        await fits(page)
        await button(page, 'I don’t know the price').click(); await clean('#mo-new'); await button(page, 'Back').click()
        await button(page, 'This price is right').click(); await clean('#mo-new')
        await button(page, 'Next').click()
        await page.locator('#mo-new summary').click(); await clean('#mo-new')
        await fits(page)
        await button(page, 'Save').click()
        const [m] = x.entries()
        await give(page, m!.id)
        x.ends(Date.now() + 3 * 3_600_000)
        x.spent(m!.id, 1.2, 'broken'); x.spent(m!.id, 5)
        await page.reload(); await expect(item(page, 'z/dear')).toContainText('Used up')
        for (const b of ['Test', 'Limits', 'Price', 'Edit', 'Delete']) { await item(page, 'z/dear').getByRole('button', { name: `${b} z/dear`, exact: true }).click(); await clean('#sp-models'); await fits(page) }
        for (const [hash, where] of [['settings/schedule', '#sp-schedule'], ['settings/limits', '#sp-limits'], ['now', '#p-now']]) { await page.goto(`${x.w.base}/#/${hash}`); await expect(page.locator(where!)).toBeVisible(); await clean(where!); await fits(page) }
        await page.goto(`${x.w.base}/#/settings/limits`)
        await button(page, 'Change its model').click()
        await clean('#mind-card'); await fits(page)
      } finally { await x.close() }
    })
  })
}

test.describe('paid, 375 by keyboard', () => {
  test.use({ viewport: { width: 375, height: 812 } })
  test('375 px wide, by keyboard only, and with a screen reader\'s names', async ({ page }) => {
    const x = await paidWorld()
    const press = async (...keys: string[]) => { for (const k of keys) await page.keyboard.press(k) }
    const h = page.locator('#mo-new h2')
    try {
      await open(page, x.w, 'settings/models')
      await button(page, 'Add a model').focus()
      await press('Enter'); await expect(h).toBeFocused()
      await press('Tab', 'ArrowDown'); await expect(page.getByRole('radio', { name: /^OpenRouter/ })).toBeChecked()
      await press('Enter'); await expect(h).toHaveText('What is your key?'); await expect(h).toBeFocused()
      await press('Tab'); await page.keyboard.type('sk-or-SENTINEL-key-4321'); await press('Enter')
      await expect(h).toHaveText('Which model?')
      await press('Tab'); await page.keyboard.type('z/plain'); await press('Enter')
      await expect(h).toHaveText('What does it cost?'); await expect(h).toBeFocused()
      await press('Tab'); await expect(page.locator('#mo-new').getByRole('link', { name: /provider’s page/ })).toBeFocused()
      for (const name of ['Reading', 'Reading again', 'Storing to read again', 'Writing']) {
        await press('Tab')
        const i = page.locator('#mo-new').getByRole('textbox', { name, exact: true })
        await expect(i).toBeFocused()
        await expect(i).toHaveAccessibleDescription(/in dollars per million tokens/)
      }
      await press('Enter'); await expect(h).toHaveText('How much may it spend?'); await expect(h).toBeFocused()
      await press('Tab'); await expect(page.getByRole('textbox', { name: 'A day', exact: true })).toBeFocused()
      await expect(page.getByRole('textbox', { name: 'A day', exact: true })).toHaveAccessibleDescription(/in dollars/)
      await press('Enter'); await expect(h).toHaveText('Test and name it')
      await press('Tab'); await expect(button(page, 'Test it')).toBeFocused()
      await press('Enter'); await expect(page.locator('#mo-new').getByRole('status')).toContainText('It works')
      await label(page, 'Name').press('Enter')
      await expect(item(page, 'z/plain')).toContainText('Spent today')
      await page.getByRole('button', { name: 'Limits z/plain' }).focus()
      await press('Enter'); await expect(label(page, 'A day')).toBeFocused()
      await button(page, 'Cancel').focus(); await press('Enter')
      await expect(page.getByRole('button', { name: 'Limits z/plain' })).toBeFocused()
      await fits(page)
    } finally { await x.close() }
  })
})

test('a price is confirmed only by the one who saw it: a rise is told, an old form is refused and filled again', async ({ page }) => {
  const x = await paidWorld()
  const dear = { ...PRICE, output: 12 }
  try {
    await open(page, x.w, 'settings/models')
    const m = await paidOne(page)
    await give(page, m.id, share(1.12, null))
    await page.reload()
    const li = item(page, 'Paid')
    await li.getByRole('button', { name: /^Price/ }).click()
    // it rises while the form is open
    x.m.listed.now = [{ id: 'z/plain', contextWindow: 128_000, price: dear }]
    await x.m.s.readPrices()
    await button(page, 'This price is right').click()
    await expect(li.locator('[role="alert"]')).toContainText('The price changed in the meantime. Please look at it again.')
    await expect(label(page, 'Writing')).toHaveValue('12.00')
    await expect(li).toContainText('The price list changed. The higher price counts until you confirm it.')
    // its share no longer fits one answer
    await expect(li).toContainText('Wren’s share of $1.12 a day is less than one answer can cost, $1.16, so it may stop early.')
    const n = x.entries()[0]!.money!
    expect([n.confirm, n.price.output]).toEqual([true, 12])
    const patch = page.waitForRequest((r) => r.method() === 'PATCH')
    await button(page, 'This price is right').click()
    expect((await patch).postDataJSON()).toEqual({ money: { price: dear, priceMark: expect.stringMatching(/^[0-9a-f]{16}$/) } })
    await expect(li).not.toContainText('The price list changed')
    expect(x.entries()[0]!.money!.confirm).toBeUndefined()
    // a price that nobody looked at for a month
    const file = `${x.m.models}/models.json`
    const { readFileSync, writeFileSync } = await import('node:fs')
    const old = new Date(Date.now() - 31 * 86_400_000)
    writeFileSync(file, readFileSync(file, 'utf8').replace(/"checkedAt": \d+/, `"checkedAt": ${old.getTime()}`))
    await page.reload()
    await expect(li).toContainText(/You checked this price on \d+ \w+\. Is it still right\?/)
    await expect(li.getByRole('link', { name: /Compare/ })).toHaveAttribute('href', 'https://openrouter.ai/z/plain')
    // a new name confirms nothing
    await li.getByRole('button', { name: /^Edit/ }).click()
    await label(page, 'Name').fill('Renamed')
    const named = page.waitForRequest((r) => r.method() === 'PATCH')
    await button(page, 'Save').click()
    expect((await named).postDataJSON()).toEqual({ name: 'Renamed' })
    await expect(item(page, 'Renamed')).toContainText('Is it still right?')
  } finally { await x.close() }
})

test('another model, or one for deep thinking, needs its own price before it is saved', async ({ page }) => {
  const x = await paidWorld()
  try {
    await open(page, x.w, 'settings/models')
    await paidOne(page, { money: { price: PRICE, day: 6, week: 20 } })
    await page.reload()
    await item(page, 'Paid').getByRole('button', { name: /^Edit/ }).click()
    const e = page.locator('#mo-edit')
    await e.locator('summary').first().click()
    await label(page, 'Model for deep thinking').fill('z/dear')
    await label(page, 'Model for deep thinking').press('Enter')
    await expect(e.getByRole('alert')).toContainText('Look at the price of z/dear, then save again.')
    await expect(label(page, 'Writing')).toHaveValue('50.00')
    expect(x.entries()[0]!.deepId).toBeNull()
    await button(page, 'Save').click()
    await expect(page.locator('#mo-msg')).toContainText('Saved.')
    expect([x.entries()[0]!.deepId, x.entries()[0]!.money!.deepPrice!.output]).toEqual(['z/dear', 50])
    // now both are shown to be confirmed
    await item(page, 'Paid').getByRole('button', { name: /^Price/ }).click()
    await expect(label(page, 'Writing')).toHaveCount(2)
  } finally { await x.close() }
})

test('an entry that cannot be read can only be removed; one without a fixed price can be given to nobody', async ({ page }) => {
  const x = await paidWorld()
  try {
    await open(page, x.w, 'settings/models')
    await paidOne(page, { name: 'Odd' }); const m = await paidOne(page, { name: 'Floating' })
    const { readFileSync, writeFileSync } = await import('node:fs')
    const file = `${x.m.models}/models.json`
    const l = JSON.parse(readFileSync(file, 'utf8'))
    l[0].money.day = 'two'; l[1].money.varies = true
    writeFileSync(file, JSON.stringify(l))
    await page.reload()
    const li = item(page, 'Odd')
    await expect(li).toContainText('Its settings can’t be read. Remove it, and add it again.')
    expect(await li.innerText()).not.toMatch(/hours|\$/)
    await expect(li.locator('.mo-acts').getByRole('button')).toHaveText(['Remove'])
    await expect(item(page, 'Floating')).toContainText('It has no fixed price any more, so its money cannot be counted and no creature can use it.')
    await page.goto(`${x.w.base}/#/settings/limits`)
    await button(page, 'Change its model').click()
    for (const n of [/^Odd/, /^Floating/]) await expect(page.locator('#mind-card').getByRole('radio', { name: n })).toBeDisabled()
    await page.goto(`${x.w.base}/#/settings/models`)
    await li.getByRole('button', { name: /^Remove/ }).click()
    await button(page, 'Delete it').click()
    await expect(li).toHaveCount(0)
    expect(x.entries().map((e) => e.id)).toEqual([m.id])
  } finally { await x.close() }
})

test('a key at an outside address from before: its money can be counted; one at home says nothing of money', async ({ page }) => {
  const x = await paidWorld()
  try {
    await open(page, x.w, 'settings/models')
    for (const [name, baseUrl, key] of [['Out', 'https://models.example.com/v1', 'a-long-key-1234'], ['Home', 'http://192.168.1.20:11434', 'a-long-key-1234'], ['Attic', 'http://attic.local:11434', 'a-long-key-1234'], ['Box', 'http://box:11434', 'a-long-key-1234'], ['Open', 'https://free.example.com/v1', '']]) await saved(page, baseUrl!, { name, key })
    await page.reload()
    for (const n of ['Home', 'Attic', 'Box', 'Open']) await expect(item(page, n)).not.toContainText('money')
    await expect(item(page, 'Out')).toContainText('Its money is not counted. The limit is in hours.')
    await item(page, 'Out').getByRole('button', { name: /^Count its money/ }).click()
    await expect(item(page, 'Out')).toContainText('Enter the price from the page of the service.')
    await expect(label(page, 'Reading')).toHaveValue('')
    await label(page, 'Reading').fill('1'); await label(page, 'Writing').fill('2')
    await button(page, 'This price is right').click()
    // refused: the entry is read again before it is sent once more
    await label(page, 'A day').fill('0.01')
    const calls: string[] = []
    page.on('request', (r) => { if (r.url().includes('/api/models')) calls.push(r.method()) })
    await button(page, 'Save the limits').click()
    await expect.poll(() => calls.join(' ')).toMatch(/^PATCH GET/)
    await expect(label(page, 'A day')).toHaveAttribute('aria-invalid', 'true')
    await label(page, 'A day').fill('2')
    await button(page, 'Save the limits').click()
    await expect(item(page, 'Out')).toContainText('Spent today')
    expect(x.entries()[0]!.money!.price).toEqual({ input: 1, cached: 1, write: 1, output: 2 }) // what is left empty costs what reading does
  } finally { await x.close() }
})

test('a creature with a paid model: its money on Now, in the first run and at its birth, never percent or hours', async ({ page }) => {
  const x = await paidWorld()
  const errors = errorsOf(page)
  try {
    await open(page, x.w, 'now')
    const m = await paidOne(page)
    await give(page, m.id)
    x.spent(m.id, 0.42)
    x.w.log.append({ at: T0, wakeId: null, source: 'creature', type: 'decision', payload: { decision: 'waiting', reason: 'timer: money', until: T0 + 3 * 3_600_000 } })
    await page.goto('about:blank'); await page.goto(`${x.w.base}/#/now`)
    await expect(page.locator('#energy')).toContainText('Spent today')
    await expect(page.locator('#energy')).toContainText('$0.42 of $2.00')
    expect(await seen(page, '#energy')).not.toMatch(/%|Awake today/)
    await expect(page.locator('#subline')).toContainText('It waits for more money for its model')
    // long after the wake it had planned: it is not stopped, it waits
    const db = x.w.brain()
    db.exec(`UPDATE wakes SET next_wake_at = ${T0 - 2 * 3_600_000} WHERE next_wake_at IS NOT NULL`)
    db.close()
    await page.reload()
    await expect(page.locator('#subline')).toContainText('It waits for more money for its model')
    await expect(page.locator('#alert-card')).not.toContainText('has stopped')
    x.w.log.append({ at: T0, wakeId: null, source: 'creature', type: 'decision', payload: { decision: 'no-mind', reason: 'contextWindow', until: null } })
    await page.reload()
    await expect(page.locator('#subline')).toHaveText('It can’t think with its model as it is')
    await page.goto(`${x.w.base}/#/settings/schedule`)
    await expect(page.locator('#lm-sum')).toContainText('Wren may spend up to all of its model’s $2.00 a day and $10.00 a week.')
    await expect(label(page, 'Awake each day, at most')).toBeHidden()
    expect(errors).toEqual([])
  } finally { await x.close() }
  const y = await paidWorld({ alive: false, login: false, setupDone: false })
  try {
    await open(page, y.w)
    await paidOne(page)
    await page.click('#su-next')
    await page.fill('#su-p1', PASSWORD); await page.fill('#su-p2', PASSWORD); await page.click('#su-next')
    await page.locator('#su-minds').getByRole('radio', { name: /^Paid/ }).check()
    await page.click('#su-next')
    await expect(page.locator('#su-4')).toContainText('its limit is money')
    expect(await seen(page, '#su-4')).not.toMatch(/Awake each day|Claude/)
    await page.locator('#su-4').getByRole('radio', { name: /^At most/ }).check()
    await page.click('#su-next')
    await expect(page.locator('#su-err')).toContainText('Enter an amount in dollars')
    await label(page, 'A day').fill('1.5')
    await page.click('#su-next'); await page.click('#su-next'); await page.click('#su-next')
    await expect(page.locator('#su-sum')).toContainText('Spends at most $1.50 a day')
    await page.click('#su-next')
    await page.click('#nu-start'); await page.click('#nu-next'); await page.click('#nu-next')
    await expect(label(page, 'A day')).toHaveValue('1.50')
    await page.click('#nu-next')
    // what it will know has no amounts
    await expect(page.locator('#nu-summary')).toContainText('It thinks with z/plain, with a limit in money.')
    const born = page.waitForRequest((r) => r.method() === 'POST' && r.url().endsWith('/api/creatures'))
    await page.route('**/api/creatures', (r) => (r.request().method() === 'POST' ? r.fulfill({ json: { ok: true, lifeId: 1 } }) : r.fallback()))
    await page.click('#nu-next')
    expect((await born).postDataJSON()).toMatchObject({ limit: share(1.5, null) })
  } finally { await y.close() }
})

test('story: a cost that is not known is said, and never as $0; and that the money was running out', async ({ page }) => {
  const x = await paidWorld()
  try {
    const db = x.w.brain()
    db.prepare("INSERT INTO wakes (id, reason, started_at, ended_at, status) VALUES (9, 'timer', ?, ?, 'done')").run(T0 - 20 * MIN, T0 - MIN)
    db.close()
    for (const [type, payload] of [['wake-ending', { why: 'quota', endsAt: T0 }], ['wake-abort', { why: 'rested' }], ['wake-stuck', { tool: 'rest', text: 'The same call of rest failed 10 times in a row, so the wake ended.' }], ['cost-unknown', {}]] as const) x.w.log.append({ at: T0 - MIN, wakeId: 9, source: 'creature', type, payload })
    await open(page, x.w, 'story/9')
    const d = page.locator('#wake-detail')
    await expect(d).toContainText('What this wake cost is not known.')
    await expect(d).toContainText('What it may use was running out, so it was asked to finish.')
    await expect(d).toContainText('It had already gone to rest when it was ended.')
    await expect(d).toContainText('The same call of rest failed 10 times in a row, so the wake ended.')
    expect(await d.innerText()).not.toContain('$0')
  } finally { await x.close() }
})

// ---- what is seen without loading the page again
/** Opened with a clock of its own; resolves when its timers run. */
async function openPolling(page: Page, w: { base: string }, hash: string) {
  await page.clock.install()
  let polls = 0
  page.on('request', (r) => { if (r.url().endsWith('/now')) polls++ })
  await open(page, w, hash)
  const first = polls
  await expect(async () => { await page.clock.runFor(16_000); expect(polls).toBeGreaterThan(first) }).toPass()
}
const dearer = async (x: Awaited<ReturnType<typeof paidWorld>>) => {
  x.m.listed.now = [{ id: 'z/plain', contextWindow: 128_000, price: { ...PRICE, output: 12 } }]
  await x.m.s.readPrices()
}

test('a limit the longest answer no longer fits in: it still thinks, and that is what is said', async ({ page }) => {
  const x = await paidWorld()
  try {
    await openPolling(page, x.w, 'settings/models')
    const m = await paidOne(page, { money: { price: PRICE, day: 1.12, week: 10 } })
    await give(page, m.id, share(1.12, null))
    await dearer(x)
    await page.clock.runFor(125_000)
    const li = item(page, 'Paid')
    await expect(li).toContainText('One answer from this model can cost up to $1.16. Long answers may not fit, and it can’t be given to a new creature.')
    await expect(li).toContainText('Wren’s share of $1.12 a day is less than one answer can cost, $1.16, so it may stop early.')
    await expect(li).not.toContainText(/no creature can think|cannot think/)
  } finally { await x.close() }
})

test('the list of the models keeps up by itself: what was spent changes, and an open form with what was typed and the focus stay', async ({ page }) => {
  const x = await paidWorld()
  try {
    await openPolling(page, x.w, 'settings/models')
    const m = await paidOne(page)
    await give(page, m.id)
    await page.clock.runFor(125_000)
    const li = item(page, 'Paid')
    await expect(li).toContainText('Spent today $0.00 of $2.00')
    await li.getByRole('button', { name: /^Limits/ }).click()
    await label(page, 'A day').fill('3.7')
    x.spent(m.id, 1.2)
    await page.clock.runFor(125_000)
    await expect(li).toContainText('Spent today $1.20 of $2.00')
    await expect(li).toContainText('$0.80 is left today.')
    await expect(label(page, 'A day')).toHaveValue('3.7')
    await expect(label(page, 'A day')).toBeFocused()
    // Now asks for the amount when it is opened, not only every two minutes
    await go(page, '#/now')
    await expect(page.locator('#energy')).toContainText('$1.20 of $2.00')
    await go(page, '#/settings/models')
    await expect(li).toContainText('Spent today $1.20')
    x.spent(m.id, 0.3)
    await go(page, '#/now')
    await expect(page.locator('#energy')).toContainText('$1.50 of $2.00')
  } finally { await x.close() }
})

test('on Now and in Settings each amount says whose it is, and why less is left than it seems', async ({ page }) => {
  const x = await paidWorld()
  try {
    await openPolling(page, x.w, 'settings/models')
    const m = await paidOne(page)
    await give(page, m.id, share(1.5, null))
    x.spent(m.id, 0.2); x.spent(m.id, 1, 'done', 2)
    await go(page, '#/now')
    const energy = page.locator('#energy')
    await expect(energy).toContainText('$0.20 of $1.50')
    await expect(energy).toContainText('This week $1.20 of $10.00.')
    await expect(energy).toContainText('Today is its own share; the week is for all creatures with this model.')
    await expect(energy).toContainText('$0.80 is left today. All creatures together have used the rest.')
    // money that is kept for a last wake is missing from what is left: that is said as well
    x.ends(Date.now() + 20 * MIN)
    await go(page, '#/settings/models'); await go(page, '#/now')
    await expect(energy).toContainText(/\$0\.\d\d is kept for Wren’s last wake/)
    x.spent(m.id, 0.8, 'done', 2)
    await go(page, '#/settings/models'); await go(page, '#/now')
    await expect(energy).toContainText('Used up for today. More at midnight. All creatures together have used it.')
    await go(page, '#/settings/schedule')
    await expect(page.locator('#aw-left')).toContainText('Today is its own share; the week is for all creatures with this model. Used up for today. More at midnight. All creatures together have used it.')
    // a share of both, that is used up by itself
    await give(page, m.id, share(1.2, 5)); x.spent(m.id, 1)
    await go(page, '#/settings/models'); await go(page, '#/now')
    await expect(energy).toContainText('This is its own share.')
    await expect(energy).not.toContainText('All creatures together')
  } finally { await x.close() }
})

test('two tabs: the price of one model is never saved for another', async ({ page }) => {
  const x = await paidWorld()
  try {
    await open(page, x.w, 'settings/models')
    const m = await saved(page, '', { name: 'Uncounted', provider: 'openrouter', modelId: 'z/plain', baseUrl: undefined, key: 'sk-or-SENTINEL-key-4321' })
    await go(page, '#/settings/schedule'); await go(page, '#/settings/models')
    const li = item(page, 'Uncounted')
    await li.getByRole('button', { name: /^Count its money/ }).click()
    await expect(label(page, 'Writing')).toHaveValue('10.00')
    await button(page, 'This price is right').click()
    await expect(label(page, 'A day')).toBeVisible()
    await ask(page, 'PATCH', `/api/models/${m.id}`, { modelId: 'z/dear' }) // the other tab
    await button(page, 'Save the limits').click()
    await expect(li.getByRole('alert')).toHaveText('This is another model by now. Please look at its price.')
    await expect(label(page, 'Writing')).toHaveValue('50.00')
    expect(x.entries()[0]!.money).toBeUndefined()
    await button(page, 'This price is right').click()
    await label(page, 'A day').fill('8'); await label(page, 'A week').fill('40')
    await button(page, 'Save the limits').click()
    await expect(page.locator('#mo-msg')).toHaveText('Saved.')
    expect(x.entries()[0]!.money!.price.output).toBe(50)
  } finally { await x.close() }
})

test('adding a paid model: Back and forth keeps the prices and limits as they were typed', async ({ page }) => {
  const x = await paidWorld()
  try {
    await open(page, x.w, 'settings/models')
    await button(page, 'Add a model').click()
    await toPrice(page)
    const h = page.locator('#mo-new h2')
    await label(page, 'Writing').fill('11.5')
    await button(page, 'Back').click()
    await button(page, 'z/plain').click()
    await expect(label(page, 'Writing')).toHaveValue('11.5')
    await button(page, 'I don’t know the price').click()
    await button(page, 'Back').click()
    await expect(label(page, 'Writing')).toHaveValue('11.5')
    await button(page, 'This price is right').click()
    await label(page, 'A day').fill('4.25')
    await button(page, 'Back').click()
    await label(page, 'Writing').fill('12')
    await button(page, 'This price is right').click()
    await expect(h).toHaveText('How much may it spend?')
    await expect(label(page, 'A day')).toHaveValue('4.25')
    await expect(page.locator('#mo-new')).toContainText('one answer can cost up to $1.16')
    // back to the first question and on with the same answer
    for (const t of ['What does it cost?', 'Which model?', 'What is your key?', 'Who makes it?']) { await button(page, 'Back').click(); await expect(h).toHaveText(t) }
    await button(page, 'Next').click()
    await label(page, 'API key').fill('sk-or-SENTINEL-key-4321')
    await button(page, 'See its models').click()
    await button(page, 'z/plain').click()
    await expect(label(page, 'Writing')).toHaveValue('12')
    // another model has another price
    await button(page, 'Back').click(); await button(page, 'z/dear').click()
    await expect(label(page, 'Writing')).toHaveValue('50.00')
  } finally { await x.close() }
})

test('stopped is what its program says, not its schedule', async ({ page }) => {
  const x = await paidWorld()
  try {
    await openPolling(page, x.w, 'now')
    const alive = async (at: number) => { const db = x.w.brain(); db.prepare("INSERT OR REPLACE INTO state (key, value) VALUES ('aliveAt', ?)").run(String(at)); db.close(); await page.clock.runFor(16_000) }
    const decide = (decision: string, reason: string, until: number | null) => x.w.log.append({ at: T0, wakeId: null, source: 'creature', type: 'decision', payload: { decision, reason, until } })
    const h = page.locator('#headline'), card = page.locator('#alert-card')
    // it looked again long ago and wrote nothing, as its reason did not change: it lives
    const db = x.w.brain(); db.exec(`UPDATE wakes SET next_wake_at = ${T0 - 120 * MIN} WHERE next_wake_at IS NOT NULL`); db.close()
    decide('waiting', 'timer: money', T0 - 40 * MIN)
    await alive(T0 - MIN)
    await expect(page.locator('#subline')).toContainText('It waits for more money for its model')
    await expect(h).toHaveText('Wren is asleep')
    await alive(T0 - 25 * MIN)
    await expect(h).toHaveText('Wren is stopped')
    await expect(page.locator('#subline')).toHaveText('Not by you · last heard from at 22:35')
    await expect(card).toContainText('It was last heard from at 22:35, so its service may not be running. Your schedule is unchanged.')
    decide('no-mind', 'contextWindow', null)
    await alive(T0 - 26 * MIN)
    await expect(h).toHaveText('Wren is stopped')
    await alive(T0)
    await expect(h).toHaveText('Wren is asleep')
    await expect(page.locator('#subline')).toContainText('It can’t think')
  } finally { await x.close() }
})

test('a wake that waits for days names the day', async ({ page }) => {
  const x = await paidWorld()
  try {
    x.w.log.append({ at: T0, wakeId: null, source: 'creature', type: 'decision', payload: { decision: 'waiting', reason: 'timer: money', until: T0 + 3 * 1440 * MIN } })
    await open(page, x.w, 'now')
    await expect(page.locator('#subline')).toHaveText(/looks again on \w+day \d+ \w+ at \d\d:\d\d$/)
  } finally { await x.close() }
})

test('a price that rises while it is saved is told, when it is confirmed and when the model is added', async ({ page }) => {
  const x = await paidWorld()
  const told = /The price list changed in the meantime\. The higher price counts until you confirm it with “Price”/
  const rises = () => page.route(/\/api\/models(\/[^/]+)?$/, async (r) => { if (r.request().method() !== 'GET') x.m.listed.now = [{ id: 'z/plain', contextWindow: 128_000, price: { ...PRICE, output: 12 } }]; await r.fallback() })
  try {
    await open(page, x.w, 'settings/models')
    await paidOne(page)
    await button(page, 'Add a model').click()
    await toPrice(page)
    await button(page, 'This price is right').click()
    await rises()
    await button(page, 'Next').click()
    await expect(page.locator('#mo-new')).toContainText('The price list changed in the meantime. The price you entered counts: compare it again with “Price” in the list.')
    await button(page, 'Save').click()
    await expect(page.locator('#mo-msg')).toHaveText('z/plain is saved.')
    await page.unroute(/\/api\/models(\/[^/]+)?$/)
    x.m.listed.now = OFFER
    await item(page, 'Paid').getByRole('button', { name: /^Price/ }).click()
    await label(page, 'Writing').fill('10')
    await rises()
    await button(page, 'This price is right').click()
    await expect(page.locator('#mo-msg')).toHaveText(told)
  } finally { await x.close() }
})

test('small words: long texts, the same model twice, a list away, what the last step cannot change', async ({ page }) => {
  const x = await paidWorld()
  try {
    await open(page, x.w, 'settings/models')
    await paidOne(page, { name: 'First' })
    const box = page.locator('#mo-new')
    x.m.listed.now = new Error('gone')
    await button(page, 'Add a model').click()
    await page.getByRole('radio', { name: /^OpenRouter/ }).check()
    await button(page, 'Next').click()
    await label(page, 'API key').fill('sk-or-SENTINEL-key-4321')
    await button(page, 'See its models').click()
    await button(page, 'z/plain').click()
    await expect(box.getByRole('alert').filter({ visible: true })).toHaveText('The price list could not be read. Try again in a moment.')
    x.m.listed.now = OFFER
    await button(page, 'z/plain').click()
    await box.locator('summary').click()
    await label(page, 'Reading a long text').fill('4'); await label(page, 'Writing after it').fill('20')
    await button(page, 'This price is right').click()
    await expect(label(page, 'Above how many tokens')).toBeFocused()
    await expect(label(page, 'Above how many tokens')).toHaveAccessibleDescription('Enter a whole number, such as 200000.')
    await expect(box).toContainText('Enter a whole number, such as 200000.')
    await label(page, 'Above how many tokens').fill('200000')
    await button(page, 'This price is right').click()
    await expect(box).toContainText('This model is in your list already, as First. Each has its own limit, so together they may spend both.')
    await button(page, 'Next').click()
    await expect(box.locator('h2')).toHaveText('Test and name it')
    // the limit has no field here
    await box.locator('summary').first().click()
    await label(page, 'Text it holds at once, in tokens').fill('1000000')
    await button(page, 'Save').click()
    await expect(box).toContainText(/The daily limit must be at least that\. Take back what you changed here and save it, then raise its limit with “Limits” in the list\./)
  } finally { await x.close() }
})

test('a model that cannot be used by the one who has it: said on Now and at Wake it now', async ({ page }) => {
  const x = await paidWorld()
  try {
    await openPolling(page, x.w, 'settings/models')
    const m = await paidOne(page)
    await give(page, m.id, share(1.5, null))
    const { readFileSync, writeFileSync } = await import('node:fs')
    const file = `${x.m.models}/models.json`, good = readFileSync(file, 'utf8')
    const floating = JSON.parse(good); floating[0].money.varies = true
    writeFileSync(file, JSON.stringify(floating))
    await page.clock.runFor(125_000)
    await go(page, '#/now')
    await expect(page.locator('#energy')).toContainText('Its model has no fixed price any more, so it can’t think. Give it another model.')
    await expect(page.locator('#energy-verdict')).toHaveText('Can’t think')
    const odd = JSON.parse(good); odd[0].money.day = 'two'
    writeFileSync(file, JSON.stringify(odd))
    await go(page, '#/settings/models'); await go(page, '#/now')
    await expect(page.locator('#energy')).toContainText('The settings of its model can’t be read, so it can’t think. Give it another model.')
    await go(page, '#/settings/schedule')
    await expect(page.locator('#lm-sum')).toContainText('Wren may spend at most $1.50 a day.')
    await go(page, '#/settings/limits')
    await page.locator('#ctl-wake').click()
    await expect(page.locator('#ctl-msg')).toHaveText('Didn’t work: The settings of its model cannot be read. Give it another one first.')
  } finally { await x.close() }
})

test('a double click confirms one price, never the one that takes its place', async ({ page }) => {
  const x = await paidWorld()
  try {
    await open(page, x.w, 'settings/models')
    await paidOne(page)
    await go(page, '#/settings/schedule'); await go(page, '#/settings/models')
    await item(page, 'Paid').getByRole('button', { name: /^Price/ }).click()
    await dearer(x)
    const sent: string[] = []
    page.on('request', (r) => { if (r.method() === 'PATCH') sent.push(r.url()) })
    await button(page, 'This price is right').scrollIntoViewIfNeeded()
    const b = (await button(page, 'This price is right').boundingBox())!
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2)
    await page.mouse.down({ clickCount: 1 }); await page.mouse.up({ clickCount: 1 })
    await expect(item(page, 'Paid').getByRole('alert')).toContainText('The price changed in the meantime')
    await button(page, 'This price is right').scrollIntoViewIfNeeded()
    const at = (await button(page, 'This price is right').boundingBox())!
    await page.mouse.move(at.x + at.width / 2, at.y + at.height / 2)
    await page.mouse.down({ clickCount: 2 }); await page.mouse.up({ clickCount: 2 })
    await wait(300)
    expect(sent).toHaveLength(1)
    await button(page, 'This price is right').click()
    await expect(page.locator('#mo-msg')).toHaveText('Saved.')
  } finally { await x.close() }
})

test('money kept for a last wake: only who ends in that day or week is named', async ({ page }) => {
  const x = await paidWorld()
  try {
    await open(page, x.w, 'settings/models')
    const said = await page.evaluate(async () => {
      const { spentLines } = await import('/money.js' as string)
      const now = Date.UTC(2026, 11, 23, 12), H = 3_600_000 // a Wednesday
      const m = (held: object, ...ends: number[]) => ({ money: { day: 2, week: 10, spentDay: 0, spentWeek: 0, held, left: { day: 1, week: 5 }, unsure: 0, usedUp: null }, usedBy: ends.map((h, i) => ({ id: i, name: ['Wren', 'Bo'][i], ends: now + h * H })) })
      return [[{ day: 0.5, week: 0.5 }, 3, 60], [{ day: 0, week: 0.5 }, 24, 140], [{ day: 0, week: 1 }, 24, 48]].map(([held, ...e]) => (spentLines(m(held as object, ...e as number[]), (u: { name: string }) => u.name, now) as string[]).at(-1))
    })
    expect(said).toEqual(['$0.50 is kept for Wren’s last wake today.', 'Of this week, $0.50 is kept for Wren’s last wake on Thursday.', 'Of this week, $1.00 is kept for the last wakes of Wren and Bo.'])
  } finally { await x.close() }
})

test('a paid model is saved once, also when Enter is pressed again while its price is compared', async ({ page }) => {
  const x = await paidWorld()
  try {
    await open(page, x.w, 'settings/models')
    await button(page, 'Add a model').click()
    await toPrice(page)
    await button(page, 'This price is right').click()
    await expect(label(page, 'A day')).toBeVisible()
    let posts = 0
    page.on('request', (r) => { if (r.method() === 'POST' && r.url().endsWith('/api/models')) posts++ })
    await page.route('**/api/models/prices', async (r) => { await wait(1500); await r.fallback() })
    await label(page, 'A day').press('Enter')
    await wait(700)
    await page.locator('#mo-new form').evaluate((f: HTMLFormElement) => f.requestSubmit())
    await expect(page.locator('#mo-new h2')).toHaveText('Test and name it')
    await wait(300)
    expect(posts).toBe(1)
    expect(x.entries()).toHaveLength(1)
  } finally { await x.close() }
})

test('counting the money of a model: a list that changed on the way is told', async ({ page }) => {
  const x = await paidWorld()
  try {
    await open(page, x.w, 'settings/models')
    await saved(page, '', { name: 'Uncounted', provider: 'openrouter', modelId: 'z/plain', baseUrl: undefined, key: 'sk-or-SENTINEL-key-4321' })
    await go(page, '#/settings/schedule'); await go(page, '#/settings/models')
    await item(page, 'Uncounted').getByRole('button', { name: /^Count its money/ }).click()
    await button(page, 'This price is right').click()
    await expect(label(page, 'A day')).toBeVisible()
    x.m.listed.now = [{ id: 'z/plain', contextWindow: 128_000, price: { ...PRICE, output: 12 } }]
    await button(page, 'Save the limits').click()
    await expect(page.locator('#mo-msg')).toHaveText('Saved. The price list changed in the meantime. The price you entered counts: compare it again with “Price” in the list.')
  } finally { await x.close() }
})

test('a test that did not run, or was refused for its key: one full stop, and the way on', async ({ page }) => {
  const x = await paidWorld()
  try {
    await open(page, x.w, 'settings/models')
    await paidOne(page)
    await go(page, '#/settings/schedule'); await go(page, '#/settings/models')
    await page.route('**/api/models/*/test', (r) => r.fulfill({ status: 409, json: { ok: false, error: 'The money for today is used up. More comes at midnight.' } }))
    await item(page, 'Paid').getByRole('button', { name: /^Test/ }).click()
    await button(page, 'Test it').click()
    await expect(page.locator('#mo-msg')).toHaveText('Not tested: The money for today is used up. More comes at midnight.')
    await page.unroute('**/api/models/*/test')
    await page.route('**/api/models/*/test', async (r) => { const { models } = await ask(page, 'GET', '/api/models'); await r.fulfill({ json: { ...models.at(-1), test: { at: 1, answered: false, tools: false, error: 'the server does not accept the key, or wants one; enter the right key' } } }) })
    await button(page, 'Add a model').click()
    await toPrice(page)
    await button(page, 'This price is right').click(); await button(page, 'Next').click()
    await button(page, 'Test it').click()
    await expect(page.locator('#mo-new').getByRole('status')).toContainText('Save it, then enter the key with “Edit” in the list. Until it answers, no creature can have it.')
  } finally { await x.close() }
})

test('one that cannot think because of its model needs the person, and no next wake is named; money that is used up is no trouble', async ({ page }) => {
  const x = await paidWorld()
  try {
    await openPolling(page, x.w, 'now')
    const m = await paidOne(page)
    await give(page, m.id, share(null, 1.5))
    const { readFileSync, writeFileSync } = await import('node:fs')
    const file = `${x.m.models}/models.json`, good = readFileSync(file, 'utf8')
    const again = async () => { await go(page, '#/settings/models'); await page.clock.runFor(16_000); await go(page, '#/now') }
    const edit = async (fn: (e: any) => void) => { const l = JSON.parse(good); fn(l[0]); writeFileSync(file, JSON.stringify(l)); await again() }
    const decide = (decision: string, reason = '') => x.w.log.append({ at: T0, wakeId: null, source: 'creature', type: 'decision', payload: { decision, reason, until: null } })
    const card = page.locator('#alert-card'), sub = page.locator('#subline'), chip = page.locator('#sw-top [data-creature="1"] .sw-s')
    const needs = async (text: string, link = 'Open Models', to = /#\/settings\/models$/) => {
      await expect(card).toContainText('Needs you')
      await expect(card).toContainText(text)
      await expect(card.getByRole('link', { name: link })).toHaveAttribute('href', to)
      await expect(page.locator('#verdict')).toBeHidden()
      await expect(sub).toHaveText('It can’t think with its model as it is')
      await expect(chip).toHaveText('can’t think')
      await expect(page.locator('#dial-svg svg')).not.toHaveAttribute('aria-label', /next wake/)
    }
    await edit((e) => { e.money.varies = true }); await needs('Its model has no fixed price any more, so it can’t think. Give it another model.')
    await edit((e) => { e.money.day = 'two' }); await needs('The settings of its model can’t be read, so it can’t think. Give it another model.')
    await edit((e) => { e.money.day = 0.01 }); await needs('Its limit is too low to begin. Raise it.')
    writeFileSync(file, good)
    decide('cant-think'); await again(); await needs('Its model turned it away, most likely because of the key, so it can’t think. Check the key, then wake it.')
    decide('no-mind', 'contextWindow'); await again(); await needs('The settings of its model can’t be read, so it can’t think. Give it another model.')
    // all is well again; then its money is used up, which passes by itself: the next wake is when there is more
    decide('asleep')
    x.w.now.t = T0 + 48 * 60 * MIN
    const db = x.w.brain(); db.exec(`UPDATE wakes SET next_wake_at = ${x.w.now.t + 60 * MIN} WHERE next_wake_at IS NOT NULL`); db.close()
    await again()
    await expect(page.locator('#verdict')).toContainText('All well. Nothing needs you.')
    await expect(sub).toHaveText('Wakes at 00:00 · in 1 h')
    x.spent(m.id, 1.5)
    await again()
    await expect(page.locator('#verdict')).toContainText('All well. Nothing needs you.')
    await expect(sub).toHaveText('It waits for more money for its model · wakes on Monday 28 Dec at 00:00')
    await expect(chip).toHaveText('asleep · wakes Mon 00:00')
    await go(page, '#/talk')
    await expect(page.locator('#talk-when')).toHaveText('By Mon 00:00 at the latest')
  } finally { await x.close() }
})

test('the switcher and the page of all creatures say stopped when Now does', async ({ page }) => {
  const x = await paidWorld()
  try {
    const db = x.w.brain(); db.prepare("INSERT OR REPLACE INTO state (key, value) VALUES ('aliveAt', ?)").run(String(T0 - 25 * MIN)); db.close()
    await open(page, x.w, 'now')
    await expect(page.locator('#headline')).toHaveText('Wren is stopped')
    for (const at of ['#sw-top', '#sw-list']) await expect(page.locator(`${at} [data-creature="1"] .sw-s`)).toHaveText('stopped')
    await go(page, '#/all')
    await expect(page.locator('.ac-state')).toHaveText('stopped')
  } finally { await x.close() }
})

test('prices are the ones of the account: asked for with its key, which never comes into an address; a refused key goes back to its field', async ({ page }) => {
  const x = await paidWorld()
  const KEY = 'sk-or-SENTINEL-key-4321', NO = 'OpenRouter does not accept this key. Check it, or enter another one.'
  const plain = (output: number) => ({ id: 'z/plain', contextWindow: 128_000, price: { ...PRICE, output } })
  try {
    const urls: string[] = [], sent: any[] = []
    page.on('request', (r) => { urls.push(r.url()); if (r.url().endsWith('/api/models/prices')) sent.push(r.postDataJSON()) })
    let refuse = true
    x.m.listed.now = (key) => (key === KEY ? (refuse ? new KeyRefused('the server did not accept this key') : [plain(12)]) : [plain(10), { id: 'z/dear', contextWindow: 128_000, price: PRICE }])
    await open(page, x.w, 'settings/models')
    await button(page, 'Add a model').click()
    await toPrice(page)
    const h = page.locator('#mo-new h2'), box = page.locator('#mo-new')
    await expect(h).toHaveText('What is your key?')
    await expect(box.getByRole('alert')).toHaveText(NO)
    await expect(label(page, 'API key')).toBeFocused()
    refuse = false
    await label(page, 'API key').fill(KEY); await button(page, 'See its models').click()
    await button(page, 'z/plain').click()
    await expect(label(page, 'Writing')).toHaveValue('12.00')
    expect(sent.at(-1)).toEqual({ provider: 'openrouter', modelId: 'z/plain', key: KEY })
    // one its account does not have
    await button(page, 'Back').click(); await button(page, 'z/dear').click()
    await expect(box).toContainText('Your OpenRouter account can’t use this model, or its price is not known. Please copy it from the provider’s page')
    // the list for the key was none, so everyone's was read
    await button(page, 'Back').click()
    x.m.listed.now = Object.assign([plain(10)], { open: true as const })
    await button(page, 'z/plain').click()
    await expect(box).toContainText('The list for your key could not be read, so this price is from the list for everyone. Yours may be higher. Please compare it with the provider’s page')
    await button(page, 'This price is right').click(); await button(page, 'Next').click()
    await expect(h).toHaveText('Test and name it')
    await button(page, 'Save').click()
    // a saved one: its own key is used, by its id
    const e = x.entries()[0]!
    x.m.listed.now = (key) => (key === KEY ? [{ ...plain(33), id: 'z/dear' }] : [plain(10)])
    await item(page, 'z/plain').getByRole('button', { name: /^Edit/ }).click()
    await label(page, 'Model').fill('z/dear'); await label(page, 'Model').press('Enter')
    await expect(label(page, 'Writing')).toHaveValue('33.00')
    expect(sent.at(-1)).toEqual({ provider: 'openrouter', modelId: 'z/dear', id: e.id })
    // with a new one typed beside it that is refused
    await button(page, 'Cancel').click()
    await item(page, 'z/plain').getByRole('button', { name: /^Edit/ }).click()
    x.m.listed.now = () => new KeyRefused('the server did not accept this key')
    await label(page, 'Model').fill('z/dear'); await label(page, 'API key').fill('sk-or-SENTINEL-wrong-1'); await button(page, 'Save').click()
    await expect(page.locator('#mo-edit').getByRole('alert').filter({ visible: true })).toHaveText(NO)
    await expect(label(page, 'API key')).toBeFocused()
    expect(sent.at(-1)).toMatchObject({ key: 'sk-or-SENTINEL-wrong-1' })
    expect(urls.join()).not.toContain('SENTINEL')
  } finally { await x.close() }
})

test('a limit too low even to begin: raising it is what helps, not the next day', async ({ page }) => {
  const x = await paidWorld()
  try {
    await openPolling(page, x.w, 'settings/models')
    const m = await paidOne(page)
    await give(page, m.id)
    x.m.listed.now = [{ id: 'z/plain', contextWindow: 128_000, price: { ...PRICE, input: 100, output: 200 } }]
    await x.m.s.readPrices()
    await page.clock.runFor(125_000)
    const li = item(page, 'Paid')
    await expect(li).toContainText('Its limit is too low to begin. Raise it.')
    await expect(li).not.toContainText(/Used up|More at midnight|is left|may not fit/)
    await expect(li.getByRole('button', { name: /^Raise the limit/ })).toBeVisible()
    await go(page, '#/now')
    await expect(page.locator('#alert-card')).toContainText('Its limit is too low to begin. Raise it.')
    await expect(page.locator('#energy')).not.toContainText(/Used up|More at midnight/)
    expect((await ask(page, 'POST', '/api/command', { do: 'wake-now' })).error).toBe('The limit of its model is too low to begin. Raise it.')
    await go(page, '#/settings/limits')
    await page.locator('#ctl-wake').click()
    await expect(page.locator('#ctl-msg')).toHaveText('The limit of its model is too low to begin. Raise it.')
    await page.locator('#ctl-raise').click()
    await expect(label(page, 'A day')).toBeFocused()
  } finally { await x.close() }
})

test('a list that changes between looking and saving is told in Edit, and for a model for deep thinking', async ({ page }) => {
  const x = await paidWorld()
  const MOVED = 'The price list changed in the meantime. The price you entered counts: compare it again with “Price” in the list.'
  const dear = (output: number) => { x.m.listed.now = OFFER.map((o) => (o.id === 'z/dear' ? { ...o, price: { ...PRICE, output } } : o)) }
  try {
    await open(page, x.w, 'settings/models')
    await paidOne(page, { money: { price: PRICE, day: 20, week: 60 } })
    await go(page, '#/settings/schedule'); await go(page, '#/settings/models')
    dear(30)
    await item(page, 'Paid').getByRole('button', { name: /^Edit/ }).click()
    await label(page, 'Model').fill('z/dear'); await button(page, 'Save').click()
    await expect(label(page, 'Writing')).toHaveValue('30.00')
    dear(40)
    await button(page, 'Save').click()
    await expect(page.locator('#mo-msg')).toContainText(`Saved. ${MOVED}`)
    // the same in the last step of adding one
    await button(page, 'Add a model').click()
    await toPrice(page)
    await button(page, 'This price is right').click()
    await label(page, 'A day').fill('20'); await label(page, 'A week').fill('60'); await button(page, 'Next').click()
    const box = page.locator('#mo-new')
    await box.locator('summary').first().click()
    await label(page, 'Model for deep thinking').fill('z/dear'); await button(page, 'Save').click()
    await expect(label(page, 'Writing')).toHaveValue('40.00')
    dear(50)
    await button(page, 'Save').click()
    await expect(box.getByRole('status').filter({ hasText: `Saved. ${MOVED}` })).toBeVisible() // a note, not an error
    await expect(box.getByRole('alert').filter({ visible: true })).toHaveCount(0)
    await button(page, 'Save').click()
    await expect(page.locator('#mo-msg')).toHaveText('z/plain is saved.')
    expect(x.entries().at(-1)!.money!.deepPrice!.output).toBe(40)
  } finally { await x.close() }
})

test('a form for limits keeps up: an error of an old price goes, the largest answer is the one of now, and two tabs count once', async ({ page }) => {
  const x = await paidWorld()
  try {
    await openPolling(page, x.w, 'settings/models')
    await button(page, 'Add a model').click()
    await toPrice(page)
    await label(page, 'Writing').fill('30'); await button(page, 'This price is right').click()
    const box = page.locator('#mo-new')
    await label(page, 'A day').fill('0.5'); await button(page, 'Next').click()
    await expect(box).toContainText('The daily limit must be at least that.')
    await button(page, 'Back').click(); await label(page, 'Writing').fill('10'); await button(page, 'This price is right').click()
    await expect(label(page, 'A day')).toHaveValue('0.5')
    await expect(box).not.toContainText('The daily limit must be at least that.')
    await button(page, 'Back').click()
    for (let i = 0; i < 3; i++) await button(page, 'Back').click()
    await button(page, 'Cancel').click()
    // open while its price rises
    await paidOne(page)
    await page.clock.runFor(125_000)
    const li = item(page, 'Paid')
    await li.getByRole('button', { name: /^Limits/ }).click()
    await expect(li).toContainText('one answer can cost up to $1.12')
    await dearer(x)
    await page.clock.runFor(125_000)
    await expect(li).toContainText('one answer can cost up to $1.16')
    await button(page, 'Cancel').click()
    // another tab counted it first
    const u = await saved(page, '', { name: 'Uncounted', provider: 'openrouter', modelId: 'z/plain', baseUrl: undefined, key: 'sk-or-SENTINEL-key-4321' })
    await page.clock.runFor(125_000)
    await item(page, 'Uncounted').getByRole('button', { name: /^Count its money/ }).click()
    await button(page, 'This price is right').click()
    await expect(label(page, 'A day')).toBeVisible()
    await ask(page, 'PATCH', `/api/models/${u.id}`, { money: { price: { ...PRICE, output: 12 }, day: 3, week: 9 } })
    await button(page, 'Save the limits').click()
    await expect(page.locator('#mo-msg')).toHaveText('Its money is counted already.')
    await expect(page.locator('.mo-panel')).toHaveCount(0)
    expect(x.entries().at(-1)!.money!.day).toBe(3)
  } finally { await x.close() }
})

test('Now says when what is left is too little to start with', async ({ page }) => {
  const x = await paidWorld()
  try {
    await open(page, x.w, 'settings/models')
    const m = await paidOne(page)
    await give(page, m.id)
    x.spent(m.id, 1.9)
    await go(page, '#/now')
    await page.reload()
    await expect(page.locator('#energy')).toContainText('Used up for today. More at midnight. The $0.10 that is left is too little to start with.')
  } finally { await x.close() }
})
