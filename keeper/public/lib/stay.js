// A list of words that is drawn again while somebody reads it: what they read stays where it is, and whoever is at the end
// goes along with what comes. Used by Talk and the small chat.
//
//   const stay = stays()                     one for each list
//   stay.scrolled(view)                      at every scroll of it; true when "at the end" changed
//   stay.drawn(view, items, { room, last })  after every drawing
import { still } from './ui.js'

const NEAR = 40, GLIDE = 700
export function stays() {
  let was = null, before = 0, glided = 0, eyes = null, seenIn = [], again = null
  // letters that load late, a window made smaller, a field that grows: nothing is drawn then, but all moves
  const watched = (view, list) => {
    if (seenIn[0] === view && seenIn[1] === list) return
    eyes?.disconnect(); seenIn = [view, list]
    eyes = new ResizeObserver(() => { if (view.isConnected) again?.(); else eyes.disconnect() })
    eyes.observe(view); if (list && list !== view) eyes.observe(list)
  }
  const low = (v) => v.scrollHeight - v.clientHeight
  const self = {
    /** At the end: what comes is followed. */ end: true,
    scrolled(view) {
      const up = view.scrollTop < before - 1, had = self.end
      before = view.scrollTop
      if (low(view) - before < 4 || (!up && low(view) - before < NEAR)) self.end = true
      else if (up) self.end = false
      return had !== self.end
    },
    /** Goes there without a jump; far away at once, since anything drawn on a long way there would end it. */
    glide(view, top) {
      if (Math.abs(view.scrollTop - top) < 1) return
      if (still() || Math.abs(view.scrollTop - top) > 3 * view.clientHeight) { view.scrollTop = top; return }
      glided = Date.now(); view.scrollTo({ top, behavior: 'smooth' })
    },
    /** `room`: another one begins at its end. `last`: the newest, so that a new one glides in. `from`: how much of the top is
     *  covered. `hold`: this one stays where it is, if it can be seen. Gives how far everything was moved to keep it in place. */
    drawn(view, items, { room, last, from = 0, hold = null }) {
      const off = view.scrollTop - view.getBoundingClientRect().top, now = new Map()
      for (const e of items) if (e.dataset.id && e.isConnected) { const r = e.getBoundingClientRect(); now.set(e.dataset.id, { y: r.top + off, end: r.bottom + off }) }
      const old = was, fresh = !old || old.room !== room || old.last === undefined, glides = !fresh && (last !== old.last || Date.now() - glided < GLIDE)
      let moved = 0
      // it was moved up, and this drawing came before the word of it
      if (!fresh && view.scrollTop < before - 1 && low(view) - view.scrollTop > 1) self.end = false
      if (fresh) self.end = true
      if (!fresh && (!self.end || glides)) {
        const top = view.scrollTop + from, seen = (id) => { const o = old.at.get(id); return o && now.has(id) && o.end > top && o.y < view.scrollTop + view.clientHeight }
        const id = hold !== null && seen(String(hold)) ? String(hold) : [...old.at.keys()].find(seen)
        moved = id === undefined ? 0 : now.get(id).y - old.at.get(id).y
        if (Math.abs(moved) > 0.5) view.scrollTop += moved
      }
      if (self.end && low(view) - view.scrollTop > 1) { if (glides) self.glide(view, low(view)); else view.scrollTop = low(view) }
      was = { room, last, at: now }; before = view.scrollTop
      again = () => self.drawn(view, items, { room, last, from, hold })
      watched(view, items[0]?.parentElement)
      return moved
    },
  }
  return self
}
