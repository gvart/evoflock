import { expect, test, type Page } from '@playwright/test'
import type { Training } from '../src/trials.ts'
import { demo, type Demo } from './fixtures/demo.ts'
import { base, benchRun, enter, lab, looksRight, named, taker } from './fixtures/lab-page.ts'

let house: Demo
test.beforeAll(async () => { house = await demo() })
test.afterAll(async () => { await house.close() })

const FILE = 'aaaaaaaaaaaa', RUN = '000000000005'
const json = (v: unknown, status = 200) => ({ status, contentType: 'application/json', body: JSON.stringify(v) })
const lamps = (right: number) => Array.from({ length: 10 }, (_, i) => ({ ask: `Question ${i + 1}?`, said: `Answer ${i + 1}.`, right: i < right, why: null }))
const shown = (right: number, w: string[]) => ({ right, of: 10, points: right * 9, give: 20, tasks: lamps(right), with: w })
/** A practice apart from anyone living: of Alba as she is now, or of whoever `who` is. */
const apart = (o: Partial<Training> = {}): Training => ({ ...base(5), kind: 'train', tests: named(2).slice(1), who: [taker(1, 'Alba')], trainer: 'm1', apart: true, goal: 9, left: 0, tasks: 10, of: [1],
  rounds: [shown(4, []), shown(8, ['a', 'b'])], tries: [], lessons: [{ id: 'a', text: 'Write where it comes from next to every number.', round: 1, up: 3 }, { id: 'b', text: 'Ask before guessing.', round: 1, up: 1 }], fresh: null, result: { right: 8, of: 10, before: 4 }, waits: false, ...o }) as Training
const card = (o: Record<string, unknown> = {}) => ({ id: FILE, at: Date.now(), name: 'Alba', about: null, made: Date.now(), day: null, generation: 1, genes: { skills: 3 }, signer: null, odd: 0, grown: RUN, ...o })
/** What the house has beside the lab: the files that lie here, and the account on evoflock.com. */
async function around(page: Page, o: { genomes?: unknown[]; account?: unknown; mine?: unknown[]; people?: unknown[] } = {}) {
  const w = { genomes: o.genomes ?? [], sent: [] as { path: string; body: unknown }[] }
  await page.route('**/api/genomes', (r) => r.fulfill(json({ genomes: w.genomes })))
  await page.route('**/api/genomes/*/give**', (r) => { w.sent.push({ path: new URL(r.request().url()).search, body: null }); return r.fulfill(json({ genome: { format: 'evoflock-genome', v: 1, name: 'Alba', genes: {}, signed: { key: 'k', sig: 's' } } })) })
  await page.route('**/api/evoflock', (r) => r.fulfill(json(o.account ?? { state: 'in', username: 'ada', page: null, since: 1 })))
  await page.route('**/api/evoflock/mine', (r) => r.fulfill(json({ agents: o.mine ?? [{ name: 'Alba', slug: 'alba', latest: 3, page: 'https://evoflock.com/@ada/alba', downloads: 318, stars: { stars: 4.6, from: 41 } }] })))
  await page.route('**/api/evoflock/share**', (r) => { w.sent.push({ path: new URL(r.request().url()).search, body: r.request().postDataJSON() }); return r.fulfill(json({ review: 'https://evoflock.com/review/1' })) })
  if (o.people) await page.route('**/api/family', (r) => r.fulfill(json({ people: o.people })))
  return w
}

test('a new version of one who lives: start from now, practise apart, keep the habits, measure, and share it as the next version', async ({ page }) => {
  const l = await lab(page), w = await around(page)
  const wrong = await enter(page, house, '#/version/new/1')
  await expect(page.getByRole('heading', { name: /New version of Alba/ })).toBeVisible()
  await expect(page.getByRole('radio', { name: /As it is now/ })).toHaveAttribute('aria-checked', 'true')
  await expect(page.getByText('Alba, version 3')).toBeVisible()
  await expect(page.getByText('Nobody is woken for this')).toBeVisible()
  await looksRight(page, 'version')
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.getByRole('button', { name: 'Go on to training' }).click()
  await expect(page.getByRole('button', { name: 'Go on to release' })).toBeDisabled()
  l.answer = (m, path, b) => { if (m !== 'POST' || path || !b.start) return null; l.runs = [apart({ state: 'running', result: null, rounds: [], lessons: [] })]; return { ok: true, run: l.runs[0] } }
  await page.getByRole('button', { name: 'Start the practice' }).click()
  await expect(page.getByText('Practising')).toBeVisible()
  expect(l.sent.at(-1)!.body).toEqual({ kind: 'train', model: 'm1', test: l.sent.at(-1)!.body.test, who: { creature: 1 }, apart: true, start: true })
  // it is over: the habits to choose from, and nothing is in anybody before a yes
  l.runs = [apart()]
  await expect(page.getByText('“Ask before guessing.”')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Keep these 2 habits' })).toBeVisible()
  l.answer = (m, path) => { if (m !== 'POST' || path !== `/${RUN}/keep`) return null; l.runs = [apart({ kept: `genome@${FILE}` })]; w.genomes = [card()]; return { ok: true, genome: FILE } }
  await page.getByRole('button', { name: 'Keep these 2 habits' }).click()
  await expect(page.getByText('Kept so far')).toBeVisible()
  // the benchmark takes the file that grew here
  l.answer = (m, path, b) => (m === 'POST' && !path && b.start ? { ok: true } : null)
  await page.getByRole('button', { name: 'Measure it' }).click()
  await expect.poll(() => l.sent.at(-1)!.body).toMatchObject({ kind: 'bench', who: [{ genome: FILE }], times: 3, start: true })
  l.runs = [apart({ kept: `genome@${FILE}` }), { ...benchRun(7), who: [{ ...taker(1, 'Alba'), key: `g ${FILE}` }] }]
  await expect(page.getByText('of 100')).toBeVisible()
  await page.getByRole('button', { name: 'Go on to release' }).click()
  await expect(page.getByRole('heading', { name: 'Alba, after version 3' })).toBeVisible()
  await page.getByLabel('Your note for people who have Alba').fill('Alba asks before she guesses.')
  await looksRight(page, 'version-release')
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.getByRole('button', { name: 'Share version 4 on evoflock.com' }).click()
  await expect(page.getByRole('link', { name: 'Read and publish it on evoflock.com' })).toHaveAttribute('href', 'https://evoflock.com/review/1')
  expect(w.sent[0]!.path).toContain('edition=4'); expect(w.sent[0]!.path).toContain('with=look%2Cnature%2Cvoice%2Cself%2Cbeliefs%2Cskills')
  expect(w.sent[1]).toMatchObject({ path: '?agent=alba', body: { notes: 'Alba asks before she guesses.' } })
  expect(wrong).toEqual([])
})

test('a new version of a life that is over: it starts from its end, and nobody is woken', async ({ page }) => {
  const l = await lab(page)
  await around(page, { account: { state: 'out', username: null, page: null, since: null }, people: [{ id: '2-1', creature: 2, life: 1, name: 'Moss', born: Date.now() - 12 * 86_400_000, died: Date.now() - 86_400_000, parents: [], children: [], mixed: [], mixedInto: [] }] })
  const wrong = await enter(page, house, '#/version/new/2/1')
  await expect(page.getByRole('heading', { name: /New version of Moss/ })).toBeVisible()
  await expect(page.getByText(/^Life ended/)).toBeVisible()
  await expect(page.getByRole('radio', { name: /As it was at its end/ })).toHaveAttribute('aria-checked', 'true')
  await expect(page.getByText('Moss stays ended.')).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Only here so far' })).toBeVisible()
  await page.getByRole('button', { name: 'Go on to training' }).click()
  l.answer = (m, path, b) => (m === 'POST' && !path && b.start ? { ok: true, run: apart({ state: 'running' }) } : null)
  await page.getByRole('button', { name: 'Start the practice' }).click()
  await expect.poll(() => l.sent.at(-1)?.body).toMatchObject({ kind: 'train', who: { creature: 2, life: 1 }, start: true })
  expect('apart' in l.sent.at(-1)!.body).toBe(false)
  expect(wrong).toEqual([])
})

test('an agent that is only on evoflock.com: its file is brought in, and the new version starts from it', async ({ page }) => {
  await lab(page)
  const w = await around(page)
  await page.route('**/api/evoflock/agent**', (r) => r.fulfill(json({ agent: { maker: 'ada', agent: 'juno', name: 'Juno', latest: 2, version: 2, page: 'https://evoflock.com/@ada/juno' } })))
  await page.route('**/api/evoflock/bring', (r) => { w.genomes = [card({ id: 'bbbbbbbbbbbb', name: 'Juno', grown: undefined, from: { maker: 'ada', agent: 'juno', version: 2 } })]; return r.fulfill(json({ ok: true })) })
  const wrong = await enter(page, house, '#/version/new/@ada/juno')
  await expect(page.getByRole('heading', { name: 'Juno is not on this computer.' })).toBeVisible()
  await expect(page.getByText('never sent')).toHaveCount(2)
  await looksRight(page, 'version-absent')
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.getByRole('button', { name: 'Bring version 2 in and go on' }).click()
  await expect(page.getByRole('radio', { name: /Version 2, as people have it today/ })).toHaveAttribute('aria-checked', 'true')
  expect(wrong).toEqual([])
})
