import { expect, test } from '@playwright/test'
import { demo, type Demo } from './fixtures/demo.ts'
import { api, enter, sound } from './fixtures/team-pages.ts'

let house: Demo
test.beforeAll(async () => { house = await demo() })
test.afterAll(async () => { await house.close() })

test('one grid: a square is pressed and set, one thing is set apart, and following comes back', async ({ page }) => {
  const wrong = await enter(house, page, '#/access')
  await expect(page.getByRole('heading', { name: 'Access', level: 1 })).toBeVisible()
  const grid = page.getByRole('region', { name: 'Who may do what' })
  // before anything is set, everybody follows Everyone, who may what they could before
  await expect(grid.getByRole('button', { name: 'Everyone, Boards: Yes' })).toBeVisible()
  await expect(grid.getByRole('button', { name: 'Alba, Extensions: Yes, follows Everyone' })).toBeVisible()
  await expect(grid.getByRole('button', { name: 'Alba, Other agents: Never, follows Everyone' })).toBeVisible()

  // Alba asks before she uses a connection
  await grid.getByRole('button', { name: /^Alba, Extensions/ }).click()
  const panel = page.getByRole('region', { name: 'Alba, Extensions' })
  await expect(panel.getByText('Follows Everyone. Change it here to set Alba apart.')).toBeVisible()
  await panel.getByRole('group', { name: 'For every connection' }).getByRole('button', { name: 'Ask first' }).click()
  await expect(grid.getByRole('button', { name: 'Alba, Extensions: Asks first' })).toHaveAttribute('aria-pressed', 'true')
  await expect(panel.getByText('Set for Alba alone.')).toBeVisible()
  await expect(panel.getByLabel('This square as rules')).toContainText('"connection:act"')

  // Everyone: one board is set apart. So few are listed, and nobody has to search for them
  await grid.getByRole('button', { name: /^Everyone, Boards/ }).click()
  const boards = page.getByRole('region', { name: 'Everyone, Boards' })
  const all = (await api(page, '/access/grid')).things.boards as { id: string; name: string }[]
  expect(all.length).toBeGreaterThan(0)
  await expect(boards.getByRole('searchbox')).toHaveCount(0)
  await boards.getByRole('button', { name: `${all[0]!.name}: Never` }).click()
  await expect(grid.getByRole('button', { name: 'Everyone, Boards: Yes, 1 set apart' })).toBeVisible()
  await expect(boards.getByRole('button', { name: `${all[0]!.name}: Never` })).toHaveAttribute('aria-pressed', 'true')
  const kept = await api(page, '/access/grid')
  expect(kept.rows.find((r: { to: { group?: string } }) => r.to.group === 'everyone').cells.boards).toMatchObject({ own: true, all: 'yes', items: { [all[0]!.id]: 'no' } })
  expect(kept.rows.find((r: { creature?: { id: number } }) => r.creature?.id === 1).cells.connections).toMatchObject({ own: true, from: 'own', all: 'ask' })

  // and Alba follows again
  await grid.getByRole('button', { name: /^Alba, Extensions/ }).click()
  await panel.getByRole('button', { name: 'Follow Everyone again' }).click()
  await expect(grid.getByRole('button', { name: 'Alba, Extensions: Yes, follows Everyone' })).toBeVisible()
  await sound(page)
  expect(wrong).toEqual([])
})

test('with many boards only those set apart are listed, and one is found by its name', async ({ page }) => {
  await page.route('**/api/access/grid', async (r) => { const j = await (await r.fetch()).json(); j.things.boards = Array.from({ length: 9 }, (_, i) => ({ id: `board:${i + 1}`, name: `Board ${i + 1}` })); await r.fulfill({ json: j }) })
  await enter(house, page, '#/access')
  await page.getByRole('button', { name: /^Everyone, Boards/ }).click()
  const boards = page.getByRole('region', { name: 'Everyone, Boards' })
  await expect(boards.getByText('Nothing is set apart: all 9 boards follow the rule above.')).toBeVisible()
  await boards.getByRole('searchbox').fill('board 7')
  await expect(boards.getByRole('button', { name: 'Board 7: Never' })).toBeVisible()
  await expect(boards.getByRole('button', { name: 'Board 8: Never' })).toHaveCount(0)
})

test('who manages the others is one press, and has the role at once', async ({ page }) => {
  const wrong = await enter(house, page, '#/access')
  await page.getByRole('button', { name: /^Alba, Other agents/ }).click()
  const panel = page.getByRole('region', { name: 'Alba, Other agents' })
  await panel.getByRole('button', { name: /^Manage/ }).click()
  await expect(page.getByRole('button', { name: 'Alba, Other agents: Manages' })).toBeVisible()
  await expect(panel.getByText('For the others, Alba sees how they are, helps them and runs them.')).toBeVisible()
  expect((await api(page, '/access/check', { creature: 1, act: 'agent:pause', thing: 'agent:2' })).decision).toMatchObject({ effect: 'allow', by: { name: 'Admin' } })
  await panel.getByRole('button', { name: /^Nothing/ }).click()
  await expect(page.getByRole('button', { name: 'Alba, Other agents: Never', exact: true })).toBeVisible()
  expect((await api(page, '/access/check', { creature: 1, act: 'agent:pause', thing: 'agent:2' })).decision).toMatchObject({ effect: 'none' })
  await panel.getByRole('button', { name: 'Follow Everyone again' }).click()
  expect(wrong).toEqual([])
})

test('Full makes and breeds, a level of one\'s own is made and set, and it can count only over the ones it made', async ({ page }) => {
  const wrong = await enter(house, page, '#/access')
  await page.getByRole('button', { name: /^Alba, Other agents/ }).click()
  const panel = page.getByRole('region', { name: 'Alba, Other agents' })
  await panel.getByRole('button', { name: 'Full', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Alba, Other agents: Full' })).toBeVisible()
  await expect(panel.getByText('makes new agents. Ending a life asks you first.')).toBeVisible()
  expect((await api(page, '/access/check', { creature: 1, act: 'agent:breed', thing: 'agent:2' })).decision).toMatchObject({ effect: 'allow' })
  expect((await api(page, '/access/check', { creature: 1, act: 'agent:end', thing: 'agent:2' })).decision).toMatchObject({ effect: 'ask' })

  // a level of her own: it starts as what she had, gets a name, and ending a life is switched off
  await panel.getByRole('button', { name: 'Make your own level' }).click()
  const name = panel.getByLabel('Name of this level')
  await expect(name).toHaveValue('My level 1')
  await name.fill('Breeder')
  await name.blur()
  await expect(page.getByRole('button', { name: 'Alba, Other agents: Breeder' })).toBeVisible()
  await panel.getByRole('button', { name: 'End a life: Never' }).click()
  await expect(panel.getByRole('button', { name: 'End a life: Never' })).toHaveAttribute('aria-pressed', 'true')
  await panel.getByRole('button', { name: 'Run: Never' }).click()
  await expect(panel.getByText('For the others, Alba sees how they are, helps them and makes new agents.')).toBeVisible()
  expect((await api(page, '/access/check', { creature: 1, act: 'agent:end', thing: 'agent:2' })).decision).toMatchObject({ effect: 'none' })
  expect((await api(page, '/access/check', { creature: 1, act: 'agent:copy', thing: 'agent:2' })).decision).toMatchObject({ effect: 'allow', by: { name: 'Breeder' } })

  // two fast presses: the second does not undo the first
  await panel.evaluate((el) => { for (const n of ['End a life: Asks first', 'Run: Asks first']) el.querySelector<HTMLElement>(`[aria-label^="${n}"]`)!.click() })
  await expect.poll(async () => (await api(page, '/access/grid')).levels[0].parts).toMatchObject({ end: 'ask', run: 'ask' })
  await panel.getByRole('button', { name: 'End a life: Never' }).click(); await panel.getByRole('button', { name: 'Run: Never' }).click()
  await expect(panel.getByRole('button', { name: 'Run: Never' })).toHaveAttribute('aria-pressed', 'true')

  // only over the ones she made herself: nobody yet
  await panel.getByLabel('Over whom').selectOption('made')
  await expect(panel.getByText('For the agents it made itself, Alba')).toBeVisible()
  expect((await api(page, '/access/check', { creature: 1, act: 'agent:copy', thing: 'agent:2' })).decision).toMatchObject({ effect: 'none' })
  // ending without a question is said plainly
  await panel.getByRole('button', { name: 'End a life: Yes' }).click()
  await expect(panel.getByText('Alba can end a life without asking you.')).toBeVisible()
  await sound(page)
  await panel.getByRole('button', { name: 'Delete this level' }).click()
  await expect(page.getByRole('button', { name: 'Alba, Other agents: Never, follows Everyone' })).toBeVisible()
  expect(wrong).toEqual([])
})

test('the grid fits a phone, and Access is in the menu of Settings', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const wrong = await enter(house, page, '#/access')
  await expect(page.getByRole('button', { name: /^Everyone, Boards/ })).toBeVisible()
  await sound(page)
  expect(wrong).toEqual([])
})

test('an agent may choose its own model once it is allowed to, and one model is kept from it', async ({ page }) => {
  const wrong = await enter(house, page, '#/access')
  const grid = page.getByRole('region', { name: 'Who may do what' }), panel = page.getByRole('region', { name: 'Alba, Its own model' })
  await grid.getByRole('button', { name: 'Alba, Its own model: Never, follows Everyone' }).click()
  await expect(panel.getByText('Only you choose the model of Alba.')).toBeVisible()
  await panel.getByRole('group', { name: 'For every model' }).getByRole('button', { name: 'Yes' }).click()
  await expect(grid.getByRole('button', { name: 'Alba, Its own model: Yes' })).toBeVisible()
  await expect(panel.getByText('it goes back to the last one that did')).toBeVisible()
  await panel.getByRole('button', { name: 'Claude Opus: Never' }).click()
  await expect(grid.getByRole('button', { name: 'Alba, Its own model: Yes, 1 set apart' })).toBeVisible()
  expect((await api(page, '/access/check', { creature: 1, act: 'self:model', thing: 'model:opus' })).decision.effect).toBe('deny')
  expect((await api(page, '/access/check', { creature: 1, act: 'self:model', thing: 'model:haiku' })).decision.effect).toBe('allow')
  await sound(page)
  await panel.getByRole('button', { name: 'Follow Everyone again' }).click()
  expect(wrong).toEqual([])
})

test('what an agent was allowed because it asked stands beside its square, and is taken back there', async ({ page }) => {
  const s = house.steward()
  const { access } = await s.handle({ do: 'access-right-ask', creature: 1, act: 'agent:born', on: ['agent:*'], named: '', times: 5, why: 'Five are ready as files.' })
  const wrong = await enter(house, page, '#/access')
  const wait = (await api(page, '/needs')).creatures.flatMap((c: any) => c.reasons.flatMap((r: any) => r.waits ?? [])).find((w: any) => w.id === access!.ask!.id)
  expect(wait).toMatchObject({ text: 'It wants to wake 5 new agents.', why: 'Five are ready as files.', permit: { title: 'wake 5 new agents', always: true } })
  expect((await api(page, `/needs/${wait.id}`, { yes: true, for: 'always' })).ok).toBe(true)
  await page.reload()
  await page.getByRole('button', { name: /^Alba, Other agents: .*1 more allowed when it asked/ }).click()
  const panel = page.getByRole('region', { name: 'Alba, Other agents' })
  await expect(panel.getByText('Wake 5 new agents')).toBeVisible()
  await expect(panel.getByText('Until you take it back, 0 of 5 used today')).toBeVisible()
  await panel.getByRole('button', { name: 'Take back: wake 5 new agents' }).click()
  await expect(panel.getByText('Wake 5 new agents')).toBeHidden()
  expect((await api(page, '/access/grid')).grants).toEqual([])
  await sound(page)
  expect(wrong).toEqual([])
})
