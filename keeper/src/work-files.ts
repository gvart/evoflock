import { spawn } from 'node:child_process'
import { closeSync, createReadStream, existsSync, fstatSync, mkdirSync, openSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Owner } from './creature-fs.ts'
import { writeLongAs } from './creature-fs.ts'
import { homeLater, WORK } from './home-files.ts'
import { Refused } from './minds.ts'

/** The files of training by work (training-works.ts): what a copy made is taken out of its home before it is gone, and everything
 *  that could tell the person whose it is is taken out of the file. The picture and the sound stay as they were made. */

export type WorkKind = 'film' | 'picture' | 'sound'
/** One format for each kind: two files of different formats could be told apart. */
export const FILE: Record<WorkKind, { name: string; ext: string; says: string }> = {
  film: { name: 'work.mp4', ext: 'mp4', says: 'an MP4 with H.264 (yuv420p) and, if there is sound, AAC' },
  picture: { name: 'work.png', ext: 'png', says: 'a PNG' },
  sound: { name: 'work.mp3', ext: 'mp3', says: 'an MP3' },
}
/** It goes to Talk through the helper in one piece, like any file of a home. */
export const MAX_WORK = 20 * 1024 * 1024
const COPY_MS = 10 * 60_000, MAX_PROGRAMS_MB = 2048

/** The boxes of an MP4 in one stretch of it; null when they do not fit into each other. */
function boxes(b: Buffer, from: number, to: number): { type: string; at: number; body: number; end: number }[] | null {
  const out = []
  for (let at = from; at < to;) {
    if (at + 8 > to) return null
    let size = b.readUInt32BE(at), body = at + 8
    if (size === 1) { if (at + 16 > to) return null; size = Number(b.readBigUInt64BE(at + 8)); body = at + 16 } else if (size === 0) size = to - at
    if (size < body - at || at + size > to) return null
    out.push({ type: b.toString('latin1', at + 4, at + 8), at, body, end: at + size })
    at += size
  }
  return out
}
/** Notes about a film become empty room of the same size, so that nothing else in the file has to move. */
function film(b: Buffer): Buffer | null {
  const top = boxes(b, 0, b.length)
  if (!top || top[0]?.type !== 'ftyp' || !top.some((x) => x.type === 'moov') || !top.some((x) => x.type === 'mdat')) return null
  const out = Buffer.from(b)
  const walk = (l: NonNullable<ReturnType<typeof boxes>>): boolean => l.every((x) => {
    if (x.type === 'udta' || x.type === 'meta' || x.type === 'uuid' || x.type === 'free' || x.type === 'skip') { out.write('free', x.at + 4, 'latin1'); out.fill(0, x.body, x.end); return true }
    // when it was made, and what the program called its tracks
    if (x.type === 'mvhd' || x.type === 'tkhd' || x.type === 'mdhd') { const v = out[x.body], n = v === 1 ? 16 : 8; if (x.body + 4 + n > x.end) return false; out.fill(0, x.body + 4, x.body + 4 + n); return true }
    if (x.type === 'hdlr') { if (x.body + 24 < x.end) out.fill(0, x.body + 24, x.end); return true }
    if (['moov', 'trak', 'mdia', 'minf'].includes(x.type)) { const l = boxes(out, x.body, x.end); return l !== null && walk(l) }
    return true
  })
  return walk(top) ? out : null
}
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
/** What a picture is drawn from; every other part of the file is only about it. */
const DRAWN = new Set(['IHDR', 'PLTE', 'IDAT', 'IEND', 'tRNS', 'gAMA', 'cHRM', 'sRGB', 'acTL', 'fcTL', 'fdAT'])
function picture(b: Buffer): Buffer | null {
  if (b.length < 8 || !b.subarray(0, 8).equals(PNG)) return null
  const out = [b.subarray(0, 8)]
  let data = false
  for (let at = 8; at + 12 <= b.length;) {
    const end = at + 12 + b.readUInt32BE(at), type = b.toString('latin1', at + 4, at + 8)
    if (end > b.length) return null
    if (DRAWN.has(type)) out.push(b.subarray(at, end))
    data ||= type === 'IDAT'
    // whatever stands behind the end is no picture
    if (type === 'IEND') return data ? Buffer.concat(out) : null
    at = end
  }
  return null
}
/** A size of an ID3 tag: seven bits of each byte. */
const sound7 = (b: Buffer, at: number) => ((b[at]! & 0x7f) << 21) | ((b[at + 1]! & 0x7f) << 14) | ((b[at + 2]! & 0x7f) << 7) | (b[at + 3]! & 0x7f)
function sound(b: Buffer): Buffer | null {
  let at = 0, end = b.length
  while (at + 10 <= end && b.toString('latin1', at, at + 3) === 'ID3') at += 10 + sound7(b, at + 6) + (b[at + 5]! & 0x10 ? 10 : 0)
  if (end - at >= 128 && b.toString('latin1', end - 128, end - 125) === 'TAG') end -= 128
  if (end - at >= 32 && b.toString('latin1', end - 32, end - 24) === 'APETAGEX') { const size = b.readUInt32LE(end - 20) + (b.readUInt32LE(end - 12) & 0x80000000 ? 32 : 0); if (size > end - at) return null; end -= size }
  // a frame of sound begins here, or it is no MP3
  return end - at > 4 && b[at] === 0xff && (b[at + 1]! & 0xe6) === 0xe2 ? b.subarray(at, end) : null
}
/** The file without anything that is only about it; null when it is not what it should be, or was not finished. */
export function bare(kind: WorkKind, b: Buffer): Buffer | null { try { return { film, picture, sound }[kind](b) } catch { return null } }

/** Its size and length, as the file itself says them. Read here and not played, as nothing that a copy made is opened by a program
 *  of this computer. What cannot be read is left out. */
export type Form = { width?: number; height?: number; seconds?: number }
/** Samples in a frame of an MP3, its bitrates by the thousand, and its rates, for MPEG 1 and for 2 and 2.5. */
const MP3_KBIT = [[0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320], [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160]] as const, MP3_RATE = [44100, 48000, 32000] as const
function mp3Seconds(b: Buffer): number | undefined {
  let s = 0, at = 0
  while (at + 4 <= b.length) {
    const v = (b[at + 1]! >> 3) & 3, kbit = MP3_KBIT[v === 3 ? 0 : 1][b[at + 2]! >> 4], rate = MP3_RATE[(b[at + 2]! >> 2) & 3]
    if (b[at] !== 0xff || (b[at + 1]! & 0xe6) !== 0xe2 || v === 1 || !kbit || !rate) return undefined
    const hz = rate / (v === 3 ? 1 : v === 2 ? 2 : 4), samples = v === 3 ? 1152 : 576
    at += Math.floor((samples / 8) * kbit * 1000 / hz) + ((b[at + 2]! >> 1) & 1)
    // the first frame can hold notes about the others in place of sound
    if (s > 0 || !/Xing|Info/.test(b.toString('latin1', 0, 200))) s += samples / hz; else s = 1e-9
  }
  return s || undefined
}
function filmForm(b: Buffer): Form {
  const out: Form = {}, within = (type: string, from: number, to: number) => (boxes(b, from, to) ?? []).filter((x) => x.type === type), [moov] = within('moov', 0, b.length)
  if (!moov) return out
  const [mvhd] = within('mvhd', moov.body, moov.end)
  if (mvhd) { const v1 = b[mvhd.body] === 1, at = mvhd.body + (v1 ? 20 : 12), scale = b.readUInt32BE(at), long = v1 ? Number(b.readBigUInt64BE(at + 4)) : b.readUInt32BE(at + 4); if (scale && long && long / scale < 86_400) out.seconds = long / scale }
  for (const t of within('trak', moov.body, moov.end)) for (const k of within('tkhd', t.body, t.end)) {
    // where it stands on the screen: turned by a quarter, its sides change places
    const at = k.body + (b[k.body] === 1 ? 52 : 40), w = b.readUInt32BE(at + 36) / 65536, h = b.readUInt32BE(at + 40) / 65536, turned = b.readInt32BE(at) === 0 && b.readInt32BE(at + 4) !== 0
    if (w && h && !out.width) Object.assign(out, { width: Math.round(turned ? h : w), height: Math.round(turned ? w : h) })
  }
  return out
}
export function formOf(kind: WorkKind, b: Buffer): Form {
  try {
    if (kind === 'film') return filmForm(b)
    if (kind === 'picture') return { width: b.readUInt32BE(16), height: b.readUInt32BE(20) }
    const seconds = mp3Seconds(b)
    return seconds ? { seconds } : {}
  } catch { return {} }
}

const NAME = /^[0-9a-f]{12}$/
/** Where the works lie between their making and the choice, on the side of the lab: nobody who lives here can read there. */
export function workFiles(dir: string) {
  const at = (name: string) => { if (!NAME.test(name)) throw new Refused(400, 'bad name'); return join(dir, name) }
  return {
    /** Takes a work out of the home of whoever made it. null: there is none that can be used. */
    async take(owner: Owner, home: string, kind: WorkKind, name: string): Promise<{ size: number; form: Form } | null> {
      const r = await homeLater(owner, { op: 'read', home, project: WORK, parts: [FILE[kind].name], max: MAX_WORK })
      const b = Buffer.isBuffer(r) ? bare(kind, r) : null
      if (!b) return null
      mkdirSync(dir, { recursive: true, mode: 0o700 })
      writeFileSync(at(name), b, { mode: 0o600 })
      return { size: b.length, form: formOf(kind, b) }
    },
    read: (name: string): Promise<Buffer> => new Promise((done, no) => { const l: Buffer[] = []; createReadStream(at(name)).on('data', (x) => l.push(x as Buffer)).on('error', no).on('end', () => done(Buffer.concat(l))) }),
    /** Gives it to somebody who lives here, into its home. */
    async give(owner: Owner, home: string, name: string, to: string): Promise<void> {
      const fd = openSync(at(name), 'r')
      try { if (!fstatSync(fd).isFile()) throw new Error('no file'); await writeLongAs(owner, home, join(home, WORK, to), fd, 60_000, new AbortController().signal) } finally { closeSync(fd) }
    },
    remove: (name: string): void => rmSync(at(name), { force: true }),
    /** Takes away what no work names any more. What is new may just be on its way into one. */
    sweep(keep: ReadonlySet<string>, now: number): void { if (existsSync(dir)) for (const f of readdirSync(dir)) if (NAME.test(f) && !keep.has(f) && now - statSync(join(dir, f)).mtimeMs > 24 * 3_600_000) rmSync(join(dir, f), { force: true }) },
  }
}

/** A folder in a home by the way down to it, as its owner names it. */
export function programFolder(v: unknown): string {
  const s = typeof v === 'string' ? v.trim().replace(/^(~\/|\.\/)/, '').replace(/\/+$/, '') : '', parts = s.split('/')
  if (!s || s.length > 200 || parts.length > 6 || s.startsWith('/') || parts.some((p) => !/^\w[\w.+@ -]*$/.test(p))) throw new Refused(400, 'programs are folders in your home folder, such as programs/blender. ffmpeg is there without that')
  return s
}
/** Copies folders with programs from one home to another. Each side is read and written by whoever it belongs to, so a link leads
 *  nobody to what they could not reach themselves. */
export async function bringPrograms(from: { owner: Owner; home: string }, to: { owner: Owner; home: string }, folders: string[], stop: AbortSignal): Promise<void> {
  const env = { PATH: '/usr/local/bin:/usr/bin:/bin' }, signal = AbortSignal.any([stop, AbortSignal.timeout(COPY_MS)]), as = (o: Owner) => ({ uid: o.uid, gid: o.gid, env, signal, killSignal: 'SIGKILL' as const })
  const ran = (p: ReturnType<typeof spawn>) => new Promise<number | null>((done, no) => { p.on('error', no); p.on('close', done) })
  for (const f of folders) {
    const parts = f.split('/'), name = parts.at(-1)!, up = join(from.home, WORK, ...parts.slice(0, -1)), into = join(to.home, WORK, 'programs')
    const du = spawn('du', ['-sm', '--', name], { ...as(from.owner), cwd: up, stdio: ['ignore', 'pipe', 'ignore'] })
    let said = ''
    du.stdout!.on('data', (x: Buffer) => { said += x.toString() })
    const code = await ran(du).catch((err: NodeJS.ErrnoException) => { if (signal.aborted) throw err; return 1 }), mb = Number.parseInt(said, 10)
    if (code !== 0 || !Number.isFinite(mb)) throw new Refused(409, `the folder ${f} with a program is not there, or cannot be read`)
    if (mb > MAX_PROGRAMS_MB) throw new Refused(409, `the folder ${f} has ${mb} MB; a program may have ${MAX_PROGRAMS_MB} MB`)
    const mk = spawn('mkdir', ['-p', into], { ...as(to.owner), stdio: 'ignore' })
    if (await ran(mk) !== 0) throw new Error('no folder for the programs')
    const out = spawn('tar', ['-cf', '-', '--', name], { ...as(from.owner), cwd: up, stdio: ['ignore', 'pipe', 'ignore'] }), put = spawn('tar', ['-xf', '-', '--no-same-owner', '-C', into], { ...as(to.owner), cwd: '/', stdio: ['pipe', 'ignore', 'ignore'] })
    put.stdin!.on('error', () => { /* its own end says why */ })
    out.stdout!.pipe(put.stdin!)
    const [a, b] = await Promise.all([ran(out), ran(put)])
    if (a !== 0 || b !== 0) throw new Refused(409, `the program in ${f} could not be copied; there may be too little room on the disk`)
  }
}
