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
let set = [] // the names that are set now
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
export const onOwnLook = (fn) => { listeners.add(fn); return () => listeners.delete(fn) }
const tell = () => { paint(); drawBar(); for (const fn of listeners) fn() }

function paint() {
  const side = seen()?.look?.[el.dataset.theme] ?? {}
  for (const n of set) if (!(n in side)) el.style.removeProperty(`--${n}`)
  set = Object.keys(side).filter((n) => NAME.test(n) && VALUE.test(side[n]))
  for (const n of set) el.style.setProperty(`--${n}`, side[n])
  // the next start begins with it, before anything is drawn (theme.js)
  const on = known.list.find((x) => x.id === known.on)
  if (known.loaded) mem(localStorage, 'own-look', on ? JSON.stringify(on.look) : null)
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
export const removeLook = async (id) => took(await del(`/looks/${id}`))
/** Opens the app without extensions in this window, or with them again. */
export function setPlain(on) { mem(sessionStorage, 'plain', on ? '1' : null); stopTrying(); tell() }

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
