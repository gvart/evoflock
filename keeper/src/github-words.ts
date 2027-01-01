import { createHash } from 'node:crypto'
import { inflateSync } from 'node:zlib'

/** At GitHub the work is Evoflock's, or that of the person. Which program or model wrote it stands nowhere, also when a program adds such a line by itself. */
const AI = 'claude|chatgpt|gpt-?\\d|openai|codex|gemini|(?:github )?copilot|cursor(?: ?agent)?|aider|devin|an? (?:ai|llm)\\b'
// Claude is a first name too, so as a co-author it needs more than that
const MATE = /^\s*(?:co-?authored|co-?developed|assisted|generated|signed-off|reviewed)-by\s*:\s*(?:.*@(?:[\w.-]+\.)?(?:anthropic|openai|cursor)\.com\b|claude(?:[ -](?:code|opus|sonnet|haiku|fable|ai)\b|\s*(?:\(|$|<noreply@))|(?:chatgpt|gpt-?\d|openai|codex|gemini|(?:github )?copilot|cursor(?: ?agent)?|aider|devin)\b)/i
const MADE = new RegExp(`^[^\\p{L}]*(?:generated|made|created|written|built) (?:with|by|using) (?:the help of )?[^\\p{L}]{0,3}(?:${AI})`, 'iu')
const SESSION = /^\s*claude-session\s*:/i
/** The first line in a text that says so, or null. */
export const aiLine = (text: string): string | null => text.split('\n').find((l) => MATE.test(l) || MADE.test(l) || SESSION.test(l))?.trim() ?? null
/** The text without such lines. */
export function withoutAi(text: unknown): string {
  const all = String(text)
  return aiLine(all) === null ? all : all.split('\n').filter((l) => aiLine(l) === null).join('\n').replace(/\n{3,}/g, '\n\n').replace(/(?:\s|\n---)+$/, '')
}

const MAX_ONE = 1024 * 1024
export type Commit = { id: string; text: string }
/** What a change of one thing into another makes of it, as git writes that. null: it does not fit. */
function changed(base: Buffer, d: Buffer): Buffer | null {
  let at = 0
  const size = () => { let n = 0, by = 1, c: number; do { c = d[at++]!; n += (c & 127) * by; by *= 128 } while (c & 128); return n }
  if (size() !== base.length) return null
  const end = size(), out: Buffer[] = []
  while (at < d.length) {
    const c = d[at++]!
    if (c & 128) {
      let from = 0, n = 0
      for (let i = 0; i < 4; i++) if (c & (1 << i)) from += d[at++]! * 256 ** i
      for (let i = 0; i < 3; i++) if (c & (16 << i)) n += d[at++]! * 256 ** i
      out.push(base.subarray(from, from + (n || 65536)))
    } else if (c) { out.push(d.subarray(at, at + c)); at += c } else return null
  }
  const all = Buffer.concat(out)
  return all.length === end ? all : null
}
/** Reads the commits at the beginning of what git sends, where it puts them, and stops at the first file or folder. It is fed as the bytes come. */
export function commitReader(): { /** everything from the word PACK on, so far; true: nothing more is wanted */ read(b: Buffer): boolean; commits: Commit[] } {
  const commits: Commit[] = [], known = new Map<string | number, Buffer>()
  let at = 12, left = -1
  const one = (b: Buffer): 'more' | 'end' | 'next' => {
    const start = at
    let p = at, c = b[p++]
    if (c === undefined) return 'more'
    const type = (c >> 4) & 7
    while (c & 128) { c = b[p++]; if (c === undefined) return 'more' }
    if (type === 2 || type === 3 || type === 0 || type === 5) return 'end'
    let base: Buffer | undefined
    if (type === 6) {
      c = b[p++]; if (c === undefined) return 'more'
      let back = c & 127
      while (c & 128) { c = b[p++]; if (c === undefined) return 'more'; back = (back + 1) * 128 + (c & 127) }
      base = known.get(start - back)
    } else if (type === 7) { if (b.length < p + 20) return 'more'; base = known.get(b.toString('hex', p, p + 20)); p += 20 }
    let raw: Buffer
    try {
      const r = inflateSync(b.subarray(p), { info: true, maxOutputLength: MAX_ONE } as object) as unknown as { buffer: Buffer; engine: { bytesWritten: number } }
      raw = r.buffer; at = p + r.engine.bytesWritten
    } catch (err) { return (err as { code?: string }).code === 'Z_BUF_ERROR' ? 'more' : 'end' }
    const whole = type === 1 ? raw : type === 4 ? null : base ? changed(base, raw) : null
    if (whole) {
      const id = createHash('sha1').update(`commit ${whole.length}\0`).update(whole).digest('hex'), text = whole.toString('utf8'), gap = text.indexOf('\n\n')
      known.set(start, whole); known.set(id, whole)
      commits.push({ id, text: gap < 0 ? '' : text.slice(gap + 2) })
    }
    return 'next'
  }
  return { commits, read(b) {
    if (b.length < 12) return false
    if (left < 0) { if (b.toString('latin1', 0, 4) !== 'PACK') return true; left = b.readUInt32BE(8) }
    for (; left > 0; left--) { const r = one(b); if (r !== 'next') return r === 'end' }
    return true
  } }
}
