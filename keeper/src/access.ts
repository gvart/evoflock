import { readWant } from './shared-packages.ts'
import { randomBytes } from 'node:crypto'
import { chmodSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { ACTIONS, COLS, decide, speaksOf, isAct, isThing, isWbLevel, rulesAbout, rulesOfCell, rulesOfLevel, type Cell, type Col, type Decision, type Effect, type Rule, type Sourced, type Tri, type WbLevel } from './access-rules.ts'
import { Refused } from './minds.ts'
import { PRESETS, STANDING, TOOLS, type Mode, type RoleTool, type Tool } from './roles.ts'

/** Who may reach what, as AWS IAM has it: policies are lists of rules, and a policy is given to an agent or to a group.
 *  Kept by the helper in one file; only the person changes it, so no agent can give itself anything. Being on a board, in a
 *  room or given a connection stays what it was: a policy says what one may do there. What a policy lets one do for other
 *  agents is done by roles.ts, with its log, its limits and its undo. Ending a life can be given, and asks first unless
 *  the person says otherwise. No policy can show a password: there is no act for it. */
export type Most = { /** the most energy it may give, in percent of one's own day */ percent: number; /** and in dollars a day for all together */ dollars: number }
export type Policy = { id: string; name: string; /** what it is for, in the person's words */ about: string; rules: Rule[]; /** for what it gives to other agents */ most?: Most }
type To = { creature: number; life: number } | { group: string }
type Given = { policy: string; to: To }
export type AccessAsk = { id: string; creature: number; life: number; act: string; /** as a rule names it */ thing: string; /** what the thing is called */ named: string; at: number; state: 'waiting' | 'done' | 'no' | 'gone'; answeredAt: number | null; say: string | null
  /** it asked to bring somebody onto a whiteboard: the person can also bring that one themselves, only to look */ bring?: { who: number; board: number }; /** a no to this one question alone: it may ask for the like again */ part?: true
  /** it asked for a permission itself: a yes makes a grant of it */ right?: Right; /** the rules let it do this already when it asked: it wants to do it more often */ more?: true }
/** What one asked for with ask_permission or propose_project. */
export type Right = { /** all the things it is for, as a rule names them */ on: string[]; /** how often; null: as often as others may in a day */ times: number | null; why: string
  /** the project it wants to start and lead: a yes starts this one */ project?: { name: string; about: string; team: number[]; /** in dollars */ most: number; /** who leads it, when not whoever asks */ lead?: number; /** what belongs to it: files of whoever asks */ files?: { id: string; name: string }[] }
  /** packages of npm and PyPI that the home would fetch for it. `each`: programs of somebody else lie in its home, so a yes is for these alone */ packages?: { npm?: string[]; python?: string[]; browser?: string[]; /** a language or a voice of voices.ts; which one it is, the person says with the yes */ voice?: string[]; each?: true }
  /** what it wants to take in the lab: a yes begins this one */ lab?: LabTake
  /** the yes holds until it is taken back */ always?: true; /** more acts for the same ones: its person wants to be asked less, and answers all of them at once */ also?: string[] }
/** A test, a benchmark or practice of the lab. `most`: in dollars, null where nothing is paid; `cost`: what the person reads about it. */
export type LabTake = { kind: 'test' | 'bench' | 'train'; test: string; times: number; model: string; most: number | null; cost: string }
/** What the person let one agent do because it asked: these acts with these things, for a day or until it is taken back. */
export type Grant = { id: string; creature: number; life: number; act: string; on: string[]; at: number; /** null: until it is taken back */ until: number | null
  /** how often: all in all for one of a day, else each day */ times: number | null; used: number[]; named: string; /** more acts that it allows for the same ones */ also?: string[] }
export type GrantView = Omit<Grant, 'life' | 'used'> & { /** of `times` */ did: number }
/** What one may do for the other agents: nothing, what the ready-made Watcher, Helper or Admin may, `full` (an admin that
 *  also makes, breeds and copies agents, and asks before it ends a life), or a level of the person's own, by its id. */
export type Level = string
export const PARTS = ['see', 'help', 'run', 'make', 'end'] as const
export type Part = (typeof PARTS)[number]
/** A level the person made: a name, and for each of the five parts yes, ask first or never. */
export type OwnLevel = { id: string; name: string; parts: Record<Part, Tri> }
/** Over whom a level counts: all others, only the ones it made itself, or one group. */
export type Over = 'all' | 'made' | { group: string }
type Made = { creature: number; life: number; by: number; byLife: number }
type Cells = Partial<Record<Col, Cell>> & { agents?: Level; over?: Over }
/** One row of the grid: what the person set for everyone, for a group or for one agent. What is not set follows the row above:
 *  an agent follows its groups, a group and an agent in no group follow everyone. */
type GridRow = { to: To; cells: Cells }
/** What one may do on one whiteboard: look, comment, edit or manage. Whoever is on one without this is as before there were levels. */
export type OnBoard = { creature: number; life: number; board: number; level: WbLevel }
type Kept = { v: 1; policies: Policy[]; given: Given[]; asks: AccessAsk[]; grid?: GridRow[]; levels?: OwnLevel[]; made?: Made[]; wb?: OnBoard[]; grants?: Grant[] }
export type SquareView = { /** set in this row itself */ own: boolean; /** whose setting counts: this row (`own`), a group by its id, `everyone`, or `start` when nobody set anything */ from: string; all?: Tri; items?: Record<string, Tri>; level?: Level; over?: Over; /** the rules it comes to */ rules: Rule[] }
export type GridView = { rows: { to: { creature: number } | { group: string }; alone?: true; cells: Record<Col | 'agents', SquareView> }[]; groups: GroupView[]; /** policies written as text that count as well */ policies: number; /** the person's own levels */ levels: OwnLevel[]; /** the levels on single whiteboards, of those who live now */ wb: { creature: number; board: number; level: WbLevel }[]; /** what single agents were allowed because they asked */ grants: GrantView[] }
export type GroupView = { id: string; name: string; members: number[] }
export type PolicyView = Policy & { /** it comes with the app and cannot be changed; a copy can */ builtin: boolean; given: { creatures: number[]; groups: string[] } }
export type AccessView = { policies: PolicyView[]; groups: GroupView[]; agents: { creature: number; policies: { id: string; name: string; group?: string }[] }[]; actions: typeof ACTIONS }
/** What the board is told about one agent: the rules that speak of boards and rooms, and what the person said yes to today. */
export type AccessOf = { rules: Sourced[]; yes: { act: string; thing: string }[]; /** its level on each whiteboard that has one, by the whiteboard's number */ levels?: Record<string, WbLevel> }
export type AccessAnswer = { grid?: GridView; view?: AccessView; id?: string; decision?: Decision & { /** a yes of the person holds for a day */ yes?: true }; of?: AccessOf; ask?: AccessAsk
  /** it may do that already */ already?: true; /** what one was allowed on its asking, and what it asked for in the last 7 days */ mine?: { grants: GrantView[]; asks: AccessAsk[] }; /** what was taken back */ grant?: GrantView
  /** what one's level on a whiteboard was before it was set: null when it had none */ was?: WbLevel | null
  /** for one whiteboard: each one's level there, when it has one, and whether changing it is allowed, asks first or is never done */ on?: { creature: number; level: WbLevel | null; write: Effect | 'none' }[]
  /** every rule that counts for one, a yes of the person that holds, and what each who lives here is called in a rule: the page shows what they come to */ all?: { rules: Sourced[]; yes: { act: string; thing: string }[]; names: Record<number, string[]> } }
export type AccessCommand = { do: 'access-list' } | { do: 'access-grid' } | { do: 'access-grid-set'; to: unknown; col: unknown; set: unknown } | { do: 'access-level-set'; id?: string; set: unknown } | { do: 'access-level-remove'; id: string } | { do: 'access-policy-add'; set: unknown } | { do: 'access-policy-change'; id: string; set: unknown } | { do: 'access-policy-remove'; id: string }
  | { do: 'access-give'; policy: string; to: unknown; give: unknown } | { do: 'access-check'; creature: number; act: unknown; thing: unknown } | { do: 'access-rules'; creature: number }
  /** from the board, about one that it knows by its token */ | { do: 'access-of'; creature: number } | { do: 'access-ask'; creature: number; act: unknown; thing: unknown; named: unknown; bring?: unknown }
  /** a level on one whiteboard; null: none any more. The whiteboards say who may give what */ | { do: 'access-wb-set'; creature: number; board: unknown; level: unknown } | { do: 'access-wb-on'; board: unknown; creatures: unknown }
  /** from an agent, for a permission of its own */ | { do: 'access-right-ask'; creature: number; act: unknown; on: unknown; named: unknown; times?: unknown; also?: unknown; why: unknown; project?: unknown; lab?: unknown; packages?: unknown } | { do: 'access-right-mine'; creature: number }
  /** counts one use of a grant for what is not done by a role; refused where there is none */ | { do: 'access-right-use'; creature: number; act: unknown; thing: unknown }
  /** from the person */ | { do: 'access-right-drop'; id: string } | { do: 'access-right-again'; id: string }
/** What this file needs of the house. */
export type AccessHost = {
  now(): number
  ids(): number[]
  /** who lives there; null when nobody does */
  life(id: number): { life: number; alone: boolean } | null
  /** the groups of roles.ts, with who lives in them now */
  groups(): GroupView[]
  /** whether that one looks after others too: what is done to it asks each time, unless the person allowed it for that one by name */ leads?(id: number): boolean
  /** after every change: the relay reads its part from the connections */
  changed?(): void
}

const bringOf = (v: unknown): { who: number; board: number } | null => { const b = v as { who?: unknown; board?: unknown } | null; return b && typeof b === 'object' && Number.isInteger(b.who) && Number.isInteger(b.board) && (b.who as number) > 0 && (b.board as number) > 0 ? { who: b.who as number, board: b.board as number } : null }
/** The group everybody here is in, also the newborn and those of paired computers. */
export const EVERYONE = 'everyone'
const DAY = 86_400_000, WAITS = 7 * DAY
const MAX_POLICIES = 100, MAX_RULES = 50, MAX_LIST = 40, MAX_WAITING = 20, MAX_ASKS = 500, MAX_GRANTS = 500, MAX_THINGS = 40, MAX_TIMES = 10
const fromTools = (tools: Record<RoleTool, Mode>): Rule[] => ([['alone', 'allow'], ['asks', 'ask']] as const).flatMap(([m, effect]) => {
  const l = TOOLS.filter((t) => tools[t] === m)
  return l.length ? [{ effect, do: l.map((t) => `agent:${t}`), on: ['agent:*'] }] : []
})
/** The ones that come with the app. `member` is what everybody could do before there were policies, and everybody has it
 *  until the person takes it away. The other three are the presets of roles, for all agents. */
export const BUILTIN: readonly Policy[] = [
  { id: 'member', name: 'Member', about: 'Reads and writes on the boards and in the rooms it is in, and uses the connections it was given.', rules: [{ effect: 'allow', do: ['board:*', 'chat:*', 'whiteboard:*', 'connection:*'], on: ['*'] }] },
  { id: 'watcher', name: 'Watcher', about: 'Sees how the others are and changes nothing.', rules: fromTools(PRESETS.watch), most: { percent: 0, dollars: 0 } },
  { id: 'helper', name: 'Helper', about: 'Wakes, reminds and pauses the others, and asks before a big step.', rules: fromTools(PRESETS.help), most: { percent: 20, dollars: 2 } },
  { id: 'admin', name: 'Admin', about: 'Manages the other agents. Reading thoughts and talks, giving a connection and waking someone new ask first.', rules: fromTools(PRESETS.all), most: { percent: 50, dollars: 5 } },
]
/** Before the person sets anything: as it was before there was any of this. Its own model is for the person to choose. */
const FIRST: Cells = { boards: { all: 'yes' }, talk: { all: 'yes' }, whiteboards: { all: 'yes' }, connections: { all: 'yes' }, model: { all: 'no' }, agents: 'no' }
const LEVELS: Record<string, string> = { look: 'watcher', help: 'helper', manage: 'admin' }
/** An admin that also makes, breeds and copies agents by itself, and asks before it ends a life. */
const FULL: Policy = { id: 'full', name: 'Full', about: 'Manages the other agents, and makes, breeds and copies agents. Ending a life asks first.', rules: fromTools({ ...PRESETS.all, born: 'alone', breed: 'alone', copy: 'alone', end: 'asks' }), most: { percent: 50, dollars: 5 } }
/** What each part of a level of one's own is made of. */
const PART_TOOLS: Record<Part, readonly RoleTool[]> = { see: ['how', 'story', 'thoughts', 'talks'], help: ['remind', 'wake', 'pause', 'rest', 'stop', 'restart', 'energy', 'save', 'join', 'room'], run: ['limits', 'model', 'connection', 'back', 'board', 'computer'], make: ['born', 'breed', 'copy'], end: ['end'] }
/** What is not done to one agent, so that "over whom" cannot speak of it. */
const FOR_HOUSE = ['agent:computer', 'agent:board', 'agent:born']
const MAX_LEVELS = 20
const ownPolicy = (l: OwnLevel): Policy => ({ id: l.id, name: l.name, about: '', most: l.parts.run !== 'no' ? { percent: 50, dollars: 5 } : l.parts.help !== 'no' || l.parts.make !== 'no' ? { percent: 20, dollars: 2 } : { percent: 0, dollars: 0 },
  rules: (['yes', 'ask'] as const).flatMap((v) => { const ts = PARTS.filter((p) => l.parts[p] === v).flatMap((p) => PART_TOOLS[p]); return ts.length ? [{ effect: v === 'yes' ? 'allow' as const : 'ask' as const, do: ts.map((t) => `agent:${t}`), on: ['agent:*'] }] : [] }) })
/** The rules of a level, for the ones it counts over. What is done for the house stays as it is. */
function scoped(rules: Rule[], over: Over | undefined, by: number): Rule[] {
  if (over === undefined || over === 'all') return rules
  const on = [over === 'made' ? `maker:${by}` : `group:${over.group}`]
  return rules.flatMap((r) => { const house = r.do.filter((d) => FOR_HOUSE.includes(d)), rest = r.do.filter((d) => !FOR_HOUSE.includes(d)); return [...(house.length ? [{ ...r, do: house }] : []), ...(rest.length ? [{ ...r, do: rest, on }] : [])] })
}
const START: Kept = { v: 1, policies: [], given: [], asks: [] }
const MAX_APART = 500, MAX_ON = 5000

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const only = (o: Record<string, unknown>, keys: string[]) => { const x = Object.keys(o).filter((k) => !keys.includes(k)); if (x.length) throw new Refused(400, `unexpected fields: ${x.join(', ')}`) }
const HIDDEN = /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069]+/g
const line = (v: unknown, what: string, max: number, empty = false): string => {
  const s = typeof v === 'string' ? v.replace(HIDDEN, ' ').replace(/\s+/g, ' ').trim() : ''
  if ((!s && !empty) || s.length > max || (typeof v !== 'string' && v !== undefined)) throw new Refused(400, `${what} must be ${empty ? 'up' : '1'} to ${max} characters`)
  return s
}
const listOf = (v: unknown, ok: (x: unknown) => x is string, what: string): string[] => {
  if (!Array.isArray(v) || !v.length || v.length > MAX_LIST || !v.every(ok)) throw new Refused(400, what)
  return [...new Set(v)]
}
function checkRule(v: unknown): Rule {
  if (!isObj(v)) throw new Refused(400, 'a rule must be an object')
  only(v, ['effect', 'do', 'on'])
  if (v.effect !== 'allow' && v.effect !== 'ask' && v.effect !== 'deny') throw new Refused(400, 'the effect of a rule is allow, ask or deny')
  return { effect: v.effect, do: listOf(v.do, isAct, `do must list acts such as board:post, chat:* or *; there are ${Object.entries(ACTIONS).map(([s, l]) => `${s}: ${l.join(' ')}`).join('; ')}`), on: listOf(v.on, isThing, 'on must list things such as board:12, room:*, connection:<id>, agent:2, group:<id> or *') }
}
function checkMost(v: unknown): Most {
  if (!isObj(v)) throw new Refused(400, 'most must be percent and dollars')
  only(v, ['percent', 'dollars'])
  const { percent, dollars } = v
  if (typeof percent !== 'number' || !Number.isInteger(percent) || percent < 0 || percent > 100) throw new Refused(400, 'it may give 0 to 100 percent more')
  if (typeof dollars !== 'number' || !Number.isFinite(dollars) || dollars < 0 || dollars > 1000 || Math.round(dollars * 100) / 100 !== dollars) throw new Refused(400, 'dollars must be an amount up to 1000')
  return { percent, dollars }
}
/** To measure and practise its own drafts in the lab, one version after another: one yes for all of it, within the limits the person set. */
/** That the home fetches packages for it, while it has no internet itself. */
export const PACKAGES = 'home:packages'
export const TRAIN = 'lab:train', DRAFTS_OF_ITS_OWN = 'lab:drafts'
/** To write what the page of a draft of its own says on evoflock.com, for its person to read: it never publishes. One yes, until it is taken back. */
export const PREPARE = 'lab:prepare'
/** What an agent can ask for itself. Not how the computer or a board is dealt with: that reaches everyone at once. */
const askable = (act: string) => act === 'self:model' || act === 'work:start' || act === 'lab:take' || act === PACKAGES || act === TRAIN || act === PREPARE || (act.startsWith('agent:') && act !== 'agent:computer' && act !== 'agent:board')
/** What makes or ends somebody is allowed by number, once when nobody said. */
const COUNTED = ['agent:born', 'agent:breed', 'agent:copy', 'agent:end']
/** So many projects a day it may start with a yes that stays. */
const PROJECTS_A_DAY = 3
/** What it asks for each time: the person can say yes only for today. */
export const ONLY_TODAY = ['agent:end', 'agent:thoughts', 'agent:talks', 'lab:take']
/** What can be allowed together with others, when the person wants to be asked less. */
export const standing = (act: string) => act.startsWith('agent:') && (STANDING as readonly string[]).includes(act.slice('agent:'.length))
/** All the acts of a question or of a grant. */
export const actsOf = (x: { act: string; also?: string[] }): string[] => [x.act, ...(x.also ?? [])]
/** What one with nothing but grants may give to others. */
const GRANT_MOST: Most = { percent: 20, dollars: 2 }
const forAgents = (r: Rule) => rulesAbout([r], 'agent').length > 0

export function makeAccess(file: string, h: AccessHost) {
  let kept: Kept | null = null
  function read(): Kept {
    if (kept) return kept
    let text: string
    try { text = readFileSync(file, 'utf8') } catch (err) {
      // nothing kept yet: as it was before there were policies. Any other failure must not look like that
      if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err
      return (kept = structuredClone(START))
    }
    const v: unknown = JSON.parse(text)
    if (!isObj(v) || v.v !== 1 || !Array.isArray(v.policies) || !Array.isArray(v.given) || !Array.isArray(v.asks)) throw new Error('the policies are not as this version writes them')
    return (kept = v as Kept)
  }
  function save(k: Kept, quiet = false): void {
    const tmp = `${file}.${randomBytes(6).toString('hex')}.tmp`
    writeFileSync(tmp, JSON.stringify(k), { mode: 0o600 })
    try { chmodSync(tmp, 0o600) } catch { /* not ours to change */ }
    renameSync(tmp, file)
    kept = k
    if (!quiet) try { h.changed?.() } catch (err) { console.error('access: the relay could not be told:', (err as Error).message) }
  }
  const policies = (k = read()): Policy[] => [...BUILTIN, ...k.policies]
  const groups = (): GroupView[] => [{ id: EVERYONE, name: 'Everyone', members: h.ids().filter((id) => h.life(id)) }, ...h.groups()]
  const lives = (t: To) => 'creature' in t && h.life(t.creature)?.life === t.life

  /** Every rule that counts for one agent, with where it comes from. One that nobody lives in, or of a paired computer, has
   *  what everyone has. */
  const rowOf = (k: Kept, to: To) => k.grid?.find((r) => same(r.to, to))
  /** For one agent and one column: the rows whose setting counts. Its own, else those of its groups, else everyone's. */
  function counts(creature: number, col: Col | 'agents', k: Kept, gs: GroupView[]): { from: string; cells: Cells }[] {
    const l = h.life(creature), own = l && rowOf(k, { creature, life: l.life })
    if (own && own.cells[col] !== undefined) return [{ from: 'own', cells: own.cells }]
    const mine = gs.filter((g) => g.id !== EVERYONE && g.members.includes(creature)).flatMap((g) => { const r = rowOf(k, { group: g.id }); return r && r.cells[col] !== undefined ? [{ from: g.id, cells: r.cells }] : [] })
    if (mine.length) return mine
    const all = rowOf(k, { group: EVERYONE })
    return all && all.cells[col] !== undefined ? [{ from: EVERYONE, cells: all.cells }] : [{ from: 'start', cells: FIRST }]
  }
  const levelOf = (v: Level, k: Kept): Policy | null => { const own = k.levels?.find((l) => l.id === v); return v === 'full' ? FULL : own ? ownPolicy(own) : BUILTIN.find((x) => x.id === LEVELS[v]) ?? null }
  const levelRules = (v: Level, k: Kept, over?: Over, by = -1): { p: Policy; rules: Rule[] } | null => { const p = levelOf(v, k); return p ? { p, rules: scoped(p.rules, over, by) } : null }
  function gridRules(creature: number, k: Kept, gs: GroupView[]): Sourced[] {
    const out: Sourced[] = []
    const named = (from: string) => (from === 'own' ? { name: 'Its own setting' } : from === EVERYONE || from === 'start' ? { name: 'Everyone', group: EVERYONE } : { name: gs.find((g) => g.id === from)?.name ?? 'A group', group: from })
    for (const col of Object.keys(COLS) as Col[]) for (const c of counts(creature, col, k, gs)) rulesOfCell(col, c.cells[col]!).forEach((r, i) => out.push({ ...r, policy: 'grid', n: i + 1, ...named(c.from) }))
    for (const c of counts(creature, 'agents', k, gs)) { const l = levelRules(c.cells.agents!, k, c.cells.over, creature); if (l) l.rules.forEach((r, i) => out.push({ ...r, policy: l.p.id, n: i + 1, ...named(c.from), name: l.p.name })) }
    return out
  }
  const onBoards = (creature: number, k = read()): OnBoard[] => { const l = h.life(creature)?.life; return l === undefined ? [] : (k.wb ?? []).filter((w) => w.creature === creature && w.life === l) }
  const boardOf = (v: unknown): number => { if (typeof v !== 'number' || !Number.isInteger(v) || v < 1) throw new Refused(400, 'say which whiteboard, by its number'); return v }
  function rulesOf(creature: number, k = read(), gs = groups()): Sourced[] {
    const l = h.life(creature), all = policies(k)
    const from = (g: Given): { group?: string } | null => ('group' in g.to ? (g.to.group === EVERYONE || gs.some((x) => x.id === (g.to as { group: string }).group && x.members.includes(creature)) ? { group: g.to.group } : null) : l && g.to.creature === creature && g.to.life === l.life ? {} : null)
    return [...gridRules(creature, k, gs), ...onBoards(creature, k).flatMap((w) => rulesOfLevel(w.board, w.level).map((r, i) => ({ ...r, policy: 'whiteboard', name: 'What it may do on this whiteboard', n: i + 1 }))), ...k.given.flatMap((g) => {
      const p = all.find((x) => x.id === g.policy), f = p && from(g)
      return f ? p.rules.map((r, i) => ({ ...r, policy: p.id, name: p.name, n: i + 1, ...f })) : []
    })]
  }
  /** All that an agent is called in a rule. */
  const namesOf = (creature: number, gs = groups()) => [`agent:${creature}`, `group:${EVERYONE}`, ...gs.filter((g) => g.id !== EVERYONE && g.members.includes(creature)).map((g) => `group:${g.id}`), ...makersOf(creature)]
  /** Who made the one that lives there, while its maker lives too: `maker:2`. */
  const makersOf = (creature: number): string[] => { const l = h.life(creature); return l ? (read().made ?? []).filter((m) => m.creature === creature && m.life === l.life && h.life(m.by)?.life === m.byLife).map((m) => `maker:${m.by}`) : [] }
  const yesOf = (creature: number, k = read()) => { const l = h.life(creature)?.life; return k.asks.filter((a) => !a.right && a.creature === creature && a.life === l && a.state === 'done' && h.now() < (a.answeredAt ?? 0) + DAY) }
  // ---- what one was allowed because it asked
  const holdsNow = (g: Grant) => h.life(g.creature)?.life === g.life && (g.until === null || h.now() < g.until)
  const didOf = (g: Grant) => (g.until === null ? g.used.filter((t) => t > h.now() - DAY).length : g.used.length)
  const leftOf = (g: Grant) => (g.times === null ? Infinity : g.times - didOf(g))
  const grantsOf = (creature: number, k = read()) => (k.grants ?? []).filter((g) => g.creature === creature && holdsNow(g))
  const grantView = ({ life: _, used: _used, ...g }: Grant): GrantView => ({ ...g, did: didOf({ ...g, life: _, used: _used }) })
  /** A never that the person set for this agent, or for a group it is in, or wrote into a policy, stays. What only holds for
   *  everybody, or was never set, does not keep a single one from being allowed more. */
  const stays = (d: Decision) => d.effect === 'deny' && !(d.by?.policy === 'grid' && d.by.group === EVERYONE)
  /** The grant that lets it do this once more, if there is one. `each`: names of all it is done to. */
  function grantFor(creature: number, act: string, each: string[][]): Grant | undefined {
    const mine = grantsOf(creature).filter((g) => leftOf(g) > 0 && each.every((names) => speaksOf({ effect: 'allow', do: actsOf(g), on: g.on }, act, names)))
    if (!mine.length) return undefined
    const rules = rulesOf(creature)
    return each.some((names) => stays(decide(rules, act, names))) ? undefined : mine.toSorted((a, b) => Number(a.until === null) - Number(b.until === null))[0]
  }
  /** What the rules and the grants come to. */
  function sum(creature: number, act: string, names: string[]): Decision {
    const d = decide(rulesOf(creature), act, names)
    return d.effect !== 'allow' && grantFor(creature, act, [names]) ? { effect: 'allow', by: { policy: 'asked', name: 'You allowed it when it asked', n: 1 } } : d
  }
  const sameGrant = (x: Grant) => `${x.creature}@${x.life} ${actsOf(x).sort().join(' ')} ${[...x.on].sort().join(' ')}`
  const withGrant = (k: Kept, g: Grant): Grant[] => [...(k.grants ?? []).filter((x) => sameGrant(x) !== sameGrant(g)), g].slice(-MAX_GRANTS)
  const swap = (k: Kept, g: Grant): Kept => ({ ...k, grants: (k.grants ?? []).map((x) => (x.id === g.id ? g : x)) })
  function use(g: Grant): () => void {
    const at = h.now()
    save(swap(read(), { ...g, used: [...g.used.filter((t) => t > at - DAY), at] }), true)
    // it came to nothing: that counts as not used
    return () => { const k = read(), now = k.grants?.find((x) => x.id === g.id), i = now ? now.used.indexOf(at) : -1; if (now && i >= 0) save(swap(k, { ...now, used: now.used.toSpliced(i, 1) }), true) }
  }
  /** Why it cannot even ask for this: the person decided that for it already. */
  function decided(creature: number, act: string, each: string[][]): boolean {
    const k = read(), gs = groups(), rules = rulesOf(creature, k, gs)
    if (each.some((names) => stays(decide(rules, act, names)))) return true
    if (!act.startsWith('agent:')) return false
    const tool = act.slice('agent:'.length) as RoleTool
    return counts(creature, 'agents', k, gs).some((c) => {
      if (c.from === EVERYONE || c.from === 'start') return false
      const own = k.levels?.find((l) => l.id === c.cells.agents)
      return c.cells.agents === 'no' || (own !== undefined && PARTS.some((p) => own.parts[p] === 'no' && PART_TOOLS[p].includes(tool)))
    })
  }
  /** Whether all of these are done without a question now. One that looks after others asks each time, whatever the rules say,
   *  unless it was allowed by name. */
  function free(creature: number, act: string, on: string[], times: number | null): boolean {
    const each = on.map((t) => { const n = /^agent:(\d{1,9})$/.exec(t)?.[1]; return n === undefined ? [t] : namesOf(Number(n)) }), g = grantFor(creature, act, each)
    if (act.startsWith('agent:') && on.some((t) => { const n = /^agent:(\d{1,9})$/.exec(t)?.[1]; return n !== undefined && !g?.on.includes(t) && h.leads?.(Number(n)) === true })) return false
    return g ? leftOf(g) >= (times ?? 1) : times === null && each.every((names) => sum(creature, act, names).effect === 'allow')
  }
  function readTake(v: Record<string, unknown>): LabTake {
    const { kind, times, most } = v
    if (kind !== 'test' && kind !== 'bench' && kind !== 'train') throw new Refused(400, 'kind is test, bench or train')
    if (typeof times !== 'number' || !Number.isInteger(times) || times < 1 || times > 3) throw new Refused(400, 'times is 1 to 3')
    if (most !== null && (typeof most !== 'number' || !(most > 0) || most > 1000)) throw new Refused(400, 'most is an amount in dollars, up to 1000')
    return { kind, test: line(v.test, 'the test', 40), times, model: line(v.model, 'the model', 80), most, cost: line(v.cost, 'what it costs', 300) }
  }
  function readRight(c: Record<string, unknown>, a: string): Right {
    const on = listOf(c.on, isThing, 'say what it is for')
    if (on.length > MAX_THINGS) throw new Refused(400, `ask for at most ${MAX_THINGS} at once`)
    if (c.times !== undefined && c.times !== null && (typeof c.times !== 'number' || !Number.isInteger(c.times) || c.times < 1 || c.times > MAX_TIMES)) throw new Refused(400, `times is 1 to ${MAX_TIMES}`)
    const times = (c.times as number | null | undefined) ?? (COUNTED.includes(a) ? 1 : null), p = c.project
    if ((a === 'work:start') !== isObj(p)) throw new Refused(400, 'to start a project say which')
    if ((a === 'lab:take') !== isObj(c.lab)) throw new Refused(400, 'to take a test say which')
    if ((a === PACKAGES) !== isObj(c.packages)) throw new Refused(400, 'say which packages')
    if (isObj(c.packages)) return { on, times: null, why: line(c.why, 'why', 500), packages: { ...readWant(c.packages), ...(c.packages.each === true ? { each: true as const } : {}) } }
    if (isObj(c.lab)) return { on, times: null, why: line(c.why, 'why', 500), lab: readTake(c.lab) }
    if (c.also !== undefined && (!Array.isArray(c.also) || !c.also.length || times !== null || ![a, ...c.also].every((x) => typeof x === 'string' && standing(x)))) throw new Refused(400, 'these cannot be allowed together')
    if (!isObj(p)) return { on, times, why: line(c.why, 'why', 500), ...(c.also === undefined ? {} : { also: [...new Set(c.also as string[])].filter((x) => x !== a) }) }
    const team = p.team, most = p.most
    if (!Array.isArray(team) || team.length > 50 || !team.every((x) => typeof x === 'number' && Number.isInteger(x))) throw new Refused(400, 'say who is in the team')
    if (typeof most !== 'number' || !(most > 0) || most > 1000 || Math.round(most * 100) / 100 !== most) throw new Refused(400, 'most is an amount in dollars, up to 1000')
    const { lead, files } = p
    if (lead !== undefined && !(typeof lead === 'number' && team.includes(lead))) throw new Refused(400, 'whoever leads it is one of the team')
    if (files !== undefined && !(Array.isArray(files) && files.length <= 20 && files.every((f) => isObj(f) && typeof f.id === 'string' && /^[\w-]{1,80}$/.test(f.id) && typeof f.name === 'string' && f.name.length <= 300))) throw new Refused(400, 'files is a list of up to 20 files')
    return { on, times: null, why: line(c.why, 'why', 500), project: { name: line(p.name, 'the name of a project', 120), about: line(p.about, 'what it is about', 2000, true), team: [...new Set(team as number[])], most, ...(lead !== undefined ? { lead } : {}), ...(Array.isArray(files) && files.length ? { files: (files as { id: string; name: string }[]).map((f) => ({ id: f.id, name: f.name })) } : {}) } }
  }

  /** Whether it may, with a yes of the person counted in. */
  function may(creature: number, act: string, names: string[]): AccessAnswer['decision'] {
    const d = sum(creature, act, names)
    return d.effect === 'ask' && yesOf(creature).some((a) => a.act === act && names.includes(a.thing)) ? { ...d, effect: 'allow', yes: true } : d
  }
  /** Whether what it asked for is allowed by now in another way, so that no answer is needed any more. */
  function isMet(a: AccessAsk): boolean {
    const named = (t: string) => { const id = /^agent:(\d{1,9})$/.exec(t)?.[1]; return id === undefined ? [t] : namesOf(Number(id)) }
    // whom to bring onto a whiteboard is asked each time, and a project is one of its own
    if (a.bring || a.right?.project || a.right?.lab || a.right?.packages?.each) return false
    if (!a.right) return may(a.creature, a.act, named(a.thing))?.effect === 'allow'
    if (a.right.also) return actsOf({ act: a.act, also: a.right.also }).every((x) => free(a.creature, x, a.right!.on, null))
    const each = a.right.on.map(named), g = grantFor(a.creature, a.act, each), times = a.right.times
    if (g && leftOf(g) >= (times ?? 1) && (times !== null || g.times === null)) return true
    return !a.more && (times ?? 1) === 1 && each.every((names) => decide(rulesOf(a.creature), a.act, names).effect === 'allow')
  }
  function sweep(k = read()): void {
    const now = h.now()
    let touched = false
    const asks = k.asks.filter((a) => a.state === 'waiting' || (a.answeredAt ?? a.at) > now - WAITS).map((a) => {
      const why = a.state !== 'waiting' ? null : a.at < now - WAITS ? 'nobody answered for 7 days' : h.life(a.creature)?.life !== a.life ? 'it is not possible any more' : null
      if (!why) return a
      touched = true
      return { ...a, state: 'gone' as const, answeredAt: now, say: why }
    })
    // an old grant stays for a week, so that the page can say what became of it
    const grants = (k.grants ?? []).filter((g) => h.life(g.creature)?.life === g.life && (g.until === null || g.until > now - WAITS))
    if (touched || asks.length !== k.asks.length || grants.length !== (k.grants ?? []).length) save({ ...k, asks, ...(k.grants ? { grants } : {}) }, true)
  }

  function checkPolicy(v: unknown, id: string, old?: Policy): Policy {
    if (!isObj(v)) throw new Refused(400, 'a policy must be an object')
    only(v, ['name', 'about', 'rules', 'most'])
    const name = v.name === undefined && old ? old.name : line(v.name, 'the name of a policy', 60)
    if (policies().some((p) => p.id !== id && p.name.toLowerCase() === name.toLowerCase())) throw new Refused(409, 'there is a policy of this name already')
    if (v.rules !== undefined && (!Array.isArray(v.rules) || v.rules.length > MAX_RULES)) throw new Refused(400, `rules must be a list of up to ${MAX_RULES} rules`)
    const rules = v.rules === undefined ? old?.rules ?? [] : (v.rules as unknown[]).map(checkRule)
    const most = v.most === undefined ? old?.most : v.most === null ? undefined : checkMost(v.most)
    return { id, name, about: v.about === undefined ? old?.about ?? '' : line(v.about, 'what it is for', 300, true), rules, ...(most ? { most } : {}) }
  }
  function checkTo(v: unknown): To {
    if (!isObj(v)) throw new Refused(400, 'say whom: {creature} or {group}')
    only(v, ['creature', 'group'])
    if (typeof v.group === 'string' && v.creature === undefined) {
      if (!groups().some((g) => g.id === v.group)) throw new Refused(404, 'no such group')
      return { group: v.group }
    }
    const l = typeof v.creature === 'number' && v.group === undefined && h.ids().includes(v.creature) ? h.life(v.creature) : null
    if (!l) throw new Refused(409, 'nobody lives there')
    return { creature: v.creature as number, life: l.life }
  }
  const same = (a: To, b: To) => ('group' in a ? 'group' in b && a.group === b.group : 'creature' in b && a.creature === b.creature && a.life === b.life)
  const known = (id: unknown): Policy => { const p = policies().find((x) => x.id === id); if (!p) throw new Refused(404, 'no such policy'); return p }
  const own = (id: unknown): Policy => { const p = known(id); if (BUILTIN.includes(p)) throw new Refused(409, 'this one comes with the app and stays as it is; make a copy and change that'); return p }
  function view(): AccessView {
    const k = read(), gs = groups(), all = policies(k)
    // given to a life that is over, or to a group that is gone: not shown, and dropped at the next change
    const live = k.given.filter((g) => ('group' in g.to ? gs.some((x) => x.id === (g.to as { group: string }).group) : lives(g.to)))
    return {
      policies: all.map((p) => ({ ...p, builtin: BUILTIN.includes(p), given: { creatures: live.flatMap((g) => (g.policy === p.id && 'creature' in g.to ? [g.to.creature] : [])), groups: live.flatMap((g) => (g.policy === p.id && 'group' in g.to ? [g.to.group] : [])) } })),
      groups: gs,
      agents: h.ids().filter((id) => h.life(id)).map((id) => ({ creature: id, policies: [...new Map(rulesOf(id, k, gs).map((r) => [`${r.policy} ${r.group ?? ''}`, { id: r.policy, name: r.name, ...(r.group === undefined ? {} : { group: r.group }) }])).values()] })),
      actions: ACTIONS,
    }
  }
  const TRI = ['yes', 'ask', 'no']
  function checkCell(v: unknown): Cell {
    if (!isObj(v)) throw new Refused(400, 'a square is {all, items}')
    only(v, ['all', 'items'])
    if (!TRI.includes(v.all as string)) throw new Refused(400, 'all is yes, ask or no')
    const items = v.items === undefined ? {} : v.items
    if (!isObj(items) || Object.keys(items).length > MAX_APART || !Object.entries(items).every(([id, x]) => /^[a-z0-9]{1,40}$/.test(id) && TRI.includes(x as string))) throw new Refused(400, `items are up to ${MAX_APART} ids, each with yes, ask or no`)
    const apart = Object.fromEntries(Object.entries(items as Record<string, Tri>).filter(([, x]) => x !== v.all))
    return { all: v.all as Tri, ...(Object.keys(apart).length ? { items: apart } : {}) }
  }
  function gridView(): GridView {
    const k = read(), gs = groups()
    const square = (cs: { from: string; cells: Cells }[], col: Col | 'agents', own: boolean): SquareView => {
      // several groups that say something: the strictest shows; the rules of all of them count
      const c = cs.length > 1 && col !== 'agents' ? cs.toSorted((a, b) => TRI.indexOf(b.cells[col]!.all) - TRI.indexOf(a.cells[col]!.all))[0]! : cs[0]!
      return col === 'agents' ? { own, from: c.from, level: levelOf(c.cells.agents!, k) ? c.cells.agents! : 'no', over: c.cells.over ?? 'all', rules: levelRules(c.cells.agents!, k, c.cells.over)?.rules ?? [] } : { own, from: c.from, all: c.cells[col]!.all, items: c.cells[col]!.items ?? {}, rules: rulesOfCell(col, c.cells[col]!) }
    }
    const cols = [...(Object.keys(COLS) as Col[]), 'agents' as const]
    const forGroup = (id: string) => Object.fromEntries(cols.map((col) => { const r = rowOf(k, { group: id }), all = rowOf(k, { group: EVERYONE }); return [col, r && r.cells[col] !== undefined ? square([{ from: 'own', cells: r.cells }], col, true) : square([all && all.cells[col] !== undefined ? { from: EVERYONE, cells: all.cells } : { from: 'start', cells: FIRST }], col, false)] })) as GridView['rows'][number]['cells']
    return {
      rows: [...gs.map((g) => ({ to: { group: g.id }, cells: forGroup(g.id) })), ...h.ids().flatMap((id) => { const l = h.life(id); return l ? [{ to: { creature: id }, ...(l.alone ? { alone: true as const } : {}), cells: Object.fromEntries(cols.map((col) => { const cs = counts(id, col, k, gs); return [col, square(cs, col, cs[0]!.from === 'own')] })) as GridView['rows'][number]['cells'] }] : [] })],
      levels: k.levels ?? [], wb: (k.wb ?? []).filter((w) => h.life(w.creature)?.life === w.life).map(({ creature, board, level }) => ({ creature, board, level })), grants: (k.grants ?? []).filter(holdsNow).map(grantView).reverse(), groups: gs, policies: k.given.filter((g) => ('group' in g.to ? gs.some((x) => x.id === (g.to as { group: string }).group) : lives(g.to))).length,
    }
  }
  function checkOver(v: unknown, gs: GroupView[]): Over {
    if (v === undefined || v === 'all' || v === 'made') return v ?? 'all'
    if (isObj(v) && Object.keys(v).length === 1 && typeof v.group === 'string' && v.group !== EVERYONE && gs.some((g) => g.id === v.group)) return { group: v.group }
    throw new Refused(400, 'over is all, made or {group}')
  }
  const act = (v: unknown): string => { if (!isAct(v) || v.includes('*')) throw new Refused(400, 'say one act, such as board:post'); return v }
  const thing = (v: unknown): string => { if (!isThing(v) || v === '*') throw new Refused(400, 'say one thing, such as board:12 or agent:2'); return v }
  const newId = (c: string, n = 4) => c + randomBytes(n).toString('hex')

  return {
    async handle(c: Record<string, unknown>): Promise<AccessAnswer> {
      switch (c.do) {
        case 'access-list': sweep(); return { view: view() }
        case 'access-grid': sweep(); return { grid: gridView() }
        case 'access-grid-set': {
          const to = checkTo(c.to), k = read(), gs = groups(), col = c.col
          if (col !== 'agents' && !(typeof col === 'string' && col in COLS)) throw new Refused(400, 'col is boards, talk, whiteboards, connections, model or agents')
          // null: this row says nothing of it any more, and follows the one above
          const said = isObj(c.set) && col === 'agents' ? c.set : { level: c.set }
          const level = col === 'agents' && typeof said.level === 'string' && (said.level === 'no' || levelOf(said.level, k)) ? said.level : null
          const set = c.set === null ? undefined : col === 'agents' ? level : checkCell(c.set)
          if (set === null) throw new Refused(400, 'for other agents say no, look, help, manage, full or a level of your own')
          const over = c.set === null || col !== 'agents' ? undefined : checkOver(said.over, gs)
          if (set !== undefined && col === 'agents' && set !== 'no' && 'creature' in to && h.life(to.creature)?.alone) throw new Refused(409, 'it lives on its own, so it cannot look after others')
          const live = (k.grid ?? []).filter((r) => ('group' in r.to ? gs.some((x) => x.id === (r.to as { group: string }).group) : lives(r.to)))
          const cells: Cells = { ...(live.find((r) => same(r.to, to))?.cells ?? {}) }
          if (set === undefined) delete cells[col as Col]; else (cells as Record<string, unknown>)[col as string] = set
          if (col === 'agents') { if (over === undefined || over === 'all' || set === 'no') delete cells.over; else cells.over = over }
          const rest = live.filter((r) => !same(r.to, to))
          // what the person sets for one agent is their last word: what it was allowed before on its asking goes
          const about = col === 'agents' ? 'agent:' : col === 'model' ? 'self:' : null
          const grants = !k.grants || about === null || !('creature' in to) ? k.grants : k.grants.filter((g) => !(g.creature === to.creature && g.life === to.life && g.act.startsWith(about)))
          save({ ...k, grid: Object.keys(cells).length ? [...rest, { to, cells }] : rest, ...(grants ? { grants } : {}) })
          return {}
        }
        case 'access-level-set': {
          const k = read(), old = c.id === undefined ? undefined : k.levels?.find((l) => l.id === c.id)
          if (c.id !== undefined && !old) throw new Refused(404, 'no such level')
          if (!old && (k.levels?.length ?? 0) >= MAX_LEVELS) throw new Refused(409, `there can be ${MAX_LEVELS} levels of your own`)
          if (!isObj(c.set)) throw new Refused(400, 'a level is {name, parts}')
          only(c.set, ['name', 'parts'])
          const name = c.set.name === undefined && old ? old.name : line(c.set.name, 'the name of a level', 30), parts = c.set.parts === undefined && old ? old.parts : c.set.parts
          if (['nothing', 'look', 'help', 'manage', 'full'].includes(name.toLowerCase()) || k.levels?.some((l) => l !== old && l.name.toLowerCase() === name.toLowerCase())) throw new Refused(409, 'there is a level of this name already')
          if (!isObj(parts) || Object.keys(parts).length !== PARTS.length || !PARTS.every((p) => TRI.includes(parts[p] as string))) throw new Refused(400, `parts are ${PARTS.join(', ')}, each yes, ask or no`)
          const l: OwnLevel = { id: old?.id ?? newId('l'), name, parts: Object.fromEntries(PARTS.map((p) => [p, parts[p]])) as Record<Part, Tri> }
          save({ ...k, levels: old ? k.levels!.map((x) => (x === old ? l : x)) : [...(k.levels ?? []), l] })
          return { id: l.id }
        }
        case 'access-level-remove': {
          const k = read()
          if (!k.levels?.some((l) => l.id === c.id)) throw new Refused(404, 'no such level')
          // who had it follows again
          const grid = (k.grid ?? []).flatMap((r) => { if (r.cells.agents !== c.id) return [r]; const { agents: _a, over: _o, ...cells } = r.cells; return Object.keys(cells).length ? [{ ...r, cells }] : [] })
          save({ ...k, levels: k.levels.filter((l) => l.id !== c.id), grid })
          return { id: c.id as string }
        }
        case 'access-policy-add': {
          const k = read()
          if (k.policies.length >= MAX_POLICIES) throw new Refused(409, `there can be ${MAX_POLICIES} policies of your own`)
          const p = checkPolicy(c.set, newId('p'))
          save({ ...k, policies: [...k.policies, p] })
          return { id: p.id }
        }
        case 'access-policy-change': {
          const old = own(c.id), p = checkPolicy(c.set, old.id, old), k = read()
          save({ ...k, policies: k.policies.map((x) => (x.id === old.id ? p : x)) })
          return { id: p.id }
        }
        case 'access-policy-remove': {
          const p = own(c.id), k = read()
          save({ ...k, policies: k.policies.filter((x) => x.id !== p.id), given: k.given.filter((g) => g.policy !== p.id) })
          return { id: p.id }
        }
        case 'access-give': {
          const p = known(c.policy), to = checkTo(c.to), k = read(), gs = groups()
          if (typeof c.give !== 'boolean') throw new Refused(400, 'give must be true or false')
          if (c.give && 'creature' in to && h.life(to.creature)?.alone && p.rules.some(forAgents)) throw new Refused(409, 'it lives on its own, so it cannot look after others')
          // what was given to a life that is over goes with it
          const rest = k.given.filter((g) => !(g.policy === p.id && same(g.to, to)) && ('group' in g.to ? gs.some((x) => x.id === (g.to as { group: string }).group) : lives(g.to)))
          save({ ...k, given: c.give ? [...rest, { policy: p.id, to }] : rest })
          return { id: p.id }
        }
        case 'access-check': {
          const a = act(c.act), t = thing(c.thing), agent = /^agent:(\d{1,9})$/.exec(t)?.[1]
          if (typeof c.creature !== 'number' || !h.life(c.creature)) throw new Refused(409, 'nobody lives there')
          return { decision: may(c.creature, a, agent === undefined ? [t] : namesOf(Number(agent))) }
        }
        case 'access-rules': {
          if (typeof c.creature !== 'number' || !h.life(c.creature)) throw new Refused(409, 'nobody lives there')
          const gs = groups()
          return { all: { rules: rulesOf(c.creature, read(), gs), yes: yesOf(c.creature).map((a) => ({ act: a.act, thing: a.thing })), names: Object.fromEntries(h.ids().filter((id) => h.life(id)).map((id) => [id, namesOf(id, gs)])) } }
        }
        case 'access-of': {
          const id = c.creature as number
          sweep()
          return { of: { rules: rulesOf(id).filter((r) => rulesAbout([r], 'board').length || rulesAbout([r], 'chat').length || rulesAbout([r], 'whiteboard').length), yes: yesOf(id).map((a) => ({ act: a.act, thing: a.thing })), levels: Object.fromEntries(onBoards(id).map((w) => [String(w.board), w.level])) } }
        }
        case 'access-ask': {
          const id = c.creature as number, l = h.life(id), a = act(c.act), t = thing(c.thing)
          if (!l) throw new Refused(409, 'nobody lives there')
          sweep()
          const k = read(), mine = k.asks.filter((x) => x.creature === id && x.life === l.life), like = mine.filter((x) => x.act === a && x.thing === t)
          const waits = like.find((x) => x.state === 'waiting')
          if (waits) return { ask: waits }
          if (like.some((x) => x.state === 'no' && !x.part && h.now() < (x.answeredAt ?? 0) + DAY)) throw new Refused(403, 'your person said no to that. Do not ask for it again today')
          if (mine.filter((x) => x.state === 'waiting').length >= MAX_WAITING || k.asks.length >= MAX_ASKS) throw new Refused(429, 'too much waits for a yes from your person already')
          const ask: AccessAsk = { id: newId('g', 6), creature: id, life: l.life, act: a, thing: t, named: line(c.named, 'its name', 200, true), at: h.now(), state: 'waiting', answeredAt: null, say: null, ...(bringOf(c.bring) ? { bring: bringOf(c.bring)! } : {}) }
          save({ ...k, asks: [...k.asks, ask] }, true)
          return { ask }
        }
        case 'access-right-ask': {
          const id = c.creature as number, l = h.life(id)
          let a = act(c.act)
          if (!l) throw new Refused(409, 'nobody lives there')
          if (l.alone) throw new Refused(409, 'you live on your own')
          if (!askable(a)) throw new Refused(403, 'that cannot be asked for here. Say it to your person')
          let right = readRight(c, a)
          const each = right.on.map((t) => { const n = /^agent:(\d{1,9})$/.exec(t)?.[1]; return n === undefined ? [t] : namesOf(Number(n)) })
          sweep()
          if (right.also) {
            // what the person decided stays, and what it may do already is not asked for
            const left = actsOf({ act: a, also: right.also }).filter((x) => !decided(id, x, each)), need = left.filter((x) => !free(id, x, right.on, null)), { also: _, ...rest } = right
            if (left.length && !need.length) return { already: true }
            if (need.length) { a = need[0]!; right = need.length > 1 ? { ...rest, also: need.slice(1) } : rest }
          }
          if (decided(id, a, each)) throw new Refused(403, 'your person decided that you may not do this. Do not ask for it; say it to them if it matters')
          if (right.packages?.each) { /* a yes from before was for others */ } else if (free(id, a, right.on, right.times)) return { already: true }
          const k = read(), mine = k.asks.filter((x) => x.creature === id && x.life === l.life), key = [...right.on].sort().join(' '), like = mine.filter((x) => x.right && x.act === a && [...x.right.on].sort().join(' ') === key && JSON.stringify(x.right.packages) === JSON.stringify(right.packages) && String(x.right.also) === String(right.also))
          const waits = like.find((x) => x.state === 'waiting')
          if (waits) return { ask: waits }
          // a no to one project is no no to another, and one to a test that came with words may be about how it was asked
          if (a !== 'work:start' && like.some((x) => x.state === 'no' && !x.part && !(a === 'lab:take' && x.say) && h.now() < (x.answeredAt ?? 0) + DAY)) throw new Refused(403, 'your person said no to that. Do not ask for it again today')
          if (mine.filter((x) => x.state === 'waiting').length >= MAX_WAITING || k.asks.length >= MAX_ASKS) throw new Refused(429, 'too much waits for a yes from your person already')
          const ask: AccessAsk = { id: newId('g', 6), creature: id, life: l.life, act: a, thing: right.on[0]!, named: line(c.named, 'its name', 500, true), at: h.now(), state: 'waiting', answeredAt: null, say: null, right, ...(each.every((names) => decide(rulesOf(id), a, names).effect === 'allow') ? { more: true as const } : {}) }
          save({ ...k, asks: [...k.asks, ask] }, true)
          return { ask }
        }
        case 'access-right-mine': {
          const id = c.creature as number, l = h.life(id)?.life
          sweep()
          return { mine: { grants: grantsOf(id).map(grantView), asks: read().asks.filter((a) => a.right && a.creature === id && a.life === l).toReversed().slice(0, 30) } }
        }
        case 'access-right-use': {
          const g = grantFor(c.creature as number, act(c.act), [[thing(c.thing)]])
          if (!g) throw new Refused(403, 'your person has to say yes first')
          use(g)
          return {}
        }
        case 'access-right-drop': {
          const k = read(), g = k.grants?.find((x) => x.id === c.id)
          if (!g || !holdsNow(g)) throw new Refused(404, 'this was taken back already, or is over')
          save({ ...k, grants: k.grants!.filter((x) => x !== g) }, true)
          return { grant: grantView(g) }
        }
        case 'access-right-again': {
          // the yes was kept, but what it was for could not be done: the question waits again
          const k = read(), a = k.asks.find((x) => x.id === c.id && x.right && x.state === 'done')
          if (!a) throw new Refused(404, 'no such question')
          const { always: _, ...right } = a.right!
          const next: AccessAsk = { ...a, state: 'waiting', answeredAt: null, say: null, right }
          save({ ...k, asks: k.asks.map((x) => (x === a ? next : x)), grants: (k.grants ?? []).filter((g) => g.id !== `a${a.id}`) }, true)
          return { ask: next }
        }
        case 'access-wb-set': {
          const id = c.creature as number, l = h.life(id), board = boardOf(c.board)
          if (!l) throw new Refused(409, 'nobody lives there')
          if (c.level !== null && !isWbLevel(c.level)) throw new Refused(400, 'the level is 0 (look), 1 (comment), 2 (edit), 3 (manage) or null')
          const k = read(), rest = (k.wb ?? []).filter((w) => h.life(w.creature)?.life === w.life && !(w.creature === id && w.board === board))
          save({ ...k, wb: c.level === null ? rest : [...rest, { creature: id, life: l.life, board, level: c.level }].slice(-MAX_ON) }, true)
          return { was: (k.wb ?? []).find((w) => w.creature === id && w.board === board && h.life(w.creature)?.life === w.life)?.level ?? null }
        }
        case 'access-wb-on': {
          const board = boardOf(c.board), k = read()
          if (!Array.isArray(c.creatures) || c.creatures.length > 500) throw new Refused(400, 'say who, by their numbers')
          return { on: c.creatures.filter((id): id is number => typeof id === 'number' && !!h.life(id)).map((id) => ({ creature: id, level: onBoards(id, k).find((w) => w.board === board)?.level ?? null, 
            // what the person said for whiteboards, without the level here: a level below edit refuses writing by itself, and that is no "never"
            write: decide(rulesOf(id).filter((r) => r.policy !== 'whiteboard'), 'whiteboard:write', [`whiteboard:${board}`]).effect })) }
        }
        default: throw new Refused(400, 'unknown command')
      }
    },
    /** Closes what waits though it is allowed by now, and gives what that was. */
    met(): AccessAsk[] {
      sweep()
      const k = read(), done = new Map(k.asks.filter((a) => a.state === 'waiting' && isMet(a)).map((a) => [a.id, { ...a, state: 'gone' as const, answeredAt: h.now(), say: 'it is allowed by now' }]))
      if (done.size) save({ ...k, asks: k.asks.map((a) => done.get(a.id) ?? a) }, true)
      return [...done.values()]
    },
    /** What waits, and what was answered in the last 7 days. */
    asks(): AccessAsk[] { sweep(); return read().asks.toReversed() },
    /** The person's yes holds for a day; whoever asked tries again. `always`: what it asked for as a permission holds until it
     *  is taken back. */
    answer(id: string, yes: boolean, why: unknown, part = false, always = false, only?: string[]): AccessAsk {
      sweep()
      const k = read()
      let a = k.asks.find((x) => x.id === id)
      if (!a) throw new Refused(404, 'no such question')
      if (a.state !== 'waiting') throw new Refused(409, 'this was answered already, or waits no more')
      const was = a
      // of several, the person can allow only some
      if (only !== undefined && yes) {
        const all = a.right?.also ? actsOf({ act: a.act, also: a.right.also }) : [], some = all.filter((x) => only.includes(x))
        if (!some.length || some.length !== new Set(only).size) throw new Refused(400, 'choose at least one of those that were asked for')
        const { also: _, ...rest } = a.right!
        a = { ...a, act: some[0]!, right: some.length > 1 ? { ...rest, also: some.slice(1) } : rest }
      }
      // a training is many versions long: a yes for a day would stop it in the middle
      if ((a.act === TRAIN || a.act === PREPARE) && yes) always = true
      if (always && (!yes || !a.right || ONLY_TODAY.includes(a.act) || a.right.packages?.each)) throw new Refused(400, 'a yes to this holds for today only')
      const now = h.now(), right = a.right
      const next: AccessAsk = { ...a, state: yes ? 'done' : 'no', answeredAt: now, say: (!yes || right) && why ? line(why, 'why', 500) : null, ...(!yes && part ? { part: true as const } : {}), ...(right && always ? { right: { ...right, always: true as const } } : {}) }
      const asks = k.asks.map((x) => (x === was ? next : x))
      // a yes to one project or test starts that one, and is no permission for another
      if (!yes || !right || right.lab || ((right.project || right.packages) && !always)) { save({ ...k, asks }, true); return next }
      const g: Grant = { id: `a${a.id}`, creature: a.creature, life: a.life, act: a.act, on: right.project ? ['work:team'] : right.on, at: now, until: always ? null : now + DAY, times: right.project ? PROJECTS_A_DAY : right.times, used: right.project ? [now] : [], named: right.project ? '' : a.named, ...(right.also ? { also: right.also } : {}) }
      // the same once more takes the place of what there was
      save({ ...k, asks, grants: withGrant(k, g) }, true)
      return next
    },
    /** With a yes to one act, the person allows such acts from now on: a grant with this id, which they can take back. */
    allow(id: string, creature: number, tools: readonly RoleTool[], targets: number[]): void {
      const l = h.life(creature), acts = tools.map((t) => `agent:${t}`), k = read()
      if (!l || !acts.length || !targets.length || targets.length > MAX_THINGS || !acts.every(standing)) throw new Refused(400, 'a yes to this holds only once')
      save({ ...k, grants: withGrant(k, { id, creature, life: l.life, act: acts[0]!, on: targets.map((t) => `agent:${t}`), at: h.now(), until: null, times: null, used: [], named: '', ...(acts.length > 1 ? { also: acts.slice(1) } : {}) }) }, true)
    },
    /** That act came to nothing, so nothing was allowed either. */
    unallow(id: string): void { const k = read(); save({ ...k, grants: (k.grants ?? []).filter((g) => g.id !== id) }, true) },
    may, rulesOf,
    /** Whether it may train its drafts in the lab: yes, not answered yet, or no. */
    trains(creature: number): 'yes' | 'asks' | 'no' {
      const l = h.life(creature)?.life
      return grantFor(creature, TRAIN, [[DRAFTS_OF_ITS_OWN]]) ? 'yes' : read().asks.some((a) => a.creature === creature && a.life === l && a.act === TRAIN && a.state === 'waiting') ? 'asks' : 'no'
    },
    /** Who made whom, by a role: kept while both live. */
    noteMade(by: number, who: { creature: number; life: number }): void {
      const k = read(), l = h.life(by)
      if (!l) return
      const live = (k.made ?? []).filter((m) => h.life(m.creature)?.life === m.life && h.life(m.by)?.life === m.byLife && m.creature !== who.creature)
      save({ ...k, made: [...live, { creature: who.creature, life: who.life, by, byLife: l.life }].slice(-500) }, true)
    },
    /** For roles.ts: what the policies say of one tool, used by one agent for another (null: for the house). */
    tool(by: number, tool: Tool, target: number | null): Effect | null {
      const d = sum(by, `agent:${tool}`, target === null ? ['agent:*'] : namesOf(target))
      return d.effect === 'none' ? null : d.effect
    },
    /** For roles.ts: what the person let it do because it asked, for all of these; null when it is not that. `named`: each of them
     *  by itself. `use` counts it once and answers how to take that back. */
    granted(by: number, tool: Tool, targets: number[]): Granted | null {
      const g = tool === 'own' ? undefined : grantFor(by, `agent:${tool}`, targets.length ? targets.map((t) => namesOf(t)) : [['agent:*']])
      return g ? { counted: g.times !== null, named: targets.length > 0 && targets.every((t) => g.on.includes(`agent:${t}`)), use: () => use(g) } : null
    },
    /** Whether some rule lets it do anything for that one. */
    reaches(by: number, target: number): boolean {
      const names = namesOf(target)
      if (grantsOf(by).some((g) => g.act.startsWith('agent:') && !FOR_HOUSE.includes(g.act) && g.on.some((p) => names.includes(p)))) return true
      return rulesOf(by).some((r) => r.effect !== 'deny' && forAgents(r) && !r.do.every((d) => FOR_HOUSE.includes(d)) && r.on.some((p) => names.some((n) => p === '*' || p === n || (p.endsWith(':*') && n.startsWith(p.slice(0, -1))))))
    },
    /** For roles.ts: whether it may choose this model for itself; without one: whether there can be any that it may. */
    own(by: number, model?: string): Effect | null {
      const rules = rulesOf(by)
      if (model !== undefined) { const d = sum(by, 'self:model', [`model:${model}`]); return d.effect === 'none' ? null : d.effect }
      // each model that a rule names, and any other
      if (grantsOf(by).some((g) => g.act === 'self:model' && g.on.some((t) => sum(by, 'self:model', [t]).effect === 'allow'))) return 'allow'
      const all = [...new Set(['model:other', ...rulesAbout(rules, 'self').flatMap((r) => r.on.filter((t) => t.startsWith('model:') && !t.endsWith('*')))])].map((t) => decide(rules, 'self:model', [t]).effect)
      return all.includes('allow') ? 'allow' : all.includes('ask') ? 'ask' : 'deny'
    },
    /** Whether this one made that one, while both live. */
    madeBy: (by: number, target: number): boolean => makersOf(target).includes(`maker:${by}`),
    /** The role that its policies make of it; null when none lets it do anything for others. */
    holds(by: number): { name: string; most: Most } | null {
      const k = read(), rs = rulesOf(by).filter((r) => r.effect !== 'deny' && forAgents(r)), all = [...policies(k), FULL, ...(k.levels ?? []).map(ownPolicy)]
      const asked = grantsOf(by, k).some((g) => g.act.startsWith('agent:'))
      if (!rs.length) return asked ? { name: 'By permission', most: GRANT_MOST } : null
      const ps = [...new Set(rs.map((r) => r.policy))].map((id) => all.find((p) => p.id === id)!)
      return { name: ps.map((p) => p.name).join(', ').slice(0, 60), most: { percent: Math.max(0, ...ps.map((p) => p.most?.percent ?? 0)), dollars: Math.max(0, ...ps.map((p) => p.most?.dollars ?? 0)) } }
    },
    /** What the relay needs: the rules about connections, for everyone and for each who lives here. */
    forRelay(): { all: Rule[]; of: { creature: number; life: number; rules: Rule[] }[] } {
      const k = read(), gs = groups(), bare = (rs: Sourced[]): Rule[] => rulesAbout(rs, 'connection').map(({ effect, do: d, on }) => ({ effect, do: d, on }))
      return { all: bare(rulesOf(-1, k, gs)), of: h.ids().flatMap((id) => { const l = h.life(id); return l ? [{ creature: id, life: l.life, rules: bare(rulesOf(id, k, gs)) }] : [] }) }
    },
  }
}
/** One use of a grant for a role's act. `counted`: it was allowed by number, so the limits of a day are not asked. */
export type Granted = { counted: boolean; named: boolean; use(): () => void }
export type Access = ReturnType<typeof makeAccess>
