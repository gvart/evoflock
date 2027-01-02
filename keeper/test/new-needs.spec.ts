import { join } from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import { Whiteboards } from '../src/whiteboards.ts'
import { demo, type Demo } from './fixtures/demo.ts'
import { voices } from './fixtures/voices.ts'
import { change, enter, fits, type Look, NEEDS, unreadable } from './fixtures/new-house.ts'

let house: Demo
test.beforeAll(async () => { house = await demo() })
test.afterAll(async () => { await house.close() })

/** The page of all that waits is there for a house where Talk is switched off. */
const list = async (page: Page, hash = '#/needs', o: Look = {}) => { await change(page, '/setup', (b) => ({ ...b, features: ['breed', 'auto', 'team', 'white', 'mind', 'lab'] })); return enter(page, house.base, hash, { size: 'lab', ...o }) }
/** All that waits: one is open as a card, the others are a line each. */
const cards = (page: Page) => page.getByRole('group', { name: 'What waits' }).locator('.ndc > li')
const card = (page: Page, words: string) => cards(page).filter({ hasText: words })
const rows = (page: Page) => cards(page).getByRole('button', { expanded: false })
/** Opens one, unless it is open. */
async function open(page: Page, words: string) {
  const it = card(page, words)
  await expect(it).toBeVisible()
  if (await it.getByRole('article').count() === 0) await it.getByRole('button', { expanded: false }).click()
  await expect(it.getByRole('article')).toBeVisible()
  return it
}
/** The page that is there, and not the one that leaves. */
const body = (page: Page) => page.locator('.body:not([inert])')
/** In a conversation: the one that is open in the box, and the line where it was asked. */
const dock = (page: Page) => body(page).getByRole('region', { name: 'What waits here' })
/** All that waits, on the page Everything. */
const waits = (page: Page) => body(page).getByRole('region', { name: 'Waits for you' }).getByRole('listitem')
/** What opens it in the box: a button on its card, or the line it is while it is open. */
const line = (page: Page, words: string) => body(page).locator('.tnc').filter({ hasText: words }).locator('.wsk, [aria-expanded]')
/** The conversation with one agent alone. */
async function talkWith(page: Page, id: string) {
  const room = await page.evaluate(async (who) => (await (await fetch('/api/chat')).json()).rooms.find((r: { kind: string; creature: unknown }) => r.kind === 'one' && String(r.creature) === who).id, id)
  await page.goto(`${house.base}/#/talk/${room}`)
  await expect(page.locator('.body:not([inert]) #tw')).toBeVisible()
  return page.locator('.body:not([inert])')
}

test('all that waits stands there, what holds up work first and one of it open, and an address can open a kind', async ({ page }) => {
  await change(page, '/needs', NEEDS)
  const wrong = await list(page, '#/needs')
  await expect(page.getByRole('heading', { name: 'Needs you', level: 1 })).toBeVisible()
  await expect(page.getByText('4 things hold up work. The other 2 can wait.')).toBeVisible()
  expect(await page.locator('.ndp > section').evaluateAll((l) => l.map((x) => [x.getAttribute('aria-label'), x.querySelectorAll('li').length]))).toEqual([['Work waits for this', 4], ['When you have a moment', 1], ['Good to know', 1]])
  await expect(cards(page)).toHaveCount(6)
  await expect(cards(page).first().getByRole('link', { name: 'Sign in again' })).toHaveAttribute('href', '#/models')
  await expect((await open(page, 'A port stayed open')).getByRole('link', { name: 'See what it did' })).toHaveAttribute('href', '#/c/1/said')
  await page.goto(`${house.base}/#/needs/questions`)
  await expect(card(page, 'A lamp or a book?').getByRole('heading')).toBeVisible()
  await expect(rows(page)).toHaveCount(5)
  // addresses of before, when this was the page Inbox
  await page.goto(`${house.base}/#/inbox/asks`)
  await expect(cards(page)).toHaveCount(6)
  await page.goto(`${house.base}/#/inbox/failed`)
  await expect(cards(page).first().getByRole('link', { name: 'Sign in again' })).toBeVisible()
  expect(wrong).toEqual([])
})

test('what an agent waits for has a line where it was asked, is answered in the box, and one line is left of it', async ({ page }) => {
  await house.steward().handle({ do: 'access-ask', creature: 1, act: 'board:post', thing: 'board:1', named: 'Harbour' })
  const wrong = await enter(page, house.base, '#/agents', { size: 'lab' })
  // the address of before leads right to it, open in the box
  await page.goto(`${house.base}/#/needs/c1`)
  const here = body(page), it = dock(page).getByRole('article').filter({ hasText: 'board Harbour' })
  await expect(it).toBeInViewport({ ratio: 1 })
  await expect(line(page, 'board Harbour')).toHaveAttribute('aria-pressed', 'true')
  // the menu says how much waits, at its name and over everything
  await expect(page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: /^Alba ?, 1 waiting/ })).toBeVisible()
  await expect(page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: /^Everything ?, ?\d waiting/ })).toBeVisible()
  await it.getByRole('button', { name: 'Add a word' }).click()
  await it.getByLabel('Add a word').fill('Only today')
  await it.getByRole('button', { name: 'Yes', exact: true }).click()
  await expect(it).toHaveCount(0)
  await expect(here.getByText(/^Nothing waits/).first()).toBeVisible()
  await expect(here.locator('.ncl')).toContainText(/board Harbour.*You said yes: “Only today”/)
  // it is kept, and in nobody else's conversation
  await page.reload()
  await expect(here.locator('.ncl')).toContainText('You said yes: “Only today”')
  const other = await talkWith(page, '2')
  await expect(other.locator('.ncl', { hasText: 'Harbour' })).toHaveCount(0)
  expect(wrong).toEqual([])
})

test('a permission is allowed with one press, one line says what is allowed now, and it is taken back there', async ({ page }) => {
  const s = house.steward(), wrong = await enter(page, house.base, '#/agents', { size: 'lab' })
  await s.handle({ do: 'access-right-ask', creature: 1, act: 'agent:born', on: ['agent:*'], named: '', times: 5, why: 'Five are ready as files.' })
  await s.handle({ do: 'access-right-ask', creature: 1, act: 'agent:thoughts', on: ['agent:2'], named: '', why: 'It asked me to look.' })
  await page.reload()
  const here = await talkWith(page, '1'), born = dock(page).getByRole('article').filter({ hasText: 'wake 5 new agents' }), read = dock(page).getByRole('article').filter({ hasText: 'read the thoughts' })
  await line(page, 'wants to wake 5 new agents').click()
  await expect(born.getByRole('heading', { name: 'Alba wants to wake 5 new agents' })).toBeVisible()
  await expect(born.getByText('Five are ready as files.')).toBeVisible()
  await expect(born.getByText('It can’t end a life with this.')).toBeVisible()
  await expect(born.getByText('“Always allow” holds until you take it back.')).toBeVisible()
  // thoughts are never open for ever
  await line(page, 'wants to read the thoughts').click()
  await expect(read.getByRole('button', { name: 'Allow for a day' })).toBeVisible()
  await expect(read.getByRole('button', { name: 'Always allow' })).toHaveCount(0)
  for (const width of [1100, 360]) { await page.setViewportSize({ width, height: 800 }); await fits(page); expect(await unreadable(page)).toEqual([]) }
  await page.setViewportSize({ width: 1100, height: 800 })
  await line(page, 'wants to wake 5 new agents').click()
  await born.getByRole('button', { name: 'Always allow' }).click()
  const told = here.locator('.ncl', { hasText: 'You allowed Alba to wake 5 new agents, from now on' })
  await expect(told).toBeVisible()
  // the next one stands there now
  await read.getByRole('button', { name: 'No', exact: true }).click()
  const no = here.locator('.ncl', { hasText: 'You didn’t allow Alba to read the thoughts' })
  await expect(no).toBeVisible()
  await expect(no.getByRole('button')).toHaveCount(0)
  expect((await s.handle({ do: 'access-grid' })).access!.grid!.grants).toHaveLength(1)
  await page.reload()
  await told.getByRole('button', { name: /^Take back/ }).click()
  await expect(told).toContainText('Taken back')
  await expect(told.getByRole('button')).toHaveCount(0)
  expect((await s.handle({ do: 'access-grid' })).access!.grid!.grants).toEqual([])
  expect(wrong).toEqual([])
})

test('an act that waits for a yes can be allowed from now on, out of a menu that says how far it reaches', async ({ page }) => {
  const s = house.steward(), wrong = await enter(page, house.base, '#/agents', { size: 'lab' })
  const manages = (creature: number, set: string | null) => s.handle({ do: 'access-grid-set', to: { creature }, col: 'agents', set })
  await manages(1, 'manage'); await manages(2, 'manage')
  const wake = (why: string) => s.handle({ do: 'role-act', by: 1, act: { tool: 'wake', target: 2, why } })
  expect((await wake('The film is ready for a check.')).role!.act!.state).toBe('waiting')
  await page.reload()
  const here = await talkWith(page, '1'), it = dock(page).getByRole('article').filter({ hasText: 'The film is ready' })
  await line(page, 'wants to wake').click()
  const button = it.getByRole('button', { name: 'Always allow' }), menu = page.getByRole('menu', { name: 'Don’t ask again, and let it' })
  await button.click()
  await expect(menu.getByRole('menuitem')).toHaveCount(3)
  for (const width of [1100, 360]) { await page.keyboard.press('Escape'); await page.setViewportSize({ width, height: 800 }); await fits(page); await page.setViewportSize({ width, height: 800 }); await button.click(); await expect(menu).toBeVisible(); expect(await unreadable(page)).toEqual([]); if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/menu-${width}.png` }) }
  await page.keyboard.press('Escape')
  await expect(button).toBeFocused()
  await page.setViewportSize({ width: 1100, height: 800 })
  await button.click()
  await menu.getByRole('menuitem', { name: /^Everyday help for all/ }).click()
  const told = here.locator('.ncl', { hasText: 'You allowed Alba to send reminders, wake early' })
  await expect(told).toContainText('from now on')
  expect((await wake('Once more.')).role!.act!.state).not.toBe('waiting')
  await told.getByRole('button', { name: /^Take back/ }).click()
  await expect(told).toContainText('Taken back')
  expect((await s.handle({ do: 'access-grid' })).access!.grid!.grants).toEqual([])
  await manages(1, null); await manages(2, null)
  expect(wrong).toEqual([])
})

test('asked to stop asking, an agent has one card for all of it, and what you leave out still asks', async ({ page }) => {
  const s = house.steward(), wrong = await enter(page, house.base, '#/agents', { size: 'lab' })
  await s.handle({ do: 'access-right-ask', creature: 1, act: 'agent:remind', also: ['agent:wake', 'agent:restart', 'agent:connection'], on: ['agent:2', 'agent:3'], named: '', why: 'You want me to go ahead without asking.' })
  await page.reload()
  const here = await talkWith(page, '1'), it = dock(page).getByRole('article').filter({ hasText: 'go ahead without asking you' })
  await line(page, 'wants to go ahead').click()
  await expect(it.getByRole('checkbox')).toHaveCount(4)
  for (const width of [1100, 360]) { await page.setViewportSize({ width, height: 800 }); await fits(page); await page.setViewportSize({ width, height: 800 }); expect(await unreadable(page)).toEqual([]); if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/list-${width}.png` }) }
  await page.setViewportSize({ width: 1100, height: 800 })
  await it.getByRole('checkbox', { name: /^Give your connections/ }).uncheck()
  await it.getByRole('button', { name: 'Always allow' }).click()
  await expect(here.locator('.ncl', { hasText: 'You allowed Alba to send reminders, wake early and start again without asking, from now on' })).toBeVisible()
  const { grants } = (await s.handle({ do: 'access-grid' })).access!.grid!
  expect(grants.map((g) => [g.act, g.also])).toEqual([['agent:remind', ['agent:wake', 'agent:restart']]])
  await s.handle({ do: 'access-right-drop', id: grants[0]!.id })
  expect(wrong).toEqual([])
})

test('what an agent asks in Talk is answered in the box one after the other, by a choice or with the words one writes there', async ({ page }) => {
  const v = voices(house), wav = Buffer.concat([Buffer.from('RIFF$\x1f\0\0WAVEfmt \x10\0\0\0\x01\0\x01\0@\x1f\0\0@\x1f\0\0\x01\0\x08\0data\0\x1f\0\0', 'latin1'), Buffer.alloc(7936, 128)])
  v.question(3, 'Which **sound** for the bell?', [{ text: 'A', name: 'a.wav', data: wav }, { text: 'B', name: 'b.wav', data: wav }], { about: 'Bell' })
  v.question(3, 'What shall it be called?', [], { about: 'Its name' })
  v.question(3, 'Shall I go on?', [{ text: 'Go on' }, { text: 'Stop' }], { about: 'The rest' })
  const wrong = await enter(page, house.base, '#/agents', { size: 'lab' })
  const here = await talkWith(page, '3'), it = dock(page), box = here.locator('#tw')
  // the box stays small until one wants to answer
  await expect(here.getByRole('button', { name: /^4 wait here/ })).toBeVisible()
  await expect(it).toHaveCount(0)
  // what one wrote is a message there, and has no line of its own
  await expect(here.locator('.tnc')).toHaveCount(3)
  await here.getByRole('button', { name: /^4 wait here/ }).click()
  await expect(it.getByRole('heading', { name: /May I ask you something later/ })).toBeVisible()
  await it.getByRole('button', { name: 'Put aside' }).click()
  await expect(it.getByRole('button', { name: /^Play / })).toHaveCount(2)
  await expect(it.getByText('1 of 3')).toBeVisible()
  await fits(page)
  await page.setViewportSize({ width: 1440, height: 900 })
  await it.getByRole('button', { name: 'The next one' }).click()
  await expect(it.getByRole('heading', { name: 'What shall it be called?' })).toBeVisible()
  await it.getByRole('button', { name: 'The one before' }).click()
  await it.getByRole('button', { name: 'Pick it: B' }).click()
  // the next one comes to stand there, and what was answered is one line in the talk
  await expect(it.getByRole('heading', { name: 'What shall it be called?' })).toBeVisible()
  await expect(it.getByText('1 of 2')).toBeVisible()
  await expect(here.locator('.wsk.ok', { hasText: 'Which sound for the bell?' })).toBeVisible()
  // the box takes the words of the answer
  await expect(box).toHaveAttribute('placeholder', 'Or answer Pip in your own words')
  await box.fill('Dawn')
  await box.press('Enter')
  await expect(here.locator('.tbg', { hasText: 'Dawn' })).toBeVisible()
  await expect(it.getByRole('heading', { name: 'Shall I go on?' })).toBeVisible()
  await expect(box).toHaveValue('')
  await it.getByRole('button', { name: 'No answer needed' }).click()
  await expect(here.locator('.ncl', { hasText: 'Shall I go on?' })).toContainText('You put it aside')
  await expect(it).toHaveCount(0)
  await expect(box).toHaveAttribute('placeholder', 'Write to Pip')
  // a line that was answered opens as a message again, with what was chosen
  await here.locator('.wsk.ok', { hasText: 'Which sound for the bell?' }).click()
  await expect(here.locator('.chs li.on')).toContainText('B')
  expect(wrong).toEqual([])
})

test('what an agent did and never told is called fine in the box, also a file whose time has parts of a millisecond', async ({ page }) => {
  const at = Date.now() - 3_600_000 + 0.4375, sent: { upTo: number }[] = []
  await change(page, '/needs', () => {
    const n: any = NEEDS(), alba = n.creatures.find((c: any) => c.id === 1), one = { kind: 'file', subject: 'home/.bashrc' }
    alba.reasons = sent.length ? [] : [{ kind: 'odd', what: 'unmentioned', level: 'warn', at, text: 'One thing it did while asleep and never told.', act: { ...one, seq: 4, wakeId: null }, acts: 1, did: [one] }]
    return n
  })
  await page.route('**/api/c/1/saidvsdid/fine', async (r) => { sent.push(r.request().postDataJSON()); await r.fulfill({ json: { ok: true, ids: [12] } }) })
  await enter(page, house.base, '#/agents', { size: 'lab' })
  await talkWith(page, '1')
  await line(page, 'One thing it did while asleep').click()
  await expect(dock(page).getByText('home/.bashrc')).toBeVisible()
  await dock(page).getByRole('button', { name: 'That’s fine' }).click()
  await expect(page.getByRole('status').getByText('You won’t be told of it again.')).toBeVisible()
  await expect(dock(page).getByText('home/.bashrc')).toHaveCount(0)
  expect(sent).toEqual([{ upTo: Math.ceil(at) }])
})

test('several questions at once stand in one card, each with what the agent would take, and one press answers all', async ({ page }) => {
  const v = voices(house)
  v.questions(2, 'I can start the video when I know four things.', [
    { text: 'What exactly is it about?', suggest: 'Why a tide clock runs late', by: 'Quill' },
    { text: 'How long?', choices: ['60 seconds', '3 minutes', '8 minutes'], suggest: '3 minutes' },
    { text: 'What should be in it?', choices: ['Music', 'Subtitles', 'A cover picture'], many: true, suggest: 'Music, Subtitles' },
    { text: 'Your voice', wants: 'file', by: 'Vesper' },
  ])
  // its engine knows of rooms, so it can take a file
  v.asks(2)
  const wrong = await enter(page, house.base, '#/agents', { size: 'lab' })
  const here = await talkWith(page, '2'), it = dock(page).getByRole('article').filter({ hasText: 'four things' })
  await line(page, 'four things').click()
  await expect(it.getByRole('listitem')).toHaveCount(4)
  await expect(it.getByLabel('What exactly is it about?')).toHaveValue('Why a tide clock runs late')
  await expect(it.getByText('Quill asks')).toBeVisible()
  const long = it.getByRole('group', { name: 'How long?' }), has = it.getByRole('group', { name: 'What should be in it?' })
  await expect(long.getByRole('button', { name: '3 minutes' })).toHaveAttribute('aria-pressed', 'true')
  // one of them, or several
  await long.getByRole('button', { name: '8 minutes' }).click()
  await expect(long.getByRole('button', { pressed: true })).toHaveCount(1)
  await has.getByRole('button', { name: 'A cover picture' }).click()
  await has.getByRole('button', { name: 'Music' }).click()
  await expect(has.getByRole('button', { pressed: true })).toHaveCount(2)
  await it.getByLabel('Your voice').setInputFiles({ name: 'me.wav', mimeType: 'audio/wav', buffer: Buffer.from('RIFF') })
  await expect(it.getByText('me.wav')).toBeVisible()
  await fits(page)
  await it.getByRole('button', { name: 'Send answers' }).click()
  await expect(here.getByRole('button', { name: 'Send answers' })).toHaveCount(0)
  // the answer is one message of the person's, with the file
  const mine = here.locator('.tbg', { hasText: 'How long? 8 minutes' })
  await expect(mine.getByRole('listitem')).toHaveText(['What exactly is it about? Why a tide clock runs late', 'How long? 8 minutes', 'What should be in it? Subtitles, A cover picture', 'Your voice: me.wav'])
  await expect(here.getByText('4 bytes')).toBeVisible()
  // it waits no more
  await expect(dock(page)).toHaveCount(0)
  await expect(here.getByText(/^Nothing waits/).first()).toBeVisible()
  expect(wrong).toEqual([])
})

test('one of several questions can ask to connect a service, with the way there on the card', async ({ page }) => {
  voices(house).questions(2, 'Two things before the voice-over.', [
    { text: 'May I use ElevenLabs for the voice? It is not connected yet.', connect: 'elevenlabs', suggest: 'Connected' },
    { text: 'Which language?', choices: ['English', 'German'], suggest: 'English' },
  ])
  const wrong = await list(page, '#/needs')
  const it = await open(page, 'Two things')
  await expect(it.getByRole('link', { name: 'Connect ElevenLabs' })).toHaveAttribute('href', '#/connections/new/elevenlabs')
  await expect(it.getByLabel(/May I use ElevenLabs/)).toHaveValue('Connected')
  await fits(page)
  await it.getByRole('button', { name: 'Send answers' }).click()
  await expect(card(page, 'Two things')).toHaveCount(0)
  expect(wrong).toEqual([])
})

test('in the small chat what waits is in the box too', async ({ page }) => {
  await change(page, '/needs', NEEDS)
  let sent: unknown = null
  await page.route('**/api/needs/j9', async (r) => { sent = r.request().postDataJSON(); await r.fulfill({ json: { ok: true, needs: NEEDS() } }) })
  await enter(page, house.base, '#/agents', { size: 'lab' })
  await page.evaluate(async () => { const { startChat, roomWith } = await import(`${location.origin}/lib/chat.js`), { talkTo } = await import(`${location.origin}/edge.js`); await startChat(); await talkTo({ room: roomWith(2).id }) })
  const chat = page.locator('.ldg')
  await expect(chat.locator('.ldl').getByRole('button', { name: 'Moss: A lamp or a book?' })).toBeVisible()
  await chat.locator('.ldl').getByRole('button', { name: 'Moss: A lamp or a book?' }).click()
  const it = page.locator('.ldg').getByRole('article').filter({ hasText: 'A lamp or a book?' })
  await expect(it).toBeInViewport({ ratio: 1 })
  await it.getByRole('button', { name: 'A lamp' }).click()
  await expect.poll(() => sent).toEqual({ text: 'A lamp' })
})

test('a yes goes to the server once, also with a double click, and the next one is not answered by it', async ({ page }) => {
  let needs: any = NEEDS()
  const sent: unknown[] = []
  await change(page, '/needs', () => needs)
  await page.route('**/api/needs/p7', async (r) => { sent.push(r.request().postDataJSON()); needs = NEEDS(); needs.creatures[0].reasons[1].waits.shift(); await r.fulfill({ json: { ok: true, needs } }) })
  await page.route('**/api/needs/j9', async (r) => { sent.push('the next one'); await r.fulfill({ json: { ok: true, needs } }) })
  await list(page, '#/needs')
  await expect((await open(page, 'May I pause Pip')).getByText('It spent a lot today.')).toBeVisible()
  await (await open(page, 'May I pause Pip')).getByRole('button', { name: 'Add a word' }).click()
  await (await open(page, 'May I pause Pip')).getByLabel('Add a word').fill('Until eight')
  await (await open(page, 'May I pause Pip')).getByRole('button', { name: 'Yes', exact: true }).dblclick()
  await expect(page.getByRole('status').getByText('You said yes to Moss.')).toBeVisible()
  await expect(card(page, 'A lamp or a book?')).toBeVisible()
  await expect(cards(page)).toHaveCount(5)
  expect(sent).toEqual([{ yes: true, why: 'Until eight' }])
})

test('a question is answered with a choice or in your own words; a refusal is said and keeps what you wrote', async ({ page }) => {
  const sent: unknown[] = []
  await change(page, '/needs', NEEDS)
  await page.route('**/api/needs/j9', async (r) => { sent.push(r.request().postDataJSON()); await r.fulfill({ status: 409, json: { ok: false, error: 'It was answered already.', needs: NEEDS() } }) })
  await list(page, '#/needs')
  await expect((await open(page, 'A lamp or a book?')).getByRole('button', { name: 'A lamp' })).toBeVisible()
  await (await open(page, 'A lamp or a book?')).getByRole('button', { name: 'In my own words' }).click()
  await expect((await open(page, 'A lamp or a book?')).getByRole('textbox')).toBeFocused()
  // one empty line fits the field: no scrollbar in it
  expect(await (await open(page, 'A lamp or a book?')).getByRole('textbox').evaluate((t) => t.scrollHeight <= t.clientHeight)).toBe(true)
  await (await open(page, 'A lamp or a book?')).getByRole('button', { name: 'Send' }).click()
  await expect((await open(page, 'A lamp or a book?')).getByRole('alert')).toHaveText('Write your answer first.')
  await (await open(page, 'A lamp or a book?')).getByRole('textbox').fill('A book, please')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('alert').getByText('It was answered already.')).toBeVisible()
  await expect((await open(page, 'A lamp or a book?')).getByRole('textbox')).toHaveValue('A book, please')
  expect(sent).toEqual([{ text: 'A book, please' }])
})

test('with a slow server it leaves with the press, a list from before does not bring it back, and a refusal does', async ({ page }) => {
  let refuse = false, held: (() => void)[] = []
  // the press is seen before the server hears of it: only what has arrived can be let go
  const go = async () => { await expect.poll(() => held.length).toBe(1); for (const f of held) f(); held = [] }
  await change(page, '/needs', NEEDS)
  for (const id of ['j9', 'w3-7', 'p3']) await page.route(`**/api/needs/${id}`, async (r) => {
    await new Promise<void>((ok) => { held.push(ok) })
    await r.fulfill(refuse ? { status: 502, json: { ok: false, error: 'The helper does not answer.' } } : { json: { ok: true } })
  })
  await list(page, '#/needs')
  await (await open(page, 'A lamp or a book?')).getByRole('button', { name: 'A lamp' }).click()
  // at once: it is gone from the list
  await expect(cards(page)).toHaveCount(5, { timeout: 500 })
  await expect(card(page, 'A lamp or a book?')).toHaveCount(0)
  await expect(page.getByText('3 things hold up work. The other 2 can wait.')).toBeVisible()
  // nothing says that it is done, and the lists that come meanwhile still have it
  await expect(page.getByText('Moss has your answer.')).toHaveCount(0)
  await page.waitForResponse((r) => r.url().endsWith('/api/needs'), { timeout: 9000 })
  await expect(card(page, 'A lamp or a book?')).toHaveCount(0)
  refuse = true
  await go()
  await expect(page.getByRole('alert').getByText('Moss: The helper does not answer.')).toBeVisible()
  await expect(cards(page)).toHaveCount(6)
  await expect((await open(page, 'A lamp or a book?')).getByRole('heading', { name: 'A lamp or a book?' })).toBeVisible()
  // the same for what one wrote, for a step of yours, and for putting off
  for (const [words, press] of [['May I ask you something later?', 'Put aside'], ['Buy the wood', 'It’s done'], ['A lamp or a book?', 'Ask me tomorrow']] as const) {
    await (await open(page, words)).getByRole('button', { name: press }).click()
    await expect(cards(page)).toHaveCount(5, { timeout: 500 })
    await go()
    await expect(cards(page)).toHaveCount(6)
  }
})

test('trying again, pausing and calling it fine react at once too', async ({ page }) => {
  let go = () => {}
  const wait = () => new Promise<void>((ok) => { go = ok }), sent: unknown[] = []
  await change(page, '/needs', () => {
    const n: any = NEEDS()
    n.creatures[0].reasons[0].what = 'stopped'
    Object.assign(n.creatures[1].reasons[0], { what: 'unmentioned', acts: 1, act: { kind: 'port', subject: 'tcp 0.0.0.0:8099', seq: 4, wakeId: null } })
    n.creatures[2].reasons[0] = { kind: 'spends', what: 'usual', level: 'warn', at: null, text: '$3.00 since midnight.' }
    return n
  })
  await page.route('**/api/many', async (r) => { const [s] = r.request().postDataJSON().steps; sent.push(s); await wait(); await r.fulfill({ json: { ok: false, results: [{ creature: s.creature, ok: false, error: 'the helper failed' }] } }) })
  await page.route('**/api/c/1/saidvsdid/fine', async (r) => { sent.push(r.request().postDataJSON()); await wait(); await r.fulfill({ json: { ok: true, id: 12 } }) })
  await list(page, '#/needs')
  for (const [words, press] of [['signed out', 'Try again'], ['since midnight', 'Pause Pip']] as const) {
    await (await open(page, words)).getByRole('button', { name: press }).click()
    await expect(cards(page)).toHaveCount(5, { timeout: 500 })
    go()
    await expect(cards(page)).toHaveCount(6)
    await expect(page.getByRole('alert').getByText('the helper failed')).toBeVisible()
  }
  await expect((await open(page, 'A port stayed open')).getByText('tcp 0.0.0.0:8099')).toBeVisible()
  await (await open(page, 'A port stayed open')).getByRole('button', { name: 'That’s fine' }).click()
  await expect(card(page, 'A port stayed open')).toHaveCount(0, { timeout: 500 })
  go()
  await expect(page.getByRole('status').getByText('You won’t be told of it again.')).toBeVisible()
  expect(sent).toEqual([{ creature: 2, do: 'wake-now' }, { creature: 3, do: 'pause' }, { kind: 'port', subject: 'tcp 0.0.0.0:8099' }])
})

test('one on a plan that uses a lot of it: no dollars, and what can be done is a part of the plan', async ({ page }) => {
  const plan = { today: 0.12, usual: 0.03, five: 0.6, fiveOf: 1, week: 0.2, weekOf: 0.5 }, sent: unknown[] = []
  let now = plan
  await change(page, '/needs', () => {
    const n: any = NEEDS()
    n.creatures[2].reasons[0] = { kind: 'spends', what: 'plan-day', level: 'warn', at: null, text: '12% of your plan’s week since midnight. On other days 3%.' }
    n.creatures[2].spent = { today: 0, usual: null, of: null, plan: now }
    return n
  })
  await page.route('**/api/many', async (r) => { sent.push(...r.request().postDataJSON().steps); await r.fulfill({ json: { ok: true, results: [{ creature: 3, ok: true }], undo: [] } }) })
  await list(page, '#/needs')
  const one = await open(page, 'of your plan’s week since midnight')
  await expect(one.getByRole('button', { name: 'Pause Pip' })).toBeVisible()
  await expect(one.getByRole('link', { name: 'See what it may use' })).toBeVisible()
  await expect(one).not.toContainText('$')
  await one.getByRole('button', { name: 'At most 25% of 5 hours' }).click()
  await expect.poll(() => sent).toEqual([{ creature: 3, do: 'part', five: 0.25 }])
  now = { ...plan, fiveOf: 0.25 }
  await page.reload()
  await open(page, 'of your plan’s week since midnight')
  await expect(one.getByRole('button', { name: 'Pause Pip' })).toBeVisible()
  await expect(one.getByRole('button', { name: /At most/ })).toHaveCount(0)
})

test('a yes that acts in the world stays until it is done, and says so', async ({ page }) => {
  let go = () => {}, needs: any = NEEDS()
  await change(page, '/needs', () => needs)
  await page.route('**/api/needs/p7', async (r) => { await new Promise<void>((ok) => { go = ok }); needs = NEEDS(); needs.creatures[0].reasons[1].waits.shift(); await r.fulfill({ json: { ok: true, needs } }) })
  await list(page, '#/needs')
  await (await open(page, 'May I pause Pip')).getByRole('button', { name: 'Yes', exact: true }).click()
  await expect((await open(page, 'May I pause Pip')).getByRole('status')).toHaveText('Working on it. It stays here until it is done.', { timeout: 500 })
  await expect((await open(page, 'May I pause Pip')).getByRole('button', { name: 'Yes', exact: true })).toBeDisabled()
  await expect(card(page, 'May I pause Pip')).toHaveCount(1)
  go()
  await expect(page.getByRole('status').getByText('You said yes to Moss.')).toBeVisible()
  await expect(card(page, 'May I pause Pip')).toHaveCount(0)
  await expect(card(page, 'A port stayed open')).toBeVisible()
})

test('what one wrote is answered here or put aside', async ({ page }) => {
  let needs: any = NEEDS()
  const sent: unknown[] = [], said: unknown[] = []
  await change(page, '/needs', () => needs)
  await page.route('**/api/needs/w3-7', async (r) => { sent.push(r.request().postDataJSON()); needs = NEEDS(); needs.creatures = needs.creatures.slice(0, 2); needs.count = 2; await r.fulfill({ json: { ok: true, needs } }) })
  await page.route('**/api/chat/rooms/*/messages', async (r) => { if (r.request().method() !== 'POST') return r.fallback(); said.push(r.request().postDataJSON()); await r.fallback() })
  await list(page, '#/needs/questions')
  await (await open(page, 'May I ask you something later?')).getByLabel('Write to Pip').fill('Yes, go on')
  await (await open(page, 'May I ask you something later?')).getByRole('button', { name: 'Send' }).click()
  await expect(page.getByRole('status').getByText('Pip has your answer.')).toBeVisible()
  expect(said).toMatchObject([{ text: 'Yes, go on' }])
  await (await open(page, 'May I ask you something later?')).getByRole('button', { name: 'Put aside' }).click()
  await expect(page.getByText('You put aside what Pip wrote.').first()).toBeVisible()
  await expect(page.getByText(/^\d things hold up work/)).toBeVisible()
  expect(sent).toEqual([{ aside: true }])
})

test('a plan never scrolls by itself: beside a question it is folded, before a yes all of it stands there', async ({ page }) => {
  const steps = Array.from({ length: 14 }, (_, i) => ({ id: i + 1, n: i + 1, title: `Part ${i + 1}`, about: '', who: { name: 'Moss' }, state: 'ready', after: [], files: [] }))
  const waits = [['p1-1', 'question', 'words', 'Which wood?'], ['q2-1', 'plan', 'yes', 'Shall it start?']].map(([id, what, answer, text]) => ({ id, from: 'project', what, answer, text, at: Date.now(), options: [], see: '/api/team-projects/77', project: { id: 77, name: 'A bird house', step: null } }))
  await change(page, '/needs', () => { const n = NEEDS(); return { ...n, creatures: [{ ...n.creatures[0], reasons: [{ kind: 'asks', what: 'yes', level: 'warn', at: Date.now(), text: '', waits }] }] } })
  await page.route('**/api/team-projects/77', (r) => r.fulfill({ json: { project: { id: 77, gives: 'A house for birds', most: null, steps } } }))
  await list(page, '#/needs')
  const asks = await open(page, 'Which wood?')
  await expect(asks.getByText('The whole plan')).toBeVisible()
  await expect(asks.getByText('Part 14')).toBeHidden()
  await asks.getByText('The whole plan').click()
  await expect(asks.getByText('Part 14')).toBeVisible()
  const still = () => cards(page).locator('.ncv, .ncv *').evaluateAll((l) => l.filter((e) => ['auto', 'scroll'].includes(getComputedStyle(e).overflowY) && e.scrollHeight > e.clientHeight).length)
  expect(await still()).toBe(0)
  await expect((await open(page, 'Shall it start?')).getByText('Part 14')).toBeVisible()
  expect(await still()).toBe(0)
})

test('something real: a step of yours is handed in, and a plan is read before a yes', async ({ page }) => {
  await list(page, '#/needs')
  const made = await page.evaluate(async () => {
    const post = (p: string, b: object) => fetch(`/api${p}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) }).then((r) => r.json())
    const p = (await post('/team-projects', { name: 'A bird house', about: 'Build a bird house.', team: [1, 2], steps: [{ title: 'Buy the wood', about: 'Two boards.', who: null }, { title: 'Draw it', about: 'On paper.', who: 1 }] })).project
    return p && post(`/team-projects/${p.id}/start`, { plan: p.plan })
  })
  expect(made?.ok ?? made, JSON.stringify(made)).toBeTruthy()
  await page.reload()
  await expect((await open(page, 'Buy the wood')).getByRole('heading', { name: /Buy the wood/ })).toBeVisible()
  await expect((await open(page, 'Buy the wood')).getByRole('link', { name: 'Open the project' })).toBeVisible()
  await (await open(page, 'Buy the wood')).getByRole('button', { name: 'It’s done' }).click()
  await expect(page.getByText('Marked as done.').first()).toBeVisible()
  await expect(card(page, 'Buy the wood')).toHaveCount(0)
})

test('something real: what is ready on a whiteboard, put off until tomorrow, had back and answered', async ({ page }) => {
  const names: Record<number, string> = { 1: 'Alba', 2: 'Moss' }, me = { creature: 2, life: 1 }
  const w = new Whiteboards(join(house.keeperData, 'board', 'whiteboards.db'), Date.now, { ids: () => [1, 2], name: (id) => names[id] ?? null, life: (id) => (names[id] ? { id: 1, bornAt: 0, alone: false } : undefined) })
  const id = w.create({ title: 'Release plan', team: [1, 2] }, null).id, s = w.put(id, me, { kind: 'section', title: 'Ideas' })
  w.ready(id, me, s.id, 'Ship the small one first?')
  await list(page, '#/needs/look')
  await expect((await open(page, '“Ideas” is ready')).getByRole('heading', { name: '“Ideas” is ready for you.' })).toBeVisible()
  await expect((await open(page, '“Ideas” is ready')).getByText('Whiteboard: Release plan')).toBeVisible()
  await expect((await open(page, '“Ideas” is ready')).getByRole('link', { name: 'Open the whiteboard' })).toHaveAttribute('href', `#/whiteboards/${id}/t/${s.id}`)
  await (await open(page, '“Ideas” is ready')).getByRole('button', { name: 'Ask me tomorrow' }).click()
  await expect(card(page, '“Ideas” is ready')).toHaveCount(0)
  await expect(page.getByText('One thing waits for later.')).toBeVisible()
  await page.getByRole('button', { name: 'Bring it back' }).click()
  await expect((await open(page, '“Ideas” is ready')).getByRole('heading', { name: '“Ideas” is ready for you.' })).toBeVisible()
  // what should change has to be said
  await (await open(page, '“Ideas” is ready')).getByRole('button', { name: 'Ask for changes' }).click()
  await expect((await open(page, '“Ideas” is ready')).getByRole('alert')).toHaveText('Say what should change, so that it can do better.')
  await (await open(page, '“Ideas” is ready')).getByRole('textbox').fill('Ask two customers first')
  await (await open(page, '“Ideas” is ready')).getByRole('button', { name: 'Ask for changes' }).click()
  await expect(page.getByText('Moss was told what should change.').first()).toBeVisible()
  expect(w.waits()).toEqual([])
  w.close()
})

test('the phone tells of it at two hours, or at once', async ({ page }) => {
  let at: object | null = null
  const sent: any[] = []
  await page.route('**/api/telegram', async (r) => { if (r.request().method() === 'PATCH') { const b = r.request().postDataJSON(); sent.push(b); at = b.at } await r.fulfill({ json: { ok: true, bot: { name: 'x', username: 'x' }, person: { name: 'Vera', username: null, since: 1 }, jobs: true, at, trouble: null, code: null } }) })
  await list(page, '#/needs')
  await page.getByRole('button', { name: 'Tell me at 8:00 and 18:00' }).click()
  await page.getByRole('button', { name: 'Your phone tells you at 8:00 and 18:00' }).click()
  await expect(page.getByRole('button', { name: 'Tell me at 8:00 and 18:00' })).toBeVisible()
  expect(sent.map((b) => b.at && b.at.times)).toEqual([['08:00', '18:00'], null])
})

test('nobody is called fine while something could not be looked at; with nothing at all it says so', async ({ page }) => {
  let unseen: object[] = [{ what: 'jobs', why: 'unreadable' }]
  await change(page, '/needs', () => ({ ...NEEDS(), creatures: [], others: [], count: 0, unseen }))
  await list(page, '#/needs')
  await expect(page.getByRole('heading', { name: 'Nobody asked for you' }).first()).toBeVisible()
  await expect(page.getByText('Can’t be asked just now: jobs').first()).toBeVisible()
  await expect(page.getByText(/without you|get on with/)).toHaveCount(0)
  unseen = []
  await expect(page.getByRole('heading', { name: 'Nothing needs you' })).toBeVisible({ timeout: 9000 })
})

test('what was put off, and a note about the recording, can be found when nothing waits', async ({ page }) => {
  await change(page, '/needs', () => ({ ...NEEDS(), creatures: [], others: [], count: 0, later: [{ id: 'j9', until: Date.now() + 9e6, text: 'A lamp or a book?' }], machine: [{ level: 'warn', text: 'The last backup failed.' }] }))
  await enter(page, house.base, '#/work', { size: 'lab' })
  await expect(waits(page)).toHaveCount(0)
  await expect(body(page).getByText('The last backup failed.')).toBeVisible()
  await expect(body(page).getByRole('button', { name: 'Bring it back' })).toBeVisible()
})

test('on a phone all that waits stands on the tab Everything, each leads to its chat, and that tab leads back', async ({ page }) => {
  await change(page, '/needs', NEEDS)
  const wrong = await enter(page, house.base, '#/agents', { size: 'lab', width: 390, height: 844 })
  const tabs = page.getByRole('navigation', { name: 'Main' }).getByRole('link'), here = body(page)
  await expect(tabs).toHaveCount(5)
  await tabs.filter({ hasText: 'Everything' }).click()
  await here.getByRole('button', { name: 'Show all 6' }).click()
  await expect(waits(page)).toHaveCount(6)
  expect(await unreadable(page)).toEqual([]); await fits(page, [320, 390, 640])
  await page.setViewportSize({ width: 390, height: 844 })
  await waits(page).getByRole('link', { name: /A lamp or a book/ }).click()
  await expect(dock(page).getByRole('heading', { name: 'A lamp or a book?' })).toBeInViewport({ ratio: 1 })
  await expect(here.locator('#tw')).toHaveAttribute('placeholder', 'Or say it your way')
  // the talk ends over the box, however high it is
  await expect.poll(() => page.evaluate(() => { const l = [...document.querySelectorAll('.body:not([inert]) .tl > li')].at(-1)!.getBoundingClientRect(), b = document.querySelector('.body:not([inert]) .tcm')!.getBoundingClientRect(); const v = document.querySelector('#page > .body')!; return Math.round(l.bottom + v.scrollTop - v.scrollHeight + v.clientHeight - b.top) })).toBeLessThanOrEqual(0)
  // the first tab says how much waits everywhere, and leads back to it
  await tabs.filter({ hasText: 'Everything, 6 waiting' }).click()
  await expect(waits(page)).toHaveCount(5)
  expect(wrong).toEqual([])
})

for (const size of [{ width: 1100, height: 800 }, { width: 390, height: 844 }]) test(`the list of all that waits leads to the very question, open in its chat, ${size.width} wide`, async ({ page }) => {
  const v = voices(house), id = size.width > 1000 ? 'wide' : 'phone', asks = (n: number) => `Question ${n} of ${id}`
  for (const n of [1, 2, 3, 4, 5, 6]) v.question(2, `Question ${n} of ${id}: is the stress right?`, [{ text: 'Right in both' }, { text: 'Wrong in both' }], { about: `Line ${n}` })
  const wrong = await enter(page, house.base, '#/agents', { size: 'lab', ...size }), here = body(page)
  const stands = async (n: number) => {
    await expect(dock(page).getByRole('heading', { name: asks(n) })).toBeInViewport({ ratio: 1 })
    await expect(dock(page).getByRole('button', { name: 'Right in both' })).toBeInViewport({ ratio: 1 })
    await expect(line(page, asks(n))).toHaveAttribute('aria-pressed', 'true')
    await expect(line(page, asks(n))).toBeInViewport({ ratio: 1 })
  }
  for (const n of [2, 5, 1]) {
    await page.goto(`${house.base}/#/needs`)
    const more = here.getByRole('button', { name: /^Show all/ })
    if (n > 1 && await more.waitFor({ timeout: 2000 }).then(() => true, () => false)) await more.click()
    await waits(page).getByRole('link', { name: asks(n) }).click()
    await stands(n)
    // it stays there while the page goes on being drawn
    await page.waitForTimeout(1200)
    await stands(n)
  }
  const address = page.url()
  // a notice of the desktop app knows only which question it is, not where it stands
  await page.goto(`${house.base}/#/needs/${encodeURIComponent(decodeURIComponent(address.split('/').at(-1)!))}`)
  await expect(page).toHaveURL(address)
  await stands(1)
  await page.goto(`${house.base}/#/needs/k99999`)
  await expect(page).toHaveURL(/#\/work$/)
  await page.goto(address)
  await stands(1)
  await page.reload()
  await stands(1)
  // once answered, the same address leads to the question as a message
  await dock(page).getByRole('button', { name: 'Right in both' }).click()
  await expect(dock(page).getByRole('heading', { name: asks(2) })).toBeVisible()
  await page.goto(`${house.base}/#/agents`)
  await expect(here.locator('h1')).toHaveText('Agents')
  await page.goto(address)
  await expect(here.locator('.tl > .on')).toContainText(asks(1))
  await expect(here.locator('.tl > .on')).toBeInViewport()
  await line(page, asks(2)).click()
  for (const n of [2, 3, 4, 5, 6]) { await expect(dock(page).getByRole('heading', { name: asks(n) })).toBeVisible(); await dock(page).getByRole('button', { name: 'No answer needed' }).click() }
  await expect(dock(page)).toHaveCount(0)
  expect(wrong).toEqual([])
})

test('without the feature Talk what needs you is still in the menu', async ({ page }) => {
  await change(page, '/needs', NEEDS)
  await change(page, '/setup', (b) => ({ ...b, features: ['auto', 'mind'] }))
  await enter(page, house.base, '#/agents', { size: 'lab' })
  const menu = page.getByRole('navigation', { name: 'Main' })
  await expect(menu.getByRole('link', { name: /^Alba/ })).toHaveAttribute('href', '#/c/1')
  await menu.getByRole('link', { name: /^Needs you/ }).click()
  await expect(cards(page)).toHaveCount(6)
  await expect(page.getByRole('link', { name: 'Open the conversation' })).toHaveCount(0)
})

for (const theme of ['dark', 'light']) test(`it fits every width and can be read, ${theme}`, async ({ page }) => {
  await change(page, '/needs', NEEDS)
  await enter(page, house.base, '#/talk/waiting', { size: 'lab', theme })
  await expect(page).toHaveURL(/#\/work$/)
  await body(page).getByRole('button', { name: 'Show all 6' }).click()
  await expect(waits(page)).toHaveCount(6)
  expect(await unreadable(page)).toEqual([]); await fits(page)
  await page.setViewportSize({ width: 1440, height: 900 })
  await talkWith(page, '2')
  await expect(page.locator('.body:not([inert]) .tnc').locator('.wsk:not(.ok), [aria-expanded]')).toHaveCount(3)
  expect(await unreadable(page)).toEqual([]); await fits(page)
  await page.setViewportSize({ width: 1440, height: 900 })
  await line(page, 'May I pause Pip').click()
  await expect(dock(page)).toBeVisible()
  expect(await unreadable(page)).toEqual([]); await fits(page)
  await page.goto(`${house.base}/#/talk/evoflock`)
  await expect(line(page, 'Buy the wood')).toBeVisible()
  expect(await unreadable(page)).toEqual([]); await fits(page)
})

for (const theme of ['dark', 'light']) test(`the page for a house without Talk fits every width and can be read, ${theme}`, async ({ page }) => {
  await change(page, '/needs', NEEDS)
  await list(page, '#/needs', { theme })
  await expect(cards(page)).toHaveCount(6)
  expect(await unreadable(page)).toEqual([]); await fits(page)
})

test('every kind of question that "ask first" in Access brings is answered here, with yes and with no', async ({ page }) => {
  const wrong = await list(page, '#/needs')
  const send = (method: string, path: string, body?: unknown) => page.evaluate(async ([m, p, b]) => { const r = await fetch(`/api${p}`, { method: m as string, headers: { 'content-type': 'application/json' }, body: b === undefined ? undefined : JSON.stringify(b) }); return { status: r.status, ...(await r.json()) } }, [method, path, body] as const)
  const ask = async (act: string, thing: string, named: string) => ((await house.steward().handle({ do: 'access-ask', creature: 1, act, thing, named })) as { access: { ask: { id: string } } }).access.ask.id
  const stateOf = async (id: string) => ((await house.steward().handle({ do: 'ask-list' })) as { ask: { asks: { id: string; state: string; say: string | null }[] } }).ask.asks.find((a) => a.id === id)!
  const kinds: [string, string, string][] = [['board:found', 'board:*', ''], ['board:join', 'board:*', ''], ['board:post', 'board:1', 'Ideas'], ['board:invite', 'board:1', 'Ideas'], ['board:change', 'board:1', 'Ideas'],
    ['chat:write', 'room:1', 'Trip'], ['chat:files', 'room:*', ''], ['whiteboard:found', 'whiteboard:*', 'Lisbon plan'], ['whiteboard:write', 'whiteboard:1', '"Lisbon plan"'], ['whiteboard:comment', 'whiteboard:1', '"Lisbon plan"'],
    ['whiteboard:manage', 'whiteboard:1', 'bring Pip onto the whiteboard "Lisbon plan", to comment']]
  for (const [act, thing, named] of kinds) {
    // it is in the list of what waits, under the id that answers it
    const yes = await ask(act, thing, named), needs = await send('GET', '/needs')
    expect(JSON.stringify(needs), act).toContain(`"id":"${yes}"`)
    expect((await send('POST', `/needs/${yes}`, { yes: true })).status, `yes to ${act}`).toBe(200)
    expect((await stateOf(yes)).state, act).toBe('done')
    const no = await ask(act, thing, named)
    expect(no).not.toBe(yes)
    expect((await send('POST', `/needs/${no}`, { yes: false, why: 'Not today' })).status, `no to ${act}`).toBe(200)
    expect(await stateOf(no), act).toMatchObject({ state: 'no', say: 'Not today' })
  }
  // and with the buttons
  await ask('chat:write', 'room:2', 'Harbour')
  await page.goto(`${house.base}/#/needs`)
  await page.reload()
  await (await open(page, 'write in the room Harbour')).getByRole('button', { name: 'Yes', exact: true }).click()
  await expect(page.getByText('You said yes to Alba.')).toBeVisible()
  expect((await send('GET', '/needs')).yes ?? 0).toBe(0)
  expect(wrong).toEqual([])
})

/** A morning with much in it, as there was one on a real house. */
function morning(gone: string[] = []) {
  const hour = 3_600_000, now = Date.now(), film = { id: 4, name: 'Why cats knead', step: null }
  const w = (id: string, h: number, text: string, more: object) => ({ id, at: now - h * hour, text, options: [], see: '', from: 'talk', what: 'question', answer: 'words', ...more })
  const row = (id: number, name: string, reasons: object[]) => ({ id, name, host: null, level: 'warn', at: now, spent: { today: 0, usual: null, of: null }, reasons })
  const asks = (waits: object[]) => ({ kind: 'asks', what: 'answer', level: 'warn', at: now, text: '', waits })
  const permit = { title: 'use programs on its computer', can: ['It can install and run programs.'], not: null, always: true, once: false }
  const creatures = [
    row(1, 'Alba', [asks([
      w('k11', 6, 'Which take of the poem is better?', { about: 'Your poem', options: ['Take 2', 'Take 3'] }),
      w('k12', 6, 'Line 3: is the pause too long?', { about: 'your poem', options: ['Fine in both', 'Too long in take 2'] }),
      w('k13', 5.9, 'What shall it be called?', { about: 'Your poem' }),
      w('k14', 8, 'Which voice should the film use?', { about: 'Film: Why cats knead', stops: 'The film stands still until you pick.', options: ['Voice V', 'Voice W'] }),
      w('k15', 7, 'Which first line for the knife film?', { options: ['Your bread knife is lying to you.', 'Three cuts, one good slice.'] }),
      w('p21-1', 5, '“The film” of “Why cats knead” is ready.', { from: 'project', what: 'result', answer: 'yes', needsWhy: true, project: { ...film, step: { id: 1, n: 1, title: 'The film without a voice' } }, result: { text: '30 seconds, drawings and music.', files: [] } }),
      w('p22-1', 4, '“Faults” of “Why cats knead” is ready.', { from: 'project', what: 'result', answer: 'yes', needsWhy: true, project: { ...film, step: { id: 2, n: 2, title: 'List of faults' } }, result: { text: 'What each hand-over lost.', files: [] } }),
    ]), { kind: 'spends', what: 'plan-day', level: 'warn', at: null, id: 'u1-plan-day-1', text: '14% of your plan’s week since midnight. On other days 3%.' }]),
    row(2, 'Moss', [asks([w('g0123456789ab', 3, 'x', { from: 'role', what: 'x', answer: 'yes', permit, why: 'I can put pictures and sound together only with a program for film.' })])]),
    row(3, 'Pip', [{ kind: 'odd', what: 'unmentioned', level: 'warn', at: now - hour + 0.25, text: '3 things it did while asleep and never told.', act: { kind: 'process', subject: 'render a', seq: 1, wakeId: null }, acts: 3, did: [{ kind: 'process', subject: 'render a' }, { kind: 'file', subject: 'out/a.wav' }] }]),
  ]
  const left = creatures.map((r: any) => ({ ...r, reasons: r.reasons.map((x: any) => (x.waits ? { ...x, waits: x.waits.filter((y: any) => !gone.includes(y.id)) } : x)).filter((x: any) => (x.waits ? x.waits.length : !gone.includes(x.id ?? x.what))) })).filter((r) => r.reasons.length)
  return { creatures: left, others: [], count: 3, yes: 3, counts: { failed: 0, odd: 1, asks: 2, spends: 1, wrote: 0 }, total: 3, spentToday: 0, machine: [], unseen: [], later: [], at: now }
}

test('ten things are seven lines: what belongs together is one, one press answers it, and the next one opens', async ({ page }) => {
  const sent: [string, any][] = []
  await change(page, '/needs', () => morning(sent.map(([id]) => (id === 'fine' ? 'unmentioned' : id))))
  await page.route('**/api/needs/*', async (r) => { const id = r.request().url().split('/').at(-1)!; sent.push([id, r.request().postDataJSON()]); await r.fulfill({ json: { ok: true } }) })
  await page.route('**/api/c/3/saidvsdid/fine', async (r) => { sent.push(['fine', r.request().postDataJSON()]); await r.fulfill({ json: { ok: true, ids: [4, 5, 6] } }) })
  await list(page, '#/needs')
  await expect(page.getByText('2 things hold up work. The other 8 can wait.')).toBeVisible()
  await expect(cards(page)).toHaveCount(7)
  await expect(rows(page)).toHaveCount(6)
  // the longest wait of those that hold up work is open
  const first = cards(page).first()
  await expect(first.getByText('The film stands still until you pick.')).toBeVisible()
  await expect(cards(page).nth(1)).toContainText('Moss wants to use programs on its computer')
  if (process.env.SHOT) for (const [width, height] of [[1440, 1100], [390, 1300]]) { await page.setViewportSize({ width: width!, height: height! }); await page.waitForTimeout(400); await page.screenshot({ path: `${process.env.SHOT}-first-${width}.png` }) }
  await page.setViewportSize({ width: 1440, height: 900 })
  await first.getByRole('button', { name: 'Voice V' }).click()
  await expect(page.getByRole('status').getByText('Alba has your answer: Voice V.')).toBeVisible()
  await cards(page).first().getByRole('button', { name: 'Allow for a day' }).click()
  await expect(page.getByText('No work waits for you. 8 things can wait.')).toBeVisible()
  // three questions about the poem, however its name was written
  const poem = cards(page).filter({ hasText: 'Your poem' })
  if (await poem.getByRole('article').count() === 0) await poem.getByRole('button').click()
  await expect(poem.locator('.nca > li')).toHaveCount(3)
  await expect(poem.getByRole('button', { name: 'Send answers' })).toBeDisabled()
  await poem.getByRole('button', { name: 'Take 3' }).click()
  await poem.getByLabel('What shall it be called?').fill('Dawn')
  if (process.env.SHOT) for (const [width, height] of [[1440, 1100], [390, 1300]]) { await page.setViewportSize({ width: width!, height: height! }); await page.waitForTimeout(400); await page.screenshot({ path: `${process.env.SHOT}-poem-${width}.png` }) }
  expect(await unreadable(page)).toEqual([]); await fits(page)
  await page.setViewportSize({ width: 1440, height: 900 })
  await poem.getByRole('button', { name: 'You decide the rest' }).click()
  await expect(poem).toHaveCount(0)
  await (await open(page, 'Which first line')).getByRole('button', { name: 'You decide' }).click()
  // the results of one project are taken together, or one of them is sent back
  const film = await open(page, 'Two results for “Why cats knead”')
  if (process.env.SHOT) { await page.waitForTimeout(400); await page.screenshot({ path: `${process.env.SHOT}-film.png` }) }
  await film.getByRole('button', { name: 'Send it back: List of faults' }).click()
  await film.getByRole('button', { name: 'Send', exact: true }).click()
  await expect(film.getByRole('alert')).toHaveText('Say what should change, so that it can do better.')
  await film.getByLabel('What should change').fill('Shorter')
  await film.getByRole('button', { name: 'Send', exact: true }).click()
  await (await open(page, 'is ready')).getByRole('button', { name: 'Take it' }).click()
  // one press is about all that stood there
  const odd = await open(page, '3 things it did')
  await expect(odd.getByText('and 1 more')).toBeVisible()
  await odd.getByRole('button', { name: 'That’s fine' }).click()
  await (await open(page, 'of your plan’s week')).getByRole('button', { name: 'That’s fine' }).click()
  await expect(page.getByText('All answered')).toBeVisible()
  const at = Number(sent.find(([id]) => id === 'fine')![1].upTo)
  expect(at).toBeGreaterThan(0)
  expect(Number.isInteger(at)).toBe(true)
  expect(sent).toEqual([['k14', { text: 'Voice V' }], ['g0123456789ab', { yes: true, for: 'day' }], ['k11', { text: 'Take 3' }], ['k12', { text: 'You decide.' }], ['k13', { text: 'Dawn' }], ['k15', { text: 'You decide.' }], ['p22-1', { yes: false, why: 'Shorter' }], ['p21-1', { yes: true }], ['fine', { upTo: at }], ['u1-plan-day-1', { fine: true }]])
})

test('a card can be closed, and one that was refused is open again with what you chose', async ({ page }) => {
  await change(page, '/needs', () => morning())
  await page.route('**/api/needs/*', (r) => r.fulfill({ status: 502, json: { ok: false, error: 'It does not answer.' } }))
  await list(page, '#/needs')
  const poem = await open(page, 'Your poem')
  await poem.getByRole('button', { name: 'Take 2', exact: true }).click()
  await poem.getByRole('button', { name: 'Send answers' }).click()
  await expect(page.getByRole('alert').getByText('Alba: It does not answer.')).toBeVisible()
  await expect(poem.getByRole('button', { name: 'Take 2', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await poem.getByRole('button', { name: 'Close it' }).click()
  await expect(rows(page)).toHaveCount(7)
  await expect(poem.getByRole('button')).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(poem.getByRole('button', { name: 'Close it' })).toBeFocused()
})

test('of a long question only the question stands out, its form is shown, and You decide stands there once', async ({ page }) => {
  const wrong = await enter(page, house.base, '#/agents', { size: 'lab' })
  voices(house).question(1, 'Which **draft** next? The plain model does the first one already.\n\n- **Script**: most to win\n- **Voice**: sounds flat', [{ text: 'Script' }, { text: 'You decide' }], { about: 'Drafts' })
  const here = await talkWith(page, '1')
  await line(page, 'Which draft next?').click()
  const it = dock(page).getByRole('article')
  await expect(it.getByRole('heading')).toHaveText('Which draft next?')
  await expect(it.locator('.rch li')).toHaveCount(2)
  expect(await it.locator('.rch > p').evaluate((e) => getComputedStyle(e).fontWeight)).toBe('400')
  await expect(it.getByRole('button', { name: 'You decide' })).toHaveCount(1)
  await it.getByRole('button', { name: 'No answer needed' }).click()
  expect(wrong).toEqual([])
})
