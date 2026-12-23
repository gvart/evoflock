// Settings › Limits, made simple: its quota, its day by profile, and the profiles themselves.
import { test, expect, type Page } from '@playwright/test'
import { makeWorld, PASSWORD, type World } from './fixtures/seed.ts'
import { limits } from './fixtures/limits-mock.ts'

const WIDE = { width: 1440, height: 1000 }
const PHONE = { width: 390, height: 844 }
const SHOTS = process.env.SHOTS_DIR
function errorsOf(page: Page) {
  const list: string[] = []
  page.on('console', (m) => { if (m.type() === 'error' && !/401 \(Unauthorized\)/.test(m.text())) list.push(m.text()) })
  page.on('pageerror', (e) => list.push(String(e)))
  return list
}
async function open(page: Page, w: World, hash = 'settings') {
  await page.goto(`${w.base}/#/${hash}`)
  await page.fill('#password', PASSWORD)
  await page.click('#login-form button[type="submit"]')
  await expect(page.locator('#loading')).toBeHidden()
  await expect(page.locator('#parts button').first()).toBeVisible()
}
const card = (page: Page, id: string) => page.locator(`#pf-list [data-profile="${id}"]`)

test('quota: two sliders, its own use against them, and only the quota is sent', async ({ page }) => {
  const w = await makeWorld({ settings: true })
  const errors = errorsOf(page)
  try {
    const m = await limits(page, { ownFiveHour: 0.1 })
    await page.setViewportSize(WIDE)
    await open(page, w)
    await expect(page.locator('#q-five')).toHaveValue('50')
    await expect(page.locator('#q-five-v')).toHaveText('50%')
    await expect(page.locator('#q-week-v')).toHaveText('30%')
    await expect(page.locator('#q-five-used')).toHaveText('It has used 10% this 5-hour window, 20% of what it may.')
    await expect(page.locator('#q-week-used')).toHaveText('It has used 12% this week, 40% of what it may.')
    await expect(page.locator('.lm-lead').first()).toContainText('only its own use')
    await page.locator('#q-five').fill('25')
    await expect(page.locator('#q-five-v')).toHaveText('25%')
    await expect(page.locator('#q-five-used')).toContainText('40% of what it may')
    await page.locator('#q-week').fill('0')
    await expect(page.locator('#q-week-v')).toHaveText('nothing')
    await page.click('#sched-save')
    await expect.poll(() => m.sent).toEqual([{ do: 'settings', set: { quota: { fiveHour: 0.25, week: 0 } } }])
    await expect(page.locator('#save-say')).toHaveText('Saved. It applies from Wren’s next wake.')
    if (SHOTS) { await page.evaluate(() => window.scrollTo(0, 0)); await page.screenshot({ path: `${SHOTS}/limits-desk.png`, fullPage: true }) }
    expect(errors).toEqual([])
  } finally { await w.close() }
})

test('quota: the real /api/now gives its own 5-hour use, against its quota', async ({ page }) => {
  const w = await makeWorld({ settings: true })
  try {
    await limits(page)
    await open(page, w)
    await expect(page.locator('#q-five-used')).toHaveText('It has used 7% this 5-hour window, 14% of what it may.')
  } finally { await w.close() }
})

test('profiles: built-ins in plain words; make your own with "the whole part" and "No limit", edit it, use it', async ({ page }) => {
  const w = await makeWorld({ settings: true })
  const errors = errorsOf(page)
  try {
    const m = await limits(page)
    await page.setViewportSize(WIDE)
    await open(page, w)
    await expect(page.locator('#pf-list > li')).toHaveCount(4)
    await expect(card(page, 'steady')).toContainText('Sessions up to 1 h, rests up to 45 min.')
    await expect(card(page, 'restless')).toContainText('the whole part')
    await expect(card(page, 'steady')).toContainText('Used by one part of its day.')
    await expect(card(page, 'steady').getByRole('button', { name: /Delete/ })).toHaveCount(0) // built-ins stay
    await expect(card(page, 'asleep')).toContainText('Sleeps through.')
    await expect(card(page, 'asleep')).toContainText('never')

    await page.click('#pf-new')
    await page.click('#pf-ok')
    await expect(page.locator('#pf-err')).toHaveText('Give it a name.')
    await page.fill('#pf-name', 'Night owl')
    await page.check('#pf-sess-whole')
    await page.check('#pf-rest-none')
    await page.click('#pf-ok')
    await expect(page.locator('#pf-list > li')).toHaveCount(5)
    const own = page.locator('#pf-list > li').nth(4)
    await expect(own).toContainText('Night owl')
    await expect(own).toContainText('Awake as long as the part lasts, rests as long as it likes.')
    await expect(own).toContainText('no limit')

    await own.getByRole('button', { name: 'Edit Night owl' }).click()
    await expect(page.locator('#pf-sess-whole')).toBeChecked()
    await page.fill('#pf-sess', '90')
    await page.click('#pf-ok')
    await expect(own).toContainText('Sessions up to 1 h 30 min, rests as long as it likes.')

    await part(page, 1).click()
    await page.locator('#pick button', { hasText: 'Night owl' }).click()
    await expect(page.locator('#part-say')).toHaveText('18:00–09:00 · Night owl: sessions up to 1 h 30 min, rests as long as it likes')
    await page.click('#sched-save')
    await expect.poll(() => m.sent.length).toBe(1)
    expect(m.sent[0].set.profiles).toEqual([{ id: 'new-1', name: 'Night owl', maxSessionMinutes: 90, maxRestMinutes: null }])
    expect(m.sent[0].set.schedule).toEqual([{ start: '09:00', end: '18:00', profile: 'steady' }, { start: '18:00', end: '09:00', profile: 'new-1' }])
    // the helper names it; the page follows
    await expect(page.locator('#pf-list [data-profile="p1"]')).toContainText('Night owl')
    await expect(part(page, 1)).toContainText('Night owl')
    await expect(page.locator('#sched-save')).toBeDisabled()
    expect(errors).toEqual([])
  } finally { await w.close() }
})

test('profiles: one in use cannot go without a replacement; an unused one just goes', async ({ page }) => {
  const w = await makeWorld({ settings: true })
  try {
    const m = await limits(page, {
      profiles: [...(await import('./fixtures/limits-mock.ts')).BUILTINS,
        { id: 'own-7', name: 'Dozy', builtin: false, maxSessionMinutes: 15, maxRestMinutes: null },
        { id: 'own-8', name: 'Spare', builtin: false, maxSessionMinutes: 30, maxRestMinutes: 10 }],
      schedule: [{ start: '09:00', end: '18:00', profile: 'steady' }, { start: '18:00', end: '09:00', profile: 'own-7' }],
    })
    await open(page, w)
    await card(page, 'own-8').getByRole('button', { name: 'Delete Spare' }).click()
    await expect(page.locator('#pf-del-text')).toHaveText('No part of its day uses it.')
    await expect(page.locator('#pf-del-to')).toBeHidden()
    await page.click('#pf-del-go')
    await expect(card(page, 'own-8')).toHaveCount(0)

    await card(page, 'own-7').getByRole('button', { name: 'Delete Dozy' }).click()
    await expect(page.locator('#pf-del-text')).toContainText('One part of its day uses it. Pick the profile that part will follow instead.')
    await expect(page.locator('#pf-del-to')).toBeVisible()
    await page.click('#pf-del-keep')
    await expect(card(page, 'own-7')).toHaveCount(1)
    await card(page, 'own-7').getByRole('button', { name: 'Delete Dozy' }).click()
    await page.selectOption('#pf-del-to', 'dozing')
    await page.click('#pf-del-go')
    await expect(card(page, 'own-7')).toHaveCount(0)
    await expect(part(page, 1)).toContainText('Dozing')
    await page.click('#sched-save')
    await expect.poll(() => m.sent).toEqual([{ do: 'settings', set: { profiles: [], schedule: [{ start: '09:00', end: '18:00', profile: 'steady' }, { start: '18:00', end: '09:00', profile: 'dozing' }] } }])
  } finally { await w.close() }
})

test('phone: the Limits tab fits at 390 without sideways scrolling', async ({ browser }) => {
  const w = await makeWorld({ settings: true })
  const page = await browser.newPage({ viewport: PHONE })
  try {
    await limits(page, { ownFiveHour: 0.1 })
    await open(page, w)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
    await page.click('#pf-new')
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/limits-phone.png`, fullPage: true })
    await page.click('#st-limits')
    await expect(page.locator('#sp-limits')).toBeVisible()
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/controls-phone.png`, fullPage: true })
  } finally { await page.close(); await w.close() }
})

const part = (page: Page, i: number) => page.locator('#parts button').nth(i)

test('its day: a part on Asleep sleeps through, on the chart and in words', async ({ page }) => {
  const w = await makeWorld({ settings: true })
  try {
    const m = await limits(page)
    await open(page, w)
    await part(page, 1).click()
    await page.locator('#pick [data-profile="asleep"]').click()
    await expect(page.locator('#part-say')).toHaveText('18:00–09:00 · Asleep: sleeps through')
    await expect(page.locator('#chart .chart-part[data-part="1"]').first()).toHaveClass(/is-asleep/)
    await page.click('#sched-save')
    await expect.poll(() => m.sent[0]?.set?.schedule?.[1]?.profile).toBe('asleep')
  } finally { await w.close() }
})
