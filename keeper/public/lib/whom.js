// Who will answer what is in the box of a room with several agents, said before it is sent: the line over the box of Talk and of the small chat.
import { chat, draftOf } from './chat.js'
import { byId, nameOf } from './house.js'
import { html } from './view.js'
import { whoAnswers } from './who-answers.js'

const list = (l) => (l.length < 2 ? l.join('') : `${l.slice(0, -1).join(', ')} and ${l.at(-1)}`)
const nameIn = (r, id) => r.members.find((m) => String(m.creature) === String(id))?.name || nameOf(byId(id)) || 'Someone'
/** The names of those some words are for, as the home kept it; '' for everyone, or for you. */
export const toWhom = (r, m) => (m.to?.length && r?.kind === 'room' ? list(m.to.map((id) => nameIn(r, id))) : '')
/** Whether one begins nothing now, by the same rule as the home's. */
const isOff = (id) => { const c = byId(id); return !!c && (!!c.paused || (c.reach?.why === 'stopped' && !c.onTask)) }
const whyOff = (r, ids) => { const l = list(ids.map((id) => nameIn(r, id))); return ids.every((id) => byId(id).paused) ? `${l} ${ids.length > 1 ? 'are' : 'is'} on pause` : `${l} ${ids.length > 1 ? 'do' : 'does'} not run` }
/** The line; '' where there is nobody to choose from, or the words are a command, a better wording, or for one alone. */
export function answersLine(r) {
  const d = draftOf(r.id)
  if (r.kind !== 'room' || r.closed || r.members.length < 2 || d.edit || d.only !== null || d.text.startsWith('/')) return ''
  const l = chat.words.get(r.id) ?? [], before = l.findLast((m) => m.kind === 'said' && !m.gone && !m.only)
  // by the names the home goes by: one without a name is a number there
  const { ids, why } = whoAnswers({ text: d.text, members: r.members.map((m) => ({ id: m.creature, name: m.name || `Agent ${m.creature}` })), lead: r.lead, last: before, answers: d.answers ? l.find((m) => m.id === d.answers) : null, off: r.members.map((m) => m.creature).filter(isOff), now: Date.now() })
  const names = ids.map((id) => nameIn(r, id)), off = ids.filter(isOff).map((id) => nameIn(r, id)), lead = r.members.find((m) => String(m.creature) === String(r.lead)) ?? r.members[0]
  // whose turn it would be, or whom one named, begins nothing now
  const but = why === 'for' ? `, as ${whyOff(r, [lead.creature])}` : off.length && ids.length === 1 ? (byId(ids[0]).paused ? ' once its pause is over' : ' once its program runs again') : off.length ? `, but ${whyOff(r, ids.filter(isOff))}` : ''
  return html`<p class="sm who1" key="who1" role="status">${why === 'all' ? html`<b>Everyone</b> answers, ${names.length} of them` : html`<b>${list(names)}</b> ${names.length > 1 ? 'answer' : 'answers'}`}${but}${why === 'all' || d.text.trim() ? '' : '. Name another one, or write @all'}</p>`
}
