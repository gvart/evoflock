import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { expect, test, type Page } from '@playwright/test'
import { Chat } from '../src/chat.ts'
import { peopleHere } from '../src/chat-serve.ts'
import { demo, type Demo } from './fixtures/demo.ts'
import { enter, fits, unreadable } from './fixtures/new-house.ts'
import { voices } from './fixtures/voices.ts'
import { workIn } from './fixtures/work.ts'

let house: Demo, work: ReturnType<typeof workIn>
test.beforeEach(async () => { house = await demo(); work = workIn(house) })
test.afterEach(async () => { await house.close() })

/** What an agent sends its person, with files, as its engine keeps it. */
function sends(id: number, text: string, files: { name: string; data: Buffer }[]): void {
  const root = join(house.dataOf(2), '..', '..', '..'), keeperData = join(root, 'keeper'), people = peopleHere({ keeperData, creaturesDir: join(root, 'creatures'), envDir: join(root, 'etc'), livesDir: join(root, 'lives') }, house.dataOf(1), true, Date.now)
  const c = new Chat(join(keeperData, 'board', 'chat.db'), Date.now, people), db = new DatabaseSync(join(house.dataOf(id), 'brain.db'))
  try {
    const l = files.map((f) => { const at = c.newFileId(); writeFileSync(c.fileAt(at), f.data); return c.keep(at, { creature: id, life: people.life(id)!.id }, f.name, f.data.length) })
    db.prepare("INSERT INTO messages (direction, text, at, files) VALUES ('out', ?, ?, ?)").run(text, Date.now(), JSON.stringify(l))
  } finally { db.close(); c.close() }
}
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64')
const here = (page: Page) => page.locator('.body:not([inert])')
async function talkWith(page: Page, id: string): Promise<void> {
  const room = await page.evaluate(async (who) => (await (await fetch('/api/chat')).json()).rooms.find((r: { kind: string; creature: unknown }) => r.kind === 'one' && String(r.creature) === who).id as number, id)
  await page.goto(`${house.base}/#/talk/${room}`)
  await expect(here(page).locator('#tw')).toBeVisible()
}
const open = async (page: Page, o = {}) => { const wrong = await enter(page, house.base, '#/work', o); await talkWith(page, '1'); return wrong }
const job = (page: Page, name: string) => here(page).getByRole('article', { name: `Job: ${name}` })

test('a job stands in the talk with whoever does it: how far it is, then what came of it, and it is taken there', async ({ page }) => {
  const { id } = work.jobs.give({ text: 'Count the boats in the harbour', who: 1 })
  work.job(1, 'take'); work.job(1, 'progress', { done: 2, of: 4, text: 'piers counted' })
  // one that somebody else does, and one that an agent asked for, belong to other talks
  work.jobs.give({ text: 'Sort the shells', who: 2 })
  const wrong = await open(page)
  const card = job(page, 'Count the boats in the harbour')
  await expect(card.getByText('Working')).toBeVisible()
  await expect(card.getByRole('img', { name: '2 of 4 done' })).toBeVisible()
  await expect(card).toContainText('2 of 4 piers counted')
  await expect(card.getByRole('link', { name: /^Open the job/ })).toHaveAttribute('href', `#/jobs/${id}`)
  await expect(here(page).getByText('Sort the shells')).toHaveCount(0)
  work.job(1, 'hand_in', { title: 'Fourteen boats', about: 'I counted twice.', text: 'Fourteen, and two of them are red.', files: [work.file(1, 'boats.csv')] })
  const done = job(page, 'Fourteen boats')
  await expect(done).toContainText('Fourteen, and two of them are red.', { timeout: 12_000 })
  await expect(done.locator('.k-says')).toContainText('I counted twice.')
  await expect(done.getByRole('button', { name: 'Open boats.csv' })).toBeVisible()
  // what should change is said on the card, and the same job goes on
  await done.getByRole('button', { name: 'Change something' }).click()
  await page.getByLabel('What should be different').fill('Count the red ones too.')
  await done.getByRole('button', { name: 'Do it again' }).click()
  await expect(job(page, 'Count the boats in the harbour')).toBeVisible()
  expect(work.jobs.get(id).run!.asked).toBe('Count the red ones too.')
  work.job(1, 'take'); work.job(1, 'hand_in', { title: 'Two red boats', text: 'Two.' })
  await job(page, 'Two red boats').getByRole('button', { name: 'Good, thanks' }).click({ timeout: 12_000 })
  // what is over is one line
  await expect(here(page).locator('.wsk.ok', { hasText: 'Two red boats' })).toBeVisible()
  await expect(here(page).locator('.twk')).toHaveCount(0)
  expect(work.jobs.get(id).state).toBe('good')
  expect(wrong).toEqual([])
})

test('a question of a job stands on the card of that job, once, and is answered there', async ({ page }) => {
  const { id } = work.jobs.give({ text: 'Find a quiet hotel', who: 1 })
  work.job(1, 'take'); work.job(1, 'ask', { text: 'Near the river, or near the sea?', options: ['The river', 'The sea'] })
  await open(page)
  const card = job(page, 'Find a quiet hotel')
  await expect(card.getByText('Needs you')).toBeVisible()
  await expect(here(page).locator('.tnc').filter({ hasText: 'near the sea?' })).toHaveCount(1)
  await card.getByRole('button', { name: 'The sea' }).click()
  await expect(card.getByText('Needs you')).toHaveCount(0)
  await expect.poll(() => work.jobs.get(id).run!.question).toBe(null)
})

test('a question is a card with its answers; other words open the box, and the card is a line meanwhile', async ({ page }) => {
  const v = voices(house)
  v.question(1, 'Which bell for the clock?', [{ text: 'The low one', name: 'low.png', data: PNG }, { text: 'The high one', name: 'high.png', data: PNG }])
  await open(page)
  const card = here(page).getByRole('article', { name: 'Alba, Asks' })
  await expect(card.locator('.k-gl figure')).toHaveCount(2)
  await card.getByRole('button', { name: /^In my own words/ }).click()
  await expect(here(page).getByRole('region', { name: 'What waits here' })).toBeVisible()
  await expect(here(page).locator('.tnc .wsk', { hasText: 'Which bell' })).toHaveAttribute('aria-pressed', 'true')
  await here(page).getByRole('button', { name: 'Close it' }).click()
  await here(page).locator('.tnc').getByRole('button', { name: 'The high one', exact: true }).click()
  await expect(here(page).getByRole('article', { name: 'Alba, Asks' })).toHaveCount(0)
  await expect(page.getByRole('status').filter({ hasText: 'Alba has your answer: The high one.' })).toBeVisible()
})

test('what an agent sent stands under its words as cards; a room of more keeps it in the row', async ({ page }) => {
  sends(1, 'The table and a picture of it.', [{ name: 'cuts.csv', data: Buffer.from('scene,from\n<b>opening</b>,0:00\n') }, { name: 'table.png', data: PNG }])
  await open(page)
  const doc = here(page).getByRole('article', { name: 'Alba sent cuts.csv' }), pic = here(page).getByRole('article', { name: 'Alba sent table.png' })
  await expect(doc.locator('.k-cd')).toContainText('<b>opening</b>,0:00')
  await expect(pic.getByRole('button', { name: 'Open table.png large' })).toBeVisible()
  // what can be done is about the message, so it stands once
  await expect(here(page).getByRole('button', { name: 'Say what to change' })).toHaveCount(1)
  await here(page).getByRole('button', { name: 'Say what to change' }).click()
  await expect(here(page).locator('.tgq')).toContainText('Your answer to Alba')
  await here(page).locator('.tws').getByRole('button', { name: 'Keep it' }).click()
  await expect(here(page).locator('.tws').getByRole('button', { name: 'Kept' })).toHaveAttribute('aria-pressed', 'true')
  await doc.getByRole('button', { name: 'Open cuts.csv' }).click()
  await expect(page.locator('.avw')).toContainText('<b>opening</b>')
  const id = await page.evaluate(async () => (await (await fetch('/api/chat/rooms', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'Harbour', members: [1, 2] }) })).json()).room.id as number)
  voices(house).send(1, id, 'For all of you.', [{ name: 'tides.png', data: PNG }])
  await page.evaluate(() => import('/lib/chat.js' as string).then((m) => m.loadChat()))
  await page.goto(`${house.base}/#/talk/${id}`)
  await expect(here(page).getByRole('button', { name: 'Open tides.png large' })).toBeVisible()
  await expect(here(page).locator('.tws')).toHaveCount(0)
})

for (const theme of ['dark', 'light']) test(`the cards fit every width and can be read, ${theme}`, async ({ page }) => {
  work.jobs.give({ text: 'Count the boats in the harbour, and write down for each of them who owns it', who: 1 })
  work.job(1, 'take'); work.job(1, 'hand_in', { title: 'Fourteen boats', about: 'I counted twice.', items: [{ title: 'Red', note: '2' }, { title: 'Blue', note: '12' }], text: 'Fourteen.', files: [work.file(1, 'a-rather-long-name-of-a-table-of-boats-for-the-whole-year.csv')] })
  work.jobs.give({ text: 'Paint the clock', who: 1 }); work.job(1, 'take'); work.job(1, 'progress', { done: 1, of: 3, text: 'hands painted' })
  sends(1, '', [{ name: 'cuts.csv', data: Buffer.from('scene,from\nopening,0:00\n') }])
  voices(house).question(1, 'Which bell for the clock?', [{ text: 'The low one' }, { text: 'The high one' }])
  await open(page, { theme })
  await expect(here(page).locator('.twk')).toHaveCount(4)
  await fits(page)
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 844 })
    await expect(here(page).locator('.twk').first()).toBeVisible()
    expect(await unreadable(page), `${width}`).toEqual([])
  }
})
