/** Access, as AWS IAM has it: a policy is a list of rules, and a rule says yes, ask first or never to some acts with some
 *  things. This file only decides; it keeps nothing, so that the helper, the board and the relay can all use it.
 *  A never wins over everything, then ask first, then yes. What no rule speaks of is not allowed. */
export const ACTIONS = {
  /** on a board it is on; `found` and `join` are about boards it is not on yet */
  board: ['read', 'post', 'found', 'join', 'invite', 'change'],
  /** in a room of Talk it is in */
  chat: ['read', 'write', 'files'],
  /** with a connection it was given: `act` is all that does more than look */
  connection: ['look', 'act'],
  /** what one does for or to another, as roles.ts has it */
  agent: ['how', 'story', 'thoughts', 'talks', 'remind', 'wake', 'pause', 'rest', 'stop', 'limits', 'room', 'energy', 'restart', 'model', 'computer', 'join', 'board', 'connection', 'save', 'back', 'born'],
} as const
export type Service = keyof typeof ACTIONS
export const SERVICES = Object.keys(ACTIONS) as Service[]
/** What a thing of each service is called in a rule: `board:12`, `room:3`, `connection:c1a2b3c4`, `agent:2`, `group:g1a2b3c4d`. */
export const THINGS: Record<Service, readonly string[]> = { board: ['board'], chat: ['room'], connection: ['connection'], agent: ['agent', 'group'] }
export type Effect = 'allow' | 'ask' | 'deny'
export type Rule = { effect: Effect; /** acts, as `board:post`, `chat:*` or `*` */ do: string[]; /** things, as `board:12`, `room:*` or `*` */ on: string[] }
/** A rule and where it comes from. */
export type Sourced = Rule & { policy: string; name: string; /** which rule of it, from 1 */ n: number; /** the group it came with */ group?: string }
export type Decision = { effect: Effect | 'none'; by?: Pick<Sourced, 'policy' | 'name' | 'n' | 'group'> }

const ACT = /^(\*|(board|chat|connection|agent):(\*|[a-z]{1,20}))$/, THING = /^(\*|(board|room|connection|agent|group):(\*|[a-z0-9]{1,40}))$/
export const isAct = (v: unknown): v is string => typeof v === 'string' && ACT.test(v) && (v === '*' || v.endsWith(':*') || (ACTIONS[v.split(':')[0] as Service] as readonly string[]).includes(v.split(':')[1]!))
export const isThing = (v: unknown): v is string => typeof v === 'string' && THING.test(v)
const fits = (pattern: string, name: string) => pattern === '*' || pattern === name || (pattern.endsWith(':*') && name.startsWith(pattern.slice(0, -1)))
/** Whether a rule speaks of this act with this thing. `names`: all that the thing is called, as an agent is also its groups. */
export const speaksOf = (r: Rule, act: string, names: readonly string[]) => r.do.some((p) => fits(p, act)) && r.on.some((p) => names.some((n) => fits(p, n)))
const RANK: Record<Effect, number> = { deny: 3, ask: 2, allow: 1 }

/** What the rules say of one act with one thing. */
export function decide(rules: readonly Sourced[], act: string, names: readonly string[]): Decision {
  let best: Sourced | undefined
  for (const r of rules) if (speaksOf(r, act, names) && (!best || RANK[r.effect] > RANK[best.effect])) best = r
  return best ? { effect: best.effect, by: { policy: best.policy, name: best.name, n: best.n, ...(best.group === undefined ? {} : { group: best.group }) } } : { effect: 'none' }
}
/** Only the rules that can speak of a service: what the board or the relay needs of them. */
export const rulesAbout = <T extends Rule>(rules: readonly T[], service: Service): T[] => rules.filter((r) => r.do.some((p) => p === '*' || p.startsWith(`${service}:`)))
