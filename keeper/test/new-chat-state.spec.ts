// The line above the place where you write: what becomes of your words while no answer is there.
import { expect, test, type Page } from '@playwright/test'
import { join } from 'node:path'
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
const write = async (page: Page, text: string) => { const w = page.locator('.body:not([inert]) #tw'); await w.fill(text); await w.press('Enter'); await expect(w).toHaveValue('') }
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
  await write(page, 'Who has time?')
  await expect(line(page).locator('p')).toHaveCount(3)
  v.say(2, room, 'I do.')
  await expect(line(page).locator('p')).toHaveCount(2)
  await expect(line(page)).not.toContainText('Moss')
})
