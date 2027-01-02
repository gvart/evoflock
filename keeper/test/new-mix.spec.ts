import { expect, test, type Page } from '@playwright/test'
import { kin, type Kin } from './fixtures/kin.ts'
import { enter, flaws, visit } from './fixtures/look.ts'

let house: Kin
test.beforeAll(async () => { house = await kin() })
test.afterAll(async () => { await house.close() })

const draft = (page: Page) => house.api(`/mix/${/#\/mix\/([0-9a-f]{16})/.exec(page.url())![1]}`).then((r) => r.mix)
const answerOf = async (page: Page, gene: string) => (await draft(page)).questions.find((q: any) => q.gene === gene).answer
/** Hides whatever is unlike between two visits of the same page: nothing moves by itself. */
const calm = (page: Page) => page.emulateMedia({ reducedMotion: 'reduce' })

test('every question is answered already; one answer is changed, and the next question comes', async ({ page }) => {
  const wrong = await enter(page, house.base, '#/mix/new/1/2')
  await expect(page.getByRole('heading', { name: 'Mix two into one' })).toBeVisible()
  await expect(page).toHaveURL(/#\/mix\/[0-9a-f]{16}\/1\/2$/)
  await expect(page.getByRole('heading', { name: 'What does it look like?' })).toBeVisible()
  await expect(page.getByRole('button', { name: /^Both/, pressed: true })).toBeVisible()
  await page.getByRole('button', { name: /^Like Moss/ }).click()
  await expect(page.getByRole('heading', { name: 'What is its nature?' })).toBeVisible()
  expect(await answerOf(page, 'look')).toBe('b')
  await expect(page.getByRole('button', { name: 'Look: Moss' })).toBeVisible()
  // the same mix is there again after the page was loaded anew
  await page.reload()
  await page.getByLabel('Password').or(page.getByRole('button', { name: 'Look: Moss' })).first().waitFor()
  await expect(page.getByRole('button', { name: 'Look: Moss' })).toBeVisible()
  expect(wrong).toEqual([])
})

test('two beliefs that don’t agree are a question of their own, and go away with the beliefs of one', async ({ page }) => {
  await calm(page)
  await enter(page, house.base, '#/mix/new/1/2')
  await page.getByRole('button', { name: 'Mornings: both' }).click()
  await expect(page.getByRole('heading', { name: 'They disagree about “mornings”' })).toBeVisible()
  await expect(page.getByRole('button', { name: /^It finds out/, pressed: true })).toBeVisible()
  await page.getByRole('button', { name: /Mornings are not good for repairs/ }).click()
  await expect(page.getByRole('button', { name: 'Mornings: Moss' })).toBeVisible()
  // with less motion nothing moves on by itself
  await expect(page.getByRole('heading', { name: 'They disagree about “mornings”' })).toBeVisible()
  await page.getByRole('button', { name: 'Beliefs: both' }).click()
  await page.getByRole('button', { name: /^Like Alba/ }).click()
  await expect(page.getByRole('button', { name: /^Mornings/ })).toHaveCount(0)
  await expect(page.getByText('It believes what Alba believes.')).toBeVisible()
})

test('single things can be chosen, all from the keyboard, and what comes out says so', async ({ page }) => {
  await calm(page)
  await enter(page, house.base, '#/mix/new/1/2')
  await page.getByRole('button', { name: 'Skills: both' }).press('Enter')
  await page.getByRole('button', { name: 'Choose single things' }).press('Enter')
  await page.getByLabel('Record a night').press('Space')
  await expect.poll(() => answerOf(page, 'skills')).toEqual({ a: ['skills-0', 'skills-1'], b: ['skills-1'] })
  await page.getByLabel('Repair a script').press('Space')
  await expect.poll(() => answerOf(page, 'skills')).toBe('a')
  await expect(page.getByText(/It begins with 2 skills/)).toBeVisible()
  await page.getByRole('button', { name: 'Back to the simple choice' }).click()
  await page.getByRole('button', { name: 'Neither of them' }).click()
  await expect(page.getByRole('button', { name: 'Skills: its own' })).toBeVisible()
  await page.getByRole('button', { name: 'Suggested answers' }).click()
  await expect(page.getByRole('button', { name: 'Skills: both' })).toBeVisible()
  await page.getByRole('button', { name: 'Memories: its own' }).click()
  await page.getByRole('button', { name: 'To the end' }).click()
  await expect(page.getByRole('heading', { name: 'This is what it gets' })).toBeVisible()
  await page.locator('#page').getByRole('button', { name: /^Voice\s*Alba/ }).click()
  await expect(page.getByRole('heading', { name: 'How does it talk?' })).toBeVisible()
})

test('two single things ticked quickly both count, also while the first is still being saved', async ({ page }) => {
  await calm(page)
  await enter(page, house.base, '#/mix/new/1/2')
  await page.getByRole('button', { name: 'Skills: both' }).click()
  await page.getByRole('button', { name: 'Choose single things' }).click()
  // the first answer is held back until the second thing was ticked too
  let release = () => {}, held = 0
  const ticked = new Promise<void>((done) => { release = done })
  await page.route(/\/mix\/[0-9a-f]+$/, async (route) => {
    if (route.request().method() === 'PUT' && !held++) await ticked
    await route.continue()
  })
  await page.getByLabel('Record a night').click()
  await expect.poll(() => held).toBe(1)
  await page.getByLabel('Repair a script').click()
  release()
  await expect.poll(() => answerOf(page, 'skills')).toBe('a')
  await expect(page.getByLabel('Record a night')).not.toBeChecked()
  await expect(page.getByLabel('Repair a script')).not.toBeChecked()
  await expect(page.getByRole('button', { name: 'Skills: Alba' })).toBeVisible()
})

test('somebody else is chosen, or nobody; one whose life is over can give too', async ({ page }) => {
  const wrong = await enter(page, house.base, '#/mix/2')
  await expect(page.getByRole('heading', { name: 'Someone new, from Moss' })).toBeVisible()
  await page.getByRole('combobox', { name: /^Second one/ }).click()
  await page.getByRole('option', { name: 'Rook, ended' }).click()
  await expect(page.getByRole('heading', { name: 'Mix two into one' })).toBeVisible()
  await expect(page).toHaveURL(/\/2\/4%40life-1$/)
  await page.getByRole('combobox', { name: /^Second one/ }).click()
  await page.getByRole('option', { name: 'Nobody else' }).click()
  await expect(page.getByRole('heading', { name: 'Someone new, from Moss' })).toBeVisible()
  // the end of a life leads here with only its number
  await visit(page, '#/mix/4')
  await expect(page.getByRole('heading', { name: 'Someone new, from Rook' })).toBeVisible()
  await expect(page.getByText('Its last night')).toBeVisible()
  expect(wrong).toEqual([])
})

test('when the connection breaks while another one is chosen, the page stays with the two it shows', async ({ page }) => {
  await calm(page)
  await enter(page, house.base, '#/mix/new/1/2')
  await page.getByRole('button', { name: /^Like Moss/ }).click()
  await page.getByRole('button', { name: 'Nature: both' }).click()
  await page.getByRole('button', { name: /^Like Moss/ }).click()
  await expect(page.getByRole('button', { name: 'Nature: Moss' })).toBeVisible()
  const was = page.url()
  await page.route('**/api/mix/*', (r) => (r.request().method() === 'PUT' ? r.abort() : r.fallback()))
  const second = page.getByRole('combobox', { name: /^Second one/ })
  await second.click(); await page.getByRole('option', { name: 'Pip' }).click()
  await expect(page.getByText('Evoflock can’t be reached.')).toBeVisible()
  await expect(second).toContainText('Moss')
  await expect(page.getByRole('button', { name: /^Like Moss/, pressed: true })).toBeVisible()
  expect(page.url()).toBe(was)
  await expect(page.getByRole('link', { name: 'Join them' })).toHaveAttribute('href', new RegExp(/#\/mix\/([0-9a-f]{16})/.exec(was)![1]!))
  await page.unroute('**/api/mix/*')
  await second.click(); await page.getByRole('option', { name: 'Pip' }).click()
  await expect(second).toContainText('Pip')
  // Pip has no look to give, so that answer does not go along
  await expect(page.getByRole('button', { name: 'Look: both' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Nature: Pip' })).toBeVisible()
  expect(page.url()).not.toBe(was)
})

test('an answer that was not saved does not move on to the next question', async ({ page }) => {
  await enter(page, house.base, '#/mix/new/1/2')
  await page.route('**/api/mix/*', (r) => (r.request().method() === 'PUT' ? r.abort() : r.fallback()))
  await page.getByRole('button', { name: /^Like Moss/ }).click()
  await expect(page.getByText('Evoflock can’t be reached.')).toBeVisible()
  await page.waitForTimeout(700)
  await expect(page.getByRole('heading', { name: 'What does it look like?' })).toBeVisible()
  await expect(page.getByRole('button', { name: /^Both/, pressed: true })).toBeVisible()
  await page.unroute('**/api/mix/*')
  await page.getByRole('button', { name: /^Like Moss/ }).click()
  await expect(page.getByRole('heading', { name: 'What is its nature?' })).toBeVisible()
})

test('a mix that is not kept any more is begun again with the same two', async ({ page }) => {
  await enter(page, house.base, '#/mix/00000000deadbeef/1/2')
  await expect(page.getByText('That mix was not kept any more, and what was answered in it is gone.')).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Mix two into one' })).toBeVisible()
})

test('when the home has forgotten the mix, it is begun again with all that was answered', async ({ page }) => {
  await calm(page)
  await enter(page, house.base, '#/mix/new/1/2')
  await page.getByRole('button', { name: 'Nature: both' }).click()
  await page.getByRole('button', { name: /^Like Moss/ }).click()
  await page.getByRole('button', { name: 'Mornings: both' }).click()
  await page.getByRole('button', { name: /Mornings are not good for repairs/ }).click()
  await page.getByRole('button', { name: 'Skills: both' }).click()
  await page.getByRole('button', { name: 'Choose single things' }).click()
  await page.getByLabel('Record a night').press('Space')
  await expect.poll(() => answerOf(page, 'skills')).toEqual({ a: ['skills-0', 'skills-1'], b: ['skills-1'] })
  const was = page.url()
  // a restart or an update of the home
  await page.evaluate((id) => fetch(`/api/mix/${id}`, { method: 'DELETE' }), /#\/mix\/([0-9a-f]{16})/.exec(was)![1]!)
  await page.getByRole('button', { name: 'Voice: Alba' }).click()
  await page.getByRole('button', { name: /^Like Moss/ }).click()
  await expect(page.getByText('it was begun again with your answers')).toBeVisible()
  for (const name of ['Nature: Moss', 'Mornings: Moss', 'Voice: Moss']) await expect(page.getByRole('button', { name })).toBeVisible()
  expect(page.url()).not.toBe(was)
  expect(await answerOf(page, 'skills')).toEqual({ a: ['skills-0', 'skills-1'], b: ['skills-1'] })
  expect(await answerOf(page, 'voice')).toBe('b')
  // and when it is forgotten just before somebody is woken, the way leads back to the answers
  await page.evaluate((id) => fetch(`/api/mix/${id}`, { method: 'DELETE' }), /#\/mix\/([0-9a-f]{16})/.exec(page.url())![1]!)
  await page.getByRole('link', { name: 'Join them' }).click()
  await page.getByRole('link', { name: 'Back to the mix' }).click()
  await expect(page.getByRole('button', { name: 'Mornings: Moss' })).toBeVisible()
  expect(await answerOf(page, 'voice')).toBe('b')
})

test('one of the two is changed, today is kept as a version, and it can be taken back', async ({ page }) => {
  await enter(page, house.base, '#/mix/new/2/1')
  await page.getByRole('combobox', { name: /^Make/ }).click()
  await page.getByRole('option', { name: 'Change Moss' }).click()
  await page.getByRole('button', { name: 'Join into Moss' }).click()
  await expect(page).toHaveURL(/#\/c\/2\/versions$/)
  const kept = (await house.api('/c/2/versions')).versions.length
  expect(kept).toBeGreaterThan(0)
  expect(house.brain(2, (db) => db.prepare("SELECT count(*) n FROM nodes WHERE text = 'Draw with numbers' AND archived = 0").get())).toEqual({ n: 1 })
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(page.getByText('Taken back.')).toBeVisible()
  expect(house.brain(2, (db) => db.prepare("SELECT count(*) n FROM nodes WHERE text = 'Draw with numbers' AND archived = 0").get())).toEqual({ n: 0 })
})

test('a child gets a name, a life and its first words, is woken once, and can be answered', async ({ page }) => {
  const wrong = await enter(page, house.base, '#/mix/new/1/2')
  await page.getByRole('link', { name: 'Join them' }).click()
  await expect(page.getByRole('heading', { name: 'Someone new' })).toBeVisible()
  await page.getByLabel('Its name').fill('Clover')
  await expect(page.getByText('Your name is Clover, and you have no job.')).toBeVisible()
  const tape = page.getByRole('slider', { name: 'How long it lives' })
  await tape.press('Home')
  await expect(page.getByText('You will live 1 day, until')).toBeVisible()
  await tape.press('End')
  await expect(page.getByText('Your life has no set end.')).toBeVisible()
  await page.getByRole('button', { name: 'Give it an end' }).click()
  await page.getByLabel('Days it lives').fill('45')
  await expect(tape).toHaveAttribute('aria-valuenow', '45')
  const box = (await tape.boundingBox())!
  await page.mouse.move(box.x + 300, box.y + 40); await page.mouse.down(); await page.mouse.move(box.x + 200, box.y + 40, { steps: 4 }); await page.mouse.up()
  const days = Number(await tape.getAttribute('aria-valuenow'))
  expect(days).toBeGreaterThan(45)
  await expect(page.getByText('You come from two others, Alba and Moss.')).toBeVisible()
  const asked = page.waitForRequest((r) => r.method() === 'POST' && r.url().endsWith('/api/creatures'))
  await page.getByRole('button', { name: 'Wake it' }).click()
  expect((await asked).postDataJSON()).toMatchObject({ name: 'Clover', lifespanDays: days, mode: 'with', firstMessage: expect.stringContaining('Alba and Moss') })
  await expect(page).toHaveURL(/#\/newborn\/born\/\d+$/)
  const id = Number(/born\/(\d+)/.exec(page.url())![1])
  await expect(page.getByRole('heading', { name: /Clover/ })).toBeVisible({ timeout: 15_000 })
  await expect(page.getByText('It comes from Alba and Moss.')).toBeVisible()
  const me = (await house.api('/family')).people.find((p: any) => p.creature === id)
  expect(me.parents.map((p: any) => p.name)).toEqual(['Alba', 'Moss'])
  await page.getByLabel('Your words').fill('Welcome.')
  await page.getByRole('button', { name: 'Say it' }).click()
  await expect(page.getByText('You: Welcome.')).toBeVisible()
  expect(wrong).toEqual([])
})

test('a newborn is not set to Claude because the models could not be asked for', async ({ page }) => {
  await enter(page, house.base, '#/mix/new/2/1')
  await page.route('**/api/c/2/creature/model', (r) => r.fulfill({ json: { ok: true, model: { id: 'm1', name: 'Kimi' }, limit: null } }))
  let lost = true
  await page.route('**/api/models', (r) => (lost ? r.abort() : r.fulfill({ json: { models: [{ id: 'm1', name: 'Kimi', kind: 'key', checks: [] }] } })))
  await page.getByRole('link', { name: 'Join them' }).click()
  await expect(page.locator('#page').getByText('Evoflock can’t be reached.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Wake it' })).toHaveCount(0)
  lost = false
  await expect(page.getByRole('combobox', { name: 'It thinks with: Kimi' })).toBeVisible({ timeout: 10_000 })
})

test('one that was made while the answer got lost is found, also when another name was typed since', async ({ page }) => {
  await enter(page, house.base, '#/mix/new/1/2')
  await page.getByRole('link', { name: 'Join them' }).click()
  await page.getByLabel('Its name').fill('Sorrel')
  const all = async () => (await house.api('/creatures')).creatures as { id: number; name: string }[], was = (await all()).length
  let n = 0
  await page.route('**/api/creatures', async (r) => { if (r.request().method() !== 'POST' || n++) return r.fallback(); await r.fetch(); return r.abort() })
  await page.getByRole('button', { name: 'Wake it' }).click()
  await expect(page.getByText('Evoflock can’t be reached.')).toBeVisible()
  expect(await all()).toHaveLength(was + 1)
  await page.getByLabel('Its name').fill('Yarrow')
  await page.getByRole('button', { name: 'Wake it' }).click()
  await expect(page.getByText('It was made already, when you pressed the first time. It is called Sorrel.')).toBeVisible()
  await expect(page).toHaveURL(new RegExp(`#/newborn/born/${(await all()).find((c) => c.name === 'Sorrel')!.id}$`))
  expect(await all()).toHaveLength(was + 1)
})

test('a mix that is forgotten while the newborn’s page is open leads back to its answers', async ({ page }) => {
  await enter(page, house.base, '#/mix/new/1/2')
  await page.getByRole('link', { name: 'Join them' }).click()
  await expect(page.getByRole('button', { name: 'Wake it' })).toBeVisible()
  await page.evaluate((id) => fetch(`/api/mix/${id}`, { method: 'DELETE' }), /#\/newborn\/mix\/([0-9a-f]{16})/.exec(page.url())![1]!)
  await page.getByRole('button', { name: 'Wake it' }).click()
  await expect(page.getByRole('link', { name: 'Back to the mix' })).toBeVisible()
})

test('there is nobody to wake when the mix is gone', async ({ page }) => {
  await enter(page, house.base, '#/newborn/mix/00000000deadbeef')
  await expect(page.getByRole('heading', { name: 'There is nobody to wake here' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Mix two' })).toBeVisible()
})

test('an AI is asked to compare the two, its price is named first, and its advice is taken only when somebody says so', async ({ page }) => {
  const { mix } = await house.api('/mix', { a: { creature: 1 }, b: { creature: 2 } }), done: any[] = []
  const lab = { limit: 5, today: 0, left: 5, fills: null }, advised = { ...mix, clashes: mix.clashes.map((c: any, i: number) => (i ? c : { ...c, advice: { answer: 'a', why: 'It has tried it.' } })) }
  let state: any = null
  // no model answers in a test, so what the server would say of one is said here
  await page.route('**/api/models', (r) => r.fulfill({ json: { models: [{ id: 'm1', name: 'Small one' }] } }))
  await page.route('**/api/costs', (r) => r.fulfill({ json: { lab } }))
  await page.route(`**/api/mix/${mix.id}/help`, (r) => { const b = r.request().postDataJSON(); done.push(b); if (b.start) state = { state: 'running', model: 'm1' }; return r.fulfill({ json: b.start ? { mix: { ...mix, help: state } } : { estimate: { free: false, about: 2, most: 3, big: true, fits: true, lab } } }) })
  await page.route(`**/api/mix/${mix.id}`, (r) => { if (r.request().method() === 'PUT') { done.push(r.request().postDataJSON()); return r.fulfill({ json: { mix: advised } }) } if (state) state = { state: 'done', model: 'm1', found: 1 }; return r.fulfill({ json: { mix: { ...(state ? advised : mix), help: state } } }) })
  await enter(page, house.base, `#/mix/${mix.id}/1/2`)
  await page.getByRole('button', { name: 'Let an AI compare them' }).click()
  await expect(page.getByText('About $2')).toBeVisible()
  expect(done).toEqual([{ model: 'm1' }])
  await page.getByRole('button', { name: 'Ask it' }).click()
  await expect(page.getByText('An AI is reading both of them.')).toBeVisible()
  await expect(page.getByText('The AI has something to say about 1 point')).toBeVisible()
  await page.getByRole('button', { name: 'Mornings: both' }).click()
  await expect(page.getByText('The AI says: It has tried it.')).toBeVisible()
  await page.getByRole('button', { name: 'Take its advice' }).click()
  await expect.poll(() => done.at(-1)).toEqual({ advice: true })
})

test('a child that was bred towards a goal is woken here too', async ({ page }) => {
  const taker = (id: number, name: string) => ({ name, key: name, parents: [{ creature: id, lifeId: 1, name, version: null }], generation: 1 })
  await page.route('**/api/trials/0123456789ab', (r) => r.fulfill({ json: { run: { id: '0123456789ab', kind: 'breed', who: [taker(1, 'Alba'), taker(2, 'Moss')], kids: [{ n: 3, name: 'Ivy', from: [0, 1], cells: [] }] } } }))
  await page.route('**/api/creatures', (r) => (r.request().method() === 'POST' ? r.fulfill({ status: 409, json: { ok: false, error: 'not in this test' } }) : r.continue()))
  await enter(page, house.base, '#/newborn/trial/0123456789ab/3')
  await expect(page.getByText('From Alba and Moss.')).toBeVisible()
  await expect(page.getByLabel('Its name')).toHaveValue('Ivy')
  const asked = page.waitForRequest((r) => r.method() === 'POST' && r.url().endsWith('/api/creatures'))
  await page.getByRole('button', { name: 'Wake it' }).click()
  expect((await asked).postDataJSON().from).toEqual({ trial: '0123456789ab', child: 3 })
  // what went wrong is said, and nothing that was filled in is lost
  await expect(page.getByRole('alert')).toContainText('Not in this test.')
  await expect(page.getByRole('button', { name: 'Wake it' })).toBeEnabled()
})

for (const theme of ['dark', 'light']) test(`mixing and waking fit every width, and can be read and pressed: ${theme}`, async ({ page }) => {
  await calm(page)
  const { mix } = await house.api('/mix', { a: { creature: 1 }, b: { creature: 2 } })
  await enter(page, house.base, `#/mix/${mix.id}/1/2`, { theme })
  for (const [hash, press] of [[`#/mix/${mix.id}/1/2`, 'Choose single things'], [`#/mix/new/1/2`, 'Mornings: both'], ['#/mix/4', null], [`#/newborn/mix/${mix.id}`, null], [`#/newborn/born/${house.fern}`, null]] as const) {
    await visit(page, hash)
    for (const width of [320, 390, 640, 959, 960, 1100, 1440, 2200]) {
      await page.setViewportSize({ width, height: 844 })
      await page.waitForTimeout(180)
      if (press && width === 320) await page.getByRole('button', { name: press }).click()
      expect(await flaws(page), `${hash} ${width}`).toEqual([])
    }
  }
})
