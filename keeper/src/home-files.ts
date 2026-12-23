import { execFileSync } from 'node:child_process'
import type { Owner } from './creature-fs.ts'

/** The creature's projects and their files, read-only, for Story. Everything here reads as the creature, never as root:
 *  the files are walked with lstat, a symlink is never followed, and a path can only go down from the home. */

export const MAX_FILE = 20 * 1024 * 1024
export const MAX_TREE = 5000
/** The folder its sessions work in: its projects are the folders there, and the others in its home. */
export const WORK = 'home'
const NOT_PROJECTS = new Set([WORK, 'engine'])

/** Names never shown: hidden ones, virtual environments, packages, and secrets. */
export function excludedName(name: string): boolean {
  const n = name.toLowerCase()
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
export function checkRel(rel: unknown): string[] {
  if (typeof rel !== 'string' || rel === '' || rel.length > 4096) throw new Error('bad path')
  if (rel.startsWith('/') || rel.includes('\0') || rel.includes('\\')) throw new Error('bad path')
  const parts = rel.split('/')
  for (const p of parts) {
    if (p === '' || p === '.' || p === '..') throw new Error('bad path')
    if (excludedName(p)) throw new Error('no such file')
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
export type ProjectInfo = { id: string; exists: boolean; title: string | null; files: number }
type Op = { op: 'tree'; home: string; project: string } | { op: 'read'; home: string; project: string; parts: string[]; max: number } | { op: 'info'; home: string; projects: string[] }

/** The one function that touches the files. It runs in a node of its own, as the creature, so it uses nothing from
 *  outside itself: it is sent as source. Hidden names and secrets are left out the same way excludedName does. */
export function homeOp(fs: typeof import('node:fs'), path: typeof import('node:path'), a: Op): unknown {
  const MAX_TREE = 5000
  const hidden = (name: string) => {
    const n = name.toLowerCase()
    return n.startsWith('.') || n.startsWith('venv') || n === 'node_modules' || n === 'accounts.json' || n.endsWith('.env') ||
      n.includes('token') || n.includes('key') || n.includes('password')
  }
  // missing, or not ours to look at: left out, and the rest shown
  const lst = (p: string) => { try { return fs.lstatSync(p) } catch (e) { if (['ENOENT', 'ENOTDIR', 'EACCES', 'EPERM'].includes((e as { code?: string }).code ?? '')) return null; throw e } }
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
  const walk = (dir: string, rel: string, out: { path: string; type: 'f' | 'd'; size: number; mtimeMs: number }[], depth: number) => {
    if (depth > 20) return
    let names: string[]
    try { names = fs.readdirSync(dir).sort() } catch { return }
    for (const n of names) {
      if (out.length >= MAX_TREE || hidden(n)) continue
      const st = lst(path.join(dir, n))
      if (!st || st.isSymbolicLink()) continue
      const r = rel ? `${rel}/${n}` : n
      if (st.isDirectory()) { out.push({ path: r, type: 'd', size: 0, mtimeMs: st.mtimeMs }); walk(path.join(dir, n), r, out, depth + 1) }
      else if (st.isFile()) out.push({ path: r, type: 'f', size: st.size, mtimeMs: st.mtimeMs })
    }
  }
  if (a.op === 'tree') {
    const dir = folder(a.project.split('/'))
    if (!dir) return null
    const out: { path: string; type: 'f' | 'd'; size: number; mtimeMs: number }[] = []
    walk(dir, '', out, 0)
    return out
  }
  if (a.op === 'info') {
    return a.projects.map((id) => {
      const dir = folder(id.split('/'))
      if (!dir) return { id, exists: false, title: null, files: 0 }
      const out: { path: string; type: 'f' | 'd'; size: number; mtimeMs: number }[] = []
      walk(dir, '', out, 0)
      let title: string | null = null
      const readme = out.find((e) => e.type === 'f' && !e.path.includes('/') && /^readme(\.(md|markdown|txt|rst))?$/i.test(e.path))
      if (readme && readme.size <= 65536) {
        let fd = -1
        try { fd = fs.openSync(path.join(dir, readme.path), fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW) } catch { /* unreadable: no title */ }
        if (fd >= 0) try {
          const text = fs.readFileSync(fd, 'utf8')
          const h = /^\s{0,3}#{1,6}\s+(.+?)\s*#*\s*$/m.exec(text)
          title = h ? h[1]!.slice(0, 200) : null
        } finally { fs.closeSync(fd) }
      }
      return { id, exists: true, title, files: out.filter((e) => e.type === 'f').length }
    })
  }
  // read: the folders down to it, then the file itself opened without following a link and measured once open
  const parts = [...a.project.split('/'), ...a.parts]
  for (const p of a.parts) if (hidden(p)) return null
  const dir = folder(parts.slice(0, -1))
  if (!dir) return null
  const file = path.join(dir, parts.at(-1)!)
  const st = lst(file)
  if (!st || st.isSymbolicLink() || !st.isFile()) return null
  let fd: number
  try { fd = fs.openSync(file, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | (fs.constants.O_NONBLOCK ?? 0)) } catch { return null }
  try {
    const now = fs.fstatSync(fd)
    if (!now.isFile() || now.ino !== st.ino || now.dev !== st.dev) return null
    if (now.size > a.max) return { tooBig: true, size: now.size }
    const buf = Buffer.alloc(now.size)
    let off = 0
    while (off < buf.length) { const n = fs.readSync(fd, buf, off, buf.length - off, off); if (n === 0) break; off += n }
    return buf.subarray(0, off)
  } finally { fs.closeSync(fd) }
}

/** Runs homeOp as the creature. Folders and lists come back as JSON, a file as its bytes. */
export function homeAs(owner: Owner | null, a: Op): unknown {
  const script = `const r = (${homeOp.toString()})(require('fs'), require('path'), JSON.parse(process.argv[1]));
if (Buffer.isBuffer(r)) { process.stdout.write('B'); process.stdout.write(r) } else process.stdout.write('J' + JSON.stringify(r))`
  const out = execFileSync(process.execPath, ['-e', script, JSON.stringify(a)], {
    ...(owner ? { uid: owner.uid, gid: owner.gid } : {}), env: { PATH: '/usr/local/bin:/usr/bin:/bin' }, timeout: 60_000, maxBuffer: MAX_FILE + 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'],
  })
  if (out[0] === 0x42) return out.subarray(1)
  return JSON.parse(out.subarray(1).toString('utf8'))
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
