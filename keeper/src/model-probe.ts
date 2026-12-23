import { spawn, type ChildProcess } from 'node:child_process'
import { randomInt } from 'node:crypto'
import { chownSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import type { Owner } from './creature-fs.ts'
import { Refused } from './minds.ts'
import type { ModelEntry } from './models.ts'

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

/** Why the server did not answer, with the likely cure. `said` starts with the status, if there was one. */
function whyNot(said: string): string {
  const status = Number(/^\d{3}\b/.exec(said)?.[0] ?? 0)
  if (status === 401 || status === 403) return 'the server does not accept the key, or wants one; enter the right key'
  if (status === 402) return 'the account at the provider has no credit left; add some there'
  if (status === 404 || (status === 400 && /model\b.*\b(not found|not exist|unknown)/is.test(said))) return 'the server does not know this model; check its id and the address, or download the model there first'
  if (status === 400 && /not support.*tool|tool.*not support/is.test(said)) return 'this model cannot use tools; choose one that can'
  if (status === 429) return 'the server is busy, or its limit is reached; try again later'
  // these two are the words of relay.ts
  if (status === 502 && said.includes('cannot be reached right now')) return 'the server cannot be reached; check that it is running and that the address is right'
  if (status === 502 && said.includes('not an answer')) return 'what answers at that address is no model server; check the address'
  if (status) return 'the server answered with an error; its own log may say why'
  return 'the answer broke off; check that the server is still running, and try again'
}

const span = (ms: number) => (ms < 90_000 ? `${Math.ceil(ms / 1000)} seconds` : `${Math.round(ms / 60_000)} minutes`)

/** What the run showed, gathered from the events it prints. */
class Seen {
  private readonly word: string
  /** the newest assistant message, once it is finished */
  last: { stopReason?: string; errorMessage?: string } | null = null
  private spoke = false
  private called = false
  private gave = false
  settled = false
  constructor(word: string) { this.word = word }

  line(line: string): void {
    // each piece of an answer is told again with all before it, and once more at its end
    if (!line.startsWith('{') || line.startsWith('{"type":"message_update"')) return
    let e: any
    try { e = JSON.parse(line) } catch { return }
    if (e.type === 'agent_settled') this.settled = true
    else if (e.type === 'tool_execution_end') this.called ||= e.toolName === TOOL && e.isError !== true
    else if (e.message?.role !== 'assistant') return
    else if (e.type === 'message_start') this.last = null
    else if (e.type === 'message_end') {
      this.last = e.message
      const content: any[] = Array.isArray(e.message.content) ? e.message.content : []
      const text = content.map((c) => (c?.type === 'text' ? String(c.text) : '')).join('\n')
      if (text.trim() || content.some((c) => c?.type === 'toolCall')) this.spoke = true
      if (this.called && text.toLowerCase().includes(this.word)) this.gave = true
    }
  }

  result(): Omit<Result, 'at'> {
    const no = (error: string) => ({ answered: false, tools: false, error })
    if (this.last?.stopReason !== 'stop' && this.last?.stopReason !== 'length') return no(whyNot(String(this.last?.errorMessage ?? '')))
    if (!this.spoke) return no('its answer was empty; try again, or choose another model')
    if (this.gave) return { answered: true, tools: true, error: null }
    return { answered: true, tools: false, error: this.called
      ? 'it called the tool but did not give back what the tool said; choose a model made to use tools'
      : 'it answered, but did not use the tool it was given; choose a model made to use tools' }
  }
}

/** Throws a Refused when it is this machine that failed, which says nothing about the model. */
export async function probe(m: ModelEntry, o: ProbeOptions): Promise<Result> {
  const log = (what: string) => console.error('test of a model:', what.replaceAll(o.token, '…').slice(0, 1000))
  try { await fetch(o.relayUrl, { signal: AbortSignal.timeout(5000), headers: { authorization: `Bearer ${o.token}` } }) } catch (err) {
    log(`nothing answers on ${o.relayUrl}: ${(err as Error).message}`)
    throw trouble()
  }
  const word = newWord()
  const dir = mkdtempSync(join(o.under ?? tmpdir(), 'test-'))
  try {
    const [home, tmp, conf] = ['home', 'tmp', 'conf'].map((d) => join(dir, d)) as [string, string, string]
    for (const d of [home, tmp, conf]) mkdirSync(d, { mode: 0o700 })
    const put = (name: string, text: string) => { writeFileSync(join(conf, name), text, { mode: 0o600 }); return join(conf, name) }
    const files = [
      put('models.json', JSON.stringify({ providers: { mind: { baseUrl: o.relayUrl, api: 'openai-completions', apiKey: '$MIND_TOKEN', models: [{ id: m.modelId, contextWindow: 32_000 }] } } })),
      put('settings.json', JSON.stringify({ httpIdleTimeoutMs: 'disabled', cacheWarming: 'off', compaction: { enabled: false } })),
      put('word.mjs', `export default (pi) => pi.registerTool({ name: '${TOOL}', label: 'Random word', description: 'Gives one random word.', parameters: { type: 'object', properties: {} },\n`
        + `  execute: async () => ({ content: [{ type: 'text', text: 'The word is ${word}.' }], details: {} }) })\n`),
    ]
    if (o.user) for (const p of [dir, home, tmp, conf, ...files]) chownSync(p, o.user.uid, o.user.gid)
    const child = spawn(o.bin, [
      '--mode', 'json', '--agent-dir', conf, '--no-session', '--offline', '-nc', '-ns', '-np', '-na', '-ne', '--no-builtin-tools', '--no-mcp', '-e', files[2]!,
      '--model', `mind/${m.modelId}`, '--system-prompt', SYSTEM,
    ], {
      cwd: home, stdio: ['pipe', 'pipe', 'pipe'], detached: true, ...(o.user ? { uid: o.user.uid, gid: o.user.gid } : {}),
      env: { HOME: home, TMPDIR: tmp, PATH: `${dirname(process.execPath)}:/usr/local/bin:/usr/bin:/bin`, MIND_TOKEN: o.token },
    })
    const seen = new Seen(word)
    const { how, late, said } = await follow(child, seen, o.timeoutMs)
    if (late) return { at: Date.now(), answered: false, tools: false, error: `it was too slow: no whole answer within ${span(o.timeoutMs)}; try again now that it may be loaded, or choose a smaller model` }
    if (!seen.last) { log(`${how} before an answer: ${said}`); throw trouble() }
    const r = seen.result()
    if (!r.answered) log(String(seen.last.errorMessage ?? 'an empty answer'))
    return { at: Date.now(), ...r }
  } catch (err) {
    if (err instanceof Refused) throw err
    log((err as Error).message)
    throw trouble()
  } finally { rmSync(dir, { recursive: true, force: true, maxRetries: 3 }) }
}

/** Sends the question and reads what comes, until it is done or the time is over. Then nothing of its process group is left. */
function follow(child: ChildProcess, seen: Seen, ms: number): Promise<{ how: string; late: boolean; said: string }> {
  return new Promise((resolve) => {
    let late = false, said = '', rest = '', killed = false
    const end = () => {
      if (killed) return
      killed = true
      // it leads its group, which is there as long as one of them lives
      try { process.kill(-child.pid!, 'SIGKILL') } catch { /* all gone */ }
    }
    const timer = setTimeout(() => { late = true; end() }, ms)
    const done = (how: string) => { clearTimeout(timer); child.stdout!.destroy(); child.stderr!.destroy(); resolve({ how, late, said }) }
    child.once('error', (err) => { killed = true; done(err.message) })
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
    let how = ''
    child.once('exit', (code, signal) => {
      how = `it ended with ${signal ?? code}`
      // what it left behind may hold its output open; what it wrote is still read
      end()
    })
    child.once('close', () => done(how))
  })
}
