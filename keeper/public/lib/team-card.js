// A team that an agent proposes for a piece of work, as a card where its file was sent: who would do what, and where each one
// is from. Those who live here have their face; one from evoflock.com or a draft is drawn pale, with the way to bring it in.
import { href } from '../routes.js'
import { get, post } from './api.js'
import { isAgentFile, wakeFile } from './agent-card.js'
import { changed, jsonIn } from './chat.js'
import { creature, GONE } from './creature.js'
import { living, nameOf, refresh } from './house.js'
import { html } from './view.js'

export const isTeamFile = (f) => /\.team$/i.test(f.name) && f.size <= 64 * 1024
/** file id -> what is in it; null when it is none */
const known = new Map()
async function look(f) {
  known.set(f.id, undefined)
  const v = await jsonIn(f.id)
  // read once more when it is drawn again
  if (v === undefined) { known.delete(f.id); return }
  known.set(f.id, v?.format === 'evoflock-team' && Array.isArray(v.members) ? v : null)
  changed()
}
const line = (v, max) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '')
const hereNow = (name) => living().find((c) => nameOf(c).toLowerCase() === name.toLowerCase()) ?? null
/** One of the team: checked as it comes from a file that an agent wrote. `among`: what was sent with it, the drafts too. */
function member(m, among) {
  const name = line(m?.name, 60), does = line(m?.does, 200), ref = /^@([a-z0-9][a-z0-9-]{0,59})\/([a-z0-9][a-z0-9-]{0,79})$/i.exec(typeof m?.ref === 'string' ? m.ref : '')
  if (!name) return ''
  const here = hereNow(name), file = !here && m.from === 'draft' && typeof m.file === 'string' ? among.find((f) => isAgentFile(f) && f.name === m.file) : null
  const where = here ? (here.onTask ? 'Comes for a task' : 'Lives here') : m.from === 'site' && ref ? 'On evoflock.com' : m.from === 'draft' ? 'Draft, not awake yet' : m.from === 'new' ? 'New, for this work' : 'Not here'
  return html`<li key=${name}><span class=${here ? 'tmp' : 'tmp dfp'} aria-hidden="true">${here ? creature(here, 40) : m.from === 'new' ? creature({ id: 0 }, 40, { colour: '#B7D36A', awake: true }) : creature({ id: 0 }, 40, { colour: GONE, awake: false })}</span><span class="tmw"><b>${name}</b><span class="dft">${where}</span><span class="sm">${does}</span></span>
${!here && m.from === 'site' && ref ? html`<a class="btn" href=${href('agent', { sub: [`@${ref[1]}`, ref[2]] })}>Look at it</a>` : !here && m.from === 'draft' ? file ? html`<button type="button" class="btn" onclick=${() => wakeFile(file)}>Wake ${name}</button>` : html`<span class="sm tmn">Wake it on its card here.</span>` : ''}</li>`
}

/** The yes to a team, as the tool propose_team asks for it. */
const GO_ON = 'Go on with this team'
/** Starts those of a team that are to be somebody new, before its agent hears of the yes: empty ones, here for this work alone.
 *  `files`: what stood beside the question; nothing is done for any other answer. */
export async function startNew(files, answer) {
  const f = answer === GO_ON && (files ?? []).find(isTeamFile)
  if (!f) return
  const v = known.get(f.id) ?? await jsonIn(f.id), there = new Set(living().map((c) => nameOf(c).toLowerCase()))
  const l = (v?.format === 'evoflock-team' && Array.isArray(v.members) ? v.members : []).slice(0, 12).filter((m) => m?.from === 'new').map((m) => ({ name: line(m.name, 60), does: line(m.does, 200) })).filter((m) => m.name && m.does && !there.has(m.name.toLowerCase()))
  if (!l.length) return
  const [{ usual }, { models }] = await Promise.all([import('../pages/birth.js'), get('/models')]), m = usual(models)
  if (!m) throw new Error('Connect a model first, under Models. The new ones need something to think with.')
  for (const x of l) {
    await post('/creatures', { runtime: 'container', mode: 'with', lifespanDays: null, boards: 'none', name: x.name, temp: x.does.length > 80 ? `${x.does.slice(0, 79).trim()}…` : x.does, firstMessage: `You are here for one piece of work, as part of a team. Your part: ${x.does}\nWhoever leads the team gives you the work. Wait for that.`, ...(m.id === 'claude' ? {} : { model: m.id, limit: m.money ? { kind: 'money', day: null, week: null } : { kind: 'time', minutesPerDay: 240 } }) })
    await refresh()
  }
}

/** `plain`: what is shown for a file that turns out to be something else. */
export function teamCard(f, plain, among = []) {
  if (!known.has(f.id)) void look(f)
  const v = known.get(f.id)
  if (!v) return plain
  const rows = v.members.slice(0, 12).map((m) => member(m, among)).filter(Boolean)
  if (!rows.length) return plain
  const away = v.members.slice(0, 12).filter((m) => ['draft', 'site'].includes(m?.from) && line(m.name, 60) && !hereNow(line(m.name, 60))).length
  return html`<article class="dfc tmc" aria-label="A team that is proposed"><div class="dfh"><b>The team</b><span class="dft">${rows.length === 1 ? 'One agent' : `${rows.length} agents`}${away ? `, ${away} not here yet` : ''}</span></div><ul>${rows}</ul></article>`
}
