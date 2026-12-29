import { createHash } from 'node:crypto'
import { Invalid } from './settings.ts'

/** The files that travel with an agent: programs somebody made for its work, and what they read. Its .genome names each with a
 *  checksum, so a signature covers them; what is in them lies in this house, by that checksum. Nothing is ever started here:
 *  they are given to a new agent, into its own home, and only after a person allowed exactly these. This file is plain functions only,
 *  which the site takes too; where they lie is agent-files.ts. */

export type BroughtFile = { /** where it lies below `files` in the home of the new agent */ path: string; size: number; sha256: string; /** whoever wrote the draft says it is a program */ run?: true; about?: string }
export const MAX_FILES = 200, MAX_FILE_BYTES = 10 * 1024 * 1024

const NAME = /^[\p{L}\p{N}_@+(][\p{L}\p{N} ._@+(),=-]{0,99}$/u
// packages and archives nobody can read, keys, and what an agent would take for an order to it
const NEVER = /^(node_modules|venv.*|__pycache__|claude(\.local)?\.md|agents\.md|gemini\.md|accounts\.json|id_(rsa|ed25519|ecdsa|dsa).*|.*\.(env|pem|key|p12|pfx|keystore|kdbx|zip|tar|t?gz|tgz|bz2|xz|zst|7z|rar|jar|whl|dmg|iso|sqlite|db))$/i
export const SHA = /^[0-9a-f]{64}$/

const goodPath = (p: unknown): p is string => typeof p === 'string' && p.length <= 200 && p.split('/').length <= 8 && p.split('/').every((x) => NAME.test(x) && !x.includes('..') && !/[ .]$/.test(x) && !NEVER.test(x))
/** Reads the list in a .genome; throws in words when it is not right. */
export function parseBrought(v: unknown, tidy: (t: string, max: number) => string): BroughtFile[] {
  if (!Array.isArray(v) || v.length > MAX_FILES) throw new Invalid(`an agent may bring up to ${MAX_FILES} files`)
  const seen = new Set<string>(), sizes = new Map<string, number>()
  let all = 0
  const l = v.map((f: unknown): BroughtFile => {
    const x = (typeof f === 'object' && f !== null ? f : {}) as Record<string, unknown>
    if (!goodPath(x.path)) throw new Invalid('one of its files has a name that is not allowed')
    if (!Number.isSafeInteger(x.size) || (x.size as number) < 0 || typeof x.sha256 !== 'string' || !SHA.test(x.sha256) || !(x.run === undefined || x.run === true) || !(x.about === undefined || (typeof x.about === 'string' && x.about.length <= 200))) throw new Invalid(`its file ${x.path}`)
    const low = x.path.normalize('NFKC').toLowerCase()
    if (seen.has(low) || (sizes.has(x.sha256) && sizes.get(x.sha256) !== x.size)) throw new Invalid(`its file ${x.path} is named twice`)
    seen.add(low); sizes.set(x.sha256, x.size as number)
    all += x.size as number
    const about = x.about ? tidy(x.about as string, 200) : ''
    return { path: x.path, size: x.size as number, sha256: x.sha256, ...(x.run ? { run: true as const } : {}), ...(about ? { about } : {}) }
  })
  // a file can't be a folder too
  for (const p of seen) for (let i = p.indexOf('/'); i > 0; i = p.indexOf('/', i + 1)) if (seen.has(p.slice(0, i))) throw new Invalid(`its file ${p.slice(0, i)} is a folder too`)
  if (all > MAX_FILE_BYTES) throw new Invalid(`an agent may bring files of ${MAX_FILE_BYTES / 1024 / 1024} MB in all`)
  return l
}
/** By this a yes is known: it is for these files as they are, and for no others. */
export const filesMark = (l: BroughtFile[]): string => createHash('sha256').update(JSON.stringify(l.map((f) => [f.path, f.sha256, f.size, !!f.run]))).digest('hex').slice(0, 16)

// ---- what one is
const isText = (b: Buffer): boolean => { if (b.includes(0)) return false; try { new TextDecoder('utf-8', { fatal: true }).decode(b); return true } catch { return false } }
/** program: words a computer follows. finished: a program nobody can read. media: a recording or a film. */
export type Sort = 'program' | 'finished' | 'media' | 'text' | 'picture' | 'letters' | 'other'
/** What to look at twice. net: it asks a server. deletes: it deletes files. hidden: it starts what it puts together itself. unread: nobody can read it. key: something like a password or key in it. */
export type FileOdd = 'net' | 'deletes' | 'hidden' | 'unread' | 'key'
export type Looked = BroughtFile & { sort: Sort; odd: FileOdd[]; /** why it can't go along, whatever anybody ticks */ never?: 'key' | 'gone'; /** a person's own thing, perhaps: it goes only when it is ticked */ stays?: true }
/** Whether it can be public: never what nobody can read, a recording, or anything with a key in it. */
export const canBePublic = (f: Looked): boolean => !f.never && !f.stays && f.sort !== 'finished' && f.sort !== 'other'
const starts = (b: Buffer, ...l: string[]) => l.some((x) => b.subarray(0, x.length / 2).toString('hex') === x)
const EXT = /\.([a-z0-9]+)$/i
const LETTERS = new Set(['ttf', 'otf', 'woff', 'woff2']), PICTURES = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp']), MEDIA = new Set(['mp3', 'ogg', 'oga', 'opus', 'wav', 'm4a', 'aac', 'flac', 'mp4', 'm4v', 'mov', 'mkv', 'webm', 'avi', 'aiff', 'amr'])
const RUNS = new Set(['js', 'mjs', 'cjs', 'ts', 'mts', 'cts', 'jsx', 'tsx', 'py', 'sh', 'bash', 'zsh', 'rb', 'pl', 'php', 'lua', 'r', 'html', 'htm', 'svg'])
// what it is by its first bytes, whatever its name says
const isFinished = (b: Buffer) => starts(b, '7f454c46', '4d5a', 'cffaedfe', 'cefaedfe', 'cafebabe', 'feedface', 'feedfacf', '0061736d', '504b0304', '1f8b', '425a68', 'fd377a585a00', '377abcaf271c')
const isMedia = (b: Buffer) => starts(b, '494433', '4f676753', '664c6143', '1a45dfa3', '464f524d') || (starts(b, '52494646') && b.toString('latin1', 8, 12) !== 'WEBP') || b.toString('latin1', 4, 8) === 'ftyp' || (b.length > 2 && b[0] === 0xff && (b[1]! & 0xe6) === 0xe2)
/** Shapes that only keys have: a file with one never goes along. */
const KEYS = /-----BEGIN [A-Z ]*PRIVATE KEY|\b(sk-(ant-|proj-)?[A-Za-z0-9_-]{20,}|gh[posru]_[A-Za-z0-9]{30,}|github_pat_\w{30,}|glpat-[\w-]{20,}|xox[abprs]-[\w-]{10,}|(AKIA|ASIA)[A-Z0-9]{16}|AIza[\w-]{35}|hf_[A-Za-z0-9]{30,})/
const LIKE_KEY = /\b(pass(word|wd|phrase)?|secret|api[_-]?key|access[_-]?key|token)\b["']?\s*[:=]\s*["'][^"'\s]{8,}["']/i
const NET = /\bfetch\s*\(|\bXMLHttpRequest\b|\bWebSocket\b|\b(curl|wget|ssh|scp|rsync|netcat)\s+\S|require\(\s*['"](node:)?(https?|net|tls|dgram|http2)['"]|from\s+['"](node:)?(https?|net|tls|dgram|http2)['"]|\b(import|from)\s+(requests|urllib|httpx|aiohttp|socket|http\.client|smtplib|ftplib)\b|\bnpm\s+(i|install|ci)\b|\bnpx\s|\bpip3?\s+install\b|\/dev\/tcp\//
const DELETES = /\brm\s+-\w*[rf]|\brm(Sync|dirSync|dir)?\s*\(|\bunlink(Sync)?\s*\(|\brmtree\s*\(|\bos\.(remove|unlink)\s*\(|\bfind\b.*-delete\b|\bshred\s/
const HIDDEN = /\beval\s*[("'$`]|\bnew\s+Function\s*\(|\bexec\s*\(\s*(compile|base64|bytes|codecs|zlib)|base64\s+(-d|--decode|-D)|\batob\s*\(|\|\s*(ba|z)?sh\b|\bmarshal\.loads|\bvm\.run/
/** Looks into one. It finds the plain cases only: nobody can say of a program that it is harmless. `secrets`: passwords and keys that this house knows. */
export function lookInto(f: BroughtFile, b: Buffer, secrets: string[] = []): Looked {
  const ext = EXT.exec(f.path)?.[1]?.toLowerCase() ?? '', plain = isText(b), odd: FileOdd[] = []
  const sort: Sort = isFinished(b) ? 'finished' : isMedia(b) || (!plain && MEDIA.has(ext)) ? 'media' : plain && (f.run || RUNS.has(ext) || starts(b, '2321')) ? 'program' : plain ? 'text' : PICTURES.has(ext) && starts(b, '89504e47', 'ffd8ff', '47494638', '52494646') ? 'picture' : LETTERS.has(ext) && starts(b, '00010000', '4f54544f', '774f4646', '774f4632', '74727565') ? 'letters' : f.run ? 'finished' : 'other'
  if (sort === 'finished' || sort === 'other') odd.push('unread')
  // inside what is no text too: a key can stand in the notes of a picture
  const t = b.toString(plain ? 'utf8' : 'latin1'), key = KEYS.test(t) || secrets.some((s) => s.trim().length >= 6 && b.includes(s))
  if (plain && LIKE_KEY.test(t)) odd.push('key')
  if (sort === 'program') { if (NET.test(t)) odd.push('net'); if (DELETES.test(t)) odd.push('deletes'); if (HIDDEN.test(t) || t.split('\n').some((l) => l.length > 5000)) odd.push('hidden') }
  return { ...f, sort, odd, ...(key ? { never: 'key' as const } : {}), ...(sort === 'media' ? { stays: true as const } : {}) }
}
