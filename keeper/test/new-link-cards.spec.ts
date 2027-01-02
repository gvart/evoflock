import { expect, test } from '@playwright/test'
import { demo, DEMO_PASSWORD, type Demo } from './fixtures/demo.ts'
import { voices } from './fixtures/voices.ts'

let house: Demo, v: ReturnType<typeof voices>
test.beforeAll(async () => { house = await demo(); v = voices(house, () => Date.now()) })
test.afterAll(async () => { await house.close() })

const PULL = 'https://github.com/gvart/tide-clock/pull/48'
const SHOT = 'https://opengraph.githubassets.com/1/gvart/tide-clock/pull/48', PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64')
/** What the home answers for a link of a connected GitHub: the extension's own card, with what its reads picked. */
const CARD = { extension: 'github', name: 'GitHub', card: 0, connection: { id: 'c1', name: 'gvart', icon: 'github' }, old: false, at: Date.now(),
  show: [{ picture: '{shot}' }, { title: '{title}' }, { chip: '{state}' }, { text: '{from} into {into}' }, { person: '{by}' }, { checks: '{checks}' }, { number: '{files}', name: 'Files' }, { number: '{added}', name: 'Lines added' }, { number: '{removed}', name: 'Lines removed' }],
  buttons: [{ name: 'See the changes', open: `${PULL}/files` }, { name: 'Explain it to me', job: 'Read this pull request and tell me what it changes: {link}' }, { name: 'Merge', tool: 'merge', input: { number: '{number}' } }, { name: 'Open at GitHub', open: '{link}' }],
  item: { link: PULL, number: '48', shot: SHOT, title: 'fix: the clock shows <b>summer</b> time', state: 'Open', from: 'fix/summer', into: 'main', by: 'Robin', files: 3, added: 41, removed: 12,
    checks: [{ name: 'lint', state: 'passed' }, { name: 'types', state: 'passed' }, { name: 'build', state: 'passed' }, { name: 'unit tests', state: 'running' }, { name: 'e2e', state: '' }] } }

test('a link of something connected becomes its card under the message; any other link stays a link', async ({ page }) => {
  const asked: string[] = []
  await page.route('**/api/extension-card?*', (route) => { const u = new URL(route.request().url()), link = u.searchParams.get('link')!; if (u.pathname !== '/api/extension-card') return route.fulfill({ status: 404 }); asked.push(link); return route.fulfill({ json: { card: link === PULL ? CARD : null } }) })
  const pictures: string[] = []
  await page.route('**/api/extension-picture?*', (route) => { const u = new URL(route.request().url()); pictures.push(`${u.searchParams.get('extension')} ${u.searchParams.get('at')}`); return route.fulfill({ contentType: 'image/png', body: PNG }) })
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto(`${house.base}/#/talk`)
  await page.getByLabel('Password').fill(DEMO_PASSWORD)
  await page.keyboard.press('Enter')
  await page.locator('#page h1').waitFor()
  const id = await page.evaluate(async () => (await (await fetch('/api/chat/rooms', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'Cards', members: [1, 2] }) })).json()).room.id as number)
  v.send(1, id, `The fix is up: ${PULL}. The docs are at https://example.com/docs.`, [])
  await page.evaluate(() => import('/lib/chat.js' as string).then((m) => m.loadChat()))
  await page.evaluate((n) => { location.hash = `#/talk/${n}` }, id)
  const card = page.locator('.k-lcs .k-up')
  await expect(card).toHaveCount(1)
  await expect(card.locator('h3')).toHaveText('fix: the clock shows <b>summer</b> time')
  await expect(card.locator('.k-who')).toContainText('GitHub')
  await expect(card.getByRole('img', { name: '3 of 5 passed, 1 running' })).toBeVisible()
  await expect(card.getByText('unit tests, running')).toBeVisible()
  await expect(card.getByRole('link', { name: 'See the changes' })).toHaveAttribute('href', `${PULL}/files`)
  await expect(card.getByRole('link', { name: 'Open at GitHub' })).toHaveAttribute('href', PULL)
  // its picture comes through the home, asked by the extension it belongs to
  await expect(card.locator('.k-media img')).toHaveAttribute('src', `/api/extension-picture?extension=github&at=${encodeURIComponent(SHOT)}`)
  expect(pictures).toEqual([`github ${SHOT}`])
  // a button that changes something at the service asks first, does nothing on "No", and says what came of a yes
  const presses: unknown[] = []
  await page.route('**/api/extension-press', (route) => { presses.push(route.request().postDataJSON()); return route.fulfill({ json: { ok: true, says: 'Merged pull request 48 of gvart/tide-clock', link: null } }) })
  const under = page.locator('.k-lcs .k-yes')
  await card.getByRole('button', { name: 'Merge' }).click()
  await expect(under).toContainText('Merge at GitHub, in your name?')
  await under.getByRole('button', { name: 'No' }).click()
  await expect(under).toHaveCount(0); expect(presses).toEqual([])
  await card.getByRole('button', { name: 'Merge' }).click()
  await under.getByRole('button', { name: 'Yes, merge' }).click()
  await expect(under).toHaveText('Merged pull request 48 of gvart/tide-clock')
  expect(presses).toEqual([{ link: PULL, button: 2, seen: { number: '48' } }])
  // a button that gives work writes into the box and sends nothing
  await card.getByRole('button', { name: 'Explain it to me' }).click()
  await expect(page.locator('#tw')).toHaveValue(`Read this pull request and tell me what it changes: ${PULL}`)
  await expect(page.locator('#tw')).toBeFocused()
  await expect(page.locator('.tl > li[data-id]')).toHaveCount(1)
  // the words keep their links, and the card stays inside the column
  await expect(page.getByRole('link', { name: 'https://example.com/docs' })).toBeVisible()
  expect([...new Set(asked)].sort()).toEqual([PULL, 'https://example.com/docs'].sort())
  const box = (await card.boundingBox())!
  expect(box.width).toBeLessThanOrEqual(460)
  await page.locator('.k-lcs').screenshot({ path: '/tmp/link-card.png' })
  await page.screenshot({ path: '/tmp/link-card-page.png' })
  // a phone: nothing goes sideways
  await page.setViewportSize({ width: 360, height: 760 })
  await expect(card).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true)
})

test('a card on a phone and by keyboard: its buttons can be pressed, the question keeps the focus, and an answer that never came is said as not known', async ({ page }) => {
  await page.route('**/api/extension-card?*', (route) => { const link = new URL(route.request().url()).searchParams.get('link')!; return route.fulfill({ json: { card: link === PULL ? CARD : null } }) })
  await page.route('**/api/extension-picture?*', (route) => route.fulfill({ contentType: 'image/png', body: PNG }))
  let answer: { status: number; json: object } = { status: 504, json: { error: 'it took too long to answer. It may have been done, or not: look before you do it again' } }
  const presses: unknown[] = []
  await page.route('**/api/extension-press', (route) => { presses.push(route.request().postDataJSON()); return route.fulfill(answer) })
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto(`${house.base}/#/talk`)
  if (await page.getByLabel('Password').isVisible().catch(() => false)) { await page.getByLabel('Password').fill(DEMO_PASSWORD); await page.keyboard.press('Enter') }
  await page.locator('#page h1').waitFor()
  const id = await page.evaluate(async () => (await (await fetch('/api/chat/rooms', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'Cards on a phone', members: [1, 2] }) })).json()).room.id as number)
  v.send(1, id, `The fix is up: ${PULL}`, [])
  await page.evaluate(() => import('/lib/chat.js' as string).then((m) => m.loadChat()))
  await page.evaluate((n) => { location.hash = `#/talk/${n}` }, id)
  const card = page.locator('.k-lcs .k-up'), under = page.locator('.k-lcs .k-yes')
  await expect(card).toHaveCount(1)
  const fits = async (what: string) => {
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), `${what}: nothing sideways`).toBe(true)
    for (const b of await page.locator('.k-lcs').locator('button, a.btn, .k-acts a').all()) { if (!await b.isVisible()) continue; const r = (await b.boundingBox())!; expect(r.height, `${what}: ${await b.textContent()} is high enough to press`).toBeGreaterThanOrEqual(43.5); expect(r.x + r.width, `${what}: ${await b.textContent()} stays on the screen`).toBeLessThanOrEqual(390) }
  }
  await fits('the card')
  // by keyboard: Enter on the button asks, and the focus is in the question, not lost
  await card.getByRole('button', { name: 'Merge' }).focus()
  await page.keyboard.press('Enter')
  await expect(under).toContainText('Merge at GitHub, in your name?')
  await fits('the question')
  await expect.poll(() => page.evaluate(() => document.activeElement?.closest('.k-yes') ? document.activeElement.textContent : null), { message: 'the focus is in the question, on the safe answer' }).toBe('No')
  // Escape says no
  await page.keyboard.press('Escape')
  await expect(under).toHaveCount(0); expect(presses).toEqual([])
  await expect.poll(() => page.evaluate(() => document.activeElement?.textContent), { message: 'the focus is back on the button' }).toBe('Merge')
  // yes, and no answer comes: not known, said to whoever listens, and the button is there again
  await page.keyboard.press('Enter')
  await under.getByRole('button', { name: 'Yes, merge' }).press('Enter')
  await expect(under).toContainText('Not known whether it was done.')
  await expect(under).toHaveAttribute('role', 'status')
  await expect.poll(() => page.evaluate(() => document.activeElement?.classList.contains('k-yes')), { message: 'the focus is on what came of it' }).toBe(true)
  await fits('what came of it')
  if (process.env.PICS) { await under.scrollIntoViewIfNeeded(); await page.screenshot({ path: `${process.env.PICS}/card-phone-not-known.png` }) }
  answer = { status: 200, json: { ok: true, says: 'Merged pull request 48 of gvart/tide-clock', link: null } }
  await card.getByRole('button', { name: 'Merge' }).click()
  await under.getByRole('button', { name: 'Yes, merge' }).click()
  await expect(under).toHaveText('Merged pull request 48 of gvart/tide-clock')
  expect(presses.length).toBe(2)
})

test('after @ the chat box offers the things connected extensions find; taking one writes its link, and who is in the room still comes first', async ({ page }) => {
  const asked: string[] = []
  const found = (q: string) => [{ extension: 'github', name: 'GitHub', kind: 'Pull request', connection: { id: 'c1', name: 'gvart', icon: 'github' }, title: 'fix: the clock shows summer time', link: PULL }, { extension: 'github', name: 'GitHub', kind: 'Issue', connection: { id: 'c1', name: 'gvart', icon: 'github' }, title: 'The clock is an hour late', link: 'https://github.com/gvart/tide-clock/issues/12' }].filter((m) => m.title.toLowerCase().includes(q.toLowerCase()))
  await page.route('**/api/extension-mentions?*', (route) => { const q = new URL(route.request().url()).searchParams.get('q')!; asked.push(q); return route.fulfill({ json: { mentions: found(q) } }) })
  await page.route('**/api/extension-card?*', (route) => route.fulfill({ json: { card: null } }))
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto(`${house.base}/#/talk`)
  await page.getByLabel('Password').fill(DEMO_PASSWORD)
  await page.keyboard.press('Enter')
  await page.locator('#page h1').waitFor()
  const id = await page.evaluate(async () => (await (await fetch('/api/chat/rooms', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'Mentions', members: [1, 2] }) })).json()).room.id as number)
  await page.evaluate(() => import('/lib/chat.js' as string).then((m) => m.loadChat()))
  await page.evaluate((n) => { location.hash = `#/talk/${n}` }, id)
  const box = page.locator('.tcm textarea')
  await box.click()
  // one letter asks nothing; letters typed fast ask once, for the last of them
  await page.keyboard.type('Look at @c')
  await page.waitForTimeout(400); expect(asked).toEqual([])
  await page.keyboard.type('lock')
  const list = page.getByRole('group', { name: 'Things to name' })
  await expect(list.getByRole('button')).toHaveCount(2)
  // only the word after @ went to the home, nothing else of the message
  expect(asked).toEqual(['clock'])
  await expect(list.getByRole('button').first()).toContainText('Pull request'); await expect(list.getByRole('button').first()).toContainText('fix: the clock shows summer time'); await expect(list.getByRole('button').first()).toContainText('GitHub')
  if (process.env.PICS) await page.screenshot({ path: `${process.env.PICS}/mentions-things.png`, clip: { x: 240, y: 560, width: 1200, height: 340 } })
  // by the keyboard: down to the second, Enter takes it, and the link stands where "@clock" stood
  await page.keyboard.press('ArrowDown'); await page.keyboard.press('Enter')
  await expect(box).toHaveValue('Look at https://github.com/gvart/tide-clock/issues/12 ')
  await expect(list).toHaveCount(0)
  // Escape closes it without taking anything, and nothing found offers nothing
  await box.fill(''); await page.keyboard.type('My password is hunter2 and the plan is secret, see @summer')
  await expect(list.getByRole('button')).toHaveCount(1)
  await page.keyboard.press('Escape'); await expect(list).toHaveCount(0); await expect(box).toHaveValue('My password is hunter2 and the plan is secret, see @summer')
  expect(asked.at(-1)).toBe('summer'); expect(asked.join(' ')).not.toMatch(/hunter2|secret|password/)
  await box.fill(''); await page.keyboard.type('@nothing-like-it'); await page.waitForTimeout(500); await expect(list).toHaveCount(0)
  // somebody of the room with that name comes first, as before, and the home is not asked for things
  const n = asked.length
  const who = await page.evaluate(() => import('/lib/house.js' as string).then((m) => m.nameOf(m.byId(2)) as string))
  await box.fill(''); await page.keyboard.type(`@${who.slice(0, 2)}`)
  await expect(page.getByRole('group', { name: 'Who is here' })).toBeVisible()
  await page.waitForTimeout(400); expect(asked.length).toBe(n)
})
