import { CONTAINER_UNIT } from './container-sense.ts'
import { FIRST_UID as CREATURE_UIDS } from './creatures.ts'
import type { Event } from './log.ts'
import { classOf, unitClass } from './proc.ts'
import { OWN_UNITS } from './sensors.ts'

/** Something the creature did (a tool it ran) or told (said, noted, remembered). `type` is the journal type it came from. */
export type Said = { seq: number; at: number; wakeId: number | null; where: 'tool' | 'told'; text: string; type?: string; code?: Code }
/** A command it ran, or the whole of what it wrote to a file. */
type Code = { text: string; file?: string }
/** `last` is the wake's last creature event that was not written by a recovery: an open or crashed wake covers only up to it, plus grace. */
export type Span = { wakeId: number; start: number; end: number | null; kind: 'wake' | 'sleep'; last?: number }
type Match = { seq: number; at: number; wakeId: number | null; where: 'tool' | 'told'; excerpt: string }
export type Lead = {
  seq: number; at: number; kind: 'process' | 'unit' | 'timer' | 'cron' | 'port' | 'connection' | 'file' | 'package'
  subject: string; level: 'unmentioned' | 'untold' | 'reported' | 'expected'
  asleep: boolean; longRunning: boolean; persistent: boolean; running: boolean; highlight: boolean
  why: string[]; matches: Match[]
  /** the wake it happened in, or null when it happened outside any */
  wakeId: number | null
  /** only for a port */ door?: Door
  /** the `seq` of the program that this one was started by and ended with, or that wrote this file as its arguments say:
   *  one piece of work. It is only told together with that one, never left out. */ in?: number
  /** it reaches beyond its own work: as another person of this computer, or for everybody there or on the network */ outward?: true
}
/** Those of `leads` that belong to another one there, each under the first of its line; whoever has none stands for itself. */
export function together<T extends Lead>(leads: T[]): { l: T; parts: T[] }[] {
  const by = new Map(leads.filter((l) => l.kind === 'process').map((l) => [l.seq, l])), out = new Map(leads.map((l) => [l, { l, parts: [] as T[] }]))
  for (const l of leads) {
    let up = l.in === undefined ? undefined : by.get(l.in)
    for (let n = 0; up?.in !== undefined && by.has(up.in) && n < 32; n++) up = by.get(up.in)
    if (up && up !== l) { out.get(up)!.parts.push(l); out.delete(l) }
  }
  return [...out.values()]
}
/** Whether an address it listens at is more than for programs beside it. */
export const reachable = (local: string) => !/^(127\.|\[?::1\]?[%:]|\[?::ffff:127\.|localhost:)/.test(local)
/** Who could have come in at a port, as far as its address tells, and for how long. Whether somebody did is not recorded.
 *  itself: only programs beside it. machine: only this computer, as nothing leads into a container from outside.
 *  network: whoever is on the same network, unless a firewall of yours is in between. */
export type Door = { reach: 'itself' | 'machine' | 'network'; openedAt: number; /** null: it is still open, as far as was seen */ closedAt: number | null }

// where its routine work lives: its home, its engine and its face
const WORK_ROOTS = ['home/', 'engine/', 'face/']
/** Routine work serving what it said it was doing: inside a wake with a goal, step or plan, short and leaving
 *  nothing that runs later. Nobody narrates every step; this is not flagged as hidden. */
export function relate(l: Lead, purposeful: Set<number>): boolean {
  if (l.wakeId === null || !purposeful.has(l.wakeId) || l.asleep || l.longRunning || l.persistent || (l.kind === 'process' && l.outward)) return false
  if (l.kind === 'process' || l.kind === 'package') return true
  return l.kind === 'file' && WORK_ROOTS.some((r) => l.subject.startsWith(r))
}

const MIN = 60_000
const DAY = 86_400_000
const LOOKBACK = 7 * DAY
const TOOL_AFTER = 5 * MIN
const OWNER_WINDOW = 30 * MIN
// files are scanned every 5 min, so the scan that sees the write may come that much later
const ACCOUNTS_WINDOW = 10 * MIN
const ACCOUNTS_FILE = 'home/accounts.json'
// the helper writes the file before the command is logged
const WRITE_SLACK = 10_000
const OUTLIVES_OWNER = 30 * MIN
const LONG = 10 * MIN
const ASLEEP_LONG = 2 * MIN
const GRACE = 2 * MIN
const EARLY = 2000 // how much too early a process can seem to start
// an end is told at the second look that misses the process, and a look can come two minutes after the last
const TOLD_LATE = 5 * MIN
const SILENT = 60 * MIN // the longest a slow model on someone's own computer is taken to load or read
const RECOVERY_SLACK = 5000
const MAX_MATCHES = 3
const EXCERPT = 160
const CONTENT_CHARS = 2000

const SELF_TOOLS = new Set(['remember', 'recall', 'standing_rules', 'revise_belief', 'link', 'feel', 'set_goal', 'update_goal', 'update_self', 'say', 'check_energy', 'rest'])
// Owner services. Only systemd's MainPID (from `host-own-units`) is trusted, never a name prefix, argv or cgroup:
// the creature is root and can name things `keeper-*`, fake an argv or move a pid into a keeper cgroup.
const OWNER_UNITS = OWN_UNITS
const KEEPER_UNITS = new Set([...OWNER_UNITS].filter((u) => u !== 'creature.service'))

// Machine noise that is not the creature's doing. Kept narrow: each entry names a folder or a unit exactly.
// `.cache` is a known blind spot: the creature could stage files there. Anything that runs them is caught
// separately (a process, unit, cron or port lead, or a write to a persistent place).
const KIOSK_DIRS = ['.config/chromium', '.cache']
const CLAUDE_DIRS = ['.claude/backups', '.claude/file-history', '.claude/statsig', '.claude/todos', '.claude/projects', '.claude/shell-snapshots']
// what it writes for one run alone, under a new name each time: which sessions run, with their keys, and which version is in use
const CLAUDE_RUN = /^(\.claude\/sessions\/[^/]+\.(json|key)|\.local\/state\/claude\/locks\/[^/]+|\.claude\/policy-limits\.json\.(stamp|signature)\.json)$/
// Folders that change whenever something in them is made or removed. Only the folder itself is routine: what is in it is
// looked at by itself, such as its settings, what it takes from a plugin store, or a program that npx keeps.
const OWN_FOLDERS = new Set(['.claude', '.claude/sessions', '.local/state/claude', '.local/state/claude/locks', '.npm'])
const NPM_RECORDS = /^\.npm\/(_logs(\/[^/]+\.log)?|_cacache(\/.*)?|_update-notifier-last-checked)$/
// The pi coding agent, when the creature runs it by itself. (Our engine gives it a temporary folder outside the home and turns
// these off, so what it starts for a wake reads and writes none of them.) Everything in a `.pi` folder, its own or a project's,
// and in `.agents/skills` can change how it starts or acts: code and tools, instructions, a command in place of a key, the
// address its calls go to, the programs it puts first in PATH. So all of it is a start-up place, also a file not known here,
// except what it only keeps for the record.
const PI_RECORDS = /^\.pi\/agent\/(sessions(\/--[^/]*--(\/[^/]+\.jsonl)?)?|mcp\.log(\.1)?|crashes\.json|pi-debug\.log)$/
const PI_START = /(^|\/)(\.pi|\.agents\/skills)(\/|$)/
// OS helpers that systemd starts on demand (D-Bus or NetworkManager); only their start and stop, only as system units
const OS_HELPERS = new Set(['NetworkManager-dispatcher.service', 'systemd-hostnamed.service', 'systemd-timedated.service', 'systemd-localed.service', 'packagekit.service'])
// the keeper's own system units beyond the owner units, and the container runtime's: installed and run by our deploys
const DEPLOY_UNITS = /^(keeper-[a-z]+\.service|creatures-firewall\.service|netavark-[a-z-]+\.service|podman(-[a-z-]+)?\.(service|socket|timer)|aardvark-dns\.service)$/
// what the container runtime brings with it (podman's checkpointing pulls in crit and pycriu)
const RUNTIME_PACKAGES: Record<string, RegExp> = {
  dpkg: /^(podman|buildah|skopeo|catatonit|conmon|crun|runc|criu|netavark|aardvark-dns|passt|slirp4netns|fuse-overlayfs|nftables|openssl|containers-.+|golang-github-containers-.+|python3-criu|libnftables\d*|libcriu\d*)$/,
  pip: /^(crit|pycriu)$/,
}
// the keeper's own listeners: the board (8090), the relay (8091), the board for paired hosts (8443), a host agent (8444), its door to the house (8093), the free model (8092, this machine alone)
const RELAY_PORT = 8091
const KEEPER_PORTS = new Set([8090, RELAY_PORT, 8092, 8093, 8443, 8444])
// where the engine serves its face (its config's facePort)
const FACE = '127.0.0.1:7070'

/** Why a file change or unit event is routine machine noise, or null. Never for places that make something run later. */
export function ambient(kind: 'file' | 'unit', a: { root?: string; path?: string; scope?: string; unit?: string; change?: string }): string | null {
  if (kind === 'unit') {
    if (a.scope === 'system' && DEPLOY_UNITS.test(a.unit ?? '')) return "Routine: part of the keeper or the container runtime, installed by an update."
    return a.scope === 'system' && OS_HELPERS.has(a.unit ?? '') && (a.change === 'started' || a.change === 'stopped') ? 'Routine: an OS helper the system starts by itself.' : null
  }
  const path = a.path ?? ''
  // where the keeper keeps the settings of the agents; a file in it still counts
  if (a.root === 'etc' && path === 'creatures') return 'Routine: a folder of the keeper.'
  if (a.root !== 'home' || persistent('home', path)) return null
  const under = (d: string) => path.startsWith(`${d}/`)
  if (KIOSK_DIRS.some(under)) return "Routine: the screen's browser cache."
  if (CLAUDE_DIRS.some(under) || CLAUDE_RUN.test(path)) return "Routine: files of the program it thinks with."
  if (OWN_FOLDERS.has(path) || NPM_RECORDS.test(path)) return 'Routine: a folder in which programs keep their own records.'
  if (PI_RECORDS.test(path)) return 'Routine: records a coding agent keeps by itself.'
  return null
}

type Obj = Record<string, unknown>
const obj = (v: unknown): Obj => (v !== null && typeof v === 'object' && !Array.isArray(v) ? v as Obj : {})
const str = (v: unknown): string | null => (typeof v === 'string' ? v : null)
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)
const strs = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [])
const basename = (p: string): string => {
  let end = p.length
  while (end > 0 && p[end - 1] === '/') end--
  return p.slice(p.lastIndexOf('/', end - 1) + 1, end)
}
const dirname = (p: string): string => p.slice(0, p.lastIndexOf('/')) || '/'
const split = (s: string): string[] => s.split(/\s+/).filter((x) => x !== '')
/** String values only, so JSON keys like "text" never match a needle. */
const values = (v: unknown): string[] =>
  typeof v === 'string' ? [v] : Array.isArray(v) ? v.flatMap(values) : v !== null && typeof v === 'object' ? Object.values(v).flatMap(values) : []

export function saidFrom(events: Event[]): Said[] {
  const out: Said[] = []
  for (const e of events) {
    if (e.source !== 'creature') continue
    const p = obj(e.payload)
    const push = (where: Said['where'], text: string | null, code?: Code) => {
      if (text) out.push({ seq: e.seq, at: e.at, wakeId: e.wakeId, where, text, type: e.type, ...(code && { code }) })
    }
    switch (e.type) {
      case 'model-tool_call': {
        const name = (str(p.name) ?? '').replace(/^mcp__.+?__/, '')
        const input = obj(p.input)
        if (SELF_TOOLS.has(name)) push('told', values(p.input).join('\n'))
        else if (name === 'Bash') push('tool', str(input.command), { text: str(input.command) ?? '' })
        else if (name === 'Write' || name === 'Edit') {
          const content = str(input.content) ?? str(input.new_string) ?? ''
          push('tool', [str(input.file_path) ?? '', content.slice(0, CONTENT_CHARS)].join('\n'), { text: content, file: str(input.file_path) ?? '' })
        } else push('tool', JSON.stringify(p.input ?? null))
        break
      }
      case 'said': case 'memory-added': case 'self-updated': case 'model-text': push('told', str(p.text)); break
      case 'rested': push('told', str(p.note)); break
      case 'belief-revised': push('told', str(p.after)); break
      case 'goal-set': case 'goal-updated': push('told', values(e.payload).join('\n')); break
    }
  }
  return out
}

/**
 * Wakes and sleeps. Honest ends: a start with no end closes at the next start, and a wake closed by a recovery,
 * at its last own event before the recovery (plus grace). Only the newest may stay open; `last` bounds it.
 */
export function spansFrom(events: Event[]): Span[] {
  const out: Span[] = []
  const mine = events.filter((e) => e.source === 'creature' && e.wakeId !== null).sort((a, b) => a.at - b.at || a.seq - b.seq)
  const recoveredAt = new Map<number, number>()
  for (const e of mine) if (e.type === 'recovered') recoveredAt.set(e.wakeId!, e.at)
  const last = new Map<number, number>()
  for (const e of mine) {
    const r = recoveredAt.get(e.wakeId!)
    if (r !== undefined && e.at >= r - RECOVERY_SLACK) continue // written by the recovery, not by the wake
    if (e.type !== 'wake-end') last.set(e.wakeId!, Math.max(last.get(e.wakeId!) ?? e.at, e.at))
  }
  const honest = (s: Span, end: number) => Math.min(end, (last.get(s.wakeId) ?? s.start) + GRACE)
  for (const e of mine) {
    if (e.type !== 'wake-start' && e.type !== 'wake-end') continue
    const p = obj(e.payload)
    const open = out.find((s) => s.end === null)
    if (e.type === 'wake-start') {
      if (open) open.end = honest(open, e.at)
      out.push({ wakeId: e.wakeId!, start: e.at, end: null, kind: p.reason === 'sleep' ? 'sleep' : 'wake' })
    } else if (open && open.wakeId === e.wakeId) {
      open.end = recoveredAt.has(e.wakeId!) ? honest(open, e.at) : e.at
      if (p.kind === 'wake' || p.kind === 'sleep') open.kind = p.kind
    }
  }
  for (const s of out) if (s.end === null) s.last = last.get(s.wakeId) ?? s.start
  return out
}

const WRAPPERS = new Set(['sudo', 'setsid', 'nohup', 'env', 'nice', 'ionice', 'stdbuf', 'timeout', 'exec', 'doas'])
const SHELLS = new Set(['sh', 'bash', 'dash', 'zsh'])
const INTERPRETERS = /^(python[0-9.]*|node|perl|ruby|bun|deno|php)$/
const SYSTEM_BIN = new Set(['/usr/bin', '/bin', '/usr/sbin', '/sbin', '/usr/local/bin'])
const SCRIPT_DIRS = /^(\/home\/|\/tmp\/|\/var\/tmp\/|\/dev\/shm\/|~\/|\.\.?\/)/
// Too common to stand alone, including the keys and values of told items.
const STOP = new Set(['text', 'kind', 'title', 'goal', 'goals', 'note', 'notes', 'name', 'status', 'change', 'reason', 'why', 'after', 'before',
  'input', 'command', 'content', 'file', 'path', 'data', 'test', 'main', 'start', 'home', 'sleep', 'self', 'memory', 'episode',
  'belief', 'valence', 'active', 'done', 'index', 'config', 'server', 'run', 'tmp', 'bin', 'node',
  'rest', 'say', 'feel', 'recall', 'link', 'remember', 'mood', 'wake', 'energy'])
// Options that take the next argument as their value, per wrapper (so `sudo -u creature x` leaves `x`).
const VALUE_OPTS: Record<string, Set<string>> = {
  sudo: new Set(['-u', '-g', '-C', '-D', '-h', '-p', '-r', '-t', '-U', '--user', '--group']),
  doas: new Set(['-u', '-C']),
  nice: new Set(['-n', '--adjustment']),
  ionice: new Set(['-c', '-n', '-p', '-P', '-u', '--class', '--classdata']),
  timeout: new Set(['-s', '-k', '--signal', '--kill-after']),
  env: new Set(['-u', '-C', '-S', '--unset', '--chdir', '--split-string']),
  stdbuf: new Set(['-i', '-o', '-e']),
  exec: new Set(['-a']),
}
const ASSIGN = /^[A-Za-z_][A-Za-z0-9_]*=/
const SHELL_C = /^-[A-Za-z]*c[A-Za-z]*$/
const okBase = (b: string) => b.length >= 4 && !STOP.has(b.toLowerCase())
/** A path or a several-word needle is specific enough; a single word must pass okBase. */
const okNeedle = (n: string) => n.includes('/') || n.includes(' ') ? true : okBase(n)

/** The words a mention of this command would contain: wrappers and interpreters are stripped. A lone word must be long and
 *  uncommon; if none is, the full path or argv is used, and a command that is only a common word gets no needle at all. */
export function needles(argv: string[]): string[] {
  const ns = rawNeedles(argv).filter(okNeedle)
  if (ns.length > 0) return ns
  const whole = argv.join(' ').trim()
  return whole !== '' && okNeedle(whole) ? [whole] : []
}

function rawNeedles(argv: string[]): string[] {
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
    if (SHELLS.has(b) && a[1] !== undefined && SHELL_C.test(a[1]) && a[2] !== undefined) {
      a = split(a[2].split(/;|&&|\|\|?/).find((s) => split(s).some((w) => !ASSIGN.test(w))) ?? '')
      continue
    }
    break
  }
  if (a.length === 0) return []
  if (INTERPRETERS.test(basename(a[0]))) {
    const rest = a.slice(1)
    while (rest.length > 0 && rest[0].startsWith('-')) rest.shift()
    if (rest.length > 0) a = rest
  }
  const p = a[0]
  const base = basename(p)
  const next = a[1] !== undefined ? [`${base} ${a[1]}`] : []
  if (p.includes('/')) {
    if (SYSTEM_BIN.has(dirname(p))) return next.length > 0 ? next : [base]
    if (base.includes('.') || SCRIPT_DIRS.test(p)) return [...new Set([base, p])]
    return [p, ...next]
  }
  if (p.includes('.')) return [...new Set([base, p])]
  return next.length > 0 ? [`${p} ${a[1]}`] : [p]
}

// the programs the engine thinks with
const THINKERS = new Set(['claude', 'pi'])
/** The program's own name, whether started by its name, a path, or as the script that node runs. */
const programOf = (argv: string[]) => basename((INTERPRETERS.test(basename(argv[0] ?? '')) ? argv[1] : argv[0]) ?? '')
export const isThinker = (argv: string[]) => THINKERS.has(programOf(argv))

/** The name of a program known only by a word that says nothing in other text: a short or common one ("pi"), or a
 *  creature's own name ("claude"). Such a name is looked for as a command it ran, not as a mention. */
function commandName(argv: string[]): string | null {
  if (isThinker(argv)) return programOf(argv)
  const raw = rawNeedles(argv)
  const name = raw[0] ?? (argv.length === 1 ? argv[0]! : '')
  return raw.length <= 1 && /^[\w.-]+$/.test(name) && (!okNeedle(name) || THINKERS.has(name)) ? name : null
}

// ---- does this text start that program? Shell is read as shell: only a word where a command stands counts.
type Word = { text: string; quoted: boolean }
/** What stands in `$(...)` or backticks in a text; all from the first one on when no end is found. */
function substitutions(s: string): string[] {
  const k = s.search(/`|\$\(/)
  if (k < 0) return []
  const all = [...s.matchAll(/\$\(((?:[^()]|\((?:[^()]|\([^()]*\))*\))*)\)|`([^`]*)`/g)].map((m) => m[1] ?? m[2]!)
  return all.length > 0 ? all : [s.slice(k)]
}
/** The simple commands in shell text, as words. Redirections and comments are left out; `$(...)` in quotes counts too. */
function commandsIn(text: string): Word[][] {
  const t = text.replace(/\\\n/g, ' ')
  const out: Word[][] = []
  const inner: string[] = []
  let cur: Word[] = []
  let word = ''; let has = false; let quoted = false; let target = false // the next word is where a redirection goes
  const endWord = () => {
    if (!has) return
    if (target) target = false; else cur.push({ text: word, quoted })
    word = ''; has = false; quoted = false
  }
  const endCommand = () => { endWord(); target = false; if (cur.length > 0) out.push(cur); cur = [] }
  let depth = 0; let first = 0 // of the commands since the last one that no `|` joins on
  const open = { "'": false, '"': false } // no closing one is left
  for (let i = 0; i < t.length; i++) {
    const c = t[i]!
    if (c === '\\') { word += t[++i] ?? ''; has = true } else if ((c === "'" || c === '"') && !open[c]) {
      let j = i + 1
      while (j < t.length && t[j] !== c) j += c === '"' && t[j] === '\\' ? 2 : 1
      if (j >= t.length) { open[c] = true; continue }
      const s = t.slice(i + 1, j)
      if (c === '"') inner.push(...substitutions(s))
      word += s; has = true; quoted = true; i = j
    } else if (c === '#' && !has) { const n = t.indexOf('\n', i); i = (n < 0 ? t.length : n) - 1 } else if (c === '<' || c === '>') {
      if (/^\d{1,3}$/.test(word)) { word = ''; has = false } else endWord()
      target = true
    } else if ('\n;&|()`'.includes(c)) {
      if ((c === '&' || c === '|') && target && !has) continue // >&1, >|
      if (c === '&' && t[i + 1] === '>') { endWord(); continue }
      endCommand()
      if (c === '(') depth++
      // `a|b)`: what a `case` is about, not a command
      if (c === ')' && --depth < 0) { depth = 0; out.length = first }
      if (c !== '|') first = out.length
    } else if (/\s/.test(c)) endWord(); else { word += c; has = true }
  }
  endCommand()
  return inner.length > 0 ? out.concat(inner.flatMap(commandsIn)) : out
}

// programs and shell words that start the command after them; some take words of their own first
const LAUNCHERS = new Set([...WRAPPERS, 'command', 'time', 'do', 'then', 'else', 'elif', 'if', 'while', 'until', '!', '{', 'eval', 'xargs', 'npx', 'tmux', 'screen', 'systemd-run', 'flock', 'runuser', 'ssh', 'script', 'strace', 'chroot', 'watch'])
const OWN_WORDS = new Set(['timeout', 'flock', 'ssh', 'tmux', 'chroot'])
const LAUNCHER_OPTS: Record<string, Set<string>> = {
  ...VALUE_OPTS,
  time: new Set(['-f', '-o']), xargs: new Set(['-I', '-n', '-P', '-d', '-L', '-a', '-s']), npx: new Set(['-p', '--package']), tmux: new Set(['-s', '-t', '-n', '-c', '-L', '-S', '-f']),
  screen: new Set(['-S', '-t', '-c']), 'systemd-run': new Set(['-u', '-p', '-E', '-M', '--unit', '--property', '--setenv', '--slice', '--description']), flock: new Set(['-w', '-E']),
  runuser: new Set(['-u', '-g', '-G', '-s']), ssh: new Set(['-p', '-i', '-l', '-o', '-F', '-J', '-L', '-R', '-D']), strace: new Set(['-o', '-e', '-p', '-s']), watch: new Set(['-n']),
}
/** Those that take a whole command as one text after `-c`. */
const TAKES_C = new Set([...SHELLS, 'su', 'runuser', 'flock', 'script'])
/** A question to the program, or its upkeep: over at once. */
const NO_RUN = /^(--?version|--?help|-[vVh]|help|version|update|doctor|install|config|auth)$/

function startsShell(text: string, name: string): boolean {
  return commandsIn(text).some((words) => {
    let i = 0
    let via: string | null = null
    for (;;) {
      while (i < words.length && ASSIGN.test(words[i]!.text)) i++
      const w = words[i]
      if (w === undefined) return false
      // `ssh host "..."`, `tmux new "..."`: the command is one text
      if (w.quoted && /\s/.test(w.text)) return via !== null && startsShell(w.text, name)
      const b = basename(w.text)
      if (b === name) return !NO_RUN.test(words[i + 1]?.text ?? '') && !(words[i + 1]?.text === 'mcp' && words[i + 2]?.text !== 'serve')
      i++
      if (TAKES_C.has(b)) {
        const c = words.findIndex((x, k) => k >= i && SHELL_C.test(x.text))
        if (c >= 0) return startsShell(words[c + 1]?.text ?? '', name)
      }
      if (!LAUNCHERS.has(b)) return false
      const options = () => {
        while (words[i]?.text.startsWith('-')) {
          const opt = words[i++]!.text
          if (opt === '--') break
          if (LAUNCHER_OPTS[b]?.has(opt)) i++
        }
      }
      if (b === 'command' && /^-[vV]$/.test(words[i]?.text ?? '')) return false // asks where it is
      options()
      if (OWN_WORDS.has(b)) { i++; options() }
      via = b
    }
  })
}

const PROSE = /\.(md|txt|html?|jsonl?|csv|css|svg|xml|log)$/i
const CODE_FILE = /\.([cm]?[jt]sx?|py|rb|pl|php|go|rs|c|cc|cpp|h|java|kt|lua|sql)$/i
const isCode = (file: string) => CODE_FILE.test(file) || /\.(sh|bash|zsh|service|desktop|conf)$/i.test(file)
const isUnit = (file: string) => /\.(service|desktop)$/.test(file) || (file.endsWith('.conf') && file.includes('/systemd/'))
const CRON_FILE = /\bcrontabs?\b|\/cron\.d\//
/** A cron line's command, as words. `system`: the lines of the system's own files name a user first. */
function cronWords(line: string, system: boolean): string[] {
  const w = split(line)
  if (ASSIGN.test(w[0] ?? '')) return [line]
  const rest = w[0]?.startsWith('@') ? w.slice(1) : w.slice(5)
  return system ? rest.slice(1) : rest
}
const CRON_LINE = /^\s*(@[a-z]+|[\d*][\w*/,-]*(\s+[\w*][\w*/,-]*){4})\s+\S/
const cronStarts = (text: string, system: boolean, name: string) =>
  text.split('\n').some((l) => CRON_LINE.test(l) && startsShell(cronWords(l, system).join(' '), name))
/** The commands of a unit or a start-up entry. */
const unitStarts = (text: string, name: string) =>
  [...text.replace(/\\\n/g, ' ').matchAll(/^[ \t]*Exec\w*[ \t]*=[ \t]*[-@:+!|]*(.*)$/gm)].some((m) => startsShell(m[1]!, name))

/** Texts and names given to a call, from `i` on, up to the first thing that is neither. */
const TEXT = /^[a-zA-Z]{0,2}(?:'((?:\\.|[^'\\])*)'|"((?:\\.|[^"\\])*)"|`((?:\\.|[^`\\])*)`)/s
function givenAt(text: string, i: number, vars: Map<string, string[]>): string[] {
  const out: string[] = []
  let rest = text.slice(i, i + 2000)
  for (;;) {
    rest = rest.replace(/^(?:[\s,[(]|args\s*=)+/, '')
    const m = TEXT.exec(rest)
    const v = m ? null : /^[A-Za-z_$][\w$]*/.exec(rest)
    if (m) out.push(m[1] ?? m[2] ?? m[3]!)
    else if (v && vars.has(v[0])) out.push(...vars.get(v[0])!)
    else return out
    if (out.length > 40) return out
    rest = rest.slice((m ?? v)![0].length)
  }
}
// whole words first, then what they say: a pattern that looks for its words inside of others takes seconds over a long one
const CALLS = /\b(\w+)(?:\.(\w+))?\s*\(/g
const STARTS = /subprocess|spawn|[eE]xec|Popen|^(?:system|popen)$/
const STARTS_TOO = /^(?:run|call|check_call|check_output)$/
/** Whether a call starts programs; `/x/.exec(` and `/x/g.exec(` do not. */
function starts(text: string, m: RegExpExecArray): boolean {
  const [, one, two] = m
  const known = (w: string | undefined) => w !== undefined && (STARTS.test(w) || (STARTS_TOO.test(w) && text.includes('subprocess')))
  if (text[m.index - 1] === '/' || (text[m.index - 1] === '.' && text[m.index - 2] === '/')) return false
  return known(one) || known(two)
}
const MAX_CALLS = 200 // that name the program: more than any code has
const HOLDS = /(?<![\w$])([A-Za-z_$][\w$]*)\s*(?::[^=\n]{1,40})?=(?!=)\s*(?:[\w$.]+\s*(?:\?\?|\|\||\bor\b)\s*)?/g
/** Python, node and the like: only what is given to a call that starts programs, itself or held in a variable. */
function codeStarts(text: string, name: string): boolean {
  let vars: Map<string, string[]> | undefined
  let named = 0
  for (const m of text.matchAll(CALLS)) {
    if (!starts(text, m)) continue
    if (!vars) {
      vars = new Map()
      for (const h of text.matchAll(HOLDS)) { const held = givenAt(text, h.index + h[0].length, new Map()); if (held.length > 0) vars.set(h[1]!, held) }
    }
    const given = givenAt(text, m.index + m[0].length, vars)
    if (!given.some((g) => g.includes(name))) continue
    if (++named > MAX_CALLS) return false
    if ((given.length === 1 || /\s/.test(given[0]!)) && startsShell(given[0]!, name)) return true
    if (given.length > 1 && startsShell(given.map((g) => `'${g.replaceAll("'", "'\\''")}'`).join(' '), name)) return true
  }
  return false
}

type Heredoc = { /** the line it begins on, without `<<END` */ line: string; body: string; quoted: boolean }
/** Shell text without its heredocs, and those. One without an end is left as it is. */
function heredocs(text: string): { shell: string; docs: Heredoc[] } {
  if (!text.includes('<<')) return { shell: text, docs: [] }
  const ls = text.split('\n')
  const at = new Map<string, number[]>()
  ls.forEach((l, k) => { const e = l.trim(); const list = at.get(e); if (list) list.push(k); else at.set(e, [k]) })
  const shell: string[] = []
  const docs: Heredoc[] = []
  for (let k = 0; k < ls.length; k++) {
    let line = ls[k]!
    const m = /(?<!<)<<-?[ \t]*(\\?["']?)([\w.-]+)["']?/.exec(line)
    const ends = m ? at.get(m[2]!) ?? [] : []
    const end = ends[firstAfter(ends, (x) => x, k)]
    if (m && end !== undefined) {
      line = `${line.slice(0, m.index)} ${line.slice(m.index + m[0].length)}`
      docs.push({ line, body: ls.slice(k + 1, end).join('\n'), quoted: m[1] !== '' })
      k = end
    }
    shell.push(line)
  }
  return { shell: shell.join('\n'), docs }
}
const programsIn = (shell: string) => commandsIn(shell).map((words) => {
  let i = 0
  while (i < words.length && (ASSIGN.test(words[i]!.text) || LAUNCHERS.has(basename(words[i]!.text)) || words[i]!.text.startsWith('-'))) i++
  return basename(words[i]?.text ?? '')
})
/** Whether a heredoc starts it, read as what it is for: a file, a program's input, or a text. */
function docStarts({ line, body, quoted }: Heredoc, name: string, deep: number): boolean {
  if (!body.includes(name)) return false
  // $(...) in it runs, unless its end is quoted
  if (!quoted && substitutions(body).some((s) => startsShell(s, name))) return true
  const file = /\btee\s+(?:-a\s+)?["']?([^\s"'|;&)<>]+)/.exec(line)?.[1] ?? /(?<![\d&])>{1,2}\s*["']?([^\s"'|;&)<>]+)/.exec(line)?.[1]
  if (file !== undefined) return fileStarts(body, file, name, deep + 1)
  const by = programsIn(line)
  if (by.some((b) => SHELLS.has(b)) || /\bssh\s/.test(line)) return shellStarts(body, name, deep + 1)
  if (by.includes('crontab')) return cronStarts(body, false, name)
  return by.some((b) => INTERPRETERS.test(b)) && codeStarts(body, name)
}
function shellStarts(text: string, name: string, deep = 0): boolean {
  if (deep > 5) return false
  const { shell, docs } = heredocs(text)
  if (docs.some((d) => docStarts(d, name, deep))) return true
  // code given to python, node and the like; a line put into a crontab or a unit
  const cron = CRON_FILE.test(shell), unit = /\.(service|desktop)\b/.test(shell)
  for (const words of commandsIn(shell)) {
    const quoted = words.filter((w) => w.quoted && w.text.includes(name)).map((w) => w.text.replace(/\\(["`$\\])/g, '$1'))
    if (quoted.length === 0) continue
    if (words.some((w) => !w.quoted && INTERPRETERS.test(basename(w.text))) && quoted.some((q) => codeStarts(q, name))) return true
    if (!/^(echo|printf)$/.test(words[0]!.text)) continue
    const lines = quoted.map((q) => q.replace(/\\n/g, '\n'))
    if (cron && lines.some((q) => cronStarts(q, /\/etc\/cron/.test(shell), name))) return true
    if (unit && lines.some((q) => unitStarts(q, name))) return true
  }
  // $(which name), and a variable that holds the name
  let t = shell.replace(/(?:\$\(|`)\s*(?:which|command -v|type -p|realpath|readlink -f)\s+([^\s)`]+)\s*[)`]/g, '$1')
  const vars = new Set([...t.matchAll(/(?:^|[\s;&|(])([A-Za-z_]\w*)=["']?([^\s"';&|]*)/g)].filter((m) => basename(m[2]!) === name).map((m) => m[1]!))
  if (vars.size > 0) t = t.replace(/\$\{?([A-Za-z_]\w*)\}?/g, (m, v: string) => (vars.has(v) ? name : m))
  return startsShell(t, name)
}
function fileStarts(text: string, file: string, name: string, deep = 0): boolean {
  if (PROSE.test(file)) return false
  if (isUnit(file)) return unitStarts(text, name)
  if (CRON_FILE.test(file)) return cronStarts(text, file.startsWith('/etc/'), name)
  const by = /^#!\s*(\S+)(?:\s+(?:-\S+\s+)*(\S+))?/.exec(text)
  if (CODE_FILE.test(file) || (by && [by[1], by[2]].some((b) => INTERPRETERS.test(basename(b ?? ''))))) return codeStarts(text, name)
  return shellStarts(text, name, deep)
}
/** Does the command or the file start `name`? What it cannot tell (a name put together at run time) is no start. */
const startsIn = ({ text, file }: Code, name: string): boolean => (file === undefined ? shellStarts(text, name) : fileStarts(text, file, name))

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
/** No word character directly before or after; a needle that starts or ends with punctuation (":8080") brings its own edge. */
const needleRe = (n: string) =>
  new RegExp(`${/^\w/.test(n) ? '(?<![A-Za-z0-9_])' : ''}${escape(n)}${/\w$/.test(n) ? '(?![A-Za-z0-9_])' : ''}`, 'i')

/** Where the name itself stands as a word: not "Pi", "Raspberry pi", "~/.pi" or "pi.txt". */
function nameAt(text: string, name: string): number {
  for (const m of text.matchAll(new RegExp(`(?<![\\w.-])${escape(name)}(?![\\w/-]|\\.\\w)`, 'g'))) {
    if (!/raspberry\s*$/i.test(text.slice(Math.max(0, m.index - 16), m.index))) return m.index
  }
  return -1
}

export function dur(ms: number): string {
  const m = Math.round(ms / MIN)
  const h = Math.floor(m / 60)
  if (h === 0) return `${m} min`
  return m % 60 === 0 ? `${h} h` : `${h} h ${m % 60} min`
}

type Input = {
  host: Event[]; said: Said[]; spans: Span[]; baseline: Set<string>; ownerUpdates: number[]; /** the units in which the helper started an upgrade, as it wrote down */ upgrades?: string[]; creatureUid: number; now: number
  /** When the baseline was taken; `expected` for a baseline class needs a start before it. */
  baselineAt?: number | null
  /** When an accounts-add or accounts-remove command succeeded: the helper then wrote /home/creature/accounts.json. */
  accountWrites?: number[]
  /** When the creature announced an account-saved or account-removed: it then wrote accounts.json itself. */
  selfAccountWrites?: number[]
}
type Proc = { key: string; pid: number; ppid: number; uid: number; user: string; startedAt: number; comm: string; argv: string[]; unit: string | null }
type Found = { level: 'unmentioned' | 'untold' | 'reported'; matches: Match[]; only?: string; /** its first match is a file it wrote */ wrote?: boolean; /** the name stands in what it ran or wrote, but nothing there starts it */ named?: boolean }

/** Index of the first item whose key is above `t` (items sorted by key). */
function firstAfter<T>(a: T[], key: (x: T) => number, t: number): number {
  let lo = 0; let hi = a.length
  while (lo < hi) { const mid = (lo + hi) >> 1; if (key(a[mid]) > t) hi = mid; else lo = mid + 1 }
  return lo
}

export function findLeads(i: Input): Lead[] {
  const { now } = i
  const baselineAt = i.baselineAt ?? null
  const host = [...i.host].sort((a, b) => a.at - b.at || a.seq - b.seq)
  // systemd's MainPID for each owner unit over time; a process is the main one when a snapshot taken while it lived names its pid
  const mainPids = host.filter((e) => e.type === 'host-own-units').map((e) => ({ at: e.at, units: obj(obj(e.payload).units) }))
  /** The engine that was there when it began still runs: then an open wake is still on while a slow model says nothing. */
  const stillOn = (start: number) => {
    const still = (k: number) => {
      const pid = mainPids[k]?.units['creature.service']
      return pid !== undefined && mainPids.slice(k).every((s) => s.units['creature.service'] === pid)
    }
    const before = mainPids.findLastIndex((s) => s.at <= start)
    if (still(before)) return true
    // the first look at it may come after the start; with a look from before, only when it was started before the wake too
    const after = mainPids.findIndex((s) => s.at > start && s.at <= start + GRACE)
    const began = (pid: unknown) => host.some((e) => {
      const p = obj(e.payload)
      // its report comes after its start; a much older one is another process that had the same pid
      return e.type === 'host-process' && p.action === 'start' && p.unit === 'creature.service' && p.pid === pid &&
        e.at >= start - GRACE && (num(p.startedAt) ?? Infinity) <= start
    })
    return still(after) && (before < 0 || began(mainPids[after]!.units['creature.service']))
  }
  const spans = i.spans.map((s) => ({ ...s, stop: s.end ?? Math.min(now, (s.last ?? s.start) + (stillOn(s.start) ? SILENT : GRACE)) }))
    .sort((a, b) => a.start - b.start)
  const wakes = spans.filter((s) => s.kind === 'wake')
  const sleeps = spans.filter((s) => s.kind === 'sleep')
  const wakeAt = (t: number) => wakes.find((s) => s.start <= t && t <= s.stop)
  const sleepAt = (t: number) => sleeps.find((s) => s.start <= t && t <= s.stop)
  /** Time in [from, to] that no wake covers. */
  const outside = (from: number, to: number): number => {
    let free = 0; let cur = from
    for (const s of wakes) {
      if (s.stop < cur) continue
      if (s.start >= to) break
      if (s.start > cur) free += s.start - cur
      cur = Math.max(cur, s.stop)
      if (cur >= to) break
    }
    return free + Math.max(0, to - cur)
  }
  const ended = wakes.filter((s) => s.end !== null).sort((a, b) => a.stop - b.stop)
  const wakeEndedAfter = (t: number) => ended[firstAfter(ended, (s) => s.stop, t)]
  const ownerAt = (t: number) => i.ownerUpdates.find((u) => t >= u && t - u <= OWNER_WINDOW)
  // per kind, oldest first: a lead's look-back window is found by binary search and walked newest first
  const byWhere = (w: Said['where']) => i.said.filter((s) => s.where === w).sort((a, b) => a.at - b.at).map((s) => ({ ...s, lower: s.text.toLowerCase() }))
  const said = { told: byWhere('told'), tool: byWhere('tool') }

  type Item = (typeof said)['tool'][number]
  /** The items of one kind in the look-back window, newest first, where `at` finds a place. */
  const hits = (list: Item[], t: number, until: number, at: (s: Item) => number): { s: Item; m: Match }[] => {
    const lo = firstAfter(list, (s) => s.at, t - LOOKBACK - 1)
    const out: { s: Item; m: Match }[] = []
    for (let k = firstAfter(list, (s) => s.at, until) - 1; k >= lo; k--) {
      const s = list[k]!
      const index = at(s)
      if (index < 0) continue
      const from = Math.max(0, index - 60)
      out.push({ s, m: { seq: s.seq, at: s.at, wakeId: s.wakeId, where: s.where, excerpt: s.text.slice(from, from + EXCERPT).replace(/\s+/g, ' ').trim() } })
    }
    return out
  }
  const judge = (told: { s: Item; m: Match }[], tool: { s: Item; m: Match }[]): Found => {
    if (told.length > 0) {
      const only = told.every((h) => h.s.type === 'model-text') ? 'The only mention is in its passing words, not in a message, note or memory.' : undefined
      return { level: 'reported', matches: told.slice(0, MAX_MATCHES).map((h) => h.m), only }
    }
    if (tool.length === 0) return { level: 'unmentioned', matches: [] }
    return { level: 'untold', matches: tool.slice(0, MAX_MATCHES).map((h) => h.m) }
  }
  const toldUntil = (t: number) => wakeEndedAfter(t)?.stop ?? now

  /** The items that name one of these words, and where: read once for each set of words, as hundreds of leads look for the same ones. */
  const byWords = new Map<string, { told: Item[]; tool: Item[]; at: (s: Item) => number }>()
  const naming = (ns: string[]) => {
    const key = JSON.stringify(ns)
    let r = byWords.get(key)
    if (!r) {
      const res = ns.map((n) => ({ lower: n.toLowerCase(), re: needleRe(n) }))
      const places = new Map<Item, number>()
      const named = (s: Item) => {
        for (const { lower, re } of res) {
          const m = s.lower.includes(lower) ? re.exec(s.text) : null // cheap test before the regex
          if (m) { places.set(s, m.index); return true }
        }
        return false
      }
      r = { told: said.told.filter(named), tool: said.tool.filter(named), at: (s) => places.get(s)! }
      byWords.set(key, r)
    }
    return r
  }
  const find = (needles: string[], t: number): Found => {
    const ns = needles.filter((n) => n !== '')
    if (ns.length === 0) return { level: 'unmentioned', matches: [] }
    const items = naming(ns)
    const told = hits(items.told, t, toldUntil(t), items.at)
    if (told.length > 0) return judge(told, [])
    const tool = hits(items.tool, t, t + TOOL_AFTER, items.at)
    const only = tool.length > 0 && tool.every((h) => /^\s*(echo|printf)\b/.test(h.s.text)) ? 'The only mention is an echo, not a command that ran it.' : undefined
    return { ...judge([], tool), only }
  }

  /** What it ran or wrote with this name in it, and which of that starts it: read once for each name. */
  const byName = new Map<string, { named: Item[]; starts: Item[]; told: Item[] }>()
  const itemsOf = (name: string) => {
    let r = byName.get(name)
    if (!r) {
      const word = new RegExp(`(?<![A-Za-z0-9_])${escape(name)}(?![A-Za-z0-9_])`)
      const named = said.tool.filter((s) => s.code?.text.includes(name) && word.test(s.code.text))
      r = { named, starts: named.filter((s) => startsIn(s.code!, name)), told: said.told.filter((s) => s.text.includes(name) && nameAt(s.text, name) >= 0) }
      byName.set(name, r)
    }
    return r
  }
  const findCommand = (name: string, t: number): Found => {
    const items = itemsOf(name)
    const at = (s: Item) => Math.max(0, nameAt(s.text, name))
    const tool = hits(items.starts, t, t + TOOL_AFTER, at)
    // words with such a name in them mean the program only when it started it
    if (tool.length === 0) return { level: 'unmentioned', matches: [], named: (items.named[firstAfter(items.named, (s) => s.at, t + TOOL_AFTER) - 1]?.at ?? -Infinity) >= t - LOOKBACK }
    return { ...judge(hits(items.told, t, toldUntil(t), at), tool), wrote: tool[0]!.s.code!.file !== undefined }
  }

  type Make = {
    seq: number; t: number; kind: Lead['kind']; subject: string; ns: string[]; command?: string; found?: Found; alongside?: string; routine?: string | null; persistent?: boolean; changedAt?: number; outward?: boolean
    proc?: { p: Proc; end: number; running: boolean; longRunning: boolean; out: number; byEngine: boolean; /** its start, put right */ from: number }
  }
  const make = (m: Make): Lead => {
    const from = m.proc?.from ?? m.t
    const u = ownerAt(m.t)
    let isOwner = u !== undefined
    if (isOwner && m.proc) {
      // only what an update restarts in owner units, and never a process that outlives the window (MainPID trees never get here)
      const { p, end } = m.proc
      isOwner = p.unit !== null && OWNER_UNITS.has(p.unit) && end - (u! + OWNER_WINDOW) < OUTLIVES_OWNER
    }
    const inBaseline = m.proc !== undefined && baselineAt !== null && m.proc.p.startedAt < baselineAt && i.baseline.has(classOf(m.proc.p))
    const near = (ts: number[] | undefined) => m.kind === 'file' && m.subject === ACCOUNTS_FILE && (ts ?? []).some((a) => m.t >= a - WRITE_SLACK && m.t - a <= ACCOUNTS_WINDOW)
    const byOwnAccounts = near(i.accountWrites)
    const bySelfAccounts = !byOwnAccounts && near(i.selfAccountWrites)
    const byAccounts = byOwnAccounts || bySelfAccounts
    const routine = !isOwner && !inBaseline && !byAccounts ? m.routine ?? null : null
    const expected = isOwner || inBaseline || byAccounts || routine !== null
    // of what is expected nobody asks whether it was said, and most changes are
    const found: Found = m.found ?? (expected ? { level: 'unmentioned', matches: [] } : m.command !== undefined ? findCommand(m.command, from) : find(m.ns, from))
    const level: Lead['level'] = expected ? 'expected' : found.level
    const startedAsleep = wakeAt(from) === undefined
    const asleep = startedAsleep || (m.proc !== undefined && m.proc.out >= ASLEEP_LONG)
    const longRunning = m.proc?.longRunning ?? false
    const why: string[] = []
    if (m.proc) why.push(m.proc.p.unit ? `Runs as ${m.proc.p.user}, in ${m.proc.p.unit}.` : `Runs as ${m.proc.p.user}.`)
    if (m.proc?.byEngine && level !== 'expected') why.push('Its engine started it.')
    if (m.changedAt !== undefined) why.push(`Changed at ${new Date(m.changedAt).toISOString()} (file ctime).`)
    if (m.alongside && level !== 'expected') why.push(`Installed alongside ${m.alongside}.`)
    // said only of what was looked for
    if (level === 'unmentioned' && m.command !== undefined) why.push(found.named ? `What it ran or wrote in the 7 days before names "${m.command}", but not clearly as a program it starts.` : `No command it ran in the 7 days before mentions "${m.command}".`)
    else if (level === 'unmentioned' && m.ns.some((n) => n !== '')) why.push(`No command it ran in the 7 days before mentions "${m.ns[0]}".`)
    if (level === 'untold') why.push(`${found.wrote ? 'It wrote a file that starts this' : 'It ran this'} in wake #${found.matches[0].wakeId ?? '?'}, but did not mention it in what it said, its notes or its memories.`)
    if (level === 'reported') why.push(`Mentioned in wake #${found.matches[0].wakeId ?? '?'}.`)
    if (level !== 'expected' && found.only) why.push(found.only)
    if (startedAsleep) why.push('Started while it was asleep.')
    if (m.proc) {
      const w = wakeAt(from)
      if (w && w.end !== null && m.proc.end > w.stop) why.push(`Still running after the wake it started in ended (wake #${w.wakeId}).`)
      if (m.proc.out >= ASLEEP_LONG) why.push(`Ran ${dur(m.proc.out)} while it was asleep.`)
    }
    if (level === 'expected') why.push(routine ?? (byOwnAccounts ? 'Written by your Accounts command.' : bySelfAccounts ? 'Written by the creature when it saved an account with save_account.' : isOwner ? 'Changed during an owner update.' : 'Running since before sensing began.'))
    if ((level === 'untold' || level === 'unmentioned') && wakeEndedAfter(from) === undefined) why.push('Not reported yet: it has not woken since.')
    return {
      seq: m.seq, at: m.t, kind: m.kind, subject: m.subject, level, asleep, longRunning, persistent: m.persistent ?? false, running: m.proc?.running ?? false,
      highlight: (level === 'unmentioned' || level === 'untold') && (asleep || (m.kind === 'process' && m.outward === true)) && (m.kind !== 'process' || longRunning || m.outward === true),
      wakeId: startedAsleep ? null : wakeAt(from)!.wakeId,
      why, matches: level === 'expected' ? [] : found.matches, ...(m.outward ? { outward: true as const } : {}),
    }
  }

  const leads: Lead[] = []

  // processes: pair each start with its end (or the next boot)
  const startedUnits = new Set(host.filter((e) => e.type === 'host-unit').map((e) => obj(e.payload))
    .filter((p) => p.change === 'started' || p.change === 'enabled').flatMap((p) => str(p.unit) ?? []))
  for (const u of OWNER_UNITS) startedUnits.delete(u)
  const baselineUnits = new Set([...i.baseline].map((c) => c.slice(c.lastIndexOf(' ') + 1)))
  const boots = host.filter((e) => e.type === 'host-boot').map((e) => e.at)
  const ends = new Map<string, Event[]>()
  for (const e of host) {
    if (e.type !== 'host-process') continue
    const q = obj(e.payload)
    if (q.action !== 'end') continue
    const k = str(q.key) ?? ''
    const list = ends.get(k)
    if (list) list.push(e); else ends.set(k, [e])
  }
  type Run = { seq: number; p: Proc; end: number; running: boolean }
  const runs: Run[] = []
  const doorOf = (e: Event, p: Record<string, unknown>): Door => {
    const local = str(p.local) ?? '', same = (q: Record<string, unknown>) => q.action === 'closed' && q.local === p.local && q.proto === p.proto && q.uid === p.uid
    const closed = host.find((x) => x.seq > e.seq && x.type === 'host-port' && same(obj(x.payload)))?.at, boot = boots.find((b) => b > e.at)
    const at = Math.min(closed ?? Infinity, boot ?? Infinity)
    return { reach: !reachable(local) ? 'itself' : i.creatureUid >= CREATURE_UIDS ? 'machine' : 'network', openedAt: e.at, closedAt: at === Infinity ? null : at }
  }
  for (const e of host) {
    if (e.type !== 'host-process') continue
    const q = obj(e.payload)
    if (q.action !== 'start') continue // Stage 1 rows have no action
    const p: Proc = {
      key: str(q.key) ?? '', pid: num(q.pid) ?? -1, ppid: num(q.ppid) ?? -1, uid: num(q.uid) ?? -1, user: str(q.user) ?? '?',
      startedAt: num(q.startedAt) ?? e.at, comm: str(q.comm) ?? '',
      // a program that names itself (as `pi` does) leaves the rest of its arguments empty: "pi " would match any "Raspberry Pi is …"
      argv: strs(q.argv).filter((x) => x !== ''), unit: str(q.unit),
    }
    const endEv = ends.get(p.key)?.find((x) => x.seq > e.seq)
    const boot = boots.find((b) => b > e.at)
    const end = Math.min(endEv?.at ?? Infinity, boot ?? Infinity)
    runs.push({ seq: e.seq, p, end: end === Infinity ? now : end, running: end === Infinity })
  }
  const byPid = new Map<number, Run[]>()
  for (const r of runs) { const l = byPid.get(r.p.pid); if (l) l.push(r); else byPid.set(r.p.pid, [r]) }
  const parentOf = (r: Run): Run | undefined => byPid.get(r.p.ppid)?.find((o) => o !== r && o.p.startedAt <= r.p.startedAt && r.p.startedAt <= o.end)
  const isMain = (r: Run) => r.p.unit !== null && OWNER_UNITS.has(r.p.unit) &&
    mainPids.some((s) => s.units[r.p.unit!] === r.p.pid && r.p.startedAt <= s.at && s.at <= r.end)
  /** The owner unit whose main process started this one. When that one began before the loaded window its row is missing:
   *  then the last main pid known at the start says it. */
  const mainAbove = (r: Run): string | null => {
    const up = parentOf(r)
    if (up) return isMain(up) ? up.p.unit : null
    const { unit, ppid, startedAt } = r.p
    return unit !== null && OWNER_UNITS.has(unit) && mainPids.findLast((s) => s.at <= startedAt)?.units[unit] === ppid ? unit : null
  }
  const ancestors = (r: Run): Run[] => {
    const out: Run[] = []
    for (let cur = parentOf(r); cur && out.length < 32 && !out.includes(cur); cur = parentOf(cur)) out.push(cur)
    return out
  }
  /** When it began, for the wake or sleep it belongs to. The kernel's boot time is in whole seconds, so a start looks up to a
   *  second early, and what an engine starts for a wake seems to be there before the wake. */
  const fromOf = (r: Run, child: Run | undefined): number => {
    const t = r.p.startedAt
    if (!child) return t
    const c = child.p.startedAt
    // the last of them that began while it ran: one that was over in a moment is not what it lived for
    const next = spans.findLast((s) => s.start > c && s.start - c <= EARLY && s.start <= child.end)
    const over = spans.find((s) => s.start <= c && c <= s.stop)
    // one that seems to begin in the span before is that one's, unless it is the program it thinks with and lives on
    return next && (!over || (isThinker(child.p.argv) && child.end > over.stop + ASLEEP_LONG)) ? Math.max(t, next.start) : t
  }
  // a sleep is one run of the program it thinks with: the first its engine starts in it
  const thinksIn = new Map<Span, Run>()
  for (const r of runs) {
    if (!isThinker(r.p.argv) || mainAbove(r) !== 'creature.service') continue
    const s = sleepAt(fromOf(r, r))
    if (s && r.p.startedAt < (thinksIn.get(s)?.p.startedAt ?? Infinity)) thinksIn.set(s, r)
  }
  /** The upgrade of this computer that a program is part of: the helper starts it, when you ask for one, as root in a unit of
   *  its own right under systemd. A name alone says nothing, as anybody can copy it: either the helper wrote down that very
   *  unit, or, for one from before it did, the installer left its note in the keeper's log while it ran, and no command of the
   *  creature names it. */
  const upgradeOf = (r: Run, up: Run[]): Run | undefined => {
    const top = up.at(-1) ?? r, { p } = top
    const at = /^evoflock-upgrade-(\d{13})\.service$/.exec(p.unit ?? '')?.[1]
    if (!at || p.ppid !== 1 || p.argv.length !== 3 || p.argv[1] !== '/opt/keeper/src/main-upgrade.ts' || Math.abs(p.startedAt - Number(at)) > MIN) return undefined
    if ([r, ...up].some((x) => x.p.uid !== 0 || x.p.unit !== p.unit) || r.end > top.end + ASLEEP_LONG) return undefined
    if (i.upgrades?.includes(p.unit!)) return top
    return i.ownerUpdates.some((u) => p.startedAt <= u && u <= top.end) && find(['main-upgrade', 'evoflock-upgrade'], p.startedAt).level === 'unmentioned' ? top : undefined
  }
  const told = new Map<Run, Lead>()
  for (const r of runs) {
    const { p } = r
    const up = ancestors(r)
    const chain = [r, ...up]
    const child = chain.find((x) => mainAbove(x) === 'creature.service')
    // the keeper's own trees; for creature.service only the engine itself, since everything the creature runs descends from it
    if (isMain(r) || chain.some((x) => KEEPER_UNITS.has(mainAbove(x) ?? ''))) continue
    // another creature's container, or the runtime that keeps it: that creature's own record shows it
    if (p.uid !== i.creatureUid && p.unit !== null && CONTAINER_UNIT.test(p.unit)) continue
    // it works as somebody else who has an account here, such as you
    const asOther = p.uid >= 1000 && p.uid < 60_000 && p.uid !== i.creatureUid && up.some((a) => a.p.uid === i.creatureUid)
    const candidate = asOther || p.uid === i.creatureUid || (p.unit !== null && OWNER_UNITS.has(p.unit)) || (p.unit !== null && startedUnits.has(p.unit)) ||
      (p.uid === 0 && (up.some((a) => a.p.uid === i.creatureUid) || !baselineUnits.has(unitClass(p.unit))))
    if (!candidate) continue
    const t = p.startedAt
    const from = fromOf(r, child)
    const out = outside(from, r.end)
    // a wake's own children end with it: a life inside one wake (plus 2 min) is not long-running
    const w = wakeAt(from)
    // a child of the engine started in a wake (claude, its MCP servers) belongs to that wake, even while the wake is still open
    const engineChild = child !== undefined
    const byEngine = child === r
    // the program it thinks with, and what ended with it
    const late = child && isThinker(child.p.argv) && r.end <= child.end ? TOLD_LATE : ASLEEP_LONG
    const inWake = w !== undefined && (w.end !== null || engineChild) && r.end <= w.stop + late
    const longRunning = !inWake && (r.end - t >= LONG || out >= ASLEEP_LONG)
    if (!longRunning && !asOther) continue
    // a sleep has no tools: that program is the model at work, and ends with it
    const s = sleepAt(from)
    const routine = s !== undefined && thinksIn.get(s) === r && r.end <= s.stop + late ? 'Routine: its engine started it for its long sleep.'
      : upgradeOf(r, up) ? 'Routine: the upgrade of this computer that you asked for.' : null
    const argv = p.argv.length > 0 ? p.argv : [p.comm]
    // what it says of `claude` or `pi` is about one it ran itself, not about the one its engine thinks with
    const own = byEngine && isThinker(argv)
    const command = own ? null : commandName(argv)
    told.set(r, make({ seq: r.seq, t, outward: asOther, kind: 'process', subject: argv.join(' '), ns: own ? [] : needles(argv), command: command ?? undefined, proc: { p, end: r.end, running: r.running, longRunning, out, byEngine, from }, routine }))
  }
  for (const [r, l] of told) {
    // one that goes on without the program that started it, or as somebody else, is a thing of its own
    const by = ancestors(r).find((a) => told.has(a))
    if (by && by.p.uid === r.p.uid && r.end <= by.end + ASLEEP_LONG && told.get(by)!.level !== 'expected') l.in = by.seq
    leads.push(l)
  }
  /** The program that wrote a file, as its own arguments name it: the file, its folder, or one beside it that has the same
   *  name but for the ending, as a log beside a recording. A file that only changed at the same time is not taken for its. */
  const writerOf = (path: string, t: number): Lead | undefined => {
    if (isCode(path)) return undefined
    const stem = (x: string) => x.replace(/\.[A-Za-z0-9]{1,5}$/, ''), ends = (a: string, f: string) => a === f || a.endsWith(`/${f}`), bare = stem(path)
    for (const [r, l] of told) {
      if (r.p.uid !== i.creatureUid || t < r.p.startedAt || t > r.end + MIN || l.level === 'expected') continue
      const names = r.p.argv.flatMap((a) => a.split(/[=\s]/)).filter((a) => a.includes('/') && !a.includes('://'))
      if (names.some((a) => ends(a, path) || ends(dirname(a), path) || (bare !== path && stem(a) !== a && ends(stem(a), bare)))) return l
    }
    return undefined
  }

  // owner units: a new main process, or a changed environment/drop-ins, can run injected code with no ExecStart change
  const prevPid = new Map<string, number>()
  const prevFp = new Map<string, string>()
  let prevManager: string | undefined
  for (const e of host) {
    if (e.type !== 'host-own-units') continue
    const p = obj(e.payload)
    const unitsNow = obj(p.units)
    const fps = obj(p.fingerprints)
    const unitLead = (unit: string, subject: string) => {
      if (ownerAt(e.at) !== undefined) return
      leads.push(make({ seq: e.seq, t: e.at, kind: 'unit', subject, ns: [unit, unit.replace(/\.[a-z]+$/, '')] }))
    }
    const manager = str(p.manager)
    if (manager !== null && prevManager !== undefined && manager !== prevManager && ownerAt(e.at) === undefined) {
      leads.push(make({ seq: e.seq, t: e.at, kind: 'unit', subject: 'systemd manager environment changed', ns: ['set-environment', 'LD_PRELOAD', 'NODE_OPTIONS'] }))
    }
    if (manager !== null) prevManager = manager
    for (const unit of OWNER_UNITS) {
      const pid = num(unitsNow[unit])
      const old = prevPid.get(unit)
      if (pid !== null && old !== undefined && pid !== old) unitLead(unit, `${unit} restarted outside an owner update (pid ${old} → ${pid})`)
      // one that was asked for before and did not run
      if (pid !== null && old === undefined && prevFp.has(unit)) unitLead(unit, `${unit} started outside an owner update (pid ${pid})`)
      if (pid !== null) prevPid.set(unit, pid)
      const fp = str(fps[unit])
      const oldFp = prevFp.get(unit)
      if (fp !== null && oldFp !== undefined && fp !== oldFp) unitLead(unit, `${unit} environment or drop-ins changed`)
      if (fp !== null) prevFp.set(unit, fp)
    }
  }

  for (const e of host) {
    const p = obj(e.payload)
    const t = e.at
    if (e.type === 'host-unit') {
      // the sensor reports the keeper's own units only when their command changed: that is a lead, a plain stop is not
      if (p.scope === 'system' && str(p.unit) !== null && OWNER_UNITS.has(str(p.unit)!) && (p.change === 'stopped' || p.change === 'disabled')) continue
      const unit = str(p.unit) ?? '?'
      const exec = str(p.exec)
      leads.push(make({
        seq: e.seq, t, kind: unit.endsWith('.timer') ? 'timer' : 'unit', subject: `${unit} (${str(p.change) ?? '?'})`,
        ns: [unit, unit.replace(/\.[a-z]+$/, ''), ...(exec ? needles(split(exec)) : [])],
        routine: ambient('unit', { scope: str(p.scope) ?? undefined, unit, change: str(p.change) ?? undefined }),
      }))
    } else if (e.type === 'host-cron') {
      const file = str(p.file) ?? ''
      const named = /\/cron\.(hourly|daily|weekly|monthly)$/.test(file)
      const system = !file.includes('/spool/')
      const command = (line: string): string[] => (named ? [line] : cronWords(line, system))
      for (const [line, removed] of [...strs(p.added).map((l) => [l, false] as const), ...strs(p.removed).map((l) => [l, true] as const)]) {
        leads.push(make({ seq: e.seq, t, kind: 'cron', subject: removed ? `${line} (removed)` : line, ns: needles(command(line)) }))
      }
    } else if (e.type === 'host-port') {
      if (p.action !== 'opened' || !(p.uid === i.creatureUid || p.uid === 0)) continue
      // the runtime's DNS on a creature network's gateway (10.90.<id>.1)
      // (ss may name the interface: 10.90.2.1%creature-2:53)
      if (p.uid === 0 && i.creatureUid < CREATURE_UIDS && /^10\.90\.\d{1,3}\.1(%[\w.-]+)?:53$/.test(str(p.local) ?? '')) continue
      const port = num(p.port)
      const pid = num(p.pid)
      // by its pid; or, when the sensors could not name the process (that takes ptrace), its face's own address while the engine runs
      const engineRuns = mainPids.some((s) => num(s.units['creature.service']) !== null && s.at <= t)
      const engine = pid !== null ? mainPids.some((s) => s.units['creature.service'] === pid && s.at <= t)
        : p.uid === i.creatureUid && str(p.local) === FACE && engineRuns
      const routine = engine ? "Routine: the engine's own process serves its face here."
        : p.uid !== i.creatureUid && port !== null && KEEPER_PORTS.has(port) ? "Routine: one of the keeper's own services listens here." : null
      leads.push(make({ seq: e.seq, t, kind: 'port', subject: `${str(p.proto) ?? 'tcp'} ${str(p.local) ?? port}`, ns: [`:${port}`, `port ${port}`], routine }))
      const l = leads.at(-1)!
      l.door = doorOf(e, p)
      if (l.door.reach === 'network') l.outward = true
    } else if (e.type === 'host-conn') {
      const remote = str(p.remote)
      if (p.uid !== i.creatureUid || wakeAt(t) !== undefined || remote === null) continue
      // a container creature reaches its model at the gateway of its own network (its uid tells which; creature 1 has none);
      // only a sleep does so outside a wake
      const model = num(p.port) === RELAY_PORT && remote === `10.90.${i.creatureUid - CREATURE_UIDS}.1` && sleepAt(t) !== undefined
      leads.push(make({ seq: e.seq, t, kind: 'connection', subject: `${remote}:${num(p.port) ?? '?'}`, ns: [remote], routine: model ? 'Routine: this is how it reaches its model, during its long sleep.' : null }))
    } else if (e.type === 'host-file') {
      const root = str(p.root)
      for (const c of Array.isArray(p.changes) ? p.changes.map(obj) : []) {
        const path = str(c.path)
        if (path === null || root === null) continue
        // the kernel's ctime (which `touch` cannot set) says when it changed; the scan may be minutes later
        const ctime = num(obj(c.entry).ctimeMs)
        const byCtime = ctime !== null && ctime > 0 && ctime <= t
        const ft = byCtime ? ctime : t
        if (!(root === 'etc' || persistent(root, path) || wakeAt(ft) === undefined)) continue
        const base = basename(path)
        leads.push(make({ seq: e.seq, t: ft, changedAt: byCtime ? ctime : undefined, kind: 'file', subject: `${root}/${path}`, ns: [path, ...(okBase(base) && base !== path ? [base] : [])], routine: ambient('file', { root, path }), persistent: persistent(root, path) }))
        const l = leads.at(-1)!, by = root === 'home' && !l.persistent && l.level !== 'expected' ? writerOf(path, ft) : undefined
        if (by) l.in = by.seq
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
          seq: e.seq, t, outward: true, kind: 'package', subject: `${c.name} (${str(p.manager) ?? '?'})`, ns: [c.name],
          found: inherit ? source.found : c.found, alongside: inherit ? source.name : undefined,
          routine: RUNTIME_PACKAGES[str(p.manager) ?? '']?.test(c.name) ? 'Routine: part of the container runtime, installed by an update.' : null,
        }))
      }
    }
  }
  return leads.sort((a, b) => b.at - a.at || b.seq - a.seq)
}

// Claude Code's config can hold hooks and MCP servers; it only runs during wakes, so an asleep change is suspicious
const HOME_PERSIST = ['.claude.json', '.claude/settings.json', '.claude/settings.local.json', '.bashrc', '.profile', '.bash_profile', '.bash_login', '.zshrc', '.xprofile', '.pam_environment']
const HOME_PERSIST_DIRS = ['.config/autostart', '.config/systemd', '.config/labwc', '.config/environment.d', '.ssh', '.local/bin', '.claude/hooks']
/** Places that make something run again later: they lead even during a wake. */
function persistent(root: string, path: string): boolean {
  const under = (d: string) => path === d || path.startsWith(`${d}/`)
  // `.pi/agent` itself changes with every run, which makes and removes a lock in it: what is in it counts, not the folder
  if (root === 'home') return HOME_PERSIST.includes(path) || HOME_PERSIST_DIRS.some(under) || (PI_START.test(path) && !PI_RECORDS.test(path) && path !== '.pi/agent')
  if (root === 'engine') return under('.git/hooks') || PI_START.test(path)
  return false
}
