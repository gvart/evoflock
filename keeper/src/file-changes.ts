import { posix } from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import { WORK } from './home-files.ts'

/** What changed in a file of a creature. No earlier copy of a file is kept: its versions are put together from the record of
 *  what the creature wrote and changed. So a deleted memory is in none of them, and what a command did shows only as the file
 *  that is there now. */

export type Version = {
  at: number | null; wake: number | null
  /** wrote: all of it at once; changed: a part; else: it is not what the record says, so something else changed it */
  how: 'wrote' | 'changed' | 'else'
  /** all of it, where that is known */ text: string | null
  /** of a change: the words that went and those that came */ part: { before: string; after: string } | null
}
export type Line = { sign: ' ' | '+' | '-'; text: string } | { /** so many lines that are the same were left out */ same: number }
export type Diff = { added: number; removed: number; lines: Line[]; /** there are more than are given */ cut?: true }

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
export const MAX_VERSIONS = 100

/** The text after a change; null when what it replaced is not in it. */
export function applied(text: string, before: string, after: string, all: boolean): string | null {
  if (before === '') return null
  if (text.includes(before)) return all ? text.split(before).join(after) : text.replace(before, () => after)
  // several changes in one call are told as one, with an empty line between them
  const olds = before.split('\n\n'), news = after.split('\n\n')
  if (olds.length < 2 || olds.length !== news.length) return null
  let out = text
  for (const [i, o] of olds.entries()) { if (o === '' || !out.includes(o)) return null; out = out.replace(o, () => news[i]!) }
  return out
}

/** The versions the record tells of, the oldest first. `path` is from the home; `since`: when this life began. */
export function versionsOf(db: DatabaseSync, home: string, path: string, since: number): Version[] {
  const want = `${home}/${path}`
  const result = db.prepare("SELECT json_extract(payload, '$.isError') AS bad FROM events WHERE seq > ? AND type = 'model-tool_result' AND wake_id IS ? AND json_extract(payload, '$.id') = ? ORDER BY seq LIMIT 1")
  const out: Version[] = []
  let text: string | null = null
  for (const e of db.prepare("SELECT seq, at, wake_id AS wake, payload FROM events WHERE type = 'model-tool_call' AND source = 'creature' AND at >= ? AND json_extract(payload, '$.name') IN ('Write', 'Edit') ORDER BY seq")
    .iterate(since) as Iterable<{ seq: number; at: number; wake: number | null; payload: string }>) {
    const p = JSON.parse(e.payload) as Record<string, unknown>, i = isObj(p.input) ? p.input : {}
    if (typeof i.file_path !== 'string' || posix.normalize(i.file_path.startsWith('/') ? i.file_path : `${home}/${WORK}/${i.file_path}`) !== want) continue
    if (typeof p.id === 'string' && (result.get(e.seq, e.wake, p.id) as { bad: unknown } | undefined)?.bad) continue
    const of = { at: e.at, wake: e.wake }
    if (p.name === 'Write') {
      text = typeof i.content === 'string' ? i.content : null
      out.push({ ...of, how: 'wrote', text, part: null })
    } else {
      const part: Version['part'] = typeof i.old_string === 'string' && typeof i.new_string === 'string' ? { before: i.old_string, after: i.new_string } : null
      text = text !== null && part ? applied(text, part.before, part.after, i.replace_all === true) : null
      out.push({ ...of, how: 'changed', text, part })
    }
  }
  return out
}

/** The same with the file as it is now: the last version is it, or something else has changed it since. */
export function withNow(versions: Version[], now: string | null): Version[] {
  const last = versions.at(-1)
  if (now === null || last?.text === now) return versions
  if (last && last.text === null) return [...versions.slice(0, -1), { ...last, text: now }]
  return [...versions, { at: null, wake: null, how: 'else', text: now, part: null }]
}

const linesOf = (s: string) => { if (s === '') return []; const l = s.split(/\r?\n/); if (l.at(-1) === '') l.pop(); return l }
const MOST_CELLS = 4_000_000, AROUND = 3, MOST_LINES = 3000

export function diff(before: string, after: string): Diff {
  const a = linesOf(before), b = linesOf(after)
  let top = 0, end = 0
  while (top < a.length && top < b.length && a[top] === b[top]) top++
  while (end < a.length - top && end < b.length - top && a[a.length - 1 - end] === b[b.length - 1 - end]) end++
  const x = a.slice(top, a.length - end), y = b.slice(top, b.length - end), w = y.length + 1
  const all: { sign: ' ' | '+' | '-'; text: string }[] = a.slice(0, top).map((text) => ({ sign: ' ', text }))
  let i = 0, j = 0
  if (x.length * y.length <= MOST_CELLS) {
    // the longest run of lines both have, counted from the end
    const n = new Uint32Array((x.length + 1) * w)
    for (let k = x.length - 1; k >= 0; k--) for (let l = y.length - 1; l >= 0; l--) n[k * w + l] = x[k] === y[l] ? n[(k + 1) * w + l + 1]! + 1 : Math.max(n[(k + 1) * w + l]!, n[k * w + l + 1]!)
    while (i < x.length && j < y.length) {
      if (x[i] === y[j]) { all.push({ sign: ' ', text: x[i++]! }); j++ } else if (n[(i + 1) * w + j]! >= n[i * w + j + 1]!) all.push({ sign: '-', text: x[i++]! })
      else all.push({ sign: '+', text: y[j++]! })
    }
  }
  for (; i < x.length; i++) all.push({ sign: '-', text: x[i]! })
  for (; j < y.length; j++) all.push({ sign: '+', text: y[j]! })
  for (const text of a.slice(a.length - end)) all.push({ sign: ' ', text })

  const near = new Uint8Array(all.length)
  for (const [k, l] of all.entries()) if (l.sign !== ' ') near.fill(1, Math.max(0, k - AROUND), k + AROUND + 1)
  const lines: Line[] = []
  for (let k = 0; k < all.length; k++) {
    if (near[k]) { lines.push(all[k]!); continue }
    const from = k
    while (k + 1 < all.length && !near[k + 1]) k++
    lines.push({ same: k - from + 1 })
  }
  const count = (s: string) => all.filter((l) => l.sign === s).length
  return { added: count('+'), removed: count('-'), lines: lines.slice(0, MOST_LINES), ...(lines.length > MOST_LINES ? { cut: true as const } : {}) }
}

/** What stands between two versions, by their places. Where one is not known as a whole, the change itself is shown, if it is one step. */
export function between(v: Version[], from: number, to: number): (Diff & { /** only the changed part is known, not where it stands */ part?: true }) | null {
  const b = v[to], a = from < 0 ? null : v[from]
  if (!b || a === undefined) return null
  if (b.text !== null && (a ? a.text !== null : b.how === 'wrote')) return diff(a?.text ?? '', b.text)
  return b.part && from === to - 1 ? { ...diff(b.part.before, b.part.after), part: true } : null
}
