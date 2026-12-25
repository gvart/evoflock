// The house on a Mac without Docker: the app keeps a small Linux of its own (Lima, on Apple's Virtualization framework), and in it
// Evoflock is installed as on any Debian. The Linux sees no folder of the Mac. All of it is in ~/.evoflock: a short path,
// since the sockets in it may only have 104 letters.
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fingerprint, freePort, hashKey, newKey, PARTS, type HereOptions, type HereState, type Kept, type Run, type Trouble } from './here.ts'

const MINUTE = 60_000, GB = 1024 ** 3, NAME = 'house'
export const LIMA = {
  version: '2.3.1',
  sha256: {
    arm64: '79d2b6c357cfd1c4a93ead440d7f545c5b5e159d1c2090c4a2b418cfa4198bc1',
    x64: '56a2c9f6a78267d333ebd48da3e254898dc5dce81eb16757e8908404de909baf',
  } as Record<string, string>,
}
export const limaUrl = (arch: string) => `https://github.com/lima-vm/lima/releases/download/v${LIMA.version}/lima-${LIMA.version}-Darwin-${arch === 'arm64' ? 'arm64' : 'x86_64'}.tar.gz`
/** From macOS 13 on, which is Darwin 22, and with room for a second system. */
export const fitsLinux = (platform: NodeJS.Platform, arch: string, release: string, memory: number): boolean =>
  platform === 'darwin' && arch in LIMA.sha256 && Number.parseInt(release) >= 22 && memory >= 7.5 * GB

/** Its settings, in YAML's JSON. Only the two ports of the house lead out of it, and no folder of the Mac leads in. */
export function limaYaml(k: Pick<Kept, 'port' | 'boardPort' | 'shared'>, pc: { cpus: number; memory: number }): string {
  return JSON.stringify({
    // the image alone: template:debian-13 also brings the Mac's home folder in, which an empty list here does not undo
    base: 'template:_images/debian-13', vmType: 'vz', cpus: Math.max(2, Math.min(4, Math.floor(pc.cpus / 2))),
    // a quarter of the Mac's, from 3 to 8 GB
    memory: `${Math.max(3, Math.min(8, Math.floor(pc.memory / GB / 4)))}GiB`, disk: '60GiB', mounts: [],
    containerd: { system: false, user: false }, ssh: { loadDotSSHPubKeys: false, forwardAgent: false }, portForwards: forwards(k),
  }, null, 2)
}
export const forwards = (k: Pick<Kept, 'port' | 'boardPort' | 'shared'>) => [
  { guestPort: 8080, hostPort: k.port, hostIP: k.shared ? '0.0.0.0' : '127.0.0.1' },
  ...(k.shared ? [{ guestPort: k.boardPort, hostPort: k.boardPort, hostIP: '0.0.0.0' }] : []),
  { guestIP: '0.0.0.0', guestIPMustBeZero: false, proto: 'any', ignore: true },
]

export type LinuxOptions = Pick<HereOptions, 'source' | 'kept' | 'changed' | 'answers' | 'wait'> & {
  run: Run; env: Record<string, string | undefined>; arch: string; home: string; cpus: number; memory: number
  fetch: typeof fetch; freePort?: typeof freePort; sha256?: string
}

export class InLinux {
  state: HereState = { step: null, trouble: null, line: '', running: false }
  private readonly o: LinuxOptions
  private readonly dir: string
  private busy: Promise<boolean> | null = null
  private ending: AbortController | null = null
  constructor(o: LinuxOptions) { this.o = o; this.dir = join(o.home, '.evoflock') }
  private say(s: Partial<HereState>): void { this.state = { ...this.state, ...s }; this.o.changed() }
  private wait(ms: number) { return (this.o.wait ?? ((t) => new Promise((r) => setTimeout(r, t))))(ms) }
  get origin(): string | null { const k = this.o.kept.get(); return k && `http://127.0.0.1:${k.port}` }
  get working(): boolean { return this.busy !== null }
  up(): Promise<boolean> { return (this.busy ??= this.work().finally(() => { this.busy = null; this.ending = null })) }
  cancel(): void { this.ending?.abort() }

  private get bin(): string { return join(this.dir, `lima-${LIMA.version}`, 'bin', 'limactl') }
  private lima(args: string[], o: { line?: (t: string) => void; timeout?: number; send?: string } = {}) {
    const env = { ...this.o.env, LIMA_HOME: join(this.dir, 'linux') } as Record<string, string>
    return this.o.run(this.bin, ['--tty=false', ...args], { env, timeout: MINUTE, ...o, ...(this.ending ? { signal: this.ending.signal } : {}) })
  }
  /** What Lima calls it, such as Running or Stopped; null when it is not there. */
  private async status(): Promise<string | null> {
    if (!existsSync(this.bin)) return null
    const r = await this.lima(['list', '--format', '{{.Name}} {{.Status}}'])
    return /^house (\S+)$/m.exec(r.out)?.[1] ?? null
  }

  /** Fetches Lima once. Only the very file that is named here is ever run. */
  private async fetchLima(): Promise<void> {
    if (existsSync(this.bin)) return
    const r = await this.o.fetch(limaUrl(this.o.arch), { ...(this.ending ? { signal: this.ending.signal } : {}) })
    if (!r.ok || !r.body) throw new Error(`GitHub answers ${r.status}.`)
    const all = Number(r.headers.get('content-length')) || 0, parts: Uint8Array[] = []
    let size = 0, told = -1
    for await (const p of r.body as unknown as AsyncIterable<Uint8Array>) {
      parts.push(p); size += p.length
      const percent = all ? Math.floor(size / all * 100) : 0
      if (percent !== told) { told = percent; this.say({ line: `${percent}%` }) }
    }
    const file = Buffer.concat(parts)
    if (createHash('sha256').update(file).digest('hex') !== (this.o.sha256 ?? LIMA.sha256[this.o.arch])) throw new Error('What was fetched is not what it should be, so it was not used.')
    mkdirSync(this.dir, { recursive: true, mode: 0o700 })
    const at = mkdtempSync(join(this.dir, 'new-'))
    try {
      writeFileSync(join(at, 'lima.tar.gz'), file)
      mkdirSync(join(at, 'lima'))
      const t = await this.o.run('/usr/bin/tar', ['-xzf', join(at, 'lima.tar.gz'), '-C', join(at, 'lima')], { timeout: 5 * MINUTE })
      if (t.code !== 0) throw new Error(`It could not be unpacked: ${t.err}`)
      renameSync(join(at, 'lima'), join(this.dir, `lima-${LIMA.version}`))
    } finally { rmSync(at, { recursive: true, force: true }) }
  }

  private async work(): Promise<boolean> {
    this.ending = new AbortController()
    const last: string[] = []
    const line = (t: string) => { const x = t.trim(); if (!x) return; last.push(x); if (last.length > 40) last.shift(); this.say({ line: (/msg="((?:[^"\\]|\\.)*)"/.exec(x)?.[1] ?? x).replace(/^== /, '').slice(0, 200) }) }
    const fail = (words: string, why: Trouble['why'] = 'failed'): false => {
      this.say({ trouble: this.ending?.signal.aborted ? null : { why, words, ...(last.length ? { log: last.join('\n') } : {}) }, step: null, line: '', running: false })
      return false
    }
    let stage = ''
    try {
      this.say({ step: 'look', trouble: null, line: '' })
      let kept = this.o.kept.get()
      const hash = fingerprint(this.o.source)
      // all of it was taken away, as desktop/README.md says: a new one begins
      if (kept && !existsSync(this.dir)) kept = null
      try { this.say({ step: 'parts' }); await this.fetchLima() } catch (err) { if (last.length === 0) last.push((err as Error).message); return fail('The small Linux could not be fetched. Is this Mac on the internet?') }
      let is = await this.status()
      if (!is && kept?.hash) return fail('The Linux with the house in it is gone from ~/.evoflock. Nothing new was made in its place.')
      if (!kept) {
        const free = this.o.freePort ?? freePort
        // not in houses.json before the house is there: what broke off half way may still become one with Docker
        kept = { key: newKey(), port: await free(8480), boardPort: await free(8443), shared: false, way: 'linux' }
      }
      if (is !== 'Running') {
        this.say({ step: 'folders', line: '' })
        if (!is) {
          stage = mkdtempSync(join(tmpdir(), 'evoflock-'))
          writeFileSync(join(stage, 'house.yaml'), limaYaml(kept, this.o))
          const c = await this.lima(['create', '--name', NAME, join(stage, 'house.yaml')], { line, timeout: 30 * MINUTE })
          if (c.code !== 0) { await this.lima(['delete', '--force', NAME]); return fail(/no space left/i.test(c.err) ? 'The disk is full. The house needs about 5 GB.' : 'The small Linux could not be made.') }
          this.o.kept.set(kept)
        } else if (is !== 'Stopped') await this.lima(['stop', '--force', NAME], { timeout: 2 * MINUTE })
        const s = await this.lima(['start', NAME], { line, timeout: 20 * MINUTE })
        if (s.code !== 0) return fail('The small Linux does not start.')
        is = 'Running'
      }
      if (kept.hash !== hash) {
        this.say({ step: 'start', line: '' })
        stage ||= mkdtempSync(join(tmpdir(), 'evoflock-'))
        const tar = join(stage, 'evoflock.tar')
        // without the Mac's own notes on files, which would come out as files beside them
        const t = await this.o.run('/usr/bin/tar', ['-cf', tar, '--exclude', 'node_modules', '--exclude', 'test-results', '-C', this.o.source, ...PARTS], { env: { ...this.o.env, COPYFILE_DISABLE: '1' } as Record<string, string>, timeout: 5 * MINUTE })
        if (t.code !== 0) { line(t.err); return fail('The parts could not be laid out.') }
        const c = await this.lima(['copy', tar, `${NAME}:/tmp/evoflock.tar`], { line, timeout: 10 * MINUTE })
        if (c.code !== 0) return fail('The parts could not be brought into the small Linux.')
        const all = 'set -e; s=/var/tmp/evoflock-stage; rm -rf $s; mkdir -m 755 $s; tar -xf /tmp/evoflock.tar --no-same-owner -C $s; rm /tmp/evoflock.tar; exec bash $s/deploy/house/in-linux.sh $s "$1"'
        // the password is one that nobody knows: the person may choose their own in the first setup
        const r = await this.lima(['shell', '--workdir', '/', NAME, 'sudo', 'bash', '-c', all, 'sh', String(kept.boardPort)], { line, timeout: 60 * MINUTE, send: `${hashKey(newKey())}\n${hashKey(kept.key)}\n` })
        if (r.code !== 0) return fail(/^REFUSED: (.+)$/m.exec(`${r.out}\n${r.err}`)?.[1] ?? 'The installation did not come to its end. Press Try again: it goes on from what is there.')
        kept = { ...kept, hash }
        this.o.kept.set(kept)
      }
      this.say({ step: 'open', line: '' })
      for (let i = 0; i < 80; i++) {
        if (this.ending.signal.aborted) return fail('')
        if (await this.o.answers(`http://127.0.0.1:${kept.port}`)) { this.say({ step: 'ready', line: '', running: true }); return true }
        await this.wait(1500)
      }
      return fail('It was installed, but its page does not answer.')
    } catch (err) { return fail((err as Error).message) } finally { if (stage) rmSync(stage, { recursive: true, force: true }) }
  }
  async stop(): Promise<void> {
    const r = await this.lima(['stop', NAME], { timeout: 3 * MINUTE })
    if (r.code !== 0) throw new Error('The house could not be stopped.')
    this.say({ step: null, running: false })
  }
  /** Whether other computers of the network can reach it. Its Linux is started again for that. */
  async share(shared: boolean): Promise<boolean> {
    const k = this.o.kept.get()
    if (!k) throw new Error('There is no house on this computer.')
    if (k.shared === shared) return this.up()
    const change = async (to: Kept) => {
      if (await this.status() === 'Running') await this.lima(['stop', NAME], { timeout: 3 * MINUTE })
      const r = await this.lima(['edit', NAME, '--set', `.portForwards = ${JSON.stringify(forwards(to))}`])
      if (r.code === 0) this.o.kept.set(to)
      return r.code === 0
    }
    const ok = await change({ ...k, shared }) && await this.up()
    if (!ok) { await change(k); void this.up() }
    return ok
  }
}
