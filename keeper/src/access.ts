import { randomBytes } from 'node:crypto'
import { chmodSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { ACTIONS, COLS, decide, isAct, isThing, rulesAbout, rulesOfCell, type Cell, type Col, type Decision, type Effect, type Rule, type Sourced, type Tri } from './access-rules.ts'
import { Refused } from './minds.ts'
import { PRESETS, TOOLS, type Mode, type Tool } from './roles.ts'

/** Who may reach what, as AWS IAM has it: policies are lists of rules, and a policy is given to an agent or to a group.
 *  Kept by the helper in one file; only the person changes it, so no agent can give itself anything. Being on a board, in a
 *  room or given a connection stays what it was: a policy says what one may do there. What a policy lets one do for other
 *  agents is done by roles.ts, with its log, its limits and its undo. No policy can end a life or show a password: there
 *  is no act for it. */
export type Most = { /** the most energy it may give, in percent of one's own day */ percent: number; /** and in dollars a day for all together */ dollars: number }
export type Policy = { id: string; name: string; /** what it is for, in the person's words */ about: string; rules: Rule[]; /** for what it gives to other agents */ most?: Most }
type To = { creature: number; life: number } | { group: string }
type Given = { policy: string; to: To }
export type AccessAsk = { id: string; creature: number; life: number; act: string; /** as a rule names it */ thing: string; /** what the thing is called */ named: string; at: number; state: 'waiting' | 'done' | 'no' | 'gone'; answeredAt: number | null; say: string | null }
/** What one may do for the other agents: nothing, or what the ready-made Watcher, Helper or Admin may. */
export type Level = 'no' | 'look' | 'help' | 'manage'
type Cells = Partial<Record<Col, Cell>> & { agents?: Level }
/** One row of the grid: what the person set for everyone, for a group or for one agent. What is not set follows the row above:
 *  an agent follows its groups, a group and an agent in no group follow everyone. */
type GridRow = { to: To; cells: Cells }
type Kept = { v: 1; policies: Policy[]; given: Given[]; asks: AccessAsk[]; grid?: GridRow[] }
export type SquareView = { /** set in this row itself */ own: boolean; /** whose setting counts: this row (`own`), a group by its id, `everyone`, or `start` when nobody set anything */ from: string; all?: Tri; items?: Record<string, Tri>; level?: Level; /** the rules it comes to */ rules: Rule[] }
export type GridView = { rows: { to: { creature: number } | { group: string }; alone?: true; cells: Record<Col | 'agents', SquareView> }[]; groups: GroupView[]; /** policies written as text that count as well */ policies: number }
export type GroupView = { id: string; name: string; members: number[] }
export type PolicyView = Policy & { /** it comes with the app and cannot be changed; a copy can */ builtin: boolean; given: { creatures: number[]; groups: string[] } }
export type AccessView = { policies: PolicyView[]; groups: GroupView[]; agents: { creature: number; policies: { id: string; name: string; group?: string }[] }[]; actions: typeof ACTIONS }
/** What the board is told about one agent: the rules that speak of boards and rooms, and what the person said yes to today. */
export type AccessOf = { rules: Sourced[]; yes: { act: string; thing: string }[] }
export type AccessAnswer = { grid?: GridView; view?: AccessView; id?: string; decision?: Decision & { /** a yes of the person holds for a day */ yes?: true }; of?: AccessOf; ask?: AccessAsk
  /** every rule that counts for one, a yes of the person that holds, and what each who lives here is called in a rule: the page shows what they come to */ all?: { rules: Sourced[]; yes: { act: string; thing: string }[]; names: Record<number, string[]> } }
export type AccessCommand = { do: 'access-list' } | { do: 'access-grid' } | { do: 'access-grid-set'; to: unknown; col: unknown; set: unknown } | { do: 'access-policy-add'; set: unknown } | { do: 'access-policy-change'; id: string; set: unknown } | { do: 'access-policy-remove'; id: string }
  | { do: 'access-give'; policy: string; to: unknown; give: unknown } | { do: 'access-check'; creature: number; act: unknown; thing: unknown } | { do: 'access-rules'; creature: number }
  /** from the board, about one that it knows by its token */ | { do: 'access-of'; creature: number } | { do: 'access-ask'; creature: number; act: unknown; thing: unknown; named: unknown }
/** What this file needs of the house. */
export type AccessHost = {
  now(): number
  ids(): number[]
  /** who lives there; null when nobody does */
  life(id: number): { life: number; alone: boolean } | null
  /** the groups of roles.ts, with who lives in them now */
  groups(): GroupView[]
  /** after every change: the relay reads its part from the connections */
  changed?(): void
}

/** The group everybody here is in, also the newborn and those of paired computers. */
export const EVERYONE = 'everyone'
const DAY = 86_400_000, WAITS = 7 * DAY
const MAX_POLICIES = 100, MAX_RULES = 50, MAX_LIST = 40, MAX_WAITING = 20, MAX_ASKS = 500
const fromTools = (tools: Record<Tool, Mode>): Rule[] => ([['alone', 'allow'], ['asks', 'ask']] as const).flatMap(([m, effect]) => {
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
/** Before the person sets anything: as it was before there was any of this. */
const FIRST: Required<Cells> = { boards: { all: 'yes' }, talk: { all: 'yes' }, whiteboards: { all: 'yes' }, connections: { all: 'yes' }, agents: 'no' }
const LEVELS: Record<Exclude<Level, 'no'>, string> = { look: 'watcher', help: 'helper', manage: 'admin' }
const START: Kept = { v: 1, policies: [], given: [], asks: [] }
const MAX_APART = 500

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
  const levelRules = (v: Level): { p: Policy; rules: Rule[] } | null => { const p = v === 'no' ? null : BUILTIN.find((x) => x.id === LEVELS[v])!; return p ? { p, rules: p.rules } : null }
  function gridRules(creature: number, k: Kept, gs: GroupView[]): Sourced[] {
    const out: Sourced[] = []
    const named = (from: string) => (from === 'own' ? { name: 'Its own setting' } : from === EVERYONE || from === 'start' ? { name: 'Everyone', group: EVERYONE } : { name: gs.find((g) => g.id === from)?.name ?? 'A group', group: from })
    for (const col of Object.keys(COLS) as Col[]) for (const c of counts(creature, col, k, gs)) rulesOfCell(col, c.cells[col]!).forEach((r, i) => out.push({ ...r, policy: 'grid', n: i + 1, ...named(c.from) }))
    for (const c of counts(creature, 'agents', k, gs)) { const l = levelRules(c.cells.agents!); if (l) l.rules.forEach((r, i) => out.push({ ...r, policy: l.p.id, n: i + 1, ...named(c.from), name: l.p.name })) }
    return out
  }
  function rulesOf(creature: number, k = read(), gs = groups()): Sourced[] {
    const l = h.life(creature), all = policies(k)
    const from = (g: Given): { group?: string } | null => ('group' in g.to ? (g.to.group === EVERYONE || gs.some((x) => x.id === (g.to as { group: string }).group && x.members.includes(creature)) ? { group: g.to.group } : null) : l && g.to.creature === creature && g.to.life === l.life ? {} : null)
    return [...gridRules(creature, k, gs), ...k.given.flatMap((g) => {
      const p = all.find((x) => x.id === g.policy), f = p && from(g)
      return f ? p.rules.map((r, i) => ({ ...r, policy: p.id, name: p.name, n: i + 1, ...f })) : []
    })]
  }
  /** All that an agent is called in a rule. */
  const namesOf = (creature: number, gs = groups()) => [`agent:${creature}`, `group:${EVERYONE}`, ...gs.filter((g) => g.id !== EVERYONE && g.members.includes(creature)).map((g) => `group:${g.id}`)]
  const yesOf = (creature: number, k = read()) => { const l = h.life(creature)?.life; return k.asks.filter((a) => a.creature === creature && a.life === l && a.state === 'done' && h.now() < (a.answeredAt ?? 0) + DAY) }
  /** Whether it may, with a yes of the person counted in. */
  function may(creature: number, act: string, names: string[]): AccessAnswer['decision'] {
    const d = decide(rulesOf(creature), act, names)
    return d.effect === 'ask' && yesOf(creature).some((a) => a.act === act && names.includes(a.thing)) ? { ...d, effect: 'allow', yes: true } : d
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
    if (touched || asks.length !== k.asks.length) save({ ...k, asks }, true)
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
      return col === 'agents' ? { own, from: c.from, level: c.cells.agents!, rules: levelRules(c.cells.agents!)?.rules ?? [] } : { own, from: c.from, all: c.cells[col]!.all, items: c.cells[col]!.items ?? {}, rules: rulesOfCell(col, c.cells[col]!) }
    }
    const cols = [...(Object.keys(COLS) as Col[]), 'agents' as const]
    const forGroup = (id: string) => Object.fromEntries(cols.map((col) => { const r = rowOf(k, { group: id }), all = rowOf(k, { group: EVERYONE }); return [col, r && r.cells[col] !== undefined ? square([{ from: 'own', cells: r.cells }], col, true) : square([all && all.cells[col] !== undefined ? { from: EVERYONE, cells: all.cells } : { from: 'start', cells: FIRST }], col, false)] })) as GridView['rows'][number]['cells']
    return {
      rows: [...gs.map((g) => ({ to: { group: g.id }, cells: forGroup(g.id) })), ...h.ids().flatMap((id) => { const l = h.life(id); return l ? [{ to: { creature: id }, ...(l.alone ? { alone: true as const } : {}), cells: Object.fromEntries(cols.map((col) => { const cs = counts(id, col, k, gs); return [col, square(cs, col, cs[0]!.from === 'own')] })) as GridView['rows'][number]['cells'] }] : [] })],
      groups: gs, policies: k.given.filter((g) => ('group' in g.to ? gs.some((x) => x.id === (g.to as { group: string }).group) : lives(g.to))).length,
    }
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
          if (col !== 'agents' && !(typeof col === 'string' && col in COLS)) throw new Refused(400, 'col is boards, talk, whiteboards, connections or agents')
          // null: this row says nothing of it any more, and follows the one above
          const set = c.set === null ? undefined : col === 'agents' ? (['no', 'look', 'help', 'manage'].includes(c.set as string) ? (c.set as Level) : null) : checkCell(c.set)
          if (set === null) throw new Refused(400, 'for other agents say no, look, help or manage')
          if (set !== undefined && col === 'agents' && set !== 'no' && 'creature' in to && h.life(to.creature)?.alone) throw new Refused(409, 'it lives on its own, so it cannot look after others')
          const live = (k.grid ?? []).filter((r) => ('group' in r.to ? gs.some((x) => x.id === (r.to as { group: string }).group) : lives(r.to)))
          const cells: Cells = { ...(live.find((r) => same(r.to, to))?.cells ?? {}) }
          if (set === undefined) delete cells[col as Col]; else (cells as Record<string, unknown>)[col as string] = set
          const rest = live.filter((r) => !same(r.to, to))
          save({ ...k, grid: Object.keys(cells).length ? [...rest, { to, cells }] : rest })
          return {}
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
          return { of: { rules: rulesOf(id).filter((r) => rulesAbout([r], 'board').length || rulesAbout([r], 'chat').length), yes: yesOf(id).map((a) => ({ act: a.act, thing: a.thing })) } }
        }
        case 'access-ask': {
          const id = c.creature as number, l = h.life(id), a = act(c.act), t = thing(c.thing)
          if (!l) throw new Refused(409, 'nobody lives there')
          sweep()
          const k = read(), mine = k.asks.filter((x) => x.creature === id && x.life === l.life), like = mine.filter((x) => x.act === a && x.thing === t)
          const waits = like.find((x) => x.state === 'waiting')
          if (waits) return { ask: waits }
          if (like.some((x) => x.state === 'no' && h.now() < (x.answeredAt ?? 0) + DAY)) throw new Refused(403, 'your person said no to that. Do not ask for it again today')
          if (mine.filter((x) => x.state === 'waiting').length >= MAX_WAITING || k.asks.length >= MAX_ASKS) throw new Refused(429, 'too much waits for a yes from your person already')
          const ask: AccessAsk = { id: newId('g', 6), creature: id, life: l.life, act: a, thing: t, named: line(c.named, 'its name', 200, true), at: h.now(), state: 'waiting', answeredAt: null, say: null }
          save({ ...k, asks: [...k.asks, ask] }, true)
          return { ask }
        }
        default: throw new Refused(400, 'unknown command')
      }
    },
    /** What waits, and what was answered in the last 7 days. */
    asks(): AccessAsk[] { sweep(); return read().asks.toReversed() },
    /** The person's yes holds for a day; whoever asked tries again. */
    answer(id: string, yes: boolean, why: unknown): AccessAsk {
      sweep()
      const k = read(), a = k.asks.find((x) => x.id === id)
      if (!a) throw new Refused(404, 'no such question')
      if (a.state !== 'waiting') throw new Refused(409, 'this was answered already, or waits no more')
      const next: AccessAsk = { ...a, state: yes ? 'done' : 'no', answeredAt: h.now(), say: !yes && why ? line(why, 'why', 500) : null }
      save({ ...k, asks: k.asks.map((x) => (x === a ? next : x)) }, true)
      return next
    },
    may, rulesOf,
    /** For roles.ts: what the policies say of one tool, used by one agent for another (null: for the house). */
    tool(by: number, tool: Tool, target: number | null): Effect | null {
      const d = decide(rulesOf(by), `agent:${tool}`, target === null ? ['agent:*'] : namesOf(target))
      return d.effect === 'none' ? null : d.effect
    },
    /** Whether some rule lets it do anything for that one. */
    reaches(by: number, target: number): boolean {
      const names = namesOf(target)
      return rulesOf(by).some((r) => r.effect !== 'deny' && forAgents(r) && r.on.some((p) => names.some((n) => p === '*' || p === n || (p.endsWith(':*') && n.startsWith(p.slice(0, -1))))))
    },
    /** The role that its policies make of it; null when none lets it do anything for others. */
    holds(by: number): { name: string; most: Most } | null {
      const rs = rulesOf(by).filter((r) => r.effect !== 'deny' && forAgents(r)), all = policies()
      if (!rs.length) return null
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
export type Access = ReturnType<typeof makeAccess>
