import { expect, test, type Page } from '@playwright/test'
import { demo, type Demo } from './fixtures/demo.ts'
import { change, enter, fits, NEEDS, unreadable } from './fixtures/new-house.ts'

let house: Demo
test.beforeAll(async () => { house = await demo({ size: 12 }) })
test.afterAll(async () => { await house.close() })
const needs = () => ({ ...NEEDS(), total: 12 })
/** Presses the one of this id in the picture: it is found with the mouse, as anybody would. */
async function press(page: Page, id: number): Promise<void> {
  const box = (await page.locator('canvas.ewk').boundingBox())!
  for (let y = box.y + box.height - 60; y > box.y + 40; y -= 16) for (let x = box.x + 24; x < box.x + box.width - 160; x += 30) {
    await page.mouse.move(x, y)
    if (await page.locator('canvas.ewk').getAttribute('data-id') === String(id)) return page.mouse.click(x, y)
  }
  throw new Error(`${id} is not in the picture`)
}

test('the crowd says who needs you, and a press opens a card with its question', async ({ page }) => {
  let now = needs()
  await change(page, '/needs', () => now)
  const sent: unknown[] = []
  await page.route('**/api/needs/p7', async (r) => { sent.push(r.request().postDataJSON()); const n = needs(); n.creatures = n.creatures.slice(1); n.count = 2; now = n; await r.fulfill({ json: { ok: true, needs: n } }) })
  const wrong = await enter(page, house.base, '#/agents/crowd', { size: 'lab' })
  // the sky is as wide as the page
  expect(await page.evaluate(() => document.querySelector('.agc')!.getBoundingClientRect().width / document.querySelector('#page > .body')!.clientWidth)).toBeGreaterThan(0.98)
  if (process.env.PICS) await page.screenshot({ path: `${process.env.PICS}/agents.png` })
  await expect(page.getByRole('heading', { name: 'Agents', level: 1 })).toBeVisible()
  await expect(page.getByText('12 agents, 3 awake')).toBeVisible()
  await expect(page.getByText('3 awake, 3 need you')).toBeVisible()
  await expect(page.locator('#page').getByRole('link', { name: '3 need you' })).toHaveAttribute('href', '#/needs')
  await press(page, 2)
  const card = page.getByRole('region', { name: 'Moss' })
  await expect(card.getByText('May I pause Pip for the night?')).toBeVisible()
  await expect(card.getByRole('link', { name: 'Give Moss a job' })).toHaveAttribute('href', '#/jobs/new/2')
  await card.getByRole('button', { name: 'Yes, Moss' }).click()
  await expect(card.getByText('You said yes to Moss.')).toBeVisible()
  await expect(page.locator('#page').getByRole('link', { name: '2 need you' })).toBeVisible()
  expect(sent).toEqual([{ yes: true }])
  await page.keyboard.press('Escape')
  await expect(card).toBeHidden()
  expect(wrong).toEqual([])
})

test('Find shows whoever is meant, and a press on one says what it works on', async ({ page }) => {
  await enter(page, house.base, '#/agents', { size: 'lab' })
  await page.getByLabel('Find one').fill('ju')
  const rows = page.locator('.agr > li'), card = page.getByRole('region', { name: 'Juno' })
  await expect(rows.first()).toContainText('Juno')
  await expect(page.getByLabel('Find one')).toBeFocused()
  await rows.first().getByRole('button').click()
  await expect(card.getByText('Works on: Sort the garden notes')).toBeVisible()
  await expect(card.getByRole('link', { name: 'Open' })).toHaveAttribute('href', /#\/c\/\d+$/)
  await card.getByRole('button', { name: 'Close' }).click()
  await expect(rows.first().getByRole('button')).toBeFocused()
})

test('the list has who needs you first, works with the keyboard alone, and gives the focus back', async ({ page }) => {
  await change(page, '/needs', needs)
  await enter(page, house.base, '#/agents', { size: 'lab' })
  const rows = page.locator('.agr > li'), buttons = page.locator('.ewr')
  await expect(rows).toHaveCount(12)
  await expect(rows.first()).toContainText('Moss')
  await expect(rows.first()).toContainText('Needs you.')
  await buttons.nth(3).focus()
  await page.keyboard.press('Enter')
  await expect(page.locator('.ewc')).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(buttons.nth(3)).toBeFocused()
})

test('groups: one is made, each has its place in the crowd, and one can be shown alone', async ({ page }) => {
  const wrong = await enter(page, house.base, '#/agents', { size: 'lab' })
  const rows = page.locator('.agr > li'), side = page.getByRole('group', { name: 'Groups' })
  await page.getByRole('button', { name: 'Choose several' }).click()
  await page.getByRole('checkbox', { name: /^Moss/ }).click()
  await page.getByRole('checkbox', { name: /^Pip/ }).click()
  await page.getByRole('button', { name: 'Put in a group' }).click()
  await page.getByLabel('Name of the group').fill('Writers')
  await page.getByRole('dialog').getByRole('button', { name: 'Save' }).click()
  await expect(side.getByRole('button', { name: /^Writers/ })).toContainText('2')
  await expect(side.getByRole('button', { name: /^No group/ })).toContainText('10')
  await side.getByRole('button', { name: /^Writers/ }).click()
  await expect(rows).toHaveCount(2)
  await side.getByRole('button', { name: /^No group/ }).click()
  await expect(rows).toHaveCount(10)
  // pressed again, everyone is there
  await side.getByRole('button', { name: /^No group/ }).click()
  await expect(rows).toHaveCount(12)
  // one more joins it
  await page.getByRole('button', { name: 'Choose several' }).click()
  await page.getByRole('checkbox', { name: /^Alba/ }).click()
  await page.getByRole('button', { name: 'Put in a group' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Writers' }).click()
  await expect(side.getByRole('button', { name: /^Writers/ })).toContainText('3')
  await side.getByRole('button', { name: /^Writers/ }).click()
  await page.getByRole('button', { name: 'Change this group' }).click()
  // in another window somebody else comes in while this is open: a new name here does not put them out
  const members = () => page.evaluate(async () => (await (await fetch('/api/roles')).json()).groups[0] as { id: string; members: { id: number }[] })
  const was = await members(), ids = was.members.map((m) => m.id), other = [1, 2, 3, 4].find((id) => !ids.includes(id))!
  await page.evaluate(([id, l]) => fetch(`/api/groups/${id}`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ members: l }) }), [was.id, [...ids, other]] as const)
  await page.getByLabel('Name of the group').fill('Authors')
  await page.getByRole('dialog').getByRole('button', { name: 'Save' }).click()
  await expect(side.getByRole('button', { name: /^Authors/ })).toContainText('4')
  await page.getByRole('button', { name: 'Change this group' }).click()
  await page.getByRole('button', { name: 'Remove the group' }).click()
  await expect(rows).toHaveCount(12)
  expect(wrong).toEqual([])
})

test('the days of all stand together, and one hour is given to everyone', async ({ page }) => {
  const wrong = await enter(page, house.base, '#/team/day', { size: 'lab' })
  await expect(page).toHaveURL(/#\/agents\/days$/)
  await expect(page.locator('.dcl')).toHaveCount(288)
  await page.getByRole('button', { name: 'Alba, 02:00, Sleep' }).click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'This hour for everyone' }).click()
  await expect(page.getByText('Everyone: 02:00 is sleep now.')).toBeVisible()
  const kinds = () => page.evaluate(async () => (await (await fetch('/api/c/3/settings')).json()).settings.schedule.map((p: any) => p.kind ?? '-'))
  await expect.poll(kinds).toEqual(['sleep', '-'])
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect.poll(kinds).toEqual(['-'])
  await page.getByLabel('On call, Pip').check()
  await expect(page.locator('.dcl')).toHaveCount(264)
  await page.getByLabel('On call, Pip').uncheck()
  await expect(page.locator('.dcl')).toHaveCount(288)
  await expect(page.getByRole('link', { name: 'Give one day to many' })).toHaveAttribute('href', '#/daymany')
  await page.route('**/api/c/*/settings', (r) => r.abort())
  await page.getByRole('link', { name: 'Now', exact: true }).click()
  await expect(page.locator('.agr > li')).toHaveCount(12)
  await page.getByRole('link', { name: 'Days' }).click()
  await expect(page.getByRole('heading', { name: 'No days to plan' })).toBeVisible()
  expect(wrong.filter((w) => !/ERR_FAILED/.test(w))).toEqual([])
})

test('whoever is gone is not in the overview, and a small link leads to the past agents', async ({ page }) => {
  await change(page, '/creatures', (b) => ({ ...b, creatures: b.creatures.map((c: any) => (c.id === 12 ? { ...c, alive: false, awake: false } : c)) }))
  await change(page, '/family', (b) => ({ ...b, people: b.people.map((p: any) => (p.creature === 12 ? { ...p, name: 'Old Fern', died: Date.now() - 1000 } : p)) }))
  await enter(page, house.base, '#/agents', { size: 'lab' })
  await expect(page.locator('.agr > li')).toHaveCount(11)
  await expect(page.getByText('11 agents')).toBeVisible()
  await page.getByRole('link', { name: /^Past agents/ }).click()
  await expect(page.getByRole('heading', { name: 'Past agents' })).toBeVisible()
  await expect(page.locator('.agm').getByRole('link', { name: 'Look back at Old Fern' })).toHaveAttribute('href', /#\/lives\/12\//)
})

test('with nobody here it says what this place is for', async ({ page }) => {
  await change(page, '/creatures', (b) => ({ ...b, creatures: b.creatures.map((c: object) => ({ ...c, alive: false, awake: false })) }))
  await enter(page, house.base, '#/agents', { size: 'lab' })
  await expect(page.getByRole('heading', { name: 'Nobody lives here yet' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Wake the first one' })).toHaveAttribute('href', '#/birth')
  await fits(page)
})

for (const theme of ['dark', 'light']) test(`every view fits every width, ${theme}`, async ({ page }) => {
  test.slow()
  await change(page, '/needs', needs)
  await enter(page, house.base, '#/agents', { size: 'lab', theme })
  for (const view of ['', '/bodies', '/days']) {
    await page.evaluate((v) => { location.hash = `#/agents${v}` }, view)
    await expect(page.locator('.agr, .evs, .dpt, .ewk').first()).toBeVisible()
    await fits(page)
    if (view === '' || view === '/days') expect(await unreadable(page, '.ag')).toEqual([])
  }
  await page.evaluate(() => { location.hash = '#/agents' })
  await page.locator('.ewr').first().click()
  await expect(page.locator('.ewc')).toBeVisible()
  expect(await unreadable(page, '.ewc')).toEqual([])
  await fits(page)
})

test('several are chosen in the list, and something is done with all of them', async ({ page }) => {
  await change(page, '/needs', needs)
  const sent: any[] = []
  await page.route('**/api/many', async (r) => { sent.push(r.request().postDataJSON()); await r.fulfill({ json: { ok: true, results: r.request().postDataJSON().steps.map((s: any) => ({ creature: s.creature, ok: true })), undo: [] } }) })
  const wrong = await enter(page, house.base, '#/agents', { size: 'lab' })
  await page.getByRole('button', { name: 'Choose several' }).click()
  await page.getByRole('checkbox', { name: /^Moss/ }).click()
  await page.getByRole('checkbox', { name: /^Pip/ }).click()
  const all = page.getByRole('group', { name: 'All that are chosen' })
  await expect(all).toContainText('2 chosen')
  await expect(all.getByRole('link', { name: 'Plan their day' })).toHaveAttribute('href', '#/daymany/2%2C3')
  await all.getByRole('button', { name: 'Pause' }).click()
  await expect(all).toHaveCount(0)
  expect(sent).toEqual([{ steps: [{ creature: 2, do: 'pause' }, { creature: 3, do: 'pause' }] }])
  await page.getByLabel('Find one').fill('zzz')
  await expect(page.getByText('Nobody has that name, did that lately or is good at it.')).toBeVisible()
  expect(wrong).toEqual([])
})

test('Find looks for a skill in all of them: the best first, each with what speaks for it', async ({ page }) => {
  const wrong = await enter(page, house.base, '#/agents', { size: 'lab' })
  await page.getByLabel('Find one').fill('who is best at drawings?')
  const rows = page.locator('.ewr')
  await expect(page.getByText('Best first, by their jobs, tests and what they know.')).toBeVisible()
  await expect(rows.first()).toContainText('On its mind: “A drawing explains more than a paragraph.”')
  await rows.first().click()
  await expect(page.getByRole('heading', { name: 'Why it is found' })).toBeVisible()
  await expect(page.locator('.ewc')).toContainText('You can reach it')
  expect(await unreadable(page, '.ewc')).toEqual([])
  await page.keyboard.press('Escape')
  await fits(page)
  await page.getByLabel('Find one').fill('chess')
  await expect(page.getByText('Nobody has that name, did that lately or is good at it.')).toBeVisible()
  expect(wrong).toEqual([])
})

test('the order is the server’s, and who could not be looked at is said', async ({ page }) => {
  await change(page, '/skills', () => ({ found: [{ id: 3, name: 'Pip', job: true, why: [{ kind: 'did', text: 'It did one like this before.' }, { kind: 'tested', text: '8 of 10 were right.' }] }, { id: 1, name: 'Alba', job: true, why: [{ kind: 'knows', text: 'On its mind: “Contracts bore me”.' }] }], looked: 11, unread: [{ id: 'h1:2', name: 'Fern' }] }))
  await enter(page, house.base, '#/agents', { size: 'lab' })
  await page.getByLabel('Find one').fill('contracts')
  await expect(page.locator('.ewr')).toHaveCount(2)
  await expect(page.locator('.ewr').first()).toContainText('Pip')
  await expect(page.getByText('Fern could not be looked at: its computer doesn’t say what it knows.')).toBeVisible()
})

test.describe('on a clock of another place', () => {
  test.use({ timezoneId: 'Asia/Tokyo' })
  test('the hours in which one can be reached are the person’s own', async ({ page }) => {
    const at = (h: number) => Date.UTC(2027, 0, 5, h), H = 3_600_000
    await page.clock.setFixedTime(at(12)) // 21:00 in Tokyo
    await change(page, '/creatures', (b) => ({ ...b, creatures: b.creatures.map((c: any) => (c.id === 2 ? { ...c, awake: false, reach: { now: false, why: 'sleep', until: at(22), onCall: false, times: [{ from: at(22), to: at(22) + 5 * H }] } } : c)) }))
    await enter(page, house.base, '#/agents', { size: 'lab' })
    await page.locator('.ewr').filter({ hasText: 'Moss' }).click()
    await expect(page.locator('.ewc')).toContainText('You can reach it from 07:00 to 12:00, your time.')
    await page.locator('.ewc').getByRole('button', { name: 'Write' }).click()
    await expect(page.getByText('asleep, reads it tomorrow at 07:00 your time')).toBeVisible()
  })
})
