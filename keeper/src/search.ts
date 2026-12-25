/** Which texts have the words that somebody looks for. The same rule for everything that is searched: every word has to be
 *  there, at the beginning of a word, whatever its case and accents. Words, not meanings: "contracts" does not find "agreements". */

const MAX_WORDS = 8
/** A text up to this long is shown whole. */
const SHORT = 60
/** Written without spaces between words, so a word may begin anywhere. */
const UNSPACED = /[\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}\p{sc=Thai}\p{sc=Lao}\p{sc=Khmer}\p{sc=Myanmar}]/u
const plain = (s: string) => s.normalize('NFKD').replace(/\p{M}+/gu, '').toLowerCase()
const split = (s: string) => [...new Set(s.normalize('NFC').match(/[\p{L}\p{N}\p{M}]+/gu) ?? [])].slice(0, MAX_WORDS)

/** How well something fits, the best first: 0 it is called that, 1 its name begins so, 2 all words are in its name, 3 they are in what it says. */
export type Fits = 0 | 1 | 2 | 3
export type Looked = {
  /** what is looked for, for an index of words */ words: string
  /** the same for LIKE: finds at least what `in` finds, but for accents that only one side has */ like: string[]
  in(text: string): boolean
  /** null: it does not fit */ fits(name: string, says?: string): Fits | null
  /** the part of a longer text where the first of the words stands */ part(text: string, most?: number): string
}

/** null: there is no word in it. */
export function lookFor(q: string): Looked | null {
  const typed = split(q), words = typed.map(plain).filter(Boolean)
  if (!words.length) return null
  const has = words.map((w) => (UNSPACED.test(w) ? (t: string) => t.includes(w) : ((r: RegExp) => (t: string) => r.test(t))(new RegExp(`(?<![\\p{L}\\p{N}])${w}`, 'u'))))
  const all = words.join(' ')
  const inPlain = (t: string) => has.every((h) => h(t))
  return {
    words: words.join(' '),
    // LIKE knows no case beyond ASCII. What stands for any letter also stands for none or two
    like: typed.map((w) => `%${w.replace(/[^\x00-\x7f]+/g, '%')}%`),
    in: (text) => inPlain(plain(text)),
    fits(name, says = '') {
      const n = plain(name), s = n.match(/[\p{L}\p{N}]+/gu)?.join(' ') ?? ''
      return s === all ? 0 : s.startsWith(all) ? 1 : inPlain(n) ? 2 : says && inPlain(`${n}\n${plain(says)}`) ? 3 : null
    },
    part(text, most = 140) {
      const t = text.replace(/\s+/g, ' ').trim()
      if (t.length <= SHORT) return t
      let at = -1
      for (const m of t.matchAll(/[\p{L}\p{N}\p{M}]+/gu)) if (words.some((w) => plain(m[0]).startsWith(w))) { at = m.index; break }
      // a few words before it, so that it reads as a sentence and is still seen where only its beginning has room
      const from = at < SHORT * 0.7 ? 0 : Math.min(at, t.indexOf(' ', at - 25) + 1)
      if (from === 0 && t.length <= most) return t
      const cut = t.slice(from, from + most - 2), end = from + cut.length < t.length
      return `${from ? '…' : ''}${end ? cut.replace(/\s+\S*$/u, '') || cut : cut}${end ? '…' : ''}`
    },
  }
}
