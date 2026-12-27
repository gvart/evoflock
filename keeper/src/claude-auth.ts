import { randomBytes } from 'node:crypto'

/** How the creature reaches Claude: a subscription token (from `claude setup-token`) or an API key.
 *  The secret lives only in the creature's env file and in the helper's memory while it is checked. */
export type ClaudeKind = 'subscription' | 'api-key'
export type ClaudeStatus = { state: 'connected' | 'failed' | 'not-connected'; kind: ClaudeKind | null; checkedAt: number | null }
export const PROVIDERS = { supported: ['claude'], note: 'How one creature signs in to Claude for itself. Every other model is under /api/models.' }

const VAR: Record<ClaudeKind, string> = { subscription: 'CLAUDE_CODE_OAUTH_TOKEN', 'api-key': 'ANTHROPIC_API_KEY' }
const SHAPE: Record<ClaudeKind, RegExp> = { subscription: /^sk-ant-oat\d{2}-[A-Za-z0-9_-]{20,400}$/, 'api-key': /^sk-ant-api\d{2}-[A-Za-z0-9_-]{20,400}$/ }

export function checkSecret(kind: unknown, secret: unknown): { kind: ClaudeKind; secret: string } {
  if (kind !== 'subscription' && kind !== 'api-key') throw new ClaudeError('kind must be subscription or api-key')
  const s = typeof secret === 'string' ? secret.trim() : ''
  // the error never repeats what was sent
  if (!SHAPE[kind].test(s)) throw new ClaudeError(kind === 'subscription' ? 'that does not look like a token from claude setup-token' : 'that does not look like an Anthropic API key')
  return { kind, secret: s }
}

const lines = (env: string) => env.split('\n').filter((l) => l.trim() && !/^(CLAUDE_CODE_OAUTH_TOKEN|ANTHROPIC_API_KEY)=/.test(l))
/** The env file with one Claude secret, replacing any other; its other lines are kept. */
export const envWith = (env: string, kind: ClaudeKind, secret: string) => [...lines(env), `${VAR[kind]}=${secret}`].join('\n') + '\n'
export const envWithout = (env: string) => { const l = lines(env); return l.length ? l.join('\n') + '\n' : '' }
export function envSecret(env: string): { kind: ClaudeKind; secret: string } | null {
  for (const kind of ['subscription', 'api-key'] as const) {
    const m = new RegExp(`^${VAR[kind]}=(.+)$`, 'm').exec(env)
    if (m && m[1]!.trim()) return { kind, secret: m[1]!.trim() }
  }
  return null
}
export const envVar = (kind: ClaudeKind) => VAR[kind]

// The login URL, from the terminal link setup-token draws (OSC 8) or plain text
export function parseLoginUrl(out: string): string | null {
  const link = /\x1b\]8;[^;\x07]*;(https:\/\/claude\.(?:ai|com)\/[^\x07\x1b\s]+)/.exec(out)
  if (link) return link[1]!
  const plain = /(https:\/\/claude\.(?:ai|com)\/oauth\/authorize\?[^\x07\x1b\s]+)/.exec(out.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, ''))
  return plain ? plain[1]! : null
}
// the token setup-token prints, whole: the terminal is wide enough that it is not wrapped, and it counts
// only once something follows it, so a token still arriving is not taken
export function parseToken(out: string): string | null {
  const m = /(sk-ant-oat\d{2}-[A-Za-z0-9_-]{20,400})[\s\x1b]/.exec(out)
  return m ? m[1]! : null
}

/** A failure written here: its message is safe to show, and never holds a secret or a code. */
export class ClaudeError extends Error {}

/** A running `claude setup-token` in a terminal. */
export type LoginProc = { output(): string; write(s: string): void; kill(): void; exited(): boolean }
export type ClaudeDeps = {
  readEnv(): string
  writeEnv(content: string): void
  /** One short call with this secret, as the creature. */
  test(kind: ClaudeKind, secret: string): Promise<boolean>
  spawnLogin(): LoginProc
  clock(): number
  /** How long to wait for setup-token's link and token. */
  waitMs?: { url: number; token: number }
  /** How long a sign-in may wait for its code. */
  loginMaxMs?: number
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
async function until<T>(f: () => T | null, ms: number, done: () => boolean): Promise<T | null> {
  const end = Date.now() + ms
  for (;;) {
    const v = f()
    if (v !== null || done() || Date.now() >= end) return v
    await sleep(100)
  }
}

export class ClaudeConnect {
  private last: ClaudeStatus = { state: 'not-connected', kind: null, checkedAt: null }
  private login: { id: string; proc: LoginProc; at: number } | null = null
  private d: ClaudeDeps
  // one short call with the secret; anything unexpected becomes a plain message, as it could hold the secret
  private async works(kind: ClaudeKind, secret: string): Promise<boolean> {
    try { return await this.d.test(kind, secret) } catch { throw new ClaudeError('could not check the connection; try again') }
  }
  constructor(d: ClaudeDeps) { this.d = d }

  /** Re-checked with one call at most every 10 minutes. */
  async status(force = false): Promise<ClaudeStatus> {
    const s = envSecret(this.d.readEnv())
    if (!s) return (this.last = { state: 'not-connected', kind: null, checkedAt: this.d.clock() })
    if (!force && this.last.kind === s.kind && this.last.checkedAt !== null && this.d.clock() - this.last.checkedAt < 600_000 && this.last.state !== 'not-connected') return this.last
    const ok = await this.works(s.kind, s.secret)
    return (this.last = { state: ok ? 'connected' : 'failed', kind: s.kind, checkedAt: this.d.clock() })
  }

  /** A pasted token or key: kept only when one call with it works. */
  async use(kind: unknown, secret: unknown): Promise<ClaudeStatus> {
    const c = checkSecret(kind, secret)
    if (!(await this.works(c.kind, c.secret))) return { state: 'failed', kind: c.kind, checkedAt: this.d.clock() }
    this.d.writeEnv(envWith(this.d.readEnv(), c.kind, c.secret))
    return (this.last = { state: 'connected', kind: c.kind, checkedAt: this.d.clock() })
  }

  /** The sign-in of the house, which was tried when it was made. */
  take(s: { kind: ClaudeKind; secret: string }): void {
    this.d.writeEnv(envWith(this.d.readEnv(), s.kind, s.secret))
    this.last = { state: 'connected', kind: s.kind, checkedAt: this.d.clock() }
  }

  disconnect(): ClaudeStatus {
    this.d.writeEnv(envWithout(this.d.readEnv()))
    return (this.last = { state: 'not-connected', kind: null, checkedAt: this.d.clock() })
  }

  /** Starts setup-token and returns the link to sign in with. */
  async startLogin(): Promise<{ loginId: string; url: string }> {
    this.login?.proc.kill()
    const proc = this.d.spawnLogin()
    const url = await until(() => parseLoginUrl(proc.output()), this.d.waitMs?.url ?? 30_000, () => proc.exited())
    if (!url) { proc.kill(); this.login = null; throw new ClaudeError('claude setup-token did not show a sign-in link; paste a token instead') }
    const id = randomBytes(8).toString('hex')
    this.login = { id, proc, at: this.d.clock() }
    // one left unfinished is stopped
    setTimeout(() => { if (this.login?.id === id) { proc.kill(); this.login = null } }, this.d.loginMaxMs ?? 15 * 60_000).unref()
    return { loginId: this.login.id, url }
  }

  /** Gives setup-token the code from the sign-in page and keeps the token it makes. */
  async finishLogin(loginId: unknown, code: unknown): Promise<ClaudeStatus> {
    const l = this.login
    if (!l || l.id !== loginId || this.d.clock() - l.at > 15 * 60_000) throw new ClaudeError('that sign-in has expired; start again')
    if (typeof code !== 'string' || !/^[A-Za-z0-9_#.-]{4,2000}$/.test(code.trim())) throw new ClaudeError('the code is not in the expected form')
    const before = l.proc.output().length
    // the enter comes on its own, so it is not taken as part of a paste
    l.proc.write(code.trim())
    await sleep(300)
    l.proc.write('\r')
    const token = await until(() => parseToken(l.proc.output().slice(before)), this.d.waitMs?.token ?? 60_000, () => l.proc.exited())
    l.proc.kill()
    this.login = null
    if (!token) throw new ClaudeError('claude setup-token did not give a token; check the code, or paste a token instead')
    return this.use('subscription', token)
  }
}
