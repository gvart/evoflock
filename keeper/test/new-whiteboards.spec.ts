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

test('the empty whiteboards of many agents are one line, and open from there', async ({ page }) => {
  await page.route('**/api/creatures', async (r) => { const a = await r.fetch(), v = await a.json(); if (v.creatures) v.creatures = [...v.creatures, ...['Ada', 'Bo', 'Cy', 'Di'].map((name, i) => ({ ...v.creatures[0], id: 90 + i, name, home: false }))]; await r.fulfill({ response: a, json: v }) })
  await page.route(/\/api\/whiteboards\?/, async (r) => { const a = await r.fetch(), v = await a.json(); if (v.agents) v.agents = [...v.agents, ...[90, 91, 92, 93].map((id) => ({ ...v.agents[0], id }))]; await r.fulfill({ response: a, json: v }) })
  await enter(house, page, '#/whiteboards')
  const own = page.getByRole('list', { name: 'Each agent’s own whiteboard' }), all = own.getByRole('button', { name: /Nothing on them yet/ })
  await expect(all).toContainText(/All \d|\d more/)
  await expect(own.getByRole('button', { name: /Ada’s own/ })).toHaveCount(0)
  await all.press('Enter')
  await expect(own.getByRole('button', { name: /Ada’s own/ })).toBeVisible()
  await expect(all).toHaveCount(0)
  await expect.poll(() => page.evaluate(() => document.activeElement?.textContent ?? '')).toMatch(/’s own/)
  await page.unrouteAll({ behavior: 'ignoreErrors' })
})
test('the list: nothing yet, a new whiteboard with agents on it, and each agent’s own', async ({ page }) => {
  const wrong = await enter(house, page, '#/whiteboards')
  await expect(page.getByRole('heading', { name: 'Whiteboards', level: 1 })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'No whiteboard yet' })).toBeVisible()
  await expect(page.getByRole('navigation', { name: 'What you see of everything' }).getByRole('link', { name: 'Whiteboards' })).toHaveAttribute('aria-current', 'page')
  await page.getByRole('button', { name: 'New whiteboard' }).first().click()
  // the faces beside the names have their own shape
  expect(await page.locator('.wbwho .cr').evaluateAll((l) => l.every((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.width < 1.5 * r.height }))).toBe(true)
  const box = page.getByRole('dialog', { name: 'A new whiteboard' })
  await expect(box.getByLabel('What it is called')).toHaveAttribute('placeholder', /^Whiteboard, \d/)
  await box.getByLabel('What it is called').fill('The Lighthouse Keeper')
  await box.getByLabel(/What it is for/).fill('A short film')
  await box.getByText('Alba').click(); await box.getByText('Moss').click()
  await box.getByRole('button', { name: 'Make it' }).click()
  // it opens at once, empty, and says what to do
  await expect(page.getByRole('heading', { name: 'The Lighthouse Keeper', level: 1 })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Nothing lies here yet' })).toBeVisible()
  await expect(page.getByRole('button', { name: /On this whiteboard: Alba, Moss/ })).toBeVisible()
  await page.getByRole('link', { name: 'All whiteboards' }).click()
  const card = page.getByRole('list', { name: 'Whiteboards' }).getByRole('listitem').filter({ has: page.getByRole('link', { name: 'Open: The Lighthouse Keeper' }) })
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
  await page.getByRole('button', { name: 'See all' }).click()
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

test('what is typed right after a press lands in the new thing; what was done can be taken back and done again', async ({ page }) => {
  const { w, me } = agents(), id = w.create({ title: 'Garden', team: [1] }, null).id
  const theirs = w.put(id, me(1), { kind: 'note', text: 'Dig', x: 0, y: 0 })
  const wrong = await enter(house, page, `#/whiteboards/${id}`)
  const surface = page.locator('.wbs'), texts = async () => (await api(page, `/whiteboards/${id}`)).whiteboard.items.filter((i: { kind: string }) => i.kind === 'note').map((i: { data: { text: string } }) => i.data.text)
  await expect(surface.getByRole('group', { name: 'Note: Dig, by Alba' })).toBeVisible()
  // a slow home: the words come before its answer, with letters that are keys of tools
  await page.route('**/items', async (r) => { await new Promise((f) => setTimeout(f, 500)); await r.continue() })
  await page.getByRole('toolbar', { name: 'Tools' }).getByRole('button', { name: 'Note', exact: true }).click()
  await page.mouse.click(1000, 620)
  await page.keyboard.type('Buy seeds')
  const box = page.getByLabel('The words of this note')
  await expect(box).toHaveValue('Buy seeds')
  await page.keyboard.type(' and pots')
  await page.keyboard.press('Escape') // Escape ends the writing and keeps it
  const mine = surface.getByRole('group', { name: 'Note: Buy seeds and pots, by You' })
  await expect(mine).toBeVisible()
  await expect(page.getByRole('button', { name: 'Move and choose' })).toHaveAttribute('aria-pressed', 'true')
  // taken away, and brought back from the message
  await mine.focus(); await page.keyboard.press('Delete')
  await expect(mine).toHaveCount(0)
  await page.getByRole('status').getByRole('button', { name: 'Undo' }).click()
  await expect(mine).toBeVisible()
  // by keyboard: its words, then itself; and again
  await surface.focus()
  await page.keyboard.press('Control+z'); await expect(surface.getByRole('group', { name: 'Note: New note, by You' })).toBeVisible()
  await page.keyboard.press('Control+z'); await expect(surface.getByRole('group', { name: /by You/ })).toHaveCount(0)
  await expect.poll(texts).toEqual(['Dig'])
  await page.keyboard.press('Control+y'); await expect(surface.getByRole('group', { name: 'Note: New note, by You' })).toBeVisible()
  await page.getByRole('button', { name: 'Do it again' }).click(); await expect(mine).toBeVisible()
  // what an agent wrote since is not written over
  const el = surface.getByRole('group', { name: 'Note: Dig, by Alba' })
  await el.click(); await page.getByRole('toolbar', { name: 'For this note' }).getByRole('button', { name: 'green' }).click()
  await expect(el).toHaveClass(/c-green/)
  await expect.poll(async () => w.get(id, null)!.items.find((i) => i.id === theirs.id)!.data.color).toBe('green')
  w.alter(id, me(1), theirs.id, { color: 'pink' })
  await page.getByRole('button', { name: 'Undo', exact: true }).first().click()
  await expect(page.getByText('Somebody changed it since, so it stays as it is.')).toBeVisible()
  await expect(el).toHaveClass(/c-pink/)
  await sound(page)
  expect(wrong).toEqual([])
  w.close()
})

test('several things at once: chosen with Shift or a frame, moved, coloured, copied and taken away, and taken back in one step', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  const { w, me } = agents(), id = w.create({ title: 'Seed plan', team: [1] }, null).id, other = w.create({ title: 'Next year', team: [1] }, null).id
  const s = w.put(id, me(1), { kind: 'section', title: 'Spring', x: 0, y: 0, w: 500, h: 260 }), a = w.put(id, me(1), { kind: 'note', text: 'Beans', x: 40, y: 50 }), b = w.put(id, me(1), { kind: 'note', text: 'Peas', x: 280, y: 50 }), c = w.put(id, me(1), { kind: 'note', text: 'Kale', x: 600, y: 50 })
  w.put(id, me(1), { kind: 'line', from: a.id, to: b.id })
  const wrong = await enter(house, page, `#/whiteboards/${id}`), surface = page.locator('.wbs')
  const all = (n = id) => w.get(n, null)!.items, at = (i: number) => { const t = all().find((x) => x.id === i)!; return [t.x, t.y] }, kinds = (n = id) => all(n).map((i) => i.kind).sort()
  const note = (name: string) => surface.getByRole('group', { name: `Note: ${name}, by Alba` })
  await expect(note('Kale')).toBeVisible()
  // the letters work before anything was pressed
  await page.keyboard.press('t')
  await expect(page.getByRole('button', { name: 'Text', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await page.keyboard.press('Escape')
  // one and one more: both move, and nothing else
  await note('Beans').click(); await note('Kale').click({ modifiers: ['Shift'] })
  const bar = page.getByRole('toolbar', { name: 'For these 2 things' })
  await expect(bar).toContainText('2 things')
  await bar.getByRole('button', { name: 'green' }).click()
  await expect.poll(() => all().filter((i) => i.data.color === 'green').map((i) => i.data.text)).toEqual(['Beans', 'Kale'])
  await page.locator('.wbs').focus(); await page.keyboard.press('ArrowDown')
  await expect.poll(() => [at(a.id), at(b.id), at(c.id)]).toEqual([[40, 60], [280, 50], [600, 60]])
  await page.keyboard.press('Control+z')
  await expect.poll(() => [at(a.id), at(b.id), at(c.id)]).toEqual([[40, 50], [280, 50], [600, 50]])
  await page.keyboard.press('Control+z')
  await expect.poll(() => all().filter((i) => i.data.color === 'green').length).toBe(0)
  // a section and what lies in it: moved by hand with another one, each thing goes once
  await page.keyboard.press('Control+a')
  await expect(page.getByRole('toolbar', { name: 'For these 4 things' })).toBeVisible()
  const box = (await note('Kale').boundingBox())!, x = box.x + box.width / 2, y = box.y + box.height / 2
  await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x + 20, y + 30); await page.mouse.move(x + 40, y + 60); await page.mouse.up()
  await expect.poll(() => at(c.id)[0]).toBeGreaterThan(600)
  await expect.poll(() => { const [dx, dy] = [at(c.id)[0]! - 600, at(c.id)[1]! - 50]; return [at(s.id), at(a.id), at(b.id)].map(([x, y]) => [x! - dx, y! - dy]) }).toEqual([[0, 0], [40, 50], [280, 50]])
  await page.keyboard.press('Control+z')
  await expect.poll(() => [at(s.id), at(a.id), at(b.id), at(c.id)]).toEqual([[0, 0], [40, 50], [280, 50], [600, 50]])
  // a frame around the two notes, pulled with Shift: the section is larger than it, and stays out
  await page.keyboard.press('Escape')
  const from = (await note('Beans').boundingBox())!, to = (await note('Peas').boundingBox())!
  await page.keyboard.down('Shift')
  await page.mouse.move(from.x - 10, from.y + from.height + 200); await page.mouse.down(); await page.mouse.move(to.x + 20, to.y + 60); await page.mouse.move(to.x + 30, to.y + 50); await page.mouse.up()
  await page.keyboard.up('Shift')
  await expect(page.getByRole('toolbar', { name: 'For these 2 things' })).toBeVisible()
  // copied with the arrow between them, here and to another whiteboard
  await page.keyboard.press('Control+d')
  await expect.poll(() => kinds()).toEqual(['line', 'line', 'note', 'note', 'note', 'note', 'note', 'section'])
  await page.keyboard.press('Control+z')
  await expect.poll(() => kinds()).toEqual(['line', 'note', 'note', 'note', 'section'])
  await page.keyboard.press('Control+a'); await page.keyboard.press('Control+c')
  await page.keyboard.press('Delete')
  await expect.poll(() => all().length).toBe(0)
  await page.keyboard.press('Control+z')
  await expect.poll(() => kinds()).toEqual(['line', 'note', 'note', 'note', 'section'])
  await open(page, `#/whiteboards/${other}`)
  await expect(page.getByRole('heading', { name: 'Next year', level: 1 })).toBeVisible()
  await page.keyboard.press('Control+v')
  await expect.poll(() => kinds(other)).toEqual(['line', 'note', 'note', 'note', 'section'])
  // words from elsewhere: a few are a note, many a document
  await page.evaluate(() => navigator.clipboard.writeText('Rake the beds')); await page.keyboard.press('Control+v')
  await expect.poll(() => all(other).filter((i) => i.kind === 'note').map((i) => i.data.text)).toContain('Rake the beds')
  await page.evaluate(() => navigator.clipboard.writeText(`# The year\n${'Much to do. '.repeat(50)}`)); await page.keyboard.press('Control+v')
  await expect.poll(() => all(other).filter((i) => i.kind === 'doc').map((i) => i.data.title)).toEqual(['The year'])
  expect(wrong).toEqual([])
  w.close()
})

test('press twice where a note should be', async ({ page }) => {
  const { w } = agents(), id = w.create({ title: 'Quick', team: [] }, null).id
  await enter(house, page, `#/whiteboards/${id}`)
  await expect(page.getByText('Press twice where you want a note')).toBeVisible()
  await page.mouse.dblclick(600, 300)
  await page.keyboard.type('Sow'); await page.keyboard.press('Escape')
  await expect(page.getByRole('group', { name: 'Note: Sow, by You' })).toBeVisible()
  expect(w.get(id, null)!.items).toHaveLength(1)
  // pressed twice, what lies there is opened to write in it, and no new one is put over it
  await page.getByText('Sow', { exact: true }).dblclick()
  await expect(page.locator('.wbed')).toHaveValue('Sow')
  await page.keyboard.press('End'); await page.keyboard.type(' beans'); await page.keyboard.press('Escape')
  await expect(page.getByRole('group', { name: 'Note: Sow beans, by You' })).toBeVisible()
  expect(w.get(id, null)!.items).toHaveLength(1)
  // pictures pulled onto it from a folder; what is no picture stays out, and is said
  const files = await page.evaluateHandle((b) => { const d = new DataTransfer(); for (const n of ['one.png', 'two.png']) d.items.add(new File([Uint8Array.from(atob(b), (c) => c.charCodeAt(0))], n, { type: 'image/png' })); d.items.add(new File(['x'], 'notes.txt', { type: 'text/plain' })); return d }, 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==')
  await page.locator('.wbs').dispatchEvent('drop', { dataTransfer: files, clientX: 600, clientY: 600 })
  await expect(page.getByText('Only the pictures were put here.')).toBeVisible()
  await expect.poll(() => w.get(id, null)!.items.filter((i) => i.kind === 'picture').map((i) => i.data.name)).toEqual(['one.png', 'two.png'])
  w.close()
})

test('what is moved and written while the home cannot be reached stays, and is saved once it answers', async ({ page }) => {
  const { w, me } = agents(), id = w.create({ title: 'Away', team: [1] }, null).id
  const put = (text: string, x: number) => w.put(id, null, { kind: 'note', text, x, y: 0 }).id
  const a = put('Sow', 0), b = put('Pots', 300), c = put('Water', 600), one = (n: number) => w.get(id, null)!.items.find((i) => i.id === n)!
  await enter(house, page, `#/whiteboards/${id}`)
  const write = async (was: string, more: string) => { await page.getByText(was, { exact: true }).dblclick(); await expect(page.locator('.wbed')).toHaveValue(was); await page.keyboard.press('End'); await page.keyboard.type(more); await page.keyboard.press('Escape') }
  await expect(page.getByText('Pots', { exact: true })).toBeVisible()
  await page.context().setOffline(true)
  await write('Sow', ' beans')
  await expect(page.getByText('What you change stays here')).toBeVisible()
  await write('Water', ' at nine')
  const at = (await page.getByText('Pots', { exact: true }).boundingBox())!
  await page.mouse.move(at.x + 10, at.y + 5); await page.mouse.down(); await page.mouse.move(at.x + 60, at.y + 155, { steps: 4 }); await page.mouse.up()
  // an agent writes in one of them meanwhile
  w.alter(id, me(1), c, { text: 'Water at ten' })
  expect(one(a).data.text).toBe('Sow'); expect(one(b).y).toBe(0)
  await page.context().setOffline(false)
  await expect.poll(() => one(a).data.text).toBe('Sow beans')
  await expect.poll(() => one(b).y).toBeGreaterThan(50)
  await expect(page.getByText('your words lie beside it')).toBeVisible()
  expect(one(c).data.text).toBe('Water at ten')
  expect(w.get(id, null)!.items.filter((i) => i.data.text === 'Water at nine')).toHaveLength(1)
  w.close()
})

test('the first keys after a double press are the note’s, however late the screen is drawn', async ({ page }) => {
  const { w } = agents(), id = w.create({ title: 'Keys', team: [1] }, null).id, text = () => w.get(id, null)!.items.map((i) => i.data.text)
  w.put(id, null, { kind: 'note', text: 'Sow', x: 0, y: 0 })
  // the next picture of the screen comes late, as on a busy computer
  await page.addInitScript(() => { const raf = window.requestAnimationFrame.bind(window); window.requestAnimationFrame = (f) => raf((t) => { setTimeout(() => f(t), 60) }) })
  await enter(house, page, `#/whiteboards/${id}`)
  await page.getByText('Sow', { exact: true }).dblclick()
  await page.keyboard.press('End'); await page.keyboard.type(' beans'); await page.keyboard.press('Escape')
  await expect.poll(text).toEqual(['Sow beans'])
  // all of it is chosen first: typing writes it anew, and the note itself stays
  await page.getByText('Sow beans', { exact: true }).dblclick()
  await page.keyboard.press('Delete'); await page.keyboard.type('Rest'); await page.keyboard.press('Escape')
  await expect.poll(text).toEqual(['Rest'])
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
  const comment = thread.getByLabel('Your comment')
  await comment.pressSequentially('@a'); await thread.getByRole('group', { name: 'Who is here' }).getByRole('button', { name: 'Alba' }).click()
  await expect(comment).toHaveValue('@Alba ')
  await comment.fill('Darker.')
  await page.keyboard.press('Enter')
  await expect(thread).toContainText('Darker.')
  expect((await api(page, `/whiteboards/${id}`)).whiteboard.threads.find((x: { id: number }) => x.id === t.id)).toMatchObject({ asks: false })
  await thread.getByRole('button', { name: 'Close the comments' }).click()
  // what is ready: it looks good
  await page.getByRole('button', { name: 'Looks good' }).click()
  await expect(page.getByText('You said it looks good')).toBeVisible()
  await expect(page.getByRole('button', { name: /wait for you|waits for you/ })).toHaveCount(0)
  // asking from the whiteboard says who was asked
  const askBox = page.getByLabel('Ask the agents on this whiteboard')
  await askBox.pressSequentially('@m')
  await expect(page.getByRole('group', { name: 'Who is here' }).getByRole('button')).toHaveText([/Moss/])
  await askBox.press('Enter'); await askBox.pressSequentially('add the storm')
  await expect(askBox).toHaveValue('@Moss add the storm')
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
  const room = (await api(page, '/chat')).rooms.find((r: { last?: { text: string } }) => r.last?.text.startsWith('Have a look')).id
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

test('a document shows its bold words, code and links in form; Escape closes a comment wherever the keyboard is', async ({ page }) => {
  const { w, me } = agents(), id = w.create({ title: 'Tickets', team: [1, 2] }, null).id
  const text = '# Ticket 1\n**Priority:** high\nRun `npm test`, see https://example.org/a\n- **first** point\n```sh\nls **/*.ts\n```'
  const doc = w.put(id, me(1), { kind: 'doc', title: 'Tickets', text, x: 60, y: 60 })
  w.comment(id, me(2), { item: doc.id, text: 'Is this right?' })
  const wrong = await enter(house, page, `#/whiteboards/${id}`)
  // on the whiteboard: a link is only its words there, since a press moves or opens the document
  const small = page.locator('.wbdoc')
  await expect(small.locator('strong')).toHaveText(['Priority:', 'first'])
  await expect(small.locator('code')).toHaveText(['npm test'])
  await expect(small.locator('a')).toHaveCount(0)
  await expect(small).not.toContainText('```')
  // opened, to read
  await page.getByRole('button', { name: 'Open the document' }).click()
  const paper = page.getByRole('dialog', { name: 'Tickets' }).locator('.wbpaper')
  await expect(paper.locator('p strong')).toHaveText(['Priority:'])
  await expect(paper.locator('li strong')).toHaveText(['first'])
  await expect(paper.locator('p code')).toHaveText(['npm test'])
  await expect(paper.locator('pre')).toHaveText('ls **/*.ts')
  await expect(paper.getByRole('link')).toHaveAttribute('href', 'https://example.org/a')
  await page.keyboard.press('Escape')
  await expect(paper).toHaveCount(0)
  // Escape: the keyboard still on the mark, then in the box, then nowhere, then on a new comment
  const mark = page.getByRole('button', { name: /1 comment, the first by Moss/ }), thread = page.getByRole('group', { name: 'Comments' })
  await mark.click(); await expect(thread).toBeVisible()
  await page.keyboard.press('Escape'); await expect(thread).toHaveCount(0); await expect(mark).toBeFocused()
  await mark.click(); await thread.getByRole('button', { name: 'Settled' }).focus()
  await page.keyboard.press('Escape'); await expect(thread).toHaveCount(0)
  await mark.click(); await page.evaluate(() => (document.activeElement as HTMLElement).blur())
  await page.keyboard.press('Escape'); await expect(thread).toHaveCount(0)
  // an archived one is only looked at, and its comments close the same way
  w.change(id, { closed: true })
  await expect(page.getByText(/^Archived\. You can look at it/)).toBeVisible()
  await mark.click(); await expect(thread).toBeVisible()
  await page.keyboard.press('Escape'); await expect(thread).toHaveCount(0)
  await sound(page)
  expect(wrong).toEqual([])
  w.drop(id); w.close()
})

test('comments on a document stay: all in one box inside the window, reached from the open document too, with the answer of the agent', async ({ page }) => {
  const { w, me } = agents(), id = w.create({ title: 'Remarks', team: [1, 2] }, null).id
  const doc = w.put(id, me(1), { kind: 'doc', title: 'Scenario', text: 'The lamp turns.', x: 60, y: 60 })
  const wrong = await enter(house, page, `#/whiteboards/${id}`)
  const box = page.getByRole('group', { name: 'Comments' })
  const within = async () => { const b = (await box.boundingBox())!, s = (await page.locator('.wbs').boundingBox())!; expect(b.x).toBeGreaterThanOrEqual(s.x); expect(b.x + b.width).toBeLessThanOrEqual(s.x + s.width); expect(b.y + b.height).toBeLessThanOrEqual(s.y + s.height) }
  await page.locator('.wbdoc h3').click()
  await page.getByRole('button', { name: 'Comment on it' }).click()
  await within()
  await box.getByLabel('Your comment').fill('Too short.'); await page.keyboard.press('Enter')
  await expect(page.getByText('Alba wakes for it and can answer here.')).toBeVisible()
  await expect(box).toContainText('Too short.')
  await within()
  // a second thread, as from before, and the answer: nothing covers anything
  const t = w.comment(id, null, { item: doc.id, text: 'And the storm?' })
  w.comment(id, me(1), { thread: t.id, text: 'It comes in the second act.' })
  await expect(box).toContainText('It comes in the second act.', { timeout: 8000 })
  await expect(box).toContainText('Too short.')
  await page.mouse.click(300, 700); await expect(box).toHaveCount(0)
  await expect(page.locator('.wbmk')).toHaveCount(1)
  await expect(page.locator('.wbmk')).toHaveText('3')
  // from the open document
  await page.getByRole('button', { name: 'Open the document' }).click()
  await page.getByRole('dialog', { name: 'Scenario' }).getByRole('button', { name: '3 comments' }).click()
  await expect(box).toContainText('Too short.')
  // settled ones are kept, and come back
  await box.getByRole('button', { name: 'Settled', exact: true }).first().click()
  await expect(box).not.toContainText('Too short.')
  await box.getByRole('button', { name: 'Show 1 settled' }).click()
  await expect(box).toContainText('Too short.')
  await box.getByRole('button', { name: 'Open it again' }).click()
  await expect(page.locator('.wbmk')).toHaveText('3')
  await sound(page)
  expect(wrong).toEqual([])
  w.drop(id); w.close()
})

// what the browser says of the policy that closes an app in is as it should be; the last is this test's own script, which runs in every frame
const closedIn = /ERR_NETWORK_ACCESS_REVOKED|Permissions-Policy|directive 'webrtc'|origin-keyed|Content Security Policy|Failed to load resource|read the 'localStorage' property/
const APP = (name: string) => `<!doctype html><meta charset="utf-8"><title>${name}</title><h1>${name}</h1><button id="b">Count</button><output id="o">0</output><p id="net">asking</p>
<script>let n = 0; b.onclick = () => { o.textContent = ++n }; fetch('/api/house').then(() => { net.textContent = 'reached the app' }, () => { net.textContent = 'closed in' })</script>`

test('an app runs in place after a press, closed in; its maker’s change runs by itself; an earlier version can be chosen', async ({ page }) => {
  const { w, me } = agents(), id = w.create({ title: 'Tools', team: [1] }, null).id
  const app = w.put(id, me(1), { kind: 'app', title: 'Tide clock', html: APP('one'), x: 0, y: 0, w: 560, h: 420 })
  const wrong = await enter(house, page, `#/whiteboards/${id}`)
  await expect(page.locator('.wbs').getByRole('article', { name: 'App: Tide clock, by Alba' })).toBeVisible()
  await expect(page.getByText('An app Alba made.')).toBeVisible()
  await expect(page.locator('iframe:not(.probe)')).toHaveCount(0)
  await page.getByRole('button', { name: 'Run it' }).click()
  const frame = page.frameLocator('.wbrun iframe')
  await expect(frame.getByRole('heading', { name: 'one' })).toBeVisible()
  // a press may come before its script has run: it counts once it has
  await expect(async () => { await frame.getByRole('button', { name: 'Count' }).click(); await expect(frame.locator('output')).not.toHaveText('0', { timeout: 500 }) }).toPass()
  const counted = await frame.locator('output').innerText()
  await expect(frame.locator('#net')).toHaveText('closed in')
  await expect(page.locator('.wbs').getByText('running')).toBeVisible()
  // dragged by its head while it runs: the frame stays as it is
  const head = page.locator('.wbapp h3'), from = (await head.boundingBox())!
  await page.mouse.move(from.x + 30, from.y + 8); await page.mouse.down(); await page.mouse.move(from.x + 90, from.y + 48, { steps: 6 }); await page.mouse.up()
  await expect.poll(async () => Math.round((await head.boundingBox())!.x - from.x)).toBe(60)
  await page.waitForTimeout(3000)
  await expect(frame.locator('output')).toHaveText(counted)
  // its maker changes it
  w.alter(id, me(1), app.id, { html: APP('two') })
  await expect(frame.getByRole('heading', { name: 'two' })).toBeVisible({ timeout: 12_000 })
  await expect(page.locator('.wbs').getByText('App, version 2')).toBeVisible()
  await page.getByRole('button', { name: 'Versions' }).click()
  const box = page.getByRole('dialog', { name: 'Versions of Tide clock' })
  await expect(box.getByText('On the whiteboard now')).toBeVisible()
  await box.getByRole('button', { name: 'Use this one' }).click()
  await expect(frame.getByRole('heading', { name: 'one' })).toBeVisible({ timeout: 12_000 })
  await page.getByRole('button', { name: 'Stop' }).click()
  await expect(page.locator('iframe:not(.probe)')).toHaveCount(0)
  await sound(page)
  expect(wrong.filter((m) => !closedIn.test(m))).toEqual([])
  w.close()
})

const KEEPS = `<!doctype html><meta charset="utf-8"><title>Marks</title><button id="b">Mark</button><output id="o">asking</output>
<script>let marks = []; const show = () => { o.textContent = marks.join(' ') || 'none' }
b.onclick = () => { marks.push('m' + (marks.length + 1)); show(); parent.postMessage({ evoflock: 'save', state: { marks } }, '*') }
addEventListener('message', (e) => { if (e.data && e.data.evoflock === 'state') { marks = (e.data.state && e.data.state.marks) || []; show() } })
parent.postMessage({ evoflock: 'load' }, '*')</script>`

test('what is made in an app is kept: it is there again after Stop, and what its maker changes shows while it runs', async ({ page }) => {
  const { w, me } = agents(), id = w.create({ title: 'Marks', team: [1] }, null).id
  const app = w.put(id, me(1), { kind: 'app', title: 'Marks', html: KEEPS, x: 0, y: 0, w: 560, h: 420 })
  const wrong = await enter(house, page, `#/whiteboards/${id}`)
  await page.getByRole('button', { name: 'Run it' }).click()
  const frame = page.frameLocator('.wbrun iframe')
  await expect(frame.locator('output')).toHaveText('none')
  await frame.getByRole('button', { name: 'Mark' }).click()
  await frame.getByRole('button', { name: 'Mark' }).click()
  await expect(frame.locator('output')).toHaveText('m1 m2')
  await expect.poll(() => w.appState(id, null, app.id).state).toBe('{"marks":["m1","m2"]}')
  await page.getByRole('button', { name: 'Stop' }).click()
  await page.getByRole('button', { name: 'Run it' }).click()
  await expect(frame.locator('output')).toHaveText('m1 m2')
  // its maker changes what is in it
  w.thingTold(id, me(1), app.id)
  w.setAppState(id, me(1), app.id, '{"marks":["m1","m2","from Alba"]}')
  await expect(frame.locator('output')).toHaveText('m1 m2 from Alba', { timeout: 12_000 })
  // stopped right after a press: that press is kept too
  await frame.getByRole('button', { name: 'Mark' }).click()
  await page.getByRole('button', { name: 'Stop' }).click()
  await expect.poll(() => w.appState(id, null, app.id).state).toBe('{"marks":["m1","m2","from Alba","m4"]}')
  expect(wrong.filter((m) => !closedIn.test(m))).toEqual([])
  w.close()
})

test('Home leads to an agent’s own whiteboard, where the canvas was, and Story does not repeat it', async ({ page }) => {
  const wrong = await enter(house, page, '#/c/1/story')
  await expect(page.getByRole('navigation', { name: 'Story', exact: true }).getByRole('link')).toHaveText(['Projects', 'Days', 'Said vs did'])
  await open(page, '#/c/1')
  await page.getByRole('link', { name: 'Open its whiteboard' }).click()
  await expect(page.getByRole('heading', { name: 'Alba’s own', level: 1 })).toBeVisible()
  await expect(page).toHaveURL(/#\/whiteboards\/\d+$/)
  expect(wrong).toEqual([])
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

test('who is on it: bring someone, say what it may do, take it off; Access has the same', async ({ page }) => {
  const wrong = await enter(house, page, '#/whiteboards')
  const id = (await send(page, 'POST', '/whiteboards', { title: 'Lisbon plan', team: [1] })).whiteboard.id as number
  await open(page, `#/whiteboards/${id}`)
  await page.getByRole('button', { name: /On this whiteboard: Alba\. Change who/ }).click()
  const box = page.getByRole('dialog', { name: 'Who is on this whiteboard' })
  await expect(box).toContainText('Lisbon plan, made by you')
  // who is on it without a level changes it, as before there were levels
  await expect(box.getByRole('button', { name: 'Alba may edit. Change it.' })).toBeVisible()
  // someone new may comment at first
  await box.getByRole('button', { name: 'Bring Pip' }).click()
  await expect(box.getByRole('button', { name: 'Pip may comment. Change it.' })).toBeVisible()
  // a level below edit is no word of Access: nothing says that whiteboards are closed to it
  await expect(box).not.toContainText('Access closes whiteboards')
  await expect(box).not.toContainText('Asks you before')
  await expect(box.getByRole('list', { name: 'On this whiteboard' })).toContainText('Brought by you')
  await expect(box.getByRole('button', { name: 'Bring Pip' })).toHaveCount(0)
  // each level says what it holds
  await box.getByRole('button', { name: 'Pip may comment. Change it.' }).click()
  const menu = box.getByRole('group', { name: 'What Pip may do' })
  await expect(menu.getByRole('button', { name: /^Comment/ })).toHaveAttribute('aria-pressed', 'true')
  await expect(menu).toContainText('Also brings others and says what they may do')
  await menu.getByRole('button', { name: /^Look/ }).click()
  await expect(box.getByRole('button', { name: 'Pip may look. Change it.' })).toBeVisible()
  await sound(page)
  await box.getByRole('button', { name: 'Done' }).click()
  await expect(page.getByRole('button', { name: /On this whiteboard: Alba, Pip/ })).toBeVisible()
  let now = (await send(page, 'GET', `/whiteboards/${id}`)).whiteboard
  expect(now.members.map((m: { name: string; level: number }) => [m.name, m.level])).toEqual([['Alba', 2], ['Pip', 0]])
  // Access keeps it: the square of Pip lists the whiteboards it is on, each with its level
  await open(page, '#/access')
  await page.getByRole('button', { name: /^Pip, Whiteboards:/ }).click()
  const side = page.getByRole('region', { name: 'Pip, Whiteboards' })
  await expect(side.getByRole('button', { name: /^It is on: \d+$/ })).toHaveAttribute('aria-pressed', 'true')
  const level = side.getByLabel('What Pip may do on Lisbon plan')
  await expect(level).toHaveValue('0')
  await level.selectOption('3')
  await expect(page.getByText('Pip may manage there.')).toBeVisible()
  now = (await send(page, 'GET', `/whiteboards/${id}`)).whiteboard
  expect(now.members.find((m: { name: string }) => m.name === 'Pip').level).toBe(3)
  expect(JSON.stringify((await send(page, 'GET', '/access/grid')).wb)).toContain(`{"creature":3,"board":${id},"level":3}`)
  // and puts it on another one from there, or takes it off
  await side.getByRole('button', { name: /^All \d+$/ }).click()
  await sound(page)
  await side.getByLabel('What Pip may do on Lisbon plan').selectOption('off')
  await expect(page.getByText('Pip is not on it any more.')).toBeVisible()
  now = (await send(page, 'GET', `/whiteboards/${id}`)).whiteboard
  expect(now.members.map((m: { name: string }) => m.name)).toEqual(['Alba'])
  expect((await send(page, 'GET', '/access/grid')).wb.filter((x: { board: number }) => x.board === id)).toEqual([])
  // when an agent brought someone, it stands under what changed, with a way back
  const { w, me } = agents()
  w.change(id, { add: [2], level: 2 }, me(1))
  await open(page, `#/whiteboards/${id}`)
  await page.getByRole('button', { name: /^\d+ changes?|Nothing new/ }).first().click()
  const changes = page.getByRole('list', { name: 'What changed since you looked' })
  await expect(changes).toContainText('Alba brought Moss, who may change it and comment')
  await changes.getByRole('button', { name: 'Take off' }).click()
  await expect(page.getByRole('button', { name: /On this whiteboard: Alba\. Change who/ })).toBeVisible()
  w.close()
  expect(wrong).toEqual([])
})

test('a room of Talk is one row; a changed level has a way back; an agent that asks to bring one can be answered "Only to look"', async ({ page }) => {
  const wrong = await enter(house, page, '#/whiteboards')
  const id = (await send(page, 'POST', '/whiteboards', { title: 'Harbour map', team: [1] })).whiteboard.id as number
  const room = (await send(page, 'POST', '/chat/rooms', { name: 'Trip', members: [2, 3] })).room.id as number
  // shared in Talk: the room is on it as one row, to look
  await open(page, `#/whiteboards/${id}`)
  await page.getByRole('button', { name: 'Share' }).click()
  const share = page.getByRole('dialog', { name: 'Share in Talk' })
  await share.getByRole('combobox', { name: /^Where/ }).click(); await page.getByRole('option', { name: 'Trip' }).click()
  await expect(share).toContainText('The room stands as one row')
  await share.getByRole('button', { name: 'Share' }).click()
  await expect(page.getByText('Shared in Trip.')).toBeVisible()
  await page.getByRole('button', { name: /On this whiteboard: Alba, Moss, Pip\. Change who/ }).click()
  const box = page.getByRole('dialog', { name: 'Who is on this whiteboard' }), list = box.getByRole('list', { name: 'On this whiteboard' })
  await expect(list.getByRole('listitem')).toHaveCount(2)
  await expect(list).toContainText('A room in Talk: Moss, Pip')
  await sound(page)
  await box.getByRole('button', { name: 'The room Trip may look. Change it.' }).click()
  await box.getByRole('group', { name: 'What The room Trip may do' }).getByRole('button', { name: /^Comment/ }).click()
  await expect(page.getByText('Everyone in Trip may comment now.')).toBeVisible()
  let now = (await send(page, 'GET', `/whiteboards/${id}`)).whiteboard
  expect(now.members.map((m: { name: string; level: number; room?: number }) => [m.name, m.level, m.room])).toEqual([['Alba', 2, undefined], ['Moss', 1, room], ['Pip', 1, room]])
  expect(now.roomOn).toEqual({ id: room, name: 'Trip', level: 1 })
  // the room off: all who came with it are off
  await box.getByRole('button', { name: 'The room Trip may comment. Change it.' }).click()
  await box.getByRole('button', { name: 'Take the room off this whiteboard' }).click()
  await expect(list.getByRole('listitem')).toHaveCount(1)
  await box.getByRole('button', { name: 'Done' }).click()
  now = (await send(page, 'GET', `/whiteboards/${id}`)).whiteboard
  expect([now.room, now.members.map((m: { name: string }) => m.name)]).toEqual([null, ['Alba']])
  expect((await send(page, 'GET', '/access/grid')).wb.filter((x: { board: number }) => x.board === id)).toEqual([])

  // an agent lowered Moss: under what changed it can be put back
  await send(page, 'PATCH', `/whiteboards/${id}`, { add: [2], level: 2 })
  const { w, me } = agents()
  await house.steward().handle({ do: 'access-wb-set', creature: 2, board: id, level: 0 })
  w.levelSet(id, me(1), 2, 0, 2)
  await open(page, `#/whiteboards/${id}`)
  await page.getByRole('button', { name: /^\d+ changes?|Nothing new/ }).first().click()
  const changes = page.getByRole('list', { name: 'What changed since you looked' })
  await expect(changes).toContainText('Alba let Moss only look')
  await changes.getByRole('button', { name: 'Back to edit' }).click()
  await expect(page.getByText('Back to edit.')).toBeVisible()
  now = (await send(page, 'GET', `/whiteboards/${id}`)).whiteboard
  expect(now.members.find((m: { name: string }) => m.name === 'Moss').level).toBe(2)
  w.close()

  // Alba must ask first, and asks to bring Pip: you bring Pip yourself, only to look
  await house.steward().handle({ do: 'access-ask', creature: 1, act: 'whiteboard:manage', thing: `whiteboard:${id}`, named: 'bring Pip onto the whiteboard "Harbour map", to edit', bring: { who: 3, board: id } })
  await open(page, '#/needs/c1')
  const asks = page.getByRole('region', { name: 'What waits here' }).getByRole('article').filter({ hasText: 'bring Pip onto the whiteboard "Harbour map"' })
  await expect(asks).toBeVisible({ timeout: 15_000 })
  await asks.getByRole('button', { name: 'Only to look' }).click()
  await expect(page.getByText('Pip is on the whiteboard now, only to look.')).toBeVisible()
  now = (await send(page, 'GET', `/whiteboards/${id}`)).whiteboard
  expect(now.members.find((m: { name: string }) => m.name === 'Pip').level).toBe(0)
  expect(wrong).toEqual([])
})

test('a copy of one opens, and is changed without the first', async ({ page }) => {
  const { w } = agents(), id = w.create({ title: 'Kitchen plan', team: [1] }, null).id; w.put(id, null, { kind: 'note', text: 'An oven' })
  const wrong = await enter(house, page, `#/whiteboards/${id}`)
  await page.getByRole('button', { name: 'More: Kitchen plan' }).click()
  await page.getByRole('button', { name: /^Make a copy/ }).click()
  await expect(page.getByRole('heading', { name: 'Copy of Kitchen plan' })).toBeVisible()
  await expect(page.getByRole('group', { name: /Note: An oven/ })).toBeVisible()
  expect(page.url()).not.toMatch(new RegExp(`/${id}$`))
  expect(wrong).toEqual([])
})

test('archive and delete: from the list and from an open one; an archived one is only looked at', async ({ page }) => {
  const { w } = agents(), id = w.create({ title: 'Old harbour', team: [1] }, null).id, other = w.create({ title: 'Second harbour', team: [1] }, null).id
  w.put(id, null, { kind: 'note', text: 'A crane' })
  const wrong = await enter(house, page, '#/whiteboards')
  await page.getByRole('button', { name: 'More: Old harbour' }).click()
  await sound(page)
  await page.getByRole('button', { name: /^Archive/ }).click()
  await expect(page.getByText('Archived. It is kept as it is.')).toBeVisible()
  await expect(page.getByRole('link', { name: /Old harbour/ })).toHaveCount(0)
  await page.getByRole('button', { name: /^Archived 1$/ }).click()
  await page.getByRole('list', { name: 'Archived whiteboards' }).getByRole('link', { name: /Old harbour/ }).click()
  // to look at: no tools, no ask box, nothing to change
  await expect(page.getByText('Archived. You can look at it; nobody changes it.')).toBeVisible()
  await expect(page.getByRole('toolbar', { name: 'Tools' })).toHaveCount(0)
  await expect(page.locator('#wbask')).toHaveCount(0)
  await page.getByRole('group', { name: /Note: A crane/ }).click()
  await expect(page.getByRole('toolbar', { name: 'For this note' })).toHaveCount(0)
  await sound(page)
  await page.getByRole('button', { name: 'Bring it back' }).click()
  await expect(page.getByRole('toolbar', { name: 'Tools' })).toBeVisible()
  // deleted from the open one, after a question
  await page.getByRole('button', { name: 'More: Old harbour' }).click()
  await page.getByRole('button', { name: /^Delete/ }).click()
  const box = page.getByRole('dialog', { name: 'Delete this whiteboard' })
  await expect(box).toContainText('Delete “Old harbour”?')
  await expect(box).toContainText('1 thing, the comments and all earlier states')
  await sound(page)
  await box.getByRole('button', { name: 'Not now' }).click()
  await page.getByRole('button', { name: 'More: Old harbour' }).click()
  await page.getByRole('button', { name: /^Delete/ }).click()
  // the answer takes longer than the page waits between two looks: it does not ask for what is gone
  await page.route(`**/api/whiteboards/${id}`, async (r) => { if (r.request().method() !== 'DELETE') return r.fallback(); const response = await r.fetch(); await new Promise((ok) => setTimeout(ok, 3000)); await r.fulfill({ response }) })
  await box.getByRole('button', { name: 'Delete for good' }).click()
  await expect(page.getByRole('heading', { name: 'Whiteboards', level: 1 })).toBeVisible()
  await expect(page.getByRole('link', { name: /Second harbour/ })).toBeVisible()
  await expect(page.getByRole('link', { name: /Old harbour/ })).toHaveCount(0)
  // an agent's own stays with it
  await expect(page.getByRole('button', { name: /^More: .*own$/ })).toHaveCount(0)
  w.drop(other); w.close()
  expect(wrong).toEqual([])
})

test('a table shows all its words; an agent without a name is told by its number', async ({ page }) => {
  const { w, me } = agents(), id = w.create({ title: 'Voices', team: [1] }, null).id, words = 'You said of the podcast that it is extremely good. Slow here: twenty seconds of work for one second. '
  const t = w.put(id, me(1), { kind: 'table', title: 'Ways to a human voice', cols: ['Way', 'Model', 'Cost', 'State'], rows: [['This computer', 'Qwen3-TTS 1.7B (Apache 2.0)', 'Free', words.repeat(2)], ['A service', '/home/creature/exam/critic-hard/case-1', 'By the letter', words]], w: 400, h: 200 })
  const wrong = await enter(house, page, '#/whiteboards')
  await page.route(`**/api/whiteboards/${id}*`, async (r) => {
    const res = await r.fetch(), b = await res.json()
    if (b.whiteboard) for (const m of b.whiteboard.members) { m.name = null; m.creature = 77 }
    await r.fulfill({ response: res, json: b })
  })
  await open(page, `#/whiteboards/${id}`)
  await expect(page.locator('#wbask')).toHaveAttribute('placeholder', 'Ask Agent 77 for something')
  await expect(page.locator('body')).not.toContainText('null')
  const table = page.locator('.wbtab')
  const real = await table.evaluate((e: HTMLElement) => ({ h: e.offsetHeight, cut: e.scrollHeight > e.clientHeight + 1 || e.scrollWidth > e.clientWidth + 1 }))
  expect(real.cut).toBe(false)
  // what the server takes it to be is near enough that what lies under it is not covered
  expect(real.h).toBeLessThan(t.h + 24); expect(real.h).toBeGreaterThan(t.h * 0.7)
  w.drop(id); w.close()
  expect(wrong).toEqual([])
})

test('a card says what lies on a whiteboard and who is on it, and invites; of many only the newest are cards', async ({ page }) => {
  const { w, me } = agents(), id = w.create({ title: 'Film plan', team: [1] }, null).id
  w.put(id, me(1), { kind: 'note', text: 'One' }); w.put(id, me(1), { kind: 'note', text: 'Two' }); w.put(id, me(1), { kind: 'table', title: 'Shots', cols: ['A'], rows: [['1']] })
  const wrong = await enter(house, page, '#/whiteboards'), card = page.getByRole('article').filter({ hasText: 'Film plan' })
  await expect(card).toContainText('2 notes, 1 table, changed')
  await expect(card).toContainText('Alba works on it')
  await card.getByRole('button', { name: 'Invite to Film plan' }).click()
  const box = page.getByRole('dialog', { name: 'Who is on this whiteboard' })
  await box.getByRole('button', { name: 'Bring Pip' }).click()
  await expect(box.getByRole('button', { name: 'Pip may comment. Change it.' })).toBeVisible()
  await box.getByRole('button', { name: 'Done' }).click()
  await expect(card).toContainText('Alba and Pip')
  const more = Array.from({ length: 13 }, (_, i) => w.create({ title: `Sketch ${i}`, team: [] }, null).id)
  const lines = page.getByRole('list', { name: 'More whiteboards' })
  await expect(lines.getByRole('link', { name: /Film plan/ })).toBeVisible({ timeout: 8000 })
  await expect(page.getByRole('list', { name: 'Whiteboards', exact: true }).getByRole('article')).toHaveCount(3)
  await sound(page)
  for (const i of [id, ...more]) w.drop(i)
  w.close()
  expect(wrong).toEqual([])
})

test('with a finger: resting on a thing chooses several, a press is one more or less, and a frame is pulled from the ground', async ({ page }) => {
  const { w } = agents(), id = w.create({ title: 'By touch', team: [1] }, null).id
  for (const [text, x, y] of [['One', 0, 0], ['Two', 220, 0], ['Three', 0, 220]] as const) w.put(id, null, { kind: 'note', text, x, y })
  const wrong = await enter(house, page, `#/whiteboards/${id}`), cdp = await page.context().newCDPSession(page)
  await page.setViewportSize({ width: 820, height: 1000 }); await page.reload()
  const note = (t: string) => page.getByRole('group', { name: `Note: ${t}, by You` }), many = (n: number) => page.getByRole('toolbar', { name: `For these ${n} things` })
  await expect(note('Three')).toBeVisible()
  const mid = async (t: string) => { const b = (await note(t).boundingBox())!; return { x: b.x + b.width / 2, y: b.y + b.height * 0.7 } }
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', at?: { x: number; y: number }) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: at ? [at] : [] })
  const press = async (t: string, rest = 0) => { await touch('touchStart', await mid(t)); if (rest) await page.waitForTimeout(rest); await touch('touchEnd') }
  // a short press chooses one, as ever
  await press('One'); await expect(page.getByRole('toolbar', { name: 'For this note' })).toBeVisible()
  await press('Two'); await expect(many(2)).toHaveCount(0)
  await press('One', 600); await expect(many(2)).toBeVisible()
  await press('Three'); await expect(many(3)).toBeVisible()
  await press('Two'); await expect(many(2)).toBeVisible()
  // they move together, and stay chosen
  const was = await mid('Three'), from = await mid('One')
  await touch('touchStart', from); await touch('touchMove', { x: from.x + 40, y: from.y + 30 }); await touch('touchMove', { x: from.x + 60, y: from.y + 60 }); await touch('touchEnd')
  await expect.poll(async () => Math.round((await mid('Three')).x - was.x)).toBe(60)
  await expect(many(2)).toBeVisible()
  // the ground: a press lets go, a rest and a pull is a frame
  const b = (await note('Two').boundingBox())!, ground = { x: b.x + b.width + 30, y: b.y - 30 }
  await touch('touchStart', ground); await touch('touchEnd'); await expect(many(2)).toHaveCount(0)
  const end = await mid('One')
  await touch('touchStart', ground); await page.waitForTimeout(600); await touch('touchMove', { x: end.x + 10, y: end.y }); await touch('touchMove', end); await touch('touchEnd')
  await expect(many(2)).toBeVisible()
  expect(wrong).toEqual([]); w.close()
})
test('long words on a note get smaller until all of them are seen; on a phone everything to do with a thing is inside the window', async ({ page }) => {
  const { w } = agents(), id = w.create({ title: 'Notes', team: [1] }, null).id
  w.put(id, null, { kind: 'note', text: 'Short', x: 0, y: 0 }); w.put(id, null, { kind: 'note', text: 'Ask the harbour about the boards, and about the long ladder they have lent us twice already', x: 260, y: 0 })
  const wrong = await enter(house, page, `#/whiteboards/${id}`), p = page.locator('.wbnote p')
  await expect(p).toHaveCount(2)
  await expect.poll(() => p.evaluateAll((l) => l.map((e) => e.scrollHeight <= e.clientHeight + 1))).toEqual([true, true])
  expect(await p.evaluateAll((l) => l.map((e) => Number.parseFloat(getComputedStyle(e).fontSize)).map((n, _i, all) => n === Math.max(...all)))).toEqual([true, false])
  await page.setViewportSize({ width: 390, height: 844 })
  await page.getByRole('group', { name: 'Note: Short, by You' }).click()
  const bar = page.getByRole('toolbar', { name: 'For this note' })
  for (const name of ['yellow', 'Edit', 'Ask an agent', 'Take it away']) await expect(bar.getByRole('button', { name })).toBeInViewport({ ratio: 1 })
  await bar.getByRole('button', { name: 'Take it away' }).click()
  await expect(p).toHaveCount(1)
  expect(wrong).toEqual([])
  w.close()
})

test('what an agent writes while the person writes is not lost, and neither is theirs', async ({ page }) => {
  await enter(house, page, '#/whiteboards')
  const { w, me } = agents()
  try {
    const id = w.create({ title: 'Both at once', team: [1, 2] }, null).id
    const note = w.put(id, me(1), { kind: 'note', text: 'A storm', x: 0, y: 0 }).id, gone = w.put(id, me(1), { kind: 'note', text: 'A whale', x: 0, y: 250 }).id
    const doc = w.put(id, me(1), { kind: 'doc', title: 'Script', text: 'Act one', x: 500, y: 0 }).id, table = w.put(id, me(1), { kind: 'table', title: 'Scenes', cols: ['Scene', 'Who'], rows: [['1 | 2', ''], ['3', '']], x: 1200, y: 0 }).id
    await open(page, `#/whiteboards/${id}`)
    const thing = (n: number) => page.locator(`[data-item="${n}"]`), now = (n: number) => w.get(id, null)!.items.find((i) => i.id === n)?.data
    const box = page.locator('.wbed')
    await thing(note).dblclick(); await expect(box).toBeFocused(); await box.fill('My storm')
    w.alter(id, me(1), note, { text: 'A storm at night' })
    await box.blur()
    await expect.poll(() => w.get(id, null)!.items.filter((i) => i.kind === 'note').map((i) => i.data.text).sort()).toEqual(['A storm at night', 'A whale', 'My storm'])
    await expect(page.getByText('Your words lie beside it.')).toBeVisible()
    await thing(gone).dblclick(); await expect(box).toBeFocused(); await box.fill('A whale, mine')
    w.remove(id, me(1), gone)
    // the page hears of it while they still write
    await page.waitForResponse((r) => r.url().includes(`/api/whiteboards/${id}?cursor`) && r.ok()); await expect(box).toHaveValue('A whale, mine')
    await box.blur()
    await expect.poll(() => now(gone)?.text).toBe('A whale, mine')
    await thing(doc).dblclick(); await page.getByRole('button', { name: 'Write in it' }).click(); await page.getByLabel('Its words').fill('Act one, by me')
    w.alter(id, me(1), doc, { text: 'Act one, longer' })
    await page.getByRole('button', { name: 'Keep', exact: true }).click()
    await expect(page.getByText(/wrote in it meanwhile/)).toBeVisible()
    expect(w.drafts(id, null, doc).map((d) => d.text)).toEqual(['Act one, by me', 'Act one, longer'])
    await thing(table).dblclick(); const rows = page.getByLabel('Its rows')
    await expect(rows).toHaveValue('Scene | Who\n1 \\| 2 | \n3 | ')
    await rows.fill('Scene | Who\n1 \\| 2 | me\n3 | ')
    w.alter(id, me(1), table, { rows: [['1 | 2', ''], ['3', 'Alba']] })
    await page.getByRole('button', { name: 'Keep', exact: true }).click()
    await expect.poll(() => now(table)?.rows).toEqual([['1 | 2', 'me'], ['3', 'Alba']])
  } finally { w.close() }
})
