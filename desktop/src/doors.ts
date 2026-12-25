// Doors: what agents may use on this computer: folders, and a browser window of their own. Every door is closed until the
// person opens it here, in the app; a folder with the system's own folder dialog. The list is kept on this computer alone. The house only ever names a door by an id it was
// given; which folder that is, and whether anything in it may be changed, is decided here, at every single call. So a
// house that was taken over, or an agent that was talked into something by a web page or a file, gets no further than
// what the person opened.
import { randomBytes } from 'node:crypto'
import { closeSync, existsSync, lstatSync, mkdirSync, openSync, readdirSync, readFileSync, readSync, realpathSync, renameSync, statSync, writeFileSync, type Stats } from 'node:fs'
import { basename, dirname, extname, isAbsolute, join, parse, relative, resolve, sep } from 'node:path'

export type Door = {
  id: string
  /** a folder, or the one browser window that is the agents' own; nothing else can be a door yet */
  kind: 'folder' | 'browser' | 'program'
  /** the house it was opened for: no other one gets through it */
  origin: string
  /** the folder, as the system's dialog gave it; '' for the browser window and for a program */
  path: string
  /** of a program: what starts its tool server, as the person typed it here */
  command?: string
  name: string
  /** false: only reading */
  change: boolean
  /** the connection it is in the house, once that knows of it */
  connection: string | null
  openedAt: number
}
/** One thing that was done through a door, for the person to look at. */
export type Used = { at: number; door: string; name: string; tool: string; what: string; ok: boolean; changed: boolean }
export type DoorCall = { id: string; door: string; tool: string; inputs: Record<string, unknown> }
export type DoorAnswer = { ok: true; type: string; body: string } | { ok: false; status: number; error: string; unsure?: true }
/** Puts a file or folder into the system's bin. */
export type Trash = (path: string) => Promise<void>
/** What the app does with its own hands: the bin, and the browser window where there is one. */
export type Hands = { trash: Trash; program?: { changes(tool: string): boolean; what(tool: string, inputs: Record<string, unknown>): string; use(door: Door, tool: string, inputs: Record<string, unknown>): Promise<DoorAnswer> }; browser?: { changes(tool: string): boolean; what(tool: string, inputs: Record<string, unknown>): string; use(tool: string, inputs: Record<string, unknown>): Promise<DoorAnswer> } }

/** Refused, in words for whoever asked. */
export class No extends Error {
  readonly status: number
  readonly unsure: boolean
  constructor(status: number, say: string, unsure = false) { super(say); this.status = status; this.unsure = unsure }
}

const ID = /^[0-9a-f]{32}$/
const MAX_DOORS = 20, MAX_USED = 200
const MAX_LIST = 500, MAX_READ = 20 * 1024 * 1024, MAX_LINES = 400, MAX_CHARS = 60_000, MAX_GET = 1024 * 1024, MAX_WRITE = 1_000_000
const MAX_SEEN = 20_000, MAX_DEEP = 12, MAX_HITS = 50, MAX_SEARCHED = 2 * 1024 * 1024, FIND_MS = 10_000
/** What a computer runs when it is opened or started. Such a file can be read, never written, and nothing is renamed into one. */
const RUNS = new Set(['exe', 'msi', 'bat', 'cmd', 'com', 'scr', 'ps1', 'psm1', 'vbs', 'vbe', 'wsf', 'wsh', 'lnk', 'reg', 'dll', 'app', 'command', 'tool', 'sh', 'bash', 'zsh', 'fish', 'csh', 'ksh', 'py', 'pyw', 'rb', 'pl', 'php', 'js', 'mjs', 'cjs', 'jar', 'workflow', 'scpt', 'applescript', 'desktop', 'service', 'plist', 'dylib', 'so', 'pkg', 'dmg', 'appimage', 'deb', 'rpm', 'url', 'webloc', 'inetloc'])
const TYPES: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml', pdf: 'application/pdf', mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg', mp4: 'video/mp4', csv: 'text/csv', json: 'application/json', zip: 'application/zip', txt: 'text/plain', md: 'text/plain' }

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const inside = (root: string, at: string): boolean => { const r = relative(root, at); return r === '' || (!r.startsWith('..') && !isAbsolute(r)) }
const hidden = (name: string) => name.startsWith('.')
const runs = (name: string) => RUNS.has(extname(name).slice(1).toLowerCase())
const isProgram = (name: string, st: Stats | null) => runs(name) || (process.platform !== 'win32' && !!st?.isFile() && (st.mode & 0o111) !== 0)
/** Also what lies in something that runs, such as the folder that is a Mac's program. */
const inProgram = (shown: string) => shown.split('/').slice(0, -1).some(runs)
const statOf = (at: string): Stats | null => { try { return lstatSync(at) } catch { return null } }

// ---------------------------------------------------------------- which folders can be a door
/** Why a folder cannot be opened for agents; null when it can. The person chose it, but some choices give away the whole
 *  computer: those are refused. */
export function whyNot(path: string, home: string, own: string[] = []): string | null {
  let real: string, mine: string
  try { real = realpathSync(path); if (!statSync(real).isDirectory()) return 'That is not a folder.' } catch { return 'That folder can’t be read.' }
  try { mine = realpathSync(home) } catch { mine = resolve(home) }
  if (inside(real, mine)) return 'That is your whole home folder, or more. Choose one folder in it, such as Documents/Blender.'
  const parts = relative(parse(real).root, real).split(sep).filter(Boolean)
  if (parts.length < 2 && !inside(mine, real)) return 'That is too near the top of the disk. Choose a folder further in.'
  if (parts.some(hidden)) return 'That is a hidden folder, or lies in one. Those hold keys and settings, and stay closed.'
  const low = (s: string) => s.toLowerCase()
  if (inside(mine, real) && ['library', 'appdata', 'applications'].includes(low(relative(mine, real).split(sep)[0] ?? ''))) return 'That folder holds the settings and programs of your account. It stays closed.'
  const system = process.platform === 'win32' ? ['windows', 'program files', 'program files (x86)', 'programdata'] : ['etc', 'usr', 'bin', 'sbin', 'var', 'system', 'library', 'applications', 'private', 'boot', 'dev', 'proc', 'sys', 'root', 'opt', 'lib', 'lib64']
  if (!inside(mine, real) && system.includes(low(parts[0] ?? ''))) return 'That folder belongs to the system. It stays closed.'
  for (const o of own) { let r: string; try { r = realpathSync(o) } catch { continue } if (inside(r, real) || inside(real, r)) return 'That is where Evoflock keeps its own things. It stays closed.' }
  return null
}

// ---------------------------------------------------------------- the list, kept on this computer
type Kept = { computer: string; doors: Door[]; used: Used[] }
const isDoor = (d: unknown): d is Door => isObj(d) && typeof d.id === 'string' && ID.test(d.id) && typeof d.origin === 'string' && typeof d.path === 'string' && (d.kind === 'browser' ? d.path === '' && d.command === undefined : d.kind === 'program' ? d.path === '' && typeof d.command === 'string' : d.kind === 'folder' && isAbsolute(d.path) && d.command === undefined) && typeof d.name === 'string' && typeof d.change === 'boolean' && (d.connection === null || typeof d.connection === 'string') && typeof d.openedAt === 'number'
const isUsed = (u: unknown): u is Used => isObj(u) && typeof u.at === 'number' && typeof u.door === 'string' && typeof u.name === 'string' && typeof u.tool === 'string' && typeof u.what === 'string' && typeof u.ok === 'boolean' && typeof u.changed === 'boolean'
export class Doors {
  private kept: Kept
  private readonly file: string
  constructor(file: string) {
    this.file = file
    let raw: Record<string, unknown> = {}
    try { const v: unknown = JSON.parse(readFileSync(file, 'utf8')); if (isObj(v)) raw = v } catch { /* the first start, or a broken file: no door is open */ }
    this.kept = { computer: typeof raw.computer === 'string' && ID.test(raw.computer) ? raw.computer : randomBytes(16).toString('hex'), doors: Array.isArray(raw.doors) ? raw.doors.map((d: unknown) => (isObj(d) && d.kind === undefined ? { ...d, kind: 'folder' } : d)).filter(isDoor).slice(0, MAX_DOORS) : [], used: Array.isArray(raw.used) ? raw.used.filter(isUsed).slice(-MAX_USED) : [] }
  }
  private save(): void {
    mkdirSync(dirname(this.file), { recursive: true })
    const tmp = `${this.file}.tmp`
    writeFileSync(tmp, JSON.stringify(this.kept, null, 2), { mode: 0o600 })
    renameSync(tmp, this.file)
  }
  /** by which the house tells this computer from others; it opens nothing */
  get computer(): string { return this.kept.computer }
  of(origin: string | null): Door[] { return origin === null ? [] : this.kept.doors.filter((d) => d.origin === origin) }
  get(id: string, origin: string | null): Door | null { return this.of(origin).find((d) => d.id === id) ?? null }
  used(origin: string | null, n = 12): Used[] { const mine = new Set(this.of(origin).map((d) => d.id)); return this.kept.used.filter((u) => mine.has(u.door)).slice(-n).reverse() }
  open(origin: string, path: string, change: boolean, now: number): Door {
    if (this.kept.doors.length >= MAX_DOORS) throw new Error(`There can be ${MAX_DOORS} open folders. Close one first.`)
    const real = realpathSync(path)
    if (this.of(origin).some((d) => { try { return d.kind === 'folder' && realpathSync(d.path) === real } catch { return false } })) throw new Error('That folder is open already.')
    const d: Door = { id: randomBytes(16).toString('hex'), kind: 'folder', origin, path: real, name: (basename(real) || real).replace(/\p{C}+/gu, ' ').trim().slice(0, 40) || 'Folder', change, connection: null, openedAt: now }
    this.kept = { ...this.kept, doors: [...this.kept.doors, d] }
    this.save()
    return d
  }
  /** The browser window for the agents of one house: there is one, or none. */
  browser(origin: string | null): Door | null { return this.of(origin).find((d) => d.kind === 'browser') ?? null }
  openBrowser(origin: string, now: number): Door {
    const old = this.browser(origin)
    if (old) return old
    if (this.kept.doors.length >= MAX_DOORS) throw new Error(`There can be ${MAX_DOORS} open doors. Close one first.`)
    const d: Door = { id: randomBytes(16).toString('hex'), kind: 'browser', origin, path: '', name: 'Browser window', change: true, connection: null, openedAt: now }
    this.kept = { ...this.kept, doors: [...this.kept.doors, d] }
    this.save()
    return d
  }
  /** A program, by the command that starts its tool server. Only the app's own page brings one here. */
  openProgram(origin: string, name: string, command: string, now: number): Door {
    if (this.kept.doors.length >= MAX_DOORS) throw new Error(`There can be ${MAX_DOORS} open doors. Close one first.`)
    const shown = name.replace(/\p{C}+/gu, ' ').trim().slice(0, 40)
    if (!shown) throw new Error('Give the program a name.')
    if (this.of(origin).some((d) => d.kind === 'program' && d.name.toLowerCase() === shown.toLowerCase())) throw new Error('There is a program of that name already.')
    const d: Door = { id: randomBytes(16).toString('hex'), kind: 'program', origin, path: '', command: command.trim(), name: shown, change: true, connection: null, openedAt: now }
    this.kept = { ...this.kept, doors: [...this.kept.doors, d] }
    this.save()
    return d
  }
  set(id: string, patch: Partial<Pick<Door, 'change' | 'connection'>>): Door | null {
    const old = this.kept.doors.find((d) => d.id === id)
    if (!old) return null
    const d = { ...old, ...patch }
    this.kept = { ...this.kept, doors: this.kept.doors.map((x) => (x === old ? d : x)) }
    this.save()
    return d
  }
  close(id: string): void {
    this.kept = { ...this.kept, doors: this.kept.doors.filter((d) => d.id !== id), used: this.kept.used.filter((u) => u.door !== id) }
    this.save()
  }
  note(u: Used): void {
    this.kept = { ...this.kept, used: [...this.kept.used, u].slice(-MAX_USED) }
    try { this.save() } catch { /* it was done all the same */ }
  }
}

// ---------------------------------------------------------------- one path below a door
type Place = { /** as the agent named it, cleaned */ shown: string; at: string; root: string; st: Stats | null }
/** Where a path of an agent leads. It never leaves the folder, not by "..", not through a link, and never into anything
 *  hidden. */
function placeOf(d: Door, given: unknown, o: { top?: boolean } = {}): Place {
  let root: string
  try { root = realpathSync(d.path); if (!statSync(root).isDirectory()) throw new Error() } catch { throw new No(410, 'that folder is not there any more on the computer') }
  const text = given === undefined || given === null ? '' : given
  if (typeof text !== 'string' || text.length > 1000) throw new No(400, 'a path is a text of up to 1000 characters')
  if (text.includes('\\')) throw new No(400, 'put / between the parts of a path')
  const parts = text.split('/').filter((p) => p !== '' && p !== '.')
  if (!parts.length && !o.top) throw new No(400, 'name a file or a folder in it, not the folder itself')
  for (const p of parts) {
    if (p === '..') throw new No(403, 'a path stays below the folder that was opened for you')
    if (hidden(p)) throw new No(403, 'names that begin with a dot stay closed')
    if (/[\u0000-\u001f\u007f<>:"|?*]/.test(p) || p.length > 255 || /[. ]$/.test(p)) throw new No(400, `${JSON.stringify(p.slice(0, 60))} cannot be the name of a file`)
  }
  const at = join(root, ...parts), shown = parts.join('/')
  // the deepest part that is there decides where it really is
  let there = at
  while (!existsSync(there) && statOf(there) === null) there = dirname(there)
  let real: string
  try { real = realpathSync(there) } catch { throw new No(403, 'that leads out of the folder') }
  if (!inside(root, real)) throw new No(403, 'that leads out of the folder that was opened for you')
  if (relative(root, real).split(sep).some(hidden)) throw new No(403, 'names that begin with a dot stay closed')
  return { shown, at, root, st: statOf(at) }
}
const text = (v: unknown): string => (typeof v === 'string' ? v : '')
const json = (v: unknown): DoorAnswer => ({ ok: true, type: 'application/json', body: Buffer.from(JSON.stringify(v)).toString('base64') })
const isText = (b: Buffer): boolean => { if (b.includes(0)) return false; try { new TextDecoder('utf-8', { fatal: true }).decode(b); return true } catch { return false } }
/** The first bytes of a file say whether it is a text. */
function startOf(at: string, n: number): Buffer {
  const fd = openSync(at, 'r')
  try { const b = Buffer.alloc(n); return b.subarray(0, readSync(fd, b, 0, n, 0)) } finally { closeSync(fd) }
}
/** A link is only followed where it stays in the folder; its own entry is never changed. */
const noLink = (p: Place) => { if (p.st?.isSymbolicLink()) throw new No(403, 'that is a link to somewhere else; it is left as it is') }
const mayChange = (d: Door) => { if (!d.change) throw new No(403, 'this folder is only open for reading; your person can change that in the Evoflock app on that computer') }
/** Missing folders on the way to a new file. */
function makeWay(p: Place, to: string): void {
  const todo: string[] = []
  for (let x = to; !existsSync(x); x = dirname(x)) todo.unshift(x)
  for (const x of todo) { if (!inside(p.root, x)) throw new No(403, 'that leads out of the folder'); mkdirSync(x, { mode: 0o755 }) }
}

type Tool = { changes: boolean; run(d: Door, a: Record<string, unknown>, trash: Trash): Promise<DoorAnswer> | DoorAnswer; what(a: Record<string, unknown>): string }
const TOOLS: Record<string, Tool> = {
  list_folder: { changes: false, what: (a) => text(a.path) || 'the folder itself', run(d, a) {
    const p = placeOf(d, a.path, { top: true })
    if (!p.st?.isDirectory() && !(p.st?.isSymbolicLink() && statSync(p.at).isDirectory())) throw new No(404, p.st ? 'that is a file, not a folder' : 'there is no such folder')
    const all = readdirSync(p.at).filter((n) => !hidden(n)).sort((x, y) => x.localeCompare(y))
    const entries = all.slice(0, MAX_LIST).flatMap((name) => {
      // a link that leads out of the folder, or to something hidden, is not shown at all
      try { const real = realpathSync(join(p.at, name)); if (!inside(p.root, real) || relative(p.root, real).split(sep).some(hidden)) return []; const st = statSync(real); return [{ name, kind: st.isDirectory() ? 'folder' : 'file', ...(st.isDirectory() ? {} : { size: st.size }), changed: new Date(st.mtimeMs).toISOString() }] } catch { return [] }
    })
    return json({ path: p.shown, entries, ...(all.length > MAX_LIST ? { note: `Only the first ${MAX_LIST} of ${all.length} are shown.` } : {}) })
  } },
  read_file: { changes: false, what: (a) => text(a.path), run(d, a) {
    const p = placeOf(d, a.path), st = fileOf(p)
    if (st.size > MAX_READ) throw new No(413, 'this file is larger than 20 MB')
    const b = readFileSync(p.at)
    if (!isText(b)) throw new No(415, 'this is not a text; get_file gets it as it is')
    const lines = b.toString('utf8').split(/\r\n|\n|\r/), from = a.from_line === undefined ? 1 : Number(a.from_line)
    if (!Number.isSafeInteger(from) || from < 1) throw new No(400, 'from_line is a whole number from 1')
    const out: string[] = []
    let size = 0
    for (let i = from - 1; i < lines.length && out.length < MAX_LINES; i++) { size += lines[i]!.length + 1; if (size > MAX_CHARS && out.length) break; out.push(lines[i]!.slice(0, MAX_CHARS)) }
    const next = from + out.length
    return json({ path: p.shown, from_line: from, text: out.join('\n'), lines: lines.length, ...(next <= lines.length ? { more_from_line: next } : {}) })
  } },
  get_file: { changes: false, what: (a) => text(a.path), run(d, a) {
    const p = placeOf(d, a.path), st = fileOf(p)
    if (st.size > MAX_GET) throw new No(413, 'this file is larger than 1 MB')
    return { ok: true, type: TYPES[extname(p.at).slice(1).toLowerCase()] ?? 'application/octet-stream', body: readFileSync(p.at).toString('base64') }
  } },
  find_files: { changes: false, what: (a) => [text(a.name) && `name “${text(a.name)}”`, text(a.text) && `words “${text(a.text)}”`].filter(Boolean).join(', '), run(d, a) {
    const name = text(a.name).toLowerCase(), words = text(a.text).toLowerCase()
    if (!name && !words) throw new No(400, 'give a part of a name, words that stand in the file, or both')
    if (name.length > 200 || words.length > 200) throw new No(400, 'look for something shorter')
    const p = placeOf(d, a.path, { top: true }), until = Date.now() + FIND_MS
    const hits: { path: string; line?: number; shows?: string }[] = []
    let seen = 0, cut = false
    const walk = (at: string, shown: string, deep: number): void => {
      let names: string[]
      try { names = readdirSync(at).filter((n) => !hidden(n)).sort((x, y) => x.localeCompare(y)) } catch { return }
      for (const n of names) {
        if (hits.length >= MAX_HITS || ++seen > MAX_SEEN || Date.now() > until) { cut = true; return }
        const here = join(at, n), rel = shown ? `${shown}/${n}` : n, st = statOf(here)
        if (!st || st.isSymbolicLink()) continue // a search follows no link
        if (st.isDirectory()) { if (deep < MAX_DEEP) walk(here, rel, deep + 1); else cut = true; continue }
        if (!st.isFile() || (name && !n.toLowerCase().includes(name))) continue
        if (!words) { hits.push({ path: rel }); continue }
        if (st.size > MAX_SEARCHED) continue
        let b: Buffer
        try { b = readFileSync(here) } catch { continue }
        if (!isText(b)) continue
        const lines = b.toString('utf8').split(/\r\n|\n|\r/), i = lines.findIndex((l) => l.toLowerCase().includes(words))
        if (i >= 0) hits.push({ path: rel, line: i + 1, shows: lines[i]!.trim().slice(0, 200) })
      }
    }
    if (p.st?.isDirectory()) walk(p.at, p.shown, 0); else throw new No(404, 'there is no such folder')
    return json({ found: hits, ...(cut ? { note: 'Not everything was looked through: there is too much. Look in a folder further in, or for something rarer.' } : {}) })
  } },
  write_file: { changes: true, what: (a) => `${text(a.path)}, ${text(a.text).length} characters`, async run(d, a, trash) {
    mayChange(d)
    const p = placeOf(d, a.path)
    noLink(p)
    if (typeof a.text !== 'string' || Buffer.byteLength(a.text) > MAX_WRITE) throw new No(413, 'a file that is written here is a text of up to 1 MB')
    if (a.replace !== undefined && typeof a.replace !== 'boolean') throw new No(400, 'replace is true or false')
    if (isProgram(basename(p.at), p.st) || inProgram(p.shown)) throw new No(403, 'a file that the computer can run, such as a script or a program, is never written from here')
    if (p.st && !p.st.isFile()) throw new No(409, 'there is a folder of that name')
    if (p.st && a.replace !== true) throw new No(409, 'there is a file of that name already; give replace to write over it. What was there goes to the bin')
    if (p.st) try { await trash(p.at) } catch { throw new No(500, 'what was there could not be put into the bin, so nothing was written') }
    try {
      makeWay(p, dirname(p.at))
      // never over something that came to be there meanwhile, and never through a link
      writeFileSync(p.at, a.text, { flag: 'wx', mode: 0o644 })
    } catch (err) { if (err instanceof No) throw err; throw new No(500, p.st ? 'the old file is in the bin, but the new one could not be written' : 'it could not be written', !!p.st) }
    return json({ written: p.shown, bytes: Buffer.byteLength(a.text), ...(p.st ? { note: 'What was there before is in the bin of that computer.' } : {}) })
  } },
  make_folder: { changes: true, what: (a) => text(a.path), run(d, a) {
    mayChange(d)
    const p = placeOf(d, a.path)
    if (runs(basename(p.at)) || inProgram(p.shown)) throw new No(403, 'nothing is made in or as something that the computer can run')
    if (p.st) throw new No(409, p.st.isDirectory() ? 'that folder is there already' : 'there is a file of that name')
    try { makeWay(p, p.at) } catch (err) { if (err instanceof No) throw err; throw new No(500, 'it could not be made') }
    return json({ made: p.shown })
  } },
  move: { changes: true, what: (a) => `${text(a.from)} to ${text(a.to)}`, run(d, a) {
    mayChange(d)
    const from = placeOf(d, a.from), to = placeOf(d, a.to)
    noLink(from)
    if (!from.st) throw new No(404, 'there is nothing of that name to move')
    if (to.st) throw new No(409, 'there is something of that name already; a move never writes over anything')
    if (inside(from.at, to.at)) throw new No(400, 'a folder cannot be moved into itself')
    // a move must not make a program out of something that was none
    if (inProgram(to.shown) || (runs(basename(to.at)) && extname(to.at).toLowerCase() !== extname(from.at).toLowerCase())) throw new No(403, 'a file is never renamed into one that the computer can run')
    try { makeWay(to, dirname(to.at)); renameSync(from.at, to.at) } catch (err) { if (err instanceof No) throw err; throw new No(500, 'it could not be moved', true) }
    return json({ moved: from.shown, to: to.shown })
  } },
  delete: { changes: true, what: (a) => text(a.path), async run(d, a, trash) {
    mayChange(d)
    const p = placeOf(d, a.path)
    noLink(p)
    if (!p.st) throw new No(404, 'there is nothing of that name')
    try { await trash(p.at) } catch { throw new No(500, 'it could not be put into the bin, so it is still there') }
    return json({ deleted: p.shown, note: 'It is in the bin of that computer, where your person can get it back.' })
  } },
}
function fileOf(p: Place): Stats {
  if (!p.st) throw new No(404, 'there is no such file')
  let st: Stats
  try { st = statSync(p.at) } catch { throw new No(404, 'there is no such file') }
  if (!st.isFile()) throw new No(400, 'that is a folder; list_folder shows what is in it')
  return st
}

/** Does what one call asks, if the door for it is open for this house, and keeps a line about it. It never throws. */
export async function useDoor(doors: Doors, origin: string | null, call: unknown, hands: Hands, now: () => number = Date.now): Promise<DoorAnswer> {
  const c = isObj(call) ? call : {}, name = String(c.tool).slice(0, 40)
  const d = typeof c.door === 'string' ? doors.get(c.door, origin) : null
  if (!d) return { ok: false, status: 403, error: 'that door is closed: your person closed it on their computer' }
  const a = isObj(c.inputs) ? c.inputs : {}
  let changes = true
  const note = (ok: boolean, what: string) => doors.note({ at: now(), door: d.id, name: d.name, tool: name, what: what.replace(/\p{C}+/gu, ' ').slice(0, 200), ok, changed: ok && changes })
  let what = ''
  try {
    let r: DoorAnswer
    if (d.kind === 'browser') {
      if (!hands.browser) throw new No(503, 'the browser window cannot be used on that computer right now')
      changes = hands.browser.changes(name); what = hands.browser.what(name, a)
      r = await hands.browser.use(name, a)
    } else if (d.kind === 'program') {
      if (!hands.program) throw new No(503, 'programs cannot be used on that computer right now')
      changes = hands.program.changes(name); what = hands.program.what(name, a)
      r = await hands.program.use(d, name, a)
    } else {
      const tool = Object.hasOwn(TOOLS, name) ? TOOLS[name]! : null
      if (!tool) { what = 'something this app does not know'; throw new No(404, `there is no tool ${JSON.stringify(name)} for a folder`) }
      changes = tool.changes; what = tool.what(a)
      r = await tool.run(d, a, hands.trash)
    }
    note(r.ok, what)
    return r
  } catch (err) {
    note(false, what)
    if (err instanceof No) return { ok: false, status: err.status, error: err.message, ...(err.unsure ? { unsure: true as const } : {}) }
    // what the system says can hold the full path, which stays here
    return { ok: false, status: 500, error: 'that computer could not do it' }
  }
}
