// The settings of the new look: features, this app, safety, computers and the limits of one creature, over a real house.
import { expect, test, type Page } from '@playwright/test'
import { demo, DEMO_PASSWORD, type Demo } from './fixtures/demo.ts'
import { sideways, small, weak } from './fixtures/look-checks.ts'

let house: Demo
test.beforeEach(async () => { house = await demo({ size: 3 }) })
test.afterEach(async () => { await house.close() })

async function signIn(page: Page, password = DEMO_PASSWORD): Promise<void> {
  await page.getByLabel('Password').fill(password)
  await page.keyboard.press('Enter')
}
async function enter(page: Page, hash: string, o: { width?: number; theme?: string } = {}): Promise<string[]> {
  const wrong: string[] = []
  await page.setViewportSize({ width: o.width ?? 1440, height: 900 })
  await page.addInitScript((t) => { if (!localStorage.getItem('theme')) localStorage.setItem('theme', t) }, o.theme ?? 'dark')
  await page.goto(`${house.base}/${hash}`)
  await page.getByLabel('Password').waitFor()
  page.on('pageerror', (e) => wrong.push(String(e)))
  await signIn(page)
  await page.locator('#page h1').waitFor()
  return wrong
}
const press = (page: Page, name: string | RegExp) => page.locator('#page').getByRole('button', { name }).click()
const read = (page: Page, path: string) => page.evaluate(async (p) => (await fetch(`/api${p}`)).json(), path)
const choose = async (page: Page, list: string | RegExp, option: string) => { await page.getByRole('combobox', { name: list }).click(); await page.getByRole('option', { name: option, exact: true }).click() }

test('features are kept by the house: one that is off is hidden on every device, its pages offer to switch it on, a refusal takes it back', async ({ page, browser }) => {
  const wrong = await enter(page, '#/features')
  const menu = page.getByRole('navigation', { name: 'Main' }), flask = page.getByRole('link', { name: /^Lab/ }), lab = page.getByRole('switch', { name: 'Lab', exact: true }), talk = page.getByRole('switch', { name: 'Talk', exact: true })
  await expect(page.getByRole('heading', { level: 1, name: 'Features' })).toBeVisible()
  await expect(page.getByText('7 of 7 switched on')).toBeVisible()
  // the knob sits in the middle of its switch, however high a control is here
  expect(await page.locator('#page .sw').evaluateAll((l) => l.map((b) => { const a = b.getBoundingClientRect(), k = b.firstElementChild!.getBoundingClientRect(); return Math.abs(Math.round(a.top + a.height / 2 - k.top - k.height / 2)) }))).toEqual(Array(7).fill(0))
  await expect(page.getByRole('button', { name: 'Breed and test' })).toHaveAttribute('aria-pressed', 'true')
  await talk.click()
  await expect(talk).toHaveAttribute('aria-checked', 'false')
  // without Talk an agent opens with its own page
  await expect(menu.getByRole('link', { name: /^Alba/ })).toHaveAttribute('href', '#/c/1')
  await expect(flask).toHaveCount(1)
  await expect.poll(async () => (await read(page, '/setup')).features).toEqual(['breed', 'auto', 'team', 'white', 'mind', 'lab'])
  // a start switches on its own set; breeding is in each, and keeps the Lab's page for mixing
  await page.getByRole('button', { name: 'Get work done' }).click()
  await expect(page.getByText('2 of 7 switched on')).toBeVisible()
  await expect(lab).toHaveAttribute('aria-checked', 'false')
  await expect(flask).toHaveCount(1)
  await expect.poll(async () => (await read(page, '/setup')).features).toEqual(['breed', 'auto'])
  const other = await browser.newPage()
  await other.goto(`${house.base}/#/tests`)
  await signIn(other)
  await expect(other.getByRole('heading', { level: 1, name: 'Lab is switched off' })).toBeVisible()
  await expect(other.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: /^Alba/ })).toHaveAttribute('href', '#/c/1')
  // Everything has no other view than the work now
  await other.goto(`${house.base}/#/work`)
  await expect(other.getByRole('heading', { level: 1, name: 'Work' })).toBeVisible()
  await expect(other.getByRole('navigation', { name: 'What you see of everything' })).toHaveCount(0)
  await other.goto(`${house.base}/#/c/1`)
  await expect(other.getByRole('navigation', { name: /^Pages of/ }).getByRole('link')).toHaveText(['Now', 'Versions', 'Settings'])
  await other.goto(`${house.base}/#/tests`)
  await other.locator('#page > .body').last().getByRole('button', { name: 'Switch it on' }).click() // the page of before may still be on its way out
  await expect(other.getByRole('heading', { level: 1, name: 'Lab is switched off' })).toHaveCount(0)
  await expect(other.getByRole('heading', { level: 1 })).toBeVisible()
  expect((await read(other, '/setup')).features).toEqual(['breed', 'auto', 'lab'])
  await other.close()
  // the address of before leads here
  await page.goto(`${house.base}/#/size`)
  await expect(page).toHaveURL(/#\/features$/)
  await page.route('**/api/setup', (r) => (r.request().method() === 'POST' ? r.fulfill({ status: 500, contentType: 'application/json', body: '{"ok":false,"error":"the disk is full"}' }) : r.continue()))
  await page.getByRole('switch', { name: 'Whiteboards' }).click()
  await expect(page.getByRole('alert')).toHaveText('The disk is full.')
  await expect(page.getByRole('switch', { name: 'Whiteboards' })).toHaveAttribute('aria-checked', 'false')
  expect(wrong).toEqual([])
})

test('light or dark, and a new password that is the only one from then on', async ({ page }) => {
  const wrong = await enter(page, '#/app')
  await choose(page, 'Light or dark: Dark', 'Light')
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
  await press(page, 'Change it')
  await page.getByLabel('New password').fill('short')
  await press(page, 'Change it')
  await expect(page.getByRole('alert')).toHaveText('At least 8 characters.')
  await page.getByLabel('New password').fill('a much longer one')
  await page.getByLabel('The same again').fill('a much longer on')
  await press(page, 'Change it')
  await expect(page.getByRole('alert')).toHaveText('This is not the same as above.')
  await page.getByLabel('The same again').fill('a much longer one')
  await press(page, 'Change it')
  await expect(page.getByRole('status').filter({ hasText: 'The password is changed.' })).toBeVisible()
  await page.context().clearCookies()
  await page.reload()
  await signIn(page)
  await expect(page.getByRole('alert')).not.toBeEmpty()
  await signIn(page, 'a much longer one')
  await expect(page.getByRole('heading', { level: 1, name: 'This app' })).toBeVisible()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
  expect(wrong).toEqual([])
})

/** Opens one of the four of Costs and safety. */
const tile = (page: Page, words: string) => page.getByRole('group', { name: 'What you can look at' }).getByRole('button', { name: words }).click()

test('safety: the internet and programs are switched off for one of them, after a question', async ({ page }) => {
  const wrong = await enter(page, '#/safety')
  const all = page.locator('.sfm'), it = all.nth(0)
  await tile(page, 'computer itself')
  await expect(all).toHaveCount(3)
  const name = (await it.locator('b').textContent())!
  await expect(it).toContainText('Uses the internet, and controls the whole computer it lives on.')
  const net = it.getByRole('switch', { name: `${name} can use the internet` }), programs = it.getByRole('switch', { name: `${name} can run programs` })
  await net.click()
  const box = page.getByRole('dialog')
  await expect(box).toContainText('cuts short what it is doing now')
  await box.getByRole('button', { name: 'Not now' }).click()
  await expect(net).toHaveAttribute('aria-checked', 'true')
  await net.click()
  await box.getByRole('button', { name: 'No internet' }).click()
  await expect(net).toHaveAttribute('aria-checked', 'false')
  await expect(page.getByRole('status').filter({ hasText: `${name} has no internet now.` })).toBeVisible()
  await expect(it).toContainText('what it set up there before can go on running')
  await programs.click()
  await box.getByRole('button', { name: 'No programs' }).click()
  await expect(it).toContainText('Has no internet and can’t run programs.')
  expect((await read(page, '/c/1/bounds')).bounds).toMatchObject({ internet: false, commands: false })
  // one whose engine is too old says why
  await expect(all.nth(2)).toContainText('Its engine has to be updated')
  await expect(all.nth(2).getByRole('switch').nth(1)).toBeDisabled()
  // a no is said, and the switch shows what is true
  await page.route('**/api/c/2/bounds', (r) => (r.request().method() === 'PUT' ? r.fulfill({ status: 500, contentType: 'application/json', body: '{"ok":false,"error":"this computer did not take it"}' }) : r.continue()))
  await all.nth(1).getByRole('switch').nth(0).click()
  await box.getByRole('button', { name: 'No internet' }).click()
  await expect(page.getByRole('alert')).toHaveText('This computer did not take it.')
  await expect(all.nth(1).getByRole('switch').nth(0)).toHaveAttribute('aria-checked', 'true')
  await programs.click()
  await box.getByRole('button', { name: 'Let it' }).click()
  await expect(programs).toHaveAttribute('aria-checked', 'true')
  expect(wrong).toEqual([])
})

test('safety: with many of them four are shown, and all when asked', async ({ page }) => {
  await house.close(); house = await demo({ size: 7 })
  await enter(page, '#/safety')
  await tile(page, 'computer itself')
  await expect(page.locator('.sfm')).toHaveCount(4)
  await page.getByRole('button', { name: 'See all 7' }).click()
  await expect(page.locator('.sfm').getByRole('switch')).toHaveCount(14)
  await page.getByRole('button', { name: 'Show fewer' }).click()
  await expect(page.locator('.sfm')).toHaveCount(4)
})

test('safety: one press pauses everyone, another lets them go on, and the lab’s money is set', async ({ page }) => {
  const wrong = await enter(page, '#/safety')
  await tile(page, 'They remember')
  await expect(page.getByText('Alba remembers 5 things')).toBeVisible()
  await expect(page.getByRole('link', { name: 'Read them: Moss' })).toHaveAttribute('href', '#/c/2/memories')
  await press(page, 'Pause everyone')
  await expect(page.getByRole('heading', { name: 'Everyone is paused' })).toBeVisible()
  expect((await read(page, '/creatures')).creatures.map((c: { paused: boolean }) => c.paused)).toEqual([true, true, true])
  await press(page, 'Let them go on')
  await expect(page.getByRole('heading', { name: 'All is running' })).toBeVisible()
  expect((await read(page, '/creatures')).creatures.map((c: { paused: boolean }) => c.paused)).toEqual([false, false, false])
  await tile(page, 'today')
  await choose(page, /The lab’s jar/, '$20 a day')
  await expect(page.getByText('The lab’s jar: at most $20 a day')).toBeVisible()
  expect((await read(page, '/costs')).lab.limit).toBe(20)
  expect(wrong).toEqual([])
})

test('computers: how each stands, one taken out after a question, and a code to add another', async ({ page }) => {
  const now = Date.now(), hosts = [{ id: 'h1', name: 'attic', url: 'http://attic.local:8081', status: 'online', lastSeen: now }, { id: 'h2', name: 'garden', url: 'http://garden.local:8081', status: 'unreachable', lastSeen: now - 3 * 3_600_000 }]
  await page.route('**/api/hosts', (r) => r.fulfill({ json: { hosts } }))
  await page.route('**/api/hosts/h2', (r) => { hosts.pop(); return r.fulfill({ json: { ok: true } }) })
  await page.route('**/api/hosts/pair', (r) => r.fulfill({ json: r.request().postDataJSON()?.many ? { code: 'MOSS-7702', many: true, expiresAt: Date.now() + 59.5 * 60_000, command: 'curl -fsSL https://evoflock.com/install.sh | bash -s -- --join http://here:8080' } : { code: 'FERN-4418', many: false, expiresAt: Date.now() + 9.5 * 60_000, command: 'curl -fsSL https://evoflock.com/install.sh | bash -s -- --join http://here:8080' } }))
  const wrong = await enter(page, '#/computers')
  await expect(page.getByText('The computers your agents run on. Three, one can’t be reached.')).toBeVisible()
  // removing is behind Manage, with what it means
  await press(page, 'Manage garden')
  await expect(page.locator('article').filter({ hasText: 'garden' })).toContainText('3 h ago')
  await expect(page.locator('article').filter({ hasText: 'garden' })).toContainText('Nobody lives there. You can add it again at any time.')
  await press(page, 'Remove garden from the house')
  await expect(page.getByRole('dialog')).toContainText('Nobody lives there now.')
  await page.getByRole('button', { name: 'Remove it', exact: true }).click()
  await expect(page.getByText('The computers your agents run on. Two, both on.')).toBeVisible()
  // the house's own can't be removed, and says where the house can be moved
  await page.getByRole('button', { name: /^Manage / }).first().click()
  await expect(page.getByText('The house itself runs here, so it can’t be removed')).toBeVisible()
  await expect(page.getByRole('button', { name: /^Remove .* from the house$/ })).toHaveCount(0)
  await press(page, 'Add an environment')
  await press(page, 'Run one command there')
  await expect(page.getByText('bash -s -- --join http://here:8080')).toBeVisible()
  await expect(page.getByText('FERN-4418')).toBeVisible()
  await expect(page.getByText('Works once, for 10 more minutes.')).toBeVisible()
  hosts.push({ id: 'h3', name: 'kitchen', url: 'http://kitchen.local:8081', status: 'online', lastSeen: Date.now() })
  await expect(page.getByRole('heading', { name: 'kitchen is here' })).toBeVisible({ timeout: 8000 })
  // several at once: one code for all of them, and each is named as it comes
  await press(page, 'Add another')
  await press(page, 'Add several computers at once')
  await expect(page.getByText('MOSS-7702')).toBeVisible()
  await expect(page.getByText('Works for 60 more minutes, on as many computers as you like.')).toBeVisible()
  await expect(page.getByText('None of them is here yet.')).toBeVisible()
  hosts.push({ id: 'h4', name: 'rack-01', url: 'https://10.0.0.4:8444', status: 'online', lastSeen: Date.now(), linked: true } as any, { id: 'h5', name: 'rack-02', url: 'https://10.0.0.5:8444', status: 'online', lastSeen: Date.now(), linked: true } as any)
  await expect(page.getByText('Here so far: rack-01 and rack-02.')).toBeVisible({ timeout: 8000 })
  await press(page, 'Done')
  await expect(page.getByRole('button', { name: 'Add an environment' })).toHaveAttribute('aria-expanded', 'false')
  await press(page, 'Manage rack-01')
  await expect(page.locator('article').filter({ hasText: 'rack-01' })).toContainText('It calls this house itself')
  expect(wrong).toEqual([])
})

test('a computer says what it is, and what it can’t say has no line', async ({ page }) => {
  const now = Date.now(), blank = { model: null, room: null, warmth: null, feels: null, onSince: null }
  await page.route('**/api/hosts', (r) => r.fulfill({ json: { here: { model: 'Raspberry Pi 5 Model B', room: { free: 41.2e9, total: 63.9e9 }, warmth: 74, feels: 'warm', onSince: now - 12 * 86_400_000 }, hosts: [{ id: 'h1', name: 'attic', url: 'http://attic.local:8081', status: 'online', lastSeen: now, machine: { ...blank, room: { free: 640e9, total: 2e12 } } }, { id: 'h2', name: 'old', url: 'http://old.local:8081', status: 'online', lastSeen: now, machine: null }] } }))
  const wrong = await enter(page, '#/computers'), card = (name: string) => page.locator('article').filter({ has: page.getByRole('heading', { name, exact: true }) })
  // it goes by the computer's own name
  const here = (await read(page, '/environments')).environments[0].called
  await expect(card(here)).toContainText('Raspberry Pi 5 Model B')
  await press(page, `Manage ${here}`)
  await expect(card(here)).toContainText('41 of 64 GB')
  await expect(card(here)).toContainText('74 °C, a bit warm')
  await expect(card(here)).toContainText('On since')
  await press(page, 'Manage attic')
  await expect(card('attic')).toContainText('640 GB of 2 TB')
  await expect(card('attic')).not.toContainText('Warmth')
  await press(page, 'Manage old')
  await expect(card('old')).toContainText('http://old.local:8081')
  await expect(card('old')).not.toContainText('Room left')
  expect(wrong).toEqual([])
})

test('the limits: its part of the plan, and how long it is awake at a time without touching what its hours are for', async ({ page }) => {
  const wrong = await enter(page, '#/c/1/limits')
  await expect(page.getByRole('heading', { level: 1, name: 'Alba’s day' })).toBeVisible()
  const before = (await read(page, '/c/1/settings')).settings
  await choose(page, /Its part of the plan, 5 hours/, 'up to 50%')
  await expect.poll(async () => (await read(page, '/c/1/settings')).settings.quota.fiveHour).toBe(0.5)
  await choose(page, /Awake at a time/, '2 h')
  await expect(page.getByRole('combobox', { name: 'Awake at a time: 2 h' })).toBeVisible()
  const after = (await read(page, '/c/1/settings')).settings, kinds = (s: { schedule: { start: string; end: string; kind: string }[] }) => s.schedule.map(({ start, end, kind }) => ({ start, end, kind }))
  expect(kinds(after)).toEqual(kinds(before))
  for (const p of after.schedule) if (p.kind !== 'sleep') expect(after.profiles.find((x: { id: string }) => x.id === p.profile).maxSessionMinutes).toBe(120); else expect(p.profile).toBe('asleep')
  // a second change leaves nothing of the first behind
  await choose(page, /Awake at a time/, '20 min')
  await expect(page.getByRole('combobox', { name: 'Awake at a time: 20 min' })).toBeVisible()
  const names = (await read(page, '/c/1/settings')).settings.profiles.filter((p: { builtin: boolean }) => !p.builtin).map((p: { name: string }) => p.name)
  expect(names.filter((n: string) => /^Awake/.test(n))).toEqual(['Awake up to 20 min'])
  await choose(page, /Awake at a time/, 'as long as it likes')
  await expect(page.getByRole('combobox', { name: 'Awake at a time: as long as it likes' })).toBeVisible()
  expect(wrong).toEqual([])
})

test('six settings, with what belongs to one of them behind it; one agent has its own five', async ({ page }) => {
  const wrong = await enter(page, '#/app'), list = page.getByRole('navigation', { name: 'Settings', exact: true }), at = page.locator('#page')
  await expect(list.getByRole('link').locator('b')).toHaveText(['Models', 'Extensions', 'Access', 'Environments', 'Costs and safety', 'This app', 'Experimental'])
  for (const [open, title] of [['Change: Features', 'Features'], ['Open: Your phone', 'Your phone'], ['Open: Evoflock account', 'Evoflock account']] as const) {
    await at.getByRole('link', { name: open }).click()
    await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible()
    await expect(page.locator('#page > .body')).toHaveCount(1)
    await expect(list.locator('[aria-current]')).toContainText('This app')
    await at.locator('header').getByRole('link', { name: 'This app' }).click()
    await expect(page.getByRole('heading', { level: 1, name: 'This app' })).toBeVisible()
  }
  // one agent's own five are on one page, each with how it is now and a way back
  await page.goto(`${house.base}/#/c/1/own`)
  await expect(page.getByRole('heading', { level: 1, name: 'Settings' })).toBeVisible()
  await expect(at.locator('section h2')).toHaveText(['What it is for', 'Model', 'Its day', 'How steady', 'Standing rules', 'Pause, hand over or end'])
  await expect(at.getByText('8 h sleep, 6 h rest, 8 h work, 2 h anything')).toBeVisible()
  await expect(list).toHaveCount(0)
  await at.getByRole('link', { name: 'Open: Pause, hand over or end' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Pause, hand over or end' })).toBeVisible()
  await at.locator('header').getByRole('link', { name: 'Settings' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Settings' })).toBeVisible()
  await expect(page.getByRole('navigation', { name: /^Pages of/ }).getByRole('link', { name: 'Settings' })).toHaveAttribute('aria-current', 'page')
  expect(wrong).toEqual([])
})

for (const [width, theme] of [[1440, 'dark'], [1000, 'light'], [390, 'dark'], [360, 'light']] as const) test(`${width} px, ${theme}: nothing sideways, everything can be read and pressed`, async ({ page }) => {
  const wrong = await enter(page, '#/app', { width, theme })
  for (const at of ['app', 'features', 'safety', 'backup', 'computers', 'c/1/own', 'c/1/model', 'c/1/limits', 'c/1/steady', 'c/1/controls']) {
    await page.goto(`${house.base}/#/${at}`); await page.reload()
    await page.locator('#page h1').waitFor(); await page.waitForTimeout(500)
    expect(await sideways(page), at).toBe(false)
    expect(await weak(page), at).toEqual([])
    // the twelve hours beside each other are as wide as a phone lets them be; they are painted over, and high enough
    if (width < 960) expect((await small(page)).filter((t) => !/^\d+$/.test(String(t).trim())), at).toEqual([])
  }
  expect(wrong).toEqual([])
})

test('the standing rules that an agent wrote down are in its settings, and a press begins a word to it about them', async ({ page }) => {
  house.brain(1, (db) => db.prepare("INSERT OR REPLACE INTO state (key, value) VALUES ('rules', ?)").run(JSON.stringify([{ id: 1, text: 'Answer in short sentences.' }, { id: 4, text: 'Never post anything without a yes.' }])))
  const wrong = await enter(page, '#/c/1/own'), card = page.getByRole('region', { name: 'Standing rules' })
  await expect(card.getByRole('listitem')).toHaveText(['Answer in short sentences.', 'Never post anything without a yes.'])
  await card.scrollIntoViewIfNeeded()
  if (process.env.PICS) await page.screenshot({ path: `${process.env.PICS}/rules.png` })
  await card.getByRole('button', { name: 'Ask for a change' }).click()
  await expect(page.locator('#edge')).toContainText('About “Standing rules”')
  await page.goto(`${house.base}/#/c/2/own`)
  await expect(card.filter({ hasText: 'None yet. Tell Moss what should hold every time' })).toBeVisible()
  expect(wrong).toEqual([])
})

/** What the desktop app gives its page (desktop/README.md, "For the observatory's page"), made up. */
const desktopApp = () => {
  const w = window as unknown as Record<string, unknown>, asked: unknown[] = w.asked = []
  let state: any = { prefs: { startWithComputer: false, onClose: 'live', onNap: 'wait', edge: false, tellAsks: true, tellDone: true, tellWrote: true, tellNeeds: true, tellDrew: false, key: 'Alt+Space', theme: 'dark', lookForUpdates: false }, canStart: true, keyWorks: true, here: true, version: '0.1.0', platform: 'linux', update: { state: 'never', version: null, url: null, at: null } }
  let hear: ((s: unknown) => void) | null = null
  const give = (o: object) => { state = { ...state, ...o }; return state }
  w.give = (o: object) => hear?.(give(o))
  w.listens = () => hear !== null
  w.wrenApp = {
    read: async () => state,
    set: async (o: { onClose?: string; key?: string }) => { asked.push(o); if (o.onClose === 'sleep') throw new Error('They can’t be paused now.'); return give({ prefs: { ...state.prefs, ...o } }) },
    choosingKey: async (on: boolean) => { asked.push(on) },
    addComputer: async () => { asked.push('addComputer') },
    lookForUpdate: async () => { hear?.(give({ update: { state: 'newer', version: '0.2.0', url: 'https://github.com/gvart/evoflock/releases/tag/v0.2.0', at: Date.now() } })) },
    getUpdate: async () => { asked.push('getUpdate'); hear?.(give({ update: { ...state.update, state: 'ready', installs: true } })) },
    onChange: (fn: (s: unknown) => void) => { hear = fn; return () => { hear = null } },
  }
}
const asked = (page: Page) => page.evaluate(() => (window as unknown as { asked: unknown[] }).asked)

test('in a browser nothing of the desktop app is shown', async ({ page }) => {
  await enter(page, '#/app')
  await expect(page.getByRole('heading', { name: 'Look', exact: true })).toBeVisible()
  for (const name of ['On this computer', 'Tell me when', 'New versions']) await expect(page.getByRole('heading', { name })).toHaveCount(0)
})

test('a command in what is wrong with the computer stands apart and can be copied', async ({ page }) => {
  await enter(page, '#/computers')
  const note = page.locator('.cpw2').first()
  await expect(note).toContainText('To record it, run this on the computer:')
  await expect(note.locator('code')).toHaveText('sudo systemctl enable --now keeper-sensors')
  await expect(note.getByRole('button', { name: 'Copy the command' })).toBeVisible()
})

test('in the desktop app a computer is connected by the app; by hand it goes too', async ({ page }) => {
  await page.addInitScript(desktopApp)
  await page.route('**/api/hosts', (r) => r.fulfill({ json: { hosts: [] } }))
  await enter(page, '#/computers')
  await press(page, 'Add an environment')
  await page.getByRole('button', { name: 'Let the app set it up' }).click()
  await expect.poll(() => asked(page)).toEqual(['addComputer'])
  await expect(page.getByRole('button', { name: 'Run one command there' })).toBeVisible()
})

test('in the desktop app: what it does on this computer, what it tells, its key and new versions', async ({ page }) => {
  await page.addInitScript(desktopApp)
  const wrong = await enter(page, '#/app')
  const drawn = page.getByRole('switch', { name: 'Something new is drawn' })
  await expect(drawn).toHaveAttribute('aria-checked', 'false')
  await drawn.click()
  await expect(drawn).toHaveAttribute('aria-checked', 'true')
  // refused: it says why and shows what still counts
  await choose(page, /When you close the window/, 'All pause')
  await expect(page.getByRole('alert')).toHaveText('They can’t be paused now.')
  await expect(page.getByRole('combobox', { name: 'When you close the window: They live on' })).toBeVisible()
  // the look goes to the app's other windows too
  await choose(page, 'Light or dark: Dark', 'Light')
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
  expect(await asked(page)).toEqual([{ tellDrew: true }, { onClose: 'sleep' }, { theme: 'light' }])
  // a key: Shift alone is not enough, Escape keeps the old one, and the app lets go of it meanwhile
  const key = page.getByRole('button', { name: /^Key for writing to someone/ })
  await expect(key).toHaveText('Alt + Space')
  await key.click()
  await page.keyboard.press('Shift+KeyK')
  await expect(page.getByText('Hold Ctrl, Alt or the like with it.')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(key).toHaveText('Alt + Space')
  await key.click()
  await page.keyboard.press('Control+Shift+KeyK')
  await expect(key).toHaveText('Ctrl + Shift + K')
  await key.click()
  await page.getByRole('switch', { name: 'A job is done' }).focus()
  await expect(key).toHaveText('Ctrl + Shift + K')
  expect((await asked(page) as unknown[]).slice(3)).toEqual([true, false, true, { key: 'Control+Shift+K' }, true, false])
  // changed somewhere else
  await page.evaluate(() => (window as unknown as { give(o: object): void }).give({ keyWorks: false, canStart: false, here: false }))
  await expect(page.getByText('Another program or the system has this key.')).toBeVisible()
  await expect(page.getByRole('switch', { name: 'Start with the computer' })).toBeDisabled()
  await expect(page.getByRole('combobox', { name: /When the computer would sleep/ })).toHaveCount(0)
  await press(page, 'Look now')
  await expect(page.getByText('Version 0.2.0 is there.')).toBeVisible()
  await expect(page.getByRole('link', { name: 'Download it' })).toHaveAttribute('href', 'https://github.com/gvart/evoflock/releases/tag/v0.2.0')
  // where the app can put it in by itself: get it, then start again with it
  await page.evaluate(() => (window as unknown as { give(o: object): void }).give({ update: { state: 'newer', version: '0.2.0', url: 'https://github.com/gvart/evoflock/releases/tag/v0.2.0', at: Date.now(), installs: true, percent: null } }))
  await expect(page.getByRole('link', { name: 'Download it' })).toHaveCount(0)
  await press(page, 'Update')
  await expect(page.getByText('Version 0.2.0 is ready. Restart the app to use it.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Restart now' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Look now' })).toHaveCount(0)
  await page.goto(`${house.base}/#/features`)
  await expect(page.getByRole('heading', { level: 1, name: 'Features' })).toBeVisible()
  await expect.poll(() => page.evaluate(() => (window as unknown as { listens(): boolean }).listens())).toBe(false)
  expect(wrong).toEqual([])
})

for (const [width, theme] of [[1440, 'light'], [390, 'dark']] as const) test(`the desktop app's part at ${width} px, ${theme}: nothing sideways, everything can be read and pressed`, async ({ page }) => {
  await page.addInitScript(desktopApp)
  await enter(page, '#/app', { width, theme })
  await expect(page.getByRole('heading', { name: 'Tell me when' })).toBeVisible()
  await page.waitForTimeout(500)
  expect(await sideways(page)).toBe(false)
  expect(await weak(page)).toEqual([])
  if (width < 960) expect(await small(page)).toEqual([])
  if (process.env.SHOTS) await page.locator('#page').screenshot({ path: `${process.env.SHOTS}/desk-${width}.png` })
})

test('environments: each has your name for it and a limit, new ones start where you say, and a full one takes no birth', async ({ page }) => {
  const now = Date.now()
  await page.route('**/api/creatures', async (r) => { if (r.request().method() !== 'GET') return r.fallback(); const res = await r.fetch(), body = await res.json(); return r.fulfill({ response: res, json: { ...body, hosts: [{ id: 'h1', name: 'attic', url: 'https://attic.local:8444', status: 'online', lastSeen: now, machine: null }] } }) })
  await page.route('**/api/hosts', (r) => r.fulfill({ json: { here: null, hosts: [{ id: 'h1', name: 'attic', url: 'https://attic.local:8444', status: 'online', lastSeen: now, machine: null }] } }))
  const wrong = await enter(page, '#/computers'), card = (name: string) => page.locator('article').filter({ has: page.getByRole('heading', { name, exact: true }) })
  await expect(page.getByRole('heading', { level: 1, name: 'Environments' })).toBeVisible()
  await expect(page.getByText('The computers your agents run on. Two, both on.')).toBeVisible()
  // this computer is real: what the house keeps of it shows
  const here = (await read(page, '/environments')).environments[0].called
  await expect(card(here).getByText('New agents start here')).toBeVisible()
  await expect(card(here).getByText('The house runs here')).toBeVisible()
  await press(page, `Manage ${here}`)
  await card(here).getByLabel('Your name for it').fill('Desk')
  await card(here).getByLabel('Your name for it').press('Enter')
  await expect(card('Desk')).toBeVisible()
  await choose(page, /^Desk takes at most/, '3')
  await expect(page.getByRole('combobox', { name: 'Desk takes at most: 3' })).toBeVisible()
  await expect(card('Desk').getByText('Full')).toBeVisible()
  const kept = (await read(page, '/environments')).environments[0]
  expect([kept.name, kept.most, kept.lives, kept.full, kept.default]).toEqual(['Desk', 3, 3, true, true])
  // waking one more: the full one can't be chosen and says why
  await page.route('**/api/evoflock/agents?official=1*', (r) => r.fulfill({ json: { ok: true, agents: [], total: 0, more: false, page: 1, tags: [] } }))
  await page.goto(`${house.base}/#/birth/4`)
  // the house itself knows only this one: it shows under your name for it, and says why it takes nobody
  await expect(page.locator('.bef')).toContainText('Desk')
  await expect(page.locator('.bef')).toContainText('Full: you set that at most 3 live there.')
  await expect(page.getByRole('link', { name: 'Add another computer' })).toBeVisible()
  const born = await page.evaluate(async () => { const r = await fetch('/api/creatures', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ runtime: 'container', mode: 'with', lifespanDays: 3 }) }); return [r.status, (await r.json()).error] })
  expect(born).toEqual([409, 'Desk is full: you set that at most 3 live there. Choose another environment, or raise that number in the settings.'])
  expect(wrong).toEqual([])
})

test('a hundred environments: found by typing when an agent is started, and a list to search in the settings', async ({ page }) => {
  const now = Date.now(), kinds = ['system', 'docker', 'linux-vm']
  const one = (i: number) => ({ id: `h${i}`, here: false, kind: kinds[i % 3], called: `rack-${String(i).padStart(2, '0')}`, own: true, name: i === 7 ? 'Render farm' : null, status: i === 9 ? 'unreachable' : 'online', lastSeen: now, url: `https://rack-${i}.local:8444`, machine: null, most: i === 5 ? 2 : null, lives: i === 5 ? 2 : i % 4, full: i === 5, default: false })
  const environments = [{ id: 'here', here: true, kind: 'linux-vm', called: 'studio-mac', own: true, name: null, status: 'online', lastSeen: null, url: null, machine: { model: 'MacBook Pro', room: null, warmth: null, feels: null, onSince: null }, most: null, lives: 3, full: false, default: true }, ...Array.from({ length: 99 }, (_, i) => one(i + 1))]
  const hosts = environments.slice(1).map((e) => ({ id: e.id, name: e.called, url: e.url, status: e.status, lastSeen: now, machine: null }))
  await page.route('**/api/environments', (r) => r.fulfill({ json: { default: 'here', environments } }))
  await page.route('**/api/hosts', (r) => r.fulfill({ json: { here: null, hosts } }))
  await page.route('**/api/creatures', async (r) => { if (r.request().method() !== 'GET') return r.fallback(); const res = await r.fetch(); return r.fulfill({ response: res, json: { ...(await res.json()), hosts } }) })
  await page.route('**/api/evoflock/agents?official=1*', (r) => r.fulfill({ json: { ok: true, agents: [], total: 0, more: false, page: 1, tags: [] } }))
  const wrong = await enter(page, '#/birth/4')
  // it starts in the one for new ones, under the computer's name
  const field = page.getByRole('button', { name: 'Runs in: studio-mac' })
  await expect(field).toContainText('Small Linux of its own, MacBook Pro')
  await expect(page.getByRole('radio', { name: /^Without walls/ })).toHaveCount(0)
  await field.click()
  await expect(page.getByRole('option')).toHaveCount(100)
  await expect(page.getByRole('option').first()).toContainText('New ones start here')
  await page.getByLabel('Find an environment').fill('render')
  await expect(page.getByRole('option')).toHaveCount(1)
  await expect(page.getByText('1 of 100 environments')).toBeVisible()
  await page.getByLabel('Find an environment').press('Enter')
  await expect(page.getByRole('button', { name: 'Runs in: Render farm' })).toHaveAttribute('aria-expanded', 'false')
  // a full one and one that is away stay in the list and say why
  await page.getByRole('button', { name: 'Runs in: Render farm' }).click()
  await expect(page.getByRole('option', { name: /^rack-05/ })).toContainText('Full: you set that at most 2 live there.')
  await expect(page.getByRole('option', { name: /^rack-09/ })).toContainText('It can’t be reached right now.')
  await page.keyboard.press('Escape')
  await expect(page.getByRole('option')).toHaveCount(0)
  const sent = page.waitForRequest((q) => q.method() === 'POST' && q.url().endsWith('/api/creatures'))
  await page.route('**/api/creatures', (r) => (r.request().method() === 'POST' ? r.fulfill({ status: 409, json: { ok: false, error: 'No.' } }) : r.fallback()))
  await page.getByRole('button', { name: 'Next' }).click()
  await page.getByRole('button', { name: 'Wake it' }).click()
  const body = (await sent).postDataJSON()
  expect([body.host, body.runtime]).toEqual(['h7', 'container'])
  // the settings: a list in place of a hundred cards
  await page.goto(`${house.base}/#/computers`)
  await expect(page.locator('article')).toHaveCount(50)
  await expect(page.getByText('Showing 50 of 100.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Full 1' })).toBeVisible()
  await page.getByLabel('Find an environment').fill('rack-4')
  await expect(page.locator('article')).toHaveCount(10)
  await press(page, 'Manage rack-42')
  await expect(page.locator('article').filter({ hasText: 'rack-42' }).getByLabel('Your name for it')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Remove rack-42 from the house' })).toBeVisible()
  await page.getByRole('button', { name: 'Not reachable 1' }).click()
  await expect(page.getByText('No environment fits that.')).toBeVisible()
  expect(wrong).toEqual([])
})

test('from one setting to the next only what is inside changes: the list keeps its place, and nothing slides over the window', async ({ page }) => {
  const wrong = await enter(page, '#/models')
  const list = page.locator('.stl')
  await page.waitForTimeout(700) // the first page of all comes up piece by piece
  /** Presses a link and tells, from each picture until it is quiet, how many pages there were and where the frame stood. */
  const go = async (press: () => Promise<void>, frame: string) => {
    await page.evaluate((f) => {
      const w = window as unknown as { seen: Set<string>; el: Element | null }
      w.seen = new Set(); w.el = document.querySelector(f)
      const until = performance.now() + 700
      const look = () => { const r = document.querySelector(f)?.getBoundingClientRect(); w.seen.add([document.querySelectorAll('#page > .body').length, Math.round(r?.x ?? -1), Math.round(r?.y ?? -1)].join(' ')); if (performance.now() < until) requestAnimationFrame(look) }
      look()
    }, frame)
    await press()
    await page.waitForTimeout(800)
    return page.evaluate((f) => { const w = window as unknown as { seen: Set<string>; el: Element | null }; return { seen: [...w.seen], same: w.el === document.querySelector(f) } }, frame)
  }
  for (const [name, title] of [['Extensions', 'What they can reach'], ['Access', 'Access'], ['Environments', 'Environments'], ['Costs and safety', 'Costs and safety'], ['This app', 'This app'], ['Models', '']] as const) {
    const r = await go(() => list.getByRole('link', { name }).click(), '.stl')
    expect(r.seen, name).toHaveLength(1)
    expect(r.same, name).toBe(true)
    await expect(list.locator('[aria-current]')).toHaveText(new RegExp(name))
    if (title) await expect(page.getByRole('heading', { level: 1, name: title })).toBeFocused()
  }
  expect(wrong).toEqual([])
})

test('a setting that is slow or doesn’t come leaves the list where it is', async ({ page }) => {
  await enter(page, '#/models')
  let let_ = () => {}
  const held = new Promise<void>((r) => { let_ = r })
  await page.route('**/api/connections', async (r) => { await held; await r.fulfill({ status: 500, json: { error: 'It broke.' } }) })
  await page.locator('.stl').getByRole('link', { name: 'Extensions' }).click()
  await expect(page.locator('.stm [role=status]').getByText('Loading')).toBeAttached()
  await expect(page.locator('.stl').getByRole('link')).toHaveCount(7)
  let_()
  await expect(page.getByRole('heading', { name: 'This page didn’t load' })).toBeFocused()
  await expect(page.locator('.stl').getByRole('link')).toHaveCount(7)
})

test('the house is erased from its computer: said what goes, the name typed first, and only where the house can do it', async ({ page }) => {
  const sent: unknown[] = []
  let erases = false
  await page.route('**/api/environments', async (r) => { const res = await r.fetch(); await r.fulfill({ response: res, json: { ...await res.json(), erases } }) })
  await page.route('**/api/house/erase', async (r) => { sent.push(r.request().postDataJSON()); await r.fulfill({ json: { ok: true } }) })
  const wrong = await enter(page, '#/computers')
  const here = await page.evaluate(async () => (await (await fetch('/api/environments')).json()).environments[0]), name: string = here.name ?? here.called
  await press(page, `Manage ${name}`)
  // a house in a container can't: the row says how it moves, as before
  await expect(page.getByText('The house itself runs here, so it can’t be removed')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Erase this house' })).toHaveCount(0)
  erases = true
  await expect(page.getByRole('button', { name: 'Erase this house' })).toBeVisible({ timeout: 9000 })
  await expect(page.getByRole('link', { name: 'Move the house' })).toBeVisible()
  await press(page, 'Erase this house')
  const box = page.getByRole('dialog')
  await expect(box).toContainText(`Erase this house from ${name}?`)
  await expect(box).toContainText('gone for good, with all they know. This can’t be undone.')
  await expect(box).toContainText('Everything else on that computer')
  await expect(box.getByRole('link', { name: 'Save a backup first' })).toBeVisible()
  const go = box.getByRole('button', { name: 'Erase everything' })
  await expect(go).toBeDisabled()
  await box.getByLabel('Type the name of the computer to go on').fill('something else')
  await expect(go).toBeDisabled()
  await box.getByRole('button', { name: 'Keep it' }).click()
  expect(sent).toEqual([])
  await press(page, 'Erase this house')
  await page.getByRole('dialog').getByLabel('Type the name of the computer to go on').fill(name)
  await page.getByRole('dialog').getByRole('button', { name: 'Erase everything' }).click()
  await expect(page.getByRole('dialog')).toContainText(`Evoflock is being erased from ${name}`)
  expect(sent).toEqual([{ name }])
  expect(wrong).toEqual([])
})

test('environments say their version: an older one is upgraded after a question, and a very old one shows the command', async ({ page }) => {
  const now = Date.now()
  const one = (id: string, called: string, more: Record<string, unknown>) => ({ id, here: id === 'here', kind: 'system', called, own: true, name: null, status: 'online', lastSeen: id === 'here' ? null : now, url: id === 'here' ? null : `https://${called}.local:8444`, machine: null, most: null, lives: 0, full: false, default: id === 'here', version: null as string | null, upgrades: false, upgrade: null as Record<string, unknown> | null, ...more })
  let environments = [one('here', 'studio', { version: '0.12.0', upgrades: true }), one('h1', 'attic', { version: '0.11.0', upgrades: true, lives: 2 }), one('h2', 'cellar', {})]
  const asked: unknown[] = []
  await page.route('**/api/environments', (r) => r.fulfill({ json: { default: 'here', environments, newest: '0.12.0' } }))
  await page.route('**/api/hosts', (r) => r.fulfill({ json: { here: null, hosts: environments.slice(1).map((e) => ({ id: e.id, name: e.called, url: e.url, status: e.status, lastSeen: now, machine: null })) } }))
  await page.route('**/api/environments/*/upgrade', (r) => {
    asked.push([new URL(r.request().url()).pathname, r.request().postDataJSON()])
    environments = environments.map((e) => (r.request().url().includes(`/${e.id}/`) ? { ...e, upgrade: { to: '0.12.0', state: 'running', at: now } } : e))
    return r.fulfill({ json: { ok: true } })
  })
  const wrong = await enter(page, '#/computers'), card = (name: string) => page.locator('article').filter({ has: page.getByRole('heading', { name, exact: true }) })
  // each says what it runs, and nothing happens by itself
  await expect(page.getByText('2 of 3 environments run an older version.')).toBeVisible()
  await expect(page.getByText('Evoflock 0.12.0 is the newest. Nothing is upgraded until you say so.')).toBeVisible()
  await expect(card('studio')).toContainText('Version0.12.0')
  await expect(card('attic')).toContainText('Version0.11.00.12.0 is there')
  await expect(card('cellar')).toContainText('VersionOlder than 0.12.00.12.0 is there')
  await expect(card('studio').getByRole('button', { name: /pgrade/ })).toHaveCount(0)
  // a question first; "Not now" changes nothing
  await card('attic').getByRole('button', { name: 'Upgrade attic to 0.12.0' }).click()
  const box = page.getByRole('dialog')
  await expect(box).toContainText('Upgrade attic to 0.12.0?')
  await expect(box).toContainText('It runs 0.11.0 now. Their 2 agents pause'.replace('Their', 'Its'))
  await box.getByRole('button', { name: 'Not now' }).click()
  expect(asked).toEqual([])
  await card('attic').getByRole('button', { name: 'Upgrade attic to 0.12.0' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Upgrade', exact: true }).click()
  await expect(card('attic').getByText('Upgrading to 0.12.0…')).toBeVisible()
  // and where it stands, as far as that is seen from here
  await expect(card('attic')).toContainText(/Asking attic|Fetching and installing, just started/)
  expect(asked).toEqual([['/api/environments/h1/upgrade', { version: '0.12.0' }]])
  // one from before it could say its version: the command to run there
  await card('cellar').getByRole('button', { name: 'How to upgrade cellar' }).click()
  await expect(card('cellar')).toContainText('cellar is from before an upgrade could be started here.')
  await expect(card('cellar').locator('code')).toHaveText('curl -fsSL https://evoflock.com/install.sh | bash')
  // one that failed says why
  environments = environments.map((e) => (e.id === 'h1' ? { ...e, upgrade: { to: '0.12.0', state: 'failed', at: now, error: 'GitHub could not be reached from that computer.' } } : e))
  await expect(card('attic')).toContainText('The upgrade did not work', { timeout: 9000 })
  await press(page, 'Manage attic')
  await expect(card('attic')).toContainText('The upgrade to 0.12.0 did not work. GitHub could not be reached from that computer.')
  // cut off when the new version was there already, but not all of it
  environments = environments.map((e) => (e.id === 'h1' ? { ...e, version: '0.12.0', upgrade: { to: '0.12.0', state: 'failed', at: now, error: 'It was cut off near its end, so a part of it may be older still. Do it once more.' } } : e))
  await expect(card('attic')).toContainText('not all of it', { timeout: 9000 })
  await expect(card('attic').getByRole('button', { name: 'Finish the upgrade of attic' })).toBeVisible()
  // many of them: a column, a filter, and all at once after one question
  environments = [environments[0]!, ...Array.from({ length: 6 }, (_, i) => one(`h${i + 1}`, `rack-${i + 1}`, { version: i < 3 ? '0.11.0' : '0.12.0', upgrades: true, lives: 1 }))]
  await expect(page.getByText('3 of 7 environments run an older version.')).toBeVisible({ timeout: 9000 })
  await page.getByRole('button', { name: 'Older version 3' }).click()
  await expect(page.locator('article')).toHaveCount(3)
  await expect(page.locator('article').first()).toContainText('Version0.11.00.12.0 is there')
  asked.length = 0
  await press(page, 'Upgrade all that can')
  await expect(page.getByRole('dialog')).toContainText('Upgrade 3 environments to 0.12.0?')
  await page.getByRole('dialog').getByRole('button', { name: 'Upgrade', exact: true }).click()
  await expect(page.getByText('Upgrading to 0.12.0…')).toHaveCount(3)
  // said at once, while each is still being asked
  await expect.poll(() => asked.map((a) => (a as [string])[0])).toEqual(['/api/environments/h1/upgrade', '/api/environments/h2/upgrade', '/api/environments/h3/upgrade'])
  expect(wrong).toEqual([])
})

test('a home in another time zone: Home says so, one press takes this device’s, and the settings take any', async ({ browser }) => {
  const was = process.env.TZ, there = await browser.newContext({ timezoneId: 'Asia/Tokyo' })
  try {
    const page = await there.newPage(), wrong = await enter(page, '#/front'), says = page.getByText(/^It is \d\d:\d\d for your home, and \d\d:\d\d for you\.$/)
    await expect(says).toBeVisible()
    await press(page, 'Leave it')
    await expect(says).toHaveCount(0)
    await page.reload()
    await page.locator('#page h1').waitFor()
    await expect(says).toHaveCount(0)
    await page.evaluate(() => localStorage.removeItem('zone-left'))
    await page.reload()
    await press(page, 'Use my time')
    await expect(says).toHaveCount(0)
    expect(await read(page, '/setup')).toMatchObject({ timeZone: 'Asia/Tokyo' })
    expect((await read(page, '/c/2/settings')).timeZone).toBe('Asia/Tokyo')
    await page.goto(`${house.base}/#/app`)
    await expect(page.getByText(/^Tokyo, where it is \d\d:\d\d\. Jobs/)).toBeVisible()
    await page.locator('.asr', { hasText: 'Time zone of your home' }).getByRole('button', { name: 'Change' }).click()
    await page.getByLabel('Time zone of your home').selectOption('Europe/Berlin')
    await expect(page.getByText(/^Berlin, where it is .* For you it is \d\d:\d\d\./)).toBeVisible()
    expect(await sideways(page)).toBe(false)
    expect(wrong).toEqual([])
  } finally { await there.close(); if (was === undefined) delete process.env.TZ; else process.env.TZ = was }
})

test('signing out of this browser asks for the password again, here and nowhere else', async ({ page, browser }) => {
  await enter(page, '#/app')
  const there = await browser.newContext(), other = await there.newPage()
  try {
    await enter(other, '#/front')
    await press(page, 'Sign out')
    await expect(page.getByLabel('Password')).toBeVisible()
    await page.reload()
    await expect(page.getByLabel('Password')).toBeVisible()
    expect((await other.request.get(`${house.base}/api/setup`)).status()).toBe(200)
  } finally { await there.close() }
})
