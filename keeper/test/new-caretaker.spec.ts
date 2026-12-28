// The one that looks after the home: choosing who it is, its page, what it suggests in Talk, starting it over, and the new ones
// of a team that are started with the yes to it.
import { join } from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import { pathsOf } from '../src/creatures.ts'
import { lastBirth } from '../src/helper.ts'
import { readHome } from '../src/home.ts'
import { readLives, writeLives } from '../src/lives.ts'
import { demo, type Demo } from './fixtures/demo.ts'
import { api, enter, open, sound } from './fixtures/team-pages.ts'
import { createBrain } from './fixtures/seed.ts'
import { voices } from './fixtures/voices.ts'

const DAY = 86_400_000
let house: Demo
test.afterEach(async () => { await house.close() })
const ok = async (cmd: Record<string, unknown>) => { const r = await house.steward().handle(cmd); expect(r.error ?? '').toBe(''); return r }
const shot = (page: Page, name: string) => (process.env.SHOTS ? page.screenshot({ path: `${process.env.SHOTS}/${name}.png` }) : null)
const menu = (page: Page) => page.getByRole('navigation', { name: 'Main' })
async function born(work: string, name: string): Promise<number> {
  const id = (await ok({ do: 'creature-new', runtime: 'container', mode: 'with', lifespanDays: null, temp: work, name })).creatureId!
  await lastBirth
  // no engine runs here, so its mind is made as one would
  const db = createBrain(join(house.dataOf(id), 'brain.db'), { wal: true })
  db.prepare("INSERT INTO wakes (id, reason, started_at, ended_at, status, model) VALUES (1, 'first light', ?, ?, 'ok', 'sonnet')").run(Date.now(), Date.now())
  db.prepare('INSERT INTO identity (version, text, created_at, source_wake) VALUES (1, ?, ?, 1)').run(`I am ${name}. I sort papers.`, Date.now())
  db.close()
  return id
}
/** A claude that every agent here may use, so that somebody new can think. */
const canThink = (page: Page) => page.route('**/api/models', async (r) => { const v = await (await r.fetch()).json(); await r.fulfill({ json: { ...v, models: v.models.map((m: any) => (m.id === 'claude' ? { ...m, shared: true } : m)) } }) })

test('a home with agents is asked once, and one of them takes it on', async ({ page }) => {
  test.setTimeout(60_000)
  house = await demo({ size: 3, asksHome: true })
  await canThink(page)
  const wrong = await enter(house, page, '#/agents')
  await shot(page, 'evo-strip')
  await page.getByRole('link', { name: /^Who looks after your home\?/ }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Who looks after your home?' })).toBeVisible()
  await expect(page.getByRole('radio', { name: /^Alba Suggested/ })).toBeChecked()
  await expect(page.locator('#page > .body')).toHaveCount(1)
  await shot(page, 'evo-ask')
  await sound(page)
  await shot(page, 'evo-ask-phone')
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.getByRole('radio', { name: /^Someone new/ }).check()
  await expect(page.getByRole('button', { name: 'Take someone new' })).toBeVisible()
  await page.getByRole('radio', { name: /^Alba/ }).check()
  await page.getByRole('combobox', { name: /^Who looks after your home/ }).click()
  await page.getByRole('option', { name: 'Moss' }).click()
  await page.getByRole('button', { name: 'Take Moss' }).click()
  await expect(page).toHaveURL(/#\/talk\/\d+$/)
  await expect(menu(page).getByRole('link', { name: /^Moss.*Looks after your home/ })).toBeVisible()
  expect((await api(page, '/home')).creature).toBe(2)
  // it stands first now, in the menu and in Talk, and nobody is asked again
  await expect(menu(page).locator('a[data-cx=creature]').first()).toContainText('Moss')
  await expect(page.getByRole('group', { name: 'Your rooms' }).locator('a[data-cx=room]').first()).toContainText('Moss')
  await open(page, '#/agents')
  await expect(page.getByRole('link', { name: /^Who looks after your home\?/ })).toHaveCount(0)
  // its page says what it may do, and no page ends its life
  await open(page, '#/c/2')
  await expect(page.getByRole('heading', { name: 'What it may do' })).toBeVisible()
  await expect(page.getByRole('listitem').filter({ hasText: 'Help one that is stuck' })).toContainText('By itself')
  await expect(page.getByRole('listitem').filter({ hasText: 'Start an agent' })).toContainText('Asks you')
  await page.getByRole('heading', { name: 'What it may do' }).scrollIntoViewIfNeeded()
  await shot(page, 'evo-page')
  await sound(page)
  await shot(page, 'evo-page-phone')
  await open(page, '#/c/2/controls')
  await expect(page.getByRole('heading', { name: 'Start it over' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'End this life' })).toHaveCount(0)
  await sound(page)
  expect(wrong).toEqual([])
})

test('later is an answer too, and it can be chosen under App settings', async ({ page }) => {
  house = await demo({ size: 2, asksHome: true })
  await canThink(page)
  const wrong = await enter(house, page, '#/evo')
  await page.getByRole('button', { name: 'Later' }).click()
  await expect(page).toHaveURL(/#\/agents$/)
  await expect(page.getByRole('link', { name: /^Who looks after your home\?/ })).toHaveCount(0)
  await open(page, '#/app')
  await page.getByRole('link', { name: 'Choose: Who looks after your home' }).click()
  await page.getByRole('radio', { name: /^Someone new/ }).check()
  await page.getByRole('button', { name: 'Take someone new' }).click()
  await expect(page).toHaveURL(/#\/c\/3$/)
  await lastBirth
  await expect(menu(page).getByRole('link', { name: /^Evo.*Looks after your home/ })).toBeVisible({ timeout: 15_000 })
  // it begins its own talk, which is the first one
  await open(page, '#/talk')
  await page.getByRole('group', { name: 'Your rooms' }).getByRole('link', { name: 'Evo' }).click()
  await expect(page.locator('#page').getByText(/^What do you want to get done/)).toBeVisible()
  await shot(page, 'evo-talk')
  // started over it is somebody else, with the same name
  await open(page, '#/c/3')
  await page.getByRole('button', { name: 'Start it over' }).click()
  await expect(page.getByRole('dialog')).toContainText('goes to Past agents')
  await page.getByRole('dialog').getByRole('button', { name: 'Start it over' }).click()
  await expect(page).toHaveURL(/#\/c\/4$/)
  expect(readHome(house.keeperData).creature).toBe(4)
  expect(readLives(pathsOf(house.places.roots, 3).keeper)[0]!.diedAt).not.toBeNull()
  expect(wrong).toEqual([])
})

test('it suggests to keep one: kept, trained or let go from the card in Talk', async ({ page }) => {
  test.setTimeout(60_000)
  house = await demo({ size: 2 })
  await ok({ do: 'caretaker-set', creature: 2 })
  const a = await born('Invoices of March', 'Tuck'), old = await born('Trip to Portugal', 'Nib')
  await ok({ do: 'temp-suggest', by: 2, of: a, why: 'You took all four results as they were.', asked: false })
  await ok({ do: 'temp-end', creature: old })
  const k = pathsOf(house.places.roots, old).keeper
  writeLives(k, readLives(k).map(({ lost: _, ...l }) => ({ ...l, diedAt: Date.now() - 26 * DAY, temp: { ...l.temp!, told: Date.now() - 3 * DAY } })))
  const wrong = await enter(house, page, '#/talk')
  const card = page.locator('#page article.nc').filter({ hasText: 'Tuck is worth keeping' }), warn = page.locator('#page article.nc').filter({ hasText: 'Nib is erased within a week' }), line = (words: string) => page.locator('#page .tnc').filter({ hasText: words }).getByRole('button')
  await line('Tuck is worth keeping').click()
  await expect(card).toContainText('You took all four results as they were.')
  await shot(page, 'evo-suggest')
  await sound(page)
  // on a phone the chats are a list first
  await page.setViewportSize({ width: 390, height: 844 })
  await page.getByRole('list', { name: 'Your chats' }).getByRole('link', { name: /^Moss/ }).click()
  await line('Tuck is worth keeping').click()
  await card.scrollIntoViewIfNeeded()
  await shot(page, 'evo-suggest-phone')
  await page.setViewportSize({ width: 1440, height: 900 })
  await line('Nib is erased within a week').click()
  await warn.getByRole('button', { name: /^Let it be erased/ }).click()
  await expect(warn).toHaveCount(0)
  await line('Tuck is worth keeping').click()
  await card.getByRole('button', { name: /^Train it first/ }).click()
  // it stays, and is a draft that the one who suggested it can train
  await expect(page).toHaveURL(/#\/draft\/[0-9a-f]{16}\/training$/)
  expect(readLives(pathsOf(house.places.roots, a).keeper)[0]!.temp).toBeUndefined()
  const d = (await api(page, '/drafts')).drafts.find((x: any) => x.name === 'Tuck')
  expect(d.by.id).toBe(2)
  await expect(page.locator('#page')).toContainText('Tuck')
  await shot(page, 'evo-train')
  expect(wrong).toEqual([])
})

test('somebody new in a team is started with the yes to it', async ({ page }) => {
  house = await demo({ size: 2 })
  await canThink(page)
  const v = voices(house), team = JSON.stringify({ format: 'evoflock-team', v: 1, members: [{ name: 'Alba', does: 'Leads it', from: 'here' }, { name: 'Tally', does: 'Adds up the invoices of March', from: 'new' }] })
  v.question(2, 'For this I would take these two.', [{ text: 'Go on with this team' }, { text: 'Change something' }], { about: 'The team' }, [{ name: 'team.team', data: Buffer.from(team) }])
  const wrong = await enter(house, page, '#/talk')
  await page.getByRole('group', { name: 'Your rooms' }).getByRole('link', { name: /^Moss/ }).click()
  await page.locator('#page .tnc').getByRole('button', { name: /I would take these two/ }).click()
  await expect(page.locator('#page .tmc').first().getByRole('listitem').filter({ hasText: 'Tally' })).toContainText('New, for this work')
  await shot(page, 'evo-team')
  await page.getByRole('button', { name: 'Go on with this team' }).click()
  await expect.poll(async () => (await api(page, '/creatures')).creatures.find((c: any) => c.name === 'Tally')?.temp?.work, { timeout: 15_000 }).toBe('Adds up the invoices of March')
  await lastBirth
  await expect.poll(async () => (await api(page, '/needs')).creatures.flatMap((r: any) => r.reasons).filter((r: any) => r.kind === 'asks').length).toBe(0)
  expect(wrong).toEqual([])
})
