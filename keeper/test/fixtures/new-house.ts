// For the page tests of Home, Everyone, Morning, the house and a life: signing in, what needs you in every kind there is, and
// checks that hold for each page. What the server says is changed only where a test house can't come to it by itself.
import { expect, type Page } from '@playwright/test'
import { DEMO_PASSWORD } from './demo.ts'

export type Look = { size?: string; theme?: string; width?: number; height?: number }
/** Signs in and waits for the page. The list that it gives has whatever the browser complained about since. */
export async function enter(page: Page, base: string, hash: string, o: Look = {}): Promise<string[]> {
  const wrong: string[] = []
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.setViewportSize({ width: o.width ?? 1440, height: o.height ?? 900 })
  await page.addInitScript(([size, theme]) => { if (size) localStorage.setItem('size', size); if (theme) localStorage.setItem('theme', theme) }, [o.size, o.theme])
  await page.goto(`${base}/${hash}`)
  await page.getByLabel('Password').waitFor()
  page.on('pageerror', (e) => wrong.push(String(e)))
  page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) wrong.push(m.text()) })
  await page.getByLabel('Password').fill(DEMO_PASSWORD)
  await page.keyboard.press('Enter')
  await page.locator('#page h1').waitFor()
  return wrong
}
/** Changes one answer of the server on its way to the page. */
export const change = (page: Page, path: string, fn: (body: any) => any): Promise<unknown> => page.route((u) => u.pathname === `/api${path}`, async (r) => {
  if (r.request().method() !== 'GET') return r.fallback()
  // the page asks again and again: one of its questions may be on its way when the test ends
  const res = await r.fetch().catch(() => null)
  if (!res) return
  // nobody is signed in yet: that is not for the test to change
  if (res.status() === 401) return r.fulfill({ response: res })
  const body = await res.json().catch(() => ({}))
  await r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(fn(body)) })
})

const wait = (id: string, more: object) => ({ id, at: Date.now() - 600_000, options: [], see: '', ...more })
/** Moss failed and asks, Alba looks odd, Pip wrote; one asks who has no row. */
export const NEEDS = () => {
  const at = Date.now() - 600_000, spent = { today: 0.4, usual: null, of: 2 }, row = (id: number, name: string, level: string, reasons: object[]) => ({ id, name, host: null, level, at, spent, reasons })
  const creatures = [
    row(2, 'Moss', 'danger', [{ kind: 'failed', what: 'login', level: 'danger', at, text: 'It is signed out of its model, so it can’t wake.' }, { kind: 'asks', what: 'yes', level: 'warn', at, text: '2 things wait for you', waits: [
      wait('p7', { from: 'role', what: 'act', answer: 'yes', text: 'May I pause Pip for the night?', why: 'It spent a lot today.' }),
      wait('j9', { from: 'job', what: 'question', answer: 'words', text: 'A lamp or a book?', options: ['A lamp', 'A book'], job: { id: 9, name: 'A present' } })] }]),
    row(1, 'Alba', 'warn', [{ kind: 'odd', what: 'port', level: 'warn', at, text: 'A port stayed open for 40 minutes.' }]),
    row(3, 'Pip', 'info', [{ kind: 'wrote', id: 'w3-7', what: 'message', level: 'info', at, text: 'May I ask you something later?' }]),
  ]
  return { creatures, others: [{ ...wait('p3', { from: 'project', what: 'yours', answer: 'done', text: '“Buy the wood” for “A bird house” waits for you to do it.', project: { id: 3, name: 'A bird house', step: null } }), creature: null }], count: 3, yes: 1, counts: { failed: 1, odd: 1, asks: 1, spends: 0, wrote: 1 }, total: 3, spentToday: 1.2, machine: [], unseen: [], at: Date.now() }
}

/** Nothing scrolls sideways, and on a phone everything that can be pressed is 44 px high, unless it is a word in a sentence. */
export async function fits(page: Page, widths = [320, 390, 640, 959, 960, 1100, 1440]): Promise<void> {
  for (const width of widths) {
    await page.setViewportSize({ width, height: 800 })
    await expect(page.locator('html')).toHaveClass(width < 960 ? /\bm\b/ : /^(?!.*\bm\b)/)
    const bad = await page.evaluate(() => {
      const wide = [document.documentElement, document.querySelector('#page > .body')!].some((e) => e.scrollWidth > e.clientWidth) ? ['scrolls sideways'] : []
      const low = document.documentElement.classList.contains('m') ? [...document.querySelectorAll<HTMLElement>('#page a, #page button, #page .cxt button')].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height < 43.5 && getComputedStyle(e).display !== 'inline' }).map((e) => `${e.textContent?.trim()} is ${e.getBoundingClientRect().height} high`) : []
      return [...wide, ...low]
    })
    expect(bad, `at ${width}`).toEqual([])
  }
}
/** Text that is too pale or too small to read, on a plain ground. */
export const unreadable = (page: Page, within = '#page'): Promise<string[]> => page.evaluate((sel) => {
  // a colour made from another (oklch, oklab, color-mix) is not in red, green and blue: a pixel of it says what is seen
  const dot = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!
  const seen = (c: string) => { if (c.startsWith('rgb')) return c; dot.clearRect(0, 0, 1, 1); dot.fillStyle = c; dot.fillRect(0, 0, 1, 1); const [r, g, b, a] = dot.getImageData(0, 0, 1, 1).data; return `rgba(${r}, ${g}, ${b}, ${a! / 255})` }
  const rgba = (c: string) => { const n = seen(c).match(/[\d.]+/g)?.map(Number) ?? []; return { c: n.slice(0, 3), a: n[3] ?? 1 } }
  const lum = (c: number[]) => { const [r, g, b] = c.map((v) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4 }); return 0.2126 * r! + 0.7152 * g! + 0.0722 * b! }
  const out: string[] = [], walk = document.createTreeWalker(document.querySelector(sel)!, NodeFilter.SHOW_TEXT)
  for (let n = walk.nextNode(); n; n = walk.nextNode()) {
    const e = n.parentElement!, words = n.textContent!.trim(), s = getComputedStyle(e)
    if (!words || !e.offsetParent || e.closest('svg, .vh, .sky, .bd, :disabled')) continue
    if (parseFloat(s.fontSize) < 14) out.push(`${words}: ${s.fontSize}`)
    let g: Element | null = e
    while (g && rgba(getComputedStyle(g).backgroundColor).a < 1) g = g.parentElement
    const a = lum(rgba(s.color).c), b = lum(rgba(g ? getComputedStyle(g).backgroundColor : 'rgb(0,0,0)').c), k = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)
    if (k < 4.5) out.push(`${words}: ${k.toFixed(2)}`)
  }
  return out
}, within)
