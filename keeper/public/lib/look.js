// How the app looks on this device: dark or light, the phone's look on a narrow window. Which features are shown: lib/features.js.
import { house, living, onHouse } from './house.js'

const el = document.documentElement, get = (k) => { try { return localStorage.getItem(k) } catch { return null } }
const keep = (k, v) => { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v) } catch { /* private window: until it is closed */ } }
const listeners = new Set()
export const onLook = (fn) => { listeners.add(fn); return () => listeners.delete(fn) }
const tell = () => { for (const fn of listeners) fn() }

/** 'dark', 'light' or 'system'. Dark until another is chosen; in the desktop app the choice made there, which it gives as the computer's. */
export const theme = () => (/^(dark|light|system)$/.test(get('theme') ?? '') ? get('theme') : window.wrenApp ? 'system' : 'dark')
const light = matchMedia('(prefers-color-scheme: light)')
const paint = () => { const t = theme(); el.dataset.theme = t === 'system' ? (light.matches ? 'light' : 'dark') : t; document.querySelector('meta[name=theme-color]')?.setAttribute('content', getComputedStyle(el).getPropertyValue('--bg').trim()) }
export function setTheme(t) { keep('theme', t); paint(); tell() }

/** 'one', 'team' or 'lab': how many live here, for what opens first and what the menu begins with. What a device keeps as 'size' wins: tests look at each of them so. */
export const size = () => { const n = living().length, s = get('size'); return /^(one|team|lab)$/.test(s ?? '') ? s : n <= 1 ? 'one' : n <= 8 ? 'team' : 'lab' }
const fit = () => { if (get('size-of')) { keep('size', null); keep('size-of', null) } if (house.loaded || get('size')) { const s = size(); if (el.dataset.sz !== s) { el.dataset.sz = s; return true } } return false }
/** Shows the app as with so many, on this device; null: as many as live here. */
export function setSize(s) { keep('size', s); fit(); tell() }

/** Below this many CSS pixels the phone's look: a small window, or a wide one zoomed in. */
const NARROW = 960
export function initLook() {
  light.addEventListener('change', () => { paint(); tell() })
  addEventListener('resize', () => { const m = innerWidth < NARROW; if (m !== el.classList.contains('m')) { el.classList.toggle('m', m); tell() } })
  onHouse(() => { if (fit()) tell() })
  paint(); fit()
}
