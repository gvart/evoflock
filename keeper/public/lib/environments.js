// The environments agents run in, as the pages show them: this computer and the paired ones, each under a name.
import { get, patch, post } from './api.js'

export const KIND = { docker: 'Docker', 'linux-vm': 'Small Linux of its own', system: 'Linux itself' }
/** Your name for it, else the computer's own. */
export const titleOf = (e) => e.name ?? e.called
/** What it is, in one line: its kind and the machine. */
export const whatOf = (e) => [KIND[e.kind], e.machine?.model].filter(Boolean).join(', ')
/** By name, the one new agents start in first. */
export const inOrder = (l) => [...l].sort((a, b) => Number(!!b.default) - Number(!!a.default) || titleOf(a).localeCompare(titleOf(b), undefined, { numeric: true }))

/** All of them. A house in a container or a small Linux can't see what the computer around it is called: the app that keeps it
 *  there knows, and says it once. */
export async function environments(signal) {
  let r = await get('/environments', signal)
  const here = r.environments.find((e) => e.here)
  if (here && here.own === false && window.wrenApp?.read) {
    try {
      const app = await window.wrenApp.read()
      if (app?.here && app.computer && app.computer !== 'this computer') r = await patch('/environments/here', { called: app.computer })
    } catch { /* whoever looks may not change it: the name stays as it is */ }
  }
  return r
}

// ---- versions: which one each runs, and how it gets a newer one. Never by itself: only after a press.
export const isLater = (a, b) => a.localeCompare(b, 'en', { numeric: true }) > 0
/** The one command that installs Evoflock also brings a computer to the newest version. */
export const INSTALL = 'curl -fsSL https://evoflock.com/install.sh | bash'
/** Before this one, a computer could not say its version. */
export const FIRST_SAID = '0.12.0'
/** The version the others are held against: inside the app the app's own, since its pages are the ones shown; in a browser
 *  the newest release the house heard of. Null when neither is known. */
export const wanted = (app, newest) => app?.version ?? newest ?? null
/** What it runs, in words. One that is reached and says none is from before it could. */
export const versionOf = (e) => e.version ?? (e.status === 'online' ? `Older than ${FIRST_SAID}` : 'Not known')
/** Whether its last upgrade was cut off after the new version came: a part may be older still. */
export const isHalf = (e) => e.upgrade?.state === 'failed' && !!e.version && e.upgrade.to === e.version
/** Whether it runs an older version than `want`, or only a part of it. */
export const isOlder = (e, want) => !!want && (e.version ? isLater(want, e.version) || (isHalf(e) && want === e.version) : e.status === 'online' && isLater(want, '0.11.999'))
/** How this one gets `want`:
 *  'running'  an upgrade runs there now
 *  'self'     it brings itself there when asked
 *  'app'      the app around the pages does it, in a window of its own
 *  'with-app' it comes with the app and is upgraded when the app is
 *  'command'  a command on that computer
 *  'away'     it can't be reached now
 *  null       it needs none */
export function wayUp(e, want, app) {
  if (e.upgrade?.state === 'running') return 'running'
  if (!isOlder(e, want)) return null
  if (e.here && app) return app.here ? 'with-app' : window.wrenApp?.updateHouse ? 'app' : e.upgrades ? 'self' : 'command'
  if (e.status !== 'online') return 'away'
  return e.upgrades ? 'self' : 'command'
}
export const upgrade = (e, version) => post(`/environments/${e.id}/upgrade`, { version })
