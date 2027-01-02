import { spawn, type ChildProcess } from 'node:child_process'
import { randomInt } from 'node:crypto'
import { chmodSync, lchownSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import type { Owner } from './creature-fs.ts'
import { Refused } from './minds.ts'
import { fixedBase, formatOf, type Format, type ModelEntry } from './models.ts'
import { THEIRS } from './format-common.ts'
import { PAID, SAYS } from './relay.ts'

// how the program calls each way of asking, and what its entry for the model needs there: one that thinks is asked for its thoughts, or it could not go on after a tool. Claude's
// would not fit into so short an answer, whose length nobody can lower on its way
const SPOKEN: Record<Format, (m: ModelEntry) => { api: string; more?: object }> = {
  chat: () => ({ api: 'openai-completions' }),
  responses: (m) => ({ api: 'openai-responses', more: m.thinks ? { reasoning: true } : {} }),
  gemini: (m) => ({ api: 'google-generative-ai', more: m.thinks ? { reasoning: true } : {} }),
  messages: () => ({ api: 'anthropic-messages', more: { maxTokens: 1000 } }),
}

/** One short real run of a model, through the program a creature would think with: whether it answers, and whether it
 *  can use a tool. The errors are our own sentences; what the program or the server said goes to the log. */
export type ProbeOptions = {
  bin: string; relayUrl: string; token: string; timeoutMs: number
  /** whom it runs as: this process's own user when left out */
  user?: Owner
  /** the folder its temporary one is made in */
  under?: string
}
type Result = NonNullable<ModelEntry['test']>

const TOOL = 'random_word'
const SYSTEM = 'You answer briefly. Use a tool when you are asked to.'
const PROMPT = `Call the tool ${TOOL}. It gives you one word that you cannot guess. Then answer with that word.`
const MAX_LINE = 32 * 1024 * 1024

/** Eight letters that can be said and not be guessed. */
const newWord = () => Array.from({ length: 4 }, () => 'bdfgklmnprstvz'[randomInt(14)]! + 'aeiou'[randomInt(5)]!).join('')

const trouble = (status = 500) => new Refused(status, 'the test could not run on this machine; the log there has the details')

/** The status an error text of the program begins with; Google's is JSON. 0: there was none. */
function statusIn(said: string): number {
  const plain = /^(?:mind API error \()?(\d{3})\b/.exec(said)?.[1]
  if (plain || !said.startsWith('{')) return Number(plain ?? 0)
  try { return Number(JSON.parse(said).error?.code) || 0 } catch { return 0 }
}

/** Why the server did not answer, with the likely cure. */
function whyNot(said: string, m: ModelEntry): string {
  // in Claude's format no credit is told as too many calls
  const status = said.includes(PAID.credit) ? 402 : statusIn(said)
  if (said.includes(SAYS.plan)) return 'sign in with ChatGPT again; the sign-in has ended'
  if (said.includes(THEIRS.plan)) return 'your ChatGPT plan is used up for now, or reached the limit you set for this app; look at chatgpt.com/settings/usage'
  if (said.includes(THEIRS.barred)) return 'your ChatGPT plan or workspace does not allow this use; use another plan, or a key'
  if (status === 401 || status === 403) return 'the server does not accept the key, or wants one; enter the right key'
  if (status === 402) return 'the account at the provider has no credit left; add some there'
  // it is asked for no more than the saved price, and leaves out what the account excludes
  if (status === 404 && m.provider === 'openrouter' && m.money) return 'No provider offers it at the saved price and with your settings at OpenRouter. Look at the price again, or at your privacy settings there.'
  if (status === 404 || (status === 400 && /model\b.*\b(not found|not exist|unknown)/is.test(said))) return 'the server does not know this model; check its id and the address, or download the model there first'
  if (status === 400 && /not support.*tool|tool.*not support/is.test(said)) return 'this model cannot use tools; choose one that can'
  if (status === 429) return 'the server is busy, or its limit is reached; try again later'
  // these two are the words of relay.ts
  // one that a provider has on the internet: nobody here can start it or read its log
  if (fixedBase(m.provider)) {
    if (status === 502 && said.includes(SAYS.away)) return 'its provider cannot be reached; check that this computer is on the internet, and try again'
    if (status >= 500) return 'its provider has trouble right now; try again in a few minutes'
  }
  if (status === 502 && said.includes(SAYS.away)) return 'the server cannot be reached; check that it is running and that the address is right'
  if (status === 502 && said.includes(SAYS.strange)) return 'what answers at that address is no model server; check the address'
  if (status) return 'the server answered with an error; its own log may say why'
  return 'the answer broke off; check that the server is still running, and try again'
}

const span = (ms: number) => (ms < 90_000 ? `${Math.ceil(ms / 1000)} seconds` : `${Math.round(ms / 60_000)} minutes`)

/** What the run showed, gathered from the events it prints. */
class Seen {
  private readonly word: string
  private readonly m: ModelEntry
  /** the newest assistant message, once it is finished */
  last: { stopReason?: string; errorMessage?: string } | null = null
  private spoke = false
  private called = false
  private gave = false
  settled = false
  /** when it was asked, and how long its first answer took: the start of the program itself is not in it */
  private from: number | null = null
  private took: number | null = null
  constructor(word: string, m: ModelEntry) { this.word = word; this.m = m }

  line(line: string): void {
    // each piece of an answer is told again with all before it, and once more at its end
    if (!line.startsWith('{') || line.startsWith('{"type":"message_update"')) return
    let e: any
    try { e = JSON.parse(line) } catch { return }
    if (e.type === 'agent_settled') this.settled = true
    else if (e.type === 'tool_execution_end') this.called ||= e.toolName === TOOL && e.isError !== true
    else if (e.type === 'message_end' && e.message?.role === 'user') this.from ??= performance.now()
    else if (e.message?.role !== 'assistant') return
    else if (e.type === 'message_start') this.last = null
    else if (e.type === 'message_end') {
      this.last = e.message
      if (this.from !== null) this.took ??= Math.round(performance.now() - this.from)
      const content: any[] = Array.isArray(e.message.content) ? e.message.content : []
      const text = content.map((c) => (c?.type === 'text' ? String(c.text) : '')).join('\n')
      if (text.trim() || content.some((c) => c?.type === 'toolCall')) this.spoke = true
      if (this.called && text.toLowerCase().includes(this.word)) this.gave = true
    }
  }

  result(): Omit<Result, 'at'> {
    const no = (error: string) => ({ answered: false, tools: false, error })
    if (this.last?.stopReason !== 'stop' && this.last?.stopReason !== 'length') return no(whyNot(String(this.last?.errorMessage ?? ''), this.m))
    if (!this.spoke) return no('its answer was empty; try again, or choose another model')
    const ms = this.took === null ? {} : { ms: this.took }
    if (this.gave) return { answered: true, tools: true, error: null, ...ms }
    return { answered: true, tools: false, ...ms, error: this.called
      ? 'it called the tool but did not give back what the tool said; choose a model made to use tools'
      : 'it answered, but did not use the tool it was given; choose a model made to use tools' }
  }
}

/** The folder the tests get theirs in, made anew. False when it cannot be; that is no reason for the helper to stop. */
export function freshDir(dir: string): boolean {
  try {
    rmSync(dir, { recursive: true, force: true })
    mkdirSync(dir, { recursive: true })
    chmodSync(dir, 0o711)
    return true
  } catch (err) { console.error('the folder for tests of models cannot be made:', (err as Error).message); return false }
}

/** Ends every process of that user, also one that left the group of the test. Only as root, and never root's own. The same
 *  number is somebody else in another container: only the helper's own cgroup counts, and none when it cannot be read. */
export async function endUser(uid: number, o: { me?: number; proc?: string; kill?(pid: number): void } = {}): Promise<void> {
  const { me = process.getuid?.(), proc = '/proc', kill = (pid: number) => { process.kill(pid, 'SIGKILL') } } = o
  if (me !== 0 || !(uid > 0)) return
  const group = (pid: string) => { try { return readFileSync(join(proc, pid, 'cgroup'), 'utf8') } catch { return '' } }
  const ours = group('self')
  if (!ours) return console.error('the helper’s own group of processes cannot be read: what a test of a model leaves running is not ended')
  const theirs = () => readdirSync(proc).filter((d) => /^\d+$/.test(d)).map(Number).filter((pid) => {
    try {
      const s = readFileSync(join(proc, String(pid), 'status'), 'utf8')
      return Number(/^Uid:\s+(\d+)/m.exec(s)?.[1] ?? 0) === uid && !/^State:\s+Z/m.test(s) && group(String(pid)) === ours
    } catch { return false } // it ended meanwhile
  })
  // again until none is left: one may have started another while it was ended
  for (let i = 0; i < 20; i++) {
    const pids = theirs()
    if (!pids.length) return
    for (const pid of pids) try { kill(pid) } catch { /* gone */ }
    await sleep(25)
  }
  if (theirs().length) console.error('processes of a test of a model still run')
}

/** Throws a Refused when it is this machine that failed, which says nothing about the model. */
export async function probe(m: ModelEntry, o: ProbeOptions): Promise<Result> {
  const log = (what: string) => console.error('test of a model:', what.replaceAll(o.token, '…').slice(0, 1000))
  const ask = async () => (await fetch(o.relayUrl, { signal: AbortSignal.timeout(5000), headers: { authorization: `Bearer ${o.token}` } })).status
  try { await ask() } catch (err) {
    log(`nothing answers on ${o.relayUrl}: ${(err as Error).message}`)
    throw trouble()
  }
  const word = newWord()
  const { api, more } = SPOKEN[formatOf(m)](m)
  // for Claude the program adds /v1 itself
  const baseUrl = formatOf(m) === 'messages' ? o.relayUrl.replace(/\/v1\/?$/, '') : o.relayUrl
  const dir = mkdtempSync(join(o.under ?? tmpdir(), 'test-'))
  try {
    const [home, tmp, conf] = ['home', 'tmp', 'conf'].map((d) => join(dir, d)) as [string, string, string]
    for (const d of [home, tmp, conf]) mkdirSync(d, { mode: 0o700 })
    const put = (name: string, text: string) => { writeFileSync(join(conf, name), text, { mode: 0o600 }); return join(conf, name) }
    const files = [
      put('models.json', JSON.stringify({ providers: { mind: { baseUrl, api, apiKey: '$MIND_TOKEN', models: [{ id: m.modelId, contextWindow: 32_000, ...more }] } } })),
      put('settings.json', JSON.stringify({ httpIdleTimeoutMs: 'disabled', cacheWarming: 'off', compaction: { enabled: false } })),
      put('word.mjs', `export default (pi) => pi.registerTool({ name: '${TOOL}', label: 'Random word', description: 'Gives one random word.', parameters: { type: 'object', properties: {} },\n`
        + `  execute: async () => ({ content: [{ type: 'text', text: 'The word is ${word}.' }], details: {} }) })\n`),
    ]
    // the outer one last: until then nobody else can reach in
    if (o.user) for (const p of [...files, home, tmp, conf, dir]) lchownSync(p, o.user.uid, o.user.gid)
    const child = spawn(o.bin, [
      '--mode', 'json', '--agent-dir', conf, '--no-session', '--offline', '-nc', '-ns', '-np', '-na', '-ne', '--no-builtin-tools', '--no-mcp', '-e', files[2]!,
      '--model', `mind/${m.modelId}`, '--system-prompt', SYSTEM,
    ], {
      cwd: home, stdio: ['pipe', 'pipe', 'pipe'], detached: true, ...(o.user ? { uid: o.user.uid, gid: o.user.gid } : {}),
      env: { HOME: home, TMPDIR: tmp, PATH: `${dirname(process.execPath)}:/usr/local/bin:/usr/bin:/bin`, MIND_TOKEN: o.token },
    })
    const seen = new Seen(word, m)
    const { how, late, said } = await follow(child, seen, o.timeoutMs)
    const r = seen.result()
    // relay.ts did not let the call through: that is about the money or this machine, not about the model
    const why = r.answered ? undefined : Object.values(PAID).find((s) => s !== PAID.credit && s !== PAID.error && seen.last?.errorMessage?.includes(s))
    if (why) throw new Refused(409, why)
    // relay.ts ends an answer that is too long, and says so to whoever asks with this token again
    if (!r.answered && await ask().catch(() => 0) === 413) return { at: Date.now(), answered: false, tools: false, error: 'its answer did not end: far more came than a short answer needs; choose another model' }
    if (late) return { at: Date.now(), answered: false, tools: false, error: `it was too slow: no whole answer within ${span(o.timeoutMs)}; try again now that it may be loaded, or choose a smaller model` }
    if (!seen.last) { log(`${how} before an answer: ${said}`); throw trouble() }
    if (!r.answered) log(String(seen.last.errorMessage ?? 'an empty answer'))
    return { at: Date.now(), ...r }
  } catch (err) {
    if (err instanceof Refused) throw err
    log((err as Error).message)
    throw trouble()
  } finally {
    // neither changes what the test found
    try { if (o.user) await endUser(o.user.uid) } catch (err) { log(`its processes could not be ended: ${(err as Error).message}`) }
    try { rmSync(dir, { recursive: true, force: true, maxRetries: 3 }) } catch (err) { log(`its folder could not be removed: ${(err as Error).message}`) }
  }
}

/** Sends the question and reads what comes, until it is done or the time is over, and ends its process group. A process that
 *  left the group may hold the output open: that is not waited for. */
function follow(child: ChildProcess, seen: Seen, ms: number): Promise<{ how: string; late: boolean; said: string }> {
  return new Promise((resolve) => {
    let late = false, said = '', rest = '', killed = false, how = 'it did not end'
    let last: NodeJS.Timeout | undefined
    const soon = (ms: number) => { clearTimeout(last); last = setTimeout(done, ms) }
    const end = () => {
      if (killed) return
      killed = true
      // it leads its group, which is there as long as one of them lives
      try { process.kill(-child.pid!, 'SIGKILL') } catch { /* all gone */ }
      soon(1000)
    }
    const timer = setTimeout(() => { late = true; end() }, ms)
    const done = () => { clearTimeout(timer); clearTimeout(last); child.stdout!.destroy(); child.stderr!.destroy(); resolve({ how, late, said }) }
    child.once('error', (err) => { killed = true; how = err.message; done() })
    child.stdin!.on('error', () => {})
    child.stdin!.end(PROMPT)
    child.stderr!.setEncoding('utf8').on('data', (d: string) => { said = (said + d).slice(-2000) })
    child.stdout!.setEncoding('utf8').on('data', (d: string) => {
      if (late) return
      const lines = (rest + d).split('\n')
      rest = lines.pop()!
      for (const l of lines) seen.line(l)
      // a server that never ends its line must not fill this process
      if (rest.length > MAX_LINE) rest = ''
      else if (!seen.settled) return
      end()
    })
    child.once('exit', (code, signal) => {
      how = `it ended with ${signal ?? code}`
      end()
      // what it wrote is still read
      soon(300)
    })
    child.once('close', done)
  })
}
