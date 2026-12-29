import { randomBytes } from 'node:crypto'
import { spawn } from 'node:child_process'
import { readFileSync, renameSync, writeFileSync } from 'node:fs'
import { envVar, type ClaudeKind } from './claude-auth.ts'
import { BARE, OPEN_NET } from './container.ts'
import type { Work } from './lab.ts'
import { Refused } from './minds.ts'
import type { ModelEntry } from './models.ts'

/** Claude for the lab with the plan the agents think with, so without a key. Each question goes through the unmodified Claude Code, signed in
 *  as it is for the agents, in a container of its own that has nobody's home and is gone afterwards: nothing of a run stays anywhere.
 *  A plan has no price but limits, which everybody who uses it shares. So the lab stops at a part of them, long before the agents
 *  have to, and says so before it begins. */

/** Where the lab stops, as a part of the plan's five hours and of its week, whoever used them. The agents go on to 70% and 85% (config.ts of the engine). */
export const LAB_STOPS = { five: 0.5, week: 0.6 }
/** So many questions in five hours when Claude does not say how much is used. */
export const BLIND = 100
/** What a wake of a copy is counted as. */
export const WAKE = 10
const FIVE_HOURS = 5 * 3_600_000, WEEK = 7 * 86_400_000, HOUR = 3_600_000
/** How long a reading holds before a copy is woken by it. */
const FRESH_MS = 10 * 60_000
/** A container each, and Claude Code takes some 300 MB. */
const AT_ONCE = 2

const entry = (family: string, name: string): ModelEntry => ({ id: `claude-${family}`, name, provider: 'claude', modelId: family, deepId: null, baseUrl: null, keyEnd: null, contextWindow: null, test: null })
export const PLAN_MODELS: readonly ModelEntry[] = [entry('sonnet', 'Claude Sonnet'), entry('haiku', 'Claude Haiku'), entry('opus', 'Claude Opus')]
export const onPlan = (m: Pick<ModelEntry, 'provider'>): boolean => m.provider === 'claude'

/** The lab may not use the plan now; it can go on later. */
export class PlanFull extends Refused { constructor(why: string) { super(409, why) } }

type Window = { /** 0 to 1 */ used: number; resets: number }
type Seen = { at: number; five: Window; week: Window }
/** `asked`: the lab's questions since `from`, for when there is no reading. `shut`: Claude itself said no until then. `copies`: those who live for the lab, and with which Claude. */
type Kept = { seen: Seen | null; asked: { from: number; n: number }; shut: number | null; copies: Record<string, string> }
/** What a page is told before a start. `questions`: about how many. */
export type PlanUse = { questions: number; /** parts of the plan that are used by everybody together, 0 to 1, and when that was seen; null: not known yet */ used: { five: number; week: number; at: number } | null
  /** where the lab stops */ stops: typeof LAB_STOPS; /** it cannot begin before then */ until?: number; /** the same, in the words of the clock of this house */ from?: string }

export type Login = { kind: ClaudeKind; secret: string }
/** Runs Claude Code once, away from everybody: what it printed, whether or not it went well. */
export type RunClaude = (q: { model: string; system: string; prompt: string; login: Login; signal: AbortSignal }) => Promise<string>
export type ClaudeLab = ReturnType<typeof makeClaudeLab>

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const windowOf = (v: unknown): Window | null => (isObj(v) && typeof v.utilization === 'number' && Number.isFinite(v.utilization) && typeof v.resetsAt === 'number' && Number.isFinite(v.resetsAt)
  ? { used: Math.min(1, Math.max(0, v.utilization)), resets: v.resetsAt * 1000 } : null)

/** What Claude Code printed as stream-json: its last word, and how much of the plan is used. */
export function readSaid(out: string, now: number): { text: string | null; seen: Seen | null; error: { status: number | null; text: string } | null; /** the model that answered, by its full name */ model: string | null } {
  let text: string | null = null, seen: Seen | null = null, error: { status: number | null; text: string } | null = null, model: string | null = null
  for (const l of out.split('\n')) {
    let v: unknown
    try { v = JSON.parse(l) } catch { continue }
    if (!isObj(v)) continue
    if (v.type === 'rate_limit_event' && isObj(v.rate_limit_info) && isObj(v.rate_limit_info.unifiedWindows)) {
      const w = v.rate_limit_info.unifiedWindows, five = windowOf(w.five_hour), week = windowOf(w.seven_day)
      if (five && week) seen = { at: now, five, week }
    }
    // the answer itself names the version; the first line names what was asked for, which is second best
    const named: unknown = v.type === 'assistant' && isObj(v.message) ? v.message.model : v.type === 'system' && model === null ? v.model : null
    if (typeof named === 'string' && /^[\w.:\/@+-]{1,80}$/.test(named) && named !== '<synthetic>') model = named
    if (v.type === 'result') {
      const said = typeof v.result === 'string' ? v.result : ''
      if (v.is_error === true || v.subtype !== 'success') error = { status: typeof v.api_error_status === 'number' ? v.api_error_status : null, text: said || String(v.subtype) }
      else text = said
    }
  }
  return { text, seen, error, model }
}

export function makeClaudeLab(o: { /** where the count is kept */ file: string; clock(): number; /** the sign-in of the house */ login(): Login | null; run: RunClaude; /** how a time is said */ zone(): string }) {
  const none: Kept = { seen: null, asked: { from: 0, n: 0 }, shut: null, copies: {} }
  const read = (): Kept => { try { const v: unknown = JSON.parse(readFileSync(o.file, 'utf8')); return isObj(v) ? { ...none, ...v } : none } catch { return none } }
  const change = (fn: (k: Kept) => Partial<Kept>): void => {
    const k = read(), tmp = `${o.file}.tmp`
    writeFileSync(tmp, JSON.stringify({ ...k, ...fn(k) }), { mode: 0o600 })
    renameSync(tmp, o.file)
  }
  const now = (w: Window): number => (w.resets <= o.clock() ? 0 : w.used)
  const counted = (k: Kept) => (o.clock() - k.asked.from >= FIVE_HOURS ? { from: o.clock(), n: 0 } : k.asked)
  const count = (n: number) => change((k) => { const a = counted(k); return { asked: { from: a.from, n: a.n + n } } })
  /** Older than its windows, a reading says nothing any more. */
  const seenNow = (k: Kept): Seen | null => (k.seen && o.clock() - k.seen.at < WEEK && k.seen.week.resets > o.clock() ? k.seen : null)

  /** Why there is no plan here to ask with; null when there is. */
  function lacks(): string | null {
    const l = o.login()
    if (!l) return 'Nobody is signed in to Claude here. Sign in under Models, or take another model.'
    // a key costs money for each question, and here nobody would count it
    return l.kind === 'subscription' ? null : 'Claude is connected with a key here, not with a plan. Add the key under Models as a model of its own, with a limit in money, and take that one.'
  }
  /** Until when the lab may not use the plan; null: it may now. */
  function shutUntil(): number | null {
    const k = read(), s = seenNow(k), t = o.clock(), ends: number[] = []
    if (k.shut !== null && k.shut > t) ends.push(k.shut)
    if (s) for (const w of ['five', 'week'] as const) { if (now(s[w]) >= LAB_STOPS[w]) ends.push(s[w].resets) }
    // the week's reading holds for days, that of the five hours only until they are over: then nobody knows until the next question
    if (!s && counted(k).n >= BLIND) ends.push(counted(k).from + FIVE_HOURS)
    return ends.length ? Math.max(...ends) : null
  }
  const when = (at: number): string => new Intl.DateTimeFormat('en-GB', { timeZone: o.zone(), ...(at - o.clock() > 20 * HOUR ? { weekday: 'long' as const } : {}), hour: '2-digit', minute: '2-digit' }).format(at)
  const full = (until: number) => `The lab has used its part of your Claude plan, and leaves the rest to your agents. It can go on from ${when(until)}.`
  function mayAsk(): void {
    const no = lacks()
    if (no) throw new Refused(409, no)
    const until = shutUntil()
    if (until !== null) throw new PlanFull(full(until))
  }

  let running = 0
  const waiting: (() => void)[] = []
  async function inLine<T>(signal: AbortSignal, fn: () => Promise<T>): Promise<T> {
    if (running < AT_ONCE) running++
    else await new Promise<void>((go, no) => {
      const on = () => { signal.removeEventListener('abort', off); go() }, off = () => { waiting.splice(waiting.indexOf(on), 1); no(signal.reason as Error) }
      signal.throwIfAborted()
      waiting.push(on); signal.addEventListener('abort', off, { once: true })
    })
    // whoever waited was given the place of the one who left
    try { signal.throwIfAborted(); return await fn() } finally { const next = waiting.shift(); if (next) next(); else running-- }
  }
  /** the full name that each of them answered with last; gone with a restart, which costs nothing */
  const exact = new Map<string, string>()
  const ask = (m: ModelEntry, q: { system: string; prompt: string }, signal: AbortSignal): Promise<string> => inLine(signal, async () => {
    // what was asked before this one may have used up the lab's part
    mayAsk()
    count(1)
    const out = await o.run({ model: m.modelId, system: q.system, prompt: q.prompt, login: o.login()!, signal })
    signal.throwIfAborted()
    const { text, seen, error, model } = readSaid(out, o.clock())
    if (seen) change(() => ({ seen, shut: null }))
    if (text !== null) { if (model) exact.set(m.modelId, model); return text }
    const said = error?.text ?? ''
    if (error?.status === 429 || /usage limit|hit your .*limit|limit reached/i.test(said)) {
      const over = seen ? (['five', 'week'] as const).filter((w) => seen[w].used >= 1).map((w) => seen[w].resets) : [], until = over.length ? Math.max(...over) : o.clock() + HOUR
      change(() => ({ shut: until }))
      throw new PlanFull(`Your Claude plan is used up for now. The lab can go on from ${when(until)}.`)
    }
    if (error?.status === 401 || error?.status === 403 || /^Not logged in\b/.test(said)) throw new Refused(409, 'Claude did not take the sign-in of this house. Sign in again under Models.')
    console.error('a question to Claude for the lab was not answered:', (said || out).slice(-300))
    throw new Refused(502, 'Claude did not answer; try again in a moment')
  })

  return {
    ask, lacks,
    /** The full name of the model that answered last for this one; null before its first answer. */
    exactOf: (m: ModelEntry): string | null => exact.get(m.modelId) ?? null,
    /** What some work means for the plan. */
    use(questions: number): PlanUse {
      const s = seenNow(read()), until = shutUntil()
      return { questions, used: s ? { five: now(s.five), week: now(s.week), at: s.at } : null, stops: LAB_STOPS, ...(until === null ? {} : { until, from: when(until) }) }
    },
    // ---- copies that live for the lab and think with the plan themselves, each in its own home, which goes with it
    /** With which Claude it thinks; null: it is none of them. */
    copy: (id: number): string | null => read().copies[id] ?? null,
    took: (id: number, m: ModelEntry) => change((k) => ({ copies: { ...k.copies, [id]: m.modelId } })),
    left: (id: number) => { if (read().copies[id] !== undefined) change((k) => { const { [id]: _, ...copies } = k.copies; return { copies } }) },
    /** Why a copy cannot be woken now; null when it can. Its wake does not tell us what it uses, so one word is asked first when nobody has looked for a while. */
    async mayWake(): Promise<string | null> {
      try {
        const s = seenNow(read())
        mayAsk()
        if (!s || o.clock() - s.at > FRESH_MS) await ask(PLAN_MODELS[1]!, { system: 'You answer with one word.', prompt: 'Reply with the word ok.' }, AbortSignal.timeout(120_000))
        mayAsk()
        return null
      } catch (err) { if (err instanceof Refused) return err.message; console.error('how much of the plan is used could not be asked:', (err as Error).message); return 'Claude did not answer; it is tried again.' }
    },
    woke: () => count(WAKE),
  }
}
/** How many questions some work is. */
export const questionsOf = (work: Work[]): number => work.reduce((n, w) => n + w.calls, 0)

/** The words arrive as input, so that nobody on this computer reads them in its list of programs: first who it is, then what is asked. */
const SCRIPT = 'head -c "$SYSTEM_BYTES" > /tmp/system && exec timeout 280 claude -p --output-format stream-json --verbose --no-session-persistence --setting-sources "" --strict-mcp-config --disable-slash-commands --tools "" --max-turns 1 --model "$1" --system-prompt-file /tmp/system'
/** Claude Code in a container that is made for one question. `prepare`: makes sure that its network is there. */
export function claudeAway(o: { runtime: string; image: string; memoryLimit: boolean; env: Record<string, string>; prepare(): void }): RunClaude {
  return ({ model, system, prompt, login, signal }) => new Promise((resolve, reject) => {
    const name = `creature-lab-${randomBytes(6).toString('hex')}`, secret = envVar(login.kind)
    try { signal.throwIfAborted(); o.prepare() } catch (err) { return reject(err as Error) }
    // the secret is only in the environment, named here by its variable
    const p = spawn(o.runtime, ['run', '--rm', '-i', '--init', '--name', name, '--user', '65534:65534', '--cpus', '1', ...(o.memoryLimit ? ['--memory', '1g'] : []), ...BARE, '--network', OPEN_NET.network,
      '-w', '/tmp', '-e', 'HOME=/tmp', '-e', 'CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1', '-e', `SYSTEM_BYTES=${Buffer.byteLength(system)}`, '-e', secret, o.image, 'sh', '-c', SCRIPT, 'sh', model],
    { env: { ...o.env, [secret]: login.secret }, stdio: ['pipe', 'pipe', 'ignore'] })
    let out = ''
    const stop = () => { p.kill('SIGTERM'); spawn(o.runtime, ['rm', '-f', name], { env: o.env, stdio: 'ignore' }).on('error', () => {}) }
    signal.addEventListener('abort', stop, { once: true })
    p.stdout.setEncoding('utf8').on('data', (s: string) => { if (out.length < 8 * 1024 * 1024) out += s })
    p.stdin.on('error', () => {})
    p.on('error', (err) => { signal.removeEventListener('abort', stop); reject(err) })
    p.on('close', () => { signal.removeEventListener('abort', stop); if (signal.aborted) reject(signal.reason as Error); else resolve(out) })
    p.stdin.end(system + prompt)
  })
}
