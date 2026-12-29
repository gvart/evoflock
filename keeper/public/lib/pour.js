// The way into the Lab and out of it: its water pours out of the flask in a circle over the page, and runs back into it. Only the
// page is covered, the menu stays. Whoever asked their computer for less motion just sees the page.
import { isPhone, still } from './ui.js'

const OUT = 460, BACK = 420, no = () => still() || document.hidden
/** Where the flask stands in its column, and how far it is from there to the farthest corner. */
function spot(flask) {
  const box = flask.parentElement.getBoundingClientRect(), b = (flask.firstElementChild ?? flask).getBoundingClientRect(), x = (b.width ? b.left + b.width / 2 : box.right - 32) - box.left, y = (b.height ? b.top + b.height / 2 : box.top + 36) - box.top
  return { x, y, far: Math.hypot(Math.max(x, box.width - x), Math.max(y, box.height - y)) + 8 }
}
const circle = (r, s) => `circle(${r}px at ${s.x}px ${s.y}px)`
function water(flask) {
  const el = document.createElement('div')
  el.className = 'pour'; el.setAttribute('aria-hidden', 'true')
  // set one by one: the page allows no styles inside html
  for (let i = 0; i < (isPhone() ? 9 : 16); i++) { const b = document.createElement('i'), s = `${8 + ((i * 7) % 5) * 7}px`; Object.assign(b.style, { left: `${(i * 37 + 9) % 97}%`, width: s, height: s, animationDelay: `${(i % 6) * 50}ms` }); el.append(b) }
  flask.parentElement.append(el)
  return el
}
const ended = (a, ms) => Promise.race([a.finished.catch(() => {}), new Promise((r) => { setTimeout(r, ms + 250) })])
export const pour = {
  /** Covers the page. Resolves with the water when nothing of the page is seen any more; null without motion. */
  async out(flask) {
    if (no() || flask.hidden) return null
    const el = water(flask), s = spot(flask)
    await ended(el.animate([{ clipPath: circle(20, s) }, { clipPath: circle(s.far, s) }], { duration: OUT, easing: 'cubic-bezier(.45,.05,.3,1)', fill: 'both' }), OUT)
    return el
  },
  /** The page of the Lab rises in it. */
  async lift(el, page) {
    for (const [i, x] of [...page.children].slice(0, 5).entries()) x.animate([{ opacity: 0, transform: 'translateY(18px)' }, { opacity: 1, transform: 'none' }], { duration: 340, delay: i * 50, easing: 'cubic-bezier(.2,.8,.2,1)', fill: 'backwards' })
    await ended(el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 180, easing: 'ease-out', fill: 'both' }), 180)
    el.remove()
  },
  /** Out of the Lab: the page is there already, under the water. */
  over: (flask) => (no() || flask.hidden ? null : water(flask)),
  async back(el, flask) {
    const s = spot(flask)
    await ended(el.animate([{ clipPath: circle(s.far, s) }, { clipPath: circle(20, s) }], { duration: BACK, easing: 'cubic-bezier(.55,0,.25,1)', fill: 'both' }), BACK)
    el.remove()
  },
}
