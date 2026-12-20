import { test, expect, type Page } from '@playwright/test'
import { makeWorld, PASSWORD, T0, type World } from './fixtures/seed.ts'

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
    await expect(page.locator('.wake')).toHaveCount(3)
    await expect(page.locator('.wake').first()).toContainText('owner message')
    await page.locator('.wake[data-wake="2"]').click()
    await expect(page.locator('#detail-title')).toContainText('curiosity')
    await expect(page.locator('#detail-note')).toContainText('tide tables')
    await expect(page.locator('#stream li')).toHaveCount(7)
    await expect(page.locator('.label.thinking')).toHaveText(/reasoning the model exposed/)
    await expect(page.locator('#stream')).toContainText('Tide tables feel like a place to start.')
    await expect(page.locator('#stream')).toContainText('tool: remember')
    await page.click('#back')
    await expect(page.locator('.wake')).toHaveCount(3)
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
    w.now.t += 31_000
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
    await tab(page, 'timeline'); await expect(page.locator('.wake')).toHaveCount(3); await noSideways('timeline')
    await page.locator('.wake[data-wake="3"]').click(); await expect(page.locator('#stream li').first()).toBeVisible(); await noSideways('stream')
    await tab(page, 'talk'); await expect(page.locator('.msg')).toHaveCount(2); await noSideways('talk')
    await tab(page, 'controls'); await expect(page.locator('#backup-select option')).toHaveCount(2); await noSideways('controls')
    await page.click('#restore'); await noSideways('confirm')
  } finally { await w.close() }
})
