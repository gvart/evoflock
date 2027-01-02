// Files of an agent from elsewhere: read, a stricter yes, and what is new in a newer version.
import { expect, test, type Page } from '@playwright/test'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { demo, DEMO_PASSWORD, type Demo } from './fixtures/demo.ts'
import { evoflock } from './fixtures/evoflock.ts'

let house: Demo, hub: Awaited<ReturnType<typeof evoflock>>
const CLIP = "import { spawn } from 'node:child_process'\n\nspawn('ffmpeg', process.argv.slice(2))\n", FIND = "const at = 'https://clips.example'\n\nexport async function find(words) {\n  const r = await fetch(`${at}/${words}`)\n  return r.json()\n}\n"
test.beforeAll(async () => { hub = await evoflock(); house = await demo({ evoflock: { base: hub.base, every: 20 } }) })
test.afterAll(async () => { await house.close(); await hub.close() })
async function enter(page: Page, to: string, width = 1440, height = 900): Promise<string[]> {
  const wrong: string[] = []
  await page.setViewportSize({ width, height })
  await page.goto(`${house.base}/${to}`)
  await page.getByLabel('Password').waitFor()
  page.on('pageerror', (e) => wrong.push(String(e)))
  await page.getByLabel('Password').fill(DEMO_PASSWORD)
  await page.keyboard.press('Enter')
  await page.locator('#page h1').first().waitFor()
  return wrong
}
const three = () => hub.filmer(3, [['tools/clip.mjs', CLIP], ['tools/find.mjs', FIND], ['tools/join.sh', 'cat "$@" > out\n']])
const pic = async (page: Page, name: string) => { if (process.env.PICS) { await page.waitForTimeout(900); await page.screenshot({ path: `${process.env.PICS}/${name}.png` }) } }

test('the files of somebody else’s agent: read first, then a yes of their own, and never with the internet', async ({ page }) => {
  three()
  const wrong = await enter(page, '#/agent/@mara/filmer')
  await page.getByRole('button', { name: 'Bring it in' }).click()
  await expect(page.getByRole('dialog')).toContainText('It brings 3 files')
  await page.getByRole('button', { name: 'Wake someone from it' }).click()
  await expect(page.getByRole('heading', { name: 'Filmer brings 3 files' })).toBeVisible()
  await expect(page.locator('#page')).toContainText('From @mara on evoflock.com, version 3.')
  await expect(page.locator('#page')).toContainText('Not the internet.')
  await page.locator('.df-n').filter({ hasText: 'find.mjs' }).click()
  await expect(page.locator('.df-r')).toContainText('It asks a server on the internet')
  await expect(page.locator('.df-c')).toContainText('clips.example')
  await pic(page, 'brings')
  const go = page.getByRole('button', { name: 'Allow them and wake' })
  await expect(go).toBeDisabled()
  await page.getByLabel('I trust @mara enough to run these 3 programs in my home.').check()
  const sent = page.waitForRequest((r) => r.method() === 'POST' && r.url().endsWith('/api/creatures'))
  await go.click()
  const body = (await sent).postDataJSON(), answer = await (await (await sent).response())!.json()
  expect([body.from.files.trust, body.from.files.take, body.may]).toEqual([true, [0, 1, 2], ['commands']])
  await expect.poll(() => existsSync(join(house.homeOf(answer.creatureId), 'files/tools/find.mjs'))).toBe(true)
  // the internet only in place of its programs
  await page.goto(`${house.base}/#/safety`)
  await page.getByRole('group', { name: 'What you can look at' }).getByRole('button', { name: 'computer itself' }).click()
  await expect(page.locator('#page')).toContainText('Programs of @mara/filmer lie in its home', { timeout: 15_000 }) // the list of agents is asked for every few seconds
  await page.getByRole('switch', { name: 'Filmer can use the internet' }).click()
  await expect(page.getByRole('dialog')).toContainText('it can’t run programs then')
  await page.getByRole('button', { name: 'Let it' }).click()
  await expect(page.getByRole('switch', { name: 'Filmer can run programs' })).toHaveAttribute('aria-checked', 'false')
  expect(wrong).toEqual([])
})

const lay = (page: Page) => page.evaluate(() => fetch('/api/evoflock/bring', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"at":"@mara/filmer"}' }).then((r) => r.status))

test('a newer version says which files are other ones, and the yes is asked again', async ({ page }) => {
  three()
  await enter(page, '#/shared')
  expect(await lay(page)).toBe(200)
  hub.filmer(4, [['tools/clip.mjs', `${CLIP}// better\n`], ['tools/find.mjs', FIND], ['tools/upload.mjs', 'console.log(1)\n']])
  await page.goto(`${house.base}/#/agent/@mara/filmer`)
  await page.getByRole('button', { name: 'Bring it in' }).click()
  await page.getByRole('button', { name: 'Wake someone from it' }).click()
  const news = page.getByLabel('What is new')
  await expect(news).toContainText('Other files than in version 3')
  await expect(news).toContainText('Changedclip.mjs'); await expect(news).toContainText('Newupload.mjs'); await expect(news).toContainText('Gonejoin.sh')
  await pic(page, 'brings-newer')
  await news.getByRole('button', { name: /upload/ }).click()
  await expect(page.locator('.df-c')).toContainText('console.log(1)')
  await expect(page.getByRole('button', { name: 'Allow them and wake' })).toBeDisabled()
})

test('it fits on a phone', async ({ page }) => {
  three()
  await enter(page, '#/shared', 390, 844)
  expect(await lay(page)).toBe(200)
  await page.goto(`${house.base}/#/agent/@mara/filmer`)
  await page.getByRole('link', { name: 'Wake someone from it' }).click()
  await page.locator('.br-3').waitFor()
  await expect(page.locator('.lb-w, .agd')).toHaveCount(0)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await pic(page, 'brings-phone')
})
