import type { DatabaseSync } from 'node:sqlite'
import { asClose, asWritten, piecesOf, plain } from '../public/lib/words.js'

/** Which texts have the words that somebody looks for. The same rule for everything that is searched: every word has to be
 *  there, at the beginning of a word, whatever its case, accents and way of writing (public/lib/words.js, the page's rule too). Words, not meanings: "contracts" does not find
 *  "agreements". When nothing has them, the same search can be done for what comes close. */

const MAX_WORDS = 8
/** A text up to this long is shown whole. */
const SHORT = 60
const split = (s: string) => [...new Set(s.normalize('NFC').match(/[\p{L}\p{N}\p{M}]+/gu) ?? [])].slice(0, MAX_WORDS)
const ASCII = /^[\x00-\x7f]*$/
/** In SQL: there is a letter or a sign beyond ASCII, so how it is written has to be looked at. */
export const ODD = (col: string) => `${col} GLOB '*[^' || char(1) || '-' || char(127) || ']*'`

/** How well something fits, the best first: 0 it is called that, 1 its name begins so, 2 all words are in its name, 3 they are in what it says. */
export type Fits = 0 | 1 | 2 | 3
export type Looked = {
  /** also what is nearly written so */ close: boolean
  /** what is looked for, for an index of words */ words: string
  /** for a first look in SQL at a column: finds all that `in` finds, and more; `args` go with it */ may(col: string): { sql: string; args: string[] }
  in(text: string): boolean
  /** null: it does not fit */ fits(name: string, says?: string): Fits | null
  /** the part of a longer text where the first of the words stands */ part(text: string, most?: number): string
}

/** null: there is no word in it. `close`: also what is nearly written so, for when nothing has the words themselves. */
export function lookFor(q: string, close = false): Looked | null {
  const typed = split(q), words = typed.map(plain).filter(Boolean)
  if (!words.length) return null
  const has = words.map(close ? asClose : asWritten)
  const all = words.join(' ')
  const inPlain = (t: string) => has.every((h) => h(t))
  return {
    close, words: words.join(' '),
    // LIKE knows no case beyond ASCII, so a text with such letters is always looked at; one without them can't have a word with them
    may(col) {
      if (!words.every((w) => ASCII.test(w))) return { sql: `(${ODD(col)})`, args: [] }
      const each = words.map((w) => (close ? piecesOf(w) : [[w]]).map((l) => `%${l.join('%')}%`))
      return { sql: `((${each.map((l) => `(${l.map(() => `${col} LIKE ?`).join(' OR ')})`).join(' AND ')}) OR ${ODD(col)})`, args: each.flat() }
    },
    in: (text) => inPlain(plain(text)),
    fits(name, says = '') {
      const n = plain(name), s = n.match(/[\p{L}\p{N}]+/gu)?.join(' ') ?? ''
      return s === all ? 0 : s.startsWith(all) ? 1 : inPlain(n) ? 2 : says && inPlain(`${n}\n${plain(says)}`) ? 3 : null
    },
    part(text, most = 140) {
      const t = text.replace(/\s+/g, ' ').trim()
      if (t.length <= SHORT) return t
      let at = -1
      for (const m of t.matchAll(/[\p{L}\p{N}\p{M}]+/gu)) if (has.some((h) => h(plain(m[0])))) { at = m.index; break }
      // a few words before it, so that it reads as a sentence and is still seen where only its beginning has room
      const from = at < SHORT * 0.7 ? 0 : Math.min(at, t.indexOf(' ', at - 25) + 1)
      if (from === 0 && t.length <= most) return t
      const cut = t.slice(from, from + most - 2), end = from + cut.length < t.length
      return `${from ? '…' : ''}${end ? cut.replace(/\s+\S*$/u, '') || cut : cut}${end ? '…' : ''}`
    },
  }
}

const sifts = new WeakMap<DatabaseSync, { in(text: string): boolean }>()
/** The whole rule as a condition in SQL, so that a limit counts only what fits. */
export function sift(db: DatabaseSync, l: Looked, col: string): { sql: string; args: string[] } {
  let now = sifts.get(db)
  if (!now) {
    const s = now = { in: l.in }
    sifts.set(db, s)
    // what is kept as JSON has a line break as two signs, and the second one is a letter
    db.function('has_words', { deterministic: false }, (t) => (typeof t === 'string' && (s.in(t) || (/\\[nrt]/.test(t) && s.in(t.replace(/\\[nrt]/g, ' ')))) ? 1 : 0))
  }
  now.in = l.in
  const may = l.may(col)
  return { sql: `(${may.sql} AND has_words(${col}))`, args: may.args }
}
