import { expect, test } from '@playwright/test'
import type { Kid, Run } from '../src/trials.ts'
import { demo, type Demo } from './fixtures/demo.ts'
import { base, cell, enter, lab, looksRight, MODEL, named, taker, type Any } from './fixtures/lab-page.ts'

let house: Demo
test.beforeAll(async () => { house = await demo() })
test.afterAll(async () => { await house.close() })

type Breed = Extract<Run, { kind: 'breed' }>
const kid = (n: number, round: number, points: number | null): Kid => ({ n, round, name: round ? null : ['Alba', 'Moss'][n]!, from: round ? [0, 1] : null, ...(round ? { thought: `I count twice, says ${n}.` } : {}), cells: named(3).map(() => (points === null ? null : { ...cell(5), points })), points, give: points === null ? null : 14 })
const POINTS = [[58, 66], [46, 55, 63, 71, 78], [57, 66, 74, 81, 80], [64, 72, 80, 87, 87]]
const breed = (n: number, o: Partial<Breed> = {}): Breed => { let k = 0; return { ...base(n), of: [1, 2], kind: 'breed', goal: 'Someone who checks every fact twice', want: 90, tests: named(3), children: 5, left: 0, helper: 'm1', most: 5, spent: 1.9, who: [taker(1, 'Alba'), taker(2, 'Moss')], kids: POINTS.flatMap((l, r) => l.map((p) => kid(k++, r, p))), won: null, ...o } }

test('nothing bred yet: the page says what it is for, and leads to the goal', async ({ page }) => {
  await lab(page)
  const wrong = await enter(page, house, '#/lab')
  await expect(page.getByText('Nothing was bred yet')).toBeVisible()
  await looksRight(page, 'lab-empty')
  await page.getByRole('link', { name: 'Say who you need' }).click()
  await expect(page.getByLabel('Who do you need?')).toBeVisible()
  expect(wrong).toEqual([])
})

test('each generation is seen, one is picked, and the best can be woken, mixed or given away', async ({ page }) => {
  const l = await lab(page, { runs: [breed(1)] })
  const wrong = await enter(page, house, '#/lab')
  await expect(page.getByRole('heading', { name: 'Someone who checks every fact twice' })).toBeVisible()
  await expect(page.getByText('The best so far has 87 of 100.')).toBeVisible()
  await page.getByRole('button', { name: 'No. 6, 1st children, 78 of 100' }).click()
  const side = page.getByRole('region', { name: 'The one you picked' })
  await expect(side).toContainText('No. 6')
  await expect(side).toContainText('from Alba and Moss')
  await expect(side.getByRole('link', { name: 'Wake this one' })).toHaveAttribute('href', '#/newborn/trial/000000000001/6')
  await expect(side.getByRole('link', { name: 'Give it away' })).toHaveAttribute('href', '/api/trials/000000000001/6/file')
  await looksRight(page, 'lab')
  await page.getByRole('button', { name: 'Breed the next ones' }).click()
  await expect.poll(() => l.sent.at(-1)).toEqual({ method: 'POST', path: '/000000000001/more', body: { rounds: 1, start: true } })
  await page.evaluate(() => { location.hash = '#/breed' })
  await expect(page.getByRole('heading', { name: 'Someone who checks every fact twice' })).toBeVisible()
  expect(wrong).toEqual([])
})

test('one reached the goal, after more generations than fit', async ({ page }) => {
  const r = breed(2, { most: null })
  for (let i = 0; i < 6; i++) r.kids.push(kid(r.kids.length, 4 + i, 80 + i))
  r.kids.push(kid(r.kids.length, 9, 93)); r.won = r.kids.length - 1
  await lab(page, { runs: [r] })
  await enter(page, house, '#/lab')
  await expect(page.getByText('reached 93 of 100. That is what you asked for.')).toBeVisible()
  await expect(page.getByText('9th', { exact: true })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Wake the best one' })).toHaveAttribute('href', `#/newborn/trial/000000000002/${r.won}`)
})

test('a goal in one’s own words, a plan for it, a test more, and the start with a limit', async ({ page }) => {
  const l = await lab(page, { models: [{ ...MODEL, money: { price: {} } }] }), plan = (state: 'running' | 'done'): Any => ({ ...base(5, { state }), at: Date.now(), kind: 'plan', goal: 'A calm writer', plan: state === 'done' ? { a: { creature: 1 }, b: { creature: 2 }, names: ['Alba', 'Moss'], why: 'Alba says when it isn’t sure. Moss writes everything down.', tests: ['source-1', 'kind-1'], wishes: ['Writes a short mail'] } : null }) as Any
  l.answer = (_m, path, b) => {
    if (path || !b.start) return null
    if (b.kind === 'plan') l.runs = [plan('running')]
    if (b.kind === 'write') { l.runs = [{ ...base(6), kind: 'write', wish: String(b.wish), test: 'own-1' } as Any, plan('done')]; l.own = [{ id: 'own-1', name: 'Short mails', about: '', own: true, tasks: 10, more: 10 }] }
    if (b.kind === 'breed') l.runs = [breed(7, { state: 'running', goal: String(b.goal), kids: [kid(0, 0, 58), kid(1, 0, null)] }), ...l.runs]
    return { ok: true, run: l.runs[0], estimate: l.estimate }
  }
  const wrong = await enter(page, house, '#/lab/new')
  await page.getByLabel('Who do you need?').fill('A calm writer')
  await page.getByRole('button', { name: 'Make a plan' }).click()
  await expect(page.getByText('All genes are looked through')).toBeVisible()
  l.runs = [plan('done')]
  await expect(page.getByText('Moss writes everything down.')).toBeVisible()
  await looksRight(page, 'lab-new')
  await page.getByRole('button', { name: 'Take out: Stays kind' }).click()
  await page.getByRole('button', { name: 'Write it' }).click()
  await expect(page.getByRole('button', { name: 'Take out: Short mails' })).toBeVisible()
  await page.getByRole('button', { name: 'Small, at most $2' }).click()
  await page.getByRole('button', { name: 'Start breeding' }).click()
  await page.locator('.jrp').getByRole('button', { name: 'Start breeding' }).click()
  await expect(page).toHaveURL(/#\/lab\/000000000007$/)
  expect(l.sent.at(-1)!.body).toEqual({ kind: 'breed', model: 'm1', goal: 'A calm writer', a: { creature: 1 }, b: { creature: 2 }, tests: ['source-1', 'own-1'], want: 90, children: 5, rounds: 20, most: 2, start: true })
  await expect(page.getByRole('button', { name: 'Stop it' })).toBeVisible()
  expect(wrong).toEqual([])
})
