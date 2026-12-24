import { Refused } from './formats.ts'
import { Wire, type Server } from './wire.ts'

/** What of IMAP is needed to find, read and sort mail. Texts are kept with one character for each byte: what they mean is
 *  decided where they are decoded. */
export type Node = string | null | Node[]
export type Folder = { name: string; /** as the server writes it */ raw: string; use: string | null; holds: boolean }
export type Opened = { validity: string; total: number }
/** The server said no to a command. */
export class SaidNo extends Refused { constructor(what: string) { super(422, `the mail server says no: ${clean(what)}`) } }

const MAX_DEEP = 60
const MAX_READ = 40 * 1024 * 1024
const clean = (s: string) => Buffer.from(s, 'latin1').toString('utf8').replace(/^\[[^\]]*\]\s*/, '').replace(/\p{C}+/gu, ' ').trim().slice(0, 200) || 'without a reason'
const PLAIN = /^[\x20-\x7e]*$/
const USES: Record<string, string> = { '\\sent': 'sent', '\\drafts': 'drafts', '\\trash': 'trash', '\\junk': 'junk', '\\archive': 'archive', '\\all': 'all' }

/** Folder names in the form of IMAP, where & begins letters outside ASCII. */
const swapped = (b: Buffer) => { const c = Buffer.from(b.subarray(0, b.length & ~1)); return c.swap16() }
export const fromFolder = (s: string) => s.replace(/&([^-]*)-/g, (_, b: string) => (b ? swapped(Buffer.from(b.replace(/,/g, '/'), 'base64')).toString('utf16le') : '&'))
export const toFolder = (s: string) => s.replace(/&/g, '&-').replace(/[^\x20-\x7e]+/g, (x) => `&${swapped(Buffer.from(x, 'utf16le')).toString('base64').replace(/=+$/, '').replace(/\//g, ',')}-`)

/** One answer of the server as nested lists. `parts`: its text, and after each part but the last what was sent as counted bytes. */
export function nodesOf(parts: string[]): Node[] {
  const top: Node[] = [], stack: Node[][] = [top]
  for (let p = 0; p < parts.length; p++) {
    if (p % 2) { stack.at(-1)!.push(parts[p]!); continue }
    const s = parts[p]!
    for (let i = 0; i < s.length;) {
      const c = s[i]!, now = stack.at(-1)!
      if (c <= ' ') i++
      else if (c === '(') { if (stack.length > MAX_DEEP) throw new Refused(502, 'it answered in a form that cannot be read'); const l: Node[] = []; now.push(l); stack.push(l); i++ }
      else if (c === ')') { if (stack.length > 1) stack.pop(); i++ }
      else if (c === '"') { const m = /"((?:[^"\\]|\\.)*)"?/y; m.lastIndex = i; const t = m.exec(s)!; now.push(t[1]!.replace(/\\(.)/g, '$1')); i = m.lastIndex }
      else {
        // BODY[1.2]<0> is one word, also with a space inside the brackets
        const m = /(?:[^\s()"[]|\[[^\]]*\]?)+/y; m.lastIndex = i; const t = m.exec(s)![0]
        now.push(t.toUpperCase() === 'NIL' ? null : t); i = m.lastIndex
      }
    }
  }
  return top
}

type Said = { text: string; parts: string[] }
export class Imap {
  readonly #wire: Wire
  #n = 0
  #can = new Set<string>()
  private constructor(wire: Wire) { this.#wire = wire }

  static async open(s: Server, user: string, password: string, signal: AbortSignal): Promise<Imap> {
    const wire = await Wire.open(s, signal, MAX_READ)
    const me = new Imap(wire)
    try {
      const hello = await wire.line()
      if (!/^\* (OK|PREAUTH)\b/i.test(hello)) throw new Refused(502, `the mail server does not want to talk: ${clean(hello.replace(/^\* \w+ ?/, ''))}`)
      if (s.later) {
        await me.#run(['STARTTLS'])
        await wire.encrypt(s.host)
      }
      await me.#ask()
      if (me.#can.has('AUTH=PLAIN') || !PLAIN.test(user + password)) await me.#signIn(user, password)
      else await me.#run([`LOGIN ${quoted(user)} ${quoted(password)}`], true)
      await me.#ask()
      return me
    } catch (err) { wire.close(); throw err }
  }
  async #ask(): Promise<void> {
    this.#can = new Set((await this.#run(['CAPABILITY'])).filter((r) => /^CAPABILITY /i.test(r.text)).flatMap((r) => r.text.toUpperCase().split(' ').slice(1)))
  }
  async #signIn(user: string, password: string): Promise<void> {
    await this.#run(['AUTHENTICATE PLAIN', Buffer.from(`\0${user}\0${password}`).toString('base64')], true)
  }
  /** One answer, with what it counts out in it. */
  async #next(): Promise<string[]> {
    const parts = [await this.#wire.line()]
    for (let m; (m = /~?\{(\d{1,10})\+?\}$/.exec(parts.at(-1)!)) !== null;) {
      parts[parts.length - 1] = parts.at(-1)!.slice(0, m.index)
      parts.push((await this.#wire.bytes(Number(m[1]))).toString('latin1'), await this.#wire.line())
    }
    return parts
  }
  /** One command. Each part of it but the first is only sent when the server asks for more. */
  async #run(send: (string | Buffer)[], signing = false): Promise<Said[]> {
    const tag = `a${++this.#n}`, said: Said[] = []
    let i = 0
    this.#wire.write(Buffer.concat([Buffer.from(`${tag} `), typeof send[0] === 'string' ? Buffer.from(send[0], 'latin1') : send[0]!, Buffer.from('\r\n')]))
    for (;;) {
      const parts = await this.#next(), l = parts[0]!
      if (l.startsWith('+')) {
        const more = send[++i]
        // a server that says why it refuses a sign-in wants an empty line back
this.#wire.write(more === undefined ? '\r\n' : Buffer.concat([typeof more === 'string' ? Buffer.from(more, 'latin1') : more, Buffer.from('\r\n')]))
      } else if (l.startsWith('* ')) {
        if (/^\* BYE\b/i.test(l) && send[0] !== 'LOGOUT') throw new Refused(502, `the mail server hung up: ${clean(l.slice(5))}`)
        said.push({ text: l.slice(2), parts: [l.slice(2), ...parts.slice(1)] })
      } else if (l.startsWith(`${tag} `)) {
        const [, how, why] = /^\S+ (\S+) ?(.*)$/.exec(l) ?? []
        if (how?.toUpperCase() !== 'OK') {
          if (signing) throw new Refused(401, `the mail server does not accept the name or password: ${clean(why ?? '')}`)
          throw new SaidNo(why ?? '')
        }
        return [...said, { text: `DONE ${why ?? ''}`, parts: [] }]
      } else throw new Refused(502, 'it answered in a form that cannot be read')
    }
  }

  async folders(): Promise<Folder[]> {
    // the uses are asked for where they are not told by themselves
    const all = await this.#run([this.#can.has('SPECIAL-USE') && this.#can.has('LIST-EXTENDED') ? 'LIST "" "*" RETURN (SPECIAL-USE)' : 'LIST "" "*"'])
    return all.filter((r) => /^LIST /i.test(r.text)).flatMap((r) => {
      const [, flags, , name] = nodesOf(r.parts)
      if (!Array.isArray(flags) || typeof name !== 'string') return []
      const is = flags.map((f) => String(f).toLowerCase())
      return [{ raw: name, name: fromFolder(name), use: is.map((f) => USES[f]).find(Boolean) ?? null, holds: !is.includes('\\noselect') && !is.includes('\\nonexistent') }]
    })
  }
  /** Opens a folder. `look`: nothing in it can be changed. */
  async open(raw: string, look: boolean): Promise<Opened> {
    const all = await this.#run([`${look ? 'EXAMINE' : 'SELECT'} ${quoted(raw)}`]), of = (re: RegExp) => all.map((r) => re.exec(r.text)?.[1]).find(Boolean)
    return { validity: of(/\[UIDVALIDITY (\d+)\]/i) ?? '0', total: Number(of(/^(\d+) EXISTS/i) ?? 0) }
  }
  /** The numbers of the mails that fit, the newest first. `words`: conditions; a text in one is a Buffer. */
  async search(words: (string | Buffer)[]): Promise<number[]> {
    const wide = words.some((w) => Buffer.isBuffer(w) && w.some((b) => b > 126 || b < 32)), parts: Buffer[] = []
    let now: Buffer = Buffer.from(`UID SEARCH${wide ? ' CHARSET UTF-8' : ''}`)
    const add = (b: string | Buffer) => { now = Buffer.concat([now, typeof b === 'string' ? Buffer.from(b, 'latin1') : b]) }
    for (const w of words) {
      if (typeof w === 'string') add(` ${w}`)
      else if (!wide) add(` ${quoted(w.toString('latin1'))}`)
      else { add(` {${w.length}}`); parts.push(now); now = w }
    }
    const all = await this.#run([...parts, now])
    return all.filter((r) => /^SEARCH\b/i.test(r.text)).flatMap((r) => r.text.split(' ').slice(1).map(Number)).filter((n) => Number.isSafeInteger(n) && n > 0).sort((a, b) => b - a)
  }
  /** What is asked for of some mails, by their numbers. */
  async fetch(uids: number[], what: string): Promise<Map<number, Map<string, Node>>> {
    const out = new Map<number, Map<string, Node>>()
    if (!uids.length) return out
    for (const r of await this.#run([`UID FETCH ${uids.join(',')} (UID ${what})`])) {
      if (!/^\d+ FETCH /i.test(r.text)) continue
      const list = nodesOf(r.parts)[2]
      if (!Array.isArray(list)) continue
      const m = new Map<string, Node>()
      for (let i = 0; i + 1 < list.length; i += 2) m.set(String(list[i]).toUpperCase(), list[i + 1]!)
      const uid = Number(m.get('UID'))
      if (uids.includes(uid)) out.set(uid, new Map([...(out.get(uid) ?? []), ...m]))
    }
    return out
  }
  async flag(uids: number[], how: '+' | '-', flag: string): Promise<void> { await this.#run([`UID STORE ${uids.join(',')} ${how}FLAGS.SILENT (${flag})`]) }
  async move(uids: number[], to: string): Promise<void> {
    const which = uids.join(',')
    if (this.#can.has('MOVE')) { await this.#run([`UID MOVE ${which} ${quoted(to)}`]); return }
    // without UIDPLUS, taking away the old ones would also take others that are marked
    if (!this.#can.has('UIDPLUS')) throw new Refused(422, 'this mail server cannot move mail')
    await this.#run([`UID COPY ${which} ${quoted(to)}`])
    await this.#run([`UID STORE ${which} +FLAGS.SILENT (\\Deleted)`])
    await this.#run([`UID EXPUNGE ${which}`])
  }
  async append(to: string, flags: string, mail: Buffer): Promise<void> { await this.#run([`APPEND ${quoted(to)} (${flags}) {${mail.length}}`, mail]) }
  async close(): Promise<void> { try { this.#wire.write(`a${++this.#n} LOGOUT\r\n`) } catch { /* it is over anyway */ } this.#wire.close() }
}
const quoted = (s: string) => {
  if (!PLAIN.test(s)) throw new Refused(400, 'that name cannot be given to the mail server')
  return `"${s.replace(/["\\]/g, '\\$&')}"`
}
