// Pages are written as html`...` and drawn with draw(): only what changed is touched, so focus, scrolling and what somebody
// is typing stay as they are. No build step and no library.
//
//   html`<button class="btn" ?disabled=${busy} onclick=${() => save()}>${label}</button>`
//
// - a value is text, always escaped; null, undefined and false are nothing; a list is drawn one after the other
// - onclick=${fn}, oninput=${fn} ...: called with (event, element)
// - ?name=${bool}: the attribute is there or not; name=${null} leaves it out too
// - key="...": the same thing under this key keeps its element when a list is sorted or shortened
// - data-own: what is inside belongs to code (a canvas, an animation) and is left alone after it was made
// - style="..." works, though the server's rules forbid it in a page: it is set by code
class Html { constructor(strings, values) { this.strings = strings; this.values = values } }
class Raw { constructor(text) { this.text = text } }
class Still { constructor(what) { this.what = what; this.was = null } }
export const html = (strings, ...values) => new Html(strings, values)
/** One element with a key, of a long list that is drawn often: while its markup is the same it isn't looked at again, which is much
 *  faster, and only what it does when it is pressed is the newest. Given again itself, it isn't even written anew. */
export const still = (what) => new Still(what)
/** Markup made by our own code, such as a drawing. Never for words from anywhere else. */
export const raw = (text) => new Raw(text)
const SIGNS = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }
export const esc = (v) => { const s = String(v); return /[&<>"']/.test(s) ? s.replace(/[&<>"']/g, (c) => SIGNS[c]) : s }

const styled = (s) => s.replace(/(\s)style=/g, '$1data-css=')
const cooked = new WeakMap() // the fixed parts of a template, made ready once
const partsOf = (strings) => { let p = cooked.get(strings); if (!p) cooked.set(strings, p = strings.map(styled)); return p }

function flat(v, fns) {
  if (v === null || v === undefined || v === false || v === true) return ''
  if (Array.isArray(v)) return v.map((x) => flat(x, fns)).join('')
  if (v instanceof Raw) return styled(v.text)
  if (v instanceof Still) {
    if (!v.was) { const own = [], s = flat(v.what, own); v.was = { s, own, key: /^\s*<[\w-]+[^>]*?\skey="([^"]*)"/.exec(s)?.[1] } }
    const { s, own, key } = v.was
    return key === undefined ? flat(v.what, fns) : `<x-still key="${key}" data-at="${fns.push({ s, own }) - 1}"></x-still>`
  }
  if (!(v instanceof Html)) return esc(v)
  const p = partsOf(v.strings)
  let out = ''
  for (let i = 0; i < p.length; i++) {
    let s = p[i]
    if (i === p.length - 1) { out += s; break }
    const val = v.values[i], on = /\son([a-z]+)=$/.exec(s), maybe = /\s\?([\w-]+)=$/.exec(s)
    if (on) { out += s.slice(0, on.index); if (typeof val === 'function') out += ` data-on-${on[1]}="${fns.push(val) - 1}"` }
    else if (maybe) { out += s.slice(0, maybe.index); if (val) out += ` ${maybe[1]}=""` }
    else if (s.endsWith('=')) out += val === null || val === undefined || val === false ? s.replace(/\s[\w:-]+=$/, '') : `${s}"${flat(val, fns)}"`
    else out += s + flat(val, fns)
  }
  return out
}

const LIVE = Symbol('drawn') // what was drawn last: only a difference from that is written, never what the person did since
function setAttr(el, name, v) {
  if (name === 'data-css') { el.style.cssText = v ?? ''; return }
  if (name.startsWith('data-on-')) return
  if (name === 'value' && 'value' in el && el.tagName !== 'BUTTON') el.value = v ?? ''
  if (name === 'checked' && 'checked' in el) el.checked = v !== null
  if (v === null) el.removeAttribute(name); else el.setAttribute(name, v)
}
function handle(el, name, fn) {
  const type = name.slice(8), on = (el[LIVE].on ??= {})
  if (!(type in on)) el.addEventListener(type, (e) => el[LIVE].on[type]?.(e, el))
  on[type] = fn
}
function dress(el, from, fns) {
  const was = el[LIVE]?.attrs ?? {}, now = {}
  el[LIVE] ??= {}
  for (const a of from.attributes) now[a.name] = a.value
  for (const n of Object.keys(was)) if (!(n in now)) { if (n.startsWith('data-on-')) el[LIVE].on[n.slice(8)] = undefined; else setAttr(el, n, null) }
  for (const [n, v] of Object.entries(now)) { if (n.startsWith('data-on-')) handle(el, n, fns[Number(v)]); else if (was[n] !== v) setAttr(el, n, v) }
  el[LIVE].attrs = now
}
/** What is in a still one: its element as it was written, and what it does, which is always the newest. */
function opened(piece) {
  const t = document.createElement('template')
  t.innerHTML = piece.s.trimStart()
  return [t.content.firstChild, piece.own.map((_f, i) => (...a) => piece.own[i](...a))]
}
function make(from, fns) {
  if (from.nodeType !== 1) return document.importNode(from, false)
  if (from.localName === 'x-still') { const piece = fns[Number(from.getAttribute('data-at'))], n = make(...opened(piece)); n[LIVE].still = piece; return n }
  const el = document.createElementNS(from.namespaceURI, from.localName)
  // a select needs its options, a field its type, before it takes a value
  for (const k of from.childNodes) el.append(make(k, fns))
  dress(el, from, fns)
  return el
}
const keyOf = (n) => (n.nodeType === 1 ? (n[LIVE]?.attrs?.key ?? n.getAttribute('key')) : null)
const alike = (a, b) => a.nodeType === b.nodeType && a.nodeName.toLowerCase() === b.nodeName.toLowerCase()
/** Puts a node where it belongs. What is taken out and put in again loses the focus, a film stops and a frame loads anew:
 *  one that has any of it stays, and what stands before it goes behind it. */
function place(el, n, spot) {
  const here = document.activeElement, holds = (x) => x.contains(here) && here !== document.body, runs = (x) => x.nodeType === 1 && (x.matches('video, audio, iframe') || !!x.querySelector('video, audio, iframe'))
  if (n.parentNode !== el || !spot || !(holds(n) || runs(n))) return void el.insertBefore(n, spot)
  const before = []
  for (let x = spot; x && x !== n; x = x.nextSibling) before.push(x)
  if (!holds(n) && before.some((x) => holds(x) || runs(x))) return void el.insertBefore(n, spot)
  n.after(...before)
}
function kids(el, from, fns) {
  const keyed = new Map(), wanted = new Set([...from.childNodes].map(keyOf).filter((k) => k !== null))
  // what code put there itself (a layer, a hint) was never drawn, and is not ours to take away
  const ours = [...el.childNodes].filter((n) => n.nodeType !== 1 || n[LIVE])
  for (const n of ours) { const k = keyOf(n); if (k !== null) keyed.set(k, n) }
  const free = ours.filter((n) => keyOf(n) === null)
  for (const [k, n] of keyed) if (!wanted.has(k)) n.remove()
  let after = null
  for (const f_ of from.childNodes) {
    const k = keyOf(f_)
    let n, f = f_, piece = null, does = fns
    if (f.localName === 'x-still') {
      piece = fns[Number(f.getAttribute('data-at'))]
      const was = keyed.get(k), had = was?.[LIVE]?.still
      if (had?.s === piece.s) {
        had.own = piece.own
        const spot = after ? after.nextSibling : el.firstChild
        if (was !== spot) place(el, was, spot)
        after = was; continue
      }
      ;[f, does] = opened(piece)
    }
    if (k !== null) n = keyed.get(k)
    else { const i = free.findIndex((x) => alike(x, f)); if (i >= 0) { for (const x of free.splice(0, i)) x.remove(); n = free.shift() } }
    if (n && !alike(n, f)) { n.remove(); n = undefined }
    if (n) patch(n, f, does); else n = make(f, does)
    if (piece) n[LIVE].still = piece
    else if (n.nodeType === 1 && n[LIVE].still) n[LIVE].still = null
    const spot = after ? after.nextSibling : el.firstChild
    if (n !== spot) place(el, n, spot)
    after = n
  }
  for (const n of free) n.remove()
}
function patch(el, from, fns) {
  if (el.nodeType !== 1) { if (el.nodeValue !== from.nodeValue) el.nodeValue = from.nodeValue; return }
  const own = el.hasAttribute('data-own')
  if (!own) kids(el, from, fns)
  dress(el, from, fns)
}
/** Draws `what` as the content of `root`. */
export function draw(root, what) {
  const fns = [], t = document.createElement('template')
  t.innerHTML = flat(what, fns)
  kids(root, t.content, fns)
}
/** The markup as text: for a drawing that code puts in place itself. */
export const text = (what) => flat(what, [])
