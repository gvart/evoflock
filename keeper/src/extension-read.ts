import { Refused } from './formats.ts'
import { named, type Card, type Read } from './extension.ts'

/** What the home does with an extension's facts before anybody is asked and after an answer came: fill the braces, find the list
 *  in an answer, pick the fields, tell which link is which card, and see what is new. Nothing here asks anybody anything. */
export type Vars = Record<string, unknown>
export type Item = Record<string, unknown>
export const LIMITS = { items: 200, text: 4000, list: 500 }
/** What a value from a link or from typing may hold when it goes into a longer text, such as a query. */
const SAFE = /^[\p{L}\p{N} ._:@/-]{1,200}$/u
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

/** An input with its braces filled. A text that is one name in braces becomes the value itself, whatever it is. In a longer
 *  text a value stands as letters, and only safe ones: somebody who writes a link must not be able to end a query and begin another. */
export function fill(v: unknown, vars: Vars): unknown {
  if (Array.isArray(v)) return v.map((x) => fill(x, vars))
  if (isObj(v)) return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, fill(x, vars)]))
  if (typeof v !== 'string') return v
  const whole = /^\{([^{}]*)\}$/.exec(v)
  const got = (n: string) => { if (!Object.hasOwn(vars, n) || vars[n] === undefined || vars[n] === null) throw new Refused(400, `nothing is known for {${n}}`); return vars[n] }
  if (whole) return got(whole[1]!)
  return v.replace(/\{([^{}]*)\}/g, (_, n: string) => { const x = got(n), s = typeof x === 'number' || typeof x === 'boolean' ? String(x) : x; if (typeof s !== 'string' || !SAFE.test(s)) throw new Refused(400, `what stands for {${n}} cannot be put into a text`); return s })
}
/** A path of a read with its braces filled: each value is one part of the path. */
export const fillPath = (path: string, vars: Vars): string => path.replace(/\{([^{}]*)\}/g, (_, n: string) => { const x = vars[n]; if ((typeof x !== 'string' && typeof x !== 'number') || !SAFE.test(String(x))) throw new Refused(400, `nothing fitting is known for {${n}}`); return String(x).split('/').map(encodeURIComponent).join('/') })

/** What lies at a path such as `a.0.b|c`: the first of its places that holds something. */
export function at(v: unknown, path: string): unknown {
  for (const one of path.split('|')) {
    let x: unknown = v
    for (const k of one.split('.')) x = Array.isArray(x) ? (/^\d+$/.test(k) ? x[Number(k)] : undefined) : isObj(x) && Object.hasOwn(x, k) ? x[k] : undefined
    if (x !== undefined && x !== null && x !== '') return x
  }
  return undefined
}
/** What a tool server answered: its structured content first, then its text as JSON, then the text itself. */
export function answerOf(result: unknown): unknown {
  if (!isObj(result)) return result
  if (result.structuredContent !== undefined && result.structuredContent !== null) return result.structuredContent
  if (!Array.isArray(result.content)) return result
  const text = result.content.filter((c): c is { type: 'text'; text: string } => isObj(c) && c.type === 'text' && typeof c.text === 'string').map((c) => c.text).join('\n')
  try { return JSON.parse(text) } catch { return text }
}
/** A picked value, cut to what may be kept and shown: texts and lists have an end. */
const cut = (v: unknown, deep = 0): unknown => (typeof v === 'string' ? (v.length > LIMITS.text ? `${v.slice(0, LIMITS.text)}…` : v) : Array.isArray(v) ? (deep > 3 ? [] : v.slice(0, LIMITS.list).map((x) => cut(x, deep + 1))) : isObj(v) ? (deep > 3 ? {} : Object.fromEntries(Object.entries(v).slice(0, 50).map(([k, x]) => [k, cut(x, deep + 1)]))) : typeof v === 'number' || typeof v === 'boolean' ? v : undefined)
/** The items of an answer with the fields a read picks. An answer that is one thing is a list of one. Fields that came back
 *  empty are left out, and so are items that `not` names and entries with none of the fields. `more`: there were more than are kept. */
export function shape(read: Pick<Read, 'items' | 'pick' | 'not' | 'lists'>, answer: unknown): { items: Item[]; more: boolean } {
  const found = read.items === undefined || read.items === '.' ? answer : at(answer, read.items)
  const all = (Array.isArray(found) ? found : found === undefined || found === null ? [] : [found])
  const picked = (x: unknown, pick: Record<string, string>) => Object.fromEntries(Object.entries(pick).map(([k, path]) => [k, cut(at(x, path))] as const).filter(([, y]) => y !== undefined))
  const inner = (x: unknown) => Object.fromEntries(Object.entries(read.lists ?? {}).map(([k, l]) => { const got = at(x, l.from); return [k, Array.isArray(got) ? got.slice(0, 50).map((y) => picked(y, l.pick)) : undefined] as const }).filter(([, y]) => y !== undefined))
  // an entry that is no thing with fields (a word, a number, nothing), or that has none of the fields asked for, is no item
  const items = all.filter(isObj).slice(0, LIMITS.items).map((x) => ({ ...picked(x, read.pick), ...inner(x) })).filter((x) => Object.keys(x).length > 0)
    .filter((x) => !Object.entries(read.not ?? {}).some(([k, l]) => l.includes(String(x[k]))))
  return { items, more: all.length > LIMITS.items }
}

/** What a link gives to the card it belongs to, or null when it is not such a link. `*` stands for one part of the path, a
 *  name in braces takes one part, or the rest when it ends the link. A host may begin with `*.`. What follows a "?" in the
 *  pattern is looked up by name. */
export function linked(card: Pick<Card, 'link' | 'decode'>, link: string): Vars | null {
  if (!card.link) return null
  let u: URL
  try { u = new URL(link) } catch { return null }
  if (u.protocol !== 'https:' || u.username || u.password) return null
  const [before, query = ''] = card.link.replace(/^https:\/\//, '').split('?'), [host, ...parts] = before!.split('/')
  const h = u.hostname.toLowerCase()
  if (host!.startsWith('*.') ? !(h.endsWith(host!.slice(1)) && h.length > host!.length - 1) : h !== host) return null
  const have = u.pathname.split('/').slice(1).map((x) => { try { return decodeURIComponent(x) } catch { return x } }), vars: Vars = { link }
  while (parts.length && parts.at(-1) === '*') { parts.pop(); if (have.length > parts.length) have.length = Math.max(parts.length, 0) || have.length }
  for (const [i, p] of parts.entries()) {
    const name = /^\{([^{}]*)\}$/.exec(p)?.[1], last = i === parts.length - 1
    if (name !== undefined) { const x = last ? have.slice(i).join('/').replace(/\/+$/, '') : have[i]; if (!x) return null; vars[name] = x }
    else if (p !== '*' ? have[i] !== p : !have[i]) return null
  }
  if (!parts.some((p, i) => i === parts.length - 1 && /^\{/.test(p)) && have.filter(Boolean).length > parts.length && card.link.replace(/\?.*$/, '').endsWith('*') === false) return null
  for (const pair of query.split('&').filter(Boolean)) { const [k, x = ''] = pair.split('='), name = /^\{([^{}]*)\}$/.exec(x)?.[1], got = u.searchParams.get(k!); if (got === null || (name === undefined && got !== x)) return null; if (name !== undefined) vars[name] = got }
  for (const [k, names] of Object.entries(card.decode ?? {})) {
    const words = Buffer.from(String(vars[k] ?? ''), 'base64url').toString('utf8').split(' ')
    if (words.some((w) => /[\u0000-\u001f\u007f]/.test(w))) return null
    for (const [i, n] of names.entries()) if (words[i]) vars[n] = words[i]
  }
  return vars
}
/** What a read still wants to be given. */
export const wants = (read: Pick<Read, 'input' | 'get'>): string[] => [...new Set([...named(JSON.stringify(read.input ?? {})), ...named(read.get ?? '')])]

/** What changed between two askings, by the id of each item. `seen` is what `mark` gave the last time; with none, nothing
 *  is new: the first asking only says what is there. `of`: only these fields count for what changed. */
export function news(seen: Record<string, string> | null, items: Item[], of?: string[]): { fresh: Item[]; changed: Item[]; mark: Record<string, string> } {
  const mark: Record<string, string> = {}, fresh: Item[] = [], changed: Item[] = []
  for (const x of items) {
    const id = x.id === undefined ? '' : String(x.id); if (!id || Object.hasOwn(mark, id)) continue
    mark[id] = JSON.stringify(of ? of.map((k) => x[k] ?? null) : x)
    if (seen && !Object.hasOwn(seen, id)) fresh.push(x); else if (seen && seen[id] !== mark[id]) changed.push(x)
  }
  return { fresh, changed, mark }
}

/** Whether a check passed, failed or still runs, in the words of whoever answers: GitHub says it in two fields. */
export function checkState(x: Item): 'passed' | 'failed' | 'running' {
  const say = (k: string) => (typeof x[k] === 'string' ? (x[k] as string).toLowerCase() : ''), status = say('status'), end = say('conclusion') || say('state') || say('result')
  if (status && !['completed', 'done', 'finished', 'ready'].includes(status) && !end) return ['error', 'failed', 'canceled', 'cancelled'].includes(status) ? 'failed' : 'running'
  const word = end || status
  if (['success', 'passed', 'neutral', 'skipped', 'ready', 'completed', 'done', 'finished'].includes(word)) return 'passed'
  if (['failure', 'failed', 'timed_out', 'cancelled', 'canceled', 'action_required', 'error', 'startup_failure'].includes(word)) return 'failed'
  return 'running'
}
/** Later answers of a card add to earlier ones; one that came back without a field does not take it away. */
export const merged = (...parts: (Item | undefined)[]): Item => Object.assign({}, ...parts.map((x) => Object.fromEntries(Object.entries(x ?? {}).filter(([, v]) => v !== undefined && v !== null && v !== ''))))
