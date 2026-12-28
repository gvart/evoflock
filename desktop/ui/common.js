/* Shared by the app's own pages. Plain scripts: whatever comes from the observatory is only ever set as text. */
const $ = (id) => document.getElementById(id)
// on a Mac the window has no title bar: the top edge is where it is dragged, and what scrolls goes under it
if (window.desk?.mac && document.querySelector('main')) {
  document.documentElement.classList.add('mac')
  const grab = document.createElement('div')
  grab.className = 'grab'
  document.body.prepend(grab)
  document.addEventListener('scroll', () => grab.classList.toggle('over', (document.scrollingElement.scrollTop || document.body.scrollTop) > 8), { capture: true, passive: true })
}
function el(tag, cls, text) {
  const e = document.createElement(tag)
  if (cls) e.className = cls
  if (text !== undefined) e.textContent = text
  return e
}
/** Asks the app for something; throws with its plain words when it refuses. */
async function call(name, arg) {
  const r = await window.desk.call(name, arg)
  if (!r.ok) throw new Error(r.error)
  return r.value
}
const TINTS = ['pleasant-lively', 'pleasant-calm', 'unpleasant-calm', 'unpleasant-lively']
function face(c) {
  const f = el('span', `crt ${c.awake ? 'awake' : 'asleep'}${c.paused || !c.reachable ? ' off' : ''}`)
  f.style.setProperty('--tint', `var(--mood-${TINTS.includes(c.tint) ? c.tint : 'unknown'})`)
  f.setAttribute('aria-hidden', 'true')
  f.append(el('i'), el('i'))
  return f
}
/** Draws now and at every change. */
async function follow(draw) { window.desk.onState(draw); draw(await call('state')) }
/** Puts new rows in a list without losing the focus: it goes to the row with the same key. */
function fill(list, rows) {
  const key = list.contains(document.activeElement) ? document.activeElement.dataset.key : undefined
  list.replaceChildren(...rows)
  if (key !== undefined) [...list.querySelectorAll('[data-key]')].find((x) => x.dataset.key === key)?.focus()
}
/** "Alt+Space" as the keys of this computer are called. */
function keyWords(key, platform) {
  if (!key) return ''
  const mac = { Control: '⌃', Alt: '⌥', Shift: '⇧', Command: '⌘', Super: '⌘' }
  const pc = { Control: 'Ctrl', Super: platform === 'win32' ? 'Win' : 'Super', Command: 'Super' }
  return platform === 'darwin' ? key.split('+').map((k) => mac[k] ?? k).join(' ') : key.split('+').map((k) => pc[k] ?? k).join(' + ')
}
