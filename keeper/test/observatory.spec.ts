import { test, expect, type Page } from '@playwright/test'
import { createBrain, makeWorld, PASSWORD, T0, type World } from './fixtures/seed.ts'

async function open(page: Page, w: World): Promise<void> {
  await page.goto(w.base)
  await page.fill('#password', PASSWORD)
  await page.click('#login-form button')
  await expect(page.locator('#app')).toBeVisible()
}
const tab = (page: Page, name: string) => page.locator(`.tabs button[data-tab="${name}"]`).click()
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
    await expect(page.locator('.wake').first()).toContainText('sleep')
    await page.locator('.wake[data-wake="2"]').click()
    await expect(page.locator('#detail-title')).toContainText('curiosity')
    await expect(page.locator('#detail-note')).toContainText('tide tables')
    await expect(page.locator('#stream li')).toHaveCount(7)
    await expect(page.locator('.label.thinking')).toHaveText(/reasoning the model exposed/)
    await expect(page.locator('#stream')).toContainText('Tide tables feel like a place to start.')
    await expect(page.locator('#stream')).toContainText('tool: remember')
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
    await expect(page.locator('#backup-select option')).toHaveCount(2)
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
    await page.click('#pause')
    await expect(page.locator('#paused-state')).toHaveText('Paused')
    await page.click('#resume')
    await expect(page.locator('#paused-state')).toHaveText('Running')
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
    await tab(page, 'controls'); await expect(page.locator('#backup-select option')).toHaveCount(2); await noSideways('controls')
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
    await expect(page.locator('#graph line')).toHaveCount(5)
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
    await expect(page.locator('#mood-history polyline')).toHaveCount(1)
    await expect(page.locator('#mood-history li')).toHaveCount(20)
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
    await expect(page.locator('#mood-history li')).toHaveCount(30)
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
    await expect(page.locator('.wake[data-wake="4"] .sleep-applied')).toHaveText('applied')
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
    await expect(page.locator('#graph line[stroke-dasharray]').first()).toBeAttached()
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
