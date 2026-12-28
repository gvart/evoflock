// Signing in with ChatGPT, in the welcome and on the Models page, over the real steward and relay. OpenAI is a stand-in.
import { expect, test, type Page } from '@playwright/test'
import { DEMO_PASSWORD } from './fixtures/demo.ts'
import { firstStart } from './fixtures/first-start.ts'
import { sideways, small, weak } from './fixtures/look-checks.ts'
import { modelsWorld } from './fixtures/models-world.ts'
import { EMAIL, openAI } from './fixtures/openai.ts'
import { PASSWORD } from './fixtures/seed.ts'

async function enter(page: Page, base: string, hash: string, password = PASSWORD, theme = 'dark') {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.addInitScript((t) => { localStorage.setItem('theme', t); localStorage.setItem('size', 'team') }, theme)
  await page.goto(`${base}/${hash}`)
  await page.getByLabel('Password').fill(password)
  await page.keyboard.press('Enter')
  await page.locator('#page h1').waitFor()
}
const press = (page: Page, name: string | RegExp) => page.locator('#page').getByRole('button', { name, exact: typeof name === 'string' }).click()
const title = (page: Page, name: string) => expect(page.getByRole('heading', { level: 1, name })).toBeVisible()
/** OpenAI's page, where the person says yes at once. */
const yes = (page: Page, ai: Awaited<ReturnType<typeof openAI>>) => page.context().route('https://auth.openai.com/**', (r) => r.fulfill({ contentType: 'text/html', body: `<script>location.href = ${JSON.stringify(ai.yes(r.request().url()))}</script>` }))

test('the plan is signed in to on OpenAI’s page, a model is chosen, tested and given, and it can be signed out', async ({ page }) => {
  const ai = await openAI(), x = await modelsWorld({ ai })
  try {
    await yes(page, ai)
    await enter(page, x.w.base, '#/models')
    await expect(page.getByRole('heading', { name: 'ChatGPT', exact: true })).toHaveCount(0)
    await page.getByRole('link', { name: 'Connect a model', exact: true }).first().click()
    await press(page, /^ChatGPT/)
    await title(page, 'Use your ChatGPT plan')
    await expect(page.getByRole('link', { name: 'Open that page' })).toHaveAttribute('href', 'https://chatgpt.com/settings/usage')
    await press(page, 'Continue with ChatGPT')
    const popup = page.waitForEvent('popup')
    await page.getByRole('link', { name: 'Open OpenAI’s page' }).click()
    await expect((await popup).getByRole('heading', { name: 'You are signed in' })).toBeVisible()
    // this page goes on by itself
    await title(page, 'Which model?')
    await expect(page.getByRole('radio')).toHaveCount(2)
    await page.getByRole('radio', { name: /gpt-6\.1-terra/ }).click()
    const added = page.waitForRequest((r) => r.method() === 'POST' && r.url().endsWith('/api/models'))
    await press(page, 'Next')
    expect((await added).postDataJSON()).toEqual({ name: 'gpt-6.1-terra', provider: 'chatgpt', modelId: 'gpt-6.1-terra' })
    await expect(page.getByText('It can use tools')).toBeVisible({ timeout: 20_000 })
    await press(page, 'Next')
    await press(page, 'Give it to an agent')
    const box = page.getByRole('dialog')
    await expect(box.getByText('Awake each day, at most')).toBeVisible()
    await box.getByRole('button', { name: 'Give it' }).click()
    const card = (name: string) => page.locator('article').filter({ has: page.getByRole('heading', { name, exact: true }) })
    await expect(card('gpt-6.1-terra')).toContainText('with your ChatGPT plan')
    await expect(card('gpt-6.1-terra')).not.toContainText('paid by use')
    await expect(card('ChatGPT')).toContainText(EMAIL)
    await expect(card('ChatGPT')).toContainText('Using your ChatGPT plan')
    expect(await page.evaluate(() => document.documentElement.outerHTML + JSON.stringify([{ ...localStorage }, { ...sessionStorage }]))).not.toContain('SENTINEL')
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/models.png` })
    for (const width of [320, 390, 960]) { await page.setViewportSize({ width, height: 844 }); await page.waitForTimeout(60); expect(await sideways(page), String(width)).toBe(false) }
    await page.setViewportSize({ width: 390, height: 844 })
    await expect.poll(() => small(page)).toEqual([])
    await card('ChatGPT').getByRole('button', { name: 'Sign out' }).click()
    await expect(page.getByRole('dialog')).toContainText('gpt-6.1-terra can’t be used until you sign in again')
    await page.getByRole('dialog').getByRole('button', { name: 'Sign out' }).click()
    await expect(card('ChatGPT')).toContainText('Not signed in')
    await expect(card('ChatGPT').getByRole('link', { name: 'Sign in again' })).toBeVisible()
  } finally { await x.close(); await ai.close() }
})

for (const theme of ['dark', 'light']) test(`the address can be pasted where the page can’t be reached, a wrong one is said in words, and all can be read: ${theme}`, async ({ page }) => {
  const ai = await openAI(), x = await modelsWorld({ ai })
  try {
    // as from another computer
    await page.route('**/api/plans/chatgpt/login', async (r) => { const a = await r.fetch(); await r.fulfill({ response: a, json: { ...await a.json(), direct: false } }) })
    await enter(page, x.w.base, '#/models/new/chatgpt', PASSWORD, theme)
    await expect(page.getByRole('button', { name: 'Continue with ChatGPT' })).toBeVisible()
    expect(await weak(page)).toEqual([])
    await press(page, 'Continue with ChatGPT')
    const url = (await page.getByRole('link', { name: 'Open OpenAI’s page' }).getAttribute('href'))!
    const field = page.getByLabel('Paste the address of the page you end on')
    await press(page, 'Connect')
    await expect(page.getByRole('alert')).toHaveText('Paste the address first.')
    await field.fill('http://127.0.0.1:1455/auth/callback?state=other&code=1')
    await press(page, 'Connect')
    await expect(page.getByRole('alert')).toContainText('another sign-in')
    expect(await weak(page)).toEqual([])
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/paste-${theme}.png` })
    for (const width of [320, 390, 960]) { await page.setViewportSize({ width, height: 844 }); await page.waitForTimeout(60); expect(await sideways(page), String(width)).toBe(false) }
    await field.fill(ai.yes(url))
    await press(page, 'Connect')
    await title(page, 'Which model?')
  } finally { await x.close(); await ai.close() }
})

test('someone who says no on OpenAI’s page is told so, and can start again', async ({ page }) => {
  const ai = await openAI(), x = await modelsWorld({ ai })
  try {
    await enter(page, x.w.base, '#/models/new/chatgpt')
    await press(page, 'Continue with ChatGPT')
    const q = new URL((await page.getByRole('link', { name: 'Open OpenAI’s page' }).getAttribute('href'))!).searchParams
    await page.request.get(`${q.get('redirect_uri')}?error=access_denied&state=${q.get('state')}`)
    await expect(page.getByRole('alert')).toContainText('You said no')
    await expect(page.getByRole('button', { name: 'Continue with ChatGPT' })).toBeVisible()
  } finally { await x.close(); await ai.close() }
})

test('the welcome offers the plan, and the first one can think with it', async ({ page }) => {
  const ai = await openAI(), house = await firstStart(ai)
  try {
    await yes(page, ai)
    await enter(page, house.base, '#/start/1', DEMO_PASSWORD)
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/welcome.png` })
    await press(page, 'Next')
    await title(page, 'Which plan?')
    await press(page, 'Next')
    await press(page, 'Continue with ChatGPT')
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/welcome-open.png` })
    await page.getByRole('link', { name: 'Open OpenAI’s page' }).click()
    await title(page, 'Which model?')
    await page.getByRole('radio', { name: /gpt-6\.1-terra/ }).click()
    await press(page, 'Next')
    await expect(page.getByText('It can use tools')).toBeVisible({ timeout: 20_000 })
    await press(page, 'Next')
    if (await page.getByLabel('What you call it').isVisible()) await page.locator('#page .btn.pri:visible').last().click()
    await title(page, 'What should Evo think with?')
    await expect(page.getByRole('radio', { name: /ChatGPT/ })).toBeChecked()
  } finally { await house.close(); await ai.close() }
})
