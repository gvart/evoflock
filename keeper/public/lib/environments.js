// The environments agents run in, as the pages show them: this computer and the paired ones, each under a name.
import { get, patch } from './api.js'

export const KIND = { docker: 'Docker', 'linux-vm': 'Small Linux of its own', system: 'Linux itself' }
/** Your name for it, else the computer's own. */
export const titleOf = (e) => e.name ?? e.called
/** What it is, in one line: its kind and the machine. */
export const whatOf = (e) => [KIND[e.kind], e.machine?.model].filter(Boolean).join(' · ')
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
