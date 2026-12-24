// How the app looks on this device: dark or light, how much of it is shown, the phone's look on a narrow window.
import { house, living, onHouse } from './house.js'

const el = document.documentElement, get = (k) => { try { return localStorage.getItem(k) } catch { return null } }
const keep = (k, v) => { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v) } catch { /* private window: until it is closed */ } }
const listeners = new Set()
export const onLook = (fn) => { listeners.add(fn); return () => listeners.delete(fn) }
const tell = () => { for (const fn of listeners) fn() }

/** 'dark', 'light' or 'system' */
export const theme = () => (/^(dark|light)$/.test(get('theme') ?? '') ? get('theme') : 'system')
const light = matchMedia('(prefers-color-scheme: light)')
const paint = () => { const t = theme(); el.dataset.theme = t === 'system' ? (light.matches ? 'light' : 'dark') : t; document.querySelector('meta[name=theme-color]')?.setAttribute('content', getComputedStyle(el).getPropertyValue('--bg').trim()) }
export function setTheme(t) { keep('theme', t === 'system' ? null : t); paint(); tell() }

export const SIZES = [{ id: 'one', name: 'Just one' }, { id: 'team', name: 'A small team' }, { id: 'lab', name: 'The whole lab' }]
/** The size the person chose, or null when it follows the number of creatures. */
export const chosenSize = () => (SIZES.some((s) => s.id === get('size')) ? get('size') : null)
/** 'one', 'team' or 'lab'. Nothing is lost in a smaller one: it is only not in the menu. */
export const size = () => { const n = living().length; return chosenSize() ?? (n <= 1 ? 'one' : n <= 8 ? 'team' : 'lab') }
const fit = () => { if (chosenSize() || house.loaded) { const s = size(); if (el.dataset.sz !== s) { el.dataset.sz = s; return true } } return false }
export function setSize(s) { keep('size', s); fit(); tell() }

/** Below this many CSS pixels the phone's look: a small window, or a wide one zoomed in. */
const NARROW = 960
export function initLook() {
  light.addEventListener('change', () => { paint(); tell() })
  addEventListener('resize', () => { const m = innerWidth < NARROW; if (m !== el.classList.contains('m')) { el.classList.toggle('m', m); tell() } })
  onHouse(() => { if (fit()) tell() })
  paint(); fit()
}
