import { expect, test, type Locator, type Page } from '@playwright/test'
import { demo, DEMO_PASSWORD, type Demo } from './fixtures/demo.ts'
import { workIn } from './fixtures/work.ts'

let house: Demo, work: ReturnType<typeof workIn>
test.beforeAll(async () => { house = await demo(); work = workIn(house) })
test.afterAll(async () => { await house.close() })

/** Signs in and opens an address. What the browser complains about later is in the list it returns. */
async function enter(page: Page, hash: string, o: { theme?: string; width?: number; height?: number } = {}): Promise<string[]> {
  const wrong: string[] = []
  await page.setViewportSize({ width: o.width ?? 1440, height: o.height ?? 900 })
  await page.addInitScript((theme) => { if (theme) localStorage.setItem('theme', theme) }, o.theme)
  await page.goto(`${house.base}/${hash}`)
  await page.getByLabel('Password').waitFor()
  page.on('pageerror', (e) => wrong.push(String(e)))
  page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) wrong.push(m.text()) })
  await page.getByLabel('Password').fill(DEMO_PASSWORD)
  await page.keyboard.press('Enter')
  await page.locator('#page h1').waitFor()
  return wrong
}
/** Picks from one of our own lists. */
async function choose(at: Page | Locator, name: string, option: string): Promise<void> {
  const box = at.getByRole('combobox', { name: new RegExp(`^${name}`) })
  await box.click()
  await box.page().getByRole('option', { name: option, exact: true }).click()
}
/** What does not fit, is too small to press or too small to read. */
const cramped = (page: Page, phone: boolean) => page.evaluate((touch) => {
  const b = document.querySelector('#page > .body')!, out: string[] = []
  if ([document.documentElement, b].some((e) => e.scrollWidth > e.clientWidth)) out.push('scrolls sideways')
  for (const e of b.querySelectorAll<HTMLElement>('*')) {
    if (!e.offsetParent || e.closest('.vh, svg')) continue
    if ([...e.childNodes].some((c) => c.nodeType === 3 && c.textContent!.trim()) && parseFloat(getComputedStyle(e).fontSize) < 14) out.push(`small text: ${e.textContent}`)
    if (!touch || !e.matches('button, a, input, select, textarea')) continue
    const r = (e.closest('.cs, label') ?? e).getBoundingClientRect()
    if (r.width < 44 || r.height < 44) out.push(`small to press: ${e.textContent || e.id}, ${Math.round(r.width)} by ${Math.round(r.height)}`)
  }
  return out
}, phone)
/** Words that are hard to read on what is behind them. */
const pale = (page: Page) => page.evaluate(() => {
  const c = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!
  const rgb = (s: string) => { c.clearRect(0, 0, 1, 1); c.fillStyle = s; c.fillRect(0, 0, 1, 1); return [...c.getImageData(0, 0, 1, 1).data] }
  const lum = (v: number[]) => { const [r, g, b] = v.map((x) => { const y = x / 255; return y <= 0.03928 ? y / 12.92 : ((y + 0.055) / 1.055) ** 2.4 }); return 0.2126 * r! + 0.7152 * g! + 0.0722 * b! }
  const out: string[] = []
  for (const e of document.querySelectorAll<HTMLElement>('#page > .body *')) {
    if (!e.offsetParent || e.closest('.vh, [disabled], .bok, .old, svg') || ![...e.childNodes].some((n) => n.nodeType === 3 && n.textContent!.trim())) continue
    let at: HTMLElement | null = e, back = [0, 0, 0, 0]
    while (at && back[3]! < 255) { back = rgb(getComputedStyle(at).backgroundColor); at = at.parentElement }
    const [a, b] = [lum(rgb(getComputedStyle(e).color).slice(0, 3)), lum(back.slice(0, 3))], x = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)
    if (x < 4.5) out.push(`${e.textContent!.trim().slice(0, 40)}: ${x.toFixed(2)}`)
  }
  return out
})
/** Keeps a picture where SHOTS says, to look at. */
const shot = async (page: Page, name: string) => { if (process.env.SHOTS) { await page.waitForTimeout(1500); await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` }) } }
const STEPS = [{ title: 'List the birds', who: 'Moss', after: [], minutes: 20 }, { title: 'Record their songs', who: 'Pip', after: [1], minutes: 40 }, { title: 'Draw each bird', who: 'Alba', after: [1], minutes: 60 }, { title: 'Put it together', who: 'Alba', after: [2, 3], minutes: 30 }]
const planned = (name: string) => { const { id } = work.projects.create({ name, about: 'Birds, for the balcony', team: [1, 2, 3], lead: 1, most: 10 }); work.step(1, 'plan', { project: id, gives: 'A guide of 12 pages', steps: STEPS }); return id }
const yes = (id: number) => { const w = work.projects.waiting().find((x) => x.kind === 'result' && x.project === id)!; work.projects.answer(w.id, true, undefined) }

test('a job for a team waits for its plan, and the plan for a yes', async ({ page }) => {
  const wrong = await enter(page, '#/jobs/new/team')
  await page.getByLabel('What should be done?').fill('A small book about the birds on my balcony')
  await expect(page.getByRole('heading', { name: 'Who works on it' })).toBeVisible()
  await choose(page, 'In charge', 'Moss')
  await page.getByLabel('Add a file').setInputFiles({ name: 'balcony.txt', mimeType: 'text/plain', buffer: Buffer.from('North side') })
  await expect(page.getByRole('button', { name: 'Leave out balcony.txt' })).toBeVisible()
  await page.getByRole('button', { name: 'Make the plan' }).click()
  await expect(page).toHaveURL(/#\/projects\/\d+$/)
  await expect(page.getByRole('heading', { name: 'Moss makes the plan' })).toBeVisible()
  await expect(page.getByText('Nothing else starts before you have seen it. You can leave this page')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Start the team' })).toHaveCount(0)
  const id = Number(page.url().split('/').pop())
  await expect(page.getByRole('button', { name: 'Open balcony.txt' })).toBeVisible()
  await expect(page.getByLabel('Add a file')).toHaveCount(1)
  await page.getByLabel('Add a file').setInputFiles([{ name: 'one.txt', mimeType: 'text/plain', buffer: Buffer.from('1') }, { name: 'two.txt', mimeType: 'text/plain', buffer: Buffer.from('2') }])
  await expect(page.getByRole('button', { name: 'Open two.txt' })).toBeVisible()
  await page.getByRole('button', { name: 'Leave out balcony.txt' }).click()
  await expect(page.getByRole('button', { name: 'Open balcony.txt' })).toHaveCount(0)
  expect(work.projects.get(id).files.map((f) => f.name)).toEqual(['one.txt', 'two.txt'])
  work.step(2, 'plan', { project: id, gives: 'A book of 12 pages', steps: [{ title: 'Write it', who: 'Moss', after: [], minutes: 30 }] })
  await expect(page.getByRole('heading', { name: 'Moss would do it like this' })).toBeVisible({ timeout: 12_000 })
  await page.getByRole('button', { name: 'Ask for another plan' }).click()
  await page.getByLabel('What should be different?').fill('With pictures')
  await page.getByRole('button', { name: 'Ask again' }).click()
  await expect(page.getByRole('heading', { name: 'Moss makes the plan' })).toBeVisible()
  expect(wrong).toEqual([])
})

test('the plan as you changed it is the one that starts', async ({ page }) => {
  const id = planned('A bird guide')
  const wrong = await enter(page, `#/projects/${id}/plan`)
  await expect(page.getByRole('group', { name: 'Alba' }).getByRole('button')).toHaveCount(2)
  await page.getByRole('button', { name: /^Draw each bird/ }).click()
  await choose(page.getByRole('region', { name: 'The step you chose' }), 'Who does it', 'You')
  await expect(page.getByRole('group', { name: 'You' }).getByRole('button', { name: /Draw each bird/ })).toBeVisible()
  await page.getByRole('button', { name: /^Record their songs/ }).click()
  await page.getByRole('button', { name: 'Leave it out' }).click()
  await expect(page.getByRole('button', { name: /^Record their songs/ })).toHaveCount(0)
  await page.getByRole('button', { name: 'Add a step' }).click()
  await page.getByLabel('What is done in the new step').fill('Read it aloud')
  await page.getByRole('button', { name: 'Add it' }).click()
  await expect(page.getByRole('button', { name: /^Read it aloud/ })).toBeVisible()
  await page.getByRole('button', { name: 'Start the team' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Start the team' }).click()
  await expect(page.getByRole('button', { name: 'Pause' })).toBeVisible()
  const p = work.projects.get(id)
  expect(p.state).toBe('running')
  expect(p.steps.filter((s) => s.state !== 'dropped').map((s) => [s.title, s.who?.id ?? null])).toEqual([['List the birds', 2], ['Draw each bird', null], ['Put it together', 1], ['Read it aloud', 1]])
  expect(wrong).toEqual([])
})

test('while it runs: a question, a result sent back, and a step of your own', async ({ page }) => {
  const id = planned('A guide to owls'); work.projects.start(id)
  work.step(2, 'hand_in', { project: id, step: 1, text: 'Twelve birds come by.' })
  const wrong = await enter(page, `#/projects/${id}/plan`)
  await expect(page.getByText('Moss shows you “List the birds”')).toBeVisible()
  await page.getByRole('button', { name: 'Change something' }).click()
  await page.getByLabel('What should be different?').fill('Only owls')
  await page.getByRole('button', { name: 'Send it back' }).click()
  await expect(page.getByText('Moss shows you')).toHaveCount(0)
  work.step(2, 'hand_in', { project: id, step: 1, text: 'Three owls.' }); yes(id)
  work.step(1, 'take', { project: id, step: 3 }); work.step(1, 'ask', { project: id, step: 3, text: 'Pencil or colour?', options: ['Pencil', 'Colour'] })
  work.step(3, 'take', { project: id, step: 2 }); work.step(3, 'progress', { project: id, step: 2, done: 1, of: 3, text: 'songs recorded' })
  await expect(page.getByText('Alba asks: Pencil or colour?')).toBeVisible({ timeout: 12_000 })
  await expect(page.getByRole('button', { name: /^Record their songs/ })).toContainText('1 of 3')
  await page.getByRole('button', { name: 'Pencil', exact: true }).click()
  await expect(page.getByText('Alba asks: Pencil or colour?')).toHaveCount(0)
  expect(work.projects.get(id).steps[2]!.state).toBe('ready')
  await page.getByRole('button', { name: /^Record their songs/ }).click()
  await choose(page.getByRole('region', { name: 'The step you chose' }), 'Who does it', 'You')
  await expect(page.getByText('Your turn: Record their songs')).toBeVisible()
  await page.getByRole('button', { name: 'It is done' }).click()
  await expect(page.getByText('Your turn: Record their songs')).toHaveCount(0)
  await page.getByRole('button', { name: /^Look inside, |^Look inside$/ }).first().click()
  await expect(page.getByRole('dialog')).toContainText('Three owls.')
  await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click()
  await page.getByRole('button', { name: 'What happened' }).click()
  await expect(page.getByText('Alba asked you: Draw each bird')).toBeVisible()
  await page.getByRole('button', { name: 'Pause' }).click()
  await page.getByRole('button', { name: 'Go on' }).click()
  await page.getByRole('button', { name: 'End it' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'End it' }).click()
  await expect(page.getByText(/^You ended it/).first()).toBeVisible()
  expect(wrong).toEqual([])
})

test('what is done shows what came of it, and an address of nothing says so', async ({ page }) => {
  const p = work.projects.create({ name: 'A party', about: 'A party for 20', team: [1, 2], lead: null, steps: [{ title: 'Write the invitation', who: 1, after: [] }], start: true })
  work.step(1, 'hand_in', { project: p.id, step: 1, text: 'Dear all, come on Friday.' }); yes(p.id)
  await enter(page, '#/projects')
  await expect(page.getByRole('heading', { name: 'Projects', level: 1 })).toBeVisible()
  await page.locator('#page').getByRole('link', { name: /A party/ }).click()
  await expect(page.getByText('Dear all, come on Friday.')).toBeVisible()
  await expect(page.locator('.ppr .k-who')).toContainText(/Alba.*made it/)
  await page.evaluate(() => { location.hash = '#/projects/99999' })
  await expect(page.getByRole('heading', { name: 'There is no such project' })).toBeVisible()
})

test('a step that somebody comes for says who comes, who checks it, and how often it went back', async ({ page }) => {
  const p = work.projects.create({ name: 'A short film', about: 'Swifts', team: [1, 2], lead: 1, steps: [{ title: 'Read the script aloud', who: 1, after: [] }], start: true })
  // nobody comes for a task in this house: as the app would answer if one did
  let gets = ['brief.md']
  await page.route(`**/team-projects/${p.id}`, async (r) => { if (r.request().method() !== 'GET') return r.fallback(); const j = await (await r.fetch()).json(); const s = (j.project ?? j).steps[0]; const q = j.project ?? j; s.calls = { id: 9, name: 'Wren' }; s.tries = 2; q.files = [{ id: 'a', name: 'brief.md', type: 'text/markdown', size: 1 }, { id: 'b', name: 'my-voice.wav', type: 'audio/wav', size: 1 }]; s.takes = gets.map((n) => q.files.find((f: { name: string }) => f.name === n)); await r.fulfill({ json: j }) })
  const wrong = await enter(page, `#/projects/${p.id}/plan`)
  await page.getByRole('button', { name: /Read the script aloud/ }).first().click()
  await expect(page.getByText('Wren comes for this step')).toBeVisible()
  await expect(page.getByText('Alba checks what it makes, and sent it back once.')).toBeVisible()
  await expect(page.getByText('Of your files it gets brief.md.')).toBeVisible()
  gets = []
  await page.reload()
  await page.getByRole('button', { name: /Read the script aloud/ }).first().click()
  await expect(page.getByText('It gets none of your files.')).toBeVisible()
  expect(wrong).toEqual([])
})

test('a plan says before the start what its agents have to have, and leads to connecting what is missing', async ({ page }) => {
  const p = work.projects.create({ name: 'A voice film', about: 'Swifts', team: [1, 2], lead: null, steps: [{ title: 'Read the script aloud', who: 2, after: [] }] })
  // nobody here was woken from a file that names such things: as the app would answer if one was
  await page.route(`**/team-projects/${p.id}`, async (r) => { if (r.request().method() !== 'GET') return r.fallback(); const j = await (await r.fetch()).json(); expect(j.project.needs).toEqual([]); j.project.needs = [{ who: { id: 2, name: 'Moss' }, lack: { connections: [{ kind: 'elevenlabs', name: 'ElevenLabs', has: false }, { kind: 'replicate', name: 'Replicate', has: true }], programs: ['ffmpeg'], references: ['a recording of the voice'] } }]; await r.fulfill({ json: j }) })
  const wrong = await enter(page, `#/projects/${p.id}/plan`)
  const box = page.locator('.jnd')
  await expect(box.getByRole('listitem')).toHaveText([/Moss needs ElevenLabs, and may not use this extension yet\./, /Moss uses the program ffmpeg on its computer\./, /Moss wants from you: a recording of the voice\./])
  await expect(box.getByRole('link', { name: 'Connect ElevenLabs' })).toHaveAttribute('href', '#/connections/new/elevenlabs')
  expect(await cramped(page, false)).toEqual([])
  expect(wrong).toEqual([])
})

test('a result that waits for your yes stands on its card with what was handed in, and "Change something" sends your words back', async ({ page }) => {
  const p = work.projects.create({ name: 'A tide film', about: 'Ninety seconds', team: [1, 2], lead: 1, steps: [{ title: 'Cut the film', who: 2, after: [] }], start: true })
  work.step(2, 'take', { project: p.id, step: 1 })
  work.step(2, 'hand_in', { project: p.id, step: 1, text: 'Ninety seconds, with the music under the voice.', files: [work.file(2, 'cut-notes.md', '# Three cuts\n\n**All** at the tide.')] })
  const wrong = await enter(page, '#/needs')
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: /^A tide film.*1 waiting/ }).click()
  // a project opens on its Overview; what waits stands in its talk as before
  await page.getByRole('navigation', { name: 'What you see of A tide film' }).getByRole('link', { name: 'Talk' }).click()
  await page.locator('#page .tnc').getByRole('button', { name: /Cut the film/ }).click()
  const card = page.getByRole('article').filter({ hasText: 'Cut the film' })
  await expect(card.locator('.ncr')).toContainText('Ninety seconds, with the music under the voice.')
  await expect(card.locator('.ncr')).toContainText('cut-notes.md')
  // it is there once, and opens here, formatted
  await expect(card.getByText('Ninety seconds, with the music under the voice.')).toHaveCount(1)
  await card.getByRole('button', { name: 'Open cut-notes.md' }).click()
  // beside the talk, so that both can be seen
  const notes = page.locator('.tsa')
  await expect(notes.getByRole('heading', { name: 'Three cuts' })).toBeVisible()
  await expect(notes.locator('strong')).toHaveText('All')
  await expect(notes).toContainText('cut-notes.md')
  await notes.getByRole('button', { name: /^Close/ }).click()
  expect(page.context().pages()).toHaveLength(1)
  await expect(card.getByRole('button', { name: 'Take it' })).toBeVisible()
  // without words it asks what should change
  await card.getByRole('button', { name: 'Change something' }).click()
  await card.getByRole('textbox').fill('The voice is too fast in the middle.')
  await card.getByRole('button', { name: 'Change something' }).click()
  await expect(page.getByRole('article').filter({ hasText: 'Cut the film' })).toHaveCount(0)
  expect(work.projects.get(p.id).steps[0]).toMatchObject({ state: 'ready', said: 'The voice is too fast in the middle.' })
  expect(wrong).toEqual([])
})

test('a file of a project opens inside the app, also where the house is older and the card asks for the result by itself', async ({ page }) => {
  const p = work.projects.create({ name: 'A quiet film', about: 'Sixty seconds', team: [1, 2], lead: 1, files: [work.file(null, 'wishes.md', '## My wishes'), work.file(null, 'cut.zip', 'PK')], steps: [{ title: 'Cut it short', who: 2, after: [] }], start: true })
  work.step(2, 'take', { project: p.id, step: 1 })
  work.step(2, 'hand_in', { project: p.id, step: 1, text: 'Sixty seconds.', files: [work.file(2, 'report.md', '# What was cut')] })
  await page.route('**/api/needs', async (r) => { const j = await (await r.fetch()).json(); for (const c of j.creatures) for (const x of c.reasons) for (const w of x.waits ?? []) delete w.result; await r.fulfill({ json: j }) })
  const wrong = await enter(page, '#/needs')
  const reads = async (name: string, title: string) => {
    await page.locator('.body:not([inert])').getByRole('button', { name: `Open ${name}` }).first().click()
    // in Talk it stands beside the words, elsewhere over the page
    const box = page.locator('.tsa').or(page.getByRole('dialog', { name }))
    await expect(box.getByRole('heading', { name: title })).toBeVisible()
    await box.getByRole('button', { name: /^Close/ }).click()
    await expect(box).toHaveCount(0)
  }
  await page.locator('#page').getByRole('link', { name: 'Look at it: A quiet film' }).click()
  await reads('report.md', 'What was cut')
  await page.goto(page.url().replace(/#.*/, `#/projects/${p.id}/plan`))
  await reads('report.md', 'What was cut')
  await reads('wishes.md', 'My wishes')
  // what can't be shown here is saved
  await expect(page.getByRole('link', { name: 'Save cut.zip' })).toHaveAttribute('download', 'cut.zip')
  expect(page.context().pages()).toHaveLength(1)
  expect(wrong).toEqual([])
})

for (const theme of ['dark', 'light']) test(`everything fits and can be read at each width, ${theme}`, async ({ page }) => {
  const wait = work.projects.create({ name: 'It waits for a plan', about: 'Something', team: [1, 2, 3], lead: 2, files: [work.file(null, 'a-rather-long-name-of-a-picture-of-the-balcony.png')] }).id, plan = planned('A rather long name for a book about birds of the balcony'), run = planned('It runs'); work.projects.start(run)
  work.step(2, 'hand_in', { project: run, step: 1, text: 'Twelve birds come by.' }); yes(run)
  work.step(1, 'take', { project: run, step: 3 }); work.step(1, 'ask', { project: run, step: 3, text: 'Pencil or colour?', options: ['Pencil', 'Colour'] })
  await enter(page, `#/projects/${run}/plan`, { theme })
  for (const [width, height] of [[1440, 900], [1000, 760], [959, 640], [390, 844], [320, 640]] as const) {
    await page.setViewportSize({ width, height })
    for (const hash of [`#/projects/${wait}/plan`, `#/projects/${plan}/plan`, `#/projects/${run}/plan`]) {
      await page.evaluate((h) => { location.hash = h }, hash)
      await expect(page.locator('.jbp')).toBeVisible()
      await page.waitForTimeout(350)
      expect(await cramped(page, width < 960), `${hash} at ${width}`).toEqual([])
      expect(await pale(page), `${hash} at ${width}`).toEqual([])
    }
  }
})

const GARDEN = { name: 'Website for the garden club', about: 'A website for our garden club', gives: 'A website with five pages, online', steps: [{ title: 'Collect what the club needs', done: true }, { title: 'Draw the pages', minutes: 40 }, { title: 'Put it online', minutes: 10 }] }
test('a team on a plan is held by the plan’s week, and one with a model without a price by the hours awake', async ({ page }) => {
  let pays: (string | null)[] = ['plan', 'plan', 'plan']
  await page.route('**/api/creatures', async (r) => { const got = await r.fetch(), b = await got.json(); await r.fulfill({ response: got, json: { ...b, creatures: b.creatures.map((c: any, i: number) => ({ ...c, pays: pays[i] ?? 'plan' })) } }) })
  const id = planned('Birds on the plan')
  await enter(page, `#/projects/${id}/plan`)
  const use = page.locator('.jgo').getByRole('combobox')
  await expect(use).toHaveCount(1)
  await expect(use).toHaveText(/10% of your subscription’s week/)
  await choose(page.locator('.jgo'), 'May use', '20% of your subscription’s week')
  await expect(use).toHaveText(/20%/)
  expect([work.projects.get(id).most, work.projects.get(id).mostWeek]).toEqual([10, 0.2])
  await page.getByRole('button', { name: 'Start the team' }).click()
  await expect(page.getByRole('dialog')).toContainText('It costs nothing more than your subscription. When it has used 20% of the subscription’s week, everybody waits for you.')
  await page.getByRole('dialog').getByRole('button', { name: 'Not yet' }).click()
  pays = ['money', 'plan', 'time']
  await page.reload()
  await expect(use).toHaveCount(3)
  await expect(page.locator('.jgo')).toContainText('10 hours awake')
  expect(await cramped(page, false)).toEqual([])
})

test('what an agent does alone is a list of steps, a card in Work, and a card in the talk that follows it', async ({ page }) => {
  // with more than six going on, the rest are lines
  for (const p of work.projects.list()) if (!['done', 'ended'].includes(p.state)) work.projects.end(p.id)
  const { id, room, project } = work.alone(2, GARDEN)
  work.step(2, 'progress', { project, step: 2, done: 3, of: 5, text: 'The pages for photos' })
  const wrong = await enter(page, `#/projects/${id}/plan`)
  await expect(page.locator('.pjc .ss')).toContainText('Moss does it. 1 of 3 steps are done.')
  const steps = page.locator('.sls > li')
  await expect(steps).toHaveCount(3)
  await expect(steps.nth(1)).toHaveClass(/on/)
  await expect(steps.nth(1)).toContainText('3 of 5')
  await expect(page.locator('.jrm').getByText('Who does what')).toHaveCount(0)
  if (process.env.PICS) await page.screenshot({ path: `${process.env.PICS}/project.png` })
  await steps.nth(2).locator('.slb').click()
  await expect(steps.nth(2).getByRole('button', { name: 'Change it' })).toBeVisible()
  expect(await cramped(page, false)).toEqual([])
  expect(await pale(page)).toEqual([])
  await page.goto(`${house.base}/#/work`)
  const line = page.locator('li.pjc').filter({ hasText: GARDEN.name })
  await expect(line).toContainText('Draw the pages')
  await expect(line).toContainText('1 of 3 steps')
  await expect(line).toContainText('from your talk')
  await expect(line).toContainText('Moss alone')
  if (process.env.PICS) await page.screenshot({ path: `${process.env.PICS}/work.png` })

  await page.goto(`${house.base}/#/talk/${room}`)
  const card = page.locator('#page .wpc').filter({ hasText: GARDEN.name })
  await expect(card).toContainText('Going on')
  await expect(card).toContainText('Draw the pages')
  await expect(card).toContainText('3 of 5')
  await card.scrollIntoViewIfNeeded()
  if (process.env.PICS) await page.screenshot({ path: `${process.env.PICS}/talk.png` })
  // it follows the work by itself, without the page being opened again
  work.step(2, 'hand_in', { project, step: 2, text: 'Five pages are drawn' })
  await expect(card).toContainText('2 of 3 steps', { timeout: 12_000 })
  work.step(2, 'hand_in', { project, step: 3, text: 'It is online' })
  await expect(card).toContainText('Ready to look at', { timeout: 12_000 })
  yes(id)
  await expect(card).toContainText('3 of 3 steps', { timeout: 12_000 })
  await expect(card).toContainText('Done')
  if (process.env.PICS) await page.screenshot({ path: `${process.env.PICS}/talk-done.png` })
  await card.getByRole('link', { name: 'Look at it' }).click()
  await expect(page.locator('.ppr')).toContainText('It is online')
  expect(wrong).toEqual([])
})

test('the steps of one agent fit on a phone', async ({ page }) => {
  const { id } = work.alone(3, { ...GARDEN, name: 'A song for Mia' })
  await enter(page, `#/projects/${id}/plan`, { width: 390, height: 844 })
  await expect(page.locator('.sls > li')).toHaveCount(3)
  // the page is still a little smaller while it comes in
  await expect.poll(() => cramped(page, true)).toEqual([])
  expect(await pale(page)).toEqual([])
  if (process.env.PICS) await page.screenshot({ path: `${process.env.PICS}/phone.png` })
})

test('a step that waits for the lab says so, in the plan and on its card', async ({ page }) => {
  const p = work.projects.create({ name: 'Nine drafts', about: 'Train them', team: [1, 2], lead: 1, steps: [{ title: 'Train the first two', who: 2, after: [] }], start: true })
  const mine = (work.projects.seenBy({ creature: 2, life: 1 })!.projects as any[]).find((x) => x.name === 'Nine drafts').project
  work.step(2, 'take', { project: mine, step: 1 })
  work.step(2, 'wait', { project: mine, step: 1, drafts: ['Assay', 'Manager'] })
  const wrong = await enter(page, `#/projects/${p.id}/plan`)
  await expect(page.getByText('Waits for the Lab: Assay and Manager').first()).toBeVisible()
  await expect(page.getByText('Moss trains Assay and Manager in the Lab, and goes on by itself when the result is there.')).toBeVisible()
  if (process.env.PICS) await page.screenshot({ path: `${process.env.PICS}/step-lab.png` })
  expect(wrong).toEqual([])
})

test('a project without an end: asked for on the page Work, and its first list waits for a yes', async ({ page }) => {
  const wrong = await enter(page, '#/work/new/2')
  await choose(page, 'When', 'Goes on, without an end')
  await expect(page.getByText('Something to look after from now on')).toBeVisible()
  await page.getByLabel(/What should/).fill('Keep tide-clock healthy: tests stay green and the oldest issues get answered')
  await expect(page.getByText('Moss looks at it first and writes down what it would try')).toBeVisible()
  await choose(page, 'Works on it', 'On workdays')
  await choose(page, 'Reports to you', 'every Friday')
  expect(await cramped(page, false)).toEqual([])
  await shot(page, `form`)
  await page.getByRole('button', { name: 'Begin', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Moss looks how things are' })).toBeVisible()
  const id = Number(page.url().split('/').pop())
  expect(work.projects.get(id).endless!.rhythm.report).toBe('fri')
  work.step(2, 'plan', { ...numberOf(2, work.projects.get(id).name), steps: IDEAS })
  await expect(page.getByRole('heading', { name: 'Moss would try this first' })).toBeVisible({ timeout: 15_000 })
  await expect(page.getByText('Should cut two minutes from every test run')).toBeVisible()
  await shot(page, `first`)
  // an idea of the owner is tried before the rest
  await page.getByRole('button', { name: 'Add an idea' }).click()
  await page.getByLabel('What should be tried?').fill('Warn before the certificate ends')
  await page.getByLabel('What should get better by it?').fill('It ended by surprise in October')
  await page.getByRole('button', { name: 'Add it' }).click()
  await expect(page.locator('.nel > li').first()).toContainText('Warn before the certificate ends')
  await expect(page.locator('.nel > li').first()).toContainText('Your idea')
  await page.getByRole('button', { name: 'What to do with “Answer the three oldest issues”' }).click()
  await page.getByRole('menuitem', { name: 'Try this first' }).click()
  await expect(page.locator('.nel > li').first()).toContainText('Answer the three oldest issues')
  expect([await cramped(page, false), await pale(page)]).toEqual([[], []])
  await page.getByRole('button', { name: 'Begin', exact: true }).click()
  await expect(page.getByText('Moss looks after it, since')).toBeVisible()
  await expect(page.getByRole('heading', { name: 'To try next 4' })).toBeVisible()
  expect(wrong).toEqual([])
})
const IDEAS = [{ title: 'Split the slow map test in two', hope: 'Should cut two minutes from every test run' }, { title: 'Answer the three oldest issues', hope: 'People should hear back within a week' }, { title: 'Update the date library', hope: 'Should end the two warnings about time zones' }]
test('a step that was put aside says why, and goes on with a press', async ({ page }) => {
  const p = work.projects.create({ name: 'Posters', about: 'For the fair', team: [2], lead: 2, steps: [{ title: 'Print them', who: 2, after: [] }], start: true })
  const mine = numberOf(2, 'Posters'), step = () => work.projects.get(p.id).steps[0]!
  work.step(2, 'leave', { ...mine, step: 1, text: 'You said: not before the fair has a date.' })
  const wrong = await enter(page, `#/projects/${p.id}/plan`), box = page.locator('.jsp')
  await expect(box).toContainText('Moss put it aside: “You said: not before the fair has a date.”')
  await expect(page.getByText('Put aside for now').first()).toBeVisible()
  await shot(page, 'aside')
  await box.getByRole('button', { name: 'Go on with it' }).click()
  await expect(box).not.toContainText('put it aside')
  expect([step().state, step().aside]).toEqual(['ready', null])
  expect(wrong).toEqual([])
})

test('an idea that was put aside says so in the list, and is taken up from its menu', async ({ page }) => {
  const id = goesOn('Quiet channel', 2), mine = numberOf(2, 'Quiet channel')
  work.step(2, 'leave', { ...mine, step: 1, text: 'Not this week.' })
  const wrong = await enter(page, `#/projects/${id}/plan`), row = page.locator('.nel > li').filter({ hasText: 'Put aside: Not this week.' })
  await expect(row).toHaveCount(1)
  await shot(page, 'aside-idea')
  await row.locator('.nem').click()
  await page.getByRole('menuitem', { name: /Go on with it/ }).click()
  await expect(page.locator('.nnw')).toContainText('Split the slow map test in two')
  expect(wrong).toEqual([])
})

/** The number by which an agent knows a project it is in. */
const numberOf = (who: number, name: string) => ({ project: work.projects.seenBy({ creature: who, life: 1 })!.projects.find((p) => p.name === name)!.project })
/** One that goes on, with something tried of each kind. */
function goesOn(name: string, who = 2): number {
  // an agent is at one step at a time: what the tests before left with it is over
  for (const p of work.projects.list()) if (!['done', 'ended'].includes(p.state) && p.team.some((x) => x.id === who)) work.projects.end(p.id)
  const { id } = work.projects.create({ name, about: `${name}, from now on`, team: [who], lead: who, most: 5, mostWeek: 0.1, mostHours: 10, endless: true, rhythm: { zone: 'UTC' } }), mine = numberOf(who, name)
  work.step(who, 'plan', { ...mine, steps: [...IDEAS, { title: 'Run the slow tests side by side', hope: 'Half the time' }, { title: 'Shorter error texts', hope: 'Fewer issues' }, { title: 'A weekly update of small packages' }] })
  work.projects.start(id)
  work.step(who, 'hand_in', { ...mine, step: 4, text: 'Four at once.', helped: 'yes', learned: 'The test run went from 11 to 6 minutes. More than four at once makes it slower again.' })
  work.step(who, 'hand_in', { ...mine, step: 5, text: 'Every text is one line now.', helped: 'no', learned: 'Nobody opened fewer issues. People need the file name, not fewer words.' })
  work.step(who, 'hand_in', { ...mine, step: 6, text: 'Three updates went in without trouble.', look_in: 3 })
  work.step(who, 'take', { ...mine, step: 1 })
  work.step(who, 'progress', { ...mine, step: 1, done: 14, of: 22 })
  work.weekOver(id)
  work.step(who, 'report', { ...mine, text: 'Test runs are almost twice as fast: 6 minutes, down from 11. Shorter error texts did nothing, so I took them back.\n\nNext I look at the certificate.' })
  return id
}

test('a project without an end while it goes on: now, next, what was tried, and the week', async ({ page }) => {
  const id = goesOn('Keep the clock healthy', 3), wrong = await enter(page, `#/projects/${id}/plan`)
  const now = page.locator('.nnw')
  await expect(now).toContainText('Split the slow map test in two')
  await expect(now).toContainText('14 of 22 done')
  await expect(page.getByRole('heading', { name: 'What was tried 3' })).toBeVisible()
  const row = (t: string) => page.locator('.nel > li').filter({ hasText: t })
  await expect(row('Run the slow tests')).toContainText('Helped')
  await expect(row('Shorter error texts')).toContainText('Didn’t help')
  await expect(row('A weekly update')).toContainText('Look again')
  await expect(page.locator('.ner')).toContainText('almost twice as fast')
  expect([await cramped(page, false), await pale(page)]).toEqual([[], []])
  await shot(page, `goes`)
  await page.getByRole('button', { name: 'Run the slow tests side by side' }).click()
  await expect(page.getByRole('dialog')).toContainText('Four at once.')
  await page.getByRole('button', { name: 'Close' }).click()
  await page.getByRole('button', { name: 'Read it' }).click()
  await expect(page.getByRole('dialog')).toContainText('3 tried, 1 helped')
  await page.getByRole('button', { name: 'Close' }).click()
  await page.getByRole('button', { name: 'What happened' }).click()
  await expect(page.locator('.jlg')).toContainText('Pip sent its report')
  // the report is in the talk, with its numbers and the way back
  await page.goto(`${house.base}/#/talk/${work.projects.get(id).room}`)
  const card = page.getByRole('article', { name: 'Weekly report: Keep the clock healthy' })
  await expect(card).toContainText('almost twice as fast')
  await expect(card).toContainText('Tried')
  await shot(page, `report`)
  await card.getByRole('link', { name: 'Open the project' }).click()
  await expect(page).toHaveURL(new RegExp(`#/projects/${id}$`))
  await page.goto(`${house.base}/#/work`)
  await expect(page.getByRole('region', { name: 'Projects' })).toContainText('Keep the clock healthy')
  await shot(page, `work`)
  work.step(3, 'hand_in', { ...numberOf(3, 'Keep the clock healthy'), step: 1, text: 'Split.', helped: 'yes', learned: 'Two minutes less.' })
  // while it rests its card says when it goes on
  await expect(page.locator('li.pjc').filter({ hasText: 'Keep the clock healthy' })).toContainText(/Rests, and goes on|Goes on soon/, { timeout: 20_000 })
  await shot(page, `work-rests`)
  expect(wrong).toEqual([])
})
for (const theme of ['dark', 'light']) test(`a project without an end on a phone, ${theme}`, async ({ page }) => {
  const id = goesOn(`Phone ${theme}`, 1), wrong = await enter(page, `#/projects/${id}/plan`, { theme, width: 390, height: 844 })
  await expect(page.locator('.nnw')).toContainText('Split the slow map test in two')
  // not while the page still comes in
  await expect.poll(async () => [await cramped(page, true), await pale(page)]).toEqual([[], []])
  await shot(page, `phone-${theme}`)
  work.projects.end(id)
  await expect(page.getByText('You ended it on')).toBeVisible({ timeout: 15_000 })
  await expect(page.getByRole('heading', { name: 'Not tried any more 3' })).toBeVisible()
  expect(wrong).toEqual([])
})

test('how often a team that was handed a channel begins something new: read and chosen on its page', async ({ page }) => {
  for (const p of work.projects.list()) if (!['done', 'ended'].includes(p.state)) work.projects.end(p.id)
  const name = 'Tides on three services', { id } = work.projects.create({ name, about: 'Grow the channel about tides', team: [1, 2, 3], lead: 1, mostWeek: 0.25, handsOff: true, roles: { 1: 'operator', 2: 'builder', 3: 'checker' }, endless: true, rhythm: { zone: 'UTC', out: 3 } })
  work.step(1, 'plan', { ...numberOf(1, name), steps: [{ title: 'Why tides turn', who: 'Moss' }, { title: 'The lowest tide', who: 'Moss' }] })
  const wrong = await enter(page, `#/projects/${id}/plan`)
  await expect(page.locator('.nec')).toContainText('up to 3 new things a week')
  await shot(page, 'pace')
  expect([await cramped(page, false), await pale(page)]).toEqual([[], []])
  await choose(page, 'Begins', 'one new thing a day')
  await expect.poll(() => work.projects.get(id).endless!.rhythm.out).toBe(7)
  await choose(page, 'Begins', 'the next as soon as one is done')
  await expect.poll(() => work.projects.get(id).endless!.rhythm.out).toBe(undefined)
  expect(wrong).toEqual([])
  work.projects.end(id)
})

test('a project that a team runs by itself: tickets by where they are, the team by role, where you are asked, and what it decided', async ({ page }) => {
  for (const p of work.projects.list()) if (!['done', 'ended'].includes(p.state)) work.projects.end(p.id)
  const name = 'Keep the shop healthy', { id } = work.projects.create({ name, about: 'Keep the shop running and make it better', team: [1, 2, 3], lead: 1, mostWeek: 0.25, handsOff: true, involve: ['Ask me before anything costs money each month'], roles: { 1: 'operator', 2: 'builder', 3: 'checker' }, page: { repo: 'ada/shop', places: [{ name: 'Production', url: 'https://shop.example' }] } })
  const mine = (who: number) => numberOf(who, name)
  work.step(1, 'plan', { ...mine(1), steps: [{ title: 'Shorter error texts', who: 'Moss', after: [] }, { title: 'Faster map tiles', who: 'Moss', after: [] }, { title: 'Two harbours at once', who: 'Moss', after: [] }, { title: 'Answer the three oldest issues', who: 'Moss', after: [3] }] })
  work.step(2, 'hand_in', { ...mine(2), step: 1, text: 'Every text is one line now.' })
  work.step(3, 'pass', { ...mine(3), step: 1, text: 'Read them all.' })
  work.step(1, 'pass', { ...mine(1), step: 1, text: 'It is out.' })
  work.step(2, 'hand_in', { ...mine(2), step: 2, text: 'Tiles come from the cache.' })
  work.step(3, 'pass', { ...mine(3), step: 2, text: 'Twice as fast here.' })
  work.step(2, 'hand_in', { ...mine(2), step: 3, text: 'Both harbours.' })
  work.step(3, 'send_back', { ...mine(3), step: 3, text: 'No test for a harbour without a table.' })
  work.step(2, 'hand_in', { ...mine(2), step: 3, text: 'With the test.' })
  work.step(2, 'decide', { ...mine(2), step: 3, text: 'The old tide format stays for now' })
  const wrong = await enter(page, `#/projects/${id}/plan`)
  const col = (t: string) => page.locator('.tbd > section').filter({ has: page.getByRole('heading', { name: new RegExp(`^${t}`) }) })
  await expect(col('Next')).toContainText('Answer the three oldest issues')
  await expect(col('Being checked')).toContainText('Two harbours at once')
  await expect(col('Being checked')).toContainText('Sent back once. Round 2')
  await expect(col('Going out')).toContainText('Faster map tiles')
  await expect(col('Going out')).toContainText('Checked by Pip')
  await expect(col('Live')).toContainText('Shorter error texts')
  const side = page.locator('.tsd')
  await expect(side).toContainText('Does the work')
  await expect(side).toContainText('Checks “Two harbours at once”')
  await expect(side).toContainText('“Ask me before anything costs money each month”')
  await expect(side).toContainText('Production')
  await expect(side).toContainText('1went out'.replace('1', '')) // the number stands above its word
  await expect(side.locator('.twm')).toContainText('1 sent back')
  expect([await cramped(page, false), await pale(page)]).toEqual([[], []])
  await shot(page, 'team')
  // what it decided becomes theirs the next time, with one press
  await side.getByRole('button', { name: 'Ask me next time' }).click()
  await expect(side).toContainText('“Ask me before: The old tide format stays for now”')
  expect(work.projects.get(id).involve).toEqual(['Ask me before anything costs money each month', 'Ask me before: The old tide format stays for now'])
  // their own words, added and removed
  await side.getByLabel('Where else do you want to be asked?').fill('Ask me before a new agent joins')
  await side.getByRole('button', { name: 'Add' }).click()
  await expect(side.locator('.tin li')).toHaveCount(3)
  await side.getByRole('button', { name: 'Remove: Ask me before a new agent joins' }).click()
  await expect(side.locator('.tin li')).toHaveCount(2)
  // a ticket opens below the board
  await col('Going out').getByRole('button', { name: /Faster map tiles/ }).click()
  await expect(page.locator('.jrm')).toContainText('Alba takes it up when it is awake and free.')
  expect(wrong).toEqual([])
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/team-full.png`, fullPage: true })
  // and on a phone
  await page.setViewportSize({ width: 390, height: 844 })
  await page.reload()
  await expect(col('Going out')).toContainText('Faster map tiles')
  await expect.poll(() => cramped(page, true)).toEqual([])
  expect(await pale(page)).toEqual([])
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/team-phone.png`, fullPage: true })
})

test('a project shows what its connections say about it: a tab each, parts with their lines, and a choice where one is open', async ({ page }) => {
  const { id } = work.projects.create({ name: 'Tide clock', about: 'A clock for the harbour', team: [1, 2], lead: 1, steps: [{ title: 'Draw the dial', who: 1, after: [] }], start: true })
  const sent: unknown[] = []
  let joined = false
  const at = (m: number) => new Date(Date.now() - m * 60_000).toISOString()
  const github = { extension: 'github', name: 'GitHub', connection: { id: 'c-gh', name: 'gvart', icon: 'github' }, panel: { name: 'Code', empty: 'Nothing waits for you, and the last builds are fine' }, needs: [], parts: [
    { name: 'Wait for you', show: 'list', empty: 'Nothing waits for your review', more: false, old: false, items: [{ id: 1, number: 48, title: 'fix: the clock shows summer time', by: 'robin', at: at(6), link: 'https://github.com/gvart/tide-clock/pull/48' }, { id: 2, number: 47, title: 'feat: a tide table for Lisbon', by: 'echo', at: at(120), link: 'https://github.com/gvart/tide-clock/pull/47' }] },
    { name: 'Still open', show: 'list', empty: 'Nothing else is open', more: false, old: false, items: [{ id: 3, number: 49, title: 'fix: zone is undefined', by: 'robin', at: at(2), link: 'https://github.com/gvart/tide-clock/pull/49' }] },
    { name: 'Failed builds', show: 'list', empty: 'The last builds are fine', more: false, old: false, items: [] }] }
  const linear = () => ({ extension: 'linear', name: 'Linear', connection: { id: 'c-ln', name: 'Linear', icon: 'linear' }, panel: { name: 'Issues', empty: 'No issues in this project yet.' }, needs: joined ? [] : [{ key: 'project', name: 'Project in Linear' }],
    parts: joined ? [{ name: 'Issues', show: 'board', by: 'state', more: false, old: false, items: [{ id: 'a', title: 'Clock is one hour late', state: 'In Progress', owner: 'Robin' }, { id: 'b', title: 'Page about low tide', state: 'Todo', owner: 'Echo' }, { id: 'c', title: 'A zone for Lisbon', state: 'Todo' }] }] : [] })
  await page.route('**/api/extension-strips**', (route) => route.fulfill({ json: { strips: [github, linear()] } }))
  await page.route('**/api/extension-choices**', (route) => { if (route.request().method() === 'POST') { sent.push(route.request().postDataJSON()); joined = true; return route.fulfill({ json: { ok: true } }) } return route.fulfill({ json: { choices: [{ key: 'project', name: 'Project in Linear', options: [{ value: 'p1', show: 'Tide clock' }, { value: 'p2', show: 'Harbour page' }], chosen: null, old: false }] } }) })
  const wrong = await enter(page, `#/projects/${id}/plan`)
  const strip = page.getByRole('region', { name: 'Extensions of this project' })
  await expect(strip.getByRole('heading', { name: 'Code' })).toBeVisible()
  await expect(strip).toContainText('Wait for you2'); await expect(strip).toContainText('The last builds are fine')
  await expect(strip.getByRole('link', { name: 'fix: the clock shows summer time' })).toHaveAttribute('href', 'https://github.com/gvart/tide-clock/pull/48')
  await strip.screenshot({ path: '/tmp/project-strip.png' })
  // the other connection waits for a choice of this project
  await strip.getByRole('button', { name: 'Linear' }).click()
  await strip.getByLabel('Which project in linear belongs to this project?').selectOption('p1')
  await expect(strip).toContainText('1 In Progress'); await expect(strip).toContainText('Clock is one hour late')
  expect(sent).toEqual([{ connection: 'c-ln', project: id, name: 'project', value: 'p1' }])
  await strip.screenshot({ path: '/tmp/project-strip-linear.png' })
  expect(await cramped(page, false)).toEqual([])
  expect(wrong).toEqual([])
})

test('one who looked at a new project and left is not asked for a team at the next job', async ({ page }) => {
  await enter(page, '#/work/new/team')
  const who = page.getByRole('combobox', { name: /^Who does it/ })
  await expect(who).toContainText('A team, together')
  await page.evaluate(() => { location.hash = '#/front' })
  await expect(page.getByRole('heading', { level: 1, name: 'Home' })).toBeVisible()
  await page.evaluate(() => { location.hash = '#/work' })
  await page.getByLabel('What should be done?').click()
  await expect(who).not.toContainText('A team, together')
})

test('the Work page of an agent shows the projects it is part of, and what it does there', async ({ page }) => {
  const { id } = work.projects.create({ name: 'Birds of the balcony, again', about: 'Birds', team: [1, 2, 3], lead: 1, most: 10 })
  await enter(page, '#/front')
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: /^Moss/ }).click()
  await page.getByRole('link', { name: /^Work/ }).first().click()
  const row = page.getByRole('region', { name: 'In projects' }).getByRole('link', { name: /Birds of the balcony, again/ })
  await expect(row).toContainText('tickets')
  await row.click()
  await expect(page).toHaveURL(new RegExp(`#/projects/${id}$`))
})
