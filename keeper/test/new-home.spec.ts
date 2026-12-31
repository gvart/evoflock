import { expect, test, type Page } from '@playwright/test'
import { demo, type Demo } from './fixtures/demo.ts'
import { change, enter, fits, NEEDS, unreadable } from './fixtures/new-house.ts'

let house: Demo
test.beforeAll(async () => { house = await demo() })
test.afterAll(async () => { await house.close() })

const DAY = 86_400_000
const run = (id: string, creature: number, name: string, more: object) => ({ id, kind: 'train', at: Date.now() - DAY, state: 'done', title: `${name}: Names its source`, test: 'Names its source', creature, goal: 9, of: 10, right: 8, before: 5, spent: 0.2, step: { say: '', done: 1, of: 1 }, ...more })
async function team(page: Page): Promise<void> {
  await change(page, '/needs', NEEDS)
  await change(page, '/team-projects', () => ({ waiting: [], projects: [{ id: 4, name: 'A guide to the birds here', state: 'running', createdAt: 1, done: 3, of: 5, steps: [{ title: 'Read', who: { name: 'Pip' }, state: 'done' }, { title: 'write page 5', who: { name: 'Moss' }, state: 'working' }] }] }))
  const at = Date.now(), mark = (right: number, days: number) => ({ right, of: 10, at: at - days * DAY }), night = new Date(); night.setUTCHours(26, 0, 0, 0)
  await change(page, '/trials', (b) => ({ ...b, runs: [run('aaaaaaaaaaaa', 1, 'Alba', { kept: 'v1' }), run('cccccccccccc', 3, 'Pip', { state: 'running', right: undefined }), run('dddddddddddd', 2, 'Moss', { state: 'planned', when: night.getTime() - (night.getTime() - at > DAY ? DAY : 0), right: undefined, before: undefined })] }))
  await change(page, '/trials/progress', () => ({ ok: true, progress: [
    { creature: 1, tests: [{ test: 'source-1', name: 'Names its source', now: mark(8, 0), before: mark(5, 8), change: { by: 30, give: 20, word: 'better' } }] },
    { creature: 2, tests: [{ test: 'gap-1', name: 'Admits a gap', now: mark(6, 0), before: mark(5, 8), change: { by: 10, give: 20, word: 'about the same' } }] }] }))
  await page.route('**/api/trials/aaaaaaaaaaaa', (r) => r.fulfill({ json: { ok: true, run: { id: 'aaaaaaaaaaaa', kept: 'v1', lessons: [{ id: 'l1', text: 'Say where it is from.' }, { id: 'l2', text: 'x', off: true }] } } }))
}

test('a team: first what they do together, then who got better and through what, then what needs you', async ({ page }) => {
  await team(page)
  const wrong = await enter(page, house.base, '#/c/1')
  await expect(page.getByRole('heading', { name: 'Alba is awake' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Give Alba a job' })).toBeVisible()
  await expect(page.getByText('A guide to the birds here')).toBeVisible()
  await expect(page.getByText('Next: Moss, write page 5')).toBeVisible()
  const better = page.getByRole('link', { name: /Alba: Names its source/ })
  await expect(better).toContainText('Through one new habit')
  await expect(better).toContainText('8 of 10')
  await expect(better).toContainText('3 more')
  // one task more can be luck
  await expect(page.getByText('Moss: Admits a gap')).toHaveCount(0)
  await expect(page.getByRole('link', { name: /Moss practises: Names its source/ })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Pip: Names its source' })).toBeVisible()
  const heads = await page.locator('#page h2').allInnerTexts()
  expect(heads.slice(0, 5)).toEqual(['Working on together', 'Who got better', 'Practising now', 'Tonight, while you sleep', '3 need you'])
  expect(wrong).toEqual([])
})

test('who can’t wake is over everything, once; the rest is answered where it stands', async ({ page }) => {
  await team(page)
  const sent: unknown[] = []
  await page.route('**/api/needs/p7', (r) => { sent.push(r.request().postDataJSON()); return r.fulfill({ json: { ok: true, needs: NEEDS() } }) })
  await enter(page, house.base, '#/c/1')
  await expect(page.getByRole('alert').getByText('It is signed out of its model')).toBeVisible()
  await expect(page.getByText('It is signed out of its model')).toHaveCount(1)
  await page.getByRole('button', { name: 'No, Moss' }).click()
  await expect(page.getByText('You said no to Moss.')).toBeVisible()
  expect(sent).toEqual([{ yes: false }])
})

test('a body that changed shows one card; Lovely puts it away for good, and Not this one asks for the old body', async ({ page }) => {
  const at = Date.now() - 3_600_000, sent: any[] = [], old = { sign: null, shape: null, second: null, glow: null }
  await change(page, '/c/1/evolution', () => ({ evolution: { body: old, last: { at, what: 'glow', to: 'sunrise', why: 'mood', before: old, body: old, taken: true } } }))
  await page.route('**/api/c/1/command', (r) => { sent.push(r.request().postDataJSON()); return r.fulfill({ json: { ok: true } }) })
  await enter(page, house.base, '#/c/1')
  const card = page.getByRole('group', { name: 'Its body has changed' })
  await expect(card.getByRole('heading', { name: 'New: a sunrise glow' })).toBeVisible()
  await expect(card.getByRole('link', { name: 'Why' })).toHaveAttribute('href', '#/c/1/body')
  await fits(page)
  await card.getByRole('button', { name: 'Not this one' }).click()
  await expect(card).toBeHidden()
  expect(sent).toEqual([{ do: 'body-keep', at }])
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Alba is awake' })).toBeVisible()
  await expect(card).toBeHidden()
})

test('what it said in a wake that is not over has its time; what else it did there is now', async ({ page }) => {
  const at = Date.now() - 1_800_000, at2 = at + 600_000
  await change(page, '/c/1/today', (b) => ({ ...b, wakes: [{ id: 9, kind: 'heartbeat', startedAt: at - 60_000, endedAt: null, lengthMs: 1_860_000, title: null, note: null, said: ['The first word.', 'The second word.'], saidAt: [at, at2], files: ['a/plan.md'], filesTotal: 1, web: 0 }] }))
  await enter(page, house.base, '#/c/1', { size: 'lab' })
  const did = page.getByRole('region', { name: 'What it did today' }).or(page.locator('section').filter({ has: page.getByRole('heading', { name: 'What it did today' }) })).first()
  const clock = (t: number) => page.evaluate((x) => new Date(x).toTimeString().slice(0, 5), t)
  await expect(did.locator('li').filter({ hasText: 'The first word.' })).toContainText(await clock(at))
  await expect(did.locator('li').filter({ hasText: 'The second word.' })).toContainText(await clock(at2))
  await expect(did.locator('li').filter({ hasText: 'plan.md' })).toContainText('now')
})

test('when its computer doesn’t answer, the page says since when and can ask again', async ({ page }) => {
  await change(page, '/creatures', (b) => ({ hosts: [{ id: 'h1', name: 'The attic', status: 'unreachable', lastSeen: Date.now() - 3_600_000 }], creatures: b.creatures.map((c: any) => (c.id === 1 ? { ...c, host: 'h1' } : c)) }))
  await enter(page, house.base, '#/c/1')
  await expect(page.getByRole('heading', { name: 'Alba can’t be reached' })).toBeVisible()
  await expect(page.getByRole('alert').getByText('The attic hasn’t answered since')).toBeVisible()
  await page.getByRole('button', { name: 'Try again' }).click()
  await expect(page.getByText('It still doesn’t answer.')).toBeVisible()
})

test('just one, and one of many, keep their own page; with many only its own needs are on it', async ({ page }) => {
  await change(page, '/needs', NEEDS)
  await enter(page, house.base, '#/c/1', { size: 'lab' })
  await expect(page.getByText('A port stayed open for 40 minutes.')).toBeVisible()
  await expect(page.getByText('May I ask you something later?')).toHaveCount(0)
  await expect(page.getByText('Working on together')).toHaveCount(0)
})

for (const theme of ['dark', 'light']) test(`home of a team fits every width and can be read, ${theme}`, async ({ page }) => {
  await team(page)
  await enter(page, house.base, '#/c/1', { theme })
  await expect(page.getByText('A guide to the birds here')).toBeVisible()
  expect(await unreadable(page)).toEqual([])
  await fits(page)
})

test('it says where an agent lives and what it may do there, and that a computer is too hot', async ({ page }) => {
  let here: object = { name: 'greenpi', warmth: 61, feels: 'fine' }, manages: boolean | null = true
  await change(page, '/creatures', (b) => ({ ...b, here, creatures: b.creatures.map((c: any) => (c.id === 1 ? { ...c, manages } : c)) }))
  await enter(page, house.base, '#/c/1')
  await expect(page.getByText('It lives on greenpi itself and may manage it.')).toBeVisible()
  await expect(page.getByText('too hot')).toHaveCount(0)
  manages = false; here = { name: null, warmth: 88, feels: 'hot' }
  await page.reload()
  await expect(page.getByText('It lives on this computer itself, but may not manage it.')).toBeVisible()
  await expect(page.getByText('This computer is too hot, 88 °C, so everything on it goes slower.')).toBeVisible()
  await page.goto(`${house.base}/#/c/2/`)
  await expect(page.getByText('It lives in a room of its own on this computer, and can’t manage that computer.')).toBeVisible()
  await fits(page)
})

test('what one did in the lab stands on its first page: what it adds to its model, never bare points', async ({ page }) => {
  const at = Date.now() - 3_600_000, bench = { id: 'core-2', seed: '00000000', times: 1, right: 30, sometimes: 0, of: 40, points: 75, give: 9, steady: null, bare: 74, model: 'claude/sonnet', on: { id: 'claude-sonnet', provider: 'claude' }, at, method: 2 }
  await page.route('**/api/trials/of/2', (r) => r.fulfill({ json: { ok: true, own: { model: { id: 'sonnet', name: 'Claude Sonnet' }, tests: [], now: { id: 'a', kind: 'test', title: 'Moss: Admits a gap', done: 3, total: 10 }, waits: ['Moss: Keeps a secret'],
    benched: [{ ...bench, name: 'Core, harder', word: 'about the same', adds: 1, low: -8, high: 10 }, { ...bench, name: 'Core', method: undefined, word: null }],
    tested: [{ test: 'gap-1', name: 'Names its source', about: '', now: { right: 7, of: 10, at }, before: { right: 4, of: 10, at: at - 9 }, change: { word: 'better' } }] } } }))
  await enter(page, house.base, '#/c/2/home')
  const lab = page.getByRole('heading', { name: 'How it does in tests' }).locator('..')
  await expect(lab.getByText('In the lab now: Moss: Admits a gap, 3 of 10')).toBeVisible()
  await expect(lab.getByRole('link', { name: /Core, harder/ })).toContainText('No clear difference to the model alone, with claude-sonnet')
  await expect(lab.getByRole('link', { name: /Names its source/ })).toContainText('7 of 10 right, better than 4 before')
  await expect(lab.getByRole('link', { name: /waits for your yes/ })).toBeVisible()
  await expect(lab).not.toContainText('75')
  if (process.env.SHOT) { await page.screenshot({ path: process.env.SHOT, fullPage: true }); await page.setViewportSize({ width: 390, height: 844 }); await lab.scrollIntoViewIfNeeded(); await page.screenshot({ path: process.env.SHOT.replace('.png', '-m.png') }) }
})
