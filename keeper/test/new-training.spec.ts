// Drafts in training: the first page of the lab, the tab of a draft, one task, the choice between two works in Talk, and the one yes.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import { demo, type Demo } from './fixtures/demo.ts'
import { change, enter, fits, unreadable } from './fixtures/new-house.ts'
import { voices } from './fixtures/voices.ts'
import { workIn } from './fixtures/work.ts'

let house: Demo, work: ReturnType<typeof workIn>
const NAMES: [string, string, string][] = [['Assay', 'You are Assay. You test other agents.', 'Work out every total yourself.'], ['Vista', 'You are Vista. You make short films.', 'Show one thing at a time.'], ['Quill', 'You are Quill. You write scripts.', 'Begin with the end.'], ['Juno', 'You are Juno. You check results.', 'Read it twice.']]
test.beforeAll(async () => {
  house = await demo(); work = workIn(house)
  // the lab has shown two works of this draft, and waits for the choice
  const pick = { id: 'aabbccdd', brief: 'Twelve seconds that sell an umbrella.', a: 'own', at: Date.now() }
  writeFileSync(join(house.keeperData, 'trainings.json'), JSON.stringify({ v: 1, limits: { atOnce: 2, plan: 25, heat: 78 }, used: { day: '', week: 0, questions: 0 }, news: [], lines: [{ id: 'b'.repeat(12), by: 3, life: 1, name: 'Vista', skill: 'It makes short films.', versions: [{ n: 1, mark: 'x', genome: 'x', at: Date.now(), state: 'done', note: '', added: [], removed: [], picks: [pick] }] }] }))
  for (const [name, self, skill] of NAMES) work.says(3, `Here is ${name}.`, [{ name: `${name}.genome`, text: JSON.stringify({ format: 'evoflock-genome', v: 1, name, made: 1, day: null, generation: 1, genes: { self, skills: [{ text: skill, strength: 0.7, valence: 0 }] } }) }])
})
test.afterAll(async () => { await house.close() })

const NOW = Date.now(), MIN = 60_000, m = (s: string) => [...s].map((c) => (c === '1' ? 1 : c === '0' ? 0 : null))
const line = (id: string, name: string, versions: object[], x: object = {}) => ({ id: id.repeat(12), by: 3, life: 1, name, skill: 'It finds what is wrong in a table, and says where.', test: 'x', versions, trainer: 'Pip', category: 'other', ...x })
const v = (n: number, own: string, alone: string, word: string, x: object = {}) => ({ n, mark: 'x', genome: 'x', at: NOW - (9 - n) * 60 * MIN, state: 'done', note: '', added: [], removed: [], run: `r${n}`, doneAt: NOW - (9 - n) * 50 * MIN, own: m(own), alone: m(alone), against: { word }, ...x })
const ALONE = '11110111011010110100', ASKED = Array.from({ length: 20 }, (_, i) => (i === 3 ? 'One sum in this film budget is wrong. Find it, and say by how much.' : `Which row of table ${i + 1} does not add up?`))
const TRAINING = {
  ok: true, limits: { atOnce: 2, plan: 25, heat: 78 }, paused: false, holds: null, warmth: 71.6, used: 9, until: new Date(NOW).setHours(24, 0, 0, 0),
  lines: [
    line('a', 'Assay', [v(1, '01010101010101010100', ALONE, 'worse', { note: 'The first try.' }), v(2, '11110101011101010110', ALONE, 'about the same', { added: ['Say how sure you are.'] }), v(3, '11110111011111110110', ALONE, 'about the same', { added: ['Look for what is missing, not only for what is wrong.'], removed: ['Be brief.'] }), { ...v(4, '', '', ''), own: undefined, alone: undefined, doneAt: undefined, state: 'runs', added: ['Work out every total yourself before you believe one.'] }],
      { now: { doing: 'own', done: 3, of: 30, task: ASKED[3], own: m('110').concat(Array(17).fill(null)), alone: m(ALONE), since: NOW - 4 * MIN }, tests: { name: 'Exam', asked: 20 } }),
    line('b', 'Vista', [{ ...v(1, '', '', ''), own: undefined, alone: undefined, run: undefined, state: 'waits', picks: [{ id: 'aabbccdd', brief: 'Twelve seconds that sell an umbrella.', a: 'own', at: NOW }] }], { category: 'pictures' }),
    line('c', 'Quill', [v(1, '11111111111111011111', '01010101010101010100', 'better')], { category: 'writing' }),
  ],
}
const cell = (s: string) => ({ scores: m(s), said: m(s).map((x, i) => (x === null ? null : `Row ${i + 2} is wrong.`)), why: m(s).map((x) => (x === null ? null : x ? 'That is the row.' : 'That row adds up.')) })
const RUN = { ok: true, run: { id: 'r4', kind: 'measure', at: NOW, state: 'running', asked: ASKED, practised: [], own: null, alone: cell(ALONE), practice: null, tests: [], who: [], step: { done: 3, total: 30, say: '' }, now: { doing: 'own', asked: ASKED, ...cell('110'.padEnd(20, '-')) } } }
async function shot(page: Page, name: string) { if (process.env.PICS) await page.screenshot({ path: `${process.env.PICS}/${name}.png` }) }
const here = (page: Page) => page.locator('#page > .body:last-child')
async function mocked(page: Page, t: object = TRAINING) { await change(page, '/training', () => t); await page.route('**/api/trials/r4', (r) => r.fulfill({ json: RUN })) }

for (const [w, h, theme] of [[1440, 900, 'dark'], [390, 844, 'light']] as const) test(`the lab says who is trained right now, and how each draft stands against the model alone, ${w} wide`, async ({ page }) => {
  await mocked(page)
  const wrong = await enter(page, house.base, '#/untried', { width: w, height: h, theme }), p = here(page)
  await expect(p.getByText('Pip trains two drafts. One is at work now, one waits its turn.')).toBeVisible()
  const live = p.getByRole('region', { name: 'Assay, at work' })
  await expect(live).toContainText(/version 4, by Pip\s*Task 4 of 20/)
  await expect(live).toContainText('One sum in this film budget is wrong.')
  await expect(live.getByRole('img')).toHaveCount(2)
  await expect(live).toContainText('Takes the tasks that count, for 4 min now')
  const rows = p.getByRole('list', { name: 'Drafts' }).getByRole('listitem')
  await expect(rows).toHaveCount(4)
  await expect(rows.filter({ hasText: 'Quill' })).toContainText(/19 of 20\s*Better\s*alone 9/)
  await expect(rows.filter({ hasText: 'Assay' })).toContainText(/16 of 20\s*Too close to call\s*alone 13/)
  await expect(rows.filter({ hasText: 'Vista' }).getByRole('link', { name: 'Choose in Talk' })).toBeVisible()
  await expect(rows.filter({ hasText: 'Juno' })).toContainText('Not measured here')
  await expect(p.getByRole('button', { name: '72 °C, at most 2 at once, 36% of today’s part of your plan used' })).toBeVisible()
  await shot(page, `lab-${w}`)
  await fits(page)
  expect(await unreadable(page)).toEqual([])
  await live.getByRole('link', { name: 'Watch Assay' }).click()
  await expect(page).toHaveURL(/#\/draft\/[0-9a-f]{16}\/training$/)
  await expect(here(page).getByRole('heading', { name: 'Tasks done right, of 20' })).toBeVisible()
  await expect(here(page).getByRole('img', { name: /Version 1: 9 of 20, Version 2: 13 of 20, Version 3: 16 of 20\. The model alone: 13 of 20/ })).toBeVisible()
  await expect(here(page).getByRole('region').or(here(page).locator('.dt-wh'))).toContainText(/Version 3\s*16, up from 13/)
  await expect(here(page).locator('.dt-wh')).toContainText('Taken out Be brief.')
  await shot(page, `draft-${w}`)
  await fits(page)
  expect(await unreadable(page)).toEqual([])
  const third = here(page).getByRole('row', { name: /table 3 / })
  await expect(third).toContainText('That row adds up.')
  await third.scrollIntoViewIfNeeded()
  await shot(page, `rows-${w}`)
  // a link by its name, for whoever uses no mouse, and a click anywhere in the row opens it
  await third.getByRole('link', { name: 'Which row of table 3 does not add up?' }).focus()
  await page.keyboard.press('Shift+Tab'); await page.keyboard.press('Tab')
  await shot(page, `focus-${w}`)
  await page.keyboard.press('Enter')
  await expect(here(page).getByRole('heading', { name: 'Task 3 of 20' })).toBeVisible()
  await page.goBack()
  const box = (await third.boundingBox())!
  await third.click({ position: { x: box.width - 6, y: box.height / 2 } })
  await expect(here(page).getByRole('heading', { name: 'Task 3 of 20' })).toBeVisible()
  await expect(here(page)).toContainText('Which row of table 3 does not add up?')
  await expect(here(page)).toContainText('That row adds up.')
  await shot(page, `task-${w}`)
  await fits(page)
  expect(await unreadable(page)).toEqual([])
  expect(wrong).toEqual([])
})

test('all training can be held, stopped for one draft, and given other limits; the menu shows who is at work', async ({ page }) => {
  const sent: [string, string, unknown][] = []
  await mocked(page)
  await page.route('**/api/training**', async (r) => { if (r.request().method() === 'GET') return r.fallback(); const b = r.request().postDataJSON(); sent.push([r.request().method(), new URL(r.request().url()).pathname, b]); await r.fulfill({ json: { ok: true, limits: { ...TRAINING.limits, ...b?.limits } } }) })
  await enter(page, house.base, '#/untried', { width: 1440, height: 900 })
  await expect(page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: /^Assay\s*, a draft, in training/ })).toBeVisible()
  await here(page).getByRole('button', { name: 'Pause all' }).click()
  await here(page).getByRole('button', { name: /at most 2 at once/ }).click()
  const box = page.getByRole('dialog', { name: 'Limits of training' })
  await box.getByRole('combobox', { name: /^At once/ }).click()
  await page.getByRole('option', { name: '1', exact: true }).click()
  await box.getByRole('button', { name: 'Keep them' }).click()
  await expect(box).toHaveCount(0)
  await here(page).getByRole('link', { name: 'Watch Assay' }).click()
  await here(page).getByRole('button', { name: 'Stop training' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Stop training' }).click()
  await expect.poll(() => sent).toEqual([['PUT', '/api/training', { paused: true }], ['PUT', '/api/training', { limits: { atOnce: 1, plan: 25, heat: 78 } }], ['POST', '/api/training/aaaaaaaaaaaa/stop', {}]])
})

test('with no draft yet the lab names one who can write it, and the chat opens with what it is about', async ({ page }) => {
  await mocked(page, { ...TRAINING, lines: [] }); await change(page, '/drafts', () => ({ ok: true, drafts: [], away: [], broken: [] }))
  await enter(page, house.base, '#/untried', { width: 1280, height: 860 })
  await expect(here(page).getByRole('heading', { name: 'No drafts' })).toBeVisible()
  await here(page).getByRole('button', { name: /^Ask \w+ to write one$/ }).click()
  await expect(page.getByLabel('Your words')).toBeFocused()
  await expect(page.locator('.ldc')).toContainText('A draft of a new agent')
  await shot(page, 'lab-no-drafts')
  await page.evaluate(() => { location.hash = '#/untried' })
  await here(page).getByRole('link', { name: 'bring a file' }).click()
  await expect(here(page).getByText('Drop a .genome file here')).toBeVisible()
})

test('a draft that nobody trains yet is given to the agent that wrote it, in Talk', async ({ page }) => {
  await enter(page, house.base, '#/untried', { width: 1440, height: 900 })
  await here(page).getByRole('button', { name: 'Train Juno' }).click()
  const box = page.getByRole('dialog', { name: 'Train Juno' })
  await expect(box.getByLabel('What it has to be good at')).toHaveValue('You check results.')
  await box.getByLabel('What it has to be good at').fill('It finds a wrong sum.')
  await shot(page, 'ask')
  await box.getByRole('button', { name: 'Ask Pip' }).click()
  await expect(page.getByText('Pip has it. You see here how it goes.')).toBeVisible()
  await expect.poll(() => page.evaluate(async () => { const { rooms } = await (await fetch('/api/chat')).json(), id = rooms.find((r: { kind: string; creature: number }) => r.kind === 'one' && r.creature === 3).id; return (await (await fetch(`/api/chat/rooms/${id}/messages`)).json()).messages.at(-1).text })).toBe('Train your draft “Juno” in the lab with train_draft. It has to be good at this: It finds a wrong sum.')
})

test('two films stand side by side in Talk, once, and whose is whose is said after the choice', async ({ page }) => {
  const film = (name: string) => readFileSync(join(import.meta.dirname, 'fixtures', name))
  voices(house).question(3, 'Which is better? “Twelve seconds that sell an umbrella.”', [{ text: 'A is better', name: 'A.mp4', data: film('film-a.mp4') }, { text: 'B is better', name: 'B.mp4', data: film('film-b.mp4') }, { text: 'Both the same' }, { text: 'Neither is good' }], { about: 'Training Vista', which: 'aabbccdd' })
  const wrong = await enter(page, house.base, '#/untried', { width: 1440, height: 900 })
  await here(page).getByRole('link', { name: 'Choose in Talk' }).click()
  const card = here(page).getByRole('article').filter({ hasText: 'Which is better?' })
  await expect(card.locator('video')).toHaveCount(2)
  await expect(card).toContainText('You learn whose it was after you choose')
  // the talk has one line about it
  await expect(here(page).locator('.tnc')).toHaveCount(1)
  await expect(card.getByText('Twelve seconds that sell an umbrella.')).toHaveCount(1)
  await shot(page, 'films')
  await card.getByRole('button', { name: 'B is better' }).click()
  await expect(here(page).getByText('You chose the one by the model alone. The other was by Vista, version 1.')).toBeVisible({ timeout: 15_000 })
  await shot(page, 'chosen')
  expect(wrong).toEqual([])
})

test('the one yes to training stands in Talk with its limits, and one press gives it', async ({ page }) => {
  expect((await house.steward().handle({ do: 'access-right-ask', creature: 2, act: 'lab:train', on: ['lab:drafts'], named: '', why: 'So that you can watch how they get better.' } as never)).ok).toBe(true)
  await enter(page, house.base, '#/needs/yes', { width: 1440, height: 900 })
  const card = here(page).getByRole('article').filter({ hasText: 'wants to train its drafts in the lab' })
  await expect(card).toContainText(/At once\s*2\s*Of your plan, at most\s*a quarter of a day\s*Waits when the computer is hotter than\s*78 °C/)
  await shot(page, 'yes')
  await expect(card.getByRole('button', { name: 'Allow' })).toHaveCount(0)
  await card.getByRole('button', { name: 'Yes, let it train' }).click()
  await expect(card).toHaveCount(0)
  expect((await house.steward().handle({ do: 'access-grid' })).access!.grid!.grants.map((g) => g.act)).toEqual(['lab:train'])
})

test('a score of something that was cut off stands there as one that does not count, and is no point of the line', async ({ page }) => {
  const l = TRAINING.lines[0]!, [one, two, three] = l.versions as object[]
  await mocked(page, { ...TRAINING, lines: [{ ...l, now: undefined, versions: [{ ...one, past: true, whole: false }, two, three] }] })
  await enter(page, house.base, '#/untried', { width: 1440, height: 900 })
  await here(page).getByRole('listitem').filter({ hasText: 'Assay' }).getByRole('link').first().click()
  await expect(here(page).locator('.dt-wh')).toContainText(/Version 1\s*9, does not count\s*The lab had cut off a part/)
  await expect(here(page).locator('.dt-wh')).toContainText(/Version 2\s*13\s*Added/)
  await expect(here(page).getByRole('img', { name: /^Version 2: 13 of 20, Version 3: 16 of 20\./ })).toBeVisible()
})

test('how sure a result is: task by task, in one sentence, and measured again with a press', async ({ page }) => {
  const q = TRAINING.lines[2]!, sent: string[] = [], one = { ...(q.versions as object[])[0], own: m('11110101011101010110'), alone: m(ALONE), against: { word: 'about the same' }, sure: { own: 2, alone: 2, both: 11, neither: 5, says: 'Not clear yet. At least 40 more answers are needed to settle it.', more: 40 } }
  let l: object = { ...q, versions: [one], tried: { right: 6, of: 10 } }
  await page.route('**/api/training/**', async (r) => { sent.push(new URL(r.request().url()).pathname); l = { ...q, hardly: true, tried: { right: 9, of: 10 }, versions: [{ ...one, rounds: 2, own: m('11110101011101010110'.repeat(2)), alone: m(ALONE + ALONE), sure: { own: 4, alone: 4, both: 22, neither: 10, says: 'No difference so far between the draft and the model alone.', more: null } }] }; await r.fulfill({ json: { ok: true, line: l } }) })
  await mocked(page); await change(page, '/training', () => ({ ...TRAINING, lines: [l] }))
  await page.route('**/api/trials/r1', (r) => r.fulfill({ json: { ok: true, run: { ...RUN.run, id: 'r1', state: 'done', now: undefined, own: cell('11110101011101010110') } } }))
  const wrong = await enter(page, house.base, '#/untried', { width: 1440, height: 900 }), p = here(page)
  await p.getByRole('listitem').filter({ hasText: 'Quill' }).getByRole('link').first().click()
  await expect(p).toContainText('Before Quill was measured, the model alone tried 10 other tasks of this exam and had 6 right.')
  await expect(p).not.toContainText('A draft will hardly help here')
  await expect(p).toContainText('13 against 13. Not clear yet. At least 40 more answers are needed to settle it.')
  await expect(p.locator('.dt-fo')).toContainText(/Only Quill right\s*2\s*Only the model alone\s*2\s*Both\s*11\s*Neither\s*5/)
  await shot(page, 'sure-1440')
  await p.getByRole('button', { name: 'Measure again' }).click()
  await expect(p).toContainText('26 against 26, of 40 answers each in 2 rounds. No difference so far')
  expect(sent).toEqual(['/api/training/cccccccccccc/again'])
  await expect(p).toContainText('The model alone can already do this. A draft will hardly help here.')
  await expect(p).toContainText('The answers of the first of 2 rounds.')
  await expect(p.getByRole('img', { name: /^Version 1: 13 of 20\. The model alone: 13 of 20/ })).toBeVisible()
  await shot(page, 'rounds-1440')
  await fits(page); expect(await unreadable(page)).toEqual([])
  await page.setViewportSize({ width: 390, height: 844 })
  await p.locator('.dt-ag').scrollIntoViewIfNeeded()
  await shot(page, 'rounds-390')
  await fits(page)
  await page.goto(`${house.base}/#/untried`)
  await expect(p.getByRole('listitem').filter({ hasText: 'Quill' })).toContainText(/2 rounds\s*26 of 40/)
  expect(wrong).toEqual([])
})

test('when the lab has used its part of the plan, the page says when training goes on, once at the top and on each draft that waits', async ({ page }) => {
  const until = Date.now() + 2 * 60 * MIN, waits = (id: string, name: string) => line(id, name, [{ ...v(1, '', '', ''), own: undefined, alone: undefined, run: undefined, state: 'waits', until, why: 'The lab has used its part of the plan, and leaves the rest to the agents. It goes on by itself from 14:00.' }])
  await mocked(page, { ...TRAINING, shut: until, lines: [waits('a', 'Assay'), waits('c', 'Quill')] })
  const wrong = await enter(page, house.base, '#/untried', { width: 1440, height: 900 }), clock = await page.evaluate((t) => new Date(t).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }), until)
  await expect(here(page).getByText(`Training goes on by itself at ${clock}.`)).toHaveCount(1)
  await expect(here(page).getByText(`It goes on at ${clock}`)).toHaveCount(2)
  await shot(page, 'lab-shut')
  expect(wrong).toEqual([])
})
