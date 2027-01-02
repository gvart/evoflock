// The clock of the home and the clock of whoever looks at it: a rented server counts in UTC, and a home stays in its zone
// when its person travels.
import { get, post } from './api.js'
import { house, refresh } from './house.js'
import { setZone } from './time.js'

export const zoneThere = () => house.setup?.timeZone ?? null
export const zoneMine = () => Intl.DateTimeFormat().resolvedOptions().timeZone
export const timeIn = (zone, at = Date.now()) => new Intl.DateTimeFormat('en-GB', { timeZone: zone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(at)
const shown = (zone, at) => new Intl.DateTimeFormat('en-GB', { timeZone: zone, weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(at)
/** "Europe/Berlin" as it is said: "Berlin". "UTC" stays. */
export const zoneName = (zone) => zone.split('/').at(-1).replaceAll('_', ' ')
/** Whether both clocks show another time now. Zones with another name and the same time are no matter for anybody. */
export function zonesDiffer(at = Date.now()) {
  const there = zoneThere()
  try { return !!there && shown(there, at) !== shown(zoneMine(), at) } catch { return false }
}
/** Every zone there is, this device's first. */
export function zones() {
  const all = Intl.supportedValuesOf?.('timeZone') ?? []
  return [...new Set([zoneMine(), zoneThere(), 'UTC', ...all].filter(Boolean))]
}
// left as it is: for these two zones, on this device. Another journey is asked about again
const LEFT = 'zone-left', pair = () => `${zoneThere()} ${zoneMine()}`
export const zoneLeft = () => { try { return localStorage.getItem(LEFT) === pair() } catch { return false } }
export function leaveZone() { try { localStorage.setItem(LEFT, pair()) } catch { /* then it is asked again */ } }
/** The home goes by this zone from now on. */
export async function useZone(zone) {
  await post('/setup', { step: 'zone', data: { zone } })
  house.setup = await get('/setup')
  setZone(house.setup.timeZone)
  await refresh()
}
