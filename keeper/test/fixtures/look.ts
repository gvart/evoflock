// What every page of the new look must keep to, checked in the browser: it fits its width, its text can be read, and on a
// phone a finger hits what can be pressed.
import { expect, type Page } from '@playwright/test'
import { DEMO_PASSWORD } from './demo.ts'

/** Signs in and waits for the page. What the browser complains about later is in the list that comes back. */
export async function enter(page: Page, base: string, hash: string, o: { theme?: string; width?: number; height?: number } = {}): Promise<string[]> {
  const wrong: string[] = []
  await page.setViewportSize({ width: o.width ?? 1440, height: o.height ?? 900 })
  await page.addInitScript((theme) => { if (theme) localStorage.setItem('theme', theme) }, o.theme)
  await page.goto(`${base}/${hash}`)
  await page.getByLabel('Password').waitFor()
  page.on('pageerror', (e) => wrong.push(String(e)))
  page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) wrong.push(m.text()) })
  await page.getByLabel('Password').fill(DEMO_PASSWORD)
  await page.keyboard.press('Enter')
  await page.locator('#page h1').waitFor()
  await expect(page.locator('#page > .body')).toHaveCount(1)
  return wrong
}
/** Opens another address in the page that is there. */
export async function visit(page: Page, hash: string): Promise<void> {
  // the next page is in the window a moment after the address has changed: before that, only the last one is there
  await page.evaluate((h) => new Promise<void>((r) => { if (location.hash === h) return r(); addEventListener('hashchange', () => setTimeout(r, 150), { once: true }); location.hash = h }), hash)
  await expect(page.locator('#page .wt')).toHaveCount(0)
  await expect(page.locator('#page > .body')).toHaveCount(1)
  await page.locator('#page h1').waitFor()
}
/** Everything about the page as it stands now that somebody could trip over. */
export const flaws = (page: Page): Promise<string[]> => page.evaluate(() => {
  const body = document.querySelector('#page > .body')!, phone = document.documentElement.classList.contains('m'), out: string[] = []
  if ([document.documentElement, body].some((e) => e.scrollWidth > e.clientWidth)) out.push('it scrolls sideways')
  if (body.querySelectorAll('h1').length !== 1) out.push(`${body.querySelectorAll('h1').length} titles`)
  // a colour made from another (oklch, oklab, color-mix) is not in red, green and blue: a pixel of it says what is seen
  const dot = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!
  const rgb = (c: string) => { if (c.startsWith('rgb')) return (c.match(/[\d.]+/g) ?? []).map(Number); dot.clearRect(0, 0, 1, 1); dot.fillStyle = c; dot.fillRect(0, 0, 1, 1); const [r, g, b, a] = dot.getImageData(0, 0, 1, 1).data; return [r!, g!, b!, a! / 255] }, lum = (c: number[]) => c.slice(0, 3).map((v) => { const x = v / 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4 }).reduce((a, v, i) => a + v * [0.2126, 0.7152, 0.0722][i]!, 0)
  const under = (e: Element | null): number[] | null => { for (; e; e = e.parentElement) { const s = getComputedStyle(e); if (s.backgroundImage !== 'none') return null; const c = rgb(s.backgroundColor); if ((c[3] ?? 1) === 1) return c } return [0, 0, 0] }
  for (const e of body.querySelectorAll<HTMLElement>('*')) {
    if (!e.offsetParent || e.closest('.vh')) continue
    const s = getComputedStyle(e), r = e.getBoundingClientRect(), text = (e.textContent ?? '').trim().slice(0, 60), b = under(e)
    if ([...e.childNodes].some((n) => n.nodeType === 3 && n.nodeValue!.trim())) {
      if (parseFloat(s.fontSize) < 14) out.push(`small text: ${text}`)
      if (b && !e.closest(':disabled')) { const [x, y] = [lum(rgb(s.color)), lum(b)].sort((p, q) => q - p) as [number, number]; if ((x + 0.05) / (y + 0.05) < 4.5) out.push(`hard to read: ${text} ${s.color}`) }
    }
    if (e.matches('a[href], button, input, [tabindex="0"]')) {
      const label = e.matches('input') ? e.closest('label') : null, box = label?.getBoundingClientRect() ?? r
      if (phone && !e.closest('p, li') && (box.height < 43.5 || box.width < 43.5)) out.push(`small to press: ${text || e.id} ${Math.round(box.width)}x${Math.round(box.height)}`)
      if (!text && !e.getAttribute('aria-label') && !e.getAttribute('aria-labelledby') && !(e as HTMLInputElement).labels?.length) out.push(`no name: ${e.outerHTML.slice(0, 90)}`)
    }
  }
  return out
})
