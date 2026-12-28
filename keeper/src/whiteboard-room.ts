/** How large a table on a whiteboard must be so that its words can be read, and how what lies around a thing makes room
 *  when it grows. Nobody measures here: the widths of letters are estimated, and the page lets a table be as high as it is. */

export type Rect = { x: number; y: number; w: number; h: number }
export type Placed = Rect & { id: number; kind: string }

// as whiteboards.css draws a table (.wbtab)
const PAD = 14, GAP = 6, CELL = 24, LINE = 27, TITLE = 28, LETTER = 19
const LEAST_COL = 72, WIDEST_WORD = 240, WIDEST_COL = 460, WIDEST = 1600
export const LEAST_TABLE = 240

const widthOf = (s: string): number => {
  let w = 0
  for (const c of s) w += /[\u1100-\u11ff\u2e80-\u9fff\uac00-\ud7af\uf900-\ufaff\uff00-\uff60]|\p{Extended_Pictographic}/u.test(c) ? LETTER : /[ilj.,:;'|!()[\]\s]/.test(c) ? 5.500 : /[MWmw@—]/.test(c) ? 16 : /[\p{Lu}\d]/u.test(c) ? 12.500 : 10.500
  return w
}
const wordsOf = (s: string) => s.split(/\s+/).filter(Boolean)
/** How many lines a text takes in this width; a word that is wider is broken. */
function linesIn(text: string, width: number): number {
  let n = 0
  for (const l of text.split('\n')) {
    let at = 0; n++
    for (const word of wordsOf(l)) {
      const w = widthOf(word)
      if (at && at + 5.500 + w > width) { n++; at = 0 }
      if (w > width) { const more = Math.ceil(w / width) - 1; n += more; at = w - more * width } else at += (at ? 5.500 : 0) + w
    }
  }
  return n
}
const sum = (l: number[]) => l.reduce((a, b) => a + b, 0)

/** The size of a table at about this width, and the part of it that each column gets: long ones more, short ones less.
 *  `easy`: as wide as reads well; otherwise only so wide that no word has to be broken. */
export function tableSize(t: { title: string; cols: string[]; rows: string[][] }, width: number, easy: boolean): { w: number; h: number; fit: number[] } {
  const all = t.cols.map((c, i) => [c, ...t.rows.map((r) => r[i] ?? '')]), around = 2 * PAD + GAP * (t.cols.length + 1)
  const least = all.map((l) => Math.max(LEAST_COL, CELL + Math.min(WIDEST_WORD, Math.max(0, ...l.flatMap(wordsOf).map(widthOf)))))
  const whole = all.map((l, i) => Math.max(least[i]!, CELL + Math.max(...l.flatMap((c) => c.split('\n')).map(widthOf))))
  // a long text gets a column in which it is not much higher than wide
  const good = whole.map((w, i) => Math.min(w, Math.max(least[i]!, Math.min(WIDEST_COL, 200 + Math.sqrt(w * LINE)))))
  const from = Math.max(LEAST_TABLE, around + sum(least)), w = Math.round(Math.max(width, from, easy ? Math.min(WIDEST, around + sum(good)) : 0))
  let cols = least
  for (const to of [good, whole]) {
    const spare = w - around - sum(cols), wants = sum(to) - sum(cols)
    if (spare > 0 && wants > 0) { const k = Math.min(1, spare / wants); cols = cols.map((c, i) => c + (to[i]! - c) * k) }
  }
  const k = (w - around) / sum(cols)
  cols = cols.map((c) => c * k)
  const high = (cells: string[], pad: number) => pad + LINE * Math.max(1, ...cells.map((c, i) => linesIn(c, cols[i]! - CELL)))
  const h = 2 * PAD + (t.title ? 10 + TITLE * linesIn(t.title, (w - 2 * PAD) / 1.200) : 0) + GAP + high(t.cols, 8) + GAP + sum(t.rows.map((r) => high(r, 20) + GAP))
  return { w, h: Math.ceil(h), fit: cols.map((c) => Math.round((c / sum(cols)) * 10_000) / 10_000) }
}

const APART = 24, EDGE = 30
/** The thing `id` has grown from `was` to what it is in `all`. What lay beyond its right or lower edge and would be covered
 *  now moves away, a section with all that lies in it, and the section around it grows. `into`: the section it was put into.
 *  Gives back those that changed; `all` is changed too. */
export function makeRoom(all: Placed[], id: number, was: Rect, into?: number): Placed[] {
  const things = all.filter((i) => i.kind !== 'line'), before = new Map(things.map((i) => [i.id, { x: i.x, y: i.y, w: i.w, h: i.h }]))
  const it = things.find((i) => i.id === id)
  if (!it) return []
  const sections = things.filter((i) => i.kind === 'section').sort((a, b) => a.w * a.h - b.w * b.h)
  // it belongs to a section when its corner lies in it, also where it hangs out below
  const home = new Map(things.filter((i) => i.kind !== 'section').map((i) => { const at = i.id === id ? was : i; return [i.id, (i.id === id && sections.find((s) => s.id === into)) || sections.find((s) => at.x >= s.x && at.y >= s.y && at.x < s.x + s.w && at.y < s.y + s.h)] }))
  const shift = (i: Placed, dx: number, dy: number) => { for (const o of i.kind === 'section' ? [i, ...things.filter((x) => home.get(x.id) === i)] : [i]) { o.x += dx; o.y += dy } }
  function grown(e: Placed, old: Rect): void {
    const beside = things.filter((o) => o !== e && home.get(o.id) === home.get(e.id))
    for (const [at, size, across, wide] of [['x', 'w', 'y', 'h'], ['y', 'h', 'x', 'w']] as const) {
      const edge = old[at] + old[size]
      if (e[at] + e[size] <= edge) continue
      const settled: Placed[] = [e]
      for (const o of beside.filter((b) => b[at] >= edge).sort((a, b) => a[at] - b[at])) {
        // as far apart as they were, when that was less
        const apart = Math.min(APART, o[at] - edge)
        const to = Math.max(o[at], ...settled.filter((s) => s[across] < o[across] + o[wide] && s[across] + s[wide] > o[across]).map((s) => s[at] + s[size] + apart))
        if (to > o[at]) { const by = Math.round(to - o[at]); shift(o, at === 'x' ? by : 0, at === 'y' ? by : 0); settled.push(o) }
      }
    }
    const s = home.get(e.id)
    if (!s) return
    const in_ = things.filter((o) => home.get(o.id) === s), old_ = { x: s.x, y: s.y, w: s.w, h: s.h }
    // only as far as what moved or grew needs it
    const need = (i: Placed) => { const b = before.get(i.id)!; return i === it || i.x !== b.x || i.y !== b.y }
    s.w = Math.max(s.w, ...in_.filter(need).map((i) => i.x + i.w + EDGE - s.x)); s.h = Math.max(s.h, ...in_.filter(need).map((i) => i.y + i.h + EDGE - s.y))
    if (s.w > old_.w || s.h > old_.h) grown(s, old_)
  }
  grown(it, was)
  return things.filter((i) => { const b = before.get(i.id)!; return b.x !== i.x || b.y !== i.y || b.w !== i.w || b.h !== i.h })
}
