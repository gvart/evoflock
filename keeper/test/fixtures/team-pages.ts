// What the tests of the team's pages share: coming in, and the checks that every page has to pass.
import { expect, type Page } from '@playwright/test'
import { DEMO_PASSWORD, type Demo } from './demo.ts'

/** Signs in and opens a page. Anything the browser complains about later is in the list it gives. */
export async function enter(house: Demo, page: Page, hash: string, o: { size?: string; theme?: string; width?: number; height?: number } = {}): Promise<string[]> {
  const wrong: string[] = []
  await page.setViewportSize({ width: o.width ?? 1440, height: o.height ?? 900 })
  await page.addInitScript(([size, theme]) => { localStorage.setItem('size', size!); localStorage.setItem('theme', theme!) }, [o.size ?? 'team', o.theme ?? 'dark'])
  await page.goto(`${house.base}/${hash}`)
  await page.getByLabel('Password').waitFor()
  page.on('pageerror', (e) => wrong.push(String(e)))
  page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) wrong.push(m.text()) })
  await page.getByLabel('Password').fill(DEMO_PASSWORD)
  await page.keyboard.press('Enter')
  await page.locator('#page h1').waitFor()
  await expect(page.locator('#page > .body')).toHaveCount(1)
  return wrong
}
export const open = async (page: Page, hash: string) => { await page.evaluate((h) => { location.hash = h }, hash); await expect(page.locator('#page > .body')).toHaveCount(1) }
/** Asks the house directly, with the page's sign-in. */
export const api = <T = any>(page: Page, path: string, body?: unknown): Promise<T> => page.evaluate(async ([p, b]) => (await fetch(`/api${p}`, b === undefined ? {} : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) })).json(), [path, body] as [string, unknown]) as Promise<T>

const weak = (page: Page) => page.evaluate(() => {
  // a colour made from another (oklch, oklab, color-mix) is not in red, green and blue: a pixel of it says what is seen
  const dot = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!
  const rgb = (c: string) => { if (c.startsWith('rgb')) return (c.match(/[\d.]+/g) ?? []).map(Number); dot.clearRect(0, 0, 1, 1); dot.fillStyle = c; dot.fillRect(0, 0, 1, 1); const [r, g, b, a] = dot.getImageData(0, 0, 1, 1).data; return [r!, g!, b!, a! / 255] }, lum = (c: number[]) => c.slice(0, 3).map((v) => { const x = v / 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4 }).reduce((a, v, i) => a + v * [0.2126, 0.7152, 0.0722][i]!, 0)
  const under = (e: Element | null): number[] | null => { for (; e; e = e.parentElement) { const s = getComputedStyle(e); if (s.backgroundImage !== 'none') return null; const c = rgb(s.backgroundColor); if ((c[3] ?? 1) === 1) return c } return [0, 0, 0] }
  return [...document.querySelectorAll('#page *')].filter((e) => [...e.childNodes].some((n) => n.nodeType === 3 && n.nodeValue!.trim()) && (e as HTMLElement).offsetParent && !e.closest('.vh,:disabled')).flatMap((e) => {
    const s = getComputedStyle(e), b = under(e)
    if (parseFloat(s.fontSize) < 14) return [`small: ${e.textContent}`]
    if (!b) return []
    const [x, y] = [lum(rgb(s.color)), lum(b)].sort((p, q) => q - p) as [number, number]
    return (x + 0.05) / (y + 0.05) < 4.5 ? [`${e.textContent} ${s.color}`] : []
  })
})
/** Nothing scrolls sideways at any width, all can be read in dark and light, and pressed on a phone. Hours to paint are drawn over, not pressed. */
export async function sound(page: Page): Promise<void> {
  for (const width of [320, 390, 640, 959, 960, 1100, 1440, 2200]) {
    await page.setViewportSize({ width, height: 800 })
    await expect(page.locator('html')).toHaveClass(width < 960 ? /\bm\b/ : /^(?!.*\bm\b)/)
    await page.waitForTimeout(150)
    expect(await page.evaluate(() => [document.documentElement, document.querySelector('#page > .body')!].some((e) => e.scrollWidth > e.clientWidth)), `sideways at ${width}`).toBe(false)
  }
  for (const [width, theme] of [[1440, 'light'], [1440, 'dark'], [390, 'dark'], [390, 'light']] as const) {
    await page.setViewportSize({ width, height: 844 })
    await page.evaluate((t) => import('/lib/look.js' as string).then((m) => m.setTheme(t)), theme)
    await page.waitForTimeout(350)
    expect(await weak(page), `${theme} at ${width}`).toEqual([])
  }
  const small = await page.evaluate(() => [...document.querySelectorAll('#page a, #page button')].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && !e.closest('p,.dcs') && (r.height < 44 || r.width < 44) }).map((e) => `${e.textContent} ${Math.round(e.getBoundingClientRect().width)}x${Math.round(e.getBoundingClientRect().height)}`))
  expect(small, 'too small to press').toEqual([])
}
