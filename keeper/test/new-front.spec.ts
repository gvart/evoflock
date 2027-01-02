import { expect, test, type Page } from '@playwright/test'
import { demo, DEMO_PASSWORD, type Demo } from './fixtures/demo.ts'
import { workIn } from './fixtures/work.ts'

let house: Demo
test.beforeAll(async () => { house = await demo() })
test.afterAll(async () => { await house.close() })

async function enter(page: Page, hash = '#/', width = 1440): Promise<string[]> {
  const wrong: string[] = []
  await page.setViewportSize({ width, height: 900 })
  await page.goto(`${house.base}/${hash}`)
  await page.getByLabel('Password').waitFor()
  page.on('pageerror', (e) => wrong.push(String(e)))
  page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) wrong.push(m.text()) })
  await page.getByLabel('Password').fill(DEMO_PASSWORD)
  await page.keyboard.press('Enter')
  await page.locator('#page h1').waitFor()
  return wrong
}
const sideways = (page: Page) => page.evaluate(() => [document.documentElement, document.querySelector('#page > .body')!].some((e) => e.scrollWidth > e.clientWidth))

test('the app opens on Home, with a tile for whoever lives here that opens its page', async ({ page }) => {
  const wrong = await enter(page)
  await expect(page).toHaveURL(/#\/front$/)
  await expect(page.locator('#page h1')).toHaveText('Home')
  await expect(page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Home' })).toHaveAttribute('aria-current', 'page')
  const tiles = page.getByRole('list', { name: 'Your home now' }).getByRole('link')
  expect(await tiles.count()).toBeGreaterThan(0)
  expect(await sideways(page)).toBe(false)
  await tiles.first().click()
  await expect(page).not.toHaveURL(/#\/front$/)
  expect(wrong).toEqual([])
})

test('on a phone one who rests is a line, and the Lab’s flask is out of the way further down', async ({ page }) => {
  await enter(page, '#/front', 390)
  const calm = page.locator('.fr-t.calm').first()
  await expect(calm).toBeVisible()
  expect((await calm.boundingBox())!.height).toBeLessThan(70)
  await expect(page.locator('#flask')).toBeVisible()
  await page.locator('#page > :last-child').evaluate((e) => { e.style.paddingBottom = '900px'; e.scrollTo(0, 400) })
  await expect(page.locator('#flask')).toBeHidden()
  await page.locator('#page > :last-child').evaluate((e) => e.scrollTo(0, 0))
  await expect(page.locator('#flask')).toBeVisible()
})

test('on a phone nothing to press lies under the Lab’s flask', async ({ page }) => {
  await enter(page, '#/front', 390)
  const under = () => page.evaluate(() => {
    const f = document.querySelector('#flask')!, a = f.getBoundingClientRect()
    return [...document.querySelectorAll('button, input, a.btn, a.rnd')].filter((e) => { const b = e.getBoundingClientRect(); return !f.contains(e) && e.checkVisibility() && b.width > 0 && b.right > a.left && b.left < a.right && b.bottom > a.top && b.top < a.bottom }).map((e) => e.getAttribute('aria-label') ?? e.textContent)
  })
  for (const hash of ['#/agents', '#/talk', '#/work', '#/projects', '#/whiteboards']) {
    await page.goto(`${house.base}/${hash}`); await page.reload()
    await expect(page.locator('#page h1').first()).toBeVisible(); await expect(page.locator('#flask a')).toBeVisible()
    await expect.poll(under, { message: hash }).toEqual([])
  }
  await page.goto(`${house.base}/#/agents`)
  await page.getByRole('link', { name: 'New agent' }).click()
  await expect(page).not.toHaveURL(/#\/agents$/)
})

test('Home fits a phone, one tile under the other', async ({ page }) => {
  const wrong = await enter(page, '#/front', 390)
  await expect(page.locator('#page h1')).toHaveText('Home')
  expect(await sideways(page)).toBe(false)
  const small = await page.evaluate(() => [...document.querySelectorAll('#pg a, #pg button')].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && !e.classList.contains('skip') && (r.height < 43.5 || r.width < 43.5) }).map((e) => e.textContent))
  expect(small).toEqual([])
  expect(wrong).toEqual([])
})

test('with a team, Home says who got better against the score before, and what practice is planned', async ({ page }) => {
  const DAY = 86_400_000, at = Date.now(), mark = (right: number, days: number) => ({ right, of: 10, at: at - days * DAY })
  await page.route('**/api/trials', (r) => r.fulfill({ json: { ok: true, runs: [{ id: 'dddddddddddd', kind: 'train', state: 'planned', when: at + 2 * DAY, test: 'Admits a gap', title: 'Moss: Admits a gap', creature: 2 }] } }))
  await page.route('**/api/trials/progress', (r) => r.fulfill({ json: { ok: true, progress: [{ creature: 1, tests: [{ test: 'source-1', name: 'Names its source', now: mark(8, 0), before: mark(5, 8), change: { by: 30, give: 20, word: 'better' } }] }] } }))
  const wrong = await enter(page)
  const better = page.getByRole('link', { name: 'Alba got better at Names its source' })
  await expect(better).toContainText('8 of 10')
  await expect(better).toContainText(/3 more than on /)
  await expect(page.getByRole('link', { name: /^Moss practises Admits a gap/ })).toHaveAttribute('href', /#\/train\/dddddddddddd$/)
  expect(wrong).toEqual([])
})

test('Home counts what waits as the menu does, says what is asked, and keeps long names in their tiles', async ({ page }) => {
  const work = workIn(house), name = 'A rather long name for a book about birds of the balcony', P = work.projects
  const id = P.create({ name, about: 'Birds', team: [2, 3], lead: 2, most: 10 }).id, its = (who: number) => ({ project: (P.seenBy({ creature: who, life: 1 })!.projects as { name: string; project: number }[]).find((p) => p.name === name)!.project })
  work.step(2, 'plan', { ...its(2), gives: 'A book', steps: [{ title: 'Draw', who: 'Moss', after: [] }, { title: 'Print', who: 'Pip', after: [1] }] })
  P.start(id)
  work.step(2, 'take', { ...its(2), step: 1 }); work.step(2, 'ask', { ...its(2), step: 1, text: 'Pencil or colour?', options: ['Pencil', 'Colour'] })
  work.alone(1, { name: 'Website for the garden club', about: 'A website', gives: 'A website', steps: [{ title: 'Draw the pages' }, { title: 'Put them online' }] })
  const wrong = await enter(page), list = page.getByRole('list', { name: 'Your home now' })
  const moss = list.getByRole('link', { name: 'Moss, needs you' })
  await expect(moss).toContainText('Pencil or colour?')
  const n = Number(/(\d+) things? waits? for you/.exec(await page.locator('#page').innerText())![1])
  await expect(page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: /^Everything/ })).toHaveText(`Everything, ${n} waiting`)
  // a project's tile answers first how much of it waits, then what it is at, and counts tickets
  const birds = list.getByRole('link', { name: `Project ${name}` })
  await expect(birds).toContainText('1 waits for you')
  await expect(birds).toContainText('Draw')
  await expect(birds.getByRole('img', { name: '0 of 2 tickets done' })).toBeVisible()
  // one that an agent does alone has its tile too
  await expect(list.getByRole('link', { name: 'Project Website for the garden club' })).toBeVisible()
  const wide = await list.locator('.k-who').evaluateAll((l) => l.filter((e) => e.scrollWidth > e.clientWidth + 1).map((e) => e.textContent))
  expect(wide).toEqual([])
  // pressing it opens the question, to be answered
  await moss.click()
  await expect(page).toHaveURL(/#\/talk\/\d+\/./)
  expect(wrong).toEqual([])
})

test('on a phone the way back to Home is in the tabs', async ({ page }) => {
  const wrong = await enter(page, '#/work', 320), nav = page.getByRole('navigation', { name: 'Main' })
  await nav.getByRole('link', { name: 'Home' }).click()
  await expect(page).toHaveURL(/#\/front$/)
  await expect(nav.getByRole('link', { name: 'Home' })).toHaveAttribute('aria-current', 'page')
  expect(await sideways(page)).toBe(false)
  expect(wrong).toEqual([])
})

test('a home with many agents opens on Home too', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('size', 'lab'))
  await enter(page)
  await expect(page).toHaveURL(/#\/front$/)
  await expect(page.getByRole('heading', { level: 1, name: 'Home' })).toBeVisible()
})

test('agents that all stopped are one tile, and one that stopped alone has its own', async ({ page }) => {
  let all = true
  await page.route('**/api/needs', async (r) => {
    const a = await r.fetch(), v = await a.json(), at = Date.now() - 60_000
    const row = (id: number, name: string, reasons: object[]) => ({ id, name, host: null, level: 'danger', at, reasons }), off = (id: number, name: string) => row(id, name, [{ kind: 'failed', what: 'stopped', level: 'danger', at, text: 'Its program does not run.', name, id }])
    v.creatures = [off(1, 'Alba'), off(2, 'Moss'), ...(all ? [off(3, 'Pip')] : [])]
    await r.fulfill({ response: a, json: v })
  })
  await enter(page, '#/front')
  const tiles = page.getByRole('list', { name: 'Your home now' }).getByRole('link'), one = tiles.filter({ hasText: '3 agents have stopped' })
  await expect(one).toHaveCount(1)
  await expect(one).toContainText('Start them again on the page Everything')
  await expect(tiles.filter({ hasText: 'thing waits for you' })).toContainText('1 thing waits for you')
  await expect(tiles.filter({ hasText: 'Can’t work' })).toHaveCount(0)
  await one.click()
  await expect(page).toHaveURL(/#\/work$/)
  all = false
  await page.goto(`${house.base}/#/front`); await page.reload()
  await expect(tiles.filter({ hasText: 'Can’t work' })).toHaveCount(2)
  await expect(one).toHaveCount(0)
  await page.unrouteAll({ behavior: 'ignoreErrors' })
})

test('with a screen reader: a tile says what stands on it, and the tab’s title follows the chat one is in', async ({ page }) => {
  await enter(page)
  const tile = page.getByRole('list', { name: 'Your home now' }).getByRole('link').first()
  // the name says whose tile it is; its answer and the line under it are heard after it
  const said = await tile.evaluate((a) => document.getElementById(a.getAttribute('aria-describedby') ?? '')?.textContent ?? '')
  expect(said.trim().length).toBeGreaterThan(0)
  expect(said).not.toBe(await tile.getAttribute('aria-label'))
  // two chats, one after the other: the title names each, not only "Talk"
  const names = await page.evaluate(async () => (await (await fetch('/api/chat')).json()).rooms?.map((r: { id: number }) => r.id) ?? [])
  const titles: string[] = []
  for (const id of names.slice(0, 2)) { await page.goto(`${house.base}/#/talk/${id}`); await expect(page).toHaveTitle(/, Talk · Evoflock$/); titles.push(await page.title()) }
  expect(titles.length).toBe(2)
  expect(titles[0]).not.toBe(titles[1])
})

test('whoever wrote while you were away says so on Home, before those who only rest, and its tile opens the talk', async ({ page }) => {
  // the newest of a home asks something, so one before it writes
  const all = house; house = await demo({ size: 5 })
  try {
  const work = workIn(house)
  for (const t of ['The boat is in.', 'The sails are dry.', 'I painted the mast.']) work.says(4, t)
  const wrong = await enter(page), tile = page.getByRole('list', { name: 'Your home now' }).getByRole('link', { name: /^Rook, \d+ new messages$/ })
  await expect(tile).toContainText('I painted the mast.')
  await expect(tile).toContainText('New')
  await tile.click()
  await expect(page).toHaveURL(/#\/talk\/\d+$/)
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Home' }).click()
  await expect(page.getByRole('list', { name: 'Your home now' }).getByRole('link', { name: /^Rook, \d+ new messages$/ })).toHaveCount(0)
  expect(wrong).toEqual([])
  } finally { await house.close(); house = all }
})

test('a room in which something was written has a tile, until it was read', async ({ page }) => {
  const wrong = await enter(page), api = (path: string, data: object) => page.request.post(`${house.base}/api${path}`, { data, headers: { origin: house.base } })
  const room = (await (await api('/chat/rooms', { name: 'Harbour talk', members: [1, 2] })).json()).room.id
  const { Chat } = await import('../src/chat.ts'), { join } = await import('node:path')
  const c = new Chat(join(house.keeperData, 'board', 'chat.db'), Date.now, { ids: () => [1, 2, 3], name: (i) => ['Alba', 'Moss', 'Pip'][i - 1] ?? null, life: () => ({ id: 1, bornAt: 0, alone: false }) })
  c.sayIn({ creature: 1, life: 1 }, room, 'The quay is dry.', []); c.sayIn({ creature: 2, life: 1 }, room, 'The **crane** is up.', []); c.close()
  const tiles = page.getByRole('list', { name: 'Your home now' }), tile = tiles.getByRole('link', { name: 'Room Harbour talk, 2 new messages' })
  await page.reload()
  await expect(tile).toContainText('Moss wrote last')
  await expect(tile).toContainText('The crane is up.')
  expect(await sideways(page)).toBe(false)
  await tile.click()
  await expect(page).toHaveURL(new RegExp(`#/talk/${room}$`))
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Home' }).click()
  await expect(tiles).toHaveCount(1)
  await expect(tiles.getByRole('link', { name: /^Room Harbour talk/ })).toHaveCount(0)
  expect(wrong).toEqual([])
})
