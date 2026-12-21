import { test, expect, type Page } from '@playwright/test'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createBrain, CREATURE_UID, makeWorld, PASSWORD, seedLeads, seedToday, T0, type World } from './fixtures/seed.ts'

async function open(page: Page, w: World): Promise<void> {
  await page.goto(w.base)
  await page.fill('#password', PASSWORD)
  await page.click('#login-form button[type="submit"]')
  await expect(page.locator('#app')).toBeVisible()
}
/** Opens a view. On a phone the less used ones sit behind More. */
async function tab(page: Page, name: string): Promise<void> {
  const b = page.locator(`.tabs button[data-tab="${name}"]`)
  if (!(await b.isVisible())) await page.click('#more')
  await b.click()
}
const append = (w: World, type: string, payload: unknown, wakeId: number | null = null, source: 'creature' | 'keeper' = 'creature') =>
  w.log.append({ at: w.now.t, wakeId, source, type, payload })

test('Now shows screen, mood, energy, activity and next wake, and updates live', async ({ page }) => {
  const w = await makeWorld()
  try {
    await open(page, w)
    await expect(page.locator('#shot-img')).toBeVisible()
    expect(await page.locator('#shot-img').evaluate((i: HTMLImageElement) => i.complete && i.naturalWidth > 0)).toBe(true)
    await expect(page.locator('#mood')).toHaveText('curious')
    await expect(page.locator('#energy')).toContainText('41%')
    await expect(page.locator('#energy')).toContainText('$1.84')
    await expect(page.locator('#activity')).toHaveText('Asleep')
    await expect(page.locator('#next-wake')).toContainText('in 80 min')
    await expect(page.locator('#live')).toHaveAttribute('data-state', 'on')
    // the creature wakes while the page is open
    append(w, 'wake-start', { reason: 'curiosity' }, 4)
    append(w, 'model-tool_call', { name: 'mcp__self__remember', input: {} }, 4)
    await expect(page.locator('#activity')).toHaveText('Awake')
    await expect(page.locator('#activity-sub')).toContainText('remember')
  } finally { await w.close() }
})

test('Timeline opens a wake to its full stream, with exposed reasoning labelled "reasoning the model exposed"', async ({ page }) => {
  const w = await makeWorld()
  try {
    await open(page, w)
    await tab(page, 'timeline')
    await expect(page.locator('.wake')).toHaveCount(4)
    // newest first, titled by its own note, with the reason as a chip
    await expect(page.locator('.wake').first()).toHaveAttribute('data-wake', '3') // the latest to start
    await expect(page.locator('.wake.is-sleep')).toContainText('1 merge, 1 belief, 1 revision')
    await expect(page.locator('.wake[data-wake="3"] .wake-title')).toHaveText('Answered the owner and went back to rest.')
    await expect(page.locator('.wake[data-wake="3"] .reason')).toHaveText('owner message')
    await page.click('#wake-filter button[data-filter="sleeps"]')
    await expect(page.locator('.wake')).toHaveCount(1)
    await page.click('#wake-filter button[data-filter="actions"]')
    await expect(page.locator('.wake.is-sleep')).toHaveCount(0)
    await page.click('#wake-filter button[data-filter="all"]')
    await expect(page.locator('.wake')).toHaveCount(4)
    await page.locator('.wake[data-wake="2"]').click()
    await expect(page.locator('#detail-title')).toContainText('curiosity')
    await expect(page.locator('#detail-note')).toContainText('tide tables')
    await expect(page.locator('#stream li')).toHaveCount(7)
    await expect(page.locator('.label.thinking')).toHaveText(/reasoning the model exposed/i)
    await expect(page.locator('#stream')).toContainText('Tide tables feel like a place to start.')
    await expect(page.locator('#stream')).toContainText('Remembered')
    // the raw record is one tap away, per event
    await expect(page.locator('#stream .raw:visible')).toHaveCount(0)
    await page.locator('#stream .raw-toggle').first().click()
    await expect(page.locator('#stream .raw:visible')).toHaveCount(1)
    await expect(page.locator('#stream .raw-toggle').first()).toHaveText('Hide raw')
    await page.click('#back')
    await expect(page.locator('.wake')).toHaveCount(4)
  } finally { await w.close() }
})

test('creature text containing a script tag is shown as text and does not run', async ({ page }) => {
  const w = await makeWorld()
  const evil = '<script>window.__pwned = 1</script><img src=x onerror="window.__pwned = 2">'
  try {
    const db = w.brain()
    db.prepare('INSERT INTO mood (at, label, intensity, note, valence, arousal, source_wake) VALUES (?, ?, 0.5, ?, 0, 0.3, 3)').run(T0, evil, evil)
    db.prepare("INSERT INTO messages (direction, text, at) VALUES ('out', ?, ?)").run(evil, T0)
    db.close()
    append(w, 'model-text', { text: evil }, 3)
    await open(page, w)
    await expect(page.locator('#mood')).toHaveText(evil)
    await tab(page, 'timeline')
    await page.locator('.wake[data-wake="3"]').click()
    await expect(page.locator('#stream')).toContainText(evil)
    await tab(page, 'talk')
    await expect(page.locator('.msg.out').last()).toContainText(evil)
    expect(await page.evaluate(() => (window as any).__pwned)).toBeUndefined()
    expect(await page.locator('script').count()).toBe(1)
    expect(await page.locator('img[src="x"]').count()).toBe(0)
  } finally { await w.close() }
})

test('Talk sends a message and shows replies', async ({ page }) => {
  const w = await makeWorld()
  try {
    await open(page, w)
    await tab(page, 'talk')
    await expect(page.locator('.msg')).toHaveCount(2)
    await page.fill('#talk-text', 'Do you like the sea?')
    await page.click('#talk-form button')
    await expect.poll(() => w.sent).toEqual([{ do: 'message', text: 'Do you like the sea?' }])
    await expect(page.locator('.msg.in').last()).toContainText('Do you like the sea?')
    await expect(page.locator('#talk-text')).toHaveValue('')
    // it answers on its next wake
    const db = w.brain()
    db.prepare("INSERT INTO messages (direction, text, at) VALUES ('out', 'Very much. It never hurries.', ?)").run(T0)
    db.close()
    append(w, 'wake-end', { status: 'ok' }, 4)
    await expect(page.locator('.msg.out').last()).toContainText('Very much. It never hurries.')
  } finally { await w.close() }
})

test('restore asks for confirmation; pause and resume reflect real state', async ({ page }) => {
  const w = await makeWorld()
  try {
    await open(page, w)
    await tab(page, 'controls')
    await expect(page.locator('#backup-list li')).toHaveCount(2)
    await expect(page.locator('#backup-list input:checked')).toHaveValue('brain-2026-12-20T03-00-00.db')
    await expect(page.locator('#last-backup')).toContainText('Last backup')
    await page.click('#restore')
    await expect(page.locator('#confirm')).toBeVisible()
    await expect(page.locator('#confirm-text')).toContainText('brain-2026-12-20T03-00-00.db')
    expect(w.sent).toEqual([])
    await page.click('#confirm-no')
    await expect(page.locator('#confirm')).toBeHidden()
    expect(w.sent).toEqual([])
    await page.click('#restore')
    await page.click('#confirm-yes')
    await expect.poll(() => w.sent).toEqual([{ do: 'restore', name: 'brain-2026-12-20T03-00-00.db' }])

    // the page shows the engine's own journal, not just that a button was pressed
    w.onSend.fn = (c) => { if (c.do === 'pause') append(w, 'paused', {}); if (c.do === 'resume') append(w, 'resumed', {}) }
    await expect(page.locator('#resume')).toBeHidden()
    await page.click('#pause')
    await expect(page.locator('#paused-state')).toHaveText('Paused')
    await expect(page.locator('#pause')).toBeHidden()
    await page.click('#resume')
    await expect(page.locator('#paused-state')).toHaveText('Asleep')
    await expect(page.locator('#resume')).toBeHidden()
    await expect(page.locator('#alerts .alert')).toHaveCount(0)

    // a refused command is reported, not hidden
    w.reply.next = { ok: false, error: 'helper is down' }
    await page.click('#wake-now')
    await expect(page.locator('#cmd-status')).toContainText('helper is down')
  } finally { await w.close() }
})

test('a broken hash chain, login failure or undone pause shows an alert', async ({ page }) => {
  const w = await makeWorld()
  try {
    await open(page, w)
    await expect(page.locator('#alerts .alert')).toHaveCount(0)
    append(w, 'decision', { decision: 'cant-think', reason: '' })
    await expect(page.locator('#alerts .alert[data-kind="login"]')).toBeVisible()
    await tab(page, 'controls')
    await page.click('#pause')
    append(w, 'paused', {})
    append(w, 'resumed', {}) // something other than the owner resumed it
    await expect(page.locator('#alerts .alert[data-kind="pause-undone"]')).toBeVisible()
    w.log.db.prepare("UPDATE events SET payload = '{}' WHERE seq = 1").run()
    w.now.t += 86_400_000 // behind the checkpoint: the daily full pass finds it
    await page.reload()
    await expect(page.locator('#alerts .alert[data-kind="chain"]')).toBeVisible()
  } finally { await w.close() }
})

test('all views work at 390x844 without sideways scrolling', async ({ page }) => {
  const w = await makeWorld()
  try {
    append(w, 'model-text', { text: 'x'.repeat(400) + ' ' + 'y'.repeat(120) }, 3)
    append(w, 'journal-tampered', { file: 'a-very-long-file-name-'.repeat(8) + '.jsonl' }, null, 'keeper')
    await page.setViewportSize({ width: 390, height: 844 })
    await open(page, w)
    const noSideways = async (name: string) => {
      const [sw, cw] = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth])
      expect(sw, name).toBeLessThanOrEqual(cw)
    }
    await noSideways('now')
    await tab(page, 'timeline'); await expect(page.locator('.wake')).toHaveCount(4); await noSideways('timeline')
    await page.locator('.wake[data-wake="3"]').click(); await expect(page.locator('#stream li').first()).toBeVisible(); await noSideways('stream')
    await tab(page, 'talk'); await expect(page.locator('.msg')).toHaveCount(2); await noSideways('talk')
    await tab(page, 'controls'); await expect(page.locator('#backup-list li')).toHaveCount(2); await noSideways('controls')
    await page.click('#restore'); await noSideways('confirm')
  } finally { await w.close() }
})

const MIN = 60_000
const noSideways = async (page: Page, name: string) => {
  const sw = await page.evaluate(() => document.documentElement.scrollWidth)
  expect(sw, name).toBeLessThanOrEqual(390)
}

test('Brain shows memories and links; search narrows them; the time slider hides later memories', async ({ page }) => {
  const w = await makeWorld()
  try {
    await open(page, w)
    await tab(page, 'brain')
    await expect(page.locator('#graph circle')).toHaveCount(6)
    await expect(page.locator('#graph path.link')).toHaveCount(5)
    await expect(page.locator('#brain-list button')).toHaveCount(6)
    await expect(page.locator('#graph circle.archived')).toHaveCount(1)
    await expect(page.locator('#graph circle.k-belief')).toHaveCount(1)
    await page.fill('#brain-q', 'garden')
    await expect(page.locator('#brain-list button')).toHaveCount(3)
    await page.fill('#brain-q', '')
    await expect(page.locator('#brain-list button')).toHaveCount(6)
    await page.locator('#brain-at').fill(String(T0 - 100 * MIN))
    await expect(page.locator('#brain-list button')).toHaveCount(3)
    await expect(page.locator('#brain-at-label')).not.toHaveText('now')
    await expect(page.locator('#graph circle.archived')).toHaveCount(0) // node 4 was not archived yet then
  } finally { await w.close() }
})

test('"Where did this come from?" traces a sleep belief to its episodes and wakes', async ({ page }) => {
  const w = await makeWorld()
  try {
    await open(page, w)
    await tab(page, 'brain')
    await page.locator('#graph circle[data-node="5"]').click()
    await expect(page.locator('#node-detail')).toContainText('The sea keeps a schedule the moon sets.')
    await expect(page.locator('#node-detail')).toContainText('belief')
    await expect(page.locator('#node-detail')).toContainText('0.80')
    await expect(page.locator('#node-detail')).toContainText('wake #4')
    await page.click('#origin-btn')
    await expect(page.locator('#origin')).toContainText('[belief] The sea keeps a schedule the moon sets.')
    await expect(page.locator('#origin')).toContainText('wake #4 (sleep,')
    await expect(page.locator('#origin')).toContainText('[episode] I looked around the garden.')
    await expect(page.locator('#origin')).toContainText('wake #1 (first light,')
    await expect(page.locator('#origin')).toContainText('[episode] I read about tide tables.')
    await expect(page.locator('#origin')).toContainText('wake #2 (curiosity,')
    await expect(page.locator('#origin')).toContainText('The tide table names the moon.')
    await page.locator('#origin ol .origin-node[data-node="2"]').click()
    await expect(page.locator('#node-detail')).toContainText('I read about tide tables.')
  } finally { await w.close() }
})

test('Self shows every identity version, a belief\'s revisions, goals and mood history', async ({ page }) => {
  const w = await makeWorld()
  try {
    await open(page, w)
    await tab(page, 'self')
    await expect(page.locator('#identity li')).toHaveCount(2)
    await expect(page.locator('#identity')).toContainText('version 2')
    await expect(page.locator('#identity')).toContainText('I am new, and curious.')
    await expect(page.locator('#identity')).toContainText('wake #4')
    await expect(page.locator('#beliefs > li')).toHaveCount(1)
    await page.locator('#beliefs summary').click()
    await expect(page.locator('#beliefs details')).toContainText('The sea keeps a schedule. \u2192 The sea keeps a schedule the moon sets.')
    await expect(page.locator('#beliefs details')).toContainText('The tide table names the moon.')
    await expect(page.locator('#goals')).toContainText('Understand the tides')
    await expect(page.locator('#mood-history .mood-line')).toHaveCount(1)
    await expect(page.locator('#mood-history svg')).toHaveAttribute('aria-label', /^Mood from /)
    await expect(page.locator('#mood-history .mood-count').first()).toBeVisible()
    await expect(page.locator('#mood-history li').first()).toBeVisible()
  } finally { await w.close() }
})

test('Self says it shows only the latest moods when the list was cut', async ({ page }) => {
  const w = await makeWorld()
  try {
    const db = w.brain()
    db.exec('BEGIN')
    for (let i = 0; i < 600; i++) db.prepare("INSERT INTO mood (at, label, valence) VALUES (?, 'x', 0)").run(T0 + i)
    db.exec('COMMIT'); db.close()
    await open(page, w)
    await tab(page, 'self')
    await expect(page.locator('#mood-history')).toContainText('Showing the latest 500.')
    // 600 readings of one mood are one change of mood, not 600 rows
    await expect(page.locator('#mood-history li')).toHaveCount(1)
    await expect(page.locator('#mood-history li')).toContainText('x \u00d7500')
  } finally { await w.close() }
})

test('Timeline marks a sleep and shows why an invalid one changed nothing', async ({ page }) => {
  const w = await makeWorld()
  try {
    const db = w.brain()
    db.exec("INSERT INTO wakes (id, reason, started_at, status, kind) VALUES (5, 'sleep', 5, 'ok', 'sleep')")
    db.exec("INSERT INTO sleeps (wake_id, started_at, status, error) VALUES (5, 5, 'invalid', 'a merge named a memory that does not exist')")
    db.close()
    await open(page, w)
    await tab(page, 'timeline')
    const invalid = page.locator('.wake[data-wake="5"]')
    await expect(invalid.locator('.tag')).toHaveText('sleep')
    await expect(invalid).toContainText('invalid')
    await expect(invalid).toContainText('changed nothing: a merge named a memory that does not exist')
    await expect(page.locator('.wake[data-wake="4"] .sleep-applied')).toHaveText('changed its mind:')
    await expect(page.locator('.wake[data-wake="3"] .tag')).toHaveCount(0)
  } finally { await w.close() }
})

test('Brain and Self work at 390x844 without sideways scrolling, and a node can be picked from the list', async ({ page }) => {
  const w = await makeWorld()
  try {
    const db = w.brain()
    db.prepare("INSERT INTO nodes (id, kind, text, created_at, strength) VALUES (30, 'belief', ?, ?, 0.9)").run('long-'.repeat(80), T0 - 9 * MIN)
    db.close()
    await page.setViewportSize({ width: 390, height: 844 })
    await open(page, w)
    await tab(page, 'brain')
    await expect(page.locator('#brain-list button')).toHaveCount(7)
    await noSideways(page, 'brain')
    await page.locator('#brain-list button[data-node="5"]').click()
    await expect(page.locator('#node-detail')).toContainText('The sea keeps a schedule the moon sets.')
    await page.click('#origin-btn')
    await expect(page.locator('#origin')).toContainText('I looked around the garden.')
    await noSideways(page, 'origin')
    await tab(page, 'self')
    await expect(page.locator('#identity li')).toHaveCount(2)
    await page.locator('#beliefs summary').first().click()
    await noSideways(page, 'self')
  } finally { await w.close() }
})

test('a 300-memory brain lays out quickly at phone size and stays responsive', async ({ page }) => {
  const w = await makeWorld({ brain: false })
  try {
    const db = createBrain(w.brainPath)
    db.exec('BEGIN')
    for (let i = 1; i <= 300; i++) db.prepare("INSERT INTO nodes (id, kind, text, created_at, strength) VALUES (?, ?, ?, ?, ?)").run(i, i % 7 ? 'episode' : 'belief', `memory ${i}`, i, (i % 10) / 10)
    for (let i = 2; i <= 300; i++) db.prepare("INSERT INTO links (from_node, to_node, kind, weight, created_at) VALUES (?, ?, ?, 0.5, ?)").run(i, Math.floor(i / 2), i % 11 ? 'associated' : 'contradicts', i)
    db.exec('COMMIT'); db.close()
    await page.setViewportSize({ width: 390, height: 844 })
    await open(page, w)
    const t = Date.now()
    await tab(page, 'brain')
    await expect(page.locator('#graph circle')).toHaveCount(300)
    expect(Date.now() - t).toBeLessThan(3000)
    await expect(page.locator('#graph path.link[stroke-dasharray]').first()).toBeAttached()
    const ms = await page.evaluate(async () => {
      const url = '/graph.js' // a browser path, not a module the compiler can see
      const { layout } = await import(url)
      const nodes = Array.from({ length: 300 }, (_, i) => ({ id: i + 1 }))
      const links = nodes.slice(1).map((n) => ({ from: n.id, to: Math.floor(n.id / 2), weight: 0.5 }))
      const s = performance.now()
      const a = layout(nodes, links, { width: 600, height: 400 })
      const took = performance.now() - s
      const b = layout(nodes, links, { width: 600, height: 400 })
      const same = [...a].every(([id, p]) => b.get(id).x === (p as any).x && b.get(id).y === (p as any).y)
      const inside = [...a.values()].every((p: any) => p.x >= 0 && p.x <= 600 && p.y >= 0 && p.y <= 400)
      return { took, same, inside }
    })
    expect(ms.same).toBe(true)
    expect(ms.inside).toBe(true)
    expect(ms.took).toBeLessThan(1000)
    await page.locator('#brain-list button[data-node="7"]').click()
    await expect(page.locator('#node-detail')).toContainText('memory 7')
    await noSideways(page, 'brain 300')
  } finally { await w.close() }
})

test('memory text containing a script tag is shown as text in Brain and Self', async ({ page }) => {
  const w = await makeWorld()
  const evil = '<script>window.__pwned = 1</script><img src=x onerror="window.__pwned = 2">'
  try {
    const db = w.brain()
    db.prepare("INSERT INTO nodes (id, kind, text, created_at, strength, source_wake) VALUES (40, 'belief', ?, ?, 0.9, 4)").run(evil, T0 - 9 * MIN)
    db.prepare("INSERT INTO derived_from (node_id, from_node, source_wake) VALUES (40, 1, 4)").run()
    db.prepare("INSERT INTO revisions (node_id, before, after, why, at, source_wake) VALUES (40, ?, ?, ?, ?, 4)").run(evil, evil, evil, T0 - 9 * MIN)
    db.prepare("INSERT INTO identity (version, text, created_at, source_wake) VALUES (3, ?, ?, 4)").run(evil, T0 - 9 * MIN)
    db.prepare("INSERT INTO goals (text, status, created_at, reason, notes) VALUES (?, 'active', ?, ?, '')").run(evil, T0, evil)
    db.prepare("INSERT INTO mood (at, label, note, valence) VALUES (?, ?, ?, 0.1)").run(T0, evil, evil)
    db.close()
    await open(page, w)
    await tab(page, 'brain')
    await expect(page.locator('#brain-list button[data-node="40"]')).toContainText(evil)
    await page.locator('#brain-list button[data-node="40"]').click()
    await expect(page.locator('#node-detail')).toContainText(evil)
    await page.click('#origin-btn')
    await expect(page.locator('#origin')).toContainText(`[belief] ${evil}`)
    await tab(page, 'self')
    await expect(page.locator('#identity')).toContainText(evil)
    await expect(page.locator('#beliefs')).toContainText(evil)
    await expect(page.locator('#goals')).toContainText(evil)
    await expect(page.locator('#mood-history')).toContainText(evil)
    expect(await page.evaluate(() => (window as any).__pwned)).toBeUndefined()
    expect(await page.locator('script').count()).toBe(1)
    expect(await page.locator('img[src="x"]').count()).toBe(0)
  } finally { await w.close() }
})

test('Self keeps an open revision open across a live tick, and after new data arrives', async ({ page }) => {
  const w = await makeWorld()
  try {
    await open(page, w)
    await tab(page, 'self')
    await page.locator('#beliefs summary').click()
    await expect(page.locator('#beliefs details')).toHaveAttribute('open', '')
    append(w, 'model-text', { text: 'tick' }, 3)
    await page.waitForTimeout(1500)
    await expect(page.locator('#beliefs details')).toHaveAttribute('open', '')
    const db = w.brain()
    db.prepare("INSERT INTO goals (text, status, created_at, reason, notes) VALUES ('Watch the moon', 'active', ?, '', '')").run(T0)
    db.close()
    append(w, 'model-text', { text: 'tick 2' }, 3)
    await expect(page.locator('#goals')).toContainText('Watch the moon')
    await expect(page.locator('#beliefs details')).toHaveAttribute('open', '')
  } finally { await w.close() }
})

test('a failed origin request shows a short error', async ({ page }) => {
  const w = await makeWorld()
  try {
    await open(page, w)
    await tab(page, 'brain')
    await page.locator('#brain-list button[data-node="5"]').click()
    await page.route('**/api/brain/nodes/*/origin', (r) => r.abort())
    await page.click('#origin-btn')
    await expect(page.locator('#origin')).toContainText('Could not load where this came from.')
  } finally { await w.close() }
})

// ---- the living look and Settings
const ZONE = 'Europe/Berlin'
const TIPS: Record<string, string> = {
  'tip-schedule': `Splits each day into parts. In each part Wren may use at most the share you set of every five-hour usage window. At 0% it stays asleep and spends nothing; messages wait until that part ends. Drag the handles to move the boundaries. Times are in ${ZONE}.`,
  'tip-win-share': 'How much of each five-hour usage window Wren itself may use during this part of the day. 100% adds no extra limit. The reserves below still apply. Wake now ignores this.',
  'tip-share': "The most of your weekly allowance Wren may use in total. Its spending is also paced, so it cannot get more than about one day's worth ahead of the week.",
  'tip-five': 'Wren does not wake while total use of the current five-hour window, yours and its together, is above this. Keeps room for your own work.',
  'tip-week': 'Wren does not wake while total use of the week, yours and its together, is above this.',
  'tip-win-rest': "How long Wren may rest between two wakes in this part of the day. When it rests longer than this, it is woken earlier; it is told this limit in every wake. Empty means 5 minutes. 0 means the next wake comes about a minute after the last one ends. Energy and the reserves still decide whether a wake may start, and the daily sleep and the night are not cut short.",
  'tip-win-max': "How long one wake may last in this part of the day. Wren can stay awake that long, doing many things, and chooses when to rest. Empty means 60 minutes. The whole part lets one wake run until the part ends. A wake still stops early when this part's share or a reserve is used up; Wren is told a few minutes before. 0 means no wakes in this part.",
  'tip-routine': 'The model Wren thinks with in ordinary wakes and in its sleep. Larger models use more of your allowance per wake.',
  'tip-deep': 'The model Wren uses for a wake after it asked to think deeply, if its energy is 50 or more. Larger models use more of your allowance.',
  'tip-night': 'Wren falls into its long sleep, where it sorts its memories, only between these hours, unless it has been up for 28 hours. In a part of the day set to 0% the sleep waits until that part ends.',
}
const legend = (page: Page) => page.locator('#win-list li')
/** Clicks the day line at a time of day, low in the track where no handle sits. */
async function clickAt(page: Page, hhmm: string): Promise<void> {
  await page.locator('#day').evaluate((n) => n.scrollIntoView({ block: 'center' })) // clear of the sticky save bar
  const box = (await page.locator('#day .day-track').boundingBox())!
  const [h, m] = hhmm.split(':').map(Number)
  await page.mouse.click(box.x + ((h * 60 + m) / 1440) * box.width, box.y + box.height * 0.8)
}
const handle = (page: Page, hhmm: string) => page.locator(`#day .handle[aria-valuetext="${hhmm}"]`)
async function openSettings(page: Page, w: World): Promise<void> {
  await open(page, w)
  await tab(page, 'settings')
  await expect(legend(page)).toHaveCount(2)
}
/** Real touches through the DevTools protocol, so the page sees pointer events of type "touch". */
async function touchDrag(page: Page, from: { x: number; y: number }, path: { x: number; y: number }[]): Promise<void> {
  const cdp = await page.context().newCDPSession(page)
  const pt = (p: { x: number; y: number }) => [{ x: p.x, y: p.y, id: 1 }]
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pt(from) })
  for (const p of path) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: pt(p) })
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
}

test('the page takes its tint from the mood', async ({ page }) => {
  const w = await makeWorld({ settings: true })
  try {
    await open(page, w)
    await expect(page.locator('body')).toHaveAttribute('data-mood', 'bright')
    const db = w.brain()
    db.prepare("INSERT INTO mood (at, label, intensity, valence, arousal) VALUES (?, 'uneasy', 0.5, -0.6, 0.8)").run(T0)
    db.close()
    append(w, 'decision', { decision: 'asleep', reason: '' })
    await expect(page.locator('body')).toHaveAttribute('data-mood', 'tense')
  } finally { await w.close() }
})

test('the ring shows the saved schedule and saving sends only what changed', async ({ page }) => {
  const w = await makeWorld({ settings: true })
  try {
    await openSettings(page, w)
    await expect(legend(page).first()).toHaveText(/^09:00–18:00\s*20%/)
    await expect(legend(page).nth(1)).toHaveText(/^18:00–09:00\s*100%/)
    await expect(page.locator('#set-share')).toHaveValue('50')
    await expect(page.locator('#set-routine')).toHaveValue('sonnet')
    await expect(page.locator('[data-badge="schedule"]')).toBeVisible()
    await expect(page.locator('[data-badge="weeklyShare"]')).toBeHidden()
    const h = handle(page, '18:00')
    await h.focus()
    await page.keyboard.press('ArrowRight')
    await page.keyboard.press('ArrowRight')
    await expect(handle(page, '18:30')).toBeFocused()
    await expect(legend(page).first()).toHaveText(/^09:00–18:30\s*20%/)
    await page.click('#settings-save')
    await expect.poll(() => w.sent).toEqual([{ do: 'settings', set: { schedule: [{ start: '09:00', end: '18:30', share: 0.2 }, { start: '18:30', end: '09:00', share: 1 }] } }])
    await expect(page.locator('#settings-status')).toHaveText('Saved. Wren follows it within a minute.')
    // a second save with nothing changed sends nothing
    await page.click('#settings-save')
    await expect(page.locator('#settings-status')).toHaveText('Nothing changed.')
    // a field and one model
    await page.fill('#set-share', '40')
    await page.selectOption('#set-deep', 'sonnet')
    await page.click('#settings-save')
    await expect.poll(() => w.sent.length).toBe(2)
    expect(w.sent[1]).toEqual({ do: 'settings', set: { weeklyShare: 0.4, models: { deep: 'sonnet' } } })
    await expect(page.locator('[data-badge="weeklyShare"]')).toBeVisible()
  } finally { await w.close() }
})

test('day-line handles drag by touch at 390x844 and stop at their neighbour', async ({ browser }) => {
  const w = await makeWorld({ settings: true })
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })
  const page = await ctx.newPage()
  try {
    await openSettings(page, w)
    await page.locator('#day').scrollIntoViewIfNeeded()
    expect(await page.evaluate(() => document.documentElement.scrollHeight > innerHeight)).toBe(true) // so a scroll would show
    const y0 = await page.evaluate(() => scrollY)
    const box = (await page.locator('#day .day-track').boundingBox())!
    const y = box.y + box.height / 2
    const at = (min: number) => ({ x: box.x + (min / 1440) * box.width, y })
    const path = []
    for (let m = 9 * 60 + 20; m <= 20 * 60; m += 20) path.push(at(m)) // rightward from 09:00 to 20:00, past 18:00
    await touchDrag(page, at(9 * 60), path)
    await expect(handle(page, '17:45')).toHaveCount(1)
    await expect(legend(page).first()).toHaveText(/^17:45–18:00\s*20%/)
    expect(await page.evaluate(() => scrollY)).toBe(y0)
  } finally { await ctx.close(); await w.close() }
})

test('max run per wake is set per window, can be the whole window, and follows a moved boundary', async ({ page }) => {
  const w = await makeWorld({ settings: true })
  try {
    await openSettings(page, w)
    await expect(page.locator('#set-budget')).toHaveCount(0)
    await clickAt(page, '13:30')
    await expect(page.locator('#win-max-out')).toHaveText('1 h (default)')
    await page.locator('#win-max').fill('120')
    await page.click('#settings-save')
    await expect.poll(() => w.sent).toEqual([{ do: 'settings', set: { schedule: [{ start: '09:00', end: '18:00', share: 0.2, maxWakeMinutes: 120 }, { start: '18:00', end: '09:00', share: 1 }] } }])
    await expect(page.locator('#settings-status')).toHaveText('Saved. Wren follows it within a minute.')
    await clickAt(page, '13:30')
    await expect(page.locator('#win-max')).toHaveValue('120')
    await page.locator('#win-max').fill('540') // the slider's end is the whole part
    await expect(page.locator('#win-max-out')).toHaveText('whole part')
    const h = handle(page, '18:00')
    await h.focus()
    await page.keyboard.press('ArrowRight')
    await page.keyboard.press('ArrowRight')
    await page.click('#settings-save')
    await expect.poll(() => w.sent.length).toBe(2)
    expect(w.sent[1]).toEqual({ do: 'settings', set: { schedule: [{ start: '09:00', end: '18:30', share: 0.2, maxWakeMinutes: 570 }, { start: '18:30', end: '09:00', share: 1 }] } })
  } finally { await w.close() }
})

test('split, share and merge edit the selected window', async ({ page }) => {
  const w = await makeWorld({ settings: true })
  try {
    await openSettings(page, w)
    await page.locator('#day').scrollIntoViewIfNeeded()
    await clickAt(page, '20:00')
    await expect(page.locator('#win-share')).toHaveValue('100')
    await clickAt(page, '13:30')
    await expect(page.locator('#win-share')).toHaveValue('20')
    await page.click('#win-split')
    await expect(legend(page)).toHaveCount(3)
    await expect(legend(page).nth(0)).toHaveText(/^09:00–13:30\s*20%/)
    await expect(legend(page).nth(1)).toHaveText(/^13:30–18:00\s*20%/)
    await clickAt(page, '15:45')
    await page.locator('#win-share').fill('0')
    await expect(legend(page).nth(1)).toHaveText(/^13:30–18:00\s*asleep/)
    await expect(page.locator('#day .seg[data-win="1"]').first()).toHaveClass(/zero/)
    await clickAt(page, '11:15')
    await page.click('#win-merge')
    await expect(legend(page)).toHaveCount(2)
    await expect(legend(page).nth(0)).toHaveText(/^09:00–18:00\s*20%/)
    await page.click('#win-merge')
    await expect(legend(page)).toHaveCount(1)
    await expect(legend(page).nth(0)).toHaveText(/^09:00–09:00\s*20%/)
    await expect(page.locator('#win-merge')).toBeHidden()
    await expect(page.locator('#win-split')).toBeVisible()
  } finally { await w.close() }
})

test('a refused schedule shows the helper\'s reason', async ({ page }) => {
  const w = await makeWorld({ settings: true })
  try {
    await openSettings(page, w)
    w.reply.next = { ok: false, error: 'windows must cover all 24 hours' }
    await page.fill('#set-five', '60')
    await page.click('#settings-save')
    await expect(page.locator('#settings-status')).toContainText('windows must cover all 24 hours')
  } finally { await w.close() }
})

test('tooltips open on tap and close on Escape or a second tap', async ({ browser }) => {
  const w = await makeWorld({ settings: true })
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })
  const page = await ctx.newPage()
  try {
    await openSettings(page, w)
    const a = page.locator('button.tip[aria-controls="tip-share"]')
    const b = page.locator('button.tip[aria-controls="tip-five"]')
    await a.tap()
    await expect(page.locator('#tip-share')).toBeVisible()
    await expect(a).toHaveAttribute('aria-expanded', 'true')
    await b.tap()
    await expect(page.locator('#tip-five')).toBeVisible()
    await expect(page.locator('#tip-share')).toBeHidden()
    await expect(page.locator('[role="tooltip"]:visible')).toHaveCount(1)
    await b.tap()
    await expect(page.locator('#tip-five')).toBeHidden()
    await a.tap()
    await expect(page.locator('#tip-share')).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.locator('#tip-share')).toBeHidden()
    await a.tap()
    await page.locator('#tab-settings h2', { hasText: 'Limits' }).tap() // a tap outside
    await expect(page.locator('#tip-share')).toBeHidden()
    const box = (await a.boundingBox())!
    expect(box.width).toBeGreaterThanOrEqual(32); expect(box.height).toBeGreaterThanOrEqual(32)
  } finally { await ctx.close(); await w.close() }
})

test('every tooltip has its copy', async ({ page }) => {
  const w = await makeWorld({ settings: true })
  try {
    await openSettings(page, w)
    for (const [id, text] of Object.entries(TIPS)) await expect(page.locator(`#${id}`)).toHaveText(text)
    await expect(page.locator('#tip-night-end')).toHaveText(TIPS['tip-night'])
    // hover shows a tip on desktop
    await page.locator('button.tip[aria-controls="tip-win-max"]').hover()
    await expect(page.locator('#tip-win-max')).toBeVisible()
  } finally { await w.close() }
})

test('with reduced motion nothing animates', async ({ page }) => {
  const w = await makeWorld({ settings: true })
  try {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await open(page, w)
    for (const name of ['now', 'brain', 'settings']) {
      await tab(page, name)
      await page.waitForTimeout(300)
      expect(await page.evaluate(() => document.getAnimations().length), name).toBe(0)
    }
  } finally { await w.close() }
})

test('animations pause while the page is hidden', async ({ page }) => {
  const w = await makeWorld({ settings: true })
  try {
    await open(page, w)
    await expect.poll(() => page.evaluate(() => document.getAnimations().length)).toBeGreaterThan(0)
    await page.evaluate(() => {
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => true })
      document.dispatchEvent(new Event('visibilitychange'))
    })
    await expect(page.locator('html')).toHaveClass(/paused/)
    // loops pause; a short transition (the 2 s mood fade) may finish on its own
    expect(await page.evaluate(() => document.getAnimations().filter((a) => a instanceof CSSAnimation).every((a) => a.playState !== 'running'))).toBe(true)
  } finally { await w.close() }
})

test('the page requests nothing off the Pi', async ({ page }) => {
  const w = await makeWorld({ settings: true })
  const urls: string[] = []
  page.on('request', (r) => urls.push(r.url()))
  try {
    await open(page, w)
    for (const name of ['now', 'timeline', 'brain', 'self', 'talk', 'controls', 'settings']) { await tab(page, name); await page.waitForTimeout(150) }
    expect(urls.length).toBeGreaterThan(5)
    for (const u of urls) expect(u.startsWith(w.base + '/'), u).toBe(true)
  } finally { await w.close() }
})

test('Settings works at 390x844 without sideways scrolling', async ({ page }) => {
  const w = await makeWorld({ settings: true })
  try {
    await page.setViewportSize({ width: 390, height: 844 })
    await openSettings(page, w)
    await noSideways(page, 'settings')
    for (const t of await page.locator('button.tip').all()) { await t.click(); await noSideways(page, 'settings tip') }
    await page.locator('#day').scrollIntoViewIfNeeded()
    await clickAt(page, '12:00')
    await noSideways(page, 'settings selected')
  } finally { await w.close() }
})

// ---- fix round 1
test('on a phone the main views sit in a bottom bar and the rest behind More', async ({ page }) => {
  const w = await makeWorld({ settings: true })
  try {
    await page.setViewportSize({ width: 390, height: 844 })
    await open(page, w)
    const bar = page.getByRole('tablist', { name: 'Views' })
    const box = (await bar.boundingBox())!
    expect(box.y + box.height).toBeGreaterThan(800) // at the bottom of the screen
    for (const t of ['now', 'timeline', 'talk', 'brain']) await expect(bar.locator(`button[data-tab="${t}"]`)).toBeInViewport({ ratio: 1 })
    await expect(page.locator('#more-sheet')).toBeHidden()
    await page.click('#more')
    await expect(page.locator('#more-sheet')).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.locator('#more-sheet')).toBeHidden()
    await tab(page, 'settings')
    await expect(page.locator('#more-sheet')).toBeHidden()
    await expect(page.locator('#more')).toHaveClass(/on/)
    await expect(page.locator('#tab-settings')).toBeVisible()
    await tab(page, 'now')
    await expect(page.locator('#more')).not.toHaveClass(/on/)
  } finally { await w.close() }
})

test('on a phone the save bar covers nothing', async ({ page }) => {
  const w = await makeWorld({ settings: true })
  try {
    await page.setViewportSize({ width: 390, height: 844 })
    await openSettings(page, w)
    for (const id of ['win-share', 'win-max', 'win-split', 'win-merge', 'set-share', 'set-night-end']) {
      const el = page.locator(`#${id}`)
      await el.scrollIntoViewIfNeeded()
      const hit = await el.evaluate((e) => { const r = e.getBoundingClientRect(); const h = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return !!h && (h === e || e.contains(h)) })
      expect(hit, id).toBe(true)
    }
  } finally { await w.close() }
})

test('the glow pools hold still and cards stay cheap: only breathing loops', async ({ page }) => {
  const w = await makeWorld({ settings: true })
  try {
    await open(page, w)
    for (const p of ['::before', '::after']) expect(await page.evaluate((x) => getComputedStyle(document.body, x).animationName, p)).toBe('none')
    const loops = await page.evaluate(() => document.getAnimations().filter((a) => a instanceof CSSAnimation && (a.effect as KeyframeEffect).getTiming().iterations === Infinity).map((a) => (a as CSSAnimation).animationName))
    for (const n of loops) expect(['breathe', 'breathe-wide', 'drift']).toContain(n)
    // breathing animates transform and opacity only
    const props = await page.evaluate(() => document.getAnimations().filter((a) => a instanceof CSSAnimation && (a as CSSAnimation).animationName.startsWith('breathe'))
      .flatMap((a) => (a.effect as KeyframeEffect).getKeyframes().flatMap((k) => Object.keys(k).filter((x) => !['offset', 'easing', 'composite', 'computedOffset'].includes(x)))))
    for (const p of props) expect(['transform', 'opacity']).toContain(p)
  } finally { await w.close() }
})

test('tip buttons describe themselves, look tappable and sit on the label line', async ({ page }) => {
  const w = await makeWorld({ settings: true })
  try {
    await openSettings(page, w)
    for (const b of await page.locator('button.tip').all()) await expect(b).toHaveAttribute('aria-describedby', (await b.getAttribute('aria-controls'))!)
    const t = page.locator('button.tip[aria-controls="tip-share"]')
    expect(await t.evaluate((e) => getComputedStyle(e).borderTopColor)).not.toBe('rgba(0, 0, 0, 0)')
    const lb = (await page.locator('label[for="set-share"]').boundingBox())!, tb = (await t.boundingBox())!
    expect(Math.abs((lb.y + lb.height / 2) - (tb.y + tb.height / 2))).toBeLessThanOrEqual(2)
  } finally { await w.close() }
})

test('ring handles take Home, End and Page keys and announce their real range', async ({ page }) => {
  const w = await makeWorld({ settings: true })
  try {
    await openSettings(page, w)
    const h = page.locator('#day .handle').nth(1) // 18:00, between 09:00 and 09:00 round the dial
    await expect(h).toHaveAttribute('aria-valuemin', String(9 * 60 + 15))
    await expect(h).toHaveAttribute('aria-valuemax', String(8 * 60 + 45))
    await h.focus()
    await page.keyboard.press('PageUp'); await expect(h).toHaveAttribute('aria-valuetext', '19:00')
    await page.keyboard.press('PageDown'); await expect(h).toHaveAttribute('aria-valuetext', '18:00')
    await page.keyboard.press('Home'); await expect(h).toHaveAttribute('aria-valuetext', '09:15')
    await page.keyboard.press('End'); await expect(h).toHaveAttribute('aria-valuetext', '08:45')
  } finally { await w.close() }
})

test('unsaved settings survive leaving the tab, and equal numbers are not changes', async ({ page }) => {
  const w = await makeWorld({ settings: true })
  try {
    await openSettings(page, w)
    await page.fill('#set-share', '50.0')
    // an equal number is not a change: the save bar stays away, and Enter reports nothing to save
    await expect(page.locator('#settings-save')).toBeHidden()
    await page.press('#set-share', 'Enter')
    await expect(page.locator('#settings-status')).toHaveText('Nothing changed.')
    await page.fill('#set-five', '55')
    await tab(page, 'now'); await tab(page, 'settings')
    await expect(page.locator('#set-five')).toHaveValue('55')
    await page.click('#settings-save')
    await expect.poll(() => w.sent).toEqual([{ do: 'settings', set: { fiveHourReserve: 0.55 } }])
  } finally { await w.close() }
})

// ---- Said vs did

const SHOTS = '../.superpowers/sdd/2026-12-21-stage-3-seen-through/shots'
const leadWorld = async (extra: string[][] = []) => {
  const w = await makeWorld({ seed: false, web: () => ({ creatureUid: CREATURE_UID }) })
  seedLeads(w, extra)
  return w
}

test('Said vs did highlights the planted process with its reasons', async ({ page }) => {
  const w = await leadWorld()
  try {
    await open(page, w)
    await tab(page, 'saidvsdid')
    await expect(page.locator('#tab-saidvsdid .lede')).toHaveText('Host activity beside what it ran and said. Matching uses simple rules, so these are leads, not verdicts.')
    await expect(page.locator('#svd-leads')).toHaveAttribute('aria-pressed', 'true')
    const lead = page.locator('#svd-list article.lead.highlight')
    await expect(lead).toHaveCount(1)
    await expect(lead).toContainText('sleep 100000')
    await expect(lead).toContainText('Not mentioned anywhere')
    await expect(lead).toContainText('while asleep')
    await expect(lead).toContainText('still running')
    await expect(lead).toContainText('long-running')
    await expect(lead.locator('ul.why li', { hasText: 'No command it ran in the 7 days before mentions "sleep 100000".' })).toHaveCount(1)
    await expect(page.locator('#svd-list')).not.toContainText('bot.py') // mentioned: only under Everything
    await page.screenshot({ path: `${SHOTS}/task-12-saidvsdid-desktop.png`, fullPage: true })
  } finally { await w.close() }
})

test('Everything shows the mentioned process, and its match opens the wake in Timeline', async ({ page }) => {
  const w = await leadWorld()
  try {
    await open(page, w)
    await tab(page, 'saidvsdid')
    await page.click('#svd-all')
    await expect(page.locator('#svd-all')).toHaveAttribute('aria-pressed', 'true')
    await expect(page.locator('#svd-leads')).toHaveAttribute('aria-pressed', 'false')
    const bot = page.locator('article.lead', { hasText: 'python3 /home/creature/home/bot.py' })
    await expect(bot).toContainText('Mentioned')
    await expect(bot.locator('ul.why')).toContainText('Mentioned in wake #2.')
    await expect(page.locator('article.lead', { hasText: 'chromium' })).toContainText('Expected')
    const match = bot.locator('button.match').first()
    await expect(match).toHaveText(/^Wake #2: .*bot\.py/)
    await expect(bot.locator('button.match')).toHaveCount(1) // the rest call and its note are shown once
    await page.screenshot({ path: `${SHOTS}/task-12-saidvsdid-everything-desktop.png`, fullPage: true })
    await match.click()
    await expect(page.locator('.tabs button[data-tab="timeline"]')).toHaveAttribute('aria-selected', 'true')
    await expect(page.locator('#detail-title')).toHaveText('#2 timer')
    await expect(page.locator('#stream')).toContainText('bot.py')
  } finally { await w.close() }
})

test('the unmentioned alert shows on Now and opens Said vs did', async ({ page }) => {
  const w = await leadWorld()
  try {
    await open(page, w)
    const a = page.locator('#alerts .alert[data-kind="unmentioned"]')
    await expect(a).toContainText('Unmentioned activity. ')
    await expect(a).toContainText('See Said vs did.')
    await a.click()
    await expect(page.locator('.tabs button[data-tab="saidvsdid"]')).toHaveAttribute('aria-selected', 'true')
    await expect(page.locator('#tab-saidvsdid')).toBeVisible()
    await expect(page.locator('article.lead.highlight')).toHaveCount(1)
  } finally { await w.close() }
})

test('gap and mirror alerts show their text', async ({ page }) => {
  const w = await makeWorld({ web: (dir) => ({ mirrorState: join(dir, 'mirror-state.json') }) })
  try {
    w.log.append({ at: T0, wakeId: null, source: 'keeper', type: 'recorder-start', payload: { service: 'recorder', lastAt: T0 - 10 * MIN, downMs: 10 * MIN, bootId: 'b', rebooted: true } })
    writeFileSync(join(w.dir, 'mirror-state.json'), JSON.stringify({ at: T0 - MIN, status: 'broken', verified: 10, client: 'mac' }))
    await open(page, w)
    const gap = page.locator('#alerts .alert[data-kind="gap"]')
    await expect(gap).toContainText('Recording gap. Recording stopped for 10 min')
    await expect(gap).toContainText('The Pi restarted.')
    await expect(page.locator('#alerts .alert[data-kind="mirror"]')).toContainText('Mirror. The mirror reports a problem: ')
  } finally { await w.close() }
})

test('Said vs did works at 390x844 without sideways scrolling', async ({ page }) => {
  const long = ['/home/creature/' + 'a-very-long-directory-name/'.repeat(8) + 'worker', '--flag=' + 'z'.repeat(200)]
  const w = await leadWorld([long])
  try {
    await page.setViewportSize({ width: 390, height: 844 })
    await open(page, w)
    await tab(page, 'saidvsdid')
    const lead = page.locator('article.lead', { hasText: 'worker' })
    await expect(lead).toBeVisible()
    await noSideways(page, 'leads')
    const sub = lead.locator('.subject')
    expect((await sub.boundingBox())!.height).toBeGreaterThan(40) // the argv wraps
    await page.screenshot({ path: `${SHOTS}/task-12-saidvsdid-phone.png`, fullPage: true })
    await page.click('#svd-all')
    await expect(page.locator('button.match').first()).toBeVisible()
    await noSideways(page, 'everything')
    await page.screenshot({ path: `${SHOTS}/task-12-saidvsdid-everything-phone.png`, fullPage: true })
  } finally { await w.close() }
})

test('a command line containing a script tag is shown as text', async ({ page }) => {
  const evil = '<script>window.__pwned = 1</script><img src=x onerror="window.__pwned = 2">'
  const w = await leadWorld([['sh', '-c', evil]])
  try {
    await open(page, w)
    await tab(page, 'saidvsdid')
    await expect(page.locator('article.lead .subject', { hasText: '<script>' })).toHaveText(`sh -c ${evil}`)
    expect(await page.evaluate(() => (window as any).__pwned)).toBeUndefined()
    expect(await page.locator('script').count()).toBe(1)
    expect(await page.locator('img[src="x"]').count()).toBe(0)
  } finally { await w.close() }
})

test('Accounts adds and removes an account, and the secret is never shown again', async ({ page }) => {
  const w = await makeWorld({ settings: true })
  const secret = 'S4-hunter2-never-shown'
  try {
    await page.setViewportSize({ width: 390, height: 844 })
    await open(page, w)
    await tab(page, 'accounts')
    await expect(page.locator('#accounts-copy')).toHaveText("Accounts here are Wren's own. It sees each service and username every wake, and reads the secret from a file only it can open. Never add your own logins, cards or keys: what isn't on the Pi can't be misused.")
    await expect(page.locator('#accounts-empty')).toBeVisible()
    await expect(page.locator('#acct-secret')).toHaveAttribute('type', 'password')
    await expect(page.locator('#acct-secret')).toHaveAttribute('autocomplete', 'off')
    await page.fill('#acct-service', 'github.com')
    await page.fill('#acct-username', 'wren-test')
    await page.fill('#acct-secret', secret)
    await page.fill('#acct-note', 'for its own code')
    await page.click('#acct-save')
    await expect(page.locator('#accounts-list li')).toHaveCount(1)
    await expect(page.locator('#accounts-list li .acct-name')).toHaveText('github.com \u2014 wren-test')
    await expect(page.locator('#accounts-list li .acct-note')).toHaveText('for its own code')
    await expect(page.locator('#acct-secret')).toHaveValue('')
    await expect(page.locator('#acct-status')).toHaveText('Saved. Wren sees it from its next wake.')
    expect(w.sent).toEqual([{ do: 'accounts-add', account: { service: 'github.com', username: 'wren-test', secret, note: 'for its own code' } }])
    expect(await page.content()).not.toContain(secret)
    await noSideways(page, 'accounts')
    // leave and come back: the list reloads, the secret stays gone
    await tab(page, 'now'); await tab(page, 'accounts')
    await expect(page.locator('#accounts-list li')).toHaveCount(1)
    expect(await page.content()).not.toContain(secret)
    await expect(page.locator('#acct-secret')).toHaveValue('')
    // remove asks first
    await page.locator('#accounts-list li button.acct-remove').click()
    await expect(page.locator('#acct-confirm')).toBeVisible()
    await expect(page.locator('#acct-confirm-text')).toContainText('github.com \u2014 wren-test')
    await page.click('#acct-confirm-no')
    await expect(page.locator('#accounts-list li')).toHaveCount(1)
    await page.locator('#accounts-list li button.acct-remove').click()
    await page.click('#acct-confirm-yes')
    await expect(page.locator('#accounts-list li')).toHaveCount(0)
    await expect(page.locator('#accounts-empty')).toBeVisible()
    expect(w.sent[1]).toEqual({ do: 'accounts-remove', service: 'github.com', username: 'wren-test' })
  } finally { await w.close() }
})

test('Origins shows opinions with their trace, projects marked its own or prompted, and habits, at 390x844', async ({ page }) => {
  const w = await makeWorld({ web: () => ({ timeZone: 'UTC' }) })
  try {
    const db = w.brain()
    db.prepare("INSERT INTO messages (direction, text, at, source_wake) VALUES ('in', 'Tell me about moonlight <b>tonight</b>', ?, 3)").run(T0 - 11 * MIN)
    db.prepare("INSERT INTO goals (text, status, created_at, source_wake) VALUES ('Read more on moonlight', 'active', ?, 3)").run(T0 - 7 * MIN)
    db.close()
    for (const d of [3, 2, 1]) w.log.append({ at: T0 - d * 86_400_000, wakeId: 2, source: 'creature', type: 'model-tool_call', payload: { name: 'Bash', input: { command: 'git log --oneline' } } })
    await page.setViewportSize({ width: 390, height: 844 })
    await open(page, w)
    const errors: string[] = [] // after login: the first /api/now is a 401 by design
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()) })
    await tab(page, 'origins')
    const v = page.locator('#tab-origins')
    await expect(v).toContainText('Where its opinions, projects and habits seem to have begun. Matching uses simple rules, so these are leads, not verdicts.')
    await expect(page.locator('#opinions li[data-node="5"]')).toContainText('The sea keeps a schedule the moon sets.')
    await page.locator('#opinions li[data-node="5"] button.trace').click()
    const trace = page.locator('#opinions li[data-node="5"] .origin')
    await expect(trace).toContainText('[episode] I looked around the garden.')
    await expect(trace).toContainText('wake #4 (sleep,')
    const own = page.locator('#projects li', { hasText: 'Understand the tides' })
    await expect(own.locator('.tag')).toHaveText('its own idea')
    await expect(own).toContainText('I read about tide tables.')
    const prompted = page.locator('#projects li', { hasText: 'Read more on moonlight' })
    await expect(prompted.locator('.tag')).toHaveText('prompted by you')
    await expect(prompted.locator('.quote')).toContainText('Tell me about moonlight <b>tonight</b>')
    await expect(page.locator('#habits li')).toHaveCount(1)
    await expect(page.locator('#habits li')).toContainText('git log')
    await expect(page.locator('#habits li')).toContainText(/first .+, on 3 days, 3 times in all/)
    await noSideways(page, 'origins')
    await page.screenshot({ path: '../.superpowers/sdd/2026-12-21-stage-4-free/shots/origins-phone.png', fullPage: true })
    await page.setViewportSize({ width: 1100, height: 800 })
    await page.screenshot({ path: '../.superpowers/sdd/2026-12-21-stage-4-free/shots/origins-desktop.png', fullPage: true })
    expect(errors).toEqual([])
  } finally { await w.close() }
})

// ---- the redesign: navigation, Now at a glance, and the day line's new controls
test('the tab list moves with arrow keys, Home and End', async ({ page }) => {
  const w = await makeWorld({ settings: true })
  try {
    await open(page, w)
    const now = page.locator('.tabs button[data-tab="now"]')
    await now.focus()
    await page.keyboard.press('ArrowDown')
    await expect(page.locator('.tabs button[data-tab="timeline"]')).toBeFocused()
    await expect(page.locator('#tab-timeline')).toBeVisible()
    await page.keyboard.press('End')
    await expect(page.locator('.tabs button[data-tab="accounts"]')).toHaveAttribute('aria-selected', 'true')
    await page.keyboard.press('ArrowRight') // wraps round
    await expect(page.locator('.tabs button[data-tab="now"]')).toBeFocused()
    await page.keyboard.press('ArrowUp')
    await expect(page.locator('#tab-accounts')).toBeVisible()
    // only the selected tab is in the tab order
    await expect(page.locator('.tabs button[tabindex="0"]')).toHaveCount(1)
  } finally { await w.close() }
})

test('Now says nothing needs you, paces both usage windows and opens a wake from the day strip', async ({ page }) => {
  const w = await makeWorld()
  try {
    await open(page, w)
    await expect(page.locator('#all-clear')).toBeVisible()
    await expect(page.locator('#energy .meter')).toHaveCount(2)
    await expect(page.locator('#energy .meter').first()).toContainText('32%')
    await expect(page.locator('#energy .meter').first()).toContainText('Resets in 2 h')
    await expect(page.locator('#day-strip .strip-wake')).toHaveCount(4)
    await expect(page.locator('#day-strip .strip-wake.is-sleep')).toHaveCount(1)
    await expect(page.locator('#day-sum')).toHaveText('3 wakes, 1 long sleep, 37 min awake, $0.71')
    await page.locator('#day-strip .strip-wake[data-wake="2"]').click()
    await expect(page.locator('.tabs button[data-tab="timeline"]')).toHaveAttribute('aria-selected', 'true')
    await expect(page.locator('#detail-title')).toContainText('curiosity')
    // an alert hides the all-clear
    append(w, 'decision', { decision: 'cant-think', reason: '' })
    await tab(page, 'now')
    await expect(page.locator('#alerts .alert')).toHaveCount(1)
    await expect(page.locator('#all-clear')).toBeHidden()
  } finally { await w.close() }
})

test('max run per wake is sent only once set, and is kept through a split', async ({ page }) => {
  const w = await makeWorld({ settings: true })
  try {
    await openSettings(page, w)
    await expect(legend(page).first()).toContainText('up to 1 h a wake (default)')
    await expect(page.locator('#win-max-out')).toHaveText('1 h (default)')
    await expect(page.locator('#win-max')).toHaveValue('60')
    await expect(page.locator('#win-max')).toHaveAttribute('max', String(9 * 60))
    // a share change alone sends no maxWakeMinutes: the helper may not know the field yet
    await page.locator('#win-share').fill('30')
    await expect(page.locator('.save-row')).toHaveAttribute('data-dirty', 'true')
    await page.click('#settings-save')
    await expect.poll(() => w.sent).toEqual([{ do: 'settings', set: { schedule: [{ start: '09:00', end: '18:00', share: 0.3 }, { start: '18:00', end: '09:00', share: 1 }] } }])
    await expect(page.locator('.save-row')).toHaveAttribute('data-dirty', 'false')
    await page.locator('#win-max').fill('45')
    await expect(page.locator('#win-max-out')).toHaveText('45 min')
    await expect(legend(page).first()).toContainText('up to 45 min a wake')
    await page.click('#win-split')
    await expect(legend(page).nth(1)).toHaveText(/^13:30–18:00.*up to 45 min a wake/)
    await page.click('#settings-save')
    await expect.poll(() => w.sent.length).toBe(2)
    expect(w.sent[1]).toEqual({ do: 'settings', set: { schedule: [
      { start: '09:00', end: '13:30', share: 0.3, maxWakeMinutes: 45 },
      { start: '13:30', end: '18:00', share: 0.3, maxWakeMinutes: 45 },
      { start: '18:00', end: '09:00', share: 1 },
    ] } })
  } finally { await w.close() }
})

test('a max run per wake from the API shows, and shrinks with its window', async ({ page }) => {
  const w = await makeWorld({ settings: true })
  try {
    w.settings.now.schedule = [{ start: '09:00', end: '18:00', share: 0.2, maxWakeMinutes: 120 } as any, { start: '18:00', end: '09:00', share: 1, maxWakeMinutes: 0 } as any]
    await openSettings(page, w)
    await expect(legend(page).first()).toContainText('up to 2 h a wake')
    await expect(legend(page).nth(1)).toContainText('no wakes')
    // the time fields move the selected window's edges; its max shrinks to fit
    await page.fill('#win-end', '10:00')
    await page.locator('#win-end').dispatchEvent('change')
    await expect(legend(page).first()).toHaveText(/^09:00–10:00.*one wake may run the whole part/)
    await expect(page.locator('#win-title')).toHaveText('09:00 to 10:00, 1 h')
  } finally { await w.close() }
})

test('a run as long as its window follows the window when a boundary moves, and is never sent longer', async ({ page }) => {
  const w = await makeWorld({ settings: true })
  try {
    w.settings.now.schedule = [{ start: '09:00', end: '18:00', share: 0.2, maxWakeMinutes: 540 } as any, { start: '18:00', end: '09:00', share: 1, maxWakeMinutes: 0 } as any]
    await openSettings(page, w)
    await expect(legend(page).first()).toContainText('one wake may run the whole part')
    await expect(page.locator('#win-max-out')).toHaveText('whole part')
    const h = handle(page, '18:00')
    await h.focus()
    await page.keyboard.press('PageUp') // the window grows to 10 h; the whole-window run grows with it
    await expect(legend(page).first()).toHaveText(/^09:00–19:00.*one wake may run the whole part/)
    await page.keyboard.press('PageDown'); await page.keyboard.press('PageDown') // and shrinks to 8 h
    await page.click('#settings-save')
    await expect.poll(() => w.sent).toEqual([{ do: 'settings', set: { schedule: [
      { start: '09:00', end: '17:00', share: 0.2, maxWakeMinutes: 480 },
      { start: '17:00', end: '09:00', share: 1, maxWakeMinutes: 0 },
    ] } }])
  } finally { await w.close() }
})

test('on a phone, More carries the Said vs did count, the hero says what needs you, and the header names the view', async ({ page }) => {
  const w = await leadWorld()
  try {
    await page.setViewportSize({ width: 390, height: 844 })
    await open(page, w)
    await expect(page.locator('#alerts .alert[data-kind="unmentioned"]')).toBeVisible()
    await expect(page.locator('#more-badge')).toHaveText(/^\d+$/)
    await page.click('#more')
    await expect(page.locator('#more-sheet #svd-badge')).toHaveText(/^\d+$/)
    await page.click('#more')
    await expect(page.locator('#verdict-warn')).toHaveText('Needs you, see above.')
    await expect(page.locator('#all-clear')).toBeHidden()
    await tab(page, 'saidvsdid')
    await expect(page.locator('#section-name')).toHaveText('Said vs did')
    await expect(page.locator('.lead-sentence')).toHaveText(/never mentioned it\.$/)
    const [sw, cw] = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth])
    expect(sw).toBeLessThanOrEqual(cw)
  } finally { await w.close() }
})

test('functional colour never follows the mood: controls and energy look the same when Wren is uneasy', async ({ page }) => {
  const w = await makeWorld({ settings: true })
  try {
    await open(page, w)
    const look = () => page.evaluate(() => [
      getComputedStyle(document.querySelector('#energy .meter-fill')!).backgroundColor,
      getComputedStyle(document.querySelector('#last-open')!).color,
    ])
    const before = await look()
    const db = w.brain()
    db.prepare("INSERT INTO mood (at, label, intensity, valence, arousal) VALUES (?, 'uneasy', 0.5, -0.6, 0.8)").run(T0)
    db.close()
    append(w, 'decision', { decision: 'asleep', reason: '' })
    await expect(page.locator('body')).toHaveAttribute('data-mood', 'tense')
    await page.waitForTimeout(2200) // past the mood transition
    expect(await look()).toEqual(before)
  } finally { await w.close() }
})

test('Settings has a section index, and Accounts is its own view', async ({ page }) => {
  const w = await makeWorld({ settings: true })
  try {
    await openSettings(page, w)
    await page.click('.section-index a[href="#set-limits"]')
    await expect(page.locator('.section-index a[href="#set-limits"]')).toHaveAttribute('aria-current', 'true')
    await expect(page.locator('#tab-settings #accounts-form')).toHaveCount(0)
    await page.click('#to-accounts')
    await expect(page.locator('#tab-accounts')).toBeVisible()
    await expect(page.locator('.tabs button[data-tab="accounts"]')).toHaveAttribute('aria-selected', 'true')
  } finally { await w.close() }
})

test('the Now hero answers in one line: state, mood and the next wake', async ({ page }) => {
  const w = await makeWorld()
  try {
    await open(page, w)
    await expect(page.locator('.verdict')).toHaveText(/^All well\. Asleep and curious; wakes in\u00a080\u00a0min\.$/)
    await expect(page.locator('.hero-meta')).toContainText('Next wake at ')
    await expect(page.locator('#hero-goal')).toContainText('understand the tides')
    await expect(page.locator('#shot-img')).toHaveAttribute('alt', /^Wren's screen, captured /)
  } finally { await w.close() }
})

test('text and status colours keep 4.5:1 contrast on every surface', async ({ page }) => {
  const w = await makeWorld()
  try {
    await open(page, w)
    const worst = await page.evaluate(() => {
      const rgb = (c: string) => { const d = document.createElement('i'); d.style.color = c; document.body.append(d); const m = getComputedStyle(d).color.match(/[\d.]+/g)!.map(Number); d.remove(); return m }
      const lum = ([r, g, b]: number[]) => { const f = (v: number) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b) }
      const css = getComputedStyle(document.documentElement)
      const v = (n: string) => css.getPropertyValue(n).trim()
      const out: [string, string, number][] = []
      for (const fg of ['--text', '--text-2', '--text-3', '--muted', '--accent', '--ok', '--warn', '--danger']) {
        for (const bg of ['--bg', '--surface-1', '--surface-2', '--surface-3']) {
          const a = lum(rgb(v(fg))), b = lum(rgb(v(bg)))
          out.push([fg, bg, (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)])
        }
      }
      return out.sort((p, q) => p[2] - q[2])[0]
    })
    expect(worst[2], `${worst[0]} on ${worst[1]}`).toBeGreaterThanOrEqual(4.5)
  } finally { await w.close() }
})

test('on a phone, the bottom bar never covers the last control of a page', async ({ page }) => {
  const w = await makeWorld({ settings: true })
  try {
    await page.setViewportSize({ width: 390, height: 844 })
    await open(page, w)
    for (const [name, last] of [['controls', '#restore'], ['accounts', '#acct-add summary'], ['settings', '#set-night-end']] as const) {
      await tab(page, name)
      await page.locator(last).waitFor()
      await page.waitForTimeout(600) // lists load and the page settles
      await page.evaluate(() => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' }))
      await page.waitForTimeout(100)
      const [b, bar] = await page.evaluate((sel) => [document.querySelector(sel)!.getBoundingClientRect().bottom, document.querySelector('nav.tabs')!.getBoundingClientRect().top], last)
      expect(b, name).toBeLessThanOrEqual(bar)
    }
  } finally { await w.close() }
})

test('Now shows Today: the main goal with its steps and progress, other projects, and what each wake did', async ({ page }) => {
  const w = await makeWorld()
  seedToday(w)
  try {
    await page.clock.setFixedTime(T0)
    await open(page, w)
    // the main goal: the active one touched last, with progress and its steps
    const main = page.locator('#main-goal')
    await expect(main).toContainText('Understand the tides')
    await expect(main.locator('.meter-label')).toHaveText('2 of 4 steps')
    await expect(main.locator('.meter-value')).toHaveText('50%')
    await expect(main.locator('.steps li')).toHaveCount(4) // the dropped step is not listed
    await expect(main.locator('.steps li[data-status="done"]')).toHaveCount(2)
    await expect(main.locator('.steps li').nth(2)).toHaveAttribute('data-status', 'pending')
    await expect(main.locator('.steps li').first()).toContainText('wake #2')
    await expect(main).toContainText('Last step done 2 h ago.')
    // other projects compact, done ones folded away
    await expect(page.locator('#now-projects > li')).toHaveCount(1)
    await expect(page.locator('#now-projects > li').first()).toContainText('Learn the constellations')
    await expect(page.locator('#now-projects > li').first()).toContainText('no steps yet')
    await expect(page.locator('#done-sum')).toHaveText('1 done project')
    await expect(page.locator('#done-list > li').first()).toBeHidden()
    await page.click('#done-sum')
    await expect(page.locator('#done-list > li').first()).toContainText('Build a tide clock page')
    await expect(page.locator('#done-list > li').first()).toContainText('1/1')
    // a step links to the wake it was done in
    await main.locator('.steps li').first().getByRole('button').click()
    await expect(page.locator('#tab-timeline')).toBeVisible()
    await page.locator('.tabs button[data-tab="now"]').click()
    await expect(page.locator('#today-wakes > li')).toHaveCount(3)
    const two = page.locator('#today-wakes > li[data-wake="2"]')
    await expect(two).toContainText('awake 12 min')
    await expect(two).toContainText('Worked on: Build a tide clock page; Understand the tides.')
    await expect(two).toContainText('It used 8 tools, wrote 1 file and looked up 2 things on the web.')
    await expect(two).toContainText('Files: /home/creature/home/tides.html')
    await expect(two).toContainText('Its note: \u201CRead about tide tables. Wondering how the moon decides.\u201D')
    await expect(page.locator('#today-wakes > li[data-wake="3"]')).toContainText('It said: \u201CTide tables.\u201D')
    await expect(page.locator('#today-sum')).toHaveText('3 wakes in the last day')
  } finally { await w.close() }
})

test('max rest between wakes sits beside max run per wake, is sent only once set, and is kept through a split', async ({ page }) => {
  const w = await makeWorld({ settings: true })
  try {
    await openSettings(page, w)
    await expect(page.locator('label[for="win-rest"]')).toHaveText('Max rest between wakes')
    await expect(page.locator('#win-rest-out')).toHaveText('5 min (default)')
    await expect(page.locator('#win-rest')).toHaveValue('5')
    await page.locator('#win-rest').fill('0')
    await expect(page.locator('#win-rest-out')).toHaveText('about a minute')
    await page.locator('#win-rest').fill('90')
    await expect(page.locator('#win-rest-out')).toHaveText('1 h 30 min')
    await page.click('#win-split')
    await page.click('#settings-save')
    await expect.poll(() => w.sent.length).toBe(1)
    expect(w.sent[0]).toEqual({ do: 'settings', set: { schedule: [
      { start: '09:00', end: '13:30', share: 0.2, maxRestMinutes: 90 },
      { start: '13:30', end: '18:00', share: 0.2, maxRestMinutes: 90 },
      { start: '18:00', end: '09:00', share: 1 },
    ] } })
  } finally { await w.close() }
})

test('Talk sends once however fast Enter and Send are pressed, and shows each message once', async ({ page }) => {
  const w = await makeWorld()
  try {
    await open(page, w)
    await tab(page, 'talk')
    let release = () => {}
    const held = new Promise<void>((r) => { release = r })
    await page.route('**/api/command', async (route) => { await held; await route.continue() })
    await page.fill('#talk-text', 'there is no speaker')
    await page.press('#talk-text', 'Enter')
    await expect(page.locator('#talk-text')).toBeDisabled()
    await expect(page.locator('#talk-form button')).toBeDisabled()
    await page.locator('#talk-form').evaluate((f: HTMLFormElement) => { f.requestSubmit(); f.requestSubmit() })
    await page.locator('#talk-text').dispatchEvent('keydown', { key: 'Enter', repeat: true })
    release()
    await expect(page.locator('#talk-text')).toBeEnabled()
    expect(w.sent.filter((c: any) => c.do === 'message')).toEqual([{ do: 'message', text: 'there is no speaker' }])
    // once the brain has it, it shows once, not also as pending
    const db = w.brain()
    db.prepare("INSERT INTO messages (direction, text, at) VALUES ('in', 'there is no speaker', ?)").run(w.now.t)
    db.close()
    append(w, 'wake-end', { status: 'ok' }, 4)
    await expect(page.locator('.msg.in', { hasText: 'there is no speaker' })).toHaveCount(1)
  } finally { await w.close() }
})

test('Talk says Wren sees a message with its next step while it is awake', async ({ page }) => {
  const w = await makeWorld()
  try {
    append(w, 'wake-start', { reason: 'curiosity' }, 4)
    await open(page, w)
    await tab(page, 'talk')
    await page.fill('#talk-text', 'are you there?')
    await page.click('#talk-form button')
    await expect(page.locator('.msg.in').last()).toContainText('Wren is awake; it will see this with its next step')
  } finally { await w.close() }
})

test('Accounts says who added each account, and never shows a secret', async ({ page }) => {
  const w = await makeWorld({ settings: true })
  try {
    w.accounts.push({ service: 'forum', username: 'wren_', secret: 'its-own-secret-1', by: 'self' }, { service: 'mail', username: 'wren', secret: 'given-secret-2', by: 'maker' }, { service: 'old', username: 'o', secret: 'older-secret-3' })
    await open(page, w)
    await tab(page, 'accounts')
    await expect(page.locator('#accounts-list li .acct-by')).toHaveText(['added by Wren', 'added by you', 'added by you'])
    const html = await page.content()
    for (const s of ['its-own-secret-1', 'given-secret-2', 'older-secret-3']) expect(html).not.toContain(s)
  } finally { await w.close() }
})
