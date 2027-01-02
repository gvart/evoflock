import { expect, test, type Page } from '@playwright/test'
import { demo, type Demo } from './fixtures/demo.ts'
import { enter } from './fixtures/new-house.ts'

let house: Demo
test.beforeAll(async () => { house = await demo({ size: 4 }) })
test.afterAll(async () => { await house.close() })

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')
/** Sent by the person into the room, as one message. */
async function send(page: Page, files: [string, Buffer][]): Promise<number> {
  const { rooms } = await (await page.request.get(`${house.base}/api/chat`)).json() as { rooms: { id: number; name: string | null }[] }, room = rooms.find((r) => r.name === 'Tide clock')!.id, ids: string[] = []
  for (const [name, data] of files) ids.push((await (await page.request.post(`${house.base}/api/chat/files?name=${name}`, { data, headers: { 'content-type': 'application/octet-stream', origin: house.base } })).json()).file.id)
  expect((await page.request.post(`${house.base}/api/chat/rooms/${room}/messages`, { data: { text: 'Here they are.', files: ids }, headers: { origin: house.base } })).ok()).toBe(true)
  return room
}
const line = (page: Page, name: string) => page.getByRole('listitem').filter({ has: page.getByRole('button', { name }) })

test('files: none yet, then all of them, found by kind and by name; one that is erased keeps its place in the talk', async ({ page }) => {
  const wrong = await enter(page, house.base, '#/work', { size: 'lab' })
  await page.getByRole('navigation').getByRole('link', { name: 'Files' }).click()
  await expect(page.getByRole('heading', { name: 'No files yet' })).toBeVisible()
  const room = await send(page, [['perch.png', PNG], ['plan.md', Buffer.from('# Plan')], ['footage.zip', Buffer.alloc(5000, 1)]])
  await page.reload()
  await expect(page.getByText('in 3 files')).toBeVisible()
  await expect(line(page, 'perch.png')).toContainText('Tide clock')
  await page.getByRole('button', { name: 'Pictures', exact: true }).click()
  await expect(line(page, 'plan.md')).toBeHidden()
  await line(page, 'perch.png').getByRole('button').click()
  await expect(page.getByRole('dialog', { name: 'Pictures' })).toBeVisible()
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'All', exact: true }).click()
  await page.getByRole('searchbox', { name: 'Find a file by its name' }).fill('nothing')
  await expect(page.getByText('No file is called “nothing”.')).toBeVisible()
  await page.getByRole('searchbox', { name: 'Find a file by its name' }).fill('foot')
  await expect(line(page, 'perch.png')).toBeHidden()
  await page.getByRole('button', { name: 'Choose', exact: true }).click()
  await page.getByRole('checkbox', { name: 'Choose footage.zip' }).check()
  await expect(page.getByRole('group', { name: 'What was chosen' })).toContainText('1 chosen 5 kB')
  await page.getByRole('button', { name: 'Erase', exact: true }).click()
  await page.getByRole('button', { name: 'Keep it' }).click()
  await expect(line(page, 'footage.zip')).toBeVisible()
  await page.getByRole('button', { name: 'Erase', exact: true }).click()
  await page.getByRole('button', { name: 'Erase it' }).click()
  await expect(line(page, 'footage.zip')).toBeHidden()
  await page.goto(`${house.base}/#/talk/${room}`)
  await expect(page.getByText(/You erased it on .*, 5 kB/)).toBeVisible()
  await expect(page.getByRole('link', { name: 'Save footage.zip' })).toBeHidden()
  await expect(page.getByRole('button', { name: 'Open perch.png large' })).toBeVisible()
  expect(wrong).toEqual([])
})

test('an agent with little room left: more for it, or its largest to choose from', async ({ page }) => {
  await enter(page, house.base, '#/work', { size: 'lab' })
  await send(page, [['one.txt', Buffer.from('one')]])
  let most = 5_368_709_120
  const asked: string[] = []
  await page.route('**/api/chat/files?*', async (r) => {
    asked.push(new URL(r.request().url()).search)
    const a = await r.fetch(), d = await a.json()
    await r.fulfill({ response: a, json: { ...d, room: { ...d.room, of: [{ creature: 2, files: 9, at: 1, size: 5_000_000_000, most }, ...d.room.of] } } })
  })
  await page.goto(`${house.base}/#/sent`)
  const card = page.getByRole('region', { name: 'Room of Moss' })
  await expect(card).toContainText('Room for 369 MB more, then it can’t send any')
  await card.getByRole('button', { name: 'See its largest' }).click()
  await expect.poll(() => asked.some((q) => q.includes('order=largest') && q.includes('from=2'))).toBe(true)
  await page.route('**/api/chat/files/room', async (r) => { const a = await r.fetch(); most *= 1.5; await r.fulfill({ response: a }) })
  await card.getByRole('button', { name: 'Give it 2.7 GB more' }).click()
  await expect(page.getByText('Moss has more room now.')).toBeVisible()
  await expect(card).toBeHidden()
})

test('on a phone nothing is wider than the screen', async ({ page }) => {
  await enter(page, house.base, '#/work', { size: 'lab', width: 390, height: 844 })
  await send(page, [[`${'a-very-long-name-'.repeat(6)}.txt`, Buffer.from('one')]])
  await page.goto(`${house.base}/#/sent`)
  await page.getByRole('button', { name: 'Choose', exact: true }).click()
  await expect(page.getByRole('checkbox').first()).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)
})
