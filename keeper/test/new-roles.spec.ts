import { expect, test, type Page } from '@playwright/test'
import { demo, type Demo } from './fixtures/demo.ts'
import { api, enter, open, sound } from './fixtures/team-pages.ts'

let house: Demo
test.beforeAll(async () => { house = await demo() })
test.afterAll(async () => { await house.close() })
const roles = (page: Page) => api(page, '/roles').then((r) => r.roles)

test('a helper is made, changed, stopped and taken away', async ({ page }) => {
  const wrong = await enter(house, page, '#/access/helpers')
  await expect(page.getByRole('heading', { name: 'Nobody is a helper yet' })).toBeVisible()
  await page.getByRole('link', { name: 'Make a helper' }).click()
  await expect(page.getByLabel('Name of the helper')).toHaveValue('Housekeeper')
  await page.getByRole('combobox', { name: /^Who does it/ }).click()
  await page.getByRole('option', { name: 'Alba' }).click()
  await expect(page.getByText('Alba will learn that Moss and Pip exist.')).toBeVisible()
  await page.getByRole('button', { name: 'Only watch' }).click()
  await page.getByRole('button', { name: 'Set each thing apart' }).click()
  await expect(page.getByText('3 yes, 1 after asking, 20 not at all')).toBeVisible()
  await page.getByRole('group', { name: 'Wake one early' }).getByRole('button', { name: 'Yes' }).click()
  await page.getByRole('button', { name: 'Save this helper' }).click()
  await expect(page.getByRole('heading', { name: 'Housekeeper' })).toBeVisible()
  await expect(page.getByRole('link', { name: /^Housekeeper Alba looks after everyone/ })).toBeVisible()
  await expect(page.getByRole('group', { name: 'Looks after' }).getByRole('button', { name: 'Everyone' })).toHaveAttribute('aria-pressed', 'true')
  expect((await roles(page))[0]).toMatchObject({ who: { id: 1 }, over: { all: true }, tools: { how: 'alone', wake: 'alone', pause: 'no' } })

  await page.getByRole('link', { name: 'Set each thing apart' }).click()
  await page.getByLabel('Everyone, also those who come later').uncheck()
  await expect(page.getByRole('button', { name: 'Save this helper' })).toBeDisabled()
  await page.getByRole('checkbox', { name: 'Pip' }).check()
  await page.getByLabel('Name of the helper').fill('Night watch')
  await page.getByRole('button', { name: 'Save this helper' }).click()
  await expect(page.getByRole('heading', { name: 'Night watch' })).toBeVisible()
  expect((await roles(page))[0]).toMatchObject({ name: 'Night watch', over: { all: false, creatures: [{ id: 3 }] } })

  await page.getByRole('button', { name: 'Stop all helpers' }).click()
  await expect(page.getByText('All helpers are stopped. The agents live on.')).toBeVisible()
  await page.getByRole('button', { name: 'Let them go on' }).click()
  await expect(page.getByRole('button', { name: 'Stop all helpers' })).toBeVisible()

  await page.getByRole('link', { name: 'Set each thing apart' }).click()
  await page.getByRole('button', { name: 'Remove this helper' }).click()
  await page.getByRole('button', { name: 'Remove it' }).click()
  await expect(page.getByRole('heading', { name: 'Nobody is a helper yet' })).toBeVisible()
  expect(await roles(page)).toEqual([])
  expect(wrong).toEqual([])
})

test('what is typed stays when the page asks again', async ({ page }) => {
  await enter(house, page, '#/access/helpers/new')
  await page.getByLabel('What it is there for').fill('Keep the lights on.')
  await page.evaluate(() => import('/lib/house.js' as string).then((m) => m.refresh()))
  await expect(page.getByLabel('What it is there for')).toHaveValue('Keep the lights on.')
})

test('the five parts and whom it looks after are set in place, and taken back', async ({ page }) => {
  const wrong = await enter(house, page, '#/c/1')
  const g = await api(page, '/groups', { name: 'Attic', members: [2] })
  const { id } = await api(page, '/roles', { name: 'Trainer', job: 'Let them practise.', who: 1, over: { all: true, creatures: [], groups: [] }, tools: { how: 'alone', wake: 'alone' }, most: { percent: 0, dollars: 0 } })
  const part = (name: string) => page.getByRole('group', { name, exact: true }), kept = async () => (await roles(page)).find((r: { id: string }) => r.id === id)
  await open(page, `#/access/helpers/${id}`)
  await expect(page.getByText('Set apart: 1 yes, 9 no')).toBeVisible()
  await part('Help').getByRole('button', { name: 'Yes' }).click()
  await expect(part('Help').getByRole('button', { name: 'Yes' })).toHaveAttribute('aria-pressed', 'true')
  // what gives energy needs to know how much
  expect(await kept()).toMatchObject({ tools: { energy: 'alone', room: 'alone', limits: 'no' }, most: { percent: 20, dollars: 2 } })
  // seeing how they are can't wait for a yes; the rest of that part does
  await part('See').getByRole('button', { name: 'Asks' }).click()
  await expect(part('See').getByRole('button', { name: 'Asks' })).toHaveAttribute('aria-pressed', 'true')
  expect((await kept()).tools).toMatchObject({ how: 'alone', story: 'asks', talks: 'asks' })
  await part('End a life').getByRole('button', { name: 'Yes' }).click()
  await expect(page.getByText('Alba can end a life without asking you.')).toBeVisible()
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(part('End a life').getByRole('button', { name: 'No' })).toHaveAttribute('aria-pressed', 'true')
  const whom = page.getByRole('group', { name: 'Looks after' })
  await whom.getByRole('button', { name: 'Attic' }).click()
  await expect(page.getByRole('link', { name: /^Trainer Alba looks after Attic/ })).toBeVisible()
  expect((await kept()).over).toEqual({ all: false, creatures: [], groups: [g.id] })
  await whom.getByRole('button', { name: 'Only those it made' }).click()
  await expect(page.getByRole('link', { name: /^Trainer Alba looks after those it made/ })).toBeVisible()
  expect((await kept()).over).toEqual({ all: false, made: true, creatures: [], groups: [] })
  // the grid knows who is a helper, and leads here
  await open(page, '#/access')
  await page.getByRole('link', { name: 'Alba, Other agents: Helper, Trainer' }).click()
  await expect(page).toHaveURL(new RegExp(`#/access/helpers/${id}$`))
  await page.getByRole('link', { name: 'Who may do what' }).click()
  await page.getByRole('button', { name: /^Moss, Other agents/ }).click()
  await page.getByRole('link', { name: 'Make Moss a helper with a task' }).click()
  await expect(page.getByRole('combobox', { name: /^Who does it: Moss/ })).toBeVisible()
  await page.evaluate(async ([r, x]) => { for (const p of [`/api/roles/${r}`, `/api/groups/${x}`]) await fetch(p, { method: 'DELETE' }) }, [id, g.id])
  expect(wrong).toEqual([])
})

test('addresses of the page Roles lead to the same thing in Access', async ({ page }) => {
  await enter(house, page, '#/roles')
  for (const [was, now] of [['roles', 'access/helpers'], ['roles/new', 'access/helpers/new'], ['roles/log', 'access/log']]) { await page.evaluate((h) => { location.hash = h }, `#/${was}`); await expect(page).toHaveURL(new RegExp(`#/${now}$`)) }
})

test('the log tells what was done, and takes it back', async ({ page }) => {
  await enter(house, page, '#/access/log')
  await expect(page.getByRole('heading', { name: 'Nothing yet' })).toBeVisible()
  await api(page, '/commands', { text: '/pause Moss' })
  await open(page, '#/access/helpers'); await open(page, '#/access/log')
  await expect(page.getByRole('heading', { name: 'Paused Moss' })).toBeVisible()
  await expect(page.getByText('One thing done today. Nothing waits for your yes.')).toBeVisible()
  await page.getByRole('button', { name: 'Undo it' }).click()
  await expect(page.getByRole('heading', { name: 'Paused Moss, taken back' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Undo it' })).toHaveCount(0)
})

test('every tool the server has is in the form and has words in the log', async ({ page }) => {
  await enter(house, page, '#/access/helpers')
  const { tools } = await api(page, '/roles') as { tools: string[] }
  const words = await page.evaluate(async (l) => {
    const m = await import('/pages/roles-words.js' as string)
    return { five: m.FIVE.flatMap((p: [string, string, string, string[]]) => p[3]), form: m.PARTS.flat().flatMap((p: [string, string[]]) => p[1]), told: l.flatMap((tool) => ['done', 'waiting'].map((state) => m.sentence({ tool, state, target: ['computer', 'board', 'born'].includes(tool) ? null : { id: 2, name: 'Moss' }, named: 'the attic', percent: -20 }))) }
  }, tools)
  expect([...words.form].sort()).toEqual([...tools].sort())
  expect([...words.five].sort()).toEqual([...tools].sort())
  expect(words.told.filter((t: string) => /undefined|null|somebody/.test(t) || !/ /.test(t))).toEqual([])
  expect(words.told).toEqual(expect.arrayContaining(['Let Moss use 20% less each day', 'Wants to restart this computer', 'Woke someone new', 'Closed the board the attic']))
  await open(page, '#/access/helpers/new')
  await page.getByRole('button', { name: 'Run the house' }).click()
  await page.getByRole('button', { name: 'Set each thing apart' }).click()
  await expect(page.getByText('17 yes, 4 after asking, 3 not at all')).toBeVisible()
  await expect(page.getByRole('group', { name: 'Read their thoughts and memories' }).getByRole('button', { name: 'Asks' })).toHaveAttribute('aria-pressed', 'true')
})

test('what waits is answered in place, a no with its reason where one is needed', async ({ page }) => {
  const wait = (id: string, text: string, more = {}) => ({ id, from: 'role', what: 'restart', at: Date.now(), text, answer: 'yes', options: [], see: '/api/asks', why: 'It hangs since noon.', ...more })
  let waits = [wait('r5', 'Restart Pip?'), wait('r7', 'Give Pip more a day?', { needsWhy: true }), wait('p1-7', 'Is this plan right?', { from: 'project', needsWhy: true, project: { id: 1, name: 'Tide clock', step: null } })]
  const said: unknown[] = [], list = () => ({ creatures: waits.length ? [{ id: 2, name: 'Moss', host: null, level: 'warn', at: 1, reasons: [{ kind: 'asks', what: 'yes', level: 'warn', at: 1, text: 'Restart Pip?', waits }], spent: { today: 0, usual: null, of: null } }] : [], others: [], count: waits.length ? 1 : 0, yes: waits.length, counts: {}, total: 3, machine: [], unseen: [] })
  await page.route('**/api/needs', (r) => r.fulfill({ json: list() }))
  await page.route('**/api/needs/*', (r) => { const id = r.request().url().split('/').pop(); said.push([id, r.request().postDataJSON()]); waits = waits.filter((w) => w.id !== id); return r.fulfill({ json: { ok: true } }) })
  const wrong = await enter(house, page, '#/access/log')
  await expect(page.getByText('Two need your yes.')).toBeVisible()
  // what does not come from a helper is in the Inbox only
  await expect(page.getByText('Is this plan right?')).toHaveCount(0)
  await page.getByRole('button', { name: 'Yes: Restart Pip?' }).click()
  await expect(page.getByText('One needs your yes.')).toBeVisible()
  await page.getByRole('button', { name: 'No: Give Pip more a day?' }).click()
  await page.getByLabel('What should be different').fill('Smaller steps.')
  await page.getByRole('button', { name: 'Say no' }).click()
  await expect(page.getByText('Nothing waits for your yes.')).toBeVisible()
  expect(said).toEqual([['r5', { yes: true }], ['r7', { yes: false, why: 'Smaller steps.' }]])
  expect(wrong).toEqual([])
})

test('helpers, the form and the log fit every window, and can be read', async ({ page }) => {
  test.setTimeout(90_000)
  await enter(house, page, '#/c/1')
  await api(page, '/roles', { name: 'Housekeeper', job: 'Look after everyone.', who: 1, over: { all: true, creatures: [], groups: [] }, tools: { how: 'alone', wake: 'alone', pause: 'asks' }, most: { percent: 20, dollars: 2 } })
  await api(page, '/commands', { text: '/save all' })
  for (const at of ['#/access/helpers', '#/access/helpers/new', '#/access/log']) { await open(page, at); await sound(page) }
})
