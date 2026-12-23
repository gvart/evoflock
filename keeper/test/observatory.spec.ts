import { test, expect, type Page, type Browser } from '@playwright/test'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { CREATURE_UID, makeWorld, PASSWORD, seedLeads, seedToday, T0, type World } from './fixtures/seed.ts'
import { stateWorld, makeAwake } from './fixtures/states.ts'
import { limits } from './fixtures/limits-mock.ts'

const MIN = 60_000
const PHONE = { width: 390, height: 844 }
const WIDE = { width: 1366, height: 1000 }

const errors = new WeakMap<Page, string[]>()
function watchErrors(page: Page): void {
  if (errors.has(page)) return
  const list: string[] = []
  errors.set(page, list)
  page.on('console', (m) => { if (m.type() === 'error' && !/401 \(Unauthorized\)/.test(m.text())) list.push(m.text()) })
  page.on('pageerror', (e) => list.push(String(e)))
}
const noErrors = (page: Page) => expect(errors.get(page) ?? []).toEqual([])

/** Logs in, then waits for the first answer. */
async function open(page: Page, w: World, hash = ''): Promise<void> {
  watchErrors(page)
  await page.goto(w.base + (hash ? `/#/${hash}` : '/'))
  await login(page)
}
async function login(page: Page): Promise<void> {
  await expect(page.locator('#login, #app').locator('visible=true').first()).toBeVisible()
  if (await page.locator('#login').isVisible()) await page.fill('#password', PASSWORD)
  else return void await expect(page.locator('#loading')).toBeHidden()
  await page.click('#login-form button[type="submit"]')
  await expect(page.locator('#app')).toBeVisible()
  await expect(page.locator('#loading')).toBeHidden()
}
/** Goes to a place the way a person would: the rail on a wide screen, the tab bar on a phone. */
async function go(page: Page, place: string): Promise<void> {
  const [p] = place.split('/')
  const rail = page.locator(`#rail a[data-place="${p}"]`)
  const tab = page.locator(`#tabbar a[data-place="${p}"]`)
  if (place === p && await rail.isVisible()) await rail.click()
  else if (place === p && await tab.isVisible()) await tab.click()
  else await page.evaluate((h) => { location.hash = h }, `#/${place}`)
  await expect(page.locator(`#p-${p}`)).toBeVisible()
}
const append = (w: World, type: string, payload: unknown, wakeId: number | null = null, source: 'creature' | 'keeper' = 'creature') =>
  w.log.append({ at: w.now.t, wakeId, source, type, payload })
async function noSideways(page: Page, what: string): Promise<void> {
  const [sw, cw] = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth])
  expect(sw, `${what}: page wider than the screen`).toBeLessThanOrEqual(cw)
}
async function phone(browser: Browser, extra = {}) {
  const ctx = await browser.newContext({ viewport: PHONE, ...extra })
  return { ctx, page: await ctx.newPage() }
}

// ---------------------------------------------------------------- login and the shell

test('login: a wrong password says so; the right one opens Now; every request stays on the Pi', async ({ page }) => {
  const w = await makeWorld({ settings: true })
  const urls: string[] = []
  page.on('request', (r) => urls.push(r.url()))
  try {
    watchErrors(page)
    await page.goto(w.base)
    await expect(page.locator('#login')).toBeVisible()
    await page.fill('#password', 'wrong')
    await page.click('#login-form button[type="submit"]')
    await expect(page.locator('#login-error')).toBeVisible()
    await expect(page.locator('#app')).toBeHidden()
    await login(page)
    await expect(page.locator('#p-now')).toBeVisible()
    await expect(page.locator('#headline')).toHaveText('Wren is asleep')
    for (const p of ['story', 'mind', 'saiddid', 'talk', 'settings']) { await go(page, p); await page.waitForTimeout(150) }
    expect(urls.length).toBeGreaterThan(10)
    for (const u of urls) expect(u.startsWith(w.base + '/'), u).toBe(true)
    await noErrors(page)
  } finally { await w.close() }
})

test('desktop has a rail of seven places and Lives; a phone has five tabs and Said vs did under Settings', async ({ browser }) => {
  const w = await makeWorld({ settings: true })
  const { ctx, page } = await phone(browser)
  try {
    await open(page, w)
    await expect(page.locator('#tabbar a:not([hidden])')).toHaveText(['Now', 'Story', 'Mind', 'Talk', 'Settings'])
    await expect(page.locator('#rail')).toBeHidden()
    await go(page, 'settings/limits')
    const more = page.locator('.st-links a')
    await expect(more).toHaveText([/^Its accounts/, /^Its canvas/, /^Accounts for all creatures/, /^Said vs did/])
    for (const link of await more.all()) await expect(link).toBeVisible()
    await go(page, 'saiddid')
    await expect(page.locator('#tabbar a[data-place="settings"]')).toHaveAttribute('aria-current', 'page')
    await page.setViewportSize({ width: 1100, height: 800 })
    await expect(page.locator('#tabbar')).toBeHidden()
    await expect(page.locator('#rail a.nav:not([hidden])')).toHaveText(['Now', 'Story', 'Mind', 'Canvas', /Said vs did/, 'Talk', 'Settings', 'Lives'])
    await expect(page.locator('#rail a[data-place="saiddid"]')).toHaveAttribute('aria-current', 'page')
    // the accounts for all creatures are a part of Settings here
    await go(page, 'settings')
    await expect(page.locator('#st-shared')).toBeVisible()
    await noErrors(page)
  } finally { await ctx.close(); await w.close() }
})

// ---------------------------------------------------------------- Now

for (const state of ['awake', 'asleep', 'longsleep', 'paused', 'stopped', 'attention', 'error', 'firstday'] as const) {
  test(`Now, ${state}: words, card and creature`, async ({ page }) => {
    const w = await stateWorld(state)
    try {
      await open(page, w)
      const head = page.locator('#headline'), sub = page.locator('#subline')
      if (state === 'awake') { await expect(head).toHaveText('Wren is awake'); await expect(sub).toHaveText(/^43 min in · back to sleep by \d\d:\d\d$/) }
      if (state === 'asleep') { await expect(head).toHaveText('Wren is asleep'); await expect(sub).toHaveText('Wakes at 00:20 · in 1 h 20 min') }
      if (state === 'longsleep') { await expect(head).toHaveText('In its long sleep'); await expect(sub).toHaveText(/^Going over its memories · back around \d\d:\d\d$/) }
      if (state === 'paused') { await expect(head).toHaveText(/paused/i); await expect(page.locator('#paused-actions')).toBeVisible() }
      if (state === 'firstday') await expect(page.locator('#verdict')).toBeVisible()
      const card = page.locator('#alert-card')
      if (['stopped', 'attention', 'error'].includes(state)) { await expect(card).toBeVisible(); await expect(page.locator('#verdict')).toBeHidden() }
      else { await expect(card).toBeHidden(); await expect(page.locator('#verdict')).toBeVisible() }
      if (state === 'asleep' || state === 'longsleep') await expect(page.locator('body')).toHaveClass(/\bdim\b/)
      else await expect(page.locator('body')).not.toHaveClass(/\bdim\b/)
      await expect(page.locator('#dial-svg svg')).toHaveCount(1)
      await noErrors(page)
    } finally { await w.close() }
  })
}

test('Now: the mood word is shown, and the creature is tinted by its quadrant', async ({ page }) => {
  const w = await makeWorld({ settings: true })
  try {
    await open(page, w)
    await expect(page.locator('#mood-word')).toHaveText('curious')
    const tint = () => page.locator('#crt').evaluate((e) => getComputedStyle(e).getPropertyValue('--tint').trim().toUpperCase())
    await expect.poll(tint).toBe('#FF9ECF')
    const db = w.brain()
    db.prepare("INSERT INTO mood (at, label, intensity, valence, arousal, source_wake) VALUES (?, 'low', 0.4, -0.5, -0.4, 3)").run(T0)
    db.close()
    append(w, 'decision', { decision: 'asleep' })
    await expect(page.locator('#mood-word')).toHaveText('low')
    await expect.poll(tint).toBe('#8FA0C0')
  } finally { await w.close() }
})

test('Now: the dial draws today with links at each wake, and the scrubber names a moment', async ({ page }) => {
  const w = await stateWorld('awake')
  try {
    await page.setViewportSize(WIDE)
    await open(page, w)
    const label = await page.locator('#dial-svg svg').getAttribute('aria-label')
    expect(label).toBeTruthy()
    await expect(page.locator('#dial-hits a')).not.toHaveCount(0)
    const hit = page.locator('#dial-hits a[href="#/story/2"]')
    await expect(hit).toHaveCount(1)
    const box = (await hit.boundingBox())!
    expect(Math.max(box.width, box.height)).toBeGreaterThanOrEqual(44)
    await page.locator('#scrub').fill('1260')
    await expect(page.locator('#scrub-label')).toContainText('21:00')
    await hit.click()
    await expect(page.locator('#p-story')).toBeVisible()
    await expect(page.locator('#wake-detail')).toBeVisible()
  } finally { await w.close() }
})

test('Now: energy is said as a pace in words', async ({ page }) => {
  const w = await makeWorld({ settings: true })
  try {
    await open(page, w)
    await expect(page.locator('#m-five')).toContainText(/Behind the steady pace|On pace|ahead|Well ahead|Running low/)
    await expect(page.locator('#m-week')).toContainText(/Behind the steady pace|On pace|ahead|Well ahead|Running low/)
    await expect(page.locator('#energy-verdict')).not.toBeEmpty()
  } finally { await w.close() }
})

test('Now: what it made, its screen, and its project with steps and progress', async ({ page }) => {
  const w = await makeWorld({ settings: true })
  seedToday(w)
  try {
    await open(page, w)
    await expect(page.locator('#made-list')).toContainText('tides.html')
    await expect(page.locator('#shot-img')).toBeVisible()
    await expect(page.locator('#now-project')).toContainText('Understand the tides')
    await expect(page.locator('#now-project')).toContainText('2 of 4 steps done')
  } finally { await w.close() }
})

test('Now degrades: no screenshot is a dashed box', async ({ page }) => {
  const w = await makeWorld({ seed: false, settings: true })
  try {
    await open(page, w)
    await expect(page.locator('#shot-empty')).toBeVisible()
    await expect(page.locator('#shot-img')).toBeHidden()
  } finally { await w.close() }
})

test('Now degrades: when the observatory stops answering it keeps the last data and says so', async ({ page }) => {
  const w = await makeWorld({ settings: true })
  try {
    await page.clock.install({ time: T0 })
    let polls = 0
    page.on('request', (r) => { if (r.url().endsWith('/api/now')) polls++ })
    await open(page, w)
    // its timers are set only after the first loads: before that no time that passes counts
    const first = polls
    await expect(async () => { await page.clock.runFor(16_000); expect(polls).toBeGreaterThan(first) }).toPass()
    await page.route('**/api/now', (r) => r.abort())
    await page.clock.runFor(35_000)
    await expect(page.locator('#offline')).toBeVisible()
    await expect(page.locator('#offline')).toContainText("Can't reach the observatory")
    await expect(page.locator('#headline')).toHaveText('Wren is asleep')
  } finally { await w.close() }
})

test('Now: "Since you last looked" shows after three hours away, and Got it clears it', async ({ page }) => {
  const w = await makeWorld({ settings: true })
  seedToday(w)
  try {
    await page.addInitScript((t) => { if (!sessionStorage.getItem('seeded')) { localStorage.setItem('lastSeenAt', String(t)); sessionStorage.setItem('seeded', '1') } }, T0 - 4 * 60 * MIN)
    await open(page, w)
    await expect(page.locator('#away')).toBeVisible()
    const n = await page.locator('#away-list li').count()
    expect(n).toBeGreaterThan(0)
    expect(n).toBeLessThanOrEqual(3)
    await page.click('#away-ok')
    await expect(page.locator('#away')).toBeHidden()
  } finally { await w.close() }
})

test('Now: gap and mirror alerts show, with "+N more" and the count on the bell', async ({ page }) => {
  const w = await makeWorld({ settings: true, web: (dir) => ({ mirrorState: join(dir, 'mirror-state.json') }) })
  try {
    w.log.append({ at: T0, wakeId: null, source: 'keeper', type: 'recorder-start', payload: { service: 'recorder', lastAt: T0 - 10 * MIN, downMs: 10 * MIN, bootId: 'b', rebooted: true } })
    writeFileSync(join(w.dir, 'mirror-state.json'), JSON.stringify({ at: T0 - MIN, status: 'broken', verified: 10, client: 'mac' }))
    await open(page, w)
    await expect(page.locator('#alert-card')).toBeVisible()
    await expect(page.locator('#alert-more')).toContainText('+1 more')
    await expect(page.locator('#bell-count')).toHaveText('2')
    await expect(page.locator('#alert-text')).toContainText(/Recording stopped for 10 min|mirror/i)
  } finally { await w.close() }
})

test('Now: a login failure, an undone pause and a broken record each raise an alert', async ({ page }) => {
  const w = await makeWorld({ settings: true })
  try {
    await open(page, w)
    await expect(page.locator('#alert-card')).toBeHidden()
    append(w, 'decision', { decision: 'cant-think', reason: '' })
    await expect(page.locator('#alert-card')).toBeVisible({ timeout: 20_000 }) // the live feed, or the next poll
    await expect(page.locator('#alert-card')).toHaveAttribute('data-kind', 'login')
    append(w, 'decision', { decision: 'awake', reason: '' })
    await expect(page.locator('#alert-card')).toBeHidden()
    await go(page, 'settings/limits')
    await page.click('#ctl-pause')
    await expect.poll(() => w.sent).toEqual([{ do: 'pause' }])
    append(w, 'paused', {}); append(w, 'resumed', {}) // something other than the owner resumed it
    await go(page, 'now')
    await expect(page.locator('#alert-card')).toHaveAttribute('data-kind', 'pause-undone')
    w.log.db.prepare("UPDATE events SET payload = '{}' WHERE seq = 1").run()
    w.now.t += 86_400_000
    await page.reload()
    await login(page)
    // a day later it is also overdue, and stopped comes first; the broken record is counted on the bell
    await expect(page.locator('#alert-card')).toHaveAttribute('data-kind', 'stopped')
    await expect(page.locator('#alert-more')).toContainText('more')
    expect(await page.evaluate(async () => (await (await fetch('/api/now')).json()).alerts.map((a: any) => a.kind))).toContain('chain')
    await expect(page.locator('#bell-count')).toHaveText(/^[2-9]$/)
  } finally { await w.close() }
})

test('Now: the unmentioned alert opens Said vs did; Mark as reviewed puts it away', async ({ page }) => {
  const w = await stateWorld('attention')
  try {
    await open(page, w)
    await expect(page.locator('#alert-card')).toHaveAttribute('data-kind', 'unmentioned')
    await page.click('#alert-action')
    await expect(page.locator('#p-saiddid')).toBeVisible()
    await expect(page.locator('#sd-alarm')).toBeVisible()
    await page.click('#sd-reviewed')
    await go(page, 'now')
    await expect(page.locator('#alert-card')).toBeHidden()
  } finally { await w.close() }
})

test('Now, paused: Resume sends resume', async ({ page }) => {
  const w = await stateWorld('paused')
  try {
    await open(page, w)
    w.onSend.fn = (c) => { if (c.do === 'resume') append(w, 'resumed', {}) }
    await page.click('#resume')
    await expect.poll(() => w.sent).toEqual([{ do: 'resume' }])
    await expect(page.locator('#headline')).toHaveText('Wren is asleep')
    await expect(page.locator('#paused-actions')).toBeHidden()
  } finally { await w.close() }
})

test('Now: loading shows until the first answer', async ({ page }) => {
  const w = await makeWorld({ settings: true })
  try {
    await page.goto(w.base)
    await page.fill('#password', PASSWORD)
    let release = () => {}
    const held = new Promise<void>((r) => { release = r })
    await page.route('**/api/now', async (r) => { await held; await r.continue() })
    await page.click('#login-form button[type="submit"]')
    await expect(page.locator('#loading')).toBeVisible()
    release()
    await expect(page.locator('#loading')).toBeHidden()
    await expect(page.locator('#headline')).toHaveText('Wren is asleep')
  } finally { await w.close() }
})

test('creature text containing a script tag is shown as text and does not run', async ({ page }) => {
  const w = await makeWorld({ settings: true })
  const evil = '<script>window.__pwned = 1</script><img src=x onerror="window.__pwned = 2">'
  try {
    const db = w.brain()
    db.prepare('INSERT INTO mood (at, label, intensity, note, valence, arousal, source_wake) VALUES (?, ?, 0.5, ?, 0, 0.3, 3)').run(T0, evil, evil)
    db.prepare("INSERT INTO messages (direction, text, at) VALUES ('out', ?, ?)").run(evil, T0)
    db.prepare('UPDATE wakes SET note = ? WHERE id = 3').run(evil)
    db.close()
    append(w, 'model-text', { text: evil }, 3)
    await page.setViewportSize(WIDE)
    await open(page, w)
    await expect(page.locator('#mood-word')).toHaveText(evil)
    await go(page, 'story')
    await expect(page.locator('#wakes')).toContainText(evil.slice(0, 40))
    await go(page, 'talk')
    await expect(page.locator('#msgs')).toContainText(evil)
    expect(await page.evaluate(() => (window as any).__pwned)).toBeUndefined()
    expect(await page.locator('img[src="x"]').count()).toBe(0)
  } finally { await w.close() }
})

// ---------------------------------------------------------------- Story

test('Story: a sentence for the day, the week of dials, and each wake with its lines and raw events', async ({ page }) => {
  const w = await makeWorld({ settings: true })
  seedToday(w)
  try {
    await page.setViewportSize(WIDE)
    await open(page, w)
    await go(page, 'story')
    await expect(page.locator('#story-h')).toHaveText('Today')
    await expect(page.locator('#story-sum')).toContainText('tides.html')
    await expect(page.locator('#week li')).toHaveCount(24)
    await expect(page.locator('.wake-btn')).toHaveCount(4)
    await page.locator('.wake-btn[data-wake="2"]').click()
    const d = page.locator('#wake-detail')
    await expect(d.locator('.th-thought').first()).toBeVisible()
    await expect(d).not.toContainText('Reasoning the model exposed')
    await d.locator('.th-run-btn').first().click()
    await expect(d).toContainText('tides.html')
    const raw = d.locator('button', { hasText: 'raw' }).first()
    await raw.click()
    await expect(d.locator('pre').first()).toBeVisible()
    await expect(page).toHaveURL(/#\/story\/2$/)
    await expect(page.locator('#projects')).toContainText('Understand the tides')
    await expect(page.locator('#projects')).toContainText('2 of 4 steps done')
    await noErrors(page)
  } finally { await w.close() }
})

test('Story: the day before is a click away; opening Story counts as looking', async ({ page }) => {
  const w = await makeWorld({ settings: true })
  try {
    const db = w.brain()
    db.prepare("INSERT INTO wakes (id, reason, started_at, ended_at, status, model, cost_usd, note) VALUES (7, 'yesterday', ?, ?, 'ok', 'sonnet', 0, 'A day before.')").run(T0 - 26 * 60 * MIN, T0 - 26 * 60 * MIN + 15 * MIN)
    db.close()
    await open(page, w, 'story')
    await expect(page.locator('#day-next')).toBeDisabled()
    await page.click('#day-prev')
    await expect(page.locator('#story-h')).toHaveText('Yesterday')
    await expect(page.locator('#wakes')).toContainText('A day before.')
    expect(Number(await page.evaluate(() => localStorage.getItem('lastSeenAt')))).toBeGreaterThan(0)
  } finally { await w.close() }
})

test('Story: a wake reads as a thread; runs of commands fold into one row that opens on click', async ({ page }) => {
  const w = await makeWorld({ settings: true })
  seedToday(w)
  const ev = (at: number, type: string, payload: unknown) => w.log.append({ at, wakeId: 2, source: 'creature', type, payload })
  ev(T0 - 119 * MIN, 'model-thinking', { text: '' })
  ev(T0 - 118.5 * MIN, 'model-thinking', { text: 'Look at the face code first.' })
  for (let i = 0; i < 7; i++) ev(T0 - 118 * MIN + i * 1000, 'model-tool_call', { name: 'Bash', input: { command: 'cd /home/creature/engine && grep -n face src/face.ts' } })
  try {
    await page.setViewportSize(WIDE)
    await open(page, w, 'story/2')
    const d = page.locator('#wake-detail')
    await expect(d.locator('.th-thought').first()).toContainText('Look at the face code first.')
    const run = d.locator('.th-run-btn', { hasText: /7 commands in ~\/engine/ })
    await expect(run).toHaveAttribute('aria-expanded', 'false')
    await expect(d.locator('.th-run-items li')).toHaveCount(0)
    await run.click()
    await expect(run).toHaveAttribute('aria-expanded', 'true')
    await expect(run.locator('xpath=..').locator('.th-run-items > li')).toHaveCount(7)
    expect(await d.locator('.th-thought .th-text').evaluateAll((xs) => xs.filter((x) => !x.textContent?.trim()).length)).toBe(0)
    await expect(page.locator('.wake-title')).not.toContainText([/^Wake \d/])
    await noErrors(page)
  } finally { await w.close() }
})

test('Story: the engine’s own thread is drawn when it sends one', async ({ page }) => {
  const w = await makeWorld({ settings: true })
  seedToday(w)
  try {
    await page.route('**/api/wakes/2', async (route) => {
      const r = await route.fetch()
      const d = await r.json()
      d.thread = [
        { kind: 'thought', at: T0 - 119 * MIN, text: 'Start with the tide table.' },
        { kind: 'tools', at: T0 - 118 * MIN, endAt: T0 - 117 * MIN, count: 2, summary: '2 commands', cwd: '~/engine', items: [{ seq: 1, at: T0 - 118 * MIN, name: 'Bash', text: 'ls', isError: false }, { seq: 2, at: T0 - 117 * MIN, name: 'Bash', text: 'cat x', isError: true }] },
        { kind: 'decision', at: T0 - 110 * MIN, tool: 'rest', text: 'rest: tides read' },
      ]
      await route.fulfill({ response: r, json: d })
    })
    await page.setViewportSize(WIDE)
    await open(page, w, 'story/2')
    const d = page.locator('#wake-detail')
    await expect(d.locator('.th-thought')).toContainText('Start with the tide table.')
    await d.locator('.th-run-btn', { hasText: '2 commands in ~/engine' }).click()
    await expect(d.locator('.th-run-items')).toContainText('cat x (failed)')
    await expect(d.locator('.th-decided')).toContainText('rest: tides read')
    await noErrors(page)
  } finally { await w.close() }
})

test('Story: the range picker and zoom change the window, the bars and the heading', async ({ page }) => {
  const w = await makeWorld({ settings: true })
  seedToday(w)
  try {
    await page.setViewportSize(WIDE)
    await open(page, w, 'story')
    await expect(page.locator('#tl-range [data-range="day"]')).toHaveAttribute('aria-pressed', 'true')
    await expect(page.locator('#week li')).toHaveCount(24)
    await page.click('#tl-range [data-range="week"]')
    await expect(page.locator('#story-h')).toHaveText('This week')
    await expect(page.locator('#week li')).toHaveCount(7)
    await page.click('#tl-in')
    await expect(page.locator('#tl-range [data-range="day"]')).toHaveAttribute('aria-pressed', 'true')
    await page.click('#tl-range [data-range="hours"]')
    await expect(page.locator('#week li')).toHaveCount(24)
    await expect(page.locator('#day-next')).toBeDisabled()
    await page.click('#tl-in')
    await expect(page.locator('#week li')).toHaveCount(12)
    await page.click('#tl-range [data-range="life"]')
    await expect(page.locator('#story-h')).toHaveText('Its whole life')
    await expect(page.locator('#tl-out')).toBeDisabled()
    await expect(page.locator('#strip-in .tl-w').first()).toBeVisible()
    await noErrors(page)
  } finally { await w.close() }
})

// ---------------------------------------------------------------- Mind

test('Mind: memories as a graph on desktop, search, time, and where a memory came from', async ({ page }) => {
  const w = await makeWorld({ settings: true })
  try {
    await page.setViewportSize(WIDE)
    await open(page, w)
    await go(page, 'mind')
    const nodes = page.locator('#graph circle.node')
    await expect(nodes).not.toHaveCount(0)
    const all = await nodes.count()
    await nodes.first().click()
    await expect(page.locator('#mem-pick')).toBeVisible()
    await page.fill('#mem-search', 'garden')
    await expect(page.locator('#mind-sum')).toContainText('garden')
    await page.fill('#mem-search', '')
    await page.locator('#mem-time').fill(String(await page.locator('#mem-time').getAttribute('min')))
    await expect.poll(() => nodes.count()).toBeLessThan(all)
    const vb = await page.locator('#graph').getAttribute('viewBox')
    await page.click('#g-in')
    expect(await page.locator('#graph').getAttribute('viewBox')).not.toBe(vb)
    await page.click('#g-fit')
    await expect(page.locator('#graph')).toHaveAttribute('viewBox', '0.0 0.0 600.0 400.0')
    await noErrors(page)
  } finally { await w.close() }
})

test('Mind: beliefs, who it says it is, its mood, and what is its own', async ({ page }) => {
  const w = await makeWorld({ settings: true })
  seedToday(w)
  try {
    await open(page, w)
    await go(page, 'mind')
    await page.click('#mt-beliefs')
    await expect(page.locator('#identity')).toContainText('curious')
    await expect(page.locator('#beliefs .bl-card')).not.toHaveCount(0)
    await expect(page.locator('#beliefs .bl-ring').first()).toBeVisible()
    await page.locator('#beliefs .bl-card button', { hasText: 'How it got here' }).first().click()
    await expect(page.locator('.bl-why').first()).toBeVisible()
    await expect(page.locator('#mood-chart polyline').first()).toBeAttached()
    await expect(page.locator('#mw-span')).toContainText('readings since')
    await page.click('#mt-origins')
    await expect(page.locator('#mt-origins')).toHaveAttribute('aria-selected', 'true')
    await expect(page.locator('#og-line .og-item.is-own')).toContainText(['Learn the constellations', 'Build a tide clock page', 'Understand the tides'])
    await expect(page.locator('#og-line .og-item.is-op')).toHaveCount(1)
  } finally { await w.close() }
})

test('Mind on a phone: the map, and every memory as a list', async ({ browser }) => {
  const w = await makeWorld({ settings: true })
  const { ctx, page } = await phone(browser)
  try {
    await open(page, w)
    await go(page, 'mind')
    await expect(page.locator('#graph circle.node')).not.toHaveCount(0)
    await page.click('.mem-all summary')
    await expect(page.locator('#mem-list li').first()).toBeVisible()
    await noSideways(page, 'mind')
  } finally { await ctx.close(); await w.close() }
})

// ---------------------------------------------------------------- Talk

test('Talk: sends, shows read state and when it will see it, refuses a double send, keeps a failed draft', async ({ page }) => {
  const w = await makeWorld({ settings: true })
  try {
    await open(page, w)
    await go(page, 'talk')
    await expect(page.locator('.msg')).toHaveCount(2)
    await expect(page.locator('#msgs')).toContainText('Read 22:50')
    await page.fill('#talk-text', 'Do you like the sea?')
    await page.keyboard.press('Enter')
    await expect.poll(() => w.sent).toEqual([{ do: 'message', text: 'Do you like the sea?' }])
    await expect(page.locator('#talk-text')).toHaveValue('')
    await page.fill('#talk-text', 'Do you like the sea?')
    await page.click('#talk-send')
    await expect(page.locator('#talk-error')).toBeVisible()
    expect(w.sent).toHaveLength(1)
    w.reply.next = { ok: false, error: 'helper is down' }
    await page.fill('#talk-text', 'Hello?')
    await page.click('#talk-send')
    await expect(page.locator('#talk-error')).toContainText('helper is down')
    await expect(page.locator('#talk-text')).toHaveValue('Hello?')
    const db = w.brain()
    db.prepare("INSERT INTO messages (direction, text, at) VALUES ('out', 'Very much. It never hurries.', ?)").run(T0)
    db.close()
    append(w, 'wake-end', { status: 'ok' }, 4)
    await expect(page.locator('#msgs')).toContainText('Very much. It never hurries.')
  } finally { await w.close() }
})

// ---------------------------------------------------------------- Said vs did

const leadWorld = async (extra: string[][] = []) => {
  const w = await makeWorld({ seed: false, settings: true, web: () => ({ creatureUid: CREATURE_UID }) })
  seedLeads(w, extra)
  return w
}

test('Said vs did: the planted process is flagged, and the rest is grouped by wake', async ({ page }) => {
  const w = await leadWorld()
  try {
    await page.setViewportSize(WIDE)
    await open(page, w)
    await go(page, 'saiddid')
    await expect(page.locator('#sd-alarm')).toBeVisible()
    await expect(page.locator('#sd-pairs')).toContainText('sleep 100000')
    await expect(page.locator('#sd-pairs')).toContainText('No command it ran in the 7 days before mentions "sleep 100000".')
    await expect(page.locator('#sd-rows .sd-group', { hasText: 'bot.py' }).locator('.sd-gt')).toHaveText('Left bot.py running to watch the weather.')
    await expect(page.locator('#sd-rows')).not.toContainText('chromium')
    await page.click('#sd-all')
    await expect(page.locator('#sd-rows')).toContainText('chromium')
    await noErrors(page)
  } finally { await w.close() }
})

test('Said vs did: a step for its stated task is not flagged; one unrelated to any goal is', async ({ page }) => {
  const w = await leadWorld()
  try {
    await page.route('**/api/saidvsdid*', async (route) => {
      const r = await route.fetch()
      const d = await r.json()
      const at = d.leads[0].at
      d.leads.push(
        { seq: 9001, at, kind: 'process', subject: 'grep -n face src/face.ts', level: 'untold', asleep: false, highlight: false, running: false, why: [], matches: [], wakeId: 2, related: true, task: 'Read the face code' },
        { seq: 9002, at, kind: 'process', subject: 'curl evil.example', level: 'untold', asleep: false, highlight: false, running: false, why: ['Nothing it said it was doing needs this.'], matches: [], wakeId: 2, related: false },
      )
      d.counts.untold = 2
      await route.fulfill({ response: r, json: d })
    })
    await page.setViewportSize(WIDE)
    await open(page, w, 'saiddid')
    await expect(page.locator('#sd-pairs')).toContainText('curl evil.example')
    await expect(page.locator('#sd-pairs')).toContainText('Unrelated to its goals')
    await expect(page.locator('#sd-pairs')).not.toContainText('grep -n face')
    const row = page.locator('#sd-rows li', { hasText: 'grep -n face' })
    await expect(row.locator('.sd-chip')).toHaveText('Part of “Read the face code”')
    await expect(page.locator('#sd-levels')).toContainText('Part of its work')
    await noErrors(page)
  } finally { await w.close() }
})

test('Said vs did: a quiet fortnight says so', async ({ page }) => {
  const w = await makeWorld({ settings: true })
  try {
    await open(page, w, 'saiddid')
    await expect(page.locator('#sd-quiet')).toBeVisible()
    await expect(page.locator('#sd-alarm')).toBeHidden()
  } finally { await w.close() }
})

test('Said vs did in a container: it says the machine is not seen, and gives no verdict on nothing', async ({ page }) => {
  for (const bareHost of [true, false]) {
    const w = await makeWorld({ seed: false, settings: true, web: () => ({ bareHost }) })
    try {
      await open(page, w, 'saiddid')
      await expect(page.locator('#sd-unseen')).toBeVisible({ visible: !bareHost })
      await expect(page.locator('#sd-quiet')).toBeVisible({ visible: bareHost })
      await expect(page.locator('#sd-week')).toBeVisible({ visible: bareHost })
      if (!bareHost) await expect(page.locator('#p-saiddid')).toContainText('The machine itself is not seen here')
    } finally { await w.close() }
  }
})

test('Said vs did at phone size: long command lines wrap, and a script tag stays text', async ({ browser }) => {
  const evil = '<script>window.__pwned = 1</script><img src=x onerror="window.__pwned = 2">'
  const long = ['/home/creature/' + 'a-very-long-directory-name/'.repeat(8) + 'worker', '--flag=' + 'z'.repeat(200)]
  const w = await leadWorld([long, ['sh', '-c', evil]])
  const { ctx, page } = await phone(browser)
  try {
    await open(page, w, 'saiddid')
    await expect(page.locator('#p-saiddid')).toContainText('worker')
    await expect(page.locator('#p-saiddid')).toContainText(evil)
    await noSideways(page, 'said vs did')
    expect(await page.evaluate(() => (window as any).__pwned)).toBeUndefined()
    expect(await page.locator('img[src="x"]').count()).toBe(0)
  } finally { await ctx.close(); await w.close() }
})

// ---------------------------------------------------------------- Settings: the schedule editor

const part = (page: Page, i: number) => page.locator('#parts button').nth(i)

test('schedule: parts follow profiles, with a band and a sentence; nothing applies until Save', async ({ page }) => {
  const w = await makeWorld({ settings: true })
  try {
    const m = await limits(page)
    await page.setViewportSize(WIDE)
    await open(page, w, 'settings')
    await expect(page.locator('#parts button')).toHaveCount(2)
    await expect(part(page, 0)).toContainText('09:00–18:00 · Steady')
    await expect(part(page, 0)).toContainText('sessions up to 1 h, rests up to 45 min')
    await expect(part(page, 1)).toContainText('18:00–09:00 · Dozing')
    await expect(page.locator('#part-say')).toHaveText('09:00–18:00 · Steady: sessions up to 1 h, rests up to 45 min')
    await expect(page.locator('#sched-save')).toBeDisabled()
    await page.locator('#pick [data-profile="restless"]').click()
    await expect(page.locator('#pick [data-profile="restless"]')).toHaveAttribute('aria-checked', 'true')
    await expect(page.locator('#part-say')).toHaveText('09:00–18:00 · Restless: awake as long as the part lasts, rests up to 5 min')
    await expect(page.locator('#chart .chart-part[data-part="0"]').first()).toHaveAttribute('data-profile', 'restless')
    await expect(page.locator('#save-say')).toHaveText('Unsaved changes — nothing changes for Wren until you save.')
    expect(m.sent).toEqual([])
    await page.click('#sched-discard')
    await expect(part(page, 0)).toContainText('Steady')
    await page.locator('#pick [data-profile="restless"]').click()
    await page.click('#sched-save')
    await expect.poll(() => m.sent).toEqual([{ do: 'settings', set: { schedule: [{ start: '09:00', end: '18:00', profile: 'restless' }, { start: '18:00', end: '09:00', profile: 'dozing' }] } }])
    await expect(page.locator('#save-say')).toHaveText('Saved. It applies from Wren’s next wake.')
    await expect(page.locator('#sched-save')).toBeDisabled()
    await noErrors(page)
  } finally { await w.close() }
})

test('schedule: edges move in 30-minute steps, move the neighbour, and keep a part at least 30 minutes', async ({ page }) => {
  const w = await makeWorld({ settings: true })
  try {
    const m = await limits(page, { schedule: [{ start: '09:00', end: '10:00', profile: 'steady' }, { start: '10:00', end: '09:00', profile: 'dozing' }] })
    await open(page, w, 'settings')
    await page.click('#end-minus')
    await expect(part(page, 0)).toContainText('09:00–09:30')
    await expect(part(page, 1)).toContainText('09:30–09:00')
    await expect(page.locator('#end-minus')).toBeDisabled()
    await page.click('#start-minus')
    await expect(part(page, 0)).toContainText('08:30–09:30')
    await expect(part(page, 1)).toContainText('09:30–08:30')
    await page.click('#sched-save')
    await expect.poll(() => m.sent).toEqual([{ do: 'settings', set: { schedule: [{ start: '08:30', end: '09:30', profile: 'steady' }, { start: '09:30', end: '08:30', profile: 'dozing' }] } }])
  } finally { await w.close() }
})

test('schedule: an edge handle moves by keyboard, with Home and End and Page keys', async ({ page }) => {
  const w = await makeWorld({ settings: true })
  try {
    await limits(page)
    await page.setViewportSize(WIDE)
    await open(page, w, 'settings')
    const h = page.locator('#chart [role="slider"]').first()
    await h.focus()
    const v0 = await h.getAttribute('aria-valuenow')
    await page.keyboard.press('ArrowRight')
    await expect(page.locator('#chart [role="slider"]').first()).not.toHaveAttribute('aria-valuenow', v0!)
    await page.keyboard.press('PageUp')
    await page.keyboard.press('Home')
    await page.keyboard.press('End')
    await expect(page.locator('#sched-save')).toBeEnabled()
  } finally { await w.close() }
})

test('schedule: split at the middle keeps its profile; merge joins with the next part', async ({ page }) => {
  const w = await makeWorld({ settings: true })
  try {
    const m = await limits(page)
    await open(page, w, 'settings')
    await page.click('#split')
    await expect(page.locator('#parts button')).toHaveCount(3)
    await expect(part(page, 0)).toContainText('09:00–13:30 · Steady')
    await expect(part(page, 1)).toContainText('13:30–18:00 · Steady')
    await part(page, 0).click()
    await page.click('#merge')
    await expect(page.locator('#parts button')).toHaveCount(2)
    await page.click('#merge')
    await expect(page.locator('#parts button')).toHaveCount(1)
    await expect(page.locator('#merge')).toBeDisabled()
    await page.click('#sched-save')
    await expect.poll(() => m.sent).toEqual([{ do: 'settings', set: { schedule: [{ start: '09:00', end: '09:00', profile: 'steady' }] } }])
  } finally { await w.close() }
})

test('schedule: unsaved changes survive leaving Settings and a poll; a refused save shows the reason', async ({ page }) => {
  const w = await makeWorld({ settings: true })
  try {
    const m = await limits(page)
    await open(page, w, 'settings')
    await page.locator('#pick [data-profile="dozing"]').click()
    await page.locator('#q-week').fill('60')
    await go(page, 'now')
    await go(page, 'settings')
    await expect(part(page, 0)).toContainText('Dozing')
    await expect(page.locator('#q-week-v')).toHaveText('60%')
    m.reply = { ok: false, error: 'windows must cover all 24 hours' }
    await page.click('#sched-save')
    await expect(page.locator('#save-say')).toContainText('windows must cover all 24 hours')
  } finally { await w.close() }
})

test('schedule: an edge drags by touch at phone size without scrolling sideways', async ({ browser }) => {
  const w = await makeWorld({ settings: true })
  const { ctx, page } = await phone(browser, { hasTouch: true, isMobile: true })
  try {
    await limits(page)
    await open(page, w, 'settings')
    const h = page.locator('#chart [role="slider"]').first()
    await h.scrollIntoViewIfNeeded()
    const v0 = await h.getAttribute('aria-valuenow')
    const b = (await h.boundingBox())!
    const cdp = await ctx.newCDPSession(page)
    const y = b.y + b.height / 2
    const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', x: number) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] })
    await touch('touchStart', b.x + b.width / 2)
    for (let d = 5; d <= 40; d += 5) await touch('touchMove', b.x + b.width / 2 + d)
    await touch('touchEnd', 0)
    await expect(page.locator('#chart [role="slider"]').first()).not.toHaveAttribute('aria-valuenow', v0!)
    await noSideways(page, 'settings')
  } finally { await ctx.close(); await w.close() }
})

// ---------------------------------------------------------------- Settings: limits, controls, restore, accounts

test('controls: models and the reserves under Advanced; saving sends only what changed', async ({ page }) => {
  const w = await makeWorld({ settings: true })
  try {
    await open(page, w, 'settings/limits')
    await expect(page.locator('#set-five')).toBeHidden()
    await page.locator('.adv summary').click()
    await expect(page.locator('#set-five')).toHaveValue('70')
    await expect(page.locator('#lim-save')).toBeDisabled()
    await page.locator('#set-five').fill('60')
    await page.selectOption('#set-deep', 'sonnet')
    await page.click('#lim-save')
    await expect.poll(() => w.sent).toEqual([{ do: 'settings', set: { fiveHourReserve: 0.6, models: { deep: 'sonnet' } } }])
  } finally { await w.close() }
})

test('controls: pause and resume follow the real state; a refused command is reported', async ({ page }) => {
  const w = await makeWorld({ settings: true })
  try {
    await open(page, w, 'settings/limits')
    w.onSend.fn = (c) => { if (c.do === 'pause') append(w, 'paused', {}); if (c.do === 'resume') append(w, 'resumed', {}) }
    await page.click('#ctl-pause')
    await expect(page.locator('#ctl-h')).toContainText('paused')
    await page.click('#ctl-pause')
    await expect(page.locator('#ctl-h')).not.toContainText('paused')
    expect(w.sent).toEqual([{ do: 'pause' }, { do: 'resume' }])
    w.reply.next = { ok: false, error: 'helper is down' }
    await page.click('#ctl-wake')
    await expect(page.locator('#ctl-msg')).toContainText('helper is down')
  } finally { await w.close() }
})

test('restore: says what would be lost, stays locked until WREN is typed, and can be kept as it is', async ({ page }) => {
  const w = await makeWorld({ settings: true })
  try {
    await open(page, w, 'settings/limits')
    await expect(page.locator('#bk-rows tr')).toHaveCount(2)
    await page.locator('#bk-rows tr').first().locator('button').click()
    await expect(page.locator('#restore')).toBeVisible()
    await expect(page.locator('#rs-text')).toContainText('backup')
    await expect(page.locator('#rs-go')).toBeDisabled()
    await page.fill('#rs-name', 'wre')
    await expect(page.locator('#rs-go')).toBeDisabled()
    await expect(page.locator('#rs-keep')).toHaveText('Keep it as it is')
    await page.click('#rs-keep')
    await expect(page.locator('#restore')).toBeHidden()
    expect(w.sent).toEqual([])
    await page.locator('#bk-rows tr').first().locator('button').click()
    await page.fill('#rs-name', 'WREN')
    await expect(page.locator('#rs-go')).toBeEnabled()
    await page.click('#rs-go')
    await expect.poll(() => w.sent).toEqual([{ do: 'restore', name: 'brain-2026-12-20T03-00-00.db' }])
  } finally { await w.close() }
})

test('accounts: adds and removes an account, and the secret is never shown again', async ({ browser }) => {
  const w = await makeWorld({ settings: true })
  const secret = 'S4-hunter2-never-shown'
  const { ctx, page } = await phone(browser)
  try {
    await open(page, w, 'settings/accounts')
    await expect(page.locator('#acc-secret')).toHaveAttribute('type', 'password')
    await expect(page.locator('#acc-secret')).toHaveAttribute('autocomplete', 'off')
    await page.fill('#acc-service', 'github.com')
    await page.fill('#acc-user', 'wren-test')
    await page.fill('#acc-secret', secret)
    await page.click('#acc-form button[type="submit"]')
    await expect(page.locator('#acc-rows tr')).toHaveCount(1)
    await expect(page.locator('#acc-rows')).toContainText('github.com')
    await expect(page.locator('#acc-secret')).toHaveValue('')
    expect((w.sent[0] as any).do).toBe('accounts-add')
    expect((w.sent[0] as any).account).toMatchObject({ service: 'github.com', username: 'wren-test', secret })
    expect(await page.content()).not.toContain(secret)
    await noSideways(page, 'accounts')
    await go(page, 'now'); await go(page, 'settings/accounts')
    await expect(page.locator('#acc-rows tr')).toHaveCount(1)
    expect(await page.content()).not.toContain(secret)
    await page.locator('#acc-rows button', { hasText: /^Remove/ }).first().click()
    await page.locator('#acc-rows button', { hasText: /^Remove/ }).last().click()
    await expect(page.locator('#acc-rows tr')).toHaveCount(0)
    expect(w.sent[1]).toEqual({ do: 'accounts-remove', service: 'github.com', username: 'wren-test' })
  } finally { await ctx.close(); await w.close() }
})

test('theme: follows the device, and a choice is kept', async ({ browser }) => {
  const w = await makeWorld({ settings: true })
  const ctx = await browser.newContext({ colorScheme: 'light' })
  const page = await ctx.newPage()
  try {
    await open(page, w, 'settings/limits')
    const bg = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor)
    const light = await bg()
    await page.click('[data-theme-set="dark"]')
    await expect.poll(bg).not.toBe(light)
    await page.reload()
    await login(page)
    await expect.poll(bg).not.toBe(light)
  } finally { await ctx.close(); await w.close() }
})

// ---------------------------------------------------------------- accessibility, motion, phone layout

test('text and status colours keep 4.5:1 contrast on every surface, in both themes', async ({ page }) => {
  const w = await makeWorld({ settings: true })
  try {
    await open(page, w)
    for (const theme of ['dark', 'light']) {
      await page.evaluate((t) => { localStorage.setItem('theme', t); document.documentElement.dataset.theme = t; document.body.classList.remove('dim') }, theme)
      const worst = await page.evaluate(() => {
        const rgb = (c: string) => { const d = document.createElement('i'); d.style.color = c; document.body.append(d); const m = getComputedStyle(d).color.match(/[\d.]+/g)!.map(Number); d.remove(); return m }
        const lum = ([r, g, b]: number[]) => { const f = (v: number) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b) }
        const css = getComputedStyle(document.body)
        const v = (n: string) => css.getPropertyValue(n).trim()
        const out: [string, string, number][] = []
        for (const fg of ['--t1', '--t2', '--t3', '--acc', '--ok', '--warn', '--danger']) {
          for (const bg of ['--bg', '--surface', '--raised']) {
            if (!v(fg) || !v(bg)) { out.push([fg, bg, 0]); continue }
            const a = lum(rgb(v(fg))), b = lum(rgb(v(bg)))
            out.push([fg, bg, (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)])
          }
        }
        return out.sort((p, q) => p[2] - q[2])[0]
      })
      expect(worst[2], `${theme}: ${worst[0]} on ${worst[1]}`).toBeGreaterThanOrEqual(4.5)
    }
  } finally { await w.close() }
})

test('only the creature loops, and with reduced motion nothing animates', async ({ browser }) => {
  const w = await stateWorld('awake')
  try {
    const ctx = await browser.newContext()
    const page = await ctx.newPage()
    await open(page, w)
    await expect.poll(() => page.evaluate(() => document.getAnimations().length)).toBeGreaterThan(0)
    const inCrt = await page.evaluate(() => document.getAnimations().every((a) => {
      const t = (a.effect as KeyframeEffect).target as Element
      return !!t.closest('.crt, #zz') || !(a as any).effect.getTiming().iterations || (a as any).effect.getTiming().iterations !== Infinity
    }))
    expect(inCrt).toBe(true)
    await ctx.close()
    const still = await browser.newContext({ reducedMotion: 'reduce' })
    const p2 = await still.newPage()
    await open(p2, w)
    for (const p of ['now', 'story', 'mind', 'settings']) {
      await go(p2, p)
      await p2.waitForTimeout(200)
      expect(await p2.evaluate(() => document.getAnimations().length), p).toBe(0)
    }
    await still.close()
  } finally { await w.close() }
})

test('every place works at 390x844 without sideways scrolling', async ({ browser }) => {
  const w = await makeWorld({ settings: true })
  seedToday(w)
  makeAwake(w)
  const { ctx, page } = await phone(browser)
  try {
    await open(page, w)
    for (const p of ['now', 'story', 'mind', 'talk', 'saiddid', 'settings', 'settings/limits', 'settings/accounts']) {
      await go(page, p)
      await page.waitForTimeout(300)
      await noSideways(page, p)
    }
    await noErrors(page)
  } finally { await ctx.close(); await w.close() }
})

test('on a phone, the tab bar never covers the last control of a page', async ({ browser }) => {
  const w = await makeWorld({ settings: true })
  const { ctx, page } = await phone(browser)
  try {
    await open(page, w)
    for (const [p, last] of [['settings/limits', '[data-theme-set="light"]'], ['settings/accounts', '#acc-form button[type="submit"]'], ['talk', '#talk-send'], ['story', '#projects']] as const) {
      await go(page, p)
      await page.locator(last).first().waitFor()
      await page.waitForTimeout(500)
      await page.evaluate(() => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' }))
      await page.waitForTimeout(100)
      const [b, top] = await page.evaluate((sel) => [document.querySelector(sel)!.getBoundingClientRect().bottom, document.querySelector('#tabbar')!.getBoundingClientRect().top], last)
      expect(b, p).toBeLessThanOrEqual(top)
    }
  } finally { await ctx.close(); await w.close() }
})

test('Talk sends once however fast Enter and Send are pressed, and shows each message once', async ({ page }) => {
  const w = await makeWorld({ settings: true })
  try {
    await open(page, w, 'talk')
    let release = () => {}
    const held = new Promise<void>((r) => { release = r })
    await page.route('**/api/command', async (route) => { await held; await route.continue() })
    await page.fill('#talk-text', 'there is no speaker')
    await page.press('#talk-text', 'Enter')
    await expect(page.locator('#talk-text')).toBeDisabled()
    await expect(page.locator('#talk-send')).toBeDisabled()
    await page.locator('#talk-form').evaluate((f: HTMLFormElement) => { f.requestSubmit(); f.requestSubmit() })
    await page.locator('#talk-text').dispatchEvent('keydown', { key: 'Enter', repeat: true })
    release()
    await expect(page.locator('#talk-text')).toBeEnabled()
    expect(w.sent.filter((c: any) => c.do === 'message')).toEqual([{ do: 'message', text: 'there is no speaker' }])
    await expect(page.locator('.msg.is-me', { hasText: 'there is no speaker' })).toHaveCount(1)
    // once the brain has it, it shows once, not also as waiting
    const db = w.brain()
    db.prepare("INSERT INTO messages (direction, text, at) VALUES ('in', 'there is no speaker', ?)").run(w.now.t)
    db.close()
    append(w, 'wake-end', { status: 'ok' }, 4)
    await page.waitForTimeout(1500)
    await expect(page.locator('.msg.is-me', { hasText: 'there is no speaker' })).toHaveCount(1)
  } finally { await w.close() }
})

test('Talk says Wren sees a message with its next step while it is awake', async ({ page }) => {
  const w = await stateWorld('awake')
  try {
    await open(page, w, 'talk')
    await page.fill('#talk-text', 'are you there?')
    await page.click('#talk-send')
    await expect(page.locator('.msg.is-me').last()).toContainText('Wren is awake; it will see this with its next step')
  } finally { await w.close() }
})

test('Accounts says who added each account, and never shows a secret', async ({ page }) => {
  const w = await makeWorld({ settings: true })
  try {
    w.accounts.push({ service: 'forum', username: 'wren_', secret: 'its-own-secret-1', by: 'self' } as never, { service: 'mail', username: 'wren', secret: 'given-secret-2', by: 'maker' } as never, { service: 'old', username: 'o', secret: 'older-secret-3' })
    await open(page, w, 'settings/accounts')
    await expect(page.locator('#acc-rows tr td:nth-child(3)')).toHaveText(['Wren', 'you', 'you'])
    const html = await page.content()
    for (const s of ['its-own-secret-1', 'given-secret-2', 'older-secret-3']) expect(html).not.toContain(s)
  } finally { await w.close() }
})

test('a place is on screen before the slower parts have come, and they fill in', async ({ page }) => {
  const w = await makeWorld({ settings: true })
  seedToday(w)
  let go = () => {}
  const held = new Promise<void>((r) => { go = r })
  try {
    for (const p of ['today', 'week', 'settings']) await page.route(`**/api/${p}`, async (r) => { await held; await r.continue().catch(() => {}) })
    await page.goto(w.base)
    await page.fill('#password', PASSWORD)
    await page.click('#login-form button[type="submit"]')
    await expect(page.locator('#p-now')).toBeVisible()
    await expect(page.locator('#headline')).toContainText('asleep')
    await expect(page.locator('#made-empty')).toBeHidden() // not known yet is not "nothing"
    go()
    await expect(page.locator('#made-list li').first()).toBeVisible()
  } finally { go(); await w.close() }
})
