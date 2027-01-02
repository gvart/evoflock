import { expect, test, type Page } from '@playwright/test'
import { mkdirSync, utimesSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { demo, DEMO_PASSWORD, type Demo } from './fixtures/demo.ts'
import { workIn } from './fixtures/work.ts'

let house: Demo, work: ReturnType<typeof workIn>
test.beforeAll(async () => { house = await demo(); work = workIn(house) })
test.afterAll(async () => { await house.close() })

const JUNO = JSON.stringify({ format: 'evoflock-genome', v: 1, name: 'Juno', made: 1, day: null, generation: 1, genes: { self: 'You are Juno. You check the results of others.', skills: [{ text: 'Read the whole result first.', strength: 0.7, valence: 0 }] } })
async function enter(page: Page, hash: string, width = 1440, height = 900): Promise<string[]> {
  const wrong: string[] = []
  await page.setViewportSize({ width, height })
  await page.goto(`${house.base}/${hash}`)
  await page.getByLabel('Password').waitFor()
  page.on('pageerror', (e) => wrong.push(String(e)))
  page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) wrong.push(m.text()) })
  await page.getByLabel('Password').fill(DEMO_PASSWORD)
  await page.keyboard.press('Enter')
  await page.locator('#page h1').waitFor()
  return wrong
}

test('an agent that is still a file stands among the drafts by itself, and its card in Talk opens it there', async ({ page }) => {
  const room = work.says(2, 'Here is somebody who checks results.', [{ name: 'Juno.genome', text: JUNO }, { name: 'odd.genome', text: 'nothing of the kind' }])
  const wrong = await enter(page, `#/talk/${room}`)
  const card = page.locator('#page .dfc')
  await expect(card).toHaveCount(1)
  await expect(card).toContainText('Draft')
  await expect(card).toContainText('You check the results of others.')
  await expect(card).toContainText('in the side menu, under Agents and in the Lab')
  await expect(page.locator('#page .mcd').filter({ hasText: 'odd.genome' })).toBeVisible()
  await card.scrollIntoViewIfNeeded()
  if (process.env.PICS) await page.screenshot({ path: `${process.env.PICS}/draft.png` })
  await card.getByRole('link', { name: 'Open Juno' }).click()
  await expect(page).toHaveURL(/#\/draft\/[0-9a-f]{16}$/)
  await expect(page.locator('#page')).toContainText('Read the whole result first.')
  await expect(page.locator('#page .dr-wake')).toContainText('This draft doesn’t say what it needs.')
  if (process.env.PICS) await page.screenshot({ path: `${process.env.PICS}/draft-silent.png` })
  // the file is still to be had, and is laid in the lab only once
  for (let i = 0; i < 2; i++) { const saved = page.waitForEvent('download'); await page.getByRole('button', { name: 'Save it as a file' }).click(); expect((await saved).suggestedFilename()).toBe('Juno.genome') }
  expect((await page.evaluate(() => fetch('/api/genomes').then((r) => r.json()))).genomes.length).toBe(1)
  expect(wrong).toEqual([])
})

test('the card of a draft fits on a phone', async ({ page }) => {
  const room = work.says(3, 'One more.', [{ name: 'Juno.genome', text: JUNO }])
  await enter(page, `#/talk/${room}`, 390, 844)
  const card = page.locator('#page .dfc')
  await expect(card).toBeVisible()
  await expect.poll(() => card.evaluate((e) => [e.scrollWidth <= e.clientWidth, ...[...e.querySelectorAll('.btn')].map((b) => b.getBoundingClientRect().height >= 43.9)].every(Boolean))).toBe(true)
  if (process.env.PICS) await page.screenshot({ path: `${process.env.PICS}/draft-phone.png` })
})

test('a team that an agent proposes is one card: who lives here, who is on evoflock.com, and who is a draft', async ({ page }) => {
  const team = JSON.stringify({ format: 'evoflock-team', v: 1, members: [{ name: 'Alba', does: 'Leads it and checks every part', from: 'here' }, { name: 'Vesper', does: 'Reads the script aloud', from: 'site', ref: '@ada/vesper' }, { name: 'Juno', does: 'Checks the result', from: 'draft', file: 'Juno.genome' }, { name: 'Ghost', does: 'Nothing', from: 'here' }, { name: '', does: 'x', from: 'here' }] })
  const room = work.says(2, 'For the video I would take these.', [{ name: 'team.team', text: team }, { name: 'Juno.genome', text: JUNO }, { name: 'odd.team', text: '{}' }])
  const wrong = await enter(page, `#/talk/${room}`)
  const card = page.locator('#page .tmc')
  await expect(card).toHaveCount(1)
  await expect(card.getByRole('listitem')).toHaveText([/Alba\s*Lives here\s*Leads it and checks every part/, /Vesper\s*On evoflock\.com\s*Reads the script aloud/, /Juno\s*Draft, not awake yet\s*Checks the result\s*Wake Juno/, /Ghost\s*Not here/])
  await expect(card).toContainText('4 agents, 2 not here yet')
  if (process.env.PICS) await card.screenshot({ path: `${process.env.PICS}/team-card.png` })
  await expect(card.getByRole('link', { name: 'Look at it' })).toHaveAttribute('href', '#/agent/%40ada/vesper')
  await expect(page.locator('#page .dfc').filter({ hasText: 'Open Juno' }).last()).toBeVisible()
  await expect(page.locator('#page .mcd').filter({ hasText: 'odd.team' })).toBeVisible()
  await card.getByRole('button', { name: 'Wake Juno' }).click()
  await expect(page).toHaveURL(/#\/mix\/[^/]+\/genome/)
  expect(wrong).toEqual([])
})

test('what it is for stands under every name, and is changed on the page of a draft and in the settings of an agent', async ({ page }) => {
  const room = work.says(2, 'Once more.', [{ name: 'Juno.genome', text: JUNO }]), wrong = await enter(page, `#/talk/${room}`), menu = page.getByRole('navigation', { name: 'Main' }), here = page.locator('#page')
  await expect(here.locator('.dfc').last()).toBeVisible()
  // the menu asks for drafts now and then
  await page.goto(`${house.base}/#/agents`)
  await page.reload()
  await expect(menu.getByRole('link', { name: /^Moss\W/ })).toBeVisible()
  await menu.getByRole('link', { name: /^Juno\s*, a draft\.\s*$/ }).click()
  await here.getByRole('combobox', { name: 'What Juno is for: Other' }).click()
  await page.getByRole('option', { name: 'Reading and research' }).click()
  await expect(menu.getByRole('link', { name: /^Juno\s*, a draft\.\s*Research$/ })).toBeVisible()
  await expect(here.getByRole('combobox', { name: 'What Juno is for: Reading and research' })).toBeVisible()
  await page.goto(`${house.base}/#/c/2`)
  await here.getByRole('link', { name: 'Say what it is for' }).click()
  await here.getByRole('combobox', { name: 'What Moss is for: Other' }).click()
  await page.getByRole('option', { name: 'Home and family' }).click()
  await expect(menu.getByRole('link', { name: /^Moss\W.*Home$/ })).toBeVisible()
  await page.goto(`${house.base}/#/agents`)
  await expect(here.locator('.axg .ppz', { hasText: 'Home' })).toHaveCount(1)
  // on a phone nothing is wider than the window
  await page.setViewportSize({ width: 390, height: 844 })
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  expect(wrong).toEqual([])
})

test('in the side menu the mark goes to the draft that is open, and the chip of its kind fits beside a long name', async ({ page }) => {
  const h = await demo()
  try {
    const at = join(h.homeOf(1), 'drafts')
    mkdirSync(at, { recursive: true })
    const l: [string, string, string][] = [['Video creator (3D characters)', 'video', 'You are the Video creator for 3D characters.'], ['Video creator (3D explainers)', 'video', 'You explain things.'], ['Vesper', 'music', 'A voiceover specialist.'], ['Script writer', 'writing', 'You write scripts.'], ['Manager', 'team', 'You plan.'], ['Pilot', 'customers', 'You help people.'], ['Kadrun', 'music', 'A maker of techno.'], ['Assay', 'other', 'You test the work of others.']]
    l.forEach(([name, category, self], i) => { const f = join(at, `${name}.genome`), t = new Date(Date.now() - i * 60_000); writeFileSync(f, JSON.stringify({ ...JSON.parse(JUNO), name, category, genes: { self }, needs: { programs: ['ffmpeg'] } })); utimesSync(f, t, t) })
    await page.setViewportSize({ width: 1440, height: 1100 })
    await page.goto(`${h.base}/#/agents/drafts`)
    await page.getByLabel('Password').fill(DEMO_PASSWORD)
    await page.keyboard.press('Enter')
    const menu = page.locator('#menu'), marked = menu.locator('a[aria-current]'), rows = page.locator('#page .dr-row')
    await expect(rows).toHaveCount(8)
    // the one that is for nothing in particular has no chip
    await expect(rows.locator('.pzc')).toHaveCount(7)
    await expect(marked).toHaveText(/^Drafts/)
    for (const width of [1440, 1200, 390]) {
      await page.setViewportSize({ width, height: 1100 })
      // no name is cut, no chip is cut, and nothing lies over what stands beside it
      await expect.poll(() => rows.evaluateAll((l) => l.flatMap((r) => { const b = r.querySelector('.dr-w > b')!, c = r.querySelector('.pzc'), w = r.querySelector('.dr-w')!.getBoundingClientRect(), n = r.querySelector('.k-chip')!.getBoundingClientRect(), q = c?.getBoundingClientRect(); return b.scrollWidth > b.clientWidth + 1 || c && q && (c.scrollWidth > c.clientWidth + 1 || q.right > w.right + 1 || (q.right > n.left && q.bottom > n.top && q.top < n.bottom)) ? [b.textContent] : [] })), { message: String(width) }).toEqual([])
      if (process.env.PICS) await page.waitForTimeout(900).then(() => page.screenshot({ path: `${process.env.PICS}/chips-${width}.png` }))
    }
    await page.setViewportSize({ width: 1440, height: 1100 })
    for (const name of ['Vesper', 'Script writer']) {
      await menu.getByRole('link', { name }).click()
      await expect(marked).toHaveCount(1)
      await expect(marked).toContainText(name)
      const box = (await marked.boundingBox())!
      await expect.poll(async () => Math.abs((await menu.locator('.lq > span').first().boundingBox())!.y - box.y)).toBeLessThan(2)
    }
    if (process.env.PICS) await page.waitForTimeout(900).then(() => page.screenshot({ path: `${process.env.PICS}/chips-draft.png` }))
    // one that is not among the few in the menu comes in while it is open
    await page.goto(`${h.base}/#/agents/drafts`)
    await rows.filter({ hasText: 'Assay' }).locator('.dr-n').click()
    await expect(marked).toContainText('Assay')
    await page.evaluate(() => { document.documentElement.dataset.theme = 'light' })
    if (process.env.PICS) await page.screenshot({ path: `${process.env.PICS}/chips-light.png` })
  } finally { await h.close() }
})

test('a draft that asks for the internet says why, and gets it only from the person', async ({ page }) => {
  const h = await demo()
  try {
    const at = join(h.homeOf(1), 'drafts'), put = (name: string, needs: object) => writeFileSync(join(at, `${name}.genome`), JSON.stringify({ ...JSON.parse(JUNO), name, needs }))
    mkdirSync(at, { recursive: true })
    put('Sorrel', { may: ['internet'], internet: 'Finds free pictures for the film.' }); put('Quill', { may: ['internet'] })
    await page.setViewportSize({ width: 1440, height: 1000 })
    await page.goto(`${h.base}/#/agents/drafts`)
    await page.getByLabel('Password').fill(DEMO_PASSWORD)
    await page.keyboard.press('Enter')
    const sent: any[] = [], net = page.getByRole('switch', { name: 'Internet' }), box = (n: string) => page.getByRole('dialog', { name: `${n} asks for the internet` })
    page.on('request', (r) => { if (r.method() === 'POST' && r.url().endsWith('/api/creatures')) sent.push(r.postDataJSON()) })
    await page.locator('#page .dr-row').filter({ hasText: 'Sorrel' }).locator('.dr-n').click()
    await expect(net).not.toBeChecked()
    await expect(page.locator('#page .dr-wake')).toContainText('It asks for that: “Finds free pictures for the film”. Off until you allow it')
    await page.getByRole('button', { name: 'Wake Sorrel' }).click()
    await expect(box('Sorrel')).toContainText('“Finds free pictures for the film.”')
    if (process.env.PICS) await page.waitForTimeout(900).then(() => page.screenshot({ path: `${process.env.PICS}/net-ask.png` }))
    await box('Sorrel').getByRole('button', { name: 'Not now' }).click()
    await expect(box('Sorrel')).toHaveCount(0)
    expect(sent).toEqual([])
    await page.getByRole('button', { name: 'Wake Sorrel' }).click()
    await box('Sorrel').getByRole('button', { name: 'Allow it and wake' }).click()
    await expect.poll(() => sent.map((s) => [s.name, s.may])).toEqual([['Sorrel', ['internet']]])
    await expect(page).toHaveURL(/#\/c\/\d+$/)
    await page.goto(`${h.base}/#/agents/drafts`)
    await page.locator('#page .dr-row').filter({ hasText: 'Quill' }).locator('.dr-n').click()
    await page.getByRole('button', { name: 'Wake Quill' }).click()
    await expect(box('Quill')).toContainText('It doesn’t say why.')
    await box('Quill').getByRole('button', { name: 'Wake it without' }).click()
    await expect.poll(() => sent.map((s) => [s.name, s.may])).toEqual([['Sorrel', ['internet']], ['Quill', []]])
  } finally { await h.close() }
})

test('a draft that was woken under another name is here: it is no draft that waits, and its team says how it is called now', async ({ page }) => {
  const team = JSON.stringify({ format: 'evoflock-team', v: 1, members: [{ name: 'Alba', does: 'Leads it', from: 'here' }, { name: 'Juno', does: 'Checks the result', from: 'draft', file: 'Juno.genome' }] })
  const room = work.says(2, 'These two.', [{ name: 'team.team', text: team }, { name: 'Juno.genome', text: JUNO }]), wrong = await enter(page, '#/agents/drafts')
  await expect(page.locator('.sddr', { hasText: 'Juno' })).toHaveCount(1)
  await page.evaluate(async (g) => {
    const send = (path: string, b: unknown) => fetch(`/api${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) }).then((r) => r.json())
    const { genome } = await send('/genomes', g)
    await send('/creatures', { runtime: 'container', mode: 'with', lifespanDays: null, name: 'Rex', from: { genome: genome.id } })
  }, JSON.parse(JUNO))
  await page.reload()
  await expect(page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: /^Rex/ })).toBeVisible({ timeout: 15_000 })
  await expect(page.locator('.dr-row', { hasText: 'Juno' })).toContainText('One lives here')
  await expect(page.locator('.sddr', { hasText: 'Juno' })).toHaveCount(0)
  await page.goto(`${house.base}/#/talk/${room}`)
  await expect(page.locator('#page .tmc').last().getByRole('listitem').last()).toContainText('Lives here, now called Rex')
  await expect(page.locator('#page .tmc').last()).toContainText('2 agents')
  expect(wrong).toEqual([])
})

test('a list of drafts that fails once is said as that, and stands there after another try; only a house without the address is an older one', async ({ page }) => {
  work.says(2, 'Here is somebody who checks results.', [{ name: 'Vesper.genome', text: JUNO.replaceAll('Juno', 'Vesper') }])
  let status = 500
  const answer = () => page.route('**/api/drafts', (r) => r.fulfill({ status, json: { ok: false, error: 'it failed; the log has the details' } }))
  const at = page.locator('#page > .body:not([inert])'), menu = page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: /^Drafts\s*[1-9]/ })
  const leave = async () => { await page.evaluate(() => { location.hash = '#/front' }); await expect(page.getByRole('heading', { name: 'Agents', level: 1 })).toHaveCount(0) }
  const back = (code: number) => { const said = page.waitForResponse((r) => r.url().endsWith('/api/drafts') && r.status() === code); return page.evaluate(() => { location.hash = '#/agents/drafts' }).then(() => said) }
  await answer(); await enter(page, '#/agents/drafts')
  await expect(at.getByRole('alert')).toContainText('It failed; the log has the details')
  await expect(at).not.toContainText('older than this app')
  await page.unroute('**/api/drafts'); await at.getByRole('button', { name: 'Try again' }).click()
  await expect(at.getByRole('link', { name: /Vesper/ }).first()).toBeVisible(); await expect(menu).toBeVisible()
  // a later failure takes nothing away that is known
  await leave(); await answer(); await back(500); await page.waitForTimeout(300)
  await expect(at.getByRole('link', { name: /Vesper/ }).first()).toBeVisible(); await expect(menu).toBeVisible()
  await leave(); status = 404; await back(404)
  await expect(at).toContainText('It is older than this app')
})
