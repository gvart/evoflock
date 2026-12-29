// Pages that share a frame (`frame` in routes.js): from one to the next the list, the title and the tabs stand still, and only
// what is inside changes. The settings have the same in new-settings.spec.ts.
import { expect, test } from '@playwright/test'
import { demo, type Demo } from './fixtures/demo.ts'
import { enter } from './fixtures/story-page.ts'

let house: Demo
test.beforeAll(async () => { house = await demo({ size: 3 }) })
test.afterAll(async () => { await house.close() })

const FRAMES = [
  { name: 'Story', from: '#/c/1/story', nav: 'Story', still: '#page [data-still]', to: ['Days', 'Said vs did', 'Projects'] },
  { name: 'Family', from: '#/family', nav: 'The family as', still: '#page [data-still]', to: ['All lives', 'Family tree'] },
  { name: 'the Lab', from: '#/family', nav: 'The lab', still: '#page .lhx, #page .k-tabs, #page .k-tabs a', to: ['Tests', 'Training', 'Experiments', 'Shared', 'Breed', 'Family'] },
]
for (const f of FRAMES) test(`the pages of ${f.name} change inside a frame that stands still`, async ({ page }) => {
  await page.route('**/api/evoflock/**', (r) => r.fulfill({ status: 503, json: { error: 'Not in this test.' } }))
  await enter(page, house.base, f.from)
  await page.waitForTimeout(800) // the first page of all comes up piece by piece
  for (const name of f.to) {
    await page.evaluate((sel) => {
      const w = window as unknown as { seen: Set<string>; was: Element[] }, until = performance.now() + 700
      w.seen = new Set(); w.was = [...document.querySelectorAll(sel)]
      const look = () => {
        const at = [...document.querySelectorAll(sel)].map((e) => { const r = e.getBoundingClientRect(); return [r.x, r.y, r.width, r.height].map(Math.round).join() })
        w.seen.add([document.querySelectorAll('#page > .body').length, ...at].join(' '))
        if (performance.now() < until) requestAnimationFrame(look)
      }
      look()
    }, f.still)
    const link = page.locator('#page').getByRole('navigation', { name: f.nav }).getByRole('link', { name, exact: true })
    await link.click()
    await page.waitForTimeout(800)
    const r = await page.evaluate((sel) => { const w = window as unknown as { seen: Set<string>; was: Element[] }, now = [...document.querySelectorAll(sel)]; return { seen: [...w.seen], same: now.length > 0 && now.length === w.was.length && now.every((e, i) => e === w.was[i]) } }, f.still)
    expect(r.seen, name).toHaveLength(1)
    expect(r.same, `${name}: the same elements`).toBe(true)
    await expect(link).toHaveAttribute('aria-current', 'page')
  }
})
