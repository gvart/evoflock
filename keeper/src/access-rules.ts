/** Access, as AWS IAM has it: a policy is a list of rules, and a rule says yes, ask first or never to some acts with some
 *  things. This file only decides; it keeps nothing, so that the helper, the board and the relay can all use it.
 *  A never wins over everything, then ask first, then yes. What no rule speaks of is not allowed. */
export const ACTIONS = {
  /** on a board it is on; `found` and `join` are about boards it is not on yet */
  board: ['read', 'post', 'found', 'join', 'invite', 'change'],
  /** in a room of Talk it is in */
  chat: ['read', 'write', 'files'],
  /** on a whiteboard it is on; `found` is making a new one, `manage` is bringing others, saying what they may do, renaming and closing it */
  whiteboard: ['read', 'write', 'comment', 'found', 'manage'],
  /** with a connection it was given: `act` is all that does more than look */
  connection: ['look', 'act'],
  /** for itself: the model it thinks with. An agent that `agent:*` names is also the one that has the rule, so this is no act of `agent` */
  self: ['model'],
  /** what one does for or to another, as roles.ts has it */
  agent: ['how', 'story', 'thoughts', 'talks', 'remind', 'wake', 'pause', 'rest', 'stop', 'limits', 'room', 'energy', 'restart', 'model', 'computer', 'join', 'board', 'connection', 'save', 'back', 'born', 'breed', 'copy', 'end'],
  /** a project of a team, begun by an agent that leads it. Nothing speaks of it before the person was asked */
  work: ['start'],
  /** a test, a benchmark or practice of the lab, taken by itself. Asked for one by one. `prepare`: writing the words for the page of a draft of its own, which its person reads and publishes */
  lab: ['take', 'train', 'prepare'],
  /** packages of npm and PyPI that the home fetches for an agent without the internet */
  home: ['packages'],
} as const
export type Service = keyof typeof ACTIONS
export const SERVICES = Object.keys(ACTIONS) as Service[]
/** What a thing of each service is called in a rule: `board:12`, `room:3`, `connection:c1a2b3c4`, `agent:2`, `group:g1a2b3c4d`,
 *  and `maker:2` for every agent that agent 2 made. */
export const THINGS: Record<Service, readonly string[]> = { board: ['board'], chat: ['room'], whiteboard: ['whiteboard'], connection: ['connection'], self: ['model'], agent: ['agent', 'group', 'maker'], work: ['work'], lab: ['lab'], home: ['home'] }
export type Effect = 'allow' | 'ask' | 'deny'
export type Rule = { effect: Effect; /** acts, as `board:post`, `chat:*` or `*` */ do: string[]; /** things, as `board:12`, `room:*` or `*` */ on: string[] }
/** A rule and where it comes from. */
export type Sourced = Rule & { policy: string; name: string; /** which rule of it, from 1 */ n: number; /** the group it came with */ group?: string }
export type Decision = { effect: Effect | 'none'; by?: Pick<Sourced, 'policy' | 'name' | 'n' | 'group'> }

const ACT = /^(\*|(board|chat|whiteboard|connection|self|agent|work|lab|home):(\*|[a-z]{1,20}))$/, THING = /^(\*|(board|room|whiteboard|connection|model|agent|group|maker|work|lab|home):(\*|[a-z0-9]{1,40}))$/
export const isAct = (v: unknown): v is string => typeof v === 'string' && ACT.test(v) && (v === '*' || v.endsWith(':*') || (ACTIONS[v.split(':')[0] as Service] as readonly string[]).includes(v.split(':')[1]!))
export const isThing = (v: unknown): v is string => typeof v === 'string' && THING.test(v)
const fits = (pattern: string, name: string) => pattern === '*' || pattern === name || (pattern.endsWith(':*') && name.startsWith(pattern.slice(0, -1)))
/** Whether a rule speaks of this act with this thing. `names`: all that the thing is called, as an agent is also its groups. */
export const speaksOf = (r: Rule, act: string, names: readonly string[]) => r.do.some((p) => fits(p, act)) && r.on.some((p) => names.some((n) => fits(p, n)))
const RANK: Record<Effect, number> = { deny: 3, ask: 2, allow: 1 }

/** How closely a rule names the thing: itself (2), all of its kind (1), everything (0); -1 when it does not speak of it. */
function closeness(r: Rule, act: string, names: readonly string[]): number {
  if (!r.do.some((p) => fits(p, act))) return -1
  let best = -1
  for (const p of r.on) if (names.some((n) => fits(p, n))) best = Math.max(best, p === '*' ? 0 : p.endsWith(':*') ? 1 : 2)
  return best
}
/** What the rules say of one act with one thing. What names the thing itself counts before what speaks of all of its kind,
 *  so one board can be set apart from "every board"; among rules that name it equally closely a never wins, then ask first. */
export function decide(rules: readonly Sourced[], act: string, names: readonly string[]): Decision {
  let best: Sourced | undefined, at = -1
  for (const r of rules) {
    const c = closeness(r, act, names)
    if (c >= 0 && (c > at || (c === at && RANK[r.effect] > RANK[best!.effect]))) { best = r; at = c }
  }
  return best ? { effect: best.effect, by: { policy: best.policy, name: best.name, n: best.n, ...(best.group === undefined ? {} : { group: best.group }) } } : { effect: 'none' }
}
/** Only the rules that can speak of a service: what the board or the relay needs of them. */
export const rulesAbout = <T extends Rule>(rules: readonly T[], service: Service): T[] => rules.filter((r) => r.do.some((p) => p === '*' || p.startsWith(`${service}:`)))


// ---- what one may do on a single whiteboard: each level holds the ones before it
export const WB_LEVELS = ['look', 'comment', 'edit', 'manage'] as const
/** 0 look, 1 comment, 2 edit, 3 manage */
export type WbLevel = 0 | 1 | 2 | 3
export const isWbLevel = (v: unknown): v is WbLevel => v === 0 || v === 1 || v === 2 || v === 3
/** The level an act on a whiteboard needs. Making a new one needs none. */
export const WB_NEEDS: Readonly<Record<string, WbLevel>> = { read: 0, comment: 1, write: 2, manage: 3 }
/** A level as rules: what lies above it is never done on that whiteboard. What lies within it stays as the square says. */
export function rulesOfLevel(board: number, level: WbLevel): Rule[] {
  const above = Object.keys(WB_NEEDS).filter((a) => WB_NEEDS[a]! > level)
  return above.length ? [{ effect: 'deny', do: above.map((a) => `whiteboard:${a}`), on: [`whiteboard:${board}`] }] : []
}

// ---- the grid of the Access page: one square for each of boards, Talk, whiteboards, connections and its own model
export type Tri = 'yes' | 'ask' | 'no'
/** One square: what holds for all, and the ones set apart, by their id. */
export type Cell = { all: Tri; items?: Record<string, Tri> }
export const COLS = { boards: { service: 'board', thing: 'board', free: ['read'] }, talk: { service: 'chat', thing: 'room', free: ['read'] }, whiteboards: { service: 'whiteboard', thing: 'whiteboard', free: ['read'] }, connections: { service: 'connection', thing: 'connection', free: ['look'] }, model: { service: 'self', thing: 'model', free: [] } } as const
export type Col = keyof typeof COLS
/** The rules that one square comes to. Asking first is for what changes something: only reading or looking goes on. */
export function rulesOfCell(col: Col, cell: Cell): Rule[] {
  const { service, thing, free } = COLS[col]
  const of = (v: Tri, on: string[]): Rule[] => (v === 'yes' ? [{ effect: 'allow', do: [`${service}:*`], on }] : v === 'no' ? [{ effect: 'deny', do: [`${service}:*`], on }]
    : [...(free.length ? [{ effect: 'allow' as const, do: free.map((a) => `${service}:${a}`), on }] : []), { effect: 'ask', do: (ACTIONS[service] as readonly string[]).filter((a) => !(free as readonly string[]).includes(a)).map((a) => `${service}:${a}`), on }])
  // for all: as wide as a rule can speak, so that a policy written as text counts beside it and the stricter of the two holds
  const out = of(cell.all, ['*'])
  for (const v of ['yes', 'ask', 'no'] as const) {
    const ids = Object.keys(cell.items ?? {}).filter((id) => cell.items![id] === v && v !== cell.all).sort()
    for (let i = 0; i < ids.length; i += 40) out.push(...of(v, ids.slice(i, i + 40).map((id) => `${thing}:${id}`)))
  }
  return out
}
