// What every test of Story's pages does with the browser: sign in, and look for what no page may do.
import { expect, type Page } from '@playwright/test'
import { DEMO_PASSWORD } from './demo.ts'

/** Signs in at this address. What the browser complains about later is in the list that comes back. */
export async function enter(page: Page, base: string, hash: string, o: { width?: number; height?: number; theme?: string } = {}): Promise<string[]> {
  const wrong: string[] = []
  await page.setViewportSize({ width: o.width ?? 1440, height: o.height ?? 900 })
  // the frames of a canvas are closed in and have no storage
  await page.addInitScript((theme) => { if (window === top) localStorage.setItem('theme', theme) }, o.theme ?? 'dark')
  await page.goto(`${base}/new/${hash}`)
  await page.getByLabel('Password').waitFor()
  page.on('pageerror', (e) => wrong.push(String(e)))
  page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) wrong.push(m.text()) })
  await page.getByLabel('Password').fill(DEMO_PASSWORD)
  await page.keyboard.press('Enter')
  await page.locator('#page h1').first().waitFor()
  return wrong
}
export const go = (page: Page, hash: string) => page.evaluate((h) => { location.hash = h }, hash)

/** At every width nothing scrolls sideways; on a phone what can be pressed is large enough; no text is small or faint, dark and light. */
export async function fits(page: Page): Promise<void> {
  for (const width of [320, 390, 700, 959, 960, 1100, 1240, 1440, 2000]) {
    await page.setViewportSize({ width, height: 800 })
    await expect(page.locator('html')).toHaveClass(width < 960 ? /\bm\b/ : /^(?!.*\bm\b)/)
    await expect(page.locator('.tabs')).toHaveCount(width < 960 ? 1 : 0)
    expect(await page.evaluate(() => [document.documentElement, document.querySelector('#page > .body')!].map((e) => e.scrollWidth - e.clientWidth)), `sideways at ${width}`).toEqual([0, 0])
    if (width === 390) expect(await page.evaluate(() => [...document.querySelectorAll('#page a, #page button, #page input')].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && !e.closest('p, .fmd, .vh') && (r.height < 43.5 || r.width < 43.5) }).map((e) => `${e.textContent} ${e.getBoundingClientRect().width}x${e.getBoundingClientRect().height}`)), 'too small to press').toEqual([])
  }
  await page.setViewportSize({ width: 1440, height: 900 })
  for (const theme of ['light', 'dark']) {
    await page.evaluate((t) => { document.documentElement.dataset.theme = t }, theme)
    await page.waitForTimeout(300) // colours that glide
    expect(await page.evaluate(faint), theme).toEqual([])
  }
}
function faint(): string[] {
  const cv = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!
  const rgb = (c: string, on: number[] = [0, 0, 0]) => { cv.fillStyle = `rgb(${on.join(',')})`; cv.fillRect(0, 0, 1, 1); cv.fillStyle = c; cv.fillRect(0, 0, 1, 1); return [...cv.getImageData(0, 0, 1, 1).data].slice(0, 3) }
  const light = (c: number[]) => { const [r, g, b] = c.map((v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }) as [number, number, number]; return 0.2126 * r + 0.7152 * g + 0.0722 * b }
  const out: string[] = []
  for (const e of document.querySelectorAll<HTMLElement>('#page *')) {
    const words = [...e.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent!.trim()).join('')
    if (!words || !e.offsetParent || e.closest('.vh, .bd, [disabled], iframe')) continue
    const s = getComputedStyle(e), size = parseFloat(s.fontSize)
    if (size < 14) out.push(`${words.slice(0, 30)}: ${size}px`)
    const under: string[] = []
    for (let p: HTMLElement | null = e; p; p = p.parentElement) under.unshift(getComputedStyle(p).backgroundColor)
    const back = under.reduce((on, c) => rgb(c, on), [0, 0, 0]), [a, b] = [light(rgb(s.color, back)), light(back)].sort((x, y) => y - x) as [number, number], ratio = (a + 0.05) / (b + 0.05)
    if (ratio < 4.49) out.push(`${words.slice(0, 30)}: ${ratio.toFixed(2)}`)
  }
  return out
}
