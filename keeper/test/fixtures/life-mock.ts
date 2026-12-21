// The life-cycle API, mocked in the browser with the shapes agreed with the backend (branch lifecycle).
import { type Page } from '@playwright/test'
import { T0 } from './seed.ts'

export const DAY = 86_400_000
export type Creature = { lifeId: number, name: string | null, bornAt: number, lifespanDays: number | null, diesAt: number | null, mode: 'alone' | 'with', day: number, daysLeft: number | null, state: string, lastWords: string | null }
const life = (o: Record<string, unknown>) => ({
  lifeId: 1, name: 'Wren', bornAt: T0 - 30 * DAY, diedAt: T0 - DAY, toldDays: 30, mode: 'with', lastMood: 0.5, lastWords: 'Leave the feeder full.',
  wakesPerDay: 7.1, projectsStarted: 9, projectsFinished: 6, lifespanMentions: 12, beliefsRevised: 7, leads: 3, archivePath: '~/lives/wren/', alive: false, ...o,
})
export const LIVES = [
  life({}),
  life({ lifeId: 2, name: 'Moss', bornAt: T0 - 48 * DAY, diedAt: T0 - 41 * DAY, toldDays: 7, mode: 'alone', lastMood: 0.6, lastWords: 'Seven days is a short song.', wakesPerDay: 9.4, projectsStarted: 3, projectsFinished: 3, lifespanMentions: 9, beliefsRevised: 2, leads: 0 }),
  life({ lifeId: 3, name: 'Fen', bornAt: T0 - 77 * DAY, diedAt: T0 - 63 * DAY, toldDays: 14, mode: 'alone', lastMood: -0.5, lastWords: 'I spent the first week waiting.', wakesPerDay: 4.2, projectsStarted: 5, projectsFinished: 1, lifespanMentions: 2, beliefsRevised: 4, leads: 5 }),
  life({ lifeId: 4, name: 'Ember', bornAt: T0 - 81 * DAY, diedAt: T0 - 80 * DAY, toldDays: 1, mode: 'with', lastMood: 0.1, lastWords: 'One day. I wrote you a poem.', wakesPerDay: 14, projectsStarted: 1, projectsFinished: 1, lifespanMentions: 6, beliefsRevised: 0, leads: null }),
]
export const REVIEW = {
  life: LIVES[0],
  numbers: { wakes: 212, hoursAwake: 61, files: 148, projectsFinished: 6, memories: 1240 },
  days: Array.from({ length: 30 }, (_, i) => ({ day: i + 1, date: '', wakes: i < 15 ? 8 : 5, longSleep: true, mood: i < 15 ? -0.2 : 0.5 })),
  beliefsFirst: [{ id: 1, text: 'Reading teaches me most.' }], beliefsLast: [{ id: 9, text: 'I learn most by building small things.' }],
  lastWords: 'Leave the feeder full for whoever comes next.',
  lifespanMentions: [{ day: 1, at: T0 - 30 * DAY, source: 'said', text: 'Thirty days. I should pick things I can finish.' }, { day: 29, at: T0 - 2 * DAY, source: 'note', text: 'Tomorrow is the last one.' }],
}
export const alive = (o: Partial<Creature> = {}): Creature => ({ lifeId: 5, name: 'Wren', bornAt: T0 - 11.5 * DAY, lifespanDays: 30, diesAt: T0 + 18.5 * DAY, mode: 'with', day: 12, daysLeft: 19, state: 'alive', lastWords: null, ...o })

export type Mock = { setupDone: boolean, creature: Creature | null, birth: null | { state: string, error?: string }, lives: unknown[], posts: { path: string, body: any }[], claude: string, claudeKind: string | null, onBirth?: () => void, nowCalls: number }
export async function mock(page: Page, m: Partial<Mock>): Promise<Mock> {
  const st: Mock = { setupDone: true, creature: alive(), birth: null, lives: LIVES, posts: [], claude: 'connected', claudeKind: 'subscription', nowCalls: 0, ...m }
  const setup = () => ({ setupDone: st.setupDone, choices: {}, passwordChanged: false, claude: { state: st.claude, kind: st.claudeKind, checkedAt: T0 } })
  await page.route('**/api/now', async (r) => {
    const res = await r.fetch()
    if (res.status() !== 200) return r.fulfill({ response: res })
    st.nowCalls++
    if (st.onBirth && st.birth?.state === 'preparing' && st.nowCalls > 1) st.onBirth()
    await r.fulfill({ json: { ...(await res.json()), setupDone: st.setupDone, creature: st.creature, birth: st.birth } })
  })
  await page.route('**/api/setup', async (r) => {
    if (r.request().method() === 'GET') return r.fulfill({ json: setup() })
    const body = r.request().postDataJSON()
    st.posts.push({ path: '/api/setup', body })
    if (body.step === 'done') { st.setupDone = true; st.creature = null }
    await r.fulfill({ json: { ok: true, setup: setup() } })
  })
  await page.route('**/api/lives', (r) => r.fulfill({ json: { lives: st.lives } }))
  await page.route('**/api/lives/*/review', (r) => r.fulfill({ json: REVIEW }))
  await page.route('**/api/creatures', async (r) => {
    if (r.request().method() === 'GET') return r.fulfill({ json: {} }) // one creature: no registry
    st.posts.push({ path: '/api/creatures', body: r.request().postDataJSON() })
    st.birth = { state: 'preparing' }
    st.nowCalls = 0
    await r.fulfill({ json: { ok: true, lifeId: 6 } })
  })
  await page.route('**/api/creature', async (r) => {
    const body = r.request().postDataJSON()
    st.posts.push({ path: '/api/creature', body })
    if (st.creature) st.creature.mode = body.mode
    await r.fulfill({ json: { ok: true } })
  })
  // ending a life now: the typed name must match; the creature is dead at once, with no last words
  await page.route('**/api/creature/end', async (r) => {
    const body = r.request().postDataJSON()
    st.posts.push({ path: '/api/creature/end', body })
    if (!st.creature) return r.fulfill({ status: 409, json: { ok: false, error: 'nobody lives here' } })
    if (String(body.name ?? '').trim() !== (st.creature.name ?? `life ${st.creature.lifeId}`)) return r.fulfill({ status: 409, json: { ok: false, error: 'type its name exactly to end its life' } })
    const lifeId = st.creature.lifeId
    st.creature = null
    await r.fulfill({ json: { ok: true, lifeId } })
  })
  // connecting Claude: a secret or code with "good" in it works; anything else fails and keeps the old connection
  const status = () => ({ state: st.claude, kind: st.claudeKind, checkedAt: T0, providers: { supported: ['claude'], note: 'More providers later. Only Claude is supported now.' } })
  await page.route('**/api/claude', (r) => r.fulfill({ json: status() }))
  await page.route('**/api/claude/**', async (r) => {
    const path = new URL(r.request().url()).pathname
    const body = r.request().postDataJSON() ?? {}
    st.posts.push({ path, body })
    if (path.endsWith('/login')) return r.fulfill({ json: { ok: true, loginId: 'L1', url: 'https://claude.ai/oauth/authorize?test=1' } })
    if (path.endsWith('/disconnect')) { st.claude = 'not-connected'; st.claudeKind = null }
    if (path.endsWith('/token')) { if (String(body.secret).includes('good')) { st.claude = 'connected'; st.claudeKind = body.kind } else return r.fulfill({ json: { ...status(), state: 'failed' } }) }
    if (path.endsWith('/code')) { if (String(body.code).includes('good')) { st.claude = 'connected'; st.claudeKind = 'subscription' } else return r.fulfill({ json: { ...status(), state: 'failed' } }) }
    await r.fulfill({ json: status() })
  })
  return st
}
