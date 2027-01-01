import { expect, test } from '@playwright/test'
import { demo, DEMO_PASSWORD, type Demo } from './fixtures/demo.ts'

let house: Demo
test.beforeAll(async () => { house = await demo() })
test.afterAll(async () => { await house.close() })

test('a page looks the same whichever pages were open before it', async ({ page }) => {
  test.setTimeout(120_000)
  await page.goto(`${house.base}/#/`)
  await page.getByLabel('Password').fill(DEMO_PASSWORD)
  await page.keyboard.press('Enter')
  await page.locator('#page h1').waitFor()
  const on = () => page.evaluate(() => [...document.querySelectorAll<HTMLLinkElement>('link[href^="pages/"]')].filter((l) => l.media !== 'not all').map((l) => l.getAttribute('href')))
  const pages = await page.evaluate(() => import('/routes.js' as string).then((m) => [...m.PAGES.values()].filter((x) => !x.bare).map((x) => ({ name: x.name as string, creature: !!x.creature }))))
  expect(pages.length).toBeGreaterThan(40)
  const inside: Record<string, string> = { evolution: 'evolution/rules', jobs: 'jobs/1', projects: 'projects/1', starts: 'starts/new' } // without that they lead to another page now
  for (const p of pages) {
    await page.evaluate((h) => { location.hash = h }, p.creature ? `#/c/1/${p.name}` : `#/${inside[p.name] ?? p.name}`)
    await expect(page.locator('#page > .body')).toHaveCount(1)
    // "Needs you" is a part of Talk and looks like it, and the list of talks is one like that of projects
    await expect.poll(on, p.name).toEqual([`pages/${p.name === 'needs' ? 'talk' : p.name === 'talks' ? 'projects' : p.name}.css`])
  }
})
