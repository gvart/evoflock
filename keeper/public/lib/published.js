// What this person has on evoflock.com. Publishing leaves a draft a draft here, so a draft that is public there says so
// wherever it stands: in the menu, under Agents and in the Lab.
import { get } from './api.js'
import { house, takeShared } from './house.js'

/** Asks for it, quietly: without an account, or with the site away, nothing is said. */
export async function askShared(signal) {
  try { takeShared((await get('/evoflock', signal)).state === 'in' ? (await get('/evoflock/mine', signal)).agents ?? [] : []) } catch (err) { if (err.status === 401 || err.name === 'AbortError') throw err }
  return house.shared
}
/** The agent of that name there, if others see it or will: not one that was taken off, hidden or closed. */
export const sharedAs = (name) => house.shared.find((a) => (!a.state || a.state === 'public' || a.state === 'waits') && a.name.trim().toLowerCase() === name.trim().toLowerCase()) ?? null
/** In words, or '' for one that is not there. */
export const sharedWords = (name) => { const a = sharedAs(name); return !a ? '' : a.state === 'waits' ? 'Sent to evoflock.com' : 'Published' }
