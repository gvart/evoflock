// The words for what a helper may do, and for what was done.
export const TOOLS = {
  how: 'See how they are', story: 'Read their story and what they made', thoughts: 'Read their thoughts and memories', talks: 'Read their talks',
  remind: 'Send a reminder', wake: 'Wake one early', pause: 'Pause one, or let it go on', rest: 'Send one to rest', stop: 'Stop one at once', limits: 'Change how much one may use',
  room: 'Give more room for files', energy: 'Give more energy for a day', restart: 'Restart one that is stuck', model: 'Let one think with another model', computer: 'Restart this computer',
  join: 'Bring one into a room', board: 'Close a board', connection: 'Give one a connection',
  save: 'Save a version of one', back: 'Take one back to a version', born: 'Wake someone new',
  breed: 'Make a child of two', copy: 'Make a copy of one', end: 'End a life',
}
export const PARTS = [
  [['Look', ['how', 'story', 'thoughts', 'talks']], ['Keep on track', ['remind', 'wake', 'pause', 'rest', 'stop', 'limits']]],
  [['Support', ['room', 'energy', 'restart', 'model', 'computer']], ['Together', ['join', 'board', 'connection']], ['Versions', ['save', 'back']], ['Lives', ['born', 'breed', 'copy', 'end']]],
]
/** The same in five parts, as the levels of the Access page have them (access.ts): [key, name, line, tools]. */
export const FIVE = [
  ['see', 'See', 'How they are, their story and thoughts', ['how', 'story', 'thoughts', 'talks']],
  ['help', 'Help', 'Wake, remind, rest, pause, more energy', ['remind', 'wake', 'pause', 'rest', 'stop', 'restart', 'energy', 'save', 'join', 'room']],
  ['run', 'Run', 'Limits, model, connections, versions', ['limits', 'model', 'connection', 'back', 'board', 'computer']],
  ['make', 'Make new agents', 'New ones, children of two, copies', ['born', 'breed', 'copy']],
  ['end', 'End a life', 'It cannot be undone', ['end']],
]
/** Those that give something, for which "at most" counts. */
export const GIVES = ['energy', 'limits', 'room', 'model', 'born']
/** What no helper can do: there is no tool for it. */
export const NEVER = 'No helper can see a password, change its own rights or make another one a helper. Only you can.'

const much = (a) => `${Math.abs(a.percent)}% ${a.percent < 0 ? 'less' : 'more'}`
const DID = { own: (_t, a) => `chose to think with ${a.named}`, how: (t) => `looked how ${t} is`, remind: (t) => `reminded ${t}`, wake: (t) => `woke ${t}`, pause: (t, a) => (a.off ? `let ${t} go on` : `paused ${t}`), rest: (t) => `sent ${t} to rest`, energy: (t, a) => `gave ${t} ${a.percent}% more energy`, restart: (t) => `restarted ${t}`, save: (t) => `saved a version of ${t}`,
  story: (t) => `read the story of ${t}`, thoughts: (t) => `read the thoughts of ${t}`, talks: (t) => `read the talks of ${t}`, stop: (t) => `stopped ${t} at once`, limits: (t, a) => `let ${t} use ${much(a)} each day`, room: (t, a) => `gave ${t} ${a.percent}% more room for files`,
  model: (t, a) => `let ${t} think with ${a.named}`, computer: () => 'restarted this computer', join: (t, a) => `brought ${t} into ${a.named}`, board: (_t, a) => `closed the board ${a.named}`, connection: (t, a) => `gave ${t} the connection ${a.named}`,
  back: (t, a) => `took ${t} back to ${a.named}`, born: (_t, a) => `woke ${a.target?.name ?? 'someone new'}`,
  breed: (t, a) => `made a child of ${t} and ${a.named}`, copy: (t) => `made a copy of ${t}`, end: (t) => `ended the life of ${t}` }
const DO = { own: (_t, a) => `think with ${a.named}`, how: (t) => `see how ${t} is`, remind: (t) => `remind ${t}`, wake: (t) => `wake ${t}`, pause: (t, a) => (a.off ? `let ${t} go on` : `pause ${t}`), rest: (t) => `send ${t} to rest`, energy: (t, a) => `give ${t} ${a.percent}% more energy`, restart: (t) => `restart ${t}`, save: (t) => `save a version of ${t}`,
  story: (t) => `read the story of ${t}`, thoughts: (t) => `read the thoughts of ${t}`, talks: (t) => `read the talks of ${t}`, stop: (t) => `stop ${t} at once`, limits: (t, a) => `let ${t} use ${much(a)} each day`, room: (t, a) => `give ${t} ${a.percent}% more room for files`,
  model: (t, a) => `let ${t} think with ${a.named}`, computer: () => 'restart this computer', join: (t, a) => `bring ${t} into ${a.named}`, board: (_t, a) => `close the board ${a.named}`, connection: (t, a) => `give ${t} the connection ${a.named}`,
  back: (t, a) => `take ${t} back to ${a.named}`, born: () => 'wake someone new',
  breed: (t, a) => `make a child of ${t} and ${a.named}`, copy: (t) => `make a copy of ${t}`, end: (t) => `end the life of ${t}` }
const up = (s) => s.charAt(0).toUpperCase() + s.slice(1)
export const targetOf = (a) => a.target?.name ?? (a.target ? `agent ${a.target.id}` : 'somebody')
/** One line of the log. */
export function sentence(a) {
  const t = targetOf(a), did = DID[a.tool]?.(t, a) ?? a.tool, todo = DO[a.tool]?.(t, a) ?? a.tool
  return { waiting: `Wants to ${todo}`, running: up(did), done: up(did), failed: `Could not ${todo}`, no: `You said no: ${todo}`, gone: `Wanted to ${todo}`, undone: `${up(did)}, taken back` }[a.state] ?? up(did)
}
/** What is known beside it. */
export function more(a, at) {
  return [a.words && `“${a.words}”`, a.why, a.state === 'failed' || a.state === 'no' || a.state === 'gone' ? a.say && up(a.say) : a.say, a.asked && a.answeredAt && (a.state === 'no' ? `You answered at ${at(a.answeredAt)}. It won’t ask again today.` : a.state !== 'gone' ? `You said yes at ${at(a.answeredAt)}.` : '')].filter(Boolean)
}
