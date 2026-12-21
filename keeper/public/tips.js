// Plain-language tips. Hover or keyboard focus shows one on desktop; a tap or click pins it, a second
// tap, a tap elsewhere or Escape closes it. Only one is open at a time. State lives in aria-expanded.
export function tips(root) {
  const buttons = [...root.querySelectorAll('button.tip[aria-controls]')]
  const box = (b) => document.getElementById(b.getAttribute('aria-controls'))
  let open = null, pinned = false, touch = false
  function hide(b) {
    b.setAttribute('aria-expanded', 'false'); box(b).hidden = true
    if (open === b) { open = null; pinned = false }
  }
  function show(b, pin) {
    if (open && open !== b) hide(open)
    open = b; pinned = pin
    b.setAttribute('aria-expanded', 'true'); box(b).hidden = false
  }
  for (const b of buttons) {
    b.type = 'button'
    b.setAttribute('aria-describedby', b.getAttribute('aria-controls'))
    hide(b)
    b.addEventListener('pointerdown', (e) => { touch = e.pointerType !== 'mouse' })
    b.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse' && !pinned) show(b, false) })
    b.addEventListener('focus', () => { if (!touch && open !== b) show(b, false) })
    b.addEventListener('blur', () => { if (open === b && !pinned) hide(b) })
    b.addEventListener('click', () => { if (open === b && pinned) hide(b); else show(b, true) })
  }
  // A hover tip closes when the mouse really moves away, not when the page shifts under a still pointer:
  // opening a tip near the bottom can scroll the page, and a leave event from that would close it again, forever.
  let at = null
  document.addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse') return
    const moved = !at || Math.hypot(e.clientX - at[0], e.clientY - at[1]) > 2
    at = [e.clientX, e.clientY]
    if (moved && open && !pinned && !open.contains(e.target)) hide(open)
  })
  // closing on click, not pointerdown: a box collapsing mid-tap would move the tap onto another element
  document.addEventListener('click', (e) => {
    if (open && !open.contains(e.target) && !box(open).contains(e.target)) hide(open)
  })
  document.addEventListener('keydown', (e) => { touch = false; if (e.key === 'Escape' && open) hide(open) })
}
