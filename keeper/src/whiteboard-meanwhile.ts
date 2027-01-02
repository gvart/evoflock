import { createHash } from 'node:crypto'

/** When two change one thing of a whiteboard at once: what each had seen of it is compared with how it is now, so that nobody's
 *  words are written over by one who never saw them. Nothing here knows the database. */
type Data = Record<string, unknown>
/** What of a thing is somebody's words. Its place, colour or size is no loss: there the last one counts. */
const HELD: Record<string, readonly string[]> = { note: ['text'], text: ['text'], shape: ['text'], line: ['label'], picture: ['caption'], doc: ['title', 'text'], section: ['title'], table: ['title', 'cols', 'rows'], app: ['title', 'version'] }
export const same = (a: unknown, b: unknown): boolean => JSON.stringify(a ?? null) === JSON.stringify(b ?? null)
/** What is remembered of a thing that was seen. The words of a document can be long: a print of them is enough. */
export function seenOf(kind: string, d: Data): Data {
  const out: Data = {}
  for (const k of HELD[kind] ?? []) if (d[k] !== undefined) out[k] = kind === 'doc' && k === 'text' ? createHash('sha256').update(String(d[k])).digest('base64') : d[k]
  return out
}
type Rows = { cols: string[]; rows: string[][] }
/** Two changes of one table, put together: null when both changed the same cell, or its shape. Rows that were added at the end by both are all kept. */
function together(was: Rows, mine: Rows, theirs: Rows): Rows | null {
  if (!same(was.cols, mine.cols) || !same(was.cols, theirs.cols)) return null
  const n = was.rows.length
  for (const t of [mine, theirs]) if (t.rows.length < n || (t.rows.length > n && !same(t.rows.slice(0, n), was.rows) && was.rows.some((r, i) => !same(r[0], t.rows[i]![0])))) return null
  const rows: string[][] = []
  for (let i = 0; i < n; i++) {
    const w = was.rows[i]!, m = mine.rows[i]!, t = theirs.rows[i]!
    if (same(w, m) || same(m, t)) rows.push(t)
    else if (same(w, t)) rows.push(m)
    // the first cell says which row it is: when that is another one now, the rest cannot be put together
    else if (!same(w[0], m[0]) || !same(w[0], t[0])) return null
    else {
      const r: string[] = []
      for (let c = 0; c < w.length; c++) { if (w[c] !== m[c] && w[c] !== t[c] && m[c] !== t[c]) return null; r.push(w[c] === m[c] ? t[c]! : m[c]!) }
      rows.push(r)
    }
  }
  const more = theirs.rows.slice(n)
  return { cols: was.cols, rows: [...rows, ...more, ...mine.rows.slice(n).filter((r) => !more.some((o) => same(o, r)))] }
}
/** What is to be written, when `seen` is what the one who writes `want` knew and `now` is how it is. `over`: words of somebody else they never saw would be lost. */
export function meanwhile(kind: string, seen: Data, want: Data, now: Data): { write: Data; over: boolean } {
  const write = { ...want }, is = seenOf(kind, now), to = seenOf(kind, want)
  if (kind === 'table' && (want.cols !== undefined || want.rows !== undefined) && Array.isArray(seen.cols) && Array.isArray(seen.rows) && !(same(seen.cols, is.cols) && same(seen.rows, is.rows))) {
    const wide = (v: Data): Rows => { const cols = (v.cols ?? seen.cols) as string[], rows = (v.rows ?? seen.rows) as unknown[][]; return { cols: cols.map((c) => String(c).trim()), rows: rows.map((r) => cols.map((_, i) => String(r[i] ?? '').trim())) } }
    const t = together(wide(seen), wide(want), wide(now))
    if (!t) return { write, over: true }
    write.cols = t.cols; write.rows = t.rows
  }
  for (const k of Object.keys(to)) {
    if ((kind === 'table' && k !== 'title') || seen[k] === undefined || same(seen[k], is[k]) || same(to[k], is[k])) continue
    // they did not touch this one: it stays as the other left it
    if (same(to[k], seen[k])) delete write[k]
    else return { write, over: true }
  }
  return { write, over: false }
}
