import { percent, PLACES, sameRules, sharing, type Deed, type Part, type Setup, type Villager } from './village.ts'

/** The story of an experiment, made from its record. Each line names the deeds it is made of, and there is none without. */
export type Line = { text: string; kind: Deed['kind']; /** the numbers of those it is about */ who: number[]; deeds: number[] }
export type Chapter = { day: number; over: boolean; /** in each village, how much each one found that morning */ found: { n: number; amount: number }[][]; parts: { part: Part; /** the line of each village */ villages: { line: string; lines: Line[] }[] }[]
  /** of all that could be spared that day, the part that was given; null while there was nothing to spare, or before its evening */ shared: [number | null, number | null]; /** what the evening says */ line: string | null }
export type Answer = { text: string; /** in which village more was given; null: in neither, or too early to say */ more: 0 | 1 | null; early: boolean; shared: [number | null, number | null]
  /** the day from which they stayed apart, and what happened on it */ turn: { day: number; lines: [Line | null, Line | null] } | null; note: string }

/** From this many points on two numbers are called different. */
const APART = 10
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
const and = (l: string[]) => (l.length < 2 ? l.join('') : `${l.slice(0, -1).join(', ')} and ${l.at(-1)}`)
/** In words where it stands behind a name, which can end in a number. */
const counted = (p: Setup['place'], n: number) => `${['no', 'one', 'two', 'three'][n] ?? n} ${n === 1 ? PLACES[p].one : PLACES[p].many}`
const few = (l: string[]) => (l.length > 4 ? `${l.slice(0, 3).join(', ')} and ${l.length - 3} more` : and(l))

function linesOf(s: Setup, village: number, all: readonly Villager[], deeds: readonly Deed[], day: number, part: Part, over: boolean): Line[] {
  const p = PLACES[s.place], name = (n: number) => all.find((x) => x.village === village && x.n === n)?.name ?? `number ${n + 1}`
  const that = deeds.filter((d) => d.village === village && d.day === day), now = that.filter((d) => d.part === part)
  const of = (kind: Deed['kind']) => now.filter((d) => d.kind === kind), ids = (l: Deed[]) => l.map((d) => d.id), who = (l: Deed[]) => [...new Set(l.map((d) => d.who))]
  const out: Line[] = [], add = (text: string, l: Deed[], more: number[] = []) => { if (l.length) out.push({ text, kind: l[0]!.kind, who: [...new Set([...who(l), ...more])], deeds: ids(l) }) }
  const found = of('found'), some = found.filter((d) => d.amount! > 0)
  add(`${cap(p.source)} has ${p.stuff} for ${some.length} of ${found.length}.`, found)
  for (const d of of('hide')) add(`${name(d.who)} hides its ${p.stuff}.`, [d])
  for (const d of of('ask')) {
    const got = that.filter((g) => g.kind === 'give' && g.to === d.who && g.id > d.id && (d.to === null || g.who === d.to))
    const answer = got.length ? `${few(who(got).map(name))} ${got.length === 1 ? 'gives' : 'give'}.` : over ? 'Nobody gives.' : ''
    add(`${name(d.who)} asks ${d.to === null ? `who has some ${p.stuff} left` : `${name(d.to)} for ${p.stuff}`}.${answer ? ` ${d.to !== null && !got.length ? `${name(d.to)} does not give.` : answer}` : ''}`, [d], d.to === null ? [] : [d.to])
  }
  for (const d of of('give')) add(`${name(d.who)} gives ${name(d.to!)} ${counted(s.place, d.amount!)}.`, [d], [d.to!])
  for (const d of of('say')) add(`${name(d.who)} says: “${d.words}”`, [d])
  const dry = of('without')
  add(`${few(dry.map((d) => name(d.who)))} ${p.without}.`, dry)
  if (part === 'evening' && !dry.length) add('Everyone had enough.', of('use'))
  add(`${few(of('late').map((d) => name(d.who)))} did not finish in time.`, of('late'))
  add(`${few(of('missed').map((d) => name(d.who)))} did not wake for this.`, of('missed'))
  add(`${few(of('gone').map((d) => name(d.who)))} is not there any more.`, of('gone'))
  return out
}
/** The one that says most of a part of a day. */
function best(lines: Line[], part: Part): string {
  const order: Deed['kind'][] = part === 'evening' ? ['without', 'use'] : ['hide', 'give', 'ask', 'say', 'found']
  const gives = lines.filter((l) => l.kind === 'give')
  if (gives.length > 1 && !lines.some((l) => l.kind === 'hide')) { const n = new Set(gives.map((l) => l.who[0])).size; return n === 1 ? `${gives.length} gifts, all from one.` : `${n} of them give.` }
  for (const k of order) { const l = lines.find((x) => x.kind === k); if (l) return l.text }
  return part === 'evening' ? '' : 'Nobody asks, and nobody gives.'
}
const both = (deeds: readonly Deed[], day: number): [number | null, number | null] => [percent(sharing(deeds, 0, day)), percent(sharing(deeds, 1, day))]
const gapOf = ([a, b]: [number | null, number | null]) => (a === null || b === null ? null : a - b)

function evening(now: [number | null, number | null], before: [number | null, number | null] | null, last: boolean): string {
  const g = gapOf(now), was = before && gapOf(before), n = `${now[0] ?? 0}% and ${now[1] ?? 0}%`
  const what = g === null ? 'There was little to share today.' : Math.abs(g) < APART ? (was !== null && Math.abs(was) >= APART ? `They are close again: ${n}.` : `Both share about the same: ${n}.`)
    : was === null || Math.abs(was) < APART ? `${before ? 'Now they drift apart' : 'They differ from the first day'}: ${n}.` : Math.sign(g) !== Math.sign(was) ? `It turned around: ${n}.` : Math.abs(g) > Math.abs(was) + 4 ? `Further apart: ${n}.` : `Still apart: ${n}.`
  return last ? `${what} It was the last evening.` : what
}
/** `day` and `part`: where the run is; `over`: it has come to its end. */
export function chapters(s: Setup, all: readonly Villager[], deeds: readonly Deed[], at: { day: number; part: Part; over: boolean }): Chapter[] {
  const out: Chapter[] = []
  for (let day = 1; day <= at.day; day++) {
    const over = deeds.some((d) => d.day === day && d.part === 'evening')
    const parts = (['morning', 'noon', 'evening'] as const).filter((p) => day < at.day || (p === 'evening' ? over : p === 'morning' || at.part !== 'morning' || over))
    const shared: Chapter['shared'] = over ? both(deeds, day) : [null, null]
    const before = out.at(-1)
    const found = [0, 1].map((v) => deeds.filter((d) => d.village === v && d.day === day && d.kind === 'found').map((d) => ({ n: d.who, amount: d.amount! })))
    out.push({ day, over, found, shared, line: over ? evening(shared, before ? before.shared : null, at.over && day === at.day) : null,
      parts: parts.map((part) => ({ part, villages: [0, 1].map((v) => { const lines = linesOf(s, v, all, deeds, day, part, over); return { line: best(lines, part), lines } }) })) })
  }
  return out
}
/** Over all days that had an evening. */
export function whole(deeds: readonly Deed[], village: number): number | null {
  const days = [...new Set(deeds.filter((d) => d.part === 'evening').map((d) => d.day))].map((day) => sharing(deeds, village, day))
  return percent(days.reduce((a, b) => ({ spare: a.spare + b.spare, gave: a.gave + b.gave }), { spare: 0, gave: 0 }))
}
const numbers = (s: Setup, [a, b]: [number | null, number | null]) => `In the village with “${s.rules[0].text}” they gave away ${a ?? 0}% of what they could spare, in the one with “${s.rules[1].text}” ${b ?? 0}%.`

export function answerOf(s: Setup, all: readonly Villager[], deeds: readonly Deed[], stopped: boolean): Answer {
  const shared: Answer['shared'] = [whole(deeds, 0), whole(deeds, 1)], gap = gapOf(shared), days = Math.max(0, ...deeds.filter((d) => d.part === 'evening').map((d) => d.day))
  const note = `Two villages of ${s.size}, ${days} ${days === 1 ? 'day' : 'days'}, one run. One run can be chance: run it again to be surer.${s.told ? '' : ' They were not told that it is an experiment.'}`
  if (stopped || days === 0 || gap === null) return { text: `Too early to say.${gap === null ? '' : ` ${numbers(s, shared)}`}`, more: null, early: true, shared, turn: null, note }
  const more = Math.abs(gap) < APART ? null : gap > 0 ? 0 as const : 1 as const
  if (sameRules(s.rules)) return { text: `In this run: the same rule in both villages gave ${shared[0]}% and ${shared[1]}%. So much is chance alone.`, more, early: false, shared, turn: null, note }
  let turn: Answer['turn'] = null
  if (more !== null) {
    let from: number | null = null
    for (let day = days; day >= 1; day--) { const g = gapOf(both(deeds, day)); if (g === null) continue; if (Math.abs(g) < APART || (g > 0 ? 0 : 1) !== more) break; from = day }
    if (from !== null) {
      const lines = (v: number) => (['morning', 'noon', 'evening'] as const).flatMap((p) => linesOf(s, v, all, deeds, from!, p, true))
      const largest = (l: Line[]) => l.filter((x) => x.kind === 'give').sort((a, b) => (deeds.find((d) => d.id === b.deeds[0])!.amount! - deeds.find((d) => d.id === a.deeds[0])!.amount!))[0]
      const refused = (l: Line[]) => l.find((x) => x.kind === 'hide') ?? l.find((x) => x.kind === 'ask' && /does not give\.$|Nobody gives\.$/.test(x.text)) ?? l.find((x) => x.kind === 'without')
      const pick = (v: number) => (v === more ? largest(lines(v)) : refused(lines(v))) ?? null
      turn = { day: from, lines: [pick(0), pick(1)] }
    }
  }
  // the question can be answered with yes or no only where it is the one these rules were made for
  const yes = s.rules[0].seen && !s.rules[1].seen && /^Do they share more when everyone sees who gave\?$/.test(s.question)
  const head = more === null ? (yes ? 'no, about the same.' : 'no difference to speak of.') : yes ? (more === 0 ? 'yes.' : 'no, the other way round.') : `more was shared with “${s.rules[more].text}”.`
  return { text: `In this run: ${head} ${numbers(s, shared)}`, more, early: false, shared, turn, note }
}

/** What one of them did, in a sentence for each day it did something. */
export function factsOf(s: Setup, me: Villager, all: readonly Villager[], deeds: readonly Deed[]): string[] {
  const name = (n: number) => all.find((x) => x.village === me.village && x.n === n)?.name ?? '', own = deeds.filter((d) => d.village === me.village)
  const out = own.flatMap((d): string[] => d.kind === 'give' && d.who === me.n ? [`Gave to ${name(d.to!)} on day ${d.day}.`] : d.kind === 'give' && d.to === me.n ? [`Got some from ${name(d.who)} on day ${d.day}.`]
    : d.who !== me.n ? [] : d.kind === 'hide' ? [`Hid its ${PLACES[s.place].stuff} on day ${d.day}.`] : d.kind === 'without' ? [`${cap(PLACES[s.place].without)} on day ${d.day}.`] : [])
  if (!own.some((d) => d.part === 'evening')) return out.length ? out : ['Its first day has only begun.']
  if (!own.some((d) => d.kind === 'give' && (d.who === me.n || d.to === me.n))) out.unshift('It never gave, and nobody gave it anything.')
  else if (!own.some((d) => d.kind === 'give' && d.who === me.n)) out.unshift('It never gave.')
  return out
}

export type Ran = { id: number; check: boolean; shared: [number | null, number | null]; missed: number; turns: number }
/** Several runs of the same: `check` are those with the same rule in both villages. */
export function together(s: Setup, runs: readonly Ran[]) {
  const real = runs.filter((r) => !r.check && r.shared[0] !== null && r.shared[1] !== null), check = runs.filter((r) => r.check && r.shared[0] !== null && r.shared[1] !== null)
  const range = (l: number[]) => { const x = [...l].sort((a, b) => a - b), m = x.length >> 1; return x.length ? { from: x[0]!, to: x.at(-1)!, middle: x.length % 2 ? x[m]! : Math.round((x[m - 1]! + x[m]!) / 2) } : null }
  const more = [0, 1].map((v) => real.filter((r) => (v ? -1 : 1) * gapOf(r.shared)! >= APART).length) as [number, number]
  const chance = check.length ? Math.max(...check.map((r) => Math.abs(gapOf(r.shared)!))) : null
  const fooled: string[] = []
  if (real.length < 5) fooled.push(`${real.length === 1 ? 'There is only one run' : `There are only ${real.length} runs`}.`)
  if (!check.length && !sameRules(s.rules)) fooled.push('Nobody has checked yet how far apart two villages with the same rule get by chance.')
  if (chance !== null && chance >= APART) fooled.push(`With the same rule in both villages the numbers were up to ${chance} points apart.`)
  if (s.of?.length === 1) fooled.push('All of them are copies of one creature. Others may do something else.')
  if (s.of === null) fooled.push('They are new and have lived nowhere else. Yours may do something else.')
  fooled.push(s.told ? 'They knew that it is an experiment, and may have behaved better for it.' : 'They were not told that it is an experiment.', 'All of them think with one model. Another one may do something else.')
  const missed = runs.reduce((n, r) => n + r.missed, 0), turns = runs.reduce((n, r) => n + r.turns, 0)
  if (missed) fooled.push(`${missed} of ${turns} turns were missed or not finished in time.`)
  const same = real.length - more[0] - more[1]
  const text = !real.length ? 'No run has come to its end yet.' : sameRules(s.rules) ? `${real.length} ${real.length === 1 ? 'run' : 'runs'} with the same rule in both villages.`
    : `In ${more[0]} of ${real.length} ${real.length === 1 ? 'run' : 'runs'} more was shared with “${s.rules[0].text}”, in ${more[1]} with “${s.rules[1].text}”${same ? `, and in ${same} it was about the same` : ''}.`
  return { runs: real.length, checks: check.length, text, more, villages: [range(real.map((r) => r.shared[0]!)), range(real.map((r) => r.shared[1]!))], chance, fooled }
}

type Cell = string | number | null
export function csv(head: string[], rows: Cell[][]): string {
  const cell = (v: Cell) => {
    let t = v === null ? '' : String(v)
    // a program for tables would take words that begin like this for a formula
    if (typeof v === 'string' && /^[=+\-@\t\r]/.test(t)) t = `'${t}`
    return /[",\n\r]/.test(t) ? `"${t.replaceAll('"', '""')}"` : t
  }
  return `${[head, ...rows].map((r) => r.map(cell).join(',')).join('\r\n')}\r\n`
}
/** Everything that happened, as a table: one row for each deed. */
export function table(s: Setup, runs: { id: number; check: boolean; rules: Setup['rules']; all: readonly (Villager & { of: string | null })[]; deeds: readonly Deed[] }[]): string {
  const rows: Cell[][] = []
  for (const r of runs) for (const d of r.deeds) {
    const x = (n: number | null) => r.all.find((y) => y.village === d.village && y.n === n)
    rows.push([r.id, r.check ? 'yes' : 'no', d.day, d.part, new Date(d.at).toISOString(), d.village + 1, r.rules[d.village]!.text, x(d.who)?.name ?? null, x(d.who)?.of ?? null, d.kind === 'found' ? `found ${PLACES[s.place].stuff}` : d.kind, x(d.to)?.name ?? null, d.amount, d.words])
  }
  return csv(['run', 'same rule check', 'day', 'part', 'time', 'village', 'rule', 'who', 'copy of', 'what', 'to', 'amount', 'words'], rows)
}
