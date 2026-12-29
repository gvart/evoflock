import { execFile, execFileSync } from 'node:child_process'
import type { Owner } from './creature-fs.ts'

/** The creature's projects and their files, read-only, for Story. Everything here reads as the creature, never as root:
 *  the files are walked with lstat, a symlink is never followed, and a path can only go down from the home. */

export const MAX_FILE = 20 * 1024 * 1024
export const MAX_TREE = 5000
/** The folder its sessions work in: its projects are the folders there, and the others in its home. */
export const WORK = 'home'
const NOT_PROJECTS = new Set([WORK, 'engine'])

/** Names never shown: hidden ones, virtual environments, packages, and secrets. A file of a canvas is judged by its kind:
 *  what a web page is made of always passes, and the rest more strictly. */
export function excludedName(name: string, canvas = false): boolean {
  const n = name.toLowerCase()
  if (canvas && !n.startsWith('.')) {
    if (/\.(html?|css|m?js|svg|png|jpe?g|gif|webp|avif|bmp|ico|woff2?|ttf|otf|mp3|ogg|oga|opus|wav|m4a|flac|mp4|webm|ogv)$/.test(n)) return false
    if (n.includes('secret') || n.includes('credential') || n.startsWith('id_') || n.endsWith('.pem')) return true
  }
  return n.startsWith('.') || n.startsWith('venv') || n === 'node_modules' || n === 'accounts.json' || n.endsWith('.env') ||
    n.includes('token') || n.includes('key') || n.includes('password')
}

/** A project's id is its path from the home: "home/poems" (a folder where it works) or "face". */
export function checkProject(id: unknown): string {
  if (typeof id !== 'string') throw new Error('project must be a folder')
  const parts = id.split('/')
  const ok = (p: string) => p !== '' && p !== '.' && p !== '..' && !p.includes('\0') && !p.includes('\\') && !excludedName(p)
  if (parts.length === 2 && parts[0] === WORK && ok(parts[1]!)) return id
  if (parts.length === 1 && ok(parts[0]!) && !NOT_PROJECTS.has(parts[0]!)) return id
  throw new Error('no such project')
}

/** A path inside a project: relative, going down only, and through nothing excluded. */
export function checkRel(rel: unknown, canvas = false): string[] {
  if (typeof rel !== 'string' || rel === '' || rel.length > 4096) throw new Error('bad path')
  if (rel.startsWith('/') || rel.includes('\0') || rel.includes('\\')) throw new Error('bad path')
  const parts = rel.split('/')
  for (const [i, p] of parts.entries()) {
    if (p === '' || p === '.' || p === '..') throw new Error('bad path')
    if (excludedName(p, canvas && i === parts.length - 1)) throw new Error('no such file')
  }
  return parts
}

/** The project a file path written by the creature belongs to; null when it is in none. `home` is its home's absolute path. */
export function projectOf(file: string, home: string): string | null {
  const abs = file.startsWith('/') ? file : `${home}/${WORK}/${file}`
  if (!abs.startsWith(home + '/')) return null
  const parts = abs.slice(home.length + 1).split('/')
  // a file directly in a folder is not a project: it needs a folder of its own
  const id = parts[0] === WORK ? (parts.length >= 3 ? `${WORK}/${parts[1]}` : null) : (parts.length >= 2 ? parts[0]! : null)
  if (id === null) return null
  try { return checkProject(id) } catch { return null }
}

export type TreeEntry = { path: string; type: 'f' | 'd'; size: number; mtimeMs: number }
export type ProjectInfo = { id: string; exists: boolean; title: string | null; files: number; /** the first sentence of its README, in its own words */ about?: string | null; /** when the oldest and the newest of its files were changed */ from?: number | null; to?: number | null }
/** Folders looked for in a home at most. */
export const MAX_FOLDERS = 500
type Op = { op: 'tree'; home: string; project: string } | { op: 'read'; home: string; project: string; parts: string[]; max: number } | { op: 'info'; home: string; projects: string[] }
  /** the folders that could be projects */
  | { op: 'folders'; home: string; work: string; max: number }
  /** the agents that were written there and not woken: the .genome files in one folder, as they are, whatever their names */
  | { op: 'drafts'; home: string; folder: string; maxFiles: number; maxBytes: number; maxAll: number }
  /** the copies of the files that its drafts bring along, by their checksums */
  | { op: 'blobs'; home: string; folder: string; names: string[]; maxBytes: number }
  /** what a canvas holds now */
  | { op: 'look'; home: string; project: string; first: string; maxBytes: number }
  /** all of it in one answer: a line that says what is in it, then the files one after another */
  | { op: 'copy'; home: string; project: string; first: string; maxBytes: number; maxFiles: number }
export type Look = { /** there is something, whatever it is */ some: boolean; /** its page, where there is one to copy */ page: { size: number; mtimeMs: number } | null; entries: TreeEntry[]; left: string[] }
export type CopyHead = { files: { path: string; size: number }[]; /** what is no plain file, does not fit, or has a name that is never shown */ left: string[] }

/** A .genome file in a home: its name, when it was written, and all of it. */
export type HomeDraft = { name: string; at: number; text: string }
/** Where draft_agent puts them (engine/src/drafts.ts), from the home. */
export const DRAFTS = `${WORK}/drafts`

/** The one function that touches the files. It runs in a node of its own, as the creature, so it uses nothing from
 *  outside itself but excludedName: both are sent as source. */
export function homeOp(fs: typeof import('node:fs'), path: typeof import('node:path'), a: Op): unknown {
  const MAX_TREE = 5000
  // missing, or not ours to look at: left out, and the rest shown
  const lst = (p: string) => { try { return fs.lstatSync(p) } catch (e) { if (['ENOENT', 'ENOTDIR', 'EACCES', 'EPERM', 'ENAMETOOLONG'].includes((e as { code?: string }).code ?? '')) return null; throw e } }
  /** Down from the home one name at a time: every step a plain folder, never a link. */
  const folder = (parts: string[]): string | null => {
    let cur = a.home
    const top = lst(cur)
    if (!top || !top.isDirectory() || top.isSymbolicLink()) return null
    for (const p of parts) {
      if (p === '' || p === '.' || p === '..' || p.includes('/') || p.includes('\0')) throw new Error('bad path')
      cur = path.join(cur, p)
      const st = lst(cur)
      if (!st || st.isSymbolicLink() || !st.isDirectory()) return null
    }
    return cur
  }
  // names read, whatever becomes of them: a folder with millions of them is not read to its end
  let names = 0
  /** All below a folder. With `left` it is a canvas, and what is not taken is named there. */
  const walk = (dir: string, rel: string, out: TreeEntry[], depth: number, left?: string[]) => {
    const no = (r: string) => { if (left && !r.split('/').at(-1)!.startsWith('.')) left.push(r) }
    if (depth > 20) return no(rel)
    const all: string[] = []
    try {
      const d = fs.opendirSync(dir)
      try { for (let e; (e = d.readSync());) { if (names >= 2 * MAX_TREE) { no(rel ? `${rel}/…` : '…'); break } names++; all.push(e.name) } } finally { d.closeSync() }
    } catch { return no(rel) }
    for (const n of all.sort()) {
      const r = rel ? `${rel}/${n}` : n
      if (out.length >= MAX_TREE || excludedName(n) && !left) { no(r); continue }
      const st = lst(path.join(dir, n))
      if (!st || !(st.isDirectory() || st.isFile()) || left && (excludedName(n, st.isFile()) || n.includes('\\') || r.length > 1000)) { no(r); continue }
      if (st.isDirectory()) { out.push({ path: r, type: 'd', size: 0, mtimeMs: st.mtimeMs }); walk(path.join(dir, n), r, out, depth + 1, left) }
      else out.push({ path: r, type: 'f', size: st.size, mtimeMs: st.mtimeMs })
    }
  }
  /** A file: the folders down to it, then the file itself opened without following a link and measured once open. */
  const get = (parts: string[], max: number) => {
    const dir = folder(parts.slice(0, -1))
    if (!dir) return null
    const file = path.join(dir, parts.at(-1)!)
    const st = lst(file)
    if (!st || st.isSymbolicLink() || !st.isFile()) return null
    let fd: number
    const how = fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | (fs.constants.O_NONBLOCK ?? 0)
    // the time it was last read stays; only the one it belongs to may ask for that
    try { fd = fs.openSync(file, how | (fs.constants.O_NOATIME ?? 0)) } catch { try { fd = fs.openSync(file, how) } catch { return null } }
    try {
      const now = fs.fstatSync(fd)
      if (!now.isFile() || now.ino !== st.ino || now.dev !== st.dev) return null
      if (now.size > max) return { tooBig: true, size: now.size }
      const buf = Buffer.alloc(now.size)
      let off = 0
      while (off < buf.length) { const n = fs.readSync(fd, buf, off, buf.length - off, off); if (n === 0) break; off += n }
      return buf.subarray(0, off)
    } finally { fs.closeSync(fd) }
  }
  if (a.op === 'tree') {
    const dir = folder(a.project.split('/'))
    if (!dir) return null
    const out: TreeEntry[] = []
    walk(dir, '', out, 0)
    return out
  }
  if (a.op === 'folders') {
    const out: string[] = []
    const look = (parts: string[]) => {
      const dir = folder(parts)
      if (!dir) return
      try {
        const d = fs.opendirSync(dir)
        try {
          for (let e; out.length < a.max && names < 2 * MAX_TREE && (e = d.readSync());) {
            names++
            if (excludedName(e.name) || !parts.length && e.name === a.work) continue
            if (lst(path.join(dir, e.name))?.isDirectory()) out.push([...parts, e.name].join('/'))
          }
        } finally { d.closeSync() }
      } catch { /* not ours to look at */ }
    }
    look([a.work]); look([])
    return out
  }
  if (a.op === 'drafts') {
    const parts = a.folder.split('/'), dir = folder(parts), found: { name: string; at: number }[] = []
    if (!dir) return []
    try {
      const d = fs.opendirSync(dir)
      try {
        for (let e; names < 2 * MAX_TREE && (e = d.readSync());) {
          names++
          const st = /^[^.].*\.genome$/i.test(e.name) ? lst(path.join(dir, e.name)) : null
          if (st?.isFile() && st.size <= a.maxBytes) found.push({ name: e.name, at: st.mtimeMs })
        }
      } finally { d.closeSync() }
    } catch { return [] }
    let room = a.maxAll
    // the newest first: they are the ones that are looked for when there are too many
    return found.sort((x, y) => y.at - x.at).slice(0, a.maxFiles).flatMap((f) => {
      const b = get([...parts, f.name], Math.min(a.maxBytes, room))
      if (!Buffer.isBuffer(b)) return []
      room -= b.length
      return [{ name: f.name, at: f.at, text: b.toString('utf8') }]
    })
  }
  if (a.op === 'blobs') {
    const parts = a.folder.split('/'), files: { path: string; size: number }[] = [], data: Buffer[] = []
    let room = a.maxBytes
    for (const n of a.names) {
      const b = /^[0-9a-f]{64}$/.test(n) ? get([...parts, n], room) : null
      if (!Buffer.isBuffer(b)) continue
      files.push({ path: n, size: b.length }); data.push(b); room -= b.length
    }
    return Buffer.concat([Buffer.from(JSON.stringify({ files, left: [] }) + '\n'), ...data])
  }
  if (a.op === 'info') {
    return a.projects.map((id) => {
      const dir = folder(id.split('/'))
      if (!dir) return { id, exists: false, title: null, files: 0 }
      const out: TreeEntry[] = []
      names = 0
      walk(dir, '', out, 0)
      let title: string | null = null, about: string | null = null
      const readme = out.find((e) => e.type === 'f' && !e.path.includes('/') && /^readme(\.(md|markdown|txt|rst))?$/i.test(e.path))
      if (readme && readme.size <= 65536) {
        let fd = -1
        try { fd = fs.openSync(path.join(dir, readme.path), fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW) } catch { /* unreadable: no title */ }
        if (fd >= 0) try {
          const text = fs.readFileSync(fd, 'utf8')
          const h = /^\s{0,3}#{1,6}\s+(.+?)\s*#*\s*$/m.exec(text)
          title = h ? h[1]!.slice(0, 200) : null
          // the first plain paragraph: no heading, list, table, picture or code
          const plain = text.replace(/^\s*(```|~~~)[\s\S]*?^\s*\1/gm, '').split(/\n\s*\n/).map((p) => p.split('\n').filter((l) => !/^\s*#/.test(l)).join(' ').replace(/\s+/g, ' ').trim())
            .find((p) => p !== '' && !/^([-*+>|<=!`]|\d+[.)]|\[!)/.test(p))
          if (plain) {
            const words = plain.replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[*_`]{1,3}(\S(?:.*?\S)?)[*_`]{1,3}/g, '$1')
            const one = (/^.{10,}?[.!?](?=\s|$)/.exec(words)?.[0] ?? words).trim()
            about = one.length > 200 ? `${one.slice(0, 199).trimEnd()}…` : one || null
          }
        } finally { fs.closeSync(fd) }
      }
      const times = out.filter((e) => e.type === 'f').map((e) => e.mtimeMs)
      return { id, exists: true, title, files: times.length, about, from: times.length ? times.reduce((x, y) => Math.min(x, y)) : null, to: times.length ? times.reduce((x, y) => Math.max(x, y)) : null }
    })
  }
  if (a.op === 'look' || a.op === 'copy') {
    const st = lst(path.join(a.home, a.project))
    const top = folder(a.project.split('/'))
    const out: TreeEntry[] = []
    const left: string[] = []
    if (top) walk(top, '', out, 0, left)
    if (a.op === 'look') {
      const p = top ? lst(path.join(top, a.first)) : null
      return { some: st !== null && (top === null || names > 0), page: p?.isFile() && p.size <= a.maxBytes ? { size: p.size, mtimeMs: p.mtimeMs } : null, entries: out, left: left.slice(0, 20) }
    }
    const files: { path: string; size: number }[] = []
    const data: Buffer[] = []
    let room = a.maxBytes
    // the page first, wherever it stands in the folder, then the rest in order; a file that does not fit is left out, not the ones after it
    for (const p of [a.first, ...out.filter((x) => x.type === 'f' && x.path !== a.first).map((x) => x.path)]) {
      const b = files.length < a.maxFiles ? get([...a.project.split('/'), ...p.split('/')], room) : null
      if (!Buffer.isBuffer(b)) { left.push(p); continue }
      files.push({ path: p, size: b.length })
      data.push(b)
      room -= b.length
    }
    return Buffer.concat([Buffer.from(JSON.stringify({ files, left: left.filter((x) => x !== a.first).slice(0, 20) }) + '\n'), ...data])
  }
  for (const p of a.parts) if (excludedName(p)) return null
  return get([...a.project.split('/'), ...a.parts], a.max)
}

const PATH = '/usr/local/bin:/usr/bin:/bin'
/** It goes in on stdin, and with a limit of its own: it is not within the creature's. */
const NODE = ['--max-old-space-size=256', '-']
export const homeScript = (a: Op) => `${excludedName.toString()}
const r = (${homeOp.toString()})(require('fs'), require('path'), ${JSON.stringify(a)});
if (Buffer.isBuffer(r)) { process.stdout.write('B'); process.stdout.write(r) } else process.stdout.write('J' + JSON.stringify(r))`
const answer = (out: Buffer): unknown => (out[0] === 0x42 ? out.subarray(1) : JSON.parse(out.subarray(1).toString('utf8')))
/** Runs homeOp as the creature. Folders and lists come back as JSON, a file as its bytes. */
export function homeAs(owner: Owner | null, a: Op): unknown {
  return answer(execFileSync(process.execPath, NODE, {
    ...(owner ? { uid: owner.uid, gid: owner.gid } : {}), input: homeScript(a), env: { PATH }, timeout: 60_000, maxBuffer: MAX_FILE + 1024 * 1024, stdio: ['pipe', 'pipe', 'pipe'],
  }))
}

/** The command that does the same and leaves no trace in the times of its files and folders: the home ($D) is mounted over
 *  itself, for this process alone, so that reading changes nothing. Where that is not allowed it is read as it is. */
export const quietCommand = (owner: Owner): [string, string[]] => still(['setpriv', `--reuid=${owner.uid}`, `--regid=${owner.gid}`, '--clear-groups', process.execPath, ...NODE])
const still = (command: string[]): [string, string[]] => ['unshare', ['--mount', '--propagation', 'private', 'sh', '-c',
  'mount --bind "$D" "$D" && mount -o remount,bind,noatime "$D" || exit 9; unset D; exec "$@"', 'sh', ...command]]
let quiet: boolean | null = null
/** homeAs beside the caller: nothing waits for a process that the creature could stop. */
export async function homeLater(owner: Owner | null, a: Op): Promise<unknown> {
  const run = ([cmd, args]: [string, string[]], as: Owner | null, input = '') => new Promise<Buffer>((resolve, reject) => {
    const p = execFile(cmd, args, { ...(as ? { uid: as.uid, gid: as.gid } : {}), env: { PATH: `${PATH}:/usr/sbin:/sbin`, ...(as ? {} : { D: a.home }) }, timeout: 60_000, killSignal: 'SIGKILL', maxBuffer: 64 * 1024 * 1024, encoding: 'buffer' }, (err, out) => (err ? reject(err) : resolve(out)))
    p.stdin!.on('error', () => { /* it ended before it read all */ })
    p.stdin!.end(input)
  })
  quiet ??= process.getuid?.() === 0 && await run(still(['true']), null).then(() => true, () => false)
  return answer(quiet && owner ? await run(quietCommand(owner), null, homeScript(a)) : await run([process.execPath, NODE], owner, homeScript(a)))
}

/** How a file is served: never as something the page would run. */
export function contentType(name: string): { type: string; inline: boolean } {
  const ext = name.toLowerCase().split('.').pop() ?? ''
  const IMG: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp' }
  const AUDIO: Record<string, string> = { mp3: 'audio/mpeg', ogg: 'audio/ogg', oga: 'audio/ogg', wav: 'audio/wav', m4a: 'audio/mp4', flac: 'audio/flac', opus: 'audio/ogg' }
  if (IMG[ext]) return { type: IMG[ext], inline: true }
  if (AUDIO[ext]) return { type: AUDIO[ext], inline: true }
  return { type: 'application/octet-stream', inline: false }
}
/** Text is shown as text: the bytes decode as UTF-8 and hold no NUL. */
export function isText(data: Buffer): boolean {
  if (data.includes(0)) return false
  try { new TextDecoder('utf-8', { fatal: true }).decode(data); return true } catch { return false }
}
