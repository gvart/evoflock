// The controls that every page shares: lists to choose from, hints, questions, short messages, and where the focus goes.
// Nothing of them is drawn by the browser. They are put into #top, over the page, so that a page drawn again leaves them alone.
import { draw, html } from './view.js'

export const top = () => document.getElementById('top')
export const isPhone = () => document.documentElement.classList.contains('m')
export const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches
const FOCUS = 'a[href],button:not(:disabled),input:not(:disabled),textarea:not(:disabled),[tabindex="0"]'
const seen = (e) => e.offsetParent && getComputedStyle(e).visibility !== 'hidden'
export const canFocus = (box) => [...box.querySelectorAll(FOCUS)].filter(seen)

export const ICONS = {
  check: 'M4 10.5l4 4 8-9', warn: 'M10 3l8 14H2zM10 8v4M10 14.4v.2', next: 'M8 5l5 5-5 5', back: 'M12 5l-5 5 5 5', plus: 'M10 4v12M4 10h12', up: 'M10 15V5M5.5 9.5L10 5l4.500 4.500', close: 'M5 5l10 10M15 5L5 15',
  page: 'M3 4h14v12H3zM3 7.500h14M5.500 5.750h.1M7.750 5.750h.1', again: 'M16 10a6 6 0 1 1-2-4.500M16 3.500v3h-3', whole: 'M4 8V4h4M16 8V4h-4M4 12v4h4M16 12v4h-4',
  open: 'M4 4h7M4 4v12h12V9M11 9l5-5M12 4h4v4', pen: 'M4 16l1-4 8-8 3 3-8 8z', copy: 'M7 7h9v9H7zM4 13V4h9', trash: 'M4 6h12M8 6V4h4v2M6 6l1 10h6l1-10', talk: 'M3 4h14v9H8l-4 3v-3H3z', moon: 'M15 12A6.500 6.500 0 1 1 8.500 4a5 5 0 0 0 6.500 8z',
  versions: 'M3 10h14M6 10a1.500 1.500 0 1 0 .1 0M13 10a2.500 2.500 0 1 0 .1 0', mix: 'M5 3c0 7 10 7 10 14M15 3c0 7-10 7-10 14M6 6h8M6 14h8', lock: 'M5 9h10v8H5zM7 9V6a3 3 0 0 1 6 0v3', star: 'M10 3l2.200 4.500 5 .7-3.600 3.500.9 5-4.500-2.400L5.500 16.700l.9-5L2.800 8.200l5-.7z',
  undo: 'M8 5L3 10l5 5M3 10h9a4 4 0 0 1 4 4', compare: 'M7 4L3 8l4 4M3 8h9M13 8l4 4-4 4M17 12H8', bell: 'M10 3a4.500 4.500 0 0 0-4.500 4.500V11L4 14h12l-1.500-3V7.500A4.500 4.500 0 0 0 10 3zM8.500 16.500h3', smile: 'M10 3a7 7 0 1 0 .1 0M7.500 8v.5M12.500 8v.5M7 12c1.500 2 4.500 2 6 0',
  pin: 'M8 3h5l-1 5 3 3H5l3-3zM10 11v6', eye: 'M2 10c4-6 12-6 16 0-4 6-12 6-16 0zM10 8a2 2 0 1 0 .1 0', save: 'M10 3v9M6 9l4 4 4-4M4 16h12', ask: 'M7.500 7.500a2.500 2.500 0 1 1 3.500 2.300c-.7.3-1 .8-1 1.700M10 14.500v.1', pause: 'M7 5v10M13 5v10', play: 'M7 4l9 6-9 6z',
  day: 'M10 6.500a3.500 3.500 0 1 0 .1 0M10 2v1.500M10 16.500V18M2 10h1.500M16.500 10H18', find: 'M9 4a5 5 0 1 0 .1 0M13 13l4 4', sliders: 'M3 6h14M3 14h14M7 4v4M13 12v4', gear: 'M10 7a3 3 0 1 0 .1 0M10 2.500v2M10 15.500v2M2.500 10h2M15.500 10h2M4.700 4.700l1.400 1.400M13.900 13.900l1.400 1.400M15.300 4.700l-1.400 1.400M6.100 13.900l-1.400 1.400',
  chip: 'M6 6h8v8H6zM8 3v3M12 3v3M8 14v3M12 14v3M3 8h3M3 12h3M14 8h3M14 12h3', lines: 'M4 5h12M4 10h12M4 15h7', screen: 'M3 4h14v9H3zM7 16.500h6M10 13v3.500',
  inbox: 'M3 11l2.500-7h9L17 11v5H3zM3 11h4.200l1 2h3.600l1-2H17',
  jobs: 'M4 7h12v9H4zM8 7V4.500h4V7M4 11h12', house: 'M3 9.500L10 4l7 5.500V16H3z', people: 'M6 8.500a2.500 2.500 0 1 0 .1 0M14 8.500a2.500 2.500 0 1 0 .1 0M10 3a2.500 2.500 0 1 0 .1 0M2 17c0-2 2-3 4-3s4 1 4 3M10 17c0-2 2-3 4-3s4 1 4 3', lab: 'M8 3h4M9 3v5L4.500 16h11L11 8V3M7 12h6', code: 'M7 5.500L2.500 10 7 14.500M13 5.500l4.500 4.500-4.500 4.500', file: 'M5 3h7l3 3v11H5zM12 3v3h3', more: 'M5 10h.1M10 10h.1M15 10h.1',
}
export const icon = (name, size = 20, width = 1.7) => html`<svg width=${size} height=${size} viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width=${width} stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" class="ic"><path d=${ICONS[name] ?? name}></path></svg>`

/** A list to choose one from. options: [{value, label, disabled}] or plain words. */
export function pick({ value, options, onchange, label, id, disabled = false, style = '' }) {
  const list = options.map((o) => (typeof o === 'object' ? o : { value: o, label: o })), at = list.find((o) => String(o.value) === String(value))
  const open = (b) => { if (menu?.from === b) return closeMenu(true); showOptions(b, { list, value, label, onchange }) }
  return html`<span class="cs" style=${style}><button type="button" class="fd csb" role="combobox" aria-haspopup="listbox" aria-expanded="false" id=${id ?? null} aria-label=${`${label}: ${at?.label ?? 'not chosen'}`} ?disabled=${disabled} onclick=${(_e, b) => open(b)} onkeydown=${(e, b) => optionKeys(e, b, () => open(b))}><span class="csv">${at?.label ?? 'Choose'}</span><span class="csc" aria-hidden="true"></span></button></span>`
}
let menu = null, typed = '', typedAt = 0
export function closeMenu(focus) {
  if (!menu) return
  const m = menu; menu = null
  m.box.remove(); m.veil?.remove()
  m.from.setAttribute('aria-expanded', 'false'); m.from.removeAttribute('aria-activedescendant')
  if (focus && document.contains(m.from)) m.from.focus({ preventScroll: true })
}
function optionAt(i) {
  const n = Math.max(0, Math.min(menu.items.length - 1, i))
  if (menu.list[n].disabled) return
  menu.at = n
  menu.items.forEach((x, j) => x.classList.toggle('at', j === n))
  menu.from.setAttribute('aria-activedescendant', menu.items[n].id)
  menu.items[n].scrollIntoView({ block: 'nearest' })
}
function take(i) { const { list, value, onchange } = menu, o = list[i]; if (o.disabled) return; closeMenu(true); if (String(o.value) !== String(value)) onchange?.(o.value) }
function showOptions(from, { list, value, label, onchange }) {
  closeMenu()
  const box = document.createElement('div'), phone = isPhone()
  box.className = 'csl'; box.id = 'csl'; box.setAttribute('role', 'listbox'); box.setAttribute('aria-label', label ?? '')
  draw(box, html`${phone && label ? html`<div class="csh" aria-hidden="true">${label}</div>` : ''}${list.map((o, i) => html`<div class="cso" id=${`cso${i}`} role="option" aria-selected=${String(String(o.value) === String(value))} aria-disabled=${o.disabled ? 'true' : null} onpointermove=${() => menu && menu.at !== i && optionAt(i)} onpointerdown=${(e) => e.preventDefault()} onclick=${() => take(i)}>${o.label}</div>`)}`)
  let veil = null
  if (phone) { veil = document.createElement('div'); veil.className = 'csk'; veil.onclick = () => closeMenu(true); top().append(veil) }
  top().append(box)
  menu = { box, veil, from, list, value, onchange, items: [...box.querySelectorAll('.cso')], at: 0 }
  if (!phone) under(box, from, { max: 340, min: Math.max(from.offsetWidth, 170) })
  from.setAttribute('aria-expanded', 'true'); from.setAttribute('aria-controls', 'csl')
  optionAt(Math.max(0, list.findIndex((o) => String(o.value) === String(value))))
}
function optionKeys(e, b, open) {
  const k = e.key
  if (menu?.from !== b) { if (k === 'ArrowDown' || k === 'ArrowUp') { e.preventDefault(); open() } return }
  if (k === 'ArrowDown') optionAt(menu.at + 1); else if (k === 'ArrowUp') optionAt(menu.at - 1); else if (k === 'Home') optionAt(0); else if (k === 'End') optionAt(menu.items.length - 1)
  else if (k === 'Enter' || k === ' ') take(menu.at); else if (k === 'Escape') closeMenu(true); else if (k === 'Tab') return closeMenu()
  else if (k.length === 1) { const now = Date.now(); typed = now - typedAt > 600 ? k.toLowerCase() : typed + k.toLowerCase(); typedAt = now; const i = menu.list.findIndex((o) => String(o.label).toLowerCase().startsWith(typed)); if (i >= 0) optionAt(i) } else return
  e.preventDefault(); e.stopPropagation()
}
/** Puts a box under what opened it, or over it when there is no room. */
export function under(box, from, { max = 9999, min = 0, gap = 8 } = {}) {
  const r = from.getBoundingClientRect(), W = innerWidth, H = innerHeight
  if (min) box.style.minWidth = `${min}px`
  box.style.maxHeight = `${Math.min(max, H - 40)}px`
  const h = box.offsetHeight, w = box.offsetWidth, up = r.bottom + gap + h > H - 10 && r.top - gap - h > 10
  box.style.left = `${Math.max(10, Math.min(r.left, W - w - 10))}px`
  box.style.top = `${up ? r.top - gap - h : Math.min(r.bottom + gap, Math.max(10, H - h - 10))}px`
  box.style.setProperty('--o', up ? '50% 100%' : '50% 0')
}

// ---- hints: data-tip="..." on anything; also on focus. On a phone there is none, so never the only place for a fact
let tip = null
function hint(e) {
  const t = e.target.closest?.('[data-tip]')
  tip?.remove(); tip = null
  if (!t || isPhone() || (e.type === 'focusin' && !t.matches(':focus-visible'))) return
  const r = t.getBoundingClientRect()
  tip = document.createElement('div'); tip.className = 'tip'; tip.setAttribute('aria-hidden', 'true'); tip.textContent = t.dataset.tip
  top().append(tip)
  const w = tip.offsetWidth / 2 + 8, y = r.top - 38
  tip.style.left = `${Math.max(w, Math.min(innerWidth - w, r.left + r.width / 2))}px`
  tip.style.top = `${y < 4 ? r.bottom + 8 : y}px`
}
const fill = (e) => e.style.setProperty('--p', `${((e.value - (e.min || 0)) / ((e.max || 100) - (e.min || 0))) * 100}%`)

/** A slider: its filled part is drawn by us. */
export const slider = ({ value, min = 0, max = 100, step = 1, label, oninput, onchange, says }) => {
  const p = `--p:${((value - min) / (max - min)) * 100}%`
  return html`<input type="range" min=${min} max=${max} step=${step} value=${value} aria-label=${label} aria-valuetext=${says ?? null} style=${p} oninput=${(e, el) => oninput?.(Number(el.value))} onchange=${(e, el) => onchange?.(Number(el.value))}>`
}
export const toggle = ({ on, label, onchange, disabled = false }) => html`<button type="button" class="sw" role="switch" aria-checked=${String(!!on)} aria-label=${label} ?disabled=${disabled} onclick=${() => onchange?.(!on)}><span></span></button>`

// ---- a short message at the bottom, with Undo where something can be taken back
let toast = null, toastTimer = 0
/** Where you write at the foot of a page (Talk, Work, a project), a message stands above the box, also when the page changes under it. */
function overBox() {
  const box = document.querySelector('#page > .body:not([inert]) :is(.tcm, .wkf_ form)')?.getBoundingClientRect()
  if (toast) toast.style.bottom = box && box.top > innerHeight / 2 ? `${Math.max(12, innerHeight - box.top + 12)}px` : ''
}
addEventListener('hashchange', () => { if (toast?.isConnected) for (const ms of [300, 900]) setTimeout(overBox, ms) })
/** What the house answers is a few words, such as "no such job"; shown to a person it is a sentence. A name of a file or an
 *  address at its beginning stays as it is. */
export const whole = (t) => { const s = String(t ?? '').trim(); return s && `${/^\S*[._/:@\d]\S/.test(s) ? s[0] : s[0].toUpperCase()}${s.slice(1)}${/[.!?…]$/.test(s) ? '' : '.'}` }
/** say('Paused.', { undo: () => resume() }) */
export function say(words, { undo, bad = false } = {}) {
  toast?.remove(); clearTimeout(toastTimer)
  const t = toast = document.createElement('div')
  t.className = 'cxt'; t.setAttribute('role', bad ? 'alert' : 'status')
  const line = (w, u) => { draw(t, html`<span>${w}</span>${u ? html`<button type="button" onclick=${async () => { clearTimeout(toastTimer); try { await u(); line('Taken back.') } catch (err) { line(whole(err.message)) } toastTimer = setTimeout(() => t.remove(), 2500) }}>Undo</button>` : ''}`); t.classList.toggle('alone', !u) }
  line(bad ? whole(words) : words, undo)
  top().append(t)
  // where you write, it stands above the box and not on it
  overBox()
  toastTimer = setTimeout(() => t.remove(), undo ? 8000 : 5000)
}
/** Does something and says what came of it: await did(() => post(...), 'Paused.') Gives the answer, or null when it failed. */
export async function did(fn, words, more) {
  try { const v = await fn(); if (words) say(typeof words === 'function' ? words(v) : words, more); return v ?? true } catch (err) { if (err.status !== 401) say(err.message, { bad: true }); return null }
}

// ---- a question before a big step, and any other box over the page
let boxes = []
/** Opens a box over the page; `view(close)` gives its content. Resolves with what close() was given, or null. */
export function dialog({ view, label, wide = false, safe = null }) {
  return new Promise((done) => {
    const from = document.activeElement, veil = document.createElement('div'), box = document.createElement('div')
    veil.className = 'dlv'; box.className = `dlg${wide ? ' wide' : ''}`
    box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true'); if (label) box.setAttribute('aria-label', label)
    const me = { box, at: location.hash, close(v = null) {
      if (!boxes.includes(me)) return
      boxes = boxes.filter((x) => x !== me)
      veil.remove()
      document.getElementById('pg').inert = boxes.length > 0
      const b = document.contains(from) && from !== document.body ? from : document.querySelector('#page h1')
      if (b) { if (!b.matches(FOCUS)) b.tabIndex = -1; b.focus({ preventScroll: true }) }
      done(v)
    }, draw: () => draw(box, view(me.close, me.draw)) }
    veil.append(box)
    // pressed and let go outside: a text marked beyond the edge doesn't close it
    let out = false
    veil.addEventListener('pointerdown', (e) => { out = e.target === veil })
    veil.addEventListener('click', (e) => { if (out && e.target === veil) me.close(safe) })
    top().append(veil); boxes.push(me); me.draw()
    document.getElementById('pg').inert = true
    const list = canFocus(box), field = list.find((x) => /^(INPUT|TEXTAREA)$/.test(x.tagName) && !/checkbox|radio|range/.test(x.type))
    // on a phone a field brings up the keyboard: where something is chosen above it, that comes first
    ;((isPhone() && field ? list[0] : field) ?? box.querySelector('[data-safe]') ?? list[0])?.focus({ preventScroll: true })
  })
}
/** await ask({ title: 'End Moss’s life?', text: '...', yes: 'End it', no: 'Keep it', red: true }) gives true or false. */
export const ask = ({ title, text, yes, no = 'Not now', red = false }) => dialog({ label: title, safe: false, view: (close) => html`<h2 class="dlh">${title}</h2>${text ? html`<p class="dlt">${text}</p>` : ''}<div class="dlb"><button type="button" class="btn" data-safe onclick=${() => close(false)}>${no}</button><button type="button" class=${`btn ${red ? 'red' : 'pri'}`} onclick=${() => close(true)}>${yes}</button></div>` }).then(Boolean)

const KEYS = [['Ctrl K', 'Search everywhere'], ['Alt F', 'Find someone'], ['Alt N', 'Open the next one who wrote'], ['Alt Space', 'Open and close the chat'], ['Shift F10', 'What you can do with this'], ['Esc', 'Close, go back']]
const help = () => dialog({ label: 'Keys', view: (close) => html`<h2 class="dlh">Keys</h2><dl class="kyl">${KEYS.map(([k, v]) => html`<dt>${k}</dt><dd>${v}</dd>`)}</dl><div class="dlb"><button type="button" class="btn" data-safe onclick=${() => close()}>Close</button></div>` })

export function initUi() {
  document.addEventListener('pointerover', hint); document.addEventListener('focusin', hint)
  document.addEventListener('click', (e) => { tip?.remove(); tip = null; if (menu && !menu.box.contains(e.target) && !menu.from.contains(e.target)) closeMenu() }, true)
  document.addEventListener('input', (e) => { if (e.target.type === 'range') fill(e.target) }, true)
  addEventListener('resize', () => closeMenu())
  // a field takes only so much, and the browser cuts the rest of a pasted text without a word. Where a page makes a file of it, nothing is lost
  document.addEventListener('paste', (e) => {
    const f = e.target, text = (e.clipboardData?.getData('text') ?? '').replace(/\r\n/g, '\n')
    if (e.defaultPrevented || !(f.maxLength > 0) || f.readOnly || f.value.length - (f.selectionEnd - f.selectionStart) + text.length <= f.maxLength) return
    say(`Only ${f.maxLength.toLocaleString('en')} letters fit here. The end of what you pasted is missing.`, { bad: true })
  })
  // the way back leads out of what stood in front of the page before
  addEventListener('hashchange', () => { closeMenu(); for (const b of [...boxes].reverse()) if (b.at !== location.hash) b.close(null) })
  document.addEventListener('keydown', (e) => {
    const b = boxes.at(-1)
    if (b && e.key === 'Escape' && !menu) { e.preventDefault(); e.stopPropagation(); b.close(null); return }
    if (b && e.key === 'Tab') {
      const l = canFocus(b.box), i = l.indexOf(document.activeElement)
      if (l.length && (i < 0 || (e.shiftKey ? i === 0 : i === l.length - 1))) { e.preventDefault(); l[e.shiftKey ? l.length - 1 : 0].focus() }
      return
    }
    if (e.key === '?' && !b && !/^(INPUT|TEXTAREA)$/.test(e.target.tagName)) { e.preventDefault(); void help() }
  }, true)
  // choices that are buttons: the arrows go from one to the next as in any list of choices; Enter or Space takes it, so nothing is
  // saved on the way. After the keys of a page, which may do it in a way of its own
  document.addEventListener('keydown', (e) => {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key]
    if (!step || e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || !e.target.matches?.('[role=radiogroup] button[role=radio]')) return
    const l = [...e.target.closest('[role=radiogroup]').querySelectorAll('button[role=radio]:not(:disabled)')]
    e.preventDefault(); l[(l.indexOf(e.target) + step + l.length) % l.length]?.focus()
  })
}
/** After a page was drawn: when what had the focus is gone, the focus goes to its neighbour, never to nothing. */
export function keepFocus(root, change) {
  const had = document.activeElement
  if (!root.contains(had)) return change()
  // asking each whether it can be seen is slow on a long page: only when a neighbour is needed
  const list = [...root.querySelectorAll(FOCUS)], i = list.indexOf(had), there = (x) => document.contains(x) && seen(x)
  change()
  if (document.contains(had) && document.activeElement === had) return
  const next = list.slice(i + 1).find(there) ?? list.slice(0, Math.max(0, i)).reverse().find(there) ?? root.querySelector('h1')
  if (next) { if (!next.matches(FOCUS)) next.tabIndex = -1; next.focus({ preventScroll: true }) }
}
/** The keys of the app, for a page that lists them: [[key, what it does]] */
export const keys = [...KEYS, ['?', 'Show these keys']]
