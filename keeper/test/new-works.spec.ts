// A draft that is trained by what it makes: asked for in a box, seen in the lab, chosen blind in Talk, and looked at afterwards.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import { demo, type Demo } from './fixtures/demo.ts'
import { change, enter, fits, unreadable } from './fixtures/new-house.ts'
import { voices } from './fixtures/voices.ts'
import { workIn } from './fixtures/work.ts'

let house: Demo
const NOW = Date.now(), MIN = 60_000, SKILL = 'It makes films of ten seconds that show one thing.', BRIEF = 'Rain on a window, in ten seconds.'
const OFF = '14.2 seconds instead of 10'
const file = (name: string) => readFileSync(join(import.meta.dirname, 'fixtures', name))
test.beforeAll(async () => {
  house = await demo()
  // one pair waits for the choice, made by the draft and by the model alone
  const work = { id: 'aabbccdd', brief: BRIEF, at: NOW, first: 'own', a: 'alone', own: { ms: 1 }, alone: { ms: 1, off: OFF }, state: 'asks' }
  writeFileSync(join(house.keeperData, 'trainings.json'), JSON.stringify({ v: 1, limits: { atOnce: 2, plan: 25, heat: 78 }, used: { day: '', week: 0, questions: 0 }, news: [], lines: [{ id: 'b'.repeat(12), by: 3, life: 1, name: 'Vista', skill: SKILL, work: { kind: 'film', pairs: 1, minutes: 15, programs: ['tools/blender'] }, versions: [{ n: 1, mark: 'x', genome: 'x', at: NOW, state: 'done', doneAt: NOW, note: '', added: [], removed: [], want: 1, works: [work] }] }] }))
  for (const [name, category] of [['Vista', 'video'], ['Juno', 'other']]) workIn(house).says(3, `Here is ${name}.`, [{ name: `${name}.genome`, text: JSON.stringify({ format: 'evoflock-genome', v: 1, name, category, made: 1, day: null, generation: 1, genes: { self: `You are ${name}. You make things.`, skills: [{ text: 'Show one thing at a time.', strength: 0.7, valence: 0 }] } }) }])
  voices(house).pair(3, { text: `Which is better? “${BRIEF}”`, answers: ['A is better', 'B is better', 'Both the same', 'Neither is good'], files: [{ name: 'A.mp4', data: file('film-a.mp4') }, { name: 'B.mp4', data: file('film-b.mp4') }], brief: { about: 'Training Vista', which: 'aabbccdd', pair: { n: 1, of: 1, minutes: 15, programs: ['ffmpeg', 'blender'], off: [OFF, null] } } })
})
test.afterAll(async () => { await house.close() })
async function shot(page: Page, name: string) { if (process.env.PICS) await page.screenshot({ path: `${process.env.PICS}/${name}.png` }) }
/** What cannot be read, but for the player and the chips of a purpose, which have their own look and stand on every page. */
async function bad(page: Page): Promise<string[]> { const show = (on: boolean) => page.locator('.vpl, .ppz').evaluateAll((l, x) => { for (const e of l) (e as HTMLElement).style.display = x ? '' : 'none' }, on); await show(false); const l = await unreadable(page); await show(true); return l }
const here = (page: Page) => page.locator('#page > .body:last-child')

const w = (id: string, x: object) => ({ id: id.repeat(8), state: 'done', brief: `${BRIEF} Number ${id}.`, ...x })
const TALLY = { own: 2, alone: 0, same: 0, late: 1, open: 0, word: 'about the same', says: 'The draft won 2 of 2 pairs. Luck alone does that 1 time in 4, so it says little yet.' }
const version = <X extends object>(n: number, x: X) => ({ n, mark: 'x', genome: 'x', at: NOW - (9 - n) * 60 * MIN, state: 'done', doneAt: NOW - (9 - n) * 50 * MIN, note: '', added: [], removed: [], ...x })
const first = version(1, { works: [w('1', { chosen: 'alone', a: 'own' }), w('2', { chosen: 'alone', a: 'own' }), w('3', { chosen: 'own', a: 'own' })], tally: { ...TALLY, own: 1, alone: 2, late: 0, says: 'The model alone won 2 of 3 pairs. Luck alone does that every second time, so it says little yet.' } })
const second = version(2, { added: ['Begin with the end.'], works: [w('4', { chosen: 'own', a: 'alone', why: 'it stays on one thing', off: [OFF, null] }), w('5', { chosen: 'own', a: 'own' }), w('6', { late: 'alone' })], tally: TALLY })
const T = (x: object, versions: object[] = [first, second]) => ({ ok: true, works: true, limits: { atOnce: 2, plan: 25, heat: 78 }, paused: false, holds: null, warmth: 71.6, used: 9, until: new Date(NOW).setHours(24, 0, 0, 0), lines: [{ id: 'b'.repeat(12), by: 3, life: 1, name: 'Vista', skill: SKILL, work: { kind: 'film', pairs: 3, minutes: 15, programs: ['tools/blender'] }, versions, trainer: 'Pip', category: 'video', ...x }] })

test('the box asks how it is judged, and what is chosen there goes to the trainer', async ({ page }) => {
  await enter(page, house.base, '#/untried', { width: 1440, height: 900 })
  await here(page).getByRole('button', { name: 'Train Juno' }).click()
  const box = page.getByRole('dialog', { name: 'Train Juno' })
  await expect(box.getByRole('button', { name: /By an exam/ })).toHaveAttribute('aria-pressed', 'true')
  await expect(box.getByRole('group', { name: 'What it makes' })).toHaveCount(0)
  await box.getByLabel('What it has to be good at').fill('It makes the sound of rain.')
  await box.getByRole('button', { name: /By its work, by you/ }).click()
  await expect(box).toContainText('up to 90 minutes for a version')
  await box.getByRole('group', { name: 'What it makes' }).getByRole('button', { name: 'Sound' }).click()
  await box.getByRole('group', { name: 'Pairs for each version' }).getByRole('button', { name: '5' }).click()
  await expect(box).toContainText('up to 2.5 hours for a version')
  await shot(page, 'box')
  await box.getByRole('button', { name: 'Ask Pip' }).click()
  await expect(page.getByText('Pip has it. You see here how it goes.')).toBeVisible()
  await expect.poll(() => page.evaluate(async () => { const { rooms } = await (await fetch('/api/chat')).json(), id = rooms.find((r: { kind: string; creature: number }) => r.kind === 'one' && r.creature === 3).id; return (await (await fetch(`/api/chat/rooms/${id}/messages`)).json()).messages.at(-1).text })).toBe('Train your draft “Juno” in the lab with train_draft. It has to be good at this: It makes the sound of rain.\nI judge it by its work: give train_draft work with kind sound, pairs 5 and minutes 15. Name the programs that it needs.')
  // a house that is older than this app knows only exams
  await change(page, '/training', () => ({ ...T({}), works: undefined, lines: [] })); await page.reload()
  await here(page).getByRole('button', { name: 'Train Juno' }).click()
  await expect(page.getByRole('dialog', { name: 'Train Juno' })).toContainText('The lab writes the tasks from that.')
  await expect(page.getByRole('dialog', { name: 'Train Juno' }).getByRole('button', { name: /By its work/ })).toHaveCount(0)
})

for (const [width, height, theme] of [[1440, 900, 'dark'], [390, 844, 'light']] as const) test(`the lab shows the pair that is made, by its turn and not by its maker, ${width} wide`, async ({ page }) => {
  const now = { doing: 'works', done: 0, of: 0, task: 'A kettle that begins to boil.', own: [], alone: [], since: NOW - 6 * MIN, works: { pair: 2, of: 3, first: 9 * MIN, since: NOW - 6 * MIN, minutes: 15 } }
  await change(page, '/training', () => T({ now }, [first, version(2, { state: 'runs', doneAt: undefined, want: 3, works: [w('4', { state: 'asks' }), { id: '55555555', state: 'making' }], tally: { ...TALLY, own: 0, late: 0, open: 1, says: 'Nothing is chosen yet.' } })]))
  const wrong = await enter(page, house.base, '#/untried', { width, height, theme }), p = here(page), live = p.getByRole('region', { name: 'Vista, at work' })
  await expect(live).toContainText(/version 2, by Pip\s*Pair 2 of 3/)
  await expect(live).toContainText('A kettle that begins to boil.')
  await expect(live).toContainText(/First work\s*Done\s*Second work\s*6 of 15 min/)
  await expect(live).toContainText('The other one is made, for 6 min now')
  await expect(p.getByRole('list', { name: 'Drafts' }).getByRole('listitem').filter({ hasText: 'Vista' })).toContainText('1 of 3')
  await shot(page, `lab-${width}`); await fits(page); expect(await bad(page)).toEqual([])
  await live.getByRole('link', { name: 'Watch Vista' }).click()
  await expect(here(page).getByRole('heading', { name: 'Version 2, pair 2 of 3, right now' })).toBeVisible()
  await expect(here(page)).toContainText('Waits for you in Talk. Whose is whose is said once you have chosen.')
  await shot(page, `making-${width}`); await fits(page); expect(await bad(page)).toEqual([])
  expect(wrong).toEqual([])
})

for (const [width, height, theme] of [[1440, 900, 'dark'], [390, 844, 'light']] as const) test(`the page of the draft shows every choice, says what luck does, and makes more pairs, ${width} wide`, async ({ page }) => {
  const sent: string[] = [], files = [{ id: 'a'.repeat(32), name: 'A.mp4', type: 'video/mp4', size: 5 }, { id: 'b'.repeat(32), name: 'B.mp4', type: 'video/mp4', size: 5 }]
  await page.route(/\/api\/chat\/files\/(a+|b+)/, (r) => r.fulfill({ contentType: 'video/mp4', body: file(r.request().url().includes('aaaa') ? 'film-a.mp4' : 'film-b.mp4') }))
  await page.route('**/api/training/**', (r) => { sent.push(new URL(r.request().url()).pathname); return r.fulfill({ json: { ok: true, line: {} } }) })
  await change(page, '/training', () => T({}, [first, { ...second, works: second.works.map((x: any) => (x.chosen ? { ...x, files } : x)) }]))
  const wrong = await enter(page, house.base, '#/untried', { width, height, theme }), p = here(page), row = p.getByRole('list', { name: 'Drafts' }).getByRole('listitem').filter({ hasText: 'Vista' })
  await expect(row).toContainText(/2 of 2\s*Too early to say/)
  await row.getByRole('link').first().click()
  await expect(p).toContainText('The draft won 2 of 2 pairs. Luck alone does that 1 time in 4, so it says little yet.')
  await expect(p.getByRole('img', { name: 'Pairs: the draft, the draft, the model alone delivered nothing' })).toBeVisible()
  await expect(p.getByRole('img', { name: 'Pairs: the model alone, the model alone, the draft' })).toBeVisible()
  await expect(p).toContainText('Up to 90 minutes. If it wins all 3, that is 5 of 5, which luck alone does 1 time in 32.')
  await expect(p).toContainText('You said: “it stays on one thing”')
  await expect(p).toContainText('Nothing that can be used was there after 15 minutes, so there was nothing to choose. This pair counts for nobody.')
  await expect(p).toContainText('The model alone delivered nothing that can be used in 1 of 3 pairs. Such a pair counts for nobody.')
  await expect(p).toContainText(/The same for both\s*Same model\s*ffmpeg and blender\s*15 min each/)
  await expect(p.locator('.wpl video')).toHaveCount(4)
  await expect(p.locator('.wof')).toHaveCount(1); await expect(p.locator('.wpl > li').first().locator('.wsd').first()).toContainText(`The model alone${OFF}`)
  await expect(p.locator('.wpl > li').first().locator('.wsd.on')).toContainText('Vista')
  await expect(p.locator('.dt-wh')).toContainText(/Version 2\s*2 of 2, 1 not delivered by the model alone/)
  await shot(page, `draft-${width}`); await p.locator('.wpl').scrollIntoViewIfNeeded(); await shot(page, `pairs-${width}`); await fits(page); expect(await bad(page)).toEqual([])
  await p.getByRole('button', { name: 'Make 3 more pairs' }).click()
  await expect(page.getByText('They are made when their turn comes.')).toBeVisible()
  expect(sent).toEqual(['/api/training/bbbbbbbbbbbb/again'])
  expect(wrong).toEqual([])
})

test('a draft that delivers nothing is said to, in the lab and on its page, though the pair counts for nobody', async ({ page }) => {
  await change(page, '/training', () => T({}, [version(1, { want: 1, works: [w('7', { late: 'own' })], tally: { ...TALLY, own: 0, late: 1, says: 'Nothing is chosen yet.' } })]))
  const wrong = await enter(page, house.base, '#/untried', { width: 1440, height: 900 }), p = here(page), row = p.getByRole('list', { name: 'Drafts' }).getByRole('listitem').filter({ hasText: 'Vista' })
  await expect(row).toContainText(/Nothing to choose\s*Delivered nothing/)
  await shot(page, 'missed-lab')
  await row.getByRole('link').first().click()
  await expect(p).toContainText('There was nothing to choose so far.')
  await expect(p).toContainText('Vista delivered nothing that can be used in the only pair. Such a pair counts for nobody.')
  await expect(p.locator('.wpl')).toContainText('Vista delivered nothing')
  await expect(p.locator('.dt-wh')).toContainText(/Version 1\s*1 not delivered/)
  await expect(p).not.toContainText('wait for you in Talk')
  await shot(page, 'missed'); await fits(page); expect(await bad(page)).toEqual([]); expect(wrong).toEqual([])
})

test('the choice in Talk is blind, takes a reason, and says whose it was only afterwards', async ({ page }) => {
  const wrong = await enter(page, house.base, '#/untried', { width: 1440, height: 900 }), p = here(page)
  await p.getByRole('link', { name: 'Choose in Talk' }).click()
  const card = p.getByRole('article').filter({ hasText: 'Which is better?' })
  await expect(card).toContainText(/The lab made both, with the same model, ffmpeg and blender, and 15 min each\s*Pair 1 of 1/)
  await expect(card.locator('video')).toHaveCount(2)
  // which one is not as it was asked for can be seen in it anyway, and says nothing of whose it is
  await expect(card.locator('.ab2 > div').first()).toContainText(OFF); await expect(card.locator('.wof')).toHaveCount(1)
  for (const no of ['No answer needed', 'In my own words', 'You decide']) await expect(card.getByRole('button', { name: no })).toHaveCount(0)
  expect(await card.innerText()).not.toMatch(/model alone|by Vista/)
  await card.getByLabel('Why').fill('it is calmer')
  await fits(page); expect(await bad(page)).toEqual([])
  await shot(page, 'card')
  await page.setViewportSize({ width: 390, height: 844 })
  // the narrow page draws the card anew, so the one that was found can be gone; the reason that was typed stays
  await expect(() => card.scrollIntoViewIfNeeded({ timeout: 1000 })).toPass()
  await expect(card.getByLabel('Why')).toHaveValue('it is calmer')
  await fits(page); await shot(page, 'card-390'); await page.setViewportSize({ width: 1440, height: 900 })
  await card.getByRole('button', { name: 'B is better' }).click()
  await expect(p.getByText('You chose the one by Vista, version 1. The other was by the model alone.')).toBeVisible({ timeout: 15_000 })
  await expect(p.locator('.abd > div').first()).toContainText('by the model alone')
  await expect(p.locator('.abd > .on')).toContainText('by Vista')
  await expect(p.getByText('B is better, because it is calmer')).toBeVisible()
  await shot(page, 'told')
  // the page of the draft has both films now
  await page.goto(`${house.base}/#/untried`)
  await p.getByRole('listitem').filter({ hasText: 'Vista' }).getByRole('link').first().click()
  await expect(p.locator('.wpl video')).toHaveCount(2)
  await expect(p).toContainText('You said: “it is calmer”')
  expect(wrong).toEqual([])
})
