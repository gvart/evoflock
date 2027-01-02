/** The closed box for a program that an extension from a repository brings (docs/extensions.md, "A program"). The program is
 *  a tool server spoken to through its input and output. It runs in a container of its own, made for it and gone with it:
 *  never where an agent lives, with no network at all, no file of the home, no sign-in of anything, as nobody, on a file
 *  system it cannot write but for a small /tmp. Its files are those whose sha256 the person saw named on the sheet, mounted
 *  to read. What it says is data: it is cut to a size, waited for only so long, and never run or believed as an order. */
import { spawn as start, type ChildProcess } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import { lstatSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { BARE } from './container.ts'
import type { Program } from './extension.ts'

export const LIMITS = { /** one message of the program */ line: 1024 * 1024, /** all it may have said without a line's end */ held: 2 * 1024 * 1024, /** what it may say for one question, and at most what it may have saved up: a program is answered to, it does not talk by itself */ said: 2 * 1024 * 1024, saved: 6 * 1024 * 1024, startMs: 20_000, callMs: 30_000, idleMs: 5 * 60_000, boxes: 5, fileBytes: 512 * 1024, allBytes: 4 * 1024 * 1024 }
const AT = '/extension'
const ME = { name: 'evoflock', version: '1' }, VERSION = '2025-06-18'

/** Whether every file of the program lies in this folder as its sha256 says, as a plain file, and nothing of it is missing. */
export function intact(dir: string, files: Program['files']): boolean {
  let all = 0
  for (const [path, sum] of Object.entries(files)) {
    try {
      const at = join(dir, path), s = lstatSync(at)
      if (!s.isFile() || s.size > LIMITS.fileBytes || (all += s.size) > LIMITS.allBytes) return false
      if (createHash('sha256').update(readFileSync(at)).digest('hex') !== sum) return false
    } catch { return false }
  }
  return Object.keys(files).length > 0
}

/** How the runtime is told to run the program: the words after "podman" or "docker". No network, no capability, nobody's
 *  account, a root it cannot write, its files to read, one processor, half a GB, few processes. The one place it may write
 *  is a small /tmp in which no file can be started (its own node or python3 can still read a script from there): podman would add /var/tmp, /run and a larger /dev/shm of its own to a read-only
 *  container, and a file in its /var/tmp could be run, so it is told not to. */
export function boxArgs(o: { runtime?: string; image: string; dir: string; run: string[]; name: string; memoryLimit: boolean }): string[] {
  if (!['node', 'python3'].includes(o.run[0]!)) throw new Error('a program runs with node or python3')
  return ['run', '--rm', '-i', '--init', '--name', o.name, '--hostname', 'box', '--user', '65534:65534', '--cpus', '1', ...(o.memoryLimit ? ['--memory', '512m'] : []),
    ...BARE.map((a) => (a === '512' ? '64' : a)), '--network', 'none', '--read-only', ...(o.runtime === 'docker' ? [] : ['--read-only-tmpfs=false']), '--shm-size', '1m', '--tmpfs', '/tmp:rw,noexec,nosuid,nodev,size=64m',
    '-v', `${o.dir}:${AT}:ro`, '-w', AT, '-e', 'HOME=/tmp', '-e', 'NODE_DISABLE_COMPILE_CACHE=1', '-e', 'PYTHONDONTWRITEBYTECODE=1', o.image, ...o.run]
}

export type Runs = { /** the runtime: podman or docker */ runtime: string; image: string; memoryLimit: boolean; env?: Record<string, string>
  /** for tests: what stands in for the runtime's process */ spawn?: (args: string[]) => ChildProcess }
type Waiting = { yes(v: unknown): void; no(e: Error): void; timer: NodeJS.Timeout }

/** One running program, spoken to in the way of tool servers: one JSON message a line. */
class Box {
  private p: ChildProcess
  private held = ''
  /** how much it may still say: each question adds to it, everything it says takes from it */
  private may = LIMITS.said
  private n = 0
  private waiting = new Map<number, Waiting>()
  private ready: Promise<void>
  private idle: NodeJS.Timeout | undefined
  over = false
  private name: string; private runs: Runs; private gone: () => void
  constructor(name: string, runs: Runs, args: string[], gone: () => void) {
    this.name = name; this.runs = runs; this.gone = gone
    this.p = runs.spawn ? runs.spawn(args) : start(runs.runtime, args, { env: runs.env ?? {}, stdio: ['pipe', 'pipe', 'ignore'] })
    this.p.stdout!.setEncoding('utf8').on('data', (s: string) => this.heard(s))
    this.p.stdin!.on('error', () => {})
    this.p.on('error', () => this.end('the program could not be started'))
    this.p.on('close', () => this.end('the program ended'))
    this.ready = this.ask('initialize', { protocolVersion: VERSION, capabilities: {}, clientInfo: ME }, LIMITS.startMs).then(() => { this.say({ jsonrpc: '2.0', method: 'notifications/initialized' }) })
    this.ready.catch(() => this.end('the program did not begin as a tool server'))
    this.rest()
  }
  private rest(): void { clearTimeout(this.idle); this.idle = setTimeout(() => this.end('it was not needed for a while'), LIMITS.idleMs); this.idle.unref?.() }
  private say(m: unknown): void { if (!this.over) this.p.stdin!.write(`${JSON.stringify(m)}\n`) }
  private heard(s: string): void {
    if (this.over) return
    this.held += s
    // one that talks without end is ended: each line would have to be read, for as long as it runs
    if (this.held.length > LIMITS.held || (this.may -= s.length) < 0) return this.end('the program said more than is listened to')
    for (let i = this.held.indexOf('\n'); i >= 0; i = this.held.indexOf('\n')) {
      const line = this.held.slice(0, i); this.held = this.held.slice(i + 1)
      if (!line.trim() || line.length > LIMITS.line) continue
      let m: unknown
      try { m = JSON.parse(line) } catch { continue }
      if (typeof m !== 'object' || m === null) continue
      const { id, result, error } = m as { id?: unknown; result?: unknown; error?: { message?: unknown } }
      const w = typeof id === 'number' ? this.waiting.get(id) : undefined
      // what the program asks of the home by itself (sampling, roots, anything) gets no answer: it is only answered to
      if (!w) continue
      this.waiting.delete(id as number); clearTimeout(w.timer)
      if (error) w.no(new Error(`the program refused: ${String(error.message ?? 'no reason given').slice(0, 300)}`)); else w.yes(result)
    }
  }
  private ask(method: string, params: unknown, ms: number): Promise<unknown> {
    return new Promise((yes, no) => {
      if (this.over) return no(new Error('the program is not running'))
      const id = ++this.n, timer = setTimeout(() => { this.waiting.delete(id); no(new Error('the program did not answer in time')); this.end('it did not answer in time') }, ms)
      this.waiting.set(id, { yes, no, timer }); this.may = Math.min(this.may + LIMITS.said, LIMITS.saved)
      this.say({ jsonrpc: '2.0', id, method, params })
    })
  }
  async call(method: 'tools/list' | 'tools/call', params: unknown): Promise<unknown> { await this.ready; this.rest(); return this.ask(method, params, LIMITS.callMs) }
  /** Ends it, and makes sure its container is gone also when the program does not listen. */
  end(why: string): void {
    if (this.over) return
    this.over = true; clearTimeout(this.idle)
    for (const w of this.waiting.values()) { clearTimeout(w.timer); w.no(new Error(why)) }
    this.waiting.clear()
    try { this.p.stdin!.end() } catch { /* already closed */ }
    this.p.kill('SIGTERM')
    if (!this.runs.spawn) start(this.runs.runtime, ['rm', '-f', this.name], { env: this.runs.env ?? {}, stdio: 'ignore' }).on('error', () => {})
    this.gone()
  }
}

/** The boxes of one home: at most a few at once, each started when it is first asked and ended when nobody asked for a while. */
export class Boxes {
  private running = new Map<string, Box>()
  private runs: Runs
  constructor(runs: Runs) { this.runs = runs }
  private of(id: string, dir: string, program: Program): Box {
    const had = this.running.get(id)
    if (had && !had.over) return had
    // the files are looked at each time it starts: what was changed on the disk since the yes is not run
    if (!intact(dir, program.files)) throw new Error('the program’s files are not the ones that were looked at')
    if (this.running.size >= LIMITS.boxes) { const [oldest] = this.running.values(); oldest?.end('another program needed its place') }
    const name = `extension-box-${randomBytes(6).toString('hex')}`
    const b = new Box(name, this.runs, boxArgs({ runtime: this.runs.runtime, image: this.runs.image, dir, run: program.run, name, memoryLimit: this.runs.memoryLimit }), () => { if (this.running.get(id) === b) this.running.delete(id) })
    this.running.set(id, b)
    return b
  }
  /** The names of its tools, and which only read as it says itself. */
  async tools(id: string, dir: string, program: Program): Promise<{ name: string; reads: boolean }[]> {
    const r = await this.of(id, dir, program).call('tools/list', {}) as { tools?: unknown }
    return (Array.isArray(r?.tools) ? r.tools : []).flatMap((t: { name?: unknown; annotations?: { readOnlyHint?: unknown } }) => (typeof t?.name === 'string' && /^[\w.:-]{1,100}$/.test(t.name) ? [{ name: t.name, reads: t.annotations?.readOnlyHint === true }] : [])).slice(0, 200)
  }
  /** One use of a tool: what the program answered, as a tool server's result. */
  use(id: string, dir: string, program: Program, tool: string, input: unknown): Promise<unknown> {
    return this.of(id, dir, program).call('tools/call', { name: tool, arguments: input ?? {} })
  }
  /** Ends one, as when its extension is removed, or all. */
  end(id?: string): void { for (const [k, b] of [...this.running]) if (id === undefined || k === id) b.end('it was ended') }
  get count(): number { return this.running.size }
}
