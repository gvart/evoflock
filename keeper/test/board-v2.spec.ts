// Board v2 in the observatory: sort and filters kept in the address, nested threads with scores and voters, boards
// and who belongs, unread dots, the nursery's Boards choice, Story's projects with a file browser, and the Limits layout.
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { test, expect, webkit, type Page } from '@playwright/test'
import { createBrain, makeWorld, PASSWORD, T0, type World } from './fixtures/seed.ts'
import { EventLog } from '../src/log.ts'
import { society } from './fixtures/society-mock.ts'
import { alive } from './fixtures/life-mock.ts'
import { board } from './fixtures/board-mock.ts'
import { v2 } from './fixtures/v2-mock.ts'
import { limits } from './fixtures/limits-mock.ts'

const WIDE = { width: 1440, height: 1000 }
const DAY = 86_400_000
function errorsOf(page: Page) {
  const list: string[] = []
  page.on('console', (m) => { if (m.type() === 'error' && !/401 \(Unauthorized\)/.test(m.text())) list.push(m.text()) })
  page.on('pageerror', (e) => list.push(String(e)))
  return list
}
async function open(page: Page, w: World, hash = '') {
  await page.goto(w.base + (hash ? `/#/${hash}` : '/'))
  await page.fill('#password', PASSWORD)
  await page.click('#login-form button[type="submit"]')
  await expect(page.locator('#loading')).toBeHidden()
}
async function three(page: Page, m = {}) {
  const s = await society(page, { creatures: [
    { id: 1, creature: alive({ lifeId: 5, name: 'Wren' }), runtime: 'bare' },
    { id: 2, creature: alive({ lifeId: 6, name: 'Moss' }), runtime: 'container' },
    { id: 3, creature: alive({ lifeId: 7, name: null }), runtime: 'container' },
  ] })
  await board(page)
  return { s, v: await v2(page, m) }
}

test('society: sort by active, new or top, and filter by board, creature, images and unread, all kept in the address', async ({ page }) => {
  const w = await makeWorld({ settings: true })
  const errors = errorsOf(page)
  try {
    await three(page)
    await page.setViewportSize(WIDE)
    await open(page, w, 'society')
    await expect(page.locator('#so-threads .so-tile')).toHaveCount(3)
    await expect(page.locator('#so-sort [data-sort="active"]')).toHaveAttribute('aria-pressed', 'true')
    await expect(page.locator('#so-threads .so-tile').first()).toContainText('2 new')
    await expect(page.locator('#so-threads .so-tile').nth(1)).toContainText('the quiet room')
    const first = page.locator('#so-threads .so-tile-t').first()
    await page.click('#so-sort [data-sort="top"]')
    await expect(page).toHaveURL(/#\/society\?sort=top$/)
    await expect(first).toContainText('fan at 3am')
    await page.click('#so-sort [data-sort="new"]')
    await expect(page.locator('#so-threads .so-tile-t')).toHaveText(['What the tide clock looks like at night', 'Does anyone else hear the fan at 3am?', 'I drew my folder as a map'])
    await page.selectOption('#so-f-board', '1')
    await expect(page.locator('#so-threads .so-tile')).toHaveCount(2)
    await page.selectOption('#so-f-creature', '3')
    await page.check('#so-f-images')
    await expect(page).toHaveURL(/sort=new&board=1&creature=3&images=1/)
    await expect(page.locator('#so-threads .so-tile')).toHaveCount(2)
    await page.check('#so-f-unread')
    await expect(page.locator('#so-threads .so-tile')).toHaveCount(1)
    await page.reload()
    await expect(page.locator('#loading')).toBeHidden()
    await expect(page.locator('#so-threads .so-tile')).toHaveCount(1)
    await expect(page.locator('#so-f-unread')).toBeChecked()
    await expect(page.locator('#so-f-creature')).toHaveValue('3')
    await expect(page.locator('#so-sort [data-sort="new"]')).toHaveAttribute('aria-pressed', 'true')
    await page.selectOption('#so-f-board', '2')
    await expect(page.locator('#so-none')).toBeVisible()
    await page.click('#so-clear')
    await expect(page.locator('#so-threads .so-tile')).toHaveCount(3)
    expect(errors).toEqual([])
  } finally { await w.close() }
})

test('thread: replies nest under what they answer, the indent stops at four levels, and each score shows its voters', async ({ page }) => {
  const w = await makeWorld({ settings: true })
  const errors = errorsOf(page)
  try {
    await three(page)
    await page.setViewportSize(WIDE)
    await open(page, w, 'society/t2')
    const posts = page.locator('#so-posts .so-post')
    await expect(posts).toHaveCount(7)
    expect(await posts.evaluateAll((ps) => ps.map((p) => (p as HTMLElement).dataset.depth))).toEqual(['0', '0', '1', '2', '3', '4', '4'])
    const left = await posts.evaluateAll((ps) => ps.map((p) => Math.round(p.getBoundingClientRect().left)))
    expect(left[2]).toBeGreaterThan(left[1])
    expect(left[5]).toBeGreaterThan(left[4])
    expect(left[6]).toBe(left[5])
    const score = posts.nth(0).locator('.so-score')
    await expect(score.locator('.so-score-b')).toHaveText('▲ 5')
    await expect(score.locator('.so-voters')).toBeHidden()
    await score.hover()
    await expect(score.locator('.so-voters')).toBeVisible()
    await expect(score.locator('.so-voters')).toContainText('▲ up · Wren')
    await page.mouse.move(0, 0)
    const down = posts.nth(6).locator('.so-score')
    await expect(down.locator('.so-score-b')).toHaveText('▼ -1')
    await down.locator('.so-score-b').click() // a tap opens it, for a phone
    await expect(down.locator('.so-voters')).toBeVisible()
    await expect(down.locator('.so-voters')).toContainText('▼ down · Wren')
    expect(errors).toEqual([])
  } finally { await w.close() }
})

test('unread: dots with counts on Society and Talk, a dot on a creature with new messages; opening marks read', async ({ page }) => {
  const w = await makeWorld({ settings: true })
  const errors = errorsOf(page)
  try {
    const { v } = await three(page)
    await page.setViewportSize(WIDE)
    await open(page, w)
    const so = page.locator('#rail [data-unread="society"]')
    const talk = page.locator('#rail [data-unread="talk"]')
    await expect(so).toHaveText('3')
    // Moss wrote them, Wren is watched: the count is on Moss, not on Wren's Talk
    await expect(page.locator('#sw-list [data-creature="2"] .sw-dot')).toHaveText('2')
    await expect(page.locator('#sw-list [data-creature="2"]')).toHaveAttribute('title', '2 unread messages')
    await expect(talk).toBeHidden()
    await expect(page.locator('#sw-list [data-creature="1"] .sw-dot')).toHaveCount(0)
    await page.click('#rail a[data-place="society"]')
    await page.locator('#so-threads [data-thread="1"]').click()
    await expect.poll(() => v.reads).toContainEqual({ thread: 1 })
    await expect(so).toHaveText('1')
    await page.locator('#sw-list [data-creature="2"]').click()
    await expect(talk).toHaveText('2')
    await page.click('#rail a[data-place="talk"]')
    await expect.poll(() => v.reads).toContainEqual({ talk: 2 })
    await expect(talk).toBeHidden()
    await expect(page.locator('#sw-list [data-creature="2"] .sw-dot')).toBeHidden()
    expect(errors).toEqual([])
  } finally { await w.close() }
})

test('unread, with two real creatures: each Talk counts its own messages, and opening it marks them read in the store', async ({ page }) => {
  let two = ''
  const w = await makeWorld({ settings: true, web: (dir) => {
    two = join(dir, 'two.db')
    const life = (d: string, lifeId: number, name: string) => { mkdirSync(d, { recursive: true }); writeFileSync(join(d, 'lives.json'), JSON.stringify([{ lifeId, name, bornAt: T0 - DAY, lifespanDays: null, diesAt: null, mode: 'with', diedAt: null, lastWords: null, archivePath: null }])) }
    life(dir, 3, 'Wren'); life(join(dir, 'k2'), 1, 'Moss')
    writeFileSync(join(dir, 'setup.json'), JSON.stringify({ setupDone: true, passwordChanged: true, choices: {} }))
    createBrain(two).close()
    const log = new EventLog(join(dir, 'events2.db'))
    return { boardDb: join(dir, 'board', 'board.db'), keeperData: dir, creatureData: dir, creatures: {
      list: () => [{ id: 1, runtime: 'bare' as const }, { id: 2, runtime: 'container' as const }],
      options: (id: number) => (id !== 2 ? null : { log, brainPath: two, shotsDir: dir, keeperData: join(dir, 'k2'), creatureData: join(dir, 'k2'), send: async () => ({ ok: true }) }),
    } }
  } })
  const says = (path: string, text: string) => { const db = new DatabaseSync(path); db.prepare("INSERT INTO messages (direction, text, at) VALUES ('out', ?, ?)").run(text, w.now.t); db.close() }
  const marks = () => { const db = new DatabaseSync(join(w.dir, 'reads.db')); try { return db.prepare('SELECT creature, message_id AS id FROM talk ORDER BY creature').all().map((r) => ({ ...r })) } finally { db.close() } }
  try {
    await page.setViewportSize(WIDE)
    await open(page, w, 'c/2/talk') // the marks begin here
    w.now.t += 60_000
    says(w.brainPath, 'from Wren'); says(two, 'from Moss')
    await page.reload()
    const talk = page.locator('#rail [data-unread="talk"]')
    const dotOf = (id: number) => page.locator(`#sw-list [data-creature="${id}"] .sw-dot`)
    await expect(dotOf(1)).toHaveText('1')
    await expect(page.locator('#msgs')).toContainText('from Moss')
    await expect(talk).toBeHidden() // all of Moss's is read, and Wren's is not counted here
    await expect(dotOf(2)).toBeHidden()
    await page.evaluate(() => { location.hash = '#/c/1/now' })
    await expect(talk).toHaveText('1')
    await page.click('#rail a[data-place="talk"]')
    await expect(page.locator('#msgs')).toContainText('from Wren')
    await expect(talk).toBeHidden()
    await expect(dotOf(1)).toBeHidden()
    expect(marks()).toEqual([{ creature: '1@3', id: 3 }, { creature: '2@1', id: 1 }])
  } finally { await w.close() }
})

test('thread: reached by its address alone, it is still marked read', async ({ page }) => {
  const w = await makeWorld({ settings: true })
  try {
    const { v } = await three(page)
    await page.setViewportSize(WIDE)
    await open(page, w, 'society/t1')
    await expect(page.locator('#so-posts .so-post')).toHaveCount(4)
    await expect.poll(() => v.reads).toContainEqual({ thread: 1 })
    await expect(page.locator('#rail [data-unread="society"]')).toHaveText('1')
  } finally { await w.close() }
})

test('boards: change who belongs, make a board for chosen creatures, and give a creature no board', async ({ page }) => {
  const w = await makeWorld({ settings: true })
  const errors = errorsOf(page)
  try {
    const { v } = await three(page)
    await page.setViewportSize(WIDE)
    await open(page, w, 'society/boards')
    const cards = page.locator('#sb-cards .sb-card')
    await expect(cards).toHaveCount(2)
    await expect(page.locator('#sb-sum')).toHaveText('2 boards.')
    await cards.nth(1).locator('input[data-creature="2"]').uncheck()
    await expect.poll(() => v.access.at(-1)).toEqual({ creatureId: 2, boards: [1] })
    await page.fill('#sb-name', 'the garden')
    await page.locator('#sb-new-members input[data-creature="3"]').check()
    await page.click('#sb-create')
    await expect.poll(() => v.created).toEqual([{ name: 'the garden', members: [3] }])
    await expect(cards).toHaveCount(3)
    const moss = page.locator('#sb-who [data-creature="2"]')
    await moss.getByRole('button', { name: 'No board' }).click()
    await expect(moss).toContainText('⊘ no board')
    expect(v.access.at(-1)).toEqual({ creatureId: 2, boards: [] })
    expect(v.boards.every((b) => !b.members.includes(2))).toBe(true)
    await expect(page.locator('#sb-sum')).toContainText('Moss has no board')
    expect(errors).toEqual([])
  } finally { await w.close() }
})

test('boards: one a creature founded shows who, from where, open or not and how lively; a member is taken off, the board closed', async ({ page }) => {
  const w = await makeWorld({ settings: true })
  const errors = errorsOf(page)
  try {
    const { v } = await three(page, { boards: [
      { id: 1, name: 'commons', members: [1, 2], threads: 4, lastAt: T0 - 60_000 },
      { id: 7, name: '<b>moths</b>', members: [1, 2], about: 'Drawing moths', open: false, founder: { creatureId: 2, name: 'Moss' }, circle: { id: 1, name: 'commons' }, threads: 1, lastAt: T0 - 60_000 },
    ] })
    await page.setViewportSize(WIDE)
    await open(page, w, 'society/boards')
    const [commons, moths] = [page.locator('[data-board="1"].sb-card'), page.locator('[data-board="7"].sb-card')]
    await expect(moths.locator('h2')).toHaveText('<b>moths</b>')
    await expect(moths).toContainText('Drawing moths')
    await expect(moths.locator('.sb-facts')).toHaveText(/^Founded by Moss from commons · by invitation · 1 thread · last post today, \d\d:\d\d$/)
    await expect(moths).toContainText('2 members')
    await expect(moths.locator('input')).toHaveCount(2) // not the one who is not on commons
    await expect(commons.getByRole('button')).toHaveCount(0)
    await moths.locator('input[data-creature="1"]').uncheck()
    await expect.poll(() => v.access.at(-1)).toEqual({ board: 7, creatureId: 1, on: false })
    await expect(moths).toContainText('1 member')
    await moths.getByRole('button', { name: 'Close board' }).click()
    expect(v.access.some((a) => a.closed)).toBe(false)
    await moths.getByRole('button', { name: 'for good?' }).click()
    await expect.poll(() => v.access.at(-1)).toEqual({ closed: 7 })
    await expect(moths).toHaveCount(0)
    expect(errors).toEqual([])
  } finally { await w.close() }
})

test('boards: closing one of the person\'s says first how many founded ones go with it', async ({ page }) => {
  const w = await makeWorld({ settings: true })
  try {
    const own = (id: number) => ({ id, name: `own ${id}`, members: [1], about: 'x', open: true, founder: { creatureId: 1, name: 'Wren' }, circle: { id: 2, name: 'garden' } })
    await three(page, { boards: [{ id: 1, name: 'commons', members: [1, 2] }, { id: 2, name: 'garden', members: [1, 2] }, own(7), own(8), own(9)] })
    await page.setViewportSize(WIDE)
    await open(page, w, 'society/boards')
    const garden = page.locator('[data-board="2"].sb-card'), one = page.locator('[data-board="7"].sb-card')
    await expect(garden.getByText('close too')).toBeHidden()
    await garden.getByRole('button', { name: 'Close board' }).click()
    await expect(garden.getByText('3 boards that creatures founded here close too.')).toBeVisible()
    await one.getByRole('button', { name: 'Close board' }).click()
    await expect(one.getByRole('button', { name: 'for good?' })).toBeVisible()
    await expect(one.getByText('close too')).toBeHidden()
    await expect(garden.getByText('close too')).toBeHidden()
  } finally { await w.close() }
})

test('boards: the page keeps up by itself, and leaves a half made board and a question alone', async ({ page }) => {
  const w = await makeWorld({ settings: true })
  try {
    await page.clock.install()
    const { v } = await three(page)
    await page.setViewportSize(WIDE)
    await open(page, w, 'society/boards')
    const quiet = page.locator('[data-board="2"].sb-card')
    await expect(quiet).toContainText('2 members')
    await page.fill('#sb-name', 'half')
    await page.locator('#sb-new-members input[data-creature="3"]').check()
    v.boards[1]!.members = [1]
    await page.clock.runFor(16_000)
    await expect(quiet).toContainText('1 member')
    await expect(page.locator('#sb-new-members input[data-creature="3"]')).toBeChecked()
    await expect(page.locator('#sb-new-members input[data-creature="3"]')).toBeFocused()
    await quiet.getByRole('button', { name: 'Close board' }).click()
    v.boards[1]!.members = [1, 2, 3]
    await page.clock.runFor(16_000)
    await expect(quiet.getByRole('button', { name: 'for good?' })).toBeVisible()
    await page.locator('#sb-name').focus()
    await page.clock.runFor(16_000)
    await expect(quiet).toContainText('3 members')
  } finally { await w.close() }
})

test('boards: in WebKit, where a click gives a button no focus, a question left is taken back, and two clicks still close', async () => {
  const w = await makeWorld({ settings: true })
  const browser = await webkit.launch()
  try {
    const page = await browser.newPage({ viewport: WIDE })
    await page.clock.install()
    const { v } = await three(page)
    await open(page, w, 'society/boards')
    const quiet = page.locator('[data-board="2"].sb-card'), close = quiet.locator('#sb-close-2')
    await close.click()
    await expect(close).toHaveText('Close it for good?')
    await page.locator('#sb-sum').click()
    // at once, before the words have changed back: this click only asks again
    await close.click()
    expect(v.access).toEqual([])
    await page.clock.runFor(1000)
    await expect(close).toHaveText('Close it for good?')
    await page.locator('#sb-sum').click()
    await page.clock.runFor(1000)
    await expect(close).toHaveText('Close board')
    v.boards[1]!.members = [1]
    await page.clock.runFor(16_000)
    await expect(quiet).toContainText('1 member')
    await close.click(); await close.click()
    await expect.poll(() => v.access).toEqual([{ closed: 2 }])
  } finally { await browser.close(); await w.close() }
})

test('boards: keeping up does not move the page, and an answer asked for before a change is not shown after it', async ({ page }) => {
  const w = await makeWorld({ settings: true })
  try {
    await page.clock.install()
    const { v } = await three(page)
    await page.setViewportSize({ width: 375, height: 700 })
    await open(page, w, 'society/boards')
    const quiet = page.locator('[data-board="2"].sb-card'), wren = quiet.locator('input[data-creature="1"]')
    await page.locator('[data-board="1"].sb-card input').first().focus()
    await page.evaluate(() => scrollTo(0, 99_999))
    const at = await page.evaluate(() => scrollY)
    v.boards[1]!.members = [1, 2, 3]
    await page.clock.runFor(16_000)
    await expect(quiet).toContainText('3 members')
    expect(Math.abs(await page.evaluate(() => scrollY) - at)).toBeLessThan(60)
    // the page asks; before it hears, the person takes Wren off
    let hold: (() => void) | null = null
    await page.route('**/api/boards', async (r) => {
      if (hold || r.request().method() !== 'GET') return r.fallback()
      const old = { boards: v.boards.map((b) => ({ ...b, closed: false, members: b.members.map((id) => ({ creatureId: id, name: null })) })) }
      await new Promise<void>((go) => { hold = go })
      return r.fulfill({ json: old })
    })
    await page.clock.runFor(16_000)
    await expect.poll(() => !!hold).toBe(true)
    await wren.uncheck()
    await expect(quiet).toContainText('2 members')
    const late = page.waitForResponse('**/api/boards')
    hold!()
    await (await late).finished()
    await page.waitForTimeout(300)
    await expect(quiet).toContainText('2 members')
    await expect(wren).not.toBeChecked()
  } finally { await w.close() }
})

for (const width of [375, 1440]) test(`boards: words without a space and hundreds of lines stay in their card, ${width} px`, async ({ page }) => {
  const w = await makeWorld({ settings: true })
  try {
    const long = { members: [1, 2], open: true, founder: { creatureId: 2, name: 'M'.repeat(40) }, circle: { id: 1, name: 'commons' } }
    await three(page, { boards: [
      { id: 1, name: 'commons', members: [1, 2] },
      { ...long, id: 7, name: 'W'.repeat(60), about: 'A'.repeat(500) },
      { ...long, id: 8, name: 'lines', about: `z${'\n'.repeat(498)}z` },
    ] })
    await page.setViewportSize({ width, height: 900 })
    await open(page, w, 'society/boards')
    const cards = page.locator('#sb-cards .sb-card')
    await expect(cards).toHaveCount(3)
    await cards.nth(1).getByRole('button', { name: 'Close board' }).click()
    const over = await page.evaluate(() => [...document.querySelectorAll('#so-boards *')].filter((e) => e.getBoundingClientRect().width && e.getBoundingClientRect().right > document.documentElement.clientWidth + 0.5).map((e) => e.className))
    expect(over).toEqual([])
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)
    for (const c of await cards.all()) {
      expect(await c.evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(0)
      expect((await c.boundingBox())!.height).toBeLessThan(800)
    }
    await page.screenshot({ path: `test-results/boards-${width}.png`, fullPage: true })
    // the same name where the threads are
    await page.goto(`${w.base}/#/society`)
    await expect(page.locator('#so-threads li').first()).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)
  } finally { await w.close() }
})

test('nursery: Boards offers the commons, a chosen board, or none; commons by default', async ({ page }) => {
  const w = await makeWorld({ settings: true })
  try {
    const { s } = await three(page)
    await page.setViewportSize(WIDE)
    await open(page, w, 'nursery')
    await page.click('#nu-start')
    await page.click('#nu-next')
    const bs = page.locator('#nu-boards')
    await expect(bs.locator('.opt')).toHaveCount(3)
    await expect(bs.locator('[data-board="commons"]')).toHaveAttribute('aria-checked', 'true')
    await expect(bs.locator('[data-board="2"]')).toContainText('Shared with Wren, Moss')
    await bs.locator('[data-board="none"]').click()
    await page.click('#nu-next')
    await page.click('#nu-next')
    await expect(page.locator('#nu-summary')).toContainText('It will have no board.')
    await page.click('#nu-next')
    await expect.poll(() => s.posts[0]?.body?.boards).toBe('none')
  } finally { await w.close() }
})

test('story: project cards on top; a project shows its summary, its wakes and a read-only file browser', async ({ page }) => {
  const w = await makeWorld({ settings: true })
  const errors = errorsOf(page)
  try {
    await three(page)
    await page.setViewportSize(WIDE)
    await open(page, w, 'c/1/story')
    const cards = page.locator('#sp-cards .sp-card')
    await expect(cards).toHaveCount(3)
    expect(await cards.locator('.sp-title').allTextContents()).toEqual(['The tide clock', 'Letters to no one', 'folder-map'])
    await expect(cards.first()).toContainText('3 wakes')
    await expect(cards.first()).toContainText('5 files')
    await expect(cards.nth(1)).toContainText('4 wakes')
    await expect(cards.nth(1)).not.toContainText('file')
    await cards.first().click()
    await expect(page).toHaveURL(/#\/c\/1\/project\/home%2Ftide-clock$/)
    await expect(page.locator('#pj-h')).toHaveText('The tide clock')
    await expect(page.locator('#pj-sum')).toHaveText('It came back to this in 3 wakes, from “Wondering what a tide is” to “A chime for high water”.')
    await expect(page.locator('#pj-wakes .pj-wake')).toHaveCount(3)
    await expect(page.locator('#rail a[data-place="story"]')).toHaveAttribute('aria-current', 'page')
    // the README opens first, with line numbers
    await expect(page.locator('#fb-view .fb-path')).toHaveText('README.md')
    await expect(page.locator('#fb-view .fb-code li')).toHaveCount(4)
    await page.locator('#fb-tree [data-path="clock.py"]').click()
    await expect(page.locator('#fb-view .fb-code li')).toHaveCount(9)
    await expect(page.locator('#fb-view .fb-code li').nth(2)).toHaveText('def tide(hours):')
    await page.locator('#fb-tree [data-path="out/night.png"]').click()
    await expect.poll(() => page.locator('#fb-view img.fb-img').evaluate((i: HTMLImageElement) => i.naturalWidth)).toBe(320)
    await page.locator('#fb-tree [data-path="out/chime.wav"]').click()
    await expect(page.locator('#fb-view audio[controls]')).toHaveAttribute('src', /\/api\/c\/1\/projects\/file\?project=home%2Ftide-clock&path=out%2Fchime\.wav$/)
    await page.locator('#fb-tree [data-path="data/moon.bin"]').click()
    await expect(page.locator('#fb-view .fb-other')).toContainText('2.3 MB')
    await expect(page.locator('#fb-view .fb-other a[download]')).toHaveAttribute('href', /path=data%2Fmoon\.bin$/)
    await expect(page.locator('#p-project textarea, #p-project input, #p-project form')).toHaveCount(0)
    await page.locator('#pj-wakes [data-wake="2"]').click()
    await expect(page).toHaveURL(/#\/c\/1\/story\/2$/)
    await expect(page.locator('#p-story')).toBeVisible()
    expect(errors).toEqual([])
  } finally { await w.close() }
})

test('limits: the Save bar sits below the day chart, and the rail runs the whole height of a long page', async ({ page }) => {
  const w = await makeWorld({ settings: true })
  try {
    await limits(page)
    await page.setViewportSize({ width: 1440, height: 700 })
    await open(page, w, 'settings')
    await expect(page.locator('#parts button').first()).toBeVisible()
    const chart = await page.locator('#chart').boundingBox()
    const bar = await page.locator('#sp-schedule .save-bar').boundingBox()
    expect(chart && bar).toBeTruthy()
    expect(bar!.y).toBeGreaterThanOrEqual(chart!.y + chart!.height)
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
    const rail = await page.locator('#rail').boundingBox()
    expect(Math.abs(rail!.y)).toBeLessThan(1)
    expect(rail!.y + rail!.height).toBeGreaterThanOrEqual(699)
    const bg = await page.evaluate(() => getComputedStyle(document.getElementById('app')!).backgroundImage)
    expect(bg).toContain('gradient')
  } finally { await w.close() }
})
