// What the toys of the guide share: who plays in them, the pictures, and dragging with a finger or a mouse.
import { creature } from '../lib/creature.js'
import { icon } from '../lib/ui.js'
import { html } from '../lib/view.js'

export const PINK = '#FF9ECF', SAND = '#E3B878', GREEN = '#9BD69B'
export const PIC = {
  letter: 'M3 5h14v10H3zM3 5.500l7 5.500 7-5.500', map: 'M4 5l4-1.500 4 1.500 4-1.500v11L12 16l-4-1.500L4 16zM8 3.500v11M12 5v11', brush: 'M13.500 3.500l3 3-7 7-3-3zM6 11c-2 0-2.500 2-2.500 5 3 .5 5.500 0 5.500-2.500',
  talk: 'M4 5h12v8H9l-3.500 3v-3H4z', moon: 'M15.500 12.500A6.500 6.500 0 1 1 9 4a5 5 0 0 0 6.500 8.500z', bolt: 'M11 2.500L4.500 11H10l-1 6.500L15.500 9H10z', book: 'M10 5c-2-1.500-4.500-1.500-7-1v11c2.500-.5 5-.5 7 1 2-1.500 4.500-1.500 7-1V4c-2.500-.5-5-.5-7 1zM10 5v11', heart: 'M10 16C5 12.500 3 10 3 7.500a3.500 3.500 0 0 1 7-1 3.500 3.500 0 0 1 7 1c0 2.500-2 5-7 8.500z',
}
/** Three that work together in the first chapters, and what each is good at. */
export const CREW = [
  { name: 'Robin', colour: PINK, sign: 'explorer', good: 'finding things' },
  { name: 'Moss', colour: SAND, sign: 'friend', good: 'words' },
  { name: 'Pip', colour: GREEN, sign: 'maker', good: 'pictures' },
]
/** One of the guide's own creatures: nobody who lives here. */
export const who = (colour, w, body = {}, { face = 'awake', lit = false } = {}) => creature({ id: 0 }, w, { colour, face, awake: lit, body })
export const hill = (high = 26) => html`<svg aria-hidden="true" class="ghl" viewBox="0 0 640 120" preserveAspectRatio="none" style=${`height:${high}%`}><path d="M0 50C160 -10 300 20 430 44S590 40 640 26V120H0z"></path></svg>`
export const bird = (w, belief = false) => html`<svg viewBox="0 0 40 34" width=${w} aria-hidden="true" class=${belief ? 'gbd bel' : 'gbd'}><path class="a" d="M6 20c0-8 6-13 14-13 6 0 9 4 9 8l7 2-7 3c-1 7-7 10-13 10H4l5-5c-2-1-3-3-3-5z"></path><path class="b" d="M11 20c4 1 8 0 11-4"></path><circle cx="23" cy="13" r="2"></circle></svg>`
/** The row of big buttons at the bottom of a toy. With `drag` each can be pulled too. */
export const things = (list, { drag = false, label } = {}) => html`<div class="gac" role="group" aria-label=${label}>${list.map((x) => html`<button type="button" key=${x.id} data-drag=${drag ? x.id : null} aria-pressed=${x.on === undefined ? null : String(x.on)} ?disabled=${x.off} onclick=${pressed(x.go)}>${icon(x.pic, 26, 1.8)}<b>${x.name}</b></button>`)}</div>`

const pulled = new WeakMap()
/** For what can be pulled and pressed: letting go of it after a pull is not a press. */
export const pressed = (fn) => (e, el) => { if (performance.now() - (pulled.get(el) ?? -1e9) > 400) fn(e, el) }
/** onpointerdown of a toy: whatever has data-drag follows the pointer. `drop(what, where)` gets the data-drop it was let go
 *  over, or for a bead on a string (data-rope) the side it was pulled to, 0 or 1. */
export const pull = (drop) => (e, toy) => {
  const el = e.target.closest?.('[data-drag]')
  if (!el || el.disabled || (e.button ?? 0) !== 0) return
  const x = e.clientX, y = e.clientY, rope = 'rope' in el.dataset
  let moved = false
  const move = (q) => {
    if (q.pointerId !== e.pointerId || (!moved && Math.hypot(q.clientX - x, q.clientY - y) < 6)) return
    moved = true; el.classList.add('drg')
    el.style.translate = `${q.clientX - x}px ${rope ? 0 : q.clientY - y}px`
  }
  const end = (q) => {
    if (q.pointerId !== e.pointerId) return
    removeEventListener('pointermove', move); removeEventListener('pointerup', end); removeEventListener('pointercancel', end)
    el.classList.remove('drg'); el.style.translate = ''
    if (!moved) return
    pulled.set(el, performance.now())
    if (q.type === 'pointercancel') return
    if (rope) { const b = toy.getBoundingClientRect(); return drop(el.dataset.drag, q.clientX > b.left + b.width / 2 ? 1 : 0) }
    const at = [...toy.querySelectorAll('[data-drop]')].find((z) => { const r = z.getBoundingClientRect(); return q.clientX > r.left - 24 && q.clientX < r.right + 24 && q.clientY > r.top - 40 && q.clientY < r.bottom + 40 })
    if (at) drop(el.dataset.drag, at.dataset.drop)
  }
  addEventListener('pointermove', move); addEventListener('pointerup', end); addEventListener('pointercancel', end)
}
