import { randomBytes } from 'node:crypto'
import { chmodSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { isDeepStrictEqual } from 'node:util'
import type { Granted } from './access.ts'
import type { ConnectionCommand } from './connections.ts'
import type { Command, ModelCommand, Result } from './helper.ts'
import { Refused } from './minds.ts'
import { CLAUDE, type Limit } from './models.ts'
import type { Quota } from './settings.ts'

/** Roles: one creature looks after others. What a role may do is kept and checked here, in the helper, at every single act:
 *  what the creature is told of it is only a description. There is no tool to end a life, to see a password, to change a role
 *  or to give one, so no role can. A connection is given without its secret, and what is read goes through `clean`. */
export const TOOLS = ['how', 'story', 'thoughts', 'talks', 'remind', 'wake', 'pause', 'rest', 'stop', 'limits', 'room', 'energy', 'restart', 'model', 'computer', 'join', 'board', 'connection', 'save', 'back', 'born', 'breed', 'copy', 'end'] as const
export type RoleTool = (typeof TOOLS)[number]
/** `own` is no part of a role: it is one choosing the model it thinks with itself, which the Access page lets it do. It has an
 *  act of its own, as a rule about every agent also names the one that has the rule. */
export type Tool = RoleTool | 'own'
/** What is read of one: allowed once, it may be read for a day. */
export const READS = ['story', 'thoughts', 'talks'] as const
export type Read = (typeof READS)[number]
/** These are not done to one creature. */
const FOR_ALL: readonly Tool[] = ['computer', 'board', 'born']
/** `asks`: a person has to say yes each time. */
export type Mode = 'no' | 'asks' | 'alone'
export type Living = { creature: number; life: number }
export type Role = {
  id: string; name: string; /** what it is there for, in the person's words */ job: string; who: Living
  /** all: also those that are born later */
  over: { all: boolean; /** the ones it made itself, also those it makes later */ made?: true; creatures: Living[]; groups: string[] }
  tools: Record<RoleTool, Mode>
  /** the most energy it may give: in percent of a creature's own day, and in dollars a day for all of them together */
  most: { percent: number; dollars: number }
}
export type Group = { id: string; name: string; members: Living[] }
/** What a yes to one act can allow from now on: for whom it was asked, all whom the same one looks after now, and the small acts that are allowed together. */
export type Standing = { tool: RoleTool; one: number; all: number[]; daily: RoleTool[] }
export type ActState = 'waiting' | 'running' | 'done' | 'failed' | 'no' | 'gone' | 'undone'
export type ActView = { id: number; at: number; /** null: the person did it */ role: { id: string; name: string } | null; by: number | null; tool: Tool; /** null: not about one creature. Of one that was woken: who it is, once it is there */ target: number | null
  /** the other way round: it goes on after a pause */ off?: true; /** limits: below 0 is less */ percent?: number; /** a reminder, or the first words to someone new */ words?: string
  /** the model, connection, version, room or board */ pick?: string; /** what that is called */ named?: string; /** how long someone new lives */ days?: number
  why: string | null; asked: boolean; state: ActState; answeredAt: number | null; say: string | null; canUndo: boolean }
export type RoleView = Omit<Role, 'who' | 'over'> & { who: number; /** coming: it is being born; gone: it lives no more */ holder: 'here' | 'coming' | 'gone'; over: { all: boolean; made?: true; creatures: number[]; groups: string[] }; today: number; waits: number }
/** What a creature with a role is told of it. */
export type MyRole = { name: string; job: string; tools: Partial<Record<Tool, Mode>>; most: Role['most']; over: number[]; stopped: boolean; answers: ActView[]
  /** it has no role: it may only choose its own model */ just?: true }
/** What there is to choose from for its tools; without a secret. */
export type Choices = { models?: Named[]; connections?: Named[]; /** of the one it was asked about, newest first */ versions?: (Named & { at: number })[]
  /** the models it may think with itself. `now`: it does; `asks`: after a yes */ own?: (Named & { now?: true; asks?: true })[] }
type Named = { id: string; name: string }
export type RoleAnswer = { choices?: Choices; texts?: string[]; /** tools that cannot work on this computer */ cannot?: Tool[];  roles?: RoleView[]; groups?: { id: string; name: string; members: number[] }[]; stopped?: boolean; log?: ActView[]; mine?: MyRole | null; act?: ActView; id?: string
  /** the helper allowed it, but whoever asked has to do it, and to say what came of it */ yours?: true }
export type RoleCommand = { do: 'role-list' } | { do: 'role-log'; before?: number } | { do: 'role-stop'; stop: unknown }
  | { do: 'role-add'; set: unknown; /** with `who: "new"`: how the helper made for it is born */ birth?: unknown } | { do: 'role-change'; id: string; set: unknown } | { do: 'role-remove'; id: string }
  | { do: 'group-add'; set: unknown } | { do: 'group-change'; id: string; set: unknown } | { do: 'group-remove'; id: string }
  /** from the person */ | { do: 'role-do'; act: unknown } | { do: 'role-undo'; id: number }
  /** from a creature, whom the board knows by its token */ | { do: 'role-mine'; by: number } | { do: 'role-act'; by: number; act: unknown }
  | { do: 'role-choices'; by: number; target?: number } /** which models there are for its own thinking, allowed or not */ | { do: 'role-models'; by: number } /** takes every password and key out of what is about to be read */ | { do: 'role-clean'; target: number; texts: string[] }
  /** what came of one that was `yours` */ | { do: 'role-done'; id: number; ok: boolean; error?: string }

/** What this file needs of the creatures here. */
export type RoleHost = {
  now(): number
  ids(): number[]
  /** who lives there, by the helper's own record; null when nobody does or it cannot be read */
  life(id: number): { life: number; alone: boolean } | null
  /** a life that is being prepared there */
  coming(id: number): number | null
  paused(id: number): boolean
  run(c: Command | ModelCommand | ConnectionCommand, id: number): Promise<Result>
  restart(id: number): Promise<void>
  /** asks its engine to end the wake that runs, with time to finish */
  rest(id: number): Promise<void>
  /** the same, with no time to finish */
  stop(id: number): Promise<void>
  /** the versions it can go back to, newest first */
  versions(id: number): (Named & { at: number })[]
  /** how the wakes ended that began after that, newest first. Without those that still run */
  ended(id: number, since: number): string[]
  /** wakes somebody new; answers who */
  born(b: { words: string; days: number; model?: string; limit?: Limit }): Promise<Living>
  /** a child of two who live here, with what goes along when nobody chooses */
  breed(b: { a: number; b: number; words: string; days: number; model?: string; limit?: Limit }): Promise<Living>
  /** somebody with the whole mind of that one, as a guest until the person keeps it */
  copy(of: number): Promise<Living>
  /** ends that life now. It cannot be undone */
  end(id: number): Promise<void>
  /** told who has which role whenever that is different now, and every minute: see role-names.ts */
  named?(l: { creature: number; life: number; name: string }[]): void
  /** told who made whom, so that access can speak of "only the ones it made itself" */
  made?(by: number, who: Living): void
  /** restarts this computer, a moment after it answered. Left out: that cannot be done from here */
  reboot?(): void
  /** every password and key that this one has, or that a connection has */
  secrets(id: number): string[]
  note(id: number, text: string): void
  /** what this one is told of its role besides what its person wrote */
  words?(by: number): string | null
  /** What the policies say (access.ts). One whom they let do something for others has a role by that alone, without one that
   *  was made for it; a never of theirs counts over what a role says, and so does an ask first. */
  policy?: {
    holds(by: number): { name: string; most: Role['most'] } | null
    /** null: no rule speaks of it. `target` null: what is not done to one creature */
    tool(by: number, tool: Tool, target: number | null): 'allow' | 'ask' | 'deny' | null
    reaches(by: number, target: number): boolean
    /** whether that one was made by this one, and both still live */
    madeBy(by: number, target: number): boolean
    /** whether it may choose this model for itself; without one: whether there can be any that it may */
    own(by: number, model?: string): 'allow' | 'ask' | 'deny' | null
    /** what the person let it do for all of these because it asked for that; none: for the house */
    granted?(by: number, tool: Tool, targets: number[]): Granted | null
  }
}

const DAY = 86_400_000
const KEEP = 90 * DAY, WAITS = 7 * DAY
const MAX_ROLES = 50, MAX_GROUPS = 100, MAX_LOG = 100, MAX_WAITING = 20
/** How often in 24 hours a role may do this with one creature, whatever else it may; and all it may do together. */
const OFTEN: Record<Tool, number> = { own: 6, how: Infinity, story: 4, thoughts: 4, talks: 4, remind: 10, wake: 4, pause: 10, rest: 6, stop: 4, limits: 2, room: 2, energy: 2, restart: 3, model: 2, computer: 1, join: 5, board: 3, connection: 5, save: 3, back: 2, born: 1, breed: 2, copy: 2, end: 2 }
const MOST_ACTS = 300
/** The most a day for each one it makes with a permission it asked for, where its model costs money. */
const NEW_DOLLARS = 2
/** What can be allowed for good with one yes: not what makes or ends somebody, opens a mind, or reaches the whole house. */
export const STANDING: readonly RoleTool[] = ['how', 'story', 'remind', 'wake', 'pause', 'rest', 'stop', 'limits', 'room', 'energy', 'restart', 'model', 'join', 'connection', 'save', 'back']
/** Small help that can be undone or does no harm: allowed in one go. */
const DAILY: readonly RoleTool[] = ['remind', 'wake', 'pause', 'rest', 'restart', 'save']
/** Most that one yes for good is for. */
const MAX_STANDING = 40
const ASK = 'You can ask for it with ask_permission'
const NO_REBOOT = 'this computer cannot be restarted from here'
/** What a command of the person can be. */
const BY_WORD: readonly Tool[] = ['wake', 'pause', 'rest', 'energy', 'restart', 'save', 'room']
/** What the caller does itself, as the helper opens neither the chat nor the boards. */
export const THEIRS: readonly Tool[] = ['remind', 'room', 'join', 'board']
/** The most money a day that one gets with a paid model it chose itself, when it had no limit in money before. */
const OWN_DOLLARS = 2
/** After so many wakes in a row that failed it goes back to the model before; one that has worked already gets more of them. */
const FAILS = { new: 1, worked: 3 }
/** Claude's own models, which one chooses as if each was a model of its own. */
export const FAMILIES: readonly Named[] = [{ id: 'opus', name: 'Claude Opus' }, { id: 'sonnet', name: 'Claude Sonnet' }, { id: 'haiku', name: 'Claude Haiku' }]
/** How long someone new lives when nobody said. */
const NEW_DAYS = 90
const LONGEST = 200

const all = (m: Mode) => Object.fromEntries(TOOLS.map((t) => [t, m])) as Record<RoleTool, Mode>
const everyTool = all
/** As the design has them: what cannot be taken back, or reaches far, asks first. */
const HELP: Record<RoleTool, Mode> = { ...all('alone'), thoughts: 'no', talks: 'no', connection: 'no', born: 'no', breed: 'no', copy: 'no', end: 'no', rest: 'asks', stop: 'asks', limits: 'asks', model: 'asks', computer: 'asks', join: 'asks', board: 'asks', back: 'asks' }
/** What a new role can begin with. */
export const PRESETS: Record<'watch' | 'help' | 'all', Record<RoleTool, Mode>> = {
  watch: { ...all('no'), how: 'alone', story: 'alone', remind: 'asks', save: 'alone' }, help: HELP,
  all: { ...all('alone'), thoughts: 'asks', talks: 'asks', connection: 'asks', born: 'asks', breed: 'no', copy: 'no', end: 'no' },
}
export const HOUSEKEEPER = { name: 'Housekeeper', job: 'Look after everyone here. See how they are, remind them of what they meant to do, wake one that is needed, and help one that is stuck. Change as little as you can, and say why.', tools: HELP, most: { percent: 20, dollars: 2 } }

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const only = (o: Record<string, unknown>, keys: string[]) => { const x = Object.keys(o).filter((k) => !keys.includes(k)); if (x.length) throw new Refused(400, `unexpected fields: ${x.join(', ')}`) }
const HIDDEN = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069]+/g
const line = (v: unknown, what: string, max: number): string => {
  const s = typeof v === 'string' ? v.replace(HIDDEN, ' ').replace(/\s+/g, ' ').trim() : ''
  if (!s || s.length > max) throw new Refused(400, `${what} must be 1 to ${max} characters`)
  return s
}
const text = (v: unknown, what: string, max: number): string => {
  if (typeof v !== 'string' || v.length > max) throw new Refused(400, `${what} must be up to ${max} characters`)
  return v.replace(HIDDEN, ' ').trim()
}
const nextMidnight = (t: number) => { const d = new Date(t); d.setHours(24, 0, 0, 0); return d.getTime() }
const midnight = (t: number) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime() }
const upTo5 = (v: number) => Math.min(1, Math.ceil(v * 20 - 1e-9) / 20)

type Args = Pick<ActView, 'off' | 'percent' | 'words' | 'pick' | 'named' | 'days'>
type Undo = { do: 'pause' | 'go' } | { do: 'energy' } | { do: 'version' | 'back'; id: string } | { do: 'connection'; id: string } | { do: 'was'; before: Had; after: Had } | { do: 'own'; before: Thinks; after: Thinks }
type Row = { id: number; at: number; role: string | null; role_name: string | null; by_creature: number | null; by_life: number | null; tool: Tool; target: number; target_life: number; args: string; why: string | null; asked: number; state: ActState; answered_at: number | null; say: string | null; undo: string | null; dollars: number }
type Had = { kind: 'limit'; model: string; limit: Limit } | { kind: 'quota'; quota: Quota }
/** What one thinks with; `family`: which of Claude's own models, for its everyday wakes. */
type Thinks = { model: string; limit: Limit; family?: string }
/** One that chose its model itself. `base`: what its person set last; `good`: what it goes back to; `worked`: a wake with the
 *  new one ended well. */
type Chosen = { creature: number; life: number; act: number; at: number; worked: number; base: string; good: string; after: string }
type Act = { tool: Tool; target: number; why: string | null; args: Args }

/** One act as it was asked for, checked for its form only. */
function readAct(v: unknown): Act {
  if (!isObj(v)) throw new Refused(400, 'an act must be an object')
  only(v, ['tool', 'target', 'why', 'percent', 'words', 'off', 'pick', 'named', 'days'])
  if (typeof v.tool !== 'string' || !([...TOOLS, 'own'] as readonly string[]).includes(v.tool) || v.tool === 'how') throw new Refused(400, `what to do must be one of ${TOOLS.filter((t) => t !== 'how').join(', ')}`)
  const tool = v.tool as Tool
  const target = FOR_ALL.includes(tool) && (v.target === undefined || v.target === null) ? NOBODY : v.target
  if (typeof target !== 'number' || !Number.isInteger(target) || (target === NOBODY) !== FOR_ALL.includes(tool)) throw new Refused(400, 'target must be a creature id')
  const whole = (n: unknown, lo: number, hi: number): n is number => typeof n === 'number' && Number.isInteger(n) && n >= lo && n <= hi
  if ((tool === 'energy' || tool === 'room') && !whole(v.percent, 1, 100)) throw new Refused(400, `say how much more ${tool}, from 1 to 100 percent`)
  if (tool === 'limits' && (!whole(v.percent, -90, 100) || v.percent === 0)) throw new Refused(400, 'say how much more or less it may use, from -90 to 100 percent')
  if (v.off !== undefined && (tool !== 'pause' || v.off !== true)) throw new Refused(400, 'only a pause has an off')
  if (v.days !== undefined && !whole(v.days, 1, 3650)) throw new Refused(400, 'say how many days it lives, from 1 to 3650')
  const said = (what: string, none: string) => { const s = text(v.words ?? '', what, 1000); if (!s) throw new Refused(400, none); return s }
  const args: Args = {
    ...(v.off ? { off: true as const } : {}), ...(['energy', 'room', 'limits'].includes(tool) ? { percent: v.percent as number } : {}),
    ...(tool === 'remind' ? { words: said('the reminder', 'say what to remind it of') } : tool === 'born' || tool === 'breed' ? { words: said('its first words', 'say what it is told when it wakes'), days: (v.days as number | undefined) ?? NEW_DAYS } : {}),
    ...(PICKS[tool] ? { pick: line(v.pick, `the ${PICKS[tool]}`, LONGEST) } : tool === 'born' && v.pick !== undefined ? { pick: line(v.pick, 'the model', LONGEST) } : {}),
    // rooms and boards are looked up by whoever has them
    ...(tool === 'join' || tool === 'board' ? { named: line(v.named, 'its name', LONGEST) } : {}),
    // the other parent, by its number
    ...(tool === 'breed' ? { pick: mate(v.pick), named: line(v.named, 'the name of the other parent', LONGEST) } : {}),
  }
  return { tool, target, why: v.why === undefined || v.why === null || v.why === '' ? null : line(v.why, 'why', 500), args }
}
const mate = (v: unknown): string => { if (typeof v !== 'string' || !/^\d{1,9}$/.test(v)) throw new Refused(400, 'say the other parent'); return v }
/** What has to be chosen for these. */
const PICKS: Partial<Record<Tool, string>> = { model: 'model', own: 'model', connection: 'connection', back: 'version', join: 'room', board: 'board' }
/** The target of what is not about one creature, as the log keeps it. */
const NOBODY = 0
/** What a no is about: another percentage or other words are the same question again. */
const about = (args: Args) => `${args.off === true} ${args.pick ?? ''}`

export function makeRoles(file: string, h: RoleHost) {
  const db = new DatabaseSync(file)
  try { chmodSync(file, 0o600) } catch { /* not ours to change */ }
  db.exec(`PRAGMA busy_timeout = 5000; PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS roles (id TEXT PRIMARY KEY, data TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS groups (id TEXT PRIMARY KEY, data TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS acts (id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL, role TEXT, role_name TEXT, by_creature INTEGER, by_life INTEGER, tool TEXT NOT NULL, target INTEGER NOT NULL, target_life INTEGER NOT NULL,
      args TEXT NOT NULL, why TEXT, asked INTEGER NOT NULL, state TEXT NOT NULL, answered_at INTEGER, say TEXT, undo TEXT, dollars REAL NOT NULL DEFAULT 0);
    CREATE INDEX IF NOT EXISTS acts_role ON acts(role, at);
    /* who was paused by a role, or by a command: a role never lets one go on that the person paused */
    CREATE TABLE IF NOT EXISTS pauses (creature INTEGER PRIMARY KEY, life INTEGER NOT NULL, act INTEGER NOT NULL);
    /* energy given for a day, and what there was before */
    CREATE TABLE IF NOT EXISTS gifts (creature INTEGER PRIMARY KEY, life INTEGER NOT NULL, act INTEGER NOT NULL, until INTEGER NOT NULL, before TEXT NOT NULL, after TEXT NOT NULL);
    /* limits a role changed: what they were when a person set them last. Step by step it never gets further from there than it may */
    CREATE TABLE IF NOT EXISTS limits (creature INTEGER NOT NULL, kind TEXT NOT NULL, life INTEGER NOT NULL, base TEXT NOT NULL, after TEXT NOT NULL, PRIMARY KEY (creature, kind));
    CREATE TABLE IF NOT EXISTS chosen (creature INTEGER PRIMARY KEY, life INTEGER NOT NULL, act INTEGER NOT NULL, at INTEGER NOT NULL, worked INTEGER NOT NULL, base TEXT NOT NULL, good TEXT NOT NULL, after TEXT NOT NULL)`)
  db.prepare("UPDATE acts SET state = 'failed', say = 'the helper stopped in the middle of it: it may have been done, or not' WHERE state = 'running'").run()
  const all = <T>(sql: string, ...a: (string | number | null)[]) => db.prepare(sql).all(...a) as unknown as T[]
  const one = <T>(sql: string, ...a: (string | number | null)[]) => db.prepare(sql).get(...a) as unknown as T | undefined
  const run = (sql: string, ...a: (string | number | null)[]) => db.prepare(sql).run(...a)

  const roles = (): Role[] => all<{ data: string }>('SELECT data FROM roles ORDER BY rowid').map((r) => JSON.parse(r.data) as Role)
  const groups = (): Group[] => all<{ data: string }>('SELECT data FROM groups ORDER BY rowid').map((r) => JSON.parse(r.data) as Group)
  const tellNames = () => { try { h.named?.(roles().map((r) => ({ creature: r.who.creature, life: r.who.life, name: r.name }))) } catch (err) { console.error('the names of the roles could not be kept:', (err as Error).message) } }
  const saveRole = (r: Role) => { run('INSERT INTO roles VALUES (?, ?) ON CONFLICT DO UPDATE SET data = excluded.data', r.id, JSON.stringify(r)); tellNames() }
  const saveGroup = (g: Group) => { run('INSERT INTO groups VALUES (?, ?) ON CONFLICT DO UPDATE SET data = excluded.data', g.id, JSON.stringify(g)) }
  const stopped = () => one("SELECT 1 AS y FROM meta WHERE key = 'stopped'") !== undefined
  const lives = (l: Living) => h.life(l.creature)?.life === l.life
  /** The role of whoever lives there; none while it lives on its own. */
  const roleOf = (creature: number): Role | undefined => roles().find((r) => r.who.creature === creature && lives(r.who) && !h.life(creature)!.alone) ?? byPolicy(creature)
  /** The role that policies alone make of one. Its id says whose it is, so that the log and a yes find it again. */
  function byPolicy(creature: number): Role | undefined {
    const l = h.life(creature), p = l && !l.alone ? h.policy?.holds(creature) : null
    return p ? { id: `p${creature}`, name: p.name, job: '', who: { creature, life: l!.life }, over: { all: false, creatures: [], groups: [] }, tools: everyTool('no'), most: p.most } : undefined
  }
  /** One without a role that may choose its own model: that is kept, asked and undone as what a role does. It is no role for
   *  anybody else, so others may help it as before. */
  function justOwn(creature: number): Role | undefined {
    const l = h.life(creature)
    return l && !l.alone && ownMode(creature) !== 'no' ? { id: `p${creature}`, name: 'Its own model', job: '', who: { creature, life: l.life }, over: { all: false, creatures: [], groups: [] }, tools: everyTool('no'), most: { percent: 0, dollars: 0 } } : undefined
  }
  /** Whether one may choose this model for itself; without one: whether there can be any. */
  const ownMode = (creature: number, model?: string): Mode => { const p = h.policy?.own(creature, model) ?? null; return p === 'allow' ? 'alone' : p === 'ask' ? 'asks' : 'no' }
  const roleById = (id: string | null): Role | undefined => roles().find((r) => r.id === id) ?? (id && /^p\d{1,9}$/.test(id) ? byPolicy(Number(id.slice(1))) ?? justOwn(Number(id.slice(1))) : undefined)
  /** Whether a role may use a tool for one (`NOBODY`: for the house): what the role says and what the policies say, the stricter
   *  of the two where both speak. */
  function modeOf(r: Role, tool: Tool, target: number, pick?: string): Mode {
    if (tool === 'own') return target === r.who.creature ? ownMode(target, pick) : 'no'
    // it asked for just this, and the person said yes: no yes each time any more
    if (h.policy?.granted?.(r.who.creature, tool, target === NOBODY ? [] : [target])) return 'alone'
    const p = h.policy?.tool(r.who.creature, tool, target === NOBODY ? null : target) ?? null, own = r.tools[tool] ?? 'no'
    // seeing how they are cannot wait for a yes
    const said: Mode | null = p === null ? null : p === 'deny' ? 'no' : p === 'ask' && tool !== 'how' ? 'asks' : 'alone'
    return said === null ? own : said === 'no' || own === 'no' ? said : said === 'asks' || own === 'asks' ? 'asks' : 'alone'
  }
  /** The most it may do with a tool for anyone it looks after: what it is told of its role. */
  const bestOf = (r: Role, tool: RoleTool, over: number[]): Mode => { const ms = (FOR_ALL.includes(tool) ? [NOBODY] : over).map((t) => modeOf(r, tool, t)); return ms.includes('alone') ? 'alone' : ms.includes('asks') ? 'asks' : 'no' }
  /** Whether a role looks after whoever lives there now. Never itself. */
  function covers(r: Role, creature: number, gs = groups()): boolean {
    const l = h.life(creature)
    if (!l || creature === r.who.creature) return false
    const it = (x: Living) => x.creature === creature && x.life === l.life
    return r.over.all || (r.over.made === true && (h.policy?.madeBy(r.who.creature, creature) ?? false)) || r.over.creatures.some(it) || gs.some((g) => r.over.groups.includes(g.id) && g.members.some(it)) || (h.policy?.reaches(r.who.creature, creature) ?? false)
  }
  const viewOf = (a: Row): ActView => ({ id: a.id, at: a.at, role: a.role === null ? null : { id: a.role, name: a.role_name! }, by: a.by_creature, tool: a.tool, target: a.target === NOBODY ? null : a.target, ...(JSON.parse(a.args) as Args), why: a.why, asked: a.asked === 1, state: a.state, answeredAt: a.answered_at, say: a.say, canUndo: a.state === 'done' && a.undo !== null && undoable(a) })
  const get = (id: unknown): Row => { const a = typeof id === 'number' && Number.isInteger(id) ? one<Row>('SELECT * FROM acts WHERE id = ?', id) : undefined; if (!a) throw new Refused(404, 'no such thing in the log'); return a }
  function undoable(a: Row): boolean {
    const u = JSON.parse(a.undo!) as Undo
    if (h.life(a.target)?.life !== a.target_life) return false
    if (u.do === 'back' || u.do === 'connection' || u.do === 'was' || u.do === 'own') return true
    if (u.do === 'go') return one('SELECT 1 AS y FROM pauses WHERE creature = ? AND act = ?', a.target, a.id) !== undefined
    if (u.do === 'pause') return !h.paused(a.target)
    return u.do === 'version' || one('SELECT 1 AS y FROM gifts WHERE creature = ? AND act = ?', a.target, a.id) !== undefined
  }

  // ---- what a person sets up
  const living = (id: unknown): Living => {
    const l = typeof id === 'number' && h.ids().includes(id) ? h.life(id) : null
    if (!l) throw new Refused(409, 'nobody lives there')
    return { creature: id as number, life: l.life }
  }
  /** Those named, each as who lives there now. One that was there before and has died since is left out. */
  const several = (v: unknown, had: Living[] = []): Living[] => {
    if (!Array.isArray(v) || v.length > 250) throw new Refused(400, 'creatures must be a list of creature ids')
    return [...new Set(v)].flatMap((id) => (had.some((l) => l.creature === id && !lives(l)) && !h.life(id as number) ? [] : [living(id)]))
  }
  function checkRole(v: unknown, id: string, old?: Role, who?: Living): Role {
    if (!isObj(v)) throw new Refused(400, 'a role must be an object')
    only(v, ['name', 'job', 'who', 'over', 'tools', 'most'])
    const base: Omit<Role, 'who'> & { who: Living | null } = old ?? { id, name: HOUSEKEEPER.name, job: '', who: null, over: { all: false, creatures: [], groups: [] }, tools: everyTool('no'), most: { percent: 0, dollars: 0 } }
    const holder = who ?? (v.who === undefined ? base.who : living(v.who))
    if (!holder) throw new Refused(400, 'say who has this role')
    if (who === undefined && h.life(holder.creature)?.alone) throw new Refused(409, 'it lives on its own, so it cannot look after others')
    if (roles().some((r) => r.id !== id && r.who.creature === holder.creature && r.who.life === holder.life)) throw new Refused(409, 'it has a role already; change that one')
    let { over, tools, most } = base
    if (v.over !== undefined) {
      if (!isObj(v.over)) throw new Refused(400, 'over must say whom it looks after')
      only(v.over, ['all', 'made', 'creatures', 'groups'])
      const g = v.over.groups ?? [], known = groups()
      if (!Array.isArray(g) || !g.every((x) => known.some((y) => y.id === x))) throw new Refused(400, 'no such group')
      over = { all: v.over.all === true, ...(v.over.made === true ? { made: true as const } : {}), creatures: several(v.over.creatures ?? [], over.creatures).filter((l) => l.creature !== holder.creature), groups: [...new Set(g as string[])] }
    }
    if (!over.all && !over.made && !over.creatures.length && !over.groups.length) throw new Refused(400, 'choose whom it looks after')
    if (v.tools !== undefined) {
      if (!isObj(v.tools)) throw new Refused(400, 'tools must say for each: no, asks or alone')
      only(v.tools, [...TOOLS])
      if (!Object.values(v.tools).every((m) => m === 'no' || m === 'asks' || m === 'alone')) throw new Refused(400, 'a tool is no, asks or alone')
      if (v.tools.how === 'asks') throw new Refused(400, 'seeing how they are is no or alone')
      tools = { ...tools, ...v.tools as Partial<Record<RoleTool, Mode>> }
    }
    if (v.most !== undefined) {
      if (!isObj(v.most)) throw new Refused(400, 'most must be percent and dollars')
      only(v.most, ['percent', 'dollars'])
      const { percent, dollars } = { ...most, ...v.most } as Role['most']
      if (!Number.isInteger(percent) || percent < 0 || percent > 100) throw new Refused(400, 'it may give 0 to 100 percent more')
      if (typeof dollars !== 'number' || !Number.isFinite(dollars) || dollars < 0 || dollars > 1000 || Math.round(dollars * 100) / 100 !== dollars) throw new Refused(400, 'dollars must be an amount up to 1000')
      most = { percent, dollars }
    }
    return { id, name: v.name === undefined ? base.name : line(v.name, 'the name of a role', 60), job: v.job === undefined ? base.job : text(v.job, 'what it is there for', 1000), who: holder, over, tools, most }
  }
  function checkGroup(v: unknown, id: string, old?: Group): Group {
    if (!isObj(v)) throw new Refused(400, 'a group must be an object')
    only(v, ['name', 'members'])
    const name = v.name === undefined && old ? old.name : line(v.name, 'the name of a group', 60)
    if (groups().some((g) => g.id !== id && g.name.toLowerCase() === name.toLowerCase())) throw new Refused(409, 'there is a group of this name already')
    return { id, name, members: v.members === undefined && old ? old.members : several(v.members ?? [], old?.members) }
  }
  const roleView = (r: Role): RoleView => ({ ...r, who: r.who.creature, holder: lives(r.who) ? 'here' : h.coming(r.who.creature) === r.who.life ? 'coming' : 'gone', over: { all: r.over.all, ...(r.over.made ? { made: true as const } : {}), creatures: r.over.creatures.filter(lives).map((l) => l.creature), groups: r.over.groups },
    today: one<{ n: number }>("SELECT count(*) AS n FROM acts WHERE role = ? AND at >= ? AND state IN ('done', 'undone')", r.id, midnight(h.now()))!.n, waits: one<{ n: number }>("SELECT count(*) AS n FROM acts WHERE role = ? AND state = 'waiting'", r.id)!.n })

  // ---- acts
  /** Why this may not be done by this role now; null when it may. Asked before an act and again after a yes. */
  function barred(r: Role | undefined, a: { tool: Tool; target: number; args: string | Args }, any = false): string | null {
    if (!r || !lives(r.who)) return 'you have no role'
    if (stopped()) return 'your person has stopped all helpers for now'
    if (a.tool === 'own') return modeOf(r, 'own', a.target, any ? undefined : (typeof a.args === 'string' ? JSON.parse(a.args) as Args : a.args).pick) === 'no' ? 'your person has not allowed you to choose that model' : null
    // the same words for one it does not look after and for one that is not there
    if (a.target !== NOBODY && !covers(r, a.target)) return 'you look after nobody like that'
    // it stops everyone who lives on it
    if (a.tool === 'computer' && h.ids().some((id) => id !== r.who.creature && h.life(id) && !covers(r, id))) return 'your role does not reach that far'
    if (modeOf(r, a.tool, a.target) === 'no') return `your role does not let you do that. ${ASK}`
    return null
  }
  /** The other parent of a child: looked after as well, and not the same one. */
  function barredMate(r: Role, a: Act): string | null {
    if (a.tool !== 'breed') return null
    const m = Number(a.args.pick)
    if (m === a.target) return 'a child has two different parents'
    if (!covers(r, m)) return 'you look after nobody like that'
    return modeOf(r, 'breed', m) === 'no' ? `your role does not let you do that. ${ASK}` : null
  }
  /** Ones that nobody can say yes to any more. */
  function sweep(): void {
    run('DELETE FROM acts WHERE at < ? AND state NOT IN (\'waiting\', \'running\')', h.now() - KEEP)
    for (const a of all<Row>("SELECT * FROM acts WHERE state = 'waiting'")) {
      const why = a.at < h.now() - WAITS ? 'nobody answered for 7 days' : !stopped() && ((a.target !== NOBODY && h.life(a.target)?.life !== a.target_life) || barred(roleById(a.role), a)) ? 'it is not possible any more' : null
      if (why) run("UPDATE acts SET state = 'gone', answered_at = ?, say = ? WHERE id = ?", h.now(), why, a.id)
    }
  }
  const put = (r: Role | null, a: Act, state: ActState, asked: boolean): Row => {
    const { lastInsertRowid } = run('INSERT INTO acts (at, role, role_name, by_creature, by_life, tool, target, target_life, args, why, asked, state) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      h.now(), r?.id ?? null, r?.name ?? null, r?.who.creature ?? null, r?.who.life ?? null, a.tool, a.target, a.target === NOBODY ? 0 : living(a.target).life, JSON.stringify(a.args), a.why, asked ? 1 : 0, state)
    return get(Number(lastInsertRowid))
  }
  const must = (r: Result): Result => { if (!r.ok) throw new Refused(r.status ?? 409, r.error ?? 'the helper failed'); return r }

  // one after the other, so that two at once cannot both have what is left for today
  let turn: Promise<unknown> = Promise.resolve()
  const inTurn = <T>(fn: () => Promise<T>): Promise<T> => { const p = turn.then(fn); turn = p.catch(() => {}); return p }
  const limitNow = async (id: number) => must(await h.run({ do: 'creature-model-get' }, id)).mind!
  const modelsNow = async (id: number) => must(await h.run({ do: 'model-list' }, id)).models ?? []
  /** What it may use now. */
  async function mayUse(id: number): Promise<Had> {
    const { model, limit } = await limitNow(id)
    if (!model || !limit) throw new Refused(409, 'it has no limit that could be changed')
    return limit.kind === 'usage' ? { kind: 'quota', quota: must(await h.run({ do: 'settings-get' }, id)).settings!.quota } : { kind: 'limit', model: model.id, limit }
  }
  /** The same with so much more, or less. `dollars`: what that can cost more in a day. */
  async function scaled(id: number, had: Had, percent: number, week = false): Promise<{ after: Had; dollars: number }> {
    const by = 1 + percent / 100, more = percent > 0
    if (had.kind === 'quota') {
      const part = (v: number) => (more ? upTo5(v * by) : Math.max(0.05, Math.floor(v * by * 20 + 1e-9) / 20))
      const next = { fiveHour: part(had.quota.fiveHour), week: part(had.quota.week) }
      if (isDeepStrictEqual(next, { fiveHour: had.quota.fiveHour, week: had.quota.week })) throw new Refused(409, more ? 'it may use the whole plan already' : 'it cannot have less')
      return { after: { kind: 'quota', quota: next }, dollars: 0 }
    }
    const { limit } = had
    if (limit.kind === 'time') {
      const minutesPerDay = Math.max(1, Math.min(1440, Math.round(limit.minutesPerDay * by)))
      if (minutesPerDay === limit.minutesPerDay) throw new Refused(409, more ? 'it may be awake the whole day already' : 'it cannot have less')
      return { after: { ...had, limit: { ...limit, minutesPerDay } }, dollars: 0 }
    }
    if (limit.kind !== 'money' || limit.day === null) throw new Refused(409, 'it has no limit of its own: it may use all that its model may cost')
    const most = (await modelsNow(id)).find((m) => m.id === had.model)?.money
    const cents = (v: number, top: number | undefined) => Math.min(top ?? 0, Math.floor(v * by * 100 + 1e-6) / 100)
    const day = more ? cents(limit.day, most?.day) : Math.floor(limit.day * by * 100 + 1e-6) / 100
    if (more ? day <= limit.day : day >= limit.day || day <= 0) throw new Refused(409, more ? 'its model may not cost more than it may use already' : 'it cannot have less')
    const inWeek = week && limit.week !== null ? Math.max(day, more ? Math.max(limit.week, cents(limit.week, most?.week)) : Math.floor(limit.week * by * 100 + 1e-6) / 100) : limit.week
    return { after: { ...had, limit: { ...limit, day, week: inWeek } }, dollars: Math.max(0, Math.round((day - limit.day) * 100) / 100) }
  }
  /** Refuses what would cost more a day than this role may give away. */
  function affordable(r: Role | null, a: Row, dollars: number): void {
    if (!r || dollars <= 0) return
    const given = one<{ n: number }>("SELECT coalesce(sum(dollars), 0) AS n FROM acts WHERE role = ? AND at >= ? AND id <> ?", r.id, midnight(h.now()), a.id)!.n
    if (given + dollars > r.most.dollars + 1e-6) throw new Refused(409, `that is $${dollars.toFixed(2)} more, and you may give $${Math.max(0, r.most.dollars - given).toFixed(2)} more today`)
  }
  const notToday = (id: number) => { if (one('SELECT 1 AS y FROM gifts WHERE creature = ?', id)) throw new Refused(409, 'it was given more for today already') }
  /** Gives it more for today. Tonight it is as before, unless the person has changed it by then. */
  async function give(a: Row, r: Role | null, percent: number): Promise<number> {
    notToday(a.target)
    const before = await mayUse(a.target), { after, dollars } = await scaled(a.target, before, percent)
    affordable(r, a, dollars)
    // written first: whatever happens in between, it is taken back tonight
    run('INSERT INTO gifts VALUES (?, ?, ?, ?, ?, ?)', a.target, a.target_life, a.id, nextMidnight(h.now()), JSON.stringify(before), JSON.stringify(after))
    try { await setEnergy(a.target, after) } catch (err) { run('DELETE FROM gifts WHERE act = ?', a.id); throw err }
    return dollars
  }
  const setEnergy = async (id: number, v: Had) => { must(await h.run(v.kind === 'limit' ? { do: 'creature-model', model: v.model, limit: v.limit } : { do: 'settings', set: { quota: v.quota } }, id)) }
  type Gift = { creature: number; life: number; act: number; until: number; before: string; after: string }
  async function takeBack(g: Gift): Promise<void> {
    if (h.life(g.creature)?.life === g.life) {
      const before = JSON.parse(g.before) as Had, after = JSON.parse(g.after) as Had
      const now: Had = after.kind === 'limit' ? await limitNow(g.creature).then((m) => ({ kind: 'limit', model: m.model?.id ?? '', limit: m.limit! })) : { kind: 'quota', quota: must(await h.run({ do: 'settings-get' }, g.creature)).settings!.quota }
      // its model may cost less by now, and then its own limit is told as that
      if (now.kind === 'limit' && after.kind === 'limit' && now.model === after.model && now.limit?.kind === 'money' && after.limit.kind === 'money' && now.limit.day! < after.limit.day!) {
        const cap = must(await h.run({ do: 'model-list' }, g.creature)).models?.find((m) => m.id === after.model)?.money?.day
        if (cap === now.limit.day) after.limit = now.limit
      }
      // another limit by now is the person's own choice
      if (isDeepStrictEqual(now, after)) await setEnergy(g.creature, before)
    }
    run('DELETE FROM gifts WHERE creature = ? AND act = ?', g.creature, g.act)
  }

  // ---- changes that stay
  const kindOf = (v: Had) => (v.kind === 'quota' ? 'quota' : v.limit.kind)
  /** Its limits as the person set them last. */
  function baseOf(a: Row, now: Had): Had {
    const b = one<{ life: number; base: string; after: string }>('SELECT life, base, after FROM limits WHERE creature = ? AND kind = ?', a.target, kindOf(now))
    return b && b.life === a.target_life && isDeepStrictEqual(JSON.parse(b.after), now) ? JSON.parse(b.base) as Had : now
  }
  const keepBase = (a: Row, base: Had, after: Had) => { run('INSERT INTO limits VALUES (?, ?, ?, ?, ?) ON CONFLICT DO UPDATE SET life = excluded.life, base = excluded.base, after = excluded.after', a.target, kindOf(after), a.target_life, JSON.stringify(base), JSON.stringify(after)) }
  const sizeOf = (v: Had): number => (v.kind === 'quota' ? v.quota.week : v.limit.kind === 'money' ? v.limit.day ?? Infinity : v.limit.kind === 'time' ? v.limit.minutesPerDay : 0)
  async function change(a: Row, r: Role, percent: number): Promise<{ undo: Undo; dollars: number }> {
    notToday(a.target)
    const before = await mayUse(a.target), base = baseOf(a, before), { after, dollars } = await scaled(a.target, before, percent, true)
    // a plan is given in steps of 5%, so one step more is always there
    const top = percent > 0 ? sizeOf((await scaled(a.target, base, r.most.percent, true).catch(() => ({ after: base }))).after) : Infinity
    if (r.most.percent === 0 ? percent > 0 : sizeOf(after) > top + 1e-9) throw new Refused(409, `with that it would have more than ${r.most.percent}% above what your person gave it`)
    affordable(r, a, dollars)
    await setEnergy(a.target, after)
    const now = await mayUse(a.target)
    keepBase(a, base, now)
    return { undo: { do: 'was', before, after: now }, dollars }
  }
  const byName = <T extends Named>(xs: T[], pick: string, what: string): T => {
    const named = xs.filter((x) => x.name.toLowerCase() === pick.toLowerCase()), x = xs.find((y) => y.id === pick) ?? (named.length === 1 ? named[0] : undefined)
    if (!x) throw new Refused(named.length ? 409 : 404, named.length ? `more than one ${what} has that name: say its id, ${named.map((y) => y.id).join(' or ')}` : `there is no such ${what}`)
    return x
  }
  const modelsFor = async (id: number): Promise<Named[]> => (await modelsNow(id)).filter((m) => !('broken' in m)).map((m) => ({ id: m.id, name: m.name }))
  const connectionsFor = async (id: number): Promise<(Named & { who: number[] })[]> => (must(await h.run({ do: 'connection-list' }, id)).connect?.connections ?? []).filter((c) => c.usable).map((c) => ({ id: c.id, name: c.name, who: c.who }))
  /** The limit it has with another model: never more money a day than it had, or, where it had no limit in money, than the role may spend. */
  async function limitWith(model: string, id: number, r: Role): Promise<{ limit: Limit; dollars: number }> {
    const ms = await modelsNow(id), next = ms.find((m) => m.id === model)!, { model: old, limit } = await limitNow(id)
    if (model === CLAUDE) return { limit: { kind: 'usage' }, dollars: 0 }
    if (!next.money) return { limit: { kind: 'time', minutesPerDay: limit?.kind === 'time' ? limit.minutesPerDay : 1440 }, dollars: 0 }
    if (limit?.kind !== 'money') return { limit: { kind: 'money', day: least(next.money.day, r.most.dollars), week: null }, dollars: least(next.money.day, r.most.dollars) }
    const was = ms.find((m) => m.id === old?.id)?.money
    const day = Math.min(next.money.day, limit.day ?? was?.day ?? 0), week = limit.week ?? was?.week ?? null
    return { limit: { kind: 'money', day, week: week === null ? null : Math.max(day, Math.min(next.money.week, week)) }, dollars: 0 }
  }
  async function limitForNew(model: string, most: number): Promise<{ limit: Limit; dollars: number }> {
    if (model === CLAUDE) return { limit: { kind: 'usage' }, dollars: 0 }
    const m = (await modelsNow(1)).find((x) => x.id === model)
    if (!m) throw new Refused(404, 'there is no such model')
    if (!m.money) return { limit: { kind: 'time', minutesPerDay: 1440 }, dollars: 0 }
    const day = least(m.money.day, most)
    return { limit: { kind: 'money', day, week: null }, dollars: day }
  }
  /** With the id and the name of what was chosen, which may have been given by either. */
  async function chosen(a: Act): Promise<Act> {
    const { pick } = a.args
    if (a.tool === 'own') { const x = byName(await ownModels(a.target), pick!, 'model'); return { ...a, args: { ...a.args, pick: x.id, named: x.name } } }
    if (pick === undefined || a.tool === 'join' || a.tool === 'board' || a.tool === 'breed') return a
    const x = a.tool === 'connection' ? byName(await connectionsFor(a.target), pick, 'connection') : a.tool === 'back' ? byName(h.versions(a.target), pick, 'version') : byName(await modelsFor(a.target || 1), pick, 'model')
    return { ...a, args: { ...a.args, pick: x.id, named: x.name } }
  }
  // ---- the model one chose itself
  async function thinks(id: number): Promise<Thinks> {
    // nothing is kept of one that was given no model and is not signed in: that is Claude, too
    const now = await limitNow(id), model = now.model?.id ?? CLAUDE, limit = now.limit ?? { kind: 'usage' as const }
    return { model, limit, ...(model === CLAUDE ? { family: must(await h.run({ do: 'settings-get' }, id)).settings!.models.routine } : {}) }
  }
  const idOf = (t: Thinks) => (t.model === CLAUDE ? t.family! : t.model)
  /** What there is for it. Claude only where a sign-in is there for it. */
  async function ownModels(id: number): Promise<Named[]> {
    const ms = await modelsNow(id), now = (await limitNow(id)).model?.id, claude = ms.find((m) => m.id === CLAUDE)
    return [...(claude && (now === CLAUDE || claude.shared) ? FAMILIES : []), ...ms.filter((m) => m.id !== CLAUDE && !('broken' in m)).map((m) => ({ id: m.id, name: m.name }))]
  }
  /** What was set last by its person, and what it chose since, if it still thinks with that. */
  const chosenOf = (id: number, now: Thinks): Chosen | undefined => { const c = one<Chosen>('SELECT * FROM chosen WHERE creature = ?', id); return c && c.life === h.life(id)?.life && isDeepStrictEqual(JSON.parse(c.after), now) ? c : undefined }
  /** It never gets more a day than its person gave it: `base` is that, also when it had a model without money in between. */
  async function ownLimit(id: number, model: string, base: Thinks): Promise<Limit> {
    const ms = await modelsNow(id), next = ms.find((m) => m.id === model), had = base.limit
    if (!next) throw new Refused(404, 'there is no such model')
    if (model === CLAUDE) return { kind: 'usage' }
    if (!next.money) return { kind: 'time', minutesPerDay: had.kind === 'time' ? had.minutesPerDay : 1440 }
    if (had.kind !== 'money') return { kind: 'money', day: Math.min(next.money.day, OWN_DOLLARS), week: null }
    const was = ms.find((m) => m.id === base.model)?.money, day = Math.min(next.money.day, had.day ?? was?.day ?? OWN_DOLLARS), week = had.week ?? was?.week ?? null
    return { kind: 'money', day, week: week === null ? null : Math.max(day, Math.min(next.money.week, week)) }
  }
  async function setThinks(id: number, t: Thinks): Promise<void> {
    const now = await thinks(id), deep = t.family === undefined ? '' : must(await h.run({ do: 'settings-get' }, id)).settings!.models.deep
    // first which of Claude's: a wake that begins in between must not have the wrong one
    if (t.family !== undefined && t.family !== now.family) must(await h.run({ do: 'settings', set: { models: { routine: t.family, deep } } }, id))
    if (t.model !== now.model || !isDeepStrictEqual(t.limit, now.limit)) must(await h.run({ do: 'creature-model', model: t.model, limit: t.limit }, id))
  }
  async function choose(a: Row, pick: string): Promise<Undo> {
    const id = a.target
    notToday(id)
    const before = await thinks(id)
    if (idOf(before) === pick) throw new Refused(409, 'you think with that one already')
    const old = chosenOf(id, before), base = old ? JSON.parse(old.base) as Thinks : before, family = FAMILIES.some((f) => f.id === pick), model = family ? CLAUDE : pick
    await setThinks(id, { model, limit: model === before.model ? before.limit : await ownLimit(id, model, base), ...(family ? { family: pick } : {}) })
    const after = await thinks(id)
    // the way back leads to one that is known to work, not to another that was never tried
    run('INSERT OR REPLACE INTO chosen VALUES (?, ?, ?, ?, 0, ?, ?, ?)', id, a.target_life, a.id, h.now(), JSON.stringify(base), old && !old.worked ? old.good : JSON.stringify(before), JSON.stringify(after))
    return { do: 'own', before, after }
  }
  /** One whose new model does not work cannot choose another by itself, as it does not think: it goes back. */
  async function goBack(c: Chosen): Promise<void> {
    const drop = () => run('DELETE FROM chosen WHERE creature = ? AND act = ?', c.creature, c.act)
    if (h.life(c.creature)?.life !== c.life) return void drop()
    const ends = h.ended(c.creature, c.at), worked = c.worked === 1 || ends.some((s) => s === 'rested' || s === 'unfinished'), fails = ends.findIndex((s) => s !== 'error')
    if (worked && !c.worked) run('UPDATE chosen SET worked = 1 WHERE creature = ? AND act = ?', c.creature, c.act)
    if ((fails < 0 ? ends.length : fails) < (worked ? FAILS.worked : FAILS.new)) return
    // its person chose another one since
    if (!isDeepStrictEqual(await thinks(c.creature), JSON.parse(c.after))) return void drop()
    const good = JSON.parse(c.good) as Thinks, a = one<Row>('SELECT * FROM acts WHERE id = ?', c.act), named = a ? (JSON.parse(a.args) as Args).named : 'the new model'
    await setThinks(c.creature, good)
    drop()
    if (!isDeepStrictEqual(good, JSON.parse(c.base))) run('INSERT INTO chosen VALUES (?, ?, ?, ?, 1, ?, ?, ?)', c.creature, c.life, c.act, h.now(), c.base, c.base, JSON.stringify(await thinks(c.creature)))
    run("UPDATE acts SET state = 'undone', answered_at = ?, say = 'the new model did not work, so the one before is back' WHERE id = ? AND state = 'done'", h.now(), c.act)
    h.note(c.creature, `${named} did not work, so it thinks with the model before again`)
    if (!h.paused(c.creature)) await h.run({ do: 'wake-now' }, c.creature)
  }
  const least = (a: number, b: number) => { const n = Math.min(a, b); if (n <= 0) throw new Refused(409, 'that model costs money, and your role may spend none'); return n }

  /** Does it, and what undoes it. */
  async function does(a: Row, r: Role | null, granted: boolean): Promise<{ undo?: Undo; dollars?: number }> {
    const id = a.target, args = JSON.parse(a.args) as Args
    switch (a.tool) {
      case 'pause': {
        const ours = one<{ life: number }>('SELECT p.life FROM pauses p JOIN acts a ON a.id = p.act WHERE p.creature = ? AND a.role IS NOT NULL', id)
        if (args.off) {
          if (!h.paused(id)) throw new Refused(409, 'it is not paused')
          if (r && ours?.life !== a.target_life) throw new Refused(409, 'your person paused it, so only they can let it go on')
          must(await h.run({ do: 'resume' }, id))
          run('DELETE FROM pauses WHERE creature = ?', id)
          return { undo: { do: 'pause' } }
        }
        if (h.paused(id)) throw new Refused(409, 'it is paused already')
        must(await h.run({ do: 'pause' }, id))
        run('INSERT INTO pauses VALUES (?, ?, ?) ON CONFLICT DO UPDATE SET life = excluded.life, act = excluded.act', id, a.target_life, a.id)
        return { undo: { do: 'go' } }
      }
      case 'wake':
        if (h.paused(id)) throw new Refused(409, 'it is paused')
        must(await h.run({ do: 'wake-now' }, id))
        return {}
      case 'rest': await h.rest(id); return {}
      case 'restart': await h.restart(id); return {}
      case 'energy': {
        if (r && args.percent! > r.most.percent) throw new Refused(409, `you may give at most ${r.most.percent}% more`)
        return inTurn(async () => {
          const dollars = await give(a, r, args.percent!)
          run('UPDATE acts SET dollars = ? WHERE id = ?', dollars, a.id)
          return { dollars, undo: { do: 'energy' } }
        })
      }
      case 'save': {
        const { version } = must(await h.run({ do: 'version-save', name: `Saved by ${r?.name ?? 'you'}`.slice(0, 60) } as Command, id))
        return version ? { undo: { do: 'version', id: version } } : {}
      }
      // it may be read from now on; who reads it asks again each time
      case 'story': case 'thoughts': case 'talks': return {}
      case 'stop': await h.stop(id); return {}
      case 'limits': return inTurn(() => change(a, r!, args.percent!))
      case 'model': return inTurn(async () => {
        notToday(id)
        const had = await limitNow(id)
        if (had.model?.id === args.pick) throw new Refused(409, 'it thinks with that one already')
        const { limit, dollars } = await limitWith(args.pick!, id, r!), before = had.model && had.limit ? { kind: 'limit' as const, model: had.model.id, limit: had.limit } : null
        affordable(r, a, dollars)
        const base = before ? baseOf(a, before) : null
        must(await h.run({ do: 'creature-model', model: args.pick, limit }, id))
        const now = await limitNow(id), after: Had = { kind: 'limit', model: args.pick!, limit: now.limit ?? limit }
        // with the new one its limits still count from where the person set them
        if (base?.kind === 'limit' && kindOf(base) === kindOf(after) && limit.kind !== 'usage') keepBase(a, { ...base, model: after.model }, after)
        return { dollars, ...(before ? { undo: { do: 'was' as const, before, after } } : {}) }
      })
      case 'own': return inTurn(async () => ({ undo: await choose(a, args.pick!) }))
      case 'connection': {
        if ((await connectionsFor(id)).find((c) => c.id === args.pick)?.who.includes(id)) throw new Refused(409, 'it has that already')
        must(await h.run({ do: 'connection-give', id: args.pick!, creature: id, give: true }, id))
        return { undo: { do: 'connection', id: args.pick! } }
      }
      case 'back': {
        const { version } = must(await h.run({ do: 'version-back', id: args.pick! }, id))
        return version ? { undo: { do: 'back', id: version } } : {}
      }
      case 'born': return inTurn(async () => {
        const { limit, dollars } = args.pick === undefined ? { limit: undefined, dollars: 0 } : await limitForNew(args.pick, granted ? NEW_DOLLARS : r!.most.dollars)
        // the person said how many, so what they cost together is known to them
        if (!granted) affordable(r, a, dollars)
        const { creature, life } = await h.born({ words: args.words!, days: args.days!, ...(args.pick === undefined ? {} : { model: args.pick, limit }) })
        run('UPDATE acts SET target = ?, target_life = ? WHERE id = ?', creature, life, a.id)
        if (r) h.made?.(r.who.creature, { creature, life })
        return { dollars }
      })
      case 'breed': return inTurn(async () => {
        // with the model that whoever asked thinks with itself, as far as its role may spend
        const own = r ? await limitNow(r.who.creature).then((x) => x.model?.id, () => undefined) : undefined, with_ = own !== undefined && own !== CLAUDE ? await limitForNew(own, granted ? NEW_DOLLARS : r!.most.dollars) : null
        if (with_ && !granted) affordable(r, a, with_.dollars)
        const who = await h.breed({ a: id, b: Number(args.pick), words: args.words!, days: args.days!, ...(with_ ? { model: own!, limit: with_.limit } : {}) })
        if (r) h.made?.(r.who.creature, who)
        return { dollars: with_?.dollars ?? 0 }
      })
      case 'copy': return inTurn(async () => { const who = await h.copy(id); if (r) h.made?.(r.who.creature, who); return {} })
      case 'end': await h.end(id); return {}
      case 'computer': {
        if (!h.reboot) throw new Refused(409, NO_REBOOT)
        for (const x of h.ids()) if (h.life(x)) must(await h.run({ do: 'version-save', name: 'Before a restart' }, x))
        h.reboot()
        return {}
      }
      default: throw new Refused(400, 'that is not done here')
    }
  }
  const PAST: Record<Tool, (a: Args) => string> = { own: (a) => `chose to think with ${a.named}`, how: () => 'looked after it', remind: () => 'reminded it', wake: () => 'woke it early', pause: (a) => (a.off ? 'let it go on' : 'paused it'), rest: () => 'sent it to rest', energy: (a) => `gave it ${a.percent}% more energy for today`, restart: () => 'started it again', save: () => 'saved a version of it',
    story: () => 'may read its story and files for a day', thoughts: () => 'may read its thoughts for a day', talks: () => 'may read its talks with you for a day', stop: () => 'stopped it at once',
    limits: (a) => `let it use ${Math.abs(a.percent!)}% ${a.percent! > 0 ? 'more' : 'less'}`, room: (a) => `gave it ${a.percent}% more room for its files`, model: (a) => `let it think with ${a.named}`, computer: () => 'restarted this computer',
    join: (a) => `put it in the room ${a.named}`, board: (a) => `closed the board ${a.named}`, connection: (a) => `gave it the connection ${a.named}`, back: (a) => `took it back to the version ${a.named}`, born: () => 'woke it', breed: (a) => `made a child of it and ${a.named}`, copy: () => 'made a copy of it', end: () => 'ended its life' }
  function finished(a: Row, undo?: Undo, dollars = 0): Row {
    run("UPDATE acts SET state = 'done', undo = ?, dollars = ? WHERE id = ?", undo ? JSON.stringify(undo) : null, dollars, a.id)
    // in its own log, where a change that nobody explained would look odd
    a = get(a.id)
    const at = a.target === NOBODY ? a.by_creature : a.target
    if (at !== null) h.note(at, `${a.tool === 'own' ? 'it' : a.role_name ? `the role ${a.role_name}` : 'you, by a command,'} ${PAST[a.tool](JSON.parse(a.args) as Args)}${a.why ? `: ${a.why}` : ''}`)
    return get(a.id)
  }
  const failedAct = (a: Row, say: string) => { run("UPDATE acts SET state = 'failed', say = ? WHERE id = ?", say.slice(0, 500), a.id) }
  /** Runs one whose state is `running`. `used`: it was allowed by number; what comes to nothing does not count. */
  async function perform(a: Row, r: Role | null, used?: () => void): Promise<RoleAnswer> {
    if (THEIRS.includes(a.tool)) return { act: viewOf(a), yours: true }
    try {
      const d = await does(a, r, used !== undefined)
      return { act: viewOf(finished(a, d.undo, d.dollars)) }
    } catch (err) {
      used?.()
      failedAct(a, err instanceof Refused ? err.message : 'something failed; the log of the helper has the details')
      throw err
    }
  }

  const grantOf = (r: Role, a: Act) => (a.tool === 'own' ? null : h.policy?.granted?.(r.who.creature, a.tool, [...(a.target === NOBODY ? [] : [a.target]), ...(a.tool === 'breed' ? [Number(a.args.pick)] : [])]) ?? null)
  /** Whether the person has to say yes to this each time. */
  function mustAsk(r: Role, a: Act, g = grantOf(r, a)): boolean {
    const by = r.who.creature
    if (a.tool === 'own') return modeOf(r, 'own', by, a.args.pick) === 'asks'
    return modeOf(r, a.tool, a.target) === 'asks' || (a.tool === 'breed' && modeOf(r, 'breed', Number(a.args.pick)) === 'asks')
      // two that look after each other could otherwise raise each other without end
      || (a.target !== NOBODY && !g?.named && roleOf(a.target) !== undefined) || (a.tool === 'computer' && h.ids().some((id) => id !== by && roleOf(id) !== undefined))
  }
  /** Closes what waits for a yes though none is needed for it by now, and gives what that was. Whoever asked does it itself. */
  function met(): ActView[] {
    sweep()
    if (stopped()) return []
    return all<Row>("SELECT * FROM acts WHERE state = 'waiting'").flatMap((x) => {
      const r = x.by_creature === null ? undefined : roleOf(x.by_creature) ?? justOwn(x.by_creature)
      if (!r || mustAsk(r, { tool: x.tool, target: x.target, args: JSON.parse(x.args) as Args, why: x.why } as Act)) return []
      run("UPDATE acts SET state = 'gone', answered_at = ?, say = ? WHERE id = ? AND state = 'waiting'", h.now(), 'it is allowed by now', x.id)
      return [viewOf(get(x.id))]
    })
  }

  async function act(by: number, v: unknown): Promise<RoleAnswer> {
    let a = readAct(v)
    const r = roleOf(by) ?? justOwn(by)
    if (!r) throw new Refused(404, 'not found')
    sweep()
    if (a.tool === 'own') a = { ...a, target: by }
    const no = barred(r, a, true)
    if (no) throw new Refused(403, no)
    const noMate = barredMate(r, a)
    if (noMate) throw new Refused(403, noMate)
    if (!a.why) throw new Refused(400, 'say why, in a few words: your person reads it')
    if (a.tool === 'energy' && a.args.percent! > r.most.percent) throw new Refused(403, `you may give at most ${r.most.percent}% more`)
    if ((a.tool === 'room' || a.tool === 'limits') && a.args.percent! > r.most.percent) throw new Refused(403, `you may give at most ${r.most.percent}% more`)
    if (a.tool === 'computer' && !h.reboot) throw new Refused(409, NO_REBOOT)
    if (a.tool === 'born' && a.args.pick === undefined) {
      // nobody said with which model: with the one it has itself
      const own = (await limitNow(by)).model?.id
      if (own !== undefined && own !== CLAUDE) a = { ...a, args: { ...a.args, pick: own } }
    }
    a = await chosen(a)
    const notThis = a.tool === 'own' ? barred(r, a) : null
    if (notThis) throw new Refused(403, notThis)
    const since = h.now() - DAY, args = JSON.stringify(a.args)
    const did = all<Row>("SELECT * FROM acts WHERE role = ? AND (at > ? OR answered_at > ?) AND state <> 'gone'", r.id, since, since)
    const g = grantOf(r, a)
    const same = did.filter((x) => x.tool === a.tool && (FOR_ALL.includes(a.tool) || x.target === a.target) && x.by_life === r.who.life)
    const waits = same.find((x) => x.state === 'waiting' && x.args === args)
    if (waits) return { act: viewOf(waits) }
    const open = READS.includes(a.tool as Read) ? same.find((x) => x.state === 'done' && readable(x) && (x.asked === 1 || modeOf(r, a.tool, a.target) === 'alone')) : undefined
    if (open) return { act: viewOf(open) }
    if (!g && same.some((x) => x.state === 'no' && about(JSON.parse(x.args) as Args) === about(a.args))) throw new Refused(403, 'your person said no to that. Do not ask for it again today')
    if ((!g?.counted && same.length >= OFTEN[a.tool]) || did.length >= MOST_ACTS) throw new Refused(429, `you did that often enough today${a.tool === 'own' ? '' : `. If it is needed more often, ask with ask_permission and say how many times`}`)
    if (!mustAsk(r, a, g)) return perform(put(r, a, 'running', false), r, g?.counted ? g.use() : undefined)
    if (did.filter((x) => x.state === 'waiting').length >= MAX_WAITING) throw new Refused(429, 'too much waits for a yes from your person already')
    return { act: viewOf(put(r, a, 'waiting', true)) }
  }

  /** What was allowed is read for a day, from the yes on. */
  const readable = (a: Row) => h.now() < (a.answered_at ?? a.at) + DAY

  /** The person answers; `yes` does it at once. */
  async function answer(id: unknown, yes: boolean, why: unknown): Promise<RoleAnswer> {
    sweep()
    const a = get(id), late = () => new Refused(409, 'this was answered already, or waits no more')
    if (a.state !== 'waiting') throw late()
    if (!yes) {
      if (run("UPDATE acts SET state = 'no', answered_at = ?, say = ? WHERE id = ? AND state = 'waiting'", h.now(), why ? line(why, 'why', 500) : null, a.id).changes !== 1) throw late()
      return { act: viewOf(get(a.id)) }
    }
    const r = roleById(a.role)
    if (stopped()) throw new Refused(409, 'all helpers are stopped; let them go on first')
    if (barred(r, a)) throw late()
    if (run("UPDATE acts SET state = 'running', answered_at = ? WHERE id = ? AND state = 'waiting'", h.now(), a.id).changes !== 1) throw late()
    return perform(get(a.id), r!)
  }

  async function undo(id: unknown): Promise<RoleAnswer> {
    const a = get(id)
    if (a.state !== 'done' || !a.undo || !undoable(a)) throw new Refused(409, 'this cannot be undone, or not any more')
    // one caller only
    if (run("UPDATE acts SET state = 'undone' WHERE id = ? AND state = 'done'", a.id).changes !== 1) throw new Refused(409, 'this was undone already')
    try {
      const u = JSON.parse(a.undo) as Undo
      if (u.do === 'version') must(await h.run({ do: 'version-set', id: u.id, gone: true } as Command, a.target))
      else if (u.do === 'back') must(await h.run({ do: 'version-back', id: u.id }, a.target))
      else if (u.do === 'connection') must(await h.run({ do: 'connection-give', id: u.id, creature: a.target, give: false }, a.target))
      else if (u.do === 'own') await inTurn(async () => {
        notToday(a.target)
        if (!isDeepStrictEqual(await thinks(a.target), u.after)) throw new Refused(409, 'it was changed again since')
        await setThinks(a.target, u.before)
        // from here on it is what its person set
        run('DELETE FROM chosen WHERE creature = ?', a.target)
        run('UPDATE acts SET answered_at = ? WHERE id = ?', h.now(), a.id)
      })
      else if (u.do === 'was') await inTurn(async () => {
        notToday(a.target)
        if (!isDeepStrictEqual(u.after.kind === 'quota' ? await mayUse(a.target) : await limitNow(a.target).then((m) => ({ kind: 'limit', model: m.model?.id, limit: m.limit })), u.after)) throw new Refused(409, 'it was changed again since')
        await setEnergy(a.target, u.before)
      })
      else if (u.do === 'energy') await takeBack(one<Gift>('SELECT * FROM gifts WHERE act = ?', a.id)!)
      else { must(await h.run({ do: u.do === 'go' ? 'resume' : 'pause' }, a.target)); run('DELETE FROM pauses WHERE creature = ?', a.target) }
    } catch (err) { run("UPDATE acts SET state = 'done' WHERE id = ?", a.id); throw err }
    h.note(a.target, `you undid what ${a.tool === 'own' ? 'it' : a.role_name ? `the role ${a.role_name}` : 'a command'} did: ${PAST[a.tool](JSON.parse(a.args) as Args)}`)
    return { act: viewOf(get(a.id)) }
  }

  const known = <T extends { id: string }>(xs: T[], id: unknown, what: string): T => { const x = xs.find((y) => y.id === id); if (!x) throw new Refused(404, `no such ${what}`); return x }
  const newId = (c: string) => c + randomBytes(4).toString('hex')
  return {
    /** A role checked and not saved yet, for a holder that is not born. */
    check: (set: unknown) => { checkRole({ ...(isObj(set) ? set : {}), who: undefined }, 'new', undefined, { creature: -1, life: -1 }) },
    add(set: unknown, who?: Living): RoleAnswer {
      if (roles().length >= MAX_ROLES) throw new Refused(409, `there can be ${MAX_ROLES} roles`)
      const r = checkRole(who && isObj(set) ? { ...set, who: undefined } : set, newId('r'), undefined, who)
      saveRole(r)
      return { id: r.id }
    },
    async handle(c: Record<string, unknown>): Promise<RoleAnswer> {
      switch (c.do) {
        case 'role-list': sweep(); return { roles: roles().map(roleView), groups: groups().map((g) => ({ id: g.id, name: g.name, members: g.members.filter(lives).map((l) => l.creature) })), stopped: stopped(), cannot: h.reboot ? [] : ['computer'] }
        case 'role-log': {
          sweep()
          if (c.before !== undefined && !Number.isInteger(c.before)) throw new Refused(400, 'before must be a number of the log')
          return { log: all<Row>('SELECT * FROM acts WHERE id < ? ORDER BY id DESC LIMIT ?', (c.before as number | undefined) ?? Number.MAX_SAFE_INTEGER, MAX_LOG).map(viewOf) }
        }
        case 'role-stop':
          if (typeof c.stop !== 'boolean') throw new Refused(400, 'stop must be true or false')
          if (c.stop) run("INSERT OR IGNORE INTO meta VALUES ('stopped', ?)", String(h.now())); else run("DELETE FROM meta WHERE key = 'stopped'")
          return { stopped: c.stop }
        case 'role-add': return this.add(c.set)
        case 'role-change': {
          const old = known(roles(), c.id, 'role'), next = checkRole(c.set, old.id, old)
          saveRole(next)
          // what another one asked for is not for the new one to get
          if (!isDeepStrictEqual(old.who, next.who)) run("UPDATE acts SET state = 'gone', answered_at = ?, say = 'somebody else has this role now' WHERE role = ? AND state = 'waiting'", h.now(), old.id)
          sweep()
          return { id: old.id }
        }
        case 'role-remove': { const r = known(roles(), c.id, 'role'); run('DELETE FROM roles WHERE id = ?', r.id); tellNames(); sweep(); return { id: r.id } }
        case 'group-add': { if (groups().length >= MAX_GROUPS) throw new Refused(409, `there can be ${MAX_GROUPS} groups`); const g = checkGroup(c.set, newId('g')); saveGroup(g); return { id: g.id } }
        case 'group-change': { const old = known(groups(), c.id, 'group'); saveGroup(checkGroup(c.set, old.id, old)); sweep(); return { id: old.id } }
        case 'group-remove': {
          const g = known(groups(), c.id, 'group')
          run('DELETE FROM groups WHERE id = ?', g.id)
          for (const r of roles()) if (r.over.groups.includes(g.id)) saveRole({ ...r, over: { ...r.over, groups: r.over.groups.filter((x) => x !== g.id) } })
          sweep()
          return { id: g.id }
        }
        case 'role-do': {
          const a = readAct(c.act)
          // what a person does to one has pages of its own
          if (!BY_WORD.includes(a.tool)) throw new Refused(400, 'there is no command for that')
          return perform(put(null, a, 'running', false), null)
        }
        case 'role-undo': return undo(c.id)
        case 'role-mine': {
          const has = roleOf(c.by as number), r = has ?? justOwn(c.by as number)
          if (!r) return { mine: null }
          sweep()
          const gs = groups(), over = h.ids().filter((id) => covers(r, id, gs))
          const own = ownMode(r.who.creature)
          return { mine: { name: r.name, job: [r.job, has ? h.words?.(r.who.creature) : null].filter(Boolean).join(' '), tools: { ...Object.fromEntries(TOOLS.map((t) => [t, bestOf(r, t, over)] as const).filter(([, m]) => m !== 'no')), ...(own === 'no' ? {} : { own }) }, most: r.most, over, stopped: stopped(), ...(has ? {} : { just: true as const }),
            answers: all<Row>("SELECT * FROM acts WHERE role = ? AND by_creature = ? AND by_life = ? AND (asked = 1 OR (tool = 'own' AND state = 'undone')) ORDER BY id DESC LIMIT 30", r.id, r.who.creature, r.who.life).map(viewOf) } }
        }
        case 'role-models': return { choices: { own: await ownModels(living(c.by).creature) } }
        case 'role-act': return act(c.by as number, c.act)
        case 'role-choices': {
          const r = roleOf(c.by as number) ?? justOwn(c.by as number), t = c.target
          if (!r) throw new Refused(404, 'not found')
          if (t !== undefined && !covers(r, t as number)) throw new Refused(403, 'you look after nobody like that')
          const over = t === undefined ? h.ids().filter((id) => covers(r, id)) : [t as number], may = (tool: RoleTool) => bestOf(r, tool, over) !== 'no'
          const me = r.who.creature, now = ownMode(me) === 'no' ? null : idOf(await thinks(me)), own = now === null ? [] : (await ownModels(me)).flatMap((m) => { const mode = ownMode(me, m.id); return mode === 'no' && m.id !== now ? [] : [{ ...m, ...(m.id === now ? { now: true as const } : mode === 'asks' ? { asks: true as const } : {}) }] })
          return { choices: {
            ...(now === null ? {} : { own }),
            ...(may('model') || may('born') ? { models: await modelsFor(r.who.creature) } : {}), ...(may('connection') ? { connections: (await connectionsFor(r.who.creature)).map(({ id, name }) => ({ id, name })) } : {}),
            ...(t !== undefined && may('back') ? { versions: h.versions(t as number) } : {}),
          } }
        }
        case 'role-clean': {
          if (!Array.isArray(c.texts) || !c.texts.every((x) => typeof x === 'string') || typeof c.target !== 'number') throw new Refused(400, 'texts must be a list of texts')
          // the longest first: one can be a part of another
          const secrets = [...new Set(h.secrets(c.target).flatMap((x) => [x, JSON.stringify(x).slice(1, -1), ...x.split(/\s*\n\s*/)]))].filter((x) => x.length >= 4).sort((a, b) => b.length - a.length)
          return { texts: (c.texts as string[]).map((t) => secrets.reduce((s, x) => s.replaceAll(x, '[hidden]'), t)) }
        }
        case 'role-done': {
          const a = get(c.id)
          if (a.state !== 'running' || !THEIRS.includes(a.tool)) throw new Refused(409, 'this does not run')
          if (c.ok === true) return { act: viewOf(finished(a)) }
          failedAct(a, typeof c.error === 'string' ? c.error : 'it could not be done')
          return { act: viewOf(get(a.id)) }
        }
        default: throw new Refused(400, 'unknown command')
      }
    },
    answer,
    /** What waits, and what was answered in the last 7 days. */
    /** The groups, with who lives in them now: policies can be given to them. */
    groupsNow: () => groups().map((g) => ({ id: g.id, name: g.name, members: g.members.filter(lives).map((l) => l.creature) })),
    met,
    /** Whether that one looks after others, by a role or a policy. */
    leads: (creature: number): boolean => roleOf(creature) !== undefined,
    /** What a yes to this act can allow from now on; null where each one is asked. */
    standing(a: ActView): Standing | null {
      const r = a.state === 'waiting' && a.role ? roleById(a.role.id) : undefined, tool = a.tool
      if (!r || a.target === null || tool === 'own' || !STANDING.includes(tool as RoleTool)) return null
      const all = h.ids().filter((id) => covers(r, id) && modeOf(r, tool, id) !== 'no'), many = all.length > 1 && all.length <= MAX_STANDING, over = many ? all : [a.target]
      return { tool, one: a.target, all: over, daily: DAILY.includes(tool) ? DAILY.filter((t) => over.every((id) => modeOf(r, t, id) !== 'no')) : [] }
    },
    asks(): ActView[] { sweep(); return all<Row>("SELECT * FROM acts WHERE asked = 1 AND (state = 'waiting' OR answered_at > ?) ORDER BY id DESC LIMIT 300", h.now() - WAITS).map(viewOf) },
    /** The person paused it or let it go on: from now on that is theirs. */
    touched(creature: number): void { run('DELETE FROM pauses WHERE creature = ?', creature) },
    /** Energy given for a day that is over is taken back. Tried again each time until it works. */
    async settle(): Promise<void> {
      tellNames()
      for (const g of all<Gift>('SELECT * FROM gifts WHERE until <= ?', h.now())) try { await takeBack(g) } catch (err) { console.error(`the energy given to creature ${g.creature} for a day could not be taken back:`, (err as Error).message) }
      for (const c of all<Chosen>('SELECT * FROM chosen')) try { await inTurn(() => goBack(c)) } catch (err) { console.error(`the model that creature ${c.creature} chose could not be looked after:`, (err as Error).message) }
    },
    close: () => db.close(),
  }
}
export type Roles = ReturnType<typeof makeRoles>
