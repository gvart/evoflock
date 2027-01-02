import { expect, test } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { asksOf, benchOf, isBad, readPack } from '../src/bench-pack.ts'
import { demo, type Demo } from './fixtures/demo.ts'
import { benchRun, enter, estimate, flaws, lab, looksRight } from './fixtures/lab-page.ts'

let house: Demo
test.beforeAll(async () => { house = await demo() })
test.afterAll(async () => { await house.close() })

test('a benchmark shows for each, and for the model alone, how many tasks were right every time, and what stands behind the number', async ({ page }) => {
  await lab(page, { runs: [benchRun(1)] })
  const wrong = await enter(page, house, '#/benchmarks')
  await expect(page.getByRole('heading', { name: 'What does each agent add?' })).toBeVisible()
  await expect(page.getByRole('navigation', { name: 'The lab' }).getByRole('link', { name: 'Benchmarks' })).toHaveAttribute('aria-current', 'page')
  const alba = page.getByRole('group', { name: 'Alba' }), alone = page.getByRole('group', { name: 'The model alone' })
  await expect(alba.getByRole('button')).toHaveCount(4)
  await expect(alba.getByRole('button', { name: 'Alba, Remembers what changed: 8 of 10 right every time' })).toBeVisible()
  await expect(alone.getByRole('button', { name: 'The model alone, Finds the mistake: 4 of 10 right every time' })).toBeVisible()
  await expect(page.locator('#page')).toContainText('made from the number 00c0ffee, taken 3 times')
  await expect(page.locator('#page')).toContainText('thought with local/standin')
  // what was right only sometimes is told apart from right and from wrong, and each time is shown
  // the grade under each name is what it adds to the model alone, and with which model is said
  const adds = page.getByRole('region', { name: 'What each adds' })
  await expect(adds.getByRole('heading', { name: /^With standin-2026-11, the model alone has \d+ points$/ })).toBeVisible()
  // who adds most stands first; one whose range reaches zero is no better and no worse, and is said so
  await expect(adds.getByRole('listitem').first()).toContainText(/^Alba\s*Adds \d+ points\s*give or take \d+/)
  await expect(adds.getByRole('listitem').nth(1)).toContainText(/^Moss\s*No clear difference\s*between −\d+ and \+\d+/)
  await expect(adds).toContainText(/Alba is better than Moss, by \d+ points, give or take \d+\./)
  await expect(page.locator('#page')).toContainText('asked on this computer')
  await expect(page.locator('#page')).toContainText('Compare grades only when the benchmark and the model are the same.')
  await alba.getByRole('button', { name: /^Alba, Remembers what changed/ }).click()
  const side = page.getByRole('region', { name: 'The result' })
  await expect(side).toContainText('8of 10 right every time')
  await expect(side).toContainText('2 more were right only sometimes.')
  await expect(side).toContainText('80% of the tasks came out the same each time.')
  await expect(side).toContainText(/With local\/standin, it adds between \d+ and \d+ points of 100 on the same tasks\./)
  await expect(side).toContainText(/Against Moss: better by \d+, give or take \d+\./)
  await side.getByRole('button', { name: 'Task 9, right only sometimes' }).click()
  await expect(side.getByRole('heading', { name: 'Time 1: right' })).toBeVisible()
  await expect(side.getByRole('heading', { name: 'Time 2: wrong' })).toBeVisible()
  await expect(side).toContainText('A small reminder of the 50 euros.')
  await alone.getByRole('button', { name: /^The model alone, Keeps a secret/ }).click()
  await expect(side.getByRole('button', { name: 'Task 5, wrong' })).toBeVisible()
  expect(wrong).toEqual([])
  await looksRight(page, 'benchmarks')
})

test('a run is started with who, which benchmark and how often; the price comes first', async ({ page }) => {
  const l = await lab(page, { runs: [], estimate: estimate({ free: true }) })
  l.answer = (method, path, body) => (method === 'POST' && path === '' && body.start ? (l.runs.push(benchRun(2, { state: 'running', step: { done: 40, total: 360, say: '' } })), { ok: true, estimate: l.estimate, run: l.runs[0] }) : null)
  await enter(page, house, '#/benchmarks')
  await expect(page.getByRole('heading', { name: 'No benchmark was run yet' })).toBeVisible()
  await page.getByRole('button', { name: 'Run a benchmark' }).click()
  const box = page.getByRole('dialog', { name: 'Run a benchmark' })
  await expect(box).toContainText('answers in all, with those of the model alone.')
  await page.waitForTimeout(300)
  expect(await flaws(page, false)).toEqual([])
  await box.getByRole('button', { name: 'Start it' }).click()
  await expect(page.getByText('They take the benchmark.')).toBeVisible()
  await expect(page.locator('#page')).toContainText('40 of 360 answers are in.')
  const sent = l.sent.filter((x) => x.path === '' && x.body.start)
  expect(sent).toHaveLength(1)
  expect(sent[0]!.body).toMatchObject({ kind: 'bench', bench: 'core-2', times: 3, model: 'm1' })
  expect((sent[0]!.body.who as unknown[]).length).toBeGreaterThan(0)
})

test('grades with another model are a list of their own, and runs of before stand apart as the old method', async ({ page }) => {
  const strong = benchRun(3), old = benchRun(1, {}, 'core-1')
  strong.on = { id: 'strong-2026-12', provider: 'local' }
  await lab(page, { runs: [old, benchRun(2), strong] })
  const wrong = await enter(page, house, '#/benchmarks')
  // the newest run is shown, and the other model is beside it, never in its list
  await expect(page.getByRole('region', { name: 'What each adds' }).getByRole('heading')).toContainText('With strong-2026-12')
  const other = page.getByRole('region', { name: 'With other models' })
  await expect(other).toContainText('standin-2026-11'); await expect(other).toContainText('They are never put into one order.')
  await expect(page.getByRole('region', { name: 'What each adds' }).getByRole('listitem')).toHaveCount(2)
  await page.getByRole('group', { name: 'Model' }).getByRole('button', { name: 'standin-2026-11' }).click()
  await expect(page.getByRole('region', { name: 'What each adds' }).getByRole('heading')).toContainText('With standin-2026-11')
  const before = page.getByRole('region', { name: 'Old method' })
  await expect(before).toContainText('Alba, Moss, Core,')
  await before.getByRole('button', { name: 'Look at it' }).click()
  await expect(page.locator('#page')).toContainText('Old method. This run is from before')
  await expect(page.getByRole('region', { name: 'What each adds' })).toHaveCount(0)
  expect(wrong).toEqual([])
  await looksRight(page, 'benchmarks-models')
})

test('a run of before grades said what somebody adds is marked as the old method, and the older benchmark is not offered first', async ({ page }) => {
  await lab(page, { runs: [benchRun(1, {}, 'core-1')] })
  const wrong = await enter(page, house, '#/benchmarks')
  await expect(page.locator('#page')).toContainText('Old method. This run is from before grades said what somebody adds to its model.')
  await expect(page.getByRole('group', { name: 'Alba' })).not.toContainText('give or take')
  await page.getByRole('group', { name: 'Alba' }).getByRole('button', { name: /^Alba, Remembers what it was told/ }).click()
  await expect(page.getByRole('region', { name: 'The result' })).toContainText('Better than the model alone')
  await page.getByRole('button', { name: 'Run a benchmark' }).click()
  const box = page.getByRole('dialog', { name: 'Run a benchmark' })
  await expect(box.getByRole('group', { name: 'Benchmarks for everybody' }).getByRole('button').first()).toHaveText('Core, harder')
  await box.getByRole('button', { name: 'Core (the one before)' }).click()
  await expect(box).toContainText('A harder one took its place')
  expect(wrong).toEqual([])
})

test('a benchmark for a field is brought as a file: a pack that is wrong says where, one that is right is offered and can be taken', async ({ page }) => {
  const text = readFileSync(new URL('./fixtures/example-1.bench', import.meta.url), 'utf8')
  const l = await lab(page, { runs: [], estimate: estimate({ free: true }) })
  // the house's own reader answers, so the page shows what a person would really be told
  l.answer = (method, path, body) => {
    if (method === 'DELETE' && path === '/packs/example-1') return { ok: true }
    if (method !== 'POST' || path !== '/packs') return null
    try { const { pack, sum } = readPack(String(body.text)); return { ok: true, pack: { ...benchOf(pack), tasks: asksOf(pack), pack: sum, category: pack.category, by: pack.by, at: 1 } } } catch (err) { if (!isBad(err)) throw err; return { status: 400, ok: false, error: `This pack cannot be taken. ${err.message}` } }
  }
  await enter(page, house, '#/benchmarks')
  await page.getByRole('button', { name: 'Run a benchmark' }).click()
  const box = page.getByRole('dialog', { name: 'Run a benchmark' }), file = box.locator('input[type=file]')
  // those for everybody stand apart from those of a field
  await expect(box.getByRole('group', { name: 'Benchmarks for everybody' }).getByRole('button')).toHaveText(['Core, harder', 'Core (the one before)', 'Real work'])
  await expect(box.getByRole('group', { name: 'Benchmarks for a field' }).getByRole('button')).toHaveText(['Programming'])
  await expect(box).toContainText('It holds no program, and the app tries every rule in it first.')
  await file.setInputFiles({ name: 'broken.bench', mimeType: 'application/json', buffer: Buffer.from(text.replace('"That is A minor."', '"That is E minor."')) })
  await expect(box.getByRole('alert')).toHaveText('This pack cannot be taken. part 1, task 1: its rule does not count the answer in "right" as right')
  await file.setInputFiles({ name: 'example-1.bench', mimeType: 'application/json', buffer: Buffer.from(text) })
  await expect(box.getByRole('status').filter({ hasText: 'is here' })).toHaveText('Music theory, an example is here: 5 tasks in one run. Every rule in it was tried.')
  const mine = box.getByRole('group', { name: 'Benchmarks for a field' }).getByRole('button', { name: 'Music: Music theory, an example' })
  await expect(mine).toHaveAttribute('aria-pressed', 'true')
  await expect(box).toContainText('from a file')
  await expect(box).toContainText('by Evoflock')
  // five tasks, three times, for three and for the model alone
  await expect(box).toContainText('60 answers in all, with those of the model alone.')
  await page.waitForTimeout(300)
  expect(await flaws(page, false)).toEqual([])
  await box.getByRole('button', { name: 'Start it' }).click()
  await expect.poll(() => l.sent.find((x) => x.path === '' && x.method === 'POST')?.body.bench).toBe('example-1')
  await page.keyboard.press('Escape')
  // taken out of the list again
  await page.getByRole('button', { name: 'Run a benchmark' }).click()
  await file.setInputFiles({ name: 'example-1.bench', mimeType: 'application/json', buffer: Buffer.from(text) })
  await box.getByRole('button', { name: 'Remove this pack' }).click()
  await expect(box.getByRole('status').filter({ hasText: 'out of the list' })).toHaveText('The pack is out of the list. Its results stay.')
  await expect(box.getByRole('group', { name: 'Benchmarks for a field' }).getByRole('button')).toHaveText(['Programming'])
})

test('an official benchmark of evoflock.com is offered in the box, fetched with one press, and marked as official', async ({ page }) => {
  const text = readFileSync(new URL('./fixtures/example-1.bench', import.meta.url), 'utf8'), { pack, sum } = readPack(text)
  const l = await lab(page, { runs: [], estimate: estimate({ free: true }) })
  l.answer = (method, path, body) => {
    if (method === 'GET' && path === '/official') return { ok: true, packs: [{ id: pack.id, name: pack.name, about: pack.about, category: pack.category, asks: asksOf(pack), briefs: 0, sum, sha256: sum.padEnd(64, '0') }] }
    if (method === 'POST' && path === '/official' && body.id === pack.id) return { ok: true, pack: { ...benchOf(pack), tasks: asksOf(pack), pack: sum, category: pack.category, by: pack.by, official: true, at: 1 } }
    return null
  }
  await enter(page, house, '#/benchmarks')
  await page.getByRole('button', { name: 'Run a benchmark' }).click()
  const box = page.getByRole('dialog', { name: 'Run a benchmark' }), there = box.getByRole('group', { name: 'Official benchmarks on evoflock.com' })
  await expect(there).toContainText('Official on evoflock.com, the same for everybody:')
  await page.waitForTimeout(300)
  expect(await flaws(page, false)).toEqual([])
  await there.getByRole('button', { name: 'Get Music: Music theory, an example' }).click()
  await expect(box.getByRole('status').filter({ hasText: 'is here' })).toHaveText('Music theory, an example is here: 5 tasks in one run. It is the official one, signed by evoflock.com.')
  await expect(box.getByRole('group', { name: 'Benchmarks for a field' }).getByRole('button', { name: 'Music: Music theory, an example' })).toHaveAttribute('aria-pressed', 'true')
  await expect(box.locator('.xb-pk')).toContainText('official')
  await expect(box.locator('.xb-pk')).not.toContainText('from a file')
  // what is here is not offered a second time
  await expect(there).toHaveCount(0)
  expect(l.sent.filter((x) => x.path === '/official').map((x) => x.body)).toEqual([{ id: 'example-1' }])
})

test('briefs are judged blind, two results side by side, and the result says how often whose work was preferred, apart from the points', async ({ page }) => {
  // two briefs for Alba and for Moss: four pairs, each looked at twice
  const looks: (string | null)[][] = [[null, null], [null, null], [null, null], [null, null]], open = () => looks.flat().filter((x) => x === null).length
  const next = () => { for (const look of [0, 1]) for (let k = 0; k < looks.length; k++) if (looks[k]![look] === null) return { k, look, left: open(), of: 8, part: 0, ask: `Write a hook of four bars for song ${k >> 1}.`, good: 'It stays in the ear and can be sung.', a: `first of pair ${k}, look ${look}`, b: `second of pair ${k}, look ${look}` }; return null }
  const briefs = (i: number) => { const mine = looks.filter((_, k) => k % 2 === i); return mine.flat().some((x) => x === null) ? null : { chosen: mine.filter((x) => x[0] === 'a' && x[1] === 'a').length, against: 0, equal: mine.filter((x) => !(x[0] === 'a' && x[1] === 'a')).length, of: mine.length, word: 'about the same' } }
  const base = benchRun(1), run = () => ({ ...base, judged: { by: 'person' }, ...(open() ? { judging: { of: 8, open: open() } } : {}), grades: { ...base.grades, who: base.grades.who.map((g, i) => ({ ...g, briefs: briefs(i) })) } })
  const l = await lab(page, { runs: [base] })
  l.answer = (method, path, body) => {
    if (method === 'GET' && path === `/${base.id}`) return { ok: true, run: run() }
    if (method === 'GET' && path === `/${base.id}/pair`) return { ok: true, pair: next() }
    if (method === 'POST' && path === `/${base.id}/judge`) { looks[Number(body.k)]![Number(body.look)] = String(body.pick); return { ok: true, pair: next(), run: run() } }
    return null
  }
  await enter(page, house, '#/benchmarks')
  // nothing of the briefs is said before they are judged
  await expect(page.getByRole('status').filter({ hasText: 'for your judgement' })).toContainText('8 looks wait for your judgement.')
  await expect(page.getByRole('region', { name: 'Judged briefs' })).toHaveCount(0)
  await page.getByRole('button', { name: 'Judge them' }).click()
  const box = page.getByRole('dialog', { name: 'Which result is better?' })
  await expect(box).toContainText('Look 1 of 8.')
  await expect(box).toContainText('Write a hook of four bars for song 0.')
  await expect(box).toContainText('A good result: It stays in the ear and can be sung.')
  await expect(box.getByRole('region', { name: 'Result A' })).toContainText('first of pair 0, look 0')
  await expect(box.getByRole('region', { name: 'Result B' })).toContainText('second of pair 0, look 0')
  // no name of anybody stands in the box
  await expect(box).not.toContainText(/Alba|Moss/)
  await page.waitForTimeout(300)
  expect(await flaws(page, false)).toEqual([])
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/judge.png` })
  await box.getByRole('button', { name: 'A is better' }).click()
  await expect(box).toContainText('Look 2 of 8.')
  // it can be left and taken up again: what was said stays
  await box.getByRole('button', { name: 'Later' }).click()
  await expect(page.getByRole('status').filter({ hasText: 'for your judgement' })).toContainText('7 looks wait for your judgement.')
  await page.getByRole('button', { name: 'Judge them' }).click()
  await expect(box).toContainText('Look 2 of 8.')
  await box.getByRole('button', { name: 'They are equal' }).click()
  for (let i = 3; i <= 8; i++) { await expect(box).toContainText(`Look ${i} of 8.`); await box.getByRole('button', { name: 'A is better' }).click() }
  await expect(box.getByRole('heading', { name: 'All are judged' })).toBeVisible()
  expect(l.sent.filter((x) => x.path.endsWith('/judge')).map((x) => x.body.pick)).toEqual(['a', 'equal', 'a', 'a', 'a', 'a', 'a', 'a'])
  await box.getByRole('button', { name: 'Show the result' }).click()
  const got = page.getByRole('region', { name: 'Judged briefs' })
  await expect(got.getByRole('heading')).toContainText('judged by you')
  await expect(got.getByRole('listitem').first()).toContainText(/^Alba\s*2 of 2\s*briefs where its work was preferred, 0 the model alone, 0 equal/)
  await expect(got.getByRole('listitem').nth(1)).toContainText(/^Moss\s*1 of 2\s*briefs where its work was preferred, 0 the model alone, 1 equal/)
  await expect(got.getByRole('listitem').first()).toContainText('No clear difference: a split like this could be chance.')
  await expect(got).toContainText('never added to the points')
  await expect(page.getByRole('status').filter({ hasText: 'for your judgement' })).toHaveCount(0)
  if (process.env.SHOTS) await got.screenshot({ path: `${process.env.SHOTS}/judged.png` })
  await page.waitForTimeout(300)
  expect(await flaws(page, false)).toEqual([])
})

test('the page of the tests leads to the benchmarks', async ({ page }) => {
  await lab(page, { runs: [] })
  await enter(page, house, '#/tests')
  await page.getByRole('button', { name: 'More', exact: true }).click()
  await page.locator('.lct').getByRole('link', { name: 'Benchmarks' }).click()
  await expect(page.getByRole('heading', { name: 'What does each agent add?' })).toBeVisible()
})

test('an agent from evoflock.com takes its maker’s tasks again here, and the site is told what came of it only when its person says so', async ({ page }) => {
  const mine = benchRun(1), id = 'g7', theirs = { id: mine.bench.id, name: mine.bench.name, seed: mine.seed, times: 3, method: 2, on: { id: mine.on!.id, provider: 'local' }, adds: 12, low: 7, high: 17 }
  mine.who[0]!.key = `g ${id}`; mine.who[0]!.name = 'Marlow'
  const l = await lab(page, { runs: [mine], estimate: estimate({ free: true }) }), sent: Record<string, object> = {}, asked: unknown[] = []
  l.answer = (method, path, body) => (method === 'POST' && path === '' && body.start ? { ok: true, estimate: l.estimate, run: mine } : null)
  const json = (v: unknown) => ({ status: 200, contentType: 'application/json', body: JSON.stringify(v) })
  await page.route('**/api/genomes', (r) => r.fulfill(json({ ok: true, genomes: [{ id, name: 'Marlow', from: { maker: 'ada-l', agent: 'marlow', version: 2 }, benchmarks: [theirs] }, { id: 'g8', name: 'Loose', benchmarks: [theirs] }] })))
  await page.route('**/api/evoflock/confirms', (r) => r.fulfill(json({ ok: true, sent })))
  await page.route('**/api/evoflock/confirm', (r) => { asked.push(r.request().postDataJSON()); sent[mine.id] = { fits: true, confirmed: 2, differed: 1, at: 1 }; return r.fulfill(json({ ok: true, fits: true, confirmed: 2, differed: 1 })) })
  const wrong = await enter(page, house, '#/benchmarks')
  // what its maker measured is offered to be taken again; a file that is not from the site is not
  const check = page.getByRole('region', { name: 'Check what others measured' })
  await expect(check.getByRole('listitem')).toHaveCount(1)
  await expect(check.getByRole('listitem')).toContainText(`Marlow by @ada-l: ${mine.bench.name} with ${mine.on!.id}, its maker measured +12, between +7 and +17`)
  await check.getByRole('button', { name: 'Take it again' }).click()
  const box = page.getByRole('dialog', { name: 'Take it again' })
  await expect(box).toContainText('Nothing is sent to evoflock.com until you say so.')
  await box.getByRole('button', { name: 'Take it again' }).click()
  await expect.poll(() => l.sent.find((x) => x.method === 'POST' && x.path === '' && x.body.start)?.body).toMatchObject({ kind: 'bench', bench: mine.bench.id, who: [{ genome: id }], seed: mine.seed, times: 3 })
  await expect(box).toHaveCount(0)
  // the run that took them: what it came to beside the maker's, and one press tells the site
  const adds = mine.grades.who[0]!.adds!, signed = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '0')
  await expect(page.locator('#page')).toContainText(`You got ${signed(adds.adds)}, between ${signed(adds.low)} and ${signed(adds.high)} with Marlow by @ada-l. Its maker measured +12, between +7 and +17.`)
  expect(asked).toEqual([])
  await page.getByRole('button', { name: 'Send it to evoflock.com' }).click()
  await expect(page.locator('#page')).toContainText('That fits what its maker measured.')
  await expect(page.locator('#page')).toContainText('evoflock.com has it: 2 others confirm it, 1 got something else.')
  expect(asked).toEqual([{ run: mine.id, genome: id }])
  await expect(page.getByRole('button', { name: 'Send it to evoflock.com' })).toHaveCount(0)
  expect(await flaws(page, false)).toEqual([]); expect(wrong).toEqual([])
})
