// Another computer: the app goes there over SSH and puts Evoflock on it (deploy/from-app.sh), as a house of its own or as a place
// where creatures of a house live. SSH is spoken by the app itself, so that a password can be typed in its window.
import { createHash } from 'node:crypto'
import { spawn } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { connect } from 'node:net'
import { join } from 'node:path'
import { PassThrough } from 'node:stream'
import { Client, type ClientChannel, type ConnectConfig } from 'ssh2'
import { PARTS } from './here.ts'

export type There = { host: string; port: number; user: string }
/** A house runs there that this app did not put there. Nothing was changed. */
export class AlreadyThere extends Error {
  readonly port: number
  /** whether the app can bring it up to date from now on */
  readonly can: boolean
  constructor(port: number, can: boolean) { super('Evoflock already runs there.'); this.port = port; this.can = can }
}
/** Asks the person whether the computer that answers is the one they mean, by the fingerprint of its key. */
export type Trust = { known(at: string): string | null; keep(at: string, print: string): void; ask(at: string, print: string): Promise<boolean> }
export type Wish = { mode: 'observatory'; passwordHash: string; keyHash: string; /** also one that was put there in another way */ take?: boolean } | { mode: 'host-agent'; observatory: string; code: () => Promise<string> }
export type OtherStep = 'reach' | 'check' | 'copy' | 'install'
export type Told = { step(s: OtherStep): void; line(text: string): void }

/** "me@pi.local", "pi.local:2222" or "ssh me@pi.local", and the name typed beside it. */
export function thereFrom(typed: string, user: string): There {
  const m = /^(?:ssh:\/\/|ssh\s+)?(?:([^\s@]+)@)?(\[[0-9a-f:]+\]|[^\s@:/]+)(?::(\d{1,5}))?\/?$/i.exec(typed.trim())
  if (!m) throw new Error('Type the computer’s address, such as pi.local or 192.168.1.20.')
  const name = user.trim() || m[1] || ''
  if (!/^[a-z_][\w.-]*\$?$/i.test(name)) throw new Error('Type the name you log in with there.')
  const port = m[3] ? Number(m[3]) : 22
  if (port < 1 || port > 65_535) throw new Error('That port can’t be right.')
  return { host: m[2]!.replace(/^\[|\]$/g, ''), port, user: name }
}
export const nameOf = (t: There) => (t.port === 22 ? t.host : `${t.host}:${t.port}`)
export const print = (key: Buffer) => `SHA256:${createHash('sha256').update(key).digest('base64').replace(/=+$/, '')}`

/** Keys of the person that open without a password of their own. */
function ownKeys(home: string): string[] {
  return ['id_ed25519', 'id_ecdsa', 'id_rsa'].map((n) => join(home, '.ssh', n)).filter(existsSync).flatMap((f) => { try { const k = readFileSync(f, 'utf8'); return [k] } catch { return [] } })
}

/** What a Linux says of itself, checked before anything is copied. */
export function unfitThere(said: string): string | null {
  const v = Object.fromEntries(said.split('\n').flatMap((l) => { const i = l.indexOf('='); return i > 0 ? [[l.slice(0, i), l.slice(i + 1).trim()]] : [] }))
  if (v.system !== 'Linux') return `That computer runs ${v.system === 'Darwin' ? 'macOS' : v.system || 'something else'}. Evoflock can be put on Linux from here. On a Mac or on Windows, install this app there.`
  if (!/^(x86_64|aarch64|arm64)$/.test(v.kind ?? '')) return 'That computer has a 32-bit system. Evoflock needs a 64-bit one, such as Raspberry Pi OS (64-bit).'
  if (v.apt !== 'yes' || v.systemd !== 'yes') return 'Evoflock can be put on Debian, Ubuntu, Raspberry Pi OS and systems made from them. This is another one.'
  if (v.sudo !== 'yes' && v.uid !== '0') return 'There is no sudo on that computer. Log in as root, or install sudo there.'
  if (Number(v.memory) < 900_000) return 'That computer has less than 1 GB of memory, which is too little.'
  if (Number(v.disk) < 4_000_000) return 'That computer has less than 4 GB free on its disk, which is too little.'
  return null
}
const LOOK = `echo "system=$(uname -s)"; echo "kind=$(uname -m)"; echo "uid=$(id -u)"; command -v apt-get >/dev/null && echo apt=yes; [ -d /run/systemd/system ] && echo systemd=yes; command -v sudo >/dev/null && echo sudo=yes; echo "memory=$(awk '/MemTotal/{print $2}' /proc/meminfo)"; echo "disk=$(df -Pk /var | awk 'NR==2{print $4}')"; sudo -n true 2>/dev/null && echo free=yes; true`

const plainly = (err: Error & { level?: string; code?: string }, t: There): Error => {
  if (err.level === 'client-authentication') return new Error('The name or the password is wrong there.')
  if (err.level === 'refused') return err
  if (err.code === 'ENOTFOUND' || err.code === 'EAI_AGAIN') return new Error(`There is no computer named ${t.host} in your network.`)
  if (err.code === 'ECONNREFUSED') return new Error(`${t.host} is there, but does not let anybody in over SSH. Turn SSH on there. On a Raspberry Pi it is in the settings, under Interfaces.`)
  if (err.level === 'client-timeout' || err.code === 'ETIMEDOUT' || err.code === 'EHOSTUNREACH' || err.code === 'ENETUNREACH') return new Error(`${t.host} does not answer. Is it on, and in the same network?`)
  return new Error(`${t.host} could not be reached: ${err.message}`)
}

export class Other {
  private readonly client = new Client()
  private readonly there: There
  private readonly password: string
  /** the address of this computer by which it was reached */
  from: string | undefined
  private constructor(there: There, password: string) { this.there = there; this.password = password }

  static connect(t: There, password: string, trust: Trust, o: { home: string; agent?: string }): Promise<Other> {
    const it = new Other(t, password), at = nameOf(t)
    return new Promise((resolve, reject) => {
      let refused: Error | null = null
      const keys = ownKeys(o.home)
      // first what the person has set up for themselves, then the password
      const ways: ({ type: 'agent'; username: string; agent: string } | { type: 'publickey'; username: string; key: string } | { type: 'password'; username: string; password: string })[] = [
        ...(o.agent ? [{ type: 'agent' as const, username: t.user, agent: o.agent }] : []),
        ...keys.map((key) => ({ type: 'publickey' as const, username: t.user, key })),
        ...(password ? [{ type: 'password' as const, username: t.user, password }] : []),
      ]
      let next = 0
      const sock = connect({ host: t.host, port: t.port })
      sock.once('connect', () => { it.from = sock.localAddress })
      // the system may wait for minutes before it gives up
      const slow = setTimeout(() => sock.destroy(Object.assign(new Error('timed out'), { code: 'ETIMEDOUT' })), 15_000)
      sock.once('close', () => clearTimeout(slow)).once('connect', () => clearTimeout(slow))
      const config: ConnectConfig = {
        sock, username: t.user, readyTimeout: 120_000, keepaliveInterval: 15_000, keepaliveCountMax: 8, tryKeyboard: false,
        // the person may need a while to compare a fingerprint: readyTimeout has room for it
        hostVerifier: (key: Buffer, done: (ok: boolean) => void) => {
          const now = print(key), was = trust.known(at)
          if (was === now) return done(true)
          if (was) { refused = Object.assign(new Error(`${at} has another key than the last time (${now}). Somebody else may be answering in its place, or it was installed anew. Nothing was sent to it.`), { level: 'refused' }); return done(false) }
          trust.ask(at, now).then((yes) => { if (yes) trust.keep(at, now); else refused = Object.assign(new Error('Nothing was sent to it.'), { level: 'refused' }); done(yes) }, () => done(false))
        },
        authHandler: ((_left: unknown, _partial: unknown, go: (way: unknown) => void) => {
          // a key with a password of its own can't be read here: the next way is tried
          go(ways[next++] ?? false)
        }) as unknown as ConnectConfig['authHandler'],
      }
      it.client.once('ready', () => { it.client.on('error', () => { /* each command tells that it broke off */ }); resolve(it) })
      it.client.once('error', (err) => { it.client.end(); reject(plainly(refused ?? err, t)) })
      try { it.client.connect(config) } catch (err) { reject(plainly(err as Error, t)) }
    })
  }
  end(): void { this.client.end() }

  /** Runs a command to its end; `send` is written to it, or a stream is. */
  private run(command: string, o: { send?: string | NodeJS.ReadableStream; /** what is written when it says `at` on a line */ later?: { at: string; text: () => Promise<string> }; line?: (t: string) => void } = {}): Promise<{ code: number; out: string }> {
    return new Promise((resolve, reject) => {
      this.client.exec(command, (err: Error | undefined, ch: ClientChannel) => {
        if (err) return reject(err)
        let out = '', rest = '', code: number | null = null, later = o.later
        const hear = (b: Buffer) => {
          const t = b.toString('utf8')
          out = (out + t).slice(-200_000)
          const lines = (rest + t).split(/\r?\n|\r/)
          rest = lines.pop()!
          for (const x of lines.map((l) => l.trim()).filter(Boolean)) {
            o.line?.(x)
            if (x !== later?.at) continue
            const { text } = later
            later = undefined
            text().then((w) => ch.end(w), () => ch.end())
          }
        }
        ch.on('data', hear)
        ch.stderr.on('data', hear)
        ch.on('exit', (c: number | null) => { code = c })
        ch.on('close', () => (code === null ? reject(new Error('The connection broke off. What was begun there may go on. Try again in some minutes.')) : resolve({ code, out })))
        ch.on('error', () => { /* close comes next */ })
        if (typeof o.send === 'object') o.send.pipe(ch)
        else if (o.later) ch.write(o.send ?? '')
        else ch.end(o.send ?? '')
      })
    })
  }

  /** Copies `source` there and runs from-app.sh. Throws in plain words. */
  async install(source: string, wish: Wish, told: Told): Promise<void> {
    told.step('check')
    const said = (await this.run(LOOK)).out
    const no = unfitThere(said)
    if (no) throw new Error(no)
    const root = /^uid=0$/m.test(said), free = root || /^free=yes$/m.test(said)
    if (!free) {
      if (!this.password) throw new Error('Your key opens that computer, but installing needs your password there too. Type it above.')
      if ((await this.run(`sudo -S -p '' -k true`, { send: `${this.password}\n` })).code !== 0) throw new Error(`${this.there.user} may not install programs there, or sudo has another password.`)
    }
    told.step('copy')
    const stage = (await this.run('d=$(mktemp -d /tmp/evoflock-XXXXXXXX) && chmod 755 "$d" && echo "$d"')).out.trim().split('\n').at(-1)!
    if (!/^\/tmp\/evoflock-\w{8}$/.test(stage)) throw new Error('Nothing can be written to /tmp there.')
    try {
      await this.copy(source, stage)
      told.step('install')
      const hashes = wish.mode === 'observatory' ? `${wish.passwordHash}\n${wish.keyHash}\n` : ''
      // a code is good for ten minutes, and all before it may take longer: it is made when it is asked for
      const later = wish.mode === 'host-agent' ? { at: '== code', text: async () => `${await wish.code()}\n` } : undefined
      const args = wish.mode === 'observatory' ? `observatory${wish.take ? ' take' : ''}` : `host-agent '${new URL(wish.observatory).origin}'`
      const script = `bash ${stage}/deploy/from-app.sh ${stage} ${args}`
      // sudo reads the first line of what it is sent, and the script the ones after it
      const r = await this.run(root ? script : free ? `sudo -n ${script}` : `sudo -S -p '' -k ${script}`, { send: `${free ? '' : `${this.password}\n`}${hashes}`, line: told.line, ...(later ? { later } : {}) })
      const there = /^THERE: (\d{1,5}) (yes|no)$/m.exec(r.out)
      if (r.code !== 0 && there) throw new AlreadyThere(Number(there[1]), there[2] === 'yes')
      if (r.code !== 0) throw new Error(/^REFUSED: (.+)$/m.exec(r.out)?.[1] ?? 'It did not work on that computer. The last lines say why.')
    } finally { await this.run(`rm -rf ${stage}`).catch(() => { /* /tmp is emptied at its next start */ }) }
  }

  private async copy(source: string, stage: string): Promise<void> {
    // every system has tar: Windows since version 10
    const tar = spawn(process.platform === 'win32' ? join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe') : 'tar', ['-cf', '-', '--exclude', 'node_modules', '--exclude', 'test-results', '-C', source, ...PARTS], { stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, COPYFILE_DISABLE: '1' }, windowsHide: true })
    // held from its first byte: what a program wrote before anybody listened is lost when it ends
    const files = tar.stdout.pipe(new PassThrough())
    let ended: number | null = null
    const done = new Promise<void>((resolve, reject) => { tar.on('error', reject); tar.on('close', (c) => { ended = c; resolve() }) })
    done.catch(() => { /* told below */ })
    const r = await this.run(`tar -xf - --no-same-owner -C ${stage}`, { send: files })
    await done
    if (ended !== 0 || r.code !== 0) throw new Error('The files could not be copied there. Is its disk full?')
  }
}
