// The words for what a role may do, and for what was done.
export const TOOLS = { how: 'See how they are', remind: 'Send a reminder', wake: 'Wake one early', pause: 'Pause one, or let it go on', rest: 'Send one to rest', energy: 'Give more energy for a day', restart: 'Restart one that is stuck', save: 'Save a version of one' }
export const PARTS = [[['Look', ['how']], ['Keep on track', ['remind', 'wake', 'pause', 'rest']]], [['Support', ['energy', 'restart']], ['Versions', ['save']]]]
/** What no role can do: there is no tool for it. */
export const NEVER = 'No role can end a life, see a password, change its own rights or give a role to others. Only you can.'

const DID = { how: (t) => `looked how ${t} is`, remind: (t) => `reminded ${t}`, wake: (t) => `woke ${t}`, pause: (t, a) => (a.off ? `let ${t} go on` : `paused ${t}`), rest: (t) => `sent ${t} to rest`, energy: (t, a) => `gave ${t} ${a.percent}% more energy`, restart: (t) => `restarted ${t}`, save: (t) => `saved a version of ${t}` }
const DO = { how: (t) => `see how ${t} is`, remind: (t) => `remind ${t}`, wake: (t) => `wake ${t}`, pause: (t, a) => (a.off ? `let ${t} go on` : `pause ${t}`), rest: (t) => `send ${t} to rest`, energy: (t, a) => `give ${t} ${a.percent}% more energy`, restart: (t) => `restart ${t}`, save: (t) => `save a version of ${t}` }
const up = (s) => s.charAt(0).toUpperCase() + s.slice(1)
export const targetOf = (a) => a.target?.name ?? (a.target ? `creature ${a.target.id}` : 'somebody')
/** One line of the log. */
export function sentence(a) {
  const t = targetOf(a), did = DID[a.tool]?.(t, a) ?? a.tool, todo = DO[a.tool]?.(t, a) ?? a.tool
  return { waiting: `Wants to ${todo}`, running: up(did), done: up(did), failed: `Could not ${todo}`, no: `You said no: ${todo}`, gone: `Wanted to ${todo}`, undone: `${up(did)}, taken back` }[a.state] ?? up(did)
}
/** What is known beside it. */
export function more(a, at) {
  return [a.words && `“${a.words}”`, a.why, a.state === 'failed' || a.state === 'no' || a.state === 'gone' ? a.say && up(a.say) : a.say, a.asked && a.answeredAt && (a.state === 'no' ? `You answered at ${at(a.answeredAt)}. It won’t ask again today.` : a.state !== 'gone' ? `You said yes at ${at(a.answeredAt)}.` : '')].filter(Boolean)
}
