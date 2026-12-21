// Many creatures, mocked in the browser: /api/now gains `society`, and /api/c/:id/... is served by the real
// single-creature server with each creature's own name and life laid over it.
import { type Page } from '@playwright/test'
import { T0 } from './seed.ts'
import { alive, type Creature } from './life-mock.ts'

export type SocietyMock = { creatures: { id: number, creature: Creature, runtime: 'bare' | 'container', mood?: unknown }[], bareFree: boolean, posts: { path: string, body: any }[], hits: string[] }

export async function society(page: Page, m: Partial<SocietyMock> = {}): Promise<SocietyMock> {
  const st: SocietyMock = {
    creatures: [
      { id: 1, creature: alive({ lifeId: 5, name: 'Wren' }), runtime: 'bare' },
      { id: 2, creature: alive({ lifeId: 6, name: 'Moss', day: 3, lifespanDays: 7, daysLeft: 4, lastWords: null }), runtime: 'container', mood: { at: T0, label: 'restless', valence: -0.4, arousal: 0.6 } },
    ],
    bareFree: false, posts: [], hits: [], ...m,
  }
  const registry = () => ({
    creatures: st.creatures.map((c) => ({ id: c.id, name: c.creature.name, state: c.creature.state, runtime: c.runtime, lifeId: c.creature.lifeId, day: c.creature.day })),
    bare: { free: st.bareFree },
  })
  const overlay = async (route: any, id: number, path: string) => {
    if (path === '/api/live') return route.fulfill({ status: 200, contentType: 'text/event-stream', body: 'retry: 600000\n\n' }).catch(() => {})
    try { await serve(route, id, path) } catch { /* the page went away mid-request */ }
  }
  const serve = async (route: any, id: number, path: string) => {
    const url = new URL(route.request().url())
    url.pathname = path
    const res = await route.fetch({ url: url.toString() })
    if (!path.startsWith('/api/now')) return route.fulfill({ response: res })
    const c = st.creatures.find((x) => x.id === id)
    const d = await res.json()
    await route.fulfill({ response: res, json: { ...d, setupDone: true, creature: c?.creature ?? null, birth: null, society: registry(), ...(c?.mood ? { mood: c.mood } : {}) } })
  }
  await page.route('**/api/now', (r) => overlay(r, 1, '/api/now'))
  await page.route(/\/api\/c\/\d+\//, async (r) => {
    const u = new URL(r.request().url())
    st.hits.push(u.pathname)
    const [, id, rest] = /^\/api\/c\/(\d+)(\/.*)$/.exec(u.pathname)!
    await overlay(r, Number(id), `/api${rest}`)
  })
  await page.route('**/api/lives', (r) => r.fulfill({ json: { lives: [] } }))
  await page.route('**/api/creatures', async (r) => {
    const body = r.request().postDataJSON()
    st.posts.push({ path: '/api/creatures', body })
    if (body?.runtime === 'bare' && !st.bareFree) return r.fulfill({ status: 409, json: { ok: false, error: 'the bare slot is taken' } })
    await r.fulfill({ json: { ok: true, creatureId: 3, lifeId: 9 } })
  })
  return st
}
