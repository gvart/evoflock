// Simple limits, mocked in the browser until the helper knows them: /api/settings gains quota, profiles and
// profile-named parts; a settings command that carries them is answered here and recorded in `sent`.
import { type Page } from '@playwright/test'

export type Profile = { id: string, name: string, builtin: boolean, maxSessionMinutes: number | null, maxRestMinutes: number | null }
export type LimitsMock = {
  quota: { fiveHour: number, week: number }
  profiles: Profile[]
  schedule: { start: string, end: string, profile: string }[]
  ownFiveHour?: number
  sent: any[]
  reply: { ok: boolean, error?: string } | null
}
export const BUILTINS: Profile[] = [
  { id: 'asleep', name: 'Asleep', builtin: true, maxSessionMinutes: 0, maxRestMinutes: null },
  { id: 'dozing', name: 'Dozing', builtin: true, maxSessionMinutes: 20, maxRestMinutes: 180 },
  { id: 'steady', name: 'Steady', builtin: true, maxSessionMinutes: 60, maxRestMinutes: 45 },
  { id: 'restless', name: 'Restless', builtin: true, maxSessionMinutes: null, maxRestMinutes: 5 },
]

export async function limits(page: Page, m: Partial<LimitsMock> = {}): Promise<LimitsMock> {
  const st: LimitsMock = {
    quota: { fiveHour: 0.5, week: 0.3 },
    profiles: structuredClone(BUILTINS),
    schedule: [{ start: '09:00', end: '18:00', profile: 'steady' }, { start: '18:00', end: '09:00', profile: 'dozing' }],
    sent: [], reply: null, ...m,
  }
  let ids = 0
  await page.route(/\/api\/settings$/, async (r) => {
    try {
      const res = await r.fetch()
      const d = await res.json()
      await r.fulfill({ response: res, json: { ...d, settings: { ...d.settings, quota: st.quota, profiles: st.profiles, schedule: st.schedule } } })
    } catch { /* the page went away mid-request */ }
  })
  await page.route(/\/api\/now$/, async (r) => {
    if (st.ownFiveHour === undefined) return r.fallback()
    try {
      const res = await r.fetch()
      const d = await res.json()
      await r.fulfill({ response: res, json: { ...d, energy: { ...d.energy, ownFiveHour: st.ownFiveHour } } })
    } catch { /* the page went away mid-request */ }
  })
  await page.route(/\/api\/command$/, async (r) => {
    const body = r.request().postDataJSON()
    const set = body?.do === 'settings' ? body.set ?? {} : {}
    if (!('quota' in set || 'profiles' in set || 'schedule' in set)) return r.fallback()
    st.sent.push(body)
    if (st.reply) { const rep = st.reply; st.reply = null; return r.fulfill({ status: rep.ok ? 200 : 400, json: rep }) }
    // the helper gives new profiles their ids, and parts that named a new one follow it
    const map = new Map<string, string>()
    if (set.profiles) {
      st.profiles = [...st.profiles.filter((p) => p.builtin), ...set.profiles.map((p: Profile) => {
        const id = !p.id || p.id.startsWith('new-') ? `p${++ids}` : p.id
        if (p.id) map.set(p.id, id)
        return { ...p, id, builtin: false }
      })]
    }
    if (set.quota) st.quota = set.quota
    if (set.schedule) st.schedule = set.schedule.map((w: any) => ({ ...w, profile: map.get(w.profile) ?? w.profile }))
    await r.fulfill({ json: { ok: true } })
  })
  return st
}
