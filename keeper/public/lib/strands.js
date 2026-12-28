// The two strands (lib/strand.js) as pictures of their own: a time line, wound tight while something lives and thinner towards its
// end; and a choice, where they open towards what there is to choose.
import { twist } from './strand.js'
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

// ---- a choice: the strands open, and one of them goes to each thing there is to choose. What is on carries beads
/** One thing in a row: a round picture, its name, a line, and what can be done with it (`right`). With `pick` ({name, onpick})
 *  all of it is one of several to choose from; with `press` all of it is a button. `tone`: its colour. */
export function pill({ key, pic, title, line, tone, on = false, right = '', pick = null, press = null, off = false, small = false }) {
  const cls = `spl${on ? ' on' : ''}${small ? ' few' : ''}`, inside = html`<span class="spc" aria-hidden="true">${pic}</span><span class="spw"><b>${title}</b>${line ? html`<small>${line}</small>` : ''}</span>`
  if (press) return html`<button type="button" class=${cls} key=${key} style=${`--k:${tone}`} ?disabled=${off} onclick=${press}>${inside}</button>`
  return pick ? html`<label class=${cls} key=${key} style=${`--k:${tone}`}><input class="vh" type="radio" name=${pick.name} ?checked=${on} onchange=${pick.onpick}>${inside}<i class="spt" aria-hidden="true">${on ? CHECK : ''}</i></label>` : html`<div class=${cls} key=${key} style=${`--k:${tone}`}>${inside}${right}</div>`
}
const CHECK = raw('<svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 10.5l4 4 8-9"/></svg>')
/** Pills under each other, with the strands that lead to them. `on`: for each of them, whether it is on. */
export function fork({ colour, on, pills }) {
  const tall = on.length * 100, mid = tall / 2, { a, b, rungs } = twist({ x1: 54, mid, wave: 9, turn: 52 })
  const ways = on.map((yes, i) => { const y = i * 100 + 50, d = `M54,${mid}C92,${mid} 78,${y} 130,${y}`; return { yes, d } }).sort((x, y) => Number(x.yes) - Number(y.yes))
  return html`<div class="frk" style=${`--k:${colour}`}><div class="frs" aria-hidden="true">${raw(`<svg viewBox="0 0 130 ${tall}" preserveAspectRatio="none" fill="none" stroke-linecap="round"><path class="fdr" d="${rungs}"/><path class="fdy" d="${b}"/><path class="fdk" d="${a}"/>${ways.map((w) => (w.yes ? `<path class="fry" d="${w.d}"/><path class="frb" d="${w.d}"/>` : `<path class="fro" d="${w.d}"/>`)).join('')}</svg>`)}</div><div class="frl">${pills}</div></div>`
}
