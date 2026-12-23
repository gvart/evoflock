import { execFile } from 'node:child_process'
import { createHash, randomInt } from 'node:crypto'
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { DatabaseSync } from 'node:sqlite'
import type { Now } from './clock.ts'
import type { Owner } from './creature-fs.ts'
import type { HelperEnv } from './helper.ts'
import { checkRel, homeLater, type CopyHead, type TreeEntry } from './home-files.ts'
import { canvasHeaders, canvasPath, canvasType } from './canvas-serve.ts'
import { readLives } from './lives.ts'

/** Copies of each creature's ~/canvas, one after each wake that changed it, and a still picture of each. They are kept
 *  beside its other data here, never in its home: <keeper data>/canvas/<version>/..., <version>.png and index.json. */
export const CANVAS_DIR = 'canvas'
export const MAX_COPY = 20 * 1024 * 1024
export const MAX_COPY_FILES = 500
export const MAX_COPIES = 200
export const MAX_COPIES_BYTES = 200 * 1024 * 1024
const PAGE = 'index.html'

export type Version = { id: string; at: number; size: number; files: number; /** what the copy lacks: too large, or a name that is never shown */ left?: string[]; /** not there: none was tried yet */ picture?: boolean }
export type CanvasIndex = {
  /** what its folder held when it was last looked at */
  sig: string
  /** there is no page in its folder now that could be copied */
  none?: true
  /** no browser on this machine, so no pictures */
  noBrowser?: true
  /** oldest first */
  versions: Version[]
}

export function readCanvas(dir: string): CanvasIndex | null {
  try {
    const v = JSON.parse(readFileSync(join(dir, 'index.json'), 'utf8')) as CanvasIndex
    return Array.isArray(v.versions) ? v : null
  } catch { return null }
}
function writeCanvas(dir: string, v: CanvasIndex): void {
  const f = join(dir, 'index.json')
  writeFileSync(`${f}.tmp`, JSON.stringify(v))
  renameSync(`${f}.tmp`, f)
}

/** The files of a copy as they came from a process of the creature's own user, which it could have changed: every name and
 *  size is checked again. */
export function readCopy(data: Buffer): { head: CopyHead; files: { path: string; data: Buffer }[] } {
  const nl = data.indexOf(10)
  const head = JSON.parse(data.subarray(0, nl).toString('utf8')) as CopyHead
  if (nl < 0 || !Array.isArray(head.files) || head.files.length > MAX_COPY_FILES || !Array.isArray(head.left)) throw new Error('an answer that is none')
  let at = nl + 1
  const files = head.files.map((f) => {
    if (!Number.isInteger(f.size) || f.size < 0) throw new Error('an answer that is none')
    const path = checkRel(f.path).join('/')
    at += f.size
    return { path, data: data.subarray(at - f.size, at) }
  })
  if (at !== data.length || at - nl - 1 > MAX_COPY) throw new Error('an answer that is none')
  return { head: { files: head.files, left: head.left.filter((x) => typeof x === 'string').slice(0, 20).map((x) => x.slice(0, 200)) }, files }
}

/** A creature as the copies need it. */
export type Drawn = { home: string; owner: Owner; keeperData: string }

export const drawnBy = (s: { ids(): number[]; envFor(id: number): HelperEnv | null }): (Drawn & { id: number })[] => s.ids().flatMap((id) => {
  const e = s.envFor(id)
  return e?.owner && e.life ? [{ id, home: e.creatureHome, owner: e.owner, keeperData: e.life.keeperData }] : []
})

/** Copies its canvas when it is not what it was the last time. The new version, or null. */
export async function copyCanvas(c: Drawn, now: Now): Promise<Version | null> {
  const dir = join(c.keeperData, CANVAS_DIR)
  const life = () => readLives(c.keeperData).find((l) => l.diedAt === null)?.lifeId
  const lives = life()
  if (lives === undefined) return null
  const tree = (await homeLater(c.owner, { op: 'tree', home: c.home, project: CANVAS_DIR }) ?? []) as TreeEntry[]
  const sig = createHash('sha256').update(JSON.stringify(tree)).digest('hex')
  const before = readCanvas(dir)
  if (before?.sig === sig) return null
  const got = tree.some((e) => e.type === 'f' && e.path === PAGE)
    ? await homeLater(c.owner, { op: 'copy', home: c.home, project: CANVAS_DIR, first: PAGE, maxBytes: MAX_COPY, maxFiles: MAX_COPY_FILES }) as Buffer | null : null
  const copy = got && readCopy(got)
  // its life may have ended meanwhile, and what is here gone with it
  if (life() !== lives) return null
  const old = readCanvas(dir) ?? { sig, versions: [] }
  if (!copy?.files.some((f) => f.path === PAGE)) {
    if (old.versions.length) writeCanvas(dir, { ...old, sig, none: true })
    return null
  }
  const at = Math.max(now(), (old.versions.at(-1)?.at ?? 0) + 1)
  const v: Version = { id: String(at), at, size: copy.files.reduce((n, f) => n + f.data.length, 0), files: copy.files.length, ...(copy.head.left.length ? { left: copy.head.left } : {}) }
  mkdirSync(dir, { recursive: true, mode: 0o750 })
  const tmp = join(dir, 'new')
  rmSync(tmp, { recursive: true, force: true })
  // whoever makes the picture reads it with no rights at all; the folder around it is what keeps everyone else out
  const open = (p: string) => { if (existsSync(p)) return; open(dirname(p)); mkdirSync(p); chmodSync(p, 0o755) }
  open(tmp)
  for (const f of copy.files) {
    open(dirname(join(tmp, f.path)))
    writeFileSync(join(tmp, f.path), f.data, { flag: 'wx' })
    chmodSync(join(tmp, f.path), 0o644)
  }
  renameSync(tmp, join(dir, v.id))
  const { none: _n, ...rest } = old
  const next = prune({ ...rest, sig, versions: [...old.versions, v] })
  writeCanvas(dir, next.kept)
  for (const x of next.gone) forget(dir, x)
  return v
}

/** The oldest go until what stays is within the limits; the newest always stays. */
export function prune(i: CanvasIndex): { kept: CanvasIndex; gone: Version[] } {
  const kept = [...i.versions]
  let size = kept.reduce((n, v) => n + v.size, 0)
  const gone: Version[] = []
  while (kept.length > 1 && (kept.length > MAX_COPIES || size > MAX_COPIES_BYTES)) { const v = kept.shift()!; size -= v.size; gone.push(v) }
  return { kept: { ...i, versions: kept }, gone }
}
function forget(dir: string, v: Version): void {
  rmSync(join(dir, v.id), { recursive: true, force: true })
  rmSync(join(dir, `${v.id}.png`), { force: true })
}

// ---- the picture

const WIDTH = 1280, HEIGHT = 800
const DRAW_MS = 15_000
export const MAX_PICTURE = 8 * 1024 * 1024

/** Makes the picture. It runs in a node of its own with no network and no rights, and is sent there as source: it serves the
 *  one copy to a browser beside it, with the headers a live page gets, so the picture shows what a live page would. A page
 *  that is all white is no picture. */
export async function drawOp(need: NodeJS.Require, a: { dir: string; tmp: string; browser: string; ms: number; width: number; height: number },
  headers: typeof canvasHeaders, typeOf: typeof canvasType, pathOf: typeof canvasPath): Promise<Buffer | null> {
  const fs = need('node:fs') as typeof import('node:fs')
  const zlib = need('node:zlib') as typeof import('node:zlib')
  const { join } = need('node:path') as typeof import('node:path')
  const { spawn } = need('node:child_process') as typeof import('node:child_process')
  const http = need('node:http') as typeof import('node:http')
  const top = '/canvas/page/1/'
  let base = ''
  const server = http.createServer((q, r) => {
    const url = (q.url ?? '').split('?')[0]!
    // in a frame of the picture's size, as when it is live: the window itself is a little lower at first, and so would the frame be before it has its place
    if (url === '/') { r.writeHead(200, { 'content-type': 'text/html' }); return void r.end(`<!doctype html><style>body { margin: 0; overflow: hidden } iframe { border: 0; display: block; width: ${a.width}px; height: ${a.height}px }</style><iframe sandbox="allow-scripts" allow=""></iframe><script>onload = () => requestAnimationFrame(() => setTimeout(() => { document.querySelector('iframe').src = '${top}index.html' }))</script>`) }
    const rel = url.startsWith(top) ? pathOf(url.slice(top.length)) : null
    let data: Buffer
    try { data = fs.readFileSync(join(a.dir, rel!)) } catch { r.writeHead(404, headers(base)); return void r.end() }
    r.writeHead(200, { ...headers(base), 'content-type': typeOf(rel!) })
    r.end(data)
  })
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}${top}`
  const out = join(a.tmp, 'page.png')
  const p = spawn(a.browser, [
    '--headless', '--hide-scrollbars', '--mute-audio', '--disable-gpu', '--disable-dev-shm-usage', '--no-first-run', '--no-default-browser-check', '--disable-extensions',
    '--disable-background-networking', '--disable-component-update', '--disable-sync', '--password-store=basic', '--use-mock-keychain', '--force-device-scale-factor=1', '--js-flags=--max-old-space-size=256',
    `--user-data-dir=${join(a.tmp, 'profile')}`, `--window-size=${a.width},${a.height}`, '--virtual-time-budget=4000', `--screenshot=${out}`, new URL('/', base).href,
  ], { stdio: 'ignore', detached: true, env: { HOME: a.tmp, TMPDIR: a.tmp, PATH: '/usr/local/bin:/usr/bin:/bin' } })
  const end = () => { try { process.kill(-p.pid!, 'SIGKILL') } catch { /* gone */ } }
  const timer = setTimeout(end, a.ms)
  await new Promise<void>((done) => { p.on('exit', () => done()); p.on('error', () => done()) })
  clearTimeout(timer)
  end()
  server.close(); server.closeAllConnections()
  let png: Buffer
  try { png = fs.readFileSync(out) } catch { return null }
  // is anything on it? 8 bits a channel, not interlaced, as the browser writes them
  let w = 0, h = 0, channels = 0
  const parts: Buffer[] = []
  for (let i = 8; i + 12 <= png.length;) {
    const n = png.readUInt32BE(i), kind = png.toString('latin1', i + 4, i + 8), body = png.subarray(i + 8, i + 8 + n)
    if (kind === 'IHDR') { w = body.readUInt32BE(0); h = body.readUInt32BE(4); channels = body[9] === 6 ? 4 : body[9] === 2 ? 3 : 0 }
    if (kind === 'IDAT') parts.push(body)
    i += n + 12
  }
  if (!channels) return png
  const raw = zlib.inflateSync(Buffer.concat(parts)), row = w * channels
  let up = Buffer.alloc(row)
  for (let y = 0; y < h; y++) {
    const at = y * (row + 1), filter = raw[at]!, line = Buffer.from(raw.subarray(at + 1, at + 1 + row))
    for (let x = 0; x < row; x++) {
      const l = x >= channels ? line[x - channels]! : 0, u = up[x]!, c = x >= channels ? up[x - channels]! : 0
      let add = 0
      if (filter === 1) add = l
      else if (filter === 2) add = u
      else if (filter === 3) add = (l + u) >> 1
      else if (filter === 4) { const g = l + u - c, dl = Math.abs(g - l), du = Math.abs(g - u), dc = Math.abs(g - c); add = dl <= du && dl <= dc ? l : du <= dc ? u : c }
      line[x] = line[x]! + add
      if (line[x] !== 255) return png
    }
    up = line
  }
  return null
}
export const drawScript = (a: Parameters<typeof drawOp>[1]) =>
  `(${drawOp.toString()})(require, ${JSON.stringify(a)}, ${canvasHeaders.toString()}, ${canvasType.toString()}, ${canvasPath.toString()}).then((b) => { if (b) process.stdout.write(b, () => process.exit(0)); else process.exit(0) }, () => process.exit(1))`

const COPY_AT = '/var/page'
/** How the picture is made: by a passing unit of its own, as a user that exists only for it, without a network, with the one copy
 *  to read and nothing of ours, and with an end. Not RestrictNamespaces: the browser shuts its own pages in with them.
 *  The name is one the sensors know as passing; the script goes in on stdin, so no list of processes shows it. */
export function drawUnit(copy: string): string[] {
  const p = [
    'DynamicUser=yes', 'PrivateNetwork=yes', 'PrivateTmp=yes', 'PrivateDevices=yes', 'PrivateIPC=yes', 'ProtectHome=yes', 'ProtectSystem=strict', 'ProtectProc=invisible', 'ProtectClock=yes', 'ProtectHostname=yes',
    'ProtectKernelTunables=yes', 'ProtectKernelModules=yes', 'ProtectKernelLogs=yes', 'ProtectControlGroups=yes', 'NoNewPrivileges=yes', 'CapabilityBoundingSet=', 'RestrictSUIDSGID=yes', 'RestrictRealtime=yes', 'LockPersonality=yes',
    'RestrictAddressFamilies=AF_UNIX AF_INET AF_INET6 AF_NETLINK', 'UMask=0077',
    'TemporaryFileSystem=/var:ro /opt:ro /srv:ro /mnt:ro /media:ro', `BindReadOnlyPaths=${copy}:${COPY_AT}`, 'BindReadOnlyPaths=-/var/cache/fontconfig', 'InaccessiblePaths=-/run/keeper -/run/dbus -/etc/creatures -/etc/creature-models',
    `RuntimeMaxSec=${DRAW_MS / 1000 + 10}`, 'TimeoutStopSec=2', 'MemoryMax=800M', 'MemorySwapMax=0', 'TasksMax=300', 'CPUQuota=200%', 'Nice=10', 'OOMScoreAdjust=900',
  ]
  return ['--pipe', '--wait', '--collect', '--quiet', `--unit=run-u${randomInt(1e8, 1e9)}`, '--description=A short job', ...p.map((x) => `--property=${x}`), '/usr/bin/node', '-']
}

export const browserHere = (): string | null => ['/usr/bin/chromium', '/usr/bin/chromium-browser'].find((f) => existsSync(f)) ?? null

/** A picture of this copy; null when there is none to make. */
export function drawCanvas(copy: string, browser: string): Promise<Buffer | null> {
  return new Promise((resolve) => {
    const p = execFile('systemd-run', drawUnit(copy), { timeout: DRAW_MS + 20_000, killSignal: 'SIGKILL', maxBuffer: MAX_PICTURE, encoding: 'buffer' }, (err, out, said) => {
      if (err) console.error('a picture of a canvas could not be made:', String(said).trim().slice(-500) || err.message.slice(-200))
      resolve(!err && isPicture(out) ? out : null)
    })
    p.stdin!.on('error', () => { /* it ended before it read all */ })
    p.stdin!.end(drawScript({ dir: COPY_AT, tmp: '/tmp', browser, ms: DRAW_MS, width: WIDTH, height: HEIGHT }))
  })
}
export const isPicture = (b: Buffer) => b.length > 33 && b.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex')) && b.readUInt32BE(16) === WIDTH && b.readUInt32BE(20) === HEIGHT

// ---- when

/** The number of the event that ended its last wake; null while it is awake, and before its first one. */
export function wakeEnded(keeperData: string): number | null {
  const f = join(keeperData, 'events.db')
  if (!existsSync(f)) return null
  // without a write-ahead log there is nothing to miss, and none is made here
  const db = new DatabaseSync(existsSync(`${f}-wal`) ? f : `${pathToFileURL(f).href}?immutable=1`, { readOnly: true })
  try {
    db.exec('PRAGMA busy_timeout = 1000')
    const e = db.prepare("SELECT seq, type FROM events WHERE source = 'creature' AND type IN ('wake-start', 'wake-end') ORDER BY seq DESC LIMIT 1").get() as { seq: number; type: string } | undefined
    return e?.type === 'wake-end' ? e.seq : null
  } finally { db.close() }
}

/** Looks after every canvas here: called every few seconds, it copies what changed in a wake that has ended and then makes
 *  the pictures, one after another. */
export function canvases(o: { all(): (Drawn & { id: number })[]; now: Now; /** null without a browser */ draw: ((copy: string) => Promise<Buffer | null>) | null }) {
  const done = new Map<number, number>()
  let busy = false
  const each = async (what: string, fn: (c: Drawn & { id: number }) => Promise<void>) => {
    for (const c of o.all()) try { await fn(c) } catch (err) { console.error(`${what} of the canvas of creature ${c.id}:`, (err instanceof Error ? err.message : String(err)).slice(-300)) }
  }
  return async function tick(): Promise<void> {
    if (busy) return
    busy = true
    try {
      await each('a copy', async (c) => {
        const seq = wakeEnded(c.keeperData)
        if (seq === null || done.get(c.id) === seq) return
        done.set(c.id, seq)
        await copyCanvas(c, o.now)
      })
      await each('a picture', async (c) => {
        const dir = join(c.keeperData, CANVAS_DIR)
        const v = readCanvas(dir)?.versions.at(-1)
        if (!v || v.picture !== undefined) return
        const png = o.draw ? await o.draw(join(dir, v.id)) : null
        // as it is now: its life may have ended meanwhile
        const i = readCanvas(dir)
        const x = i?.versions.find((y) => y.id === v.id)
        if (!i || !x) return
        if (png) writeFileSync(join(dir, `${v.id}.png`), png, { mode: 0o640 })
        const { noBrowser, ...rest } = i
        if (o.draw) { x.picture = png !== null; x.size += png?.length ?? 0 } else if (noBrowser) return
        writeCanvas(dir, { ...rest, ...(o.draw ? {} : { noBrowser: true }) })
      })
    } finally { busy = false }
  }
}
