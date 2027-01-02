import { expect, test, type Page } from '@playwright/test'
import { demo, type Demo } from './fixtures/demo.ts'
import { workIn } from './fixtures/work.ts'
import { change, enter, NEEDS, unreadable } from './fixtures/new-house.ts'

let house: Demo
test.beforeAll(async () => { house = await demo({ size: 12 }) })
test.afterAll(async () => { await house.close() })
const box = (page: Page) => page.getByRole('dialog', { name: 'Search everywhere' })
const field = (page: Page) => page.getByRole('combobox', { name: 'Search everywhere' })
const row = (page: Page, name: RegExp | string) => box(page).getByRole('option', { name })

test('Ctrl K opens it on any page, the arrows choose, Enter opens, and Esc gives the focus back', async ({ page }) => {
  const wrong = await enter(page, house.base, '#/work', { size: 'lab' })
  const from = page.getByRole('button', { name: 'Search everywhere' })
  await from.focus()
  await page.keyboard.press('Control+k')
  await expect(field(page)).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(box(page)).toBeHidden()
  await expect(from).toBeFocused()
  await from.click()
  await field(page).fill('garden')
  await expect(row(page, /^Moss/)).toContainText('Works on “Sort the garden notes”')
  await expect(row(page, /^Moss/)).toHaveAttribute('aria-selected', 'true')
  await expect(box(page).getByRole('group', { name: 'What they remember' })).toBeVisible()
  await expect(box(page).getByRole('status')).toHaveText(/\d+ found/)
  await page.keyboard.press('ArrowUp')
  await expect(row(page, /Give a job/)).toHaveAttribute('aria-selected', 'true')
  await expect(row(page, /Give a job/)).toHaveAttribute('href', '#/work/new/fit/garden')
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Enter')
  await expect(box(page)).toBeHidden()
  await expect(page).toHaveURL(/#\/c\/2$/)
  expect(wrong).toEqual([])
})

test('what was typed can be given as a job: the form on Work has the words', async ({ page }) => {
  await enter(page, house.base, '#/agents', { size: 'lab' })
  await page.keyboard.press('Control+k')
  await field(page).fill('Water the 3 beds / roses')
  await row(page, /Give a job/).click()
  await expect(page.getByRole('textbox', { name: 'What should be done?' })).toHaveValue('Water the 3 beds / roses')
})

test('Enter before the answer is there waits for it; the name of a setting goes there at once', async ({ page }) => {
  await enter(page, house.base, '#/agents', { size: 'lab' })
  await page.route('**/api/search?**', async (r) => { await new Promise((x) => setTimeout(x, 500)); await r.fallback() })
  await page.keyboard.press('Control+k')
  await field(page).fill('moss')
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(/#\/c\/2$/)
  await page.keyboard.press('Control+k')
  await field(page).fill('password')
  await expect(row(page, /^Password/)).toBeVisible()
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(/#\/app$/)
})

test('a connection is found, a part can be shown whole, and a memory opens where it is', async ({ page }) => {
  house.brain(1, (db) => { const p = db.prepare("INSERT INTO nodes (kind, text, created_at, strength, valence, source_wake, archived) VALUES ('belief', ?, ?, 0.9, 0, 3, 0)"); for (let i = 0; i < 9; i++) p.run(`Seagull number ${i}`, Date.now()) })
  await change(page, '/connections', () => ({ connections: [{ id: 'c1', name: 'Seaside weather', kindName: 'Weather', who: [2], fields: [], values: {}, icon: 'spark' }] }))
  await enter(page, house.base, '#/agents', { size: 'lab' })
  await page.keyboard.press('Control+k')
  await field(page).fill('seaside')
  await expect(row(page, /^Seaside weather/)).toContainText('Connection, used by Moss')
  await expect(row(page, /^Seaside weather/)).toHaveAttribute('href', '#/connections/c1')
  await field(page).fill('seagull')
  await expect(row(page, /^Seagull/)).toHaveCount(4)
  await row(page, 'Show all 9').click()
  await expect(row(page, /^Seagull/)).toHaveCount(9)
  await expect(row(page, /^Seagull/).nth(4)).toHaveAttribute('aria-selected', 'true')
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(/#\/c\/1\/beliefs\/\d+$/)
})

test('it says so when nothing is found, when it can’t be reached, and when somebody’s mind was not looked through', async ({ page }) => {
  await enter(page, house.base, '#/agents', { size: 'lab' })
  await page.keyboard.press('Control+k')
  await field(page).fill('qqqq')
  await expect(box(page).getByText('Nothing has this word.')).toBeVisible()
  await change(page, '/search', () => ({ q: 'a', parts: [], missing: ['talk'], unread: [{ id: 'h1:2', name: 'Nils' }] }))
  await field(page).fill('qqqq rr')
  await expect(box(page).getByText('Couldn’t be searched now: Talk.')).toBeVisible()
  await expect(box(page).getByText('Not looked through: what Nils remembers.')).toBeVisible()
  await page.route('**/api/search?**', (r) => r.abort())
  await field(page).fill('models')
  await expect(box(page).getByRole('alert')).toHaveText('Evoflock can’t be reached.')
  await expect(row(page, /^Models/)).toBeVisible()
})

for (const theme of ['dark', 'light']) test(`on a phone it opens from More, fills a window of 320 px, and is readable (${theme})`, async ({ page }) => {
  const wrong = await enter(page, house.base, '#/house', { size: 'lab', theme, width: 320, height: 640 })
  await page.locator('#page').getByRole('button', { name: 'Search everywhere' }).click()
  await field(page).fill('tide')
  await expect(box(page).getByRole('status')).toHaveText(/\d+.* found/)
  const bad = await page.evaluate(() => {
    const d = document.querySelector<HTMLElement>('.srx')!, l = document.querySelector<HTMLElement>('.srl')!
    return [...(d.scrollWidth > d.clientWidth || l.scrollWidth > l.clientWidth || d.offsetWidth !== innerWidth ? ['too wide or too narrow'] : []), ...[...d.querySelectorAll<HTMLElement>('a, button')].filter((e) => e.offsetHeight < 44).map((e) => e.textContent)]
  })
  expect(bad).toEqual([])
  expect(await unreadable(page, '.srx')).toEqual([])
  await box(page).getByRole('button', { name: 'Close' }).click()
  await expect(box(page)).toBeHidden()
  expect(wrong).toEqual([])
})

test('every page that it can lead to is there', async ({ page }) => {
  await enter(page, house.base, '#/agents', { size: 'lab' })
  await page.keyboard.press('Control+k')
  for (const [q, to] of [['costs', 'costs'], ['access', 'access'], ['telegram', 'phone'], ['permissions', 'access'], ['breed', 'breed'], ['docker', 'computers'], ['help', 'guide'], ['roles', 'access/helpers'], ['jobs', 'work'], ['safety', 'safety']]) {
    await field(page).fill(q!)
    await expect(box(page).locator(`a[href="#/${to}"]`).first()).toBeVisible()
  }
})

test('what was said stands in the results as words, without signs for its form', async ({ page }) => {
  house.brain(2, (db) => db.prepare("INSERT INTO messages (direction, text, at) VALUES ('out', ?, ?)").run('I compared **three harbours**:\n\n| Place | High |\n|---|---|\n| Dover | 06:12 |', Date.now()))
  const wrong = await enter(page, house.base, '#/work', { size: 'lab' })
  await page.evaluate(() => fetch('/api/chat'))
  await page.keyboard.press('Control+k')
  await field(page).fill('harbours')
  await expect(row(page, /three harbours/)).toContainText('“I compared three harbours: Place, High, Dover, 06:12”')
  expect(wrong).toEqual([])
})

test('what waits for you is found by its words, and opens where it is answered', async ({ page }) => {
  await change(page, '/needs', NEEDS)
  const wrong = await enter(page, house.base, '#/work', { size: 'lab' })
  await page.keyboard.press('Control+k')
  await field(page).fill('lamp book')
  await expect(row(page, /^A lamp or a book/)).toContainText('needs you')
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(/#\/talk\//)
  expect(wrong).toEqual([])
})

test('a ticket is found by its key and by its title, once, and a new project by its name', async ({ page }) => {
  const { projects, step } = workIn(house), id = projects.create({ name: 'Lantern walk', about: 'A walk', team: [1, 2], lead: 1, most: 10 }).id
  step(1, 'plan', { project: id, gives: 'A walk', steps: ['Ask the school', 'Buy the candles', 'Choose the songs'].map((title) => ({ title, who: 'Moss', after: [] })) })
  const wrong = await enter(page, house.base, '#/work', { size: 'lab' }), key = projects.get(id).steps[1]!.key
  await page.keyboard.press('Control+k')
  const found = box(page).getByRole('group', { name: 'Tickets' }).getByRole('option')
  await field(page).fill(key.toLowerCase())
  await expect(found).toHaveCount(1)
  await expect(found).toContainText(`Buy the candles${key}, Lantern walk`)
  await field(page).fill('candles')
  await expect(box(page).getByRole('status')).toHaveText(/\d+ found/)
  await expect(box(page).getByText('Buy the candles')).toHaveCount(1)
  // the project that is called so stands above the agents that work on it
  await field(page).fill('lantern')
  await expect.poll(() => box(page).getByRole('group').evaluateAll((l) => l.map((g) => g.querySelector('[id]')?.textContent || g.getAttribute('aria-label')).filter((x) => ['Work', 'Agents'].includes(x!)))).toEqual(['Work', 'Agents'])
  await field(page).fill('new project')
  await expect(row(page, /^New project/)).toHaveAttribute('aria-selected', 'true')
  await field(page).fill(key)
  await expect(found).toHaveAttribute('aria-selected', 'true')
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(new RegExp(`#/projects/${id}/board/${projects.get(id).steps[1]!.id}$`))
  expect(wrong).toEqual([])
})

test('what only comes close stands under a line that says so, and Enter pressed too early does not open it', async ({ page }) => {
  house.brain(3, (db) => db.prepare("INSERT INTO nodes (kind, text, created_at, strength, valence, source_wake, archived) VALUES ('belief', 'I receive the porcelain on Monday', ?, 0.9, 0, 3, 0)").run(Date.now()))
  const wrong = await enter(page, house.base, '#/work', { size: 'lab' })
  await page.keyboard.press('Control+k')
  await field(page).fill('porcelian')
  await page.keyboard.press('Enter')
  await expect(box(page).getByText('Nothing has “porcelian”. Close to it:')).toBeVisible()
  await expect(row(page, /^I receive the porcelain/)).toBeVisible()
  await expect(box(page).getByRole('status')).toHaveText('1 close to it')
  await field(page).fill('porcelain')
  await expect(box(page).getByRole('status')).toHaveText(/^\d+ found$/)
  await expect(box(page).getByText('Close to it:')).toBeHidden()
  // the pages are found by the same rule
  await field(page).fill('whitebaords')
  await expect(row(page, /^Whiteboards/)).toHaveAttribute('href', '#/whiteboards')
  await expect(box(page).getByText('Nothing has “whitebaords”. Close to it:')).toBeVisible()
  await row(page, /^Whiteboards/).click()
  await expect(page).toHaveURL(/#\/whiteboards$/)
  expect(wrong).toEqual([])
})

test('what was said on a whiteboard opens there, one place after the other on the same whiteboard', async ({ page }) => {
  const wrong = await enter(page, house.base, '#/work', { size: 'lab' }), api = async (path: string, data: object) => (await page.request.post(`${house.base}/api${path}`, { data, headers: { origin: house.base } })).json()
  const wb = (await api('/whiteboards', { title: 'Harbour', about: '', team: [1] })).whiteboard.id
  const far = (await api(`/whiteboards/${wb}/items`, { kind: 'note', text: 'Quay wall', x: 4000, y: 3000 })).item.id
  await api(`/whiteboards/${wb}/items`, { kind: 'note', text: 'Crane hook', x: 0, y: 0 })
  const th = (await api(`/whiteboards/${wb}/comments`, { item: far, text: 'Can the zeppelin land here?' })).thread.id
  const find = async (q: string) => { await page.keyboard.press('Control+k'); await field(page).fill(q); await expect(row(page, /^Harbour/)).toHaveAttribute('aria-selected', 'true'); await page.keyboard.press('Enter') }
  await find('zeppelin')
  await expect(page).toHaveURL(new RegExp(`#/whiteboards/${wb}/c/${th}$`))
  const talk = page.getByRole('group', { name: 'Comments' })
  await expect(talk).toContainText('Can the zeppelin land here?')
  await expect(talk).toBeInViewport()
  await find('hook')
  await expect(page).toHaveURL(new RegExp(`#/whiteboards/${wb}/t/`))
  await expect(page.locator('.wbs').getByText('Crane hook')).toBeInViewport()
  await expect(talk).toHaveCount(0)
  expect(wrong).toEqual([])
})
