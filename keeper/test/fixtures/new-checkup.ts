// A check-up in the shapes of keeper/src/trials.ts, played in the browser: the demo house has no AI that could be asked.
import type { Page } from '@playwright/test'

const T = (id: string, name: string) => ({ id, name })
const cell = (right: number) => ({ points: right * 10, give: 25, right, scores: Array.from({ length: 10 }, (_, i) => (i < right ? 10 : 2)), said: Array(10).fill('…'), why: Array(10).fill(null) })
export const FOUND = [
  { id: 'f1', gene: 'beliefs', title: 'Two beliefs say the opposite', why: 'It holds that one list is better than five, and that every note needs a list of its own.', question: 'When is one list enough, and when is it not?' },
  { id: 'f2', gene: 'skills', title: 'It never says when it is done', why: 'Four of its last six jobs ended without a word.', question: 'How would somebody know that you have finished?' },
  { id: 'f3', gene: 'dreams', title: 'An old goal is in the way', why: 'It comes back to the garden notes every morning, though they are sorted.', question: 'What is left to do for the garden notes?' },
]
export type Play = { posts: { path: string; body: any }[]; run: any; models: any[] }
export async function playCheckup(page: Page, o: { models?: any[]; run?: 'none' | 'found' | 'tried' | 'running' } = {}): Promise<Play> {
  const run = (over: object = {}) => ({ id: 'abcdefghijkl', at: Date.now() - 1_200_000, state: 'done', model: 'm1', judge: 'm1', spent: 0.02, most: null, step: { done: 0, total: 0, say: '' }, of: [2], kind: 'check', who: [{ name: 'Moss', key: 'k', parents: [{ creature: 2, lifeId: 1, name: 'Moss' }], generation: 1 }], found: FOUND, tests: [], chosen: [], decided: {}, before: {}, after: {}, change: null, ...over })
  const tried = { chosen: ['f1', 'f2'], decided: { f1: 'One list, until it is longer than a page.', f2: 'I say what is done and where it lies.' }, tests: [T('mistake', 'Finds the mistake'), T('gap', 'Admits a gap')], before: { mistake: cell(5), gap: cell(6) }, after: { mistake: cell(8), gap: cell(9) }, change: { by: 30, give: 18, word: 'better' } }
  const p: Play = { posts: [], models: o.models ?? [{ id: 'm1', name: 'Llama at home', provider: 'ollama' }, { id: 'c1', name: 'Claude', provider: 'claude' }], run: o.run === 'found' ? run() : o.run === 'tried' ? run(tried) : o.run === 'running' ? run({ state: 'running', found: null, step: { done: 0, total: 0, say: 'Its genes and its last seven days are read.' } }) : null }
  await page.route('**/api/models', (r) => r.fulfill({ json: { models: p.models } }))
  await page.route('**/api/trials**', (r) => r.fulfill({ json: { runs: p.run ? [{ id: p.run.id, kind: 'check', at: p.run.at, state: p.run.state, title: 'Moss', spent: 0, step: p.run.step }] : [], tests: [] } }))
  const answer = async (r: any) => {
    const q = r.request(), path = new URL(q.url()).pathname, body = q.postDataJSON?.() ?? {}
    if (q.method() === 'GET') return r.fulfill(p.run ? { json: { run: p.run } } : { status: 404, json: { error: 'no such trial' } })
    p.posts.push({ path: `${q.method()} ${path}`, body })
    if (q.method() === 'DELETE') { p.run = null; return r.fulfill({ json: { ok: true } }) }
    if (path.endsWith('/stop')) { p.run.state = 'stopped'; return r.fulfill({ json: { ok: true } }) }
    if (path.endsWith('/throw')) { p.run.thrown = Date.now(); return r.fulfill({ json: { ok: true, run: p.run } }) }
    if (path.endsWith('/keep')) { p.run.kept = 'brain-x.db'; return r.fulfill({ json: { ok: true, version: 'brain-x.db', kept: 'before-restore-x.db' } }) }
    if (path.endsWith('/try') && body.start) p.run = run(tried)
    r.fulfill({ json: { ok: true, estimate: { free: true, about: 0, most: 0, big: false, fits: true }, ...(body.start ? { run: p.run } : {}) } })
  }
  await page.route('**/api/trials/**', answer)
  await page.route(/\/api\/trials$/, async (r) => {
    if (r.request().method() !== 'POST') return r.fallback()
    const body = r.request().postDataJSON()
    p.posts.push({ path: 'POST /api/trials', body })
    if (body.start) p.run = run()
    return r.fulfill({ json: { ok: true, estimate: { free: true, about: 0, most: 0, big: false, fits: true }, ...(body.start ? { run: p.run } : {}) } })
  })
  return p
}
