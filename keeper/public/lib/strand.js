// The two strands under the words you write: one in the colour of whom you talk to, one blue for you. They wind around each
// other while nobody says anything, yours lies flat as far as you wrote and swings as you speak, and the agent's carries
// beads while it works. Purely a picture: how the agent is, and that you are heard, is said in words beside it.
import { html, raw } from './view.js'

const P = 120, MID = 13, LONG = 2640, sin = Math.sin
const line = (f, to = LONG, by = 6) => { let d = ''; for (let x = 0; x <= to; x += by) d += `${d ? ' ' : 'M'}${x},${(MID + f(x)).toFixed(1)}`; return d }
const wind = (a) => (x) => a * sin((2 * Math.PI * x) / P)
function wound(works) {
  const a = works ? 9 : 5, up = wind(a), down = wind(-a)
  let rungs = '', beads = ''
  for (let x = 15; x < LONG; x += 15) if (x % 60) rungs += `M${x},${(MID + up(x)).toFixed(1)}V${(MID + down(x)).toFixed(1)}`
  if (works) for (let x = 30; x < LONG; x += 60) beads += `<circle cx="${x}" cy="${(MID + up(x)).toFixed(1)}" r="4"/>`
  return raw(`<svg class="stm" width="${LONG}" height="26" viewBox="0 0 ${LONG} 26" fill="none" stroke-linecap="round"><path class="str" d="${rungs}"/><path class="sty" d="${line(down)}"/><path class="stk" d="${line(up)}"/>${beads}</svg>`)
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
