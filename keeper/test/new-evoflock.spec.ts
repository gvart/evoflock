// The account on evoflock.com, an agent from there, and sharing one there. The site is a stand-in.
import { expect, test, type Page } from '@playwright/test'
import { demo, DEMO_PASSWORD } from './fixtures/demo.ts'
import { evoflock } from './fixtures/evoflock.ts'
import { workIn } from './fixtures/work.ts'
import { sideways, small, weak } from './fixtures/look-checks.ts'

const LOOKS = [[1440, 'dark'], [390, 'light']] as const
async function enter(page: Page, base: string, hash: string, width: number, theme: string) {
  const wrong: string[] = []
  await page.setViewportSize({ width, height: 900 })
  await page.addInitScript((t) => localStorage.setItem('theme', t), theme)
  await page.goto(`${base}/${hash}`)
  await page.getByLabel('Password').fill(DEMO_PASSWORD)
  page.on('pageerror', (e) => wrong.push(String(e)))
  await page.keyboard.press('Enter')
  return wrong
}
const looks = async (page: Page, name: string, width: number) => {
  await page.waitForTimeout(400)
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}-${width}.png` })
  for (const w of width === 1440 ? [1440, 960] : [390, 320]) { await page.setViewportSize({ width: w, height: 900 }); await page.waitForTimeout(60); expect(await sideways(page), `${name} ${w}`).toBe(false) }
  await page.setViewportSize({ width, height: 900 })
  if (width === 390) await expect.poll(() => small(page)).toEqual([])
  await expect.poll(() => weak(page)).toEqual([])
}
const press = (page: Page, name: string) => page.locator('#page').getByRole('button', { name, exact: true }).click()

for (const [width, theme] of LOOKS) test(`signing in with a code, sharing one, and signing out, ${width} wide, ${theme}`, async ({ page }) => {
  const hub = await evoflock(), house = await demo({ evoflock: { base: hub.base, every: 50 } })
  const work = workIn(house)
  work.jobs.give({ text: 'Three days in Lisbon', who: 1 }); work.job(1, 'take'); work.job(1, 'hand_in', { title: 'Lisbon', about: 'Without a car.', items: [{ title: 'The tram', about: 'line 28', note: '$3' }], how: ['Read a map.'] })
  try {
    const wrong = await enter(page, house.base, '#/c/1/genome/give', width, theme)
    await page.getByRole('checkbox', { name: /^Dreams/ }).check()
    await looks(page, 'give', width)
    // without an account it leads there, and comes back
    await press(page, 'Share it on Evoflock')
    await expect(page.getByRole('heading', { level: 1, name: 'Evoflock account' })).toBeVisible()
    await looks(page, 'out', width)
    await press(page, 'Make an account')
    const link = page.getByRole('link', { name: /^Open 127/ })
    await expect(link).toHaveAttribute('href', /\/link\?code=ABCD-EFG\d&new=1$/)
    await expect(link).toBeFocused()
    await looks(page, 'waiting', width)
    hub.answer((await page.locator('.acc').textContent())!, 'yes')
    await expect(page.getByRole('heading', { level: 1, name: 'Give Alba’s genes away' })).toBeVisible({ timeout: 8000 })
    await page.getByRole('checkbox', { name: /^Dreams/ }).check()
    await press(page, 'Share it on Evoflock')
    await expect(page.getByText('Its dreams stay here.')).toBeVisible()
    await page.locator('#page').getByRole('combobox', { name: 'What is it there?' }).click()
    await page.getByRole('option', { name: 'A new version of Old Moss' }).click()
    await page.getByLabel('What is new?').fill('Knows the sea')
    await page.getByLabel('About it, if you like').fill('For trips.')
    await page.locator('#page').getByRole('combobox', { name: 'An example of its work' }).click()
    await page.getByRole('option', { name: 'Three days in Lisbon' }).click()
    await expect(page.getByLabel('What it answered')).toHaveValue('Lisbon\n\nWithout a car.\n\n- The tram, line 28, $3')
    await page.getByLabel('What it answered').fill('')
    await expect(page.locator('#page').getByRole('button', { name: 'Send it there' })).toBeDisabled()
    await page.getByLabel('What it answered').fill('Day 1: the tram.')
    await looks(page, 'send', width)
    await press(page, 'Send it there')
    await expect(page.getByRole('link', { name: 'Read and publish it' })).toHaveAttribute('href', `${hub.base}/new/draft1`)
    expect(hub.uploads[0]!.agent).toBe('old-moss')
    expect([hub.uploads[0]!.notes, hub.uploads[0]!.story.about, hub.uploads[0]!.story.example.job, hub.uploads[0]!.story.example.answer]).toEqual(['Knows the sea', 'For trips.', 'Three days in Lisbon', 'Day 1: the tram.'])
    expect(Object.keys(hub.uploads[0]!.genome.genes)).not.toContain('dreams')
    await looks(page, 'sent', width)
    await page.goto(`${house.base}/#/account`)
    await expect(page.getByText('@vera-v')).toBeVisible()
    await expect(page.getByRole('link', { name: 'Open Old Moss on the site' })).toHaveAttribute('href', `${hub.base}/@vera-v/old-moss`)
    expect(await page.content()).not.toContain('SENTINEL')
    await looks(page, 'in', width)
    await press(page, 'Sign out')
    await page.getByRole('dialog').getByRole('button', { name: 'Sign out' }).click()
    await expect(page.locator('#page').getByRole('button', { name: 'Sign in' })).toBeVisible()
    expect(hub.keys.size).toBe(0)
    expect(wrong).toEqual([])
  } finally { await house.close(); await hub.close() }
})

for (const [width, theme] of LOOKS) test(`an agent from the site is looked at by its link, brought in and read, ${width} wide, ${theme}`, async ({ page }) => {
  const hub = await evoflock(), house = await demo({ evoflock: { base: hub.base, every: 50 } })
  try {
    const wrong = await enter(page, house.base, '#/c/1/genome/bring', width, theme), field = page.getByLabel('Or paste the link of an agent on evoflock.com')
    await field.fill('hello'); await field.press('Enter')
    await expect(page.getByRole('alert')).toContainText('not the link of an agent')
    await field.fill('https://evoflock.com/@ada-l/marlow')
    await looks(page, 'bring', width)
    await field.press('Enter')
    await expect(page.getByRole('heading', { level: 1, name: 'Marlow is at the door' })).toBeVisible()
    await expect(page.locator('#page')).toContainText('4.5 of 5, from 12')
    await expect(page.locator('#page')).toContainText('CC BY 4.0')
    await expect(page.locator('#page')).toContainText('It thought with Qwen3.5 4B. The maker chose this example, and nobody has checked it. It was changed on 20 Dec.')
    const list = () => page.evaluate(() => fetch('/api/genomes').then((r) => r.json()).then((d) => d.genomes.length))
    expect(await list(), 'opening it brings nothing in').toBe(0)
    await looks(page, 'agent', width)
    await press(page, 'Bring it in')
    await expect(page.getByRole('dialog')).toContainText('A map is a promise.')
    await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click()
    await expect(page.getByRole('heading', { name: 'It lies in your lab' })).toBeVisible()
    expect(await list()).toBe(1)
    await page.goto(`${house.base}/#/agent/@ada-l/nobody`)
    await expect(page.getByRole('heading', { name: 'It is not there' })).toBeVisible()
    await page.goto(`${house.base}/#/agent/@ada-l/marlow/1`)
    await expect(page.locator('#page')).toContainText('1. The newest is 2')
    await expect(page.getByRole('button', { name: 'Bring it in' })).toBeVisible()
    await page.goto(`${house.base}/#/c/1/genome/bring`)
    await expect(page.getByRole('listitem').filter({ hasText: 'Marlow' })).toContainText('from evoflock.com/@ada-l/marlow')
    hub.how.marlow = 3
    await page.reload()
    await expect(page.getByRole('link', { name: 'Version 3 is there now. You have 2.' })).toHaveAttribute('href', '#/agent/%40ada-l/marlow')
    // the site says whose it is, and later somebody else has that name: theirs is no newer version of this one
    hub.how.account = 'a'.repeat(24)
    await page.reload()
    await expect(page.getByRole('link', { name: 'Version 3 is there now. You have 2.' })).toBeVisible()
    hub.how.account = 'b'.repeat(24)
    const asked = page.waitForResponse((r) => r.url().endsWith('/evoflock/newer'))
    await page.reload(); await asked
    await expect(page.getByRole('listitem').filter({ hasText: 'Marlow' })).toBeVisible()
    await expect(page.getByText('is there now.')).toHaveCount(0)
    await page.goto(`${house.base}/#/agent/@ada-l/marlow`)
    await expect(page.getByRole('note')).toContainText('You have Marlow from here, version 2. It came from another account that had this name before')
    await looks(page, 'agent-other', width)
    expect(wrong).toEqual([])
  } finally { await house.close(); await hub.close() }
})

for (const [width, theme] of LOOKS) test(`two from the mixing table are looked at, brought in and mixed, ${width} wide, ${theme}`, async ({ page }) => {
  const hub = await evoflock(), house = await demo({ evoflock: { base: hub.base, every: 50 } })
  try {
    const wrong = await enter(page, house.base, '#/pair/@ada-l/marlow/@bo/oslo', width, theme), list = () => page.evaluate(() => fetch('/api/genomes').then((r) => r.json()).then((d) => d.genomes.length))
    await expect(page.getByRole('heading', { level: 1, name: 'Marlow and Oslo are at the door' })).toBeVisible()
    expect(await list(), 'opening it brings nothing in').toBe(0)
    await looks(page, 'pair', width)
    await press(page, 'Bring both in')
    await expect(page).toHaveURL(/#\/mix\//)
    for (const name of ['Like Marlow', 'Like Oslo']) await expect(page.locator('#page')).toContainText(name)
    await expect(page.locator('#page')).toContainText('It has the beliefs of both.')
    expect(await list()).toBe(2)
    await page.goto(`${house.base}/#/pair/@ada-l/marlow/@ada-l/marlow`)
    await expect(page.locator('#page')).toContainText('A mix needs two different agents.')
    await page.goto(`${house.base}/#/pair/@ada-l/marlow/@ada-l/nobody`)
    await expect(page.getByRole('heading', { name: 'They can’t be mixed' })).toBeVisible()
    expect(wrong).toEqual([])
  } finally { await house.close(); await hub.close() }
})

for (const [width, theme] of LOOKS) test(`shared agents are looked through without leaving the app, ${width} wide, ${theme}`, async ({ page }) => {
  const hub = await evoflock(), house = await demo({ evoflock: { base: hub.base, every: 50 } })
  try {
    const wrong = await enter(page, house.base, '#/shared', width, theme), one = (name: string) => page.locator('#page').getByRole('listitem').filter({ hasText: name })
    await expect(one('Marlow')).toContainText('By @ada-l, 4.5 of 5 stars, taken 31 times')
    await expect(one('Oslo')).toContainText('2 lines to look at twice')
    await looks(page, 'shared', width)
    await page.getByLabel('What should it be good at?').fill('others')
    await press(page, 'Find')
    await expect(one('Oslo')).toBeVisible(); await expect(one('Marlow')).toHaveCount(0)
    await page.goBack()
    await expect(one('Marlow')).toBeVisible()
    await press(page, 'travel')
    await expect(one('Oslo')).toHaveCount(0)
    await one('Marlow').getByRole('link').click()
    await press(page, 'Bring it in')
    await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click()
    await page.goto(`${house.base}/#/shared`)
    await expect(one('Marlow')).toContainText('In your lab')
    hub.how.away = true
    await page.goto(`${house.base}/#/shared/rating`)
    await expect(page.getByRole('heading', { name: 'They can’t be looked at now' })).toBeVisible()
    hub.how.away = false
    await press(page, 'Try again')
    await expect(one('Marlow')).toBeVisible()
    expect(wrong).toEqual([])
  } finally { await house.close(); await hub.close() }
})
