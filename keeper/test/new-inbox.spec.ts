import { join } from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import { Whiteboards } from '../src/whiteboards.ts'
import { demo, type Demo } from './fixtures/demo.ts'
import { change, enter, fits, NEEDS, unreadable } from './fixtures/new-house.ts'

let house: Demo
test.beforeAll(async () => { house = await demo() })
test.afterAll(async () => { await house.close() })

const list = (page: Page) => page.getByRole('list', { name: 'What waits' })
const chosen = (page: Page) => page.getByRole('region', { name: 'What is chosen' })
const row = (page: Page, words: string) => list(page).getByRole('button').filter({ hasText: words })

test('one thing at a time stands in front, all the others wait below it, and an address can begin with a kind', async ({ page }) => {
  await change(page, '/needs', NEEDS)
  const wrong = await enter(page, house.base, '#/inbox', { size: 'lab' })
  await expect(page.getByRole('heading', { name: 'Inbox', level: 1 })).toBeVisible()
  await expect(page.getByText('6 things need you')).toBeVisible()
  await expect(list(page).getByRole('button')).toHaveCount(6)
  // the most urgent is open
  await expect(chosen(page).getByRole('link', { name: 'Sign in again' })).toHaveAttribute('href', '#/models')
  await row(page, 'A port stayed open').click()
  await expect(chosen(page).getByRole('link', { name: 'See what it did' })).toHaveAttribute('href', '#/c/1/said')
  await page.goto(`${house.base}/#/inbox/questions`)
  await expect(list(page).getByRole('button')).toHaveCount(6)
  await expect(chosen(page).getByRole('heading', { name: 'A lamp or a book?' })).toBeVisible()
  // addresses of before
  await page.goto(`${house.base}/#/inbox/asks`)
  await expect(list(page).getByRole('button')).toHaveCount(6)
  await page.goto(`${house.base}/#/inbox/failed`)
  await expect(chosen(page).getByRole('link', { name: 'Sign in again' })).toBeVisible()
  expect(wrong).toEqual([])
})

test('a yes goes to the server once, also with a double click, and the next one opens', async ({ page }) => {
  let needs: any = NEEDS()
  const sent: unknown[] = []
  await change(page, '/needs', () => needs)
  await page.route('**/api/needs/p7', async (r) => { sent.push(r.request().postDataJSON()); needs = NEEDS(); needs.creatures[0].reasons[1].waits.shift(); await r.fulfill({ json: { ok: true, needs } }) })
  await page.route('**/api/needs/j9', async (r) => { sent.push('the next one'); await r.fulfill({ json: { ok: true, needs } }) })
  await enter(page, house.base, '#/inbox', { size: 'lab' })
  await row(page, 'May I pause Pip').click()
  await expect(chosen(page).getByText('It spent a lot today.')).toBeVisible()
  await chosen(page).getByRole('button', { name: 'Add a word' }).click()
  await chosen(page).getByLabel('Add a word').fill('Until eight')
  await chosen(page).getByRole('button', { name: 'Yes', exact: true }).dblclick()
  await expect(page.getByRole('status').getByText('You said yes to Moss.')).toBeVisible()
  await expect(chosen(page).getByRole('heading', { name: 'A lamp or a book?' })).toBeVisible()
  await expect(list(page).getByRole('button')).toHaveCount(5)
  expect(sent).toEqual([{ yes: true, why: 'Until eight' }])
})

test('a question is answered with a choice or in your own words; a refusal is said and keeps what you wrote', async ({ page }) => {
  const sent: unknown[] = []
  await change(page, '/needs', NEEDS)
  await page.route('**/api/needs/j9', async (r) => { sent.push(r.request().postDataJSON()); await r.fulfill({ status: 409, json: { ok: false, error: 'It was answered already.', needs: NEEDS() } }) })
  await enter(page, house.base, '#/inbox', { size: 'lab' })
  await row(page, 'A lamp or a book?').click()
  await expect(chosen(page).getByRole('button', { name: 'A lamp' })).toBeVisible()
  await chosen(page).getByRole('button', { name: 'In my own words' }).click()
  await expect(chosen(page).getByRole('textbox')).toBeFocused()
  // one empty line fits the field: no scrollbar in it
  expect(await chosen(page).getByRole('textbox').evaluate((t) => t.scrollHeight <= t.clientHeight)).toBe(true)
  await chosen(page).getByRole('button', { name: 'Send' }).click()
  await expect(chosen(page).getByRole('alert')).toHaveText('Write your answer first.')
  await chosen(page).getByRole('textbox').fill('A book, please')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('alert').getByText('It was answered already.')).toBeVisible()
  await expect(chosen(page).getByRole('textbox')).toHaveValue('A book, please')
  expect(sent).toEqual([{ text: 'A book, please' }])
})

test('with a slow server it leaves with the press, a list from before does not bring it back, and a refusal does', async ({ page }) => {
  let refuse = false, held: (() => void)[] = []
  const go = () => { for (const f of held) f(); held = [] }
  await change(page, '/needs', NEEDS)
  for (const id of ['j9', 'w3-7', 'p3']) await page.route(`**/api/needs/${id}`, async (r) => {
    await new Promise<void>((ok) => { held.push(ok) })
    await r.fulfill(refuse ? { status: 502, json: { ok: false, error: 'The helper does not answer.' } } : { json: { ok: true } })
  })
  await enter(page, house.base, '#/inbox', { size: 'lab' })
  await row(page, 'A lamp or a book?').click()
  await chosen(page).getByRole('button', { name: 'A lamp' }).click()
  // at once: neither in front nor in the row, and the next one is open
  await expect(list(page).getByRole('button')).toHaveCount(5, { timeout: 500 })
  await expect(row(page, 'A lamp or a book?')).toHaveCount(0)
  await expect(page.getByText('5 things need you')).toBeVisible()
  // nothing says that it is done, and the lists that come meanwhile still have it
  await expect(page.getByText('Moss has your answer.')).toHaveCount(0)
  await page.waitForResponse((r) => r.url().endsWith('/api/needs'), { timeout: 9000 })
  await expect(row(page, 'A lamp or a book?')).toHaveCount(0)
  refuse = true
  go()
  await expect(page.getByRole('alert').getByText('Moss: The helper does not answer.')).toBeVisible()
  await expect(list(page).getByRole('button')).toHaveCount(6)
  await expect(chosen(page).getByRole('heading', { name: 'A lamp or a book?' })).toBeVisible()
  // the same for what one wrote, for a step of yours, and for putting off
  for (const [words, press] of [['May I ask you something later?', 'Put aside'], ['Buy the wood', 'It’s done'], ['A lamp or a book?', 'Ask me tomorrow']] as const) {
    await row(page, words).click()
    await page.getByRole('button', { name: press }).click()
    await expect(list(page).getByRole('button')).toHaveCount(5, { timeout: 500 })
    go()
    await expect(list(page).getByRole('button')).toHaveCount(6)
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
  await enter(page, house.base, '#/inbox', { size: 'lab' })
  for (const [words, press] of [['signed out', 'Try again'], ['since midnight', 'Pause it']] as const) {
    await row(page, words).click()
    await chosen(page).getByRole('button', { name: press }).click()
    await expect(list(page).getByRole('button')).toHaveCount(5, { timeout: 500 })
    go()
    await expect(list(page).getByRole('button')).toHaveCount(6)
    await expect(page.getByRole('alert').getByText('the helper failed')).toBeVisible()
  }
  await row(page, 'A port stayed open').click()
  await expect(chosen(page).getByText('tcp 0.0.0.0:8099')).toBeVisible()
  await chosen(page).getByRole('button', { name: 'It was fine' }).click()
  await expect(row(page, 'A port stayed open')).toHaveCount(0, { timeout: 500 })
  go()
  await expect(page.getByRole('status').getByText('You won’t be told of it again.')).toBeVisible()
  expect(sent).toEqual([{ creature: 2, do: 'wake-now' }, { creature: 3, do: 'pause' }, { kind: 'port', subject: 'tcp 0.0.0.0:8099' }])
})

test('a yes that acts in the world stays until it is done, and says so', async ({ page }) => {
  let go = () => {}, needs: any = NEEDS()
  await change(page, '/needs', () => needs)
  await page.route('**/api/needs/p7', async (r) => { await new Promise<void>((ok) => { go = ok }); needs = NEEDS(); needs.creatures[0].reasons[1].waits.shift(); await r.fulfill({ json: { ok: true, needs } }) })
  await enter(page, house.base, '#/inbox', { size: 'lab' })
  await row(page, 'May I pause Pip').click()
  await chosen(page).getByRole('button', { name: 'Yes', exact: true }).click()
  await expect(chosen(page).getByRole('status')).toHaveText('Working on it. It stays here until it is done.', { timeout: 500 })
  await expect(chosen(page).getByRole('button', { name: 'Yes', exact: true })).toBeDisabled()
  await expect(row(page, 'May I pause Pip')).toHaveCount(1)
  // meanwhile you go on, and are not pulled away when it is done
  await row(page, 'A port stayed open').click()
  go()
  await expect(page.getByRole('status').getByText('You said yes to Moss.')).toBeVisible()
  await expect(row(page, 'May I pause Pip')).toHaveCount(0)
  await expect(chosen(page).getByRole('heading', { name: /A port stayed open/ })).toBeVisible()
})

test('when the chosen one is answered elsewhere, nothing else takes its place under the hand', async ({ page }) => {
  let needs: any = NEEDS()
  await change(page, '/needs', () => needs)
  await enter(page, house.base, '#/inbox', { size: 'lab' })
  await row(page, 'May I pause Pip').click()
  needs = NEEDS(); needs.creatures[0].reasons[1].waits.shift()
  await expect(chosen(page).getByRole('heading', { name: 'This was seen to already' })).toBeVisible({ timeout: 9000 })
  await chosen(page).getByRole('button', { name: 'Show the next one' }).click()
  await expect(chosen(page).getByRole('link', { name: 'Sign in again' })).toBeVisible()
})

test('what one wrote is answered here or put aside', async ({ page }) => {
  let needs: any = NEEDS()
  const sent: unknown[] = [], said: unknown[] = []
  await change(page, '/needs', () => needs)
  await page.route('**/api/needs/w3-7', async (r) => { sent.push(r.request().postDataJSON()); needs = NEEDS(); needs.creatures = needs.creatures.slice(0, 2); needs.count = 2; await r.fulfill({ json: { ok: true, needs } }) })
  await page.route('**/api/chat/rooms/*/messages', async (r) => { if (r.request().method() !== 'POST') return r.fallback(); said.push(r.request().postDataJSON()); await r.fallback() })
  await enter(page, house.base, '#/inbox/questions', { size: 'lab' })
  await row(page, 'May I ask you something later?').click()
  await chosen(page).getByLabel('Write to Pip').fill('Yes, go on')
  await chosen(page).getByRole('button', { name: 'Send' }).click()
  await expect(page.getByRole('status').getByText('Pip has your answer.')).toBeVisible()
  expect(said).toMatchObject([{ text: 'Yes, go on' }])
  await row(page, 'May I ask you something later?').click()
  await chosen(page).getByRole('button', { name: 'Put aside' }).click()
  await expect(page.getByText('You put aside what Pip wrote.').first()).toBeVisible()
  await expect(page.getByText(/^\d things need you$/)).toBeVisible()
  expect(sent).toEqual([{ aside: true }])
})

test('something real: a step of yours is handed in, and a plan is read before a yes', async ({ page }) => {
  await enter(page, house.base, '#/inbox', { size: 'lab' })
  const made = await page.evaluate(async () => {
    const post = (p: string, b: object) => fetch(`/api${p}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) }).then((r) => r.json())
    const p = (await post('/team-projects', { name: 'A bird house', about: 'Build a bird house.', team: [1, 2], steps: [{ title: 'Buy the wood', about: 'Two boards.', who: null }, { title: 'Draw it', about: 'On paper.', who: 1 }] })).project
    return p && post(`/team-projects/${p.id}/start`, { plan: p.plan })
  })
  expect(made?.ok ?? made, JSON.stringify(made)).toBeTruthy()
  await page.reload()
  // the only thing that waits: it is in front, without a list below
  await expect(chosen(page).getByRole('heading', { name: /Buy the wood/ })).toBeVisible()
  await expect(chosen(page).getByRole('link', { name: 'Open the project' })).toBeVisible()
  await chosen(page).getByRole('button', { name: 'It’s done' }).click()
  await expect(page.getByText('Marked as done.').first()).toBeVisible()
  await expect(chosen(page).getByText('Buy the wood')).toHaveCount(0)
})

test('something real: what is ready on a whiteboard, put off until tomorrow, had back and answered', async ({ page }) => {
  const names: Record<number, string> = { 1: 'Alba', 2: 'Moss' }, me = { creature: 2, life: 1 }
  const w = new Whiteboards(join(house.keeperData, 'board', 'whiteboards.db'), Date.now, { ids: () => [1, 2], name: (id) => names[id] ?? null, life: (id) => (names[id] ? { id: 1, bornAt: 0, alone: false } : undefined) })
  const id = w.create({ title: 'Release plan', team: [1, 2] }, null).id, s = w.put(id, me, { kind: 'section', title: 'Ideas' })
  w.ready(id, me, s.id, 'Ship the small one first?')
  await enter(page, house.base, '#/inbox/look', { size: 'lab' })
  await expect(chosen(page).getByRole('heading', { name: '“Ideas” is ready for you.' })).toBeVisible()
  await expect(chosen(page).getByText('Whiteboard: Release plan')).toBeVisible()
  await expect(chosen(page).getByRole('link', { name: 'Open the whiteboard' })).toHaveAttribute('href', `#/whiteboards/${id}/t/${s.id}`)
  await chosen(page).getByRole('button', { name: 'Ask me tomorrow' }).click()
  await expect(chosen(page).getByText('“Ideas” is ready')).toHaveCount(0)
  await expect(page.getByText('One thing waits for later.')).toBeVisible()
  await page.getByRole('button', { name: 'Bring it back' }).click()
  await expect(chosen(page).getByRole('heading', { name: '“Ideas” is ready for you.' })).toBeVisible()
  // what should change has to be said
  await chosen(page).getByRole('button', { name: 'Ask for changes' }).click()
  await expect(chosen(page).getByRole('alert')).toHaveText('Say what should change, so that it can do better.')
  await chosen(page).getByRole('textbox').fill('Ask two customers first')
  await chosen(page).getByRole('button', { name: 'Ask for changes' }).click()
  await expect(page.getByText('Moss was told what should change.').first()).toBeVisible()
  expect(w.waits()).toEqual([])
  w.close()
})

test('the phone tells of it at two hours, or at once', async ({ page }) => {
  let at: object | null = null
  const sent: any[] = []
  await page.route('**/api/telegram', async (r) => { if (r.request().method() === 'PATCH') { const b = r.request().postDataJSON(); sent.push(b); at = b.at } await r.fulfill({ json: { ok: true, bot: { name: 'x', username: 'x' }, person: { name: 'Vera', username: null, since: 1 }, jobs: true, at, trouble: null, code: null } }) })
  await enter(page, house.base, '#/inbox', { size: 'lab' })
  await page.getByRole('button', { name: 'Tell me at 8:00 and 18:00' }).click()
  await page.getByRole('button', { name: 'Your phone tells you at 8:00 and 18:00' }).click()
  await expect(page.getByRole('button', { name: 'Tell me at 8:00 and 18:00' })).toBeVisible()
  expect(sent.map((b) => b.at && b.at.times)).toEqual([['08:00', '18:00'], null])
})

test('nobody is called fine while something could not be looked at; with nothing at all it says so', async ({ page }) => {
  let unseen: object[] = [{ what: 'jobs', why: 'unreadable' }]
  await change(page, '/needs', () => ({ ...NEEDS(), creatures: [], others: [], count: 0, unseen }))
  await enter(page, house.base, '#/inbox', { size: 'lab' })
  await expect(page.getByRole('heading', { name: 'Nobody asked for you' }).first()).toBeVisible()
  await expect(page.getByText('Can’t be asked just now: jobs').first()).toBeVisible()
  await expect(page.getByText(/without you|get on with/)).toHaveCount(0)
  unseen = []
  await expect(page.getByRole('heading', { name: 'Nothing needs you' })).toBeVisible({ timeout: 9000 })
})

test('on a phone the chosen one stands first, and all of them in a row below it', async ({ page }) => {
  await change(page, '/needs', NEEDS)
  await enter(page, house.base, '#/inbox', { size: 'lab', width: 320, height: 640 })
  await expect(list(page).getByRole('button')).toHaveCount(6)
  await row(page, 'A lamp or a book?').click()
  await expect(chosen(page).getByRole('heading', { name: 'A lamp or a book?' })).toBeInViewport()
  await expect(row(page, 'A lamp or a book?')).toHaveAttribute('aria-pressed', 'true')
})

for (const theme of ['dark', 'light']) test(`it fits every width and can be read, ${theme}`, async ({ page }) => {
  await change(page, '/needs', NEEDS)
  await enter(page, house.base, '#/inbox', { size: 'lab', theme })
  for (const words of ['It is signed out', 'May I pause Pip', 'A lamp or a book?', 'May I ask you something']) { await page.setViewportSize({ width: 1440, height: 900 }); if (await row(page, words).count()) await row(page, words).click(); expect(await unreadable(page)).toEqual([]); await fits(page) }
})

test('every kind of question that "ask first" in Access brings is answered from the Inbox, with yes and with no', async ({ page }) => {
  const wrong = await enter(page, house.base, '#/inbox', { size: 'lab' })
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
  await page.goto(`${house.base}/#/inbox`)
  await page.reload()
  // with nothing else waiting it stands in front by itself
  await expect(chosen(page)).toBeVisible()
  if (await list(page).count()) await row(page, 'write in the room Harbour').click()
  await expect(chosen(page)).toContainText('write in the room Harbour')
  await chosen(page).getByRole('button', { name: 'Yes', exact: true }).click()
  await expect(page.getByText('You said yes to Alba.')).toBeVisible()
  expect((await send('GET', '/needs')).yes ?? 0).toBe(0)
  expect(wrong).toEqual([])
})
