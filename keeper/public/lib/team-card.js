// A team that an agent proposes for a piece of work, as a card where its file was sent: who would do what, and where each one
// is from. Those who live here have their face; one from evoflock.com or a draft is drawn pale, with the way to bring it in.
import { href } from '../routes.js'
import { fileUrl, changed } from './chat.js'
import { creature, GONE } from './creature.js'
import { living, nameOf } from './house.js'
import { html } from './view.js'

export const isTeamFile = (f) => /\.team$/i.test(f.name) && f.size <= 64 * 1024
/** file id -> what is in it; null when it is none */
const known = new Map()
async function look(f) {
  known.set(f.id, undefined)
  // read when it is asked for again: the network may have been away
  try { const r = await fetch(fileUrl(f.id)); if (!r.ok) throw new Error(); const v = await r.json().catch(() => null); known.set(f.id, v?.format === 'evoflock-team' && Array.isArray(v.members) ? v : null) } catch { known.delete(f.id); return }
  changed()
}
const line = (v, max) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '')
/** One of the team: checked as it comes from a file that an agent wrote. */
function member(m) {
  const name = line(m?.name, 60), does = line(m?.does, 200), ref = /^@([a-z0-9][a-z0-9-]{0,59})\/([a-z0-9][a-z0-9-]{0,79})$/i.exec(typeof m?.ref === 'string' ? m.ref : '')
  if (!name) return ''
  const here = m.from === 'here' ? living().find((c) => nameOf(c).toLowerCase() === name.toLowerCase()) : null
  const where = here ? (here.onTask ? 'Comes for a task' : 'Lives here') : m.from === 'site' && ref ? 'On evoflock.com' : m.from === 'draft' ? 'Draft' : 'Not here'
  return html`<li key=${name}><span class=${here ? 'tmp' : 'tmp dfp'} aria-hidden="true">${here ? creature(here, 40) : creature({ id: 0 }, 40, { colour: GONE, awake: false })}</span><span class="tmw"><b>${name}</b><span class="dft">${where}</span><span class="sm">${does}</span></span>
${!here && m.from === 'site' && ref ? html`<a class="btn" href=${href('agent', { sub: [`@${ref[1]}`, ref[2]] })}>Look at it</a>` : !here && m.from === 'draft' ? html`<span class="sm tmn">Wake it on its card here.</span>` : ''}</li>`
}

/** `plain`: what is shown for a file that turns out to be something else. */
export function teamCard(f, plain) {
  if (!known.has(f.id)) void look(f)
  const v = known.get(f.id)
  if (!v) return plain
  const rows = v.members.slice(0, 12).map(member).filter(Boolean)
  if (!rows.length) return plain
  return html`<article class="dfc tmc" aria-label="A team that is proposed"><div class="dfh"><b>The team</b><span class="dft">${rows.length === 1 ? 'One agent' : `${rows.length} agents`}</span></div><ul>${rows}</ul></article>`
}
