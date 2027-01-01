// What every page of the new look is checked for, beside what it does.
import type { Page } from '@playwright/test'

/** Whether anything sticks out sideways. Between two pages there is none for a moment, so it waits for one. */
export const sideways = (page: Page) => page.evaluate(async () => { for (let i = 0; i < 100 && !document.querySelector('#page > .body'); i++) await new Promise((r) => setTimeout(r, 50)); return [document.documentElement, document.querySelector('#page > .body')!].some((e) => e.scrollWidth > e.clientWidth) })
/** What is too small to press on a phone: under 44 pixels, less what is only rounding. Links inside a sentence may be. */
export const small = (page: Page) => page.evaluate(() => [...document.querySelectorAll('#pg a, #pg button, #pg input')].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && !e.classList.contains('skip') && !e.closest('p') && !e.matches('.vh, [type=checkbox], [type=radio]') && (r.height < 43.9 || r.width < 43.9) }).map((e) => e.textContent || e.id))
/** Words that are too small, or too close in colour to what is under them. */
export const weak = (page: Page) => page.evaluate(() => {
  // a colour made from another (oklch, oklab, color-mix) is not in red, green and blue: a pixel of it says what is seen
  const dot = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!
  const rgb = (c: string) => { if (c.startsWith('rgb')) return (c.match(/[\d.]+/g) ?? []).map(Number); dot.clearRect(0, 0, 1, 1); dot.fillStyle = c; dot.fillRect(0, 0, 1, 1); const [r, g, b, a] = dot.getImageData(0, 0, 1, 1).data; return [r!, g!, b!, a! / 255] }, lum = (c: number[]) => c.slice(0, 3).map((v) => { const x = v / 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4 }).reduce((a, v, i) => a + v * [0.2126, 0.7152, 0.0722][i]!, 0)
  const under = (e: Element | null): number[] | null => { for (; e; e = e.parentElement) { const s = getComputedStyle(e); if (s.backgroundImage !== 'none') return null; const c = rgb(s.backgroundColor); if ((c[3] ?? 1) === 1) return c } return [0, 0, 0] }
  return [...document.querySelectorAll('#pg *')].filter((e) => [...e.childNodes].some((n) => n.nodeType === 3 && n.nodeValue!.trim()) && (e as HTMLElement).offsetParent && !e.closest('.vh,.skip,.lqnav a[aria-current]')).flatMap((e) => {
    const s = getComputedStyle(e), b = under(e)
    if (parseFloat(s.fontSize) < 14) return [`small: ${e.textContent}`]
    if (!b) return []
    const [x, y] = [lum(rgb(s.color)), lum(b)].sort((p, q) => q - p) as [number, number]
    return (x + 0.05) / (y + 0.05) < 4.5 ? [`${e.textContent} ${s.color}`] : []
  })
})
