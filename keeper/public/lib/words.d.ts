// The shapes of words.js, for the home, which searches by the same rule as the page.
export function unspaced(w: string): boolean
export function plain(s: string): string
export function wordsOf(q: string): string[]
export function asWritten(w: string): (plainText: string) => boolean
export function asClose(w: string): (plainText: string) => boolean
/** each of the lists is enough; the pieces of one stand in the text in this order */
export function piecesOf(w: string): string[][]
