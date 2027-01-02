// A project's Overview and board: tickets in the column of what they are, moved by hand where that means something, one ticket
// with its words and comments, and an Overview that its person and the team arrange.
import { expect, test, type Page } from '@playwright/test'
import { demo, type Demo } from './fixtures/demo.ts'
import { api, enter, open, sound } from './fixtures/team-pages.ts'
import { workIn } from './fixtures/work.ts'

let house: Demo, work: ReturnType<typeof workIn>, id = 0, room = 0
const at = (more = '') => `#/projects/${id}${more}`
const get = async (page: Page) => (await api(page, `/team-projects/${id}`)).project
const column = (page: Page, name: string) => page.getByRole('region', { name: new RegExp(`^${name}, `) })
const choose = async (page: Page, name: string, option: string) => { await page.getByRole('combobox', { name: new RegExp(`^${name}`) }).click(); await page.getByRole('option', { name: option, exact: true }).click() }
test.beforeAll(async () => {
  house = await demo(); work = workIn(house)
  const P = work.projects
  id = P.create({ name: 'Tide clock film', about: 'A film about a tide clock', team: [1, 2, 3], lead: 1, most: 10 }).id
  work.step(1, 'plan', { project: id, gives: 'A film of six minutes', steps: [{ title: 'Write the script', who: 'Alba', after: [] }, { title: 'Record the voice', who: 'Moss', after: [1] }, { title: 'Find the music', who: 'Pip', after: [] }, { title: 'Cut the film', who: 'Alba', after: [2, 3] }] })
  P.start(id); room = P.get(id).room!
  const sid = (n: number) => P.get(id).steps.find((s) => s.n === n)!.id
  work.step(1, 'take', { project: id, step: 1 }); work.step(1, 'progress', { project: id, step: 1, done: 2, of: 5, text: 'scenes' })
  P.stepChange(id, sid(1), { priority: 'high' }); P.comment(id, sid(1), { text: 'Open on the harbour at low tide.' }); work.step(1, 'comment', { project: id, step: 1, text: 'I have that shot from Tuesday.' })
})
test.afterAll(async () => { await house.close() })

test('the board: tickets stand where their work is, dragging one into work begins it, and what only the work can do is said', async ({ page }) => {
  const wrong = await enter(house, page, at('/board'), { width: 1440, height: 900 })
  await expect(page.getByRole('region')).toHaveCount(4)
  const doing = column(page, 'In progress'), todo = column(page, 'To do')
  const script = doing.getByRole('link', { name: /^TIDE-1, Write the script, Alba/ })
  await expect(script).toContainText('Soon')
  await expect(script).toContainText('2 comments')
  await expect(script.getByRole('img', { name: '2 of 5 done' })).toBeVisible()
  await expect(todo.getByRole('link')).toHaveCount(3)
  // the music rests on nothing: into work, and Pip is woken for it
  await todo.getByRole('listitem').filter({ hasText: 'Find the music' }).dragTo(doing)
  await expect(page.getByText('Pip begins with “Find the music” now.')).toBeVisible()
  await expect(doing.getByRole('link', { name: /Find the music/ })).toBeVisible()
  expect((await get(page)).steps[2]).toMatchObject({ column: 'doing', state: 'ready' })
  // a ticket somebody is at is not done by moving it
  await doing.getByRole('listitem').filter({ hasText: 'Write the script' }).dragTo(column(page, 'Done'))
  await expect(page.getByText(/done when Alba hands it in/)).toBeVisible()
  await expect(doing.getByRole('link', { name: /Write the script/ })).toBeVisible()
  // by keyboard, on the board itself: Shift with an arrow moves the ticket in focus one column, and the focus stays on it
  await doing.getByRole('link', { name: /Find the music/ }).focus()
  await page.keyboard.press('Shift+ArrowLeft')
  await expect(todo.getByRole('link', { name: /Find the music/ })).toBeFocused()
  await page.keyboard.press('Shift+ArrowRight')
  await expect(doing.getByRole('link', { name: /Find the music/ })).toBeFocused()
  expect((await get(page)).steps[2]).toMatchObject({ column: 'doing', state: 'ready' })
  await expect(page.getByText('With a ticket in focus, Shift and ← or → moves it one column.')).toBeVisible()
  // only one's own
  await choose(page, 'Whose tickets', 'Moss')
  await expect(page.getByRole('region').getByRole('link')).toHaveText([/Record the voice/])
  await choose(page, 'Whose tickets', 'Everybody')
  // a new one, for oneself
  await page.getByRole('link', { name: 'New ticket' }).click()
  await expect(page).toHaveURL(new RegExp(`${at('/board/new')}$`))
  await page.getByLabel('What is to do').fill('Choose the thumbnail')
  await page.getByLabel('What matters in it').fill('Three tries, I pick one.')
  await choose(page, 'Who does it', 'You')
  await choose(page, 'How soon', 'Later')
  await page.getByRole('button', { name: 'Add it' }).click()
  await expect(page.getByText('TIDE-5 is on the board.')).toBeVisible()
  await expect(page).toHaveURL(new RegExp(`${at('/board')}$`))
  const mine = column(page, 'To do').getByRole('link', { name: /^TIDE-5, Choose the thumbnail, you/ })
  await expect(mine).toContainText('Your turn')
  await expect(mine).toContainText('Later')
  // the home's no to a move is said in words, and the browser notes it
  expect(wrong.filter((x) => !/409/.test(x))).toEqual([])
})

test('one ticket: what it is about, what was written on it, how soon, where it stands, and ways to share it', async ({ page }) => {
  const wrong = await enter(house, page, at('/board'), { width: 1440, height: 900 })
  await column(page, 'In progress').getByRole('link', { name: /Write the script/ }).click()
  const p = await get(page), s = p.steps[0]
  await expect(page).toHaveURL(new RegExp(`${at(`/board/${s.id}`)}$`))
  await expect(page.getByRole('heading', { name: 'Write the script', level: 1 })).toBeVisible()
  await expect(page.getByRole('article')).toContainText('TIDE-1, Tide clock film')
  const notes = page.getByRole('region', { name: 'Comments' })
  await expect(notes.getByRole('listitem')).toHaveText([/^You.*Open on the harbour at low tide\.$/, /^Alba.*I have that shot from Tuesday\.$/])
  // words of one's own
  await page.getByRole('button', { name: 'Say what matters in it' }).click()
  await page.getByLabel('What matters in it').fill('Six minutes. It opens on the **moon**.')
  await page.getByRole('button', { name: 'Keep it' }).click()
  await expect(page.getByRole('article').locator('strong')).toHaveText('moon')
  // a comment: whoever does it is told
  await notes.getByLabel('Write on this ticket').fill('And end on the clock.')
  await notes.getByRole('button', { name: 'Write it' }).click()
  await expect(notes.getByRole('listitem')).toHaveCount(3)
  await expect(notes.getByLabel('Write on this ticket')).toHaveValue('')
  expect((await get(page)).steps[0].comments.at(-1)).toMatchObject({ who: null, text: 'And end on the clock.' })
  // how soon, and a move that only the work can make
  await choose(page, 'How soon', 'As it comes')
  await expect.poll(async () => (await get(page)).steps[0].priority).toBe(null)
  await choose(page, 'Column', 'To do')
  await expect(page.getByText(/Alba is at it now/)).toBeVisible()
  // into the chat of the project: written into the box, not sent
  await page.getByRole('button', { name: 'Into the project’s chat' }).click()
  await expect(page).toHaveURL(new RegExp(`#/talk/${room}$`))
  await expect(page.locator('.body:not([inert]) #tw')).toHaveValue('TIDE-1 “Write the script”')
  await open(page, at('/board/99999'))
  await expect(page.getByRole('heading', { name: 'There is no such ticket' })).toBeVisible()
  expect(wrong.filter((x) => !/409/.test(x))).toEqual([])
})

test('the Overview: numbers held against something, panels, arranged by hand, and a change of an agent that can be undone', async ({ page }) => {
  const wrong = await enter(house, page, at(), { width: 1440, height: 900 })
  await expect(page.locator('.k-fig > span')).toHaveText(['Done in 7 days', 'Time for a ticket', 'Sent back in 7 days', 'Of your subscription’s week'])
  await expect(page.locator('.k-fig').first()).toContainText('it began today')
  await expect(page.getByRole('region', { name: 'The board' })).toContainText('In progress')
  await expect(page.getByRole('region', { name: 'The team' }).getByRole('listitem')).toHaveText([/^Alba Leads/, /^Moss/, /^Pip/])
  // what waits is answered right here: the ticket of one's own from the test before
  const waits = page.getByRole('group', { name: 'Waits for you' })
  await expect(waits).toContainText('Your turn: Choose the thumbnail')
  await waits.getByRole('button', { name: 'It is done' }).click()
  await expect(page.getByRole('region', { name: 'Waits for you' })).toContainText('Nothing waits for you')
  await expect(page.getByRole('region', { name: 'What happened' }).getByRole('listitem').first()).toBeVisible()
  // arranged by hand: a number less, a panel more, and a note
  await page.getByRole('button', { name: 'Arrange' }).click()
  await expect(page.getByRole('button', { name: 'Keep it' })).toBeDisabled()
  await page.getByRole('button', { name: 'Sent back in 7 days: take away' }).click()
  await choose(page, 'Add a number', 'Open tickets')
  await choose(page, 'Add a panel to column 1', 'Tickets of Moss')
  await choose(page, 'Add a panel to column 3', 'Note')
  await page.getByLabel('The words of the note').fill('The film goes out on **Friday**.')
  await page.getByRole('button', { name: 'The team: up' }).isDisabled()
  // by dragging too: a number before another, a panel into another column and back before another panel
  const fig = (t: string) => page.locator('.poe').filter({ hasText: t }), names = page.locator('.pon_.ed .k-fig > span'), bar = (t: string) => page.locator('.pox > .pot_').filter({ hasText: t })
  await fig('Of your subscription’s week').dragTo(fig('Time for a ticket'))
  await expect(names).toHaveText(['Done in 7 days', 'Of your subscription’s week', 'Time for a ticket', 'Open tickets'])
  await fig('Time for a ticket').dragTo(fig('Of your subscription’s week'))
  await expect(names).toHaveText(['Done in 7 days', 'Time for a ticket', 'Of your subscription’s week', 'Open tickets'])
  await bar('The team').dragTo(page.getByRole('group', { name: 'Column 1 of 3' }).getByRole('combobox'))
  await expect(page.getByRole('group', { name: 'Column 1 of 3' }).locator('.pox b').last()).toHaveText('The team')
  await bar('The team').dragTo(page.getByLabel('The words of the note'))
  await expect(page.getByRole('group', { name: 'Column 3 of 3' }).locator('.pox b')).toHaveText(['At work now', 'The team', 'Note'])
  await page.getByRole('button', { name: 'At work now: take away' }).click()
  await page.getByRole('button', { name: 'Keep it' }).click()
  await expect(page.getByText('The Overview is arranged.')).toBeVisible()
  await expect(page.locator('.k-fig > span')).toHaveText(['Done in 7 days', 'Time for a ticket', 'Of your subscription’s week', 'Open tickets'])
  await expect(page.getByRole('region', { name: 'Tickets of Moss' }).getByRole('link', { name: 'Record the voice' })).toBeVisible()
  await expect(page.getByRole('region', { name: 'Note' }).locator('strong')).toHaveText('Friday')
  await expect(page.getByRole('region', { name: 'At work now' })).toHaveCount(0)
  expect((await get(page)).overview).toMatchObject({ own: true, by: null, numbers: ['done', 'pace', 'plan', 'open'] })
  // one of the team arranges it: the page says who, and it can be taken back
  work.step(2, 'overview', { project: (work.projects.seenBy({ creature: 2, life: 1 })!.projects as { project: number; name: string }[]).find((x) => x.name === 'Tide clock film')!.project, overview: { numbers: ['waiting', 'open'] } })
  await page.reload()
  const by = page.getByRole('region', { name: 'Moss arranged this page' })
  await expect(by).toBeVisible()
  await expect(page.locator('.k-fig > span')).toHaveText(['Wait for you', 'Open tickets'])
  await by.getByRole('button', { name: 'Ask me first' }).click()
  await expect(page.getByText('The team asks you before it arranges this page.')).toBeVisible()
  await expect(by.getByRole('button', { name: 'Ask me first' })).toHaveCount(0)
  await by.getByRole('button', { name: 'Undo' }).click()
  await expect(page.getByText('The page is as it was before.')).toBeVisible()
  await expect(page.locator('.k-fig > span')).toHaveText(['Done in 7 days', 'Time for a ticket', 'Of your subscription’s week', 'Open tickets'])
  await expect(by).toHaveCount(0)
  // asked first, one of the team only suggests: the page says what would differ, and stays until a yes
  const suggest = async () => { work.step(2, 'overview', { project: (work.projects.seenBy({ creature: 2, life: 1 })!.projects as { project: number; name: string }[]).find((x) => x.name === 'Tide clock film')!.project, overview: { numbers: ['open', 'came'] } }); await page.reload() }
  await suggest()
  const wants = page.getByRole('region', { name: 'Moss suggests another Overview' })
  await expect(wants).toContainText('It adds “Came in, 7 days”, and takes away “Done in 7 days”, “Time for a ticket”, “Of your subscription’s week”.')
  await expect(page.locator('.k-fig > span')).toHaveText(['Done in 7 days', 'Time for a ticket', 'Of your subscription’s week', 'Open tickets'])
  await wants.getByRole('button', { name: 'No, keep mine' }).click()
  await expect(page.getByText('The page stays as it is.')).toBeVisible()
  await expect(wants).toHaveCount(0)
  await suggest()
  await wants.getByRole('button', { name: 'Take it' }).click()
  await expect(page.locator('.k-fig > span')).toHaveText(['Open tickets', 'Came in, 7 days'])
  await expect(wants).toHaveCount(0)
  await by.getByRole('button', { name: 'Undo' }).click()
  await expect(page.locator('.k-fig > span')).toHaveText(['Done in 7 days', 'Time for a ticket', 'Of your subscription’s week', 'Open tickets'])
  // this layout for every project: then "back" leads to that one, and Evoflock's comes back for all with one press
  await page.getByRole('button', { name: 'Arrange' }).click()
  await page.getByRole('button', { name: 'Use for all my projects' }).click()
  await expect(page.getByText(/Every project without a layout of its own shows this one now/)).toBeVisible()
  expect((await get(page)).overview).toMatchObject({ own: true, all: true })
  await page.getByRole('button', { name: 'Arrange' }).click()
  await page.getByRole('button', { name: 'Back to the layout of all projects' }).click()
  await expect(page.getByText('It is the layout of all your projects again.')).toBeVisible()
  await expect(page.locator('.k-fig > span')).toHaveText(['Done in 7 days', 'Time for a ticket', 'Of your subscription’s week', 'Open tickets'])
  await expect(page.getByRole('region', { name: 'Note' })).toHaveCount(0)
  expect((await get(page)).overview).toMatchObject({ own: false, all: true })
  // and the layout the home brings
  await page.getByRole('button', { name: 'Arrange' }).click()
  await page.getByRole('button', { name: 'Evoflock’s layout for all again' }).click()
  await expect(page.locator('.k-fig > span')).toHaveText(['Done in 7 days', 'Time for a ticket', 'Sent back in 7 days', 'Of your subscription’s week'])
  expect((await get(page)).overview.own).toBe(false)
  expect(wrong).toEqual([])
})

test('in a conversation a ticket that is named is a card, and "#" offers the tickets to name', async ({ page }) => {
  const wrong = await enter(house, page, `#/talk/${room}`, { width: 1440, height: 900 })
  const box = page.locator('.body:not([inert]) #tw'), s = (await get(page)).steps[1]
  // above the conversation: how the project stands, and the way to its board
  const strip = page.getByRole('group', { name: 'How Tide clock film stands' })
  await expect(strip).toContainText(/\d of 5 tickets done/)
  await expect(strip.getByRole('link', { name: 'Board' })).toHaveAttribute('href', at('/board'))
  await box.fill('Can we hear #voi')
  const offered = page.getByRole('group', { name: 'Tickets to name' })
  await expect(offered.getByRole('button')).toHaveText([/^TIDE-2Record the voice(?!Tide clock)/])
  await offered.getByRole('button').click()
  await expect(box).toHaveValue('Can we hear TIDE-2 ')
  await expect(offered).toHaveCount(0)
  // by keyboard too, in the middle of what is written
  await box.fill('See  today'); await box.evaluate((t: HTMLTextAreaElement) => t.setSelectionRange(4, 4))
  await box.pressSequentially('#'); await box.press('ArrowDown'); await box.press('Enter')
  await expect(box).toHaveValue(/^See TIDE-\d today$/)
  await box.fill('Can we hear TIDE-2 ')
  await box.pressSequentially('before Friday?')
  await page.keyboard.press('Enter')
  const card = page.getByRole('link', { name: /^TIDE-2, Record the voice, / })
  await expect(card).toContainText('Moss')
  await expect(card).toContainText('TIDE-2, Tide clock film')
  await card.click()
  await expect(page).toHaveURL(new RegExp(`${at(`/board/${s.id}`)}$`))
  await expect(page.getByRole('heading', { name: 'Record the voice', level: 1 })).toBeVisible()
  // what was said is made a ticket, and one is back in the conversation then
  await open(page, `#/talk/${room}`)
  await box.fill('Put captions under the film. Half of them watch without sound.'); await box.press('Enter')
  const last = page.locator('.fc8')
  await expect(last).toContainText('Put captions')
  await last.getByRole('button', { name: 'More' }).click()
  await page.getByRole('button', { name: 'Make it a ticket' }).click()
  await expect(page.getByLabel('What is to do')).toHaveValue('Put captions under the film')
  await expect(page.getByLabel('What matters in it')).toHaveValue('Put captions under the film. Half of them watch without sound.')
  await page.getByRole('button', { name: 'Add it' }).click()
  await expect(page).toHaveURL(new RegExp(`#/talk/${room}$`))
  await expect(page.getByText(/^TIDE-\d+ is on the board\.$/)).toBeVisible()
  expect((await get(page)).steps.at(-1)).toMatchObject({ title: 'Put captions under the film' })
  // switched off in the app's settings, a chat shows the words as they are: no card, no strip, nothing after #
  await open(page, '#/app')
  await page.getByRole('switch', { name: 'Tickets in chats' }).click()
  await expect(page.getByText('Chats show them as plain text now.')).toBeVisible()
  await open(page, `#/talk/${room}`)
  await expect(page.getByText('Can we hear TIDE-2 before Friday?')).toBeVisible()
  await expect(card).toHaveCount(0)
  await expect(strip).toHaveCount(0)
  await box.fill('And #voice')
  await expect(offered).toHaveCount(0)
  await box.fill('')
  await open(page, '#/app')
  await page.getByRole('switch', { name: 'Tickets in chats' }).click()
  await expect(page.getByText('Chats show tickets.')).toBeVisible()
  await open(page, `#/talk/${room}`)
  await expect(card).toBeVisible()
  await expect(strip).toBeVisible()
  expect(wrong).toEqual([])
})

test('the columns of a board are renamed, added and taken away, and the home says what a board needs', async ({ page }) => {
  const wrong = await enter(house, page, at('/board'), { width: 1440, height: 900 })
  await page.getByRole('link', { name: 'Columns' }).click()
  await expect(page).toHaveURL(new RegExp(`${at('/board/columns')}$`))
  await expect(page.getByRole('button', { name: 'Keep them' })).toBeDisabled()
  await page.getByLabel('Name of column 1').fill('Ideas')
  await page.getByLabel('Name of column 2').fill('Script')
  await page.getByRole('button', { name: 'Add a column' }).click()
  await expect(page.getByLabel('Name of column 3')).toBeFocused()
  await expect(page.getByRole('button', { name: 'Keep them' })).toBeDisabled()
  await page.getByLabel('Name of column 3').fill('Voice and cut')
  // what is done can't stand before what is worked on: the home says so, and nothing changes
  await page.getByRole('button', { name: 'Column 5: earlier' }).click()
  await page.getByRole('button', { name: 'Column 4: earlier' }).click()
  await page.getByRole('button', { name: 'Keep them' }).click()
  await expect(page.getByText(/^Columns go from what is to do/)).toBeVisible()
  await page.getByRole('button', { name: 'Column 3: later' }).click()
  await page.getByRole('button', { name: 'Column 4: later' }).click()
  await page.getByRole('button', { name: 'Keep them' }).click()
  await expect(page.getByText('The board has these columns now.')).toBeVisible()
  await expect(page).toHaveURL(new RegExp(`${at('/board')}$`))
  await expect(page.getByRole('region').locator('h2')).toHaveText([/^Ideas/, /^Script/, /^Voice and cut/, /^In review/, /^Done/])
  expect((await get(page)).ownColumns).toBe(true)
  // a ticket at work is put into the second column of work, from its own page
  await column(page, 'Script').getByRole('link', { name: /Write the script/ }).click()
  await choose(page, 'Column', 'Voice and cut')
  await page.getByRole('link', { name: 'Board', exact: true }).click()
  await expect(column(page, 'Voice and cut').getByRole('link', { name: /Write the script/ })).toBeVisible()
  // and back to the columns every project begins with
  await page.getByRole('link', { name: 'Columns' }).click()
  await page.getByRole('button', { name: 'Back to Evoflock’s columns' }).click()
  await expect(page.getByRole('region').locator('h2')).toHaveText([/^To do/, /^In progress/, /^In review/, /^Done/])
  expect(wrong.filter((x) => !/400/.test(x))).toEqual([])
})

test('tickets of a connected Linear stand on the board to read, in the column of what they are, and lead to Linear', async ({ page }) => {
  let joined = false
  const linear = () => ({ extension: 'linear', name: 'Linear', connection: { id: 'c-ln', name: 'Linear', icon: 'linear' }, panel: { name: 'Issues', empty: 'No issues in this project yet.' }, needs: joined ? [] : [{ key: 'project', name: 'Project in Linear' }],
    parts: joined ? [{ name: 'Issues', show: 'board', by: 'state', more: false, old: false, items: [{ id: 'TID-7', title: 'Clock is one hour late', state: 'In Progress', kind: 'started', owner: 'Robin', link: 'https://linear.app/tide/issue/TID-7' }, { id: 'TID-8', title: 'Page about low tide', state: 'Backlog', kind: 'backlog' }, { id: 'TID-9', title: 'A zone for Lisbon', state: 'In Review', kind: 'started', link: 'javascript:alert(1)' }, { id: 'TID-2', title: 'First page', state: 'Shipped', kind: 'completed' }] }] : [] })
  await page.route('**/api/extension-strips**', (route) => route.fulfill({ json: { strips: [linear()] } }))
  await page.route('**/api/extension-choices**', (route) => { if (route.request().method() === 'POST') { joined = true; return route.fulfill({ json: { ok: true } }) } return route.fulfill({ json: { choices: [{ key: 'project', name: 'Project in Linear', options: [{ value: 'p1', show: 'Tide clock' }], chosen: null, old: false }] } }) })
  const wrong = await enter(house, page, at('/board'), { width: 1440, height: 900 })
  // nothing is chosen yet: the board says where to choose, and the Overview has the choice
  await page.getByRole('link', { name: /Choose on the Overview which of its projects belongs here/ }).click()
  await page.getByRole('region', { name: 'Extensions of this project' }).getByLabel('Which project in linear belongs to this project?').selectOption('p1')
  await expect(page.getByText('Chosen for this project.')).toBeVisible()
  await open(page, at('/board'))
  const late = page.getByRole('link', { name: 'Clock is one hour late, in Linear, In Progress. Opens Linear' })
  await expect(late).toHaveAttribute('href', 'https://linear.app/tide/issue/TID-7')
  await expect(late).toHaveAttribute('target', '_blank')
  await expect(late).toContainText('Robin'); await expect(late).toContainText('TID-7')
  const inCol = async (t: string) => page.getByRole('listitem').filter({ hasText: t }).evaluate((e) => e.closest('section')!.querySelector('h2')!.firstChild!.textContent!.trim())
  expect([await inCol('Clock is one hour late'), await inCol('Page about low tide'), await inCol('A zone for Lisbon'), await inCol('First page')]).toEqual(['In progress', 'To do', 'In review', 'Done'])
  // one without a safe address is only shown; none of them can be dragged or opened as a ticket of the home
  await expect(page.getByRole('listitem').filter({ hasText: 'A zone for Lisbon' }).getByRole('link')).toHaveCount(0)
  expect(await page.locator('.pbo[draggable]').count()).toBe(0)
  // they are not somebody's of the team: a choice of one hides them
  await choose(page, 'Whose tickets', 'Moss')
  await expect(late).toHaveCount(0)
  // a part of Linear's panel can stand on the Overview as a panel of its own, and stays, dashed, when Linear is gone
  await open(page, at(''))
  await page.getByRole('button', { name: 'Arrange' }).click()
  await choose(page, 'Add a panel to column 1', 'Issues, Linear')
  await choose(page, 'Add a number', 'Issues, Linear')
  await page.getByRole('button', { name: 'Keep it', exact: true }).click()
  const issues = page.getByRole('region', { name: 'Issues, Linear' })
  // and how many there are stands among the numbers, with how they divide
  const fig = page.locator('.pon_ .k-fig').filter({ hasText: 'Issues, Linear' })
  await expect(fig.locator('.k-num')).toHaveText('4')
  await expect(fig).toContainText('1 In Progress, 1 Backlog, 1 In Review')
  await expect(issues.getByRole('link', { name: 'Clock is one hour late' })).toHaveAttribute('href', 'https://linear.app/tide/issue/TID-7')
  await expect(issues).toContainText('In Progress')
  await page.unroute('**/api/extension-strips**')
  await page.route('**/api/extension-strips**', (route) => route.fulfill({ json: { strips: [] } }))
  await page.evaluate(async () => { const at = '/lib/extension-strip.js'; (await import(at)).forgetStrips() })
  await open(page, at('/board')); await open(page, at(''))
  await expect(issues).toContainText('Linear is not connected any more')
  await expect(fig.locator('.k-num')).toHaveText('Gone')
  await expect(issues.getByRole('link', { name: 'Connect Linear again' })).toBeVisible()
  expect(wrong).toEqual([])
})

test('a full project stays easy to read: a few waiting cards and the rest as lines, a long column cut with the way to the rest, and a field that finds a ticket', async ({ page }) => {
  const P = work.projects, full = P.create({ name: 'Full shop', about: 'Keep the shop running', team: [1, 2], lead: 1, most: 10 }).id
  work.step(1, 'plan', { project: full, gives: 'A shop that runs', steps: [{ title: 'Look at the orders', who: 'Alba', after: [] }] }); P.start(full)
  for (let i = 0; i < 8; i++) P.stepAdd(full, { title: `Answer letter ${i + 1}`, who: null })
  for (let i = 0; i < 9; i++) P.stepAdd(full, { title: `Mend page ${i + 1}`, who: 2 })
  const wrong = await enter(house, page, `#/projects/${full}`, { width: 1440, height: 900 })
  const waits = page.getByRole('group', { name: 'Waits for you' })
  await expect(waits.locator('.askb')).toHaveCount(3)
  const rest = waits.getByRole('region', { name: '5 more wait for you' })
  await expect(rest.getByRole('link')).toHaveCount(5)
  await expect(rest).toContainText('Your turn')
  await rest.getByRole('button', { name: 'Show all 8' }).click()
  await expect(waits.locator('.askb')).toHaveCount(8)
  // the board: twelve of a long column, the rest behind a button, and a field that finds by title, key or name
  await open(page, `#/projects/${full}/board`)
  const todo = column(page, 'To do')
  await expect(todo.getByRole('link')).toHaveCount(12)
  await todo.getByRole('button', { name: /^\d+ more$/ }).click()
  await expect(todo.getByRole('link')).toHaveCount(await todo.locator('h2 span').innerText().then(Number))
  await page.getByLabel('Find a ticket on the board').fill('mend page 7')
  await expect(page.getByRole('region').getByRole('link')).toHaveCount(1)
  await expect(todo.getByRole('link', { name: /Mend page 7/ })).toBeVisible()
  await expect(column(page, 'Done')).toContainText('None found')
  await page.getByLabel('Find a ticket on the board').fill('')
  await expect(todo.getByRole('link').nth(12)).toBeVisible()
  expect(wrong).toEqual([])
})

for (const theme of ['dark', 'light']) test(`the Overview, the board and a ticket fit a phone and a desk, ${theme}`, async ({ page }) => {
  test.setTimeout(90_000)
  const wrong = await enter(house, page, at(), { theme, width: 390, height: 844 })
  const s = (await get(page)).steps[0]
  for (const h of [at(), at('/board'), at(`/board/${s.id}`), at('/board/new'), at('/board/columns'), `#/talk/${room}`]) { await open(page, h); await page.waitForTimeout(400); await sound(page) }
  // on a phone one column at a time
  await open(page, at('/board'))
  await expect(page.getByRole('region')).toHaveCount(1)
  await page.getByRole('group', { name: 'Column' }).getByRole('button', { name: /^To do/ }).click()
  await expect(column(page, 'To do').getByRole('link').first()).toBeVisible()
  await page.setViewportSize({ width: 1100, height: 800 })
  for (const h of [at(), at('/board'), at(`/board/${s.id}`)]) { await open(page, h); await page.waitForTimeout(400); await sound(page) }
  await page.getByRole('link', { name: 'Overview' }).click()
  await page.getByRole('button', { name: 'Arrange' }).click()
  await sound(page)
  expect(wrong).toEqual([])
})

test('a ticket that is ready while its doer is at another one says so on the board', async ({ page }) => {
  const P = work.projects
  const two = P.create({ name: 'Harbour map', about: 'A map', team: [1, 2, 3], lead: 1, most: 10, steps: [{ title: 'Measure the quay', who: 2, after: [] }, { title: 'Draw the quay', who: 2, after: [] }] }).id
  P.start(two)
  // whatever Moss was at before is handed over first, so that this one can be taken
  const busy = (P.seenBy({ creature: 2, life: 1 })?.projects as { project: number; steps: { step: number; state: string }[] }[] | undefined)?.flatMap((p) => p.steps.filter((s) => s.state === 'working').map((s) => ({ project: p.project, step: s.step }))) ?? []
  for (const b of busy) { try { work.step(2, 'leave', { ...b, text: 'Later.' }) } catch { /* not one that can be left */ } }
  work.step(2, 'take', { project: (P.seenBy({ creature: 2, life: 1 })!.projects as { project: number; name: string }[]).find((x) => x.name === 'Harbour map')!.project, step: 1 })
  await enter(house, page, `#/projects/${two}/board`, { width: 1440, height: 900 })
  await expect(page.getByRole('link', { name: /^HARB-2, Draw the quay/ })).toContainText('Moss is at “Measure the quay”')
  await expect(page.getByRole('link', { name: /^HARB-1, Measure the quay/ })).not.toContainText('Moss is at')
})

test('what the team’s only checker built does not look checked: the board and the ticket say that nobody else looked', async ({ page }) => {
  const P = work.projects
  const id = P.create({ name: 'Ferry times', about: 'A table', team: [1, 2, 3], lead: 1, most: 10, show: 'end', roles: { 2: 'builder', 3: 'checker' }, steps: [{ title: 'Read the timetable', who: 3, after: [] }, { title: 'Set the table', who: 1, after: [0] }] }).id
  P.start(id)
  const busy = (P.seenBy({ creature: 3, life: 1 })?.projects as { project: number; steps: { step: number; state: string }[] }[] | undefined)?.flatMap((p) => p.steps.filter((s) => s.state === 'working').map((s) => ({ project: p.project, step: s.step }))) ?? []
  for (const b of busy) { try { work.step(3, 'leave', { ...b, text: 'Later.' }) } catch { /* not one that can be left */ } }
  // an agent names a project by its own number for it
  const mine = (P.seenBy({ creature: 3, life: 1 })!.projects as { project: number; name: string }[]).find((x) => x.name === 'Ferry times')!.project
  work.step(3, 'take', { project: mine, step: 1 })
  work.step(3, 'hand_in', { project: mine, step: 1, text: 'Six crossings a day.' })
  await enter(house, page, `#/projects/${id}/board`, { width: 1440, height: 900 })
  const card = page.getByRole('link', { name: /^FERR-1, Read the timetable/ })
  await expect(card).toContainText('Nobody else checked it')
  await card.click()
  await expect(page.locator('.pby')).toContainText('Nobody else checked it. Pip did it, and nobody else in the team checks.')
})

test('a team that lost its checker says so once on the Overview, with a way to name another or to leave it so', async ({ page }) => {
  const P = work.projects
  const id = P.create({ name: 'Tide table', about: 'A table', team: [1, 2, 3], lead: 1, most: 10, show: 'end', roles: { 2: 'builder' }, steps: [{ title: 'Read the gauge', who: 2, after: [] }, { title: 'Print it', who: 1, after: [0] }] }).id
  P.start(id)
  work.lost(id, null, 'Pip')
  await enter(house, page, `#/projects/${id}`, { width: 1440, height: 900 })
  const note = page.getByRole('region', { name: 'Since you last looked' })
  await expect(note).toContainText('Pip was the one who checked and is gone: work goes on without a check')
  await note.getByRole('button', { name: 'Seen' }).click()
  await expect(note).toHaveCount(0)
  expect(P.get(id).lost).toBe(null)
  // named instead: whoever is picked checks from now on
  work.lost(id, null, 'Pip')
  await page.reload()
  await page.getByRole('region', { name: 'Since you last looked' }).getByRole('combobox', { name: /^Who checks/ }).click()
  await page.getByRole('option', { name: 'Moss' }).click()
  await expect(page.getByRole('region', { name: 'Since you last looked' })).toHaveCount(0)
  expect(P.get(id).roles.map((r) => [r.who.name, r.role])).toContainEqual(['Moss', 'checker'])
})

test('back after a day: one card on the Overview says what happened since the last look, and “Seen” puts it away', async ({ page }) => {
  const P = work.projects
  const id = P.create({ name: 'Quay lights', about: 'Lights', team: [1, 2, 3], lead: 1, most: 10, show: 'end', roles: { 2: 'builder', 3: 'checker' }, steps: [{ title: 'Count the lamps', who: 3, after: [] }, { title: 'Order bulbs', who: 2, after: [] }, { title: 'Hang them', who: 1, after: [0, 1] }] }).id
  P.start(id)
  work.lookedAgo(id, 26 * 3_600_000)
  const mine = (who: number) => (P.seenBy({ creature: who, life: 1 })!.projects as { project: number; name: string }[]).find((x) => x.name === 'Quay lights')!.project
  for (const a of [2, 3]) for (const b of ((P.seenBy({ creature: a, life: 1 })?.projects ?? []) as { project: number; steps: { step: number; state: string }[] }[]).flatMap((p) => p.steps.filter((s) => s.state === 'working').map((s) => ({ project: p.project, step: s.step })))) { try { work.step(a, 'leave', { ...b, text: 'Later.' }) } catch { /* not one that can be left */ } }
  work.step(3, 'take', { project: mine(3), step: 1 }); work.step(3, 'hand_in', { project: mine(3), step: 1, text: 'Twelve lamps.' })
  work.step(2, 'take', { project: mine(2), step: 2 }); work.step(2, 'stuck', { project: mine(2), step: 2, text: 'The shop is closed.' })
  work.lost(id, null, 'Pip')
  await enter(house, page, `#/projects/${id}`, { width: 1440, height: 900 })
  const card = page.getByRole('region', { name: 'Since you last looked' })
  await expect(card).toContainText('1 ticket done')
  await expect(card).toContainText('Nobody else checked it')
  await expect(card).toContainText('Moss is stuck')
  await expect(card).toContainText('“The shop is closed.”')
  await expect(card).toContainText('Pip is gone')
  await expect(page.getByRole('region', { name: 'Who the team lost' })).toHaveCount(0)
  await expect(card.getByRole('link', { name: /^QUAY-1, Count the lamps/ }).first()).toBeVisible()
  // the same in one line, on Work's card and on Home's tile
  await page.evaluate(() => { location.hash = '#/work' })
  await expect(page.locator('.pjc').filter({ hasText: 'Quay lights' })).toContainText(/Since .+: 1 done, 1 not checked by anyone else, 1 stuck, Pip is gone/, { timeout: 15_000 })
  await page.evaluate(() => { location.hash = '#/front' })
  await expect(page.getByRole('link', { name: 'Project Quay lights' })).toContainText(/Since .+: 1 done/, { timeout: 15_000 })
  await page.evaluate((x) => { location.hash = `#/projects/${x}` }, id)
  // while one page fades into the next, both are there for a quarter of a second: the press waits until one card is left
  await expect(async () => { await card.getByRole('button', { name: 'Seen' }).click({ timeout: 1_000 }) }).toPass({ timeout: 15_000 })
  await expect(card).toHaveCount(0)
  expect([P.get(id).since, P.get(id).lost]).toEqual([null, null])
})

test('results that somebody else checked get one yes on the Overview, and the project can let them be done without one', async ({ page }) => {
  const P = work.projects
  const id = P.create({ name: 'Pier signs', about: 'Signs', team: [1, 2, 3], lead: 1, most: 10, show: 'each', roles: { 2: 'builder', 3: 'checker' }, steps: [{ title: 'Paint the first', who: 2, after: [] }, { title: 'Paint the second', who: 2, after: [] }, { title: 'Measure the pier', who: 3, after: [] }, { title: 'Paint the third', who: 2, after: [] }] }).id
  P.start(id)
  const mine = (who: number) => (P.seenBy({ creature: who, life: 1 })!.projects as { project: number; name: string }[]).find((x) => x.name === 'Pier signs')!.project
  for (const a of [2, 3]) for (const b of ((P.seenBy({ creature: a, life: 1 })?.projects ?? []) as { project: number; steps: { step: number; state: string }[] }[]).flatMap((p) => p.steps.filter((s) => s.state === 'working').map((s) => ({ project: p.project, step: s.step })))) { try { work.step(a, 'leave', { ...b, text: 'Later.' }) } catch { /* not one that can be left */ } }
  const built = (n: number) => { work.step(2, 'take', { project: mine(2), step: n }); work.step(2, 'hand_in', { project: mine(2), step: n, text: 'Painted.' }); work.step(3, 'take', { project: mine(3), step: n }); work.step(3, 'pass', { project: mine(3), step: n, text: 'Dry and straight.' }) }
  built(1); built(2)
  work.step(3, 'take', { project: mine(3), step: 3 }); work.step(3, 'hand_in', { project: mine(3), step: 3, text: 'Forty metres.' })
  await enter(house, page, `#/projects/${id}`, { width: 1440, height: 900 })
  const card = page.getByRole('region', { name: 'Checked by the team' })
  await expect(card).toContainText('2 were checked by somebody else')
  await expect(card).toContainText('of 3 results that wait for your yes')
  await expect(card).toContainText('1 other waits apart, each with its own yes')
  await expect(card.getByRole('listitem')).toHaveCount(2)
  await expect(card.getByRole('listitem').first()).toContainText(/Paint the (first|second).*Pip checked/)
  // the one its own checker built stays a card of its own beside it
  await expect(page.getByRole('group', { name: 'Waits for you' })).toContainText('Measure the pier')
  await expect(page.getByRole('group', { name: 'Waits for you' })).not.toContainText('Paint the first')
  await card.getByRole('button', { name: 'Yes to these 2' }).click()
  await expect(card).toHaveCount(0)
  expect(P.get(id).steps.map((s) => s.state)).toEqual(['done', 'done', 'shown', 'ready'])
  // with one such result the card is not there; after "Let it be done" the next checked one needs no yes
  P.change(id, { checkedOk: true })
  built(4)
  expect(P.get(id).steps[3]!.state).toBe('done')
  await page.reload()
  await expect(card).toContainText('A ticket that somebody else checked is done without your yes')
  await card.getByRole('button', { name: 'Ask me again' }).click()
  await expect(card).toHaveCount(0)
  expect(P.get(id).checkedOk).toBe(false)
  // the same choice stands under "Plan and settings", so that whoever switched it on finds the way back
  await page.evaluate((x) => { location.hash = `#/projects/${x}/plan` }, id)
  await expect(async () => { await page.getByRole('combobox', { name: 'What somebody else checked' }).click({ timeout: 1_000 }) }).toPass({ timeout: 15_000 })
  await page.getByRole('option', { name: 'is done without your yes' }).click()
  await expect.poll(() => P.get(id).checkedOk).toBe(true)
  await page.evaluate((x) => { location.hash = `#/projects/${x}` }, id)
  await page.setViewportSize({ width: 390, height: 844 })
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
})

test('a long queue before the check stands in the team panel with what whoever is in charge did, and a picker adds somebody who checks', async ({ page }) => {
  const P = work.projects
  const steps = Array.from({ length: 10 }, (_, i) => ({ title: `Plank ${i + 1}`, who: 2, after: [] }))
  const id = P.create({ name: 'Jetty planks', about: 'Planks', team: [1, 2, 3], lead: 1, most: 10, show: 'end', roles: { 2: 'builder', 3: 'checker' }, steps: [...steps, { title: 'Open the jetty', who: 1, after: steps.map((_, i) => i) }] }).id
  P.start(id)
  const mine = (who: number) => (P.seenBy({ creature: who, life: 1 })!.projects as { project: number; name: string }[]).find((x) => x.name === 'Jetty planks')!.project
  for (const a of [2, 3]) for (const b of ((P.seenBy({ creature: a, life: 1 })?.projects ?? []) as { project: number; steps: { step: number; state: string }[] }[]).flatMap((p) => p.steps.filter((s) => s.state === 'working').map((s) => ({ project: p.project, step: s.step })))) { try { work.step(a, 'leave', { ...b, text: 'Later.' }) } catch { /* not one that can be left */ } }
  for (let n = 1; n <= 10; n++) { work.step(2, 'take', { project: mine(2), step: n }); work.step(2, 'hand_in', { project: mine(2), step: n, text: 'Cut.' }) }
  P.settle()
  await enter(house, page, `#/projects/${id}`, { width: 1440, height: 900 })
  const team = page.getByRole('region', { name: 'The team' }), line = team.getByRole('status')
  await expect(line).toContainText('10 tickets wait for a check')
  await expect(line).toContainText(/Pip checks alone, since .+\. Alba was told\./)
  await expect(line).not.toContainText('Needs you')
  // the person can add somebody who checks; what waits is shared out
  await line.getByRole('combobox', { name: 'Who else checks' }).click()
  await page.getByRole('option', { name: 'Alba' }).click()
  await expect(line).toContainText(/Alba, Pip check, since .+\. You asked Alba to check too\./)
  const held = (who: number) => P.get(id).steps.filter((s) => s.station === 'check' && s.who?.id === who).length
  await expect.poll(() => [held(3), held(1)]).toEqual([5, 5])
})

test('a ticket shows the day it has to be done by and whom it waits for outside, only where it has them; its person sets the day', async ({ page }) => {
  const P = work.projects
  const id = P.create({ name: 'Harbour wedding', about: 'A wedding', team: [1, 2, 3], lead: 1, most: 10, show: 'end', steps: [{ title: 'Sign the contract', who: 2, after: [] }, { title: 'Book the office', who: 3, after: [] }, { title: 'Send the cards', who: 1, after: [0, 1] }] }).id
  P.start(id)
  const mine = (who: number) => (P.seenBy({ creature: who, life: 1 })!.projects as { project: number; name: string }[]).find((x) => x.name === 'Harbour wedding')!.project
  for (const a of [2, 3]) for (const b of ((P.seenBy({ creature: a, life: 1 })?.projects ?? []) as { project: number; steps: { step: number; state: string }[] }[]).flatMap((p) => p.steps.filter((s) => s.state === 'working').map((s) => ({ project: p.project, step: s.step })))) { try { work.step(a, 'leave', { ...b, text: 'Later.' }) } catch { /* not one that can be left */ } }
  work.step(3, 'take', { project: mine(3), step: 2 }); work.step(3, 'leave', { project: mine(3), step: 2, text: 'Asked by mail for 11:00.', outside: 'The registry office', look_in: 7 })
  const steps = P.get(id).steps, day = (d: number) => { const t = new Date(Date.now() + d * 86_400_000); return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}` }
  // a ticket without either shows neither, only one quiet line that offers a day
  await enter(house, page, `#/projects/${id}/board/${steps[0]!.id}`, { width: 1440, height: 900 })
  const about = page.getByRole('complementary', { name: 'About this ticket' })
  await expect(about).toContainText('Who does it')
  await expect(about).not.toContainText('Has to be by')
  await expect(about).not.toContainText('Waits for')
  await about.getByRole('button', { name: 'Give it a day it has to be by' }).click()
  await about.getByLabel('The day').fill(day(2))
  await about.getByLabel('Why it cannot move').fill('The hall is free only until then')
  await about.getByRole('button', { name: 'Keep it' }).click()
  await expect(about).toContainText('Has to be by')
  await expect(about).toContainText('2 days left')
  await expect(about).toContainText('It cannot move: The hall is free only until then')
  expect(P.get(id).steps[0]!.due).toEqual({ on: day(2), why: 'The hall is free only until then', left: 2 })
  // the one that waits outside says for whom, since when, and when it is looked at again
  await page.evaluate((h) => { location.hash = h }, `#/projects/${id}/board/${steps[1]!.id}`)
  await expect(about).toContainText('Waits for')
  await expect(about).toContainText('The registry office')
  await expect(about).toContainText('Looks again')
  await expect(about).toContainText('Waits for somebody outside')
  // on the board both are on their cards, and the Overview lists the close day
  await page.evaluate((h) => { location.hash = h }, `#/projects/${id}/board`)
  await expect(page.locator('.pbt, li').filter({ hasText: 'Sign the contract' }).first()).toContainText('2 days left')
  await expect(page.locator('li').filter({ hasText: 'Book the office' }).first()).toContainText('Waits outside')
  await page.evaluate((h) => { location.hash = h }, `#/projects/${id}`)
  await expect(page.getByRole('list', { name: 'Days that cannot move' })).toContainText('2 days leftSign the contract')
})

test('a ticket comes back when its person says so: the choice is one quiet line until then, the ticket says its round, and the board marks it', async ({ page }) => {
  const P = work.projects
  const id = P.create({ name: 'Harbour job search', about: 'A job', team: [1, 2, 3], lead: 1, most: 10, show: 'end', steps: [{ title: 'Look for new posts', who: 2, after: [] }, { title: 'Write the letter', who: 3, after: [] }] }).id
  P.start(id)
  const first = P.get(id).steps[0]!
  await enter(house, page, `#/projects/${id}/board/${first.id}`, { width: 1440, height: 900 })
  const about = page.getByRole('complementary', { name: 'About this ticket' })
  await expect(about).toContainText('Who does it')
  await expect(about).not.toContainText('Comes back')
  await about.getByRole('button', { name: 'Let it come back' }).click()
  await choose(page, 'Comes back', 'Every Monday')
  await expect(about).toContainText('This is round 1. The next begins Mon')
  expect(P.get(id).steps[0]!.again).toMatchObject({ every: 'week', on: 1, round: 1, late: false })
  // on the board its card says the round; the other ticket says nothing of rounds
  await page.evaluate((h) => { location.hash = h }, `#/projects/${id}/board`)
  await expect(page.locator('.pbc').filter({ hasText: 'Look for new posts' })).toContainText('Round 1')
  await expect(page.locator('.pbc').filter({ hasText: 'Write the letter' })).not.toContainText('Round')
  // done once again, by the same choice
  await page.evaluate((h) => { location.hash = h }, `#/projects/${id}/board/${first.id}`)
  await expect(async () => { await page.getByRole('combobox', { name: /^Comes back/ }).click({ timeout: 1_000 }) }).toPass({ timeout: 15_000 })
  await page.getByRole('option', { name: 'No, it is done once', exact: true }).click()
  await expect.poll(() => P.get(id).steps[0]!.again).toBeNull()
})

test('what a ticket costs its person is one quiet line until it costs something; then the ticket says paid or promised and the Overview counts it against what the project may cost', async ({ page }) => {
  const P = work.projects
  const id = P.create({ name: 'Harbour party', about: 'A party', team: [1, 2, 3], lead: 1, most: 10, show: 'end', steps: [{ title: 'Book the hall', who: 2, after: [] }, { title: 'Order the cake', who: 3, after: [] }] }).id
  P.start(id)
  const [hall, cake] = P.get(id).steps
  P.stepChange(id, cake!.id, { cost: 300 }); P.stepChange(id, cake!.id, { paid: true })
  await enter(house, page, `#/projects/${id}/board/${hall!.id}`, { width: 1440, height: 900 })
  const about = page.getByRole('complementary', { name: 'About this ticket' })
  await expect(about).toContainText('Who does it')
  await expect(about).not.toContainText('Costs you')
  await about.getByRole('button', { name: 'Say what it costs you' }).click()
  await about.getByLabel('What it costs you').fill('1200')
  await about.getByRole('button', { name: 'Keep it' }).click()
  await expect(about).toContainText('$1,200')
  await expect(about).toContainText('Promised')
  await about.getByRole('button', { name: 'It is paid' }).click()
  await expect(about.getByRole('button', { name: 'Not paid yet' })).toBeVisible()
  expect(P.get(id).steps[0]!.cost).toEqual({ amount: 1200, paid: true })
  P.stepChange(id, hall!.id, { paid: false })
  // the Overview: paid, promised, and once it is said, what is left of what it may cost
  await page.evaluate((h) => { location.hash = h }, `#/projects/${id}`)
  const money = page.locator('.pom')
  await expect(money).toContainText('$300 paid, $1,200 promised')
  await expect(async () => { await money.getByRole('button', { name: 'Say what it may cost you' }).click({ timeout: 1_000 }) }).toPass({ timeout: 15_000 })
  await money.getByLabel('What it may cost you').fill('2000')
  await money.getByRole('button', { name: 'Keep it' }).click()
  await expect(money).toContainText('$300 paid, $1,200 promised, $500 left of $2,000')
  // as a panel of its own it stands once, not under the board's numbers too
  P.change(id, { overview: { panels: [[{ kind: 'waits' }], [{ kind: 'board' }], [{ kind: 'money' }]] } })
  await page.reload()
  await expect(page.getByRole('region', { name: 'Your money' })).toContainText('$500 left of $2,000')
  await expect(page.locator('.pom')).toHaveCount(1)
  // the panel is part of its card, not a box of another colour (its class once was one of the app's top bar)
  expect(await page.locator('.pom').evaluate((e) => getComputedStyle(e).backgroundColor)).toBe('rgba(0, 0, 0, 0)')
  // the columns are bare: the list of days that cannot move once gave them its line above and its small gap
  expect(await page.locator('.poc > .pod').first().evaluate((e) => { const c = getComputedStyle(e); return [c.borderTopWidth, c.marginTop, c.rowGap === getComputedStyle(e.parentElement!).rowGap] })).toEqual(['0px', '0px', true])
  // more promised than it may cost: the bar's end is what is over, and the words say how much
  await expect(page.locator('.pomb .ov')).toHaveCount(0)
  P.change(id, { budget: 1000 })
  await page.reload()
  await expect(page.getByRole('region', { name: 'Your money' })).toContainText('$500 over $1,000')
  await expect(page.locator('.pomb .ov')).toBeVisible()
  P.change(id, { budget: 2000 })
  // the board's card says what is still to pay, and nothing on the one that is paid
  await page.evaluate((h) => { location.hash = h }, `#/projects/${id}/board`)
  await expect(page.locator('.pbc').filter({ hasText: 'Book the hall' })).toContainText('$1,200 to pay')
  await expect(page.locator('.pbc').filter({ hasText: 'Order the cake' })).not.toContainText('to pay')
})

test('a new ticket says its day, that it comes back and what it costs behind one quiet More; between its rounds a ticket rests as a line under what is to do', async ({ page }) => {
  const P = work.projects
  const id = P.create({ name: 'Harbour flat', about: 'A flat', team: [1, 2, 3], lead: 1, most: 10, show: 'end', steps: [{ title: 'Water the plants', who: 2, after: [] }, { title: 'Read the meter', who: 3, after: [] }] }).id
  P.start(id)
  await enter(house, page, `#/projects/${id}/board/new`, { width: 1440, height: 900 })
  await expect(page.getByLabel('Costs you')).toHaveCount(0)
  await page.getByLabel('What is to do').fill('Pay the rent')
  await page.getByRole('button', { name: 'More', exact: true }).click()
  await page.getByLabel('Costs you').fill('900')
  await choose(page, 'Comes back', 'Every month, on the 1st')
  await page.getByRole('button', { name: 'Add it' }).click()
  await expect(page.locator('.pbc').filter({ hasText: 'Pay the rent' })).toContainText('$900 to pay')
  const made = P.get(id).steps.at(-1)!
  expect([made.cost, made.again?.every, made.again?.on]).toEqual([{ amount: 900, paid: false }, 'month', 1])
  // no ticket rests yet: nothing says so
  await expect(page.locator('.pbrs')).toHaveCount(0)
})

test('tickets done long ago are put away: the Done column says how many, they open from a list with a search, and one is brought back to the board', async ({ page }) => {
  const P = work.projects
  const id = P.create({ name: 'Harbour shop of years', about: 'A shop', team: [1, 2, 3], lead: 1, most: 10, show: 'end', steps: [{ title: 'Paint the old sign', who: 2, after: [] }, { title: 'Count the old stock', who: 3, after: [] }, { title: 'Open the door', who: 2, after: [] }] }).id
  P.start(id)
  const [sign, stock] = P.get(id).steps
  work.putAway(sign!.id); work.putAway(stock!.id)
  await enter(house, page, `#/projects/${id}/board`, { width: 1440, height: 900 })
  await expect(page.locator('.pbh').first()).toContainText('2 of 3 done')
  await expect(page.locator('.pbc').filter({ hasText: 'Paint the old sign' })).toHaveCount(0)
  await page.getByRole('link', { name: '2 older ones are put away' }).click()
  await expect(page.getByRole('heading', { name: 'Put away' })).toBeVisible()
  await expect(page.locator('.pbov_ li')).toHaveCount(2)
  await page.getByPlaceholder('Find among them').fill('stock')
  await expect(page.locator('.pbov_ li')).toHaveCount(1)
  await page.getByRole('link', { name: /Count the old stock/ }).click()
  await expect(page.getByRole('heading', { name: 'Count the old stock' })).toBeVisible()
  await expect(page.getByRole('note')).toContainText('It is kept as it was and is no longer on the board.')
  await page.getByRole('button', { name: 'Bring it back' }).click()
  await expect.poll(() => P.get(id).steps[1]!.away).toBeNull()
  await page.getByRole('link', { name: 'Board', exact: true }).click()
  await expect(page.locator('.pbc').filter({ hasText: 'Count the old stock' })).toHaveCount(1)
  await expect(page.getByRole('link', { name: '1 older one is put away' })).toBeVisible()
})

test('two devices arrange the Overview at once: the second is told and chooses, nothing is undone silently', async ({ page }) => {
  const P = work.projects
  const id = P.create({ name: 'Two at once', about: 'A party', team: [1, 2], lead: 1, most: 10, show: 'end', steps: [{ title: 'Book the hall', who: 2, after: [] }] }).id
  P.start(id)
  await enter(house, page, `#/projects/${id}`, { width: 1440, height: 900 })
  await expect(async () => { await page.getByRole('button', { name: 'Arrange' }).click({ timeout: 1_000 }) }).toPass({ timeout: 15_000 })
  const bar = page.getByRole('group', { name: 'Arrange the Overview' })
  // by keyboard: arranging begins on its bar, and an arrow stays with the panel it moved, not with whatever stands there now
  await expect(bar).toBeFocused()
  const down = page.getByRole('button', { name: 'The board: down', exact: true })
  await down.focus(); await page.keyboard.press('Enter')
  await expect.poll(() => page.evaluate(() => document.activeElement?.getAttribute('aria-label') ?? '')).toMatch(/^The board: /)
  // meanwhile, on another device
  P.change(id, { overview: { numbers: ['waiting', 'open'] } })
  await page.getByRole('button', { name: 'Done in 7 days: take away' }).click()
  await bar.getByRole('button', { name: 'Keep it' }).click()
  await expect(bar).toContainText('This page was arranged somewhere else while you were at it')
  expect(P.get(id).overview.numbers).toEqual(['waiting', 'open'])
  // what this one arranged is still here, to keep anyway
  await expect(page.locator('.poe .k-fig > span')).toHaveText(['Time for a ticket', 'Sent back in 7 days', 'Of your subscription’s week'])
  await bar.getByRole('button', { name: 'Keep mine anyway' }).click()
  await expect(page.locator('.k-fig > span')).toHaveText(['Time for a ticket', 'Sent back in 7 days', 'Of your subscription’s week'])
  expect(P.get(id).overview.numbers).toEqual(['pace', 'sentBack', 'plan'])
  // or the other one's is looked at
  await page.getByRole('button', { name: 'Arrange' }).click()
  P.change(id, { overview: { numbers: ['open'] } })
  await page.getByRole('button', { name: 'Time for a ticket: take away' }).click()
  await bar.getByRole('button', { name: 'Keep it' }).click()
  await bar.getByRole('button', { name: 'Look at that one' }).click()
  await expect(page.locator('.k-fig > span')).toHaveText(['Open tickets'])
})

test('a board is saved as a file for a spreadsheet: every ticket on a line, and what would run as a formula is text', async ({ page }) => {
  const P = work.projects
  const id = P.create({ name: 'Harbour: files / 2027', about: 'A shop', team: [1, 2, 3], lead: 1, most: 10, show: 'end', steps: [{ title: '=HYPERLINK("http://x","Click")', who: 2, after: [] }, { title: 'Count "old" stock, twice', who: 3, after: [0] }] }).id
  P.start(id)
  P.stepChange(id, P.get(id).steps[1]!.id, { cost: 40, due: '2027-03-06' })
  await enter(house, page, `#/projects/${id}/board`, { width: 1440, height: 900 })
  const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'save these as a file' }).click()])
  expect(file.suggestedFilename()).toBe('Harbour files  2027.csv')
  const text = (await (await import('node:fs/promises')).readFile(await file.path(), 'utf8'))
  const lines = text.replace(/^\ufeff/, '').trimEnd().split('\r\n')
  expect(lines[0]).toBe('Key,Title,Description,Status,Who,Priority,Due date,Comes back,Costs you,Paid,After,Done,Result')
  expect(lines[1]).toContain(`,"'=HYPERLINK(""http://x"",""Click"")",`)
  expect(lines[2]).toMatch(/^[A-Z]+-2,"Count ""old"" stock, twice",,[^,]+,[^,]+,normal,2027-03-06,,40,no,[A-Z]+-1,,$/)
  await expect(page.getByRole('status').filter({ hasText: '2 tickets are in Harbour files  2027.csv.' })).toBeVisible()
})

test('a file from Jira becomes tickets: the page says what becomes what and what is left out, asks about a word it does not know, and what comes starts nothing', async ({ page }) => {
  const P = work.projects
  const id = P.create({ name: 'Harbour shop', about: 'A shop', team: [1, 2], lead: 1, most: 10, show: 'end', steps: [{ title: 'Open the shop', who: 2, after: [] }] }).id
  P.start(id)
  const file = ['Issue key,Summary,Status,Assignee,Due date,Sprint,Comment', 'SHOP-12,Fix the cart,In Progress,Dana Smith,2027-03-06,S1,Look at the totals', 'SHOP-13,Write the welcome letter,To Do,,,,', 'SHOP-9,Translate the harbour page,Done,Jon,,,', 'SHOP-14,Prices for spring,Shipped to customers,,next week,,', ',,To Do,,,,'].join('\n')
  await enter(house, page, `#/projects/${id}/board`, { width: 1440, height: 900 })
  await expect(async () => { await page.getByRole('link', { name: 'Bring tickets in from a file' }).click({ timeout: 1_000 }) }).toPass({ timeout: 15_000 })
  await expect(page.getByRole('heading', { name: 'Move in with work you already have' })).toBeVisible()
  // a file that is none says why, and the way on
  await page.locator('input[type=file]').setInputFiles({ name: 'notes.csv', mimeType: 'text/csv', buffer: Buffer.from('a,b\n1,2') })
  await expect(page.getByRole('alert')).toContainText('notes.csv was not read')
  await expect(page.getByRole('alert')).toContainText('name one Title, Summary or Name')
  await page.locator('input[type=file]').setInputFiles({ name: 'work-2026.csv', mimeType: 'text/csv', buffer: Buffer.from(file) })
  const what = page.getByRole('region', { name: 'What becomes what' })
  await expect(what).toContainText('work-2026.csv')
  await expect(what).toContainText('Jira, 5 lines')
  await expect(what.getByRole('listitem').filter({ hasText: 'Assignee' })).toContainText('A note on the ticket nobody of your team gets it')
  await expect(what).toContainText('1 line without a title')
  await expect(what).toContainText('Columns nothing is made of: Sprint')
  await expect(what).toContainText('1 day nobody could read, the first: “next week”')
  const come = page.getByRole('region', { name: 'What would come' })
  await expect(come).toContainText('4 tickets would come')
  await expect(come).toContainText('1 done, 1 in progress, 2 to do')
  // the word nobody knows: its person says where it goes, and the count follows
  const ask = page.getByRole('region', { name: 'Where do “Shipped to customers” go' })
  await expect(ask).toContainText('1 ticket says so')
  await ask.getByRole('button', { name: 'Done' }).click()
  await expect(come).toContainText('2 done, 1 in progress, 1 to do')
  await expect(ask.getByRole('button', { name: 'Done' })).toHaveAttribute('aria-pressed', 'true')
  expect(P.get(id).steps).toHaveLength(1)
  await page.getByRole('button', { name: 'Add 4 tickets' }).click()
  // back on the board they stand in their columns, at rest
  await expect(column(page, 'In progress').locator('.pbc').filter({ hasText: 'Fix the cart' })).toBeVisible()
  await expect(column(page, 'To do').locator('.pbc').filter({ hasText: 'Write the welcome letter' })).toBeVisible()
  const v = P.get(id)
  expect(v.steps.filter((s) => s.state === 'waits').map((s) => s.title).sort()).toEqual(['Fix the cart', 'Write the welcome letter'])
  expect(v.steps.find((s) => s.title === 'Fix the cart')!.comments.map((c) => c.text)).toEqual(['From work-2026.csv, there SHOP-12. Dana Smith had it. It stood in “In Progress”.', 'Look at the totals'])
  // such a ticket says that it belongs to nobody, and is taken up by a press
  const card = column(page, 'To do').locator('.pbc').filter({ hasText: 'Write the welcome letter' })
  await expect(card).toContainText('Nobody yet')
  await card.getByRole('link').click()
  await expect(page.locator('.pby')).toContainText('It came from a file and belongs to nobody yet')
  await page.getByRole('button', { name: 'Take it up' }).click()
  await expect(page.locator('.pby')).toHaveCount(0)
  expect(P.get(id).steps.find((s) => s.title === 'Write the welcome letter')!.fromFile).toBe(false)
  await page.evaluate((h) => { location.hash = h }, `#/projects/${id}/board`)
  // the same file once more brings nothing
  await page.getByRole('link', { name: 'Bring tickets in from a file' }).click()
  await page.locator('input[type=file]').setInputFiles({ name: 'work-2026.csv', mimeType: 'text/csv', buffer: Buffer.from(file) })
  await expect(page.getByRole('region', { name: 'Nothing would come' })).toContainText('You have all 4 of them from this file already')
  await expect(page.getByRole('button', { name: 'Add 0 tickets' })).toBeDisabled()
})
