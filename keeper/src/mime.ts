import { randomBytes } from 'node:crypto'
import { domainToASCII } from 'node:url'
import { Refused } from './formats.ts'
import type { Node } from './imap.ts'

/** Mail as it travels, and as somebody reads it. */
const bytesOf = (s: string) => Buffer.from(s, 'latin1')
export function textOf(b: Buffer, charset: string | null | undefined): string {
  try { return new TextDecoder(charset || 'utf-8').decode(b) } catch { return new TextDecoder().decode(b) }
}
const unquote = (s: string, words = false) => bytesOf((words ? s.replace(/_/g, ' ') : s.replace(/[ \t]+$/gm, '').replace(/=\r?\n/g, '')).replace(/=([0-9a-f]{2})/gi, (_, h: string) => String.fromCharCode(parseInt(h, 16))))
/** The bytes of a part, by how it was packed. */
export const unpacked = (s: string, how: string | null): Buffer => (/^base64$/i.test(how ?? '') ? Buffer.from(s, 'base64') : /^quoted-printable$/i.test(how ?? '') ? unquote(s) : bytesOf(s))

/** A header as it reads: =?utf-8?Q?...?= in letters again. */
export function headText(s: string | null | undefined): string {
  if (!s) return ''
  // two such words in a row belong together, and a letter may be cut between them
  const joined = s.replace(/(=\?([^?\s]+)\?([bq])\?[^?]*)\?=\s+(?==\?\2\?\3\?)/gi, '$1?=')
  const words: string[] = []
  const out = joined.replace(/(?:=\?[^?\s]+\?[bq]\?[^?]*\?=)+/gi, (run) => {
    let text = '', had: Buffer[] = [], charset = ''
    const flush = () => { if (had.length) text += textOf(Buffer.concat(had), charset); had = [] }
    for (const [, c, how, what] of run.matchAll(/=\?([^?\s]+)\?([bq])\?([^?]*)\?=/gi)) {
      const set = c!.replace(/\*.*$/, '')
      if (set !== charset) { flush(); charset = set }
      had.push(how!.toLowerCase() === 'b' ? Buffer.from(what!, 'base64') : unquote(what!, true))
    }
    flush()
    words.push(text)
    return `\u0000${words.length - 1}\u0000`
  })
  return oneLine(textOf(bytesOf(out), 'utf-8').replace(/\u0000(\d+)\u0000/g, (_, i: string) => words[Number(i)] ?? ''))
}
const oneLine = (s: string) => s.replace(/[\p{Cc}\u2028\u2029]+/gu, ' ').replace(/\s+/g, ' ').trim()

/** A name out of the lists of an envelope: [name, route, mailbox, host]. */
export function peopleOf(n: Node | undefined): string[] {
  if (!Array.isArray(n)) return []
  return n.flatMap((a) => {
    if (!Array.isArray(a) || typeof a[2] !== 'string' || typeof a[3] !== 'string') return []
    const name = headText(a[0] as string | null), at = oneLine(textOf(bytesOf(`${a[2]}@${a[3]}`), 'utf-8'))
    return [name && name !== at ? `${name} <${at}>` : at]
  })
}

export type Part = { section: string; type: string; charset: string | null; how: string | null; size: number; name: string | null; /** it is meant to be a file */ file: boolean }
const pairs = (n: Node | undefined): Record<string, string> => (Array.isArray(n) ? Object.fromEntries(Array.from({ length: n.length >> 1 }, (_, i) => [String(n[2 * i]).toLowerCase(), String(n[2 * i + 1] ?? '')])) : {})
/** A value of these that may be cut in pieces, or say its letters: name*0*=utf-8''... */
function value(p: Record<string, string>, key: string): string | null {
  const pieces = p[`${key}*`] !== undefined ? [[`${key}*`, p[`${key}*`]!] as const] : Object.entries(p).filter(([k]) => new RegExp(`^${key}\\*\\d+\\*?$`).test(k)).sort(([a], [b]) => parseInt(a.slice(key.length + 1)) - parseInt(b.slice(key.length + 1)))
  if (!pieces.length) return headText(p[key]) || null
  let charset = 'utf-8'
  const all = pieces.map(([k, v], i) => {
    if (!k.endsWith('*')) return bytesOf(v)
    const m = i === 0 ? /^([^']*)'[^']*'(.*)$/s.exec(v) : null
    if (m) charset = m[1] || charset
    return bytesOf((m ? m[2]! : v).replace(/%([0-9a-f]{2})/gi, (_, h: string) => String.fromCharCode(parseInt(h, 16))))
  })
  return oneLine(textOf(Buffer.concat(all), charset)) || null
}
/** The parts of a mail that hold something, from what BODYSTRUCTURE says. */
export function partsOf(n: Node | undefined, at = ''): Part[] {
  if (!Array.isArray(n)) return []
  if (Array.isArray(n[0])) return n.filter((x, i) => Array.isArray(x) && n.slice(0, i).every(Array.isArray)).flatMap((x, i) => partsOf(x, at ? `${at}.${i + 1}` : String(i + 1)))
  const type = `${n[0]}/${n[1]}`.toLowerCase(), more = pairs(n[2])
  const where = n[type.startsWith('text/') ? 9 : type === 'message/rfc822' ? 11 : 8], shown = Array.isArray(where) ? String(where[0]).toLowerCase() : '', name = value(Array.isArray(where) ? pairs(where[1]) : {}, 'filename') ?? value(more, 'name')
  return [{ section: at || '1', type, charset: more.charset ?? null, how: n[5] as string | null, size: Number(n[6]) || 0, name, file: shown === 'attachment' || name !== null || !type.startsWith('text/') }]
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', hellip: '…', rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”', euro: '€', copy: '©', bull: '•', middot: '·', auml: 'ä', ouml: 'ö', uuml: 'ü', Auml: 'Ä', Ouml: 'Ö', Uuml: 'Ü', szlig: 'ß', eacute: 'é', egrave: 'è', agrave: 'à', zwnj: '', shy: '' }
const letter = (n: number) => (n > 0 && n < 0x110000 && (n < 0xd800 || n > 0xdfff) ? String.fromCodePoint(n) : '')
/** What a page says, without how it looks. Where a link leads is kept: that is often what a mail is about. */
export function plainOf(page: string): string {
  return page.replace(/<!--[^]*?(?:-->|$)/g, '').replace(/<(style|script|head|title)\b[^]*?(?:<\/\1\s*>|$)/gi, '')
    .replace(/\s+/g, ' ')
    .replace(/<a\b[^>]*?\bhref\s*=\s*(?:"([^"]*)"|'([^']*)')[^>]*>(.*?)<\/a\s*>/gi, (_, a: string | undefined, b: string | undefined, t: string) => { const to = a ?? b ?? '', words = t.replace(/<[^>]*>/g, '').trim(); return /^https?:/i.test(to) && words !== to ? `${t} (${to})` : t })
    .replace(/<li\b[^>]*>/gi, '\n- ').replace(/<(?:br|hr)\b[^>]*>/gi, '\n').replace(/<\/(?:td|th)\s*>/gi, ' ').replace(/<\/?(?:p|div|h[1-6]|tr|table|ul|ol|blockquote|section|article)\b[^>]*>/gi, '\n')
    .replace(/<[^>]*>/g, '')
    .replace(/&(?:#(\d{1,7})|#x([0-9a-f]{1,6})|([a-z]{2,8}));/gi, (all, d?: string, h?: string, w?: string) => (d ? letter(Number(d)) : h ? letter(parseInt(h, 16)) : ENTITIES[w!] ?? all))
    .replace(/[ \t\u00a0]+/g, ' ').replace(/ ?\n ?/g, '\n').replace(/\n{3,}/g, '\n\n').trim()
}

/** An address somebody typed: "a@b.org" or "Ann <a@b.org>". */
export type Person = { name: string; at: string }
export function personOf(s: string): Person {
  const m = /^(?:\s*"?([^"<>]*?)"?\s*<([^<>\s]+)>|\s*([^\s<>]+))\s*$/.exec(s), at = m?.[2] ?? m?.[3] ?? '', i = at.lastIndexOf('@')
  const host = domainToASCII(at.slice(i + 1))
  if (i < 1 || !/^[a-z0-9.!#$%&'*+/=?^_`{|}~-]{1,64}$/i.test(at.slice(0, i)) || !/^[a-z0-9-]+(\.[a-z0-9-]+)*$/i.test(host)) throw new Refused(400, `${JSON.stringify(s.slice(0, 100))} is not an e-mail address`)
  return { name: oneLine(m?.[1] ?? ''), at: `${at.slice(0, i)}@${host}` }
}

const folded = (b: Buffer) => b.toString('base64').replace(/.{76}(?=.)/g, '$&\r\n')
/** Words for a header: as they are, or packed where they have letters outside ASCII. A piece never cuts a letter. */
function words(s: string): string {
  if (/^[\x20-\x7e]*$/.test(s) && !s.includes('=?') && s.length < 900) return s
  const out: string[] = []
  let now = ''
  for (const c of s) { if (Buffer.byteLength(now + c) > 42) { out.push(now); now = '' } now += c }
  return [...out, now].map((x) => `=?utf-8?B?${Buffer.from(x).toString('base64')}?=`).join('\r\n ')
}
const person = (p: Person) => (p.name ? `${/^[\w ]*$/.test(p.name) ? p.name : /^[\x20-\x7e]*$/.test(p.name) ? `"${p.name.replace(/["\\]/g, '\\$&')}"` : words(p.name)} <${p.at}>` : p.at)
const people = (l: Person[]) => l.map(person).join(',\r\n ')
export type Attached = { name: string; type: string; data: Buffer }
export type Letter = { from: Person; to: Person[]; cc: Person[]; subject: string; text: string; /** the Message-ID of the mail it answers */ answers?: string; files: Attached[] }
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
/** A whole mail, ready to be sent. */
export function mailOf(l: Letter, now: number): Buffer {
  const d = new Date(now), two = (n: number) => String(n).padStart(2, '0')
  const text = `Content-Type: text/plain; charset=utf-8\r\nContent-Transfer-Encoding: base64\r\n\r\n${folded(Buffer.from(l.text.replace(/\r\n?|\n/g, '\r\n')))}\r\n`
  const head = [
    `Date: ${['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d.getUTCDay()]}, ${two(d.getUTCDate())} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()} ${two(d.getUTCHours())}:${two(d.getUTCMinutes())}:${two(d.getUTCSeconds())} +0000`,
    `From: ${person(l.from)}`, ...(l.to.length ? [`To: ${people(l.to)}`] : []), ...(l.cc.length ? [`Cc: ${people(l.cc)}`] : []), `Subject: ${words(oneLine(l.subject))}`,
    `Message-ID: <${randomBytes(16).toString('hex')}@${l.from.at.split('@').at(-1)}>`, ...(l.answers ? [`In-Reply-To: ${l.answers}`, `References: ${l.answers}`] : []), 'MIME-Version: 1.0',
  ].join('\r\n')
  if (!l.files.length) return Buffer.from(`${head}\r\n${text}`)
  const edge = `=_${randomBytes(12).toString('hex')}`
  const files = l.files.map((f) => {
    const plain = f.name.replace(/[^\x20-\x7e]|["\\]/g, '_'), full = encodeURIComponent(f.name).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16)}`)
    return `--${edge}\r\nContent-Type: ${f.type}; name="${plain}"\r\nContent-Disposition: attachment; filename="${plain}"${plain === f.name ? '' : `;\r\n filename*=utf-8''${full}`}\r\nContent-Transfer-Encoding: base64\r\n\r\n${folded(f.data)}\r\n`
  })
  return Buffer.from(`${head}\r\nContent-Type: multipart/mixed; boundary="${edge}"\r\n\r\n--${edge}\r\n${text}${files.join('')}--${edge}--\r\n`)
}
const TYPES: Record<string, string> = { txt: 'text/plain', md: 'text/markdown', html: 'text/html', csv: 'text/csv', json: 'application/json', pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml', mp3: 'audio/mpeg', wav: 'audio/wav', mp4: 'video/mp4', zip: 'application/zip', ics: 'text/calendar', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }
export const typeOf = (name: string) => TYPES[/\.([a-z0-9]+)$/i.exec(name)?.[1]!.toLowerCase() ?? ''] ?? 'application/octet-stream'
