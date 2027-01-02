// A day on a phone: real touch, and a keyboard that lies over the page, as on iOS and in Chrome (only what is seen gets smaller).
import { join } from 'node:path'
import { devices, expect, test, type Page } from '@playwright/test'
import { Whiteboards } from '../src/whiteboards.ts'
import { demo, DEMO_PASSWORD, type Demo } from './fixtures/demo.ts'
import { api, open } from './fixtures/team-pages.ts'

const { defaultBrowserType: _, ...phone } = devices['Pixel 7'], KEYS = 320
test.use({ ...phone, deviceScaleFactor: 1, viewport: { width: 390, height: 780 } })
let house: Demo
test.beforeAll(async () => { house = await demo() })
test.afterAll(async () => { await house.close() })

/** Signs in on a phone whose keyboard comes 120 ms after a field has the focus, and goes as late. */
async function enter(page: Page, hash: string): Promise<string[]> {
  const wrong: string[] = []
  await page.addInitScript((keys) => {
    const v = window.visualViewport!, full = Object.getOwnPropertyDescriptor(VisualViewport.prototype, 'height')!.get!
    let up = false
    Object.defineProperty(v, 'height', { get: () => full.call(v) - (up ? keys : 0) })
    const set = () => setTimeout(() => { const is = !!document.activeElement?.matches('textarea, input:not([type=checkbox], [type=radio], [type=range], [type=file])'); if (is !== up) { up = is; v.dispatchEvent(new Event('resize')) } }, 120)
    addEventListener('focusin', set); addEventListener('focusout', set)
  }, KEYS)
  await page.goto(`${house.base}/${hash}`)
  await page.getByLabel('Password').fill(DEMO_PASSWORD)
  page.on('pageerror', (e) => wrong.push(String(e)))
  await page.keyboard.press('Enter')
  await page.locator('#page h1').waitFor()
  return wrong
}
const foot = async (l: import('@playwright/test').Locator) => { const b = (await l.boundingBox())!; return b.y + b.height }

test('with the keyboard open the box and the last words are over it; Enter begins a line, and Send leaves the keyboard open', async ({ page }) => {
  const wrong = await enter(page, '#/front')
  const { room } = await api<{ room: { id: number } }>(page, '/chat/rooms', { name: 'The harbour', members: [1, 2, 3] })
  for (let i = 1; i <= 12; i++) await api(page, `/chat/rooms/${room.id}/messages`, { text: `Word ${i}` })
  await page.evaluate(() => import('/lib/chat.js' as string).then((m) => m.loadChat()))
  await open(page, `#/talk/${room.id}`)
  const box = page.locator('#page textarea').last(), tabs = page.locator('#tabs, .tabs').first(), seen = 780 - KEYS
  await box.tap()
  await expect(page.locator('html')).toHaveClass(/\bkb\b/)
  await expect.poll(() => foot(box)).toBeLessThanOrEqual(seen)
  await expect.poll(() => foot(page.getByText('Word 12', { exact: true }).last())).toBeLessThanOrEqual(seen)
  await expect(tabs).toBeHidden()
  await page.keyboard.type('One'); await page.keyboard.press('Enter'); await page.keyboard.type('Two')
  await expect(box).toHaveValue('One\nTwo')
  await page.getByRole('button', { name: 'Send', exact: true }).tap()
  await expect(box).toHaveValue('')
  await expect(box).toBeFocused()
  await expect(page.locator('html')).toHaveClass(/\bkb\b/)
  await expect(page.locator('#page p').filter({ hasText: 'Two' })).toBeVisible()
  // the keyboard goes, and everything is where it was
  await box.blur()
  await expect(page.locator('html')).not.toHaveClass(/\bkb\b/)
  await expect(tabs).toBeVisible()
  expect(wrong).toEqual([])
})
test('the way back closes a menu that was open; on its side the phone keeps room for what is read', async ({ page }) => {
  const wrong = await enter(page, '#/front')
  const { room } = await api<{ room: { id: number } }>(page, '/chat/rooms', { name: 'The pier', members: [1, 2, 3] })
  await api(page, `/chat/rooms/${room.id}/messages`, { text: 'Look at the pier' })
  await page.evaluate(() => import('/lib/chat.js' as string).then((m) => m.loadChat()))
  await open(page, `#/talk/${room.id}`)
  await page.getByText('Look at the pier').last().click({ button: 'right' })
  const menu = page.getByRole('menu')
  await expect(menu).toBeVisible()
  await page.goBack()
  await expect(menu).toHaveCount(0)
  await open(page, `#/talk/${room.id}`)
  await page.setViewportSize({ width: 780, height: 390 })
  const words = page.getByText('Look at the pier').last(), box = page.locator('#page textarea').last()
  await expect(words).toBeInViewport({ ratio: 1 })
  await expect(box).toBeInViewport({ ratio: 1 })
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  expect(wrong).toEqual([])
})
test('a whiteboard that is pushed with a finger: things keep their distances on the way and after it', async ({ page }) => {
  const w = new Whiteboards(join(house.keeperData, 'board', 'whiteboards.db'), Date.now, { ids: () => [1], name: () => 'Alba', life: () => ({ id: 1, bornAt: 0, alone: false }) })
  const id = w.create({ title: 'Pushed', team: [1] }, null).id
  w.put(id, null, { kind: 'note', text: 'One', x: 0, y: 0 }); w.put(id, null, { kind: 'note', text: 'Two', x: 0, y: 300 })
  const wrong = await enter(page, `#/whiteboards/${id}`), cdp = await page.context().newCDPSession(page)
  const at = async (t: string) => { const b = (await page.getByRole('group', { name: `Note: ${t}, by You` }).boundingBox())!; return { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: b.height } }
  await expect(page.getByRole('group', { name: 'Note: Two, by You' })).toBeVisible()
  await page.waitForTimeout(400)
  const one = await at('One'), two = await at('Two'), from = { x: one.x + one.w + 20, y: Math.round((one.y + one.h + two.y) / 2) }
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', p?: { x: number; y: number }) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: p ? [p] : [] })
  const moved = async () => { const a = await at('One'), b = await at('Two'); return [a.x - one.x, a.y - one.y, b.x - two.x, b.y - two.y] }
  await touch('touchStart', from)
  for (let i = 1; i <= 5; i++) await touch('touchMove', { x: from.x - 8 * i, y: from.y + 10 * i })
  await expect.poll(moved).toEqual([-40, 50, -40, 50])
  await touch('touchEnd')
  await page.waitForTimeout(300)
  expect(await moved()).toEqual([-40, 50, -40, 50])
  expect(wrong).toEqual([]); w.close()
})
