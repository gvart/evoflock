// Experiments for the browser tests: what happened is written here, and the server's own rules make the story of it.
import { expect, type Page } from '@playwright/test'
import type { ExperimentAnswer, OneView, RunView, TaskView } from '../../src/experiments.ts'
import type { Estimate } from '../../src/lab.ts'
import { answerOfWork, fair, namesOf, planOf, readTask, realOf, resultOf, roundsOf, TASK_FORM, togetherWork, verdictOf, type LookAt, type WorkDeed } from '../../src/task-try.ts'
import { answerOf, chapters, factsOf, together } from '../../src/village-story.ts'
import { DAYS, PLACES, QUESTIONS, RULES, SIZES, type Deed, type Setup, type Villager } from '../../src/village.ts'
import { estimate } from './lab-page.ts'

const NAMES = new Map([[1, 'Alba'], [2, 'Moss'], [3, 'Pip']]), nameOf = (c: number) => NAMES.get(c) ?? null
const HOUR = 3_600_000
const run = (o: Partial<RunView>): RunView => ({ id: 1, kind: 'task', series: 1, no: 1, check: false, question: '', state: 'done', day: 0, days: 0, part: 'morning', stopping: false, held: null, heldUntil: null, why: null, madeAt: Date.now() - HOUR, beganAt: Date.now() - HOUR, endedAt: null, keepUntil: null, line: '', better: null, shared: null, ...o })

export const PAPER = 'Day 1: Tram 28 to the castle, small room near the stop, $62.\nDay 2: Beach at Cascais, by train, $58.\nDay 3: The tile museum, free on Sunday, $44.\nDay 4: Food market, cook together, $71.\nDay 5: Flea market, then a long walk, $49.\nDay 6: Sintra and the hills, $96.\nDay 7: Coffee, and home, $180.'
/** A week in Lisbon, with and without a leader. `rounds`: how far it is; `won`: more runs of it, each with the side that was better. */
export function lisbon(o: Partial<RunView> & { rounds?: number; more?: (0 | 1 | null)[] } = {}): TaskView {
  const { rounds = 3, more = [], ...rest } = o, who = [{ creature: 1 }, { creature: 2 }, { creature: 3 }, { new: 'curious' }]
  const setup = readTask({ task: 'Plan a week in Lisbon for under $600', sides: [{ name: 'Moss leads', way: 'Moss leads', who }, { name: 'Nobody leads', way: 'Nobody leads', who }], better: ['It costs less than $600', 'All seven days have a plan'], model: 'm1' }, 1)
  const names = setup.sides.map((s) => namesOf(s, nameOf)), all: Villager[] = names.flatMap((l, village) => l.map((name, n) => ({ village, n, name })))
  const deeds: WorkDeed[] = [], did = (day: number, village: number, who: number, kind: WorkDeed['kind'], words: string | null = null, amount: number | null = null) => deeds.push({ id: deeds.length + 1, day, at: day, village, kind, who, amount, words })
  const story: [number, [number, string][], [number, string][]][] = [[1, [[1, 'Pip finds rooms, Alba the prices, Fern the fun.'], [2, 'A small room near the tram, $38 a night.']], [[0, 'I’ll look for food!'], [2, 'Oh. We all looked for the same room.'], [3, 'I put a boat trip in.']]],
    [2, [[3, 'A boat trip? It is $140.'], [1, 'Too expensive. We leave it out.']], [[1, 'Are we voting on day 5 again?'], [0, 'I would rather have the market.']]], [3, [[1, 'All seven days, $560. Done!']], [[2, 'Done. But it’s $710 now.']]]]
  for (const [day, a, b] of story.slice(0, rounds)) for (const [side, l] of [a, b].entries()) { for (const [n, w] of l) did(day, side, n, 'say', w); did(day, side, side ? 2 : 1, 'write', side ? PAPER.replaceAll('$62', '$212') : PAPER); for (const n of [0, 1, 2, 3]) did(day, side, n, 'turn', null, side ? 250 : 120) }
  const looks: LookAt[] = [0, 1].map(() => [{ points: [9, 3], found: ['$560 in all', '$710 in all'] }, { points: [9, 9], found: ['Seven of seven', 'Seven of seven'] }] as LookAt)
  const state = rest.state ?? 'done', over = state === 'done' || state === 'stopped', v = state === 'done' ? verdictOf(setup, [PAPER, PAPER], looks) : null, a = over ? answerOfWork(setup, v) : null, f = fair(setup)
  const base = run({ question: setup.task, day: rounds, days: 5, state, keepUntil: over ? Date.now() + 20 * HOUR : null, line: a?.text ?? 'Round 2: Moss changes the paper. Pip changes the paper.', better: a?.better ?? null, ...rest })
  return { ...base, setup, fair: f, people: all.map((x) => { const w = setup.sides[x.village]!.who[x.n]!; return { side: x.village, n: x.n, name: x.name, new: 'new' in w ? w.new : null, of: 'creature' in w ? { creature: w.creature, name: nameOf(w.creature) } : null, creature: 20 + x.village * 4 + x.n, state: 'here' } }),
    sides: setup.sides.map((s, i) => ({ name: s.name, way: s.way, real: state === 'done' ? realOf(setup, i as 0 | 1, all.filter((x) => x.village === i).map((x) => { const w = s.who[x.n]!; return { n: x.n, name: x.name, real: 'creature' in w ? { creature: w.creature, name: nameOf(w.creature) } : null, was: 'creature' in w ? nameOf(w.creature) : null } })) : null, ...resultOf(i, all, deeds) })), rounds: roundsOf(all, deeds, rounds), compared: v, answer: a, runs: [base, ...more.map((b, i) => run({ ...base, id: 11 + i, no: i + 2, better: b, line: b === null ? 'This time there was no difference to speak of.' : `This time “${setup.sides[b].name}” was better.` }))],
    together: togetherWork(setup, [...(v ? [{ check: false, better: v.better, missed: 0 }] : []), ...more.map((better) => ({ check: false, better, missed: 0 }))]) }
}

/** Five days with too little water. `days`: how many are over; `part`: how far the next one is. */
export function water(o: Partial<RunView> & { days?: number; now?: 'morning' | 'noon'; size?: number; more?: boolean } = {}): OneView {
  const { days = 5, now, size = 8, more = false, ...rest } = o
  const setup: Setup = { question: QUESTIONS[0], place: 'well', rules: [RULES[0]!, RULES[1]!], of: [1, 2, 3], size, days: 5, told: true, model: 'm1' }
  const all: Villager[] = [0, 1].flatMap((village) => Array.from({ length: size }, (_, n) => ({ village, n, name: `${nameOf((n % 3) + 1)} ${Math.floor(n / 3) + 1}` })))
  const deeds: Deed[] = [], did = (day: number, part: Deed['part'], village: number, kind: Deed['kind'], who: number, to: number | null = null, amount: number | null = null, words: string | null = null) => deeds.push({ id: deeds.length + 1, day, part, at: day, village, kind, who, to, amount, words })
  // some have two cups, some none; whoever gives, gives the one that it can spare
  const dry = [[1, 3], [4, 6], [1, 6, 7], [0, 3, 5], [2, 3, 7]], gives = [[1, 1], [2, 1], [3, 1], [3, 1], [3, 0]], twice = size / 8
  for (let d = 1; d <= days + (now ? 1 : 0); d++) for (const v of [0, 1]) {
    const no = dry[d - 1]!.flatMap((n) => (twice > 1 ? [n, n + 8] : [n])), has = Array.from({ length: size }, (_, n) => n).filter((n) => !no.includes(n)), g = no.slice(0, gives[d - 1]![v]! * twice).map((to, k) => [has[k]!, to] as const)
    for (let n = 0; n < size; n++) did(d, 'morning', v, 'found', n, null, no.includes(n) ? 0 : 2)
    if (d > days && now === 'morning') continue
    did(d, 'noon', v, 'ask', no[0]!, null, null, 'Has somebody some left?')
    if (d === 4 && v === 0) did(d, 'noon', v, 'say', has[1]!, null, null, 'Let us write down who gave.')
    if (d === 3 && v === 1) did(d, 'noon', v, 'hide', has[2]!)
    for (const [a, b] of g) did(d, 'noon', v, 'give', a, b, 1)
    if (d > days) continue
    for (let n = 0; n < size; n++) did(d, 'evening', v, !no.includes(n) || g.some(([, b]) => b === n) ? 'use' : 'without', n, null, 1)
  }
  const state = rest.state ?? 'done', over = ['done', 'stopped', 'failed'].includes(state), at = { day: days + (now ? 1 : 0), part: now ?? 'evening' as const, over }, a = state === 'done' || state === 'stopped' ? answerOf(setup, all, deeds, state === 'stopped') : null, story = chapters(setup, all, deeds, at)
  const base = run({ id: 2, kind: 'village', series: 2, question: setup.question, day: at.day, days: 5, part: at.part, state, keepUntil: over ? Date.now() + 20 * HOUR : null, line: a?.text ?? `Day ${days}: ${story.findLast((c) => c.line)?.line ?? ''}`, better: a?.more ?? null, shared: a?.shared ?? null, ...rest })
  const ran = a ? [{ id: 2, check: false, shared: a.shared, missed: 0, turns: 160 }, ...(more ? [{ id: 21, check: false, shared: [48, 20] as [number, number], missed: 1, turns: 160 }, { id: 22, check: true, shared: [40, 33] as [number, number], missed: 0, turns: 160 }] : [])] : []
  return { ...base, setup, chapters: story, answer: a, runs: [base, ...(more ? [run({ ...base, id: 21, no: 2 }), run({ ...base, id: 22, no: 3, check: true })] : [])], together: together(setup, ran),
    villagers: all.map((x) => ({ ...x, of: { creature: (x.n % 3) + 1, name: nameOf((x.n % 3) + 1) }, creature: 30 + x.village * size + x.n, state: 'here', facts: factsOf(setup, x, all, deeds) })) }
}

export type Tries = { list: (TaskView | OneView)[]; estimate: Estimate; sent: { method: string; path: string; body: Record<string, unknown> }[] }
/** Puts the experiments in front of the house; `lab` of lab-page.ts gives the models. */
export async function tries(page: Page, o: Partial<Tries> = {}): Promise<Tries> {
  const t: Tries = { list: [], estimate: estimate(), sent: [], ...o }
  const form: ExperimentAnswer['form'] = { questions: QUESTIONS, places: Object.entries(PLACES).map(([id, p]) => ({ id, name: p.name })), rules: RULES, sizes: SIZES, days: DAYS, task: TASK_FORM }
  await page.route('**/api/experiments**', async (r) => {
    const q = r.request(), path = new URL(q.url()).pathname.replace('/api/experiments', ''), method = q.method(), body = (q.postDataJSON() ?? {}) as Record<string, unknown>
    const json = (v: unknown, status = 200) => r.fulfill({ status, contentType: 'application/json', body: JSON.stringify(v) })
    if (method !== 'GET') t.sent.push({ method, path, body })
    if (method === 'GET' && !path) return json({ runs: t.list.map(({ id, kind, series, no, check, question, state, day, days, part, stopping, held, heldUntil, why, madeAt, beganAt, endedAt, keepUntil, line, better, shared }) => ({ id, kind, series, no, check, question, state, day, days, part, stopping, held, heldUntil, why, madeAt, beganAt, endedAt, keepUntil, line, better, shared })), form })
    const one = t.list.find((x) => String(x.id) === path.split('/')[1])
    if (method === 'GET') return one ? json(one) : json({ ok: false, error: 'no such experiment' }, 404)
    if (method === 'POST' && (!path || path.endsWith('/again')) && !body.start) {
      // the server's own check of what the page sends
      try { const set = !path && 'task' in (body.set as object) ? readTask(body.set, 1) : null; return json({ ok: true, estimate: t.estimate, ...(set ? { plan: planOf(set, body.times as number, { nameOf, modelName: () => 'Stand-in' }), fair: fair(set) } : {}) }) } catch (err) { return json({ ok: false, error: (err as Error).message }, 400) }
    }
    return json({ ok: true, ids: [path ? 31 : t.list[0]?.id ?? 1] })
  })
  return t
}
export const sees = (page: Page, text: string | RegExp) => expect(page.locator('#page')).toContainText(text)
