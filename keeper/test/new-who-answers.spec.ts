import { expect, test } from '@playwright/test'
import { demo, type Demo } from './fixtures/demo.ts'
import { api, enter } from './fixtures/team-pages.ts'

let house: Demo
test.beforeAll(async () => { house = await demo() })
test.afterAll(async () => { await house.close() })

test('in a room with several the box says who will answer, and the message says whom it was for', async ({ page }) => {
  const wrong = await enter(house, page, '#/talk')
  const room = (await api(page, '/chat')).rooms.find((r: { kind: string; members: unknown[] }) => r.kind === 'room' && r.members.length > 2)
  const [a, b] = room.members as { creature: number; name: string }[]
  await page.evaluate((id) => { location.hash = `#/talk/${id}` }, room.id)
  const line = page.locator('.tcm .who1'), box = page.locator('.body:not([inert]) #tw')
  await expect(line).toContainText('answers. Name another one')
  await box.fill(`what does ${b!.name.toLowerCase()} think?`)
  await expect(line).toHaveText(`${b!.name} answers`)
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/box.png` })
  await box.fill('hi all')
  await expect(line).toHaveText(`Everyone answers, ${room.members.length} of them`)
  await box.fill(`@${a!.name} is it done?`)
  await box.press('Enter')
  await expect(page.locator('.grw.mine').last()).toContainText(`to ${a!.name}`)
  // who answers words that name nobody is chosen where the room is changed
  await page.getByRole('button', { name: 'Who is in this room, and its name' }).first().click()
  await page.getByRole('combobox', { name: /^Who answers/ }).click()
  await page.getByRole('option', { name: b!.name }).click()
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/room.png` })
  await page.getByRole('button', { name: 'Keep it so' }).click()
  await expect(line).toContainText(b!.name)
  expect(wrong).toEqual([])
})

test('one whose program does not run is passed over, and the line says so; who is named is asked all the same', async ({ page }) => {
  const rooms = async () => (await api(page, '/chat')).rooms
  await enter(house, page, '#/talk')
  const { id, members: [a, b] } = (await rooms()).find((r: { kind: string; members: unknown[] }) => r.kind === 'room' && r.members.length > 2) as { id: number; members: { creature: number; name: string }[] }
  await page.evaluate(async (id) => { const m = await import('/lib/api.js' as string); await m.patch(`/chat/rooms/${id}`, { lead: null }) }, id)
  house.brain(a!.creature, (db) => db.prepare("INSERT INTO state (key, value) VALUES ('aliveAt', ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value").run(String(Date.now() - 3_600_000)))
  await page.evaluate((id) => { location.hash = `#/talk/${id}` }, id); await page.reload()
  const line = page.locator('.tcm .who1'), box = page.locator('.body:not([inert]) #tw')
  await expect(line).toHaveText(`${b!.name} answers, as ${a!.name} does not run. Name another one, or write @all`)
  await box.fill('Is it done?'); await box.press('Enter')
  await expect(page.locator('.grw.mine').last()).toContainText(`to ${b!.name}`)
  await box.fill(`@${a!.name} hello`)
  await expect(line).toHaveText(`${a!.name} answers once its program runs again`)
})
