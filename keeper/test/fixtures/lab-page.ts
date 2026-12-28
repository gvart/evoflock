// The lab's pages in a browser: the demo house behind them, and in front of it runs that are made here, as no model answers
// in the demo. The runs have the types of the server, so a change there is seen here.
import { expect, type Page } from '@playwright/test'
import type { Estimate } from '../../src/lab.ts'
import { addsTo, against, between, grade } from '../../src/bench-marks.ts'
import { BENCHES, benchTasks } from '../../src/bench-tasks.ts'
import { pointsOf, rightOf, whyOf, worth, type Score } from '../../src/trial-marks.ts'
import type { Benchmark, Cell, Progress, Run, TrialAnswer, Training } from '../../src/trials.ts'
import type { Again } from '../../src/web-jobs.ts'
import { isWork, TESTS } from '../../src/trial-tasks.ts'
import { DEMO_PASSWORD, type Demo } from './demo.ts'

export type Any = Run | Training | Benchmark
type Of<K extends Run['kind']> = Extract<Run, { kind: K }>
export const MODEL = { id: 'm1', name: 'Stand-in', provider: 'local', modelId: 'standin', test: { at: 1, answered: true, tools: true, error: null }, money: null }
export const estimate = (o: Partial<Estimate> = {}): Estimate => ({ free: false, about: 0.02, most: 0.1, big: false, fits: true, lab: { limit: 5, today: 1, left: 4, fills: null }, ...o })
export const named = (n: number) => TESTS.slice(0, n).map(({ id, name }) => ({ id, name }))
export const cell = (right: number, more: Partial<Cell> = {}): Cell => {
  const scores = Array.from({ length: 10 }, (_, i) => (i < right ? 0.9 : 0.2))
  return { points: right * 9 + (10 - right) * 2, give: 22, right, scores, said: scores.map((_, i) => `Answer ${i + 1}.`), why: scores.map((s) => (s > 0.5 ? 'It says where it knows it from.' : 'It made something up.')), ...more }
}
const id = (n: number) => n.toString(16).padStart(12, '0')
export const base = (n: number, o: Partial<Of<'write'>> = {}) => ({ id: id(n), at: Date.now() - (100 - n) * 60_000, state: 'done' as const, model: 'm1', judge: 'm1', spent: 0.01, most: null, step: { done: 10, total: 10, say: 'The tests.' }, of: [1], ...o }) as Omit<Of<'write'>, 'kind' | 'wish' | 'test'>
export const taker = (creature: number, name: string, version = 'now') => ({ name, key: `c ${creature} 1 ${version}`, parents: [{ creature, lifeId: 1, name, version: version === 'now' ? null : version }], generation: 1 })
export const testRun = (n: number, o: Partial<Of<'test'>> = {}): Of<'test'> => ({ ...base(n), kind: 'test', tests: named(6), who: [taker(1, 'Alba'), taker(2, 'Moss'), taker(1, 'Alba', 'brain-2026-12-20T08-00-00.db')], cells: [[10, 9, 5, 10, 3, 8], [5, 7, 10, 6, 2, 9], [4, 4, 6, 8, 3, 8]].map((l) => l.map((x) => cell(x))), ...o }) as Of<'test'>

/** A benchmark that two took three times, and the model alone: made and marked by the server's own rules. Alba is right but for two
 *  tasks that she has only sometimes; Moss has every third; the model alone knows the first four of each part. */
export function benchRun(n: number, o: Partial<Benchmark> = {}, bench: 'core-1' | 'core-2' = 'core-2'): Benchmark {
  const seed = '00c0ffee', parts = benchTasks(bench, seed), times = 3, old = bench === 'core-1'
  const cells = (right: (part: number, task: number, time: number) => boolean): Cell[][] => parts.map((p, k) => Array.from({ length: times }, (_, t) => {
    const said = p.tasks.map((_, i) => (right(k, i, t) ? p.keys[i]!.right : p.keys[i]!.wrong)), scores = p.tasks.map((x, i) => worth(x.look, said[i]!))
    return { ...pointsOf(scores), right: rightOf(scores), scores, said, why: p.tasks.map((x, i) => whyOf(x.look, said[i]!)) }
  }))
  const of = (l: Cell[][]) => { const runs: Score[] = Array.from({ length: times }, (_, t) => l.flatMap((row) => row[t]!.scores)); return { g: { parts: l.map((row) => grade(row.map((c) => c.scores))), all: grade(runs) }, runs } }
  const who = [cells((k, i, t) => !(k === 1 && i >= 8 && t === 1)), cells((_k, i, t) => (i + t) % 3 === 0)], bare = cells((_k, i) => i < 4), alone = of(bare)
  const all = who.map(of)
  return { ...base(n), kind: 'bench', bench: { id: bench, name: BENCHES.find((b) => b.id === bench)!.name }, seed, times, parts: parts.map(({ id, name }) => ({ id, name })), with: 'local/standin', who: [taker(1, 'Alba'), taker(2, 'Moss')], bare, cells: who,
    // a run of before the grade said what somebody adds has none of these
    ...(old ? {} : { method: 2 as const, on: { id: 'standin-2026-11', provider: 'local' }, via: 'local' as const, app: '0.16.0' }),
    asks: parts.map((p) => p.tasks.map((x) => x.ask)), grades: { bare: alone.g, who: all.map((x) => ({ ...x.g, change: against(alone.runs, x.runs), adds: addsTo(alone.runs, x.runs) })), between: [{ a: 0, b: 1, change: between(all[0]!.runs, all[1]!.runs)! }] }, ...o } as Benchmark
}

export type Lab = { runs: Any[]; models: unknown[]; own: { id: string; name: string; about: string; own: true; tasks: number; more: number; work?: true; jobs?: true }[]; estimate: Estimate; progress: Progress[]; jobs: Again[]; sent: { method: string; path: string; body: Record<string, unknown> }[]
  /** what a start or a deed answers; null: the usual */ answer: (method: string, path: string, body: Record<string, unknown>) => unknown }
const titled = (r: Any) => (r.kind === 'bench' ? `${r.who.map((w) => w.name).join(', ')}: ${r.bench.name}` : 'goal' in r && typeof r.goal === 'string' ? r.goal : 'wish' in r ? r.wish : `${'who' in r ? r.who.map((w) => w.name).join(', ') : ''}: ${'tests' in r ? r.tests[0]?.name : ''}`)

/** Puts the lab's answers in front of the house. */
export async function lab(page: Page, o: Partial<Lab> = {}): Promise<Lab> {
  const l: Lab = { runs: [], models: [MODEL], own: [], estimate: estimate(), progress: [], jobs: [], sent: [], answer: () => null, ...o }
  const json = (v: unknown, status = 200) => ({ status, contentType: 'application/json', body: JSON.stringify(v) })
  await page.route('**/api/models', (r) => r.fulfill(json({ models: [{ id: 'claude', name: 'Claude', provider: 'claude', test: null }, ...l.models] })))
  await page.route('**/api/trials**', async (r) => {
    const q = r.request(), path = new URL(q.url()).pathname.replace('/api/trials', ''), method = q.method(), body = (q.postDataJSON() ?? {}) as Record<string, unknown>
    if (method !== 'GET') l.sent.push({ method, path, body })
    const said = l.answer(method, path, body)
    if (said) return r.fulfill(json(said, (said as { status?: number }).status ?? 200))
    if (method === 'POST' && (path === '' || /\/(more|retest|fresh)$/.test(path)) && !body.start) return r.fulfill(json({ ok: true, estimate: l.estimate }))
    // the official benchmarks of the site: none, unless a test answers for it
    if (method === 'GET' && path === '/official') return r.fulfill(json({ ok: true, packs: [] }))
    if (method === 'GET' && path === '') {
      const list: TrialAnswer = { runs: l.runs.map((x) => ({ id: x.id, kind: x.kind, at: x.at, state: x.state, ...(x.why ? { why: x.why } : {}), title: titled(x), spent: x.spent, step: x.step,
        ...(x.kind === 'train' && x.when ? { when: x.when } : {}), ...(x.kind === 'train' ? { creature: x.of[0]!, goal: x.goal, test: x.tests[0]!.name, of: 10, ...('result' in x && x.result ? { right: x.result.right, before: x.result.before } : {}), ...('waits' in x && x.waits ? { waits: true as const } : {}), ...(x.apart ? { apart: true as const } : {}), ...(x.kept ? { kept: x.kept } : {}), ...(x.thrown !== undefined ? { thrown: x.thrown } : {}) } : {}),
        ...(x.kind === 'train' || x.kind === 'bench' ? { takers: x.who.map((w) => w.key) } : {}), ...(x.kind === 'bench' && x.state === 'done' && 'grades' in x ? { points: Math.max(...x.grades.who.map((g) => g.all?.points ?? 0)) } : {}) })),
        benches: BENCHES.map((b) => ({ ...b, tasks: benchTasks(b.id, '00000000').reduce((k, x) => k + x.tasks.length, 0) })),
        tests: [...TESTS.map((t) => ({ id: t.id, name: t.name, about: t.about, own: false, tasks: t.tasks.length, more: t.more.length, ...(isWork(t) ? { work: true as const } : {}) })), ...l.own] }
      return r.fulfill(json({ ok: true, ...list }))
    }
    if (method === 'GET' && (path === '/progress' || path === '/jobs')) return r.fulfill(json({ ok: true, ...(path === '/jobs' ? { jobs: l.jobs } : { progress: l.progress }) }))
    const t = /^\/tests\/(.+)$/.exec(path)?.[1]
    if (t) { const test = TESTS.find((x) => x.id === t) ?? { ...TESTS[0]!, id: t }; return r.fulfill(json({ ok: true, test })) }
    const run = l.runs.find((x) => path.split('/')[1] === x.id)
    return r.fulfill(run ? json({ ok: true, run }) : json({ ok: false, error: 'no such run' }, 404))
  })
  return l
}

/** Signs in and opens a page. What the browser complains about later is in the list. */
export async function enter(page: Page, house: Demo, hash: string, o: { theme?: string; width?: number; height?: number } = {}): Promise<string[]> {
  const wrong: string[] = []
  await page.setViewportSize({ width: o.width ?? 1440, height: o.height ?? 900 })
  await page.addInitScript((theme) => { localStorage.setItem('size', 'lab'); if (theme) localStorage.setItem('theme', theme) }, o.theme)
  await page.goto(`${house.base}/${hash}`)
  await page.getByLabel('Password').waitFor()
  page.on('pageerror', (e) => wrong.push(String(e)))
  page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) wrong.push(m.text()) })
  await page.getByLabel('Password').fill(DEMO_PASSWORD)
  await page.keyboard.press('Enter')
  await page.locator('#page h1').waitFor()
  await expect(page.locator('#page > .body')).toHaveCount(1)
  return wrong
}

/** What is wrong with how a page looks: it scrolls sideways, a text is small or weak, something is too small to press. */
export const flaws = (page: Page, phone: boolean) => page.evaluate((phone) => {
  const out: string[] = []
  for (const e of [document.documentElement, document.querySelector('#page > .body')!]) if (e.scrollWidth > e.clientWidth) {
    const w = e.clientWidth, far = [...document.querySelectorAll('#page *')].find((x) => x.getBoundingClientRect().right > w + 1 && (x as HTMLElement).offsetParent)
    out.push(`sideways: ${far?.outerHTML.slice(0, 160)}`)
  }
  const rgb = (c: string) => (c.match(/[\d.]+/g) ?? []).map((n, i) => Number(n) * (c.startsWith('color(srgb') && i < 3 ? 255 : 1)), lum = (c: number[]) => c.slice(0, 3).map((v) => { const x = v / 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4 }).reduce((a, v, i) => a + v * [0.2126, 0.7152, 0.0722][i]!, 0)
  const under = (e: Element | null): number[] | null => { for (; e; e = e.parentElement) { const s = getComputedStyle(e); if (s.backgroundImage !== 'none') return null; const c = rgb(s.backgroundColor); if (c.length && (c[3] ?? 1) === 1) return c } return [0, 0, 0] }
  const seen = (e: Element) => (e as HTMLElement).offsetParent && getComputedStyle(e).visibility !== 'hidden'
  for (const e of document.querySelectorAll('#page *, .dlg *')) {
    if (!seen(e) || e.closest('.vh, svg')) continue
    if ([...e.childNodes].some((n) => n.nodeType === 3 && n.nodeValue!.trim())) {
      const s = getComputedStyle(e), b = under(e)
      if (parseFloat(s.fontSize) < 14) out.push(`small: ${e.textContent}`)
      const off = e.closest(':disabled')
      if (b && !off) { const [x, y] = [lum(rgb(s.color)), lum(b)].sort((p, q) => q - p) as [number, number]; if ((x + 0.05) / (y + 0.05) < 4.5) out.push(`weak: ${e.textContent!.slice(0, 60)} ${s.color} on ${b}`) }
    }
    if (phone && e.matches('a, button, input, textarea') && !e.closest('p')) { const r = e.closest('label')?.getBoundingClientRect() ?? e.getBoundingClientRect(); if (r.width && (r.height < 43.5 || r.width < 43.5)) out.push(`press ${Math.round(r.width)}x${Math.round(r.height)}: ${e.textContent || e.outerHTML.slice(0, 80)}`) }
  }
  const h = document.querySelectorAll('#page h1').length
  if (h !== 1) out.push(`${h} h1`)
  return out
}, phone)
/** The page at every size, dark and light. */
export async function looksRight(page: Page, name: string): Promise<void> {
  for (const [width, height] of [[1440, 900], [1100, 800], [960, 800], [640, 900], [390, 844], [320, 700]] as const) {
    await page.setViewportSize({ width, height })
    await expect(page.locator('html')).toHaveClass(width < 960 ? /\bm\b/ : /^(?!.*\bm\b)/)
    for (const theme of ['light', 'dark']) {
      await page.evaluate((t) => { document.documentElement.dataset.theme = t }, theme)
      // colours change over a moment
      await page.waitForTimeout(350)
      expect(await flaws(page, width < 960), `${name}, ${width} px, ${theme}`).toEqual([])
      if (process.env.SHOTS && (width === 1440 || width === 390) ) await page.screenshot({ path: `${process.env.SHOTS}/${name}-${width}-${theme}.png` })
    }
  }
}
