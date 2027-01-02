// Which texts have the words that somebody looks for. The one rule for everything that is searched, in the home
// (keeper/src/search.ts) and on the page (search.js): every word has to be there, at the beginning of a word, whatever its
// case, its accents and how a letter is written (Straße and strasse, Łódź and lodz, ёлка and елка).

/** Letters that no accent is taken from, and how they are written without them. */
const AS = { ß: 'ss', ł: 'l', ø: 'o', đ: 'd', ð: 'd', þ: 'th', æ: 'ae', œ: 'oe', ı: 'i' }
const SPECIAL = /[ßłøđðþæœı]/g
/** Written without spaces between words, so a word may begin anywhere. */
const UNSPACED = /[\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}\p{sc=Thai}\p{sc=Lao}\p{sc=Khmer}\p{sc=Myanmar}]/u
export const unspaced = (w) => UNSPACED.test(w)

export const plain = (s) => (/^[\x00-\x7f]*$/.test(s) ? s.toLowerCase() : s.normalize('NFKD').replace(/\p{M}+/gu, '').toLowerCase().replace(SPECIAL, (c) => AS[c]))
export const wordsOf = (q) => plain(q).match(/[\p{L}\p{N}]+/gu) ?? []

const START = '(?<![\\p{L}\\p{N}])', END = '(?![\\p{L}\\p{N}])'
/** For one plain word: whether a plain text has it. */
export function asWritten(w) {
  if (unspaced(w)) return (t) => t.includes(w)
  const r = new RegExp(START + w, 'u')
  return (t) => r.test(t)
}

// ---- what comes close to a word, for when nothing has it as it was written

/** Up to so many letters only the ending may differ: of a short word anything else is another word. */
const SHORT = 4
const ENDS = 'ings?|ers?|ed|es|s|e|y|ies|ly|en|em|ern|[аеиоуыэюя]{1,3}|ь|ами|ями|ах|ях|ов|ев|ом|ем|ам|ям|ым|им|их|ых|ого|его|ому|ему'
const ENDING = new RegExp(`(?:${ENDS})$`, 'u'), SHORT_ENDING = /(?:s|ь|[аеиоуыэюя]{1,2})$/u

/** The word without its ending; null: it has none, or too little would be left. */
function stemOf(w) {
  const short = w.length <= SHORT, s = w.replace(short ? SHORT_ENDING : ENDING, '')
  if (s === w || s.length < 3) return null
  // planning, running: the letter was doubled for the ending
  const one = s.replace(/(\p{L})\1$/u, '$1')
  return one.length >= (short ? 3 : one === s ? 4 : 3) ? one : null
}
const ending = (s) => `${START}${s}${s.at(-1)}?(?:${ENDS})?${END}`
/** One letter wrong, missing, too many, or two in the wrong order, from the letter `i` on. */
function slip(w, i) {
  const rest = w.slice(i + 1), here = [`\\p{L}?${rest}`, `\\p{L}${w.slice(i)}`]
  if (i + 1 < w.length) here.push(w[i + 1] + w[i] + w.slice(i + 2), w[i] + slip(w, i + 1))
  else here.push(`${w[i]}\\p{L}`)
  return `(?:${here.join('|')})`
}
/** For one plain word: whether a plain text has something close to it: another ending, one letter wrong, or the word inside a longer one. */
export function asClose(w) {
  // a number that is nearly right is another number
  if (unspaced(w) || /\p{N}/u.test(w)) return asWritten(w)
  const stem = stemOf(w), l = [START + w]
  if (stem) l.push(ending(stem))
  if (w.length <= SHORT) {
    const r = new RegExp(l.join('|'), 'u')
    // "dont" is "don't" to whoever writes it so
    return (t) => r.test(t) || (/['’]/.test(t) && r.test(t.replace(/['’]/g, '')))
  }
  // of five letters the first has to be right; a longer word may go on after the slip
  l.push(w.length === 5 ? `${START}${w[0]}${slip(w, 1)}${END}` : START + slip(w, 0))
  const r = new RegExp(l.join('|'), 'u')
  return (t) => t.includes(w) || r.test(t)
}
/** What a text close to this word has at least, each of them enough, for a first quick look. */
export function piecesOf(w) {
  if (unspaced(w) || /\p{N}/u.test(w)) return [[w]]
  if (w.length <= SHORT) return [[...(stemOf(w) ?? w)]]
  // one slip can't spoil both ends, as there is a letter between them
  const n = Math.floor((w.length - 1) / 2)
  return [[w.slice(0, n)], [w.slice(-n)]]
}
