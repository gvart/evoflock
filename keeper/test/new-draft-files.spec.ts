import { expect, test, type Page } from '@playwright/test'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { demo, DEMO_PASSWORD, type Demo } from './fixtures/demo.ts'

let house: Demo
const sha = (b: string | Buffer) => createHash('sha256').update(b).digest('hex')
const REC = "// Films a tool while its steps are done.\nimport { spawn } from 'node:child_process'\n\nconst [plan, out] = process.argv.slice(2)\nconst film = spawn('ffmpeg', ['-y', '-f', 'x11grab', '-i', ':99', out])\n"
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')
const FILES: [string, string | Buffer, object?][] = [['tools/tool-video/record.mjs', REC, { run: true, about: 'Films the window of a tool' }], ['tools/tool-video/zoom.py', 'import numpy\n', { run: true, about: 'Moves the picture to where something happens' }], ['tools/tool-video/cut.sh', '#!/bin/sh\nrm -rf parts\nffmpeg -i list.txt out.mp4\n', { run: true }], ['tools/tool-video/README.md', '# How to start it\n'], ['tools/tool-video/paper.png', PNG],
  ['tools/tool-video/voice.wav', Buffer.concat([Buffer.from('RIFF0000WAVE'), Buffer.alloc(40_000)])], ['tools/tool-video/keys.json', `{"k":"ghp_${'a'.repeat(36)}"}`]]
test.beforeAll(async () => {
  house = await demo()
  const at = join(house.homeOf(1), 'drafts'); mkdirSync(join(at, '.files'), { recursive: true })
  for (const [, b] of FILES) writeFileSync(join(at, '.files', sha(b)), b)
  for (const name of ['Tool filmer', 'Quick filmer']) writeFileSync(join(at, `${name}.genome`), JSON.stringify({ format: 'evoflock-genome', v: 1, name, made: 1, day: null, generation: 1, genes: { self: `You are the ${name}. You film a tool while it works.`, skills: [{ text: 'Start files/tools/tool-video/record.mjs with a list of steps.', strength: 0.7, valence: 0 }] }, needs: { programs: ['ffmpeg'], memory: 4 }, files: FILES.map(([path, b, more]) => ({ path, size: Buffer.byteLength(b), sha256: sha(b), ...more })) }))
})
test.afterAll(async () => { await house.close() })
async function enter(page: Page, name: string, width = 1440, height = 900): Promise<string[]> {
  const wrong: string[] = []
  await page.setViewportSize({ width, height })
  await page.goto(`${house.base}/#/agents/drafts`)
  await page.getByLabel('Password').waitFor()
  page.on('pageerror', (e) => wrong.push(String(e)))
  page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) wrong.push(m.text()) })
  await page.getByLabel('Password').fill(DEMO_PASSWORD)
  await page.keyboard.press('Enter')
  await page.locator('#page .dr-n').filter({ hasText: name }).click()
  await page.locator('#page h1').filter({ hasText: name }).waitFor()
  return wrong
}
const pic = async (page: Page, name: string) => { if (process.env.PICS) await page.screenshot({ path: `${process.env.PICS}/${name}.png` }) }

test('the files of a draft are read, ticked and allowed, and only those come along', async ({ page }) => {
  const wrong = await enter(page, 'Tool filmer')
  await expect(page.locator('#page')).toContainText('3 programs it can start')
  await expect(page.locator('.dr-wake')).toContainText('Off until you allow them')
  if (process.env.PICS) await page.waitForTimeout(1200)
  await pic(page, 'files-draft')
  await page.getByRole('link', { name: 'See the files' }).click()
  await expect(page.locator('.df-l li')).toHaveCount(7)
  await expect(page.locator('.df-c')).toContainText('process.argv')
  await expect(page.locator('.df-l li').filter({ hasText: 'cut.sh' })).toContainText('Look twice')
  await expect(page.locator('.df-l li').filter({ hasText: 'keys.json' }).getByRole('checkbox')).toHaveCount(0)
  await expect(page.getByRole('checkbox', { name: 'Take tools/tool-video/voice.wav along' })).toHaveAttribute('aria-checked', 'false')
  await pic(page, 'files-list')
  await page.locator('.df-n').filter({ hasText: 'cut.sh' }).click()
  await expect(page.locator('.df-r')).toContainText('It deletes files.')
  await expect(page.locator('.df-c')).toContainText('rm -rf parts')
  await page.locator('.df-n').filter({ hasText: 'paper.png' }).click()
  await expect.poll(() => page.locator('.df-p').evaluate((e: HTMLImageElement) => e.naturalWidth)).toBe(1)
  await page.getByRole('checkbox', { name: 'Take tools/tool-video/zoom.py along' }).click()
  await page.getByRole('button', { name: 'Allow these 4 files' }).click()
  await expect(page.locator('.dr-wake')).toContainText('4 of 7 allowed')
  const sent = page.waitForRequest((r) => r.method() === 'POST' && r.url().endsWith('/api/creatures'))
  await page.getByRole('button', { name: 'Wake Tool filmer' }).click()
  const body = (await sent).postDataJSON(), answer = await (await (await sent).response())!.json()
  expect(body.from.files.take).toEqual([0, 2, 3, 4])
  const home = house.homeOf(answer.creatureId)
  await expect.poll(() => existsSync(join(home, 'FILES.md'))).toBe(true)
  expect(readFileSync(join(home, 'files/tools/tool-video/record.mjs'), 'utf8')).toBe(REC)
  for (const f of ['zoom.py', 'voice.wav', 'keys.json']) expect(existsSync(join(home, 'files/tools/tool-video', f))).toBe(false)
  expect(wrong).toEqual([])
})

test('waking it without a look asks once, and without a yes nothing comes along', async ({ page }) => {
  await enter(page, 'Quick filmer')
  await page.getByRole('button', { name: 'Wake Quick filmer' }).click()
  const box = page.getByRole('dialog')
  await expect(box).toContainText('Quick filmer brings 5 files')
  await expect(box).toContainText('3 of them are programs')
  if (process.env.PICS) await page.waitForTimeout(800)
  await pic(page, 'files-ask')
  await box.getByRole('button', { name: 'See and read all 5' }).click()
  await expect(page.locator('#page h1')).toHaveText('The files of Quick filmer')
  await page.goBack()
  await page.getByRole('button', { name: 'Wake Quick filmer' }).click()
  const sent = page.waitForRequest((r) => r.method() === 'POST' && r.url().endsWith('/api/creatures'))
  await box.getByRole('button', { name: 'Wake it without' }).click()
  expect((await sent).postDataJSON().from.files).toBeUndefined()
})

test('the list fits on a phone, and a file opens over it', async ({ page }) => {
  await enter(page, 'Quick filmer', 390, 844)
  await page.getByRole('link', { name: 'See the files' }).click()
  await expect(page.locator('.df-l li')).toHaveCount(7)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  expect(await page.locator('.df-t, .df-n').evaluateAll((l) => l.every((b) => b.getBoundingClientRect().height >= 43.9))).toBe(true)
  await pic(page, 'files-phone')
  await page.locator('.df-n').filter({ hasText: 'record.mjs' }).click()
  await expect(page.getByRole('dialog')).toContainText('process.argv')
})
