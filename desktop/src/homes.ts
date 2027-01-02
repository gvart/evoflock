// The houses this app set up itself: the one on this computer and those it put on others, with the keys by which it comes in.
import { spawn } from 'node:child_process'
import { chmodSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { connect } from 'node:net'
import { cpus, networkInterfaces, release, totalmem } from 'node:os'
import { dirname } from 'node:path'
import { findDocker, hashKey, Here, newKey, type HereOptions, type Kept, type Run } from './here.ts'
import { fitsLinux, InLinux } from './linux.ts'
import { fitsSystem, OnSystem } from './system.ts'
import { AlreadyThere, nameOf, Other, thereFrom, type OtherStep, type There, type Trust, type Wish } from './other.ts'

type File = { here: Kept | null; /** what is here for agents of a house elsewhere */ place: Kept | null; /** by origin */ keys: Record<string, string>; /** the keys of other computers, by address */ prints: Record<string, string> }
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const words = (v: unknown) => (isObj(v) ? Object.fromEntries(Object.entries(v).filter((e): e is [string, string] => typeof e[1] === 'string')) : {})
const port = (v: unknown): v is number => Number.isInteger(v) && (v as number) > 0 && (v as number) < 65_536

export type OtherHome = { origin: string; name: string; /** what stands under the name: the address without "http://" */ at: string; here: boolean }
/** The houses the app set up itself, but for the one it shows now: the one on this computer first, the others by name. */
export function otherHomes(current: string | null, here: string | null, origins: string[]): OtherHome[] {
  const at = (o: string) => o.replace(/^https?:\/\//, ''), name = (o: string) => { try { return new URL(o).hostname } catch { return at(o) } }
  const others = [...new Set(origins)].filter((o) => o !== here && o !== current).sort().map((o): OtherHome => ({ origin: o, name: name(o), at: at(o), here: false }))
  return [...(here !== null && here !== current ? [{ origin: here, name: 'This computer', at: at(here), here: true }] : []), ...others].slice(0, 6)
}
/** `houses.json` beside the app's settings. Only this account of the computer can read it, as the logins of a browser. */
export class HouseFile {
  private value: File = { here: null, place: null, keys: {}, prints: {} }
  private readonly path: string
  constructor(path: string) {
    this.path = path
    try {
      const v: unknown = JSON.parse(readFileSync(path, 'utf8'))
      if (isObj(v)) {
        const kept = (h: unknown): Kept | null => (isObj(h) && typeof h.key === 'string' && port(h.port) && port(h.boardPort) ? { key: h.key, port: h.port, boardPort: h.boardPort, shared: h.shared === true, ...(h.way === 'system' || h.way === 'linux' ? { way: h.way } : {}), ...(typeof h.hash === 'string' ? { hash: h.hash } : {}), ...(typeof h.joined === 'string' ? { joined: h.joined } : {}) } : null)
        this.value = { keys: words(v.keys), prints: words(v.prints), here: kept(v.here), place: kept(v.place) }
      }
    } catch { /* none was set up yet */ }
  }
  get now(): Readonly<File> { return this.value }
  set(patch: Partial<File>): void {
    this.value = { ...this.value, ...patch }
    mkdirSync(dirname(this.path), { recursive: true })
    writeFileSync(`${this.path}.tmp`, JSON.stringify(this.value, null, 2), { mode: 0o600 })
    chmodSync(`${this.path}.tmp`, 0o600)
    renameSync(`${this.path}.tmp`, this.path)
  }
}

/** How long the last words of a program that ended are waited for. */
const REST_MS = 2000
export const run: Run = (cmd, args, o = {}) => new Promise((resolve) => {
  let out = '', err = '', done = false
  const p = spawn(cmd, args, { env: o.env ?? process.env, stdio: [o.send === undefined && !o.later ? 'ignore' : 'pipe', 'pipe', 'pipe'], windowsHide: true, ...(o.signal ? { signal: o.signal } : {}), ...(o.timeout ? { timeout: o.timeout } : {}) })
  const end = (code: number | null) => { if (!done) { done = true; resolve({ code, out, err }) } }
  const hear = (keep: (t: string) => void) => { let rest = ''; return (b: Buffer) => { const t = b.toString('utf8'); keep(t); if (!o.line && !later) return; const l = (rest + t).split(/\r?\n/); rest = l.pop()!; l.forEach((x) => { o.line?.(x); told(x) }) } }
  let later = o.later
  const told = (x: string) => { if (x.trim() !== later?.at) return; const { text } = later; later = undefined; text().then((w) => p.stdin?.end(w), (e: Error) => { err += e.message; p.stdin?.end() }) }
  // one that ended already does not listen any more; its exit code tells
  p.stdin?.on('error', () => {})
  if (o.later) p.stdin?.write(o.send ?? '')
  else if (o.send !== undefined) p.stdin?.end(o.send)
  p.stdout!.on('data', hear((t) => { out = (out + t).slice(-1_000_000) }))
  p.stderr!.on('data', hear((t) => { err = (err + t).slice(-200_000) }))
  p.on('error', (e) => { err += e.message; end(null) })
  // what it started may live on and keep its output open, as Lima's own helpers do: then that never closes
  p.on('exit', (code) => { clearTimeout(hard); setTimeout(() => end(code), REST_MS).unref() })
  p.on('close', end)
  // one that does not listen to a friendly end is ended
  const hard = o.timeout ? setTimeout(() => p.kill('SIGKILL'), o.timeout + REST_MS * 5) : undefined
})

/** The address of this computer that others in its network can use: that by which it reached one of them, or its first. */
export function addressHere(by: string | undefined, all: ReturnType<typeof networkInterfaces> = networkInterfaces()): string | null {
  const v4 = by?.replace(/^::ffff:/, '')
  if (v4 && /^\d+(\.\d+){3}$/.test(v4) && !v4.startsWith('127.')) return v4
  return Object.values(all).flat().find((a) => a && a.family === 'IPv4' && !a.internal && !a.address.startsWith('169.254.'))?.address ?? null
}

/** The address of this computer by which it reaches the house, and so the one by which the house can reach it. */
export function addressTo(origin: string): Promise<string> {
  const u = new URL(origin)
  return new Promise((resolve, reject) => {
    const s = connect({ host: u.hostname.replace(/^\[|\]$/g, ''), port: Number(u.port) || (u.protocol === 'https:' ? 443 : 80), timeout: 10_000 })
    const no = () => { s.destroy(); reject(new Error('The house does not answer. Is it on, and in the same network?')) }
    s.once('connect', () => {
      const a = s.localAddress!.replace(/^::ffff:/, '')
      s.destroy()
      resolve(a.includes(':') ? `[${a.replace(/%.*/, '')}]` : a)
    }).once('error', no).once('timeout', no)
  })
}

export type OtherState = { working: boolean; mode: Wish['mode'] | null; name: string; step: OtherStep | 'share' | 'open' | 'done' | null; line: string; error: string; log: string; /** the person is asked whether this is the right computer */ ask: { at: string; print: string } | null; /** a house is there already: the address of its page, and whether the app can keep it up to date from now on */ already: { origin: string; can: boolean } | null }
const NOTHING: OtherState = { working: false, mode: null, name: '', step: null, line: '', error: '', log: '', ask: null, already: null }
export type Join = { address: string; user: string; password: string; take?: boolean }
const pageAt = (t: There, port: number) => new URL(`http://${t.host.includes(':') ? `[${t.host}]` : t.host}:${port}`).origin

type Parts = Pick<HereOptions, 'source' | 'timeZone' | 'changed' | 'answers'> & {
  file: string
  home: string
  /** a code by which a computer joins the house that is open */
  code(): Promise<string>
  /** the house that is open */
  origin(): string | null
}
export type Way = 'system' | 'linux' | 'docker'
/** How it can be made here without Docker, if it can. */
const without = (): 'system' | 'linux' | null => process.env.EVOFLOCK_WAY === 'docker' ? null
  : fitsSystem(process.platform, process.arch) ? 'system' : fitsLinux(process.platform, process.arch, release(), totalmem()) ? 'linux' : null
export class Homes {
  readonly file: HouseFile
  private readonly docker: Here
  private readonly system: OnSystem
  private readonly linux: InLinux
  /** what holds the agents of a house elsewhere on this computer */
  readonly place: InLinux | Here
  /** how a first house here is made; a house that is there keeps its way */
  private first: Way = without() ?? 'docker'
  other: OtherState = NOTHING
  private readonly p: Parts
  private answer: ((yes: boolean) => void) | null = null
  constructor(p: Parts) {
    this.p = p
    this.file = new HouseFile(p.file)
    const kept = { get: () => this.file.now.here, set: (here: Kept) => this.file.set({ here }) }
    this.docker = new Here({ ...p, run, platform: process.platform, env: process.env, kept })
    this.system = new OnSystem({ ...p, run, kept })
    const mac = { ...p, run, env: process.env, arch: process.arch, cpus: cpus().length, memory: totalmem(), fetch }
    this.linux = new InLinux({ ...mac, kept })
    const placed = { as: 'place' as const, kept: { get: () => this.file.now.place, set: (place: Kept) => this.file.set({ place }) } }
    const way = this.file.now.place ? this.file.now.place.way ?? 'docker' : without() === 'linux' ? 'linux' : 'docker'
    this.place = way === 'linux' ? new InLinux({ ...mac, ...placed }) : new Here({ ...p, run, platform: process.platform, env: process.env, ...placed })
  }
  get way(): Way { return this.file.now.here ? this.file.now.here.way ?? 'docker' : this.first }
  get here(): Here | OnSystem | InLinux { return this[this.way] }
  /** Makes, updates or starts the house on this computer: without Docker where that is possible and none with it is here. */
  async hereUp(wish?: 'docker'): Promise<boolean> {
    if (this.here.working) {
      if (!wish || this.way === wish || this.file.now.here) return this.here.up()
      this.here.cancel()
      await this.here.up()
    }
    const other = without(), is = this.file.now.here
    // one with Docker that never came to be, as with 0.4.0 where its builder was missing. In doubt it stays
    if (is && !is.way && other === 'linux' && await this.docker.look() === null && !await this.docker.hasHouse()) this.file.set({ here: null })
    if (!this.file.now.here) this.first = wish ?? (other && !await this.docker.hasHouse() ? other : 'docker')
    return this.here.up()
  }
  /** The other houses this app knows, for the moment when the one it shows does not answer. */
  known(current: string | null): OtherHome[] { return otherHomes(current, this.here.origin, Object.keys(this.file.now.keys)) }
  /** The key to a house that this app set up. */
  keyOf(origin: string): string | null { return origin === this.here.origin ? this.file.now.here!.key : this.file.now.keys[origin] ?? null }
  isHere(origin: string | null): boolean { return origin !== null && origin === this.here.origin }

  private tell(o: Partial<OtherState>): void { this.other = { ...this.other, ...o }; this.p.changed() }
  trust(yes: boolean): void { const a = this.answer; this.answer = null; this.tell({ ask: null }); a?.(yes) }
  /** Puts away what the last one said. */
  clear(): void { if (!this.other.working) this.tell(NOTHING) }

  /** Puts a house on another computer, and gives its address back. */
  build(j: Join): Promise<string> {
    return this.go(j, 'observatory', async (o, there) => {
      const key = newKey()
      const origin = pageAt(there, 8080)
      // the password is one that nobody knows: the person may choose their own in the first setup
      await o.install(this.p.source, { mode: 'observatory', passwordHash: hashKey(newKey()), keyHash: hashKey(key), ...(j.take ? { take: true } : {}) }, this.told())
      this.file.set({ keys: { ...this.file.now.keys, [origin]: key } })
      this.tell({ step: 'open', line: '' })
      for (let i = 0; i < 40; i++) { if (await this.p.answers(origin)) return origin; await new Promise((r) => setTimeout(r, 1500)) }
      throw new Error(`Evoflock was put on ${there.host}, but its page does not answer at ${origin}. A firewall there may be in the way.`)
    })
  }
  /** The address of the house that is open as other computers know it. One on this computer is opened to them first. */
  private async openFor(by: string | undefined, sharing: () => void): Promise<string> {
    const origin = this.p.origin()
    if (!origin) throw new Error('No house is open yet.')
    const url = new URL(origin)
    if (!/^(localhost|127\.|\[::1\])/.test(url.hostname)) return origin
    const address = addressHere(by)
    if (!address) throw new Error('This computer is in no network.')
    if (this.isHere(origin) && !this.file.now.here!.shared) {
      sharing()
      if (!await this.here.share(true)) throw new Error(this.here.state.trouble?.words ?? 'The house on this computer could not be opened for the other one.')
    }
    url.hostname = address
    return url.origin
  }
  get placeWay(): 'linux' | 'docker' { return this.place instanceof InLinux ? 'linux' : 'docker' }
  /** Whether to offer that at all. On Windows and Mac somebody without Docker is told what is missing; on Linux one command
   *  (install.sh --join) does the same without it. */
  get canPlace(): boolean { return this.placeWay === 'linux' || process.platform !== 'linux' || findDocker(process.platform, process.env) !== null }
  /** Makes this computer a place of the house that is open: its agents live here, in the app's small Linux or in Docker, and the house stays where it is. */
  async placeHere(name: string): Promise<void> {
    if (this.place.working) throw new Error('It is being set up already.')
    const observatory = await this.openFor(undefined, () => {}), url = await addressTo(observatory)
    if (!await this.place.up({ observatory, url, name, code: () => this.p.code() })) throw new Error(this.place.state.trouble?.words ?? 'That did not work.')
  }
  /** Starts it again or brings it up to date, when there is one. */
  async placeUp(): Promise<void> { if (this.file.now.place?.hash) await this.place.up() }

  /** Adds another computer to the house that is open: creatures can live on it. */
  join(j: Join): Promise<void> {
    return this.go(j, 'host-agent', async (o) => {
      const origin = await this.openFor(o.from, () => this.tell({ step: 'share', line: '' }))
      await o.install(this.p.source, { mode: 'host-agent', observatory: origin, code: () => this.p.code() }, this.told())
    })
  }

  private told() {
    const last: string[] = []
    return { step: (step: OtherStep) => this.tell({ step, line: '' }), line: (t: string) => { last.push(t); if (last.length > 30) last.shift(); this.tell({ line: t.replace(/^== /, '').slice(0, 200), log: last.join('\n') }) } }
  }
  private async go<T>(j: Join, mode: Wish['mode'], work: (o: Other, t: There) => Promise<T>): Promise<T> {
    if (this.other.working) throw new Error('One computer after the other: the last one is not done yet.')
    const there = thereFrom(j.address, j.user)
    this.other = { ...NOTHING, working: true, mode, name: nameOf(there), step: 'reach' }
    this.p.changed()
    const trust: Trust = {
      known: (at) => this.file.now.prints[at] ?? null,
      keep: (at, print) => this.file.set({ prints: { ...this.file.now.prints, [at]: print } }),
      ask: (at, print) => new Promise((resolve) => { this.answer = resolve; this.tell({ ask: { at, print } }) }),
    }
    let o: Other | null = null
    try {
      o = await Other.connect(there, j.password, trust, { home: this.p.home, ...(process.env.SSH_AUTH_SOCK ? { agent: process.env.SSH_AUTH_SOCK } : {}) })
      const r = await work(o, there)
      this.tell({ working: false, step: 'done', line: '', log: '' })
      return r
    } catch (err) {
      this.answer = null
      if (err instanceof AlreadyThere) this.tell({ working: false, step: null, line: '', log: '', ask: null, already: { origin: pageAt(there, err.port), can: err.can } })
      else this.tell({ working: false, step: null, error: (err as Error).message, ask: null })
      throw err
    } finally { o?.end() }
  }
}
