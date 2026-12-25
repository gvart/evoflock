// The card of one agent on the page of all: how it is, what it needs with the buttons that settle it, and what can be done.
import { of } from '../lib/api.js'
import { creature } from '../lib/creature.js'
import { byId, house, nameOf, reachWords, stateOf } from '../lib/house.js'
import { hereNow } from '../lib/parts.js'
import { icon, isPhone } from '../lib/ui.js'
import { html } from '../lib/view.js'
import { foundFor } from './agents-find.js'
import { answerButtons, rowsOf } from './home-needs.js'
import { quiet } from './team-parts.js'

const LINE = { well: 'Gets on with', angry: 'Is angry with', silent: 'Doesn’t talk with' }
/** The ties as the crowd needs them: ids as text, and who of the two owes an answer. */
export const tiesOf = (cx) => (cx.data?.ties?.ties ?? []).map((t) => ({ a: String(t.a), b: String(t.b), line: t.line, talking: t.talking, silentA: t.ofA?.silentSince != null, silentB: t.ofB?.silentSince != null }))
const rowOf = (id) => rowsOf(house.needs).find((r) => String(r.id) === String(id) && r.spent) ?? null
export const moodOf = (cx, id) => cx.data?.ties?.creatures?.find((c) => String(c.id) === String(id))?.mood ?? null

/** Opens the card of one: beside `spot` in the crowd, else in its own column. `from` gets the focus back. */
export function open(cx, id, spot, from) {
  const phone = isPhone(), w = 340
  const place = phone || !spot ? '' : `left:${Math.round(Math.max(16, Math.min(spot.w - w - 16, spot.x + spot.r + w + 30 > spot.w ? spot.x - spot.r - w - 14 : spot.x + spot.r + 14)))}px;top:${Math.round(Math.max(16, Math.min(spot.h - 400, spot.y - 160)))}px`
  cx.state.from = from ?? null
  cx.set({ card: String(id), place, said: '', now: null })
  void quiet(of(id).get('/now', cx.signal)).then((now) => { if (cx.state.card === String(id)) cx.set({ now }) }, () => {})
  if (from) cx.el.querySelector('.ewc')?.focus({ preventScroll: true })
}
export function shut(cx) {
  if (!cx.state.card) return
  const from = cx.state.from, had = cx.el.querySelector('.ewc')?.contains(document.activeElement)
  cx.set({ card: null, from: null })
  if (had) (from?.isConnected ? from : cx.el.querySelector('#ewq'))?.focus({ preventScroll: true })
}

export function card(cx) {
  const c = byId(cx.state.card)
  if (!c) return ''
  const s = stateOf(c, cx.state.now), name = nameOf(c), row = rowOf(c.id), mood = moodOf(cx, c.id), tie = tiesOf(cx).find((t) => t.line && (t.a === String(c.id) || t.b === String(c.id))), other = tie && byId(tie.a === String(c.id) ? tie.b : tie.a)
  const now = cx.state.now, goal = now?.goals?.find((g) => g.status === 'active'), here = hereNow(c, s)
  return html`<section class="ewc" key=${`card${c.id}`} tabindex="-1" aria-label=${name} style=${cx.state.place || null}>
<button type="button" class="ewx" aria-label="Close" onclick=${() => shut(cx)}>${icon('close', 18)}</button>
<div class="ewf_">${creature(c, 84, { awake: s.is === 'awake' })}</div><h2>${name}</h2><p class="ews">${here[0].toUpperCase()}${here.slice(1)}. ${mood ? `Feels ${mood.word}${mood.cause ? `: ${mood.cause}` : ''}. ` : ''}${other ? `${LINE[tie.line]} ${nameOf(other)}.` : ''}</p>
${reachWords(c) ? html`<p class="ews">${reachWords(c)}</p>` : ''}${foundFor(cx, c.id)?.why.length ? html`<div class="ewz"><h3>Why it is found</h3>${foundFor(cx, c.id).why.map((w) => html`<p>${w.text}</p>`)}</div>` : ''}
<p class="ewd" role="status">${cx.state.said}</p>
${row ? row.items.map((it, i) => html`<div class="ewn" key=${it.key}><p class=${it.tone}>${it.text}</p>${it.why ? html`<p class="sm">Why: ${it.why}</p>` : ''}<div class="ewb">${answerButtons(cx, it, { pri: !i, done: (words) => cx.set({ said: words }) })}</div></div>`) : goal ? html`<p class="eww">Works on: ${goal.text}</p>` : ''}
<div class="ewg"><a class=${`btn${row ? '' : ' pri'}`} href=${cx.href('jobs', { sub: ['new', c.id] })}>Give ${name} a job</a><a class="btn" href=${cx.href('home', { c: c.id })}>Open</a><button type="button" class="btn" onclick=${() => cx.talkTo({ creature: c.id })}>Write</button></div></section>`
}

/** In the crowd a card with much on it moves up as far as it has to. */
export function mendPlace(cx) {
  const box = cx.el.querySelector('.ewc[style*="top"]'), low = box && box.parentElement.clientHeight - box.offsetHeight - 24
  if (box && box.offsetTop > low) box.style.top = `${Math.max(16, low)}px`
}
