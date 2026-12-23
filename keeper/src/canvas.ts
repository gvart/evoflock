import { execFile } from 'node:child_process'
import { createHash, randomInt } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { DatabaseSync } from 'node:sqlite'
import type { Now } from './clock.ts'
import type { Owner } from './creature-fs.ts'
import type { HelperEnv } from './helper.ts'
import { checkRel, homeLater, type CopyHead, type Look } from './home-files.ts'
import { canvasHeaders, canvasPath, canvasType } from './canvas-serve.ts'
import { overNow } from './lifecycle.ts'
import { readLives, type LifeEntry } from './lives.ts'

/** Copies of each creature's ~/canvas, one after each wake that changed it, and a still picture of each. They are kept
 *  beside its other data here, never in its home: <keeper data>/canvas/<version>/..., <version>.png and index.json. */
export const CANVAS_DIR = 'canvas'
/** Where an ended life keeps them, beside the canvas itself. */
export const CANVAS_COPIES = 'canvas-copies'
export const MAX_COPY = 20 * 1024 * 1024
export const MAX_COPY_FILES = 500
export const MAX_COPIES = 200
export const MAX_COPIES_BYTES = 200 * 1024 * 1024
const PAGE = 'index.html'

export type Version = { id: string; at: number; size: number; files: number; /** what the copy lacks: too large, or a name that is never shown */ left?: string[]; /** not there: none was tried yet */ picture?: boolean }
export type CanvasIndex = {
  /** what its folder held when it was last looked at */
  sig: string
  /** something is or was there, and now no page that could be copied */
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
    const path = checkRel(f.path, true).join('/')
    at += f.size
    return { path, data: data.subarray(at - f.size, at) }
  })
  if (at !== data.length || at - nl - 1 > MAX_COPY) throw new Error('an answer that is none')
  return { head: { files: head.files, left: head.left.filter((x) => typeof x === 'string').slice(0, 20).map((x) => x.slice(0, 200)) }, files }
}

/** A creature as the copies need it. */
export type Drawn = { home: string; owner: Owner; keeperData: string; /** its end has come, and may still wait to be finished */ over?: (l: LifeEntry) => boolean }

export const drawnBy = (s: { ids(): number[]; envFor(id: number): HelperEnv | null }): (Drawn & { id: number })[] => s.ids().flatMap((id) => {
  const e = s.envFor(id), life = e?.life
  return e?.owner && life ? [{ id, home: e.creatureHome, owner: e.owner, keeperData: life.keeperData, over: (l) => overNow({ ...e, ...life }, l) !== null }] : []
})

/** Where its canvas is and its copies go: in its home and beside its data, or with an ended life in the archive. Nowhere while
 *  its end is being finished: what it left is copied from the archive then. */
function place(c: Drawn) {
  const l = readLives(c.keeperData).at(-1)
  if (!l) return null
  if (l.diedAt === null) return c.over?.(l) ? null : { life: l.lifeId, ended: false, home: c.home, owner: c.owner as Owner | null, dir: join(c.keeperData, CANVAS_DIR) }
  return l.archivePath ? { life: l.lifeId, ended: true, home: l.archivePath, owner: null, dir: join(l.archivePath, CANVAS_COPIES) } : null
}

/** Copies its canvas when it is not what it was the last time. The new version, or null. */
export async function copyCanvas(c: Drawn, now: Now): Promise<Version | null> {
  const p = place(c)
  if (!p) return null
  const { dir } = p
  const of = { home: p.home, project: CANVAS_DIR, first: PAGE, maxBytes: MAX_COPY }
  const look = await homeLater(p.owner, { op: 'look', ...of }) as Look
  const sig = createHash('sha256').update(JSON.stringify(look)).digest('hex')
  const before = readCanvas(dir)
  if (before?.sig === sig || (!before && !look.some)) return null
  const got = look.page ? await homeLater(p.owner, { op: 'copy', ...of, maxFiles: MAX_COPY_FILES }) as Buffer : null
  const copy = got && readCopy(got)
  // its life may have ended meanwhile, and what is here gone with it
  const still = place(c)
  if (still?.dir !== dir || still.life !== p.life) return null
  mkdirSync(dir, { recursive: true, mode: 0o750 })
  const old = readCanvas(dir) ?? { sig, versions: [] }
  if (!copy?.files.some((f) => f.path === PAGE)) {
    writeCanvas(dir, { ...old, sig, none: true })
    return null
  }
  const at = Math.max(now(), (old.versions.at(-1)?.at ?? 0) + 1)
  const v: Version = { id: String(at), at, size: copy.files.reduce((n, f) => n + f.data.length, 0), files: copy.files.length, ...(copy.head.left.length ? { left: copy.head.left } : {}) }
  const tmp = join(dir, 'new')
  rmSync(tmp, { recursive: true, force: true })
  for (const f of copy.files) {
    mkdirSync(dirname(join(tmp, f.path)), { recursive: true })
    writeFileSync(join(tmp, f.path), f.data, { flag: 'wx' })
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
// the window is higher than the page, as a browser may paint less of it than was asked for; below the page the picture is
// empty, and whoever shows it cuts that off
const WINDOW = 1000
const DRAW_MS = 15_000
export const MAX_PICTURE = 8 * 1024 * 1024

/** Makes the picture. It runs in a node of its own with no network and no rights, and is sent there as source with the files
 *  of the one copy: it serves them to a browser beside it, with the headers a live page gets, so the picture shows what a
 *  live page would. */
export async function drawOp(need: NodeJS.Require, a: { files: Record<string, string>; tmp: string; browser: string; ms: number; width: number; height: number; window: number },
  headers: typeof canvasHeaders, typeOf: typeof canvasType, pathOf: typeof canvasPath): Promise<Buffer | null> {
  const fs = need('node:fs') as typeof import('node:fs')
  const { join } = need('node:path') as typeof import('node:path')
  const { spawn } = need('node:child_process') as typeof import('node:child_process')
  const http = need('node:http') as typeof import('node:http')
  const top = '/canvas/page/1/'
  let base = ''
  const server = http.createServer((q, r) => {
    const url = (q.url ?? '').split('?')[0]!
    // in a frame of its own size, as when it is live, and only once that frame has its place
    if (url === '/') { r.writeHead(200, { 'content-type': 'text/html' }); return void r.end(`<!doctype html><style>body { margin: 0; overflow: hidden } iframe { border: 0; display: block; width: ${a.width}px; height: ${a.height}px }</style><iframe sandbox="allow-scripts" allow=""></iframe><script>onload = () => requestAnimationFrame(() => setTimeout(() => { document.querySelector('iframe').src = '${top}index.html' }))</script>`) }
    const rel = url.startsWith(top) ? pathOf(url.slice(top.length)) : null
    if (rel === null || !Object.hasOwn(a.files, rel)) { r.writeHead(404, headers(base)); return void r.end() }
    r.writeHead(200, { ...headers(base), 'content-type': typeOf(rel) })
    r.end(Buffer.from(a.files[rel]!, 'base64'))
  })
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}${top}`
  const out = join(a.tmp, 'page.png')
  const p = spawn(a.browser, [
    '--headless', '--hide-scrollbars', '--mute-audio', '--disable-gpu', '--disable-dev-shm-usage', '--no-first-run', '--no-default-browser-check', '--disable-extensions',
    '--disable-background-networking', '--disable-component-update', '--disable-sync', '--password-store=basic', '--use-mock-keychain', '--force-device-scale-factor=1', '--js-flags=--max-old-space-size=256',
    `--user-data-dir=${join(a.tmp, 'profile')}`, `--window-size=${a.width},${a.window}`, '--virtual-time-budget=4000', `--screenshot=${out}`, new URL('/', base).href,
  ], { stdio: 'ignore', detached: true, env: { HOME: a.tmp, TMPDIR: a.tmp, PATH: '/usr/local/bin:/usr/bin:/bin' } })
  const end = () => { try { process.kill(-p.pid!, 'SIGKILL') } catch { /* gone */ } }
  const timer = setTimeout(end, a.ms)
  await new Promise<void>((done) => { p.on('exit', () => done()); p.on('error', () => done()) })
  clearTimeout(timer)
  end()
  server.close(); server.closeAllConnections()
  try { return fs.readFileSync(out) } catch { return null }
}
export const drawScript = (a: Parameters<typeof drawOp>[1]) =>
  `(${drawOp.toString()})(require, ${JSON.stringify(a)}, ${canvasHeaders.toString()}, ${canvasType.toString()}, ${canvasPath.toString()}).then((b) => { if (b) process.stdout.write(b, () => process.exit(0)); else process.exit(0) }, () => process.exit(1))`

/** How the picture is made: by a passing unit of its own, as a user that exists only for it, without a network, with nothing
 *  of ours to read, and with an end. Not RestrictNamespaces: the browser shuts its own pages in with them. Everything it
 *  needs goes in on stdin, so the list of processes tells no more than its limits; its name is one the sensors know as passing.
 *  It writes only to /mnt, which is memory and has a size. */
const SCRATCH = '/mnt'
export function drawUnit(): string[] {
  const p = [
    'DynamicUser=yes', 'PrivateNetwork=yes', 'PrivateTmp=yes', 'PrivateDevices=yes', 'PrivateIPC=yes', 'ProtectHome=yes', 'ProtectSystem=strict', 'ProtectProc=invisible', 'ProtectClock=yes', 'ProtectHostname=yes',
    'ProtectKernelTunables=yes', 'ProtectKernelModules=yes', 'ProtectKernelLogs=yes', 'ProtectControlGroups=yes', 'NoNewPrivileges=yes', 'CapabilityBoundingSet=', 'RestrictSUIDSGID=yes', 'RestrictRealtime=yes', 'LockPersonality=yes',
    'RestrictAddressFamilies=AF_UNIX AF_INET AF_INET6 AF_NETLINK', 'UMask=0077',
    `TemporaryFileSystem=/var:ro /opt:ro /srv:ro /media:ro ${SCRATCH}:size=256M,mode=1777`, 'BindReadOnlyPaths=-/var/cache/fontconfig', 'InaccessiblePaths=/tmp -/run/dbus',
    `RuntimeMaxSec=${DRAW_MS / 1000 + 10}`, 'TimeoutStopSec=2', 'MemoryMax=800M', 'MemorySwapMax=0', 'TasksMax=300', 'CPUQuota=50%', 'Nice=10', 'OOMScoreAdjust=900',
  ]
  return ['--pipe', '--wait', '--collect', '--quiet', `--unit=run-u${randomInt(1e8, 1e9)}`, '--description=A short job', ...p.map((x) => `--property=${x}`), '/usr/bin/node', '-']
}

export const browserHere = (): string | null => ['/usr/bin/chromium', '/usr/bin/chromium-browser'].find((f) => existsSync(f)) ?? null

/** The files of a copy, as the picture's script takes them. */
export const filesOf = (copy: string): Record<string, string> => Object.fromEntries(readdirSync(copy, { recursive: true, withFileTypes: true }).filter((e) => e.isFile())
  .map((e) => join(e.parentPath, e.name)).map((f) => [f.slice(copy.length + 1), readFileSync(f, 'base64')]))

/** A picture of this copy; null when there is none to make. */
export function drawCanvas(copy: string, browser: string): Promise<Buffer | null> {
  return new Promise((resolve) => {
    const p = execFile('systemd-run', drawUnit(), { timeout: DRAW_MS + 20_000, killSignal: 'SIGKILL', maxBuffer: MAX_PICTURE, encoding: 'buffer' }, (err, out, said) => {
      if (err) console.error('a picture of a canvas could not be made:', String(said).trim().slice(-500) || err.message.slice(-200))
      resolve(!err && isPicture(out) ? out : null)
    })
    p.stdin!.on('error', () => { /* it ended before it read all */ })
    p.stdin!.end(drawScript({ files: filesOf(copy), tmp: SCRATCH, browser, ms: DRAW_MS, width: WIDTH, height: HEIGHT, window: WINDOW }))
  })
}
export const isPicture = (b: Buffer) => b.length > 33 && b.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex')) && b.readUInt32BE(16) === WIDTH && b.readUInt32BE(20) === WINDOW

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

const MIN = 60_000
/** Looks after every canvas here: called every few seconds, it copies what changed some minutes after a wake has ended, at no
 *  fixed time, and then makes the pictures, one after another. The wait goes on through later wakes, and what falls into one comes after it; the end of a life ends it. */
export function canvases(o: { all(): (Drawn & { id: number })[]; now: Now; /** null without a browser */ draw: ((copy: string) => Promise<Buffer | null>) | null; wait?: () => number }) {
  const wait = o.wait ?? (() => randomInt(2 * MIN, 20 * MIN))
  const due = new Map<number, { of: string; at: number }>()
  let busy = false
  const each = async (what: string, fn: (c: Drawn & { id: number }) => Promise<void>) => {
    for (const c of o.all()) try { await fn(c) } catch (err) { console.error(`${what} of the canvas of creature ${c.id}:`, (err instanceof Error ? err.message : String(err)).slice(-300)) }
  }
  return async function tick(): Promise<void> {
    if (busy) return
    busy = true
    try {
      await each('a copy', async (c) => {
        const p = place(c)
        if (!p) return
        const seq = p.ended ? null : wakeEnded(c.keeperData)
        if (!p.ended && seq === null) return
        const of = `${p.life} ${p.ended ? 'ended' : seq}`
        // a wait that has begun goes on through later wakes: one that sleeps only for a minute would never be copied
        const old = due.get(c.id)
        if (old?.of !== of) due.set(c.id, { of, at: p.ended ? 0 : old && old.at !== Infinity ? old.at : o.now() + wait() })
        const d = due.get(c.id)!
        if (d.at > o.now()) return
        d.at = Infinity
        await copyCanvas(c, o.now)
      })
      await each('a picture', async (c) => {
        const dir = place(c)?.dir
        const v = dir ? readCanvas(dir)?.versions.at(-1) : undefined
        if (!dir || !v || v.picture !== undefined) return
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
