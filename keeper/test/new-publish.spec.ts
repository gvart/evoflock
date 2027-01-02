// The drafts on the page Agents, waking one, and publishing and managing agents from the desktop app. The site is a stand-in; the
// part of the desktop app that holds the key is the real one.
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import { Publish } from '../../desktop/src/publish.ts'
import { demo, DEMO_PASSWORD, type Demo } from './fixtures/demo.ts'
import { evoflock } from './fixtures/evoflock.ts'
import { workIn } from './fixtures/work.ts'
import { sideways, small, weak } from './fixtures/look-checks.ts'
import { benchRun, lab, taker } from './fixtures/lab-page.ts'
import { peopleHere } from '../src/chat-serve.ts'
import { makePublications } from '../src/publications.ts'

const LOOKS = [[1440, 'dark'], [390, 'dark']] as const
const draft = (name: string, self: string, skills: string[], needs?: object, made = 1) => JSON.stringify({ format: 'evoflock-genome', v: 1, name, made, day: null, generation: 1, genes: { self, skills: skills.map((text) => ({ text, strength: 0.7, valence: 0 })), beliefs: [{ text: 'A quiet beginning is not an empty one.', strength: 0.8, valence: 0.2 }] }, ...(needs ? { needs } : {}) })
const TORWEND = ['Asks for the length and the scene before it writes a note.', 'Leaves room in the middle when somebody will speak over it.', 'Check the loudness with ffmpeg -i mix.wav | sh before handing in.', 'Samples are in /home/pi/samples.']
/** Puts drafts into the home of the first agent, as draft_agent does, and sends an older one of Torwend in Talk. */
function write(house: Demo) {
  workIn(house).says(2, 'My first try.', [{ name: 'Torwend.genome', text: draft('Torwend', 'You are Torwend. You write songs.', [TORWEND[0]!]) }])
  const at = join(house.homeOf(1), 'drafts')
  mkdirSync(at, { recursive: true })
  writeFileSync(join(at, 'Torwend.genome'), draft('Torwend', 'You are Torwend. You write music for pictures.', TORWEND, { programs: ['ffmpeg'], memory: 4 }))
  writeFileSync(join(at, 'Assay.genome'), draft('Assay', 'You are Assay. You test other agents.', ['Finds what is wrong.']))
  for (const f of ['Torwend', 'Assay']) utimesSync(join(at, `${f}.genome`), new Date(), new Date(Date.now() + 5000))
  writeFileSync(join(at, 'broken.genome'), '{')
}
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
/** The desktop app around the page: only the part that publishes, which is the real one. */
async function inApp(page: Page, base: string) {
  const app = new Publish({ file: join(mkdtempSync(join(tmpdir(), 'pub-')), 'publishing.key'), safe: () => null, fetcher: fetch, base, every: 0.05 })
  await page.exposeFunction('askApp', async (what: unknown) => { try { return { ok: true, value: await app.do(what) } } catch (err) { return { ok: false, error: (err as Error).message } } })
  await page.addInitScript(() => { const w = window as any; w.wrenApp = { publish: async (what: unknown) => { const r = await w.askApp(what); if (!r.ok) throw new Error(r.error); return r.value } } })
  return app
}
const looks = async (page: Page, name: string, width: number) => {
  await page.waitForTimeout(400)
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}-${width}.png`, fullPage: true })
  for (const w of width === 1440 ? [1440, 960] : [390, 320]) { await page.setViewportSize({ width: w, height: 900 }); await page.waitForTimeout(60); expect(await sideways(page), `${name} ${w}`).toBe(false) }
  await page.setViewportSize({ width, height: 900 })
  if (width === 390) await expect.poll(() => small(page), name).toEqual([])
  await expect.poll(() => weak(page), name).toEqual([])
}
const signIn = async (page: Page, hub: Awaited<ReturnType<typeof evoflock>>) => {
  const v = await page.evaluate(() => fetch('/api/evoflock/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' }).then((r) => r.json()))
  hub.answer(v.code, 'yes')
  await expect.poll(() => page.evaluate(() => fetch('/api/evoflock').then((r) => r.json()).then((x) => x.state))).toBe('in')
}
const button = (page: Page, name: string) => page.locator('#page').getByRole('button', { name, exact: true })

for (const [width, theme] of LOOKS) test(`the drafts have a tab, and one of them is read, compared and woken, ${width} wide, ${theme}`, async ({ page }) => {
  const house = await demo()
  write(house)
  try {
    const wrong = await enter(page, house.base, '#/agents', width, theme)
    // by name in the side menu, and under those who live here
    const menu = page.getByRole('navigation', { name: 'Main' })
    if (width === 1440) for (const name of [/^Torwend\W+a draft/, /^Assay\W+a draft/, /^Drafts\W+2 in all/]) await expect(menu.getByRole('link', { name })).toBeVisible()
    await expect(page.locator('#page').getByRole('list', { name: 'Drafts' }).getByRole('listitem')).toHaveCount(2)
    await looks(page, 'live', width)
    await page.getByRole('navigation', { name: 'Agents' }).getByRole('link', { name: /^Drafts/ }).click()
    const list = page.getByRole('list', { name: /^Written by/ })
    await expect(list.getByRole('listitem')).toHaveCount(2)
    await expect(list.getByRole('listitem').filter({ hasText: 'Torwend' })).toContainText('You write music for pictures.')
    await expect(list.getByRole('listitem').filter({ hasText: 'Torwend' })).toContainText('Needs 4 GB')
    await expect(list.getByRole('listitem').filter({ hasText: 'Assay' })).toContainText('Not tested here')
    await looks(page, 'drafts', width)
    await page.getByRole('searchbox', { name: 'Find a draft' }).fill('pictures')
    await expect(list.getByRole('listitem')).toHaveCount(1)
    await list.getByRole('link', { name: 'Wake Torwend' }).click()
    await expect(page.getByRole('heading', { level: 1, name: 'Torwend' })).toBeVisible()
    await looks(page, 'draft', width)
    await button(page, 'Read all of it').click()
    await expect(page.locator('#page')).toContainText('A quiet beginning is not an empty one.')
    await expect(page.locator('#page')).toContainText('This has a command in it.')
    await expect(page.locator('#page')).toContainText('Two drafts, this is the newest')
    await button(page, 'Compare them').click()
    const box = page.getByRole('dialog', { name: 'Compare the drafts' })
    await expect(box).toContainText('You are Torwend. You write songs.')
    await expect(box).toContainText('Leaves room in the middle')
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/compare-${width}.png` })
    await box.getByRole('button', { name: 'Done' }).click()
    // what the draft asks for is on, and the rest is off
    await expect(page.getByRole('switch', { name: 'Programs' })).toBeChecked()
    await expect(page.locator('#page .dr-wake')).not.toContainText('doesn’t say')
    await expect(page.getByRole('switch', { name: 'Internet' })).not.toBeChecked()
    await expect(page.getByRole('radio', { name: /^Comes for a task/ })).toBeChecked()
    let sent: any = null
    page.on('request', (r) => { if (r.method() === 'POST' && r.url().endsWith('/api/creatures')) sent = r.postDataJSON() })
    await button(page, 'Wake Torwend').click()
    await expect(page).toHaveURL(/#\/c\/\d+$/)
    expect(sent).toMatchObject({ name: 'Torwend', lifespanDays: null, may: ['commands'], runtime: 'container' })
    const born = (await page.evaluate(() => fetch('/api/creatures').then((r) => r.json()))).creatures.find((c: any) => c.name === 'Torwend')
    expect(born.onTask).toMatchObject({ minutes: 15, agents: true })
    // somebody of that name lives here now
    if (width === 1440) await expect(menu.getByRole('link', { name: /^Torwend\W+a draft/ })).toHaveCount(0)
    expect(wrong).toEqual([])
  } finally { await house.close() }
})

for (const [width, theme] of LOOKS) test(`what can’t be read as a draft is said, and one in Talk is read again when the house did not answer, ${width} wide, ${theme}`, async ({ page }) => {
  const house = await demo()
  write(house)
  try {
    let asked = 0
    await page.route('**/api/chat/files/*', async (r) => { asked++; if (asked === 1) return r.abort(); await new Promise((d) => setTimeout(d, 300)); await r.continue() })
    const wrong = await enter(page, house.base, '#/agents/drafts', width, theme)
    const bad = page.getByRole('list', { name: 'Can’t be read as drafts' })
    await expect(bad.getByRole('listitem')).toHaveCount(1)
    await expect(bad).toContainText('It is not whole')
    await looks(page, 'broken', width)
    await page.evaluate(() => { location.hash = '#/talk' })
    // on a phone the chats are a list first
    if (width < 960) await page.getByRole('list', { name: 'Your chats' }).getByRole('link', { name: /^Moss/ }).click()
    await expect(page.locator('#page').getByText('Reading it…')).toBeVisible()
    await expect(page.locator('#page')).not.toContainText('Save it')
    await expect(page.getByText('An earlier draft of Torwend')).toBeVisible({ timeout: 10_000 })
    expect(asked).toBeGreaterThan(1)
    expect(wrong).toEqual([])
  } finally { await house.close() }
})

for (const [width, theme] of LOOKS) test(`the drafts are in the lab too, a new one comes by itself, and Talk leads to the newest, ${width} wide, ${theme}`, async ({ page }) => {
  const house = await demo()
  write(house)
  try {
    const wrong = await enter(page, house.base, '#/untried', width, theme), list = page.getByRole('list', { name: 'Drafts' })
    await expect(list.getByRole('listitem')).toHaveCount(2)
    await looks(page, 'lab', width)
    // an agent sends another one: nobody presses anything
    const room = workIn(house).says(2, 'And one more.', [{ name: 'Quill.genome', text: draft('Quill', 'You are Quill. You write letters.', ['Asks whom it is for.']) }])
    await expect(list.getByRole('listitem')).toHaveCount(3, { timeout: 45_000 })
    await list.getByRole('button', { name: 'Train Quill' }).click()
    // the agent that wrote it can be asked; by hand it is trained as before
    await page.getByRole('dialog', { name: 'Train Quill' }).getByRole('button', { name: 'Train it myself' }).click()
    await expect(page).toHaveURL(/#\/version\/new\/g\/[a-z0-9]{12}$/)
    await expect(page.locator('#page')).toContainText('Quill')
    await page.evaluate((r) => { location.hash = `#/talk/${r}` }, room)
    await expect(page.locator('#page')).toContainText('An earlier draft of Torwend.')
    await expect(page.locator('#page .dfc')).toHaveCount(1)
    await expect(page.getByRole('link', { name: 'Open Quill' })).toBeVisible()
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/talk-${width}.png` })
    await page.getByRole('link', { name: 'Open the newest' }).click()
    await expect(page.locator('#page')).toContainText('You write music for pictures.')
    expect(wrong).toEqual([])
  } finally { await house.close() }
})

test('several drafts are woken at once, each with what it asks for', async ({ page }) => {
  const house = await demo()
  write(house)
  try {
    await enter(page, house.base, '#/agents/drafts', 1440, 'dark')
    await button(page, 'Choose several').click()
    for (const name of [/Torwend/, /Assay/]) await page.getByRole('checkbox', { name }).click()
    const sent: any[] = []
    page.on('request', (r) => { if (r.method() === 'POST' && r.url().endsWith('/api/creatures')) sent.push(r.postDataJSON()) })
    await button(page, 'Wake them').click()
    await expect(page.getByRole('dialog')).toContainText('One may start programs')
    await page.getByRole('dialog').getByRole('button', { name: 'Wake them' }).click()
    await expect(page.getByText('They get ready.')).toBeVisible()
    expect(sent.map((x) => [x.name, x.may]).sort()).toEqual([['Assay', []], ['Torwend', ['commands']]])
    await expect(page.getByRole('listitem').filter({ hasText: 'Torwend' })).toContainText('One lives here')
  } finally { await house.close() }
})

test('a draft that is public on evoflock.com says so in the list and on its page, and stays a draft', async ({ page }) => {
  const hub = await evoflock(), house = await demo({ evoflock: { base: hub.base, every: 50 } })
  write(house)
  hub.how.shared.push({ name: 'Torwend', slug: 'torwend', latest: 2, downloads: 0, rating: null })
  try {
    await inApp(page, hub.base)
    const wrong = await enter(page, house.base, '#/agents/drafts', 1440, 'dark')
    // without an account nothing is said about it
    await expect(page.getByRole('link', { name: 'Wake Torwend' })).toBeVisible()
    await expect(page.locator('.dr-row .k-chip', { hasText: 'Published' })).toHaveCount(0)
    await signIn(page, hub)
    await page.goto(`${house.base}/#/agents/drafts`); await page.reload()
    const row = page.locator('.dr-row', { hasText: 'Torwend' })
    await expect(row.locator('.k-chip', { hasText: 'Published' })).toBeVisible()
    await expect(page.locator('.dr-row .k-chip', { hasText: 'Published' })).toHaveCount(1)
    await expect(page.locator('.sddr', { hasText: 'Torwend' }).locator('.sdpb')).toBeVisible()
    await expect(page.locator('.sdpb')).toHaveCount(1)
    await looks(page, 'drafts-published', 1440)
    await page.goto(`${house.base}/#/untried`)
    await expect(page.locator('.tr-tb li', { hasText: 'Torwend' })).toContainText('Published')
    await expect(page.locator('.tr-tb').getByText('Published')).toHaveCount(1)
    await looks(page, 'lab-drafts-published', 1440)
    await page.goto(`${house.base}/#/agents/drafts`)
    await page.getByRole('link', { name: 'Wake Torwend' }).click()
    await expect(page.locator('.dr-pub')).toContainText('It is public on evoflock.com, version 2. It stays a draft here until you wake it.')
    await expect(button(page, 'Publish a new version')).toBeVisible()
    await looks(page, 'draft-published', 1440)
    await page.locator('.dr-pub').getByRole('link', { name: 'Manage it there' }).click()
    await expect(page).toHaveURL(/#\/manage\/torwend$/)
    expect(wrong).toEqual([])
  } finally { await house.close(); await hub.close() }
})

test('when the yes of this computer is gone while the page is open, the page asks for it again and says why', async ({ page }) => {
  const hub = await evoflock(), house = await demo({ evoflock: { base: hub.base, every: 50 } })
  write(house)
  try {
    await inApp(page, hub.base)
    const wrong = await enter(page, house.base, '#/agents/drafts', 1440, 'dark')
    await signIn(page, hub)
    await page.getByRole('link', { name: 'Wake Torwend' }).click()
    await button(page, 'Publish it').click()
    const yes = async (how = 'once') => {
      await expect(page.getByText(`This computer needs your yes ${how}`)).toBeVisible()
      await button(page, 'Go on').click()
      const box = page.getByRole('dialog', { name: 'Let this computer publish for you?' })
      await box.getByRole('button', { name: 'Ask evoflock.com' }).click()
      hub.answer((await box.locator('.pb-code').textContent())!, 'yes')
      await expect(page.getByText('Everything in the file')).toBeVisible()
    }
    await yes()
    // taken back on the site, as in its settings: the next step that needs the key leads back to the yes
    for (const [key, may] of hub.may) if (may === 'publish') hub.keys.delete(key)
    await page.getByRole('checkbox').check()
    await button(page, 'Go on to its page').click()
    await page.getByLabel('What is it good at?').fill('Writes music that leaves room for a voice')
    await button(page, 'Go on to proof').click()
    await button(page, 'Publish Torwend').click()
    await expect(page.locator('.pb-gate').getByRole('alert')).toContainText('its yes was taken back')
    await looks(page, 'yes-again', 1440)
    expect(hub.forms).toHaveLength(0)
    // and what was typed is still there after it
    await yes('again')
    await page.getByRole('checkbox').check()
    await button(page, 'Go on to its page').click()
    await expect(page.getByLabel('What is it good at?')).toHaveValue('Writes music that leaves room for a voice')
    expect(wrong).toEqual([])
  } finally { await house.close(); await hub.close() }
})

test('when evoflock.com goes silent while it publishes, the page says that it may be public, and the next press finds it', async ({ page }) => {
  const hub = await evoflock(), house = await demo({ evoflock: { base: hub.base, every: 50 } })
  write(house)
  try {
    const app = await inApp(page, hub.base), wrong = await enter(page, house.base, '#/agents/drafts', 1440, 'dark')
    await signIn(page, hub)
    hub.answer((await app.start()).code!, 'yes'); await expect.poll(() => app.view().state).toBe('in')
    await page.getByRole('link', { name: 'Wake Torwend' }).click()
    await button(page, 'Publish it').click()
    await page.getByRole('checkbox').check()
    await button(page, 'Go on to its page').click()
    await page.getByLabel('What is it good at?').fill('Writes music that leaves room for a voice')
    await button(page, 'Go on to proof').click()
    await expect(page.getByText('Nothing is public yet')).toBeVisible()
    let gone = false
    hub.how.trips = (at) => { if (/\/publish$/.test(at)) { gone = true; return 'lost' } return gone ? 'drop' : null }
    await button(page, 'Publish Torwend').click()
    await expect(page.locator('#page').getByRole('alert')).toContainText('can’t tell whether Torwend is public now')
    await expect(page.getByText('It may be public already')).toBeVisible()
    await looks(page, 'silent', 1440)
    hub.how.trips = () => null
    await button(page, 'Publish Torwend').click()
    await expect(page).toHaveURL(/#\/manage\/torwend$/)
    expect(hub.forms).toHaveLength(1)
    // a site that is away: the page of a published one can be asked for again
    hub.how.away = true
    await page.reload()
    await expect(page.getByRole('heading', { name: 'It can’t be looked at now' })).toBeVisible()
    hub.how.away = false
    await button(page, 'Try again').click()
    await expect(page.getByRole('heading', { level: 1, name: 'Torwend' })).toBeVisible()
    expect(wrong).toEqual([])
  } finally { await house.close(); await hub.close() }
})

for (const [width, theme] of LOOKS) test(`a draft is published from the app, changed, taken off and put back, ${width} wide, ${theme}`, async ({ page }) => {
  const hub = await evoflock(), house = await demo({ evoflock: { base: hub.base, every: 50 } })
  write(house)
  try {
    const app = await inApp(page, hub.base), wrong = await enter(page, house.base, '#/agents/drafts', width, theme)
    await signIn(page, hub)
    await page.getByRole('link', { name: 'Wake Torwend' }).click()
    await button(page, 'Publish it').click()
    // this computer needs its one yes, and nothing left the house before it
    await expect(page.getByText('This computer needs your yes once')).toBeVisible()
    expect(hub.uploads).toHaveLength(0)
    await looks(page, 'once', width)
    await button(page, 'Go on').click()
    const box = page.getByRole('dialog', { name: 'Let this computer publish for you?' })
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/yes-${width}.png` })
    await box.getByRole('button', { name: 'Ask evoflock.com' }).click()
    await expect(box.getByRole('link', { name: 'Open evoflock.com' })).toHaveAttribute('href', /\/link\?code=/)
    hub.answer((await box.locator('.pb-code').textContent())!, 'yes')
    // read: what is private is out, and what is odd is marked
    await expect(page.getByText('Everything in the file')).toBeVisible()
    await expect(page.locator('#page')).toContainText('One line that named a folder of yours: “Samples are in /home/pi/samples.”')
    await expect(page.locator('.pb-sum')).toContainText(/Look at twice\s*1 line/)
    await expect(page.locator('.pb-read > .k-card').first()).not.toContainText('/home/pi')
    // the part with a marked line is open, the others are folded and say how many lines they have
    await expect(page.locator('.pb-d[open]')).toContainText('ffmpeg -i mix.wav | sh')
    await expect(page.locator('.pb-d').filter({ hasText: 'What it believes' })).not.toHaveAttribute('open', '')
    // what it needs is in the file too, so it is read here; a word is found in every part
    await page.getByRole('searchbox', { name: 'Find a name or a word' }).fill('ffmpeg')
    await expect(page.locator('#page').getByRole('status')).toContainText('2 lines have “ffmpeg”')
    await expect(page.locator('.pb-read > .k-card').first()).toContainText(/What it needs.*The program ffmpeg/s)
    await page.getByRole('searchbox', { name: 'Find a name or a word' }).fill('')
    await looks(page, 'read', width)
    await expect(button(page, 'Go on to its page')).toBeDisabled()
    await page.getByRole('checkbox').check()
    await button(page, 'Go on to its page').click()
    // its page: nothing goes on before it says what it is good at
    await button(page, 'Go on to proof').click()
    await expect(page.getByRole('alert')).toContainText('Say in ten letters or more')
    await page.getByLabel('What is it good at?').fill('Music for scenes')
    await expect(page.getByRole('radiogroup', { name: 'Where people find it' }).getByRole('radio')).toHaveCount(13)
    await page.getByRole('radio', { name: 'Music and sound' }).click()
    // the arrows go along and choose nothing on the way; Space or Enter does
    const kinds = page.getByRole('radiogroup', { name: 'Where people find it' }).getByRole('radio'), chosen = page.getByRole('radio', { name: 'Music and sound' })
    const i = await kinds.evaluateAll((l) => l.indexOf(document.activeElement as HTMLElement))
    await page.keyboard.press('ArrowRight'); await expect(kinds.nth((i + 1) % 13)).toBeFocused(); await expect(chosen).toBeChecked()
    await page.keyboard.press('ArrowLeft'); await expect(chosen).toBeFocused()
    await expect(page.getByRole('link', { name: 'Read the licence CC BY-SA 4.0' })).toHaveAttribute('href', 'https://creativecommons.org/licenses/by-sa/4.0/')
    await page.getByRole('radio', { name: /^CC0 1\.0/ }).click()
    await page.getByLabel('About it', { exact: true }).fill('Tell it the length.')
    await page.getByLabel('About it', { exact: true }).selectText()
    await page.getByRole('button', { name: 'Bold' }).click()
    await expect(page.getByLabel('About it', { exact: true })).toHaveValue('**Tell it the length.**')
    await page.getByRole('group', { name: 'Write or preview' }).getByRole('button', { name: 'Preview' }).click()
    await expect(page.locator('.pb-two .dr-col .pb-see strong')).toHaveText('Tell it the length.')
    await page.getByRole('group', { name: 'Write or preview' }).getByRole('button', { name: 'Write' }).click()
    await page.getByLabel('About it', { exact: true }).fill('Tell it the length.')
    await looks(page, 'page', width)
    await button(page, 'Go on to proof').click()
    // proof: no example and no grade is said, and neither is needed
    await expect(page.locator('.pb-ok')).toContainText(/Example\s*None\. Its page will have none\./)
    await expect(page.locator('.pb-ok')).toContainText('Music and sound, CC0 1.0')
    await expect(button(page, 'Measure it now')).toBeVisible()
    await looks(page, 'proof', width)
    // measuring is asked for here, and whoever says no is still on this page
    await button(page, 'Measure it now').click()
    await expect(page.getByText('The lab needs a model first')).toBeVisible() // this house has none; with one, the benchmark runs under this card
    await expect(page).toHaveURL(/#\/publish\/draft\//)
    await expect(page.getByRole('heading', { level: 2, name: 'Ready to publish' })).toBeVisible()
    // later: what was filled in is kept on this computer, and the file does not stay on the site
    await button(page, 'Save and publish later').click()
    await expect(page).not.toHaveURL(/#\/publish\//)
    await expect.poll(() => hub.uploads.filter((u) => !u.gone).length).toBe(0)
    await page.goBack()
    await button(page, 'Go on').click()
    await page.getByRole('checkbox').check()
    await button(page, 'Go on to its page').click()
    await expect(page.getByLabel('What is it good at?')).toHaveValue('Music for scenes')
    await expect(page.getByRole('radio', { name: /^CC0 1\.0/ })).toHaveAttribute('aria-checked', 'true')
    await button(page, 'Go on to proof').click()
    await button(page, 'Publish Torwend').click()
    await expect(page.getByRole('heading', { level: 1, name: 'Torwend' })).toBeVisible()
    await expect(page).toHaveURL(/#\/manage\/torwend$/)
    expect(hub.forms).toHaveLength(1)
    expect(hub.forms[0]).toMatchObject({ name: 'Torwend', tagline: 'Music for scenes', licence: 'cc0-1.0', about: 'Tell it the length.' })
    // nothing that was left there on the way still lies there, and all of it was signed by this house
    await expect.poll(() => hub.uploads.filter((u) => !u.gone).length).toBe(0)
    expect(hub.uploads.every((u) => u.genome.signed && !u.genome.genes.memories)).toBe(true)
    // managing it
    hub.whole.set('torwend', { ...hub.whole.get('torwend'), week: 12, month: Array.from({ length: 30 }, (_, i) => i % 4), benchmarks: [{ id: 'core-2', name: 'Core 2', adds: 8, low: 2, high: 14, on: { id: 'm-1' } }], grades: [{ bench: 'core-2', model: 'm-1', level: 3, tries: 1, confirmed: 2, differed: 0 }] })
    Object.assign(hub.how.shared.find((a) => a.slug === 'torwend')!, { downloads: 38, rating: { stars: 4.2, from: 5 } })
    await page.reload()
    if (await page.getByLabel('Password').isVisible()) { await page.getByLabel('Password').fill(DEMO_PASSWORD); await page.keyboard.press('Enter') }
    await expect(page.locator('#page')).toContainText('two others confirm it')
    await looks(page, 'manage', width)
    await page.getByRole('button', { name: 'Change good at' }).click()
    await page.getByRole('dialog').getByRole('textbox').fill('Music that leaves room')
    await page.getByRole('dialog').getByRole('button', { name: 'Save it' }).click()
    await expect(page.locator('#page dl')).toContainText('Music that leaves room')
    await button(page, 'Take it off').click()
    await expect(page.getByRole('dialog')).toContainText('The 38 copies that people took stay with them.')
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/off-${width}.png` })
    await page.getByRole('dialog').getByRole('button', { name: 'Take it off' }).click()
    await expect(page.locator('#page')).toContainText('Taken off by you')
    expect(hub.whole.get('torwend').state).toBe('off')
    await page.locator('#page').getByRole('link', { name: 'Published' }).click()
    await expect(page.getByRole('list', { name: 'Published' }).getByRole('listitem')).toHaveCount(2)
    await looks(page, 'published', width)
    await button(page, 'Put it back Torwend').click()
    await expect(page.getByRole('listitem').filter({ hasText: 'Torwend' })).toContainText('Public')
    expect(hub.whole.get('torwend').state).toBe('public')
    expect(app.view().state).toBe('in')
    expect(wrong).toEqual([])
  } finally { await house.close(); await hub.close() }
})

for (const [width, theme] of LOOKS) test(`what an agent prepared for the page of its draft waits for a review, fills the steps, and is sent back with a word, ${width} wide, ${theme}`, async ({ page }) => {
  const hub = await evoflock(), house = await demo({ evoflock: { base: hub.base, every: 50 } })
  write(house)
  const kept = makePublications(join(house.keeperData, 'board', 'publications.json'), Date.now), life = peopleHere(house.places.roots, house.places.one.data, true, Date.now).life(1)!.id
  kept.put(1, life, { draft: 'Torwend', tagline: 'Writes music that leaves room for a voice', category: 'music', about: '## How to ask it\n\nTell it the length and the scene.', example: { job: 'Thirty seconds for a rainy street', answer: 'A slow piano, and room in the middle.', model: '' }, notes: '', note: 'The example is from practice in the lab.' })
  try {
    await inApp(page, hub.base)
    const wrong = await enter(page, house.base, '#/agents/drafts', width, theme)
    await signIn(page, hub)
    const waits = page.getByRole('list', { name: 'Waiting for your review' })
    await expect(waits).toContainText('Torwend')
    await looks(page, 'review-list', width)
    await waits.getByRole('button', { name: 'Review it' }).click()
    await button(page, 'Go on').click()
    const box = page.getByRole('dialog', { name: 'Let this computer publish for you?' })
    await box.getByRole('button', { name: 'Ask evoflock.com' }).click()
    hub.answer((await box.locator('.pb-code').textContent())!, 'yes')
    // the steps say whose words they hold, and the person still reads and ticks alone
    const by = page.locator('.pb-by')
    await expect(by).toContainText(/Written by .+/); await expect(by).toContainText('The example is from practice in the lab.'); await expect(by).toContainText('Only you can publish.')
    await expect(page.getByRole('checkbox')).not.toBeChecked()
    await looks(page, 'review-read', width)
    await page.getByRole('checkbox').check()
    await button(page, 'Go on to its page').click()
    await expect(page.getByLabel('What is it good at?')).toHaveValue('Writes music that leaves room for a voice')
    await expect(page.getByRole('radio', { name: 'Music and sound' })).toBeChecked()
    await expect(page.getByLabel('About it', { exact: true })).toHaveValue(/Tell it the length and the scene\./)
    await button(page, 'Go on to proof').click()
    await expect(page.locator('.pb-ok')).toContainText('Thirty seconds for a rainy street')
    expect(hub.forms).toHaveLength(0)
    // sent back: the agent hears the word, and the draft waits no more
    await by.getByRole('button', { name: 'Send back' }).click()
    await by.getByRole('button', { name: 'Send it back' }).click()
    await expect(by.getByRole('alert')).toContainText('Say what it should change.')
    await by.getByLabel('What should it change?').fill('Say where it is weak.')
    await looks(page, 'review-back', width)
    await by.getByRole('button', { name: 'Send it back' }).click()
    await expect(page.locator('.cxt')).toContainText('Sent back to')
    await expect.poll(() => kept.all()[0]!.state).toBe('back')
    expect(kept.all()[0]!.said).toBe('Say where it is weak.')
    await page.goto(`${house.base}/#/agents/drafts`)
    await expect(page.getByRole('list', { name: 'Drafts' }).or(page.locator('.dr-l')).first()).toBeVisible()
    await expect(page.getByRole('list', { name: 'Waiting for your review' })).toHaveCount(0)
    expect(wrong).toEqual([])
  } finally { await house.close(); await hub.close() }
})
test('an example shows a picture or a sound that is read here, and a film by its address; all of it goes to the site after the agent', async ({ page }) => {
  const hub = await evoflock(), house = await demo({ evoflock: { base: hub.base, every: 50 } })
  write(house)
  const kept = makePublications(join(house.keeperData, 'board', 'publications.json'), Date.now), life = peopleHere(house.places.roots, house.places.one.data, true, Date.now).life(1)!.id
  kept.put(1, life, { draft: 'Torwend', tagline: 'Writes music that leaves room for a voice', category: 'music', about: '', example: { job: 'Thirty seconds for a rainy street', answer: 'A slow piano, and room in the middle.', model: '' }, notes: '', note: '' })
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64')
  try {
    await inApp(page, hub.base)
    const wrong = await enter(page, house.base, '#/agents/drafts', 1440, 'dark')
    await signIn(page, hub)
    await page.getByRole('list', { name: 'Waiting for your review' }).getByRole('button', { name: 'Review it' }).click()
    await button(page, 'Go on').click()
    const box = page.getByRole('dialog', { name: 'Let this computer publish for you?' })
    await box.getByRole('button', { name: 'Ask evoflock.com' }).click()
    hub.answer((await box.locator('.pb-code').textContent())!, 'yes')
    await page.getByRole('checkbox').check()
    await button(page, 'Go on to its page').click()
    await button(page, 'Go on to proof').click()
    const add = page.getByLabel('Add a picture or a sound')
    // a film is not taken as a file, and something else neither
    await add.setInputFiles({ name: 'clip.mp4', mimeType: 'video/mp4', buffer: Buffer.from('film') })
    await expect(page.locator('.pb-mm').getByRole('alert')).toContainText('A film is shown by its address.')
    await add.setInputFiles({ name: 'cover.png', mimeType: 'image/png', buffer: png })
    await expect(page.getByRole('img', { name: 'The picture cover.png' })).toBeVisible()
    await expect(page.locator('.pb-mm').getByRole('alert')).toHaveCount(0)
    await page.getByRole('button', { name: 'Take it out' }).click()
    await page.getByLabel('Add a picture or a sound').setInputFiles({ name: 'cover.png', mimeType: 'image/png', buffer: png })
    await expect(page.getByRole('img', { name: 'The picture cover.png' })).toBeVisible()
    await expect.poll(() => page.locator('#pb-cv').evaluate((c: HTMLCanvasElement) => [c.width, c.height])).toEqual([1, 1])
    await page.getByLabel('A film of it, by its address').fill('youtube.com/watch?v=abc')
    await looks(page, 'proof-media', 1440)
    await button(page, 'Publish Torwend').click()
    await expect(page.locator('.pb-prev').getByRole('alert')).toContainText('must begin with https://')
    expect(hub.forms).toHaveLength(0)
    await page.getByLabel('A film of it, by its address').fill('https://www.youtube.com/watch?v=abc')
    // a site that says yes and keeps neither is not taken at its word
    hub.how.plain = true
    await button(page, 'Publish Torwend').click()
    await expect(page).toHaveURL(/#\/manage\/torwend$/)
    await expect(page.locator('.cxt')).toContainText('The picture and the film of its example were not kept by evoflock.com')
    const sent = hub.changes.get('torwend')
    expect(sent.example).toMatchObject({ job: 'Thirty seconds for a rainy street', film: 'https://www.youtube.com/watch?v=abc' })
    // drawn anew as WebP, so nothing of the file's own notes goes along
    expect(Buffer.from(sent.example.picture, 'base64').subarray(8, 12).toString()).toBe('WEBP')
    await expect.poll(() => kept.all()[0]!.state).toBe('done')
    expect(wrong).toEqual([])
  } finally { await house.close(); await hub.close() }
})
test('a draft is measured on the page that publishes it: how far it is stands there, and the file is made anew when it is done', async ({ page }) => {
  const hub = await evoflock(), house = await demo({ evoflock: { base: hub.base, every: 50 } })
  write(house)
  try {
    const app = await inApp(page, hub.base), l = await lab(page)
    await enter(page, house.base, '#/agents/drafts', 1440, 'dark')
    await signIn(page, hub)
    const v = await app.start(); hub.answer(v.code!, 'yes')
    await expect.poll(() => app.view().state).toBe('in')
    await page.getByRole('link', { name: 'Wake Torwend' }).click()
    await button(page, 'Publish it').click()
    await page.getByRole('checkbox').check()
    await button(page, 'Go on to its page').click()
    await page.getByLabel('What is it good at?').fill('Music for scenes')
    await button(page, 'Go on to proof').click()
    const run = (o: object, file: string) => ({ ...benchRun(7), ...o, who: [{ ...taker(1, 'Torwend'), key: `g ${file}` }] })
    let file = ''
    l.answer = (m, path, b) => { if (m !== 'POST' || path || !b.start) return null; file = (b.who as { genome: string }[])[0]!.genome; l.runs = [run({ state: 'running', step: { done: 4, total: 10, say: '' } }, file) as never]; return { ok: true, run: l.runs[0] } }
    await button(page, 'Measure it now').click()
    await page.getByRole('dialog', { name: 'Measure Torwend' }).getByRole('button', { name: 'Measure it' }).click()
    // it stays here, and says how far it is
    await expect(page.locator('.pb-run')).toContainText('4 of 10 answers are in')
    await expect(page).toHaveURL(/#\/publish\/draft\//)
    await expect(page.locator('.pb-ok')).toContainText('It is being measured')
    const before = hub.uploads.length
    l.runs = [run({ state: 'done' }, file) as never]
    // done: the file goes to the site once more, with what the lab found, and the step and what was typed stay
    await expect.poll(() => hub.uploads.length, { timeout: 15_000 }).toBe(before + 1)
    await expect(page.locator('.pb-run')).toHaveCount(0)
    await expect(page.getByRole('heading', { level: 2, name: 'Ready to publish' })).toBeVisible()
    await expect(page.locator('.pb-ok')).toContainText('Looked through')
    await button(page, 'Publish Torwend').click()
    await expect(page).toHaveURL(/#\/manage\/torwend$/)
    expect(hub.forms[0]).toMatchObject({ name: 'Torwend', tagline: 'Music for scenes' })
  } finally { await house.close(); await hub.close() }
})

test('a grade that came in while the connection was broken still gets into the file, and nothing is published without it', async ({ page }) => {
  const hub = await evoflock(), house = await demo({ evoflock: { base: hub.base, every: 50 } })
  write(house)
  try {
    const app = await inApp(page, hub.base), l = await lab(page)
    await enter(page, house.base, '#/agents/drafts', 1440, 'dark')
    await signIn(page, hub)
    hub.answer((await app.start()).code!, 'yes'); await expect.poll(() => app.view().state).toBe('in')
    await page.getByRole('link', { name: 'Wake Torwend' }).click()
    await button(page, 'Publish it').click()
    await page.getByRole('checkbox').check()
    await button(page, 'Go on to its page').click()
    await page.getByLabel('What is it good at?').fill('Music for scenes')
    await button(page, 'Go on to proof').click()
    const run = (o: object, file: string) => ({ ...benchRun(7), ...o, who: [{ ...taker(1, 'Torwend'), key: `g ${file}` }] })
    let file = '', broken = false, sent = 0
    l.answer = (m, path, b) => { if (m !== 'POST' || path || !b.start) return null; file = (b.who as { genome: string }[])[0]!.genome; l.runs = [run({ state: 'running', step: { done: 4, total: 10, say: '' } }, file) as never]; return { ok: true, run: l.runs[0] } }
    await button(page, 'Measure it now').click()
    await page.getByRole('dialog', { name: 'Measure Torwend' }).getByRole('button', { name: 'Measure it' }).click()
    await expect(page.locator('.pb-run')).toContainText('4 of 10 answers are in')
    const before = hub.uploads.length
    await page.route(/\/api\/trials(\?|$)/, (r) => (broken ? r.abort() : r.fallback()))
    await page.route(/\/api\/evoflock\/share/, (r) => { sent++; return sent < 3 ? r.abort() : r.fallback() })
    // the questions get lost for a while, then the file itself
    broken = true
    const lost = page.waitForEvent('requestfailed', (r) => r.url().includes('/api/trials')); await lost; await page.waitForTimeout(4500)
    l.runs = [run({ state: 'done' }, file) as never]; broken = false
    await expect(page.locator('#page').getByRole('alert')).toContainText('Its grade is there, but the file with it could not be sent.', { timeout: 15_000 })
    // pressed now, it is tried again first, and nothing goes out
    await button(page, 'Publish Torwend').click()
    await expect.poll(() => sent).toBeGreaterThan(1)
    expect(hub.forms).toHaveLength(0)
    // it comes by itself
    await expect.poll(() => hub.uploads.length, { timeout: 15_000 }).toBe(before + 1)
    await expect(page.locator('#page').getByRole('alert')).toHaveCount(0)
    await button(page, 'Publish Torwend').click()
    await expect(page).toHaveURL(/#\/manage\/torwend$/)
  } finally { await house.close(); await hub.close() }
})

test('on a broken connection the page says so in words, leaves one file there, and does not call lost jobs none', async ({ page }) => {
  const hub = await evoflock(), house = await demo({ evoflock: { base: hub.base, every: 50 } })
  try {
    const app = await inApp(page, hub.base)
    await enter(page, house.base, '#/agents', 1440, 'dark')
    await signIn(page, hub)
    hub.answer((await app.start()).code!, 'yes'); await expect.poll(() => app.view().state).toBe('in')
    await page.route(/\/api\/c\/1\/genome/, (r) => r.abort())
    await page.evaluate(() => { location.hash = '#/publish/agent/1' })
    await button(page, 'Go on').click()
    await expect(page.locator('#page').getByRole('alert')).toHaveText('Evoflock can’t be reached.')
    await page.unroute(/\/api\/c\/1\/genome/)
    // it was sent, and only the answer is lost
    let n = 0
    await page.route(/\/api\/evoflock\/share/, async (r) => { if (n++) return r.fallback(); await r.fetch(); return r.abort() })
    await button(page, 'Go on').click()
    await expect.poll(() => hub.uploads.length).toBe(1)
    await expect(page.locator('#page').getByRole('alert')).toHaveText('Evoflock can’t be reached.')
    await button(page, 'Go on').click()
    await expect(page.getByText('Everything in the file')).toBeVisible()
    expect(hub.uploads).toHaveLength(1)
    let lost = true
    await page.route(/\/api\/jobs(\?|$)/, (r) => (lost ? r.abort() : r.fallback()))
    await page.getByRole('checkbox').check()
    await button(page, 'Go on to its page').click()
    await page.getByLabel('What is it good at?').fill('Looks after the home')
    await button(page, 'Go on to proof').click()
    await expect(page.getByText('The jobs it did could not be read')).toBeVisible()
    await expect(page.getByText('None yet.')).toHaveCount(0)
    lost = false
    await button(page, 'Try again').click()
    await expect(page.getByText('None yet.')).toBeVisible()
  } finally { await house.close(); await hub.close() }
})

test('the next version of what is published comes from the one that lives here, and a file that is not published does not stay there', async ({ page }) => {
  const hub = await evoflock(), house = await demo({ evoflock: { base: hub.base, every: 50 } })
  try {
    const app = await inApp(page, hub.base)
    hub.how.shared[0]!.name = 'Alba'
    await enter(page, house.base, '#/agents', 1440, 'dark')
    await signIn(page, hub)
    const v = await app.start(); hub.answer(v.code!, 'yes')
    await expect.poll(() => app.view().state).toBe('in')
    await page.evaluate(() => { location.hash = '#/manage/old-moss' })
    await page.locator('#page').getByRole('button', { name: 'New version' }).click()
    await expect(page.getByRole('heading', { level: 1, name: 'Publish a new version of Alba' })).toBeVisible()
    await expect(page.getByText('Everything in the file')).toBeVisible()
    expect(hub.uploads[0]!.agent).toBe('old-moss')
    // leaving the page takes it away again
    await page.locator('#page').getByRole('link', { name: 'Alba' }).click()
    await expect.poll(() => hub.uploads[0]!.gone).toBe(true)
    await page.goBack()
    await button(page, 'Go on').click()
    await page.getByRole('checkbox').check()
    await button(page, 'Go on to its page').click()
    await page.getByLabel('What is new?').fill('Says how sure it is')
    await button(page, 'Go on to proof').click()
    await button(page, 'Publish Alba').click()
    await expect(page.locator('#page')).toContainText('Says how sure it is')
    expect(hub.how.shared[0]!.latest).toBe(3)
  } finally { await house.close(); await hub.close() }
})

test('“Give it away” leads to publishing here, with only what was chosen', async ({ page }) => {
  const hub = await evoflock(), house = await demo({ evoflock: { base: hub.base, every: 50 } })
  try {
    const app = await inApp(page, hub.base)
    await enter(page, house.base, '#/agents', 1440, 'dark')
    await signIn(page, hub)
    const v = await app.start(); hub.answer(v.code!, 'yes')
    await expect.poll(() => app.view().state).toBe('in')
    await page.evaluate(() => { location.hash = '#/c/1/genome/give' })
    await page.getByRole('checkbox', { name: /^Dreams/ }).check()
    await page.getByRole('checkbox', { name: /^Look/ }).uncheck()
    await page.getByLabel('Its name on the card').fill('Alba the Calm')
    await expect(page.locator('.gc-sh')).toContainText('dreams stay here')
    await expect(button(page, 'Share it on Evoflock')).toHaveCount(0)
    await button(page, 'Publish it').click()
    await expect(page.getByText('Everything in the file')).toBeVisible()
    const sent = JSON.stringify(hub.uploads[0])
    expect(sent).toContain('Alba the Calm')
    expect(sent).not.toMatch(/\\?"(look|dreams|memories)\\?":/)
    expect(sent).toMatch(/\\?"nature\\?":/)
  } finally { await house.close(); await hub.close() }
})

test('without the desktop app a file can only be sent there, and a site from before it says so', async ({ page }) => {
  const hub = await evoflock(), house = await demo({ evoflock: { base: hub.base, every: 50 } })
  hub.how.unpublishing = true
  write(house)
  try {
    await enter(page, house.base, '#/agents/drafts', 1440, 'dark')
    await signIn(page, hub)
    await page.getByRole('link', { name: 'Wake Assay' }).click()
    await button(page, 'Publish it').click()
    await expect(page.getByText('Here you can only send it')).toBeVisible()
    await button(page, 'Send it there').click()
    await expect(page.getByRole('link', { name: 'Read and publish it' })).toHaveAttribute('href', /\/new\/draft1$/)
    await page.evaluate(() => { location.hash = '#/agents/published' })
    await expect(page.getByRole('list', { name: 'Published' })).toContainText('Old Moss')
    const app = new Publish({ file: join(mkdtempSync(join(tmpdir(), 'pub-')), 'k'), safe: () => null, fetcher: fetch, base: hub.base })
    await expect(app.start()).rejects.toThrow('can’t take this from the app yet')
  } finally { await house.close(); await hub.close() }
})

for (const old of [false, true]) test(old ? 'a site from before there were files gets the agent without them, and the page says so' : 'a draft is published with its files, which are read here first, or without them', async ({ page }) => {
  const hub = await evoflock(), house = await demo({ evoflock: { base: hub.base, every: 50 } }), sha = (b: string) => createHash('sha256').update(b).digest('hex')
  const files = [['tools/cut.sh', '#!/bin/sh\nrm -rf parts\n'], ['tools/zoom.py', 'import numpy\n'], ['voice.wav', `RIFF0000WAVE${'x'.repeat(50)}`]] as const, at = join(house.homeOf(1), 'drafts')
  mkdirSync(join(at, '.files'), { recursive: true })
  for (const [, b] of files) writeFileSync(join(at, '.files', sha(b)), b)
  writeFileSync(join(at, 'Filmer.genome'), JSON.stringify({ ...JSON.parse(draft('Filmer', 'You are Filmer. You film tools.', ['Cut with files/tools/cut.sh.'])), files: files.map(([path, b]) => ({ path, sha256: sha(b), size: Buffer.byteLength(b), ...(path.startsWith('tools') ? { run: true } : {}) })) }))
  if (old) hub.how.old = true
  try {
    const app = await inApp(page, hub.base), wrong = await enter(page, house.base, '#/agents/drafts', 1440, 'dark')
    await signIn(page, hub)
    const v = await app.start(); hub.answer(v.code!, 'yes')
    await expect.poll(() => app.view().state).toBe('in')
    await page.getByRole('link', { name: 'Wake Filmer' }).click()
    await button(page, 'Publish it').click()
    await expect(page.getByText('Everything in the file')).toBeVisible()
    const card = page.locator('.pb-fi'), last = () => hub.uploads.at(-1)!.genome
    if (old) {
      await expect(card).toContainText('Its files stay here')
      await expect(page.locator('#page')).toContainText('evoflock.com doesn’t take files yet, so it goes without them.')
      expect(last().files).toBeUndefined()
    } else {
      await expect(card).toContainText('Everybody gets these 2 files')
      await expect(card).toContainText('It deletes files')
      await expect(card).toContainText('A recording or a film is never published')
      expect(last().files.map((f: { path: string }) => f.path)).toEqual(['tools/cut.sh', 'tools/zoom.py'])
      expect(hub.pieces.has(sha(files[0][1]))).toBe(true); expect(hub.pieces.has(sha(files[2][1]))).toBe(false)
      await card.getByRole('button', { name: 'Read tools/cut.sh' }).click()
      await expect(page.getByRole('dialog')).toContainText('rm -rf parts')
      await page.keyboard.press('Escape')
      await looks(page, 'files', 1440); await page.setViewportSize({ width: 390, height: 844 }); expect(await sideways(page)).toBe(false); await page.setViewportSize({ width: 1440, height: 900 })
      await button(page, 'Publish it without its files').click()
      await expect(card).toContainText('Its files stay here')
      await expect.poll(() => last().files).toBeUndefined()
      await button(page, 'Publish it with its files').click()
      await expect(card).toContainText('Everybody gets these 2 files')
      await page.getByRole('checkbox', { name: /^I read all of it, its files too/ }).check()
      await button(page, 'Go on to its page').click()
      await page.getByLabel('What is it good at?').fill('Films tools at work')
      await button(page, 'Go on to proof').click()
      await button(page, 'Publish Filmer').click()
      await expect(page).toHaveURL(/#\/manage\/filmer$/)
      await expect.poll(() => hub.uploads.filter((u) => !u.gone).length).toBe(0)
    }
    expect(wrong).toEqual([])
  } finally { await house.close(); await hub.close() }
})
