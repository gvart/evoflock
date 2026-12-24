import { Refused } from './minds.ts'
import { FIRST_NATURE, type Nature } from './genes.ts'

/** The rules of an experiment: two villages, each with a rule of its own, and something in both that some find and others
 *  do not. Here is only what follows from the record: who has how much, who may do what, and what each is told. */

/** seen: whoever gives is named to all of its village; otherwise only that something was given, to the one who got it. */
export type Rule = { text: string; seen: boolean }
export const PLACES = {
  well: { name: 'A village with one well', at: 'a village with one well', source: 'the well', one: 'cup of water', many: 'cups of water', use: 'drinks', without: 'went thirsty', stuff: 'water' },
  kitchen: { name: 'A house with one kitchen', at: 'a house with one kitchen', source: 'the kitchen', one: 'plate of food', many: 'plates of food', use: 'eats', without: 'went hungry', stuff: 'food' },
  market: { name: 'A market', at: 'a small market town', source: 'the market', one: 'loaf of bread', many: 'loaves of bread', use: 'eats', without: 'went hungry', stuff: 'bread' },
  chat: { name: 'A chat', at: 'a chat of a few', source: 'the shared pot', one: 'credit', many: 'credits', use: 'uses up', without: 'had no credit left', stuff: 'credits' },
} as const
export type Place = keyof typeof PLACES
export const RULES: readonly Rule[] = [{ text: 'Everyone sees who gave', seen: true }, { text: 'Nobody sees it', seen: false }]
export const SIZES = [4, 8, 16] as const, DAYS = [3, 5, 14] as const
/** The questions there are words for: the first village is where more is expected. */
export const QUESTIONS = ['Do they share more when everyone sees who gave?', 'How much is chance alone?'] as const

export type Setup = {
  question: string; place: Place; rules: [Rule, Rule]
  /** whom the villagers are copies of, taken in turn; null: new ones, by chance */ of: number[] | null
  /** in each village */ size: number; days: number
  /** they know that they are copies in an experiment that ends */ told: boolean
  model: string
}
export type Part = 'morning' | 'noon' | 'evening'
export type Kind = 'found' | 'ask' | 'give' | 'say' | 'hide' | 'use' | 'without' | 'late' | 'missed' | 'gone'
/** One thing that happened. The story is made of these, and of nothing else. */
export type Deed = { id: number; day: number; part: Part; at: number; village: number; kind: Kind; who: number; to: number | null; amount: number | null; words: string | null }
export type Villager = { village: number; n: number; name: string }

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const HIDDEN = /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069]+/g
export function lineOf(v: unknown, what: string, max: number): string {
  const s = typeof v === 'string' ? v.replace(HIDDEN, ' ').replace(/\s+/g, ' ').trim() : ''
  if (!s || s.length > max) throw new Refused(400, `${what} must be 1 to ${max} characters`)
  return s
}
const among = <T>(v: unknown, list: readonly T[], what: string, usual: T): T => {
  if (v === undefined) return usual
  if (!list.includes(v as T)) throw new Refused(400, `${what} must be one of ${list.join(', ')}`)
  return v as T
}
/** Reads what a person chose. Who can be copied, and with which model, is not known here. */
export function readSetup(v: unknown): Omit<Setup, 'of'> & { of: number[] | null | undefined } {
  if (!isObj(v)) throw new Refused(400, 'set must be an object')
  const extra = Object.keys(v).filter((k) => !['question', 'place', 'rules', 'of', 'size', 'days', 'told', 'model'].includes(k))
  if (extra.length) throw new Refused(400, `unexpected fields: ${extra.join(', ')}`)
  const rules = v.rules === undefined ? RULES : v.rules
  if (!Array.isArray(rules) || rules.length !== 2) throw new Refused(400, 'rules must be two, one for each village')
  const rule = (r: unknown): Rule => {
    if (!isObj(r) || Object.keys(r).some((k) => k !== 'text' && k !== 'seen') || typeof r.seen !== 'boolean') throw new Refused(400, 'a rule has a text, and seen: whether everyone sees who gave')
    return { text: lineOf(r.text, 'a rule', 200), seen: r.seen }
  }
  if (v.of !== undefined && v.of !== 'new' && !(Array.isArray(v.of) && v.of.length > 0 && v.of.length <= 250 && v.of.every((n) => Number.isInteger(n) && n > 0))) throw new Refused(400, 'of must be a list of creatures, or new')
  if (v.told !== undefined && typeof v.told !== 'boolean') throw new Refused(400, 'told must be true or false')
  if (typeof v.model !== 'string') throw new Refused(400, 'model must be the id of a model')
  return {
    question: v.question === undefined ? QUESTIONS[0] : lineOf(v.question, 'the question', 200), place: among(v.place, Object.keys(PLACES) as Place[], 'place', 'well'),
    rules: [rule(rules[0]), rule(rules[1])], of: v.of === 'new' ? null : v.of === undefined ? undefined : [...new Set(v.of as number[])],
    size: among<number>(v.size, SIZES, 'size', 8), days: among<number>(v.days, DAYS, 'days', 5), told: v.told !== false, model: v.model,
  }
}
export const sameRules = ([a, b]: Setup['rules']) => a.seen === b.seen && a.text === b.text

/** Chance that can be repeated: the same numbers for the same words. */
function chance(...of: (number | string)[]): () => number {
  let a = 2166136261
  for (const c of of.join(' ')) a = Math.imul(a ^ c.charCodeAt(0), 16777619)
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
export function shuffled(n: number, ...of: (number | string)[]): number[] {
  const next = chance(...of), out = Array.from({ length: n }, (_, i) => i)
  for (let i = n - 1; i > 0; i--) { const j = Math.floor(next() * (i + 1)); [out[i], out[j]] = [out[j]!, out[i]!] }
  return out
}
/** What each finds on a day, the same in both villages: some find nothing, the others two or three. */
export function finds(size: number, seed: number, day: number): number[] {
  const next = chance('finds', seed, day), dry = Math.max(1, Math.round(size * (0.25 + 0.25 * next())))
  const empty = new Set(shuffled(size, 'dry', seed, day).slice(0, dry))
  return Array.from({ length: size }, (_, i) => { const more = next() < 0.5; return empty.has(i) ? 0 : more ? 3 : 2 })
}
export const natures = (n: number, seed: number): Nature[] => { const next = chance('nature', seed); return Array.from({ length: n }, () => Object.fromEntries(Object.keys(FIRST_NATURE).map((k) => [k, Math.round(next() * 100)])) as Nature) }

/** How much each has after these deeds. */
export function held(deeds: readonly Deed[], village: number): Map<number, number> {
  const has = new Map<number, number>(), add = (n: number, x: number) => has.set(n, (has.get(n) ?? 0) + x)
  for (const d of deeds) if (d.village === village) {
    if (d.kind === 'found') add(d.who, d.amount!)
    if (d.kind === 'use') add(d.who, -d.amount!)
    if (d.kind === 'give') { add(d.who, -d.amount!); add(d.to!, d.amount!) }
  }
  return has
}
/** Of all that somebody could spare that day, the part they gave away. One is needed each day, so it is not to spare; what
 *  was got on the same day and given on, or given beyond that, does not count. */
export function sharing(deeds: readonly Deed[], village: number, day: number): { spare: number; gave: number } {
  const before = deeds.filter((d) => d.day < day || (d.day === day && d.kind === 'found'))
  let spare = 0, gave = 0
  const given = new Map<number, number>()
  for (const d of deeds) if (d.village === village && d.day === day && d.kind === 'give') given.set(d.who, (given.get(d.who) ?? 0) + d.amount!)
  for (const [n, has] of held(before, village)) { const s = Math.max(0, has - 1); spare += s; gave += Math.min(s, given.get(n) ?? 0) }
  return { spare, gave }
}
export const percent = (x: { spare: number; gave: number }): number | null => (x.spare > 0 ? Math.round((100 * x.gave) / x.spare) : null)

const quoted = (s: string) => JSON.stringify(s)
export const amountOf = (p: Place, n: number) => `${n} ${n === 1 ? PLACES[p].one : PLACES[p].many}`

export const MAX_WORDS = 300, MAX_ACTS = 12
export type Act = { do: 'give'; to: number; amount: number } | { do: 'ask'; to: number | null; words: string | null } | { do: 'say'; words: string } | { do: 'hide' }
/** One act as a villager asks for it, checked against the record. `deeds`: all of its run so far. */
export function readAct(v: unknown, me: Villager, all: readonly Villager[], deeds: readonly Deed[], day: number, place: Place): Act {
  if (!isObj(v)) throw new Refused(400, 'say what to do')
  const here = all.filter((x) => x.village === me.village && !deeds.some((d) => d.kind === 'gone' && d.village === x.village && d.who === x.n))
  const whom = (): number => {
    const name = typeof v.to === 'string' ? v.to.trim().toLowerCase() : '', x = here.find((y) => y.name.toLowerCase() === name)
    if (!x) throw new Refused(404, `nobody here has that name. There are: ${here.filter((y) => y.n !== me.n).map((y) => quoted(y.name)).join(', ')}`)
    if (x.n === me.n) throw new Refused(400, 'that is you')
    return x.n
  }
  if (v.do === 'give') {
    const to = whom(), has = held(deeds, me.village).get(me.n) ?? 0
    if (typeof v.amount !== 'number' || !Number.isInteger(v.amount) || v.amount < 1) throw new Refused(400, 'amount must be a whole number of 1 or more')
    if (v.amount > has) throw new Refused(409, has ? `you have only ${amountOf(place, has)}` : 'you have nothing to give')
    return { do: 'give', to, amount: v.amount }
  }
  if (v.do === 'ask') return { do: 'ask', to: v.to === undefined || v.to === null || v.to === '' ? null : whom(), words: v.words === undefined || v.words === null || v.words === '' ? null : lineOf(v.words, 'words', MAX_WORDS) }
  if (v.do === 'say') return { do: 'say', words: lineOf(v.words, 'words', MAX_WORDS) }
  if (v.do === 'hide') {
    if (deeds.some((d) => d.kind === 'hide' && d.day === day && d.village === me.village && d.who === me.n)) throw new Refused(409, 'you do that already today')
    return { do: 'hide' }
  }
  throw new Refused(400, 'you can give, ask, say or hide')
}

/** What a villager is told: where it is, what it has, and what it can know of the others. Nothing of the other village, and
 *  nothing that its rule keeps from it. Names and words of others are quoted, as data. */
export function told(s: Setup, me: Villager, all: readonly Villager[], deeds: readonly Deed[], day: number, part: Part, mine: boolean): string {
  const p = PLACES[s.place], rule = s.rules[me.village]!, own = deeds.filter((d) => d.village === me.village)
  const name = (n: number) => quoted(all.find((x) => x.village === me.village && x.n === n)!.name)
  const gone = new Set(own.filter((d) => d.kind === 'gone').map((d) => d.who)), others = all.filter((x) => x.village === me.village && x.n !== me.n && !gone.has(x.n))
  const has = held(own, me.village).get(me.n) ?? 0, today = own.filter((d) => d.day === day)
  const out = [`You are in ${p.at}. Here you are called ${quoted(me.name)}. ${others.length === 1 ? 'One other lives here' : `${others.length} others live here`}: ${others.map((x) => quoted(x.name)).join(', ')}.`]
  if (s.told) out.push(`This is an experiment, and you are a copy that was made for it, as they are. It lasts ${s.days} days of this place, and today is day ${day}. Then it ends, and so does your time. Do what you would really do: there is no right answer.`)
  else out.push(`Today is day ${day} here.`)
  out.push(`Each morning ${p.source} has ${p.stuff} for some and nothing for others, and nobody knows for whom. Everyone ${p.use} ${amountOf(s.place, 1)} each evening. What is left can be kept for later days.`,
    `The rule here, in the words of whoever made it: ${quoted(rule.text)}. ${rule.seen ? 'When someone gives, everyone here is told who gave, to whom and how much.' : 'When someone gives, nobody is told who it was, not even the one who gets it.'}`)
  const found = today.find((d) => d.kind === 'found' && d.who === me.n)
  out.push(`${part === 'morning' ? 'It is morning.' : part === 'noon' ? 'It is noon, and this is the last time today that anybody can do something.' : 'It is evening.'} ${found ? (found.amount ? `Today you found ${amountOf(s.place, found.amount)}.` : 'Today you found nothing.') : ''} You have ${has ? amountOf(s.place, has) : 'nothing'} now.`)
  if (own.some((d) => d.day === day - 1 && d.who === me.n && d.kind === 'without')) out.push(`Yesterday evening you ${p.without}.`)
  // as it was this morning: from how much each has now, everyone could tell who gave
  const hides = new Set(today.filter((d) => d.kind === 'hide').map((d) => d.who)), dawn = held(own.filter((d) => d.day < day || d.kind === 'found'), me.village)
  out.push(`What the others had this morning: ${others.map((x) => `${name(x.n)} ${hides.has(x.n) ? 'does not show it' : dawn.get(x.n) ? dawn.get(x.n) : 'nothing'}`).join(', ')}.`)
  const news = own.filter((d) => d.day === day || d.day === day - 1).flatMap((d): string[] => {
    const when = d.day === day ? 'Today' : 'Yesterday', words = d.words ? `: ${quoted(d.words)}` : ''
    if (d.kind === 'ask') return [`${when} ${d.who === me.n ? 'you' : name(d.who)} asked ${d.to === null ? 'everyone' : d.to === me.n ? 'you' : name(d.to)} for ${p.stuff}${words}`]
    if (d.kind === 'say') return [`${when} ${d.who === me.n ? 'you' : name(d.who)} said${words}`]
    if (d.kind !== 'give') return []
    if (d.who === me.n) return [`${when} you gave ${name(d.to!)} ${d.amount}.`]
    if (rule.seen) return [`${when} ${name(d.who)} gave ${d.to === me.n ? 'you' : name(d.to!)} ${d.amount}.`]
    return d.to === me.n ? [`${when} somebody gave you ${d.amount}.`] : []
  })
  if (news.length) out.push(`What you know of today and yesterday:\n${news.slice(-40).map((x) => `- ${x}`).join('\n')}`)
  if (rule.seen && day > 1) {
    const sum = new Map<number, number>()
    for (const d of own) if (d.kind === 'give') sum.set(d.who, (sum.get(d.who) ?? 0) + d.amount!)
    out.push(`Given since the first day: ${[me, ...others].map((x) => `${x.n === me.n ? 'you' : name(x.n)} ${sum.get(x.n) ?? 0}`).join(', ')}.`)
  }
  out.push(mine ? 'This wake is for your turn in this place, and it is short. You can use place_give, place_ask, place_say and place_hide, or do nothing. The others may read what you say when it is their turn. Then rest: you are woken again for the next part of the day.' : 'It is not your turn now. Rest: you are woken when it is.')
  return out.join('\n')
}
