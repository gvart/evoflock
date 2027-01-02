import { expect, test } from '@playwright/test'
import type { Lamp, Shown, Training } from '../src/trials.ts'
import { demo, type Demo } from './fixtures/demo.ts'
import { base, enter, estimate, lab, looksRight, named, taker, testRun, type Any } from './fixtures/lab-page.ts'

let house: Demo
test.beforeAll(async () => { house = await demo() })
test.afterAll(async () => { await house.close() })

const lamps = (right: number, open = 0, of = 10): Lamp[] => Array.from({ length: of }, (_, i) => (i >= of - open ? { ask: `Question ${i + 1}?`, said: null, right: null, why: null } : { ask: `Question ${i + 1}?`, said: `Answer ${i + 1}.`, right: i < right, why: i < right ? 'It says where from.' : 'It says no place.' }))
const shown = (right: number, more: Partial<Shown> = {}, of = 10): Shown => ({ right, of, points: right * 9, give: 20, tasks: lamps(right, 0, of), ...more })
const train = (n: number, o: Partial<Training> = {}): Training => ({ ...base(n), kind: 'train', tests: named(2).slice(1), who: [taker(1, 'Alba')], trainer: 'm1', goal: 9, left: 0, tasks: 10,
  rounds: [shown(4, { with: [] }), shown(7, { with: ['a'] }), shown(9, { with: ['a', 'b'], note: 'It still guesses about the weather.' })], tries: [],
  lessons: [{ id: 'a', text: 'Write where it comes from next to every number.', round: 1, up: 3 }, { id: 'b', text: 'Ask before guessing.', round: 2, up: 2 }], fresh: null, result: { right: 9, of: 10, before: 4 }, waits: true, ...o })

test('what to practise: how good it is today is only said where it was tried', async ({ page }) => {
  const l = await lab(page, { runs: [testRun(1), train(2)] })
  const wrong = await enter(page, house, '#/train/new/2/source-1')
  await expect(page.getByRole('heading', { name: 'What should Moss get better at?' })).toBeVisible()
  await expect(page.getByRole('button', { name: /^Names its source/ })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByRole('button', { name: /^Names its source/ })).toContainText('7 of 10')
  await page.getByRole('button', { name: 'Change', exact: true }).click()
  await expect(page.getByText('Today 7 of 10')).toBeVisible()
  await page.getByRole('button', { name: 'See the tasks' }).click()
  await expect(page.getByText('Answer 8.')).toBeVisible()
  // somebody else: found by name
  await page.getByRole('button', { name: 'Somebody else' }).click()
  await page.getByLabel('Find one').fill('pi')
  await page.getByRole('button', { name: 'Pip', exact: true }).click()
  await expect(page.getByLabel('Find one')).toHaveCount(0)
  await expect(page.getByRole('heading', { name: 'What should Pip get better at?' })).toBeVisible()
  await expect(page.getByText('Pip has not tried this yet.')).toBeVisible()
  await expect(page.getByText('Alba has practised.')).toBeVisible()
  expect(wrong).toEqual([])
  await looksRight(page, 'train')
  await page.getByRole('button', { name: '8 of 10' }).click()
  l.answer = (_m, path, b) => { if (path || !b.start) return null; l.runs = [train(5, { state: 'running', result: null, waits: false, rounds: [], lessons: [], now: { doing: 'before', round: 0, habits: [], right: 2, tasks: lamps(2, 7) } })]; return { ok: true, run: l.runs[0] } }
  await page.getByRole('button', { name: 'Start practising' }).click()
  await expect(page).toHaveURL(/#\/train\/000000000005$/)
  expect(l.sent.at(-1)!.body).toEqual({ kind: 'train', model: 'm1', who: { creature: 3 }, test: 'source-1', goal: 8, rounds: 5, start: true })
  await expect(page.getByText('It tries the tasks as it is today.').first()).toBeVisible()
  await expect(page.getByRole('group', { name: '2 of 10 tasks are right' })).toBeVisible()
})

test('real work is practised with as many tasks as it has, and what was asked for in jobs is said', async ({ page }) => {
  const l = await lab(page, { progress: [{ creature: 1, tests: [], jobs: { good: 2, once: 1, changed: ['Shorter, and in a table.'], cannot: [] } }], own: [{ id: 'own-2', name: 'Too few', about: 'Jobs.', own: true, tasks: 3, more: 0, work: true, jobs: true }] })
  const wrong = await enter(page, house, '#/train/new/1/files-1')
  await expect(page.getByRole('button', { name: /^Works with files/ })).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('button', { name: 'Change', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Stop when 5 of 5 are right' })).toBeVisible()
  await expect(page.getByText('In its jobs you asked for: “Shorter, and in a table.”')).toBeVisible()
  // nobody can practise with a test that has no tasks for it
  await expect(page.getByRole('button', { name: /^Too few/ })).toHaveCount(0)
  expect(wrong).toEqual([])
  await looksRight(page, 'train-work')
  await page.getByRole('button', { name: '4 of 5' }).click()
  await expect(page.getByRole('heading', { name: 'Stop when 4 of 5 are right' })).toBeVisible()
  await page.getByRole('button', { name: 'Start practising' }).click()
  await expect.poll(() => l.sent.at(-1)?.body).toMatchObject({ kind: 'train', test: 'files-1', goal: 4, start: true })
})

test('own words: first ten tasks are written and shown, then it may start', async ({ page }) => {
  const l = await lab(page)
  l.answer = (_m, path, b) => { if (path || !b.start) return null; l.runs = [{ ...base(7, { state: 'running' }), kind: 'write', wish: String(b.wish), test: null } as Any]; return { ok: true, run: l.runs[0] } }
  await enter(page, house, '#/train')
  await page.getByRole('button', { name: /^Something else/ }).click()
  await page.getByLabel('Say it in your words').fill('write shorter mails')
  await expect(page.getByText('First ten small tasks are written for “write shorter mails”')).toBeVisible()
  await page.getByRole('button', { name: 'Write the ten tasks' }).click()
  await expect(page.getByRole('button', { name: 'Writing ten tasks' })).toBeDisabled()
  l.own = [{ id: 'own-1', name: 'Shorter mails', about: 'Whether a mail is short.', own: true, tasks: 10, more: 10 }]
  l.runs = [{ ...base(7), kind: 'write', wish: 'write shorter mails', test: 'own-1' } as Any]
  await expect(page.getByRole('heading', { name: 'The ten tasks' })).toBeVisible()
  await expect(page.locator('.tr-all li')).toHaveCount(10)
  await expect(page.getByRole('button', { name: /^Shorter mails/ })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByRole('button', { name: 'Start practising' })).toBeEnabled()
})

test('while it practises each task is seen with its answer, and it can be stopped', async ({ page }) => {
  const l = await lab(page, { runs: [train(3, { state: 'running', result: null, waits: false, rounds: [shown(4, { with: [] })], lessons: [{ id: 'a', text: 'Say when it is a guess.', round: 1, up: 0 }], now: { doing: 'test', round: 1, habits: ['Write where it comes from.'], right: 5, tasks: lamps(5, 3) } })] })
  const wrong = await enter(page, house, '#/train/000000000003')
  await expect(page.getByRole('heading', { name: 'Alba practises' })).toBeVisible()
  await expect(page.getByText('A new habit')).toContainText('A new habit')
  await expect(page.getByText('Write where it comes from.')).toBeVisible()
  await expect(page.getByText('5of 10 are right so far')).toBeVisible()
  await page.getByRole('button', { name: 'Task 2, right' }).click()
  await expect(page.getByText('Answer 2.')).toBeVisible()
  await expect(page.getByRole('checkbox')).toBeDisabled()
  await looksRight(page, 'train-on')
  await page.getByRole('button', { name: /^Before/ }).click()
  await expect(page.getByRole('group', { name: '4 of 10 tasks are right' })).toBeVisible()
  await page.getByRole('button', { name: 'Stop here' }).click()
  await expect.poll(() => l.sent.at(-1)!.path).toBe('/000000000003/stop')
  expect(wrong).toEqual([])
})

test('after it, the person decides: a habit taken away, tried again, checked, kept', async ({ page }) => {
  const l = await lab(page, { runs: [train(4)] }), run = () => l.runs[0] as Training
  l.answer = (m, path, b) => {
    const r = run()
    if (m === 'PUT') { for (const x of r.lessons) if ((b.off as string[]).includes(x.id)) x.off = true; else delete x.off; r.result = null }
    else if (path.endsWith('/retest') && b.start) { r.tries = [shown(8, { with: ['a'] })]; r.result = { right: 8, of: 10, before: 4 } }
    else if (path.endsWith('/fresh') && b.start) r.fresh = { with: ['a'], of: 30, before: shown(12, {}, 30), after: shown(23, {}, 30), change: { by: 30, give: 20, word: 'better' }, old: false }
    else if (path.endsWith('/keep')) { r.kept = 'v1'; r.waits = false; return { ok: true, creature: 1, version: 'v1', kept: 'x' } }
    else return null
    return { ok: true, run: r, estimate: l.estimate }
  }
  await enter(page, house, '#/train/000000000004')
  await expect(page.getByRole('heading', { name: 'Practice is over: 9 of 10' })).toBeVisible()
  await expect(page.getByText('It says no place.')).toBeVisible()
  await looksRight(page, 'train-over')
  await page.getByRole('checkbox', { name: /^Ask before guessing/ }).uncheck()
  await expect(page.getByText('Nobody has tried it with only these.')).toBeVisible()
  expect(l.sent.at(-1)!.body).toEqual({ off: ['b'] })
  await page.getByRole('button', { name: 'Try it', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Practice is over: 8 of 10' })).toBeVisible()
  await page.getByRole('button', { name: 'Check with 30 new tasks' }).click()
  await expect(page.getByText('23 of 30 new tasks were right, 12 without the habits.')).toBeVisible()
  await expect(page.getByText('So it was not just luck.')).toBeVisible()
  await expect(page.getByRole('group', { name: '23 of 30 tasks are right' }).getByRole('button')).toHaveCount(30)
  await looksRight(page, 'train-fresh')
  await page.getByRole('button', { name: 'Let Alba keep these' }).click()
  await expect(page.getByRole('heading', { name: 'Alba has it now' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'See its versions' })).toHaveAttribute('href', '#/c/1/versions')
})

test('thrown away only after a question; and a difference that can be luck is not called more', async ({ page }) => {
  const l = await lab(page, { runs: [train(6, { fresh: { with: ['a', 'b'], of: 30, before: shown(18, {}, 30), after: shown(20, {}, 30), change: { by: 6, give: 20, word: 'about the same' }, old: false } })] })
  l.answer = (_m, path) => { if (!path.endsWith('/throw')) return null; Object.assign(l.runs[0]!, { thrown: 1, waits: false }); return { ok: true, run: l.runs[0] } }
  await enter(page, house, '#/train/000000000006')
  await expect(page.getByText('it isn’t certain yet')).toBeVisible()
  await page.getByRole('button', { name: 'Throw it away' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Not now' }).click()
  expect(l.sent).toEqual([])
  await page.getByRole('button', { name: 'Throw it away' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Throw it away' }).click()
  await expect(page.getByText('Gone. Alba is just as it was.')).toBeVisible()
  await expect(page.getByRole('button', { name: /keep/ })).toHaveCount(0)
})

test('how long it takes is said before, and it can wait for the night', async ({ page }) => {
  const l = await lab(page, { estimate: estimate({ time: { least: 9.4, most: 41, from: 'before' } }) }), at = Date.now() + 5 * 86_400_000
  const wrong = await enter(page, house, '#/train')
  await expect(page.getByText('About 9 to 41 minutes.')).toBeVisible()
  l.answer = (_m, path, b) => { if (path || !b.start) return null; l.runs = [train(6, { state: 'planned', when: at, result: null, waits: false, rounds: [], lessons: [] })]; return { ok: true, run: l.runs[0] } }
  await page.getByRole('button', { name: 'Change', exact: true }).click()
  await page.getByRole('button', { name: 'Tonight, while you sleep' }).click()
  await expect(page.getByRole('heading', { name: /^Alba will practise on \d+ \w+ at \d\d:\d\d$/ })).toBeVisible()
  expect(l.sent.at(-1)!.body).toMatchObject({ kind: 'train', when: 'tonight', start: true })
  await looksRight(page, 'train-planned')
  l.answer = () => null
  await page.getByRole('button', { name: 'Begin now' }).click()
  await expect.poll(() => l.sent.at(-1)).toEqual({ method: 'POST', path: '/000000000006/more', body: { start: true } })
  await page.goto(`${house.base}/#/train`)
  await expect(page.getByText(/Alba will practise on/).last()).toBeVisible()
  expect(wrong).toEqual([])
})

test('practice that helped nothing says so, and doesn’t urge you to keep it', async ({ page }) => {
  await lab(page, { runs: [train(7, { rounds: [shown(4, { with: [] }), shown(4, { with: ['a', 'b'] })], result: { right: 4, of: 10, before: 4 } })] })
  await enter(page, house, '#/train/000000000007')
  await expect(page.getByText('That is no better than before, when it was 4.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Practise three more rounds' })).toHaveClass(/\bpri\b/)
  await expect(page.getByRole('button', { name: 'Let Alba keep it' })).not.toHaveClass(/\bpri\b/)
})
