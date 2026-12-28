// The two strands (lib/strand.js) as a time line: wound tight while something lives, and thinner towards its end.
import { html, raw } from './view.js'

const WIDE = 1000, MID = 40, TURN = 104
/** `marks`: [{at, colour, name, line}], `at` from 0 to 1 and in order; `from` and `to` are where it begins and has faded. The
 *  picture is only a picture: names and lines stand under it as a list. */
export function fading({ colour, marks, from = 0, to = 1 }) {
  const at = (x) => { const p = (x / WIDE - from) / (to - from); return p <= 0 ? 1 : p >= 1 ? 0 : 1 - p }
  const wave = (k) => { let d = ''; for (let x = 0; x <= to * WIDE; x += 5) d += `${d ? ' ' : 'M'}${x},${(MID + k * 25 * at(x) * Math.sin((2 * Math.PI * x) / TURN)).toFixed(1)}`; return d }
  let rungs = ''
  for (let x = TURN / 8, i = 1; x < to * WIDE; x += TURN / 8, i++) { const h = 25 * at(x) * Math.sin((2 * Math.PI * x) / TURN); if (i % 4 && Math.abs(h) > 2) rungs += `M${x},${(MID + h).toFixed(1)}V${(MID - h).toFixed(1)}` }
  return html`<div class="fdl" style=${`--k:${colour}`}><div class="fdp" aria-hidden="true">${raw(`<svg viewBox="0 0 ${WIDE} 80" preserveAspectRatio="none" fill="none" stroke-linecap="round"><path class="fdr" d="${rungs}"/><path class="fdy" d="${wave(-1)}"/><path class="fdk" d="${wave(1)}"/></svg>`)}${marks.map((m) => html`<i style=${`left:${(m.at * 100).toFixed(1)}%;--c:${m.colour}`}></i>`)}</div>
<ol class="fdm">${marks.map((m, i) => html`<li style=${`left:${(m.at * 100).toFixed(1)}%;width:${(((marks[i + 1]?.at ?? 1.0) - m.at) * 100).toFixed(1)}%`}><b>${m.name}</b><span>${m.line}</span></li>`)}</ol></div>`
}
