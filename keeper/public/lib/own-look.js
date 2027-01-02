// The look an extension gives the app: other colours and corners, kept by the home for every device (keeper/src/web-looks.ts
// checks each one). Here it is applied, tried and taken back. A look is tried in this window only and goes back by itself, so one
// that turns out badly can't stay; and the app can be opened without any (`#/plain`), which the desktop app also offers in its menu.
import { del, get, post, put } from './api.js'
import { onLook } from './look.js'
import { icon } from './ui.js'
import { draw, html } from './view.js'

const el = document.documentElement
// what theme.js applies before the first drawing: only such names and values, whatever the home sent
const NAME = /^[a-z0-9-]{1,12}$/, VALUE = /^(#[0-9a-fA-F]{6}|\d{1,2}px)$/
/** How long a look is tried before it goes back by itself. */
export const TRY_MS = 30_000
const listeners = new Set()
let set = null // the names that are set now; at first those that theme.js set from what this device remembered
let known = { list: [], on: null }
let trying = null // { it, until, timer }
let bar = null

const mem = (store, k, v) => { try { if (v === undefined) return store.getItem(k); if (v === null) store.removeItem(k); else store.setItem(k, v) } catch { /* a browser that keeps nothing */ } return null }
/** Whether the app is open without extensions, in this window. */
export const plain = () => mem(sessionStorage, 'plain') === '1'
/** The looks the home keeps: {list: [{id, name, by, look, added, facts}], on}. */
export const looks = () => known
/** The look that is tried now, or null. */
export const tried = () => trying?.it ?? null
/** The look that is seen now: the one that is tried, else the one that is on, and none in a window without extensions. */
export const seen = () => trying?.it ?? (plain() ? null : known.list.find((x) => x.id === known.on) ?? null)
/** How the extension that is seen now arranges the app: { menu: { order, hide, names }, home: { order, hide }, first }, or null. */
export const arranged = () => { const a = seen()?.arrange; return a && (a.menu || a.home || a.first) ? a : null }
/** The names in the order an arrangement gives them: what it names first, in its order, then the rest as they were; without what it hides. */
export const inOrder = (all, part) => { const first = (part?.order ?? []).filter((x) => all.includes(x)), hide = new Set(part?.hide ?? []); return [...first, ...all.filter((x) => !first.includes(x))].filter((x) => !hide.has(x)) }
const FIRST = ['work', 'agents', 'projects', 'talk', 'whiteboards']
/** The page the app opens on: the one an extension names, as the home said it or as this device remembers it, else Home. */
export const firstPage = () => { const f = known.loaded || trying ? arranged()?.first : plain() ? null : mem(localStorage, 'own-first'); return FIRST.includes(f) ? f : 'front' }
/** A screen that failed to draw this often is taken out of the menu on this device, until it is tried again. */
export const FAILS = 2
const failKey = (ext, id) => `xs-fail-${ext}-${id}`
export const fails = (ext, id) => Number(mem(localStorage, failKey(ext, id))) || 0
/** Counts one failure of a screen to draw; true when it is switched off with it. */
export function failed(ext, id) { const n = fails(ext, id) + 1; mem(localStorage, failKey(ext, id), String(n)); if (n >= FAILS) tell(); return n >= FAILS }
/** The screen is tried again, or drew: it counts as whole. */
export function mended(ext, id) { if (fails(ext, id)) { mem(localStorage, failKey(ext, id), null); tell() } }
/** The screens the extension that is seen now adds to the menu: [{ ext, by, id, name, parts, off }]. `off`: it failed to draw twice. */
export const screens = () => { const it = seen(); return (it?.screens ?? []).map((x) => ({ ...x, ext: it.id, by: it.name, off: fails(it.id, x.id) >= FAILS })) }
const origKey = (page) => `xs-orig-${page}`
/** The screen of the extension seen now that has a stand-in for this page of the app, whether it is shown or not. */
export const standIn = (page) => screens().find((x) => x.replaces === page) ?? null
/** The screen that stands in for this page now: not one that failed twice, and not when the person asked for the original in this window. */
export const standsFor = (page) => { const s = standIn(page); return s && !s.off && mem(sessionStorage, origKey(page)) !== '1' ? s : null }
/** The original page in this window, or the extension's again. */
export function showOriginal(page, on) { mem(sessionStorage, origKey(page), on ? '1' : null); tell() }
export const onOwnLook = (fn) => { listeners.add(fn); return () => listeners.delete(fn) }
const tell = () => { paint(); drawBar(); for (const fn of listeners) fn() }

function paint() {
  // until the home has answered, the look is the one this device remembered, as theme.js began with it; after that, what
  // the home says: so a look that was switched off on another device, or no longer fits, is taken back here too
  let was = {}
  try { was = JSON.parse(mem(localStorage, 'own-look') ?? 'null') ?? {} } catch { /* nothing remembered */ }
  set ??= Object.values(was).flatMap((side) => Object.keys(side ?? {})).filter((n) => NAME.test(n))
  const side = (known.loaded || trying || plain() ? seen()?.look : was)?.[el.dataset.theme] ?? {}
  for (const n of set) if (!(n in side)) el.style.removeProperty(`--${n}`)
  set = Object.keys(side).filter((n) => NAME.test(n) && VALUE.test(side[n]))
  for (const n of set) el.style.setProperty(`--${n}`, side[n])
  // the next start begins with it, before anything is drawn (theme.js)
  const on = known.list.find((x) => x.id === known.on)
  if (known.loaded) { mem(localStorage, 'own-look', on ? JSON.stringify(on.look) : null); mem(localStorage, 'own-first', FIRST.includes(on?.arrange?.first) ? on.arrange.first : null) }
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', getComputedStyle(el).getPropertyValue('--bg').trim())
}
const took = (r) => { known = { list: r.list, on: r.on, loaded: true }; if (trying && !known.list.some((x) => x.id === trying.it.id)) stopTrying(); tell(); return r }
/** Asks the home which looks it keeps. A home of before, which knows none, has none. */
export async function loadLooks(signal) { try { took(await get('/looks', signal)) } catch (err) { if (err.status === 401 || err.name === 'AbortError') throw err; known = { list: [], on: null }; tell() } return known }

function stopTrying() { if (trying) { clearInterval(trying.timer); trying = null } }
/** Shows a look in this window for half a minute. It is not switched on: `keepLook` does that. */
export function tryLook(it) {
  stopTrying()
  trying = { it, until: Date.now() + TRY_MS, timer: setInterval(() => { if (Date.now() >= trying.until) goBack(); else drawBar() }, 500) }
  tell()
}
/** The look that was tried ends, and what was on before is seen again. */
export function goBack() { stopTrying(); tell() }
/** Switches a look on for every device: the one that is tried, or the one named. null: the app's own look. */
export async function keepLook(id = trying?.it.id ?? null) { const r = took(await put('/looks/on', { id })); stopTrying(); tell(); return r }
/** Gives the home the file of an extension. It answers with what is wrong (`err.body.problems`), or keeps its look, switched off. */
export const addLook = async (file) => took(await post('/looks', file))
/** What the own page of a kept extension asks to see of the home, and whether the person said yes: { rights: [names], allowed }. Read from what the home keeps, also while it is tried. */
export const rightsOf = (id) => { const it = known.list.find((x) => x.id === id); return { rights: it?.rights ?? [], allowed: it?.allowed === true } }
/** The person's yes or no to that. */
export const allowRights = async (id, allow) => took(await put(`/looks/${id}/rights`, { allow }))
export const removeLook = async (id) => took(await del(`/looks/${id}`))
/** Opens the app without extensions in this window, or with them again. */
export function setPlain(on) { mem(sessionStorage, 'plain', on ? '1' : null); stopTrying(); tell() }

/** The mark on a screen that an extension arranged: whose doing it is, and the way to the screen as the app has it. */
export const changedBy = () => { const it = seen(); return it ? html`<p class="chb" key="chb"><span class="el">Changed by <b>${it.name}</b></span><button type="button" class="chbb" onclick=${() => setPlain(true)}>Show the normal one</button></p>` : '' }

const left = () => Math.max(0, Math.ceil((trying.until - Date.now()) / 1000))
const ring = (n) => { const r = 17, c = 2 * Math.PI * r; return html`<span class="olr" aria-hidden="true"><svg width="40" height="40" viewBox="0 0 40 40"><circle cx="20" cy="20" r=${r} fill="none" stroke="var(--tone-hi)" stroke-width="3"></circle><circle cx="20" cy="20" r=${r} fill="none" stroke="var(--acc)" stroke-width="3" stroke-linecap="round" stroke-dasharray=${`${(c * n * 1000 / TRY_MS).toFixed(1)} ${c.toFixed(1)}`} transform="rotate(-90 20 20)"></circle></svg><b>${n}</b></span>` }
function drawBar() {
  if (!bar) return
  const t = trying, off = !t && plain() && known.list.length > 0
  bar.hidden = !t && !off
  draw(bar, t ? html`${ring(left())}<span class="olw"><b>You are trying ${t.it.name}, only in this window</b><span class="sm">It goes back by itself in ${left()} seconds.</span></span><button type="button" class="btn pri" data-keep onclick=${() => void keepLook().catch(() => goBack())}>Keep it</button><button type="button" class="btn" onclick=${goBack}>Go back</button>`
    : off ? html`${icon('back', 20)}<span class="olw"><b>Evoflock is open without extensions</b><span class="sm">Only in this window. Nothing was removed.</span></span><button type="button" class="btn" onclick=${() => setPlain(false)}>Switch them on again</button>` : '')
}

/** Once, before the first page: the bar, and the address that opens the app without extensions. */
export function initOwnLook() {
  if (location.hash === '#/plain') { mem(sessionStorage, 'plain', '1'); history.replaceState(null, '', '#/') }
  // asked for while the app is open (the desktop app's menu does): the page that was open stays, which the shell opens again after this
  addEventListener('hashchange', (e) => { if (location.hash === '#/plain') { let was = '#/'; try { was = new URL(e.oldURL).hash || '#/' } catch { /* the first page */ } history.replaceState(null, '', was === '#/plain' ? '#/' : was); setPlain(true) } })
  bar = document.createElement('div'); bar.id = 'olb'; bar.className = 'olb'; bar.hidden = true; bar.setAttribute('role', 'status')
  document.body.append(bar)
  onLook(paint)
  paint()
}
