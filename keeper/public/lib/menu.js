// Our own menu on a right click, on Shift F10, and on a long press on a phone.
//
// A page says what can be done with a kind of thing:
//   menuFor('belief', (el) => ({ title: 'This belief', items: [{ icon: 'talk', text: 'Ask about it', key: 'a', do: () => ... }, '-', { text: 'Forget it', bad: true, do: ... }] }))
// and mark the element with data-cx="belief" (and data-id or what you need). Without a mark, the page's own menu opens.
import { draw, html } from './view.js'
import { icon, isPhone, say, top } from './ui.js'

const kinds = new Map()
export const menuFor = (kind, fn) => { kinds.set(kind, fn) }
let open = null

const copy = (t) => navigator.clipboard?.writeText(t).then(() => say('Copied.'), () => say('It could not be copied.', { bad: true }))
function forField(f) {
  const typed = f.value.slice(f.selectionStart ?? 0, f.selectionEnd ?? 0), run = (c) => () => { f.focus(); document.execCommand(c) }
  return { title: '', items: [typed && { icon: 'copy', text: 'Copy', key: 'c', do: run('copy') }, typed && { text: 'Cut', icon: 'M6 5l8 10M14 5L6 15', key: 'x', do: run('cut') }, navigator.clipboard?.readText && { icon: 'file', text: 'Paste', key: 'v', do: () => { f.focus(); navigator.clipboard.readText().then((t) => document.execCommand('insertText', false, t), () => {}) } }, { icon: 'check', text: 'Select all', key: 'a', do: () => { f.focus(); f.select() } }].filter(Boolean) }
}
function what(t) {
  const f = t.closest('input:not([type=checkbox]):not([type=range]):not([type=radio]),textarea')
  if (f) return forField(f)
  // in the app only a press on what is selected is about it
  const sel = getSelection(), words = sel && (!window.wrenApp || sel.containsNode(t, true)) ? String(sel).trim() : ''
  if (words.length > 1) return { title: words.length > 28 ? `${words.slice(0, 28)}…` : words, items: [{ icon: 'copy', text: 'Copy', key: 'c', do: () => copy(words) }, ...(kinds.get('words')?.(t, words)?.items ?? [])] }
  for (let e = t.closest('[data-cx]'); e; e = e.parentElement?.closest('[data-cx]')) { const m = kinds.get(e.dataset.cx)?.(e); if (m?.items?.length) return m }
  const a = t.closest('a[href]')
  if (a) return { title: a.textContent.trim().slice(0, 30), items: [{ icon: 'next', text: 'Open', key: 'o', do: () => a.click() }, ...(window.wrenApp && a.origin === location.origin ? [] : [{ icon: 'copy', text: 'Copy the address', key: 'c', do: () => copy(a.href) }])] }
  return kinds.get('page')?.(t) ?? null
}
export function closeCx(back) { if (!open) return; const m = open; open = null; m.box.remove(); m.veil?.remove(); if (back && document.contains(m.from)) m.from.focus?.({ preventScroll: true }) }
/** `above`: where a menu that belongs to a button ends when there is no room under it, so that it doesn't cover the button. */
export function openCx(t, x, y, above) {
  closeCx()
  const m = what(t)
  if (!m) return
  const box = document.createElement('div'), from = document.activeElement
  box.className = 'cxm'; box.setAttribute('role', 'menu'); box.setAttribute('aria-label', m.title || 'What you can do here')
  draw(box, html`${m.title ? html`<div class="cxh" aria-hidden="true">${m.title}</div>` : ''}${m.items.map((i) => (i === '-' ? html`<div class="cxl" role="separator"></div>` : html`<button type="button" class=${`cxi${i.bad ? ' bad' : ''}`} role="menuitem" tabindex="-1" data-k=${i.key ?? ''} onpointerenter=${(_e, b) => b.focus({ preventScroll: true })} onclick=${() => { closeCx(true); i.do() }}>${icon(i.icon ?? 'next', 19)}<span>${i.text}</span>${i.key ? html`<kbd aria-hidden="true">${i.key.toUpperCase()}</kbd>` : ''}</button>`))}`)
  let veil = null
  if (isPhone()) { veil = document.createElement('div'); veil.className = 'csk'; veil.onclick = () => closeCx(true); top().append(veil) }
  top().append(box)
  if (!veil) {
    const right = x + box.offsetWidth > innerWidth - 10, low = y + box.offsetHeight > innerHeight - 10
    box.style.left = `${Math.max(10, right ? x - box.offsetWidth : x)}px`
    box.style.top = `${Math.max(10, low ? (above > box.offsetHeight + 10 ? above : innerHeight - 10) - box.offsetHeight : y)}px`
    box.style.setProperty('--o', `${right ? '100%' : '0'} ${low ? '100%' : '0'}`)
  }
  open = { box, veil, from, at: Date.now() }
  box.querySelector('.cxi')?.focus({ preventScroll: true })
}
function keys(e) {
  if (!open) {
    if ((e.shiftKey && e.key === 'F10') || e.key === 'ContextMenu') { const t = document.activeElement; if (t && t !== document.body) { e.preventDefault(); const r = t.getBoundingClientRect(); openCx(t, r.left + Math.min(r.width / 2, 60), r.top + r.height / 2) } }
    return
  }
  const all = [...open.box.querySelectorAll('.cxi')], i = all.indexOf(document.activeElement), k = e.key
  if (k === 'Enter' || k === ' ') return
  if (k === 'ArrowDown') all[(i + 1) % all.length].focus(); else if (k === 'ArrowUp') all[(i - 1 + all.length) % all.length].focus(); else if (k === 'Home') all[0].focus(); else if (k === 'End') all.at(-1).focus()
  else if (k === 'Escape' || k === 'Tab') closeCx(true)
  else if (k.length === 1) all.find((b) => b.dataset.k === k.toLowerCase())?.click()
  else return
  e.preventDefault(); e.stopPropagation()
}
export function initMenu() {
  document.addEventListener('contextmenu', (e) => {
    // with Shift the browser's own menu opens, for whoever needs it
    if (e.shiftKey && e.button === 2 && !window.wrenApp) return
    if (e.target.closest('.cxm') || (open && Date.now() - open.at < 500)) { e.preventDefault(); return }
    e.preventDefault()
    const key = e.button !== 2 && !(e.clientX || e.clientY), r = e.target.getBoundingClientRect()
    openCx(e.target, key ? r.left + r.width / 2 : e.clientX, key ? r.top + r.height / 2 : e.clientY)
  }, true)
  document.addEventListener('keydown', keys, true)
  // the way back leads to another page: the menu belongs to what was on this one
  addEventListener('hashchange', () => closeCx())
  document.addEventListener('pointerdown', (e) => { if (open && !open.box.contains(e.target) && !open.veil?.contains(e.target)) closeCx() }, true)
  // a long press, for phones that don't tell the page of one
  let timer = 0, at = null, ate = false
  document.addEventListener('pointerdown', (e) => {
    ate = false; clearTimeout(timer)
    if (e.pointerType !== 'touch' || !e.target.closest?.('[data-cx]') || e.target.closest('.cxm,.csk,input,textarea,[role=slider]')) return
    at = [e.clientX, e.clientY]; const t = e.target
    timer = setTimeout(() => { if (!open) { ate = true; openCx(t, ...at) } }, 520)
  }, true)
  const stop = (e) => { if (e.type !== 'pointermove' || !at || Math.hypot(e.clientX - at[0], e.clientY - at[1]) > 9) clearTimeout(timer) }
  for (const n of ['pointermove', 'pointerup', 'pointercancel']) document.addEventListener(n, stop, true)
  document.addEventListener('click', (e) => { if (ate) { ate = false; if (!e.target.closest('.cxm')) { e.preventDefault(); e.stopPropagation() } } }, true)
}
