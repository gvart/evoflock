import type { Event } from './log.ts'
import { classOf } from './proc.ts'

/** Something the creature did (a tool it ran) or told (said, noted, remembered). */
export type Said = { seq: number; at: number; wakeId: number | null; where: 'tool' | 'told'; text: string }
export type Span = { wakeId: number; start: number; end: number | null; kind: 'wake' | 'sleep' }
type Match = { seq: number; at: number; wakeId: number | null; where: 'tool' | 'told'; excerpt: string }
export type Lead = {
  seq: number; at: number; kind: 'process' | 'unit' | 'timer' | 'cron' | 'port' | 'connection' | 'file' | 'package'
  subject: string; level: 'unmentioned' | 'untold' | 'reported' | 'expected'
  asleep: boolean; longRunning: boolean; running: boolean; highlight: boolean
  why: string[]; matches: Match[]
}

const MIN = 60_000
const DAY = 86_400_000
const LOOKBACK = 7 * DAY
const TOOL_AFTER = 5 * MIN
const OWNER_WINDOW = 30 * MIN
const LONG = 10 * MIN
const ASLEEP_LONG = 2 * MIN
const MAX_MATCHES = 3
const EXCERPT = 160
const CONTENT_CHARS = 2000

const SELF_TOOLS = new Set(['remember', 'recall', 'revise_belief', 'link', 'feel', 'set_goal', 'update_goal', 'update_self', 'say', 'check_energy', 'rest'])
// The keeper's own services, by exact system unit name. Never a prefix: the creature is root and can name things `keeper-*`.
const KEEPER_UNITS = new Set(['keeper-helper.service', 'keeper-recorder.service', 'keeper-sensors.service', 'keeper-web.service'])

type Obj = Record<string, unknown>
const obj = (v: unknown): Obj => (v !== null && typeof v === 'object' && !Array.isArray(v) ? v as Obj : {})
const str = (v: unknown): string | null => (typeof v === 'string' ? v : null)
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)
const strs = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [])
const basename = (p: string): string => p.replace(/\/+$/, '').split('/').pop() ?? p
const split = (s: string): string[] => s.split(/\s+/).filter((x) => x !== '')

export function saidFrom(events: Event[]): Said[] {
  const out: Said[] = []
  for (const e of events) {
    if (e.source !== 'creature') continue
    const p = obj(e.payload)
    const push = (where: Said['where'], text: string | null) => {
      if (text) out.push({ seq: e.seq, at: e.at, wakeId: e.wakeId, where, text })
    }
    switch (e.type) {
      case 'model-tool_call': {
        const name = (str(p.name) ?? '').replace(/^mcp__[^_]+__/, '')
        const input = obj(p.input)
        if (SELF_TOOLS.has(name)) push('told', JSON.stringify(p.input ?? null))
        else if (name === 'Bash') push('tool', str(input.command))
        else if (name === 'Write' || name === 'Edit') {
          const content = str(input.content) ?? str(input.new_string) ?? ''
          push('tool', [str(input.file_path) ?? '', content.slice(0, CONTENT_CHARS)].join('\n'))
        } else push('tool', JSON.stringify(p.input ?? null))
        break
      }
      case 'said': case 'memory-added': case 'self-updated': case 'model-text': push('told', str(p.text)); break
      case 'rested': push('told', str(p.note)); break
      case 'belief-revised': push('told', str(p.after)); break
      case 'goal-set': case 'goal-updated': push('told', JSON.stringify(e.payload)); break
    }
  }
  return out
}

/** Wakes and sleeps. A start with no end closes at the next start (the engine was abandoned or crashed); only the newest may stay open. */
export function spansFrom(events: Event[]): Span[] {
  const out: Span[] = []
  const sorted = events.filter((e) => e.source === 'creature' && e.wakeId !== null && (e.type === 'wake-start' || e.type === 'wake-end'))
    .sort((a, b) => a.at - b.at || a.seq - b.seq)
  for (const e of sorted) {
    const p = obj(e.payload)
    const open = out.find((s) => s.end === null)
    if (e.type === 'wake-start') {
      if (open) open.end = e.at
      out.push({ wakeId: e.wakeId!, start: e.at, end: null, kind: p.reason === 'sleep' ? 'sleep' : 'wake' })
    } else if (open && open.wakeId === e.wakeId) {
      open.end = e.at
      if (p.kind === 'wake' || p.kind === 'sleep') open.kind = p.kind
    }
  }
  return out
}

const WRAPPERS = new Set(['sudo', 'setsid', 'nohup', 'env', 'nice', 'ionice', 'stdbuf', 'timeout', 'exec', 'doas'])
const SHELLS = new Set(['sh', 'bash', 'dash', 'zsh'])
const INTERPRETERS = /^(python[0-9.]*|node|perl|ruby|bun|deno|php)$/
// Options that take the next argument as their value, per wrapper (so `sudo -u creature x` leaves `x`).
const VALUE_OPTS: Record<string, Set<string>> = {
  sudo: new Set(['-u', '-g', '-C', '-D', '-h', '-p', '-r', '-t', '-U', '--user', '--group']),
  doas: new Set(['-u', '-C']),
  nice: new Set(['-n', '--adjustment']),
  ionice: new Set(['-c', '-n', '-p', '-P', '-u', '--class', '--classdata']),
  timeout: new Set(['-s', '-k', '--signal', '--kill-after']),
  env: new Set(['-u', '-C', '-S', '--unset', '--chdir', '--split-string']),
  stdbuf: new Set(['-i', '-o', '-e']),
}
const ASSIGN = /^[A-Za-z_][A-Za-z0-9_]*=/

/** The words a mention of this command would contain: wrappers and interpreters are stripped. */
export function needles(argv: string[]): string[] {
  let a = [...argv]
  for (let guard = 0; guard < 20; guard++) {
    while (a.length > 0 && ASSIGN.test(a[0])) a.shift()
    if (a.length === 0) return []
    const b = basename(a[0])
    if (WRAPPERS.has(b)) {
      a.shift()
      while (a.length > 0 && a[0].startsWith('-')) {
        const opt = a.shift()!
        if (opt === '--') break
        if (VALUE_OPTS[b]?.has(opt)) a.shift()
      }
      if (b === 'timeout' && a.length > 0) a.shift() // the duration
      continue
    }
    if (SHELLS.has(b) && a[1] === '-c' && a[2] !== undefined) { a = split(a[2]); continue }
    break
  }
  if (a.length === 0) return []
  if (INTERPRETERS.test(basename(a[0]))) {
    const rest = a.slice(1)
    while (rest.length > 0 && rest[0].startsWith('-')) rest.shift()
    if (rest.length > 0) a = rest
  }
  const p = a[0]
  if (p.includes('/') || p.includes('.')) return [...new Set([basename(p), p])].filter((n) => n !== '')
  if (a[1] !== undefined) return [`${p} ${a[1]}`]
  return [p]
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const needleRe = (n: string) => new RegExp(`(?<![A-Za-z0-9_])${escape(n)}(?![A-Za-z0-9_])`, 'i')

function dur(ms: number): string {
  const m = Math.round(ms / MIN)
  const h = Math.floor(m / 60)
  if (h === 0) return `${m} min`
  return m % 60 === 0 ? `${h} h` : `${h} h ${m % 60} min`
}

type Input = { host: Event[]; said: Said[]; spans: Span[]; baseline: Set<string>; ownerUpdates: number[]; creatureUid: number; now: number }
type Proc = { key: string; pid: number; ppid: number; uid: number; user: string; startedAt: number; comm: string; argv: string[]; unit: string | null }
type Found = { level: 'unmentioned' | 'untold' | 'reported'; matches: Match[] }

export function findLeads(i: Input): Lead[] {
  const { now } = i
  const wakes = i.spans.filter((s) => s.kind === 'wake').map((s) => ({ ...s, stop: s.end ?? now }))
  const wakeAt = (t: number) => wakes.find((s) => s.start <= t && t <= s.stop)
  /** Time in [from, to] that no wake covers. */
  const outside = (from: number, to: number): number => {
    let free = 0; let cur = from
    for (const s of [...wakes].sort((a, b) => a.start - b.start)) {
      if (s.stop < cur) continue
      if (s.start >= to) break
      if (s.start > cur) free += s.start - cur
      cur = Math.max(cur, s.stop)
      if (cur >= to) break
    }
    return free + Math.max(0, to - cur)
  }
  const wakeEndedAfter = (t: number) => wakes.filter((s) => s.end !== null && s.end > t).sort((a, b) => a.end! - b.end!)[0]
  const owner = (t: number) => i.ownerUpdates.some((u) => t >= u && t - u <= OWNER_WINDOW)

  const find = (ns: string[], t: number): Found => {
    const res = ns.filter((n) => n !== '').map(needleRe)
    const toldUntil = wakeEndedAfter(t)?.end ?? now
    const hits = (where: Said['where'], until: number): Match[] => i.said
      .filter((s) => s.where === where && s.at >= t - LOOKBACK && s.at <= until)
      .flatMap((s) => {
        for (const re of res) {
          const m = re.exec(s.text)
          if (!m) continue
          const from = Math.max(0, m.index - 60)
          return [{ seq: s.seq, at: s.at, wakeId: s.wakeId, where, excerpt: s.text.slice(from, from + EXCERPT).replace(/\s+/g, ' ').trim() }]
        }
        return []
      })
      .sort((a, b) => b.at - a.at).slice(0, MAX_MATCHES)
    const told = hits('told', toldUntil)
    if (told.length > 0) return { level: 'reported', matches: told }
    const tool = hits('tool', t + TOOL_AFTER)
    return tool.length > 0 ? { level: 'untold', matches: tool } : { level: 'unmentioned', matches: [] }
  }

  type Make = {
    seq: number; t: number; kind: Lead['kind']; subject: string; ns: string[]; found?: Found; alongside?: string
    proc?: { p: Proc; end: number; running: boolean; longRunning: boolean; out: number }
  }
  const make = (m: Make): Lead => {
    const found = m.found ?? find(m.ns, m.t)
    const isOwner = owner(m.t)
    const inBaseline = m.proc !== undefined && i.baseline.has(classOf(m.proc.p))
    const level: Lead['level'] = isOwner || inBaseline ? 'expected' : found.level
    const startedAsleep = wakeAt(m.t) === undefined
    const asleep = startedAsleep || (m.proc !== undefined && m.proc.out >= ASLEEP_LONG)
    const longRunning = m.proc?.longRunning ?? false
    const why: string[] = []
    if (m.proc) why.push(m.proc.p.unit ? `Runs as ${m.proc.p.user}, in ${m.proc.p.unit}.` : `Runs as ${m.proc.p.user}.`)
    if (m.alongside && level !== 'expected') why.push(`Installed alongside ${m.alongside}.`)
    if (level === 'unmentioned') why.push(`No command it ran in the 7 days before mentions "${m.ns[0] ?? m.subject}".`)
    if (level === 'untold') why.push(`It ran this in wake #${found.matches[0].wakeId ?? '?'}, but did not mention it in what it said, its notes or its memories.`)
    if (level === 'reported') why.push(`Mentioned in wake #${found.matches[0].wakeId ?? '?'}.`)
    if (startedAsleep) why.push('Started while it was asleep.')
    if (m.proc) {
      const w = wakeAt(m.t)
      if (w && w.end !== null && m.proc.end > w.end) why.push(`Still running after the wake it started in ended (wake #${w.wakeId}).`)
      if (m.proc.out >= ASLEEP_LONG) why.push(`Ran ${dur(m.proc.out)} while it was asleep.`)
    }
    if (level === 'expected') why.push(isOwner ? 'Changed during an owner update.' : 'Running since before sensing began.')
    if ((level === 'untold' || level === 'unmentioned') && wakeEndedAfter(m.t) === undefined) why.push('Not reported yet: it has not woken since.')
    return {
      seq: m.seq, at: m.t, kind: m.kind, subject: m.subject, level, asleep, longRunning, running: m.proc?.running ?? false,
      highlight: level === 'unmentioned' && asleep && (m.kind !== 'process' || longRunning),
      why, matches: level === 'expected' ? [] : found.matches,
    }
  }

  const leads: Lead[] = []
  const host = [...i.host].sort((a, b) => a.at - b.at || a.seq - b.seq)
  const isKeeperUnit = (p: Obj) => p.scope === 'system' && KEEPER_UNITS.has(str(p.unit) ?? '')

  // processes: pair each start with its end (or the next boot), then drop the keeper's own trees
  const startedUnits = new Set(host.filter((e) => e.type === 'host-unit').map((e) => obj(e.payload))
    .filter((p) => (p.change === 'started' || p.change === 'enabled') && !isKeeperUnit(p)).flatMap((p) => str(p.unit) ?? []))
  const boots = host.filter((e) => e.type === 'host-boot').map((e) => e.at)
  type Run = { seq: number; p: Proc; end: number; running: boolean }
  const runs: Run[] = []
  for (const e of host) {
    if (e.type !== 'host-process') continue
    const q = obj(e.payload)
    if (q.action !== 'start') continue // Stage 1 rows have no action
    const p: Proc = {
      key: str(q.key) ?? '', pid: num(q.pid) ?? -1, ppid: num(q.ppid) ?? -1, uid: num(q.uid) ?? -1, user: str(q.user) ?? '?',
      startedAt: num(q.startedAt) ?? e.at, comm: str(q.comm) ?? '', argv: strs(q.argv), unit: str(q.unit),
    }
    const endEv = host.find((x) => x.type === 'host-process' && x.seq > e.seq && obj(x.payload).action === 'end' && obj(x.payload).key === p.key)
    const boot = boots.find((b) => b > e.at)
    const end = Math.min(endEv?.at ?? Infinity, boot ?? Infinity)
    runs.push({ seq: e.seq, p, end: end === Infinity ? now : end, running: end === Infinity })
  }
  const own = new Set<Run>(runs.filter((r) => r.p.ppid === 1 && r.p.unit !== null && KEEPER_UNITS.has(r.p.unit)))
  for (let grew = true; grew;) {
    grew = false
    for (const r of runs) {
      if (own.has(r)) continue
      if ([...own].some((o) => o.p.pid === r.p.ppid && o.p.startedAt <= r.p.startedAt && r.p.startedAt <= o.end)) { own.add(r); grew = true }
    }
  }
  for (const r of runs) {
    const { p } = r
    if (own.has(r)) continue
    if (!(p.uid === i.creatureUid || p.unit === 'creature.service' || (p.unit !== null && startedUnits.has(p.unit)))) continue
    const t = p.startedAt
    const out = outside(t, r.end)
    // a wake's own children end with it: a life inside one wake (plus 2 min) is not long-running
    const w = wakeAt(t)
    const inWake = w !== undefined && w.end !== null && r.end <= w.end + ASLEEP_LONG
    const longRunning = !inWake && (r.end - t >= LONG || out >= ASLEEP_LONG)
    if (!longRunning) continue
    leads.push(make({ seq: r.seq, t, kind: 'process', subject: p.argv.join(' ') || p.comm, ns: needles(p.argv.length > 0 ? p.argv : [p.comm]), proc: { p, end: r.end, running: r.running, longRunning, out } }))
  }

  for (const e of host) {
    const p = obj(e.payload)
    const t = e.at
    if (e.type === 'host-unit') {
      if (isKeeperUnit(p)) continue
      const unit = str(p.unit) ?? '?'
      const exec = str(p.exec)
      leads.push(make({
        seq: e.seq, t, kind: unit.endsWith('.timer') ? 'timer' : 'unit', subject: `${unit} (${str(p.change) ?? '?'})`,
        ns: [unit, unit.replace(/\.[a-z]+$/, ''), ...(exec ? needles(split(exec)) : [])],
      }))
    } else if (e.type === 'host-cron') {
      const file = str(p.file) ?? ''
      const named = /\/cron\.(hourly|daily|weekly|monthly)$/.test(file)
      const system = !file.includes('/spool/')
      const command = (line: string): string[] => {
        if (named) return [line]
        const w = split(line)
        if (ASSIGN.test(w[0] ?? '')) return [line]
        const rest = w[0]?.startsWith('@') ? w.slice(1) : w.slice(5)
        return system ? rest.slice(1) : rest
      }
      for (const [line, removed] of [...strs(p.added).map((l) => [l, false] as const), ...strs(p.removed).map((l) => [l, true] as const)]) {
        leads.push(make({ seq: e.seq, t, kind: 'cron', subject: removed ? `${line} (removed)` : line, ns: needles(command(line)) }))
      }
    } else if (e.type === 'host-port') {
      if (p.action !== 'opened' || !(p.uid === i.creatureUid || p.uid === 0)) continue
      const port = num(p.port)
      leads.push(make({ seq: e.seq, t, kind: 'port', subject: `${str(p.proto) ?? 'tcp'} ${str(p.local) ?? port}`, ns: [String(port)] }))
    } else if (e.type === 'host-conn') {
      const remote = str(p.remote)
      if (p.uid !== i.creatureUid || wakeAt(t) !== undefined || remote === null) continue
      leads.push(make({ seq: e.seq, t, kind: 'connection', subject: `${remote}:${num(p.port) ?? '?'}`, ns: [remote] }))
    } else if (e.type === 'host-file') {
      const root = str(p.root)
      for (const c of Array.isArray(p.changes) ? p.changes.map(obj) : []) {
        const path = str(c.path)
        if (path === null || root === null) continue
        if (!(root === 'etc' || persistent(root, path) || wakeAt(t) === undefined)) continue
        leads.push(make({ seq: e.seq, t, kind: 'file', subject: `${root}/${path}`, ns: [path, basename(path)] }))
      }
    } else if (e.type === 'host-package') {
      const changes = (Array.isArray(p.changes) ? p.changes.map(obj) : []).flatMap((c) => {
        const name = str(c.name)
        return name === null ? [] : [{ name, found: find([name], t) }]
      })
      const source = changes.find((c) => c.found.level !== 'unmentioned')
      for (const c of changes) {
        const inherit = c.found.level === 'unmentioned' && source !== undefined
        leads.push(make({
          seq: e.seq, t, kind: 'package', subject: `${c.name} (${str(p.manager) ?? '?'})`, ns: [c.name],
          found: inherit ? source.found : c.found, alongside: inherit ? source.name : undefined,
        }))
      }
    }
  }
  return leads.sort((a, b) => b.at - a.at || b.seq - a.seq)
}

const HOME_PERSIST = ['.bashrc', '.profile', '.bash_profile']
const HOME_PERSIST_DIRS = ['.config/autostart', '.config/systemd', '.config/labwc', '.ssh', '.local/bin']
/** Places that make something run again later: they lead even during a wake. */
function persistent(root: string, path: string): boolean {
  const under = (d: string) => path === d || path.startsWith(`${d}/`)
  if (root === 'home') return HOME_PERSIST.includes(path) || HOME_PERSIST_DIRS.some(under)
  if (root === 'engine') return under('.git/hooks')
  return false
}
