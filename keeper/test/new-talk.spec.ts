import { readFile } from 'node:fs/promises'
import { expect, test, type Page } from '@playwright/test'
import { demo, DEMO_PASSWORD, type Demo } from './fixtures/demo.ts'
import { voices } from './fixtures/voices.ts'

// each test talks in a room of its own, so none sees the words of another
let house: Demo, v: ReturnType<typeof voices>, rooms = 0
test.beforeAll(async () => { house = await demo(); v = voices(house, () => Date.now()) })
test.afterAll(async () => { await house.close() })

/** Signs in and waits for the page. Anything the browser complains about later fails the test. */
async function enter(page: Page, hash = '#/talk', o: { theme?: string; width?: number; height?: number } = {}): Promise<string[]> {
  const wrong: string[] = []
  await page.setViewportSize({ width: o.width ?? 1440, height: o.height ?? 900 })
  await page.addInitScript(([theme]) => { if (theme) localStorage.setItem('theme', theme) }, [o.theme])
  await page.goto(`${house.base}/${hash}`)
  await page.getByLabel('Password').waitFor()
  page.on('pageerror', (e) => wrong.push(String(e)))
  page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) wrong.push(m.text()) })
  await page.getByLabel('Password').fill(DEMO_PASSWORD)
  await page.keyboard.press('Enter')
  await page.locator('#page h1').waitFor()
  return wrong
}
const api = <T = { id: number }>(page: Page, method: string, path: string, body?: unknown) => page.evaluate(async ([m, p, b]) => { const r = await fetch(`/api${p}`, { method: m as string, headers: { 'content-type': 'application/json' }, ...(b ? { body: JSON.stringify(b) } : {}) }); if (!r.ok) throw new Error(`${p} ${r.status} ${await r.text()}`); return r.json() }, [method, path, body] as const) as Promise<T>
/** A room of all three with these words of yours in it, open on the page. */
async function room(page: Page, texts: string[] = [], name = `Room ${++rooms}`): Promise<{ id: number; name: string; said: number[] }> {
  const { room: r } = await api<{ room: { id: number } }>(page, 'POST', '/chat/rooms', { name, members: [1, 2, 3] }), said: number[] = []
  for (const text of texts) said.push((await api(page, 'POST', `/chat/rooms/${r.id}/messages`, { text })).id)
  await page.evaluate(() => import('/lib/chat.js' as string).then((m) => m.loadChat()))
  await page.evaluate((id) => { location.hash = `#/talk/${id}` }, r.id)
  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible()
  return { id: r.id, name, said }
}
const front = (page: Page) => page.locator('.fc8')
// the page of before is still there, inert, while it slides away
const words = (page: Page) => page.locator('.body:not([inert]) #tw')
const more = async (page: Page, what: string) => { await front(page).getByRole('button', { name: 'More' }).click(); await page.getByRole('group', { name: 'More' }).getByRole('button', { name: what }).click() }

test('what you write is sent once, stands in front, and stays text', async ({ page }) => {
  const wrong = await enter(page)
  await room(page)
  await expect(page.getByText('Nobody has said anything yet.')).toBeVisible()
  await words(page).fill('Is <b>this</b> a wren? https://example.com/wren.')
  await words(page).press('Enter')
  await expect(front(page)).toContainText('Is <b>this</b> a wren?')
  await expect(front(page).getByRole('link', { name: 'https://example.com/wren', exact: true })).toHaveAttribute('rel', /noopener/)
  await expect(page.locator('.tl > li[data-id]')).toHaveCount(1)
  await expect(words(page)).toHaveValue('')
  await expect(words(page)).toBeFocused()
  expect(wrong).toEqual([])
})

test('one can be answered, said better, taken back and brought back', async ({ page }) => {
  const wrong = await enter(page), r = await room(page)
  v.say(1, r.id, 'Three sparrows on the left perch.')
  await expect(front(page)).toContainText('Three sparrows')
  await front(page).getByRole('button', { name: 'Answer' }).click()
  // over the box stands which one it is
  await expect(page.locator('.tgq')).toContainText(/Your answer to Alba, \d+:\d\d.*Three sparrows on the left perch\./)
  await page.getByRole('button', { name: 'Don’t answer this one' }).click()
  await expect(page.locator('.tgq')).toHaveCount(0)
  await front(page).getByRole('button', { name: 'Answer' }).click()
  await words(page).fill('One is a wren')
  await words(page).press('Enter')
  await expect(front(page)).toContainText('You')
  await expect(front(page).locator('.tqt')).toContainText('Three sparrows on the left perch.')
  await more(page, 'Say it better')
  await expect(words(page)).toHaveValue('One is a wren')
  await words(page).fill('One is a small wren')
  await words(page).press('Enter')
  await expect(front(page)).toContainText('One is a small wren')
  await expect(front(page)).toContainText('said better')
  await more(page, 'Take it back')
  await expect(front(page)).toContainText('taken back')
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(front(page)).toContainText('One is a small wren')
  expect(wrong).toEqual([])
})

test('a creature’s words can be given a face, kept, and answered aside', async ({ page }) => {
  const wrong = await enter(page), r = await room(page), id = v.say(2, r.id, 'I kept the noise for you.')
  v.face(1, id, 'wow')
  await expect(front(page).getByRole('button', { name: 'wow, Alba' })).toBeVisible()
  await front(page).getByRole('button', { name: 'Feel' }).click()
  await page.getByRole('group', { name: 'How it feels' }).getByRole('button', { name: /^love,/ }).click()
  await expect(front(page).getByRole('button', { name: 'love, you' })).toHaveAttribute('aria-pressed', 'true')
  await front(page).getByRole('button', { name: 'Keep' }).click()
  await expect(front(page).getByRole('button', { name: 'Kept' })).toHaveAttribute('aria-pressed', 'true')
  await more(page, 'Say something aside')
  await page.locator('#tas').fill('Only a thought.')
  await page.locator('#tas').press('Enter')
  await expect(page.getByText('Only a thought.')).toBeVisible()
  await expect(page.locator('.tl > li[data-id]')).toHaveCount(1)
  expect(wrong).toEqual([])
})

test('you step through what was said with the keyboard, and older words come when you get there', async ({ page }) => {
  await enter(page)
  const r = await room(page, ['The very first words'])
  for (let i = 1; i <= 75; i++) v.say(1 + (i % 3), r.id, `Word number ${i}`)
  await page.reload()
  await page.locator('#page h1').waitFor()
  await expect(front(page)).toContainText('Word number 75')
  await words(page).press('ArrowUp')
  await expect(front(page)).toContainText('Word number 74')
  await page.getByRole('button', { name: 'To now' }).click()
  await expect(front(page)).toContainText('Word number 75')
  // an address of one that was said long ago brings it to the front
  await page.evaluate(([a, b]) => { location.hash = `#/talk/${a}/${b}` }, [r.id, r.said[0]])
  await expect(front(page)).toContainText('The very first words')
  await expect(front(page)).toBeInViewport()
})

test('a question lets everyone stand somewhere, and you may move', async ({ page }) => {
  const wrong = await enter(page), r = await room(page)
  await page.getByRole('button', { name: 'Add something' }).click()
  await page.getByRole('button', { name: 'Ask everyone' }).click()
  const ask = page.getByRole('button', { name: 'Ask', exact: true })
  await page.getByLabel('Your question').fill('What do we listen for?')
  await page.getByLabel('Answer 1').fill('The fan')
  await expect(ask).toBeDisabled()
  await page.getByLabel('Answer 2').fill('The boiler')
  await ask.click()
  await expect(front(page)).toContainText('What do we listen for?')
  const { messages } = await api<{ messages: { id: number }[] }>(page, 'GET', `/chat/rooms/${r.id}/messages?limit=5`)
  v.stand(2, messages.at(-1)!.id, 'The boiler')
  const fan = page.getByRole('button', { name: /The fan/ }), boiler = page.getByRole('button', { name: /The boiler/ })
  await expect(boiler).toContainText('Moss')
  // under the question itself, not beside the chat
  await expect(front(page).getByRole('group', { name: 'The answers' })).toContainText(/1 of \d answered/)
  await fan.click()
  await expect(fan).toHaveAttribute('aria-pressed', 'true')
  await boiler.click()
  await expect(boiler).toHaveAttribute('aria-pressed', 'true')
  await expect(fan).toHaveAttribute('aria-pressed', 'false')
  expect(wrong).toEqual([])
})

test('in a room of three, something is said to only one, and the answer stays between the two', async ({ page }) => {
  v.asks(3)
  const wrong = await enter(page), r = await room(page)
  await page.getByRole('button', { name: 'Add something' }).click()
  await page.getByRole('button', { name: 'Say it to only one' }).click()
  const whom = page.getByRole('group', { name: 'Who alone gets it' })
  await expect(whom.getByRole('button', { name: /Pip/ })).toBeDisabled()
  await expect(whom.getByRole('button', { name: /Pip/ })).toContainText('Not until it is updated')
  await whom.getByRole('button', { name: 'Moss' }).click()
  await words(page).fill('Don’t tell the others.')
  await words(page).press('Enter')
  await expect(front(page)).toContainText('only to Moss')
  await expect(page.getByRole('button', { name: 'Only to Moss, take it away' })).toHaveCount(0)
  const { messages } = await api<{ messages: { id: number }[] }>(page, 'GET', `/chat/rooms/${r.id}/messages?limit=5`)
  v.say(2, r.id, 'I won’t.', messages.at(-1)!.id)
  await expect(front(page)).toContainText('only to you')
  // an answer stays private, unless you say otherwise
  await front(page).getByRole('button', { name: 'Answer' }).click()
  await expect(page.getByRole('button', { name: 'Only to Moss, take it away' })).toBeVisible()
  await page.getByRole('button', { name: 'Only to Moss, take it away' }).click()
  await words(page).fill('Moss can keep a secret.')
  await words(page).press('Enter')
  await expect(front(page)).toContainText('Moss can keep a secret.')
  await expect(front(page)).not.toContainText('only to')
  await page.getByRole('button', { name: 'Find', exact: true }).click()
  await page.getByRole('button', { name: 'Only to one' }).click()
  await expect(page.getByRole('dialog').getByText('Don’t tell the others.')).toBeVisible()
  await expect(page.getByRole('dialog').getByText('Moss can keep a secret.')).toHaveCount(0)
  expect(wrong).toEqual([])
})

test('what you say aloud is recorded, can be thrown away, and is sent as a sound', async ({ page }) => {
  // a microphone that hums
  await page.addInitScript(() => { Object.defineProperty(navigator, 'mediaDevices', { value: { getUserMedia: async () => { const c = new AudioContext(), o = c.createOscillator(), d = c.createMediaStreamDestination(); o.connect(d); o.start(); return d.stream } } }) })
  const wrong = await enter(page), mic = page.getByRole('button', { name: 'Say it aloud' })
  await room(page)
  await mic.click()
  await expect(page.getByText('Listening to you')).toBeVisible()
  await page.getByRole('button', { name: 'Throw it away' }).click()
  await expect(words(page)).toBeFocused()
  await mic.click()
  await expect(page.getByText('0:01', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Send what you said' }).click()
  await expect(page.getByRole('button', { name: /^Play voice-.*\.weba$/ })).toBeVisible()
  await expect(page.locator('.tl > li[data-id]')).toHaveCount(1)
  await expect(words(page)).toBeFocused()
  expect(wrong).toEqual([])
})

test('a chat that was read far back opens light the next time, has no gap, and shows what comes while one writes', async ({ page }) => {
  await enter(page)
  const r = await room(page, ['The very first words']), l = page.locator('.tl > li[data-id]'), view = page.locator('.tks'), numbers = async () => (await l.allInnerTexts()).flatMap((t) => /Word number (\d+)/.exec(t)?.[1] ?? []).map(Number)
  // nobody may say more than sixty things within an hour
  let at = Date.now() - 301 * 60_000
  const then = voices(house, () => at)
  for (let i = 1; i <= 300; i++) { at += 60_000; then.say(1 + (i % 3), r.id, `Word number ${i}`) }
  await page.reload()
  await page.locator('#page h1').waitFor()
  await expect(page.getByText('Word number 300', { exact: true })).toBeVisible()
  const back = (n: number) => expect(async () => { await view.evaluate((e) => { e.scrollTop = 0 }); expect(await l.count()).toBeGreaterThan(n) }).toPass()
  await back(290)
  await page.evaluate(() => { location.hash = '#/work' })
  await page.locator('#page > .body:not([inert]) h1').filter({ hasText: 'Work' }).waitFor({ state: 'attached' })
  // the chat that was left fades out as a copy; until it is gone every word would be there twice
  await expect(page.locator('#page > .body')).toHaveCount(1)
  await page.evaluate((id) => { location.hash = `#/talk/${id}` }, r.id)
  await expect(page.getByText('Word number 300', { exact: true })).toBeVisible()
  expect(await l.count()).toBeLessThan(200)
  await words(page).pressSequentially('Half a thought')
  v.say(1, r.id, 'Came while you wrote')
  await expect(page.getByText('Came while you wrote')).toBeVisible()
  await words(page).pressSequentially(', and more')
  await expect(words(page)).toHaveValue('Half a thought, and more')
  await back(290)
  const all = await numbers()
  expect(all).toEqual(Array.from({ length: all.length }, (_, i) => 300 - all.length + 1 + i))
})

test('files come along: chosen, taken out, sent, and shown', async ({ page }) => {
  const wrong = await enter(page)
  await room(page)
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')
  await page.getByRole('button', { name: 'Add something' }).click()
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('button', { name: 'Any files' }).click()])
  await chooser.setFiles([{ name: 'perch.png', mimeType: 'image/png', buffer: png }, { name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('hello') }, { name: 'wrong.txt', mimeType: 'text/plain', buffer: Buffer.from('no') }])
  await page.getByRole('button', { name: 'Take out wrong.txt' }).click()
  await expect(page.getByText('2 files')).toBeVisible()
  await page.getByRole('button', { name: 'Send' }).click()
  await expect(page.getByRole('img', { name: /perch\.png/ }).first()).toBeVisible()
  await expect(page.getByText('notes.txt').first()).toBeVisible()
  await expect(page.getByText('wrong.txt')).toHaveCount(0)
  expect(wrong).toEqual([])
})

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')
/** Pastes this text into the box, as a browser would. */
const paste = (page: Page, text: string) => words(page).evaluate((e, t) => { const d = new DataTransfer(); d.setData('text/plain', t); return e.dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true })) }, text)

/** Lets go of files over the conversation. */
const drops = async (page: Page, files: { name: string; data: Buffer }[]) => { const d = await page.evaluateHandle((l) => { const t = new DataTransfer(); for (const [n, b] of l) t.items.add(new File([Uint8Array.from(atob(b), (c) => c.charCodeAt(0))], n)); return t }, files.map((f) => [f.name, f.data.toString('base64')] as const)); await page.dispatchEvent('.body:not([inert]) .tk8', 'drop', { dataTransfer: d }) }
/** A picture of this size, drawn by the page. */
const drawn = async (page: Page, w: number, h: number) => Buffer.from(await page.evaluate(([w, h]) => { const c = document.createElement('canvas'); c.width = w!; c.height = h!; c.getContext('2d')!.fillRect(0, 0, w!, h!); return c.toDataURL('image/png').split(',')[1]! }, [w, h]), 'base64')

test('one picture alone has its own shape, and a long one is read in its own size', async ({ page }) => {
  const wrong = await enter(page, '#/talk', { width: 1440, height: 900 })
  await room(page)
  const size = () => front(page).locator('.mpx').evaluate((e) => { const r = e.getBoundingClientRect(), i = e.querySelector('img')!.getBoundingClientRect(); return [r.width, r.height, i.width, i.height].map(Math.round) })
  for (const [w, h, is] of [[1600, 900, [360, 203]], [600, 2400, [120, 360]], [48, 48, [48, 48]]] as const) {
    await drops(page, [{ name: `p-${w}.png`, data: await drawn(page, w, h) }])
    await expect(page.getByRole('list', { name: 'What comes along' }).getByRole('img')).toHaveCount(1)
    await words(page).press('Enter')
    await expect(front(page).getByRole('button', { name: `Open p-${w}.png large` })).toBeVisible()
    await expect.poll(size).toEqual([...is, ...is])
  }
  await page.getByRole('button', { name: 'Open p-600.png large' }).click()
  const box = page.locator('.lbv'), wide = () => box.locator('img').evaluate((e) => Math.round(e.getBoundingClientRect().width)), over = () => box.evaluate((e) => e.scrollHeight - e.clientHeight)
  expect(await over()).toBe(0)
  await page.getByRole('button', { name: 'Show it in its own size' }).click()
  await expect.poll(wide).toBe(600)
  expect(await over()).toBeGreaterThan(1000)
  await page.getByRole('button', { name: 'Show all of it' }).click()
  await expect.poll(over).toBe(0)
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Open p-48.png large' }).click()
  await expect(page.getByRole('button', { name: 'Show it in its own size' })).toBeDisabled()
  expect(wrong).toEqual([])
})

test('what can’t be shown or played is a file to save, and one the home could not give just then is asked for again', async ({ page }) => {
  const wrong = await enter(page)
  await room(page)
  let away = true
  await page.route('**/api/chat/files/*', (r) => (away && r.request().resourceType() !== 'xhr' ? r.abort() : r.continue()))
  await drops(page, [{ name: 'torn.png', data: Buffer.from('no picture') }, { name: 'clip.mp4', data: Buffer.from('no film') }, { name: 'good.png', data: PNG }])
  await expect(page.getByRole('list', { name: 'What comes along' }).getByRole('button', { name: /^Take out/ })).toHaveCount(3)
  await words(page).press('Enter')
  await expect(front(page).getByRole('button', { name: 'Open good.png large' })).toHaveCount(1)
  away = false
  await expect(front(page).getByRole('link', { name: 'Save torn.png' })).toContainText('Can’t be shown here', { timeout: 15_000 })
  await expect(front(page).getByRole('link', { name: 'Save clip.mp4' })).toContainText('Can’t be played here', { timeout: 15_000 })
  await expect.poll(() => front(page).getByRole('img', { name: 'good.png' }).evaluate((e: HTMLImageElement) => e.naturalWidth), { timeout: 15_000 }).toBe(1)
  expect(wrong.filter((w) => !/Failed to load|ERR_/.test(w))).toEqual([])
})

test('files that were added outlive a reload, and one that does not come leaves the cursor in the box', async ({ page }) => {
  const wrong = await enter(page)
  await room(page)
  await words(page).fill('Look')
  await drops(page, [{ name: 'nothing.txt', data: Buffer.alloc(0) }])
  await expect(page.getByRole('alert')).toHaveText('nothing.txt is empty.')
  await expect(words(page)).toBeFocused()
  await drops(page, [{ name: 'perch.png', data: PNG }, { name: 'list.txt', data: Buffer.from('one') }])
  const tray = page.getByRole('list', { name: 'What comes along' })
  await expect(tray.getByRole('button', { name: /^Take out/ })).toHaveCount(2)
  await page.reload()
  await expect(words(page)).toHaveValue('Look')
  await tray.getByRole('button', { name: 'Take out list.txt' }).click()
  await page.reload()
  await expect(tray.getByRole('listitem')).toHaveCount(1)
  await words(page).press('Enter')
  await expect(front(page).getByRole('button', { name: 'Open perch.png large' })).toBeVisible()
  await page.reload()
  await expect(words(page)).toHaveValue('')
  await expect(tray).toHaveCount(0)
  expect(wrong).toEqual([])
})

test('a file that did not come stays in the box to be tried again; many say how many they are, and which stayed out', async ({ page }) => {
  const wrong = await enter(page)
  await room(page)
  const tray = page.getByRole('list', { name: 'What comes along' })
  await page.route('**/api/chat/files?name=*', (r) => r.abort())
  await drops(page, [{ name: 'perch.png', data: PNG }, { name: 'trout.txt', data: Buffer.from('one') }])
  await expect(tray.getByRole('button', { name: /Try again$/ })).toHaveCount(2)
  await page.unroute('**/api/chat/files?name=*')
  await tray.getByRole('button', { name: 'trout.txt failed. Try again' }).click()
  await expect(tray.getByRole('button', { name: /Try again$/ })).toHaveCount(0)
  await expect(tray.getByRole('button', { name: /^Take out/ })).toHaveCount(2)
  await drops(page, Array.from({ length: 21 }, (_, i) => ({ name: `n${i}.txt`, data: Buffer.from('12345') })))
  await expect(page.getByText('20 files go with one message. The last 3 stayed out, from n18.txt on.')).toBeVisible()
  await expect(page.getByText(/^20 files, \d+ bytes|^20 files, \d+ kB/)).toBeVisible()
  await expect(tray.getByRole('button', { name: 'Take out n17.txt' })).toBeInViewport()
  await page.getByRole('button', { name: 'Take all out' }).click()
  await expect(tray).toHaveCount(0)
  expect(wrong.filter((w) => !/ERR_FAILED/.test(w))).toEqual([])
})

test('Find finds a file by its name, and shows pictures', async ({ page }) => {
  const wrong = await enter(page)
  await room(page)
  await words(page).fill('From the river')
  await drops(page, [{ name: 'otter.png', data: PNG }, { name: 'marsh-list.txt', data: Buffer.from('one') }])
  await expect(page.getByRole('button', { name: /^Take out/ })).toHaveCount(2)
  await words(page).press('Enter')
  await expect(front(page)).toContainText('From the river')
  await page.getByRole('button', { name: 'Find', exact: true }).last().click()
  const box = page.getByRole('dialog', { name: 'Find' }), hit = box.getByRole('listitem')
  await box.getByLabel('Find something somebody said').fill('marsh')
  await expect(hit.locator('mark')).toHaveText('marsh')
  await expect(hit).toContainText('From the river')
  await box.getByLabel('Find something somebody said').fill('')
  await box.getByRole('button', { name: 'Pictures' }).click()
  await expect(hit.locator('.tfp img')).toHaveJSProperty('naturalWidth', 1)
  await hit.getByRole('button').click()
  await expect(front(page).getByRole('button', { name: 'Open otter.png large' })).toBeVisible()
  expect(wrong).toEqual([])
})

test('sent while its files are still on their way, a message goes out with the last of them, unless one writes on', async ({ page }) => {
  const wrong = await enter(page)
  await room(page)
  let go = () => {}
  const hold = () => { const held = new Promise<void>((done) => { go = done }); return held }
  let held = hold()
  await page.route('**/api/chat/files?name=*', async (r) => { await held; await r.continue() })
  await words(page).fill('With a picture')
  await drops(page, [{ name: 'perch.png', data: PNG }])
  await words(page).press('Enter')
  await expect(page.getByText('It goes out when the files are here')).toBeVisible()
  await words(page).press('Enter')
  go()
  await expect(front(page)).toContainText('With a picture')
  await expect(front(page).getByRole('button', { name: 'Open perch.png large' })).toHaveCount(1)
  await expect(words(page)).toHaveValue('')
  await expect(words(page)).toBeFocused()
  held = hold()
  await words(page).fill('Another')
  await drops(page, [{ name: 'trout.png', data: PNG }])
  await words(page).press('Enter')
  await words(page).pressSequentially(' one')
  await expect(page.getByText('It goes out when the files are here')).toHaveCount(0)
  go()
  await expect(page.getByRole('button', { name: 'Take out trout.png' })).toBeVisible()
  await expect(words(page)).toHaveValue('Another one')
  await words(page).press('Enter')
  await expect(front(page)).toContainText('Another one')
  await expect(page.locator('.grp').getByText('With a picture', { exact: true })).toHaveCount(1)
  expect(wrong).toEqual([])
})

test('pictures are brought with “Add something”, stand in the message, and open large one after the other', async ({ page }) => {
  const wrong = await enter(page)
  await room(page)
  await page.getByRole('button', { name: 'Add something' }).click()
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('button', { name: 'Pictures' }).click()])
  expect(await chooser.element().getAttribute('accept')).toContain('image/png')
  await chooser.setFiles([1, 2, 3, 4, 5].map((n) => ({ name: `perch-${n}.png`, mimeType: 'image/png', buffer: PNG })))
  await expect(page.getByRole('list', { name: 'What comes along' }).getByRole('img')).toHaveCount(5)
  await words(page).press('Enter')
  await expect(front(page).getByRole('button', { name: /large$/ })).toHaveCount(4)
  await expect(front(page)).toContainText('+1')
  // they stay inside the message, however narrow it is
  for (const width of [1440, 1100, 390]) {
    await page.setViewportSize({ width, height: 800 })
    await expect.poll(() => front(page).locator('.mpx').evaluate((el) => el.getBoundingClientRect().right - el.closest('.gwd')!.getBoundingClientRect().right)).toBeLessThanOrEqual(0)
  }
  await page.setViewportSize({ width: 1100, height: 800 })
  await front(page).getByRole('button', { name: 'Open perch-4.png large' }).click()
  const box = page.getByRole('dialog')
  await expect(box).toContainText('4 of 5')
  await page.keyboard.press('ArrowRight')
  await expect(box.getByRole('img', { name: 'perch-5.png' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(box).toHaveCount(0)
  expect(wrong).toEqual([])
})

test('words have form: typed as marks, put there by buttons and keys, and nothing in them becomes markup', async ({ page }) => {
  const wrong = await enter(page)
  await room(page)
  await words(page).fill('# Tides\nThe **tower** is _late_, `x * y`, snake_case_name.\n- one\n  - two\n1. first\n\n> said Moss\n\n| Clock | Late |\n|---|---|\n| [Tower](https://example.com/t) | <img src=x onerror=alert(1)> |\n\n[here](https://example.com/a) [not](javascript:alert(1))')
  await words(page).press('Enter')
  const said = front(page).locator('.rch').first()
  await expect(said.getByRole('heading', { name: 'Tides' })).toBeVisible()
  await expect(said.locator('strong')).toHaveText('tower')
  await expect(said.locator('em')).toHaveText('late')
  await expect(said.locator('code')).toHaveText('x * y')
  await expect(said).toContainText('snake_case_name')
  await expect(said.locator('ul ul li')).toHaveText('two')
  await expect(said.locator('blockquote')).toHaveText('said Moss')
  await expect(said.getByRole('cell', { name: '<img src=x onerror=alert(1)>' })).toBeVisible()
  await expect(said.getByRole('link')).toHaveCount(2)
  await expect(said.getByRole('cell').getByRole('link', { name: 'Tower' })).toHaveAttribute('href', 'https://example.com/t')
  await expect(said.getByRole('link', { name: 'here' })).toHaveAttribute('href', 'https://example.com/a')
  // the keys and the buttons put the marks
  await words(page).fill('tower')
  await words(page).press('ControlOrMeta+a')
  await words(page).press('ControlOrMeta+b')
  await expect(words(page)).toHaveValue('**tower**')
  await words(page).press('ControlOrMeta+b')
  await expect(words(page)).toHaveValue('tower')
  await page.getByRole('button', { name: 'Form of the words' }).click()
  await page.getByRole('button', { name: 'List', exact: true }).click()
  await expect(words(page)).toHaveValue('- tower')
  await words(page).press('End')
  await words(page).press('Shift+Enter')
  await page.keyboard.type('harbour')
  await expect(words(page)).toHaveValue('- tower\n- harbour')
  await page.getByRole('button', { name: 'See it' }).click()
  await expect(page.getByLabel('How it will look').locator('li')).toHaveText(['tower', 'harbour'])
  await page.getByRole('button', { name: 'Write on' }).click()
  await expect(words(page)).toHaveValue('- tower\n- harbour')
  expect(wrong).toEqual([])
})

test('numbers in a list are the ones that were written, whatever stands between them', async ({ page }) => {
  const wrong = await enter(page), r = await room(page)
  /** Every list of the newest message: what stands before each line of it, as the browser counts. */
  const marks = () => front(page).locator('.rch').first().evaluate((x) => [...x.querySelectorAll('ol, ul')].map((l) => { let n = l.tagName === 'OL' ? (l as HTMLOListElement).start - 1 : NaN; return [...l.children].map((li) => (Number.isNaN(n) ? '•' : (n = li.hasAttribute('value') ? (li as HTMLLIElement).value : n + 1))).join(' ') }))
  const say = async (text: string, last: string) => { v.say(1, r.id, text); await expect(front(page)).toContainText(last); return marks() }
  // numbered headings with points under them that are not indented
  expect(await say('1. **Take over**\n- a\n- b\n- c\n- d\n- e\n- f\n\n2. **Factory**\n\n3. **Channel**\n- g\n- h\n- the end', 'the end')).toEqual(['1', '• • • • • •', '2', '3', '• • •'])
  expect(await say('1. One\n- a\n  - deeper\n- b\n2. Two\n   - c\n4. Four, it is done', 'it is done')).toEqual(['1 2 4', '• •', '•', '•'])
  // the same number on every line means: count for me; points and then numbers are two lists
  expect(await say('1. x\n1. y\n1. last of three', 'last of three')).toEqual(['1 2 3'])
  expect(await say('- p\n- q\n1. r\n2. all of it', 'all of it')).toEqual(['• •', '1 2'])
  expect(wrong).toEqual([])
})

test('a long text that is pasted comes along as a card, and opens beside the chat; so does an agent’s long code', async ({ page }) => {
  const wrong = await enter(page), r = await room(page), code = Array.from({ length: 40 }, (_, i) => `def tide_${i}(now):`).join('\n')
  // a short one goes into the box by itself
  expect(await paste(page, 'only a few words')).toBe(true)
  expect(await paste(page, code)).toBe(false)
  await expect(page.getByRole('button', { name: 'Take out pasted.py' })).toBeVisible()
  await expect(words(page)).toHaveValue('')
  await words(page).press('Enter')
  await front(page).getByRole('button', { name: 'Open pasted.py' }).click()
  const beside = page.getByRole('region', { name: 'pasted.py' })
  await expect(beside).toContainText('40 lines')
  await expect(beside.locator('.fln')).toHaveCount(40)
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(beside).toHaveCount(0)
  v.say(2, r.id, `Here it is:\n\n\`\`\`kotlin\n${Array.from({ length: 30 }, (_, i) => `val a${i} = ${i}`).join('\n')}\n\`\`\``)
  await load(page, r.id)
  await front(page).getByRole('button', { name: 'Open code.kt' }).click()
  await expect(page.getByRole('region', { name: 'code.kt' })).toContainText('val a29 = 29')
  // a document is read, or seen as it was written
  await page.getByRole('button', { name: 'Add something' }).click()
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('button', { name: 'Any files' }).click()])
  await chooser.setFiles([{ name: 'plan.md', mimeType: 'text/markdown', buffer: Buffer.from('# Plan\n\n**Measure** first.') }])
  await page.getByRole('button', { name: 'Take out plan.md' }).waitFor()
  await words(page).press('Enter')
  await front(page).getByRole('button', { name: 'Open plan.md' }).click()
  const plan = page.getByRole('region', { name: 'plan.md' })
  await expect(plan.locator('strong')).toHaveText('Measure')
  await plan.getByRole('button', { name: 'As written' }).click()
  await expect(plan).toContainText('**Measure** first.')
  // on a phone there is no room beside it
  await plan.getByRole('button', { name: 'Close' }).click()
  await page.setViewportSize({ width: 390, height: 800 })
  await front(page).getByRole('button', { name: 'Open plan.md' }).click()
  await expect(page.getByRole('dialog').locator('strong')).toHaveText('Measure')
  expect(wrong).toEqual([])
})

test('what was begun is still there after a reload, and gone once it was sent', async ({ page }) => {
  await enter(page)
  await room(page)
  await words(page).fill('Half a thought')
  await page.waitForTimeout(600)
  await page.reload()
  await expect(words(page)).toHaveValue('Half a thought')
  await words(page).press('Enter')
  await expect(front(page)).toContainText('Half a thought')
  await page.reload()
  await expect(words(page)).toHaveValue('')
})

test('without a microphone the button is there, and says what else can be done', async ({ page }) => {
  await page.addInitScript(() => { Object.defineProperty(navigator, 'mediaDevices', { value: undefined }) })
  await enter(page)
  await room(page)
  await page.getByRole('button', { name: 'Say it aloud' }).click()
  await expect(page.getByRole('dialog')).toContainText('In the Evoflock app it works')
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('button', { name: 'Choose a sound' }).click()])
  expect(await chooser.element().getAttribute('accept')).toBe('audio/*')
})

test('in the desktop app the app records, and the small chat has the same buttons', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'mediaDevices', { value: undefined })
    const w = window as any; w.asked = []
    w.wrenApp = { record: async (what: string) => { if (what !== 'level') w.asked.push(what); return what === 'level' ? 0.5 : what === 'stop' ? { bytes: new Uint8Array([26, 69, 223, 163]), type: 'audio/webm' } : undefined } }
  })
  await enter(page)
  const r = await room(page)
  await page.evaluate(() => { location.hash = '#/c/1' })
  await expect(page.getByRole('heading', { name: /^Alba is/ })).toBeVisible()
  await page.evaluate((id) => import('/edge.js' as string).then((m) => m.talkTo({ room: id })), r.id)
  const small = page.getByRole('region', { name: 'Talk' })
  await expect(small.getByRole('button', { name: 'Add pictures' })).toBeVisible()
  await expect(small.getByRole('button', { name: 'Add files' })).toBeVisible()
  await small.getByRole('button', { name: 'Say it aloud' }).click()
  await expect(small).toContainText('Listening to you')
  await small.getByRole('button', { name: 'Send what you said' }).click()
  await expect(page.getByRole('log').getByRole('button', { name: /^Play voice-.*\.weba$/ })).toBeVisible()
  expect(await page.evaluate(() => (window as any).asked)).toEqual(['start', 'stop'])
  // closing the chat closes the microphone
  await small.getByRole('button', { name: 'Say it aloud' }).click()
  await expect(small).toContainText('Listening to you')
  await small.getByRole('button', { name: 'Close', exact: true }).click()
  await expect.poll(() => page.evaluate(() => (window as any).asked.at(-1))).toBe('drop')
})

test('in the desktop app what you say is written down once that is fetched, and stands under the sound', async ({ page }) => {
  const wav = quiet(2, 44_100).toString('base64')
  await page.addInitScript((b) => {
    const w = window as any; w.heard = []; w.is = { state: 'none', percent: 0, trouble: null, fetches: 500, takes: 720 }
    w.wrenApp = {
      record: async (what: string) => (what === 'level' ? 0.5 : what === 'stop' ? { bytes: Uint8Array.from(atob(b), (c) => c.charCodeAt(0)), type: 'audio/webm' } : undefined),
      speech: async (what: unknown) => {
        if (what === 'bring') w.is = { ...w.is, state: 'fetching', percent: 40 }
        if (typeof what === 'string') return w.is
        w.heard.push((what as Float32Array).length)
        if (w.breaks) throw new Error('It broke off.')
        return w.says ?? ' The bell should be softer. '
      },
    }
  }, wav)
  await enter(page)
  await room(page)
  const mic = page.getByRole('button', { name: 'Say it aloud' }), send = page.getByRole('button', { name: 'Send what you said' }), last = page.locator('.tl > li[data-id]').last()
  await mic.click()
  await expect(page.getByText('Fetches 500 MB once.')).toBeVisible()
  for (const width of [320, 390, 960, 1100]) {
    await page.setViewportSize({ width, height: 800 })
    await expect(page.getByRole('button', { name: 'Write down my words' })).toBeInViewport()
    expect(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth), String(width)).toBe(false)
  }
  await expect(page.getByRole('button', { name: 'Read the words before you send it' })).toHaveCount(0)
  await page.getByRole('button', { name: 'Write down my words' }).click()
  await expect(page.getByText('Getting what writes down your words: 40 %')).toBeVisible()
  await page.evaluate(() => { (window as any).is = { ...(window as any).is, state: 'here' } })
  await expect(page.getByRole('button', { name: 'Read the words before you send it' })).toBeVisible()
  await send.click()
  await expect(last.locator('.tbg')).toHaveText('The bell should be softer.')
  // the sound stands above its words
  const play = last.getByRole('button', { name: /^Play voice-/ })
  expect((await play.boundingBox())!.y).toBeLessThan((await last.locator('.tbg').boundingBox())!.y)
  expect(await page.evaluate(() => (window as any).heard)).toEqual([32_000])
  // read and mended before it is sent, after what was typed already
  await words(page).fill('Hello.')
  await mic.click()
  await page.getByRole('button', { name: 'Read the words before you send it' }).click()
  await expect(words(page)).toHaveValue('Hello.\nThe bell should be softer.')
  await expect(page.locator('.tl > li[data-id]')).toHaveCount(1)
  await words(page).fill('The bell should be louder.')
  await words(page).press('Enter')
  await expect(page.locator('.tl > li[data-id]')).toHaveCount(2)
  await expect(last.locator('.tbg')).toHaveText('The bell should be louder.')
  await expect(last.getByRole('button', { name: /^Play voice-/ })).toBeVisible()
  // very much of it goes along as a file; when it can't be written down the sound goes alone, and that is said
  await page.evaluate(() => { (window as any).says = 'so many words '.repeat(400) })
  await mic.click(); await send.click()
  await expect(page.locator('.tl > li[data-id]')).toHaveCount(3)
  await expect(last).toContainText(/voice-[\d-]+\.txt/)
  await page.evaluate(() => { (window as any).breaks = true })
  await mic.click(); await send.click()
  await expect(page.getByText('so only the sound goes')).toBeVisible()
  await expect(page.locator('.tl > li[data-id]')).toHaveCount(4)
  await expect(last.locator('.tbg')).toHaveCount(0)
})

test('a "/" shows what the house can do, and what came of it', async ({ page }) => {
  const wrong = await enter(page)
  await room(page)
  await words(page).fill('/ho')
  await page.getByRole('group', { name: 'What you can ask for' }).getByRole('button', { name: /\/how/ }).click()
  await expect(words(page)).toHaveValue('/how ')
  await words(page).fill('/how Moss')
  await words(page).press('Enter')
  const told = page.getByRole('group', { name: 'What came of /how Moss' })
  await expect(told).toContainText('Moss')
  await expect(page.locator('.tl > li[data-id]')).toHaveCount(0) // it is no word of the chat
  await words(page).fill('/pause Pip')
  await words(page).press('Enter')
  const paused = page.getByRole('group', { name: 'What came of /pause Pip' })
  await expect(paused).toContainText('on pause')
  await words(page).fill('/go Pip')
  await words(page).press('Enter')
  await expect(page.getByRole('group', { name: 'What came of /go Pip' })).toContainText('goes on')
  // it stays there
  await page.reload()
  await expect(told).toBeVisible()
  expect(wrong).toEqual([])
})

test('a room is opened, changed and closed; its words can still be found', async ({ page }) => {
  const wrong = await enter(page)
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: /^Talks/ }).click()
  await page.getByRole('button', { name: 'Open a room' }).click()
  const box = page.getByRole('dialog')
  // it has its looks on a page that is not Talk, too
  await expect(box.getByRole('group', { name: 'Who may come in' })).toHaveCSS('display', 'flex')
  await box.getByRole('button', { name: 'Alba' }).click()
  await box.getByRole('button', { name: 'Moss' }).click()
  await box.getByLabel('Name of the room').fill('Low water')
  await box.getByRole('button', { name: 'Open it' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Low water' })).toBeVisible()
  await words(page).fill('Marzipan at dawn')
  await words(page).press('Enter')
  await expect(front(page)).toContainText('Marzipan')
  await page.getByRole('button', { name: 'Who is in this room, and its name' }).click()
  await box.getByLabel('Name of the room').fill('High water')
  await box.getByRole('button', { name: 'Keep it so' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'High water' })).toBeVisible()
  await page.getByRole('button', { name: 'Find', exact: true }).click()
  await page.getByLabel('Find something somebody said').fill('marzipan')
  await expect(box.getByText('Marzipan at dawn')).toBeVisible()
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Who is in this room, and its name' }).click()
  await box.getByRole('button', { name: 'Close this room' }).click()
  await page.getByRole('dialog').last().getByRole('button', { name: /^Close/ }).last().click()
  await expect(page.getByRole('link', { name: 'High water' })).toHaveCount(0)
  await page.evaluate(() => { location.hash = '#/talk/987654' })
  await expect(page.getByRole('heading', { name: 'This room is not open' })).toBeVisible()
  expect(wrong).toEqual([])
})

test('the small chat has faces and commands, and shares what you began to write with the page', async ({ page }) => {
  const wrong = await enter(page), r = await room(page)
  v.say(2, r.id, 'I am here.')
  await page.evaluate(() => { location.hash = '#/c/2' })
  await page.evaluate(() => import('/lib/chat.js' as string).then((m) => m.loadChat())) // its head comes with the next look at the rooms, within 6 seconds
  await page.getByRole('button', { name: `Talk to ${r.name}` }).click()
  const small = page.getByLabel('Your words')
  await expect(page.getByRole('log')).toContainText('I am here.')
  await page.getByRole('button', { name: 'Give it a face' }).last().click()
  await page.getByRole('group', { name: 'How it feels' }).getByRole('button', { name: /^yes,/ }).click()
  await expect(page.getByRole('log').getByRole('button', { name: 'yes, you' })).toBeVisible()
  await small.fill('/how Moss')
  await small.press('Enter')
  await expect(page.getByRole('log').getByRole('group', { name: 'What came of /how Moss' })).toBeVisible()
  await small.fill('Half a sentence')
  await page.getByRole('link', { name: 'Open it large' }).click()
  await expect(words(page)).toHaveValue('Half a sentence')
  expect(wrong).toEqual([])
})

test('the small chat keeps its place at the edge while words of yours are not sent, and finds a room whatever its accents', async ({ page }) => {
  const wrong = await enter(page), load = () => page.evaluate(() => import('/lib/chat.js' as string).then((m) => m.loadChat()))
  const mine = (await api<{ room: { id: number; name: string } }>(page, 'POST', '/chat/rooms', { name: 'Łódź café', members: [1, 2] })).room
  // more wrote than have room there
  for (let i = 0; i < 7; i++) { const r = (await api<{ room: { id: number } }>(page, 'POST', '/chat/rooms', { name: `Loud ${i}`, members: [1, 2] })).room; v.say(2, r.id, 'Hello.') }
  await page.evaluate(() => { location.hash = '#/c/2' }); await load()
  await page.getByRole('button', { name: /^Everyone else/ }).click()
  await page.getByRole('searchbox', { name: 'Find someone' }).fill('cafe lod')
  await expect(page.locator('.ldr .go')).toHaveCount(1)
  await page.locator('.ldr .go').click()
  await page.getByLabel('Your words').fill('Half a sentence')
  await page.keyboard.press('Escape')
  const head = page.getByRole('button', { name: `Talk to ${mine.name}, your words are not sent yet` })
  await expect(head).toBeVisible()
  await expect(page.getByRole('button', { name: /^Talk to Loud/ }).first()).toBeVisible()
  await head.click()
  await expect(page.getByLabel('Your words')).toHaveValue('Half a sentence')
  await page.getByLabel('Your words').fill('')
  await page.keyboard.press('Escape')
  await expect(page.getByRole('button', { name: `Talk to ${mine.name}`, exact: true })).toBeVisible()
  expect(wrong).toEqual([])
})

test('when the words don’t come, it says so and tries again', async ({ page }) => {
  await enter(page)
  const { room: r } = await api<{ room: { id: number } }>(page, 'POST', '/chat/rooms', { name: 'Fog', members: [1, 2] })
  await page.evaluate(() => import('/lib/chat.js' as string).then((m) => m.loadChat()))
  await page.route(`**/chat/rooms/${r.id}/messages*`, (x) => x.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"It broke."}' }))
  await page.evaluate((id) => { location.hash = `#/talk/${id}` }, r.id)
  await expect(page.getByRole('alert')).toContainText('It broke.')
  await words(page).fill('Don’t lose me')
  await words(page).press('Enter')
  await expect(words(page)).toHaveValue('Don’t lose me')
  await page.unroute(`**/chat/rooms/${r.id}/messages*`)
  await page.getByRole('button', { name: 'Try again' }).click()
  await expect(page.getByText('Nobody has said anything yet.')).toBeVisible()
})

for (const theme of ['dark', 'light']) {
  test(`Talk fits every width, can be pressed on a phone and read: ${theme}`, async ({ page }) => {
    const wrong = await enter(page, '#/talk', { theme }), r = await room(page, ['A long one, '.repeat(40), 'Averylongwordthatneverends'.repeat(12)])
    const id = v.say(1, r.id, 'Which one is it?')
    v.face(2, id, 'hmm')
    await expect(front(page)).toContainText('Which one')
    for (const width of [320, 390, 700, 959, 960, 1100, 1440, 2200]) {
      await page.setViewportSize({ width, height: 800 })
      await expect(page.locator('html')).toHaveClass(width < 960 ? /\bm\b/ : /^(?!.*\bm\b)/)
      expect(await page.evaluate(() => [document.documentElement, document.querySelector('#page > .body')!].some((e) => e.scrollWidth > e.clientWidth)), String(width)).toBe(false)
      await expect(words(page)).toBeInViewport()
      // while the page still glides into its place, 44 px are measured as 43.99997
      if (width === 390) expect(await page.evaluate(() => [...document.querySelectorAll('#pg a, #pg button')].filter((e) => { const b = e.getBoundingClientRect(); return b.width > 0 && !e.classList.contains('skip') && !e.closest('p') && (b.height < 43.9 || b.width < 43.9) }).map((e) => e.outerHTML.slice(0, 120)))).toEqual([])
    }
    expect(await page.evaluate(() => [...document.querySelectorAll('#pg *')].filter((e) => [...e.childNodes].some((n) => n.nodeType === 3 && n.nodeValue!.trim()) && (e as HTMLElement).offsetParent && !e.closest('.vh,.skip') && parseFloat(getComputedStyle(e).fontSize) < 14).map((e) => e.textContent))).toEqual([])
    expect(wrong).toEqual([])
  })
}

test('in a room of more each has its face and its name in its colour, large and small, and what one says in a row has one head', async ({ page }) => {
  const wrong = await enter(page), r = await room(page, ['Which clock is right?'])
  v.say(1, r.id, 'The one at the harbour.'); v.say(1, r.id, 'I looked twice.'); v.say(2, r.id, 'The other is slow.')
  await expect(front(page)).toContainText('The other is slow.')
  const rows = page.locator('.tl > .grw'), row = (text: string) => rows.filter({ hasText: text })
  await expect(rows).toHaveCount(4)
  // all begin at the same edge
  expect(new Set(await rows.locator('.tbg').evaluateAll((l) => l.map((e) => Math.round(e.getBoundingClientRect().left)))).size).toBe(1)
  for (const [text, name, face] of [['Which clock', 'You', '.tyou'], ['The one at', 'Alba', '.cr'], ['The other', 'Moss', '.cr']] as const) {
    await expect(row(text).locator('.gnm')).toHaveText(name)
    await expect(row(text).locator(`.gav ${face}`)).toBeVisible()
  }
  expect(new Set(await page.locator('.tl .gnm').evaluateAll((l) => l.map((e) => getComputedStyle(e).color))).size).toBe(3)
  // what it goes on with has no head, only its time, and says whose it is to those who hear the page
  await expect(row('I looked twice.').locator('.gnm, .gav .cr')).toHaveCount(0)
  await expect(row('I looked twice.').getByRole('button', { name: /^Alba, \d+:\d\d$/ })).toHaveCount(1)
  // what can be done comes with the pointer, and is done with the one under it
  await row('The one at').hover()
  await row('The one at').getByRole('button', { name: 'Answer' }).click()
  await expect(page.locator('.tgq')).toContainText('The one at the harbour.')
  await expect(front(page)).toContainText('The one at the harbour.')
  // the small chat at the edge
  await page.evaluate(() => { location.hash = '#/c/1' })
  await expect(page.getByRole('heading', { name: /^Alba is/ })).toBeVisible()
  await page.evaluate((id) => import('/edge.js' as string).then((m) => m.talkTo({ room: id })), r.id)
  const small = page.locator('.ldm.grp')
  await expect(small).toHaveCount(4)
  await expect(small.locator('small:not(.vh) .gnm')).toHaveText(['You', 'Alba', 'Moss'])
  await expect(small.locator('.gav > *')).toHaveCount(3)
  expect(wrong).toEqual([])
})

test('with one alone it reads the same: a face and a name for each, all at one edge, yours on another ground, large and small', async ({ page }) => {
  const wrong = await enter(page), r = { id: await page.evaluate(() => import('/lib/chat.js' as string).then((m) => m.roomWith(1).id)) as number }
  await api(page, 'POST', `/chat/rooms/${r.id}/messages`, { text: 'Which clock is right?' })
  await page.evaluate((id) => { location.hash = `#/talk/${id}` }, r.id)
  house.brain(1, (db) => db.prepare("INSERT INTO messages (direction, text, at) VALUES ('out', ?, ?)").run('The one at the harbour.\n\nThe other is slow.', Date.now()))
  await expect(front(page)).toContainText('The one at the harbour.')
  const look = (at: string) => page.locator(at).last().evaluate((e) => ({ left: Math.round(e.getBoundingClientRect().left), ground: getComputedStyle(e.closest('.grw, .ldm')!).backgroundColor }))
  const mine = await look('.tl > .mine .tbg'), theirs = await look('.tl > .grw:not(.mine) .tbg')
  expect(mine.left).toBe(theirs.left)
  expect(mine.ground).not.toBe(theirs.ground)
  await expect(page.locator('.tl > .mine').last().locator('.gnm')).toHaveText('You')
  await expect(page.locator('.tl > .grw:not(.mine)').last().locator('.gnm')).toHaveText('Alba')
  await expect(page.locator('.tl > .grw:not(.mine)').last().locator('.gav .cr')).toBeVisible()
  // the small chat at the edge
  await page.evaluate(() => { location.hash = '#/c/1' })
  await expect(page.getByRole('heading', { name: /^Alba is/ })).toBeVisible()
  await page.evaluate((id) => import('/edge.js' as string).then((m) => m.talkTo({ room: id })), r.id)
  await expect(page.locator('.ldm.me .ldb').last()).toHaveText('Which clock is right?')
  await page.waitForTimeout(600)
  const small = await look('.ldm.me .ldb'), other = await look('.ldm[role=article]:not(.me) .ldb')
  expect(small.left).toBe(other.left)
  expect(small.ground).not.toBe(other.ground)
  // the lines it wrote stay lines
  expect(await page.locator('.ldm[role=article]:not(.me) .ldb').last().evaluate((e) => (e as HTMLElement).innerText)).toContain('harbour.\n\nThe other')
  expect(wrong).toEqual([])
})

/** How far what is in the list moves from one picture to the next, while `during` goes on: the biggest step of any of its words, and in how many pictures something moved. */
async function moves(page: Page, list: string, during: () => Promise<unknown>): Promise<{ most: number; times: number }> {
  await page.evaluate((at) => {
    const w = window as any, seen = () => new Map([...document.querySelectorAll(`${at} [data-id]:is(li, .ldm)`)].map((e) => [(e as HTMLElement).dataset.id, e.getBoundingClientRect().top] as const))
    let was = seen(); w.most = 0; w.times = 0; w.on = true
    const look = () => { const now = seen(); let far = 0; for (const [id, y] of now) { const o = was.get(id); if (o !== undefined && o > 80 && o < 700) far = Math.max(far, Math.abs(y - o)) } was = now; w.most = Math.max(w.most, far); if (far > 0.5) w.times++; if (w.on) requestAnimationFrame(look) }
    requestAnimationFrame(look)
  }, list)
  await during()
  return page.evaluate(() => { const w = window as any; w.on = false; return { most: w.most, times: w.times } })
}
const load = (page: Page, id: number) => page.evaluate((r) => import('/lib/chat.js' as string).then((m) => m.loadWords(r)), id)

for (const small of [false, true]) test(`${small ? 'the small chat' : 'Talk'} scrolls under the hand, and new or older words don’t move what is read`, async ({ page }) => {
  const wrong = await enter(page), r = await room(page), list = small ? '.ldl' : '.tks'
  for (let i = 1; i <= 90; i++) v.say(1 + (i % 3), r.id, `Word number ${i}. ${'The tide clock runs a little late. '.repeat(1 + (i % 4))}`)
  await load(page, r.id)
  if (small) {
    await page.evaluate(() => { location.hash = '#/c/1' })
    await expect(page.getByRole('heading', { name: /^Alba is/ })).toBeVisible()
    await page.evaluate((id) => import('/edge.js' as string).then((m) => m.talkTo({ room: id })), r.id)
  }
  const top = () => page.locator(list).evaluate((e) => e.scrollTop), left = () => page.locator(list).evaluate((e) => e.scrollHeight - e.clientHeight - e.scrollTop)
  await expect(page.locator(list)).toContainText('Word number 90')
  await expect.poll(left).toBeLessThan(2)
  await page.waitForTimeout(700)
  await page.locator(list).hover()
  const wheel = async (n: number, by: number) => { for (let i = 0; i < n; i++) { await page.mouse.wheel(0, by); await page.waitForTimeout(16) } await page.waitForTimeout(200) }
  // as far as the hand goes, and no message further at once; some of its steps can fall into one picture
  const before = await top()
  expect((await moves(page, list, () => wheel(25, -20))).most).toBeLessThan(200)
  expect(Math.abs(before - (await top()) - 500)).toBeLessThan(3)
  // somebody says something: it stays where it was
  expect((await moves(page, list, async () => { v.say(2, r.id, 'Something new.'); await load(page, r.id); await page.waitForTimeout(300) })).most).toBeLessThan(1)
  // the oldest come in over it while it goes on
  expect((await moves(page, list, () => wheel(110, -100))).most).toBeLessThan(900)
  await expect(page.locator(list)).toContainText('Word number 20.')
  if (!small) await page.getByRole('button', { name: 'To now' }).click()
  else await page.locator(list).evaluate((e) => { e.scrollTop = e.scrollHeight })
  await expect.poll(left).toBeLessThan(2)
  // at the end, what comes is followed, gliding
  v.say(3, r.id, 'The last of all. '.repeat(12))
  expect((await moves(page, list, async () => { await load(page, r.id); await page.waitForTimeout(1200) })).times).toBeGreaterThan(1)
  expect(await left()).toBeLessThan(2)
  expect(wrong).toEqual([])
})

/** So many quiet seconds. */
function quiet(seconds: number, rate = 8000): Buffer {
  const n = seconds * rate, wav = Buffer.alloc(44 + n, 128)
  wav.write('RIFF', 0); wav.writeUInt32LE(36 + n, 4); wav.write('WAVEfmt ', 8); wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22); wav.writeUInt32LE(rate, 24); wav.writeUInt32LE(rate, 28); wav.writeUInt16LE(1, 32); wav.writeUInt16LE(8, 34); wav.write('data', 36); wav.writeUInt32LE(n, 40)
  return wav
}
test('a sound comes whole before it plays, however slowly, and a failure says why', async ({ page }) => {
  await enter(page)
  await room(page)
  let asked = 0, held = () => {}, none = false
  await page.route('**/api/chat/files/*', async (r) => {
    if (r.request().method() !== 'GET') return r.fallback()
    asked++
    if (none) return r.fulfill({ status: 404, json: { error: 'no such file' } })
    await new Promise<void>((ok) => { held = ok })
    await r.fallback()
  })
  const send = async (name: string) => {
    await page.getByRole('button', { name: 'Add something' }).click()
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('button', { name: 'Any files' }).click()])
    // too long to come before anybody asks for it
    await chooser.setFiles([{ name, mimeType: 'audio/wav', buffer: quiet(60, 44_100) }])
    await page.getByRole('button', { name: 'Send' }).click()
    await expect(page.getByRole('button', { name: `Play ${name}` })).toBeVisible()
  }
  await send('song.wav')
  expect(asked).toBe(0)
  await page.getByRole('button', { name: 'Play song.wav' }).click()
  await expect(page.getByText(/^Loading \d+%$/)).toBeVisible()
  // pressed again because nothing is heard yet: no word of a failure, and it plays when it is there
  await page.getByRole('button', { name: 'Stop song.wav' }).click()
  await page.getByRole('button', { name: 'Play song.wav' }).click()
  await expect(page.getByRole('alert')).toHaveCount(0)
  held()
  const el = page.locator('.lsn audio').first()
  await expect.poll(() => el.evaluate((a: HTMLAudioElement) => !a.paused && a.currentTime > 0)).toBe(true)
  await expect(page.getByText(/ of 1:00/)).toBeVisible()
  // all of it is there: jumping asks for nothing more, and neither does playing it again
  await el.evaluate((a: HTMLAudioElement) => { a.currentTime = 50 })
  await page.getByRole('button', { name: 'Stop song.wav' }).click()
  await page.getByRole('button', { name: 'Play song.wav' }).click()
  await expect.poll(() => el.evaluate((a: HTMLAudioElement) => !a.paused && a.currentTime > 50)).toBe(true)
  expect(asked).toBe(1)
  none = true
  await send('gone.wav')
  await page.getByRole('button', { name: 'Play gone.wav' }).click()
  await expect(page.getByRole('alert').getByText('This sound isn’t there any more.')).toBeVisible()
})

test('a film has the buttons of the app, not those of the browser: play, seek, speed, sound, save', async ({ page }) => {
  const wrong = await enter(page)
  await room(page)
  await page.getByRole('button', { name: 'Add something' }).click()
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('button', { name: 'Any files' }).click()])
  // a sound in a film's clothes: the browser plays it all the same
  await chooser.setFiles([{ name: 'clip.mp4', mimeType: 'video/mp4', buffer: quiet(30) }])
  await page.getByRole('button', { name: 'Send' }).click()
  const film = page.getByRole('group', { name: 'Film clip.mp4' }), v = film.locator('video'), is = (k: string) => v.evaluate((e, key) => (e as any)[key], k)
  await expect(film).toBeVisible()
  expect(await v.getAttribute('controls')).toBeNull()
  await expect(film.locator('.vpn')).toHaveText('0:00 / 0:30')
  await film.getByRole('button', { name: 'Play clip.mp4' }).click()
  await expect(film.getByRole('button', { name: 'Pause clip.mp4' })).toBeVisible()
  expect(await is('paused')).toBe(false)
  await film.getByRole('button', { name: 'On 10 seconds' }).click()
  await expect.poll(() => is('currentTime')).toBeGreaterThanOrEqual(10)
  await film.getByRole('button', { name: 'Back 10 seconds' }).click()
  await expect.poll(() => is('currentTime')).toBeLessThan(10)
  await film.getByRole('button', { name: 'Speed 1 times' }).click()
  expect(await is('playbackRate')).toBe(1.5)
  await film.getByRole('button', { name: 'Sound off' }).click()
  expect(await is('muted')).toBe(true)
  await expect(film.getByRole('button', { name: 'Sound on' })).toBeVisible()
  await film.getByRole('slider', { name: 'Where in the film' }).fill('20')
  await expect.poll(() => is('currentTime')).toBeGreaterThanOrEqual(20)
  await film.getByRole('button', { name: 'Pause clip.mp4' }).click()
  expect(await is('paused')).toBe(true)
  await expect(film.getByRole('link', { name: 'Save clip.mp4' })).toHaveAttribute('download', 'clip.mp4')
  // beside an open page the chat is narrow: at every width, and for a film of over ten minutes, the buttons that stay are inside
  expect(await film.evaluate((e) => {
    const out: string[] = []; e.querySelector('.vpn')!.innerHTML = '10:34 <i>/ 12:45</i>'
    for (const phone of [false, true]) { e.parentElement!.classList.toggle('m', phone); for (let w = 420; w >= 260; w -= 5) { (e as HTMLElement).style.width = `${w}px`; const r = e.getBoundingClientRect(); for (const x of e.querySelectorAll('.vpr > *')) if (x.getBoundingClientRect().right > r.right - 12) out.push(`${phone ? 'phone ' : ''}${w}: ${x.getAttribute('aria-label') ?? x.className}`) } }
    return out
  })).toEqual([])
  expect(wrong).toEqual([])
})

test('one sound or film plays at a time, in the page or made in code, and a recording stops them', async ({ page }) => {
  await page.addInitScript(() => { Object.defineProperty(navigator, 'mediaDevices', { value: { getUserMedia: async () => new AudioContext().createMediaStreamDestination().stream } }) })
  const wrong = await enter(page)
  await room(page)
  const wav = quiet(10)
  await page.evaluate(async (b) => {
    const url = URL.createObjectURL(new Blob([Uint8Array.from(atob(b), (c) => c.charCodeAt(0))], { type: 'audio/wav' })), { aloud } = await import('/lib/playing.js' as string)
    const make = (kind: string) => { const e = document.createElement(kind) as HTMLMediaElement; e.src = url; document.body.append(e); return e }
    Object.assign(window, { all: [make('audio'), make('video'), aloud(new Audio(url))] })
  }, wav.toString('base64'))
  const play = (i: number) => page.evaluate((k) => (window as any).all[k].play(), i), on = () => page.evaluate(() => (window as any).all.map((e: HTMLMediaElement) => !e.paused))
  for (const i of [0, 1, 2, 0]) { await play(i); await expect.poll(on).toEqual([0, 1, 2].map((k) => k === i)) }
  await page.getByRole('button', { name: 'Say it aloud' }).click()
  await expect(page.getByText('Listening to you')).toBeVisible()
  expect(await on()).toEqual([false, false, false])
  expect(wrong).toEqual([])
})

test('names stand out in what you write, and nothing is drawn under the words at rest', async ({ page }) => {
  const wrong = await enter(page), box = page.locator('.cmp')
  await room(page)
  await expect(box.locator('.dnas')).toHaveCount(0)
  await words(page).fill('Ask Moss')
  await expect(box.locator('mark')).toHaveText(['Moss'])
  // the words under the box have the same place as those in it
  expect(await box.locator('.cmk > div').evaluate((e) => { const t = e.closest('.cmb')!.querySelector('textarea')!, a = getComputedStyle(e), b = getComputedStyle(t); return ['fontSize', 'lineHeight', 'fontFamily', 'fontWeight', 'paddingLeft', 'paddingTop', 'letterSpacing'].filter((k) => a[k as 'fontSize'] !== b[k as 'fontSize']) })).toEqual([])
  await words(page).fill('Ask Mossy')
  await expect(box.locator('mark')).toHaveCount(0)
  await expect(box.locator('.dnas')).toHaveCount(0)
  expect(wrong).toEqual([])
})

test('one line stands over the first that is new, large and small, and goes when you write', async ({ page }) => {
  await enter(page)
  const r = await room(page, ['Hello, all.'])
  await page.evaluate(() => { location.hash = '#/agents' })
  await expect(page.locator('.body:not([inert]) #tw')).toHaveCount(0)
  v.say(1, r.id, 'The first new one.'); v.say(2, r.id, 'The second new one.')
  await page.evaluate(() => import('/lib/chat.js' as string).then((m) => m.loadChat()))
  await page.evaluate((id) => { location.hash = `#/talk/${id}` }, r.id)
  const line = page.locator('.body:not([inert]) .tl > .nwl8')
  await expect(line).toHaveText('New')
  expect(await line.evaluate((e) => [e.previousElementSibling?.textContent?.includes('Hello, all.'), e.nextElementSibling?.textContent?.includes('The first new one.')])).toEqual([true, true])
  await words(page).fill('Thank you.')
  await words(page).press('Enter')
  await expect(line).toHaveCount(0)
  await page.evaluate(() => { location.hash = '#/agents' })
  await expect(page.locator('.body:not([inert]) #tw')).toHaveCount(0)
  v.say(1, r.id, 'A third one.')
  await page.evaluate(() => import('/lib/chat.js' as string).then((m) => m.loadChat()))
  await page.getByRole('button', { name: new RegExp(`^Talk to ${r.name}`) }).click()
  await expect(page.locator('.ldl .nwl8')).toHaveText('New')
  expect(await page.locator('.ldl .nwl8').evaluate((e) => e.nextElementSibling?.textContent?.includes('A third one.'))).toBe(true)
})

test('what you were writing is there again after an older message was said better, or was not after all', async ({ page }) => {
  const wrong = await enter(page), r = await room(page, ['The first wrds'])
  await words(page).fill('Half a thought')
  await more(page, 'Say it better')
  await expect(words(page)).toHaveValue('The first wrds')
  await words(page).press('Escape')
  await expect(words(page)).toHaveValue('Half a thought')
  await more(page, 'Say it better')
  await words(page).fill('The first words')
  await words(page).press('Enter')
  await expect(front(page)).toContainText('The first words')
  await expect(words(page)).toHaveValue('Half a thought')
  // the same in the store that outlives a reload
  await expect.poll(() => page.evaluate((id) => JSON.parse(localStorage.getItem('drafts') ?? '{}')[id], r.id)).toBe('Half a thought')
  expect(wrong).toEqual([])
})

test('a file that is added while the words are on their way waits for the next ones', async ({ page }) => {
  const wrong = await enter(page), r = await room(page)
  let go = () => {}
  const held = new Promise<void>((done) => { go = done })
  await page.route(`**/api/chat/rooms/${r.id}/messages`, async (x) => { if (x.request().method() === 'POST') await held; await x.continue() })
  await words(page).fill('First this')
  await words(page).press('Enter')
  await page.evaluate((id) => import('/lib/chat.js' as string).then((m) => m.bringFiles(id, [new File(['x'], 'later.txt')])), r.id)
  go()
  await expect(front(page)).toContainText('First this')
  await expect(words(page)).toHaveValue('')
  await expect(page.locator('.tcm')).toContainText('later.txt')
  expect(wrong).toEqual([])
})

for (const phone of [false, true]) test(`of more new ones than fit, the first is one press away, ${phone ? 'on a phone' : 'large and small'}`, async ({ page }) => {
  const wrong = await enter(page, '#/talk', phone ? { width: 390, height: 844 } : {}), other = await room(page, ['Read before'])
  const many = (r: number, n: number) => { for (let i = 1; i <= n; i++) v.say(1 + (i % 3), r, `Bird number ${i}, and where it sat\n\nOn the left perch, as before.`) }
  const seen = (sel: string, text: string) => expect(page.locator(sel).filter({ hasText: text }).last()).toBeInViewport()
  const away = () => page.evaluate(() => { location.hash = '#/work' })
  await away(); await expect(page.locator('.body:not([inert]) .tcm')).toHaveCount(0)
  many(other.id, 70) // more than are loaded at first
  await page.evaluate((id) => import('/lib/chat.js' as string).then((m) => m.loadChat()).then(() => { location.hash = `#/talk/${id}` }), other.id)
  const first = page.locator('.body:not([inert])').getByRole('button', { name: '70 new, read from the first' })
  await seen('.body:not([inert]) .tl > li', 'Bird number 70,')
  await first.click()
  await seen('.body:not([inert]) .tl > li', 'Bird number 1,')
  await expect(page.locator('.body:not([inert]) .nwl8')).toBeInViewport()
  await expect(first).toBeHidden()
  if (!phone) {
    await away(); await expect(page.locator('.body:not([inert]) .tcm')).toHaveCount(0)
    many(other.id, 40)
    await page.evaluate(() => import('/lib/chat.js' as string).then((m) => m.loadChat()))
    await page.getByRole('button', { name: new RegExp(`^Talk to ${other.name},`) }).click()
    await page.locator('.ldc').getByRole('button', { name: '40 new, read from the first' }).click()
    await expect(page.locator('.ldl .nwl8')).toBeInViewport()
    expect(await page.locator('.ldl .nwl8').evaluate((e) => e.nextElementSibling?.textContent)).toContain('Bird number 1,')
    await expect(page.locator('.ldc .frf')).toBeHidden()
  }
  expect(wrong).toEqual([])
})

test('after “@” stands who is in the room, large and small: arrows choose, Enter takes the name and then sends', async ({ page }) => {
  const wrong = await enter(page), r = await room(page), list = page.getByRole('group', { name: 'Who is here' })
  await words(page).fill('')
  await words(page).pressSequentially('Could you look, @')
  await expect(list.getByRole('button')).toHaveText([/Alba/, /Moss/, /Pip/, /all/])
  await words(page).press('ArrowDown'); await words(page).press('Enter')
  await expect(words(page)).toHaveValue('Could you look, @Moss ')
  await expect(list).toHaveCount(0)
  await expect(page.locator('.body:not([inert]) .who1')).toHaveText('Moss answers')
  // a mail address is no name; Escape closes the list and keeps the words; a whole name is sent at once
  await words(page).pressSequentially('and me@'); await expect(list).toHaveCount(0)
  await words(page).fill(''); await words(page).pressSequentially('@p'); await expect(list.getByRole('button')).toHaveText([/Pip/])
  await words(page).press('Escape'); await expect(list).toHaveCount(0); await expect(words(page)).toHaveValue('@p')
  await words(page).pressSequentially('ip'); await words(page).press('Enter')
  await expect(front(page)).toContainText('@pip'); await expect(words(page)).toHaveValue('')
  // commands by keyboard
  await words(page).pressSequentially('/ho'); await words(page).press('Tab'); await expect(words(page)).toHaveValue('/how ')
  await words(page).fill('')
  // small, by mouse
  v.say(2, r.id, 'I am here.')
  await page.evaluate(() => { location.hash = '#/c/2' })
  await page.evaluate(() => import('/lib/chat.js' as string).then((m) => m.loadChat()))
  await page.getByRole('button', { name: `Talk to ${r.name}` }).click()
  const small = page.getByLabel('Your words')
  await small.pressSequentially('@al'); await list.getByRole('button', { name: 'Alba' }).click()
  await expect(small).toHaveValue('@Alba ')
  await expect(small).toBeFocused()
  expect(wrong).toEqual([])
})

test('Find shows the line where it was said, with the word marked, beside the face on a phone too', async ({ page }) => {
  await enter(page, '#/talk', { width: 390, height: 844 })
  await room(page, ['The long way round, past the harbour and the old mill, to the yellow fan that turns'])
  await page.getByRole('button', { name: 'Find', exact: true }).last().click()
  const box = page.getByRole('dialog', { name: 'Find' })
  await box.getByLabel('Find something somebody said').fill('yellow')
  const row = box.getByRole('listitem').first()
  await expect(row.locator('mark').first()).toHaveText('yellow')
  const [face, words] = await Promise.all([row.locator('button > :first-child').boundingBox(), row.locator('.el').boundingBox()])
  expect(words!.x).toBeGreaterThanOrEqual(face!.x + face!.width)
})

test('a chat is saved as a text, from its first words to its last', async ({ page }) => {
  await enter(page)
  await room(page, [...Array.from({ length: 205 }, (_, i) => `Line ${i + 1}`), '**The end**'])
  await page.getByRole('button', { name: 'Find', exact: true }).last().click()
  const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('dialog', { name: 'Find' }).getByRole('button', { name: 'Save this chat as text' }).click()])
  const text = await readFile(await file.path(), 'utf8')
  expect(file.suggestedFilename()).toMatch(/\.md$/)
  expect(text).toMatch(/^# .+\n\n## \d{4}-\d\d-\d\d\n\n\*\*You\*\*, \d\d:\d\d\n\nLine 1\n/)
  expect(text.match(/^Line \d+$/gm)).toHaveLength(205)
  expect(text.trimEnd().endsWith('**The end**')).toBe(true)
})

test('Find looks in the chat that is open first, and in every one when asked', async ({ page }) => {
  await enter(page)
  await room(page, ['Cinnamon is for the other room'])
  await room(page, ['Cinnamon belongs here', 'Nothing else'])
  await page.getByRole('button', { name: 'Find', exact: true }).last().click()
  const box = page.getByRole('dialog', { name: 'Find' }), field = box.getByLabel('Find something somebody said')
  await field.fill('cinnamon')
  await expect(box.getByRole('listitem')).toHaveText([/belongs here/])
  await box.getByRole('button', { name: 'In this chat' }).click()
  await expect(box.getByRole('listitem')).toHaveCount(2)
  await box.getByRole('button', { name: 'In this chat' }).click()
  await field.fill('other room')
  await expect(box.getByText('Nobody said that here.')).toBeVisible()
  await box.getByRole('button', { name: 'Look in every chat' }).click()
  await expect(box.getByRole('listitem').first()).toContainText('for the other room')
})

test('with a slow home the box is free at once, messages go out in order, and one that does not go out is in the box again', async ({ page }) => {
  await enter(page); const r = await room(page), line = page.locator('.body:not([inert]) .cgo'), to = `**/api/chat/rooms/${r.id}/messages`
  let fails = false
  await page.route(to, async (x) => { if (x.request().method() !== 'POST') return x.continue(); await new Promise((f) => setTimeout(f, 1200)); await (fails ? x.abort() : x.continue()) })
  await words(page).fill('First to go'); await words(page).press('Enter')
  await expect(words(page)).toHaveValue('', { timeout: 800 })
  await expect(line).toContainText('First to go')
  await words(page).fill('Second to go'); await words(page).press('Enter')
  await words(page).press('Enter') // pressed twice: it goes out once
  await expect(front(page)).toContainText('Second to go')
  await expect(line).toHaveCount(0)
  expect((await api<{ messages: { kind: string; text: string }[] }>(page, 'GET', `/chat/rooms/${r.id}/messages?limit=9`)).messages.filter((m) => m.kind === 'said').map((m) => m.text)).toEqual(['First to go', 'Second to go'])
  fails = true
  await words(page).fill('Lost on the way'); await words(page).press('Enter')
  await expect(line).toContainText('Lost on the way')
  await words(page).fill('and more')
  await expect(words(page)).toHaveValue('Lost on the way\nand more')
  await expect(line).toHaveCount(0)
  await expect(page.getByRole('alert').first()).toBeVisible()
})

test('what was sent counts as sent, also when the chat can’t be read right after it', async ({ page }) => {
  await enter(page); const r = await room(page)
  await page.route(`**/api/chat/rooms/${r.id}/messages?*`, (x) => x.abort())
  await words(page).fill('Only once, please')
  await words(page).press('Enter')
  await expect(words(page)).toHaveValue('')
  await expect(page.getByRole('alert').filter({ hasText: /reached|broke|fail/i })).toHaveCount(0)
  await page.unroute(`**/api/chat/rooms/${r.id}/messages?*`)
  const { messages } = await api<{ messages: { text: string }[] }>(page, 'GET', `/chat/rooms/${r.id}/messages?limit=5`)
  expect(messages.filter((m) => m.text === 'Only once, please')).toHaveLength(1)
})

test('words whose answer got lost are there once, and two windows have one draft', async ({ page, context }) => {
  await enter(page); const r = await room(page, ['Hello']), post = `**/api/chat/rooms/${r.id}/messages`, get = `**/api/chat/rooms/${r.id}/messages?*`
  const said = async () => (await api<{ messages: { kind: string; text: string }[] }>(page, 'GET', `/chat/rooms/${r.id}/messages?limit=20`)).messages.filter((m) => m.kind === 'said').map((m) => m.text)
  let lost = 1
  await page.route(post, async (x) => { if (x.request().method() === 'POST' && lost-- > 0) { await x.fetch(); return x.abort() } return x.continue() })
  // the home can be read: the page sees that it arrived
  await words(page).fill('Did you get this'); await words(page).press('Enter')
  await expect(front(page)).toContainText('Did you get this'); await expect(words(page)).toHaveValue('')
  // it can't be read either: the words are in the box, and sent again they are said once
  lost = 1; await page.route(get, (x) => x.abort())
  await words(page).fill('And this'); await words(page).press('Enter')
  await expect(page.getByRole('alert').first()).toBeVisible(); await expect(words(page)).toHaveValue('And this')
  await page.unroute(get)
  await words(page).press('Enter'); await expect(words(page)).toHaveValue('')
  await expect.poll(said).toEqual(['Hello', 'Did you get this', 'And this'])
  // what was sent in one window does not stand in the box of the other
  const two = await context.newPage(); await two.goto(page.url()); await words(two).waitFor()
  await words(page).fill('From the first'); await expect(words(two)).toHaveValue('From the first')
  await words(page).press('Enter'); await expect(words(page)).toHaveValue(''); await expect(words(two)).toHaveValue('')
  await two.close()
})

test('the chat stays where it is while the home does not answer for a moment', async ({ page }) => {
  await enter(page); await room(page, Array.from({ length: 40 }, (_, i) => `Word number ${i}`))
  const list = page.locator('.tks'), top = () => list.evaluate((e) => e.scrollTop)
  await expect.poll(top).toBeGreaterThan(200)
  const was = await top()
  await list.evaluate((e) => { (e as HTMLElement & { same?: number }).same = 1 })
  await page.route('**/api/**', (x) => x.abort())
  await expect(page.getByText('Evoflock doesn’t answer.')).toBeVisible({ timeout: 15_000 })
  await page.unroute('**/api/**')
  await expect(page.getByText('Evoflock doesn’t answer.')).toHaveCount(0, { timeout: 15_000 })
  expect(await list.evaluate((e) => (e as HTMLElement & { same?: number }).same)).toBe(1)
  await expect.poll(async () => Math.abs(await top() - was)).toBeLessThan(5)
})

test('a room needs no name: it is called after who is in it', async ({ page }) => {
  await enter(page)
  await page.evaluate(() => { location.hash = '#/talks' })
  await page.getByRole('button', { name: 'Open a room' }).click()
  const box = page.getByRole('dialog', { name: 'Open a room' })
  await expect(box.getByRole('button', { name: 'Open it' })).toBeDisabled()
  await box.getByRole('button', { name: 'Moss' }).click()
  await box.getByRole('button', { name: 'Alba' }).click()
  await expect(box.getByLabel('Name of the room')).toHaveAttribute('placeholder', 'Alba and Moss')
  await box.getByRole('button', { name: 'Open it' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Alba and Moss' })).toBeVisible()
})
