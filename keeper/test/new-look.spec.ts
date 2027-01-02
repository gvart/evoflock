import { expect, test, type Page } from '@playwright/test'
import { demo, DEMO_PASSWORD, type Demo } from './fixtures/demo.ts'

let house: Demo
test.beforeAll(async () => { house = await demo() })
test.afterAll(async () => { await house.close() })

/** Signs in and waits for the page. Anything the browser complains about later fails the test. */
async function enter(page: Page, hash = '#/c/1', o: { size?: string; theme?: string; width?: number; height?: number } = {}): Promise<string[]> {
  const wrong: string[] = []
  await page.setViewportSize({ width: o.width ?? 1440, height: o.height ?? 900 })
  await page.addInitScript(([size, theme]) => { if (size) localStorage.setItem('size', size); if (theme) localStorage.setItem('theme', theme) }, [o.size, o.theme])
  await page.goto(`${house.base}/${hash}`)
  await page.getByLabel('Password').waitFor()
  page.on('pageerror', (e) => wrong.push(String(e)))
  page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) wrong.push(m.text()) })
  await page.getByLabel('Password').fill(DEMO_PASSWORD)
  await page.keyboard.press('Enter')
  await page.locator('#page h1').waitFor()
  return wrong
}
const settled = (page: Page) => expect(page.locator('#page > .body')).toHaveCount(1)
const sideways = (page: Page) => page.evaluate(() => [document.documentElement, document.querySelector('#page > .body')!].some((e) => e.scrollWidth > e.clientWidth))
const entries = (page: Page) => page.getByRole('navigation', { name: 'Main' }).getByRole('link').allInnerTexts().then((t) => t.map((x) => x.split(/[\n,]/)[0]!.replace(/\s*\d+.*$/, '').trim()).filter(Boolean))

test('who forgot the password is told the way to a new one, and who signs in elsewhere is in here too', async ({ page, context }) => {
  const house = await demo() // one of its own, whose password changes
  await page.goto(house.base)
  await page.getByText('Forgot it?').click()
  await expect(page.getByText('install.sh | bash -s -- --password')).toBeVisible()
  for (const width of [320, 1280]) { await page.setViewportSize({ width, height: 800 }); expect(await page.evaluate(() => { const g = document.querySelector('.gate')!; return g.scrollWidth - g.clientWidth }), String(width)).toBe(0) }
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/forgot.png` })
  const other = await context.newPage()
  await other.goto(house.base)
  await other.getByLabel('Password').fill(DEMO_PASSWORD)
  await other.keyboard.press('Enter')
  await expect(other.getByRole('heading', { level: 1, name: 'Home' })).toBeVisible()
  await expect(page.getByRole('heading', { level: 1, name: 'Home' })).toBeVisible({ timeout: 15_000 })
  // a new password, chosen in one of them, ends the sign-in of a browser elsewhere but not its own
  const far = await context.browser()!.newContext(), there = await far.newPage()
  await there.goto(house.base)
  await there.getByLabel('Password').fill(DEMO_PASSWORD)
  await there.keyboard.press('Enter')
  await expect(there.getByRole('heading', { level: 1, name: 'Home' })).toBeVisible()
  await page.goto(`${house.base}/#/app`)
  await page.getByRole('button', { name: 'Change it' }).click()
  await page.getByLabel('New password').fill('a brand new one')
  await page.getByLabel('The same again').fill('a brand new one')
  await page.keyboard.press('Enter')
  await expect(page.getByText('Every other browser has to sign in again.')).toBeVisible()
  await there.goto(`${house.base}/#/agents`)
  await expect(there.getByLabel('Password')).toBeVisible()
  await page.goto(`${house.base}/#/agents`)
  await expect(page.getByRole('heading', { level: 1, name: 'Agents' })).toBeVisible()
  await far.close(); await house.close()
})

test('a feature switched off in one window stays off when another one is switched in a second window', async ({ page, context }) => {
  const house = await demo(), one = page, two = await context.newPage()
  const on = async () => (await (await page.request.get(`${house.base}/api/setup`)).json()).features as string[] | null
  await one.goto(house.base)
  await one.getByLabel('Password').fill(DEMO_PASSWORD)
  await one.keyboard.press('Enter')
  await expect(one.getByRole('heading', { level: 1, name: 'Home' })).toBeVisible()
  for (const p of [one, two]) { await p.goto(`${house.base}/#/features`); await expect(p.getByRole('status').filter({ hasText: '7 of 7' })).toBeVisible() }
  const flip = (p: Page, name: string) => p.getByRole('switch', { name, exact: true }).click()
  await flip(one, 'Lab')
  await expect.poll(async () => (await on())?.length).toBe(6)
  await flip(two, 'Whiteboards')
  await expect.poll(on).not.toContain('white')
  expect(await on()).not.toContain('lab')
  await expect(two.getByRole('status').filter({ hasText: '5 of 7' })).toBeVisible()
  // the first one sees it as soon as the person comes back to it
  await one.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect(one.getByRole('status').filter({ hasText: '5 of 7' })).toBeVisible()
  // two at once in one window are both kept
  await one.evaluate(() => { for (const b of document.querySelectorAll<HTMLElement>('[role=switch][aria-checked=false]')) b.click() })
  await expect.poll(async () => (await on())?.length).toBe(7)
  await house.close()
})

test('a wrong password says so, the right one opens Home, where the creature that lives here is', async ({ page }) => {
  await page.goto(`${house.base}/new`)
  await page.getByLabel('Password').fill('nope')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('alert')).not.toBeEmpty()
  await page.getByLabel('Password').fill(DEMO_PASSWORD)
  await page.keyboard.press('Enter')
  // the app opens on Home, and whoever lives here is one press away
  await expect(page.getByRole('heading', { level: 1, name: 'Home' })).toBeVisible()
  await page.getByRole('list', { name: 'Your home now' }).getByRole('link', { name: /^Alba,/ }).click()
  await expect(page.getByRole('heading', { name: 'Alba is awake' })).toBeVisible()
  await expect(page.getByText('Draw a tide clock')).toBeVisible()
  await expect(page).toHaveTitle('Alba · Evoflock')
})

for (const colorScheme of ['light', 'dark'] as const) test(`dark until another look is chosen, on a computer that is ${colorScheme}`, async ({ page }) => {
  await page.emulateMedia({ colorScheme })
  const look = page.locator('html')
  await page.goto(house.base)
  await expect(look).toHaveAttribute('data-theme', 'dark')
  await page.evaluate(() => localStorage.setItem('theme', 'system'))
  await page.reload()
  await expect(look).toHaveAttribute('data-theme', colorScheme)
  // nothing chosen on the page of the desktop app: what the app says, which comes as the computer's
  await page.addInitScript(() => { localStorage.removeItem('theme'); (window as unknown as { wrenApp: object }).wrenApp = {} })
  await page.reload()
  await expect(look).toHaveAttribute('data-theme', colorScheme)
})

test('in the app only what one may want to copy can be selected, and a held key opens no second window', async ({ page, context }) => {
  await page.addInitScript(() => { (window as unknown as { wrenApp: object }).wrenApp = {} })
  await enter(page, '#/talk')
  const chosen = () => page.evaluate(() => String(getSelection()).trim())
  const said = page.locator('.tbg')
  await expect(said.first()).toBeVisible()
  // nothing was pressed yet, and a heading is no text to copy
  await page.keyboard.press('ControlOrMeta+a')
  expect(await chosen()).toBe('')
  await page.goto(`${house.base}/#/costs`)
  await page.locator('#page h1').first().click({ clickCount: 3 })
  await page.keyboard.press('ControlOrMeta+a')
  expect(await chosen()).toBe('')
  // in a message: that message, whole, and nothing around it
  await page.goto(`${house.base}/#/talk`)
  const words = (await said.first().innerText()).trim()
  await said.first().click()
  await page.keyboard.press('ControlOrMeta+a')
  expect((await chosen()).replace(/\s+/g, ' ')).toBe(words.replace(/\s+/g, ' '))
  // a press beside it lets go of it
  await page.locator('.side .gap').click()
  expect(await chosen()).toBe('')
  // a field keeps its own
  await page.keyboard.press('ControlOrMeta+k')
  await page.keyboard.type('tide')
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.type('moon')
  await expect(page.locator('input:focus')).toHaveValue('moon')
  await page.keyboard.press('Escape')
  // links are neither dragged nor opened outside
  const work = page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: /^Everything/ })
  expect(await work.evaluate((a) => { const c = getComputedStyle(a); return [c.cursor, c.getPropertyValue('-webkit-user-drag'), c.userSelect] })).toEqual(['default', 'none', 'none'])
  await work.click({ modifiers: ['ControlOrMeta'] })
  await expect(page).toHaveURL(/#\/work$/)
  expect(context.pages()).toHaveLength(1)
  // the menu of the right button has no address of a page of the app
  await work.click({ button: 'right' })
  await expect(page.getByRole('menuitem', { name: /Open/ })).toBeVisible()
  await expect(page.getByRole('menuitem', { name: /address/ })).toHaveCount(0)
})

test('in a browser the page can be selected as any other', async ({ page }) => {
  await enter(page, '#/costs')
  await page.keyboard.press('ControlOrMeta+a')
  expect(await page.evaluate(() => String(getSelection()).length)).toBeGreaterThan(40)
})

test('in the app on a Mac the page leaves room for the buttons of a window without a title bar', async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as { wrenApp: object; full: (on: boolean) => void }
    w.wrenApp = { mac: true, onFullScreen: (fn: (on: boolean) => void) => { w.full = fn; fn(false) } }
  })
  await enter(page, '#/c/1')
  const full = (on: boolean) => page.evaluate((x) => (window as unknown as { full: (on: boolean) => void }).full(x), on)
  /** what stands where the three buttons are */
  const under = () => page.evaluate(() => [...document.querySelectorAll('#pg *')].filter((e) => { const r = e.getBoundingClientRect(); return !e.childElementCount && e.textContent!.trim() && e.checkVisibility() && r.width > 1 && r.left < 76 && r.top < 36 && r.bottom > 16 }).map((e) => e.textContent))
  const name = page.locator('#menu .sdwm'), back = page.getByRole('button', { name: 'Back', exact: true })
  for (const width of [1440, 1100, 700]) { await page.setViewportSize({ width, height: 800 }); await expect.poll(under).toEqual([]) }
  await page.setViewportSize({ width: 1440, height: 800 })
  await expect(name).toBeHidden()
  // the way back and forward
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: /^Everything/ }).click()
  await expect(page).toHaveURL(/#\/work$/)
  await back.click()
  await expect(page).toHaveURL(/#\/c\/1$/)
  await page.getByRole('button', { name: 'Forward' }).click()
  await expect(page).toHaveURL(/#\/work$/)
  // in full screen the buttons are gone, and the name stands there
  await full(true)
  await expect(name).toBeVisible()
  // the top edge moves the window, but not where something can be pressed
  const region = (s: string) => page.locator(s).first().evaluate((e) => getComputedStyle(e).getPropertyValue('-webkit-app-region') || getComputedStyle(e).getPropertyValue('app-region'))
  expect([await region('.grab'), await region('.sdtp'), await region('.sdar'), await region('#menu a')]).toEqual(['drag', 'drag', 'no-drag', 'no-drag'])
})

test('the menu at the side has the same places in every size, with the agents in it', async ({ page }) => {
  await enter(page, '#/c/1', { size: 'one' })
  const places = ['Home', 'Everything', 'Projects', 'Talks', 'Tide clock', 'Agents', 'Alba', 'Moss', 'Pip', 'How it works', 'App settings'], own = page.getByRole('navigation', { name: 'Pages of Alba' }).getByRole('link')
  expect(await entries(page)).toEqual(places)
  for (const size of ['team', 'lab']) {
    await page.evaluate((s) => import('/lib/look.js' as string).then((m) => m.setSize(s)), size)
    await expect.poll(() => entries(page)).toEqual(places)
  }
  // the pages of one agent are under its name, while you look at it
  expect(await own.allInnerTexts()).toEqual(['Now', 'Story', 'Mind', 'Versions', 'Settings'])
  await own.filter({ hasText: 'Mind' }).click()
  await expect(page).toHaveURL(/#\/c\/1\/mind$/)
  await expect(page.locator('#its').getByRole('link', { name: 'Mind' })).toHaveAttribute('aria-current', 'page')
  // in the menu the one that is open is marked, with how it is; its name stands once at the head of the page
  const main = page.getByRole('navigation', { name: 'Main' })
  await expect(main.getByRole('link', { name: /^Alba\s*, awake\.$/ })).toHaveAttribute('aria-current', 'page')
  await expect(main.getByRole('link', { name: /^Agents/ })).not.toHaveAttribute('aria-current')
  await expect(page.locator('#its').getByText('Alba', { exact: true })).toHaveCount(1)
  await expect(page.locator('#its').getByRole('link', { name: /^All/ })).toHaveCount(0)
  // another one opens with its talk; what is about it stands behind a button there
  await main.getByRole('link', { name: /^Moss/ }).click()
  await expect(page).toHaveURL(/#\/talk\/\d+$/)
  await page.getByRole('link', { name: 'About Moss' }).click()
  await expect(page).toHaveURL(/#\/c\/2$/)
  // the page that slides away can have the same link for a moment
  await page.locator('#page > .body:not([inert])').getByRole('link', { name: 'Back to its talk' }).click()
  await expect(page).toHaveURL(/#\/talk\/\d+$/)
  await main.getByRole('link', { name: /^Agents/ }).click()
  await expect(main.getByRole('link', { name: /^Agents/ })).toHaveAttribute('aria-current', 'page')
  // the page before is there until this one has come
  await expect(page.locator('#page h1')).toHaveCount(1)
  await page.getByRole('link', { name: 'Lab', exact: true }).click()
  await expect(page.locator('#page h1')).toHaveCount(1)
  await expect(page.locator('#page h1')).toHaveText(/^Lab/)
  await expect(own).toHaveCount(0)
})

for (const width of [1440, 1100]) test(`the mark in the menu lies behind the place that is open, ${width} px wide`, async ({ page }) => {
  await enter(page, '#/agents', { width })
  for (const at of ['agents', 'work', 'app', 'agents']) {
    await page.evaluate((h) => { location.hash = `#/${h}` }, at)
    await expect.poll(() => page.evaluate(() => {
      const nav = document.querySelector('#menu nav')!, a = nav.querySelector('a[aria-current]')!.getBoundingClientRect(), b = nav.querySelector('.lq > span')!.getBoundingClientRect()
      return Math.max(Math.abs(a.left - b.left), Math.abs(a.top - b.top), Math.abs(a.width - b.width), Math.abs(a.height - b.height))
    }), at).toBeLessThan(3)
  }
  // it stays there while the pointer goes over the other places, which only get a quiet ground of their own
  const off = () => page.evaluate(() => { const nav = document.querySelector('#menu nav')!, a = nav.querySelector('a[aria-current]')!.getBoundingClientRect(), b = nav.querySelector('.lq > span')!.getBoundingClientRect(); return Math.abs(a.top - b.top) })
  for (const name of [/^Tide clock/, /^Everything/, /^App settings/]) {
    const link = page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name })
    await link.hover()
    await page.waitForTimeout(450)
    expect(await off(), String(name)).toBeLessThan(3)
    expect(await link.evaluate((e) => getComputedStyle(e).backgroundColor)).not.toBe('rgba(0, 0, 0, 0)')
  }
})

test('on a phone there are five places, and the rest is under More', async ({ page }) => {
  await enter(page, '#/c/1/story', { size: 'team', width: 320, height: 700 })
  expect(await page.getByRole('navigation', { name: 'Main' }).getByRole('link').locator('.el').allInnerTexts()).toEqual(['Home', 'Everything', 'Projects', 'Agents', 'More'])
  await expect(page.getByRole('navigation', { name: 'Pages of Alba' }).getByRole('link', { name: 'Story' })).toHaveAttribute('aria-current', 'page')
  const settings = page.getByRole('navigation', { name: 'Pages of Alba' }).getByRole('link', { name: 'Settings' })
  await settings.click()
  await expect(settings).toHaveAttribute('aria-current', 'page')
  await expect(settings).toBeInViewport({ ratio: 0.99 })
  expect(await sideways(page)).toBe(false)
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'More' }).click()
  await page.locator('#page').getByRole('link', { name: /^Lab/ }).click()
  await expect(page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'More' })).toHaveAttribute('aria-current', 'page')
})

test('where nobody ever woke the welcome opens, also when its last press failed, and it ends with the first one', async ({ page }) => {
  let done = false, one: object = { state: 'empty', alive: false, lifeId: null, birth: null }
  // before the sign-in the house refuses, as it does without this
  const say = (what: string, more: () => object) => page.route(`**/api/${what}`, async (r) => { const response = await r.fetch(); await (response.ok() ? r.fulfill({ response, json: { ...await response.json(), ...more() } }) : r.fulfill({ response })) })
  await say('creatures', () => ({ creatures: [{ id: 1, name: null, ...one }] }))
  await say('setup', () => ({ setupDone: done }))
  const opens = async (at: string, hash: RegExp, menu: boolean) => { await page.goto(`${house.base}/?${at}#/models`); await expect(page).toHaveURL(hash); await expect(page.locator('#menu')).toBeVisible({ visible: menu }) }
  await enter(page)
  await expect(page).toHaveURL(/#\/start$/)
  await expect(page.locator('.ldg')).toBeHidden()
  done = true
  await opens('refused', /#\/start$/, false)
  one = { ...one, birth: { state: 'failed', error: 'no room' } }
  await opens('failed', /#\/start$/, false)
  one = { ...one, birth: { state: 'preparing' } }
  await opens('preparing', /#\/models$/, true)
  one = { state: 'dead', alive: false, lifeId: 1, birth: null }
  await opens('over', /#\/models$/, true)
})

test('a house that does not answer is not taken for a new one', async ({ page }) => {
  await enter(page)
  await page.route('**/api/creatures', (r) => r.fulfill({ status: 502, json: { ok: false, error: 'away' } }))
  await page.goto(`${house.base}/?away#/models`)
  await expect(page.locator('#menu')).toBeVisible()
  await expect(page).toHaveURL(/#\/models$/)
})

test('a page opens under its address, back goes back, and an address of nothing says so', async ({ page }) => {
  const wrong = await enter(page)
  await page.getByRole('link', { name: 'Story', exact: true }).click()
  await expect(page).toHaveURL(/#\/c\/1\/story$/)
  await expect(page).toHaveTitle('Story, Alba · Evoflock')
  await settled(page)
  await expect(page.locator('#page h1')).toBeFocused()
  await page.goBack()
  await expect(page.getByRole('heading', { name: 'Alba is awake' })).toBeVisible()
  await page.locator('#menu').getByRole('link', { name: /^Moss/ }).click()
  // from the menu it opens with its talk, and what is about it is behind a button there
  await page.getByRole('link', { name: 'About Moss' }).click()
  await expect(page.getByRole('heading', { name: /^Moss is/ })).toBeVisible()
  await expect(page.getByRole('navigation', { name: 'Pages of Moss' })).toBeVisible()
  await page.evaluate(() => { location.hash = '#/nowhere' })
  await expect(page.getByRole('heading', { name: 'There is no such page' })).toBeVisible()
  await page.evaluate(() => { location.hash = '#/c/77' })
  await expect(page.getByRole('heading', { name: 'Nobody lives here' })).toBeVisible()
  expect(wrong).toEqual([])
})

test('addresses of before lead to the page that took their place', async ({ page }) => {
  await enter(page, '#/c/2/talk')
  await expect(page).toHaveURL(/#\/talk\/\d+$/)
  await expect(page.getByRole('heading', { name: 'Moss' }).first()).toBeVisible()
  for (const [was, now] of [['#/all', '#/agents'], ['#/everyone/list', '#/agents'], ['#/team', '#/agents'], ['#/team/day', '#/agents/days'], ['#/evolution', '#/agents/bodies'], ['#/morning/asks', /^#\/talk/], ['#/inbox/yes', '#/work'], ['#/c/2/now', '#/c/2'], ['#/story/3', '#/c/2/story'], ['#/c/1/settings', '#/c/1/own'], ['#/settings', '#/app'], ['#/society/boards', '#/agents'], ['#/nursery', '#/birth']] as const) {
    await page.evaluate((h) => { location.hash = h }, was)
    await expect.poll(() => new URL(page.url()).hash, was).toMatch(typeof now === 'string' ? new RegExp(`^${now}$`) : now)
    await settled(page)
  }
})

test('the heads open the one chat, and what is written there is sent once', async ({ page }) => {
  const wrong = await enter(page, '#/c/2')
  await page.getByRole('button', { name: 'Write to Moss' }).click()
  const words = page.getByLabel('Your words')
  await expect(words).toBeFocused()
  await words.fill('Is <b>this</b> yours?')
  await words.press('Enter')
  await expect(page.getByRole('log').getByText('Is <b>this</b> yours?')).toHaveCount(1)
  await expect(words).toHaveValue('')
  await words.press('Escape')
  await expect(words).toBeHidden()
  expect(wrong).toEqual([])
})

for (const [where, hash, label] of [['the small chat', '#/c/2', 'Your words'], ['Talk', '#/talk', '']] as const) {
  test(`what is written and sent within one frame leaves the box of ${where} empty, and the next words go alone`, async ({ page }) => {
    await enter(page, hash)
    if (label) await page.getByRole('button', { name: 'Write to Moss' }).click()
    const words = label ? page.getByLabel(label) : page.locator('#tw')
    await expect(words).toBeVisible()
    await words.evaluate((t: HTMLTextAreaElement) => {
      t.value = 'Quick one'; t.dispatchEvent(new Event('input', { bubbles: true }))
      t.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))
    })
    const said = (text: string) => (label ? page.getByRole('log') : page.locator('.body:not([inert])')).getByText(text, { exact: true }).first()
    await expect(said('Quick one')).toBeVisible()
    await expect(words).toHaveValue('')
    await words.pressSequentially('And this'); await words.press('Enter')
    await expect(said('And this')).toBeVisible()
    await expect(words).toHaveValue('')
  })
}

test('what the home answers in a few words is shown as a sentence, and the name of a file stays as it is', async ({ page }) => {
  await enter(page, '#/c/2')
  for (const [answer, shown] of [['no such creature', 'No such creature.'], ['notes.md is being read', 'notes.md is being read.'], ['It is full.', 'It is full.']] as const) {
    await page.route('**/pause', (r) => r.fulfill({ status: 409, json: { ok: false, error: answer } }))
    await page.route('**/command', (r) => r.fulfill({ status: 409, json: { ok: false, error: answer } }))
    await page.getByRole('button', { name: 'Pause it for a while' }).click()
    await page.getByRole('dialog').getByRole('button', { name: /tomorrow/i }).click()
    await expect(page.locator('.cxt')).toHaveText(shown)
    await page.unrouteAll()
  }
})

test('whoever was woken is there at once: after a change that came while the app was asking, and when another answer is slow', async ({ page }) => {
  await enter(page, '#/agents')
  const r = await page.evaluate(async () => {
    const at = '/lib/house.js', { house, refresh } = await import(at), has = (n: string) => house.creatures.some((c: { name: string }) => c.name === n)
    const wake = (name: string) => fetch('/api/creatures', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ runtime: 'container', mode: 'with', lifespanDays: null, name, model: house.creatures[0].model }) })
    const own = window.fetch, late = (part: string, ms: number) => { window.fetch = async (...a) => { const r = await own(...a); if (String(a[0]).includes(part)) await new Promise((go) => { setTimeout(go, ms) }); return r } }
    await refresh()
    // the app asks already, and hears of before; somebody is woken, and the page asks again
    late('/api/creatures', 400)
    void refresh(); await new Promise((go) => { setTimeout(go, 200) })
    window.fetch = own
    const said = await wake('Quinn'); await refresh()
    const first = has('Quinn')
    // one of the other answers takes long
    late('/api/trials', 4000)
    await wake('Robin'); void refresh(); await new Promise((go) => { setTimeout(go, 1500) })
    const second = has('Robin')
    // the one that was asked already, before somebody is woken, is the slow one: its old list must not come back over the new one
    window.fetch = own; await refresh(); await refresh(); late('/api/trials', 3000)
    const slow = refresh(); await new Promise((go) => { setTimeout(go, 300) })
    window.fetch = own
    await wake('Sandy'); void refresh(); await new Promise((go) => { setTimeout(go, 800) })
    const third = has('Sandy'); await slow
    return { status: said.status, said: (await said.text()).slice(0, 200), first, second, third, kept: has('Sandy'), drawn: document.querySelector('#page')!.textContent!.includes('Robin') }
  })
  expect(r).toMatchObject({ status: 200, first: true, second: true, third: true, kept: true, drawn: true })
})

test('pausing works from the page, and can be ended there', async ({ page }) => {
  await enter(page, '#/c/2')
  await page.getByRole('button', { name: 'Pause it for a while' }).click()
  await page.getByRole('dialog').getByRole('button', { name: /tomorrow/i }).click()
  await expect(page.getByRole('heading', { name: 'Moss is on pause' })).toBeVisible()
  await page.getByRole('button', { name: 'End the pause' }).click()
  await expect(page.getByRole('heading', { name: 'Moss is resting' })).toBeVisible()
})

test('a right click and Shift F10 open the same menu, and Escape gives the focus back', async ({ page }) => {
  await enter(page)
  const moss = page.locator('#menu').getByRole('link', { name: /^Moss/ })
  await moss.click({ button: 'right' })
  await expect(page.getByRole('menuitem', { name: 'Its story' })).toBeVisible()
  await page.keyboard.press('Escape')
  await moss.focus()
  await page.keyboard.press('Shift+F10')
  await expect(page.getByRole('menuitem', { name: 'Its page' })).toBeFocused()
  await page.keyboard.press('ArrowDown')
  await expect(page.getByRole('menuitem', { name: 'Write to it' })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(moss).toBeFocused()
})

test('nothing scrolls sideways, from a small phone to a wide screen; narrow windows get the phone’s menu', async ({ page }) => {
  await enter(page)
  for (const width of [320, 390, 640, 959, 960, 1100, 1440, 2200]) {
    await page.setViewportSize({ width, height: 800 })
    await expect(page.locator('html')).toHaveClass(width < 960 ? /\bm\b/ : /^(?!.*\bm\b)/)
    await expect(page.locator('.tabs')).toHaveCount(width < 960 ? 1 : 0)
    expect(await sideways(page), String(width)).toBe(false)
  }
})

test('on a phone everything that can be pressed is large enough, and Talk is a tab', async ({ page }) => {
  await enter(page, '#/c/1', { width: 390, height: 844 })
  // a button of 44 px can be measured as 43.99997 while the page comes in
  const small = await page.evaluate(() => [...document.querySelectorAll('#pg a, #pg button')].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && !e.classList.contains('skip') && !e.closest('p') && (r.height < 43.5 || r.width < 43.5) }).map((e) => e.textContent))
  expect(small).toEqual([])
  await page.getByRole('button', { name: 'Write to Alba' }).click()
  await expect(page).toHaveURL(/#\/talk\/\d+$/)
})

for (const theme of ['dark', 'light']) {
  test(`every text on the page can be read: ${theme}`, async ({ page }) => {
    await enter(page, '#/', { theme })
    const weak = await page.evaluate(() => {
      const rgb = (c: string) => (c.match(/[\d.]+/g) ?? []).map(Number), lum = (c: number[]) => c.slice(0, 3).map((v) => { const x = v / 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4 }).reduce((a, v, i) => a + v * [0.2126, 0.7152, 0.0722][i]!, 0)
      const under = (e: Element | null): number[] | null => { for (; e; e = e.parentElement) { const s = getComputedStyle(e); if (s.backgroundImage !== 'none') return null; const c = rgb(s.backgroundColor); if ((c[3] ?? 1) === 1) return c } return [0, 0, 0] }
      return [...document.querySelectorAll('#pg *')].filter((e) => [...e.childNodes].some((n) => n.nodeType === 3 && n.nodeValue!.trim()) && (e as HTMLElement).offsetParent && !e.closest('.vh,.skip,.lqnav a[aria-current]')).flatMap((e) => {
        const s = getComputedStyle(e), b = under(e)
        if (parseFloat(s.fontSize) < 14) return [`small: ${e.textContent}`]
        if (!b) return []
        const [x, y] = [lum(rgb(s.color)), lum(b)].sort((p, q) => q - p) as [number, number]
        return (x + 0.05) / (y + 0.05) < 4.5 ? [`${e.textContent} ${s.color}`] : []
      })
    })
    expect(weak).toEqual([])
  })
}

test('when the server is gone the page stays, and says that it is old', async ({ page }) => {
  await enter(page)
  await page.route('**/api/**', (r) => r.abort())
  await page.evaluate(() => import('/lib/house.js' as string).then((m) => m.refresh()))
  await expect(page.getByText('Evoflock doesn’t answer')).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Alba is awake' })).toBeVisible()
})

for (const [theme, ivory] of [['dark', 'rgb(245, 242, 234)'], ['light', 'rgb(20, 24, 28)']] as const) {
  test(`buttons are pills of one look on every page, and the main one leads on with an arrow: ${theme}`, async ({ page }) => {
    await enter(page, '#/c/1', { theme })
    const main = page.getByRole('link', { name: 'Give Alba a job' })
    await expect(main).toHaveCSS('background-color', ivory)
    expect(await main.evaluate((e) => getComputedStyle(e, '::after').width)).toBe('32px')
    for (const hash of ['#/models', '#/connections', '#/lab', '#/family', '#/agents', '#/c/1/controls', '#/account', '#/guide/team', '#/birth/2']) {
      await page.evaluate((h) => { location.hash = h }, hash)
      await settled(page)
      await expect(page.locator('#page .btn').first(), hash).toBeVisible()
      expect(await page.locator('#page .btn').evaluateAll((l) => l.filter((e) => (e as HTMLElement).offsetParent && parseFloat(getComputedStyle(e).borderTopLeftRadius) * 2 < e.clientHeight).map((e) => e.textContent)), hash).toEqual([])
    }
  })
}

test('the app brings its own letters and its name, and takes nothing from the internet', async ({ page }) => {
  const asked: string[] = []
  page.on('request', (r) => asked.push(r.url()))
  const wrong = await enter(page, '#/c/1')
  await page.evaluate(() => document.fonts.ready)
  const font = (sel: string) => page.locator(sel).first().evaluate((e) => getComputedStyle(e).fontFamily.split(',')[0]!.replaceAll(/['"]/g, '').trim())
  expect(await font('#page h1')).toBe('Bricolage Grotesque')
  expect(await font('#page .body')).toBe('Nunito')
  expect(await page.evaluate(() => ['700 32px "Bricolage Grotesque"', '500 15px Nunito', '400 17px Fraunces'].every((f) => document.fonts.check(f)))).toBe(true)
  const fonts = asked.filter((u) => u.endsWith('.woff2'))
  expect(fonts.length).toBeGreaterThan(0)
  expect(asked.every((u) => u.startsWith(house.base))).toBe(true)
  const type = await page.evaluate((u) => fetch(u).then((r) => r.headers.get('content-type')), fonts[0]!)
  expect(type).toBe('font/woff2')
  // the name on the door: at the top of the menu, and still there as a picture when the menu is narrow
  const mark = page.locator('.sdwm')
  await expect(mark).toHaveText('evoflock')
  await page.setViewportSize({ width: 1100, height: 800 })
  await expect(mark.locator('img')).toBeVisible()
  expect(await sideways(page)).toBe(false)
  expect(wrong).toEqual([])
})

test('a menu longer than the window keeps the settings in reach', async ({ page }) => {
  await enter(page, '#/front'); await page.setViewportSize({ width: 1280, height: 330 })
  const settings = page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'App settings' })
  const rest = page.locator('nav.side > .sdsc')
  expect(await rest.evaluate((e) => e.scrollHeight > e.clientHeight), 'the menu is longer').toBe(true)
  await expect(settings).toBeInViewport({ ratio: 1 })
  // nothing of the menu lies under them, so they need no ground of their own, which would be a slab on the Mac's glass
  const ends = (await rest.boundingBox())!, row = (await settings.boundingBox())!
  expect(ends.y + ends.height).toBeLessThanOrEqual(row.y)
  // the mark is on the open page, also after the menu was scrolled; the settings show by themselves that they are open
  const agents = page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: /^Agents/ })
  // it lies under the words of the open entry, never over them: of one that stands by itself, and of a heading
  const readable = (l: typeof agents) => l.evaluate((e) => { const mark = [...document.querySelectorAll<HTMLElement>('nav.side .lq, nav.side .lq > span')]; for (const m of mark) m.style.pointerEvents = 'auto'; const r = e.querySelector('.sdtx')!.getBoundingClientRect(), top = document.elementFromPoint(r.x + 8, r.y + r.height / 2); for (const m of mark) m.style.pointerEvents = ''; return e.contains(top) })
  const home = page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Home', exact: true })
  await expect(page.locator('nav.side')).toHaveClass(/\bon\b/)
  expect(await readable(home), 'the words of Home can be read').toBe(true)
  await agents.click(); await expect(agents).toHaveAttribute('aria-current', 'page')
  expect(await readable(agents), 'the words of Agents can be read').toBe(true)
  await rest.evaluate((e) => { e.scrollTop = 40 })
  await expect.poll(async () => Math.abs((await page.locator('nav.side .lq > span').first().boundingBox())!.y - (await agents.boundingBox())!.y)).toBeLessThan(2)
  await settings.click(); await expect(settings).toHaveAttribute('aria-current', 'page')
  await expect(page.locator('nav.side')).not.toHaveClass(/\bon\b/)
  expect(await settings.evaluate((e) => getComputedStyle(e).backgroundColor)).not.toBe('rgba(0, 0, 0, 0)')
})

test('the app that opens before its house answers goes on by itself once it does', async ({ page }) => {
  await enter(page, '#/agents')
  let away = true
  await page.route('**/api/setup', (r) => (away ? r.abort() : r.continue()))
  await page.reload()
  await expect(page.getByRole('alert')).toContainText('Evoflock can’t be reached')
  away = false
  await expect(page.getByRole('heading', { level: 1, name: 'Agents' })).toBeVisible({ timeout: 15_000 })
})

test('an address of something that is gone leads to where such things are, and offers no second try', async ({ page }) => {
  await enter(page, '#/agents'); await page.evaluate(() => { location.hash = '#/train/aaaaaaaaaaaa' })
  const gone = page.locator('#page').getByRole('heading', { name: 'This isn’t here any more' })
  await expect(gone).toBeVisible()
  await expect(page.getByRole('button', { name: 'Try again' })).toHaveCount(0)
  await page.getByRole('link', { name: 'Go to Train' }).click()
  await expect(page.getByRole('heading', { name: 'What should Alba get better at?' })).toBeVisible()
})
