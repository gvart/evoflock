// The house on this very computer: found, built, started and brought up to date by the app, in one container with one volume
// (deploy/house/house-entry.sh). Everything of it goes through the `docker` command, which Docker Desktop, OrbStack, Colima
// and Docker on Linux all have. Creatures need Linux, so on Windows and Mac one of those brings it along.
import { createHash, randomBytes, scryptSync } from 'node:crypto'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { delimiter, dirname, join } from 'node:path'

/** Runs a program to its end. `line` is told each line it says. Never throws for an exit code; code null: it was not found or was stopped. */
export type Run = (cmd: string, args: string[], o?: { env?: Record<string, string>; line?: (text: string) => void; timeout?: number; signal?: AbortSignal; /** what it is told on stdin */ send?: string; /** and what once it says `at` on a line */ later?: { at: string; text: () => Promise<string> } }) => Promise<{ code: number | null; out: string; err: string }>
/** Why it can't run here, in one word: `missing` nothing that runs containers, `off` it does not run, `denied` this account may not
 *  use it, `kind` it can't hold a house, `failed` something else, in `words`. */
export type Trouble = { why: 'missing' | 'off' | 'denied' | 'kind' | 'failed'; words: string; /** the last lines that were said, for a person who wants to look */ log?: string }
export type Step = 'look' | 'parts' | 'start' | 'folders' | 'runtime' | 'bodies' | 'engine' | 'open' | 'ready'
export type Kept = { key: string; port: number; /** other computers can reach it */ shared: boolean; /** where paired computers reach its boards */ boardPort: number; /** without Docker: on the system itself (system.ts) or in a Linux of the app's own (linux.ts), and from what */ way?: 'system' | 'linux'; hash?: string; /** no house of its own, but a place of this one */ joined?: string }
export type HereState = { step: Step | null; trouble: Trouble | null; line: string; running: boolean }

export const NAME = 'evoflock', VOLUME = 'evoflock-house', LABEL = 'com.evoflock.house'
/** Another house that this computer joins, as a place where its agents live. `url` is where that house finds this computer; the
 *  code is good for ten minutes, so it is asked for when it is needed. */
export type Joining = { observatory: string; url: string; name: string; code: () => Promise<string> }
/** Where a place's agent listens inside, and the first port tried for it outside. */
export const AGENT = 8444
/** The app was called Wren up to 0.2.0. A house from then gets the new names at its next update; only its volume, with all who
 *  live there, keeps the old one, since Docker can't rename a volume. */
export const OLD = { name: 'wren', volume: 'wren-house', label: 'io.github.gvart.wren.house' }
/** Where `docker` is when the app was not started from a terminal, whose PATH it does not have. */
export function places(platform: NodeJS.Platform, env: Record<string, string | undefined>): string[] {
  const home = env.HOME ?? '', files = env.ProgramFiles ?? 'C:\\Program Files'
  const known = platform === 'win32' ? [`${files}\\Docker\\Docker\\resources\\bin`, `${files}\\Rancher Desktop\\resources\\resources\\win32\\bin`]
    : platform === 'darwin' ? ['/usr/local/bin', '/opt/homebrew/bin', `${home}/.orbstack/bin`, `${home}/.docker/bin`, `${home}/.rd/bin`, '/Applications/Docker.app/Contents/Resources/bin', '/Applications/OrbStack.app/Contents/MacOS/xbin']
      : ['/usr/bin', '/usr/local/bin', '/snap/bin', `${home}/.docker/bin`]
  return [...(env.PATH ?? env.Path ?? '').split(delimiter).filter(Boolean), ...known]
}
export function findDocker(platform: NodeJS.Platform, env: Record<string, string | undefined>, there: (path: string) => boolean = existsSync): string | null {
  return places(platform, env).map((d) => join(d, platform === 'win32' ? 'docker.exe' : 'docker')).find(there) ?? null
}
/** The same as hashPassword of keeper/src/web.ts, which checks it. */
export function hashKey(key: string): string {
  const salt = randomBytes(16)
  return `scrypt$${salt.toString('hex')}$${scryptSync(key, salt, 64).toString('hex')}`
}
export const newKey = () => randomBytes(24).toString('base64url')
/** One number for all that a house is built from: another one means that it must be built again. */
export function fingerprint(dir: string): string {
  const h = createHash('sha256')
  const walk = (at: string) => {
    for (const e of readdirSync(join(dir, at), { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
      if (e.name === 'node_modules' || e.name === 'test' || e.name === 'test-results') continue
      const path = at ? `${at}/${e.name}` : e.name
      if (e.isDirectory()) walk(path)
      else if (e.isFile()) h.update(`${path}\0`).update(readFileSync(join(dir, path))).update('\0')
    }
  }
  for (const part of PARTS) { h.update(part); walk(part) }
  return h.digest('hex').slice(0, 16)
}
/** The folders of the repository a house is made from; package.json packs them, without tests. */
export const PARTS = ['deploy', 'engine', 'keeper']

export function troubleFrom(err: string, platform: NodeJS.Platform): Trouble {
  if (/permission denied/i.test(err)) return { why: 'denied', words: platform === 'linux' ? 'Your account may not use Docker yet. Run “sudo usermod -aG docker $USER” in a terminal, then log out and in again.' : 'Docker refuses this account.', log: err }
  return { why: 'off', words: 'Docker is here, but it is not running.', log: err }
}
/** What an update needs on Docker's disk, in KB. */
const ROOM = 5_000_000
const buildTrouble = (err: string): string => /no space left/i.test(err) ? 'The disk is full. The house needs about 5 GB.'
  : /no such host|name resolution|resolve host|i\/o timeout|network is unreachable|EAI_AGAIN|connection (refused|reset)|TLS handshake/i.test(err) ? 'The parts could not be fetched. Is this computer on the internet?'
    : 'Docker could not put the parts together. What it said is below.'
/** What `docker info` says of itself: null when a house can live there. */
export function unfit(info: { OSType?: string; MemTotal?: number; SecurityOptions?: string[] }): Trouble | null {
  if (info.OSType && info.OSType !== 'linux') return { why: 'kind', words: 'Docker is set to Windows containers. Press its picture in the bar and choose “Switch to Linux containers”.' }
  if (info.SecurityOptions?.some((x) => /rootless/.test(x))) return { why: 'kind', words: 'This is a rootless Docker. The house needs one that runs as a service of the system.' }
  if ((info.MemTotal ?? Infinity) < 1.8e9) return { why: 'kind', words: 'Docker may use less than 2 GB of memory here. Give it 4 GB or more in its settings, under Resources.' }
  return null
}
/** `house`: with a page of its own. `place`: for agents of a house elsewhere. Beside each other, so neither can harm the other. */
export type As = 'house' | 'place'
export const containerOf = (as: As) => (as === 'house' ? NAME : `${NAME}-place`)
export function runArgs(k: Kept, o: { image: string; volume: string; hash: string; timeZone: string; passwordHash: string; keyHash: string; /** of the computer the app runs on */ platform?: NodeJS.Platform }): string[] {
  const at = k.shared ? '0.0.0.0' : '127.0.0.1', name = containerOf(k.joined ? 'place' : 'house')
  return [
    'run', '-d', '--name', name, '--privileged', '--restart', 'unless-stopped', '--stop-timeout', '60', '--tmpfs', '/run', '--hostname', name,
    '--label', `${LABEL}=${seal(k, o.hash)}`, '--log-opt', 'max-size=10m', '--log-opt', 'max-file=3',
    '-v', `${o.volume}:/house`, ...(k.joined ? ['-p', `0.0.0.0:${k.port}:${AGENT}`, '-e', 'EVOFLOCK_AS=place']
      : ['-p', `${at}:${k.port}:8080`, ...(k.shared ? ['-p', `0.0.0.0:${k.boardPort}:${k.boardPort}`] : []), '-e', `BOARD_FED_PORT=${k.boardPort}`]),
    '--add-host', 'host.docker.internal:host-gateway', '-e', 'AROUND_HOST=host.docker.internal',
    // the closed box for programs of extensions was never tried in a home on Windows: off there until it was, and the home says why
    ...(o.platform === 'win32' ? ['-e', 'EXTENSION_PROGRAMS=untried'] : []),
    '-e', `TZ=${o.timeZone}`, ...(k.joined ? [] : ['-e', `WEB_PASSWORD_HASH=${o.passwordHash}`, '-e', `WEB_APP_KEY_HASH=${o.keyHash}`]), o.image,
  ]
}
/** What a container was made with. Another one is made when this changes. */
export const seal = (k: Kept, hash: string) => [hash, k.port, k.shared ? `shared-${k.boardPort}` : 'alone', createHash('sha256').update(k.key).digest('hex').slice(0, 12)].join('.')

const free = (port: number, host: string) => new Promise<boolean>((resolve) => {
  const s = createServer().once('error', () => resolve(false))
  s.listen({ port, host, exclusive: true }, () => s.close(() => resolve(true)))
})
/** The first free port from `from` on. */
export async function freePort(from: number, isFree = free): Promise<number> {
  for (let p = from; p < from + 200; p++) if (await isFree(p, '0.0.0.0')) return p
  throw new Error('no free port on this computer')
}

export type HereOptions = {
  run: Run
  platform: NodeJS.Platform
  env: Record<string, string | undefined>
  /** the folder with PARTS */
  source: string
  timeZone: string
  kept: { get(): Kept | null; set(k: Kept): void }
  changed(): void
  exists?: (path: string) => boolean
  freePort?: typeof freePort
  /** whether the page answers there */
  answers(origin: string): Promise<boolean>
  wait?: (ms: number) => Promise<void>
  as?: As
}
const STEPS: Step[] = ['folders', 'runtime', 'bodies', 'engine', 'open', 'ready']
const MINUTE = 60_000

export class Here {
  state: HereState = { step: null, trouble: null, line: '', running: false }
  private readonly o: HereOptions
  private busy: Promise<boolean> | null = null
  private ending: AbortController | null = null
  private readonly name: string
  private readonly isHouse: boolean
  constructor(o: HereOptions) { this.o = o; this.isHouse = o.as !== 'place'; this.name = containerOf(o.as ?? 'house') }

  private say(s: Partial<HereState>): void { this.state = { ...this.state, ...s }; this.o.changed() }
  private wait(ms: number) { return (this.o.wait ?? ((t) => new Promise((r) => setTimeout(r, t))))(ms) }
  get origin(): string | null { const k = this.o.kept.get(); return k && `http://127.0.0.1:${k.port}` }

  private docker(args: string[], { env: more, ...o }: Omit<NonNullable<Parameters<Run>[2]>, 'signal'> = {}) {
    const bin = findDocker(this.o.platform, this.o.env, this.o.exists)
    if (!bin) return Promise.resolve({ code: null, out: '', err: 'missing' })
    // beside it are the helpers it needs, such as the one that keeps its logins
    const env = { ...this.o.env, ...more, PATH: [dirname(bin), ...places(this.o.platform, this.o.env)].join(delimiter) } as Record<string, string>
    return this.o.run(bin, args, { env, timeout: MINUTE, ...o, ...(this.ending ? { signal: this.ending.signal } : {}) })
  }
  /** Whether a house can live here now. */
  async look(): Promise<Trouble | null> {
    if (!findDocker(this.o.platform, this.o.env, this.o.exists)) return { why: 'missing', words: this.o.platform === 'linux' ? 'Docker is not installed here.' : 'Creatures need a small Linux to live in, and Docker brings it.' }
    const r = await this.docker(['info', '--format', '{{json .}}'], { timeout: 30_000 })
    let info: Record<string, unknown> = {}
    try { info = JSON.parse(r.out) } catch { /* it said no such thing: the words below tell */ }
    const errors = [r.err, ...(Array.isArray(info.ServerErrors) ? info.ServerErrors : [])].join('\n').trim()
    if (r.code !== 0 || !info.OSType) return troubleFrom(errors, this.o.platform)
    return unfit(info)
  }
  /** Starts whatever runs containers here, and waits until it answers. */
  private async wakeDocker(): Promise<Trouble | null> {
    const there = this.o.exists ?? existsSync
    const app = (name: string) => [`/Applications/${name}.app`, `${this.o.env.HOME}/Applications/${name}.app`].some(there)
    if (this.o.platform === 'darwin') {
      const used = (await this.docker(['context', 'show'], { timeout: 30_000 })).out.trim()
      const profile = /^colima(?:-([\w.-]+))?$/.exec(used)
      // Colima that is in use comes before a Docker Desktop that is only installed
      const name = profile ? undefined : ['OrbStack', 'Docker', 'Rancher Desktop'].find(app)
      if (name) await this.o.run('/usr/bin/open', ['-g', '-a', name], { timeout: MINUTE })
      else {
        const colima = places('darwin', this.o.env).map((d) => join(d, 'colima')).find(there)
        if (!colima) return { why: 'off', words: 'Docker does not answer. Start the program that you use for it, then press Try again.' }
        await this.o.run(colima, ['start', ...(profile?.[1] ? [profile[1]] : [])], { timeout: 5 * MINUTE, env: { ...this.o.env, PATH: places('darwin', this.o.env).join(delimiter) } as Record<string, string> })
      }
    } else if (this.o.platform === 'win32') await this.docker(['desktop', 'start', '--detach'], { timeout: MINUTE })
    else return { why: 'off', words: 'Docker is here, but it is not running. Run “sudo systemctl start docker” in a terminal, then press Try again.' }
    for (let i = 0; i < 60; i++) {
      const t = await this.look()
      if (t?.why !== 'off') return t
      await this.wait(2000)
    }
    return { why: 'off', words: 'Docker was started, but it does not answer. Open it and see what it says, then press Try again.' }
  }

  /** The container, as it is: null when there is none. */
  private async container(name = this.name, label = LABEL): Promise<{ running: boolean; seal: string } | null> {
    const r = await this.docker(['container', 'inspect', '--format', `{{.State.Running}} {{index .Config.Labels "${label}"}}`, name])
    const m = /^(true|false) (\S*)$/m.exec(r.out)
    return r.code === 0 && m ? { running: m[1] === 'true', seal: m[2]! } : null
  }
  /** Whether a house was made here with Docker, also one that this app does not know of. */
  async hasHouse(): Promise<boolean> {
    if ((await this.container())?.seal || (await this.container(OLD.name, OLD.label))?.seal) return true
    for (const v of [VOLUME, OLD.volume]) if ((await this.docker(['volume', 'inspect', '--format', 'ok', v])).code === 0) return true
    return false
  }
  /** Whether a house is here that was made from other parts than this app has: up() then brings it up to date. */
  async isOld(): Promise<boolean> { const is = await this.container(); return !!is?.seal && is.seal.split('.')[0] !== fingerprint(this.o.source) }
  async isRunning(): Promise<boolean> { return (await this.container())?.running === true }

  /** Builds and starts what is not there yet, and brings an older house up to date. True when its page answers. A second call
   *  while it works waits for the first. */
  up(join?: Joining): Promise<boolean> {
    return (this.busy ??= this.work(join).finally(() => { this.busy = null; this.ending = null }))
  }
  get working(): boolean { return this.busy !== null }
  /** Ends what `up` is doing. Nothing that is there already is lost. */
  cancel(): void { this.ending?.abort() }

  private async work(joining?: Joining): Promise<boolean> {
    this.ending = new AbortController()
    this.say({ step: 'look', trouble: null, line: '' })
    const last: string[] = []
    const line = (t: string) => { const x = t.trim(); if (!x) return; last.push(x); if (last.length > 40) last.shift(); this.say({ line: x.slice(0, 200) }) }
    const fail = (trouble: Trouble): false => {
      this.say({ trouble: this.ending?.signal.aborted ? null : { ...trouble, ...(trouble.log || !last.length ? {} : { log: last.join('\n') }) }, step: null, line: '', running: false })
      return false
    }
    try {
      let t = await this.look()
      if (t?.why === 'off') t = await this.wakeDocker()
      if (t) return fail(t)
      let kept = this.o.kept.get()
      const hash = fingerprint(this.o.source), image = `${NAME}-house:${hash}`
      const is = await this.container()
      if (is && !is.seal) return fail({ why: 'failed', words: `There is another container named “${this.name}” here. Rename it or remove it, then press Try again.` })
      if (!kept && !this.isHouse) {
        if (!joining) return fail({ why: 'failed', words: 'This computer belongs to no house yet.' })
        kept = { key: '', port: await (this.o.freePort ?? freePort)(AGENT), shared: true, boardPort: 8443, joined: joining.observatory }
        this.o.kept.set(kept)
      }
      if (!kept) {
        // the port of its boards is told to other computers when they are paired, so it stays
        const port = await (this.o.freePort ?? freePort)(8480)
        kept = { key: newKey(), port, shared: false, boardPort: await (this.o.freePort ?? freePort)(8443) }
        this.o.kept.set(kept)
      }
      if (is?.seal !== seal(kept, hash)) {
        this.say({ step: 'parts', line: '' })
        if ((await this.docker(['image', 'inspect', '--format', 'ok', image])).code !== 0) {
          // Docker's own disk, on which the new parts stand beside the ones from before. A house that is stopped can't say it
          const free = is?.running ? Number(/^\S+ +\d+ +\d+ +(\d+) /m.exec((await this.docker(['exec', this.name, 'df', '-Pk', '/house'], { timeout: 30_000 })).out)?.[1] ?? NaN) : NaN
          if (free < ROOM) return fail({ why: 'failed', words: `Docker’s disk has only ${(free / 1e6).toFixed(1)} GB free, and an update needs ${ROOM / 1e6} GB. Make some room on it, or give Docker a larger disk in its settings, then press Try again. Nothing was changed.` })
          // the one that lives here goes on meanwhile
          // Docker's newer builder is a part of its own, which Colima does not bring and a removed Docker Desktop leaves broken
          const newer = (await this.docker(['buildx', 'version'], { timeout: 30_000 })).code === 0
          const b = await this.docker(['build', ...(newer ? ['--load', '--progress=plain'] : []), '--target', 'house', '-f', join(this.o.source, 'deploy', 'container', 'Observatory.Containerfile'), '-t', image, this.o.source], { line, timeout: 60 * MINUTE, ...(newer ? {} : { env: { DOCKER_BUILDKIT: '0' } }) })
          if (b.code !== 0) return fail({ why: 'failed', words: buildTrouble(b.err) })
        }
        this.say({ step: 'start', line: '' })
        const v = this.isHouse ? await this.docker(['volume', 'inspect', '--format', 'ok', OLD.volume]) : { code: 1, err: 'no such volume' }
        // in doubt nothing is started: an empty house would look as if everybody were gone
        if (v.code !== 0 && !/no such volume/i.test(v.err)) { line(v.err); return fail({ why: 'failed', words: 'Docker does not say where the house is kept.' }) }
        const volume = v.code === 0 ? OLD.volume : this.isHouse ? VOLUME : this.name
        for (const [name, c] of [[this.name, is], ...(this.isHouse ? [[OLD.name, await this.container(OLD.name, OLD.label)] as const] : [])] as const) {
          if (!c?.seal) continue
          if (c.running) await this.docker(['stop', name], { timeout: 2 * MINUTE })
          await this.docker(['rm', '-f', name])
        }
        const r = await this.docker(runArgs(kept, { image, volume, hash, timeZone: this.o.timeZone, passwordHash: hashKey(newKey()), keyHash: hashKey(kept.key), platform: this.o.platform }), { timeout: 2 * MINUTE })
        if (r.code !== 0) {
          await this.docker(['rm', '-f', this.name])
          line(r.err)
          return fail({ why: 'failed', words: /port is already allocated|address already in use/i.test(r.err) ? `Another program uses the port ${kept.port}. Close it, then press Try again.` : 'The house does not start.' })
        }
      } else if (!is.running) {
        this.say({ step: 'start', line: '' })
        const r = await this.docker(['start', this.name], { timeout: 2 * MINUTE })
        if (r.code !== 0) { line(r.err); return fail({ why: 'failed', words: 'The house does not start.' }) }
      }
      if (!await this.opens(kept, line)) return fail({ why: 'failed', words: 'The house was started, but something in it does not work.' })
      if (joining) {
        const p = await this.docker(['exec', '-i', this.name, 'observatory-entry', 'pair', new URL(joining.observatory).origin, `https://${joining.url}:${kept.port}`, joining.name], { line, timeout: 2 * MINUTE, send: `${await joining.code()}\n` })
        if (p.code !== 0) return fail({ why: 'failed', words: 'The house did not take this computer in.' })
        // its agent shows itself to that house from its next start on
        await this.docker(['restart', this.name], { timeout: 3 * MINUTE })
        if (!await this.opens(kept, line)) return fail({ why: 'failed', words: 'It was started, but something in it does not work.' })
        this.o.kept.set({ ...kept, hash, joined: joining.observatory })
      }
      this.say({ step: 'ready', line: '', running: true })
      void this.tidy(image)
      return true
    } catch (err) { return fail({ why: 'failed', words: (err as Error).message }) }
  }

  /** Follows the first start by what the house says, until its page answers. */
  private async opens(kept: Kept, line: (t: string) => void): Promise<boolean> {
    let since = '', restarts = 0
    for (let i = 0; i < 1800; i++) {
      if (this.ending?.signal.aborted) return false
      if (this.isHouse && await this.o.answers(`http://127.0.0.1:${kept.port}`)) return true
      const c = await this.docker(['container', 'inspect', '--format', '{{.State.Running}} {{.RestartCount}} {{.State.StartedAt}}', this.name])
      const [running, count, started] = c.out.trim().split(' ')
      // it is started again by itself; one that ends over and over will not get better
      restarts = Math.max(restarts, Number(count) || 0)
      if (c.code !== 0 || restarts >= 3 || (running !== 'true' && i > 5)) { await this.docker(['logs', '--tail', '30', this.name], { line }); await this.docker(['stop', this.name], { timeout: 2 * MINUTE }); return false }
      if (started) since = started
      const said = await this.docker(['logs', ...(since ? ['--since', since] : []), '--tail', '400', this.name])
      const lines = `${said.out}\n${said.err}`.split('\n').map((x) => x.trim()).filter(Boolean)
      const step: Step | undefined = lines.flatMap((x) => { const m = /^== (\w+)$/.exec(x); return m && STEPS.includes(m[1] as Step) ? [m[1] as Step] : [] }).at(-1)
      const now = lines.filter((x) => !x.startsWith('== ')).at(-1) ?? ''
      if (!this.isHouse && step === 'ready') return true
      // the step's own line may be cut off by --tail while much is said in it
      if (step && step !== 'ready') this.say({ step, line: now.slice(0, 200) })
      else if (now) this.say({ line: now.slice(0, 200) })
      await this.wait(1500)
    }
    return false
  }
  /** Images of earlier versions take room and are of no use. */
  private async tidy(image: string): Promise<void> {
    const r = await this.docker(['image', 'ls', '--format', '{{.Repository}}:{{.Tag}}', ...[NAME, OLD.name].flatMap((n) => ['--filter', `reference=${n}-house:*`])])
    for (const old of r.out.split('\n').map((x) => x.trim()).filter((x) => x && x !== image && [NAME, OLD.name].some((n) => x.startsWith(`${n}-house:`)))) await this.docker(['image', 'rm', old])
  }
  /** Stops it until somebody starts it again: those who live there sleep meanwhile. */
  async stop(): Promise<void> {
    const r = await this.docker(['stop', this.name], { timeout: 2 * MINUTE })
    if (r.code !== 0) throw new Error('It could not be stopped.')
    this.say({ step: null, running: false })
  }
  /** Whether other computers of the network can reach it. It is started again for that. */
  async share(shared: boolean): Promise<boolean> {
    const k = this.o.kept.get()
    if (!k || k.joined) throw new Error('There is no house on this computer.')
    if (k.shared !== shared) this.o.kept.set({ ...k, shared })
    const ok = await this.up()
    if (!ok && k.shared !== shared) this.o.kept.set(k)
    return ok
  }
}
