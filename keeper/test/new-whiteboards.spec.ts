import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import { Whiteboards } from '../src/whiteboards.ts'
import { demo, type Demo } from './fixtures/demo.ts'
import { api, enter, open, sound } from './fixtures/team-pages.ts'

let house: Demo
test.beforeAll(async () => { house = await demo() })
test.afterAll(async () => { await house.close() })

/** What agents do on a whiteboard, as their tool would: through the same file the page reads. */
function agents() {
  const names: Record<number, string> = { 1: 'Alba', 2: 'Moss', 3: 'Pip' }
  const w = new Whiteboards(join(house.keeperData, 'board', 'whiteboards.db'), Date.now, { ids: () => [1, 2, 3], name: (id) => names[id] ?? null, life: (id) => (names[id] ? { id: 1, bornAt: 0, alone: false } : undefined) })
  return { w, me: (creature: number) => ({ creature, life: 1 }) }
}
const send = (page: import('@playwright/test').Page, method: string, path: string, body?: unknown) => page.evaluate(async ([m, p, b]) => (await fetch(`/api${p}`, { method: m as string, headers: { 'content-type': 'application/json' }, body: b === undefined ? undefined : JSON.stringify(b) })).json(), [method, path, body] as const)

test('the list: nothing yet, a new whiteboard with agents on it, and each agent’s own', async ({ page }) => {
  const wrong = await enter(house, page, '#/whiteboards')
  await expect(page.getByRole('heading', { name: 'Whiteboards', level: 1 })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'No whiteboard yet' })).toBeVisible()
  await expect(page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Whiteboards' })).toHaveAttribute('aria-current', 'page')
  await page.getByRole('button', { name: 'New whiteboard' }).first().click()
  const box = page.getByRole('dialog', { name: 'A new whiteboard' })
  await expect(box.getByRole('button', { name: 'Make it' })).toBeDisabled()
  await box.getByLabel('What it is called').fill('The Lighthouse Keeper')
  await box.getByLabel(/What it is for/).fill('A short film')
  await box.getByText('Alba').click(); await box.getByText('Moss').click()
  await box.getByRole('button', { name: 'Make it' }).click()
  // it opens at once, empty, and says what to do
  await expect(page.getByRole('heading', { name: 'The Lighthouse Keeper', level: 1 })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Nothing lies here yet' })).toBeVisible()
  await expect(page.getByRole('button', { name: /On this whiteboard: Alba, Moss/ })).toBeVisible()
  await page.getByRole('link', { name: 'All whiteboards' }).click()
  const card = page.getByRole('list', { name: 'Whiteboards' }).getByRole('link', { name: /The Lighthouse Keeper/ })
  await expect(card).toContainText('A short film')
  // each agent has one of its own, made when it is first opened
  await page.getByRole('button', { name: /Pip’s own/ }).click()
  await expect(page.getByRole('heading', { name: 'Pip’s own', level: 1 })).toBeVisible()
  await expect(page.getByText('Only Pip and you')).toBeVisible()
  await open(page, '#/whiteboards')
  await sound(page)
  expect(wrong).toEqual([])
})

test('one whiteboard: what agents put there shows by itself; things are moved, written, coloured and taken away', async ({ page }) => {
  const { w, me } = agents(), id = w.create({ title: 'Tide plan', team: [1, 2] }, null).id
  const sec = w.put(id, me(2), { kind: 'section', title: 'Ideas', x: 0, y: 0, w: 700, h: 420 })
  const note = w.put(id, me(1), { kind: 'note', text: 'A tide clock', in: sec.id })
  const wrong = await enter(house, page, `#/whiteboards/${id}`)
  const surface = page.locator('.wbs')
  await expect(surface.getByRole('group', { name: 'Note: A tide clock, by Alba' })).toBeVisible()
  // an agent works while the page is open
  const a = w.put(id, me(2), { kind: 'shape', text: 'High water', x: 800, y: 40 }), b = w.put(id, me(2), { kind: 'shape', text: 'Low water', x: 800, y: 260 })
  w.put(id, me(2), { kind: 'line', from: a.id, to: b.id, label: 'six hours' })
  await expect(surface.getByRole('group', { name: 'Shape: Low water, by Moss' })).toBeVisible({ timeout: 8000 })
  await expect(surface.getByText('six hours')).toBeVisible()
  await expect(page.locator('.wbcur', { hasText: 'Moss' })).toBeVisible()
  // dragging moves a thing, and the server keeps where it lies
  const el = surface.getByRole('group', { name: 'Note: A tide clock, by Alba' }), at = (await el.boundingBox())!
  await page.mouse.move(at.x + 20, at.y + 20); await page.mouse.down(); await page.mouse.move(at.x + 140, at.y + 70, { steps: 5 }); await page.mouse.up()
  await expect.poll(async () => (await api(page, `/whiteboards/${id}`)).whiteboard.items.find((i: { id: number }) => i.id === note.id).x).not.toBe(note.x)
  // the wheel changes its size, "See all" shows everything again
  const before = await page.getByRole('button', { name: /percent/ }).innerText()
  await page.mouse.move(700, 450); await page.mouse.wheel(0, -300)
  await expect(page.getByRole('button', { name: /percent/ })).not.toHaveText(before)
  await page.getByRole('button', { name: 'See all' }).click()
  await expect(page.getByRole('button', { name: /percent/ })).toHaveText(before)
  // a note of the person's own: put, written, coloured
  await page.getByRole('toolbar', { name: 'Tools' }).getByRole('button', { name: 'Note', exact: true }).click()
  await page.mouse.click(1100, 640)
  await page.getByLabel('The words of this note').fill('Ask the harbour')
  await page.keyboard.press('Control+Enter')
  const mine = surface.getByRole('group', { name: 'Note: Ask the harbour, by You' })
  await expect(mine).toBeVisible()
  await page.getByRole('toolbar', { name: 'For this note' }).getByRole('button', { name: 'green' }).click()
  await expect(mine).toHaveClass(/c-green/)
  // by keyboard: arrows move it, Delete takes it away
  await mine.focus()
  await page.keyboard.press('ArrowRight'); await page.keyboard.press('Delete')
  await expect(mine).toHaveCount(0)
  await expect.poll(async () => (await api(page, `/whiteboards/${id}`)).whiteboard.items.some((i: { data: { text?: string } }) => i.data.text === 'Ask the harbour')).toBe(false)
  await sound(page)
  expect(wrong).toEqual([])
  w.close()
})

test('comments, asking, what is ready, a document with drafts, as it was, and a card in Talk', async ({ page }) => {
  const { w, me } = agents(), id = w.create({ title: 'Film', team: [1, 2] }, null).id
  const sec = w.put(id, me(2), { kind: 'section', title: 'Scenes', x: 0, y: 0, w: 700, h: 700 })
  const doc = w.put(id, me(1), { kind: 'doc', title: 'Scenario', text: '# One\nThe lamp turns.', x: 60, y: 60 })
  w.alter(id, me(1), doc.id, { text: '# One\nThe lamp turns.\nThe light dies.', draft: true })
  const t = w.comment(id, me(2), { item: sec.id, text: 'Is this dark enough?', asks: true })
  w.ready(id, me(2), sec.id, 'three scenes')
  const wrong = await enter(house, page, `#/whiteboards/${id}`)
  await expect(page.getByRole('button', { name: '2 wait for you' })).toBeVisible()
  // the agent's question, answered
  await page.getByRole('button', { name: /1 comment, the first by Moss, waits for you/ }).click()
  const thread = page.getByRole('group', { name: 'Comments' })
  await expect(thread).toContainText('Is this dark enough?')
  await thread.getByLabel('Your comment').fill('Darker.')
  await page.keyboard.press('Enter')
  await expect(thread).toContainText('Darker.')
  expect((await api(page, `/whiteboards/${id}`)).whiteboard.threads.find((x: { id: number }) => x.id === t.id)).toMatchObject({ asks: false })
  await thread.getByRole('button', { name: 'Close the comments' }).click()
  // what is ready: it looks good
  await page.getByRole('button', { name: 'Looks good' }).click()
  await expect(page.getByText('You said it looks good')).toBeVisible()
  await expect(page.getByRole('button', { name: /wait for you|waits for you/ })).toHaveCount(0)
  // asking from the whiteboard says who was asked
  await page.getByLabel('Ask the agents on this whiteboard').fill('@Moss add the storm')
  await page.keyboard.press('Enter')
  await expect(page.getByText('Moss was asked, and wakes for it.')).toBeVisible()
  // the document: its drafts, and what is new
  await page.getByRole('button', { name: 'Open the document' }).click()
  const paper = page.getByRole('dialog', { name: 'Scenario' })
  await expect(paper.getByLabel('Which draft')).toHaveValue('2')
  await paper.getByText('Mark what is new since draft 1').click()
  await expect(paper.locator('.new')).toHaveText(['The light dies.'])
  await paper.getByRole('button', { name: 'Write in it' }).click()
  await paper.getByLabel('Its words').fill('# One\nThe lamp turns.\nThe light dies.\nThe sea is only dark.')
  await paper.getByRole('button', { name: 'Keep', exact: true }).click()
  await expect(page.locator('.wbdoc')).toContainText('The sea is only dark.')
  // what changed since the person looked
  await page.getByRole('button', { name: /changes? since you looked/ }).click()
  await expect(page.getByRole('list', { name: 'What changed since you looked' })).toContainText('Moss says it is ready Scenes')
  await page.keyboard.press('Escape')
  // shared in Talk: a card that leads back here
  await page.getByRole('button', { name: 'Share' }).click()
  const share = page.getByRole('dialog', { name: 'Share in Talk' })
  await share.getByLabel('Your words with it').fill('Have a look')
  await share.getByRole('button', { name: 'Share' }).click()
  await expect(page.getByText(/^Shared in /)).toBeVisible()
  const room = (await api(page, '/chat')).rooms[0].id
  await open(page, `#/talk/${room}`)
  const shown = page.locator('.wbshown').first()
  await expect(shown).toContainText('Film')
  await shown.click()
  await expect(page.getByRole('heading', { name: 'Film', level: 1 })).toBeVisible()
  // as it was: an earlier state is looked at, and left again
  await page.getByRole('button', { name: 'As it was' }).click()
  await page.getByRole('dialog', { name: 'As it was' }).getByRole('button').first().click()
  await expect(page.getByText(/^This is how it was/)).toBeVisible()
  await expect(page.getByRole('toolbar', { name: 'Tools' })).toHaveCount(0)
  await page.getByRole('button', { name: 'Back to now' }).click()
  await expect(page.getByRole('toolbar', { name: 'Tools' })).toBeVisible()
  await sound(page)
  expect(wrong).toEqual([])
  w.close()
})

test('Access has a column for whiteboards', async ({ page }) => {
  const wrong = await enter(house, page, '#/access')
  const grid = page.getByRole('region', { name: 'Who may do what' })
  await grid.getByRole('button', { name: /^Alba, Whiteboards: Yes/ }).click()
  await page.getByRole('region', { name: 'Alba, Whiteboards' }).getByRole('group', { name: 'For every whiteboard' }).getByRole('button', { name: 'Ask first' }).click()
  await expect(grid.getByRole('button', { name: 'Alba, Whiteboards: Asks first' })).toHaveAttribute('aria-pressed', 'true')
  const kept = await api(page, '/access/grid')
  expect(kept.rows.find((r: { creature?: { id: number } }) => r.creature?.id === 1).cells.whiteboards).toMatchObject({ own: true, all: 'ask' })
  expect(JSON.stringify(kept.rows.find((r: { creature?: { id: number } }) => r.creature?.id === 1).cells.whiteboards.rules)).toContain('whiteboard:write')
  await send(page, 'PUT', '/access/grid', { to: { creature: 1 }, col: 'whiteboards', set: null })
  expect(wrong).toEqual([])
})
