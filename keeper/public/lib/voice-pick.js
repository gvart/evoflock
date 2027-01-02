// Voices to listen to and choose one of: on the card with which an agent asks for a free voice (lib/need-card.js).
//
//   voicePick({ list, on, press, off, draw, name })   list: {id, name, says, wave, slow} of a permission's `voices`; on: the chosen id;
//   press(id): another one; off: nothing can be changed now; draw(): draws the page anew; name: of the group, one of its kind
import { aloud } from './playing.js'
import { had, whole, whyNot } from './sounds.js'
import { icon, say } from './ui.js'
import { html } from './view.js'

/** The one that speaks now: {id, el}. */
let now = null, wants = null
const srcOf = (id) => `/voices/${id}.mp3`
async function listen(id, draw) {
  const before = now
  now = null; wants = null
  before?.el.pause()
  if (before?.id === id) return draw()
  const mine = wants = { id }, s = whole(srcOf(id), { draw })
  draw()
  await s.done
  // another one was pressed meanwhile, or this one again
  if (wants !== mine) return
  wants = null
  if (s.state === 'failed') { draw(); return say(s.why, { bad: true }) }
  const el = new Audio(s.url), me = now = { id, el }, over = () => { if (now === me) now = null; draw() }
  aloud(el)
  el.onended = over; el.onpause = over
  draw()
  el.play().catch((err) => { over(); const why = whyNot(err); if (why) say(why, { bad: true }) })
}
// a quiet part is still seen
const tall = (n) => 11 * (Number(n) / 9) ** 0.7
const bars = (wave) => html`<svg class="vcb" viewBox=${`0 0 ${wave.length * 4} 24`} aria-hidden="true">${[...wave].map((n, i) => html`<rect x=${i * 4} y=${12 - tall(n)} width="2" height=${tall(n) * 2} rx="1"></rect>`)}</svg>`
export const voicePick = ({ list, on, press, off = false, draw, name }) => html`<ul class="vcs" role="radiogroup" aria-label="Voices">${list.map((v) => { const plays = now?.id === v.id, comes = wants?.id === v.id && had(srcOf(v.id))?.state === 'loading'; return html`<li key=${v.id} class=${v.id === on ? 'on' : ''}><button type="button" class="vcp" aria-label=${`${plays || comes ? 'Stop' : 'Listen to'} ${v.name}`} aria-busy=${comes ? 'true' : null} onclick=${() => void listen(v.id, draw)}>${icon(plays ? 'pause' : 'play', 18, 2)}</button>
<label><input class="vh" type="radio" name=${name} ?checked=${v.id === on} ?disabled=${off} onchange=${() => press(v.id)}><span class="vcn"><b>${v.name}</b><span>${v.says}</span></span>${bars(v.wave)}<span class="vcw">${v.id === on ? 'Chosen' : v.slow ? 'Slower to make' : ''}</span></label></li>` })}</ul>`
