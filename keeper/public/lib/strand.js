// The two strands under the words you write: one in the colour of whom you talk to, one blue for you. They wind around each
// other while nobody says anything, yours lies flat as far as you wrote and swings as you speak, and the agent's carries
// beads while it works. Purely a picture: how the agent is, and that you are heard, is said in words beside it.
import { html, raw } from './view.js'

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
function wound(works) {
  const wave = works ? 9 : 5, { a, b, rungs } = twist({ x1: LONG, wave }), up = wind(wave)
  let beads = ''
  if (works) for (let x = 30; x < LONG; x += 60) beads += `<circle cx="${x}" cy="${(MID + up(x)).toFixed(1)}" r="4"/>`
  return raw(`<svg class="stm" width="${LONG}" height="26" viewBox="0 0 ${LONG} 26" fill="none" stroke-linecap="round"><path class="str" d="${rungs}"/><path class="sty" d="${b}"/><path class="stk" d="${a}"/>${beads}</svg>`)
}
const CALM = wound(false), BUSY = wound(true)
/** As the voice goes: `bars`, the last of them the newest, 0 to 1. */
export const swing = (bars, wide = 560) => { const each = wide / (bars.length - 1); return line((x) => { const i = Math.min(bars.length - 2, Math.floor(x / each)), at = x / each - i, h = bars[i] + (bars[i + 1] - bars[i]) * at; return (0.6 + h * 11) * sin(x / 4.6) }, wide, 3) }

/** `works`: whom you talk to is at work; `voice`: its bars, while you speak. How far you wrote is set by wrote(). */
export function strand({ colour, works, voice }) {
  if (voice) return html`<span class="dnas vo" key="strand" aria-hidden="true" style=${`--k:${colour}`}><svg viewBox="0 0 560 26" preserveAspectRatio="none" fill="none" stroke-linecap="round"><path class="stk" vector-effect="non-scaling-stroke" d=${line(wind(3), 560)}></path><path class="sty" vector-effect="non-scaling-stroke" d=${swing(voice)}></path></svg></span>`
  return html`<span class=${`dnas${works ? ' wk' : ''}`} key="strand" aria-hidden="true" style=${`--k:${colour}`}>${works ? BUSY : CALM}<i></i></span>`
}

let pen = null
/** Lays your strand flat as far as the last line of what stands in the box goes. */
export function wrote(form) {
  const box = form?.querySelector('.dnas:not(.vo)'), t = form?.querySelector('textarea')
  if (!box) return
  let far = 0
  if (t?.value) {
    pen ??= document.createElement('canvas').getContext('2d')
    const s = getComputedStyle(t), wide = t.clientWidth - parseFloat(s.paddingLeft) - parseFloat(s.paddingRight)
    pen.font = s.font
    const last = pen.measureText(t.value.slice(t.value.lastIndexOf('\n') + 1)).width
    far = t.getBoundingClientRect().left + parseFloat(s.paddingLeft) - box.getBoundingClientRect().left + (last > wide ? last % wide : last)
  }
  box.style.setProperty('--at', `${Math.round(Math.max(0, Math.min(far, box.clientWidth - 24)))}px`)
  box.classList.toggle('wr', !!t?.value)
}
