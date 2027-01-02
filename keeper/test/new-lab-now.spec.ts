// Now, the first page of the lab: one card for each thing that goes on, with how it stands, and the blind choice made on the spot.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import type { Run } from '../src/trials.ts'
import { demo, type Demo } from './fixtures/demo.ts'
import { base, benchRun, cell, lab, named, taker, testRun } from './fixtures/lab-page.ts'
import { lisbon, tries } from './fixtures/lab-tries.ts'
import { change, enter, fits, unreadable } from './fixtures/new-house.ts'
import { voices } from './fixtures/voices.ts'
import { workIn } from './fixtures/work.ts'

let house: Demo
const NOW = Date.now(), MIN = 60_000, BRIEF = 'Rain on a window, in ten seconds.', film = (name: string) => readFileSync(join(import.meta.dirname, 'fixtures', name))
test.beforeAll(async () => {
  house = await demo()
  const work = { id: 'aabbccdd', brief: BRIEF, at: NOW, first: 'own', a: 'alone', own: { ms: 1 }, alone: { ms: 1 }, state: 'asks' }
  writeFileSync(join(house.keeperData, 'trainings.json'), JSON.stringify({ v: 1, limits: { atOnce: 2, plan: 25, heat: 78 }, used: { day: '', week: 0, questions: 0 }, news: [], lines: [{ id: 'b'.repeat(12), by: 3, life: 1, name: 'Vista', skill: 'It makes films of ten seconds that show one thing.', work: { kind: 'film', pairs: 3, minutes: 15, programs: ['tools/blender'] }, versions: [{ n: 1, mark: 'x', genome: 'x', at: NOW, state: 'done', doneAt: NOW, note: '', added: [], removed: [], want: 3, works: [work] }] }] }))
  for (const name of ['Assay', 'Vista']) workIn(house).says(3, `Here is ${name}.`, [{ name: `${name}.genome`, text: JSON.stringify({ format: 'evoflock-genome', v: 1, name, made: 1, day: null, generation: 1, genes: { self: `You are ${name}.`, skills: [{ text: 'Show one thing at a time.', strength: 0.7, valence: 0 }] } }) }])
  voices(house).pair(3, { text: `Which is better? “${BRIEF}”`, answers: ['A is better', 'B is better', 'Both the same', 'Neither is good'], files: [{ name: 'A.mp4', data: film('film-a.mp4') }, { name: 'B.mp4', data: film('film-b.mp4') }], brief: { about: 'Training Vista', which: 'aabbccdd', pair: { n: 1, of: 3, minutes: 15, programs: ['ffmpeg', 'blender'], off: [null, null] } } })
})
test.afterAll(async () => { await house.close() })

const m = (s: string) => [...s].map((c) => (c === '1' ? 1 : c === '0' ? 0 : null)), ALONE = '11110111011010110100'
const v = (n: number, own: string, word: string, x: object = {}) => ({ n, mark: 'x', genome: 'x', at: NOW - (9 - n) * 60 * MIN, state: 'done', note: '', added: [], removed: [], doneAt: NOW, own: m(own), alone: m(ALONE), against: { word }, ...x })
const ASSAY = { id: 'a'.repeat(12), by: 3, life: 1, name: 'Assay', skill: 'It finds what is wrong in a table, and says where.', trainer: 'Pip', category: 'other', tests: { name: 'Exam', asked: 20 },
  versions: [v(1, '01010101010101010100', 'worse'), v(2, '11110101011101010110', 'about the same'), v(3, '11110111011111110111', 'better'), { ...v(4, '', ''), own: undefined, alone: undefined, state: 'runs', note: 'Working out every total first should help.' }],
  now: { doing: 'own', done: 3, of: 30, task: 'One sum in this film budget is wrong. Find it.', own: [...m('110'), ...Array(17).fill(null)], alone: m(ALONE), since: NOW - 4 * MIN } }
/** Assay at work, put before the draft whose choice waits in the house itself. */
const training = (page: Page) => change(page, '/training', (b) => ({ ...b, used: 9, lines: [ASSAY, ...(b.lines ?? [])] }))
type Breed = Extract<Run, { kind: 'breed' }>
const kid = (n: number, round: number, points: number | null): Breed['kids'][number] => ({ n, round, name: round ? null : ['Alba', 'Moss'][n]!, from: round ? [0, 1] : null, cells: [], points, give: 4 })
const breed = (o: Partial<Breed> = {}): Breed => ({ ...base(7), of: [1, 2], kind: 'breed', goal: 'Someone who checks every fact twice', want: 90, tests: named(3), children: 2, left: 0, helper: 'm1', most: 5, spent: 1.9, who: [taker(1, 'Alba'), taker(2, 'Moss')], kids: [kid(0, 0, 58), kid(1, 0, 64), kid(2, 1, 71), kid(3, 1, 60), kid(4, 2, 82), kid(5, 2, null)], won: null, state: 'running', step: { done: 40, total: 90, say: 'They take the tests.' }, ...o }) as Breed
const here = (page: Page) => page.locator('#page > .body:last-child')
async function shot(page: Page, name: string) { if (process.env.PICS) await page.screenshot({ path: `${process.env.PICS}/${name}.png`, fullPage: true }) }
/** What cannot be read, but for the player and the dark tag on it, which lie on a film. */
async function bad(page: Page): Promise<string[]> { const show = (on: boolean) => page.locator('.vpl, .k-tag').evaluateAll((l, x) => { for (const e of l) (e as HTMLElement).style.display = x ? '' : 'none' }, on); await show(false); const l = await unreadable(page); await show(true); return l }

for (const [width, height, theme] of [[1440, 1300, 'dark'], [1440, 1300, 'light'], [390, 844, 'dark']] as const) test(`everything that goes on stands as a card that shows how it is going, ${width} wide, ${theme}`, async ({ page }) => {
  await training(page); await lab(page, { runs: [benchRun(9), breed()] }); await tries(page, { list: [lisbon({ state: 'running', rounds: 2 })] })
  const wrong = await enter(page, house.base, '#/lab-now', { width, height, theme }), p = here(page), at = (name: string | RegExp) => p.getByRole('region', { name })
  await expect(p).toContainText('One training runs, one goal is bred for, an experiment runs, one choice waits for you')
  const t = at('Assay, at work')
  await expect(t).toContainText('version 4, by Pip'); await expect(t).toContainText('Task 4 of 20')
  await expect(t).toContainText(/Version 3\s*17 of 20\s*4 more than the model alone/)
  await expect(t).toContainText(/Now\s*2 of 3\s*the model alone had 3 of these/)
  await expect(t).toContainText('Working out every total first should help.')
  await expect(t.getByRole('img', { name: /^Version 1: 9 of 20, the model alone 13\. Version 2: 13 of 20/ })).toBeVisible()
  await expect(t.getByRole('img', { name: '2 of 20 tasks right, 3 done' })).toBeVisible()
  const c = at('Vista, a choice for you')
  await expect(c.locator('video')).toHaveCount(2); await expect(c).toContainText(BRIEF)
  expect(await c.innerText()).not.toMatch(/by Vista/)
  await expect(at(/^Benchmark /)).toContainText(/Alba, \d+ of 100/); await expect(at(/^Benchmark /)).toContainText(/points over the model alone, give or take/)
  await expect(at(/^Breeding/)).toContainText(/Best so far\s*82 of 100\s*your goal is 90/); await expect(at(/^Breeding/)).toContainText(/Over its parents\s*18\s*points, the best parent has 64/)
  await expect(at(/^Experiment/)).toContainText('Round 2, at most 5')
  await shot(page, `now-${width}-${theme}`)
  await fits(page); expect(await bad(page)).toEqual([]); expect(wrong).toEqual([])
})

test('the page is honest when nothing was tried, and in a house that knows less', async ({ page }) => {
  await change(page, '/training', () => ({ ok: true, lines: [], limits: { atOnce: 2, plan: 25, heat: 78 }, used: 0 })); await lab(page)
  await page.route('**/api/experiments', (r) => r.fulfill({ status: 404, json: { ok: false, error: 'no such address' } }))
  await enter(page, house.base, '#/lab-now')
  await expect(here(page)).toContainText('Nothing was tried here yet'); await expect(here(page)).toContainText('Nothing runs right now')
  await expect(here(page).getByRole('link', { name: 'Train a draft' })).toBeVisible()
  await shot(page, 'now-empty')
})

test('what is over stays with what came of it, and a practice that waits leads to its decision', async ({ page }) => {
  const practice = { ...base(8), kind: 'train', state: 'done', tests: named(1), who: [taker(1, 'Alba')], trainer: 'm1', goal: 9, left: 0, rounds: [], lessons: [], tries: [], fresh: null, tasks: 10, result: { right: 8, of: 10, before: 5 }, waits: true }
  await change(page, '/training', (b) => ({ ...b, lines: [] })); await lab(page, { runs: [practice as never, breed({ state: 'done', won: 4, kids: [kid(0, 0, 58), kid(1, 0, 64), kid(4, 1, 92)] })] }); await tries(page, { list: [lisbon()] })
  await enter(page, house.base, '#/lab-now')
  const p = here(page)
  await expect(p.getByRole('region', { name: /^Alba:/ })).toContainText(/8 of 10\s*3 more than before/)
  await expect(p.getByRole('region', { name: /^Alba:/ }).getByRole('link', { name: 'Look, and decide' })).toHaveAttribute('href', /#\/train\//)
  await expect(p.getByRole('region', { name: /^Breeding/ }).getByRole('link', { name: 'Wake the best one' })).toHaveAttribute('href', /#\/newborn\/trial\/.*\/4$/)
  await expect(p.getByRole('region', { name: /^Experiment/ })).toContainText(/A, Moss leads\s*2 of 2\s*what you asked for, better/)
  await shot(page, 'now-over'); await fits(page); expect(await bad(page)).toEqual([])
})

test('the choice is made on the card, and only then it says whose it was', async ({ page }) => {
  await training(page); await lab(page); await tries(page)
  const wrong = await enter(page, house.base, '#/lab-now'), c = here(page).getByRole('region', { name: 'Vista, a choice for you' })
  await expect(c.getByRole('link', { name: 'Say why in Talk' })).toHaveAttribute('href', /#\/talk\/\d+\/k\d+$/)
  await c.getByRole('button', { name: 'B is better' }).click()
  await expect(page.getByText('You chose the one by Vista, version 1. The other was by the model alone.')).toBeVisible({ timeout: 15_000 })
  await expect(c).toHaveCount(0)
  expect(wrong).toEqual([])
})

test('tests that are taken stand there too, with who is done', async ({ page }) => {
  await change(page, '/training', (b) => ({ ...b, lines: [] }))
  const cells = [[9, 9, 5, 9, 3, 8], [5, null, null, null, null, null]].map((l) => l.map((x) => (x === null ? null : cell(x))))
  await lab(page, { runs: [testRun(3, { state: 'running', who: [taker(1, 'Alba'), taker(2, 'Moss')], cells, step: { done: 70, total: 120, say: 'They take the tests.' } })] })
  await enter(page, house.base, '#/lab-now')
  const card = here(page).getByRole('region', { name: 'Tests: Alba, Moss' })
  await expect(here(page)).toContainText('Tests are taken')
  await expect(card).toContainText('70 of 120'); await expect(card).toContainText(/Alba\s*3 of 6\s*tests it is good at/); await expect(card).toContainText('1 of 2 are done')
  await expect(card.getByRole('link', { name: 'Watch it' })).toHaveAttribute('href', '#/tests')
  await shot(page, 'now-tests'); await fits(page); expect(await bad(page)).toEqual([])
})
