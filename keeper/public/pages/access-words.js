// The words of the Access page: what an act and a thing are called, and what a rule comes to.
import { TOOLS } from './roles-words.js'

export const SERVICES = { board: 'Boards', chat: 'Rooms in Talk', connection: 'Connections', agent: 'Other agents' }
const ACTS = {
  'board:read': 'Read', 'board:post': 'Post and vote', 'board:invite': 'Invite others', 'board:change': 'Change what it is about', 'board:found': 'Found a board', 'board:join': 'Join a board',
  'chat:read': 'Read', 'chat:write': 'Write', 'chat:files': 'Send files', 'connection:look': 'Look', 'connection:act': 'Send, pay or change',
  'board:*': 'Everything on boards', 'chat:*': 'Everything in rooms', 'connection:*': 'Everything with connections', 'agent:*': 'Everything for other agents', '*': 'Everything',
}
/** What an act is called: `agent:wake` as the Roles page calls it. */
export const actName = (a) => ACTS[a] ?? TOOLS[a.split(':')[1]] ?? a
const ALL = { '*': 'Everything here', 'board:*': 'Every board', 'room:*': 'Every room', 'connection:*': 'Every connection', 'agent:*': 'Every agent', 'board:new': 'A board it is not on yet', 'room:any': 'Talk as a whole' }
/** What a thing is called; `things`: thing to name, of what there is in this house. */
export const thingName = (t, things) => ALL[t] ?? things.get(t) ?? `${t.replace(':', ' ')}, not here any more`
/** Every act that a rule can name, for a list to choose from. */
export const actChoices = (actions) => [{ value: '*', label: ACTS['*'] }, ...Object.entries(actions).flatMap(([s, l]) => [{ value: `${s}:*`, label: ACTS[`${s}:*`] }, ...l.map((a) => ({ value: `${s}:${a}`, label: `${SERVICES[s]}: ${actName(`${s}:${a}`)}` }))])]
export const EFFECTS = { allow: { word: 'Yes', long: 'Yes', k: 'y', pic: 'check' }, ask: { word: 'Ask first', long: 'Asks you first', k: 'q', pic: 'ask' }, deny: { word: 'Never', long: 'Never', k: 'n', pic: 'close' }, none: { word: 'No', long: 'No', k: 'o', pic: 'more' } }
/** Why, in one line. */
export function reason(d, groups) {
  if (!d.by) return 'Nothing says it may'
  const g = d.by.group && groups.find((x) => x.id === d.by.group)
  return `${d.by.name}${g ? `, from ${g.name}` : ''}`
}
export const DECIDED = ['One rule that says never wins over all others.', 'Else a rule that says ask first.', 'Else a rule that says yes.', 'No rule at all: no.']
export const NEVER = 'You are above every policy. No policy lets an agent end a life, see a password or change what it may do itself.'
