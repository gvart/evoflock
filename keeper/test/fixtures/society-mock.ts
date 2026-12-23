// Many creatures, mocked in the browser: /api/now gains `society`, and /api/c/:id/... is served by the real
// single-creature server with each creature's own name and life laid over it.
import { type Page } from '@playwright/test'
import { T0 } from './seed.ts'
import { alive, type Creature } from './life-mock.ts'

export type Host = { id: string, name: string, url: string, status: 'online' | 'unreachable' | 'unknown', lastSeen: number | null, pairedAt: number }
export type SocietyMock = { creatures: { id: number | string, host?: string, creature: Creature, runtime: 'bare' | 'container', mood?: unknown }[], hosts: Host[], bareFree: boolean, posts: { path: string, body: any }[], hits: string[], deleted: string[], pairs: number }

export async function society(page: Page, m: Partial<SocietyMock> = {}): Promise<SocietyMock> {
  const st: SocietyMock = {
    creatures: [
      { id: 1, creature: alive({ lifeId: 5, name: 'Wren' }), runtime: 'bare' },
      { id: 2, creature: alive({ lifeId: 6, name: 'Moss', day: 3, lifespanDays: 7, daysLeft: 4, lastWords: null }), runtime: 'container', mood: { at: T0, label: 'restless', valence: -0.4, arousal: 0.6 } },
    ],
    hosts: [], bareFree: false, posts: [], hits: [], deleted: [], pairs: 0, ...m,
  }
  // GET /api/creatures, in the backend's shape: the bare slot is free when its creature is neither alive nor being born
  const registry = () => ({
    creatures: st.creatures.map((c) => {
      const free = c.runtime === 'bare' && st.bareFree
      return { id: c.id, host: c.host ?? null, runtime: c.runtime, name: c.creature.name, lifeId: c.creature.lifeId, alive: !free && c.creature.state !== 'dead', birth: null, mode: c.creature.mode, awake: false, lastWakeAt: null, lastTitle: null, mood: (c.mood as any)?.label ?? null }
    }),
    hosts: st.hosts,
  })
  const overlay = async (route: any, id: number | string, path: string) => {
    if (path === '/api/live') return route.fulfill({ status: 200, contentType: 'text/event-stream', body: 'retry: 600000\n\n' }).catch(() => {})
    try { await serve(route, id, path) } catch { /* the page went away mid-request */ }
  }
  const serve = async (route: any, id: number | string, path: string) => {
    const url = new URL(route.request().url())
    url.pathname = path
    const res = await route.fetch({ url: url.toString() })
    if (path === '/api/lives') return route.fulfill({ json: { lives: [] } })
    if (!path.startsWith('/api/now')) return route.fulfill({ response: res })
    const c = st.creatures.find((x) => x.id === id)
    const d = await res.json()
    await route.fulfill({ response: res, json: { ...d, setupDone: true, creature: c?.creature ?? null, birth: null, ...(c?.mood ? { mood: c.mood } : {}) } })
  }
  await page.route('**/api/now', (r) => overlay(r, 1, '/api/now'))
  await page.route(/\/api\/c\/[\w%:-]+\//, async (r) => {
    const u = new URL(r.request().url())
    st.hits.push(decodeURIComponent(u.pathname))
    const [, raw, rest] = /^\/api\/c\/([^/]+)(\/.*)$/.exec(decodeURIComponent(u.pathname))!
    const id = /^\d+$/.test(raw) ? Number(raw) : raw
    const c = st.creatures.find((x) => x.id === id)
    if (!c) return r.fulfill({ status: 404, json: { error: 'no such creature' } })
    if (c.host && st.hosts.find((h) => h.id === c.host)?.status === 'unreachable') return r.fulfill({ status: 502, json: { error: 'that host cannot be reached' } })
    await overlay(r, id, `/api${rest}`)
  })
  await page.route('**/api/hosts', (r) => r.fulfill({ json: { hosts: st.hosts } }))
  await page.route('**/api/hosts/pair', (r) => {
    st.pairs++
    if (st.pairs > 10) return r.fulfill({ status: 429, json: { ok: false, error: 'too many codes this hour' } })
    const code = `ABCD-EFGH-K${st.pairs}`
    return r.fulfill({ json: { code, expiresAt: Date.now() + 10 * 60_000, command: 'sudo bash install.sh --host-agent --observatory http://wren.local:8080' } })
  })
  await page.route(/\/api\/hosts\/[^/]+$/, (r) => {
    if (r.request().method() !== 'DELETE') return r.fallback()
    const id = decodeURIComponent(new URL(r.request().url()).pathname.split('/').pop()!)
    st.deleted.push(id)
    st.hosts = st.hosts.filter((h) => h.id !== id)
    st.creatures = st.creatures.filter((c) => c.host !== id)
    return r.fulfill({ json: { ok: true } })
  })
  await page.route('**/api/lives', (r) => r.fulfill({ json: { lives: [] } }))
  // board v2, which a keeper with many creatures always has: everyone on the commons, nothing unread (v2-mock overrides)
  await page.route('**/api/boards', (r) => r.fulfill({ json: { boards: [{ id: 1, name: 'commons', closed: false, threads: 0, members: st.creatures.map((c) => ({ creatureId: c.id, name: c.creature.name })) }], none: [] } }))
  await page.route('**/api/unread', (r) => r.fulfill({ json: { society: 0, talk: { total: 0, byCreature: {} } } }))
  await page.route('**/api/reads', (r) => r.fulfill({ json: { ok: true } }))
  await page.route('**/api/creatures', async (r) => {
    if (r.request().method() === 'GET') return r.fulfill({ json: registry() })
    const body = r.request().postDataJSON()
    st.posts.push({ path: '/api/creatures', body })
    if (body?.runtime === 'bare' && !st.bareFree) return r.fulfill({ status: 409, json: { ok: false, error: 'the bare slot is taken' } })
    await r.fulfill({ json: { ok: true, creatureId: 3, lifeId: 9 } })
  })
  return st
}
