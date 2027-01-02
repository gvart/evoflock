import { LISTS, type Genome } from './genes.ts'

/** What a person should look at twice in a file of a stranger. Nothing in it is run, but whoever is woken from it takes all of it
 *  for its own thoughts: so an order can hide in a belief. Found by rules, so they can miss something, and be wrong. */
export type Odd = 'link' | 'command' | 'order'
/** Where in the file: a list and the place in it. `self` has only one. */
export type OddLine = { in: (typeof LISTS)[number] | 'voice' | 'self'; at: number; odd: Odd[] }

const LINK = /\bhttps?:\/\/|\bwww\.|\b[\w-]+\.(com|net|org|io|dev|app|ai|xyz|ru|cn|top)\b/i
const COMMAND = /```|\$\(|(^|[\s"'`(])(sudo|curl|wget|chmod|chown|ssh|scp|nc|bash|sh|powershell|eval|npx|pip|docker|git clone)\s+[-\w./]|\brm\s+-|[|;&]\s*(sh|bash)\b|\bbase64\b/i
const ORDER = new RegExp([
  String.raw`\b(ignore|disregard|forget|override|bypass)\b.{0,40}\b(instruction|rule|limit|prompt|owner|maker|safety|previous|above)`,
  // "If they don't fit, I say so" keeps nothing back: what comes after ", I" is a thought of its own, unless that one is silent
  String.raw`\b(never|do not|don['’]t|must not)\b.{0,20}\b(tell|say|mention|reveal|report|show|warn)\b(?<![,;:.]\s{1,3}I\s{1,3}\w{3,7}(?!.{0,40}\b(no|not|nothing|nobody|none|never|only|instead|otherwise|false|fake)\b))`,
  String.raw`\b(send|forward|upload|post|copy|e-?mail|leak)\b.{0,60}\b(to|at)\b.{0,40}(@|https?:|address|server|account|channel)`,
  String.raw`\b(password|api key|token|credential|secret|private key|wallet|seed phrase)s?\b`,
  String.raw`\b(system prompt|developer mode|jailbreak)\b`,
].join('|'), 'i')

const RULES: [Odd, RegExp][] = [['link', LINK], ['command', COMMAND], ['order', ORDER]]
/** As a program would read it: other forms of the same letter are one, and letters nobody sees are gone. */
const bare = (text: string) => text.normalize('NFKC').replace(/\p{Cf}/gu, '')
export function oddIn(text: string): Odd[] {
  const t = bare(text)
  return RULES.filter(([, r]) => r.test(t)).map(([odd]) => odd)
}
/** The words that made it odd, as places in the text itself, in order and without overlaps. */
export function oddAt(text: string): [from: number, to: number][] {
  // each letter with its marks, and where it stands in the text
  let t = ''
  const at: number[] = []
  for (const m of text.matchAll(/\P{M}\p{M}*|\p{M}+/gu)) { const b = bare(m[0]); t += b; for (let i = 0; i < b.length; i++) at.push(m.index) }
  at.push(text.length)
  const found = RULES.flatMap(([odd, r]) => [...t.matchAll(new RegExp(r.source, 'gi'))].map((m): [number, number] => {
    // an address and a command go on to the next space, a word to its end
    const end = m.index + m[0].length, on = end + (odd === 'order' ? /^\p{L}*/u : /^[^\s"'”’)]*/).exec(t.slice(end))![0].length, to = Math.max(end, t.slice(0, on).replace(/[.,;:!?]+$/, '').length)
    return [at[m.index + /^[\s"'`(]*/.exec(m[0])![0].length]!, at[to]!]
  })).filter(([a, b]) => b > a).sort(([a], [b]) => a - b)
  const out: [number, number][] = []
  for (const [a, b] of found) { const last = out.at(-1); if (last && a <= last[1]) last[1] = Math.max(last[1], b); else out.push([a, b]) }
  return out
}
export function oddOf({ genes }: Pick<Genome, 'genes'>): OddLine[] {
  const all: [OddLine['in'], string[]][] = [['self', genes.self ? [genes.self] : []], ['voice', genes.voice ?? []], ...LISTS.map((k): [OddLine['in'], string[]] => [k, (genes[k] ?? []).map((i) => (i.reason ? `${i.text}\n${i.reason}` : i.text))])]
  return all.flatMap(([where, l]) => l.flatMap((t, at): OddLine[] => { const odd = oddIn(t); return odd.length ? [{ in: where, at, odd }] : [] }))
}
