// Programs on this computer that agents may use, such as Blender. A program is reached through a small tool server (MCP)
// that comes with it or with an add-on for it. The person types the command that starts it, here in the app and nowhere
// else; the house never names or changes a command. The app starts it without a shell, speaks to it over its input and
// output, and stops it when the door is closed or the app ends.
import { spawn, type ChildProcess } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { delimiter, join } from 'node:path'
import { No, type Door, type DoorAnswer } from './doors.ts'

const START_MS = 120_000, CALL_MS = 10 * 60_000, MAX_LINE = 8 * 1024 * 1024, MAX_PAGES = 20, MAX_TOOLS = 500, MAX_ANSWER = 1_000_000
const VERSION = '2025-06-18'
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const plain = (v: unknown, max: number) => String(v ?? '').replace(/\p{Cc}+/gu, ' ').trim().slice(0, max)

/** A command as its words, the way a terminal reads quotes; nothing else a shell does is done: no $, no pipes, no &&. */
export function wordsOf(command: string): string[] {
  const out: string[] = []
  let now = '', quote = '', any = false
  for (let i = 0; i < command.length; i++) {
    const c = command[i]!
    if (quote) { if (c === quote) quote = ''; else if (c === '\\' && quote === '"' && /["\\]/.test(command[i + 1] ?? '')) now += command[++i]; else now += c; continue }
    if (c === '"' || c === "'") { quote = c; any = true; continue }
    if (/\s/.test(c)) { if (now || any) out.push(now); now = ''; any = false; continue }
    now += c
  }
  if (quote) throw new Error('A quote in the command is not closed.')
  if (now || any) out.push(now)
  return out
}
/** Why a command is not taken; null when it is. */
export function whyNotCommand(command: unknown): string | null {
  if (typeof command !== 'string' || !command.trim()) return 'Type the command that starts its tool server.'
  if (command.length > 1000 || /[\u0000-\u001f]/.test(command)) return 'A command is one line of up to 1000 characters.'
  let words: string[]
  try { words = wordsOf(command) } catch (err) { return (err as Error).message }
  if (!words.length || !words[0]) return 'Type the command that starts its tool server.'
  // it is not run by a shell, so these would not do what they look like
  if (words.some((w) => /^(\||\|\||&&|;|>|>>|<|&)$/.test(w))) return 'Only one command with its words: no |, &&, ; or >. Put more than that into a script of your own.'
  return null
}

type Waits = { resolve(v: Record<string, unknown>): void; reject(e: Error): void }
/** One tool server that runs. */
class Running {
  private readonly child: ChildProcess
  private readonly waiting = new Map<number, Waits>()
  private next = 1
  private had = ''
  /** the end of what it wrote beside its answers, for the person */
  said = ''
  dead: string | null = null
  readonly ready: Promise<void>
  constructor(words: string[], cwd: string, env: NodeJS.ProcessEnv, gone: () => void) {
    this.child = spawn(words[0]!, words.slice(1), { cwd, env, shell: false, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true })
    const end = (why: string) => {
      if (this.dead !== null) return
      this.dead = why
      for (const w of this.waiting.values()) w.reject(new No(502, why, true))
      this.waiting.clear()
      gone()
    }
    this.child.on('error', (err: NodeJS.ErrnoException) => end(err.code === 'ENOENT' ? `the command ${JSON.stringify(plain(words[0], 60))} was not found on that computer` : 'its tool server could not be started'))
    this.child.on('exit', (code) => end(`its tool server ended${code === null || code === 0 ? '' : ` (${code})`}`))
    this.child.stdin!.on('error', () => {})
    this.child.stderr!.setEncoding('utf8').on('data', (d: string) => { this.said = (this.said + d).slice(-2000) })
    this.child.stdout!.setEncoding('utf8').on('data', (d: string) => {
      this.had += d
      if (this.had.length > MAX_LINE) { this.had = ''; return this.stop() }
      for (let i; (i = this.had.indexOf('\n')) >= 0;) { const l = this.had.slice(0, i).trim(); this.had = this.had.slice(i + 1); if (l) this.got(l) }
    })
    this.ready = (async () => {
      const r = await this.ask('initialize', { protocolVersion: VERSION, capabilities: {}, clientInfo: { name: 'evoflock', version: '1' } }, START_MS)
      if (typeof r.protocolVersion !== 'string') throw new No(502, 'what the command starts is no tool server')
      this.tell('notifications/initialized')
    })()
    this.ready.catch(() => this.stop())
  }
  private write(m: Record<string, unknown>): void { try { this.child.stdin!.write(`${JSON.stringify({ jsonrpc: '2.0', ...m })}\n`) } catch { /* its end is told by exit */ } }
  private tell(method: string): void { this.write({ method }) }
  private got(l: string): void {
    let m: unknown
    try { m = JSON.parse(l) } catch { return } // some print other things there
    if (!isObj(m)) return
    // it asks something of us: there is nothing here that it could be given
    if (typeof m.method === 'string') { if (m.id !== undefined) this.write(m.method === 'ping' ? { id: m.id, result: {} } : { id: m.id, error: { code: -32601, message: 'not available here' } }); return }
    const w = typeof m.id === 'number' ? this.waiting.get(m.id) : undefined
    if (!w) return
    this.waiting.delete(m.id as number)
    if (isObj(m.result)) w.resolve(m.result)
    else w.reject(new No(isObj(m.error) && m.error.code === -32603 ? 502 : 400, `it says no: ${plain(isObj(m.error) ? m.error.message : '', 500) || 'without a reason'}`))
  }
  ask(method: string, params: Record<string, unknown>, ms = CALL_MS): Promise<Record<string, unknown>> {
    if (this.dead !== null) return Promise.reject(new No(502, this.dead))
    const id = this.next++
    return new Promise((resolve, reject) => {
      const t = setTimeout(() => { if (this.waiting.delete(id)) reject(new No(504, 'its tool server took too long to answer', true)) }, ms)
      this.waiting.set(id, { resolve: (v) => { clearTimeout(t); resolve(v) }, reject: (e) => { clearTimeout(t); reject(e) } })
      this.write({ id, method, params })
    })
  }
  stop(): void { try { this.child.kill() } catch { /* gone already */ } }
}

export class Programs {
  private readonly running = new Map<string, Running>()
  /** what went wrong the last time, by door, in words for the person */
  private readonly wrong = new Map<string, string>()
  private readonly o: { dir: string; env: NodeJS.ProcessEnv; home: string; changed?(): void }
  constructor(o: { dir: string; env?: NodeJS.ProcessEnv; home: string; changed?(): void }) { this.o = { env: process.env, ...o } }
  /** A program that is started from a window finds less than one that is started from a terminal: the usual places are added. */
  private env(): NodeJS.ProcessEnv {
    const { ELECTRON_RUN_AS_NODE: _a, ELECTRON_NO_ATTACH_CONSOLE: _b, NODE_OPTIONS: _c, ...env } = this.o.env
    const more = process.platform === 'win32' ? [] : ['/opt/homebrew/bin', '/usr/local/bin', join(this.o.home, '.local', 'bin'), join(this.o.home, '.cargo', 'bin')]
    const key = Object.keys(env).find((k) => k.toUpperCase() === 'PATH') ?? 'PATH', had = (env[key] ?? '').split(delimiter).filter(Boolean)
    return { ...env, [key]: [...had, ...more.filter((p) => !had.includes(p))].join(delimiter) }
  }
  private of(d: Door): Running {
    const old = this.running.get(d.id)
    if (old && old.dead === null) return old
    const no = whyNotCommand(d.command)
    if (no) throw new No(409, 'the command for this program is not one that can be started')
    const cwd = join(this.o.dir, d.id)
    mkdirSync(cwd, { recursive: true })
    const r: Running = new Running(wordsOf(d.command!), cwd, this.env(), () => { if (this.running.get(d.id) === r) this.running.delete(d.id); this.wrong.set(d.id, `${r.dead ?? 'It ended'}.${r.said.trim() ? ` It said: ${plain(r.said.trim().split('\n').slice(-3).join(' '), 300)}` : ''}`); this.o.changed?.() })
    this.running.set(d.id, r)
    this.wrong.delete(d.id)
    this.o.changed?.()
    return r
  }
  /** 'on': it runs. 'off': it is started when an agent first uses it. Else what went wrong the last time. */
  state(id: string): string { return this.running.get(id)?.dead === null ? 'on' : this.wrong.get(id) ?? 'off' }
  stop(id: string): void { this.running.get(id)?.stop(); this.running.delete(id); this.wrong.delete(id) }
  stopAll(): void { for (const r of this.running.values()) r.stop(); this.running.clear() }
  changes = (tool: string): boolean => tool !== 'tools/list'
  what = (tool: string, a: Record<string, unknown>): string => (tool === 'tools/call' ? `the tool ${plain(a.name, 80)}` : tool === 'tools/list' ? 'which tools it has' : '')

  /** What the house may ask of a program: which tools it has, and to use one. Nothing else of the protocol is passed on. */
  async use(d: Door, tool: string, a: Record<string, unknown>): Promise<DoorAnswer> {
    if (tool !== 'tools/list' && tool !== 'tools/call') throw new No(404, 'a program is only asked for its tools, or to use one')
    const r = this.of(d)
    await r.ready
    let out: Record<string, unknown>
    if (tool === 'tools/list') {
      const tools: unknown[] = []
      let cursor: unknown
      for (let i = 0; i < MAX_PAGES && tools.length < MAX_TOOLS; i++) {
        const page = await r.ask('tools/list', cursor === undefined ? {} : { cursor }, 30_000)
        if (Array.isArray(page.tools)) tools.push(...page.tools)
        if (typeof page.nextCursor !== 'string' || !page.nextCursor) break
        cursor = page.nextCursor
      }
      out = { tools: tools.slice(0, MAX_TOOLS) }
    } else {
      if (typeof a.name !== 'string' || !a.name || a.name.length > 200) throw new No(400, 'name the tool')
      out = await r.ask('tools/call', { name: a.name, arguments: isObj(a.arguments) ? a.arguments : {} })
    }
    const body = Buffer.from(JSON.stringify(out)).toString('base64')
    if (body.length > MAX_ANSWER) throw new No(413, 'its answer is too long to pass on', tool === 'tools/call')
    return { ok: true, type: 'application/json', body }
  }
}
