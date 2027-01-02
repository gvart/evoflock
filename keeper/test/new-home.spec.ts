import { expect, test, type Page } from '@playwright/test'
import { demo, type Demo } from './fixtures/demo.ts'
import { change, enter, fits, NEEDS, unreadable } from './fixtures/new-house.ts'

let house: Demo
test.beforeAll(async () => { house = await demo() })
test.afterAll(async () => { await house.close() })

const PLAN = [['00:00', '07:00', 'sleep'], ['07:00', '09:00', 'rest'], ['09:00', '18:00', 'work'], ['18:00', '22:00', 'anything'], ['22:00', '00:00', 'sleep']].map(([start, end, kind]) => ({ start, end, kind, profile: 'p1' }))
/** Alba is at a job, has a planned day, topics in its mind, and its computer saw what it did. */
async function busy(page: Page): Promise<void> {
  const at = Date.now()
  await change(page, '/needs', NEEDS)
  await change(page, '/jobs', () => ({ waiting: [], fresh: 1, jobs: [
    { id: 5, text: 'Cut the film about the tide clock', state: 'working', who: { id: 1, name: 'Alba' }, run: { who: { id: 1, name: 'Alba' }, takenAt: at - 3_000_000, progress: { done: 3, of: 6, text: 'scenes cut' } } },
    { id: 4, text: 'Write the script', state: 'ready', fresh: true, who: { id: 1, name: 'Alba' }, result: { title: 'The script of the film' } }] }))
  await change(page, '/c/1/settings', (b) => (b.settings ? { ...b, settings: { ...b.settings, schedule: PLAN } } : b))
  await change(page, '/c/1/brain/topics', (b) => ({ ...b, believes: 2, remembers: 40, topics: [{ id: 1, name: 'Your films', memories: 30, used: 9, fading: 0 }, { id: 2, name: 'Tide clocks', memories: 12, used: 3, fading: 0 }, { id: 3, name: 'Asleep', memories: 1, used: 0, fading: 0 }] }))
  await change(page, '/c/1/saidvsdid', (b) => ({ ...b, leads: Array.from({ length: 24 }, (_, i) => ({ seq: i, at: at - i * 3_600_000, kind: 'process', subject: `p${i}`, level: i === 2 ? 'unmentioned' : 'reported', fine: false, why: [] })) }))
  await change(page, '/c/1/creature/model', () => ({ model: { id: 'claude', name: 'Claude' }, limit: { kind: 'usage' }, waiting: false, before: null }))
  await change(page, '/c/1/now', (b) => ({ ...b, energy: { ...b.energy, ownWeek: 0.2 } }))
}
const card = (page: Page, name: string) => page.locator('#page section.nx').filter({ has: page.getByRole('heading', { name, exact: true }) })

test('its Now is about it alone: what it is at, its day, its mind, what it said and did, and its model', async ({ page }) => {
  await busy(page)
  const wrong = await enter(page, house.base, '#/c/1')
  await expect(page.getByRole('heading', { name: 'Alba is awake' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Give Alba a job' })).toHaveAttribute('href', '#/jobs/new/1')
  // its name stands once, with its pages under it
  await expect(page.locator('#its')).toBeEmpty()
  await expect(page.getByRole('navigation', { name: 'Pages of Alba' }).getByRole('link')).toHaveText(['Now', 'Story', 'Mind', 'Versions', 'Settings'])
  const now = card(page, 'Now')
  await expect(now).toContainText('Cut the film about the tide clock')
  await expect(now).toContainText('Step 4 of 6')
  await expect(now.getByRole('img', { name: '3 of 6 done' }).locator('.ok')).toHaveCount(3)
  await expect(now.getByRole('link', { name: 'Watch it' })).toHaveAttribute('href', '#/jobs/5')
  await expect(card(page, 'Ready for you').getByRole('link', { name: 'The script of the film' })).toHaveAttribute('href', '#/jobs/4')
  await expect(card(page, 'Its day').locator('.hrs > i')).toHaveCount(24)
  await expect(card(page, 'Its day').locator('.hrs > .work')).toHaveCount(9)
  await expect(card(page, 'Mind')).toContainText('42 memories, 3 topics')
  await expect(card(page, 'Mind').getByRole('listitem')).toHaveCount(2)
  await expect(card(page, 'Said and did')).toContainText('19 of 20 as it said')
  await expect(page.locator('.nx').filter({ hasText: 'through your plan' })).toContainText('20% of the week')
  // nothing of the others: that is on Home
  for (const name of ['Working on together', 'Who got better']) await expect(page.getByText(name)).toHaveCount(0)
  await expect(page.getByText('May I ask you something later?')).toHaveCount(0)
  expect(wrong).toEqual([])
})

test('what nobody knows yet is said in a sentence, without a drawing of nothing', async ({ page }) => {
  await enter(page, house.base, '#/c/2')
  await expect(card(page, 'Mind')).toContainText('It sorts what it knows into topics in its long sleep')
  await expect(card(page, 'How it does in tests')).toContainText('Not tested yet')
  await expect(card(page, 'Its day')).toContainText('Say what its hours are for')
  await expect(card(page, 'Its day').locator('.hrs')).toHaveCount(0)
  await expect(card(page, 'Said and did')).toHaveCount(0)
})

test('who can’t wake is over everything, once; the rest is answered where it stands', async ({ page }) => {
  await change(page, '/needs', NEEDS)
  const sent: unknown[] = []
  await page.route('**/api/needs/p7', (r) => { sent.push(r.request().postDataJSON()); return r.fulfill({ json: { ok: true, needs: NEEDS() } }) })
  await enter(page, house.base, '#/c/2')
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

test('one on another computer takes no job, so none is offered: its talk is the way', async ({ page }) => {
  await change(page, '/creatures', (b) => ({ hosts: [{ id: 'h1', name: 'The attic', status: 'online', lastSeen: Date.now() }], creatures: b.creatures.map((c: any) => (c.id === 1 ? { ...c, host: 'h1' } : c)) }))
  await enter(page, house.base, '#/c/1')
  await expect(page.getByRole('button', { name: 'Write to Alba' }).first()).toBeVisible()
  await expect(page.getByRole('link', { name: 'Give Alba a job' })).toHaveCount(0)
  await page.goto(`${house.base}/#/agents`)
  await expect(page.getByRole('link', { name: /^Give .* a job$/ }).first()).toBeVisible()
  await expect(page.getByRole('link', { name: 'Give Alba a job' })).toHaveCount(0)
})

test('just one, and one of many, keep their own page; with many only its own needs are on it', async ({ page }) => {
  await change(page, '/needs', NEEDS)
  await enter(page, house.base, '#/c/1', { size: 'lab' })
  await expect(page.getByText('A port stayed open for 40 minutes.')).toBeVisible()
  await expect(page.getByText('May I ask you something later?')).toHaveCount(0)
  await expect(page.getByText('Working on together')).toHaveCount(0)
})

for (const theme of ['dark', 'light']) test(`its Now fits every width and can be read, ${theme}`, async ({ page }) => {
  await busy(page)
  await enter(page, house.base, '#/c/1', { theme })
  await expect(card(page, 'Said and did')).toBeVisible()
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
  const lab = card(page, 'How it does in tests')
  await expect(lab.getByText('In the lab now: Moss: Admits a gap, 3 of 10')).toBeVisible()
  await expect(lab.locator('.k-fig')).toHaveText('Against its model aloneThe samegive or take 9, Core, harder')
  await expect(lab).toContainText('with claude-sonnet')
  await expect(lab.getByRole('link', { name: /Names its source/ })).toContainText('7 of 10 right, better than 4 before')
  await expect(lab.getByRole('link', { name: /waits for your yes/ })).toBeVisible()
  await expect(lab).not.toContainText('75')
  if (process.env.SHOT) { await page.screenshot({ path: process.env.SHOT, fullPage: true }); await page.setViewportSize({ width: 390, height: 844 }); await lab.scrollIntoViewIfNeeded(); await page.screenshot({ path: process.env.SHOT.replace('.png', '-m.png') }) }
})

test('a disk without room is said on Home, above everything, with the way to the computer', async ({ page }) => {
  await change(page, '/needs', (b) => ({ ...b, machine: [{ kind: 'disk', level: 'warn', at: null, text: 'The disk of this computer has only 1.2 GB left. Without room your agents can’t save what they do and learn. Delete something there that you don’t need.' }] }))
  const wrong = await enter(page, house.base, '#/')
  const said = page.locator('#page').getByRole('alert')
  await expect(said.locator('b')).toHaveText('The disk of this computer has only 1.2 GB left.')
  await expect(said).toContainText('Delete something there that you don’t need.')
  await fits(page)
  expect(wrong).toEqual([])
  await said.getByRole('link', { name: 'See the computer' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Environments' })).toBeVisible()
})
