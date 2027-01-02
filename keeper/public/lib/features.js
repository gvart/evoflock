// What of the app the person wants to see: seven features with a switch each. One that is off is only hidden: its pages say so
// and offer to switch it on, nothing of it is deleted, and what runs goes on. The house keeps the choice, for every device.
import { get, post } from './api.js'
import { house } from './house.js'

/** [{id, name, line, where it shows, icon}] in the order they are listed. */
export const FEATURES = [
  { id: 'breed', name: 'Breeding', line: 'Mix two agents into a new one, and see the family.', where: 'In the Lab, and on Agents', icon: 'M6 2.500c0 5 8 5 8 10v5M14 2.500c0 5-8 5-8 10v5M7.500 5h5M7.500 15h5' },
  { id: 'auto', name: 'Automatic jobs', line: 'Jobs that start by themselves: at a time, by e-mail, by an event.', where: 'Under Everything', icon: 'M10 3a7 7 0 1 0 .1 0M10 6v4l3 2' },
  { id: 'team', name: 'Team projects', line: 'Several agents share one job, with a plan first.', where: 'Projects, in the menu', icon: 'M6 7a2.300 2.300 0 1 0 .1 0M14 7a2.300 2.300 0 1 0 .1 0M10 14a2.300 2.300 0 1 0 .1 0' },
  { id: 'talk', name: 'Talk', line: 'Rooms where you and your agents write to each other.', where: 'In every project and agent', icon: 'talk' },
  { id: 'white', name: 'Whiteboards', line: 'Boards to sketch and plan on, together with agents.', where: 'In every project and agent', icon: 'M3 4h14v10H3zM7 17l1.500-3M13 17l-1.500-3M7 8h4M7 11h2.500' },
  { id: 'mind', name: 'Story and mind', line: 'Each agent’s days, memories and beliefs.', where: 'Under each agent', icon: 'M5 3h7l3 3v11H5zM12 3v3h3M8 10h4M8 13h3' },
  { id: 'lab', name: 'Lab', line: 'Tests, practice, benchmarks and experiments.', where: 'The flask at the top right', icon: 'lab' },
]
const ALL = FEATURES.map((f) => f.id)
/** The three starts: what each switches on. Breeding is in every one: it is what only Evoflock has. */
export const SETS = [
  { id: 'work', name: 'Get work done', line: 'One or two agents that do jobs for you.', has: ['breed', 'auto'] },
  { id: 'team', name: 'Build a team', line: 'A few agents that share projects and talk.', has: ['breed', 'auto', 'team', 'talk', 'white', 'mind'] },
  { id: 'lab', name: 'Breed and test', line: 'Mix agents, test them, keep the best.', has: ALL },
]
const tidy = (l) => ALL.filter((x) => l.includes(x))
/** The features that are on, in their order. A house where nobody chose has all of them. */
export const features = () => (Array.isArray(house.setup?.features) ? tidy(house.setup.features) : ALL)
export const has = (id) => features().includes(id)
/** The start that switches on exactly this list, or null when it is a choice of the person's own. */
export const setOf = (l = features()) => SETS.find((s) => s.has.length === l.length && s.has.every((x) => l.includes(x))) ?? null

// the pages of each feature. A project's page is always there: one agent makes projects of big requests too, without a team. Mixing and the family are reached from the Lab's page too, so that page stays while one of the two is on
const PAGES = {
  breed: ['mix', 'newborn', 'family', 'breed'], auto: ['starts'], talk: ['talk', 'talks', 'boards', 'sent'], white: ['whiteboards'],
  mind: ['story', 'wake', 'said', 'mind', 'beliefs', 'memories'], lab: ['tests', 'benchmarks', 'train', 'experiments', 'village', 'practice'],
}
const OF = new Map(Object.entries(PAGES).flatMap(([f, l]) => l.map((p) => [p, f])))
/** The feature a page belongs to when that one is switched off, as one of FEATURES; null when the page is to be seen. */
export function hiddenBy(page) {
  const f = page === 'lab' || page === 'lab-now' ? (has('lab') || has('breed') ? null : 'lab') : OF.get(page)
  return f && !has(f) ? FEATURES.find((x) => x.id === f) : null
}

const listeners = new Set()
export const onFeatures = (fn) => { listeners.add(fn); return () => listeners.delete(fn) }
/** What another window or device chose meanwhile is taken over: a page that stays open does not ask for it by itself. */
export async function askSetup() {
  const was = JSON.stringify(house.setup), now = await get('/setup').catch(() => null)
  if (!now || !house.setup || JSON.stringify(now) === was || JSON.stringify(house.setup) !== was) return
  house.setup = now
  for (const fn of listeners) fn()
}
/** Keeps a list in which each can be switched on or off: shown at once, and saved one after another. Of what was chosen here only the
 *  difference to what was seen here is put onto what the house has now, so nothing chosen in another window is undone; `whole`:
 *  exactly this list. When it fails it is as it was, and this throws. */
let turn = Promise.resolve(), newest = 0
async function keep(key, seen, to, now, whole = false) {
  const mine = ++newest, was = house.setup?.[key] ?? null
  const show = (v) => { if (house.setup) house.setup[key] = v; for (const fn of listeners) fn() }
  show(to)
  const save = turn.then(async () => {
    const has = whole ? null : now(await get('/setup')), list = whole ? to : [...has.filter((x) => to.includes(x) || !seen.includes(x)), ...to.filter((x) => !seen.includes(x) && !has.includes(x))]
    await post('/setup', { step: key, data: { [key]: list } })
    if (mine === newest && list.length + to.length !== 2 * list.filter((x) => to.includes(x)).length) show(list)
  })
  turn = save.catch(() => {})
  try { await save } catch (err) { show(was); throw err }
}
export const saveFeatures = (l, whole = false) => keep('features', features(), tidy(l), (s) => s.features ?? ALL, whole)

// ---- tickets in chats: a card under a message that names one, # to find one, the strip above a project's chat. On until switched off
export const ticketsInChats = () => house.setup?.ticketCards !== false
/** Shows this choice at once, and has the house keep it. When that fails it is as it was, and this throws. */
export async function saveTicketCards(on) {
  const was = ticketsInChats(), show = (v) => { if (house.setup) house.setup.ticketCards = v; for (const fn of listeners) fn() }
  show(on)
  try { await post('/setup', { step: 'tickets', data: { ticketCards: on } }) } catch (err) { show(was); throw err }
}

// ---- talks between agents, in which the person said nothing: among the others only when they want to see them
export const agentTalks = () => house.setup?.agentTalks === true
/** Shows this choice at once, and has the house keep it. When that fails it is as it was, and this throws. */
export async function saveAgentTalks(on) {
  const was = agentTalks(), show = (v) => { if (house.setup) house.setup.agentTalks = v; for (const fn of listeners) fn() }
  show(on)
  try { await post('/setup', { step: 'talks', data: { agentTalks: on } }) } catch (err) { show(was); throw err }
}

// ---- what is still being tried. Each is off until the person switches it on, for every device; agents are offered only what is on
/** [{id, name, facts: [[what, words]]}] in the order they are listed. */
export const EXPERIMENTS = [
  { id: 'panels', name: 'Agents build their own controls in the chat', facts: [
    ['What it adds', 'A picker, a small tool or a live view an agent makes for one question, when the app’s cards are not enough'],
    ['Where it runs', 'In a closed frame: no internet, nothing of your app or home'],
    ['What comes back', 'What you choose, as your line in the chat'],
    ['While it works', 'A view it feeds can stay over the writing field, only to look at'],
  ] },
]
const CAN_TRY = EXPERIMENTS.map((x) => x.id)
/** The experimental features that are on. */
export const trying = () => (Array.isArray(house.setup?.experimental) ? CAN_TRY.filter((x) => house.setup.experimental.includes(x)) : [])
export const tries = (id) => trying().includes(id)
export const saveTrying = (l) => keep('experimental', trying(), CAN_TRY.filter((x) => l.includes(x)), (s) => s.experimental ?? [])
