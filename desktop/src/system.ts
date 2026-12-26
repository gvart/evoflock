// The house on this computer without Docker: on Linux systems that Evoflock can be installed on, it runs as services of the system
// (deploy/from-app.sh, as on another computer), and Podman keeps the creatures apart. The system's own window asks for the
// password; the app never sees it.
import { cpSync, chmodSync, existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { fingerprint, hashKey, newKey, PARTS, type HereOptions, type HereState, type Kept, type Run, type Trouble } from './here.ts'

const MINUTE = 60_000, PORT = 8080, BOARDS = 8443
const ASK = '/usr/bin/pkexec'
/** Whether the system is one of those it can be installed on, and can ask for the password in a window. */
export const fitsSystem = (platform: NodeJS.Platform, arch: string, there: (path: string) => boolean = existsSync): boolean =>
  platform === 'linux' && (arch === 'x64' || arch === 'arm64') && ['/usr/bin/apt-get', '/run/systemd/system', ASK].every(there)

export type SystemOptions = Pick<HereOptions, 'source' | 'kept' | 'changed' | 'answers' | 'wait'> & { run: Run; tmp?: string }

export class OnSystem {
  state: HereState = { step: null, trouble: null, line: '', running: false }
  private readonly o: SystemOptions
  private busy: Promise<boolean> | null = null
  constructor(o: SystemOptions) { this.o = o }
  private say(s: Partial<HereState>): void { this.state = { ...this.state, ...s }; this.o.changed() }
  private wait(ms: number) { return (this.o.wait ?? ((t) => new Promise((r) => setTimeout(r, t))))(ms) }
  get origin(): string | null { return this.o.kept.get() && `http://127.0.0.1:${PORT}` }
  get working(): boolean { return this.busy !== null }

  /** Installs it, brings it up to date, or only waits for its page. A second call while it works waits for the first. */
  up(): Promise<boolean> { return (this.busy ??= this.work().finally(() => { this.busy = null })) }
  /** What runs as root can't be ended from here; it can be begun again at any time. */
  cancel(): void { /* it goes on */ }
  /** Whether it was installed from other parts than this app has: up() then brings it up to date. */
  async isOld(): Promise<boolean> { const hash = this.o.kept.get()?.hash; return hash !== undefined && hash !== fingerprint(this.o.source) }

  private async opens(tries: number): Promise<boolean> {
    for (let i = 0; i < tries; i++) { if (await this.o.answers(`http://127.0.0.1:${PORT}`)) return true; await this.wait(1500) }
    return false
  }
  private async work(): Promise<boolean> {
    const last: string[] = []
    const fail = (why: Trouble['why'], words: string): false => { this.say({ trouble: { why, words, ...(last.length ? { log: last.join('\n') } : {}) }, step: null, line: '', running: false }); return false }
    const ready = (): true => { this.say({ step: 'ready', line: '', running: true }); return true }
    this.say({ step: 'look', trouble: null, line: '' })
    const kept = this.o.kept.get(), hash = fingerprint(this.o.source)
    // after a start of the computer its services may need a moment
    if (kept?.hash === hash && await this.opens(20)) return ready()
    let stage = ''
    try {
      this.say({ step: 'parts' })
      // a copy: root can't read what an AppImage shows its owner
      stage = mkdtempSync(join(this.o.tmp ?? tmpdir(), 'evoflock-'))
      chmodSync(stage, 0o755)
      for (const p of PARTS) cpSync(join(this.o.source, p), join(stage, p), { recursive: true, filter: (f) => !['node_modules', 'test-results'].includes(basename(f)) })
      this.say({ step: 'start' })
      const key = kept?.key ?? newKey()
      const line = (t: string) => { const x = t.trim(); if (!x) return; last.push(x); if (last.length > 40) last.shift(); this.say({ line: x.replace(/^== /, '').slice(0, 200) }) }
      // the password is one that nobody knows: the person may choose their own in the first setup
      const r = await this.o.run(ASK, ['/bin/bash', join(stage, 'deploy', 'from-app.sh'), stage, 'observatory', 'local'], { line, timeout: 60 * MINUTE, send: `${hashKey(newKey())}\n${hashKey(key)}\n` })
      if (r.code !== 0) {
        // an update that was not allowed: the one from before goes on, and the next start asks again
        if (kept && (r.code === 126 || r.code === 127) && await this.opens(5)) return ready()
        if (r.code === 126) return fail('denied', 'Installing it needs your password on this computer. Nothing was changed.')
        if (r.code === 127) return fail('denied', 'This desktop can’t ask for your password. Type this in a terminal instead: curl -fsSL https://evoflock.com/install.sh | bash. Then choose “I already have agents somewhere” and type localhost:8080.')
        return fail('failed', /^REFUSED: (.+)$/m.exec(`${r.out}\n${r.err}`)?.[1] ?? 'The installation did not come to its end. Press Try again: it goes on from what is there.')
      }
      this.o.kept.set({ key, port: PORT, boardPort: BOARDS, shared: /^== open to others$/m.test(r.out), way: 'system', hash })
      this.say({ step: 'open', line: '' })
      return await this.opens(80) ? ready() : fail('failed', 'It was installed, but its page does not answer.')
    } catch (err) { return fail('failed', (err as Error).message) } finally { if (stage) rmSync(stage, { recursive: true, force: true }) }
  }
  async stop(): Promise<void> { throw new Error('It is installed on this computer and starts with it. To let everybody rest, use “Pause all”.') }
  /** Whether other computers of the network can reach its page. */
  async share(shared: boolean): Promise<boolean> {
    const k = this.o.kept.get()
    if (!k) throw new Error('There is no house on this computer.')
    if (k.shared === shared) return true
    const r = await this.o.run(ASK, ['/bin/sh', '-c', 'sed -i "s/^WEB_HOST=.*/WEB_HOST=$1/" /etc/keeper-web.env && systemctl restart keeper-web', 'sh', shared ? '0.0.0.0' : '127.0.0.1'], { timeout: 5 * MINUTE })
    if (r.code !== 0) { this.say({ trouble: { why: 'denied', words: 'That needs your password on this computer. Nothing was changed.' } }); return false }
    this.o.kept.set({ ...k, shared })
    return this.opens(40)
  }
}
