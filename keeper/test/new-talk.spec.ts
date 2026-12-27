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
  await expect(page.getByRole('button', { name: 'Answer to Alba, take it away' })).toBeVisible()
  await words(page).fill('One is a wren')
  await words(page).press('Enter')
  await expect(front(page)).toContainText('You to Alba')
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
  await page.getByLabel('Place 1 to stand').fill('The fan')
  await expect(ask).toBeDisabled()
  await page.getByLabel('Place 2 to stand').fill('The boiler')
  await ask.click()
  await expect(front(page)).toContainText('What do we listen for?')
  const { messages } = await api<{ messages: { id: number }[] }>(page, 'GET', `/chat/rooms/${r.id}/messages?limit=5`)
  v.stand(2, messages.at(-1)!.id, 'The boiler')
  const fan = page.getByRole('button', { name: /The fan/ }), boiler = page.getByRole('button', { name: /The boiler/ })
  await expect(boiler).toContainText('Moss')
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

test('files come along: chosen, taken out, sent, and shown', async ({ page }) => {
  const wrong = await enter(page)
  await room(page)
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')
  await page.getByRole('button', { name: 'Add something' }).click()
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('button', { name: 'Files, 1 to 20' }).click()])
  await chooser.setFiles([{ name: 'perch.png', mimeType: 'image/png', buffer: png }, { name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('hello') }, { name: 'wrong.txt', mimeType: 'text/plain', buffer: Buffer.from('no') }])
  await page.getByRole('button', { name: 'Take out wrong.txt' }).click()
  await expect(page.getByText('2 files')).toBeVisible()
  await page.getByRole('button', { name: 'Send' }).click()
  await expect(page.getByRole('img', { name: /perch\.png/ }).first()).toBeVisible()
  await expect(page.getByText('notes.txt').first()).toBeVisible()
  await expect(page.getByText('wrong.txt')).toHaveCount(0)
  expect(wrong).toEqual([])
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
  await page.getByRole('button', { name: 'Open a room' }).click()
  const box = page.getByRole('dialog')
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

test('yours stand to the right on another ground than theirs, large and small', async ({ page }) => {
  const wrong = await enter(page), r = await room(page, ['Which clock is right?'])
  v.say(1, r.id, 'The one at the harbour.\n\nThe other is slow.')
  await expect(front(page)).toContainText('The one at the harbour.')
  const look = (at: string) => page.locator(at).evaluate((e) => { const b = e.getBoundingClientRect(), p = e.closest('ol, .ldl')!.getBoundingClientRect(); return { left: b.left - p.left, right: p.right - b.right, ground: getComputedStyle(e).backgroundColor } })
  const mine = await look('.tl > .mine .tbu'), theirs = await look('.tl > li[data-id]:not(.mine) .tbu')
  expect(mine.right).toBeLessThan(theirs.right)
  expect(theirs.left).toBeLessThan(mine.left)
  expect(mine.ground).not.toBe(theirs.ground)
  // the small chat at the edge
  await page.evaluate(() => { location.hash = '#/c/1' })
  await expect(page.getByRole('heading', { name: /^Alba is/ })).toBeVisible()
  await page.evaluate((id) => import('/edge.js' as string).then((m) => m.talkTo({ room: id })), r.id)
  await expect(page.locator('.ldm.me .ldb')).toHaveText('Which clock is right?')
  await page.waitForTimeout(600)
  const small = await look('.ldm.me .ldb'), other = await look('.ldm[role=article]:not(.me) .ldb')
  expect(small.right).toBeLessThan(other.right)
  expect(other.left).toBeLessThan(small.left)
  expect(small.ground).not.toBe(other.ground)
  // the lines it wrote stay lines
  expect(await page.locator('.ldm[role=article]:not(.me) .ldb').evaluate((e) => (e as HTMLElement).innerText)).toContain('harbour.\n\nThe other')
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
  expect((await moves(page, list, async () => { await load(page, r.id); await page.waitForTimeout(1200) })).times).toBeGreaterThan(2)
  expect(await left()).toBeLessThan(2)
  expect(wrong).toEqual([])
})
