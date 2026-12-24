import { createHash } from 'node:crypto'

/** Taking the words of a deleted memory out of what was recorded. They are found by a fingerprint of each wording, so that
 *  neither the list of what is still to be done nor the log has to say what was deleted. mirror/chain.ts has a copy of
 *  cutter and cutPayload; keeper/test/mirror-compat.test.ts keeps the two in step. */

/** One wording: its length, a hash that can be rolled along a text, and one that decides. */
export type Words = { len: number; roll: number; sha: string }
export const CUT = '[deleted]'
/** Shorter ones could be a part of anything: they are taken out only where they are all that is said, or a line of a list. */
export const SHORT = 12

const sha256 = (s: string) => createHash('sha256').update(s).digest('hex')
const BASE = 0x01000193
const rollOf = (s: string) => { let h = 0; for (let i = 0; i < s.length; i++) h = (Math.imul(h, BASE) + s.charCodeAt(i)) >>> 0; return h }
const within = (s: string) => JSON.stringify(s).slice(1, -1)

/** The fingerprints of these wordings, in each form that they have in a record: as they are, on one line, and inside JSON
 *  that is itself a text, once or twice. */
export function wordsOf(texts: string[]): Words[] {
  const forms = new Set(texts.map((t) => t.trim()).filter((t) => t !== '').flatMap((t) => [t, t.replace(/\s+/g, ' ')]).flatMap((t) => [t, within(t), within(within(t))]))
  return [...forms].map((f) => ({ len: f.length, roll: rollOf(f), sha: sha256(f) }))
}
export const sameWords = (l: Words[]): Words[] => [...new Map(l.map((w) => [w.sha, w])).values()]

type Shas = Map<number, Set<string>>
/** The text without what of this length is in it. */
function without(s: string, len: number, rolls: Shas): string {
  if (s.length < len) return s
  let top = 1
  for (let i = 1; i < len; i++) top = Math.imul(top, BASE)
  let out = '', from = 0, h = 0
  for (let i = 0; i < s.length; i++) {
    if (i - from >= len) h = (h - Math.imul(s.charCodeAt(i - len), top)) >>> 0
    h = (Math.imul(h, BASE) + s.charCodeAt(i)) >>> 0
    const at = i + 1 - len
    if (at < from || !rolls.get(h)?.has(sha256(s.slice(at, i + 1)))) continue
    out += s.slice(from, at) + CUT
    from = i + 1
    h = 0
  }
  return out + s.slice(from)
}

/** What takes these wordings out of a text. */
export function cutter(words: Words[]): (s: string) => string {
  const by = new Map<number, Shas>()
  for (const w of words) {
    const rolls: Shas = by.get(w.len) ?? new Map()
    rolls.set(w.roll, (rolls.get(w.roll) ?? new Set()).add(w.sha))
    by.set(w.len, rolls)
  }
  // the longest first: one wording can be a part of another
  const long = [...by].filter(([len]) => len >= SHORT).sort(([a], [b]) => b - a)
  const short = [...by.keys()].some((len) => len < SHORT)
  const line = (l: string) => {
    const [, head, said, end] = /^(\s*(?:- )?(?:\[\d+(?:, [a-z]+)?\] )?)(.*?)(\s*)$/s.exec(l)!
    return said!.length < SHORT && by.get(said!.length)?.get(rollOf(said!))?.has(sha256(said!)) ? head + CUT + end : l
  }
  return (s) => {
    for (const [len, rolls] of long) s = without(s, len, rolls)
    return short ? s.split('\n').map(line).join('\n') : s
  }
}

/** The same JSON text with every text in it cut; null when nothing was in there. */
export function cutPayload(payload: string, cut: (s: string) => string): string | null {
  let had = false
  const walk = (v: unknown): unknown => {
    if (typeof v === 'string') { const c = cut(v); had ||= c !== v; return c }
    if (Array.isArray(v)) return v.map(walk)
    if (v === null || typeof v !== 'object') return v
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x)]))
  }
  const now = walk(JSON.parse(payload))
  return had ? JSON.stringify(now) : null
}
