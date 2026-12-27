import { expect, test } from '@playwright/test'
import { demo, type Demo } from './fixtures/demo.ts'
import { api, enter, open, sound } from './fixtures/team-pages.ts'
import { workIn } from './fixtures/work.ts'

let house: Demo, work: ReturnType<typeof workIn>
test.beforeAll(async () => { house = await demo(); work = workIn(house) })
test.afterAll(async () => { await house.close() })

test('what of it is fixed is said part by part, with its mark and what stays open', async ({ page }) => {
  const wrong = await enter(house, page, '#/c/2/steady')
  await expect(page.getByRole('heading', { name: 'How steady it is', level: 1 })).toBeVisible()
  const s = await api(page, '/c/2/steady')
  expect(s.parts.map((p: any) => p.key)).toEqual(['who', 'memory', 'model', 'reach', 'code'])
  await expect(page.locator('.sdn')).toHaveText(`${s.fixed} of 5 stay the same`)
  await expect(page.locator('.sdm code')).toHaveText(s.mark)
  // a press on a lock says what it is
  for (const [lock, title] of [['Character', 'Who it is'], ['Memory', 'What it starts from'], ['Model', 'What it thinks with'], ['Reach', 'What it can reach'], ['Program', 'Its own program']]) { await page.locator('.sdr').filter({ hasText: lock }).click(); await expect(page.getByRole('heading', { name: title, level: 3 })).toBeVisible() }
  // a state is never told by colour alone
  await expect(page.locator('.sdr .sds').first()).toHaveText('Can change')
  await page.getByRole('button', { name: 'What does this not promise?' }).click()
  await expect(page.getByText(/A model can answer the same question in other words/)).toBeVisible()
  // it is one of its settings, with a way back to all four
  await expect(page.locator('#page header').getByRole('link', { name: 'Settings' })).toHaveAttribute('href', /^#\/c\/\d+\/own$/)
  expect(wrong).toEqual([])
})

test('one step keeps it as it is and on call, and its mark is another one after', async ({ page }) => {
  await enter(house, page, '#/c/2/steady')
  const before = await api(page, '/c/2/steady')
  await page.getByRole('button', { name: 'Start every job the same' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Not now' }).click()
  expect((await api(page, '/c/2/now')).lock).toBeNull()
  await page.getByRole('button', { name: 'Start every job the same' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Keep it as it is' }).click()
  await expect(page.getByText('Moss starts every job the same from now on.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Start every job the same' })).toHaveCount(0)
  const now = await api(page, '/c/2/now'), after = await api(page, '/c/2/steady')
  expect([now.lock.how, now.onCall]).toEqual(['all', true])
  expect(after.parts.slice(0, 2).map((p: any) => p.fixed)).toEqual([true, true])
  expect(after.mark).not.toBe(before.mark)
  await expect(page.locator('.sdr .sds').first()).toHaveText('Stays')
  // now its home folder can be kept too: asked first, and taken back with one press
  const sw = page.getByRole('switch', { name: 'The same home folder for every job' })
  await expect(sw).toHaveAttribute('aria-checked', 'false')
  await sw.click()
  await page.getByRole('dialog').getByRole('button', { name: 'Keep its folder too' }).click()
  await expect(sw).toHaveAttribute('aria-checked', 'true')
  expect([(await api(page, '/c/2/now')).lock.home, (await api(page, '/c/2/steady')).home]).toEqual([true, true])
  await page.getByRole('button', { name: 'What does this not promise?' }).click()
  await expect(page.getByText(/What was said between you before stays from one job to the next, and so do files that it keeps outside its home folder/)).toBeVisible()
  await sw.click()
  await expect(sw).toHaveAttribute('aria-checked', 'false')
  expect((await api(page, '/c/2/now')).lock.home).toBeUndefined()
})

test('without the internet one more is fixed', async ({ page }) => {
  await enter(house, page, '#/c/1/steady')
  const before = await api(page, '/c/1/steady')
  expect(await page.evaluate(async () => (await fetch('/api/c/1/bounds', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: '{"internet":false}' })).status)).toBe(200)
  await open(page, '#/c/1/controls')
  await expect(page.getByRole('heading', { name: 'Pause, hand over or end', level: 1 })).toBeVisible()
  await open(page, '#/c/1/steady')
  await expect(page.locator('.sdn')).toHaveText(`${before.fixed + 1} of 5 stay the same`)
  await page.locator('.sdr').filter({ hasText: 'Reach' }).click()
  await expect(page.getByText('It has no internet: it works with what you give it and with what is in its home.')).toBeVisible()
  expect((await api(page, '/c/1/steady')).mark).not.toBe(before.mark)
})

test('it fits every window, and can be read', async ({ page }) => {
  await enter(house, page, '#/c/3/steady')
  await sound(page)
})

test('a job result names the mark of the one who did it, and what changed since the time before', async ({ page }) => {
  await enter(house, page, '#/work')
  const parts = { who: 'a', memory: 'b', model: 'c', reach: 'd', code: 'e' }
  const { id } = work.jobs.give({ text: 'Count the birds in the garden', who: 3 })
  work.job(3, 'take')
  await work.jobs.stamp(async () => ({ mark: '1111-aaaa', parts }))
  work.job(3, 'hand_in', { text: 'Seven.' })
  await open(page, `#/jobs/${id}`)
  await expect(page.locator('.jmk')).toHaveText('Pip’s mark then: 1111-aaaa.')
  await expect(page.locator('.jmk a')).toHaveAttribute('href', '#/c/3/steady')
  work.jobs.again(id, { text: 'Count again, at dusk' })
  work.job(3, 'take')
  await work.jobs.stamp(async () => ({ mark: '2222-bbbb', parts: { ...parts, model: 'other' } }))
  work.job(3, 'hand_in', { text: 'Nine.' })
  await open(page, '#/work')
  await open(page, `#/jobs/${id}`)
  await expect(page.locator('.jmk')).toHaveText('Pip’s mark then: 2222-bbbb. Since it last worked on this, something was changed: what it thinks with.')
})
