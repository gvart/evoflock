import type { Pays } from './plan-use.ts'
import type { DatabaseSync } from 'node:sqlite'
import { reachable, ambient, dur, isThinker } from './saidvsdid.ts'
import { readIndex, versionFiles } from './version-list.ts'

/** Every step of one wake, from the keeper's record: what it did, exactly, what came of it and how long that took. Its
 *  tool calls are as its engine wrote them down; ports, connections, files, packages and what kept running are as the
 *  machine's sensors saw them. */
export type Act = 'ran' | 'wrote' | 'read' | 'looked' | 'searched' | 'fetched' | 'said' | 'helped' | 'used'
  | 'started' | 'opened' | 'closed' | 'reached' | 'changed' | 'installed' | 'scheduled'
export type Step = { seq: number; at: number; act: Act; by: 'engine' | 'machine'; /** the command, address, file or words */ exact: string; result: string | null; failed?: true; /** done by a temporary helper that it started */ helper?: true; /** how long it took; null when that is not known */ ms: number | null }
export type Span = { id: number; startedAt: number; endedAt: number | null }
export type Numbers = { /** addresses it opened for others too */ open: string[]; /** files it wrote or changed. `whole`: also those its commands changed, which only a file sensor sees */ changed: { files: string[]; count: number; whole: boolean } }

const MIN = 60_000
const DAY = 1440 * MIN
const SLACK = MIN // the engine and the recorder write a moment after
const SCAN = 10 * MIN // files are looked at every five minutes
const LASTING = MIN // a program that is over sooner is told by the command that ran it
const MAX_FILES = 100
const HOME = '/home/creature/'
const ROOTS: Record<string, string> = { home: HOME, engine: `${HOME}engine/`, etc: '/etc/' }

type Obj = Record<string, unknown>
const obj = (v: unknown): Obj => (typeof v === 'object' && v !== null && !Array.isArray(v) ? v as Obj : {})
const str = (v: unknown) => (typeof v === 'string' ? v : '')
type Row = { seq: number; at: number; type: string; p: Obj }

/** A payload that is over 90 days old and long is cut from the record; its place and its hash stay. */
const gone = (p: Obj) => (p.trimmed === true ? `(${String(p.bytes)} bytes, not kept after 90 days)` : null)

function called(p: Obj): { act: Act; exact: string } {
  const cut = gone(p)
  if (cut) return { act: 'used', exact: cut }
  const name = str(p.name).replace(/^mcp__[^_]+__/, '') || '?'
  const i = obj(p.input)
  const file = str(i.file_path) || str(i.notebook_path)
  switch (name) {
    case 'Bash': return { act: 'ran', exact: str(i.command) }
    case 'Write': case 'Edit': case 'MultiEdit': case 'NotebookEdit': return { act: 'wrote', exact: file }
    case 'Read': return { act: 'read', exact: file }
    case 'Glob': case 'Grep': return { act: 'looked', exact: [str(i.pattern), str(i.path)].filter(Boolean).join(' in ') }
    case 'WebSearch': return { act: 'searched', exact: str(i.query) }
    case 'WebFetch': case 'read_page': return { act: 'fetched', exact: str(i.url) }
    // it starts a helper for a part of its work, which is gone after it
    case 'Agent': case 'Task': return { act: 'helped', exact: str(i.description) || str(i.prompt) }
    case 'say': return { act: 'said', exact: str(i.text) }
    default: return { act: 'used', exact: p.input === undefined || !Object.keys(i).length ? name : `${name} ${JSON.stringify(p.input)}` }
  }
}

/** Whether an address is listened on for more than the machine itself. A firewall may still stop others. */

export function stepsOf(db: DatabaseSync, w: Span, uid: number, now: number): { steps: Step[] } & Numbers {
  const from = w.startedAt, to = w.endedAt ?? now
  const read = (sql: string, ...a: (string | number)[]): Row[] => (db.prepare(`SELECT seq, at, type, payload FROM events WHERE ${sql} ORDER BY seq`).all(...a) as { seq: number; at: number; type: string; payload: string }[])
    .map(({ payload, ...r }) => ({ ...r, p: obj(JSON.parse(payload)) }))
  const steps: Step[] = []
  const files = new Set<string>()

  // the number of a wake is given again in the next life, and after going back to an earlier version
  const calls = new Map<string, Step>()
  let nameless: Step | null = null
  for (const e of read("wake_id = ? AND source = 'creature' AND type IN ('model-tool_call', 'model-tool_result') AND at BETWEEN ? AND ?", w.id, from - SLACK, to + SLACK)) {
    if (e.type === 'model-tool_call') {
      const s: Step = { seq: e.seq, at: e.at, by: 'engine', ...called(e.p), result: null, ms: null, ...(e.p.helper === true ? { helper: true as const } : {}) }
      steps.push(s)
      if (typeof e.p.id === 'string') calls.set(e.p.id, s); else nameless = s
      continue
    }
    // a result that was cut says no more whose it is
    const s = typeof e.p.id === 'string' ? calls.get(e.p.id) : nameless
    if (!s || s.result !== null) continue
    s.result = str(e.p.output)
    s.ms = Math.max(0, e.at - s.at)
    if (e.p.isError === true) s.failed = true
  }
  for (const s of steps) if (s.act === 'wrote' && !s.failed && s.exact) files.add(s.exact)

  const open: string[] = []
  const seen = (e: Row, act: Act, exact: string, result: string | null = null, at = e.at, ms: number | null = null) => { steps.push({ seq: e.seq, at, act, by: 'machine', exact, result, ms }) }
  const HOST = "source = 'host' AND at BETWEEN ? AND ?"
  for (const e of read(`type IN ('host-port', 'host-conn') AND ${HOST}`, from, to)) {
    if (e.p.uid !== uid) continue
    if (e.type === 'host-conn') { seen(e, 'reached', `${str(e.p.remote)}:${String(e.p.port)}`); continue }
    const local = str(e.p.local), opened = e.p.action === 'opened'
    const others = opened && reachable(local)
    if (others && !open.includes(local)) open.push(local)
    seen(e, opened ? 'opened' : 'closed', `${str(e.p.proto) || 'tcp'} ${local}`, opened ? (others ? 'it listens for others too' : 'it listens only for itself') : null)
  }
  for (const e of read(`type IN ('host-package', 'host-cron', 'host-unit') AND ${HOST}`, from, to)) {
    if (e.type === 'host-package') for (const c of Array.isArray(e.p.changes) ? e.p.changes.map(obj) : []) seen(e, 'installed', `${str(c.name)} (${str(e.p.manager)})`, c.to === null ? 'removed' : [c.from, c.to].filter((v) => typeof v === 'string').join(' to '))
    else if (e.type === 'host-cron') for (const k of ['added', 'removed'] as const) for (const l of Array.isArray(e.p[k]) ? e.p[k] : []) seen(e, 'scheduled', str(l), `${k}, in ${str(e.p.file)}`)
    else if (!ambient('unit', { scope: str(e.p.scope), unit: str(e.p.unit), change: str(e.p.change) })) seen(e, 'scheduled', str(e.p.unit), str(e.p.change))
  }
  // a look at the files tells of a change up to some minutes later; the file itself says when it was
  for (const e of read(`type = 'host-file' AND ${HOST}`, from, to + SCAN)) {
    const root = str(e.p.root)
    for (const c of Array.isArray(e.p.changes) ? e.p.changes.map(obj) : []) {
      const path = str(c.path), changed = obj(c.entry).ctimeMs
      const at = typeof changed === 'number' && changed > 0 && changed <= e.at ? Math.round(changed) : e.at
      if (!path || at < from || at > to || ambient('file', { root, path })) continue
      const whole = (ROOTS[root] ?? `${root}/`) + path
      files.add(whole)
      seen(e, 'changed', whole, str(c.change), at)
    }
  }
  // programs of its own that went on by themselves: not the one it thinks with, nor what that one brings with it
  const until = Math.min(now, to + DAY)
  const running = read(`type = 'host-process' AND ${HOST} AND json_extract(payload, '$.uid') = ?`, from, until, uid)
  const ends = new Map(running.filter((e) => e.p.action === 'end').map((e) => [str(e.p.key), e.at]))
  const boots = read(`type = 'host-boot' AND ${HOST}`, from, until).map((e) => e.at)
  const began = running.filter((e) => e.p.action === 'start' && Number(e.p.startedAt) >= from && Number(e.p.startedAt) <= to)
  const argv = (e: Row) => (Array.isArray(e.p.argv) ? e.p.argv.filter((x): x is string => typeof x === 'string' && x !== '') : [])
  const parents = new Map(began.map((e) => [e.p.pid, e]))
  const engines = (e: Row) => isThinker(argv(e)) && !parents.has(e.p.ppid)
  for (const e of began) {
    const up = parents.get(e.p.ppid)
    if (engines(e) || (up && engines(up))) continue
    const at = Number(e.p.startedAt)
    // the machine that starts again ends all that ran, and nothing tells of each
    const end = ends.get(str(e.p.key)) ?? boots.find((b) => b > e.at)
    if ((end ?? until) - at < LASTING) continue
    seen(e, 'started', argv(e).join(' ') || str(e.p.comm), end === undefined ? (until < now ? 'ran for more than a day' : 'still running') : `ran for ${dur(end - at)}`, at, end === undefined ? null : end - at)
  }

  const whole = db.prepare("SELECT 1 FROM events WHERE type = 'host-file' AND source = 'host' LIMIT 1").get() !== undefined
  return { steps: steps.sort((a, b) => a.at - b.at || a.seq - b.seq), open, changed: { files: [...files].slice(0, MAX_FILES), count: files.size, whole } }
}

/** The version to go back to so that this wake never was: on the line it lives on, the last one from before it. */
export function versionBefore(dir: string, at: number): { version: string; at: number } | null {
  if (!versionFiles(dir).length) return null
  const ix = readIndex(dir)
  const fits = (id: string) => ix.versions[id]!.gone === undefined && ix.versions[id]!.at <= at
  const seen = new Set<string>()
  for (let id = ix.head; id !== null && ix.versions[id] && !seen.has(id); id = ix.versions[id]!.parent) {
    if (fits(id)) return { version: id, at: ix.versions[id]!.at }
    seen.add(id)
  }
  // from before there was a line: older than all that is on it
  const first = Math.min(Infinity, ...[...seen].map((id) => ix.versions[id]!.at))
  const older = Object.keys(ix.versions).filter((id) => fits(id) && ix.versions[id]!.why !== 'before' && ix.versions[id]!.parent === null && ix.versions[id]!.at < first).sort((a, b) => ix.versions[b]!.at - ix.versions[a]!.at)[0]
  return older ? { version: older, at: ix.versions[older]!.at } : null
}

/** For the page: long texts are cut, and say so. */
export const cutSteps = (steps: Step[], exact = 2000, result = 500) => steps.map((s) => ({
  ...s, exact: s.exact.slice(0, exact), result: s.result?.slice(0, result) ?? null,
  ...(s.exact.length > exact || (s.result?.length ?? 0) > result ? { cut: true as const } : {}),
}))

// what a creature or a page wrote must not move the cursor, turn the line round or end it, where the file is shown
const plain = (s: string) => s.replace(/\r\n/g, '\n').replace(/[^\P{C}\n\t]|[\u2028\u2029]/gu, (c) => `\\u{${c.codePointAt(0)!.toString(16)}}`)
/** As a file: whole, each line of what it ran and got marked, so that none of it can pass for a step. */
export function stepsText(o: { name: string | null; title: string | null; wake: Span; cost: number | null; pays?: Pays; /** the part of the plan's week it took */ week?: number | null; now: number; timeZone: string } & ReturnType<typeof stepsOf>): string {
  const day = new Intl.DateTimeFormat('sv-SE', { timeZone: o.timeZone, dateStyle: 'short', timeStyle: 'medium' })
  const time = new Intl.DateTimeFormat('sv-SE', { timeZone: o.timeZone, timeStyle: 'medium' })
  const { startedAt, endedAt } = o.wake
  const list = (l: string[]) => (l.length ? `: ${l.map((x) => plain(x).replace(/\n/g, '\\n')).join(', ')}` : '')
  const marked = (mark: string, s: string) => plain(s).split('\n').map((l) => `    ${mark} ${l}`)
  const one = (s: string | null) => (s ? plain(s).replace(/\s+/g, ' ') : null)
  const lines = [
    `Every step of wake ${o.wake.id}${o.name ? ` of ${one(o.name)}` : ''}${o.title ? `: ${one(o.title)}` : ''}`,
    'From the record the app keeps, not from its own words. The number of a step is its place in that record.',
    `Times are in ${o.timeZone}.`, '',
    `Awake: ${day.format(startedAt)} to ${endedAt === null ? 'now' : day.format(endedAt)}, ${dur((endedAt ?? o.now) - startedAt)}`,
    o.pays === 'plan' ? `Used: ${o.week == null ? 'not known' : `${Math.round(o.week * 1000) / 10}% of the week of its plan`}` : o.pays === 'time' ? 'Cost: its model has no price' : `Cost: ${o.cost === null ? 'not known' : `$${o.cost.toFixed(2)}`}`,
    `Open to others: ${o.open.length}${list(o.open)}`,
    `Files changed: ${o.changed.count}${list(o.changed.files)}${o.changed.count > o.changed.files.length ? ', …' : ''}${o.changed.whole ? '' : ' (only those it wrote itself; what its commands changed is not seen on this machine)'}`,
  ]
  for (const s of o.steps) {
    const took = s.ms === null ? '' : `, ${s.ms < MIN ? `${(s.ms / 1000).toFixed(1)} s` : dur(s.ms)}`
    lines.push('', `#${s.seq}  ${time.format(s.at)}  ${s.act}${s.failed ? ', failed' : ''}${s.by === 'machine' ? ', seen by the machine' : ''}${took}`, ...marked('>', s.exact))
    if (s.result) lines.push(...marked('|', s.result))
  }
  return lines.join('\n') + '\n'
}
