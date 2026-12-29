// The two strands under the words while you speak: one in the colour of whom you talk to, one blue for you that swings with
// your voice. Purely a picture. twist() draws two wound strands for other pages.
import { html } from './view.js'

const P = 120, MID = 13, LONG = 2640, sin = Math.sin
const line = (f, to = LONG, by = 6, from = 0) => { let d = ''; for (let x = from; x < to + by; x += by) { const at = Math.min(x, to); d += `${d ? ' ' : 'M'}${+at.toFixed(1)},${(MID + f(at)).toFixed(1)}` } return d }
const wind = (a, turn = P, shift = 0) => (x) => a * sin((2 * Math.PI * (x - shift)) / turn)
/** Two strands wound around each other from x0 to x1, as paths of an SVG: { a, b, rungs }, `rungs` being the lines between them.
 *  `mid` is the height they wind around, `wave` how far they go from it, `turn` the length of one turn, `shift` where one begins. */
export function twist({ x0 = 0, x1, mid = MID, wave = 5, turn = P, shift = x0 }) {
  const up = wind(wave, turn, shift), at = (k) => (x) => mid - MID + k * up(x), step = turn / 8
  let rungs = ''
  for (let i = 1; shift + i * step < x1; i++) { const x = shift + i * step; if (i % 4 && x > x0) rungs += `M${+x.toFixed(1)},${(mid + up(x)).toFixed(1)}V${(mid - up(x)).toFixed(1)}` }
  return { a: line(at(1), x1, 6, x0), b: line(at(-1), x1, 6, x0), rungs }
}
/** As the voice goes: `bars`, the last of them the newest, 0 to 1. */
export const swing = (bars, wide = 560) => { const each = wide / (bars.length - 1); return line((x) => { const i = Math.min(bars.length - 2, Math.floor(x / each)), at = x / each - i, h = bars[i] + (bars[i + 1] - bars[i]) * at; return (0.6 + h * 11) * sin(x / 4.6) }, wide, 3) }

/** The two strands are drawn only while you speak: `voice` is its bars. At rest there is nothing under the words (Vladlen, 2026-12-29). */
export function strand({ colour, voice }) {
  if (!voice) return ''
  return html`<span class="dnas vo" key="strand" aria-hidden="true" style=${`--k:${colour}`}><svg viewBox="0 0 560 26" preserveAspectRatio="none" fill="none" stroke-linecap="round"><path class="stk" vector-effect="non-scaling-stroke" d=${line(wind(3), 560)}></path><path class="sty" vector-effect="non-scaling-stroke" d=${swing(voice)}></path></svg></span>`
}
