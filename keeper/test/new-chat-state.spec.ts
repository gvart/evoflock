// The line above the place where you write: what becomes of your words while no answer is there.
import { expect, test, type Page } from '@playwright/test'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { EventLog } from '../src/log.ts'
import { demo, DEMO_PASSWORD, type Demo } from './fixtures/demo.ts'
import { voices } from './fixtures/voices.ts'

let house: Demo, v: ReturnType<typeof voices>
test.beforeAll(async () => { house = await demo(); v = voices(house, () => Date.now()) })
test.afterAll(async () => { await house.close() })

const state = (id: number, key: string, value: string) => house.brain(id, (db) => db.prepare('INSERT OR REPLACE INTO state (key, value) VALUES (?, ?)').run(key, value))
const rests = (id: number) => house.brain(id, (db) => { db.prepare('UPDATE wakes SET ended_at = ? WHERE ended_at IS NULL').run(Date.now()); db.prepare("DELETE FROM messages WHERE direction = 'in'").run() })
async function enter(page: Page, hash: string) {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto(`${house.base}/${hash}`)
  await page.getByLabel('Password').fill(DEMO_PASSWORD)
  await page.keyboard.press('Enter')
  await page.locator('#page h1').waitFor()
}
const alone = (page: Page, id: number) => page.evaluate(async (c) => { const m = await import('/lib/chat.js' as string); await m.loadChat(); const r = m.roomWith(c).id; location.hash = `#/talk/${r}`; return r as number }, id)
const write = async (page: Page, text: string) => { const w = page.locator('.body:not([inert]) #tw'); await w.fill(text); const sent = page.waitForResponse((r) => r.request().method() === 'POST' && /\/messages$/.test(r.url())); await w.press('Enter'); await sent; await expect(w).toHaveValue('') }
const line = (page: Page) => page.locator('.body:not([inert]) .cst')
const again = (page: Page) => page.evaluate(() => import('/lib/house.js' as string).then((m) => m.refresh()))

test('one that is busy says with what, and that it gets your words at its next step', async ({ page }) => {
  await enter(page, '#/talk')
  await alone(page, 1)
  await expect(line(page)).toHaveText('')
  await write(page, 'Which tide table is better?')
  await expect(line(page)).toContainText('Alba is at work and gets it at its next step.')
  const log = new EventLog(join(house.keeperData, 'events.db'))
  log.append({ at: Date.now() - 5 * 60_000, wakeId: 4, source: 'creature', type: 'model-tool_call', payload: { type: 'tool_call', name: 'Bash', input: {} } }); log.close()
  await again(page)
  await expect(line(page)).toContainText(/Alba runs a command since .+ and gets it at its next step\./)
  house.brain(1, (db) => db.prepare("INSERT INTO messages (direction, text, at, read_at) VALUES ('in', 'Which tide table is better?', ?, ?)").run(Date.now(), Date.now()))
  await expect(line(page)).toContainText('Alba has read it and is still awake.')
  house.brain(1, (db) => db.prepare("INSERT INTO messages (direction, text, at, source_wake) VALUES ('out', 'The second one.', ?, 4)").run(Date.now()))
  await expect(line(page)).toHaveText('')
})

test('one whose program stopped in the middle of its work is not awake, and gets nothing at its next step', async ({ page }) => {
  state(3, 'aliveAt', String(Date.now() - 40 * 60_000))
  house.brain(3, (db) => db.prepare('UPDATE wakes SET ended_at = NULL WHERE id = (SELECT max(id) FROM wakes)').run())
  await enter(page, '#/talk')
  await alone(page, 3)
  await write(page, 'Are you there?')
  await expect(line(page)).toContainText('Pip can’t read it: its program does not run.')
  await expect(page.locator('.twh .thw')).toHaveText('does not run')
  state(3, 'aliveAt', String(Date.now())); await again(page)
  await expect(line(page)).toContainText('gets it at its next step')
})

test('one that sleeps wakes up for it, and what holds it back is said', async ({ page }) => {
  rests(2); state(2, 'aliveAt', String(Date.now())); state(2, 'answersAlways', '1')
  await enter(page, '#/talk')
  await alone(page, 2)
  await write(page, 'Are the notes ready?')
  await expect(line(page)).toContainText('Moss wakes up for it.')
  for (const [why, words] of [['usage', 'Moss has used up its plan. It reads this'], ['busy', 'Moss gets no answer from its model. It tries again'], ['money', 'Moss has used up its money for today.']] as const) {
    state(2, 'holds', JSON.stringify({ why, until: Date.now() + 40 * 60_000 })); await again(page)
    await expect(line(page)).toContainText(words)
  }
  state(2, 'holds', '{"why":"signin","until":null}'); await again(page)
  await expect(line(page)).toContainText('Moss is not signed in to its model, so it can’t answer.')
  await expect(line(page).getByRole('link', { name: 'Models' })).toHaveAttribute('href', '#/models')
  // the small chat says the same
  await page.evaluate(() => { location.hash = '#/work' })
  await expect(page.locator('.ldg')).toBeVisible()
  await page.evaluate(() => import('/edge.js' as string).then((m) => m.talkTo({ creature: 2 })))
  await expect(page.locator('.ldc .cst')).toContainText('Moss is not signed in to its model')
  if (process.env.LOOK) { await page.waitForTimeout(900); await page.screenshot({ path: '/tmp/edge.png' }) }
  state(2, 'holds', '')
})

test('in a room it is said of each who has not read it', async ({ page }) => {
  await enter(page, '#/talk')
  const room = await page.evaluate(async () => {
    const r = await fetch('/api/chat/rooms', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'Three', members: [1, 2, 3] }) }).then((x) => x.json())
    await import('/lib/chat.js' as string).then((m) => m.loadChat()); location.hash = `#/talk/${r.room.id}`
    return r.room.id as number
  })
  for (const id of [1, 2, 3]) v.asks(id)
  await expect(page.getByRole('heading', { level: 1, name: 'Three' })).toBeVisible()
  // one answers, and only of that one it is said
  await write(page, 'Is it done?')
  await expect(line(page).locator('p')).toHaveCount(1)
  await write(page, '@all Who has time?')
  await expect(line(page).locator('p')).toHaveCount(3)
  v.say(2, room, 'I do.')
  await expect(line(page).locator('p')).toHaveCount(2)
  await expect(line(page)).not.toContainText('Moss')
})

test('words its computer is too busy to take are kept, and a short message does not cover the place where you write', async ({ page }) => {
  await enter(page, '#/talk')
  const room = await alone(page, 3)
  await write(page, 'Do you hear me?')
  const db = new DatabaseSync(join(house.keeperData, 'board', 'chat.db'))
  const { id } = db.prepare('SELECT max(id) AS id FROM words WHERE room_id = ?').get(room) as { id: number }
  db.prepare('UPDATE words SET at = at - 60000 WHERE id = ?').run(id); db.prepare('INSERT INTO posts (word_id) VALUES (?)').run(id)
  await expect(line(page)).toContainText('Pip has a very busy computer. Your message is kept, and gets there by itself.')
  db.prepare("UPDATE posts SET lost = 'over' WHERE word_id = ?").run(id); db.close()
  await expect(line(page)).toContainText('Pip did not get this. Please write it again.')
  await page.evaluate(() => import('/lib/ui.js' as string).then((m) => m.say('That did not work.', { bad: true })))
  // it comes in with a small hop
  await expect.poll(async () => { const said = (await page.getByRole('alert').filter({ hasText: 'That did not work.' }).boundingBox())!, box = (await page.locator('.body:not([inert]) .tcm').boundingBox())!; return said.y + said.height <= box.y }).toBe(true)
})

test('words that were written and not sent are seen in the menu and the lists, until they are sent or taken out', async ({ page }) => {
  await enter(page, '#/talk')
  const room = await alone(page, 1), box = page.locator('.body:not([inert]) #tw'), menu = page.getByRole('navigation', { name: 'Main' }), alba = menu.getByRole('link', { name: /^Alba/ })
  await box.fill('Ask about   the ladder')
  // not while one is there
  await expect(alba).not.toContainText('Not sent yet')
  await page.evaluate(() => { location.hash = '#/talks' })
  await expect(alba).toContainText('Not sent yet: Ask about the ladder')
  // after a reload too, and in the list of a phone
  await page.waitForTimeout(500); await page.reload()
  await expect(alba).toContainText('Not sent yet: Ask about the ladder')
  await page.setViewportSize({ width: 390, height: 844 }); await page.evaluate(() => { location.hash = '#/talk' })
  await expect(page.getByRole('list', { name: 'Your chats' }).getByRole('link', { name: /^Alba/ })).toContainText('Not sent yet: Ask about the ladder')
  await page.setViewportSize({ width: 1440, height: 900 }); await page.evaluate((r) => { location.hash = `#/talk/${r}` }, room)
  await box.fill(''); await page.evaluate(() => { location.hash = '#/talks' })
  await expect(page.locator('.body:not([inert])').getByRole('heading', { name: 'Talks', level: 1 })).toBeVisible()
  await expect(alba).not.toContainText('Not sent yet')
})

test('a chat can be new again from a message on, and is read when it is opened the next time', async ({ page }) => {
  v.open('Ladders', [1, 2]); await enter(page, '#/talks')
  const r = await page.evaluate(async () => { const m = await import('/lib/chat.js' as string); await m.loadChat(); return m.chat.rooms.find((x: { name: string }) => x.name === 'Ladders').id as number })
  for (const text of ['The first ladder.', 'The second ladder.', 'The third ladder.']) v.say(1, r, text)
  await page.evaluate((id) => { location.hash = `#/talk/${id}` }, r)
  const menu = page.getByRole('navigation', { name: 'Main' }), entry = menu.getByRole('link', { name: /^Ladders/ }), here = page.locator('.body:not([inert])')
  await expect(here.getByText('The third ladder.')).toBeVisible()
  await expect.poll(async () => (await page.request.get(`${house.base}/api/chat`).then((x) => x.json())).rooms.find((x: { id: number }) => x.id === r).unread, { timeout: 10_000 }).toBe(0)
  await page.evaluate(() => { location.hash = '#/talks' }); await expect(entry).not.toContainText('3')
  await page.evaluate((id) => { location.hash = `#/talk/${id}` }, r)
  await expect(here.getByText('New', { exact: true })).toHaveCount(0)
  await here.getByText('The second ladder.').click({ button: 'right' })
  await page.getByRole('menuitem', { name: /New from here/ }).click()
  await expect(here.getByText('New', { exact: true })).toBeVisible()
  await expect(entry).toContainText('2')
  // not read by being looked at just now, and after a reload it opens at that line
  await page.waitForTimeout(3500); await expect(entry).toContainText('2')
  await page.evaluate(() => { location.hash = '#/talks' }); await page.reload()
  await expect(entry).toContainText('2')
  await entry.click()
  await expect(here.getByText('New', { exact: true })).toBeVisible()
  await expect(entry).not.toContainText('2')
})

test('in a group chat it says whom the one who answers asked, who still has to answer, and nothing once it has spoken', async ({ page }) => {
  await enter(page, '#/talk')
  v.open('Kitchen', [1, 2, 3])
  await again(page)
  const room = await page.evaluate(async () => { const m = await import('/lib/chat.js' as string); await m.loadChat(); const r = m.chat.rooms.find((x: { name: string }) => x.name === 'Kitchen').id; location.hash = `#/talk/${r}`; return r as number })
  await write(page, 'Moss, why is it red?')
  v.sendsFor(2, room, 'Do you two know?', [1, 3])
  await expect(line(page)).toContainText(/Moss asked Alba and Pip at \S+( [AP]M)? and waits for their answers\./, { timeout: 12_000 })
  v.say(1, room, 'No.')
  await expect(line(page)).toContainText('and waits for Pip.')
  await page.waitForTimeout(20)
  v.say(3, room, 'A lost key.')
  await expect(line(page)).toContainText('Moss has the answers of Alba and Pip and')
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/asked.png` })
  await page.waitForTimeout(20)
  v.say(2, room, 'A lost key, says Pip.')
  await expect(line(page)).not.toContainText('Moss')
})
