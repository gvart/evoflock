/** For a name that nobody has: those that were most likely meant. It names them and picks none, as a guess that is acted on can hit the wrong one. */
const words = (s: string): string[] => s.normalize('NFKC').toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []
/** How many letters have to change. */
function apart(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) { const next = [i]; for (let k = 1; k <= b.length; k++) next.push(Math.min(row[k]! + 1, next[k - 1]! + 1, row[k - 1]! + (a[i - 1] === b[k - 1] ? 0 : 1))); row = next }
  return row[b.length]!
}
/** From 0 to 1: 1 is the same but for signs, spaces and capitals. */
function alike(a: string, b: string): number {
  const x = words(a), y = words(b), p = x.join(' '), q = y.join(' ')
  if (!p || !q) return 0
  const shared = x.filter((w) => y.includes(w)).length / Math.max(x.length, y.length), letters = 1 - apart(p, q) / Math.max(p.length, q.length)
  // one is the beginning of the other: Video creator, and Video creator (explainers)
  return Math.max(shared, letters, p.startsWith(`${q} `) || q.startsWith(`${p} `) ? 0.7 : 0)
}
export const nearest = (name: string, names: string[], most = 3): string[] => [...new Set(names)].map((n) => ({ n, by: alike(name, n) })).filter((x) => x.by >= 0.5).sort((a, b) => b.by - a.by).slice(0, most).map((x) => x.n)
const quoted = (l: string[]) => l.map((n) => `“${n}”`), or = (l: string[]) => (l.length > 1 ? `${l.slice(0, -1).join(', ')} or ${l.at(-1)}` : l[0]!)
/** Said after "there is none of that name": which were meant, or which there are. '' when there is none at all. */
export function whichThere(name: string, names: string[], what: string): string {
  const l = nearest(name, names), all = [...new Set(names)]
  if (l.length) return ` Did you mean ${or(quoted(l))}? Write the name exactly like that.`
  return all.length ? ` ${what}: ${quoted(all.slice(0, 12)).join(', ')}${all.length > 12 ? ` and ${all.length - 12} more` : ''}.` : ''
}
