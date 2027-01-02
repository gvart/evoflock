// The page Work: what is for you, what is on the way, and folded what begins by itself, what comes later and what is done; and a job for one, for several or for a team.
import { expect, test, type Page } from '@playwright/test'
import { demo, DEMO_PASSWORD, type Demo } from './fixtures/demo.ts'
import { sideways, small, weak } from './fixtures/look-checks.ts'
import { workIn } from './fixtures/work.ts'

let house: Demo, work: ReturnType<typeof workIn>
test.beforeEach(async () => { house = await demo({ size: 6 }); work = workIn(house) })
test.afterEach(async () => { await house.close() })

async function enter(page: Page, hash: string, o: { theme?: string; width?: number; height?: number } = {}): Promise<string[]> {
  const wrong: string[] = []
  await page.setViewportSize({ width: o.width ?? 1440, height: o.height ?? 900 })
  await page.addInitScript((t) => { if (t) localStorage.setItem('theme', t) }, o.theme)
  await page.goto(`${house.base}/${hash}`)
  await page.getByLabel('Password').waitFor()
  page.on('pageerror', (e) => wrong.push(String(e)))
  page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) wrong.push(m.text()) })
  await page.getByLabel('Password').fill(DEMO_PASSWORD)
  await page.keyboard.press('Enter')
  await page.locator('#page h1').waitFor()
  return wrong
}
async function choose(page: Page, name: string, option: string): Promise<void> {
  await page.locator('#page').getByRole('combobox', { name: new RegExp(`^${name}`) }).click()
  await page.getByRole('option', { name: option, exact: true }).click()
}
const what = (page: Page) => page.getByLabel('What should be done?')
const row = (page: Page, name: string | RegExp) => page.locator('.wkr').filter({ hasText: name })
/** One of everything: a question, a result, work that goes on, one for later, a plan that waits, a project that runs. */
function busy() {
  const j = (text: string, who: number, more = {}) => work.jobs.give({ text, who, ...more }).id
  const asks = j('Review the data model', 1); work.job(1, 'take'); work.job(1, 'ask', { text: 'Which database?', options: ['Staging', 'Production'] })
  const ready = j('Compare three hotels', 2); work.job(2, 'take'); work.job(2, 'hand_in', { text: 'The second one.' }); work.cost(ready, 0.18, true)
  j('Look for flaky tests', 3); work.job(3, 'take'); work.job(3, 'progress', { done: 4, of: 5, text: 'files' })
  j('Water the plants', 4, { when: Date.now() + 3 * 86_400_000 })
  j('Morning news in five lines', 5, { repeat: { days: ['mon'], time: '07:00', zone: 'UTC' } })
  const steps = [{ title: 'Read how it works', who: 'Moss', after: [], minutes: 20 }, { title: 'Build the flow', who: 'Pip', after: [1], minutes: 40 }]
  const make = (name: string) => { const { id } = work.projects.create({ name, about: name, team: [1, 2, 3], lead: 1, most: 10 }); work.step(1, 'plan', { project: id, gives: 'It runs', steps }); return id }
  const plan = make('Docs in German'), run = make('Checkout rewrite')
  work.projects.start(run); work.step(2, 'take', { project: run, step: 1 })
  return { asks, ready, plan, run, step: work.projects.get(run).steps[1]!.id }
}

test('without any work the page says what it is for, and an example is given by keyboard', async ({ page }) => {
  const wrong = await enter(page, '#/jobs')
  await expect(page).toHaveURL(/#\/work$/)
  await expect(page.getByRole('heading', { name: 'Work', level: 1 })).toBeVisible()
  await expect(page.locator('.wkp')).toHaveCount(0)
  await page.getByRole('button', { name: 'Find a train to Hamburg on Friday' }).press('Enter')
  await expect(page.getByText(/^\w+ would take it\./)).toBeVisible()
  await choose(page, 'Who does it', 'Moss')
  await what(page).press('Control+Enter')
  await expect(page.locator('.wjl').filter({ hasText: /train to Hamburg/ })).toContainText('On its list')
  await expect(what(page)).toHaveValue('')
  await expect(what(page)).toBeFocused()
  expect(work.jobs.list().map((j) => j.who.id)).toEqual([2])
  expect(wrong).toEqual([])
})

test('a job for one whose program has stopped says so before it is given', async ({ page }) => {
  await page.route(/\/api\/creatures(\?|$)/, async (r) => { const v = await (await r.fetch()).json(); for (const c of v.creatures) if (c.name === 'Moss') { c.awake = false; c.reach = { now: false, why: 'stopped', until: null, times: [], onCall: false } } await r.fulfill({ json: v }) })
  await enter(page, '#/work')
  await what(page).fill('Find a train to Bremen')
  await choose(page, 'Who does it', 'Moss')
  await expect(page.getByText('The program of Moss does not run, so it begins once that is started again.')).toBeVisible()
  // and so does a project that waits for its plan from it
  const { id } = work.projects.create({ name: 'A trip to Bremen', about: 'By train', team: [1, 2], lead: 2, most: 10 })
  await page.goto(page.url().replace(/#.*/, `#/projects/${id}`))
  await expect(page.getByText('so this waits until it is started again')).toBeVisible()
  await expect(page.getByText('has to wake up for this')).toHaveCount(0)
})

test('words that say it comes back offer to do it again and again', async ({ page }) => {
  const wrong = await enter(page, '#/work')
  const offer = page.getByRole('button', { name: /^Do it / })
  await what(page).fill('Read the daily news')
  await expect(page.getByRole('button', { name: 'Give it' })).toBeEnabled()
  await expect(offer).toHaveCount(0)
  await what(page).fill('Every evening at 8 tell me what is new')
  await choose(page, 'Who does it', 'Moss')
  await offer.click()
  await expect(offer).toHaveCount(0)
  await expect(page.getByText('Moss does it every day at 20:00.')).toBeVisible()
  await page.getByRole('button', { name: 'Give it' }).click()
  await expect(what(page)).toHaveValue('')
  expect(work.jobs.list().at(-1)).toMatchObject({ text: 'Every evening at 8 tell me what is new', repeat: { time: '20:00' } })
  expect(wrong).toEqual([])
})

test('writing in the box at the foot leaves the page where it is', async ({ page }) => {
  busy()
  await enter(page, '#/work')
  await page.setViewportSize({ width: 1440, height: 520 })
  const body = page.locator('#page > .body'), top = () => body.evaluate((e) => e.scrollTop)
  expect(await body.evaluate((e) => e.scrollHeight - e.clientHeight)).toBeGreaterThan(100)
  await what(page).focus(); await page.keyboard.type('Count the birds', { delay: 20 })
  await expect(what(page)).toHaveValue('Count the birds')
  expect(await top()).toBe(0)
})

test('what is for you comes first, then what is on the way, the rest is folded, and each leads to its page', async ({ page }) => {
  const { asks, ready, plan, run } = busy()
  const wrong = await enter(page, '#/work')
  // the house of this test has one more thing that waits, which is no work: it stands with the rest
  await expect(page.getByRole('region', { name: 'Waits for you' }).getByRole('listitem')).toHaveCount(3)
  await expect(page.locator('.wyc').filter({ hasText: 'May I ask you something later' })).toContainText('When you can')
  // the menu says how much of it waits for an answer
  await page.goto(page.url().replace(/#.*/, '#/needs'))
  await expect(page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: /^Everything/ })).toHaveText('Everything, 3 waiting')
  await page.goto(page.url().replace(/#.*/, '#/work'))
  // the page counts as the menu does, and says where the others stand
  await expect(page.getByRole('region', { name: 'Waits for you' }).getByRole('heading')).toHaveText('Waits for you 3')
  await expect(page.getByRole('region', { name: 'Waits for you' })).toContainText('1 of them in the projects below. One finished job is ready to look at.')
  // while one page goes and the other comes, both are there
  await expect(page.locator('#page > .body')).toHaveCount(1)
  const card = (name: string) => page.locator('.wyc').filter({ hasText: name }), line = (name: string) => page.locator('.wjl').filter({ hasText: name }), project = (name: string) => page.locator('.pjc').filter({ hasText: name })
  await expect(card('Review the data model')).toContainText('Your answer')
  await expect(card('Compare three hotels')).toContainText('Look at the result')
  await expect(project('Docs in German')).toContainText('Waits for you')
  await expect(project('Docs in German')).toContainText('The plan needs your yes')
  await expect(project('Docs in German').getByRole('link', { name: 'See the plan: Docs in German' })).toBeVisible()
  await expect(line('flaky tests')).toContainText('80% done')
  await expect(project('Checkout rewrite').locator('.k-segs')).toHaveAttribute('aria-label', '0 of 2 tickets done')
  await expect(project('Checkout rewrite')).toContainText('Read how it works')
  expect(await page.locator('.wyc, .wjl, .pjc h3 a').evaluateAll((l) => l.map((e) => e.getAttribute('href')))).toEqual(expect.arrayContaining([`#/jobs/${asks}`, `#/jobs/${ready}`, `#/projects/${plan}`, `#/projects/${run}`]))
  // the folds: one is open at a time
  const fold = (name: string) => page.getByRole('button', { name: new RegExp(`^${name} \\d`) })
  await expect(page.locator('.wkr')).toHaveCount(0)
  await fold('By themselves').click()
  await expect(page.locator('.wkr')).toContainText('Every Monday')
  await fold('Not started').click()
  await expect(fold('By themselves')).toHaveAttribute('aria-expanded', 'false')
  await expect(page.locator('.wkr')).toContainText('Water the plants')
  await expect(fold('Finished jobs')).toHaveCount(0)
  await project('Checkout rewrite').getByRole('link', { name: 'Checkout rewrite', exact: true }).click()
  await expect(page).toHaveURL(new RegExp(`#/projects/${run}$`))
  // a project is a place of its own in the menu
  await expect(page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: /^Checkout rewrite/ })).toHaveAttribute('aria-current', 'page')
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: /^Everything/ }).click()
  await expect(card('Compare three hotels')).toHaveCount(1)
  await expect(page.locator('#page > .body')).toHaveCount(1)
  await card('Compare three hotels').click()
  await page.getByRole('button', { name: 'Good, thanks' }).click()
  await page.locator('#page').getByRole('link', { name: 'Work', exact: true }).click()
  // what was done today stays among the jobs of today, older ones are folded
  await expect(line('Compare three hotels')).toContainText('Done, $0.18')
  await expect(fold('Finished jobs')).toHaveCount(0)
  expect(wrong).toEqual([])
})

test('a project is a card that shows how it stands, whose words are the newest, and what can be done', async ({ page }) => {
  const make = (name: string, steps: object[], who = 1) => { const { id } = work.projects.create({ name, about: name, team: [1, 2, 3], lead: who, most: 10 }); work.step(who, 'plan', { project: work.projects.seenBy({ creature: who, life: 1 })!.projects.find((p) => p.name === name)!.project, gives: 'It runs', steps }); work.projects.start(id); return id }
  const id = make('Tide film', [{ title: 'Script', who: 'Alba', after: [] }, { title: 'Voice', who: 'Moss', after: [1] }, { title: 'Post', who: 'Pip', after: [2] }]), card = page.locator('.pjc').filter({ hasText: 'Tide film' })
  work.step(1, 'hand_in', { project: id, step: 1, text: 'It opens on the **moon**, and takes six minutes. The rest is short.', files: [work.file(1, 'moon.png')] })
  const wrong = await enter(page, '#/work')
  await expect(card).toContainText('Waits for you')
  await expect(card.getByRole('link', { name: 'Look at it: Tide film' })).toHaveAttribute('href', `#/projects/${id}`)
  work.projects.answer(work.projects.waiting().find((x) => x.project === id)!.id, true, undefined)
  await expect(card.locator('.k-steps > .ok')).toHaveText('Script', { timeout: 12_000 })
  await expect(card.locator('.k-says')).toHaveText('Alba: It opens on the moon, and takes six minutes.')
  await expect(card.locator('.k-tag')).toHaveText('Script')
  await card.getByRole('button', { name: 'Pause' }).click()
  await expect(card).toContainText('On pause')
  expect(work.projects.get(id).state).toBe('paused')
  await card.getByRole('button', { name: 'Go on' }).click()
  await expect(card.getByRole('button', { name: 'Pause' })).toBeVisible()
  // six are cards, the others are lines
  for (let i = 0; i < 7; i++) make(`Small thing ${i}`, [{ title: 'Do it', who: 'Alba', after: [] }])
  await expect(page.locator('.pjc')).toHaveCount(6, { timeout: 12_000 })
  await expect(page.getByRole('list', { name: 'More projects' }).getByRole('listitem')).toHaveCount(2)
  // the made-up picture is none, and the browser says so
  expect(wrong.filter((x) => !/Failed to load/.test(x))).toEqual([])
})

test('finished projects are left out until they are asked for', async ({ page }) => {
  const make = (name: string) => { const { id } = work.projects.create({ name, about: name, team: [1, 2], lead: 1, most: 10 }); work.step(1, 'plan', { project: id, gives: 'It runs', steps: [{ title: 'Do it', who: 'Alba', after: [] }] }); work.projects.start(id); return id }
  const old = make('Lisbon film')
  work.step(1, 'hand_in', { project: old, step: 1, text: 'There it is.' })
  for (const w of work.projects.waiting().filter((x) => x.project === old)) work.projects.answer(w.id, true, undefined)
  expect(work.projects.get(old).state).toBe('done')
  const wrong = await enter(page, '#/work'), part = page.getByRole('region', { name: 'Projects' }), which = part.getByRole('group', { name: 'Which projects' }), card = (name: string) => page.locator('.pjc').filter({ hasText: name })
  // nothing is active: it says so, and the finished one is a press away
  await expect(part).toContainText('No project is active just now.')
  await expect(page.locator('.pjc')).toHaveCount(0)
  const run = make('Tide film')
  await expect(card('Tide film')).toBeVisible({ timeout: 12_000 })
  await expect(card('Lisbon film')).toHaveCount(0)
  await expect(which.getByRole('button', { pressed: true })).toHaveText('Active 1')
  await which.getByRole('button', { name: /^Finished 1/ }).press('Enter')
  await expect(card('Lisbon film')).toContainText('Done')
  await expect(card('Tide film')).toHaveCount(0)
  // one that was ended early is over too, and who comes back sees the active ones again
  work.projects.end(run)
  await expect(which.getByRole('button', { name: /^Finished 2/ })).toBeVisible({ timeout: 12_000 })
  await expect(card('Tide film')).toContainText('Ended')
  await page.evaluate(() => { location.hash = '#/agents' })
  await expect(page.getByRole('heading', { name: 'Agents', level: 1 })).toBeVisible()
  await page.evaluate(() => { location.hash = '#/work' })
  await expect(page.locator('#page > .body')).toHaveCount(1)
  await expect(which.getByRole('button', { pressed: true })).toHaveText('Active 0')
  for (const width of [1000, 390, 320]) {
    await page.setViewportSize({ width, height: 800 })
    await page.waitForTimeout(250)
    expect(await sideways(page), `at ${width}`).toBe(false)
    if (width < 960) expect(await small(page), `at ${width}`).toEqual([])
    expect(await weak(page), `at ${width}`).toEqual([])
  }
  expect(wrong).toEqual([])
})

test('what is done does not stand in the way, and is still found', async ({ page }) => {
  busy()
  await page.route('**/api/jobs', async (r) => { const response = await r.fetch(); if (!response.ok()) return r.fulfill({ response }); const b = await response.json(), old = Date.now() - 3 * 86_400_000; b.jobs.push(...Array.from({ length: 70 }, (_, i) => ({ ...b.jobs.at(-1), id: 900 + i, text: `Old job ${i}`, state: 'good', group: 'done', repeat: null, series: null, run: { ...b.jobs.at(-1).run, since: old - i, endedAt: old - i, fresh: false } }))); await r.fulfill({ response, json: b }) })
  await enter(page, '#/work')
  await expect(page.getByText('Review the data model')).toBeVisible()
  await expect(row(page, 'Old job')).toHaveCount(0)
  await page.getByRole('button', { name: 'Finished jobs 70' }).click()
  await expect(row(page, 'Old job')).toHaveCount(60)
  await page.getByRole('button', { name: 'Show all 70' }).click()
  await expect(row(page, 'Old job')).toHaveCount(70)
})

test('finished jobs from long ago are brought on a press and stay there, and search finds them', async ({ page }) => {
  for (let i = 0; i < 230; i++) { work.jobs.give({ text: i === 3 ? 'Find a kettle for the boat' : `Look at shelf ${i}`, who: 2 }); work.job(2, 'take'); work.job(2, 'hand_in', { text: 'Done.' }) }
  const old = Date.now() - 9 * 86_400_000
  await page.route(/\/api\/jobs(\?.*)?$/, async (r) => { const response = await r.fetch(); if (!response.ok()) return r.fulfill({ response }); const b = await response.json(); for (const j of b.jobs) { j.createdAt = old; if (j.run) Object.assign(j.run, { at: old, since: old, takenAt: old, endedAt: old, fresh: false }); j.state = 'good'; j.group = 'done' } await r.fulfill({ json: b }) })
  const wrong = await enter(page, '#/work'), fold = page.locator('.wf')
  await fold.getByRole('button', { name: 'Finished jobs 230' }).click()
  await fold.getByRole('button', { name: 'Show all 200' }).click()
  await expect(row(page, 'kettle')).toHaveCount(0)
  await fold.getByRole('button', { name: 'Show older, 30 more' }).click()
  await expect(row(page, 'kettle')).toHaveCount(1)
  await expect(fold.locator('li')).toHaveCount(230)
  await expect(fold.getByRole('button', { name: /^Show/ })).toHaveCount(0)
  // the page asks for its newest again, and the old ones stay
  await page.waitForResponse((r) => r.url().endsWith('/api/jobs'))
  await expect(fold.locator('li')).toHaveCount(230)
  await page.keyboard.press('Control+k')
  await page.keyboard.type('kettle')
  await expect(page.getByRole('option', { name: /Find a kettle for the boat/ })).toBeVisible()
  expect(wrong).toEqual([])
})

test('several who are chosen each get the job, or none does', async ({ page }) => {
  const wrong = await enter(page, '#/agents')
  await page.getByRole('button', { name: 'Choose several' }).click()
  for (const n of ['Alba', 'Moss', 'Pip']) await page.getByRole('checkbox', { name: new RegExp(`^${n}`) }).click()
  await page.getByRole('group', { name: 'All that are chosen' }).getByRole('link', { name: 'Give a job' }).click()
  const who = page.getByRole('group', { name: 'Who gets it' })
  await expect(who.getByRole('button', { pressed: true })).toHaveText(['Alba', 'Moss', 'Pip'])
  await who.getByRole('button', { name: 'Pip' }).click()
  await expect(page.getByText('so you get 2 results to compare.')).toBeVisible()
  await what(page).fill('Name the new boat')
  await page.getByRole('button', { name: 'Give it to 2' }).click()
  await expect(page.locator('.wjl').filter({ hasText: 'Name the new boat' })).toHaveCount(2)
  await expect(page).toHaveURL(/#\/work$/)
  await expect(who).toHaveCount(0)
  expect(work.jobs.list().map((j) => j.who.id).sort()).toEqual([1, 2])
  // many at once cost much, so that is asked about
  await page.evaluate(() => { location.hash = '#/jobs/new/1,2,3,4,5,6' })
  await what(page).fill('Count the birds')
  await page.getByRole('button', { name: 'Give it to 6' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Not yet' }).click()
  expect(work.jobs.list()).toHaveLength(2)
  await page.getByRole('button', { name: 'Make them a team instead' }).click()
  await expect(page.getByRole('group', { name: 'The team' }).getByRole('button', { pressed: true })).toHaveCount(6)
  expect(wrong).toEqual([])
})

test('words that come with the address are in the form', async ({ page }) => {
  await enter(page, `#/jobs/new/fit/${encodeURIComponent('Is 50% of a/b enough?')}`)
  await expect(what(page)).toHaveValue('Is 50% of a/b enough?')
  await expect(page.getByRole('combobox', { name: /^Who does it/ })).toHaveText('Whoever fits best')
})

for (const theme of ['dark', 'light']) test(`everything fits and can be read at each width, ${theme}`, async ({ page }) => {
  busy()
  work.jobs.give({ text: 'Find five quiet hotels in Porto for the second week of May, not too far from the river', who: 2 })
  await enter(page, '#/work', { theme })
  await page.getByRole('button', { name: /^By themselves/ }).click()
  for (const [width, height] of [[1440, 900], [1000, 760], [959, 640], [390, 844], [320, 640]] as const) {
    await page.setViewportSize({ width, height })
    for (const hash of ['#/work', '#/work/new/1,2,3', '#/work/new/team']) {
      await page.evaluate((h) => { location.hash = h }, hash)
      await expect(page.locator('.wjl').filter({ hasText: 'quiet hotels' })).toBeVisible()
      await page.waitForTimeout(250)
      expect(await sideways(page), `${hash} at ${width}`).toBe(false)
      if (width < 960) expect(await small(page), `${hash} at ${width}`).toEqual([])
      expect(await weak(page), `${hash} at ${width}`).toEqual([])
    }
  }
})

test('the box for a team stands at the top with all it asks, and at the foot again for one', async ({ page }) => {
  const wrong = await enter(page, '#/work')
  await what(page).fill('A book about the sea')
  const pickWho = async (name: string) => { await page.getByRole('combobox', { name: 'Who does it' }).click(); await page.getByRole('option', { name }).click() }
  await pickWho('A team, together')
  await expect(page.getByRole('button', { name: 'Make the plan' })).toBeInViewport({ ratio: 1 })
  await expect(what(page)).toBeFocused()
  await expect(page.locator('.wkf_')).toHaveCount(0)
  await pickWho('Whoever fits best')
  await expect(page.locator('.wkf_').getByRole('button', { name: 'Give it' })).toBeInViewport({ ratio: 1 })
  // what is said about it does not lie over the box
  await page.getByRole('button', { name: 'Give it' }).click()
  // once it has come up
  await expect.poll(async () => { const said = await page.locator('.cxt').boundingBox(), box = await page.locator('.wkf_ form').boundingBox(); return said!.y + said!.height - box!.y }).toBeLessThanOrEqual(0)
  // a second line makes the box higher, and both are seen
  await pickWho('A team, together')
  await what(page).fill('A book about the sea'); await what(page).press('Enter'); await page.keyboard.type('eight pages')
  expect(await what(page).evaluate((t: HTMLTextAreaElement) => [t.scrollTop, t.scrollHeight - t.clientHeight])).toEqual([0, 0])
  // after a project the box asks for a job again
  await what(page).press('Control+Enter')
  await expect(page).toHaveURL(/#\/projects\/\d+$/)
  await page.evaluate(() => { location.hash = '#/work' })
  await expect(page.locator('.body:not([inert]) .wkf_').getByRole('combobox', { name: 'Who does it' })).toContainText('Whoever fits best')
  expect(wrong).toEqual([])
})

test('agents that all stopped are one line with one press, and do not hide a question', async ({ page }) => {
  busy()
  await page.route('**/api/needs', async (r) => {
    const a = await r.fetch(), v = await a.json(), stopped = (id: number, name: string) => ({ kind: 'failed', what: 'stopped', level: 'danger', at: Date.now() - 60_000, text: 'Its program does not run.', name, id })
    const had = new Set(v.creatures.map((c: { id: number }) => c.id))
    for (const c of v.creatures) c.reasons.unshift(stopped(c.id, c.name))
    for (const [id, name] of [[3, 'Pip'], [4, 'Juno'], [5, 'Rook'], [6, 'Fern']] as const) if (!had.has(id)) v.creatures.push({ id, name, host: null, level: 'danger', at: 1, reasons: [stopped(id, name)] })
    await r.fulfill({ json: v })
  })
  const told: string[] = []
  await page.route('**/command', async (r) => { told.push(r.request().url()); await r.fulfill({ json: { ok: true } }) })
  await enter(page, '#/work')
  const waits = page.getByRole('region', { name: 'Waits for you' })
  const again = waits.getByRole('button', { name: /Start them again/ })
  await expect(again).toContainText(/\d agents have stopped/)
  await expect(waits.getByRole('link', { name: /Review the data model/ })).toBeVisible()
  await expect(waits.getByText('Its program does not run.')).toHaveCount(0)
  // together they are one thing to do, also in the number
  const menu = await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: /^Everything/ }).textContent()
  await expect(waits.getByRole('heading')).toHaveText(`Waits for you ${/\d+/.exec(menu!)![0]}`)
  await again.click()
  await expect.poll(() => told.length).toBeGreaterThan(3)
  // the page goes on asking while the house is closed after this
  await page.unrouteAll({ behavior: 'ignoreErrors' })
})

test('a list that can’t be read is named and the others stay, and a page of something in between is no answer', async ({ page }) => {
  busy()
  await page.route('**/api/jobs', (r) => r.fulfill({ status: 500, json: { ok: false, error: 'the jobs failed' } }))
  await enter(page, '#/work')
  await expect(page.getByText('The jobs can’t be shown just now.')).toBeVisible()
  await expect(page.locator('.pjc').filter({ hasText: 'Docs in German' })).toBeVisible()
  // once there they stay, also when they can't be asked for anew
  await page.unroute('**/api/jobs')
  const line = page.locator('.wjl').filter({ hasText: 'flaky tests' })
  await expect(line).toBeVisible({ timeout: 10_000 })
  const asked = page.waitForResponse((r) => r.url().endsWith('/api/jobs') && r.status() === 500)
  await page.route('**/api/jobs', (r) => r.fulfill({ status: 500, json: { ok: false, error: 'the jobs failed' } }))
  await asked; await page.waitForTimeout(200)
  await expect(line).toBeVisible()
  for (const at of ['jobs', 'team-projects']) await page.route(`**/api/${at}`, (r) => r.fulfill({ status: 200, contentType: 'text/html', body: '<h1>Sign in to the network</h1>' }))
  await page.reload()
  await expect(page.getByText('something else answers at its address', { exact: false })).toBeVisible()
})

test('a pasted text that does not fit is not cut without a word', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await enter(page, '#/work')
  const box = page.locator('#page > .body:not([inert]) textarea').first(), paste = async (n: number) => { await page.evaluate((n) => navigator.clipboard.writeText('w'.repeat(n)), n); await box.fill(''); await box.press('ControlOrMeta+v') }
  await paste(3000)
  await expect(box).toHaveValue('w'.repeat(3000))
  await expect(page.getByText('letters fit here')).toHaveCount(0)
  await paste(5000)
  await expect(page.getByText('Only 4,000 letters fit here. The end of what you pasted is missing.')).toBeVisible()
  await expect(box).toHaveValue('w'.repeat(4000))
})

test('a project with many waiting steps is one thing in the tab, its card says what they are, and no two numbers disagree', async ({ page }) => {
  const { id } = work.projects.create({ name: 'Paper boats', about: 'Boats', team: [1, 2, 3], lead: 1, most: 10, show: 'each' })
  work.step(1, 'plan', { project: id, gives: 'Boats', steps: ['Fold one', 'Paint one', 'Sail one', 'Sink one'].map((title, i) => ({ title, who: i % 2 ? 'Pip' : 'Moss', after: [] })) }); work.projects.start(id)
  work.step(2, 'hand_in', { project: id, step: 1, text: 'Folded.' }); work.step(3, 'hand_in', { project: id, step: 2, text: 'Painted.' })
  work.step(2, 'take', { project: id, step: 3 }); work.step(2, 'ask', { project: id, step: 3, text: 'Which pond?' })
  const wrong = await enter(page, '#/work')
  await expect(page.locator('.pjc').filter({ hasText: 'Paper boats' })).toContainText('1 question, 2 to look at')
  await expect(page.getByRole('navigation', { name: /^What you see of/ }).getByRole('link', { name: /^Work/ })).toHaveText('Work 1')
  // both results are one thing to look at, and the home of this test has one more thing that waits
  await expect(page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: /^Paper boats/ })).toContainText('2')
  await expect(page.getByRole('region', { name: 'Waits for you' }).getByRole('heading')).toHaveText('Waits for you 3')
  await expect(page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: /^Everything/ })).toHaveText('Everything, 3 waiting')
  expect(wrong).toEqual([])
})
