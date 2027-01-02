// The keyboard of a phone. It lies over the page: the browser makes only what is seen smaller, not the page, so the box at the foot and
// what was said last would be under it. While it is open the page is as high as what is seen (`.kb` in shell.css, --seen, --from).
const TEXT = 'textarea, [contenteditable]:not([contenteditable=false]), input:not([type=checkbox], [type=radio], [type=range], [type=file], [type=color], [type=button], [type=submit])'
/** Less than this is the browser's own bar coming and going. */
const LEAST = 120
/** Written with the fingers: its keyboard has no Shift and Enter, and Enter begins a new line as in every other app there. */
export const byFinger = () => matchMedia('(hover: none) and (pointer: coarse)').matches

export function initKeyboard() {
  const v = window.visualViewport, el = document.documentElement
  if (!v) return
  let tall = { w: innerWidth, h: innerHeight }
  const writes = () => !!document.activeElement?.matches(TEXT)
  const look = () => {
    if (innerWidth !== tall.w) tall = { w: innerWidth, h: 0 }
    const is = el.classList.contains('kb')
    // once open it is open until the window has its height again: a page that moves as soon as the focus goes is no longer under the
    // finger that pressed a button
    const open = (is || writes()) && byFinger() && Math.abs(v.scale - 1) < 0.02 && Math.max(innerHeight, tall.h) - v.height > LEAST
    // for browsers that make the page itself smaller: as high as it is without a keyboard
    if (!open && !writes()) tall.h = innerHeight
    if (open) { el.style.setProperty('--seen', `${Math.round(v.height)}px`); el.style.setProperty('--from', `${Math.round(v.offsetTop)}px`) }
    if (open === is) return
    el.classList.toggle('kb', open)
    // what is being written in stays in sight
    if (open) requestAnimationFrame(() => document.activeElement?.scrollIntoView({ block: 'nearest' }))
  }
  v.addEventListener('resize', look); v.addEventListener('scroll', look)
  document.addEventListener('focusin', look)
  // a button beside what is being written in, such as Send, leaves the focus where it is: the keyboard would go down and up again
  document.addEventListener('mousedown', (e) => {
    const b = el.classList.contains('kb') && writes() && e.target.closest?.('button')
    if (b && b.form && b.form === document.activeElement.form) e.preventDefault()
  })
}
