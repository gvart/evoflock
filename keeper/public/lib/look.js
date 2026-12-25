// How the app looks on this device: dark or light, how much of it is shown, the phone's look on a narrow window.
// The size is also kept by the house, so that it is the same on every device; what a device has of its own is only for before that is known.
import { post } from './api.js'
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

export const SIZES = [{ id: 'one', name: 'Just one' }, { id: 'team', name: 'A small team' }, { id: 'lab', name: 'The whole lab' }]
/** The size the person chose, or null when it follows the number of creatures. */
// one that came from the house counts only as long as the house has it
export const chosenSize = () => { const s = house.setup?.size ?? (house.setup && get('size-of') === 'house' ? null : get('size')); return SIZES.some((x) => x.id === s) ? s : null }
/** 'one', 'team' or 'lab'. Nothing is lost in a smaller one: it is only not in the menu. */
export const size = () => { const n = living().length; return chosenSize() ?? (n <= 1 ? 'one' : n <= 8 ? 'team' : 'lab') }
const fit = () => { if (house.setup?.size) { if (house.setup.size !== get('size')) keep('size', house.setup.size); if (get('size-of') !== 'house') keep('size-of', 'house') } else if (house.setup && get('size-of') === 'house') { keep('size', null); keep('size-of', null) } if (chosenSize() || house.loaded) { const s = size(); if (el.dataset.sz !== s) { el.dataset.sz = s; return true } } return false }
export function setSize(s) { keep('size', s); if (house.setup) house.setup.size = s; fit(); tell() }
/** Shows this size at once, and has the house keep it. When that fails it is as it was, and this throws. */
export async function saveSize(s) { // null: it follows the number of creatures again
  const was = chosenSize()
  setSize(s)
  try { await post('/setup', { step: 'size', data: { size: s } }) } catch (err) { if (chosenSize() === s) setSize(was); throw err }
}

/** Below this many CSS pixels the phone's look: a small window, or a wide one zoomed in. */
const NARROW = 960
export function initLook() {
  light.addEventListener('change', () => { paint(); tell() })
  addEventListener('resize', () => { const m = innerWidth < NARROW; if (m !== el.classList.contains('m')) { el.classList.toggle('m', m); tell() } })
  onHouse(() => { if (fit()) tell() })
  paint(); fit()
}
