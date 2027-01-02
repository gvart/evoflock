// What moves: the liquid mark behind the menu, the drop that now and then falls off it, and the change of a page.
// Nothing here is needed to use the app, and nothing of it runs when the person asked their computer for less motion.
import { isPhone, still } from './ui.js'
import { raw } from './view.js'

export const GOO = raw('<svg aria-hidden="true" width="0" height="0" class="goo"><defs><filter id="goo" x="-5%" y="-60%" width="110%" height="260%"><feGaussianBlur in="SourceGraphic" stdDeviation="6" result="b"></feGaussianBlur><feColorMatrix in="b" values="1 0 0 0 0 0 1 0 0 0 0 0 1 0 0 0 0 0 22 -9"></feColorMatrix></filter></defs></svg>')
export const LAYER = raw('<span class="lq" data-own aria-hidden="true"><span></span><span></span><span></span></span>')

const spring = (i) => `transform ${[0.34, 0.62, 0.95][i]}s cubic-bezier(.3,${[1.25, 1.1, 1.4][i]},.45,1), width ${[0.34, 0.5, 0.6][i]}s ease`
/** The mark behind the entry that is open, or pointed at in the phone's tabs. Call `settle()` after the menu was drawn again. */
export function liquid(nav) {
  const blobs = () => [...nav.querySelectorAll('.lq>span')]
  // the mark lies in the part of the menu that scrolls; the settings stand below that part and show by themselves that they are open
  const home = () => [...nav.querySelectorAll('a[aria-current]:not(.sdst)')].find((a) => a.offsetWidth) ?? null
  let last = null, moved = 0
  const put = (a, fast) => {
    const w = a.offsetWidth, h = a.offsetHeight, m = isPhone()
    let x = 0, y = 0
    const ground = nav.querySelector('.sdsc') ?? nav
    // an entry may stand in a box of its own, as the heading of the agents does
    for (let e = a; e && e !== ground; e = e.offsetParent) { x += e.offsetLeft; y += e.offsetTop }
    const at = m ? [[Math.max(0, w / 2 - 30), 0, 60, 48], [w / 2 - 16, 26, 32, 32], [w / 2 - 6, -4, 12, 12]] : [[0, 0, w, h], [w * 0.18, 7, w * 0.64, h - 6], [w / 2 - 9, h - 16, 18, 18]]
    blobs().forEach((b, i) => {
      const [dx, dy, bw, bh] = at[i]
      b.style.transition = fast || still() ? 'none' : spring(i)
      b.style.borderRadius = `${i ? 99 : m ? 24 : 14}px`
      b.style.width = `${bw}px`; b.style.height = `${bh}px`
      b.style.transform = `translate(${x + dx}px,${y + dy}px)`
    })
  }
  const settle = (fast) => { const h = home(), first = !nav.classList.contains('on'); last = h; if (h) { put(h, fast || first); nav.classList.add('on') } else nav.classList.remove('on') }
  const over = (e) => {
    const a = e.target.closest?.('a')
    // in the menu at the side the mark stays on what is open: over that long way it would jump after the pointer
    if (!a || a === last || !nav.contains(a) || nav.classList.contains('side')) return
    if (!last) put(a, true)
    nav.classList.add('on'); last = a; put(a)
    if (++moved % 5 === 0) drop(a)
  }
  nav.addEventListener('pointerover', over)
  nav.addEventListener('focusin', (e) => { if (e.target.matches(':focus-visible')) over(e) })
  nav.addEventListener('focusout', (e) => { if (!nav.contains(e.relatedTarget)) settle() })
  nav.addEventListener('pointerleave', () => settle())
  nav.addEventListener('pointerdown', (e) => { if (e.target.closest('a') && !still()) blobs()[0]?.animate([{ scale: '1 1' }, { scale: '1.08 .8' }, { scale: '.96 1.1' }, { scale: '1 1' }], { duration: 420 }) })
  new ResizeObserver(() => settle(true)).observe(nav)
  return { settle, drop: () => last && drop(last) }
}

let droppedAt = 0
/** Water: it hangs, stretches, lets go, then falls straight down onto the first thing under it. */
function drop(from) {
  const L = document.querySelector('.lqd'), now = Date.now()
  if (!L || isPhone() || from.closest('.side') || still() || document.hidden || now - droppedAt < 20_000 || document.querySelector('.dlv')) return
  const f = from.getBoundingClientRect(), x = f.left + f.width * (0.3 + Math.random() * 0.4), y0 = f.bottom - 3
  let hit = null, y1 = innerHeight, l = 0, r = innerWidth
  // anything you can see an upper edge of will do: a button, a card, a bar, a line between rows
  for (const el of document.querySelectorAll('#page .body *')) {
    const svg = el.ownerSVGElement
    if (el.tagName === 'svg' || (svg && el.tagName !== 'rect') || el.closest('.bd,.vh')) continue
    const q = el.getBoundingClientRect(), t = q.top
    if (!q.width || t < y0 + 16 || t >= y1 || x < q.left || x > q.right || q.width < 14) continue
    const c = getComputedStyle(el), line = parseFloat(c.borderTopWidth) > 0 && c.borderTopStyle !== 'none', clear = (v) => v === 'none' || /, 0\)$/.test(v)
    if (svg ? clear(c.fill) || q.width > 1200 : !line && clear(c.backgroundColor)) continue
    const cut = Math.min(parseFloat(c.borderTopLeftRadius) || 0, q.width * 0.35)
    if (x < q.left + cut || x > q.right - cut) continue
    const seen = document.elementFromPoint(x, t + 2)
    if (!svg && !(seen && (el.contains(seen) || seen.contains(el)))) continue
    hit = el; y1 = t; l = q.left; r = q.right
  }
  droppedAt = now
  const [dr, ri, ...sp] = L.children, at = (y, sx, sy) => `translate(${x}px,${y}px) scale(${sx},${sy})`, G = 2400
  const top = y0 + 9, h = Math.max(10, y1 - top - 14), T = Math.sqrt(2 * h / G), F = []
  for (let i = 0; i <= 24; i++) { const u = i / 24, v = u * T * G, wob = Math.sin(u * T * 26) * Math.exp(-u * T * 7) * 0.22, st = Math.min(0.22, v / 9000); F.push({ transform: at(top + h * u * u, 1 - st - wob, 1 + st + wob), opacity: 1 }) }
  const splash = () => {
    const w = Math.min(1, (x - l) / 60, (r - x) / 60), p = Math.min(1, T / 0.5), ring = (s, y, opacity, offset) => ({ transform: `translate(${x}px,${y1}px) scale(${s * w},${y})`, opacity, ...(offset ? { offset } : {}) })
    dr.animate([{ transform: at(y1 - 12, 1.1, 0.85), opacity: 1 }, { transform: at(y1 - 3, 2.4, 0.2), opacity: 0 }], { duration: 90 })
    ri.animate([ring(0.12, 1.5, 1), ring(0.8, 1, 0.9, 0.35), ring(1, 0.3, 0)], { duration: 900, easing: 'cubic-bezier(.1,.7,.3,1)' })
    sp.forEach((s, i) => {
      const vx = [-95, -38, 46, 88][i] * p, vy = [170, 260, 235, 150][i] * p, t = 2 * vy / G, K = []
      for (let j = 0; j <= 10; j++) { const q = t * j / 10; K.push({ transform: `translate(${x + vx * q}px,${y1 - 2 - vy * q + G * q * q / 2}px) scale(${1 - j * 0.04})`, opacity: j < 10 ? 1 : 0 }) }
      s.animate(K, { duration: t * 1000 })
    })
  }
  dr.animate([{ transform: at(y0 - 8, 0.5, 0.5), opacity: 1 }, { transform: at(y0 - 3, 0.95, 0.9), opacity: 1, offset: 0.45, easing: 'ease-in-out' }, { transform: at(y0, 0.86, 1.4), opacity: 1, offset: 0.85, easing: 'ease-in' }, { transform: at(top, 1, 1), opacity: 1 }], { duration: 900, easing: 'ease-out' })
    .onfinish = () => { dr.animate(F, { duration: T * 1000 }).onfinish = () => { if (hit?.isConnected) splash() } }
}

const EASE = 'cubic-bezier(.22,.9,.24,1)', MS = 440
/** The page `to` pushes the page `from` away: from the right when it is further on in the menu. Resolves when it is there. */
export async function slide(from, to, dir) {
  if (!from || still() || document.hidden) return
  const W = to.offsetWidth, edge = document.querySelector('[data-edge]')
  const gone = from.animate([{ transform: 'none', opacity: 1 }, { transform: `translateX(${-W * 0.28 * dir}px)`, opacity: 0.35 }], { duration: MS, easing: EASE, fill: 'forwards' })
  if (edge) {
    edge.style.left = dir > 0 ? '-119px' : `${W - 1}px`
    edge.style.transformOrigin = dir > 0 ? '100% 50%' : '0 50%'
    for (const p of edge.querySelectorAll('path')) p.setAttribute('transform', dir > 0 ? '' : 'translate(120 0) scale(-1 1)')
    edge.animate([{ transform: `translateX(${W * dir}px)`, opacity: 1 }, { transform: 'none', opacity: 1 }], { duration: MS, easing: EASE })
    edge.firstElementChild.animate([[0.1, 0], [1, 0.22], [0.75, 0.5], [0, 1]].map(([s, offset]) => ({ transform: `scaleX(${s})`, offset })), { duration: MS, easing: 'linear' })
  }
  const come = to.animate([{ transform: `translateX(${W * dir}px)` }, { transform: 'none' }], { duration: MS, easing: EASE })
  await Promise.race([come.finished.catch(() => {}), new Promise((r) => { setTimeout(r, MS + 300) })])
  gone.cancel()
}
// Pages that share a frame mark with data-still what stays when one follows the other: a list, a title, tabs.
const STILL = '[data-still]', holds = (n) => n.nodeType === 1 && n.querySelector(STILL)
const strip = (el) => { for (const n of [...el.childNodes]) { if (n.nodeType === 1 && n.matches(STILL)) continue; if (holds(n)) strip(n); else n.remove() } }
const moving = (el) => [...el.children].flatMap((n) => (n.matches(STILL) ? [] : holds(n) ? moving(n) : [n]))
/** Hands what stays from the page `from` to the page `to`, before that one is drawn. False when there is nothing. */
export function keepStill(from, to) {
  if (!holds(from)) return false
  strip(from)
  to.append(...from.childNodes)
  return true
}
/** What changed around the parts that stay comes up a little. */
export const swap = (page) => { if (!still() && !document.hidden) for (const el of moving(page)) el.animate([{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }], { duration: 200, easing: 'cubic-bezier(.2,.8,.2,1)' }) }
/** The first page of all comes up piece by piece. */
export const arrive = (body) => { if (!still()) [...body.children].slice(0, 6).forEach((el, i) => el.animate([{ opacity: 0.2, transform: 'translateY(16px)' }, { opacity: 1, transform: 'none' }], { duration: 460, delay: i * 70, easing: 'cubic-bezier(.2,.8,.2,1)', fill: 'backwards' })) }
