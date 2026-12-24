import { expect, test, type Page } from '@playwright/test'
import { demo, type Demo } from './fixtures/demo.ts'
import { api, enter, open, sound } from './fixtures/team-pages.ts'

let house: Demo
test.beforeAll(async () => { house = await demo() })
test.afterAll(async () => { await house.close() })
const roles = (page: Page) => api(page, '/roles').then((r) => r.roles)

test('a role is made, changed, stopped and taken away', async ({ page }) => {
  const wrong = await enter(house, page, '#/roles')
  await expect(page.getByRole('heading', { name: 'Nobody has a role yet' })).toBeVisible()
  await page.getByRole('link', { name: 'Make a helper' }).click()
  await expect(page.getByLabel('Name of the role')).toHaveValue('Housekeeper')
  await page.getByRole('combobox', { name: /^Who does it/ }).click()
  await page.getByRole('option', { name: 'Alba' }).click()
  await expect(page.getByText('Alba will learn that Moss and Pip exist.')).toBeVisible()
  await page.getByRole('button', { name: 'Only watch' }).click()
  await expect(page.getByText('3 alone, 1 after asking, 17 not at all')).toBeVisible()
  await page.getByRole('group', { name: 'Wake one early' }).getByRole('button', { name: 'Alone' }).click()
  await page.getByRole('button', { name: 'Save this role' }).click()
  await expect(page.getByRole('heading', { name: 'Housekeeper' })).toBeVisible()
  await expect(page.getByText('Everyone here, also those who come later')).toBeVisible()
  expect((await roles(page))[0]).toMatchObject({ who: { id: 1 }, over: { all: true }, tools: { how: 'alone', wake: 'alone', pause: 'no' } })

  await page.getByRole('link', { name: 'Change it' }).click()
  await page.getByLabel('Everyone, also those who come later').uncheck()
  await expect(page.getByRole('button', { name: 'Save this role' })).toBeDisabled()
  await page.getByRole('checkbox', { name: 'Pip' }).check()
  await page.getByLabel('Name of the role').fill('Night watch')
  await page.getByRole('button', { name: 'Save this role' }).click()
  await expect(page.getByRole('heading', { name: 'Night watch' })).toBeVisible()
  expect((await roles(page))[0]).toMatchObject({ name: 'Night watch', over: { all: false, creatures: [{ id: 3 }] } })

  await page.getByRole('button', { name: 'Stop all helpers' }).click()
  await expect(page.getByText('All helpers are stopped. The creatures live on.')).toBeVisible()
  await page.getByRole('button', { name: 'Let them go on' }).click()
  await expect(page.getByRole('button', { name: 'Stop all helpers' })).toBeVisible()

  await page.getByRole('link', { name: 'Change it' }).click()
  await page.getByRole('button', { name: 'Take this role away' }).click()
  await page.getByRole('button', { name: 'Take it away' }).click()
  await expect(page.getByRole('heading', { name: 'Nobody has a role yet' })).toBeVisible()
  expect(await roles(page)).toEqual([])
  expect(wrong).toEqual([])
})

test('what is typed stays when the page asks again', async ({ page }) => {
  await enter(house, page, '#/roles/new')
  await page.getByLabel('What it is there for').fill('Keep the lights on.')
  await page.evaluate(() => import('/new/lib/house.js' as string).then((m) => m.refresh()))
  await expect(page.getByLabel('What it is there for')).toHaveValue('Keep the lights on.')
})

test('a group is made, and can be looked after', async ({ page }) => {
  await enter(house, page, '#/roles')
  await page.getByRole('button', { name: 'New group' }).click()
  await page.getByLabel('Name of the group').fill('Attic')
  await page.getByRole('dialog').getByLabel('Moss').check()
  await page.getByRole('dialog').getByRole('button', { name: 'Save' }).click()
  await expect(page.getByRole('button', { name: 'Change the group Attic' })).toBeVisible()
  await open(page, '#/roles/new')
  await page.getByLabel('Everyone, also those who come later').uncheck()
  await expect(page.getByLabel('Attic')).toBeVisible()
  await open(page, '#/roles')
  await page.getByRole('button', { name: 'Change the group Attic' }).click()
  await page.getByRole('button', { name: 'Remove the group' }).click()
  await expect(page.getByRole('button', { name: 'Change the group Attic' })).toHaveCount(0)
})

test('the log tells what was done, and takes it back', async ({ page }) => {
  await enter(house, page, '#/roles/log')
  await expect(page.getByRole('heading', { name: 'Nothing yet' })).toBeVisible()
  await api(page, '/commands', { text: '/pause Moss' })
  await open(page, '#/roles'); await open(page, '#/roles/log')
  await expect(page.getByRole('heading', { name: 'Paused Moss' })).toBeVisible()
  await expect(page.getByText('One thing today. Nothing waits for your yes.')).toBeVisible()
  await page.getByRole('button', { name: 'Undo it' }).click()
  await expect(page.getByRole('heading', { name: 'Paused Moss, taken back' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Undo it' })).toHaveCount(0)
})

test('every tool the server has is in the form and has words in the log', async ({ page }) => {
  await enter(house, page, '#/roles')
  const { tools } = await api(page, '/roles') as { tools: string[] }
  const words = await page.evaluate(async (l) => {
    const m = await import('/new/pages/roles-words.js' as string)
    return { form: m.PARTS.flat().flatMap((p: [string, string[]]) => p[1]), told: l.flatMap((tool) => ['done', 'waiting'].map((state) => m.sentence({ tool, state, target: ['computer', 'board', 'born'].includes(tool) ? null : { id: 2, name: 'Moss' }, named: 'the attic', percent: -20 }))) }
  }, tools)
  expect([...words.form].sort()).toEqual([...tools].sort())
  expect(words.told.filter((t: string) => /undefined|null|somebody/.test(t) || !/ /.test(t))).toEqual([])
  expect(words.told).toEqual(expect.arrayContaining(['Let Moss use 20% less each day', 'Wants to restart this computer', 'Woke someone new', 'Closed the board the attic']))
  await open(page, '#/roles/new')
  await page.getByRole('button', { name: 'Run the house' }).click()
  await expect(page.getByText('17 alone, 4 after asking, 0 not at all')).toBeVisible()
  await expect(page.getByRole('group', { name: 'Read their thoughts and memories' }).getByRole('button', { name: 'Asks' })).toHaveAttribute('aria-pressed', 'true')
})

test('what waits is answered in place, a no with its reason where one is needed', async ({ page }) => {
  const wait = (id: string, text: string, more = {}) => ({ id, from: 'role', what: 'restart', at: Date.now(), text, answer: 'yes', options: [], see: '/api/asks', why: 'It hangs since noon.', ...more })
  let waits = [wait('r5', 'Restart Pip?'), wait('p1-7', 'Is this plan right?', { from: 'project', needsWhy: true, project: { id: 1, name: 'Tide clock', step: null } })]
  const said: unknown[] = [], list = () => ({ creatures: waits.length ? [{ id: 2, name: 'Moss', host: null, level: 'warn', at: 1, reasons: [{ kind: 'asks', what: 'yes', level: 'warn', at: 1, text: 'Restart Pip?', waits }], spent: { today: 0, usual: null, of: null } }] : [], others: [], count: waits.length ? 1 : 0, yes: waits.length, counts: {}, total: 3, machine: [], unseen: [] })
  await page.route('**/api/needs', (r) => r.fulfill({ json: list() }))
  await page.route('**/api/needs/*', (r) => { const id = r.request().url().split('/').pop(); said.push([id, r.request().postDataJSON()]); waits = waits.filter((w) => w.id !== id); return r.fulfill({ json: { ok: true } }) })
  const wrong = await enter(house, page, '#/roles/log')
  await expect(page.getByText('Two more need your yes.')).toBeVisible()
  await page.getByRole('button', { name: 'Yes: Restart Pip?' }).click()
  await expect(page.getByText('One more needs your yes.')).toBeVisible()
  await page.getByRole('button', { name: 'No: Is this plan right?' }).click()
  await page.getByLabel('What should be different').fill('Smaller steps.')
  await page.getByRole('button', { name: 'Say no' }).click()
  await expect(page.getByText('Nothing waits for your yes.')).toBeVisible()
  expect(said).toEqual([['r5', { yes: true }], ['p1-7', { yes: false, why: 'Smaller steps.' }]])
  expect(wrong).toEqual([])
})

test('roles, the form and the log fit every window, and can be read', async ({ page }) => {
  test.setTimeout(60_000)
  await enter(house, page, '#/c/1')
  await api(page, '/roles', { name: 'Housekeeper', job: 'Look after everyone.', who: 1, over: { all: true, creatures: [], groups: [] }, tools: { how: 'alone', wake: 'alone', pause: 'asks' }, most: { percent: 20, dollars: 2 } })
  await api(page, '/commands', { text: '/save all' })
  for (const at of ['#/roles', '#/roles/new', '#/roles/log']) { await open(page, at); await sound(page) }
})
